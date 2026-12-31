import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  siDatabricks,
  siDuckdb,
  siGooglebigquery,
  siMariadb,
  siMysql,
  siPostgresql,
  siSnowflake,
  siSqlite,
  siTrino,
  type SimpleIcon,
} from 'simple-icons';
import { DialectInfo } from '../types/analysis';
import { useI18n } from '../context/I18nContext';

interface EngineMeta {
  id: string;
  label: string;
  vendor: string;
  brandIcon?: SimpleIcon;
  colorLight?: string;
  colorDark?: string;
  hoverRing: string;
  customSvg?: React.ReactNode;
}

/** Recognizable brand SVG marks for engines absent from Simple Icons */
const SqlServerMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" aria-hidden="true">
    <ellipse cx="12" cy="5.5" rx="8" ry="3" fill="#CC2927" />
    <path
      d="M4 5.5v4.2c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5"
      fill="#CC2927"
      fillOpacity="0.88"
    />
    <path
      d="M4 10v4.2c0 1.66 3.58 3 8 3s8-1.34 8-3V10"
      stroke="#CC2927"
      strokeWidth="1.5"
      fill="#CC2927"
      fillOpacity="0.72"
    />
    <path
      d="M4 14.5v3.8c0 1.66 3.58 3 8 3s8-1.34 8-3v-3.8"
      stroke="#CC2927"
      strokeWidth="1.5"
      fill="#CC2927"
      fillOpacity="0.56"
    />
    <ellipse cx="12" cy="5.5" rx="8" ry="3" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.9" />
  </svg>
);

const OracleMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" aria-hidden="true">
    <rect
      x="1.8"
      y="7.2"
      width="20.4"
      height="9.6"
      rx="4.8"
      stroke="#F80000"
      strokeWidth="3.1"
    />
  </svg>
);

const RedshiftMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" aria-hidden="true">
    <path d="M12 2L4.5 5.6v12.8L12 22l7.5-3.6V5.6L12 2z" fill="#8C4FFF" fillOpacity="0.2" />
    <path d="M12 2L8 4v16l4 2 4-2V4l-4-2z" fill="#8C4FFF" />
    <path d="M4.5 5.6L8 4v16l-3.5-1.6V5.6z" fill="#6B35CC" />
    <path d="M19.5 5.6L16 4v16l3.5-1.6V5.6z" fill="#B794F6" />
  </svg>
);

const ENGINE_CATALOG: EngineMeta[] = [
  {
    id: 'tsql',
    label: 'SQL Server',
    vendor: 'Microsoft T-SQL',
    hoverRing: 'hover:border-red-400/70 dark:hover:border-red-500/50',
    customSvg: <SqlServerMark />,
  },
  {
    id: 'oracle',
    label: 'Oracle DB',
    vendor: 'PL/SQL Enterprise',
    hoverRing: 'hover:border-red-500/70 dark:hover:border-red-500/50',
    customSvg: <OracleMark />,
  },
  {
    id: 'postgres',
    label: 'PostgreSQL',
    vendor: 'PL/pgSQL & FDW',
    brandIcon: siPostgresql,
    colorLight: '#4169E1',
    colorDark: '#6B93FF',
    hoverRing: 'hover:border-blue-400/70 dark:hover:border-blue-400/50',
  },
  {
    id: 'mysql',
    label: 'MySQL',
    vendor: '8+ & FEDERATED',
    brandIcon: siMysql,
    colorLight: '#00758F',
    colorDark: '#4EB6D0',
    hoverRing: 'hover:border-cyan-500/70 dark:hover:border-cyan-400/50',
  },
  {
    id: 'mariadb',
    label: 'MariaDB',
    vendor: 'MariaDB Foundation',
    brandIcon: siMariadb,
    colorLight: '#003545',
    colorDark: '#7DD3E8',
    hoverRing: 'hover:border-teal-500/70 dark:hover:border-teal-400/50',
  },
  {
    id: 'snowflake',
    label: 'Snowflake',
    vendor: 'Data Cloud',
    brandIcon: siSnowflake,
    colorLight: '#29B5E8',
    colorDark: '#4FC8F4',
    hoverRing: 'hover:border-sky-400/70 dark:hover:border-sky-400/50',
  },
  {
    id: 'bigquery',
    label: 'BigQuery',
    vendor: 'Google Cloud',
    brandIcon: siGooglebigquery,
    colorLight: '#4285F4',
    colorDark: '#6EA8FE',
    hoverRing: 'hover:border-blue-400/70 dark:hover:border-blue-400/50',
  },
  {
    id: 'duckdb',
    label: 'DuckDB',
    vendor: 'Analytical OLAP',
    brandIcon: siDuckdb,
    colorLight: '#B48800',
    colorDark: '#FFF000',
    hoverRing: 'hover:border-yellow-400/80 dark:hover:border-yellow-400/50',
  },
  {
    id: 'sqlite',
    label: 'SQLite',
    vendor: 'Embedded SQL',
    brandIcon: siSqlite,
    colorLight: '#003B57',
    colorDark: '#5BA4C9',
    hoverRing: 'hover:border-slate-400/80 dark:hover:border-sky-400/50',
  },
  {
    id: 'spark',
    label: 'Spark / Databricks',
    vendor: 'Unity Catalog',
    brandIcon: siDatabricks,
    colorLight: '#FF3621',
    colorDark: '#FF5C47',
    hoverRing: 'hover:border-orange-400/80 dark:hover:border-orange-400/50',
  },
  {
    id: 'redshift',
    label: 'Redshift',
    vendor: 'Amazon AWS',
    hoverRing: 'hover:border-purple-400/80 dark:hover:border-purple-400/50',
    customSvg: <RedshiftMark />,
  },
  {
    id: 'trino',
    label: 'Trino / Presto',
    vendor: 'Federated SQL',
    brandIcon: siTrino,
    colorLight: '#DD00A1',
    colorDark: '#FF4DD0',
    hoverRing: 'hover:border-pink-400/80 dark:hover:border-pink-400/50',
  },
];

interface EngineMarqueeProps {
  dialects: DialectInfo[];
  onSelectEngine: (dialectId: string) => void;
}

export const EngineMarquee: React.FC<EngineMarqueeProps> = ({ dialects, onSelectEngine }) => {
  const { t } = useI18n();
  const registeredIds = new Set(dialects.map((d) => d.id.toLowerCase()));
  const engines =
    registeredIds.size > 4
      ? ENGINE_CATALOG.filter((e) => registeredIds.has(e.id))
      : ENGINE_CATALOG;

  // Duplicate list to achieve seamless infinite marquee loop
  const track = [...engines, ...engines];

  return (
    <section className="relative border-b border-sherlock-200/80 dark:border-[#1E2E3D] bg-gradient-to-b from-white via-sherlock-50/40 to-white dark:from-sherlock-900/60 dark:via-sherlock-950/60 dark:to-sherlock-900/40 py-10 overflow-hidden">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 mb-6 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
          {engines.length} {t('marquee.title')}
        </p>
      </div>

      {/* Seamless Infinite Carousel */}
      <div className="marquee-container mask-fade-x w-full overflow-hidden">
        <div className="animate-sherlock-marquee flex items-center gap-4 w-max py-2">
          {track.map((engine, idx) => (
            <button
              key={`${engine.id}-${idx}`}
              type="button"
              onClick={() => onSelectEngine(engine.id)}
              className={`group relative flex items-center gap-4 px-5 py-3.5 rounded-2xl border border-sherlock-200/90 dark:border-[#223546] bg-white/95 dark:bg-[#101A23]/95 backdrop-blur-sm shadow-corp hover:shadow-corp-lg hover:-translate-y-1 transition-all duration-200 shrink-0 text-left ${engine.hoverRing}`}
              title={`Abrir Workspace con motor ${engine.label}`}
            >
              <div className="w-12 h-12 rounded-xl border border-sherlock-200/75 dark:border-[#24384A] bg-sherlock-50/70 dark:bg-[#0B1218] flex items-center justify-center shrink-0 shadow-sm transition-transform duration-200 group-hover:scale-110">
                {engine.brandIcon ? (
                  <>
                    <svg
                      role="img"
                      viewBox="0 0 24 24"
                      className="w-7 h-7 dark:hidden"
                      fill={engine.colorLight || `#${engine.brandIcon.hex}`}
                      aria-hidden="true"
                    >
                      <path d={engine.brandIcon.path} />
                    </svg>
                    <svg
                      role="img"
                      viewBox="0 0 24 24"
                      className="w-7 h-7 hidden dark:block"
                      fill={engine.colorDark || `#${engine.brandIcon.hex}`}
                      aria-hidden="true"
                    >
                      <path d={engine.brandIcon.path} />
                    </svg>
                  </>
                ) : (
                  engine.customSvg
                )}
              </div>

              <div className="min-w-0 pr-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-sherlock-800 dark:text-white whitespace-nowrap leading-tight tracking-tight">
                    {engine.label}
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-sherlock-400 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 shrink-0" />
                </div>
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap mt-1">
                  {engine.vendor}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
