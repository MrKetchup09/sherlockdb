# Sherlock DB — Documentación Técnica

> **Análisis estático y diagramación visual interactiva de SQL — 100 % en memoria y sin conexiones a bases de datos.**

Sherlock DB transforma scripts SQL complejos (consultas, vistas, CTEs, procedimientos almacenados y proyectos multi-script) en **diagramas interactivos de dependencias y linaje a nivel de columna**, acompañados de un **panel de inventario y búsqueda** y un **editor SQL sincronizado**.

---

## Tabla de Contenidos

1. [Garantía de Aislamiento y Seguridad](#1-garantía-de-aislamiento-y-seguridad)
2. [Primeros Pasos](#2-primeros-pasos)
3. [Motores SQL Soportados (12 Dialectos)](#3-motores-sql-soportados-12-dialectos)
4. [Grafo Visual y Linaje por Columna](#4-grafo-visual-y-linaje-por-columna)
5. [Repositorio, Versionado y Proyectos Multi-Script](#5-repositorio-versionado-y-proyectos-multi-script)
6. [Atajos de Teclado y Exportación](#6-atajos-de-teclado-y-exportación)
7. [API REST del Analizador Estático](#7-api-rest-del-analizador-estático)
8. [Despliegue Self-Hosted con Docker](#8-despliegue-self-hosted-con-docker)
9. [Arquitectura del Proyecto](#9-arquitectura-del-proyecto)

---

## 1. Garantía de Aislamiento y Seguridad

- **Cero controladores de bases de datos:** El backend no instala ni utiliza drivers (`pyodbc`, `psycopg2`, `cx_Oracle`, `mysqlclient`, etc.).
- **Cero conexiones externas:** No se solicitan cadenas de conexión, usuarios ni contraseñas.
- **Análisis 100 % estático en memoria:** Todo el procesamiento se realiza mediante árboles de sintaxis abstracta (AST con `sqlglot`), resolución semántica de ámbitos y plugins por dialecto.
- **Contenedor endurecido:** El servicio `backend` corre con sistema de archivos en modo `read_only: true` y `/tmp` efímero en `tmpfs`.

---

## 2. Primeros Pasos

1. **Pega o sube tu SQL:** Abre el **Workspace**, selecciona el motor SQL correspondiente y pega tu script o arrastra un archivo (`.sql`, `.ddl`, `.dml`, `.prc`, `.fnc`, `.pkb`, `.pks`, `.vw`, `.txt`).
2. **Analiza en un clic:** Pulsa **Analizar** o presiona `Ctrl + Enter` para generar el grafo interactivo, el inventario de objetos y el linaje de columnas.
3. **Explora y exporta:** Haz clic en cualquier nodo, arista o columna para inspeccionar su origen/destino y navegar directamente a su línea exacta en el código SQL. Exporta el diagrama en PNG, SVG, PDF, JPEG o WebP.

---

## 3. Motores SQL Soportados (12 Dialectos)

| Motor / Dialecto | ID API | Características destacadas |
| --- | --- | --- |
| **SQL Server (T-SQL)** | `tsql` | Linked Servers de 4 partes (`[Server].[DB].[Schema].[Table]`), `OPENQUERY`, `#LocalTemp`, `##GlobalTemp`, `@TableVar`, `CREATE/ALTER PROCEDURE`, `EXEC`, `CROSS/OUTER APPLY`, lotes `GO` |
| **Oracle (PL/SQL)** | `oracle` | Database Links (`@dblink`, `CREATE DATABASE LINK`), `PACKAGE / PROCEDURE / FUNCTION`, `GLOBAL TEMPORARY TABLE`, `MATERIALIZED VIEW`, `MERGE INTO`, joins `(+)` y `CONNECT BY` |
| **PostgreSQL** | `postgres` | PL/pgSQL (`$$ ... $$`), `postgres_fdw` (`CREATE SERVER` / `CREATE FOREIGN TABLE`), `dblink(...)`, `WITH RECURSIVE`, `JOIN LATERAL`, tablas `TEMP` |
| **MySQL** | `mysql` | Procedimientos con `DELIMITER`, tablas remotas `ENGINE=FEDERATED`, `CREATE TEMPORARY TABLE`, vistas y CTEs |
| **MariaDB** | `mariadb` | Sintaxis MariaDB, procedimientos, tablas temporales, vistas y CTEs |
| **SQLite** | `sqlite` | Consultas SQLite, vistas, CTEs y tablas temporales |
| **Snowflake** | `snowflake` | Consultas analíticas, CTEs, QUALIFY, stages y objetos de warehouse |
| **Google BigQuery** | `bigquery` | SQL estándar de BigQuery, nombres de 3 partes (`project.dataset.table`), CTEs y funciones analíticas |
| **DuckDB** | `duckdb` | SQL analítico embebido, CTEs y transformaciones en memoria |
| **Apache Spark / Databricks** | `spark` | Spark SQL / Databricks SQL, tablas Delta, vistas temporales y CTEs |
| **Amazon Redshift** | `redshift` | Esquemas, CTEs, vistas y consultas de data warehouse |
| **Trino / Presto** | `trino` | Consultas federadas `catalog.schema.table`, CTEs y vistas |

---

## 4. Grafo Visual y Linaje por Columna

### Tipos de Objetos Detectados

- **Tabla física:** Tablas base referenciadas en `FROM`, `JOIN`, `INSERT`, `UPDATE` o `MERGE`.
- **Vista / Vista materializada:** Vistas lógicas o materializadas consultadas o definidas en el script.
- **Tabla temporal:** `#LocalTemp`, `##GlobalTemp`, `@TableVar`, `TEMP` o `GLOBAL TEMPORARY`.
- **Linked Server / DB Link:** Referencias remotas de 4 partes, `OPENQUERY`, `@dblink`, FDW o `FEDERATED`.
- **CTE (`WITH`):** Expresiones de tabla común, incluyendo CTEs encadenadas y recursivas.
- **Subquery:** Subconsultas derivadas con alias y proyección trazable.
- **Procedimiento almacenado / Función:** `CREATE/ALTER PROCEDURE`, `EXEC`, paquetes PL/SQL, UDFs y TVFs.
- **Resultado / Proyección:** Salida final de consultas `SELECT` cuando no escriben en un destino físico.

### Etapas del Flujo y Roles de Columna

- Cada nodo muestra su etapa en el flujo: **`INICIO · ORIGEN`**, **`PASO N · TRANSFORMACIÓN`**, **`FIN · DESTINO / SALIDA FINAL`** o **`RUTINA PRINCIPAL`**.
- Las columnas desplegadas en cada nodo etiquetan su rol semántico: `SELECT`, `JOIN`, `WHERE`, `GROUP BY`, `WRITE`, `DDL`.
- **Linaje interactivo:** Al hacer clic en una columna se resaltan únicamente sus orígenes (upstream) y destinos (downstream) a lo largo de todo el grafo.
- **Sincronización bidireccional:** Hacer clic en un nodo, columna o arista resalta y desplaza automáticamente el editor **CodeMirror 6** al fragmento exacto de SQL.

---

## 5. Repositorio, Versionado y Proyectos Multi-Script

- **Proyectos y carpetas:** Agrupa scripts relacionados por proyecto y ruta de carpetas.
- **Versionado automático (`v1`, `v2`, ...):** Guardar modificaciones sobre un script existente crea una nueva versión con historial consultable y restaurable.
- **Análisis unificado de proyecto:** Combina DDL de tablas con vistas y procedimientos del mismo proyecto para resolver columnas de `SELECT *` y trazar linaje entre múltiples archivos.
- **Workspace multi-pestaña:** Trabaja con múltiples scripts o paquetes de proyecto en pestañas simultáneas.

---

## 6. Atajos de Teclado y Exportación

### Atajos de Teclado

| Atajo / Acción | Descripción |
| --- | --- |
| `Ctrl + Enter` | Ejecutar el análisis estático del script activo |
| `F` | Activar o desactivar el modo Pantalla Completa del diagrama |
| `ESC` | Salir de Pantalla Completa o limpiar la selección actual |
| **Clic en columna** | Resaltar linaje completo (orígenes y destinos) de la columna |
| **Clic en nodo / arista** | Desplazar y resaltar el fragmento exacto en el editor SQL |

### Formatos de Exportación

- **PNG:** Imagen rasterizada de alta resolución.
- **SVG:** Vector escalable sin pérdida de calidad.
- **PDF:** Documento listo para documentación técnica, comités y auditorías.
- **JPEG / WebP:** Exportación ligera con control de calidad y escala.

---

## 7. API REST del Analizador Estático

El backend en **FastAPI** expone la documentación interactiva OpenAPI / Swagger en `http://localhost:8008/docs`.

| Método | Endpoint | Descripción |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Estado del servicio y número de dialectos activos |
| `GET` | `/api/v1/time` | Fecha/hora UTC del servidor y ventana de reinicio diario |
| `GET` | `/api/v1/dialects` | Listado de dialectos SQL soportados y sus capacidades |
| `GET` | `/api/v1/examples` | Scripts de demostración (admite filtro `?dialect=tsql`) |
| `POST` | `/api/v1/analyze` | Analiza un script SQL en JSON y retorna nodos, aristas, linaje y diagnósticos |
| `POST` | `/api/v1/analyze/upload` | Analiza un archivo `.sql` subido (soporta UTF-8, UTF-8-BOM, UTF-16 y Latin-1) |

### Ejemplo con `curl`

```bash
curl -X POST http://localhost:8008/api/v1/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "dialect": "tsql",
    "sql": "SELECT c.customer_id, o.total_amount FROM dbo.customers c JOIN dbo.orders o ON o.customer_id = c.customer_id;"
  }'
```

---

## 8. Despliegue Self-Hosted con Docker

### Requisitos

- Docker Engine 24+ y Docker Compose v2+.

### Levantar o reiniciar los servicios

```bash
docker compose up --build -d
```

### Puertos por defecto

- **Frontend (Aplicación Web):** `http://localhost:8088` (personalizable con `SHERLOCK_FRONTEND_PORT`)
- **Backend (API REST + Swagger `/docs`):** `http://localhost:8008` (personalizable con `SHERLOCK_BACKEND_PORT`)

### Comandos útiles

```bash
# Ver estado de los contenedores
docker compose ps

# Ver logs en tiempo real
docker compose logs -f

# Detener los servicios
docker compose down
```

---

## 9. Arquitectura del Proyecto

```text
Sherlock DB/
├── docker-compose.yml               # Orquestación multi-contenedor aislada (frontend + backend)
├── README.md                        # Resumen general del proyecto
├── DOCUMENTATION.md                 # Documentación técnica completa (este archivo)
├── DESIGN.md                        # Sistema visual y decisiones de diseño
├── backend/                         # FastAPI + SQLGlot + Dialect Plugin Registry (Python 3.12)
│   ├── Dockerfile                   # Contenedor sin root y en modo read_only
│   └── app/
│       ├── main.py                  # Endpoints REST
│       ├── models/schema.py         # Contratos tipados Pydantic v2
│       ├── analyzer/                # Motor AST, resolución de alias/ámbitos, linaje y ejemplos
│       └── dialects/                # Plugins modulares por motor SQL
└── frontend/                        # React 18 + TypeScript + Vite + Tailwind + React Flow + CodeMirror 6
    ├── Dockerfile                   # Build multi-stage Node 20 -> Nginx 1.27 Alpine
    ├── nginx.conf                   # Reverse proxy /api/ -> backend:8000
    └── src/
        ├── components/              # TopBar, Workspace, DiagramCanvas, DocumentationView, etc.
        ├── context/                 # Auth, I18n (EN/ES), Repository, Theme
        └── utils/                   # Layout Dagre, linaje de columnas y exportadores
```
