"""Base interface and shared data structures for specialized SQL dialect plugins."""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Optional

from app.analyzer.source_map import SourceMap, split_sql_statements_with_offsets
from app.models.schema import DialectInfo, ObjectType, SourceLocation


@dataclass
class ExtractedProceduralArtifact:
    """Represents a dialect-specific object or procedural wrapper discovered before/around AST parsing."""

    object_type: ObjectType
    name: str
    full_name: str
    origin: str
    operation: str  # CREATE, ALTER, EXEC, CALL, DECLARE, OPENQUERY, DBLINK, etc.
    location: SourceLocation
    server: Optional[str] = None
    database: Optional[str] = None
    schema_name: Optional[str] = None
    subtype: Optional[str] = None
    parent_object: Optional[str] = None
    linked_target: Optional[str] = None
    metadata: dict[str, str] = field(default_factory=dict)


@dataclass
class SqlStatementUnit:
    """A single executable/analyzable SQL statement with exact offset in the original script."""

    sql: str
    base_offset: int
    parent_object: Optional[str] = None  # e.g., enclosing Stored Procedure / Function / Package
    remote_server: Optional[str] = None  # e.g., inner SQL inside OPENQUERY(LinkedSrv, '...')


@dataclass
class PreAnalysisBundle:
    """Result of dialect-specific preprocessing prior to SQLGlot AST extraction."""

    statements: list[SqlStatementUnit] = field(default_factory=list)
    artifacts: list[ExtractedProceduralArtifact] = field(default_factory=list)
    declared_temps: set[str] = field(default_factory=set)
    declared_views: set[str] = field(default_factory=set)
    declared_linked_servers: set[str] = field(default_factory=set)
    federated_tables: dict[str, str] = field(default_factory=dict)  # table_lower -> remote_server_name


@dataclass
class TableClassification:
    object_type: ObjectType
    name: str
    full_name: str
    origin: str
    server: Optional[str] = None
    database: Optional[str] = None
    schema_name: Optional[str] = None
    subtype: Optional[str] = None


COMMON_BUILTIN_FUNCTIONS: set[str] = {
    # Aggregates
    "COUNT", "COUNT_BIG", "SUM", "AVG", "MIN", "MAX", "STRING_AGG", "LISTAGG", "GROUP_CONCAT",
    "ARRAY_AGG", "JSON_AGG", "JSONB_AGG", "BOOL_AND", "BOOL_OR", "STDDEV", "VARIANCE", "ANY_VALUE",
    # Window / Analytic
    "ROW_NUMBER", "RANK", "DENSE_RANK", "NTILE", "LAG", "LEAD", "FIRST_VALUE", "LAST_VALUE",
    "NTH_VALUE", "CUME_DIST", "PERCENT_RANK", "PERCENTILE_CONT", "PERCENTILE_DISC",
    # Null / Conditional
    "COALESCE", "NULLIF", "ISNULL", "NVL", "NVL2", "IFNULL", "IIF", "IF", "DECODE", "GREATEST", "LEAST",
    # Type / Conversion
    "CAST", "TRY_CAST", "SAFE_CAST", "CONVERT", "TRY_CONVERT", "PARSE", "TRY_PARSE",
    "TO_CHAR", "TO_DATE", "TO_TIMESTAMP", "TO_NUMBER", "FORMAT",
    # String
    "CONCAT", "CONCAT_WS", "SUBSTRING", "SUBSTR", "LEFT", "RIGHT", "LEN", "LENGTH", "CHAR_LENGTH",
    "TRIM", "LTRIM", "RTRIM", "UPPER", "LOWER", "INITCAP", "REPLACE", "REGEXP_REPLACE",
    "REGEXP_LIKE", "REGEXP_SUBSTR", "CHARINDEX", "INSTR", "POSITION", "SPLIT_PART", "REVERSE",
    "LPAD", "RPAD", "STUFF", "QUOTENAME",
    # Date / Time
    "GETDATE", "GETUTCDATE", "SYSDATETIME", "SYSDATE", "SYSTIMESTAMP", "NOW", "CURRENT_TIMESTAMP",
    "CURRENT_DATE", "CURRENT_TIME", "DATEADD", "DATEDIFF", "DATEPART", "DATENAME", "DATETRUNC",
    "DATE_TRUNC", "DATE_ADD", "DATE_SUB", "DATE_DIFF", "EXTRACT", "YEAR", "MONTH", "DAY",
    "EOMONTH", "ADD_MONTHS", "MONTHS_BETWEEN", "TRUNC", "AGE", "MAKE_DATE",
    # Math
    "ABS", "ROUND", "CEIL", "CEILING", "FLOOR", "POWER", "POW", "SQRT", "EXP", "LN", "LOG",
    "LOG10", "MOD", "SIGN", "RAND", "RANDOM",
    # JSON / XML / System
    "JSON_VALUE", "JSON_QUERY", "JSON_EXTRACT", "JSON_EXTRACT_SCALAR", "JSON_OBJECT", "JSON_ARRAY",
    "OPENJSON", "PARSE_JSON", "OBJECT_ID", "SCOPE_IDENTITY", "NEWID", "GEN_RANDOM_UUID", "UUID",
    "USER", "CURRENT_USER", "SESSION_USER", "SYSTEM_USER", "DB_NAME", "SUSER_SNAME",
}


class BaseDialectPlugin:
    """Extensible base class for SQL database engine dialect plugins."""

    dialect_id: str = "ansi"
    display_name: str = "ANSI SQL"
    vendor: str = "ISO / ANSI"
    sqlglot_dialect: str = ""
    default_schema: str = "public"
    description: str = "Standard ANSI SQL static parser"
    features: list[str] = ["CTEs", "JOINs", "Subqueries", "Window Functions", "DDL/DML"]
    extra_builtins: set[str] = set()

    def info(self) -> DialectInfo:
        return DialectInfo(
            id=self.dialect_id,
            name=self.display_name,
            vendor=self.vendor,
            sqlglot_dialect=self.sqlglot_dialect or "postgres",
            description=self.description,
            features=self.features,
        )

    def split_batches(self, sql: str) -> list[tuple[str, int]]:
        """Splits script-level batch separators (e.g. T-SQL GO, MySQL DELIMITER, Oracle /)."""
        return [(sql, 0)]

    def preprocess(self, sql: str, source_map: SourceMap) -> PreAnalysisBundle:
        """Splits batches & statements and extracts procedural headers / inner SQL blocks."""
        bundle = PreAnalysisBundle()
        for batch_sql, batch_offset in self.split_batches(sql):
            for stmt_sql, stmt_offset in split_sql_statements_with_offsets(batch_sql, batch_offset):
                self._inspect_statement(stmt_sql, stmt_offset, source_map, bundle)
        return bundle

    def _inspect_statement(
        self,
        stmt_sql: str,
        stmt_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: Optional[str] = None,
    ) -> None:
        """Default statement inspection; subclasses enrich with procedural/remote extraction."""
        # Track standard CREATE [TEMP|TEMPORARY] TABLE and CREATE [MATERIALIZED] VIEW
        m_temp = re.match(
            r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:GLOBAL\s+|LOCAL\s+)?TEMP(?:ORARY)?\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(;]+)",
            stmt_sql,
            flags=re.IGNORECASE,
        )
        if m_temp:
            raw_name = self.clean_ident(m_temp.group(1))
            bundle.declared_temps.add(raw_name.split(".")[-1].lower())

        m_view = re.match(
            r"^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:ALTER\s+)?(?:FORCE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(;]+)",
            stmt_sql,
            flags=re.IGNORECASE,
        )
        if m_view:
            raw_name = self.clean_ident(m_view.group(1))
            bundle.declared_views.add(raw_name.split(".")[-1].lower())

        bundle.statements.append(
            SqlStatementUnit(sql=stmt_sql, base_offset=stmt_offset, parent_object=parent_object)
        )

    def classify_table(
        self,
        catalog: Optional[str],
        db: Optional[str],
        table_name: str,
        dblink: Optional[str],
        bundle: PreAnalysisBundle,
    ) -> TableClassification:
        """Classifies a table identifier into TABLE, VIEW, TEMP_TABLE, or remote LINKED_SERVER table."""
        clean_cat = self.clean_ident(catalog) if catalog else None
        clean_db = self.clean_ident(db) if db else None
        clean_tbl = self.clean_ident(table_name)
        clean_link = self.clean_ident(dblink) if dblink else None

        low_tbl = clean_tbl.lower()
        is_temp = low_tbl in bundle.declared_temps
        is_view = low_tbl in bundle.declared_views or low_tbl.startswith(("vw_", "v_"))

        server: Optional[str] = clean_link or bundle.federated_tables.get(low_tbl)
        database: Optional[str] = clean_cat
        schema_name: Optional[str] = clean_db

        parts = [p for p in (database, schema_name, clean_tbl) if p]
        full_name = ".".join(parts)
        if server:
            full_name = f"{full_name}@{server}" if clean_link else f"{server}.{full_name}"

        origin_parts = []
        if server:
            origin_parts.append(f"Linked/Remote: {server}")
        if database:
            origin_parts.append(f"DB: {database}")
        if schema_name:
            origin_parts.append(f"Schema: {schema_name}")
        origin = " · ".join(origin_parts) if origin_parts else f"Schema: {self.default_schema} (default)"

        if is_temp:
            return TableClassification(
                object_type=ObjectType.TEMP_TABLE,
                name=clean_tbl,
                full_name=full_name,
                origin="Temporary Session Scope",
                database=database,
                schema_name=schema_name,
                subtype="TEMPORARY_TABLE",
            )

        if is_view:
            return TableClassification(
                object_type=ObjectType.VIEW,
                name=clean_tbl,
                full_name=full_name,
                origin=origin,
                server=server,
                database=database,
                schema_name=schema_name,
                subtype="VIEW",
            )

        return TableClassification(
            object_type=ObjectType.TABLE,
            name=clean_tbl,
            full_name=full_name,
            origin=origin,
            server=server,
            database=database,
            schema_name=schema_name,
        )

    def is_builtin_function(self, func_name: str) -> bool:
        base = self.clean_ident(func_name).split(".")[-1].upper()
        return base in COMMON_BUILTIN_FUNCTIONS or base in self.extra_builtins

    @staticmethod
    def clean_ident(raw: Optional[str]) -> str:
        if not raw:
            return ""
        parts = [p.strip().strip("[]\"`") for p in raw.split(".")]
        return ".".join(p for p in parts if p)

    @staticmethod
    def split_qualified_name(raw: str) -> tuple[Optional[str], Optional[str], str]:
        cleaned = BaseDialectPlugin.clean_ident(raw)
        parts = [p for p in cleaned.split(".") if p]
        if len(parts) >= 3:
            return parts[-3], parts[-2], parts[-1]
        if len(parts) == 2:
            return None, parts[0], parts[1]
        return None, None, parts[0] if parts else raw.strip()
