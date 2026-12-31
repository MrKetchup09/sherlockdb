<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./frontend/public/logo-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./frontend/public/logo-light.png" />
  <img alt="Sherlock DB" src="./frontend/public/logo-light.png" width="320" />
</picture>

<h3>Static SQL analysis, interactive dependency diagrams, and column-level lineage.</h3>

<p>
  <strong>100% open source</strong> · Zero database connections · Self-hosted with Docker
</p>

<p>
  <a href="#features">Features</a> •
  <a href="#preview">Preview</a> •
  <a href="#supported-sql-engines">Engines</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="./DOCUMENTATION.md">Documentation</a>
</p>

</div>

---

## What is Sherlock DB?

**Sherlock DB** turns complex SQL scripts (queries, views, CTEs, stored procedures, and multi-script projects) into **interactive dependency graphs** and **column-level lineage**, alongside a searchable object inventory and a bidirectionally synced SQL editor.

> **Zero-Credential Guarantee:** Sherlock DB ships **no database drivers** (`pyodbc`, `psycopg2`, `cx_Oracle`, etc.) and never connects to your databases. Every analysis runs **100% statically in memory** via Abstract Syntax Trees (`sqlglot`).

---

## Preview

### Interactive 3-Pane Workspace (Dark Mode)

Paste or upload any `.sql` file, inspect the dependency graph, and explore the object inventory with bidirectional code highlighting.

![Sherlock DB Workspace Preview](./docs/images/workspace-dark.jpg)

### Column-Level Lineage & Export (Light Mode)

Click any column to isolate its upstream sources and downstream targets across CTEs, views, and physical tables, then export to **PNG, SVG, PDF, JPEG, or WebP**.

![Sherlock DB Column-Level Lineage Preview](./docs/images/column-lineage-light.jpg)

---

## Features

- **12 SQL Dialects:** T-SQL, Oracle (PL/SQL), PostgreSQL, MySQL, MariaDB, SQLite, Snowflake, BigQuery, DuckDB, Spark/Databricks, Redshift, and Trino/Presto.
- **Visual Flow & Column Lineage:** Automatic detection of tables, views, temp tables, linked servers / DB links, CTEs, subqueries, procedures, functions, and column roles (`SELECT`, `JOIN`, `WHERE`, `GROUP BY`, `WRITE`, `DDL`).
- **Synced SQL Editor:** CodeMirror 6 editor with click-to-highlight jump between diagram nodes/edges and exact SQL lines.
- **Multi-Script Repository:** Organize scripts into projects, track versions, and analyze an entire project as a unified graph.
- **Full Open Source Edition:** All 12 engines, unlimited analyses, repository features, and all export formats unlocked out of the box.
- **Hardened Self-Hosting:** Non-root read-only backend container, loopback-only backend port binding, Nginx rate limiting, upload size caps, and security headers.

---

## Supported SQL Engines

| Engine | Highlights |
| --- | --- |
| **SQL Server (T-SQL)** | 4-part Linked Servers, `OPENQUERY`, `#Temp`, `@TableVar`, Procedures, `APPLY`, `GO` batches |
| **Oracle (PL/SQL)** | `@dblink`, Packages, Procedures, `MATERIALIZED VIEW`, `MERGE INTO`, `(+)` joins |
| **PostgreSQL** | PL/pgSQL `$$`, `postgres_fdw`, `dblink`, `WITH RECURSIVE`, `LATERAL` |
| **MySQL / MariaDB** | `DELIMITER` procedures, `ENGINE=FEDERATED`, CTEs, temp tables |
| **Warehouses & Analytics** | Snowflake, BigQuery, DuckDB, Spark/Databricks, Redshift, Trino/Presto, SQLite |

---

## Quick Start

```bash
git clone https://github.com/MrKetchup09/sherlockdb.git
cd sherlockdb
docker compose up --build -d
```

- **Web App:** `http://localhost:8088`
- **Backend API (loopback only):** `http://127.0.0.1:8008`

### Environment Variables (optional)

Copy `.env.example` to `.env` to customize ports or security settings:

```env
SHERLOCK_FRONTEND_PORT=8088
SHERLOCK_BACKEND_PORT=8008
SHERLOCK_ENABLE_DOCS=false
SHERLOCK_API_KEY=
SHERLOCK_ALLOWED_ORIGINS=http://localhost:8088,http://127.0.0.1:8088
SHERLOCK_MAX_UPLOAD_BYTES=10485760
SHERLOCK_RATE_LIMIT_PER_MIN=60
```

See [DOCUMENTATION.md](./DOCUMENTATION.md) for full technical documentation, keyboard shortcuts, and REST API examples.

---

## License

Released under the [MIT License](./LICENSE).
