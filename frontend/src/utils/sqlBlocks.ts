import { AnalyzeResponse, DiagramEdgeData, DiagramNodeData, SourceLocation } from '../types/analysis';

export type SqlBlockKind =
  | 'section'
  | 'ddl'
  | 'view'
  | 'procedure'
  | 'function'
  | 'dml'
  | 'query'
  | 'batch';

export interface SqlBlock {
  id: string;
  index: number;
  label: string;
  sectionTitle?: string;
  kind: SqlBlockKind;
  startLine: number;
  endLine: number;
  startOffset: number;
  endOffset: number;
  nodeIds: string[];
  edgeIds: string[];
  location: SourceLocation;
}

interface RawStatement {
  text: string;
  startOffset: number;
  endOffset: number;
  startLine: number;
  endLine: number;
  leadingComment: string;
  sectionTitle: string;
}

function buildLineStarts(sql: string): number[] {
  const starts = [0];
  for (let i = 0; i < sql.length; i += 1) {
    if (sql[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, hi + 1);
}

/**
 * Extracts a section banner title from block comments like:
 *   /*--- 02. CATALOGOS ---*\/
 *   /*=== 14. PROCEDIMIENTOS ALMACENADOS ===*\/
 */
function parseSectionBanner(commentBody: string): string | null {
  const lines = commentBody
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-=*\s]+|[-=*\s]+$/g, '').trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const first = lines[0];
  if (/^\d{1,2}\.\s+\S+/.test(first) || commentBody.includes('---') || commentBody.includes('===')) {
    return first.length > 54 ? `${first.slice(0, 53)}…` : first;
  }
  return null;
}

/**
 * Splits a SQL script into logical statements/batches, respecting:
 * - T-SQL `GO` batch separators on their own line
 * - Top-level `;` outside strings, comments, dollar-quotes, parentheses, and (optionally) BEGIN...END
 * - Tracks section banner comments so statements inherit their section title
 */
function splitStatements(
  sql: string,
  options: { splitInsideBeginEnd?: boolean } = {}
): RawStatement[] {
  const lineStarts = buildLineStarts(sql);
  const len = sql.length;
  const statements: RawStatement[] = [];
  const splitInsideBeginEnd = Boolean(options.splitInsideBeginEnd);

  let i = 0;
  let stmtStart = 0;
  let parenDepth = 0;
  let beginDepth = 0;
  let inSingleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag: string | null = null;
  let currentSection = '';

  const isIdentChar = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9_$]/.test(ch));

  const pushSlice = (rawStart: number, rawEnd: number) => {
    const slice = sql.slice(rawStart, rawEnd);
    let cursor = 0;
    let lastComment = '';

    while (cursor < slice.length) {
      const ch = slice[cursor];
      if (/\s/.test(ch)) {
        cursor += 1;
        continue;
      }
      if (ch === '-' && slice[cursor + 1] === '-') {
        const nl = slice.indexOf('\n', cursor);
        const end = nl === -1 ? slice.length : nl;
        const cText = slice
          .slice(cursor + 2, end)
          .replace(/^[-=\s]+|[-=\s]+$/g, '')
          .trim();
        if (cText && !/^Nota de prueba/i.test(cText)) {
          lastComment = cText;
          if (/^\d{1,2}\.\s+[A-ZÁÉÍÓÚÑ]/.test(cText)) {
            currentSection = cText.length > 54 ? `${cText.slice(0, 53)}…` : cText;
          }
        }
        cursor = end + 1;
        continue;
      }
      if (ch === '/' && slice[cursor + 1] === '*') {
        const close = slice.indexOf('*/', cursor + 2);
        const end = close === -1 ? slice.length : close + 2;
        const rawComment = slice.slice(cursor + 2, close === -1 ? slice.length : close);
        const banner = parseSectionBanner(rawComment);
        if (banner) {
          currentSection = banner;
        }
        const cLines = rawComment
          .split(/\r?\n/)
          .map((l) => l.replace(/^[-=*\s]+|[-=*\s]+$/g, '').trim())
          .filter(Boolean);
        if (cLines.length > 0 && !banner) {
          lastComment = cLines[0];
        }
        cursor = end;
        continue;
      }
      break;
    }

    const body = slice.slice(cursor).trim();
    if (!body) return;

    const absStart = rawStart + cursor;
    let absEnd = rawEnd;
    while (absEnd > absStart && /\s/.test(sql[absEnd - 1])) absEnd -= 1;

    statements.push({
      text: body,
      startOffset: absStart,
      endOffset: absEnd,
      startLine: offsetToLine(lineStarts, absStart),
      endLine: offsetToLine(lineStarts, Math.max(absStart, absEnd - 1)),
      leadingComment: lastComment,
      sectionTitle: currentSection,
    });
  };

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        i += dollarTag.length;
        dollarTag = null;
      } else {
        i += 1;
      }
      continue;
    }
    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
      } else if (ch === "'") {
        inSingleQuote = false;
        i += 1;
      } else {
        i += 1;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      i += 1;
      continue;
    }
    if (ch === '$') {
      const m = sql.slice(i, i + 32).match(/^\$[A-Za-z_0-9]*\$/);
      if (m) {
        dollarTag = m[0];
        i += dollarTag.length;
        continue;
      }
    }

    if (ch === '(') {
      parenDepth += 1;
      i += 1;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      i += 1;
      continue;
    }

    // Standalone T-SQL GO
    const atLineStart = i === 0 || sql[i - 1] === '\n';
    if (atLineStart && parenDepth === 0) {
      const lineEndIdx = sql.indexOf('\n', i);
      const lineText = sql.slice(i, lineEndIdx === -1 ? len : lineEndIdx);
      if (/^\s*GO(?:\s+\d+)?\s*(?:--.*)?$/i.test(lineText)) {
        pushSlice(stmtStart, i);
        beginDepth = 0;
        i = lineEndIdx === -1 ? len : lineEndIdx + 1;
        stmtStart = i;
        continue;
      }
    }

    // Track BEGIN ... END only when keeping procedures intact
    if (!splitInsideBeginEnd && parenDepth === 0 && isIdentChar(ch) && !isIdentChar(sql[i - 1])) {
      let endWord = i;
      while (endWord < len && isIdentChar(sql[endWord])) endWord += 1;
      const word = sql.slice(i, endWord).toUpperCase();

      if (word === 'BEGIN') {
        const ahead = sql.slice(endWord, endWord + 24).trim().toUpperCase();
        if (!ahead.startsWith('TRAN')) {
          beginDepth += 1;
        }
        i = endWord;
        continue;
      }
      if (word === 'CASE') {
        beginDepth += 1;
        i = endWord;
        continue;
      }
      if (word === 'END') {
        beginDepth = Math.max(0, beginDepth - 1);
        i = endWord;
        continue;
      }
    }

    if (ch === ';' && parenDepth === 0 && (splitInsideBeginEnd || beginDepth === 0)) {
      pushSlice(stmtStart, i + 1);
      i += 1;
      stmtStart = i;
      continue;
    }

    i += 1;
  }

  if (stmtStart < len) {
    pushSlice(stmtStart, len);
  }

  return statements;
}

function classifyAndLabel(stmt: RawStatement, idx: number): { kind: SqlBlockKind; label: string } {
  const head = stmt.text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim()
    .slice(0, 420);

  const cleanIdent = (raw: string) => raw.replace(/[`"[\]]/g, '').trim();

  let m = head.match(
    /^CREATE\s+(?:OR\s+(?:REPLACE|ALTER)\s+)?(?:MATERIALIZED\s+|TEMP(?:ORARY)?\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/i
  );
  if (m) return { kind: 'view', label: `VIEW ${cleanIdent(m[1])}` };

  m = head.match(/^CREATE\s+(?:OR\s+(?:REPLACE|ALTER)\s+)?(?:PROCEDURE|PROC)\s+([^\s(]+)/i);
  if (m) return { kind: 'procedure', label: `PROC ${cleanIdent(m[1])}` };

  m = head.match(/^CREATE\s+(?:OR\s+(?:REPLACE|ALTER)\s+)?FUNCTION\s+([^\s(]+)/i);
  if (m) return { kind: 'function', label: `FN ${cleanIdent(m[1])}` };

  m = head.match(
    /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL\s+)?(?:TEMP|TEMPORARY)\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/i
  );
  if (m) return { kind: 'ddl', label: `TABLE ${cleanIdent(m[1])}` };

  const shortComment = stmt.leadingComment
    ? stmt.leadingComment.length > 52
      ? `${stmt.leadingComment.slice(0, 51)}…`
      : stmt.leadingComment
    : '';

  m = head.match(
    /^(?:;?\s*WITH\b[\s\S]*?\)\s*)?(INSERT\s+INTO|MERGE\s+(?:INTO\s+)?|UPDATE|DELETE\s+FROM)\s+([^\s(]+)/i
  );
  if (m) {
    const verb = m[1].split(/\s+/)[0].toUpperCase();
    return { kind: 'dml', label: shortComment || `${verb} ${cleanIdent(m[2])}` };
  }

  m = head.match(/^EXEC(?:UTE)?\s+([^\s(]+)/i);
  if (m) {
    return { kind: 'procedure', label: shortComment || `EXEC ${cleanIdent(m[1])}` };
  }

  if (/^;?\s*(?:WITH|SELECT)\b/i.test(head)) {
    const fromMatch = head.match(/\bFROM\s+([^\s(,;]+)/i);
    const fallback = fromMatch ? `SELECT ${cleanIdent(fromMatch[1])}` : `Query #${idx + 1}`;
    return { kind: 'query', label: shortComment || fallback };
  }

  if (/^DECLARE\s+@/i.test(head)) {
    const varMatch = head.match(/^DECLARE\s+(@[A-Za-z0-9_]+)/i);
    return { kind: 'ddl', label: shortComment || `DECLARE ${varMatch?.[1] || ''}`.trim() };
  }

  return { kind: 'batch', label: shortComment || `Block #${idx + 1}` };
}

/**
 * Extracts logical SQL blocks (and section rollups when section headers exist)
 * and maps each block to its matching nodes & edges from AnalyzeResponse.
 * If the script is a single procedure/routine with multiple internal statements,
 * automatically splits its internal steps so the Scope Selector works there too.
 */
export function extractSqlBlocks(sql: string, analysis: AnalyzeResponse | null): SqlBlock[] {
  if (!sql.trim() || !analysis || analysis.nodes.length === 0) return [];

  let rawStatements = splitStatements(sql, { splitInsideBeginEnd: false });
  if (rawStatements.length <= 1) {
    // Single procedure or script with internal `;`-separated steps (e.g., usp_ReconcileRegionalRevenue)
    const inner = splitStatements(sql, { splitInsideBeginEnd: true });
    if (inner.length > 1) {
      rawStatements = inner;
    } else {
      return [];
    }
  }

  const nodesById = new Map<string, DiagramNodeData>(analysis.nodes.map((n) => [n.id, n]));
  const stmtBlocks: SqlBlock[] = [];

  for (let i = 0; i < rawStatements.length; i += 1) {
    const stmt = rawStatements[i];
    const matchedNodeIds = new Set<string>();
    const matchedEdgeIds = new Set<string>();

    // 1. Edges whose source location falls inside this statement's line range
    for (const e of analysis.edges) {
      const eLine = e.location?.start_line ?? 0;
      if (eLine >= stmt.startLine && eLine <= stmt.endLine) {
        matchedEdgeIds.add(e.id);
        if (nodesById.has(e.source)) matchedNodeIds.add(e.source);
        if (nodesById.has(e.target)) matchedNodeIds.add(e.target);
      }
    }

    // 2. Nodes whose primary location falls inside this statement's line range
    for (const n of analysis.nodes) {
      const nLine = n.location?.start_line ?? 0;
      if (nLine >= stmt.startLine && nLine <= stmt.endLine) {
        matchedNodeIds.add(n.id);
      }
    }

    if (matchedNodeIds.size > 0 && matchedEdgeIds.size === 0) {
      for (const e of analysis.edges) {
        if (matchedNodeIds.has(e.source) && matchedNodeIds.has(e.target)) {
          matchedEdgeIds.add(e.id);
        }
      }
    }

    if (matchedNodeIds.size === 0) continue;

    const { kind, label } = classifyAndLabel(stmt, stmtBlocks.length);
    const snippet = stmt.text.slice(0, 120);

    stmtBlocks.push({
      id: `blk_${stmt.startLine}_${stmt.endLine}_${stmtBlocks.length}`,
      index: stmtBlocks.length + 1,
      label,
      sectionTitle: stmt.sectionTitle || undefined,
      kind,
      startLine: stmt.startLine,
      endLine: stmt.endLine,
      startOffset: stmt.startOffset,
      endOffset: stmt.endOffset,
      nodeIds: Array.from(matchedNodeIds),
      edgeIds: Array.from(matchedEdgeIds),
      location: {
        start_line: stmt.startLine,
        start_col: 1,
        end_line: stmt.endLine,
        end_col: 1,
        start_offset: stmt.startOffset,
        end_offset: Math.min(stmt.endOffset, stmt.startOffset + snippet.length),
        sql_snippet: snippet,
      },
    });
  }

  if (stmtBlocks.length <= 1) return [];

  // Build optional section-level rollups when the script has multiple named sections
  const sectionOrder: string[] = [];
  const sectionMap = new Map<string, SqlBlock[]>();
  for (const b of stmtBlocks) {
    if (!b.sectionTitle) continue;
    if (!sectionMap.has(b.sectionTitle)) {
      sectionOrder.push(b.sectionTitle);
      sectionMap.set(b.sectionTitle, []);
    }
    sectionMap.get(b.sectionTitle)!.push(b);
  }

  const sectionBlocks: SqlBlock[] = [];
  if (sectionOrder.length >= 2) {
    for (const title of sectionOrder) {
      const members = sectionMap.get(title)!;
      if (members.length < 2) continue;
      const nodeSet = new Set<string>();
      const edgeSet = new Set<string>();
      for (const m of members) {
        m.nodeIds.forEach((id) => nodeSet.add(id));
        m.edgeIds.forEach((id) => edgeSet.add(id));
      }
      const first = members[0];
      const last = members[members.length - 1];
      sectionBlocks.push({
        id: `sec_${first.startLine}_${last.endLine}_${sectionBlocks.length}`,
        index: sectionBlocks.length + 1,
        label: title,
        sectionTitle: title,
        kind: 'section',
        startLine: first.startLine,
        endLine: last.endLine,
        startOffset: first.startOffset,
        endOffset: last.endOffset,
        nodeIds: Array.from(nodeSet),
        edgeIds: Array.from(edgeSet),
        location: first.location,
      });
    }
  }

  return [...sectionBlocks, ...stmtBlocks];
}

export function filterGraphByBlock(
  rawNodes: DiagramNodeData[],
  rawEdges: DiagramEdgeData[],
  block: SqlBlock | null
): { rawNodes: DiagramNodeData[]; rawEdges: DiagramEdgeData[] } {
  if (!block) return { rawNodes, rawEdges };

  const blockNodeSet = new Set(block.nodeIds);
  const blockEdgeSet = new Set(block.edgeIds);

  const scopedNodes = rawNodes.filter((n) => blockNodeSet.has(n.id));
  const scopedNodeIds = new Set(scopedNodes.map((n) => n.id));
  const scopedEdges = rawEdges.filter(
    (e) =>
      scopedNodeIds.has(e.source) &&
      scopedNodeIds.has(e.target) &&
      (blockEdgeSet.size === 0 || blockEdgeSet.has(e.id))
  );

  return { rawNodes: scopedNodes, rawEdges: scopedEdges };
}
