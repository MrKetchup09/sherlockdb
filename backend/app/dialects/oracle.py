"""Oracle Database & PL/SQL specialized static analysis dialect plugin."""

from __future__ import annotations

import re
from typing import Optional

from app.analyzer.source_map import SourceMap, split_sql_statements_with_offsets
from app.dialects.base import (
    BaseDialectPlugin,
    ExtractedProceduralArtifact,
    PreAnalysisBundle,
    SqlStatementUnit,
)
from app.models.schema import ObjectType


class OracleDialectPlugin(BaseDialectPlugin):
    dialect_id = "oracle"
    display_name = "Oracle Database (PL/SQL)"
    vendor = "Oracle"
    sqlglot_dialect = "oracle"
    default_schema = "SYS_SCHEMA"
    description = "Oracle SQL & PL/SQL static analyzer (Database Links @dblink, Packages/Procedures, MERGE, CONNECT BY, Global Temp Tables)"
    features = [
        "Database Links (@dblink)",
        "PL/SQL Procedures, Functions & Packages",
        "Global Temporary Tables",
        "Materialized Views",
        "MERGE & Hierarchical CONNECT BY",
        "Legacy (+) Outer Joins",
    ]
    extra_builtins = {
        "NVL", "NVL2", "DECODE", "SYSDATE", "SYSTIMESTAMP", "TO_CHAR", "TO_DATE", "TO_NUMBER",
        "TO_TIMESTAMP", "TRUNC", "ADD_MONTHS", "MONTHS_BETWEEN", "LAST_DAY", "NEXT_DAY",
        "LISTAGG", "REGEXP_LIKE", "REGEXP_SUBSTR", "REGEXP_REPLACE", "REGEXP_INSTR", "INSTR",
        "SUBSTR", "LPAD", "RPAD", "INITCAP", "SYS_GUID", "USERENV", "SYS_CONTEXT", "ROWNUM",
    }

    _SLASH_BATCH_RE = re.compile(r"^[ \t]*/[ \t]*$", flags=re.MULTILINE)

    _DBLINK_DDL_RE = re.compile(
        r"^\s*CREATE\s+(?:SHARED\s+)?(?:PUBLIC\s+)?DATABASE\s+LINK\s+([^\s;]+)(?:[\s\S]*?\bUSING\s+'([^']+)')?",
        flags=re.IGNORECASE,
    )

    _AT_DBLINK_RE = re.compile(
        r"([A-Za-z0-9_$#\"\.]+)@([A-Za-z0-9_$#\.]+)",
        flags=re.IGNORECASE,
    )

    _PLSQL_CREATE_RE = re.compile(
        r"^\s*(CREATE(?:\s+OR\s+REPLACE)?)\s+(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?(PROCEDURE|FUNCTION|PACKAGE(?:\s+BODY)?)\s+([^\s(;]+)",
        flags=re.IGNORECASE,
    )

    _PLSQL_CALL_RE = re.compile(
        r"(?:^|[\s;])(?:CALL|EXEC|EXECUTE)\s+([A-Za-z_][A-Za-z0-9_$#]*(?:\.[A-Za-z_][A-Za-z0-9_$#]*){0,2})",
        flags=re.IGNORECASE,
    )

    _EMBEDDED_DML_RE = re.compile(
        r"\b(WITH\s+[A-Za-z0-9_\"$#]+\s+AS\s*\([\s\S]*?;|SELECT\b[\s\S]*?;|INSERT\s+(?:INTO|ALL)\b[\s\S]*?;|UPDATE\b[\s\S]*?;|DELETE\s+FROM\b[\s\S]*?;|MERGE\s+INTO\b[\s\S]*?;)",
        flags=re.IGNORECASE,
    )

    def split_batches(self, sql: str) -> list[tuple[str, int]]:
        batches: list[tuple[str, int]] = []
        last_pos = 0
        for m in self._SLASH_BATCH_RE.finditer(sql):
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
        # 1. CREATE DATABASE LINK
        m_dl = self._DBLINK_DDL_RE.match(stmt_sql)
        if m_dl:
            link_name = self.clean_ident(m_dl.group(1))
            tns = m_dl.group(2) or "TNS Remote Instance"
            bundle.declared_linked_servers.add(link_name.lower())
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=link_name,
                    full_name=link_name,
                    origin=f"Oracle Database Link ({tns})",
                    operation="CREATE DATABASE LINK",
                    server=link_name,
                    subtype="DATABASE_LINK",
                    parent_object=parent_object,
                    metadata={"tns_target": tns},
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )
            return

        # 2. Scan @dblink references anywhere in the statement so DB Link nodes always appear
        for m_at in self._AT_DBLINK_RE.finditer(stmt_sql):
            # Ignore email-like strings inside quotes cleanly via quick quote check
            prefix = stmt_sql[: m_at.start()]
            if prefix.count("'") % 2 == 1:
                continue
            link_name = self.clean_ident(m_at.group(2))
            if not link_name:
                continue
            bundle.declared_linked_servers.add(link_name.lower())
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=link_name,
                    full_name=link_name,
                    origin="Oracle Remote Database Link (@)",
                    operation="DB_LINK_ACCESS",
                    server=link_name,
                    subtype="DATABASE_LINK",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset + m_at.start(), stmt_offset + m_at.end()),
                )
            )

        # 3. PL/SQL CREATE PROCEDURE / FUNCTION / PACKAGE
        m_pl = self._PLSQL_CREATE_RE.match(stmt_sql)
        if m_pl:
            op = re.sub(r"\s+", " ", m_pl.group(1).upper())
            kind_kw = re.sub(r"\s+", " ", m_pl.group(2).upper())
            raw_name = m_pl.group(3)
            _, schema, obj_name = self.split_qualified_name(raw_name)
            full_name = f"{schema}.{obj_name}" if schema else obj_name
            obj_type = (
                ObjectType.FUNCTION if kind_kw == "FUNCTION" else ObjectType.STORED_PROCEDURE
            )
            origin = f"Schema: {schema}" if schema else "Oracle PL/SQL Schema"
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=obj_type,
                    name=obj_name,
                    full_name=full_name,
                    origin=origin,
                    operation=op,
                    schema_name=schema,
                    subtype=kind_kw.replace(" ", "_"),
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )
            self._extract_plsql_embedded_sql(stmt_sql, stmt_offset, source_map, bundle, parent_object=full_name)
            return

        # 4. Anonymous PL/SQL block DECLARE ... BEGIN ... END; or BEGIN ... END;
        if re.match(r"^\s*(DECLARE|BEGIN)\b", stmt_sql, flags=re.IGNORECASE):
            self._extract_plsql_embedded_sql(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object or "PLSQL_BLOCK")
            return

        # 5. CALL / EXEC procedure
        for m_call in self._PLSQL_CALL_RE.finditer(stmt_sql):
            raw_sp = m_call.group(1)
            _, schema, sp_name = self.split_qualified_name(raw_sp)
            full_sp = f"{schema}.{sp_name}" if schema else sp_name
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.STORED_PROCEDURE,
                    name=sp_name,
                    full_name=full_sp,
                    origin=f"Schema: {schema}" if schema else "Oracle PL/SQL Call",
                    operation="CALL",
                    schema_name=schema,
                    subtype="PROCEDURE_CALL",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset + m_call.start(), stmt_offset + m_call.end()),
                )
            )

        super()._inspect_statement(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object)

    def _extract_plsql_embedded_sql(
        self,
        block_sql: str,
        block_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: str,
    ) -> None:
        # Find BEGIN section to avoid matching cursor/type declarations awkwardly if needed, or scan full block
        for m_dml in self._EMBEDDED_DML_RE.finditer(block_sql):
            dml_text = m_dml.group(1)
            # Neutralize PL/SQL `SELECT ... INTO v_a, v_b FROM` -> replace `INTO ... FROM` with spaces of exact same length so offsets stay 100% identical!
            cleaned_dml = self._neutralize_plsql_select_into(dml_text)
            bundle.statements.append(
                SqlStatementUnit(
                    sql=cleaned_dml,
                    base_offset=block_offset + m_dml.start(1),
                    parent_object=parent_object,
                )
            )

    @staticmethod
    def _neutralize_plsql_select_into(dml_text: str) -> str:
        # Only touch SELECT ... INTO <vars> FROM (not INSERT INTO or MERGE INTO)
        if not re.match(r"^\s*SELECT\b", dml_text, flags=re.IGNORECASE):
            return dml_text
        m_into = re.search(r"\bINTO\b([\s\S]*?)\bFROM\b", dml_text, flags=re.IGNORECASE)
        if not m_into:
            return dml_text
        start_i = m_into.start()
        end_i = m_into.end() - 4  # Keep `FROM` intact!
        blank = " " * (end_i - start_i)
        return dml_text[:start_i] + blank + dml_text[end_i:]
