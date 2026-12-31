import {
  Braces,
  Clock,
  Cpu,
  Database,
  Eye,
  FunctionSquare,
  GitBranch,
  Globe,
  TableProperties,
  LucideIcon,
} from 'lucide-react';
import { EdgeKind, ObjectType } from '../types/analysis';

export interface ObjectVisualStyle {
  label: string;
  pluralLabel: string;
  icon: LucideIcon;
  borderClass: string;
  headerBgClass: string;
  badgeClass: string;
  textAccentClass: string;
  dotColor: string;
  minimapColor: string;
}

export const OBJECT_STYLES: Record<ObjectType, ObjectVisualStyle> = {
  table: {
    label: 'Tabla Física',
    pluralLabel: 'Tablas',
    icon: Database,
    borderClass:
      'border-emerald-300/90 hover:border-emerald-500 dark:border-emerald-500/45 dark:hover:border-emerald-400',
    headerBgClass: 'bg-emerald-50/75 dark:bg-emerald-950/55',
    badgeClass:
      'bg-emerald-100/90 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40',
    textAccentClass: 'text-emerald-700 dark:text-emerald-300',
    dotColor: '#059669',
    minimapColor: '#10b981',
  },
  view: {
    label: 'Vista',
    pluralLabel: 'Vistas',
    icon: Eye,
    borderClass:
      'border-sky-300/90 hover:border-sky-500 dark:border-sky-500/45 dark:hover:border-sky-400',
    headerBgClass: 'bg-sky-50/75 dark:bg-sky-950/55',
    badgeClass:
      'bg-sky-100/90 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40',
    textAccentClass: 'text-sky-700 dark:text-sky-300',
    dotColor: '#0284c7',
    minimapColor: '#0ea5e9',
  },
  temp_table: {
    label: 'Tabla Temporal',
    pluralLabel: 'Tablas Temporales',
    icon: Clock,
    borderClass:
      'border-amber-300/95 hover:border-amber-500 dark:border-amber-500/50 dark:hover:border-amber-400',
    headerBgClass: 'bg-amber-50/80 dark:bg-amber-950/55',
    badgeClass:
      'bg-amber-100/90 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40',
    textAccentClass: 'text-amber-700 dark:text-amber-300',
    dotColor: '#d97706',
    minimapColor: '#f59e0b',
  },
  linked_server: {
    label: 'Linked Server / DB Link',
    pluralLabel: 'Linked Servers / DB Links',
    icon: Globe,
    borderClass:
      'border-rose-300/95 hover:border-rose-500 dark:border-rose-500/55 dark:hover:border-rose-400',
    headerBgClass: 'bg-rose-50/80 dark:bg-rose-950/60',
    badgeClass:
      'bg-rose-100/90 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40',
    textAccentClass: 'text-rose-700 dark:text-rose-300',
    dotColor: '#e11d48',
    minimapColor: '#f43f5e',
  },
  cte: {
    label: 'CTE (WITH)',
    pluralLabel: 'CTEs',
    icon: GitBranch,
    borderClass:
      'border-sherlock-300 hover:border-sherlock-600 dark:border-sherlock-400/50 dark:hover:border-sherlock-300',
    headerBgClass: 'bg-sherlock-100/75 dark:bg-[#172A3A]/85',
    badgeClass:
      'bg-sherlock-200/80 text-sherlock-800 border-sherlock-300 dark:bg-sherlock-500/25 dark:text-sherlock-300 dark:border-sherlock-400/40',
    textAccentClass: 'text-sherlock-700 dark:text-sherlock-300',
    dotColor: '#2E4659',
    minimapColor: '#4688B5',
  },
  subquery: {
    label: 'Subquery',
    pluralLabel: 'Subqueries',
    icon: Braces,
    borderClass:
      'border-indigo-300/90 hover:border-indigo-500 dark:border-indigo-500/50 dark:hover:border-indigo-400',
    headerBgClass: 'bg-indigo-50/75 dark:bg-indigo-950/55',
    badgeClass:
      'bg-indigo-100/90 text-indigo-800 border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/40',
    textAccentClass: 'text-indigo-700 dark:text-indigo-300',
    dotColor: '#4f46e5',
    minimapColor: '#6366f1',
  },
  stored_procedure: {
    label: 'Procedimiento Almacenado',
    pluralLabel: 'Procedimientos',
    icon: Cpu,
    borderClass:
      'border-purple-300/90 hover:border-purple-500 dark:border-purple-500/50 dark:hover:border-purple-400',
    headerBgClass: 'bg-purple-50/75 dark:bg-purple-950/55',
    badgeClass:
      'bg-purple-100/90 text-purple-800 border-purple-300 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/40',
    textAccentClass: 'text-purple-700 dark:text-purple-300',
    dotColor: '#9333ea',
    minimapColor: '#a855f7',
  },
  function: {
    label: 'Función SQL / UDF',
    pluralLabel: 'Funciones',
    icon: FunctionSquare,
    borderClass:
      'border-teal-300/90 hover:border-teal-500 dark:border-teal-500/45 dark:hover:border-teal-400',
    headerBgClass: 'bg-teal-50/75 dark:bg-teal-950/55',
    badgeClass:
      'bg-teal-100/90 text-teal-800 border-teal-300 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-500/40',
    textAccentClass: 'text-teal-700 dark:text-teal-300',
    dotColor: '#0d9488',
    minimapColor: '#14b8a6',
  },
  result_set: {
    label: 'Resultado / Proyección',
    pluralLabel: 'Resultados',
    icon: TableProperties,
    borderClass:
      'border-sherlock-600/60 hover:border-sherlock-800 dark:border-sherlock-400/60 dark:hover:border-sherlock-300',
    headerBgClass: 'bg-sherlock-100/90 dark:bg-[#162C3D]/85',
    badgeClass:
      'bg-sherlock-800 text-white border-sherlock-800 dark:bg-sherlock-400/25 dark:text-sky-200 dark:border-sherlock-400/50',
    textAccentClass: 'text-sherlock-800 dark:text-sky-300',
    dotColor: '#1C2A33',
    minimapColor: '#6BA8D1',
  },
};

export const EDGE_COLORS: Record<
  EdgeKind,
  { strokeLight: string; strokeDark: string; badgeBg: string; badgeText: string }
> = {
  join: {
    strokeLight: '#2E6B96',
    strokeDark: '#6BA8D1',
    badgeBg:
      'bg-white/95 border-sherlock-300 dark:bg-[#10212F]/95 dark:border-sherlock-400/55',
    badgeText: 'text-sherlock-800 dark:text-sky-200',
  },
  remote_source: {
    strokeLight: '#E11D48',
    strokeDark: '#FB7185',
    badgeBg: 'bg-rose-50/95 border-rose-300 dark:bg-rose-950/95 dark:border-rose-500/55',
    badgeText: 'text-rose-800 dark:text-rose-200',
  },
  data_flow: {
    strokeLight: '#059669',
    strokeDark: '#34D399',
    badgeBg:
      'bg-emerald-50/95 border-emerald-300 dark:bg-emerald-950/95 dark:border-emerald-500/50',
    badgeText: 'text-emerald-800 dark:text-emerald-200',
  },
  call: {
    strokeLight: '#9333EA',
    strokeDark: '#C084FC',
    badgeBg:
      'bg-purple-50/95 border-purple-300 dark:bg-purple-950/95 dark:border-purple-500/55',
    badgeText: 'text-purple-800 dark:text-purple-200',
  },
  dependency: {
    strokeLight: '#2E4659',
    strokeDark: '#93C5FD',
    badgeBg:
      'bg-sherlock-50/95 border-sherlock-300 dark:bg-[#152636]/95 dark:border-sherlock-400/50',
    badgeText: 'text-sherlock-700 dark:text-sherlock-300',
  },
  contains: {
    strokeLight: '#64748B',
    strokeDark: '#64748B',
    badgeBg: 'bg-slate-100/95 border-slate-300 dark:bg-slate-900/95 dark:border-slate-600/50',
    badgeText: 'text-slate-700 dark:text-slate-300',
  },
};

export const ROLE_BADGE_COLORS: Record<string, string> = {
  SELECT:
    'bg-sherlock-100 text-sherlock-800 border-sherlock-200 dark:bg-sherlock-500/20 dark:text-sky-200 dark:border-sherlock-400/35',
  JOIN:
    'bg-amber-100/90 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40',
  WHERE:
    'bg-indigo-100/90 text-indigo-800 border-indigo-300 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  GROUP_BY:
    'bg-emerald-100/90 text-emerald-800 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  ORDER_BY:
    'bg-sky-100/90 text-sky-800 border-sky-300 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  WRITE:
    'bg-rose-100/90 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40',
  DDL:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-500/20 dark:text-slate-300 dark:border-slate-500/40',
};
