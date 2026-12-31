"""Core multi-dialect static SQL AST, semantic lineage, and dependency resolution engine."""

from __future__ import annotations

import re
import time
from typing import Optional

import sqlglot
from sqlglot import exp

from app.analyzer.source_map import SourceMap, TokenSpanLocator
from app.dialects.base import BaseDialectPlugin, PreAnalysisBundle, SqlStatementUnit
from app.dialects.registry import DIALECT_REGISTRY
from app.models.schema import (
    AliasRecord,
    AnalyzeRequest,
    AnalyzeResponse,
    ColumnItem,
    ColumnSourceRef,
    DependencyRecord,
    DiagramEdge,
    DiagramNode,
    DiagnosticMessage,
    EdgeKind,
    ObjectType,
    SourceLocation,
    SummaryInventory,
)


class StaticSqlAnalyzer:
    """
    100% static SQL analyzer (zero database connections).
    Transforms multi-dialect SQL scripts into an interactive object/lineage graph and dependency inventory.
    """

    def analyze(self, request: AnalyzeRequest) -> AnalyzeResponse:
        t0 = time.perf_counter()
        plugin = DIALECT_REGISTRY.get(request.dialect)
        raw_sql = request.sql
        source_map = SourceMap(raw_sql)

        ctx = _AnalysisContext(plugin=plugin, source_map=source_map)
        bundle = plugin.preprocess(raw_sql, source_map)

        # 1. Materialize pre-AST procedural & remote artifacts
        for art in bundle.artifacts:
            node = ctx.upsert_node(
                object_type=art.object_type,
                name=art.name,
                full_name=art.full_name,
                origin=art.origin,
                location=art.location,
                server=art.server,
                database=art.database,
                schema_name=art.schema_name,
                parent_object=art.parent_object,
                operation=art.operation,
                subtype=art.subtype,
                metadata=dict(art.metadata),
            )
            if art.server and art.object_type != ObjectType.LINKED_SERVER:
                srv_node = ctx.ensure_linked_server_node(art.server, art.location)
                ctx.add_edge(
                    source_id=srv_node.id,
                    target_id=node.id,
                    kind=EdgeKind.REMOTE_SOURCE,
                    label="REMOTE ACCESS",
                    location=art.location,
                    relationship="USES_REMOTE",
                )
            if art.parent_object:
                parent_node = ctx.find_node_by_full_name(art.parent_object)
                if parent_node and parent_node.id != node.id:
                    edge_kind = (
                        EdgeKind.CALL
                        if art.object_type == ObjectType.STORED_PROCEDURE and art.operation in ("EXEC", "CALL", "REMOTE EXEC")
                        else EdgeKind.DEPENDENCY
                    )
                    rel = "CALLS" if edge_kind == EdgeKind.CALL else "DEFINES"
                    ctx.add_edge(
                        source_id=parent_node.id,
                        target_id=node.id,
                        kind=edge_kind,
                        label=art.operation or rel,
                        location=art.location,
                        relationship=rel,
                    )

        # 2. Parse and semantically analyze each SQL statement unit
        stmt_counter = 0
        for unit in bundle.statements:
            if not unit.sql.strip():
                continue
            self._analyze_statement_unit(unit, bundle, ctx, stmt_index=stmt_counter)
            stmt_counter += 1

        ctx.statement_count = max(stmt_counter, 1 if bundle.artifacts else 0)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return ctx.build_response(filename=request.filename, execution_ms=elapsed_ms)

    def _analyze_statement_unit(
        self,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        ctx: "_AnalysisContext",
        stmt_index: int,
    ) -> None:
        plugin = ctx.plugin
        prepared_sql, dblink_map, four_part_map = self._normalize_special_identifiers(unit.sql, plugin.dialect_id)
        locator = TokenSpanLocator(
            stmt_sql=unit.sql,
            base_offset=unit.base_offset,
            sqlglot_dialect=plugin.sqlglot_dialect,
            source_map=ctx.source_map,
        )

        parsed_list: list[Optional[exp.Expression]] = []
        try:
            parsed_list = sqlglot.parse(
                prepared_sql,
                read=plugin.sqlglot_dialect,
                error_level=sqlglot.ErrorLevel.WARN,
            )
        except Exception as exc:
            # Cross-dialect resilience: T-SQL square-bracket identifiers like [schema].[obj]
            # crash sqlglot's _parse_bracket in non-TSQL dialects with AttributeError ('NoneType'.name).
            # Retry once with bracket identifiers unwrapped before falling back to regex extraction.
            unbracketed = re.sub(r"\[([A-Za-z_][A-Za-z0-9_$#@]*)\]", r"\1", prepared_sql)
            recovered = False
            if plugin.dialect_id != "tsql" and unbracketed != prepared_sql:
                try:
                    parsed_list = sqlglot.parse(
                        unbracketed,
                        read=plugin.sqlglot_dialect,
                        error_level=sqlglot.ErrorLevel.WARN,
                    )
                    recovered = True
                    ctx.diagnostics.append(
                        DiagnosticMessage(
                            severity="info",
                            message=(
                                f"Square-bracket identifiers normalized for {plugin.display_name} "
                                "(script may use SQL Server / T-SQL syntax)."
                            ),
                            line=locator.full_location().start_line,
                            col=locator.full_location().start_col,
                            snippet=unit.sql[:240].strip(),
                        )
                    )
                except Exception:
                    recovered = False

            if not recovered:
                ctx.diagnostics.append(
                    DiagnosticMessage(
                        severity="warning",
                        message=f"Partial syntax fallback ({plugin.display_name}): {exc}",
                        line=locator.full_location().start_line,
                        col=locator.full_location().start_col,
                        snippet=unit.sql[:240].strip(),
                    )
                )
                self._fallback_regex_extract(unit, bundle, locator, ctx)
                return

        for ast in parsed_list:
            if ast is None:
                continue
            if isinstance(ast, exp.Command):
                # Fallback inspection for vendor-specific commands SQLGlot wraps as exp.Command
                self._fallback_regex_extract(unit, bundle, locator, ctx)
                continue
            self._analyze_ast_root(
                ast=ast,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
                stmt_index=stmt_index,
            )

    @staticmethod
    def _normalize_special_identifiers(
        stmt_sql: str, dialect_id: str
    ) -> tuple[str, dict[str, str], dict[str, tuple[str, str, str, str]]]:
        """
        Preserves parseability for constructs like Oracle `schema.table@dblink.world` or
        T-SQL 4-part `[LinkedSrv].[DB].[dbo].[Table]` & `db..table` while capturing exact metadata maps.
        """
        dblink_map: dict[str, str] = {}
        four_part_map: dict[str, tuple[str, str, str, str]] = {}
        out = stmt_sql

        # 1. Oracle @dblink capture (`[schema.]table@dblink_name`)
        if dialect_id == "oracle":
            def _repl_dblink(m: re.Match[str]) -> str:
                prefix = out[: m.start()]
                if prefix.count("'") % 2 == 1:
                    return m.group(0)
                obj_part = m.group(1)
                link_part = m.group(2)
                tbl_key = obj_part.split(".")[-1].strip('"').lower()
                dblink_map[tbl_key] = link_part.strip('"')
                # Pad replacement with spaces to preserve character offsets where possible
                pad = " " * (len(m.group(0)) - len(obj_part))
                return obj_part + pad

            out = re.sub(
                r'((?:"[^"]+"|[A-Za-z_][A-Za-z0-9_$#]*)(?:\.(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_$#]*))?)@([A-Za-z0-9_$#\.]+)',
                _repl_dblink,
                out,
            )

        # 2. T-SQL 4-part `[Server].[Database].[Schema].[Object]` & `db..table`
        if dialect_id == "tsql":
            ident_pat = r"(?:\[[^\]]+\]|\"[^\"]+\"|[A-Za-z_#][A-Za-z0-9_$#@]*)"
            four_re = re.compile(
                rf"({ident_pat})\.({ident_pat})\.({ident_pat})?\.({ident_pat})"
            )

            def _repl_four(m: re.Match[str]) -> str:
                prefix = out[: m.start()]
                if prefix.count("'") % 2 == 1:
                    return m.group(0)
                srv = m.group(1).strip("[]\"")
                db = m.group(2).strip("[]\"")
                sch = (m.group(3) or "dbo").strip("[]\"")
                tbl = m.group(4).strip("[]\"")
                four_part_map[tbl.lower()] = (srv, db, sch, tbl)
                # Rewrite to 3-part `[db].[sch].[tbl]` for clean SQLGlot parsing
                return f"[{db}].[{sch}].[{tbl}]"

            out = four_re.sub(_repl_four, out)

            # Also T-SQL 3-part with omitted schema `tempdb..#tmp` -> `tempdb.dbo.#tmp`
            three_empty_re = re.compile(rf"({ident_pat})\.\.({ident_pat})")
            out = three_empty_re.sub(r"\1.dbo.\2", out)

        return out, dblink_map, four_part_map

    def _analyze_ast_root(
        self,
        ast: exp.Expression,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
        stmt_index: int,
    ) -> None:
        parent_proc_node = (
            ctx.find_node_by_full_name(unit.parent_object) if unit.parent_object else None
        )

        # 1. Extract all CTEs declared at statement root (or inside CREATE VIEW / INSERT / MERGE)
        cte_map: dict[str, DiagramNode] = {}
        for cte in ast.find_all(exp.CTE):
            # Process top-to-bottom so later CTEs can reference earlier CTEs
            cte_alias = cte.alias_or_name
            if not cte_alias:
                continue
            cte_loc = locator.locate_cte(cte_alias)
            is_recursive = bool(ast.args.get("with_") and ast.args["with_"].args.get("recursive"))
            cte_node = ctx.upsert_node(
                object_type=ObjectType.CTE,
                name=cte_alias,
                full_name=cte_alias,
                origin=f"CTE Scope ({unit.parent_object or 'Main Query'})",
                location=cte_loc,
                parent_object=unit.parent_object,
                operation="WITH CTE",
                subtype="RECURSIVE_CTE" if is_recursive else "CTE",
            )
            cte_map[cte_alias.lower()] = cte_node

            if parent_proc_node:
                ctx.add_edge(
                    source_id=parent_proc_node.id,
                    target_id=cte_node.id,
                    kind=EdgeKind.CONTAINS,
                    label="DEFINES CTE",
                    location=cte_loc,
                    relationship="DEFINES",
                )

            if cte.this:
                self._analyze_query_expression(
                    query_expr=cte.this,
                    target_node=cte_node,
                    target_edge_label="POPULATES CTE",
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )

        # 2. Dispatch by root statement type (DDL, DML, or Query)
        if isinstance(ast, exp.Create):
            self._handle_create_statement(
                ast, unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map, parent_proc_node
            )
            return

        if isinstance(ast, exp.Insert):
            target_node = self._extract_write_target(
                ast.this, "INSERT", unit, bundle, locator, ctx, dblink_map, four_part_map, parent_proc_node
            )
            if ast.expression:
                self._analyze_query_expression(
                    query_expr=ast.expression,
                    target_node=target_node,
                    target_edge_label="INSERT INTO",
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )
            return

        if isinstance(ast, exp.Merge):
            target_node = self._extract_write_target(
                ast.this, "MERGE", unit, bundle, locator, ctx, dblink_map, four_part_map, parent_proc_node
            )
            using_expr = ast.args.get("using")
            if using_expr is not None:
                src_node = self._resolve_source_item(
                    item=using_expr,
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )
                if src_node and target_node:
                    on_cond = ast.args.get("on")
                    cond_sql = on_cond.sql(dialect=ctx.plugin.sqlglot_dialect) if on_cond else None
                    ctx.add_edge(
                        source_id=src_node.id,
                        target_id=target_node.id,
                        kind=EdgeKind.DATA_FLOW,
                        label="MERGE USING",
                        condition=cond_sql,
                        location=locator.full_location(),
                        relationship="WRITES_TO",
                    )
            self._extract_functions_in_scope(ast, target_node, locator, ctx, unit)
            return

        if isinstance(ast, (exp.Update, exp.Delete)):
            op_name = "UPDATE" if isinstance(ast, exp.Update) else "DELETE"
            target_node = self._extract_write_target(
                ast.this, op_name, unit, bundle, locator, ctx, dblink_map, four_part_map, parent_proc_node
            )
            # Analyze FROM / JOINs / WHERE subqueries inside UPDATE or DELETE
            alias_map: dict[str, DiagramNode] = {}
            if target_node:
                alias_map[target_node.name.lower()] = target_node
                if isinstance(ast.this, exp.Table) and ast.this.alias:
                    alias_map[ast.this.alias.lower()] = target_node
                    ctx.add_alias(ast.this.alias, target_node, unit.parent_object, target_node.location)

            from_clause = ast.args.get("from_")
            if from_clause and from_clause.this:
                from_node = self._resolve_source_item(
                    from_clause.this, unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map
                )
                if from_node:
                    alias_map[from_node.name.lower()] = from_node
                    if from_clause.this.alias:
                        alias_map[from_clause.this.alias.lower()] = from_node
                    if target_node and from_node.id != target_node.id:
                        ctx.add_edge(
                            source_id=from_node.id,
                            target_id=target_node.id,
                            kind=EdgeKind.DATA_FLOW,
                            label=f"{op_name} FROM",
                            location=from_node.location,
                            relationship="WRITES_TO",
                        )

            for join_expr in ast.args.get("joins") or []:
                self._process_join(
                    join_expr=join_expr,
                    driving_node=target_node,
                    alias_map=alias_map,
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )

            if ast.args.get("where"):
                self._process_filter_clause(
                    ast.args["where"], target_node, alias_map, unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map
                )
            self._extract_functions_in_scope(ast, target_node, locator, ctx, unit)
            return

        # 3. Top-level Query (`SELECT` / `UNION` / `EXCEPT` / `INTERSECT`)
        if isinstance(ast, (exp.Select, exp.Union, exp.Intersect, exp.Except, exp.Subquery)):
            # Check T-SQL / Postgres `SELECT ... INTO #TargetTable FROM ...`
            into_arg = ast.args.get("into") if isinstance(ast, exp.Select) else None
            if into_arg and into_arg.this:
                target_node = self._extract_write_target(
                    into_arg.this, "SELECT INTO", unit, bundle, locator, ctx, dblink_map, four_part_map, parent_proc_node
                )
                self._analyze_query_expression(
                    query_expr=ast,
                    target_node=target_node,
                    target_edge_label="SELECT INTO",
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )
            else:
                res_name = (
                    f"{unit.parent_object.split('.')[-1]}_Output"
                    if unit.parent_object
                    else (f"Query_Result_{stmt_index + 1}" if stmt_index > 0 else "Query_Result")
                )
                result_node = ctx.upsert_node(
                    object_type=ObjectType.RESULT_SET,
                    name=res_name,
                    full_name=res_name,
                    origin=unit.parent_object or "Final SELECT Projection",
                    location=locator.full_location(),
                    parent_object=unit.parent_object,
                    operation="SELECT",
                    subtype="QUERY_OUTPUT",
                )
                if parent_proc_node:
                    ctx.add_edge(
                        source_id=result_node.id,
                        target_id=parent_proc_node.id,
                        kind=EdgeKind.DATA_FLOW,
                        label="RETURNS",
                        location=locator.full_location(),
                        relationship="READS_FROM",
                    )
                self._analyze_query_expression(
                    query_expr=ast,
                    target_node=result_node,
                    target_edge_label="PROJECTS TO",
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )

    def _handle_create_statement(
        self,
        ast: exp.Create,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
        parent_proc_node: Optional[DiagramNode],
    ) -> None:
        kind_upper = (ast.kind or "TABLE").upper()
        props_sql = ast.args.get("properties").sql().upper() if ast.args.get("properties") else ""
        is_temp = "TEMP" in kind_upper or "TEMPORARY" in props_sql or "TEMP" in props_sql
        is_mat_view = "MATERIALIZED" in kind_upper or ("MATERIALIZED" in props_sql and "VIEW" in kind_upper)

        target_expr = ast.this
        schema_columns: list[tuple[str, Optional[str]]] = []
        if isinstance(target_expr, exp.Schema):
            for col_def in target_expr.expressions:
                if isinstance(col_def, exp.ColumnDef) and col_def.this:
                    col_name = col_def.this.name
                    col_dtype = col_def.kind.sql(dialect=ctx.plugin.sqlglot_dialect) if col_def.kind else None
                    schema_columns.append((col_name, col_dtype))
            target_expr = target_expr.this

        if isinstance(target_expr, exp.Table):
            if is_temp:
                bundle.declared_temps.add(target_expr.name.lower())
            elif "VIEW" in kind_upper:
                bundle.declared_views.add(target_expr.name.lower())

            created_node = self._register_table_expression(
                table_expr=target_expr,
                operation=f"CREATE {kind_upper}",
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
                override_full_stmt_loc=True,
            )
            if is_mat_view:
                created_node.object_type = ObjectType.VIEW
                created_node.subtype = "MATERIALIZED_VIEW"
            elif "VIEW" in kind_upper:
                created_node.object_type = ObjectType.VIEW
                created_node.subtype = "VIEW"
            elif is_temp:
                created_node.object_type = ObjectType.TEMP_TABLE

            for c_name, c_type in schema_columns:
                ctx.attach_column(
                    node=created_node,
                    col_name=c_name,
                    data_type=c_type,
                    role="DDL",
                    location=locator.locate_text_fragment(c_name),
                )

            if parent_proc_node and parent_proc_node.id != created_node.id:
                ctx.add_edge(
                    source_id=parent_proc_node.id,
                    target_id=created_node.id,
                    kind=EdgeKind.DEPENDENCY,
                    label=f"CREATES {created_node.object_type.value.upper()}",
                    location=created_node.location,
                    relationship="DEFINES",
                )

            if ast.expression:
                self._analyze_query_expression(
                    query_expr=ast.expression,
                    target_node=created_node,
                    target_edge_label=f"AS SELECT ({created_node.object_type.value.upper()})",
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )

    def _extract_write_target(
        self,
        target_expr: Optional[exp.Expression],
        operation: str,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
        parent_proc_node: Optional[DiagramNode],
    ) -> Optional[DiagramNode]:
        if target_expr is None:
            return None
        write_cols: list[str] = []
        if isinstance(target_expr, exp.Schema):
            write_cols = [e.name for e in target_expr.expressions if e.name]
            target_expr = target_expr.this

        if isinstance(target_expr, exp.Table):
            if operation == "SELECT INTO" and target_expr.name.startswith("#"):
                bundle.declared_temps.add(target_expr.name.lower())
            node = self._register_table_expression(
                table_expr=target_expr,
                operation=operation,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            for wc in write_cols:
                ctx.attach_column(node=node, col_name=wc, role="WRITE", location=node.location)
            if parent_proc_node and parent_proc_node.id != node.id:
                ctx.add_edge(
                    source_id=parent_proc_node.id,
                    target_id=node.id,
                    kind=EdgeKind.DATA_FLOW,
                    label=operation,
                    location=node.location,
                    relationship="WRITES_TO",
                )
            return node
        return None

    def _analyze_query_expression(
        self,
        query_expr: exp.Expression,
        target_node: Optional[DiagramNode],
        target_edge_label: str,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
    ) -> None:
        if isinstance(query_expr, exp.Subquery) and query_expr.this:
            self._analyze_query_expression(
                query_expr.this, target_node, target_edge_label, unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map
            )
            return

        if isinstance(query_expr, (exp.Union, exp.Intersect, exp.Except)):
            op_label = query_expr.__class__.__name__.upper()
            if query_expr.left:
                self._analyze_query_expression(
                    query_expr.left, target_node, f"{target_edge_label} ({op_label})", unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map
                )
            if query_expr.right:
                self._analyze_query_expression(
                    query_expr.right, target_node, f"{target_edge_label} ({op_label})", unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map
                )
            return

        if not isinstance(query_expr, exp.Select):
            return

        # Handle nested CTEs attached to this SELECT if any
        local_ctes = dict(cte_map)
        if query_expr.args.get("with_"):
            for n_cte in query_expr.args["with_"].expressions:
                if isinstance(n_cte, exp.CTE) and n_cte.alias_or_name.lower() not in local_ctes:
                    c_alias = n_cte.alias_or_name
                    c_loc = locator.locate_cte(c_alias)
                    c_node = ctx.upsert_node(
                        object_type=ObjectType.CTE,
                        name=c_alias,
                        full_name=c_alias,
                        origin="Nested CTE Scope",
                        location=c_loc,
                        parent_object=unit.parent_object,
                        operation="WITH CTE",
                        subtype="CTE",
                    )
                    local_ctes[c_alias.lower()] = c_node
                    if n_cte.this:
                        self._analyze_query_expression(
                            n_cte.this, c_node, "POPULATES CTE", unit, bundle, locator, ctx, local_ctes, dblink_map, four_part_map
                        )

        alias_map: dict[str, DiagramNode] = {}
        scope_sources: list[DiagramNode] = []
        driving_node: Optional[DiagramNode] = None

        # 1. FROM clause
        from_clause = query_expr.args.get("from_")
        if from_clause and from_clause.this:
            driving_node = self._resolve_source_item(
                item=from_clause.this,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=local_ctes,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            if driving_node:
                scope_sources.append(driving_node)
                self._register_scope_alias(from_clause.this, driving_node, alias_map, unit, ctx)

        # 2. JOIN / APPLY / LATERAL clauses
        for join_expr in query_expr.args.get("joins") or []:
            joined_node = self._process_join(
                join_expr=join_expr,
                driving_node=driving_node,
                alias_map=alias_map,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=local_ctes,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            if joined_node:
                scope_sources.append(joined_node)
                if driving_node is None:
                    driving_node = joined_node

        # 3. Projections (SELECT list): column lineage, aliases, scalar subqueries
        for proj in query_expr.expressions:
            self._process_projection(
                proj=proj,
                target_node=target_node,
                scope_sources=scope_sources,
                alias_map=alias_map,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=local_ctes,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )

        # 4. WHERE / HAVING / QUALIFY / CONNECT BY predicates, implicit joins & correlated subqueries
        for clause_key in ("where", "having", "qualify", "connect"):
            clause_expr = query_expr.args.get(clause_key)
            if clause_expr:
                self._process_filter_clause(
                    clause_expr=clause_expr,
                    target_node=target_node or driving_node,
                    alias_map=alias_map,
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=local_ctes,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )

        # 5. GROUP BY & ORDER BY column roles
        group_expr = query_expr.args.get("group")
        if group_expr:
            self._mark_clause_columns(group_expr, "GROUP_BY", alias_map, scope_sources, locator, ctx)
        order_expr = query_expr.args.get("order")
        if order_expr:
            self._mark_clause_columns(order_expr, "ORDER_BY", alias_map, scope_sources, locator, ctx)

        # 6. Functions (UDFs, Window Functions, Aggregates, Built-ins) directly in this SELECT
        self._extract_functions_in_scope(
            scope_ast=query_expr,
            consumer_node=target_node or driving_node,
            locator=locator,
            ctx=ctx,
            unit=unit,
        )

        # 7. Connect scope sources -> target_node (CTE / VIEW / INSERT Table / Subquery / Result Set)
        if target_node:
            for src in scope_sources:
                if src.id == target_node.id and target_node.object_type == ObjectType.CTE:
                    # Recursive CTE self-reference!
                    ctx.add_edge(
                        source_id=src.id,
                        target_id=target_node.id,
                        kind=EdgeKind.DATA_FLOW,
                        label="RECURSIVE STEP",
                        location=target_node.location,
                        relationship="READS_FROM",
                    )
                elif src.id != target_node.id:
                    ctx.add_edge(
                        source_id=src.id,
                        target_id=target_node.id,
                        kind=EdgeKind.DATA_FLOW,
                        label=target_edge_label,
                        location=src.location,
                        relationship="WRITES_TO" if target_node.object_type in (ObjectType.TABLE, ObjectType.TEMP_TABLE, ObjectType.VIEW) else "READS_FROM",
                    )

    def _resolve_source_item(
        self,
        item: exp.Expression,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
        subquery_subtype: str = "DERIVED_TABLE",
    ) -> Optional[DiagramNode]:
        # Unwrap TableAlias / Lateral
        if isinstance(item, exp.Lateral):
            inner = item.this
            if isinstance(inner, exp.Subquery):
                return self._create_subquery_node(
                    subq=inner,
                    alias_override=item.alias_or_name or inner.alias_or_name,
                    subtype="LATERAL_SUBQUERY",
                    unit=unit,
                    bundle=bundle,
                    locator=locator,
                    ctx=ctx,
                    cte_map=cte_map,
                    dblink_map=dblink_map,
                    four_part_map=four_part_map,
                )
            if inner is not None:
                return self._resolve_source_item(
                    inner, unit, bundle, locator, ctx, cte_map, dblink_map, four_part_map, "LATERAL_TVF"
                )

        if isinstance(item, exp.Table):
            raw_name = item.name
            # Check if `item` is actually a Table-Valued Function like `FROM dbo.ufn_GetItems(x) AS f`
            if isinstance(item.this, (exp.Anonymous, exp.Func)):
                fn_expr = item.this
                fn_name = fn_expr.sql_name() if isinstance(fn_expr, exp.Func) else str(fn_expr.name)
                schema_part = item.db or None
                full_fn = f"{schema_part}.{fn_name}" if schema_part else fn_name
                fn_loc = locator.locate_function_call(full_fn)
                tvf_node = ctx.upsert_node(
                    object_type=ObjectType.FUNCTION,
                    name=fn_name,
                    full_name=full_fn,
                    alias=item.alias or None,
                    origin=f"Schema: {schema_part}" if schema_part else "Table-Valued Function",
                    schema_name=schema_part,
                    parent_object=unit.parent_object,
                    operation="TVF CALL",
                    subtype="TABLE_VALUED_FUNCTION",
                    location=fn_loc,
                )
                return tvf_node

            # Check if this table reference resolves to an in-scope CTE!
            if not item.db and not item.catalog and raw_name.lower() in cte_map:
                cte_node = cte_map[raw_name.lower()]
                if item.alias:
                    ref_loc = locator.locate_identifier_sequence([raw_name], alias=item.alias)
                    ctx.attach_node_alias(cte_node, item.alias)
                    ctx.add_alias(item.alias, cte_node, unit.parent_object, ref_loc)
                return cte_node

            return self._register_table_expression(
                table_expr=item,
                operation="SELECT",
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )

        if isinstance(item, exp.Subquery):
            return self._create_subquery_node(
                subq=item,
                alias_override=item.alias or None,
                subtype=subquery_subtype,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=cte_map,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )

        if isinstance(item, (exp.Anonymous, exp.Func, exp.Unnest)):
            fn_name = (
                "UNNEST"
                if isinstance(item, exp.Unnest)
                else (item.name if isinstance(item, exp.Anonymous) else item.sql_name())
            )
            fn_loc = locator.locate_function_call(fn_name)
            return ctx.upsert_node(
                object_type=ObjectType.FUNCTION,
                name=fn_name,
                full_name=fn_name,
                alias=item.alias or None,
                origin="Table-Valued / Set-Returning Function",
                parent_object=unit.parent_object,
                operation="TVF CALL",
                subtype="TABLE_VALUED_FUNCTION",
                location=fn_loc,
            )

        return None

    def _register_table_expression(
        self,
        table_expr: exp.Table,
        operation: str,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
        override_full_stmt_loc: bool = False,
    ) -> DiagramNode:
        tbl_name = table_expr.name
        # SQLGlot v25-v30 T-SQL sets temporary=True / global_=True on Identifier and strips leading # / ##
        ident_this = table_expr.this
        if isinstance(ident_this, exp.Identifier):
            if ident_this.args.get("global_") and not tbl_name.startswith("##"):
                tbl_name = f"##{tbl_name}"
            elif ident_this.args.get("temporary") and not tbl_name.startswith("#"):
                tbl_name = f"#{tbl_name}"
        low_tbl = tbl_name.lower()

        catalog = table_expr.catalog or None
        db = table_expr.db or None
        dblink = dblink_map.get(low_tbl) or table_expr.args.get("dblink")
        if isinstance(dblink, exp.Expression):
            dblink = dblink.name

        # Restore T-SQL 4-part Linked Server metadata if captured
        parts_for_locator = [p for p in (catalog, db, tbl_name) if p]
        if low_tbl in four_part_map:
            srv4, db4, sch4, tbl4 = four_part_map[low_tbl]
            catalog = f"{srv4}.{db4}"
            db = sch4
            tbl_name = tbl4
            parts_for_locator = [srv4, db4, sch4, tbl4]

        classification = ctx.plugin.classify_table(
            catalog=catalog,
            db=db,
            table_name=tbl_name,
            dblink=str(dblink) if dblink else None,
            bundle=bundle,
        )

        # If inside OPENQUERY / dblink remote statement, bind remote server!
        if unit.remote_server and not classification.server:
            classification.server = unit.remote_server
            classification.full_name = f"{unit.remote_server}.{classification.full_name}"
            classification.origin = f"Linked/Remote: {unit.remote_server} · {classification.origin}"

        alias = table_expr.alias or None
        loc = (
            locator.full_location()
            if override_full_stmt_loc
            else locator.locate_identifier_sequence(parts_for_locator, alias=alias)
        )

        # Extract table hints (e.g., T-SQL WITH (NOLOCK))
        hints: list[str] = []
        if table_expr.args.get("hints"):
            hints = [h.sql(dialect=ctx.plugin.sqlglot_dialect) for h in table_expr.args["hints"]]

        node = ctx.upsert_node(
            object_type=classification.object_type,
            name=classification.name,
            full_name=classification.full_name,
            alias=alias,
            origin=classification.origin,
            location=loc,
            server=classification.server,
            database=classification.database,
            schema_name=classification.schema_name,
            parent_object=unit.parent_object,
            operation=operation,
            subtype=classification.subtype,
            metadata={"hints": hints} if hints else {},
        )

        if alias:
            ctx.add_alias(alias, node, unit.parent_object, loc)

        # Ensure Linked Server / DB Link node + REMOTE_SOURCE edge
        if classification.server:
            srv_node = ctx.ensure_linked_server_node(classification.server, loc)
            ctx.add_edge(
                source_id=srv_node.id,
                target_id=node.id,
                kind=EdgeKind.REMOTE_SOURCE,
                label="DB LINK / LINKED SERVER",
                location=loc,
                relationship="USES_REMOTE",
            )

        return node

    def _create_subquery_node(
        self,
        subq: exp.Subquery,
        alias_override: Optional[str],
        subtype: str,
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
    ) -> DiagramNode:
        idx = ctx.next_subquery_index()
        alias = alias_override or subq.alias or None
        display_name = alias or f"Subquery_{idx}"
        unique_full = f"subquery::{idx}::{display_name}"
        sub_loc = locator.locate_subquery(alias=alias)

        sub_node = ctx.upsert_node(
            object_type=ObjectType.SUBQUERY,
            name=display_name,
            full_name=unique_full,
            alias=alias,
            origin=f"Inline Subquery ({subtype.replace('_', ' ').title()})",
            location=sub_loc,
            parent_object=unit.parent_object,
            operation="SUBQUERY",
            subtype=subtype,
        )
        if alias:
            ctx.add_alias(alias, sub_node, unit.parent_object, sub_loc)

        if subq.this:
            self._analyze_query_expression(
                query_expr=subq.this,
                target_node=sub_node,
                target_edge_label="FEEDS SUBQUERY",
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=cte_map,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
        return sub_node

    def _process_join(
        self,
        join_expr: exp.Join,
        driving_node: Optional[DiagramNode],
        alias_map: dict[str, DiagramNode],
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
    ) -> Optional[DiagramNode]:
        joined_item = join_expr.this
        if joined_item is None:
            return None

        join_label = self._format_join_type(join_expr)
        joined_node = self._resolve_source_item(
            item=joined_item,
            unit=unit,
            bundle=bundle,
            locator=locator,
            ctx=ctx,
            cte_map=cte_map,
            dblink_map=dblink_map,
            four_part_map=four_part_map,
            subquery_subtype="JOIN_SUBQUERY",
        )
        if not joined_node:
            return None

        # Keep existing aliases BEFORE adding joined_node so ON resolution knows left vs right partners!
        prior_aliases = dict(alias_map)
        self._register_scope_alias(joined_item, joined_node, alias_map, unit, ctx)

        join_loc = locator.locate_join_around(joined_node.location)
        on_expr = join_expr.args.get("on")
        using_expr = join_expr.args.get("using")

        cond_sql: Optional[str] = None
        partner_nodes: list[DiagramNode] = []
        left_cols: list[str] = []
        right_cols: list[str] = []

        if on_expr is not None:
            cond_sql = on_expr.sql(dialect=ctx.plugin.sqlglot_dialect)
            for col in on_expr.find_all(exp.Column):
                qual = (col.table or "").lower()
                c_name = col.name
                owner = alias_map.get(qual) if qual else None
                if owner:
                    ctx.attach_column(node=owner, col_name=c_name, role="JOIN", location=join_loc)
                    if owner.id == joined_node.id:
                        if c_name not in right_cols:
                            right_cols.append(c_name)
                    else:
                        if c_name not in left_cols:
                            left_cols.append(c_name)
                        if all(p.id != owner.id for p in partner_nodes):
                            partner_nodes.append(owner)
        elif using_expr:
            cols_u = [u.name for u in using_expr if u.name]
            cond_sql = f"USING ({', '.join(cols_u)})"
            left_cols.extend(cols_u)
            right_cols.extend(cols_u)
            for c_u in cols_u:
                ctx.attach_column(node=joined_node, col_name=c_u, role="JOIN", location=join_loc)
                if driving_node:
                    ctx.attach_column(node=driving_node, col_name=c_u, role="JOIN", location=join_loc)

        # Also check lateral/apply correlated column references inside joined subquery/TVF!
        if not partner_nodes and isinstance(joined_item, (exp.Lateral, exp.Subquery, exp.Table)):
            for col in join_expr.find_all(exp.Column):
                qual = (col.table or "").lower()
                if qual and qual in prior_aliases:
                    p_node = prior_aliases[qual]
                    ctx.attach_column(node=p_node, col_name=col.name, role="JOIN", location=join_loc)
                    if col.name not in left_cols:
                        left_cols.append(col.name)
                    if all(p.id != p_node.id for p in partner_nodes):
                        partner_nodes.append(p_node)

        if not partner_nodes and driving_node and driving_node.id != joined_node.id:
            partner_nodes.append(driving_node)

        for partner in partner_nodes:
            ctx.add_edge(
                source_id=partner.id,
                target_id=joined_node.id,
                kind=EdgeKind.JOIN,
                label=join_label,
                join_type=join_label,
                condition=cond_sql,
                source_columns=left_cols,
                target_columns=right_cols,
                location=join_loc,
                relationship="JOINS_WITH",
            )

        return joined_node

    @staticmethod
    def _format_join_type(join_expr: exp.Join) -> str:
        kind = (join_expr.kind or "").upper()  # INNER, OUTER, CROSS, SEMI, ANTI, STRAIGHT
        side = (join_expr.side or "").upper()  # LEFT, RIGHT, FULL
        method = (join_expr.method or "").upper()  # HASH, MERGE, LATERAL, APPLY
        sql_preview = join_expr.sql().upper()

        if "CROSS APPLY" in sql_preview[:30]:
            return "CROSS APPLY"
        if "OUTER APPLY" in sql_preview[:30]:
            return "OUTER APPLY"
        if "STRAIGHT_JOIN" in sql_preview[:30]:
            return "STRAIGHT_JOIN"
        if join_expr.args.get("join_hint") or "APPLY" in method:
            return f"{side or kind} APPLY".strip()
        if isinstance(join_expr.this, exp.Lateral) or "LATERAL" in sql_preview[:35]:
            base = " ".join(p for p in (side, kind, "JOIN LATERAL") if p)
            return base or "JOIN LATERAL"

        if not side and not kind:
            # Implicit comma join (`FROM a, b`) in SQLGlot has no side/kind and starts without JOIN keyword
            if not sql_preview.lstrip().startswith(("JOIN", "NATURAL", "ASOF")):
                return "IMPLICIT CROSS JOIN"
            return "INNER JOIN"

        parts = [p for p in (side, kind, "JOIN") if p]
        label = " ".join(parts)
        return "INNER JOIN" if label == "JOIN" else label

    @staticmethod
    def _resolve_column_owner(
        qual: str,
        col_name: str,
        alias_map: dict[str, DiagramNode],
        scope_sources: list[DiagramNode],
    ) -> Optional[DiagramNode]:
        if qual:
            return alias_map.get(qual)
        unique_sources: list[DiagramNode] = []
        seen_ids: set[str] = set()
        for s in scope_sources:
            if s.id not in seen_ids:
                unique_sources.append(s)
                seen_ids.add(s.id)
        if len(unique_sources) == 1:
            return unique_sources[0]
        target_low = col_name.lower()
        matches = [
            s
            for s in unique_sources
            if any(not c.is_wildcard and c.name.lower() == target_low for c in s.columns)
        ]
        return matches[0] if len(matches) == 1 else None

    def _process_projection(
        self,
        proj: exp.Expression,
        target_node: Optional[DiagramNode],
        scope_sources: list[DiagramNode],
        alias_map: dict[str, DiagramNode],
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
    ) -> None:
        # Handle scalar subqueries inside SELECT expressions (both exp.Subquery and direct exp.Select)
        enclosing_select = proj.find_ancestor(exp.Select)
        seen_proj_selects: set[int] = set()
        for subq in proj.find_all(exp.Subquery):
            if subq.find_ancestor(exp.Select) is not enclosing_select:
                continue
            if isinstance(subq.this, exp.Select):
                seen_proj_selects.add(id(subq.this))
            sq_node = self._create_subquery_node(
                subq=subq,
                alias_override=proj.alias if isinstance(proj, exp.Alias) and proj.this is subq else None,
                subtype="SCALAR_SUBQUERY",
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=cte_map,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            if target_node:
                ctx.add_edge(
                    source_id=sq_node.id,
                    target_id=target_node.id,
                    kind=EdgeKind.DATA_FLOW,
                    label="SCALAR SUBQUERY",
                    location=sq_node.location,
                    relationship="READS_FROM",
                )
        for direct_sel in proj.find_all(exp.Select):
            if id(direct_sel) in seen_proj_selects or direct_sel.find_ancestor(exp.Select) is not enclosing_select:
                continue
            sq_node = self._create_subquery_node(
                subq=exp.Subquery(this=direct_sel),
                alias_override=proj.alias if isinstance(proj, exp.Alias) else None,
                subtype="SCALAR_SUBQUERY",
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=cte_map,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            if target_node:
                ctx.add_edge(
                    source_id=sq_node.id,
                    target_id=target_node.id,
                    kind=EdgeKind.DATA_FLOW,
                    label="SCALAR SUBQUERY",
                    location=sq_node.location,
                    relationship="READS_FROM",
                )

        proj_sql = proj.sql(dialect=ctx.plugin.sqlglot_dialect)
        proj_loc = locator.locate_text_fragment(proj_sql)

        # Wildcard `*` or `t.*` (with automatic DDL / upstream schema expansion when columns are known)
        if isinstance(proj, exp.Star) or (isinstance(proj, exp.Column) and isinstance(proj.this, exp.Star)):
            qual = (proj.table or "").lower() if isinstance(proj, exp.Column) else ""
            if qual:
                owner = alias_map.get(qual)
                candidates = [owner] if owner else []
            else:
                candidates = []
                seen_cand: set[str] = set()
                for s in scope_sources:
                    if s.id not in seen_cand:
                        candidates.append(s)
                        seen_cand.add(s.id)

            expanded_any = False
            for cand in candidates:
                known_cols = [c for c in cand.columns if not c.is_wildcard]
                if known_cols:
                    expanded_any = True
                    for kc in known_cols:
                        ctx.attach_column(
                            node=cand,
                            col_name=kc.name,
                            data_type=kc.data_type,
                            role="SELECT",
                            location=proj_loc,
                        )
                        if target_node:
                            ctx.attach_column(
                                node=target_node,
                                col_name=kc.name,
                                data_type=kc.data_type,
                                role="SELECT",
                                source_table=cand.full_name,
                                source_column=kc.name,
                                source_refs=[(cand.id, kc.name)],
                                location=proj_loc,
                            )
                else:
                    ctx.attach_column(node=cand, col_name="*", role="SELECT", is_wildcard=True, location=proj_loc)
                    if target_node:
                        ctx.attach_column(
                            node=target_node,
                            col_name=f"{proj.table}.*" if isinstance(proj, exp.Column) and proj.table else f"{cand.name}.*",
                            role="SELECT",
                            source_table=cand.full_name,
                            source_column="*",
                            source_refs=[(cand.id, "*")],
                            is_wildcard=True,
                            location=proj_loc,
                        )

            if not candidates and target_node and not expanded_any:
                ctx.attach_column(
                    node=target_node,
                    col_name=f"{proj.table}.*" if isinstance(proj, exp.Column) and proj.table else "*",
                    role="SELECT",
                    is_wildcard=True,
                    location=proj_loc,
                )
            return

        col_alias = proj.alias if isinstance(proj, exp.Alias) else None
        inner = proj.this if isinstance(proj, exp.Alias) else proj

        if isinstance(inner, exp.Column):
            qual = (inner.table or "").lower()
            src_owner = self._resolve_column_owner(qual, inner.name, alias_map, scope_sources)
            if src_owner:
                ctx.attach_column(
                    node=src_owner,
                    col_name=inner.name,
                    alias=col_alias,
                    role="SELECT",
                    location=proj_loc,
                )
            if target_node:
                out_col = ctx.attach_column(
                    node=target_node,
                    col_name=col_alias or inner.name,
                    alias=col_alias,
                    expression=proj_sql if col_alias else None,
                    role="SELECT",
                    source_table=src_owner.full_name if src_owner else (inner.table or None),
                    source_column=inner.name,
                    source_refs=[(src_owner.id, inner.name)] if src_owner else None,
                    location=proj_loc,
                )
                if col_alias:
                    ctx.add_column_alias(col_alias, out_col, target_node, proj_loc)
            return

        # Computed expression / Function / CASE / Arithmetic
        referenced_cols = list(inner.find_all(exp.Column))
        first_src_table: Optional[str] = None
        first_src_col: Optional[str] = None
        all_src_refs: list[tuple[str, str]] = []
        for r_col in referenced_cols:
            if isinstance(r_col.this, exp.Star):
                continue
            qual = (r_col.table or "").lower()
            src_owner = self._resolve_column_owner(qual, r_col.name, alias_map, scope_sources)
            if src_owner:
                ctx.attach_column(node=src_owner, col_name=r_col.name, role="SELECT", location=proj_loc)
                all_src_refs.append((src_owner.id, r_col.name))
                if first_src_table is None:
                    first_src_table = src_owner.full_name
                    first_src_col = r_col.name

        out_name = col_alias or proj_sql[:48]
        if target_node:
            out_col = ctx.attach_column(
                node=target_node,
                col_name=out_name,
                alias=col_alias,
                expression=proj_sql,
                role="SELECT",
                source_table=first_src_table,
                source_column=first_src_col,
                source_refs=all_src_refs or None,
                is_computed=True,
                location=proj_loc,
            )
            if col_alias:
                ctx.add_column_alias(col_alias, out_col, target_node, proj_loc)

    def _process_filter_clause(
        self,
        clause_expr: exp.Expression,
        target_node: Optional[DiagramNode],
        alias_map: dict[str, DiagramNode],
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        cte_map: dict[str, DiagramNode],
        dblink_map: dict[str, str],
        four_part_map: dict[str, tuple[str, str, str, str]],
    ) -> None:
        parent_select = clause_expr.find_ancestor(exp.Select)

        # 1. Mark filter columns & detect legacy implicit WHERE joins (`a.id = b.a_id` or Oracle `(+)`)
        for eq in clause_expr.find_all(exp.EQ):
            if eq.find_ancestor(exp.Select) is not parent_select:
                continue
            left_cols = list(eq.left.find_all(exp.Column)) if eq.left else []
            right_cols = list(eq.right.find_all(exp.Column)) if eq.right else []
            if len(left_cols) == 1 and len(right_cols) == 1:
                lc, rc = left_cols[0], right_cols[0]
                lo = alias_map.get((lc.table or "").lower())
                ro = alias_map.get((rc.table or "").lower())
                if lo and ro and lo.id != ro.id:
                    eq_sql = eq.sql(dialect=ctx.plugin.sqlglot_dialect)
                    is_oracle_outer = "(+)" in eq_sql or any(isinstance(p, exp.Join) for p in eq.walk())
                    j_type = "ORACLE (+) OUTER JOIN" if is_oracle_outer else "WHERE IMPLICIT JOIN"
                    eq_loc = locator.locate_text_fragment(eq_sql)
                    ctx.attach_column(node=lo, col_name=lc.name, role="JOIN", location=eq_loc)
                    ctx.attach_column(node=ro, col_name=rc.name, role="JOIN", location=eq_loc)
                    ctx.add_edge(
                        source_id=lo.id,
                        target_id=ro.id,
                        kind=EdgeKind.JOIN,
                        label=j_type,
                        join_type=j_type,
                        condition=eq_sql,
                        source_columns=[lc.name],
                        target_columns=[rc.name],
                        location=eq_loc,
                        relationship="JOINS_WITH",
                    )

        for col in clause_expr.find_all(exp.Column):
            if col.find_ancestor(exp.Select) is not parent_select:
                continue
            qual = (col.table or "").lower()
            owner = self._resolve_column_owner(
                qual, col.name, alias_map, list(alias_map.values())
            )
            if owner:
                ctx.attach_column(
                    node=owner,
                    col_name=col.name,
                    role="WHERE",
                    location=locator.locate_text_fragment(col.sql(dialect=ctx.plugin.sqlglot_dialect)),
                )

        # 2. Subqueries in WHERE / HAVING (`EXISTS (SELECT ...)`, `col IN (SELECT ...)`, comparison)
        seen_filter_selects: set[int] = set()
        for subq in clause_expr.find_all(exp.Subquery):
            if subq.find_ancestor(exp.Select) is not parent_select:
                continue
            if isinstance(subq.this, exp.Select):
                seen_filter_selects.add(id(subq.this))
            anc_exists = subq.find_ancestor(exp.Exists)
            anc_in = subq.find_ancestor(exp.In)
            if isinstance(subq.parent, exp.Exists) or (anc_exists and anc_exists.find_ancestor(exp.Select) is parent_select):
                subtype = "EXISTS_SUBQUERY"
                edge_lbl = "WHERE EXISTS"
            elif isinstance(subq.parent, exp.In) or (anc_in and anc_in.find_ancestor(exp.Select) is parent_select):
                subtype = "IN_SUBQUERY"
                edge_lbl = "WHERE IN"
            else:
                subtype = "FILTER_SUBQUERY"
                edge_lbl = "FILTER SUBQUERY"

            sq_node = self._create_subquery_node(
                subq=subq,
                alias_override=None,
                subtype=subtype,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=cte_map,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            if target_node:
                ctx.add_edge(
                    source_id=sq_node.id,
                    target_id=target_node.id,
                    kind=EdgeKind.DEPENDENCY,
                    label=edge_lbl,
                    location=sq_node.location,
                    relationship="READS_FROM",
                )

        # Also handle direct `exp.Select` inside `EXISTS`, `IN`, or filter comparisons (SQLGlot v30+)
        for direct_sel in clause_expr.find_all(exp.Select):
            if id(direct_sel) in seen_filter_selects or direct_sel.find_ancestor(exp.Select) is not parent_select:
                continue
            seen_filter_selects.add(id(direct_sel))
            anc_exists = direct_sel.find_ancestor(exp.Exists)
            anc_in = direct_sel.find_ancestor(exp.In)
            if anc_exists and anc_exists.find_ancestor(exp.Select) is parent_select:
                subtype = "EXISTS_SUBQUERY"
                edge_lbl = "WHERE EXISTS"
            elif anc_in and anc_in.find_ancestor(exp.Select) is parent_select:
                subtype = "IN_SUBQUERY"
                edge_lbl = "WHERE IN"
            else:
                subtype = "FILTER_SUBQUERY"
                edge_lbl = "FILTER SUBQUERY"

            sq_node = self._create_subquery_node(
                subq=exp.Subquery(this=direct_sel),
                alias_override=None,
                subtype=subtype,
                unit=unit,
                bundle=bundle,
                locator=locator,
                ctx=ctx,
                cte_map=cte_map,
                dblink_map=dblink_map,
                four_part_map=four_part_map,
            )
            if target_node:
                ctx.add_edge(
                    source_id=sq_node.id,
                    target_id=target_node.id,
                    kind=EdgeKind.DEPENDENCY,
                    label=edge_lbl,
                    location=sq_node.location,
                    relationship="READS_FROM",
                )

    @staticmethod
    def _mark_clause_columns(
        clause_expr: exp.Expression,
        role: str,
        alias_map: dict[str, DiagramNode],
        scope_sources: list[DiagramNode],
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
    ) -> None:
        parent_sel = clause_expr.find_ancestor(exp.Select)
        for col in clause_expr.find_all(exp.Column):
            if col.find_ancestor(exp.Select) is not parent_sel:
                continue
            qual = (col.table or "").lower()
            owner = StaticSqlAnalyzer._resolve_column_owner(qual, col.name, alias_map, scope_sources)
            if owner:
                ctx.attach_column(
                    node=owner,
                    col_name=col.name,
                    role=role,
                    location=locator.locate_text_fragment(col.sql(dialect=ctx.plugin.sqlglot_dialect)),
                )

    _IGNORED_FUNC_NAMES = {
        "STAR", "LITERAL", "COLUMN", "ANONYMOUS", "AND", "OR", "NOT", "XOR",
        "EXISTS", "IN", "BETWEEN", "IS", "LIKE", "ILIKE", "CASE", "IF",
        "OPENQUERY", "OPENROWSET", "DBLINK", "EQ", "NEQ", "GT", "GTE", "LT", "LTE",
    }

    def _extract_functions_in_scope(
        self,
        scope_ast: exp.Expression,
        consumer_node: Optional[DiagramNode],
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
        unit: SqlStatementUnit,
    ) -> None:
        for fn in scope_ast.find_all(exp.Func):
            # Only collect functions belonging directly to this SELECT/DML scope (not nested subqueries/CTEs)
            if isinstance(scope_ast, exp.Select) and fn.find_ancestor(exp.Select) is not scope_ast:
                continue
            # Skip boolean connectors, predicates, binary/unary operators, and casts
            if isinstance(fn, (exp.Connector, exp.Predicate, exp.Binary, exp.Unary, exp.Paren, exp.Cast, exp.TryCast)):
                continue

            schema_qual: Optional[str] = None
            if isinstance(fn.parent, exp.Dot) and isinstance(fn.parent.this, (exp.Identifier, exp.Column, exp.Var)):
                schema_qual = fn.parent.this.name

            raw_name = fn.name if isinstance(fn, exp.Anonymous) else fn.sql_name()
            if not raw_name or raw_name.upper() in self._IGNORED_FUNC_NAMES:
                continue

            # Verify function name actually appears as `func_name(` in the user's original statement
            # (eliminates internal SQLGlot normalization wrappers like TS_OR_DS_TO_DATE)
            if not re.search(rf"\b{re.escape(raw_name)}\s*\(", unit.sql, flags=re.IGNORECASE):
                # Check SQL representation fallback (e.g., NVL parsed as exp.Coalesce -> sql_name 'COALESCE', check dialect SQL!)
                rendered = fn.sql(dialect=ctx.plugin.sqlglot_dialect)
                m_head = re.match(r"^([A-Za-z_][A-Za-z0-9_$]*)\s*\(", rendered)
                if m_head and re.search(rf"\b{re.escape(m_head.group(1))}\s*\(", unit.sql, flags=re.IGNORECASE):
                    raw_name = m_head.group(1)
                else:
                    continue

            full_fn = f"{schema_qual}.{raw_name}" if schema_qual else raw_name
            is_window = isinstance(fn.parent, exp.Window)
            is_agg = isinstance(fn, exp.AggFunc)
            is_udf = bool(schema_qual) or not ctx.plugin.is_builtin_function(raw_name)

            if is_udf:
                subtype = "USER_DEFINED_FUNCTION"
                origin = f"Schema: {schema_qual}" if schema_qual else "User-Defined Function (UDF)"
            elif is_window:
                subtype = "WINDOW_FUNCTION"
                origin = f"{ctx.plugin.display_name} Window / Analytic Function"
            elif is_agg:
                subtype = "AGGREGATE_FUNCTION"
                origin = f"{ctx.plugin.display_name} Aggregate Function"
            else:
                subtype = "BUILTIN_FUNCTION"
                origin = f"{ctx.plugin.display_name} Built-in Scalar Function"

            fn_loc = locator.locate_function_call(full_fn)
            fn_node = ctx.upsert_node(
                object_type=ObjectType.FUNCTION,
                name=raw_name.upper() if not is_udf else raw_name,
                full_name=full_fn.upper() if not is_udf else full_fn,
                origin=origin,
                location=fn_loc,
                schema_name=schema_qual,
                parent_object=unit.parent_object,
                operation="FUNCTION CALL",
                subtype=subtype,
            )
            if consumer_node and consumer_node.id != fn_node.id:
                ctx.add_edge(
                    source_id=fn_node.id,
                    target_id=consumer_node.id,
                    kind=EdgeKind.DEPENDENCY,
                    label="COMPUTES" if not is_udf else "UDF CALL",
                    location=fn_loc,
                    relationship="CALLS" if is_udf else "READS_FROM",
                )

    @staticmethod
    def _register_scope_alias(
        item: exp.Expression,
        node: DiagramNode,
        alias_map: dict[str, DiagramNode],
        unit: SqlStatementUnit,
        ctx: "_AnalysisContext",
    ) -> None:
        alias_map[node.name.lower()] = node
        alias_map[node.full_name.lower()] = node
        alias = item.alias or None
        if alias:
            alias_map[alias.lower()] = node
            ctx.attach_node_alias(node, alias)
            ctx.add_alias(alias, node, unit.parent_object, node.location)

    @staticmethod
    def _fallback_regex_extract(
        unit: SqlStatementUnit,
        bundle: PreAnalysisBundle,
        locator: TokenSpanLocator,
        ctx: "_AnalysisContext",
    ) -> None:
        """Resilient static fallback if a statement contains exotic procedural syntax."""
        tbl_re = re.compile(
            r"\b(?:FROM|JOIN|INTO|UPDATE|MERGE\s+INTO)\s+((?:\[[^\]]+\]|\"[^\"]+\"|`[^`]+`|[A-Za-z0-9_#@$]+)(?:\.(?:\[[^\]]+\]|\"[^\"]+\"|`[^`]+`|[A-Za-z0-9_#@$]+)){0,3})(?:@([A-Za-z0-9_$.]+))?",
            flags=re.IGNORECASE,
        )
        for m in tbl_re.finditer(unit.sql):
            raw_ref = m.group(1)
            dblink = m.group(2)
            cleaned = ctx.plugin.clean_ident(raw_ref)
            if cleaned.upper() in ("SELECT", "DUAL", "VALUES", "LATERAL", "UNNEST"):
                continue
            parts = [p for p in cleaned.split(".") if p]
            cat: Optional[str] = None
            db: Optional[str] = None
            tname = parts[-1]
            if len(parts) == 4:
                cat = f"{parts[0]}.{parts[1]}"
                db = parts[2]
            elif len(parts) == 3:
                cat, db = parts[0], parts[1]
            elif len(parts) == 2:
                db = parts[0]

            classification = ctx.plugin.classify_table(cat, db, tname, dblink, bundle)
            loc = ctx.source_map.location(unit.base_offset + m.start(1), unit.base_offset + m.end())
            node = ctx.upsert_node(
                object_type=classification.object_type,
                name=classification.name,
                full_name=classification.full_name,
                origin=classification.origin,
                location=loc,
                server=classification.server,
                database=classification.database,
                schema_name=classification.schema_name,
                parent_object=unit.parent_object,
                operation="STATIC_SCAN",
                subtype=classification.subtype,
            )
            if classification.server:
                srv = ctx.ensure_linked_server_node(classification.server, loc)
                ctx.add_edge(
                    source_id=srv.id,
                    target_id=node.id,
                    kind=EdgeKind.REMOTE_SOURCE,
                    label="REMOTE ACCESS",
                    location=loc,
                    relationship="USES_REMOTE",
                )


class _AnalysisContext:
    """Mutable graph & inventory builder during static SQL analysis."""

    def __init__(self, plugin: BaseDialectPlugin, source_map: SourceMap) -> None:
        self.plugin = plugin
        self.source_map = source_map
        self.nodes_by_key: dict[str, DiagramNode] = {}
        self.nodes_by_id: dict[str, DiagramNode] = {}
        self.edges_by_key: dict[str, DiagramEdge] = {}
        self.aliases: list[AliasRecord] = []
        self._alias_keys: set[tuple[str, str]] = set()
        self.dependencies: list[DependencyRecord] = []
        self._dep_keys: set[tuple[str, str, str]] = set()
        self.diagnostics: list[DiagnosticMessage] = []
        self.statement_count: int = 0
        self._subq_counter: int = 0
        self._col_counter: int = 0
        self._edge_counter: int = 0

    def next_subquery_index(self) -> int:
        self._subq_counter += 1
        return self._subq_counter

    def upsert_node(
        self,
        object_type: ObjectType,
        name: str,
        full_name: str,
        origin: str,
        location: SourceLocation,
        alias: Optional[str] = None,
        server: Optional[str] = None,
        database: Optional[str] = None,
        schema_name: Optional[str] = None,
        parent_object: Optional[str] = None,
        operation: Optional[str] = None,
        subtype: Optional[str] = None,
        metadata: Optional[dict] = None,
    ) -> DiagramNode:
        norm_key = f"{object_type.value}::{full_name.lower()}"
        existing = self.nodes_by_key.get(norm_key)
        if existing:
            if alias:
                self.attach_node_alias(existing, alias)
            # Upgrade location if existing was a short EXEC call and new is CREATE definition
            if operation and operation.startswith("CREATE") and not (existing.operation or "").startswith("CREATE"):
                existing.operation = operation
                existing.location = location
            if subtype and not existing.subtype:
                existing.subtype = subtype
            if server and not existing.server:
                existing.server = server
            if database and not existing.database:
                existing.database = database
            if schema_name and not existing.schema_name:
                existing.schema_name = schema_name
            if metadata:
                existing.metadata.update(metadata)
            return existing

        node_id = f"node_{len(self.nodes_by_id) + 1}_{re.sub(r'[^a-zA-Z0-9_]', '_', name)[:24]}"
        aliases_list = [alias] if alias else []
        node = DiagramNode(
            id=node_id,
            object_type=object_type,
            name=name,
            full_name=full_name,
            alias=alias,
            aliases=aliases_list,
            origin=origin,
            server=server,
            database=database,
            schema_name=schema_name,
            parent_object=parent_object,
            operation=operation,
            subtype=subtype,
            metadata=metadata or {},
            location=location,
        )
        self.nodes_by_key[norm_key] = node
        self.nodes_by_id[node_id] = node
        return node

    @staticmethod
    def attach_node_alias(node: DiagramNode, alias: str) -> None:
        if not alias or alias.lower() == node.name.lower():
            return
        if all(a.lower() != alias.lower() for a in node.aliases):
            node.aliases.append(alias)
        if not node.alias:
            node.alias = alias

    def ensure_linked_server_node(self, server_name: str, location: SourceLocation) -> DiagramNode:
        return self.upsert_node(
            object_type=ObjectType.LINKED_SERVER,
            name=server_name,
            full_name=server_name,
            origin=f"{self.plugin.display_name} Remote Server / Database Link",
            location=location,
            server=server_name,
            operation="REMOTE LINK",
            subtype="LINKED_SERVER",
        )

    def find_node_by_full_name(self, full_name: Optional[str]) -> Optional[DiagramNode]:
        if not full_name:
            return None
        target = full_name.lower()
        for n in self.nodes_by_id.values():
            if n.full_name.lower() == target or n.name.lower() == target:
                return n
        return None

    def attach_column(
        self,
        node: DiagramNode,
        col_name: str,
        role: str,
        alias: Optional[str] = None,
        data_type: Optional[str] = None,
        expression: Optional[str] = None,
        source_table: Optional[str] = None,
        source_column: Optional[str] = None,
        is_computed: bool = False,
        is_wildcard: bool = False,
        location: Optional[SourceLocation] = None,
        source_refs: Optional[list[tuple[str, str]]] = None,
    ) -> ColumnItem:
        clean_name = col_name.strip()
        ref_models: list[ColumnSourceRef] = []
        for ref_node_id, ref_col in source_refs or []:
            if not ref_node_id or not ref_col:
                continue
            # Avoid self-references (a column pointing at itself)
            if ref_node_id == node.id and ref_col.strip().lower() == clean_name.lower():
                continue
            if any(
                r.node_id == ref_node_id and r.column.lower() == ref_col.strip().lower()
                for r in ref_models
            ):
                continue
            ref_models.append(ColumnSourceRef(node_id=ref_node_id, column=ref_col.strip()))

        for existing in node.columns:
            if existing.name.lower() == clean_name.lower():
                if role not in existing.roles:
                    existing.roles.append(role)
                if alias and not existing.alias:
                    existing.alias = alias
                if data_type and not existing.data_type:
                    existing.data_type = data_type
                if source_table and not existing.source_table:
                    existing.source_table = source_table
                if source_column and not existing.source_column:
                    existing.source_column = source_column
                for ref in ref_models:
                    if not any(
                        r.node_id == ref.node_id and r.column.lower() == ref.column.lower()
                        for r in existing.source_refs
                    ):
                        existing.source_refs.append(ref)
                return existing

        self._col_counter += 1
        col_item = ColumnItem(
            id=f"col_{self._col_counter}",
            name=clean_name,
            alias=alias,
            data_type=data_type,
            expression=expression,
            owner_id=node.id,
            owner_name=node.full_name if node.object_type != ObjectType.SUBQUERY else node.name,
            source_table=source_table,
            source_column=source_column,
            source_refs=ref_models,
            roles=[role],
            is_computed=is_computed,
            is_wildcard=is_wildcard,
            location=location or node.location,
        )
        node.columns.append(col_item)
        return col_item

    def add_alias(
        self,
        alias: str,
        target_node: DiagramNode,
        scope: Optional[str],
        location: SourceLocation,
    ) -> None:
        if not alias or alias.lower() == target_node.name.lower():
            return
        key = (alias.lower(), target_node.id)
        if key in self._alias_keys:
            return
        self._alias_keys.add(key)
        self.aliases.append(
            AliasRecord(
                alias=alias,
                target_id=target_node.id,
                target_name=target_node.full_name if target_node.object_type != ObjectType.SUBQUERY else target_node.name,
                target_type=target_node.object_type.value,
                scope=scope,
                location=location,
            )
        )

    def add_column_alias(
        self,
        alias: str,
        col: ColumnItem,
        owner_node: DiagramNode,
        location: SourceLocation,
    ) -> None:
        key = (f"col::{alias.lower()}", col.id)
        if key in self._alias_keys:
            return
        self._alias_keys.add(key)
        self.aliases.append(
            AliasRecord(
                alias=alias,
                target_id=owner_node.id,
                target_name=col.expression or f"{owner_node.name}.{col.name}",
                target_type="column",
                scope=owner_node.name,
                location=location,
            )
        )

    def add_edge(
        self,
        source_id: str,
        target_id: str,
        kind: EdgeKind,
        label: str,
        location: SourceLocation,
        relationship: str = "DEPENDS_ON",
        join_type: Optional[str] = None,
        condition: Optional[str] = None,
        source_columns: Optional[list[str]] = None,
        target_columns: Optional[list[str]] = None,
    ) -> DiagramEdge:
        dedup_key = f"{source_id}->{target_id}::{kind.value}::{join_type or label}::{condition or ''}"
        if dedup_key in self.edges_by_key:
            return self.edges_by_key[dedup_key]

        self._edge_counter += 1
        edge = DiagramEdge(
            id=f"edge_{self._edge_counter}",
            source=source_id,
            target=target_id,
            kind=kind,
            label=label,
            join_type=join_type,
            condition=condition,
            source_columns=source_columns or [],
            target_columns=target_columns or [],
            location=location,
        )
        self.edges_by_key[dedup_key] = edge

        src_node = self.nodes_by_id.get(source_id)
        tgt_node = self.nodes_by_id.get(target_id)
        if src_node and tgt_node:
            # Record semantic dependency (`tgt` depends on / reads from `src`, or `src` joins/calls `tgt`)
            if relationship in ("READS_FROM", "WRITES_TO"):
                dep_from, dep_to = (tgt_node, src_node) if relationship == "READS_FROM" else (src_node, tgt_node)
            else:
                dep_from, dep_to = src_node, tgt_node

            dep_key = (dep_from.id, dep_to.id, relationship)
            if dep_key not in self._dep_keys:
                self._dep_keys.add(dep_key)
                self.dependencies.append(
                    DependencyRecord(
                        id=f"dep_{len(self.dependencies) + 1}",
                        from_id=dep_from.id,
                        from_name=dep_from.full_name if dep_from.object_type != ObjectType.SUBQUERY else dep_from.name,
                        from_type=dep_from.object_type,
                        to_id=dep_to.id,
                        to_name=dep_to.full_name if dep_to.object_type != ObjectType.SUBQUERY else dep_to.name,
                        to_type=dep_to.object_type,
                        relationship=relationship,
                        detail=condition or label,
                        location=location,
                    )
                )
        return edge

    def build_response(self, filename: Optional[str], execution_ms: float) -> AnalyzeResponse:
        nodes = list(self.nodes_by_id.values())
        edges = list(self.edges_by_key.values())

        databases = sorted({n.database for n in nodes if n.database})
        schemas = sorted({n.schema_name for n in nodes if n.schema_name})
        tables = [n for n in nodes if n.object_type == ObjectType.TABLE]
        views = [n for n in nodes if n.object_type == ObjectType.VIEW]
        temp_tables = [n for n in nodes if n.object_type == ObjectType.TEMP_TABLE]
        ctes = [n for n in nodes if n.object_type == ObjectType.CTE]
        subqueries = [n for n in nodes if n.object_type == ObjectType.SUBQUERY]
        stored_procedures = [n for n in nodes if n.object_type == ObjectType.STORED_PROCEDURE]
        functions = [n for n in nodes if n.object_type == ObjectType.FUNCTION]
        linked_servers = [n for n in nodes if n.object_type == ObjectType.LINKED_SERVER]
        joins = [e for e in edges if e.kind == EdgeKind.JOIN]

        all_columns: list[ColumnItem] = []
        for n in nodes:
            all_columns.extend(n.columns)

        counts = {
            "statements": self.statement_count,
            "nodes": len(nodes),
            "edges": len(edges),
            "databases": len(databases),
            "schemas": len(schemas),
            "tables": len(tables),
            "views": len(views),
            "temp_tables": len(temp_tables),
            "ctes": len(ctes),
            "subqueries": len(subqueries),
            "stored_procedures": len(stored_procedures),
            "functions": len(functions),
            "linked_servers": len(linked_servers),
            "columns": len(all_columns),
            "aliases": len(self.aliases),
            "joins": len(joins),
            "dependencies": len(self.dependencies),
        }

        summary = SummaryInventory(
            statement_count=self.statement_count,
            databases=databases,
            schemas=schemas,
            tables=tables,
            views=views,
            temp_tables=temp_tables,
            ctes=ctes,
            subqueries=subqueries,
            stored_procedures=stored_procedures,
            functions=functions,
            linked_servers=linked_servers,
            columns=all_columns,
            aliases=self.aliases,
            joins=joins,
            dependencies=self.dependencies,
            counts=counts,
        )

        return AnalyzeResponse(
            dialect=self.plugin.info(),
            filename=filename,
            execution_ms=execution_ms,
            nodes=nodes,
            edges=edges,
            summary=summary,
            diagnostics=self.diagnostics,
        )


ANALYZER_ENGINE = StaticSqlAnalyzer()
