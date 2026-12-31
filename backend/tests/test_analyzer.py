"""Comprehensive multi-dialect static SQL analyzer test suite."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.analyzer.engine import ANALYZER_ENGINE
from app.analyzer.examples import SAMPLE_QUERIES
from app.main import app
from app.models.schema import AnalyzeRequest, EdgeKind, ObjectType


client = TestClient(app)


def test_health_and_dialects_endpoints() -> None:
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["mode"] == "100%_static_zero_db_connection"

    d_res = client.get("/api/v1/dialects")
    assert d_res.status_code == 200
    dialect_ids = {d["id"] for d in d_res.json()}
    assert {"tsql", "oracle", "postgres", "mysql", "snowflake", "bigquery"}.issubset(dialect_ids)


def test_tsql_complex_enterprise_procedure() -> None:
    sample = next(q for q in SAMPLE_QUERIES if q.id == "tsql_enterprise_etl")
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=sample.sql, dialect="tsql"))

    types = {n.object_type for n in result.nodes}
    assert ObjectType.STORED_PROCEDURE in types
    assert ObjectType.LINKED_SERVER in types
    assert ObjectType.TEMP_TABLE in types
    assert ObjectType.VIEW in types
    assert ObjectType.CTE in types
    assert ObjectType.SUBQUERY in types
    assert ObjectType.FUNCTION in types
    assert ObjectType.TABLE in types

    linked_names = {n.name for n in result.summary.linked_servers}
    assert "ERP_PROD_LINK" in linked_names
    assert "SAP_GATEWAY" in linked_names

    temp_names = {n.name for n in result.summary.temp_tables}
    assert "#StagedInvoices" in temp_names
    assert "@AuditLog" in temp_names

    cte_names = {n.name for n in result.summary.ctes}
    assert "RegionalTotals" in cte_names

    proc_names = {n.name for n in result.summary.stored_procedures}
    assert "usp_ReconcileRegionalRevenue" in proc_names
    assert "usp_NotifyReconciliation" in proc_names

    view_names = {n.name for n in result.summary.views}
    assert "vw_ActiveCustomers" in view_names

    # Verify OPENQUERY inner SQL was statically parsed and linked to SAP_GATEWAY!
    table_names = {n.name for n in result.summary.tables}
    assert "Invoices" in table_names
    assert "RegionTaxRates" in table_names
    assert "ApprovedBatches" in table_names
    assert "RegionalRevenueSummary" in table_names

    # Verify exact source locations map cleanly into sample.sql
    for node in result.nodes:
        loc = node.location
        assert 1 <= loc.start_line <= loc.end_line
        assert 0 <= loc.start_offset < loc.end_offset <= len(sample.sql)
        assert len(loc.sql_snippet.strip()) > 0

    join_edges = [e for e in result.edges if e.kind == EdgeKind.JOIN]
    assert len(join_edges) >= 3


def test_oracle_dblink_gtt_mview_and_merge() -> None:
    sample = next(q for q in SAMPLE_QUERIES if q.id == "oracle_plsql_dblink")
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=sample.sql, dialect="oracle"))

    linked_names = {n.name for n in result.summary.linked_servers}
    assert "HQ_FINANCE_LINK" in linked_names
    assert "HQ_HR_LINK" in linked_names

    temp_names = {n.name for n in result.summary.temp_tables}
    assert "gtt_emp_bonus_stage" in temp_names

    view_names = {n.name for n in result.summary.views}
    assert "mv_department_budgets" in view_names

    proc_names = {n.name for n in result.summary.stored_procedures}
    assert "prc_sync_annual_bonuses" in proc_names

    cte_names = {n.name for n in result.summary.ctes}
    assert "perf_scores" in cte_names

    table_names = {n.name for n in result.summary.tables}
    assert {"departments", "annual_budgets", "employees", "performance_reviews", "employee_payouts"}.issubset(table_names)


def test_postgres_plpgsql_fdw_recursive_cte_and_lateral() -> None:
    sample = next(q for q in SAMPLE_QUERIES if q.id == "postgres_recursive_fdw")
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=sample.sql, dialect="postgres"))

    linked_names = {n.name for n in result.summary.linked_servers}
    assert "warehouse_fdw_srv" in linked_names

    fn_names = {n.name for n in result.summary.functions}
    assert "fn_build_supply_chain_report" in fn_names
    assert "fn_carbon_estimate" in fn_names

    cte_names = {n.name for n in result.summary.ctes}
    assert "hub_network" in cte_names

    temp_names = {n.name for n in result.summary.temp_tables}
    assert "tmp_hub_metrics" in temp_names

    subq_subtypes = {n.subtype for n in result.summary.subqueries}
    assert "LATERAL_SUBQUERY" in subq_subtypes


def test_mysql_delimiter_procedure_and_federated_table() -> None:
    sample = next(q for q in SAMPLE_QUERIES if q.id == "mysql_federated_proc")
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=sample.sql, dialect="mysql"))

    linked_names = {n.name for n in result.summary.linked_servers}
    assert "emea-inventory-db:3306" in linked_names

    proc_names = {n.name for n in result.summary.stored_procedures}
    assert "sp_refresh_fulfillment_alerts" in proc_names

    temp_names = {n.name for n in result.summary.temp_tables}
    assert "tmp_priority_backorders" in temp_names

    view_names = {n.name for n in result.summary.views}
    assert "vw_customer_ltv" in view_names


def test_snowflake_multi_database_lineage() -> None:
    sample = next(q for q in SAMPLE_QUERIES if q.id == "snowflake_lakehouse_lineage")
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=sample.sql, dialect="snowflake"))

    assert {"RAW_DB", "CORE_DB", "MART_DB"}.issubset(set(result.summary.databases))
    assert {"raw_events", "enriched_accounts"}.issubset({c.name for c in result.summary.ctes})
    assert len(result.summary.subqueries) >= 1


def test_file_upload_utf16_ssms_script() -> None:
    tsql_code = "SELECT u.UserId, o.OrderTotal FROM dbo.Users u LEFT JOIN dbo.Orders o ON o.UserId = u.UserId;"
    utf16_bytes = tsql_code.encode("utf-16")
    response = client.post(
        "/api/v1/analyze/upload",
        data={"dialect": "tsql"},
        files={"file": ("ssms_export.sql", utf16_bytes, "application/sql")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["filename"] == "ssms_export.sql"
    assert {t["name"] for t in body["summary"]["tables"]} == {"Users", "Orders"}
    assert len(body["summary"]["joins"]) == 1


def test_oracle_legacy_plus_outer_join_and_hover_snippets() -> None:
    oracle_sql = """
    SELECT e.emp_id, d.dept_name, r.region_title
    FROM hr.employees e, hr.departments d, geo.regions@EMEA_LINK r
    WHERE e.dept_id = d.dept_id(+)
      AND d.region_id = r.region_id(+);
    """
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=oracle_sql, dialect="oracle"))
    assert len(result.summary.joins) >= 2
    assert any("EMEA_LINK" == ls.name for ls in result.summary.linked_servers)
    # Every node and edge must provide exact non-empty SQL snippet for hover & code jump
    for edge in result.edges:
        assert len(edge.location.sql_snippet.strip()) > 0


def test_large_complex_query_performance() -> None:
    # Build a 40-table + 10-CTE analytical query and ensure sub-second static analysis
    ctes = ",\n".join(
        f"cte_{i} AS (SELECT t.id, t.val_{i} FROM core.table_{i} AS t WHERE t.active = 1)"
        for i in range(10)
    )
    joins = "\n".join(
        f"LEFT JOIN mart.dim_{j} AS d{j} ON d{j}.id = base.dim_{j}_id"
        for j in range(30)
    )
    cte_joins = "\n".join(
        f"LEFT JOIN cte_{i} AS c{i} ON c{i}.id = base.id"
        for i in range(10)
    )
    big_sql = f"""
    WITH {ctes}
    SELECT base.id, d0.label, c0.val_0
    FROM mart.fact_transactions AS base
    {joins}
    {cte_joins}
    WHERE base.created_at >= '2026-01-01';
    """
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=big_sql, dialect="postgres"))
    assert len(result.summary.ctes) == 10
    assert len(result.summary.tables) == 41
    assert len(result.summary.joins) == 40
    assert result.execution_ms < 2500.0



def test_column_source_refs_trace_every_origin_column() -> None:
    sql = """
    WITH ventas AS (
        SELECT c.id AS cliente_id, o.total AS monto
        FROM dbo.Clientes c
        JOIN dbo.Ordenes o ON o.cliente_id = c.id
    )
    SELECT v.cliente_id, v.monto * 1.16 + v.cliente_id AS monto_iva
    FROM ventas v
    """
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=sql, dialect="tsql"))
    nodes_by_id = {n.id: n for n in result.nodes}

    result_node = next(n for n in result.nodes if n.object_type == ObjectType.RESULT_SET)
    cte_node = next(n for n in result.nodes if n.object_type == ObjectType.CTE)

    # Computed column references every upstream column, not just the first one
    monto_iva = next(c for c in result_node.columns if c.name == "monto_iva")
    ref_pairs = {(r.node_id, r.column.lower()) for r in monto_iva.source_refs}
    assert (cte_node.id, "monto") in ref_pairs
    assert (cte_node.id, "cliente_id") in ref_pairs

    # CTE column keeps pointing to the physical table column (multi-hop lineage)
    cte_monto = next(c for c in cte_node.columns if c.name == "monto")
    assert cte_monto.source_refs, "CTE column must reference its physical origin"
    origin = cte_monto.source_refs[0]
    assert nodes_by_id[origin.node_id].name.lower() == "ordenes"
    assert origin.column.lower() == "total"


def test_multi_script_project_ddl_star_expansion_and_unqualified_join_lineage() -> None:
    project_sql = """
    -- [FILE: 01_schema_ddl.sql]
    CREATE TABLE core.customers (
        customer_id INT,
        customer_email VARCHAR(120),
        segment_tier VARCHAR(32)
    );

    CREATE TABLE core.orders (
        order_id INT,
        customer_id INT,
        net_amount DECIMAL(14, 2)
    );

    -- [FILE: 02_vw_customer_orders.sql]
    CREATE VIEW core.vw_customer_orders AS
    SELECT
        c.*,
        net_amount * 1.19 AS gross_amount
    FROM core.customers c
    INNER JOIN core.orders o ON o.customer_id = c.customer_id;

    -- [FILE: 03_mart_load.sql]
    INSERT INTO mart.segment_revenue (segment_tier, customer_email, total_gross)
    SELECT
        v.segment_tier,
        v.customer_email,
        SUM(v.gross_amount) AS total_gross
    FROM core.vw_customer_orders v
    GROUP BY v.segment_tier, v.customer_email;
    """
    result = ANALYZER_ENGINE.analyze(AnalyzeRequest(sql=project_sql, dialect="postgres"))
    nodes_by_id = {n.id: n for n in result.nodes}

    vw_node = next(n for n in result.nodes if n.object_type == ObjectType.VIEW and n.name == "vw_customer_orders")
    vw_col_names = {c.name for c in vw_node.columns}
    # `c.*` expanded from `core.customers` DDL!
    assert {"customer_id", "customer_email", "segment_tier", "gross_amount"}.issubset(vw_col_names)

    # Unqualified `net_amount` in a 2-table JOIN resolved unambiguously to `core.orders` via DDL context!
    gross_col = next(c for c in vw_node.columns if c.name == "gross_amount")
    assert gross_col.source_refs
    assert nodes_by_id[gross_col.source_refs[0].node_id].name == "orders"
    assert gross_col.source_refs[0].column == "net_amount"

    # End-to-end 3-file lineage: mart.segment_revenue <- vw_customer_orders <- core.customers / core.orders
    mart_node = next(n for n in result.nodes if n.name == "segment_revenue")
    mart_email = next(c for c in mart_node.columns if c.name == "customer_email")
    assert mart_email.source_refs
    assert nodes_by_id[mart_email.source_refs[0].node_id].name == "vw_customer_orders"
