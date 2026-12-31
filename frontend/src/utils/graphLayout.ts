import dagre from '@dagrejs/dagre';
import { Edge, Node, Position } from '@xyflow/react';
import { DiagramEdgeData, DiagramNodeData } from '../types/analysis';

export type LayoutDirection = 'LR' | 'TB';

export type FlowStageRole = 'start' | 'intermediate' | 'end' | 'orchestrator';

export interface NodeFlowMeta {
  role: FlowStageRole;
  stepNumber: number;
  totalSteps: number;
  badgeText: string;
}

/**
 * Computes semantic flow roles (Start / Intermediate Step / End / Orchestrator)
 * so users can immediately see where the SQL pipeline begins and where it ends.
 */
export function computeFlowSemantics(
  rawNodes: DiagramNodeData[],
  rawEdges: DiagramEdgeData[]
): Map<string, NodeFlowMeta> {
  const validIds = new Set(rawNodes.map((n) => n.id));
  const nodeMap = new Map(rawNodes.map((n) => [n.id, n]));

  // Directed lineage edges (excluding symmetric peer JOINs and container CONTAINS for stage depth)
  const incomingFlow = new Map<string, Set<string>>();
  const outgoingFlow = new Map<string, Set<string>>();
  const hasAnyIncoming = new Map<string, boolean>();
  const hasAnyOutgoing = new Map<string, boolean>();

  for (const n of rawNodes) {
    incomingFlow.set(n.id, new Set());
    outgoingFlow.set(n.id, new Set());
    hasAnyIncoming.set(n.id, false);
    hasAnyOutgoing.set(n.id, false);
  }

  for (const e of rawEdges) {
    if (!validIds.has(e.source) || !validIds.has(e.target) || e.source === e.target) {
      continue;
    }
    hasAnyOutgoing.set(e.source, true);
    hasAnyIncoming.set(e.target, true);

    const srcNode = nodeMap.get(e.source);
    const isRoutineContainer =
      srcNode?.object_type === 'stored_procedure' &&
      Boolean(srcNode.operation?.startsWith('CREATE') || srcNode.operation?.startsWith('ALTER'));

    if (e.kind === 'contains' || isRoutineContainer) {
      // Container routine orchestrates the script rather than acting as an upstream data table
      continue;
    }

    if (e.kind === 'data_flow' || e.kind === 'remote_source' || e.kind === 'dependency' || e.kind === 'call') {
      outgoingFlow.get(e.source)!.add(e.target);
      incomingFlow.get(e.target)!.add(e.source);
    }
  }

  // Classify start, orchestrator, end, and intermediate nodes
  const roles = new Map<string, FlowStageRole>();

  for (const n of rawNodes) {
    const isCreatedRoutine =
      (n.object_type === 'stored_procedure' || n.object_type === 'function') &&
      Boolean(n.operation?.startsWith('CREATE') || n.operation?.startsWith('ALTER'));

    if (isCreatedRoutine) {
      roles.set(n.id, 'orchestrator');
      continue;
    }

    const inCount = incomingFlow.get(n.id)!.size;
    const outCount = outgoingFlow.get(n.id)!.size;

    const isWriteTarget = Boolean(
      n.operation &&
        (n.operation.startsWith('INSERT') ||
          n.operation.startsWith('MERGE') ||
          n.operation.startsWith('UPDATE') ||
          n.operation.startsWith('DELETE') ||
          n.operation.startsWith('SELECT INTO') ||
          n.operation.startsWith('CREATE'))
    );

    if (n.object_type === 'result_set') {
      roles.set(n.id, 'end');
    } else if (outCount === 0 && (inCount > 0 || isWriteTarget)) {
      roles.set(n.id, 'end');
    } else if (n.object_type === 'linked_server') {
      roles.set(n.id, 'start');
    } else if (
      inCount === 0 &&
      !isWriteTarget &&
      (n.object_type === 'table' ||
        n.object_type === 'view' ||
        n.object_type === 'temp_table' ||
        outCount > 0 ||
        hasAnyIncoming.get(n.id) ||
        hasAnyOutgoing.get(n.id))
    ) {
      // Base tables/views (even if on the right side of a JOIN) with no upstream data producer are START origins!
      if (n.object_type === 'function') {
        roles.set(n.id, 'intermediate');
      } else {
        roles.set(n.id, 'start');
      }
    } else if (outCount === 0 && inCount === 0) {
      roles.set(n.id, isWriteTarget ? 'end' : 'start');
    } else {
      roles.set(n.id, 'intermediate');
    }
  }

  // Fallback: if no 'end' node was identified (e.g., pure table-to-table JOIN snippet without result node),
  // mark leaf nodes with no outgoing lineage as 'end'
  if (rawNodes.length > 1 && !Array.from(roles.values()).includes('end')) {
    for (const n of rawNodes) {
      if (roles.get(n.id) !== 'orchestrator' && outgoingFlow.get(n.id)!.size === 0 && hasAnyIncoming.get(n.id)) {
        roles.set(n.id, 'end');
      }
    }
  }

  // Compute topological step depth via BFS from start nodes
  const depth = new Map<string, number>();
  const queue: string[] = [];

  for (const n of rawNodes) {
    const r = roles.get(n.id);
    if (r === 'orchestrator') {
      depth.set(n.id, 0);
    } else if (r === 'start') {
      depth.set(n.id, 1);
      queue.push(n.id);
    }
  }

  // Ensure every non-start node gets a valid step depth
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curDepth = depth.get(cur) ?? 1;
    for (const nxt of outgoingFlow.get(cur) ?? []) {
      const candidate = curDepth + 1;
      if ((depth.get(nxt) ?? 0) < candidate && candidate <= rawNodes.length + 1) {
        depth.set(nxt, candidate);
        queue.push(nxt);
      }
    }
  }

  let maxStep = 1;
  for (const n of rawNodes) {
    if (!depth.has(n.id)) {
      depth.set(n.id, roles.get(n.id) === 'end' ? 3 : 2);
    }
    maxStep = Math.max(maxStep, depth.get(n.id) ?? 1);
  }

  // Normalize 'end' nodes to the final step number so it's crystal clear
  for (const n of rawNodes) {
    if (roles.get(n.id) === 'end' && maxStep >= 2) {
      depth.set(n.id, maxStep);
    }
  }

  const result = new Map<string, NodeFlowMeta>();
  for (const n of rawNodes) {
    const role = roles.get(n.id) ?? 'intermediate';
    const step = depth.get(n.id) ?? 1;
    let badgeText = '';
    if (role === 'start') {
      badgeText = 'INICIO · ORIGEN';
    } else if (role === 'end') {
      badgeText = n.object_type === 'result_set' ? 'FIN · SALIDA FINAL' : 'FIN · DESTINO';
    } else if (role === 'orchestrator') {
      badgeText = 'RUTINA PRINCIPAL';
    } else {
      badgeText = `PASO ${step} · TRANSFORMACIÓN`;
    }

    result.set(n.id, {
      role,
      stepNumber: step,
      totalSteps: maxStep,
      badgeText,
    });
  }

  return result;
}

export function computeDagreLayout(
  rawNodes: DiagramNodeData[],
  rawEdges: DiagramEdgeData[],
  direction: LayoutDirection = 'LR'
): { nodes: Node[]; edges: Edge[]; flowMeta: Map<string, NodeFlowMeta> } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));

  const isHorizontal = direction === 'LR';
  const isLargeGraph = rawNodes.length >= 25 || rawEdges.length >= 45;
  g.setGraph({
    rankdir: direction,
    ranker: isLargeGraph ? 'longest-path' : 'network-simplex',
    nodesep: isHorizontal ? (isLargeGraph ? 48 : 60) : isLargeGraph ? 60 : 75,
    ranksep: isHorizontal ? (isLargeGraph ? 125 : 145) : isLargeGraph ? 95 : 115,
    marginx: 40,
    marginy: 40,
  });

  const flowMeta = computeFlowSemantics(rawNodes, rawEdges);
  const nodeDimensions = new Map<string, { width: number; height: number }>();

  for (const n of rawNodes) {
    const visibleCols = Math.min(n.columns.length, 7);
    const hasMore = n.columns.length > 7 ? 1 : 0;
    const width = n.object_type === 'function' ? 250 : 296;
    // +24px for the top Flow Start/Step/End indicator ribbon
    const height = 108 + visibleCols * 24 + hasMore * 26;
    nodeDimensions.set(n.id, { width, height });
    g.setNode(n.id, { width, height });
  }

  const validIds = new Set(rawNodes.map((n) => n.id));
  const layoutEdgePairs = new Set<string>();
  for (const e of rawEdges) {
    if (validIds.has(e.source) && validIds.has(e.target) && e.source !== e.target) {
      // Deduplicate parallel edges in Dagre so dense multi-query graphs lay out dramatically faster
      const pairKey = `${e.source}→${e.target}`;
      if (!layoutEdgePairs.has(pairKey)) {
        layoutEdgePairs.add(pairKey);
        g.setEdge(e.source, e.target);
      }
    }
  }

  dagre.layout(g);

  const flowNodes: Node[] = rawNodes.map((n) => {
    const pos = g.node(n.id);
    const dims = nodeDimensions.get(n.id) || { width: 296, height: 140 };
    return {
      id: n.id,
      type: 'sqlObject',
      targetPosition: isHorizontal ? Position.Left : Position.Top,
      sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
      initialWidth: dims.width,
      initialHeight: dims.height,
      position: {
        x: (pos?.x ?? 0) - dims.width / 2,
        y: (pos?.y ?? 0) - dims.height / 2,
      },
      data: {
        nodeData: n,
        direction,
        flowMeta: flowMeta.get(n.id),
      },
    };
  });

  const flowEdges: Edge[] = rawEdges
    .filter((e) => validIds.has(e.source) && validIds.has(e.target))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'sqlRelation',
      animated: !isLargeGraph && (e.kind === 'data_flow' || e.kind === 'remote_source'),
      data: {
        edgeData: e,
      },
    }));

  return { nodes: flowNodes, edges: flowEdges, flowMeta };
}
