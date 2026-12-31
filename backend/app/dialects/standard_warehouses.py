"""Cloud Data Warehouse and Embedded SQL dialect plugins (Snowflake, BigQuery, DuckDB, SQLite, Spark, Redshift, Trino)."""

from __future__ import annotations

from app.dialects.base import BaseDialectPlugin


class SnowflakeDialectPlugin(BaseDialectPlugin):
    dialect_id = "snowflake"
    display_name = "Snowflake"
    vendor = "Snowflake"
    sqlglot_dialect = "snowflake"
    default_schema = "PUBLIC"
    description = "Snowflake Data Cloud static analyzer (3-Part DB.SCHEMA.TABLE, QUALIFY, FLATTEN, LATERAL, Temp/Transient Tables)"
    features = ["DB.SCHEMA.TABLE", "QUALIFY Clause", "LATERAL FLATTEN", "TEMP / TRANSIENT Tables", "CTEs & MERGE"]
    extra_builtins = {"FLATTEN", "PARSE_JSON", "OBJECT_CONSTRUCT", "ARRAY_CONSTRUCT", "IFF", "NVL", "ZEROIFNULL"}


class BigQueryDialectPlugin(BaseDialectPlugin):
    dialect_id = "bigquery"
    display_name = "Google BigQuery"
    vendor = "Google Cloud"
    sqlglot_dialect = "bigquery"
    default_schema = "dataset"
    description = "Google BigQuery Standard SQL static analyzer (`project.dataset.table`, UNNEST, QUALIFY, TEMP Tables & TVFs)"
    features = ["project.dataset.table", "UNNEST Arrays/Structs", "QUALIFY Clause", "TEMP Tables & UDFs", "MERGE & Scripting"]
    extra_builtins = {"UNNEST", "SAFE_CAST", "SAFE_DIVIDE", "FARM_FINGERPRINT", "GENERATE_ARRAY", "TO_JSON_STRING"}


class DuckDbDialectPlugin(BaseDialectPlugin):
    dialect_id = "duckdb"
    display_name = "DuckDB"
    vendor = "DuckDB Foundation"
    sqlglot_dialect = "duckdb"
    default_schema = "main"
    description = "DuckDB analytical SQL static analyzer (QUALIFY, ASOF JOIN, POSITIONAL JOIN, Parquet/Remote scans, Macros)"
    features = ["ASOF & POSITIONAL JOIN", "QUALIFY & GROUP BY ALL", "File/Remote Table Functions", "CTEs & Macros"]


class SqliteDialectPlugin(BaseDialectPlugin):
    dialect_id = "sqlite"
    display_name = "SQLite"
    vendor = "SQLite Consortium"
    sqlglot_dialect = "sqlite"
    default_schema = "main"
    description = "SQLite static analyzer (ATTACH DATABASE, TEMP Tables, Recursive CTEs, Views, JSON)"
    features = ["ATTACHed Databases", "TEMP Tables & Views", "WITH RECURSIVE CTEs", "Window Functions"]


class SparkSqlDialectPlugin(BaseDialectPlugin):
    dialect_id = "spark"
    display_name = "Apache Spark SQL / Databricks"
    vendor = "Apache / Databricks"
    sqlglot_dialect = "spark"
    default_schema = "default"
    description = "Spark SQL & Databricks Unity Catalog static analyzer (catalog.schema.table, LATERAL VIEW EXPLODE, Temp Views, MERGE)"
    features = ["Unity Catalog 3-Part Names", "LATERAL VIEW EXPLODE", "TEMP VIEWS", "Delta MERGE INTO"]


class RedshiftDialectPlugin(BaseDialectPlugin):
    dialect_id = "redshift"
    display_name = "Amazon Redshift"
    vendor = "AWS"
    sqlglot_dialect = "redshift"
    default_schema = "public"
    description = "Amazon Redshift static analyzer (External Spectrum Schemas, #Temp Tables, Late-Binding Views, Stored Procedures)"
    features = ["Redshift #Temp Tables", "External Schemas", "CTEs & Window Functions", "Stored Procedures"]


class TrinoDialectPlugin(BaseDialectPlugin):
    dialect_id = "trino"
    display_name = "Trino / Presto"
    vendor = "Trino Software Foundation"
    sqlglot_dialect = "trino"
    default_schema = "default"
    description = "Trino federated SQL static analyzer (Cross-Catalog `connector.schema.table` queries, UNNEST, Lambda Expressions)"
    features = ["Federated Catalogs", "CROSS JOIN UNNEST", "CTEs & Window Functions", "Lambda Functions"]
