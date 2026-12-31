"""Central registry for specialized SQL dialect plugins."""

from __future__ import annotations

from app.dialects.base import BaseDialectPlugin
from app.dialects.mysql import MariaDbDialectPlugin, MySqlDialectPlugin
from app.dialects.oracle import OracleDialectPlugin
from app.dialects.postgres import PostgresDialectPlugin
from app.dialects.standard_warehouses import (
    BigQueryDialectPlugin,
    DuckDbDialectPlugin,
    RedshiftDialectPlugin,
    SnowflakeDialectPlugin,
    SparkSqlDialectPlugin,
    SqliteDialectPlugin,
    TrinoDialectPlugin,
)
from app.dialects.tsql import TSqlDialectPlugin
from app.models.schema import DialectInfo


class DialectRegistry:
    """Extensible registry managing all available static SQL dialect plugins."""

    def __init__(self) -> None:
        self._plugins: dict[str, BaseDialectPlugin] = {}
        self._aliases: dict[str, str] = {
            "sqlserver": "tsql",
            "mssql": "tsql",
            "t-sql": "tsql",
            "plsql": "oracle",
            "postgresql": "postgres",
            "pg": "postgres",
            "databricks": "spark",
            "presto": "trino",
        }

    def register(self, plugin: BaseDialectPlugin) -> None:
        self._plugins[plugin.dialect_id.lower()] = plugin

    def get(self, dialect_id: str) -> BaseDialectPlugin:
        key = (dialect_id or "tsql").strip().lower()
        key = self._aliases.get(key, key)
        if key not in self._plugins:
            raise ValueError(
                f"Unsupported SQL dialect '{dialect_id}'. Available: {', '.join(self._plugins.keys())}"
            )
        return self._plugins[key]

    def list_dialects(self) -> list[DialectInfo]:
        return [p.info() for p in self._plugins.values()]


def build_default_registry() -> DialectRegistry:
    reg = DialectRegistry()
    for plugin in (
        TSqlDialectPlugin(),
        OracleDialectPlugin(),
        PostgresDialectPlugin(),
        MySqlDialectPlugin(),
        MariaDbDialectPlugin(),
        SnowflakeDialectPlugin(),
        BigQueryDialectPlugin(),
        DuckDbDialectPlugin(),
        SqliteDialectPlugin(),
        SparkSqlDialectPlugin(),
        RedshiftDialectPlugin(),
        TrinoDialectPlugin(),
    ):
        reg.register(plugin)
    return reg


DIALECT_REGISTRY = build_default_registry()
