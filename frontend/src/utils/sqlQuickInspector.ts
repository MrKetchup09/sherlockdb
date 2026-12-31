import { AnalyzeResponse, ObjectType } from '../types/analysis';
import { SavedQuery } from '../context/RepositoryContext';

export type InspectedAction = 'defines' | 'writes' | 'reads' | 'calls';

export interface InspectedSqlObject {
  id: string;
  name: string;
  normalizedName: string;
  objectType: ObjectType;
  action: InspectedAction;
  line: number;
  startOffset: number;
  endOffset: number;
  detail?: string;
}

export interface InspectedDependency {
  id: string;
  fromName: string;
  fromType: ObjectType;
  toName: string;
  toType: ObjectType;
  relationship: string;
  line: number;
  startOffset: number;
  endOffset: number;
}

export interface CrossScriptLink {
  scriptId: string;
  scriptTitle: string;
  folderPath: string;
  direction: 'upstream' | 'downstream';
  objectName: string;
  objectType: ObjectType;
}

export interface QuickSqlInspection {
  lineCount: number;
  statementCount: number;
  tables: InspectedSqlObject[];
  views: InspectedSqlObject[];
  procedures: InspectedSqlObject[];
  functions: InspectedSqlObject[];
  ctes: InspectedSqlObject[];
  tempTables: InspectedSqlObject[];
  remotes: InspectedSqlObject[];
  dependencies: InspectedDependency[];
  definedNames: Set<string>;
  referencedNames: Set<string>;
  isAstEnriched: boolean;
}

const SQL_NON_OBJECT_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'OUTER',
  'CROSS',
  'NATURAL',
  'ON',
  'USING',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'ALL',
  'DISTINCT',
  'VALUES',
  'SET',
  'INTO',
  'AS',
  'WITH',
  'RECURSIVE',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'AND',
  'OR',
  'NOT',
  'IN',
  'EXISTS',
  'BETWEEN',
  'LIKE',
  'ILIKE',
  'IS',
  'NULL',
  'TRUE',
  'FALSE',
  'LATERAL',
  'UNNEST',
  'TABLE',
  'VIEW',
  'TEMP',
  'TEMPORARY',
  'GLOBAL',
  'LOCAL',
  'DUAL',
  'ONLY',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'DECLARE',
  'RETURN',
  'RETURNS',
  'IF',
  'LOOP',
  'FOR',
  'WHILE',
  'OPENQUERY',
  'OPENROWSET',
  'TOP',
  'PERCENT',
  'OUTPUT',
  'INSERTED',
  'DELETED',
  'DEFAULT',
  'INDEX',
  'CONSTRAINT',
  'PRIMARY',
  'FOREIGN',
  'KEY',
  'REFERENCES',
  'CHECK',
  'UNIQUE',
  'CASCADE',
  'RESTRICT',
  'IF_EXISTS',
]);

const BUILTIN_SQL_FUNCTIONS = new Set([
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'COALESCE',
  'NULLIF',
  'ISNULL',
  'NVL',
  'NVL2',
  'IFNULL',
  'CAST',
  'CONVERT',
  'TRY_CAST',
  'TRY_CONVERT',
  'CONCAT',
  'CONCAT_WS',
  'SUBSTRING',
  'SUBSTR',
  'LEFT',
  'RIGHT',
  'TRIM',
  'LTRIM',
  'RTRIM',
  'UPPER',
  'LOWER',
  'LENGTH',
  'LEN',
  'REPLACE',
  'ROUND',
  'FLOOR',
  'CEIL',
  'CEILING',
  'ABS',
  'MOD',
  'POWER',
  'SQRT',
  'NOW',
  'CURRENT_TIMESTAMP',
  'CURRENT_DATE',
  'GETDATE',
  'GETUTCDATE',
  'SYSDATE',
  'DATEADD',
  'DATEDIFF',
  'DATEPART',
  'DATE_TRUNC',
  'EXTRACT',
  'TO_CHAR',
  'TO_DATE',
  'TO_NUMBER',
  'ROW_NUMBER',
  'RANK',
  'DENSE_RANK',
  'LAG',
  'LEAD',
  'FIRST_VALUE',
  'LAST_VALUE',
  'OVER',
  'STRING_AGG',
  'ARRAY_AGG',
  'JSON_BUILD_OBJECT',
  'JSON_AGG',
  'EXIST',
  'EXISTS',
  'IN',
  'ANY',
  'SOME',
  'ALL',
  'VALUES',
  'VARCHAR',
  'NVARCHAR',
  'CHAR',
  'NCHAR',
  'NUMERIC',
  'DECIMAL',
  'INT',
  'INTEGER',
  'BIGINT',
  'SMALLINT',
  'FLOAT',
  'DOUBLE',
  'BOOLEAN',
  'DATE',
  'TIMESTAMP',
  'TIMESTAMPTZ',
  'TEXT',
  'UUID',
]);

/**
 * Masks SQL comments and string literals with spaces while preserving
 * exact character indices and newlines for accurate line/offset mapping.
 */
function maskSqlPreservingOffsets(sql: string): string {
  const chars = sql.split('');
  const n = chars.length;
  let i = 0;

  while (i < n) {
    // Line comment --
    if (chars[i] === '-' && chars[i + 1] === '-') {
      while (i < n && chars[i] !== '\n') {
        chars[i] = ' ';
        i += 1;
      }
      continue;
    }
    // Block comment /* ... */
    if (chars[i] === '/' && chars[i + 1] === '*') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < n) {
        if (chars[i] === '*' && chars[i + 1] === '/') {
          chars[i] = ' ';
          chars[i + 1] = ' ';
          i += 2;
          break;
        }
        if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
        i += 1;
      }
      continue;
    }
    // Single-quoted string literal '...'
    if (chars[i] === "'") {
      chars[i] = ' ';
      i += 1;
      while (i < n) {
        if (chars[i] === "'" && chars[i + 1] === "'") {
          chars[i] = ' ';
          chars[i + 1] = ' ';
          i += 2;
          continue;
        }
        if (chars[i] === "'") {
          chars[i] = ' ';
          i += 1;
          break;
        }
        if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
        i += 1;
      }
      continue;
    }
    i += 1;
  }

  return chars.join('');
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
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(1, hi + 1);
}

export function cleanIdentifier(raw: string): string {
  return raw
    .trim()
    .replace(/[`"[\]]/g, '')
    .replace(/\s*\.\s*/g, '.');
}

export function normalizeObjectKey(name: string): string {
  return cleanIdentifier(name).toLowerCase();
}

function isValidIdentifier(raw: string): boolean {
  const clean = cleanIdentifier(raw);
  if (!clean || clean.length < 2) return false;
  if (/^\d+$/.test(clean)) return false;
  const firstPart = clean.split('.')[0].toUpperCase();
  if (SQL_NON_OBJECT_KEYWORDS.has(firstPart)) return false;
  const lastPart = clean.split('.').pop()?.toUpperCase() || '';
  if (SQL_NON_OBJECT_KEYWORDS.has(lastPart)) return false;
  return true;
}

const IDENT_PART = '(?:\\[[^\\]]+\\]|"[^"]+"|`[^`]+`|[#]{1,2}[A-Za-z_][A-Za-z0-9_$]*|[A-Za-z_][A-Za-z0-9_$]*)';
const QUALIFIED_IDENT = `${IDENT_PART}(?:\\s*\\.\\s*${IDENT_PART}){0,3}(?:@[A-Za-z_][A-Za-z0-9_$.]*)?`;

export function inspectSqlQuick(sql: string, knownProjectViews?: Set<string>): QuickSqlInspection {
  const trimmed = sql || '';
  const lineCount = trimmed ? trimmed.split(/\r?\n/).length : 0;
  const masked = maskSqlPreservingOffsets(trimmed);
  const lineStarts = buildLineStarts(trimmed);

  const statementCount = Math.max(
    trimmed.trim() ? 1 : 0,
    masked
      .split(/;|\bGO\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0).length
  );

  const objectMap = new Map<string, InspectedSqlObject>();
  const cteSet = new Set<string>();
  const definedViews = new Set<string>();
  const definedNames = new Set<string>();
  const referencedNames = new Set<string>();
  const primaryDefined: InspectedSqlObject[] = [];

  const registerObject = (
    rawName: string,
    objectType: ObjectType,
    action: InspectedAction,
    startOffset: number,
    endOffset: number,
    detail?: string
  ): InspectedSqlObject | null => {
    const clean = cleanIdentifier(rawName);
    if (!isValidIdentifier(clean)) return null;
    const norm = clean.toLowerCase();

    // Detect remote links (4-part names or @dblink)
    let resolvedType = objectType;
    if (clean.includes('@') || clean.split('.').length >= 4) {
      resolvedType = 'linked_server';
    } else if (clean.startsWith('#')) {
      resolvedType = 'temp_table';
    } else if (resolvedType === 'table') {
      if (cteSet.has(norm)) return null;
      if (definedViews.has(norm) || knownProjectViews?.has(norm)) {
        resolvedType = 'view';
      } else {
        const shortName = norm.split('.').pop() || '';
        if (/^(?:vw_|v_|mv_|view_)/.test(shortName)) {
          resolvedType = 'view';
        }
      }
    }

    if (action === 'defines') definedNames.add(norm);
    else if (action === 'reads' || action === 'calls') referencedNames.add(norm);
    else if (action === 'writes') {
      definedNames.add(norm);
      referencedNames.add(norm);
    }

    const key = `${resolvedType}::${norm}`;
    const existing = objectMap.get(key);
    const priority: Record<InspectedAction, number> = {
      defines: 4,
      writes: 3,
      calls: 2,
      reads: 1,
    };

    const candidate: InspectedSqlObject = {
      id: key,
      name: clean,
      normalizedName: norm,
      objectType: resolvedType,
      action,
      line: offsetToLine(lineStarts, startOffset),
      startOffset,
      endOffset,
      detail,
    };

    if (!existing || priority[action] > priority[existing.action]) {
      objectMap.set(key, candidate);
    }

    return objectMap.get(key) || candidate;
  };

  // 1. CTEs: WITH [RECURSIVE] cte_name AS (  and  , cte_name AS (
  const cteRegex = new RegExp(
    `(?:\\bWITH\\s+(?:RECURSIVE\\s+)?|,\\s*)(${IDENT_PART})\\s*(?:\\([^)]*\\)\\s*)?\\bAS\\s*\\(`,
    'gi'
  );
  let match: RegExpExecArray | null;
  while ((match = cteRegex.exec(masked)) !== null) {
    const raw = match[1];
    const clean = cleanIdentifier(raw);
    if (!isValidIdentifier(clean)) continue;
    const norm = clean.toLowerCase();
    cteSet.add(norm);
    const idx = match.index + match[0].indexOf(raw);
    registerObject(raw, 'cte', 'defines', idx, idx + raw.length, 'CTE');
  }

  // 2. CREATE VIEW / MATERIALIZED VIEW
  const createViewRegex = new RegExp(
    `\\bCREATE\\s+(?:OR\\s+(?:REPLACE|ALTER)\\s+)?(?:MATERIALIZED\\s+|TEMP(?:ORARY)?\\s+)?VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${QUALIFIED_IDENT})`,
    'gi'
  );
  while ((match = createViewRegex.exec(masked)) !== null) {
    const raw = match[1];
    const clean = cleanIdentifier(raw);
    if (!isValidIdentifier(clean)) continue;
    definedViews.add(clean.toLowerCase());
    const idx = match.index + match[0].indexOf(raw);
    const obj = registerObject(raw, 'view', 'defines', idx, idx + raw.length, 'CREATE VIEW');
    if (obj) primaryDefined.push(obj);
  }

  // 3. CREATE PROCEDURE / FUNCTION
  const createRoutineRegex = new RegExp(
    `\\bCREATE\\s+(?:OR\\s+(?:REPLACE|ALTER)\\s+)?(PROCEDURE|PROC|FUNCTION)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${QUALIFIED_IDENT})`,
    'gi'
  );
  while ((match = createRoutineRegex.exec(masked)) !== null) {
    const kindWord = match[1].toUpperCase();
    const raw = match[2];
    const type: ObjectType = kindWord === 'FUNCTION' ? 'function' : 'stored_procedure';
    const idx = match.index + match[0].lastIndexOf(raw);
    const obj = registerObject(
      raw,
      type,
      'defines',
      idx,
      idx + raw.length,
      `CREATE ${kindWord}`
    );
    if (obj) primaryDefined.push(obj);
  }

  // 4. CREATE [TEMP] TABLE
  const createTableRegex = new RegExp(
    `\\bCREATE\\s+(?:OR\\s+REPLACE\\s+)?((?:GLOBAL\\s+)?(?:TEMP|TEMPORARY)\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${QUALIFIED_IDENT})`,
    'gi'
  );
  while ((match = createTableRegex.exec(masked)) !== null) {
    const isTemp = Boolean(match[1]);
    const raw = match[2];
    const idx = match.index + match[0].lastIndexOf(raw);
    const obj = registerObject(
      raw,
      isTemp ? 'temp_table' : 'table',
      'defines',
      idx,
      idx + raw.length,
      isTemp ? 'CREATE TEMP TABLE' : 'CREATE TABLE'
    );
    if (obj) primaryDefined.push(obj);
  }

  // 5. Writes: INSERT INTO / MERGE INTO / UPDATE / DELETE FROM / TRUNCATE TABLE / SELECT INTO
  const writeTargets: InspectedSqlObject[] = [];
  const writeRegexes: { regex: RegExp; detail: string }[] = [
    {
      regex: new RegExp(`\\bINSERT\\s+(?:OVERWRITE\\s+)?(?:INTO\\s+)?(${QUALIFIED_IDENT})`, 'gi'),
      detail: 'INSERT INTO',
    },
    {
      regex: new RegExp(`\\bMERGE\\s+(?:INTO\\s+)?(${QUALIFIED_IDENT})`, 'gi'),
      detail: 'MERGE INTO',
    },
    {
      regex: new RegExp(`\\bUPDATE\\s+(${QUALIFIED_IDENT})\\s+(?:SET|AS|[A-Za-z_])`, 'gi'),
      detail: 'UPDATE',
    },
    {
      regex: new RegExp(`\\bDELETE\\s+FROM\\s+(${QUALIFIED_IDENT})`, 'gi'),
      detail: 'DELETE',
    },
    {
      regex: new RegExp(`\\bTRUNCATE\\s+(?:TABLE\\s+)?(${QUALIFIED_IDENT})`, 'gi'),
      detail: 'TRUNCATE',
    },
    {
      regex: new RegExp(`\\bINTO\\s+(#${IDENT_PART}|##${IDENT_PART})`, 'gi'),
      detail: 'SELECT INTO',
    },
  ];
  for (const { regex, detail } of writeRegexes) {
    while ((match = regex.exec(masked)) !== null) {
      const raw = match[1];
      const idx = match.index + match[0].indexOf(raw);
      const obj = registerObject(raw, 'table', 'writes', idx, idx + raw.length, detail);
      if (obj) writeTargets.push(obj);
    }
  }

  // 6. Reads: FROM / JOIN
  const readSources: { obj: InspectedSqlObject; rel: string; line: number; start: number; end: number }[] = [];
  const readRegex = new RegExp(
    `\\b(FROM|(?:INNER|LEFT|RIGHT|FULL|CROSS)?\\s*(?:OUTER\\s+)?JOIN)\\s+(${QUALIFIED_IDENT})`,
    'gi'
  );
  while ((match = readRegex.exec(masked)) !== null) {
    const clause = match[1].replace(/\s+/g, ' ').trim().toUpperCase();
    const raw = match[2];
    const clean = cleanIdentifier(raw);
    if (!isValidIdentifier(clean)) continue;
    const norm = clean.toLowerCase();
    const idx = match.index + match[0].lastIndexOf(raw);
    if (cteSet.has(norm)) {
      const cteObj = objectMap.get(`cte::${norm}`);
      if (cteObj) {
        readSources.push({
          obj: cteObj,
          rel: clause,
          line: offsetToLine(lineStarts, idx),
          start: idx,
          end: idx + raw.length,
        });
      }
      continue;
    }
    const obj = registerObject(raw, 'table', 'reads', idx, idx + raw.length, clause);
    if (obj) {
      readSources.push({
        obj,
        rel: clause,
        line: offsetToLine(lineStarts, idx),
        start: idx,
        end: idx + raw.length,
      });
    }
  }

  // 7. Procedure calls: EXEC / EXECUTE / CALL
  const calledRoutines: { obj: InspectedSqlObject; line: number; start: number; end: number }[] = [];
  const callRegex = new RegExp(`\\b(?:EXEC|EXECUTE|CALL)\\s+(${QUALIFIED_IDENT})`, 'gi');
  while ((match = callRegex.exec(masked)) !== null) {
    const raw = match[1];
    const idx = match.index + match[0].lastIndexOf(raw);
    const obj = registerObject(raw, 'stored_procedure', 'calls', idx, idx + raw.length, 'EXEC / CALL');
    if (obj) {
      calledRoutines.push({
        obj,
        line: offsetToLine(lineStarts, idx),
        start: idx,
        end: idx + raw.length,
      });
    }
  }

  // 8. Schema-qualified function calls: schema.fn_name(...)
  const udfRegex = new RegExp(`\\b(${IDENT_PART}\\.${IDENT_PART})\\s*\\(`, 'g');
  while ((match = udfRegex.exec(masked)) !== null) {
    const raw = match[1];
    const clean = cleanIdentifier(raw);
    const lastSeg = clean.split('.').pop()?.toUpperCase() || '';
    if (!isValidIdentifier(clean) || BUILTIN_SQL_FUNCTIONS.has(lastSeg)) continue;
    // Skip if already registered as table/view/procedure (e.g. INSERT INTO schema.tbl (col1))
    const norm = clean.toLowerCase();
    if (
      objectMap.has(`table::${norm}`) ||
      objectMap.has(`view::${norm}`) ||
      objectMap.has(`temp_table::${norm}`) ||
      objectMap.has(`stored_procedure::${norm}`)
    ) {
      continue;
    }
    const idx = match.index;
    const obj = registerObject(raw, 'function', 'calls', idx, idx + raw.length, 'UDF Call');
    if (obj) {
      calledRoutines.push({
        obj,
        line: offsetToLine(lineStarts, idx),
        start: idx,
        end: idx + raw.length,
      });
    }
  }

  // 9. OPENQUERY(remote_server, ...)
  const openQueryRegex = /\bOPENQUERY\s*\(\s*([A-Za-z0-9_[\]".]+)\s*,/gi;
  while ((match = openQueryRegex.exec(masked)) !== null) {
    const raw = match[1];
    const idx = match.index + match[0].indexOf(raw);
    registerObject(raw, 'linked_server', 'reads', idx, idx + raw.length, 'OPENQUERY');
  }

  // 10. Build intra-script dependencies
  const dependencies: InspectedDependency[] = [];
  const depKeys = new Set<string>();
  const addDep = (
    fromObj: InspectedSqlObject,
    toObj: InspectedSqlObject,
    relationship: string,
    line: number,
    startOffset: number,
    endOffset: number
  ) => {
    if (fromObj.normalizedName === toObj.normalizedName) return;
    const k = `${fromObj.normalizedName}->${toObj.normalizedName}:${relationship}`;
    if (depKeys.has(k)) return;
    depKeys.add(k);
    dependencies.push({
      id: k,
      fromName: fromObj.name,
      fromType: fromObj.objectType,
      toName: toObj.name,
      toType: toObj.objectType,
      relationship,
      line,
      startOffset,
      endOffset,
    });
  };

  // Connect read sources → primary defined objects (views / routines) or write targets
  const targetSinks = writeTargets.length > 0 ? writeTargets : primaryDefined;
  for (const sink of targetSinks) {
    for (const src of readSources) {
      addDep(src.obj, sink, src.rel, src.line, src.start, src.end);
    }
  }

  // If a routine defines/writes to a table, link routine -> write target
  const primaryRoutines = primaryDefined.filter(
    (p) => p.objectType === 'stored_procedure' || p.objectType === 'function'
  );
  for (const routine of primaryRoutines) {
    for (const wt of writeTargets) {
      addDep(routine, wt, wt.detail || 'WRITES', wt.line, wt.startOffset, wt.endOffset);
    }
    for (const cr of calledRoutines) {
      addDep(routine, cr.obj, 'CALLS', cr.line, cr.start, cr.end);
    }
  }

  const all = Array.from(objectMap.values()).sort((a, b) => a.line - b.line);

  return {
    lineCount,
    statementCount,
    tables: all.filter((o) => o.objectType === 'table'),
    views: all.filter((o) => o.objectType === 'view'),
    procedures: all.filter((o) => o.objectType === 'stored_procedure'),
    functions: all.filter((o) => o.objectType === 'function'),
    ctes: all.filter((o) => o.objectType === 'cte'),
    tempTables: all.filter((o) => o.objectType === 'temp_table'),
    remotes: all.filter((o) => o.objectType === 'linked_server'),
    dependencies,
    definedNames,
    referencedNames,
    isAstEnriched: false,
  };
}

/**
 * Upgrades a quick client-side inspection with full backend sqlglot AST results.
 */
export function mergeQuickWithAst(
  quick: QuickSqlInspection,
  analysis: AnalyzeResponse
): QuickSqlInspection {
  const mapNode = (
    node: AnalyzeResponse['nodes'][number],
    fallbackAction: InspectedAction
  ): InspectedSqlObject => {
    const op = (node.operation || '').toUpperCase();
    let action: InspectedAction = fallbackAction;
    if (op.includes('CREATE') || op.includes('DEFINE')) action = 'defines';
    else if (op.includes('INSERT') || op.includes('MERGE') || op.includes('UPDATE') || op.includes('WRITE')) {
      action = 'writes';
    } else if (op.includes('CALL') || op.includes('EXEC')) {
      action = 'calls';
    }
    return {
      id: node.id,
      name: node.full_name || node.name,
      normalizedName: normalizeObjectKey(node.full_name || node.name),
      objectType: node.object_type,
      action,
      line: node.location?.start_line || 1,
      startOffset: node.location?.start_offset ?? 0,
      endOffset: node.location?.end_offset ?? 0,
      detail: node.operation || node.subtype || undefined,
    };
  };

  const s = analysis.summary;
  const tables = s.tables.map((n) => mapNode(n, 'reads'));
  const views = s.views.map((n) => mapNode(n, 'reads'));
  const procedures = s.stored_procedures.map((n) => mapNode(n, 'defines'));
  const functions = s.functions
    .filter((n) => n.subtype !== 'builtin')
    .map((n) => mapNode(n, 'calls'));
  const ctes = s.ctes.map((n) => mapNode(n, 'defines'));
  const tempTables = s.temp_tables.map((n) => mapNode(n, 'writes'));
  const remotes = s.linked_servers.map((n) => mapNode(n, 'reads'));

  const dependencies: InspectedDependency[] = s.dependencies.map((d) => ({
    id: d.id,
    fromName: d.from_name,
    fromType: d.from_type,
    toName: d.to_name,
    toType: d.to_type,
    relationship: d.relationship,
    line: d.location?.start_line || 1,
    startOffset: d.location?.start_offset ?? 0,
    endOffset: d.location?.end_offset ?? 0,
  }));

  const definedNames = new Set(quick.definedNames);
  const referencedNames = new Set(quick.referencedNames);
  for (const obj of [...tables, ...views, ...procedures, ...functions]) {
    if (obj.action === 'defines') definedNames.add(obj.normalizedName);
    else referencedNames.add(obj.normalizedName);
  }

  return {
    lineCount: quick.lineCount,
    statementCount: s.statement_count || quick.statementCount,
    tables,
    views,
    procedures,
    functions,
    ctes,
    tempTables,
    remotes,
    dependencies: dependencies.length > 0 ? dependencies : quick.dependencies,
    definedNames,
    referencedNames,
    isAstEnriched: true,
  };
}

/**
 * Resolves cross-script dependencies within the same project:
 * - upstream: another script in the project defines an object this script reads/calls
 * - downstream: another script in the project reads/calls an object this script defines/writes
 */
export function computeProjectCrossLinks(
  target: SavedQuery,
  projectQueries: SavedQuery[],
  inspectionsById: Map<string, QuickSqlInspection>
): CrossScriptLink[] {
  const targetInsp = inspectionsById.get(target.id);
  if (!targetInsp || !target.projectId) return [];

  const links: CrossScriptLink[] = [];
  const seen = new Set<string>();

  const findType = (insp: QuickSqlInspection, normName: string): ObjectType => {
    const all = [
      ...insp.views,
      ...insp.tables,
      ...insp.procedures,
      ...insp.functions,
      ...insp.tempTables,
      ...insp.remotes,
    ];
    return all.find((o) => o.normalizedName === normName)?.objectType || 'table';
  };

  for (const other of projectQueries) {
    if (other.id === target.id || other.projectId !== target.projectId) continue;
    const otherInsp = inspectionsById.get(other.id);
    if (!otherInsp) continue;

    // Upstream: target references something other defines
    for (const refName of targetInsp.referencedNames) {
      if (otherInsp.definedNames.has(refName)) {
        const key = `up::${other.id}::${refName}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({
            scriptId: other.id,
            scriptTitle: other.title,
            folderPath: other.folderPath || '',
            direction: 'upstream',
            objectName: refName,
            objectType: findType(otherInsp, refName),
          });
        }
      }
    }

    // Downstream: other references something target defines
    for (const defName of targetInsp.definedNames) {
      if (otherInsp.referencedNames.has(defName)) {
        const key = `down::${other.id}::${defName}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({
            scriptId: other.id,
            scriptTitle: other.title,
            folderPath: other.folderPath || '',
            direction: 'downstream',
            objectName: defName,
            objectType: findType(targetInsp, defName),
          });
        }
      }
    }
  }

  return links;
}

/**
 * Lightweight SQL token highlighter for compact card previews (fast, zero DOM overhead).
 */
export interface SqlToken {
  type: 'keyword' | 'string' | 'comment' | 'number' | 'identifier' | 'plain';
  text: string;
}

const HIGHLIGHT_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'OUTER',
  'CROSS',
  'ON',
  'AS',
  'WITH',
  'CREATE',
  'OR',
  'REPLACE',
  'ALTER',
  'TABLE',
  'VIEW',
  'MATERIALIZED',
  'PROCEDURE',
  'PROC',
  'FUNCTION',
  'RETURNS',
  'RETURN',
  'BEGIN',
  'END',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'MERGE',
  'USING',
  'GROUP',
  'BY',
  'ORDER',
  'HAVING',
  'LIMIT',
  'DISTINCT',
  'UNION',
  'ALL',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'AND',
  'NOT',
  'IN',
  'IS',
  'NULL',
  'PRIMARY',
  'KEY',
  'FOREIGN',
  'REFERENCES',
  'EXEC',
  'EXECUTE',
  'CALL',
  'LANGUAGE',
  'DECLARE',
  'TEMP',
  'TEMPORARY',
]);

export function tokenizeSqlLine(line: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  const regex =
    /(--.*$)|('(?:''|[^'])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][A-Za-z0-9_$]*\b)/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(line)) !== null) {
    if (m.index > lastIndex) {
      tokens.push({ type: 'plain', text: line.slice(lastIndex, m.index) });
    }
    if (m[1]) {
      tokens.push({ type: 'comment', text: m[1] });
    } else if (m[2]) {
      tokens.push({ type: 'string', text: m[2] });
    } else if (m[3]) {
      tokens.push({ type: 'number', text: m[3] });
    } else if (m[4]) {
      const upper = m[4].toUpperCase();
      tokens.push({
        type: HIGHLIGHT_KEYWORDS.has(upper) ? 'keyword' : 'identifier',
        text: m[4],
      });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: 'plain', text: line.slice(lastIndex) });
  }

  return tokens;
}
