"""Rich multi-dialect showcase SQL examples demonstrating static analysis capabilities."""

from __future__ import annotations

from app.models.schema import SampleQuery


SAMPLE_QUERIES: list[SampleQuery] = [
    SampleQuery(
        id="tsql_enterprise_etl",
        title="SQL Server: Enterprise ETL Stored Procedure & Linked Server",
        dialect="tsql",
        description="Complex T-SQL stored procedure combining 4-part Linked Servers, OPENQUERY, #LocalTemp, @TableVariable, CTEs, Views, CROSS APPLY, UDFs, MERGE, and remote EXEC.",
        highlights=["Linked Server", "OPENQUERY", "#TempTable", "@TableVar", "CTE", "CROSS APPLY", "Stored Procedure", "UDF"],
        sql="""CREATE OR ALTER PROCEDURE [sales].[usp_ReconcileRegionalRevenue]
    @FiscalYear INT,
    @MinThreshold DECIMAL(18, 2) = 5000.00
AS
BEGIN
    DECLARE @AuditLog TABLE (
        RegionCode VARCHAR(16),
        ProcessedAt DATETIME2,
        RowTotal INT
    );

    -- 1. Stage remote ERP invoices via 4-part Linked Server & View join
    SELECT
        inv.InvoiceId,
        inv.CustomerId,
        inv.RegionCode,
        inv.TotalAmount,
        cust.SegmentName,
        dbo.fn_NormalizeCurrency(inv.TotalAmount, inv.CurrencyCode) AS AmountUSD
    INTO #StagedInvoices
    FROM [ERP_PROD_LINK].[FinanceDB].[billing].[Invoices] AS inv
    INNER JOIN [CRM_DB].[dbo].[vw_ActiveCustomers] AS cust
        ON cust.CustomerId = inv.CustomerId
    LEFT OUTER JOIN OPENQUERY([SAP_GATEWAY], 'SELECT RegionCode, TaxFactor FROM sap_fin.RegionTaxRates WHERE Active = 1') AS rtax
        ON rtax.RegionCode = inv.RegionCode
    WHERE YEAR(inv.InvoiceDate) = @FiscalYear
      AND EXISTS (
          SELECT 1
          FROM [FinanceDB].[billing].[ApprovedBatches] AS ab
          WHERE ab.BatchId = inv.BatchId
            AND ab.Status = 'POSTED'
      );

    -- 2. Aggregate regional KPIs with CTE, CROSS APPLY TVF, and Window Functions
    WITH RegionalTotals AS (
        SELECT
            s.RegionCode,
            s.SegmentName,
            COUNT(s.InvoiceId) AS InvoiceCount,
            SUM(s.AmountUSD) AS GrossRevenueUSD,
            ROW_NUMBER() OVER (PARTITION BY s.RegionCode ORDER BY SUM(s.AmountUSD) DESC) AS SegmentRank
        FROM #StagedInvoices AS s
        CROSS APPLY [analytics].[tvf_GetFiscalQuarter](s.RegionCode, @FiscalYear) AS fq
        GROUP BY s.RegionCode, s.SegmentName
        HAVING SUM(s.AmountUSD) >= @MinThreshold
    )
    INSERT INTO [AnalyticsDW].[mart].[RegionalRevenueSummary] (
        RegionCode,
        TopSegment,
        InvoiceCount,
        GrossRevenueUSD
    )
    SELECT
        rt.RegionCode,
        rt.SegmentName AS TopSegment,
        rt.InvoiceCount,
        rt.GrossRevenueUSD
    FROM RegionalTotals AS rt
    INNER JOIN (
        SELECT RegionCode, MAX(GrossRevenueUSD) AS PeakRevenue
        FROM RegionalTotals
        GROUP BY RegionCode
    ) AS peak
        ON peak.RegionCode = rt.RegionCode
    WHERE rt.SegmentRank = 1;

    EXEC [ERP_PROD_LINK].[FinanceDB].[audit].[usp_NotifyReconciliation] @FiscalYear;
END;
GO
""",
    ),
    SampleQuery(
        id="oracle_plsql_dblink",
        title="Oracle PL/SQL: Database Links (@dblink), Global Temp & MERGE",
        dialect="oracle",
        description="Oracle PL/SQL procedure using @HQ_DBLINK remote tables, Global Temporary Table, Materialized View, CTEs, analytic functions, and MERGE INTO.",
        highlights=["@HQ_DBLINK", "PL/SQL Procedure", "Global Temp Table", "Materialized View", "MERGE INTO", "NVL / Analytic"],
        sql="""CREATE GLOBAL TEMPORARY TABLE hr.gtt_emp_bonus_stage (
    employee_id NUMBER(10),
    dept_id NUMBER(10),
    calculated_bonus NUMBER(14, 2)
);

CREATE OR REPLACE MATERIALIZED VIEW hr.mv_department_budgets AS
SELECT
    d.department_id,
    d.department_name,
    b.allocated_budget,
    NVL(b.contingency_fund, 0) AS contingency_fund
FROM hr.departments d
INNER JOIN finance.annual_budgets@HQ_FINANCE_LINK b
    ON b.department_id = d.department_id;

CREATE OR REPLACE PROCEDURE hr.prc_sync_annual_bonuses (p_year IN NUMBER) AS
BEGIN
    INSERT INTO hr.gtt_emp_bonus_stage (employee_id, dept_id, calculated_bonus)
    WITH perf_scores AS (
        SELECT
            e.employee_id,
            e.department_id,
            e.salary,
            r.rating_score,
            hr_pkg.fn_compute_multiplier(r.rating_score, e.job_grade) AS bonus_mult,
            DENSE_RANK() OVER (PARTITION BY e.department_id ORDER BY r.rating_score DESC) AS dept_rank
        FROM hr.employees e
        INNER JOIN hr.performance_reviews@HQ_HR_LINK r
            ON r.employee_id = e.employee_id
        LEFT JOIN hr.mv_department_budgets mb
            ON mb.department_id = e.department_id
        WHERE r.review_year = p_year
    )
    SELECT
        ps.employee_id,
        ps.department_id,
        ROUND(ps.salary * ps.bonus_mult, 2) AS calculated_bonus
    FROM perf_scores ps
    WHERE ps.dept_rank <= 25;

    MERGE INTO payroll.employee_payouts tgt
    USING hr.gtt_emp_bonus_stage src
        ON (tgt.employee_id = src.employee_id)
    WHEN MATCHED THEN
        UPDATE SET tgt.bonus_amount = src.calculated_bonus
    WHEN NOT MATCHED THEN
        INSERT (employee_id, bonus_amount) VALUES (src.employee_id, src.calculated_bonus);
END;
/
""",
    ),
    SampleQuery(
        id="postgres_recursive_fdw",
        title="PostgreSQL: PL/pgSQL Function, Foreign Server (FDW), Recursive CTE & LATERAL",
        dialect="postgres",
        description="PostgreSQL script with Foreign Data Wrapper remote table, dblink query, WITH RECURSIVE hierarchy CTE, LATERAL subquery, TEMP table, and PL/pgSQL $$ function.",
        highlights=["FDW Foreign Table", "dblink", "WITH RECURSIVE", "JOIN LATERAL", "PL/pgSQL $$", "TEMP Table"],
        sql="""CREATE SERVER warehouse_fdw_srv
    FOREIGN DATA WRAPPER postgres_fdw;

CREATE FOREIGN TABLE logistics.remote_shipments (
    shipment_id BIGINT,
    origin_hub_id INT,
    dest_hub_id INT,
    weight_kg NUMERIC(12, 2),
    shipped_at TIMESTAMPTZ
) SERVER warehouse_fdw_srv;

CREATE OR REPLACE FUNCTION logistics.fn_build_supply_chain_report(p_root_hub INT)
RETURNS TABLE (hub_id INT, hub_path TEXT, shipment_total BIGINT, latest_carrier TEXT)
AS $$
BEGIN
    CREATE TEMP TABLE tmp_hub_metrics AS
    WITH RECURSIVE hub_network AS (
        SELECT
            h.hub_id,
            h.parent_hub_id,
            h.hub_name::TEXT AS hub_path,
            1 AS depth_level
        FROM logistics.distribution_hubs AS h
        WHERE h.hub_id = p_root_hub

        UNION ALL

        SELECT
            child.hub_id,
            child.parent_hub_id,
            hn.hub_path || ' -> ' || child.hub_name,
            hn.depth_level + 1
        FROM logistics.distribution_hubs AS child
        INNER JOIN hub_network AS hn
            ON hn.hub_id = child.parent_hub_id
    )
    SELECT
        hn.hub_id,
        hn.hub_path,
        COUNT(rs.shipment_id) AS shipment_total,
        lat.carrier_name AS latest_carrier,
        logistics.fn_carbon_estimate(SUM(COALESCE(rs.weight_kg, 0))) AS estimated_co2
    FROM hub_network AS hn
    LEFT JOIN logistics.remote_shipments AS rs
        ON rs.dest_hub_id = hn.hub_id
    LEFT JOIN LATERAL (
        SELECT c.carrier_name
        FROM logistics.carrier_assignments AS ca
        INNER JOIN logistics.vw_verified_carriers AS c
            ON c.carrier_id = ca.carrier_id
        WHERE ca.hub_id = hn.hub_id
        ORDER BY ca.assigned_at DESC
        LIMIT 1
    ) AS lat ON TRUE
    GROUP BY hn.hub_id, hn.hub_path, lat.carrier_name;

    RETURN QUERY
    SELECT t.hub_id, t.hub_path, t.shipment_total, t.latest_carrier
    FROM tmp_hub_metrics AS t;
END;
$$ LANGUAGE plpgsql;
""",
    ),
    SampleQuery(
        id="mysql_federated_proc",
        title="MySQL 8+: DELIMITER Procedure, FEDERATED Remote Table & CTE Analytics",
        dialect="mysql",
        description="MySQL 8 script with FEDERATED remote inventory connection, TEMPORARY table, CTEs, Views, and DELIMITER stored procedure.",
        highlights=["FEDERATED Remote", "DELIMITER Procedure", "TEMPORARY Table", "View", "CTE & Window"],
        sql="""CREATE TABLE `catalog`.`remote_supplier_stock` (
    `sku` VARCHAR(64),
    `supplier_id` INT,
    `available_qty` INT
) ENGINE=FEDERATED
CONNECTION='mysql://repl_reader@emea-inventory-db:3306/supply/supplier_stock';

CREATE OR REPLACE VIEW `ecommerce`.`vw_customer_ltv` AS
SELECT
    u.user_id,
    u.email,
    u.country_code,
    SUM(o.grand_total) AS lifetime_spend
FROM `ecommerce`.`users` AS u
INNER JOIN `ecommerce`.`orders` AS o
    ON o.user_id = u.user_id
WHERE o.order_status = 'COMPLETED'
GROUP BY u.user_id, u.email, u.country_code;

DELIMITER $$

CREATE PROCEDURE `ecommerce`.`sp_refresh_fulfillment_alerts`(IN p_min_ltv DECIMAL(12,2))
BEGIN
    CREATE TEMPORARY TABLE `tmp_priority_backorders` AS
    WITH vip_orders AS (
        SELECT
            o.order_id,
            o.user_id,
            oi.sku,
            oi.quantity AS requested_qty,
            ltv.lifetime_spend,
            RANK() OVER (PARTITION BY oi.sku ORDER BY ltv.lifetime_spend DESC) AS priority_rank
        FROM `ecommerce`.`orders` AS o
        INNER JOIN `ecommerce`.`order_items` AS oi
            ON oi.order_id = o.order_id
        INNER JOIN `ecommerce`.`vw_customer_ltv` AS ltv
            ON ltv.user_id = o.user_id
        WHERE o.order_status = 'BACKORDERED'
          AND ltv.lifetime_spend >= p_min_ltv
    )
    SELECT
        vo.order_id,
        vo.sku,
        vo.requested_qty,
        IFNULL(rss.available_qty, 0) AS remote_stock_qty,
        vo.priority_rank
    FROM vip_orders AS vo
    LEFT JOIN `catalog`.`remote_supplier_stock` AS rss
        ON rss.sku = vo.sku;

    INSERT INTO `ecommerce`.`fulfillment_alert_queue` (`order_id`, `sku`, `shortfall_qty`)
    SELECT
        tp.order_id,
        tp.sku,
        (tp.requested_qty - tp.remote_stock_qty) AS shortfall_qty
    FROM `tmp_priority_backorders` AS tp
    WHERE tp.requested_qty > tp.remote_stock_qty;
END $$

DELIMITER ;
""",
    ),
    SampleQuery(
        id="snowflake_lakehouse_lineage",
        title="Snowflake: Multi-Database 3-Part Lineage, QUALIFY & Subqueries",
        dialect="snowflake",
        description="Snowflake analytical pipeline spanning RAW_DB, CORE_DB, and MART_DB with multi-CTE transformations, QUALIFY deduplication, and correlated subqueries.",
        highlights=["3-Part DB.SCHEMA.TABLE", "Multi-CTE Pipeline", "QUALIFY", "Window Functions", "Subqueries"],
        sql="""CREATE OR REPLACE TEMP TABLE MART_DB.FINANCE.TMP_DEDUPED_EVENTS AS
WITH raw_events AS (
    SELECT
        e.event_id,
        e.account_id,
        e.event_type,
        e.revenue_cents / 100.0 AS revenue_usd,
        e.occurred_at
    FROM RAW_DB.TELEMETRY.BILLING_EVENTS AS e
    QUALIFY ROW_NUMBER() OVER (PARTITION BY e.event_id ORDER BY e.ingested_at DESC) = 1
),
enriched_accounts AS (
    SELECT
        a.account_id,
        a.enterprise_tier,
        r.region_group,
        SUM(re.revenue_usd) AS net_arr_usd
    FROM CORE_DB.CRM.ACCOUNTS AS a
    INNER JOIN CORE_DB.CRM.VW_TERRITORY_MAP AS r
        ON r.territory_id = a.territory_id
    LEFT JOIN raw_events AS re
        ON re.account_id = a.account_id
    WHERE a.is_deleted = FALSE
      AND a.account_id NOT IN (
          SELECT s.account_id
          FROM CORE_DB.COMPLIANCE.SANCTIONED_ENTITIES AS s
          WHERE s.active_flag = TRUE
      )
    GROUP BY a.account_id, a.enterprise_tier, r.region_group
)
SELECT
    ea.account_id,
    ea.enterprise_tier,
    ea.region_group,
    ea.net_arr_usd,
    CORE_DB.FINANCE.UDF_SCORE_CHURN_RISK(ea.net_arr_usd, ea.enterprise_tier) AS churn_score
FROM enriched_accounts AS ea;
""",
    ),
]
