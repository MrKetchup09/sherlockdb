"""PostgreSQL specialized static analysis dialect plugin."""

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


class PostgresDialectPlugin(BaseDialectPlugin):
    dialect_id = "postgres"
    display_name = "PostgreSQL"
    vendor = "PostgreSQL Global Development Group"
    sqlglot_dialect = "postgres"
    default_schema = "public"
    description = "PostgreSQL static analyzer (PL/pgSQL $$ functions/procedures, dblink & postgres_fdw, Recursive CTEs, LATERAL, Materialized Views)"
    features = [
        "PL/pgSQL $$ Functions & Procedures",
        "dblink & Foreign Data Wrappers (FDW)",
        "WITH RECURSIVE & LATERAL Joins",
        "TEMP Tables & Materialized Views",
        "JSONB & Array Operators",
        "DISTINCT ON & RETURNING",
    ]
    extra_builtins = {
        "DATE_TRUNC", "TO_CHAR", "TO_DATE", "TO_TIMESTAMP", "AGE", "EXTRACT", "NOW",
        "GEN_RANDOM_UUID", "ARRAY_AGG", "STRING_AGG", "JSON_BUILD_OBJECT", "JSONB_BUILD_OBJECT",
        "JSONB_ARRAY_ELEMENTS", "JSONB_EXTRACT_PATH_TEXT", "UNNEST", "GENERATE_SERIES",
        "COALESCE", "NULLIF", "GREATEST", "LEAST", "SPLIT_PART", "REGEXP_MATCHES",
    }

    _PG_ROUTINE_RE = re.compile(
        r"^\s*(CREATE(?:\s+OR\s+REPLACE)?)\s+(FUNCTION|PROCEDURE)\s+([^\s(]+)",
        flags=re.IGNORECASE,
    )

    _DOLLAR_BODY_RE = re.compile(
        r"(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$)([\s\S]*?)\1",
        flags=re.IGNORECASE,
    )

    _FDW_SERVER_RE = re.compile(
        r"^\s*CREATE\s+SERVER\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s;]+)\s+[\s\S]*?\bFOREIGN\s+DATA\s+WRAPPER\s+([^\s;(]+)",
        flags=re.IGNORECASE,
    )

    _FOREIGN_TABLE_RE = re.compile(
        r"^\s*CREATE\s+FOREIGN\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)[\s\S]*?\bSERVER\s+([^\s;(]+)",
        flags=re.IGNORECASE,
    )

    _DBLINK_CALL_RE = re.compile(
        r"\bdblink(?:_exec|_open)?\s*\(\s*'([^']+)'\s*,\s*'((?:''|[^'])*)'\s*\)",
        flags=re.IGNORECASE,
    )

    _CALL_PROC_RE = re.compile(
        r"^\s*CALL\s+([A-Za-z_][A-Za-z0-9_$]*(?:\.[A-Za-z_][A-Za-z0-9_$]*){0,2})\s*\(",
        flags=re.IGNORECASE,
    )

    def _inspect_statement(
        self,
        stmt_sql: str,
        stmt_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: Optional[str] = None,
    ) -> None:
        # 1. CREATE SERVER ... FOREIGN DATA WRAPPER
        m_srv = self._FDW_SERVER_RE.match(stmt_sql)
        if m_srv:
            srv_name = self.clean_ident(m_srv.group(1))
            fdw_name = self.clean_ident(m_srv.group(2))
            bundle.declared_linked_servers.add(srv_name.lower())
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=srv_name,
                    full_name=srv_name,
                    origin=f"PostgreSQL Foreign Server ({fdw_name})",
                    operation="CREATE SERVER",
                    server=srv_name,
                    subtype="FDW_SERVER",
                    parent_object=parent_object,
                    metadata={"fdw": fdw_name},
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )
            return

        # 2. CREATE FOREIGN TABLE ... SERVER srv
        m_ft = self._FOREIGN_TABLE_RE.match(stmt_sql)
        if m_ft:
            raw_tbl = self.clean_ident(m_ft.group(1))
            srv_name = self.clean_ident(m_ft.group(2))
            _, schema, tbl_name = self.split_qualified_name(raw_tbl)
            schema = schema or self.default_schema
            bundle.declared_linked_servers.add(srv_name.lower())
            bundle.federated_tables[tbl_name.lower()] = srv_name
            loc = source_map.location(stmt_offset, stmt_offset + len(stmt_sql))
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=srv_name,
                    full_name=srv_name,
                    origin="PostgreSQL Foreign Data Wrapper Server",
                    operation="FDW SERVER",
                    server=srv_name,
                    subtype="FDW_SERVER",
                    parent_object=parent_object,
                    location=loc,
                )
            )
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.TABLE,
                    name=tbl_name,
                    full_name=f"{srv_name}.{schema}.{tbl_name}",
                    origin=f"Linked/Remote: {srv_name} · Schema: {schema}",
                    operation="CREATE FOREIGN TABLE",
                    server=srv_name,
                    schema_name=schema,
                    subtype="FOREIGN_TABLE",
                    parent_object=parent_object,
                    location=loc,
                )
            )
            return

        # 3. Detect dblink('server_or_conn', 'SELECT ...')
        for m_dbl in self._DBLINK_CALL_RE.finditer(stmt_sql):
            conn_name = m_dbl.group(1).strip()
            # Clean DSN string if host=... dbname=...
            srv_label = self._summarize_conn_label(conn_name)
            inner_sql = m_dbl.group(2)
            inner_offset = stmt_offset + m_dbl.start(2)
            bundle.declared_linked_servers.add(srv_label.lower())
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=srv_label,
                    full_name=srv_label,
                    origin="PostgreSQL dblink Remote Connection",
                    operation="dblink",
                    server=srv_label,
                    subtype="PG_DBLINK",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset + m_dbl.start(), stmt_offset + m_dbl.end()),
                )
            )
            if inner_sql.strip():
                bundle.statements.append(
                    SqlStatementUnit(
                        sql=inner_sql.replace("''", "' "),
                        base_offset=inner_offset,
                        parent_object=parent_object,
                        remote_server=srv_label,
                    )
                )

        # 4. CREATE [OR REPLACE] FUNCTION / PROCEDURE ... AS $$ ... $$
        m_fn = self._PG_ROUTINE_RE.match(stmt_sql)
        if m_fn:
            op = re.sub(r"\s+", " ", m_fn.group(1).upper())
            kind_kw = m_fn.group(2).upper()
            raw_target = m_fn.group(3)
            db, schema, obj_name = self.split_qualified_name(raw_target)
            schema = schema or self.default_schema
            full_name = ".".join(p for p in (db, schema, obj_name) if p)
            obj_type = ObjectType.FUNCTION if kind_kw == "FUNCTION" else ObjectType.STORED_PROCEDURE
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=obj_type,
                    name=obj_name,
                    full_name=full_name,
                    origin=f"Schema: {schema}",
                    operation=op,
                    database=db,
                    schema_name=schema,
                    subtype=f"PG_{kind_kw}",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )
            self._extract_dollar_quoted_sql(stmt_sql, stmt_offset, source_map, bundle, parent_object=full_name)
            return

        # 5. DO $$ ... $$ anonymous block
        if re.match(r"^\s*DO\b", stmt_sql, flags=re.IGNORECASE):
            self._extract_dollar_quoted_sql(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object or "DO_BLOCK")
            return

        # 6. CALL procedure(...)
        m_call = self._CALL_PROC_RE.match(stmt_sql)
        if m_call:
            _, schema, sp_name = self.split_qualified_name(m_call.group(1))
            schema = schema or self.default_schema
            full_sp = f"{schema}.{sp_name}"
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.STORED_PROCEDURE,
                    name=sp_name,
                    full_name=full_sp,
                    origin=f"Schema: {schema}",
                    operation="CALL",
                    schema_name=schema,
                    subtype="PROCEDURE_CALL",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )

        super()._inspect_statement(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object)

    def classify_table(
        self,
        catalog: Optional[str],
        db: Optional[str],
        table_name: str,
        dblink: Optional[str],
        bundle: PreAnalysisBundle,
    ) -> TableClassification:
        clean_db = self.clean_ident(db) if db else None
        clean_tbl = self.clean_ident(table_name)
        if clean_db and clean_db.lower().startswith("pg_temp"):
            return TableClassification(
                object_type=ObjectType.TEMP_TABLE,
                name=clean_tbl,
                full_name=f"{clean_db}.{clean_tbl}",
                origin="pg_temp · PostgreSQL Temporary Table",
                schema_name=clean_db,
                subtype="PG_TEMP_TABLE",
            )
        return super().classify_table(catalog, db, table_name, dblink, bundle)

    def _extract_dollar_quoted_sql(
        self,
        stmt_sql: str,
        stmt_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: str,
    ) -> None:
        for m_body in self._DOLLAR_BODY_RE.finditer(stmt_sql):
            body_text = m_body.group(2)
            body_abs_offset = stmt_offset + m_body.start(2)
            # Strip optional DECLARE ... BEGIN / END wrapper while preserving exact offsets
            m_begin = re.search(r"\bBEGIN\b", body_text, flags=re.IGNORECASE)
            inner = body_text
            delta = 0
            if m_begin:
                delta = m_begin.end()
                inner = body_text[delta:]
                m_end = re.search(r"\bEND\s*;?\s*$", inner, flags=re.IGNORECASE)
                if m_end:
                    inner = inner[: m_end.start()]

            for sub_sql, sub_off in split_sql_statements_with_offsets(inner, body_abs_offset + delta):
                cleaned_sub, sub_delta = self._clean_plpgsql_prefix(sub_sql)
                if not cleaned_sub.strip():
                    continue
                super()._inspect_statement(
                    cleaned_sub,
                    sub_off + sub_delta,
                    source_map,
                    bundle,
                    parent_object=parent_object,
                )

    @staticmethod
    def _clean_plpgsql_prefix(sub_sql: str) -> tuple[str, int]:
        """Strips PL/pgSQL `RETURN QUERY` or `PERFORM` prefix while preserving exact character offset."""
        m_rq = re.match(r"^(\s*RETURN\s+QUERY\s+)", sub_sql, flags=re.IGNORECASE)
        if m_rq:
            return sub_sql[m_rq.end() :], m_rq.end()
        m_perf = re.match(r"^(\s*)PERFORM\b", sub_sql, flags=re.IGNORECASE)
        if m_perf:
            # Replace PERFORM (7 chars) with SELECT  (7 chars!) so offsets match 1:1!
            lead = m_perf.group(1)
            return lead + "SELECT " + sub_sql[m_perf.end() :], 0
        # Ignore pure procedural control lines (RAISE NOTICE, RETURN var, IF ...)
        if re.match(r"^\s*(RAISE|RETURN\b|IF\b|ELSIF\b|ELSE\b|END\s+IF|LOOP\b|END\s+LOOP|EXIT\b|CONTINUE\b)", sub_sql, flags=re.IGNORECASE):
            return "", 0
        return sub_sql, 0

    @staticmethod
    def _summarize_conn_label(conn: str) -> str:
        m_host = re.search(r"host=([^\s']+)", conn)
        m_db = re.search(r"dbname=([^\s']+)", conn)
        if m_host or m_db:
            return ":".join(p for p in (m_host.group(1) if m_host else None, m_db.group(1) if m_db else None) if p)
        return conn
