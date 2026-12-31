"""SQL Server (T-SQL) specialized static analysis dialect plugin."""

from __future__ import annotations

import re
from typing import Optional

from app.analyzer.source_map import SourceMap, split_sql_statements_with_offsets
from app.dialects.base import (
    BaseDialectPlugin,
    ExtractedProceduralArtifact,
    PreAnalysisBundle,
    SqlStatementUnit,
    TableClassification,
)
from app.models.schema import ObjectType


class TSqlDialectPlugin(BaseDialectPlugin):
    dialect_id = "tsql"
    display_name = "SQL Server (T-SQL)"
    vendor = "Microsoft"
    sqlglot_dialect = "tsql"
    default_schema = "dbo"
    description = "Microsoft SQL Server & Azure SQL static analyzer (T-SQL, Linked Servers, #Temp, @TableVars, SPs, APPLY)"
    features = [
        "4-Part Linked Servers",
        "OPENQUERY / OPENROWSET",
        "#Local & ##Global Temp Tables",
        "@Table Variables",
        "Stored Procedures & EXEC",
        "CROSS / OUTER APPLY",
        "CTEs & MERGE",
    ]
    extra_builtins = {
        "ISNULL", "DATEADD", "DATEDIFF", "DATEPART", "DATENAME", "GETDATE", "GETUTCDATE",
        "SYSDATETIME", "NEWID", "SCOPE_IDENTITY", "OBJECT_ID", "CHARINDEX", "STUFF",
        "QUOTENAME", "EOMONTH", "IIF", "CHOOSE", "FORMAT", "STRING_SPLIT", "OPENJSON",
        "JSON_VALUE", "JSON_QUERY", "CHECKSUM", "BINARY_CHECKSUM", "HASHBYTES", "XACT_STATE",
        "ERROR_MESSAGE", "ERROR_NUMBER", "ERROR_LINE", "SUSER_SNAME", "HOST_NAME", "APP_NAME",
    }

    _GO_RE = re.compile(r"^[ \t]*GO(?:\s+\d+)?[ \t]*(?:--[^\n]*)?$", flags=re.IGNORECASE | re.MULTILINE)

    _PROC_HEADER_RE = re.compile(
        r"^\s*(CREATE(?:\s+OR\s+ALTER)?|ALTER)\s+(PROC(?:EDURE)?|FUNCTION)\s+([^\s(;]+)",
        flags=re.IGNORECASE,
    )

    _TABLE_VAR_RE = re.compile(
        r"\bDECLARE\s+(@[A-Za-z0-9_]+)\s+TABLE\s*\(",
        flags=re.IGNORECASE,
    )

    _EXEC_RE = re.compile(
        r"(?:^|[\s;])(?:EXEC|EXECUTE)\s+(?:@[A-Za-z0-9_]+\s*=\s*)?((?:\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$#]*)(?:\.(?:\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$#]*)){0,3})",
        flags=re.IGNORECASE,
    )

    _OPENQUERY_RE = re.compile(
        r"\bOPENQUERY\s*\(\s*(\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$-]*)\s*,\s*N?'((?:''|[^'])*)'\s*\)",
        flags=re.IGNORECASE,
    )

    _LINKED_SP_ADD_RE = re.compile(
        r"\bsp_addlinkedserver\s+(?:@server\s*=\s*)?N?'([^']+)'",
        flags=re.IGNORECASE,
    )

    def split_batches(self, sql: str) -> list[tuple[str, int]]:
        batches: list[tuple[str, int]] = []
        last_pos = 0
        for m in self._GO_RE.finditer(sql):
            chunk = sql[last_pos : m.start()]
            if chunk.strip():
                batches.append((chunk, last_pos))
            last_pos = m.end()
        tail = sql[last_pos:]
        if tail.strip():
            batches.append((tail, last_pos))
        return batches or [(sql, 0)]

    def _inspect_statement(
        self,
        stmt_sql: str,
        stmt_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: Optional[str] = None,
    ) -> None:
        # 1. Detect sp_addlinkedserver
        for m_ls in self._LINKED_SP_ADD_RE.finditer(stmt_sql):
            srv = self.clean_ident(m_ls.group(1))
            bundle.declared_linked_servers.add(srv.lower())
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=srv,
                    full_name=srv,
                    origin="SQL Server Linked Server Definition",
                    operation="sp_addlinkedserver",
                    server=srv,
                    subtype="LINKED_SERVER",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset + m_ls.start(), stmt_offset + m_ls.end()),
                )
            )

        # 2. Detect DECLARE @var TABLE (...)
        for m_tv in self._TABLE_VAR_RE.finditer(stmt_sql):
            var_name = m_tv.group(1)
            bundle.declared_temps.add(var_name.lower())
            # Capture balanced parentheses for table variable definition
            open_p = stmt_sql.find("(", m_tv.end() - 1)
            end_p = self._find_matching_paren(stmt_sql, open_p) if open_p != -1 else m_tv.end()
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.TEMP_TABLE,
                    name=var_name,
                    full_name=var_name,
                    origin=f"Table Variable ({parent_object or 'Batch Scope'})",
                    operation="DECLARE TABLE",
                    subtype="TABLE_VARIABLE",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset + m_tv.start(), stmt_offset + end_p + 1),
                )
            )

        # 3. Detect OPENQUERY(LinkedServer, 'SELECT ...')
        for m_oq in self._OPENQUERY_RE.finditer(stmt_sql):
            srv = self.clean_ident(m_oq.group(1))
            inner_raw = m_oq.group(2)
            inner_start_in_stmt = m_oq.start(2)
            bundle.declared_linked_servers.add(srv.lower())
            oq_loc = source_map.location(stmt_offset + m_oq.start(), stmt_offset + m_oq.end())
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=srv,
                    full_name=srv,
                    origin="T-SQL OPENQUERY Linked Server",
                    operation="OPENQUERY",
                    server=srv,
                    subtype="OPENQUERY",
                    parent_object=parent_object,
                    location=oq_loc,
                )
            )
            if inner_raw.strip():
                # Unescape doubled single quotes while keeping approximate offset alignment
                unescaped = inner_raw.replace("''", "' ")
                bundle.statements.append(
                    SqlStatementUnit(
                        sql=unescaped,
                        base_offset=stmt_offset + inner_start_in_stmt,
                        parent_object=parent_object,
                        remote_server=srv,
                    )
                )

        # 4. Detect CREATE / ALTER PROCEDURE or FUNCTION wrapper
        m_proc = self._PROC_HEADER_RE.match(stmt_sql)
        if m_proc:
            op = re.sub(r"\s+", " ", m_proc.group(1).upper())
            kind_kw = m_proc.group(2).upper()
            raw_target = m_proc.group(3)
            db, schema, obj_name = self.split_qualified_name(raw_target)
            schema = schema or self.default_schema
            full_name = ".".join(p for p in (db, schema, obj_name) if p)
            obj_type = (
                ObjectType.STORED_PROCEDURE if kind_kw.startswith("PROC") else ObjectType.FUNCTION
            )
            origin = " · ".join(
                p for p in (f"DB: {db}" if db else None, f"Schema: {schema}") if p
            )
            # Header snippet or full procedure location
            full_loc = source_map.location(stmt_offset, stmt_offset + len(stmt_sql))
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=obj_type,
                    name=obj_name,
                    full_name=full_name,
                    origin=origin,
                    operation=op,
                    database=db,
                    schema_name=schema,
                    subtype="STORED_PROCEDURE" if obj_type == ObjectType.STORED_PROCEDURE else "USER_FUNCTION",
                    parent_object=parent_object,
                    location=full_loc,
                )
            )

            # Extract body after top-level `AS` (and optional `BEGIN ... END` or `RETURN (...)`)
            body_offset_local = self._find_routine_body_offset(stmt_sql, m_proc.end())
            if body_offset_local is not None:
                body_sql = stmt_sql[body_offset_local:]
                # Strip outer BEGIN ... END if wrapping the body
                stripped_body, delta = self._strip_outer_begin_end(body_sql)
                abs_body_offset = stmt_offset + body_offset_local + delta
                for sub_sql, sub_off in split_sql_statements_with_offsets(stripped_body, abs_body_offset):
                    self._scan_exec_calls(sub_sql, sub_off, source_map, bundle, parent_object=full_name)
                    super()._inspect_statement(sub_sql, sub_off, source_map, bundle, parent_object=full_name)
                return

        # 5. Detect EXEC / EXECUTE procedure calls in regular statements
        self._scan_exec_calls(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object)
        super()._inspect_statement(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object)

    def _scan_exec_calls(
        self,
        stmt_sql: str,
        stmt_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: Optional[str],
    ) -> None:
        for m_ex in self._EXEC_RE.finditer(stmt_sql):
            raw_sp = m_ex.group(1)
            cleaned = self.clean_ident(raw_sp)
            if not cleaned or cleaned.upper() in ("SP_EXECUTESQL", "SP_ADDLINKEDSERVER"):
                continue
            parts = [p for p in cleaned.split(".") if p]
            srv: Optional[str] = None
            db: Optional[str] = None
            schema: Optional[str] = None
            sp_name = parts[-1]
            if len(parts) == 4:
                srv, db, schema, sp_name = parts
            elif len(parts) == 3:
                db, schema, sp_name = parts
            elif len(parts) == 2:
                schema, sp_name = parts
            else:
                schema = self.default_schema

            # Capture full EXEC line up to newline or semicolon
            line_end = len(stmt_sql)
            for sep in (";", "\n"):
                idx = stmt_sql.find(sep, m_ex.start(1))
                if idx != -1:
                    line_end = min(line_end, idx)
            loc = source_map.location(stmt_offset + m_ex.start(), stmt_offset + line_end)

            if srv:
                bundle.declared_linked_servers.add(srv.lower())
                bundle.artifacts.append(
                    ExtractedProceduralArtifact(
                        object_type=ObjectType.LINKED_SERVER,
                        name=srv,
                        full_name=srv,
                        origin="4-Part Linked Server Remote RPC",
                        operation="REMOTE EXEC",
                        server=srv,
                        subtype="LINKED_SERVER",
                        parent_object=parent_object,
                        location=loc,
                    )
                )

            full_sp = ".".join(p for p in (srv, db, schema, sp_name) if p)
            origin_parts = [
                f"Linked Server: {srv}" if srv else None,
                f"DB: {db}" if db else None,
                f"Schema: {schema}" if schema else None,
            ]
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.STORED_PROCEDURE,
                    name=sp_name,
                    full_name=full_sp,
                    origin=" · ".join(p for p in origin_parts if p) or "Schema: dbo",
                    operation="EXEC",
                    server=srv,
                    database=db,
                    schema_name=schema,
                    subtype="PROCEDURE_CALL",
                    parent_object=parent_object,
                    location=loc,
                )
            )

    def classify_table(
        self,
        catalog: Optional[str],
        db: Optional[str],
        table_name: str,
        dblink: Optional[str],
        bundle: PreAnalysisBundle,
    ) -> TableClassification:
        raw_tbl = table_name.strip().strip("[]\"")
        clean_cat = self.clean_ident(catalog) if catalog else None
        clean_db = self.clean_ident(db) if db else None

        # Check T-SQL #temp, ##global_temp, @table_var, or tempdb..#temp
        if raw_tbl.startswith("##"):
            return TableClassification(
                object_type=ObjectType.TEMP_TABLE,
                name=raw_tbl,
                full_name=raw_tbl,
                origin="tempdb · Global Temporary Table (##)",
                database="tempdb",
                schema_name="dbo",
                subtype="GLOBAL_TEMP_TABLE",
            )
        if raw_tbl.startswith("#") or (clean_cat and clean_cat.lower() == "tempdb"):
            return TableClassification(
                object_type=ObjectType.TEMP_TABLE,
                name=raw_tbl,
                full_name=raw_tbl,
                origin="tempdb · Local Temporary Table (#)",
                database="tempdb",
                schema_name=clean_db or "dbo",
                subtype="LOCAL_TEMP_TABLE",
            )
        if raw_tbl.startswith("@"):
            return TableClassification(
                object_type=ObjectType.TEMP_TABLE,
                name=raw_tbl,
                full_name=raw_tbl,
                origin="T-SQL Table Variable (@)",
                subtype="TABLE_VARIABLE",
            )

        # Check 4-part Linked Server name (catalog may carry "LinkedServer.Database")
        server: Optional[str] = self.clean_ident(dblink) if dblink else None
        database: Optional[str] = clean_cat
        schema_name: Optional[str] = clean_db or (self.default_schema if database else None)

        if clean_cat and "." in clean_cat:
            c_parts = [p for p in clean_cat.split(".") if p]
            if len(c_parts) >= 2:
                server = c_parts[0]
                database = c_parts[1]

        return self._finalize_tsql_classification(server, database, schema_name, raw_tbl, bundle)

    def _finalize_tsql_classification(
        self,
        server: Optional[str],
        database: Optional[str],
        schema_name: Optional[str],
        clean_tbl: str,
        bundle: PreAnalysisBundle,
    ) -> TableClassification:
        low_tbl = clean_tbl.lower()
        is_temp = low_tbl in bundle.declared_temps
        is_view = low_tbl in bundle.declared_views or low_tbl.startswith(("vw_", "v_"))

        eff_schema = schema_name or self.default_schema
        parts = [p for p in (server, database, eff_schema, clean_tbl) if p]
        full_name = ".".join(parts)

        origin_parts = []
        if server:
            origin_parts.append(f"Linked Server: {server}")
        if database:
            origin_parts.append(f"DB: {database}")
        origin_parts.append(f"Schema: {eff_schema}")
        origin = " · ".join(origin_parts)

        if is_temp:
            return TableClassification(
                object_type=ObjectType.TEMP_TABLE,
                name=clean_tbl,
                full_name=full_name,
                origin="tempdb · Temporary Table",
                database=database or "tempdb",
                schema_name=eff_schema,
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
                schema_name=eff_schema,
                subtype="VIEW",
            )

        return TableClassification(
            object_type=ObjectType.TABLE,
            name=clean_tbl,
            full_name=full_name,
            origin=origin,
            server=server,
            database=database,
            schema_name=eff_schema,
        )

    @staticmethod
    def _find_matching_paren(text: str, open_idx: int) -> int:
        depth = 0
        for i in range(open_idx, len(text)):
            if text[i] == "(":
                depth += 1
            elif text[i] == ")":
                depth -= 1
                if depth == 0:
                    return i
        return len(text) - 1

    @staticmethod
    def _find_routine_body_offset(stmt_sql: str, search_from: int) -> Optional[int]:
        """Finds top-level `AS` keyword introducing the T-SQL procedure/function body."""
        depth = 0
        i = search_from
        n = len(stmt_sql)
        word_re = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
        while i < n:
            ch = stmt_sql[i]
            if ch == "-" and i + 1 < n and stmt_sql[i + 1] == "-":
                nl = stmt_sql.find("\n", i + 2)
                i = n if nl == -1 else nl + 1
                continue
            if ch == "/" and i + 1 < n and stmt_sql[i + 1] == "*":
                ec = stmt_sql.find("*/", i + 2)
                i = n if ec == -1 else ec + 2
                continue
            if ch == "'":
                i += 1
                while i < n and stmt_sql[i] != "'":
                    i += 1
                i += 1
                continue
            if ch == "(":
                depth += 1
                i += 1
                continue
            if ch == ")":
                depth = max(0, depth - 1)
                i += 1
                continue
            if depth == 0 and ch.isalpha():
                m = word_re.match(stmt_sql, i)
                if m:
                    if m.group(0).upper() == "AS":
                        return m.end()
                    i = m.end()
                    continue
            i += 1
        return None

    @staticmethod
    def _strip_outer_begin_end(body_sql: str) -> tuple[str, int]:
        m_b = re.match(r"^\s*BEGIN\b", body_sql, flags=re.IGNORECASE)
        if not m_b:
            # Handle inline TVF: RETURN ( SELECT ... )
            m_ret = re.match(r"^\s*RETURN\s*\(", body_sql, flags=re.IGNORECASE)
            if m_ret:
                close_p = body_sql.rfind(")")
                if close_p > m_ret.end():
                    return body_sql[m_ret.end() : close_p], m_ret.end()
            return body_sql, 0
        start_delta = m_b.end()
        trimmed = body_sql[start_delta:]
        m_e = re.search(r"\bEND\s*;?\s*$", trimmed, flags=re.IGNORECASE)
        if m_e:
            trimmed = trimmed[: m_e.start()]
        return trimmed, start_delta
