export type ObjectType =
  | 'table'
  | 'view'
  | 'temp_table'
  | 'cte'
  | 'subquery'
  | 'stored_procedure'
  | 'function'
  | 'linked_server'
  | 'result_set';

export type EdgeKind =
  | 'join'
  | 'data_flow'
  | 'dependency'
  | 'remote_source'
  | 'call'
  | 'contains';

export interface SourceLocation {
  start_line: number;
  start_col: number;
  end_line: number;
  end_col: number;
  start_offset: number;
  end_offset: number;
  sql_snippet: string;
}

export interface ColumnSourceRef {
  node_id: string;
  column: string;
}

export interface ColumnItem {
  id: string;
  name: string;
  alias?: string | null;
  data_type?: string | null;
  expression?: string | null;
  owner_id?: string | null;
  owner_name?: string | null;
  source_table?: string | null;
  source_column?: string | null;
  source_refs?: ColumnSourceRef[];
  roles: string[];
  is_computed: boolean;
  is_wildcard: boolean;
  location?: SourceLocation | null;
}

export interface DiagramNodeData {
  id: string;
  object_type: ObjectType;
  name: string;
  full_name: string;
  alias?: string | null;
  aliases: string[];
  origin: string;
  server?: string | null;
  database?: string | null;
  schema_name?: string | null;
  parent_object?: string | null;
  operation?: string | null;
  subtype?: string | null;
  columns: ColumnItem[];
  metadata: Record<string, unknown>;
  location: SourceLocation;
}

export interface DiagramEdgeData {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  label: string;
  join_type?: string | null;
  condition?: string | null;
  source_columns: string[];
  target_columns: string[];
  location: SourceLocation;
}

export interface AliasRecord {
  alias: string;
  target_id: string;
  target_name: string;
  target_type: string;
  scope?: string | null;
  location: SourceLocation;
}

export interface DependencyRecord {
  id: string;
  from_id: string;
  from_name: string;
  from_type: ObjectType;
  to_id: string;
  to_name: string;
  to_type: ObjectType;
  relationship: string;
  detail?: string | null;
  location: SourceLocation;
}

export interface DiagnosticMessage {
  severity: 'info' | 'warning' | 'error';
  message: string;
  line?: number | null;
  col?: number | null;
  snippet?: string | null;
}

export interface SummaryInventory {
  statement_count: number;
  databases: string[];
  schemas: string[];
  tables: DiagramNodeData[];
  views: DiagramNodeData[];
  temp_tables: DiagramNodeData[];
  ctes: DiagramNodeData[];
  subqueries: DiagramNodeData[];
  stored_procedures: DiagramNodeData[];
  functions: DiagramNodeData[];
  linked_servers: DiagramNodeData[];
  columns: ColumnItem[];
  aliases: AliasRecord[];
  joins: DiagramEdgeData[];
  dependencies: DependencyRecord[];
  counts: Record<string, number>;
}

export interface DialectInfo {
  id: string;
  name: string;
  vendor: string;
  sqlglot_dialect: string;
  description: string;
  features: string[];
}

export interface AnalyzeResponse {
  dialect: DialectInfo;
  filename?: string | null;
  execution_ms: number;
  nodes: DiagramNodeData[];
  edges: DiagramEdgeData[];
  summary: SummaryInventory;
  diagnostics: DiagnosticMessage[];
}

export interface SampleQuery {
  id: string;
  title: string;
  dialect: string;
  description: string;
  highlights: string[];
  sql: string;
}

export interface HoverInspectorInfo {
  kind: 'node' | 'column' | 'edge';
  objectTypeLabel: string;
  subtypeLabel?: string | null;
  name: string;
  fullName?: string;
  alias?: string | null;
  origin: string;
  extraDetail?: string | null;
  location: SourceLocation;
  x: number;
  y: number;
}
