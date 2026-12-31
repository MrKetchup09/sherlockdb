import { AnalyzeResponse, ColumnItem, DiagramNodeData } from '../types/analysis';

/** Role of a column / node inside an active column-lineage trace. */
export type LineageRole = 'root' | 'upstream' | 'downstream';

export interface LineageHop {
  nodeId: string;
  nodeName: string;
  columnId: string | null;
  columnName: string;
  role: LineageRole;
  /** Distance (in hops) from the clicked column. */
  depth: number;
}

export interface ColumnLineageTrace {
  rootNodeId: string;
  rootColumnId: string;
  rootColumnName: string;
  /** Column id -> role (root / upstream origin / downstream consumer). */
  columnRoles: Map<string, LineageRole>;
  /** Node id -> strongest role in the trace. */
  nodeRoles: Map<string, LineageRole>;
  /** Undirected node pairs ("a|b", sorted) joined by a lineage hop. */
  edgePairs: Set<string>;
  upstream: LineageHop[];
  downstream: LineageHop[];
}

interface ResolvedRef {
  node: DiagramNodeData;
  column: ColumnItem | null;
  columnName: string;
}

const norm = (s: string | null | undefined) => (s || '').trim().toLowerCase();

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function findColumn(node: DiagramNodeData, colName: string): ColumnItem | null {
  const target = norm(colName);
  if (!target) return null;
  return (
    node.columns.find((c) => norm(c.name) === target) ||
    node.columns.find((c) => norm(c.alias) === target) ||
    // `t.*` wildcard projections stored as "alias.*"
    (target === '*' ? node.columns.find((c) => c.is_wildcard) ?? null : null)
  );
}

function findNodeByName(analysis: AnalyzeResponse, name: string): DiagramNodeData | null {
  const target = norm(name);
  if (!target) return null;
  return (
    analysis.nodes.find((n) => norm(n.full_name) === target) ||
    analysis.nodes.find((n) => norm(n.name) === target) ||
    analysis.nodes.find((n) => n.aliases.some((a) => norm(a) === target)) ||
    null
  );
}

/** Resolves every direct upstream origin of a column (multi-source aware, with legacy fallback). */
function resolveUpstream(
  analysis: AnalyzeResponse,
  nodesById: Map<string, DiagramNodeData>,
  ownerId: string,
  col: ColumnItem
): ResolvedRef[] {
  const out: ResolvedRef[] = [];
  const seen = new Set<string>();

  const push = (node: DiagramNodeData | null | undefined, colName: string) => {
    if (!node) return;
    const column = findColumn(node, colName);
    if (node.id === ownerId && column?.id === col.id) return; // ignore self-reference
    const key = `${node.id}::${column?.id ?? norm(colName)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ node, column, columnName: column?.name ?? colName });
  };

  if (col.source_refs && col.source_refs.length > 0) {
    for (const ref of col.source_refs) {
      push(nodesById.get(ref.node_id), ref.column);
    }
  } else if (col.source_table && col.source_column) {
    push(findNodeByName(analysis, col.source_table), col.source_column);
  }
  return out;
}

/**
 * Traces the full column-level lineage of a clicked column:
 *  - upstream: every origin column (recursively through CTEs, subqueries, temp tables...)
 *  - downstream: every column that consumes it.
 */
export function traceColumnLineage(
  analysis: AnalyzeResponse,
  ownerNodeId: string,
  columnId: string
): ColumnLineageTrace | null {
  const nodesById = new Map(analysis.nodes.map((n) => [n.id, n]));
  const rootNode = nodesById.get(ownerNodeId);
  const rootCol = rootNode?.columns.find((c) => c.id === columnId);
  if (!rootNode || !rootCol) return null;

  const columnRoles = new Map<string, LineageRole>([[rootCol.id, 'root']]);
  const nodeRoles = new Map<string, LineageRole>([[rootNode.id, 'root']]);
  const edgePairs = new Set<string>();
  const upstream: LineageHop[] = [];
  const downstream: LineageHop[] = [];

  const markNode = (id: string, role: LineageRole) => {
    if (!nodeRoles.has(id)) nodeRoles.set(id, role);
  };

  // ---- Upstream BFS (origins) ----
  const upVisited = new Set<string>([`${rootNode.id}::${rootCol.id}`]);
  const upQueue: { nodeId: string; col: ColumnItem; depth: number }[] = [
    { nodeId: rootNode.id, col: rootCol, depth: 0 },
  ];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const ref of resolveUpstream(analysis, nodesById, cur.nodeId, cur.col)) {
      const key = `${ref.node.id}::${ref.column?.id ?? norm(ref.columnName)}`;
      if (upVisited.has(key)) continue;
      upVisited.add(key);

      if (ref.node.id !== cur.nodeId) edgePairs.add(pairKey(ref.node.id, cur.nodeId));
      markNode(ref.node.id, 'upstream');
      if (ref.column && !columnRoles.has(ref.column.id)) columnRoles.set(ref.column.id, 'upstream');

      upstream.push({
        nodeId: ref.node.id,
        nodeName: ref.node.object_type === 'subquery' ? ref.node.name : ref.node.full_name,
        columnId: ref.column?.id ?? null,
        columnName: ref.columnName,
        role: 'upstream',
        depth: cur.depth + 1,
      });

      if (ref.column && cur.depth < 24) {
        upQueue.push({ nodeId: ref.node.id, col: ref.column, depth: cur.depth + 1 });
      }
    }
  }

  // ---- Downstream BFS (consumers) ----
  // Reverse index: "originNodeId::originColumnId" -> consumers
  const consumers = new Map<string, { node: DiagramNodeData; col: ColumnItem }[]>();
  for (const node of analysis.nodes) {
    for (const col of node.columns) {
      for (const ref of resolveUpstream(analysis, nodesById, node.id, col)) {
        if (!ref.column) continue;
        const k = `${ref.node.id}::${ref.column.id}`;
        if (!consumers.has(k)) consumers.set(k, []);
        consumers.get(k)!.push({ node, col });
      }
    }
  }

  const downVisited = new Set<string>([`${rootNode.id}::${rootCol.id}`]);
  const downQueue: { nodeId: string; col: ColumnItem; depth: number }[] = [
    { nodeId: rootNode.id, col: rootCol, depth: 0 },
  ];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const consumer of consumers.get(`${cur.nodeId}::${cur.col.id}`) ?? []) {
      const key = `${consumer.node.id}::${consumer.col.id}`;
      if (downVisited.has(key) || upVisited.has(key)) continue;
      downVisited.add(key);

      if (consumer.node.id !== cur.nodeId) edgePairs.add(pairKey(consumer.node.id, cur.nodeId));
      markNode(consumer.node.id, 'downstream');
      if (!columnRoles.has(consumer.col.id)) columnRoles.set(consumer.col.id, 'downstream');

      downstream.push({
        nodeId: consumer.node.id,
        nodeName:
          consumer.node.object_type === 'subquery' ? consumer.node.name : consumer.node.full_name,
        columnId: consumer.col.id,
        columnName: consumer.col.name,
        role: 'downstream',
        depth: cur.depth + 1,
      });

      if (cur.depth < 24) {
        downQueue.push({ nodeId: consumer.node.id, col: consumer.col, depth: cur.depth + 1 });
      }
    }
  }

  return {
    rootNodeId: rootNode.id,
    rootColumnId: rootCol.id,
    rootColumnName: rootCol.name,
    columnRoles,
    nodeRoles,
    edgePairs,
    upstream,
    downstream,
  };
}
