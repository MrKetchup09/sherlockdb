"""Pydantic data models for Sherlock DB static SQL analysis."""

from __future__ import annotations

from enum import Enum
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class ObjectType(str, Enum):
    TABLE = "table"
    VIEW = "view"
    TEMP_TABLE = "temp_table"
    CTE = "cte"
    SUBQUERY = "subquery"
    STORED_PROCEDURE = "stored_procedure"
    FUNCTION = "function"
    LINKED_SERVER = "linked_server"
    RESULT_SET = "result_set"


class EdgeKind(str, Enum):
    JOIN = "join"
    DATA_FLOW = "data_flow"
    DEPENDENCY = "dependency"
    REMOTE_SOURCE = "remote_source"
    CALL = "call"
    CONTAINS = "contains"


class SourceLocation(BaseModel):
    start_line: int = Field(..., description="1-based start line in SQL source")
    start_col: int = Field(..., description="1-based start column in SQL source")
    end_line: int = Field(..., description="1-based end line in SQL source")
    end_col: int = Field(..., description="1-based end column in SQL source")
    start_offset: int = Field(..., description="0-based character start offset")
    end_offset: int = Field(..., description="0-based character end offset")
    sql_snippet: str = Field(..., description="Exact SQL fragment from the source")


class ColumnSourceRef(BaseModel):
    """Exact upstream origin of a column: owning diagram node + column name."""

    node_id: str
    column: str


class ColumnItem(BaseModel):
    id: str
    name: str
    alias: Optional[str] = None
    data_type: Optional[str] = None
    expression: Optional[str] = None
    owner_id: Optional[str] = None
    owner_name: Optional[str] = None
    source_table: Optional[str] = None
    source_column: Optional[str] = None
    source_refs: list[ColumnSourceRef] = Field(default_factory=list)
    roles: list[str] = Field(default_factory=list)  # SELECT, JOIN, WHERE, GROUP_BY, ORDER_BY, WRITE, DDL
    is_computed: bool = False
    is_wildcard: bool = False
    location: Optional[SourceLocation] = None


class DiagramNode(BaseModel):
    id: str
    object_type: ObjectType
    name: str
    full_name: str
    alias: Optional[str] = None
    aliases: list[str] = Field(default_factory=list)
    origin: str = Field(..., description="Human-readable origin (e.g. server/db/schema or parent scope)")
    server: Optional[str] = None
    database: Optional[str] = None
    schema_name: Optional[str] = None
    parent_object: Optional[str] = None
    operation: Optional[str] = None  # SELECT, INSERT, UPDATE, MERGE, DELETE, CREATE, EXEC, etc.
    subtype: Optional[str] = None  # e.g. LOCAL_TEMP, GLOBAL_TEMP, TABLE_VARIABLE, DB_LINK, MATERIALIZED_VIEW, TVF, SCALAR_FN
    columns: list[ColumnItem] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    location: SourceLocation


class DiagramEdge(BaseModel):
    id: str
    source: str
    target: str
    kind: EdgeKind
    label: str
    join_type: Optional[str] = None  # INNER JOIN, LEFT JOIN, CROSS APPLY, LATERAL, etc.
    condition: Optional[str] = None
    source_columns: list[str] = Field(default_factory=list)
    target_columns: list[str] = Field(default_factory=list)
    location: SourceLocation


class AliasRecord(BaseModel):
    alias: str
    target_id: str
    target_name: str
    target_type: str  # table, cte, subquery, column, view, temp_table
    scope: Optional[str] = None
    location: SourceLocation


class DependencyRecord(BaseModel):
    id: str
    from_id: str
    from_name: str
    from_type: ObjectType
    to_id: str
    to_name: str
    to_type: ObjectType
    relationship: str  # READS_FROM, JOINS_WITH, WRITES_TO, CALLS, USES_REMOTE, DEFINES
    detail: Optional[str] = None
    location: SourceLocation


class DiagnosticMessage(BaseModel):
    severity: Literal["info", "warning", "error"]
    message: str
    line: Optional[int] = None
    col: Optional[int] = None
    snippet: Optional[str] = None


class SummaryInventory(BaseModel):
    statement_count: int = 0
    databases: list[str] = Field(default_factory=list)
    schemas: list[str] = Field(default_factory=list)
    tables: list[DiagramNode] = Field(default_factory=list)
    views: list[DiagramNode] = Field(default_factory=list)
    temp_tables: list[DiagramNode] = Field(default_factory=list)
    ctes: list[DiagramNode] = Field(default_factory=list)
    subqueries: list[DiagramNode] = Field(default_factory=list)
    stored_procedures: list[DiagramNode] = Field(default_factory=list)
    functions: list[DiagramNode] = Field(default_factory=list)
    linked_servers: list[DiagramNode] = Field(default_factory=list)
    columns: list[ColumnItem] = Field(default_factory=list)
    aliases: list[AliasRecord] = Field(default_factory=list)
    joins: list[DiagramEdge] = Field(default_factory=list)
    dependencies: list[DependencyRecord] = Field(default_factory=list)
    counts: dict[str, int] = Field(default_factory=dict)


class DialectInfo(BaseModel):
    id: str
    name: str
    vendor: str
    sqlglot_dialect: str
    description: str
    features: list[str]


class AnalyzeRequest(BaseModel):
    sql: str = Field(
        ...,
        min_length=1,
        max_length=5_000_000,
        description="Raw SQL source code to analyze statically (max 5M chars)",
    )
    dialect: str = Field(
        default="tsql",
        min_length=1,
        max_length=64,
        description="Selected database engine dialect ID",
    )
    filename: Optional[str] = Field(
        default=None,
        max_length=255,
        description="Optional filename for context",
    )


class AnalyzeResponse(BaseModel):
    dialect: DialectInfo
    filename: Optional[str] = None
    execution_ms: float
    nodes: list[DiagramNode]
    edges: list[DiagramEdge]
    summary: SummaryInventory
    diagnostics: list[DiagnosticMessage] = Field(default_factory=list)


class SampleQuery(BaseModel):
    id: str
    title: str
    dialect: str
    description: str
    highlights: list[str]
    sql: str
