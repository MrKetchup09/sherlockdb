import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Code2,
  Download,
  FileCode2,
  FileImage,
  FileText,
  FunctionSquare,
  GitBranch,
  Globe,
  Play,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { AnalyzeResponse, DialectInfo, SampleQuery } from '../types/analysis';
import { EngineMarquee } from './EngineMarquee';

interface LandingViewProps {
  dialects: DialectInfo[];
  examples: SampleQuery[];
  analysis: AnalyzeResponse | null;
  onOpenWorkspace: () => void;
  onOpenExamples: () => void;
  onOpenPricing: () => void;
  onLoadExample: (sample: SampleQuery) => void;
  onUploadFile: (file: File) => void;
  onSelectEngine: (dialectId: string) => void;
}

type CapId = 'lineage' | 'remote' | 'sync' | 'export';
type TraceTarget = 'amount' | 'region';

const blockCopyProps = {
  onCopy: (e: React.ClipboardEvent) => e.preventDefault(),
  onCut: (e: React.ClipboardEvent) => e.preventDefault(),
  onPaste: (e: React.ClipboardEvent) => e.preventDefault(),
  onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  onDragStart: (e: React.DragEvent) => e.preventDefault(),
};

export const LandingView: React.FC<LandingViewProps> = ({
  dialects,
  examples,
  analysis,
  onOpenWorkspace,
  onOpenExamples,
  onOpenPricing,
  onLoadExample,
  onSelectEngine,
}) => {
  const { locale, t } = useI18n();
  const isEs = locale === 'es';

  const [heroCol, setHeroCol] = useState<TraceTarget>('amount');
  const [capCol, setCapCol] = useState<TraceTarget>('amount');
  const [activeCap, setActiveCap] = useState<CapId>('lineage');
  const [selectedSyncLine, setSelectedSyncLine] = useState<'cte' | 'linked' | 'target'>('linked');
  const [selectedFormat, setSelectedFormat] = useState<'PDF' | 'SVG' | 'PNG' | 'WebP'>('PDF');

  const ctaLabel = isEs ? 'Abrir Workspace' : 'Open Workspace';

  const capabilities: { id: CapId; label: string; desc: string; icon: React.ElementType }[] = [
    { id: 'lineage', label: t('cap.lineage.label'), desc: t('cap.lineage.desc'), icon: GitBranch },
    { id: 'remote', label: t('cap.remote.label'), desc: t('cap.remote.desc'), icon: Globe },
    { id: 'sync', label: t('cap.sync.label'), desc: t('cap.sync.desc'), icon: Code2 },
    { id: 'export', label: t('cap.export.label'), desc: t('cap.export.desc'), icon: Download },
  ];

  const faqs = isEs
    ? [
        {
          q: '¿Sherlock DB se conecta a mi base de datos?',
          a: 'No. El análisis es 100 % estático sobre el texto SQL que pegas o subes. No pide credenciales, no abre conexiones de red y no guarda tus scripts en disco.',
        },
        {
          q: '¿Qué motores SQL soporta?',
          a: 'Soporta 12 dialectos: SQL Server (T-SQL), Oracle (PL/SQL), PostgreSQL, MySQL, MariaDB, SQLite, Snowflake, BigQuery, DuckDB, Spark/Databricks, Amazon Redshift y Trino.',
        },
        {
          q: '¿Qué puedo hacer gratis y qué requiere cuenta?',
          a: 'Sin cuenta puedes ejecutar 3 análisis al día (hasta 120 líneas y 4 motores). Al registrarte gratis subes a 15 análisis diarios, 300 líneas, carga de archivos .SQL, historial y exportación PNG.',
        },
        {
          q: '¿Puedo ejecutarlo en mi propia infraestructura?',
          a: 'Sí. El plan Enterprise incluye licencia para despliegue Docker Self-Hosted dentro de tu red privada corporativa.',
        },
        {
          q: '¿Cómo funciona el pago en esta versión?',
          a: 'El checkout actual simula la suscripción sin realizar cobros reales, para que puedas probar los planes Free, Pro y Enterprise antes de conectar un procesador de pago.',
        },
      ]
    : [
        {
          q: 'Does Sherlock DB connect to my database?',
          a: 'No. Analysis is 100% static over the SQL text you paste or upload. It requires no credentials, opens no database connections, and stores no scripts on disk.',
        },
        {
          q: 'Which SQL engines are supported?',
          a: '12 dialects: SQL Server (T-SQL), Oracle (PL/SQL), PostgreSQL, MySQL, MariaDB, SQLite, Snowflake, BigQuery, DuckDB, Spark/Databricks, Amazon Redshift, and Trino.',
        },
        {
          q: 'What is included for free vs. with an account?',
          a: 'Guests get 3 analyses/day (up to 120 lines, 4 engines, interactive column lineage). A free account unlocks 15/day, 300 lines, 6 engines, .SQL file upload, saved history, and PNG export.',
        },
        {
          q: 'Can we self-host Sherlock DB privately?',
          a: 'Yes. The Enterprise plan includes a Docker Self-Hosted license key to run inside your own private network.',
        },
        {
          q: 'How does billing work right now?',
          a: 'Checkout currently runs in simulation mode with zero real charges so you can test Free, Pro, and Enterprise tiers before connecting a payment processor.',
        },
      ];

  return (
    <main
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}
    >
      {/* 1. Hero + Interactive Diagrammed Transformation Example (usp_ReconcileRegionalRevenue.sql) */}
      <section className="relative overflow-hidden border-b" style={{ borderColor: 'var(--border)' }}>
        {/* Very subtle matching ambient wash with minimalist fade */}
        <div
          aria-hidden="true"
          className="landing-ambient-bg animate-ambient-fade pointer-events-none absolute inset-0"
        />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 pt-10 sm:pt-16 pb-12 sm:pb-16">
          <div className="max-w-3xl mx-auto text-center space-y-5">
            <h1
              className="animate-hero-fade font-semibold tracking-tight text-balance"
              style={{
                fontSize: 'clamp(2rem, 1.4rem + 2.4vw, 3.125rem)',
                lineHeight: 1.12,
                letterSpacing: '-0.025em',
                color: 'var(--ink)',
              }}
            >
              {isEs
                ? 'Análisis estático y linaje para SQL'
                : 'Static analysis and lineage for SQL'}
            </h1>

            <p
              className="animate-hero-fade text-[15px] sm:text-base mx-auto leading-relaxed"
              style={{ maxWidth: '56ch', color: 'var(--ink-muted)', animationDelay: '70ms' }}
            >
              {isEs
                ? 'Pega un script o procedimiento almacenado para inspeccionar sus tablas, vistas, dependencias y transformaciones por columna.'
                : 'Paste a script or stored procedure to inspect its tables, views, dependencies, and column-level transformations.'}
            </p>

            {/* Primary CTA (hidden on phone; tablets & desktop get Workspace access) */}
            <div
              className="animate-hero-fade pt-1 flex flex-col items-center gap-3"
              style={{ animationDelay: '130ms' }}
            >
              <div className="hidden md:flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="inline-flex items-center justify-center gap-2 px-5 h-10 rounded-lg text-sm font-medium transition-colors"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span>{ctaLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenExamples}
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-lg text-sm font-medium border transition-colors hover:bg-[var(--surface-raised)]"
                  style={{ borderColor: 'var(--border-control)', color: 'var(--ink)' }}
                >
                  <span>
                    {isEs
                      ? `Ver ejemplos (${examples.length})`
                      : `View examples (${examples.length})`}
                  </span>
                </button>
              </div>

              <div
                className="md:hidden rounded-lg border px-4 py-2.5 text-xs text-center max-w-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {isEs
                  ? 'El Workspace está disponible en tablet y computadora para una mejor lectura de diagramas SQL.'
                  : 'The Workspace is available on tablet and desktop for inspecting SQL diagrams comfortably.'}
              </div>

              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                {isEs
                  ? 'Procesamiento en memoria · Sin conexión a base de datos'
                  : 'In-memory static analysis · No database connection required'}
              </p>
            </div>
          </div>

          {/* Interactive Diagrammed Transformation Example: usp_ReconcileRegionalRevenue.sql */}
          <div
            className="animate-hero-fade mt-10 sm:mt-12 rounded-2xl border shadow-corp-lg overflow-hidden"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              animationDelay: '260ms',
            }}
          >
            {/* Header Bar */}
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-3 flex-wrap"
              style={{ backgroundColor: 'var(--surface-raised)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-xs font-bold truncate">
                  usp_ReconcileRegionalRevenue.sql
                </span>
                {analysis && (
                  <span
                    className="hidden sm:inline font-mono text-xs tabular-nums"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    · {analysis.nodes.length} {t('hero.objects')} ·{' '}
                    {analysis.execution_ms.toFixed(0)} ms
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                  {isEs ? 'Haz clic en una columna:' : 'Click a column to trace:'}
                </span>
                <button
                  type="button"
                  onClick={() => setHeroCol('amount')}
                  className="px-3 min-h-[36px] rounded-lg font-mono text-xs font-semibold border transition-colors"
                  style={
                    heroCol === 'amount'
                      ? {
                          backgroundColor: 'var(--accent)',
                          color: 'var(--on-accent)',
                          borderColor: 'var(--accent)',
                        }
                      : {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--ink)',
                          borderColor: 'var(--border-control)',
                        }
                  }
                >
                  GrossRevenueUSD
                </button>
                <button
                  type="button"
                  onClick={() => setHeroCol('region')}
                  className="px-3 min-h-[36px] rounded-lg font-mono text-xs font-semibold border transition-colors"
                  style={
                    heroCol === 'region'
                      ? {
                          backgroundColor: 'var(--accent)',
                          color: 'var(--on-accent)',
                          borderColor: 'var(--accent)',
                        }
                      : {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--ink)',
                          borderColor: 'var(--border-control)',
                        }
                  }
                >
                  RegionCode
                </button>
              </div>
            </div>

            {/* Body: Copy-Protected SQL + Perfectly Contained Interactive 3-Column Diagram */}
            <div className="grid lg:grid-cols-12">
              {/* Left: Copy-protected SQL example */}
              <div
                {...blockCopyProps}
                className="lg:col-span-5 min-w-0 bg-[#0F1922] text-slate-200 p-4 sm:p-5 font-mono text-[11.5px] leading-relaxed select-none border-b lg:border-b-0 lg:border-r border-sherlock-800/60"
              >
                <pre className="whitespace-pre-wrap break-words select-none pointer-events-none">
                  <code>
                    <span className="text-slate-400">-- 1. Stage &amp; normalize currency</span>
                    {'\n'}
                    <span className="text-sky-300">SELECT</span>{' '}
                    <span
                      className={
                        heroCol === 'region'
                          ? 'bg-sky-400/25 text-white px-1 rounded'
                          : 'text-slate-300'
                      }
                    >
                      inv.RegionCode
                    </span>
                    ,{'\n'}
                    {'  '}
                    <span
                      className={
                        heroCol === 'amount'
                          ? 'bg-amber-400/25 text-white px-1 rounded'
                          : 'text-slate-300'
                      }
                    >
                      dbo.fn_NormalizeCurrency({'\n'}
                      {'    '}inv.TotalAmount,{'\n'}
                      {'    '}inv.CurrencyCode{'\n'}
                      {'  '})
                    </span>{' '}
                    <span className="text-sky-300">AS</span> AmountUSD{'\n'}
                    <span className="text-sky-300">INTO</span> #StagedInvoices{'\n'}
                    <span className="text-sky-300">FROM</span> [ERP_PROD_LINK].billing.Invoices inv;
                    {'\n\n'}
                    <span className="text-slate-400">-- 2. Aggregate in CTE &amp; load mart</span>
                    {'\n'}
                    <span className="text-sky-300">WITH</span> RegionalTotals{' '}
                    <span className="text-sky-300">AS</span> ({'\n'}
                    {'  '}
                    <span className="text-sky-300">SELECT</span> s.RegionCode,{' '}
                    <span
                      className={
                        heroCol === 'amount'
                          ? 'bg-amber-400/25 text-white px-1 rounded'
                          : 'text-slate-300'
                      }
                    >
                      SUM(s.AmountUSD)
                    </span>{' '}
                    <span className="text-sky-300">AS</span> GrossRevenueUSD{'\n'}
                    {'  '}
                    <span className="text-sky-300">FROM</span> #StagedInvoices s{' '}
                    <span className="text-sky-300">GROUP BY</span> s.RegionCode{'\n'}
                    ){'\n'}
                    <span className="text-sky-300">INSERT INTO</span> mart.RegionalRevenueSummary
                    {'\n'}
                    <span className="text-sky-300">SELECT</span> RegionCode, GrossRevenueUSD{' '}
                    <span className="text-sky-300">FROM</span> RegionalTotals;
                  </code>
                </pre>
              </div>

              {/* Right: Contained Interactive 3-Column Grid (zero overflow) */}
              <div
                className="lg:col-span-7 min-w-0 p-4 sm:p-6 flex flex-col justify-center gap-4 overflow-hidden"
                style={{
                  backgroundColor: 'var(--bg)',
                  backgroundImage:
                    'radial-gradient(circle at 1px 1px, color-mix(in oklch, var(--ink) 14%, transparent) 1px, transparent 0)',
                  backgroundSize: '20px 20px',
                }}
              >
                {/* Animated Transformation Pipeline Bar */}
                <div className="flex items-center justify-center gap-2 flex-wrap font-mono text-xs">
                  <span
                    className="px-2.5 py-1 rounded-lg border font-semibold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }}
                  >
                    1. {t('preview.origin')}
                  </span>
                  <svg viewBox="0 0 36 12" className="w-7 h-3 shrink-0" fill="none" aria-hidden="true">
                    <path
                      d="M1 6 H30"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      className="animate-lineage-flow"
                    />
                    <path
                      d="M26 2 L32 6 L26 10"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span
                    className="px-2.5 py-1 rounded-lg border font-semibold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    }}
                  >
                    {heroCol === 'amount' ? 'fn_NormalizeCurrency()' : 'JOIN SAP_GATEWAY'}
                  </span>
                  <svg viewBox="0 0 36 12" className="w-7 h-3 shrink-0" fill="none" aria-hidden="true">
                    <path
                      d="M1 6 H30"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      className="animate-lineage-flow"
                    />
                    <path
                      d="M26 2 L32 6 L26 10"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span
                    className="px-2.5 py-1 rounded-lg border font-semibold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    }}
                  >
                    {heroCol === 'amount' ? 'SUM()' : 'GROUP BY'}
                  </span>
                </div>

                {/* Aligned 3-Column Interactive Node Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                  {/* Node 1: Origin */}
                  <div
                    className="min-w-0 rounded-xl border p-3 space-y-2 shadow-corp flex flex-col justify-between"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0">
                      <div
                        className="text-xs font-sans font-semibold truncate"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {t('preview.origin')} · Linked
                      </div>
                      <div className="font-bold truncate mt-0.5" title="ERP_PROD_LINK.Invoices">
                        ERP_LINK.Invoices
                      </div>
                    </div>
                    <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--border)' }}>
                      <button
                        type="button"
                        onClick={() => setHeroCol('amount')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'amount'
                            ? 'bg-amber-100 text-amber-950 dark:bg-amber-400/20 dark:text-amber-200 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        TotalAmount
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroCol('amount')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'amount'
                            ? 'bg-amber-100 text-amber-950 dark:bg-amber-400/20 dark:text-amber-200 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        CurrencyCode
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroCol('region')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'region'
                            ? 'bg-sky-100 text-sky-950 dark:bg-sky-400/20 dark:text-sky-200 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        RegionCode
                      </button>
                    </div>
                  </div>

                  {/* Node 2: Stage -> CTE */}
                  <div
                    className="min-w-0 rounded-xl border p-3 space-y-2 shadow-corp flex flex-col justify-between"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0">
                      <div
                        className="text-xs font-sans font-semibold truncate"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        #Temp → CTE
                      </div>
                      <div className="font-bold truncate mt-0.5" title="RegionalTotals">
                        RegionalTotals
                      </div>
                    </div>
                    <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--border)' }}>
                      <button
                        type="button"
                        onClick={() => setHeroCol('amount')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'amount'
                            ? 'bg-amber-800 text-white dark:bg-amber-400 dark:text-amber-950 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        AmountUSD
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroCol('region')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'region'
                            ? 'bg-sky-800 text-white dark:bg-sky-400 dark:text-sky-950 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        RegionCode
                      </button>
                    </div>
                  </div>

                  {/* Node 3: Target */}
                  <div
                    className="min-w-0 rounded-xl border p-3 space-y-2 shadow-corp flex flex-col justify-between"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--accent)' }}
                  >
                    <div className="min-w-0">
                      <div
                        className="text-xs font-sans font-semibold truncate"
                        style={{ color: 'var(--accent)' }}
                      >
                        {t('preview.dest')} · INSERT
                      </div>
                      <div className="font-bold truncate mt-0.5" title="RegionalRevenueSummary">
                        RegionalRevenue
                      </div>
                    </div>
                    <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--border)' }}>
                      <button
                        type="button"
                        onClick={() => setHeroCol('amount')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'amount'
                            ? 'bg-amber-100 text-amber-950 dark:bg-amber-400/20 dark:text-amber-200 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        GrossRevenueUSD
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroCol('region')}
                        className={`w-full text-left px-2 py-1.5 rounded truncate transition-colors ${
                          heroCol === 'region'
                            ? 'bg-sky-100 text-sky-950 dark:bg-sky-400/20 dark:text-sky-200 font-semibold'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        RegionCode
                      </button>
                    </div>
                  </div>
                </div>

                {/* Resolved Lineage Formula Strip */}
                <div
                  key={heroCol}
                  className="animate-panel-in rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <FunctionSquare
                      className="w-4 h-4 shrink-0"
                      style={{ color: 'var(--accent)' }}
                    />
                    <span className="break-words font-mono select-none" {...blockCopyProps}>
                      {heroCol === 'amount'
                        ? 'GrossRevenueUSD ← SUM(fn_NormalizeCurrency(Invoices.TotalAmount, CurrencyCode))'
                        : 'RegionCode ← Invoices.RegionCode (JOIN SAP_GATEWAY.RegionTaxRates)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const heroSample =
                        examples.find((ex) => ex.id === 'tsql_enterprise_etl') || examples[0];
                      if (heroSample) {
                        onLoadExample(heroSample);
                      } else {
                        onOpenWorkspace();
                      }
                    }}
                    className="hidden md:inline-flex text-xs font-semibold whitespace-nowrap hover:underline shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    {isEs ? 'Abrir en Workspace →' : 'Open in Workspace →'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Supported DB Engines Marquee */}
      <EngineMarquee dialects={dialects} onSelectEngine={onSelectEngine} />

      {/* 3. Eye-Catching Animated Capabilities Showcase */}
      <section
        className="relative border-b overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-raised)',
          borderColor: 'var(--border)',
          paddingBlock: 'var(--space-section)',
        }}
      >
        <div
          className="absolute -top-24 right-1/4 w-96 h-96 rounded-full blur-3xl opacity-15 pointer-events-none"
          style={{ backgroundColor: 'var(--accent)' }}
        />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2
              className="font-semibold tracking-tight text-balance"
              style={{ fontSize: 'clamp(1.375rem, 1.15rem + 0.9vw, 1.875rem)', lineHeight: 1.2, letterSpacing: '-0.02em' }}
            >
              {isEs
                ? 'Inspección estática para scripts SQL'
                : 'Static inspection for SQL scripts'}
            </h2>
            <p className="text-sm sm:text-[15px]" style={{ color: 'var(--ink-muted)' }}>
              {isEs
                ? 'Revisa dependencias, objetos remotos y linaje de columnas antes de ejecutar cambios.'
                : 'Review dependencies, remote objects, and column lineage before shipping changes.'}
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* Animated Tab Selector */}
            <div
              role="tablist"
              aria-label={t('cap.title')}
              className="lg:col-span-4 flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-visible py-1.5 px-1 lg:p-0"
            >
              {capabilities.map((cap) => {
                const Icon = cap.icon;
                const isActive = activeCap === cap.id;
                return (
                  <button
                    key={cap.id}
                    role="tab"
                    aria-selected={isActive}
                    type="button"
                    onClick={() => setActiveCap(cap.id)}
                    className={`group shrink-0 lg:shrink text-left px-4 py-3.5 min-h-[44px] rounded-xl border transition-all duration-200 ${
                      isActive ? 'shadow-corp-md' : 'hover:shadow-corp'
                    }`}
                    style={
                      isActive
                        ? {
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--accent)',
                            color: 'var(--ink)',
                          }
                        : {
                            backgroundColor: 'color-mix(in oklch, var(--surface) 65%, transparent)',
                            borderColor: 'var(--border)',
                            color: 'var(--ink-muted)',
                          }
                    }
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
                        style={
                          isActive
                            ? { backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }
                            : { backgroundColor: 'var(--surface-raised)', color: 'var(--ink-muted)' }
                        }
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        className="text-sm font-bold whitespace-nowrap lg:whitespace-normal"
                        style={{ color: isActive ? 'var(--ink)' : undefined }}
                      >
                        {cap.label}
                      </span>
                    </div>
                    <p
                      className="hidden lg:block mt-1.5 pl-9 text-xs leading-relaxed"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {cap.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Interactive Animated Stage */}
            <div
              key={activeCap}
              role="tabpanel"
              className="lg:col-span-8 min-w-0 animate-panel-in rounded-2xl border p-5 sm:p-7 min-h-[290px] flex flex-col justify-center shadow-corp-md overflow-hidden"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              {activeCap === 'lineage' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold">
                      {isEs
                        ? 'Impacto exacto antes de modificar una columna'
                        : 'Exact impact before changing a column'}
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCapCol('amount')}
                        className="px-2.5 py-1 rounded-md font-mono text-xs font-semibold border transition-colors"
                        style={
                          capCol === 'amount'
                            ? {
                                backgroundColor: 'var(--accent)',
                                color: 'var(--on-accent)',
                                borderColor: 'var(--accent)',
                              }
                            : {
                                backgroundColor: 'var(--surface-raised)',
                                color: 'var(--ink)',
                                borderColor: 'var(--border-control)',
                              }
                        }
                      >
                        AmountUSD
                      </button>
                      <button
                        type="button"
                        onClick={() => setCapCol('region')}
                        className="px-2.5 py-1 rounded-md font-mono text-xs font-semibold border transition-colors"
                        style={
                          capCol === 'region'
                            ? {
                                backgroundColor: 'var(--accent)',
                                color: 'var(--on-accent)',
                                borderColor: 'var(--accent)',
                              }
                            : {
                                backgroundColor: 'var(--surface-raised)',
                                color: 'var(--ink)',
                                borderColor: 'var(--border-control)',
                              }
                        }
                      >
                        RegionCode
                      </button>
                    </div>
                  </div>

                  {/* Contained 3-Column Interactive Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => setCapCol(capCol === 'amount' ? 'region' : 'amount')}
                      className="min-w-0 text-left rounded-xl border p-3.5 space-y-1 transition-all hover:border-[var(--accent)]"
                      style={{ backgroundColor: 'var(--surface-raised)', borderColor: 'var(--border)' }}
                    >
                      <div className="font-sans text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                        {isEs ? '1. Origen físico' : '1. Physical source'}
                      </div>
                      <div className="font-bold truncate">
                        {capCol === 'amount' ? 'Invoices.TotalAmount' : 'Invoices.RegionCode'}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCapCol(capCol === 'amount' ? 'region' : 'amount')}
                      className="min-w-0 text-left rounded-xl border p-3.5 space-y-1 transition-all"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--on-accent)',
                        borderColor: 'var(--accent)',
                      }}
                    >
                      <div className="font-sans text-xs font-semibold opacity-90">
                        {isEs ? '2. Transformación' : '2. Transform'}
                      </div>
                      <div className="font-bold truncate">
                        {capCol === 'amount' ? 'fn_Normalize() → AmountUSD' : 'JOIN SAP → RegionCode'}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCapCol(capCol === 'amount' ? 'region' : 'amount')}
                      className="min-w-0 text-left rounded-xl border p-3.5 space-y-1 transition-all hover:border-[var(--accent)]"
                      style={{ backgroundColor: 'var(--surface-raised)', borderColor: 'var(--border)' }}
                    >
                      <div className="font-sans text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                        {isEs ? '3. Destino final' : '3. Final target'}
                      </div>
                      <div className="font-bold truncate">
                        {capCol === 'amount' ? 'Mart.GrossRevenueUSD' : 'Mart.RegionCode'}
                      </div>
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                    {isEs
                      ? 'Haz clic en cualquier nodo o columna para aislar su recorrido upstream/downstream y saltar a la expresión SQL exacta.'
                      : 'Click any node or column to isolate its upstream/downstream path and jump to the exact SQL expression.'}
                  </p>
                </div>
              )}

              {activeCap === 'remote' && (
                <div className="space-y-5">
                  <div className="grid sm:grid-cols-3 gap-3">
                    {[
                      { tag: 'T-SQL Linked Server', name: '[ERP_PROD_LINK]', sub: 'OPENQUERY' },
                      { tag: 'Oracle DB Link', name: '@HQ_FINANCE_LINK', sub: 'annual_budgets' },
                      { tag: 'PostgreSQL FDW', name: 'ext_crm_server', sub: 'FOREIGN TABLE' },
                    ].map((r) => (
                      <div
                        key={r.name}
                        className="min-w-0 rounded-xl border p-4 space-y-2 transition-transform duration-200 hover:-translate-y-1 hover:shadow-corp"
                        style={{
                          backgroundColor: 'var(--surface-raised)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate" style={{ color: 'var(--ink-muted)' }}>
                            {r.tag}
                          </span>
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                        </div>
                        <div className="font-mono text-xs font-bold truncate">{r.name}</div>
                        <div className="font-mono text-xs truncate" style={{ color: 'var(--ink-muted)' }}>
                          {r.sub}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                    {t('cap.remote.footer')}
                  </p>
                </div>
              )}

              {activeCap === 'sync' && (
                <div className="grid sm:grid-cols-12 gap-4 items-center">
                  <div
                    {...blockCopyProps}
                    className="sm:col-span-7 min-w-0 rounded-xl bg-[#0F1922] p-4 font-mono text-xs space-y-1.5 select-none"
                  >
                    {[
                      { id: 'cte' as const, text: 'WITH RegionalTotals AS (...)', line: 'L28' },
                      { id: 'linked' as const, text: 'FROM [ERP_LINK].Invoices', line: 'L16' },
                      { id: 'target' as const, text: 'INSERT INTO mart.Revenue', line: 'L42' },
                    ].map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => setSelectedSyncLine(row.id)}
                        className={`w-full text-left px-3 py-2 min-h-[40px] rounded-lg flex items-center justify-between gap-2 transition-all ${
                          selectedSyncLine === row.id
                            ? 'bg-sky-500/25 text-white'
                            : 'text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{row.text}</span>
                        <span className="text-amber-300 shrink-0 tabular-nums">{row.line}</span>
                      </button>
                    ))}
                  </div>

                  <div
                    key={selectedSyncLine}
                    className="sm:col-span-5 min-w-0 animate-panel-in rounded-xl border p-5 text-center space-y-1.5 shadow-corp"
                    style={{ backgroundColor: 'var(--surface-raised)', borderColor: 'var(--accent)' }}
                  >
                    <div className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                      {t('cap.sync.focused')}
                    </div>
                    <div className="font-mono text-sm font-bold truncate">
                      {selectedSyncLine === 'cte'
                        ? 'RegionalTotals'
                        : selectedSyncLine === 'linked'
                        ? 'ERP_LINK.Invoices'
                        : 'mart.Revenue'}
                    </div>
                    <div className="font-mono text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                      {selectedSyncLine === 'cte'
                        ? 'CTE · L28'
                        : selectedSyncLine === 'linked'
                        ? 'Linked Server · L16'
                        : 'Target · L42'}
                    </div>
                  </div>
                </div>
              )}

              {activeCap === 'export' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap gap-2">
                    {(['PDF', 'SVG', 'PNG', 'WebP'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setSelectedFormat(fmt)}
                        className="px-4 min-h-[40px] rounded-xl font-mono text-xs font-bold border transition-all hover:-translate-y-0.5"
                        style={
                          selectedFormat === fmt
                            ? {
                                backgroundColor: 'var(--accent)',
                                color: 'var(--on-accent)',
                                borderColor: 'var(--accent)',
                              }
                            : {
                                backgroundColor: 'var(--surface-raised)',
                                color: 'var(--ink)',
                                borderColor: 'var(--border-control)',
                              }
                        }
                      >
                        .{fmt.toLowerCase()}
                      </button>
                    ))}
                  </div>

                  <div
                    key={selectedFormat}
                    className="animate-panel-in rounded-xl border p-4 flex items-center gap-4"
                    style={{ backgroundColor: 'var(--surface-raised)', borderColor: 'var(--border)' }}
                  >
                    <div
                      className="w-11 h-11 rounded-xl border flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                    >
                      {selectedFormat === 'PDF' ? (
                        <FileText className="w-5 h-5" style={{ color: 'var(--accent)' }} />
                      ) : selectedFormat === 'SVG' ? (
                        <FileCode2 className="w-5 h-5" style={{ color: 'var(--accent)' }} />
                      ) : (
                        <FileImage className="w-5 h-5" style={{ color: 'var(--accent)' }} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold truncate">
                        sherlock-diagram.{selectedFormat.toLowerCase()}
                      </div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                        {selectedFormat === 'PDF'
                          ? t('cap.export.pdf')
                          : selectedFormat === 'SVG'
                          ? t('cap.export.svg')
                          : t('cap.export.img')}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Interactive Examples — Entire Card Clickable */}
      <section
        className="border-b"
        style={{
          borderColor: 'var(--border)',
          paddingBlock: 'var(--space-section)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1">
              <h2
                className="font-bold tracking-tight"
                style={{ fontSize: 'clamp(1.375rem, 1.15rem + 1vw, 1.875rem)', lineHeight: 1.18 }}
              >
                {t('home.examples.title')}
              </h2>
              <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
                {isEs
                  ? 'Haz clic en cualquier tarjeta para cargarla y analizarla al instante.'
                  : 'Click any card to load and analyze it immediately in the Workspace.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenExamples}
              className="hidden md:inline-flex items-center gap-1.5 text-sm font-semibold min-h-[44px] self-start sm:self-auto"
              style={{ color: 'var(--accent)' }}
            >
              <span>
                {t('home.examples.viewAll')} ({examples.length})
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {examples.slice(0, 3).map((ex) => {
              const lineCount = ex.sql.split(/\r?\n/).length;
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onLoadExample(ex)}
                  className="group text-left rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-corp-md hover:border-[var(--accent)]"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                >
                  <div className="space-y-2.5">
                    <div
                      className="flex items-center justify-between gap-2 font-mono text-xs"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      <span className="uppercase font-semibold">{ex.dialect}</span>
                      <span className="tabular-nums">
                        {lineCount} {t('home.examples.lines')}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold leading-snug">{ex.title}</h3>
                    <p
                      className="text-[13px] leading-relaxed line-clamp-2"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {ex.description}
                    </p>
                  </div>

                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    <span>{t('home.examples.try')}</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Native <details> FAQ */}
      <section style={{ paddingBlock: 'var(--space-section)' }}>
        <div className="max-w-3xl mx-auto px-4 sm:px-8 space-y-6">
          <h2
            className="font-bold tracking-tight text-center"
            style={{ fontSize: 'clamp(1.375rem, 1.15rem + 1vw, 1.875rem)', lineHeight: 1.18 }}
          >
            {isEs ? 'Preguntas frecuentes' : 'Frequently asked questions'}
          </h2>

          <div
            className="divide-y rounded-2xl border overflow-hidden"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            {faqs.map((item) => (
              <details key={item.q} className="group">
                <summary className="list-none cursor-pointer px-5 py-4 min-h-[48px] flex items-center justify-between gap-4 font-semibold text-sm select-none">
                  <span>{item.q}</span>
                  <ChevronDown
                    className="w-4 h-4 shrink-0 transition-transform group-open:rotate-180"
                    style={{ color: 'var(--ink-muted)' }}
                  />
                </summary>
                <div
                  className="px-5 pb-4 text-sm leading-relaxed"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {item.a}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="border-t" style={{ borderColor: 'var(--border)' }}>
        <div
          className="max-w-6xl mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[13px]"
          style={{ color: 'var(--ink-muted)' }}
        >
          <span className="font-bold" style={{ color: 'var(--ink)' }}>
            Sherlock DB
          </span>
          <nav aria-label="Footer navigation" className="hidden md:flex items-center gap-5">
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="hover:underline min-h-[44px] min-w-[44px]"
            >
              {t('nav.workspace')}
            </button>
            <button
              type="button"
              onClick={onOpenExamples}
              className="hover:underline min-h-[44px] min-w-[44px]"
            >
              {t('nav.examples')}
            </button>
          </nav>
        </div>
      </footer>
    </main>
  );
};
