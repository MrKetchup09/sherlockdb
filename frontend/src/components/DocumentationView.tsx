import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FolderGit2,
  GitBranch,
  Keyboard,
  LayoutDashboard,
  Server,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { DialectInfo } from '../types/analysis';

interface DocumentationViewProps {
  dialects: DialectInfo[];
  onOpenWorkspace: () => void;
  onOpenExamples: () => void;
  onSelectDialect: (dialectId: string) => void;
}

type DocSectionId =
  | 'getting-started'
  | 'engines'
  | 'lineage'
  | 'repository'
  | 'shortcuts'
  | 'api-docker';

const DOCKER_CMD = 'docker compose up --build -d';

const CURL_ANALYZE_CMD = `curl -X POST http://localhost:8008/api/v1/analyze \\
  -H "Content-Type: application/json" \\
  -d '{
    "dialect": "tsql",
    "sql": "SELECT c.customer_id, o.total_amount FROM dbo.customers c JOIN dbo.orders o ON o.customer_id = c.customer_id;"
  }'`;

export const DocumentationView: React.FC<DocumentationViewProps> = ({
  dialects,
  onOpenWorkspace,
  onOpenExamples,
  onSelectDialect,
}) => {
  const { locale } = useI18n();
  const isEs = locale === 'es';
  const [activeSection, setActiveSection] = useState<DocSectionId>('getting-started');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const scrollToSection = (id: DocSectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`doc-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const sections: { id: DocSectionId; label: string; icon: React.ElementType }[] = [
    {
      id: 'getting-started',
      label: isEs ? 'Primeros pasos' : 'Getting started',
      icon: BookOpen,
    },
    {
      id: 'engines',
      label: isEs ? 'Motores SQL' : 'SQL engines',
      icon: Database,
    },
    {
      id: 'lineage',
      label: isEs ? 'Grafo y linaje' : 'Graph & lineage',
      icon: GitBranch,
    },
    {
      id: 'repository',
      label: isEs ? 'Repositorio y proyectos' : 'Repository & projects',
      icon: FolderGit2,
    },
    {
      id: 'shortcuts',
      label: isEs ? 'Atajos y exportación' : 'Shortcuts & export',
      icon: Keyboard,
    },
    {
      id: 'api-docker',
      label: isEs ? 'API REST y Docker' : 'REST API & Docker',
      icon: Terminal,
    },
  ];

  const objectTypes = isEs
    ? [
        { name: 'Tabla física', desc: 'Tablas base referenciadas en FROM, JOIN, INSERT, UPDATE o MERGE.' },
        { name: 'Vista / Vista materializada', desc: 'Vistas lógicas o materializadas consultadas o creadas en el script.' },
        { name: 'Tabla temporal', desc: 'Tablas #LocalTemp, ##GlobalTemp, @TableVar, TEMP o GLOBAL TEMPORARY.' },
        { name: 'Linked Server / DB Link', desc: 'Referencias remotas de 4 partes, OPENQUERY, @dblink, FDW o FEDERATED.' },
        { name: 'CTE (WITH)', desc: 'Expresiones de tabla común, incluyendo CTEs encadenadas y recursivas.' },
        { name: 'Subquery', desc: 'Subconsultas derivadas con alias y proyección trazable.' },
        { name: 'Procedimiento / Función', desc: 'CREATE/ALTER PROCEDURE, EXEC, paquetes PL/SQL, UDFs y TVFs.' },
        { name: 'Resultado / Proyección', desc: 'Salida final de consultas SELECT cuando no escriben en un destino físico.' },
      ]
    : [
        { name: 'Physical Table', desc: 'Base tables referenced in FROM, JOIN, INSERT, UPDATE, or MERGE.' },
        { name: 'View / Materialized View', desc: 'Logical or materialized views queried or defined in the script.' },
        { name: 'Temp Table', desc: '#LocalTemp, ##GlobalTemp, @TableVar, TEMP, or GLOBAL TEMPORARY tables.' },
        { name: 'Linked Server / DB Link', desc: '4-part remote references, OPENQUERY, @dblink, FDW, or FEDERATED.' },
        { name: 'CTE (WITH)', desc: 'Common Table Expressions, including chained and recursive CTEs.' },
        { name: 'Subquery', desc: 'Derived subqueries with aliases and traceable column projections.' },
        { name: 'Procedure / Function', desc: 'CREATE/ALTER PROCEDURE, EXEC, PL/SQL packages, UDFs, and TVFs.' },
        { name: 'Result / Projection', desc: 'Final SELECT output when a query does not write into a physical target.' },
      ];

  const shortcuts = isEs
    ? [
        { keys: 'Ctrl + Enter', desc: 'Ejecutar el análisis estático del script activo en el editor.' },
        { keys: 'F', desc: 'Activar o desactivar el modo Pantalla Completa del diagrama.' },
        { keys: 'ESC', desc: 'Salir de Pantalla Completa o limpiar la selección actual de nodo/columna.' },
        { keys: 'Clic en columna', desc: 'Resaltar el linaje completo (orígenes y destinos) de esa columna.' },
        { keys: 'Clic en nodo / arista', desc: 'Desplazar y resaltar el fragmento exacto en el editor SQL.' },
      ]
    : [
        { keys: 'Ctrl + Enter', desc: 'Run static analysis on the active SQL script in the editor.' },
        { keys: 'F', desc: 'Toggle Fullscreen mode for the interactive diagram canvas.' },
        { keys: 'ESC', desc: 'Exit Fullscreen mode or clear the active node/column selection.' },
        { keys: 'Click column', desc: 'Highlight full column-level lineage (upstream sources & downstream targets).' },
        { keys: 'Click node / edge', desc: 'Jump to and highlight the exact SQL snippet in the code editor.' },
      ];

  const apiEndpoints = [
    {
      method: 'GET',
      path: '/api/v1/health',
      desc: isEs ? 'Estado del servicio y número de dialectos cargados.' : 'Service health status and loaded dialect count.',
    },
    {
      method: 'GET',
      path: '/api/v1/dialects',
      desc: isEs ? 'Listado de motores SQL soportados y sus capacidades.' : 'List of supported SQL engines and features.',
    },
    {
      method: 'POST',
      path: '/api/v1/analyze',
      desc: isEs ? 'Analiza código SQL en JSON y devuelve nodos, aristas, linaje y diagnósticos.' : 'Analyzes SQL JSON payload and returns nodes, edges, lineage, and diagnostics.',
    },
    {
      method: 'POST',
      path: '/api/v1/analyze/upload',
      desc: isEs ? 'Analiza archivos .sql subidos (UTF-8, UTF-16, Latin-1).' : 'Analyzes uploaded .sql files (UTF-8, UTF-16, Latin-1).',
    },
    {
      method: 'GET',
      path: '/api/v1/examples',
      desc: isEs ? 'Devuelve scripts de demostración filtrables por dialecto.' : 'Returns demo scripts optionally filtered by dialect.',
    },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto sdb-page">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 lg:py-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[var(--border)]">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="sdb-page-title">
              {isEs ? 'Documentación' : 'Documentation'}
            </h1>
            <p className="text-sm sdb-muted">
              {isEs
                ? 'Guía técnica de análisis estático SQL, linaje por columna, motores soportados, repositorio y despliegue Docker.'
                : 'Technical guide to static SQL analysis, column-level lineage, supported engines, repository workflows, and Docker deployment.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenExamples}
              className="sdb-btn sdb-btn-secondary h-9 px-3.5"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{isEs ? 'Ver ejemplos' : 'View examples'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="sdb-btn sdb-btn-primary h-9 px-3.5"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>{isEs ? 'Abrir Workspace' : 'Open Workspace'}</span>
            </button>
          </div>
        </div>

        {/* Two-column docs layout: sticky TOC + content */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-8 items-start">
          {/* Sidebar TOC */}
          <aside className="lg:sticky lg:top-6 space-y-1">
            <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              {isEs ? 'Contenido' : 'On this page'}
            </div>
            <nav aria-label="Documentation sections" className="flex flex-row lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
              {sections.map((sec) => {
                const Icon = sec.icon;
                const isActive = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => scrollToSection(sec.id)}
                    className={`inline-flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap text-left transition-colors ${
                      isActive
                        ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] shadow-xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-raised)] border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-[var(--accent)]' : ''
                      }`}
                    />
                    <span>{sec.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main documentation content */}
          <div className="space-y-10 min-w-0">
            {/* 1. Getting Started */}
            <section id="doc-getting-started" className="scroll-mt-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {isEs ? '1. Primeros pasos' : '1. Getting started'}
                </h2>
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-[65ch]">
                  {isEs
                    ? 'Sherlock DB analiza scripts SQL de forma 100 % estática en memoria mediante árboles de sintaxis abstracta (AST) y plugins por dialecto. No incluye controladores de bases de datos ni realiza conexiones externas.'
                    : 'Sherlock DB parses SQL scripts 100% statically in memory using Abstract Syntax Trees (AST) and dialect-specific plugins. It bundles no database drivers and never opens network connections to your databases.'}
                </p>
              </div>

              <div className="sdb-panel p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[var(--ink)]">
                    {isEs
                      ? 'Garantía de aislamiento sin credenciales'
                      : 'Zero-credential isolation guarantee'}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {isEs
                      ? 'Puedes inspeccionar procedimientos almacenados, vistas y pipelines ETL productivos sin exponer cadenas de conexión, usuarios ni contraseñas.'
                      : 'Inspect production stored procedures, views, and ETL pipelines without exposing connection strings, usernames, or passwords.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    step: '01',
                    title: isEs ? 'Pega o sube tu SQL' : 'Paste or upload SQL',
                    desc: isEs
                      ? 'Selecciona el motor SQL y pega el script o arrastra un archivo .sql al editor.'
                      : 'Pick your SQL engine and paste a script or drag a .sql file into the editor.',
                  },
                  {
                    step: '02',
                    title: isEs ? 'Analiza en un clic' : 'Analyze in one click',
                    desc: isEs
                      ? 'Pulsa Analizar o Ctrl + Enter para generar el grafo de dependencias y el inventario.'
                      : 'Click Analyze or press Ctrl + Enter to generate the dependency graph and inventory.',
                  },
                  {
                    step: '03',
                    title: isEs ? 'Traza y exporta' : 'Trace & export',
                    desc: isEs
                      ? 'Haz clic en columnas para ver su linaje y exporta el diagrama a PNG, SVG o PDF.'
                      : 'Click columns to trace lineage and export your diagram to PNG, SVG, or PDF.',
                  },
                ].map((item) => (
                  <div key={item.step} className="sdb-panel p-4 space-y-1.5">
                    <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">
                      {item.step}
                    </span>
                    <h3 className="text-sm font-semibold text-[var(--ink)]">{item.title}</h3>
                    <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. Supported SQL Engines */}
            <section id="doc-engines" className="scroll-mt-6 space-y-4 pt-6 border-t border-[var(--border)]">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {isEs ? '2. Motores SQL soportados' : '2. Supported SQL engines'}
                </h2>
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-[65ch]">
                  {isEs
                    ? `Sherlock DB cuenta actualmente con ${dialects.length} plugins de dialecto SQL. Haz clic en cualquier motor para abrirlo directamente en el Workspace.`
                    : `Sherlock DB currently ships with ${dialects.length} SQL dialect plugins. Click any engine to open it directly in the Workspace.`}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {dialects.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onSelectDialect(d.id)}
                    className="sdb-panel p-4 text-left hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)] transition-colors group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Database className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="text-sm font-semibold text-[var(--ink)] truncate">
                          {d.name}
                        </span>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--ink)] group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] mt-1.5 line-clamp-2">
                      {d.description}
                    </p>
                    {d.features && d.features.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
                        {d.features.slice(0, 4).map((feat) => (
                          <span
                            key={feat}
                            className="px-1.5 py-0.5 rounded text-[10.5px] font-mono bg-[var(--surface-raised)] text-[var(--ink-secondary)] border border-[var(--border)]"
                          >
                            {feat}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </section>

            {/* 3. Visual Graph & Column Lineage */}
            <section id="doc-lineage" className="scroll-mt-6 space-y-4 pt-6 border-t border-[var(--border)]">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {isEs ? '3. Grafo visual y linaje por columna' : '3. Visual graph & column lineage'}
                </h2>
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-[65ch]">
                  {isEs
                    ? 'Cada nodo del diagrama indica su etapa en el flujo de datos (Inicio · Origen, Paso N · Transformación, Fin · Destino) y sincroniza bidireccionalmente con el editor CodeMirror.'
                    : 'Every node in the diagram displays its data-flow stage (Start · Origin, Step N · Transform, End · Target) and stays bidirectionally synced with the CodeMirror SQL editor.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {objectTypes.map((obj) => (
                  <div key={obj.name} className="sdb-panel p-3.5 space-y-1">
                    <div className="text-xs font-semibold text-[var(--ink)]">{obj.name}</div>
                    <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{obj.desc}</p>
                  </div>
                ))}
              </div>

              <div className="sdb-panel p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                  <Code2 className="w-4 h-4 text-[var(--accent)]" />
                  <span>
                    {isEs ? 'Roles de columna detectados' : 'Detected column roles'}
                  </span>
                </div>
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  {isEs
                    ? 'Al desplegar las columnas de cualquier tabla, CTE o vista verás sus roles semánticos (SELECT, JOIN, WHERE, GROUP BY, WRITE, DDL). Haz clic en una columna para aislar todos sus orígenes y destinos.'
                    : 'Expanding columns on any table, CTE, or view shows semantic roles (SELECT, JOIN, WHERE, GROUP BY, WRITE, DDL). Click any column to isolate its upstream sources and downstream targets.'}
                </p>
              </div>
            </section>

            {/* 4. Repository & Projects */}
            <section id="doc-repository" className="scroll-mt-6 space-y-4 pt-6 border-t border-[var(--border)]">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {isEs ? '4. Repositorio y proyectos multi-script' : '4. Repository & multi-script projects'}
                </h2>
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-[65ch]">
                  {isEs
                    ? 'Organiza tus consultas guardadas por proyectos y carpetas, conserva un historial de versiones (v1, v2...) y analiza todos los scripts de un proyecto como un único grafo unificado.'
                    : 'Organize saved scripts into projects and folders, keep automatic version history (v1, v2...), and analyze an entire project as a single unified lineage graph.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sdb-panel p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-[var(--ink)]">
                    {isEs ? 'Versionado automático' : 'Automatic versioning'}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {isEs
                      ? 'Cada vez que guardas cambios sobre un script existente se incrementa la versión y puedes restaurar revisiones anteriores desde el Repositorio.'
                      : 'Saving updates to an existing script increments its version number, allowing you to inspect or restore previous revisions from the Repository.'}
                  </p>
                </div>
                <div className="sdb-panel p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-[var(--ink)]">
                    {isEs ? 'Linaje entre scripts + DDL' : 'Cross-script lineage + DDL'}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {isEs
                      ? 'Combina DDL de tablas con vistas y procedimientos de un mismo proyecto para resolver columnas de SELECT * y dependencias entre archivos.'
                      : 'Combine table DDLs with views and procedures in the same project to resolve SELECT * columns and cross-file dependencies.'}
                  </p>
                </div>
              </div>
            </section>

            {/* 5. Shortcuts & Export */}
            <section id="doc-shortcuts" className="scroll-mt-6 space-y-4 pt-6 border-t border-[var(--border)]">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {isEs ? '5. Atajos de teclado y exportación' : '5. Keyboard shortcuts & export'}
                </h2>
              </div>

              <div className="sdb-panel overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-raised)]">
                      <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        {isEs ? 'Atajo / Acción' : 'Shortcut / Action'}
                      </th>
                      <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        {isEs ? 'Descripción' : 'Description'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {shortcuts.map((s) => (
                      <tr key={s.keys}>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <kbd className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold bg-[var(--surface-raised)] text-[var(--ink)] border border-[var(--border-control)]">
                            {s.keys}
                          </kbd>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[var(--ink-secondary)]">
                          {s.desc}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="sdb-panel p-4 flex items-start gap-3">
                <Download className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--ink)]">
                    {isEs ? 'Formatos de exportación disponibles' : 'Supported export formats'}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {isEs
                      ? 'PNG (alta resolución), SVG (vector escalable sin pérdida), PDF (listo para documentación y auditoría), JPEG y WebP con control de calidad y escala.'
                      : 'PNG (high-res raster), SVG (lossless scalable vector), PDF (documentation & audit ready), JPEG, and WebP with configurable quality and scale.'}
                  </p>
                </div>
              </div>
            </section>

            {/* 6. REST API & Docker */}
            <section id="doc-api-docker" className="scroll-mt-6 space-y-4 pt-6 border-t border-[var(--border)]">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {isEs ? '6. API REST y despliegue Docker' : '6. REST API & Docker self-hosting'}
                </h2>
                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed max-w-[65ch]">
                  {isEs
                    ? 'El analizador estático expone una API REST en FastAPI (documentación interactiva Swagger disponible en /docs del backend) y puede desplegarse completamente aislado con Docker Compose.'
                    : 'The static analyzer exposes a FastAPI REST API (interactive Swagger docs available at the backend /docs endpoint) and deploys fully isolated via Docker Compose.'}
                </p>
              </div>

              {/* Endpoints table */}
              <div className="sdb-panel overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-raised)]">
                      <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Endpoint
                      </th>
                      <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        {isEs ? 'Propósito' : 'Purpose'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {apiEndpoints.map((ep) => (
                      <tr key={ep.path}>
                        <td className="px-4 py-2.5 whitespace-nowrap font-mono text-xs">
                          <span
                            className={`inline-block w-11 text-[10px] font-bold uppercase mr-2 px-1.5 py-0.5 rounded text-center ${
                              ep.method === 'POST'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            }`}
                          >
                            {ep.method}
                          </span>
                          <span className="text-[var(--ink)]">{ep.path}</span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[var(--ink-secondary)]">
                          {ep.desc}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Docker snippet */}
              <div className="sdb-panel overflow-hidden">
                <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--surface-raised)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-secondary)]">
                    <Server className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Docker Compose</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('docker', DOCKER_CMD)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                    {copiedKey === 'docker' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{isEs ? 'Copiado' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isEs ? 'Copiar' : 'Copy'}</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono text-[var(--ink)] overflow-x-auto bg-[var(--surface)]">
                  <code>{DOCKER_CMD}</code>
                </pre>
              </div>

              {/* cURL snippet */}
              <div className="sdb-panel overflow-hidden">
                <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--surface-raised)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-secondary)]">
                    <Terminal className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{isEs ? 'Ejemplo cURL (/api/v1/analyze)' : 'cURL example (/api/v1/analyze)'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('curl', CURL_ANALYZE_CMD)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                    {copiedKey === 'curl' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{isEs ? 'Copiado' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isEs ? 'Copiar' : 'Copy'}</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono text-[var(--ink)] overflow-x-auto bg-[var(--surface)] leading-relaxed">
                  <code>{CURL_ANALYZE_CMD}</code>
                </pre>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
