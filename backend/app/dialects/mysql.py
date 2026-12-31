"""MySQL and MariaDB specialized static analysis dialect plugins."""

from __future__ import annotations

import re
from typing import Optional

from app.analyzer.source_map import SourceMap, split_sql_statements_with_offsets
from app.dialects.base import (
    BaseDialectPlugin,
    ExtractedProceduralArtifact,
    PreAnalysisBundle,
)
from app.models.schema import ObjectType


class MySqlDialectPlugin(BaseDialectPlugin):
    dialect_id = "mysql"
    display_name = "MySQL"
    vendor = "Oracle / MySQL"
    sqlglot_dialect = "mysql"
    default_schema = "default_db"
    description = "MySQL static analyzer (DELIMITER Stored Procedures/Functions, Temporary Tables, FEDERATED Remote Tables, Views, CTEs)"
    features = [
        "DELIMITER Stored Procedures & Functions",
        "FEDERATED Remote Server Tables",
        "CREATE TEMPORARY TABLE",
        "CTEs & Window Functions (MySQL 8+)",
        "STRAIGHT_JOIN & Index Hints",
        "JSON Functions & Backtick Identifiers",
    ]
    extra_builtins = {
        "IFNULL", "IF", "GROUP_CONCAT", "JSON_EXTRACT", "JSON_UNQUOTE", "JSON_OBJECT",
        "JSON_ARRAY", "DATE_FORMAT", "STR_TO_DATE", "DATEDIFF", "DATE_ADD", "DATE_SUB",
        "NOW", "CURDATE", "CURTIME", "UNIX_TIMESTAMP", "FROM_UNIXTIME", "FIND_IN_SET",
        "CONCAT_WS", "SUBSTRING_INDEX", "LAST_INSERT_ID", "UUID",
    }

    _DELIMITER_LINE_RE = re.compile(r"^[ \t]*DELIMITER[ \t]+(\S+)[ \t]*$", flags=re.IGNORECASE | re.MULTILINE)

    _MYSQL_ROUTINE_RE = re.compile(
        r"^\s*CREATE\s+(?:DEFINER\s*=\s*\S+\s+)?(PROCEDURE|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)",
        flags=re.IGNORECASE,
    )

    _FEDERATED_RE = re.compile(
        r"^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)[\s\S]*?\bCONNECTION\s*=\s*'([^']+)'",
        flags=re.IGNORECASE,
    )

    _CALL_RE = re.compile(
        r"^\s*CALL\s+([`A-Za-z0-9_]+(?:\.[`A-Za-z0-9_]+)?)\s*\(",
        flags=re.IGNORECASE,
    )

    def split_batches(self, sql: str) -> list[tuple[str, int]]:
        """Handles MySQL `DELIMITER $$ ... $$ DELIMITER ;` scripts with exact character offsets."""
        if not self._DELIMITER_LINE_RE.search(sql):
            return [(sql, 0)]

        batches: list[tuple[str, int]] = []
        current_delim = ";"
        pos = 0
        n = len(sql)

        for m in self._DELIMITER_LINE_RE.finditer(sql):
            segment = sql[pos : m.start()]
            if segment.strip():
                self._split_by_custom_delim(segment, pos, current_delim, batches)
            current_delim = m.group(1)
            pos = m.end()

        tail = sql[pos:n]
        if tail.strip():
            self._split_by_custom_delim(tail, pos, current_delim, batches)
        return batches or [(sql, 0)]

    @staticmethod
    def _split_by_custom_delim(segment: str, base_offset: int, delim: str, out: list[tuple[str, int]]) -> None:
        if delim == ";":
            out.append((segment, base_offset))
            return
        start = 0
        while True:
            idx = segment.find(delim, start)
            if idx == -1:
                rem = segment[start:]
                if rem.strip():
                    out.append((rem, base_offset + start))
                break
            chunk = segment[start:idx]
            if chunk.strip():
                out.append((chunk, base_offset + start))
            start = idx + len(delim)

    def _inspect_statement(
        self,
        stmt_sql: str,
        stmt_offset: int,
        source_map: SourceMap,
        bundle: PreAnalysisBundle,
        parent_object: Optional[str] = None,
    ) -> None:
        # 1. FEDERATED remote table
        m_fed = self._FEDERATED_RE.match(stmt_sql)
        if m_fed:
            raw_tbl = self.clean_ident(m_fed.group(1))
            conn_url = m_fed.group(2)
            _, db_name, tbl_name = self.split_qualified_name(raw_tbl)
            srv_label = self._parse_federated_host(conn_url)
            bundle.declared_linked_servers.add(srv_label.lower())
            bundle.federated_tables[tbl_name.lower()] = srv_label
            loc = source_map.location(stmt_offset, stmt_offset + len(stmt_sql))
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.LINKED_SERVER,
                    name=srv_label,
                    full_name=srv_label,
                    origin=f"MySQL FEDERATED Remote Server ({conn_url})",
                    operation="FEDERATED CONNECTION",
                    server=srv_label,
                    subtype="FEDERATED_SERVER",
                    parent_object=parent_object,
                    location=loc,
                )
            )

        # 2. CREATE PROCEDURE / FUNCTION
        m_rt = self._MYSQL_ROUTINE_RE.match(stmt_sql)
        if m_rt:
            kind_kw = m_rt.group(1).upper()
            raw_target = self.clean_ident(m_rt.group(2))
            _, db_name, obj_name = self.split_qualified_name(raw_target)
            full_name = f"{db_name}.{obj_name}" if db_name else obj_name
            obj_type = ObjectType.STORED_PROCEDURE if kind_kw == "PROCEDURE" else ObjectType.FUNCTION
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=obj_type,
                    name=obj_name,
                    full_name=full_name,
                    origin=f"DB: {db_name}" if db_name else "MySQL Routine",
                    operation=f"CREATE {kind_kw}",
                    database=db_name,
                    subtype=f"MYSQL_{kind_kw}",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )
            m_begin = re.search(r"\bBEGIN\b", stmt_sql, flags=re.IGNORECASE)
            if m_begin:
                body_start = m_begin.end()
                body_text = stmt_sql[body_start:]
                m_end = re.search(r"\bEND\s*;?\s*$", body_text, flags=re.IGNORECASE)
                if m_end:
                    body_text = body_text[: m_end.start()]
                for sub_sql, sub_off in split_sql_statements_with_offsets(body_text, stmt_offset + body_start):
                    if re.match(r"^\s*(DECLARE|SET|IF|ELSE|END\s+IF|WHILE|END\s+WHILE|LEAVE|ITERATE|OPEN|FETCH|CLOSE)\b", sub_sql, flags=re.IGNORECASE):
                        continue
                    super()._inspect_statement(sub_sql, sub_off, source_map, bundle, parent_object=full_name)
                return

        # 3. CALL proc_name(...)
        m_call = self._CALL_RE.match(stmt_sql)
        if m_call:
            raw_sp = self.clean_ident(m_call.group(1))
            _, db_name, sp_name = self.split_qualified_name(raw_sp)
            full_sp = f"{db_name}.{sp_name}" if db_name else sp_name
            bundle.artifacts.append(
                ExtractedProceduralArtifact(
                    object_type=ObjectType.STORED_PROCEDURE,
                    name=sp_name,
                    full_name=full_sp,
                    origin=f"DB: {db_name}" if db_name else "MySQL Procedure Call",
                    operation="CALL",
                    database=db_name,
                    subtype="PROCEDURE_CALL",
                    parent_object=parent_object,
                    location=source_map.location(stmt_offset, stmt_offset + len(stmt_sql)),
                )
            )

        super()._inspect_statement(stmt_sql, stmt_offset, source_map, bundle, parent_object=parent_object)

    @staticmethod
    def _parse_federated_host(url: str) -> str:
        # Format: mysql://user:pass@host:port/db/table or server_name/table
        m = re.search(r"@([^/:]+(?::\d+)?)", url)
        if m:
            return m.group(1)
        return url.split("/")[0]


class MariaDbDialectPlugin(MySqlDialectPlugin):
    dialect_id = "mariadb"
    display_name = "MariaDB"
    vendor = "MariaDB Foundation"
    sqlglot_dialect = "mysql"
    description = "MariaDB static analyzer (Stored Procedures, CONNECT/FEDERATEDX remote tables, Recursive CTEs, Window Functions)"
