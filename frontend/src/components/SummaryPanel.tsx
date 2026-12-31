import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Code2,
  Crosshair,
  Database,
  FolderTree,
  GitCompare,
  Layers,
  PanelRightClose,
  Search,
  X,
} from 'lucide-react';
import {
  AliasRecord,
  AnalyzeResponse,
  ColumnItem,
  DependencyRecord,
  DiagramNodeData,
  HoverInspectorInfo,
  SourceLocation,
} from '../types/analysis';
import { OBJECT_STYLES, ROLE_BADGE_COLORS } from '../utils/objectStyles';
import { TranslationKey, useI18n } from '../context/I18nContext';

interface SummaryPanelProps {
  analysis: AnalyzeResponse | null;
  selectedNodeId: string | null;
  onFocusNode: (nodeId: string, loc: SourceLocation) => void;
  onJumpToCode: (loc: SourceLocation, nodeId?: string) => void;
  onHoverInfo: (info: HoverInspectorInfo | null) => void;
  onCollapse?: () => void;
}

type SummaryTab =
  | 'all'
  | 'tables_views'
  | 'temps'
  | 'remotes'
  | 'ctes_subq'
  | 'routines'
  | 'columns'
  | 'aliases'
  | 'schemas_dbs'
  | 'dependencies';

const TABS: { id: SummaryTab; labelKey: TranslationKey }[] = [
  { id: 'all', labelKey: 'sum.tab.all' },
  { id: 'tables_views', labelKey: 'sum.tab.tables_views' },
  { id: 'temps', labelKey: 'sum.tab.temps' },
  { id: 'remotes', labelKey: 'sum.tab.remotes' },
  { id: 'ctes_subq', labelKey: 'sum.tab.ctes_subq' },
  { id: 'routines', labelKey: 'sum.tab.routines' },
  { id: 'columns', labelKey: 'sum.tab.columns' },
  { id: 'aliases', labelKey: 'sum.tab.aliases' },
  { id: 'schemas_dbs', labelKey: 'sum.tab.schemas_dbs' },
  { id: 'dependencies', labelKey: 'sum.tab.dependencies' },
];

export const SummaryPanel: React.FC<SummaryPanelProps> = ({
  analysis,
  selectedNodeId,
  onFocusNode,
  onJumpToCode,
  onHoverInfo,
  onCollapse,
}) => {
  const [activeTab, setActiveTab] = useState<SummaryTab>('all');
  const [query, setQuery] = useState('');
  const { t } = useI18n();

  const q = query.trim().toLowerCase();

  const matchesText = (...fields: (string | null | undefined)[]) => {
    if (!q) return true;
    return fields.some((f) => f && f.toLowerCase().includes(q));
  };

  const nodeDepsMap = useMemo(() => {
    const map = new Map<string, { upstream: DependencyRecord[]; downstream: DependencyRecord[] }>();
    if (!analysis) return map;
    for (const d of analysis.summary.dependencies) {
      if (!map.has(d.from_id)) map.set(d.from_id, { upstream: [], downstream: [] });
      if (!map.has(d.to_id)) map.set(d.to_id, { upstream: [], downstream: [] });
      map.get(d.from_id)!.upstream.push(d);
      map.get(d.to_id)!.downstream.push(d);
    }
    return map;
  }, [analysis]);

  if (!analysis) {
    return (
      <aside className="h-full bg-white dark:bg-sherlock-950 border-l border-sherlock-200 dark:border-[#1E2E3D] flex flex-col transition-colors duration-200">
        <div className="h-9 shrink-0 px-3 border-b border-sherlock-200/90 dark:border-[#1E2E3D] bg-sherlock-50/90 dark:bg-sherlock-900/80 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-semibold text-sherlock-800 dark:text-slate-200">
            <Layers className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400" />
            <span>{t('sum.title')}</span>
          </div>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white hover:bg-sherlock-100 text-sherlock-700 hover:text-sherlock-800 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#203342] dark:text-slate-300 dark:hover:text-white dark:border-[#2A3F52] transition-colors"
              title={t('sum.collapse')}
            >
              <span className="text-[10px]">{t('sum.collapse')}</span>
              <PanelRightClose className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400" />
            </button>
          )}
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 dark:text-slate-500">
          <Layers className="w-8 h-8 text-sherlock-300 dark:text-slate-700 mb-2" />
          <p className="text-xs">{t('sum.empty')}</p>
        </div>
      </aside>
    );
  }

  const { summary } = analysis;

  const kpiCards = [
    {
      label: t('sum.kpi.tables'),
      value: summary.counts.tables ?? 0,
      tab: 'tables_views' as SummaryTab,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      label: t('sum.kpi.views'),
      value: summary.counts.views ?? 0,
      tab: 'tables_views' as SummaryTab,
      color: 'text-sky-700 dark:text-sky-400',
    },
    {
      label: t('sum.kpi.temps'),
      value: summary.counts.temp_tables ?? 0,
      tab: 'temps' as SummaryTab,
      color: 'text-amber-700 dark:text-amber-400',
    },
    {
      label: t('sum.kpi.remotes'),
      value: summary.counts.linked_servers ?? 0,
      tab: 'remotes' as SummaryTab,
      color: 'text-rose-700 dark:text-rose-400',
    },
    {
      label: t('sum.kpi.ctes'),
      value: summary.counts.ctes ?? 0,
      tab: 'ctes_subq' as SummaryTab,
      color: 'text-sherlock-700 dark:text-sherlock-300',
    },
    {
      label: t('sum.kpi.subqueries'),
      value: summary.counts.subqueries ?? 0,
      tab: 'ctes_subq' as SummaryTab,
      color: 'text-indigo-700 dark:text-indigo-400',
    },
    {
      label: t('sum.kpi.routines'),
      value: (summary.counts.stored_procedures ?? 0) + (summary.counts.functions ?? 0),
      tab: 'routines' as SummaryTab,
      color: 'text-purple-700 dark:text-purple-400',
    },
    {
      label: t('sum.kpi.columns'),
      value: summary.counts.columns ?? 0,
      tab: 'columns' as SummaryTab,
      color: 'text-teal-700 dark:text-teal-400',
    },
  ];

  const filteredObjectNodes: DiagramNodeData[] = analysis.nodes.filter((n) => {
    if (n.object_type === 'result_set' && activeTab !== 'all') return false;
    if (activeTab === 'tables_views' && !['table', 'view'].includes(n.object_type)) return false;
    if (activeTab === 'temps' && n.object_type !== 'temp_table') return false;
    if (activeTab === 'remotes' && n.object_type !== 'linked_server' && !n.server) return false;
    if (activeTab === 'ctes_subq' && !['cte', 'subquery'].includes(n.object_type)) return false;
    if (activeTab === 'routines' && !['stored_procedure', 'function'].includes(n.object_type))
      return false;

    return matchesText(
      n.name,
      n.full_name,
      n.origin,
      n.server,
      n.database,
      n.schema_name,
      n.subtype,
      n.aliases.join(' '),
      n.location.sql_snippet
    );
  });

  const filteredColumns: ColumnItem[] = summary.columns.filter((c) =>
    matchesText(c.name, c.alias, c.owner_name, c.source_table, c.expression, c.roles.join(' '))
  );

  const filteredAliases: AliasRecord[] = summary.aliases.filter((a) =>
    matchesText(a.alias, a.target_name, a.target_type, a.scope)
  );

  const filteredDependencies: DependencyRecord[] = summary.dependencies.filter((d) =>
    matchesText(d.from_name, d.to_name, d.relationship, d.detail)
  );

  const renderNodeCard = (n: DiagramNodeData) => {
    const st = OBJECT_STYLES[n.object_type] || OBJECT_STYLES.table;
    const objLabel = t(`obj.${n.object_type}` as TranslationKey) || st.label;
    const Icon = st.icon;
    const deps = nodeDepsMap.get(n.id);
    const isSelected = selectedNodeId === n.id;

    return (
      <div
        key={n.id}
        onMouseEnter={(e) =>
          onHoverInfo({
            kind: 'node',
            objectTypeLabel: objLabel,
            subtypeLabel: n.subtype || n.operation,
            name: n.name,
            fullName: n.object_type === 'subquery' ? n.name : n.full_name,
            alias: n.aliases.join(', ') || n.alias,
            origin: n.origin,
            location: n.location,
            x: e.clientX,
            y: e.clientY,
          })
        }
        onMouseLeave={() => onHoverInfo(null)}
        onClick={() => onFocusNode(n.id, n.location)}
        className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
          isSelected
            ? 'bg-sherlock-100/75 border-sherlock-600 shadow-corp dark:bg-[#172B3B] dark:border-sherlock-400/70'
            : 'bg-sherlock-50/60 hover:bg-sherlock-50 border-sherlock-200/90 hover:border-sherlock-300 dark:bg-sherlock-900/80 dark:hover:bg-[#162430] dark:border-[#213343] dark:hover:border-[#2D465B]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold border ${st.badgeClass}`}
              >
                <Icon className="w-2.5 h-2.5" />
                {t(`obj.${n.object_type}` as TranslationKey) || st.label}
              </span>
              {n.aliases.length > 0 && (
                <span className="font-mono text-[10px] font-semibold px-1.5 py-0.2 rounded bg-white text-sherlock-700 border border-sherlock-200 dark:bg-sherlock-500/20 dark:text-sherlock-300 dark:border-sherlock-400/35">
                  AS {n.aliases.join(', ')}
                </span>
              )}
            </div>
            <p className="mt-1 font-mono font-semibold text-xs text-sherlock-800 dark:text-white break-all">
              {n.object_type === 'subquery' ? n.name : n.full_name}
            </p>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">{n.origin}</p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusNode(n.id, n.location);
              }}
              className="p-1 rounded bg-white hover:bg-sherlock-100 text-sherlock-700 border border-sherlock-200 dark:bg-[#192937] dark:hover:bg-sherlock-500/25 dark:text-slate-300 dark:hover:text-sky-200 dark:border-[#2B4052]"
              title="Enfocar en el diagrama y saltar al código SQL"
            >
              <Crosshair className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToCode(n.location, n.id);
              }}
              className="px-1.5 py-0.5 rounded bg-white hover:bg-amber-50 text-[10px] font-mono font-semibold text-amber-700 border border-sherlock-200 dark:bg-[#192937] dark:hover:bg-[#223648] dark:text-amber-300 dark:border-[#2B4052]"
              title="Ir a la línea exacta en el editor SQL"
            >
              L{n.location.start_line}
            </button>
          </div>
        </div>

        {(n.columns.length > 0 ||
          (deps && (deps.upstream.length > 0 || deps.downstream.length > 0))) && (
          <div className="mt-2 pt-1.5 border-t border-sherlock-200/70 dark:border-[#1E3040] flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
            <span>{n.columns.length} col(s)</span>
            {deps && (
              <span className="font-mono">
                {deps.upstream.length} dep. · {t('sum.usedBy')} {deps.downstream.length}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="h-full flex flex-col bg-white dark:bg-sherlock-950 border-l border-sherlock-200 dark:border-[#1E2E3D] select-none transition-colors duration-200">
      {/* Panel Header */}
      <div className="h-9 shrink-0 px-3 border-b border-sherlock-200/90 dark:border-[#1E2E3D] bg-sherlock-50/90 dark:bg-sherlock-900/80 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 font-semibold text-sherlock-800 dark:text-slate-200 min-w-0">
          <Layers className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400 shrink-0" />
          <span className="truncate">{t('sum.title')}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
            {summary.counts.dependencies ?? 0} {t('sum.links')}
          </span>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white hover:bg-sherlock-100 text-sherlock-700 hover:text-sherlock-800 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#203342] dark:text-slate-300 dark:hover:text-white dark:border-[#2A3F52] transition-colors"
              title={t('sum.collapse')}
            >
              <span className="hidden md:inline text-[10px]">{t('sum.collapse')}</span>
              <PanelRightClose className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400" />
            </button>
          )}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="p-2.5 grid grid-cols-4 gap-1.5 border-b border-sherlock-200/80 dark:border-[#1E2E3D] bg-sherlock-50/50 dark:bg-sherlock-900/40 shrink-0">
        {kpiCards.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => setActiveTab(kpi.tab)}
            className="rounded-lg bg-white hover:bg-sherlock-50 border border-sherlock-200/90 shadow-sm dark:shadow-none dark:bg-sherlock-900/90 dark:hover:bg-[#182836] dark:border-[#223546] px-2 py-1.5 text-left transition-colors"
          >
            <div className={`text-sm font-bold font-mono leading-none ${kpi.color}`}>
              {kpi.value}
            </div>
            <div className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400 mt-1 truncate">
              {kpi.label}
            </div>
          </button>
        ))}
      </div>

      {/* Search Box */}
      <div className="px-2.5 pt-2 pb-1.5 shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('sum.search')}
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-sherlock-50 dark:bg-sherlock-900 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-xs text-sherlock-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 text-slate-400 hover:text-sherlock-800 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="px-2.5 pb-2 flex items-center gap-1 overflow-x-auto shrink-0 border-b border-sherlock-200/80 dark:border-[#1E2E3D] scrollbar-thin">
        {TABS.map((tItem) => (
          <button
            key={tItem.id}
            type="button"
            onClick={() => setActiveTab(tItem.id)}
            className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold whitespace-nowrap border transition-colors ${
              activeTab === tItem.id
                ? 'bg-sherlock-800 text-white border-sherlock-800 dark:bg-sherlock-500/25 dark:text-sky-200 dark:border-sherlock-400/45'
                : 'bg-sherlock-50 text-slate-600 hover:text-sherlock-800 hover:bg-sherlock-100 border-sherlock-200 dark:bg-sherlock-900 dark:text-slate-400 dark:hover:text-slate-200 dark:border-[#223545]'
            }`}
          >
            {t(tItem.labelKey)}
          </button>
        ))}
      </div>

      {/* Scrollable Results List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        {['all', 'tables_views', 'temps', 'remotes', 'ctes_subq', 'routines'].includes(
          activeTab
        ) && (
          <>
            {filteredObjectNodes.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">
                {t('sum.noObjects')}
              </p>
            ) : (
              filteredObjectNodes.map(renderNodeCard)
            )}
          </>
        )}

        {/* Columns Tab */}
        {activeTab === 'columns' && (
          <>
            {filteredColumns.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">
                {t('sum.noColumns')}
              </p>
            ) : (
              filteredColumns.map((col) => (
                <div
                  key={col.id}
                  onClick={() => {
                    if (col.owner_id && col.location) {
                      onFocusNode(col.owner_id, col.location);
                    } else if (col.location) {
                      onJumpToCode(col.location);
                    }
                  }}
                  className="p-2 rounded-lg bg-sherlock-50/60 hover:bg-sherlock-50 border border-sherlock-200/90 hover:border-sherlock-300 dark:bg-sherlock-900/80 dark:hover:bg-[#162430] dark:border-[#213343] dark:hover:border-[#2D465B] cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-xs text-sherlock-800 dark:text-sky-200 break-all">
                      {col.name}
                      {col.alias && col.alias !== col.name ? ` AS ${col.alias}` : ''}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {col.roles.map((r) => (
                        <span
                          key={r}
                          className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold border ${
                            ROLE_BADGE_COLORS[r] ||
                            'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
                    <span className="truncate font-mono">
                      {t('sum.objectLabel')} {col.owner_name}
                    </span>
                    {col.location && (
                      <span className="font-mono font-semibold text-amber-700 dark:text-amber-300 shrink-0 ml-2">
                        L{col.location.start_line}
                      </span>
                    )}
                  </div>
                  {col.source_table && (
                    <div className="mt-0.5 text-[10px] text-emerald-700 dark:text-emerald-300/90 font-mono truncate">
                      {t('sum.lineageFrom')} {col.source_table}.{col.source_column || col.name}
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}

        {/* Aliases Tab */}
        {activeTab === 'aliases' && (
          <>
            {filteredAliases.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">
                {t('sum.noAliases')}
              </p>
            ) : (
              filteredAliases.map((al, idx) => (
                <div
                  key={`${al.alias}-${al.target_id}-${idx}`}
                  onClick={() => onFocusNode(al.target_id, al.location)}
                  className="p-2 rounded-lg bg-sherlock-50/60 hover:bg-sherlock-50 border border-sherlock-200/90 hover:border-sherlock-300 dark:bg-sherlock-900/80 dark:hover:bg-[#162430] dark:border-[#213343] dark:hover:border-[#2D465B] cursor-pointer flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-xs text-sherlock-700 bg-sherlock-100 border border-sherlock-200 dark:text-sky-200 dark:bg-sherlock-500/20 dark:border-sherlock-400/35 px-1.5 py-0.2 rounded">
                        {al.alias}
                      </span>
                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="font-mono text-xs font-medium text-sherlock-800 dark:text-white truncate">
                        {al.target_name}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 uppercase">
                      {t('sum.typeLabel')} {al.target_type}{' '}
                      {al.scope ? `· ${t('sum.scopeLabel')} ${al.scope}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-amber-700 bg-white dark:text-amber-300 dark:bg-[#192937] px-1.5 py-0.5 rounded border border-sherlock-200 dark:border-[#2B4052] shrink-0">
                    L{al.location.start_line}
                  </span>
                </div>
              ))
            )}
          </>
        )}

        {/* Databases & Schemas Hierarchy Tab */}
        {activeTab === 'schemas_dbs' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-lg bg-sherlock-50/70 dark:bg-sherlock-900/80 border border-sherlock-200 dark:border-[#223545]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-2">
                <Database className="w-3.5 h-3.5" />
                <span>
                  {t('sum.dbsTitle')} ({summary.databases.length})
                </span>
              </div>
              {summary.databases.length === 0 ? (
                <p className="text-[11px] text-slate-500">{t('sum.dbsEmpty')}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {summary.databases.map((db) => (
                    <button
                      key={db}
                      type="button"
                      onClick={() => {
                        setQuery(db);
                        setActiveTab('all');
                      }}
                      className="px-2 py-1 rounded bg-emerald-100/80 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-200 dark:border-emerald-500/30 font-mono text-[11px]"
                    >
                      {db}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-2.5 rounded-lg bg-sherlock-50/70 dark:bg-sherlock-900/80 border border-sherlock-200 dark:border-[#223545]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sherlock-700 dark:text-sky-300 mb-2">
                <FolderTree className="w-3.5 h-3.5" />
                <span>
                  {t('sum.schemasTitle')} ({summary.schemas.length})
                </span>
              </div>
              {summary.schemas.length === 0 ? (
                <p className="text-[11px] text-slate-500">{t('sum.schemasEmpty')}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {summary.schemas.map((sch) => (
                    <button
                      key={sch}
                      type="button"
                      onClick={() => {
                        setQuery(sch);
                        setActiveTab('all');
                      }}
                      className="px-2 py-1 rounded bg-sherlock-100 hover:bg-sherlock-200/70 text-sherlock-800 border border-sherlock-300 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 dark:text-sky-200 dark:border-sky-500/30 font-mono text-[11px]"
                    >
                      {sch}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {summary.linked_servers.length > 0 && (
              <div className="p-2.5 rounded-lg bg-rose-50/50 dark:bg-sherlock-900/80 border border-rose-300 dark:border-rose-500/30">
                <div className="text-xs font-semibold text-rose-800 dark:text-rose-300 mb-2">
                  {t('sum.remotesTitle')} ({summary.linked_servers.length})
                </div>
                <div className="space-y-1.5">{summary.linked_servers.map(renderNodeCard)}</div>
              </div>
            )}
          </div>
        )}

        {/* Object-to-Object Dependencies Tab */}
        {activeTab === 'dependencies' && (
          <>
            {filteredDependencies.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">
                {t('sum.noDeps')}
              </p>
            ) : (
              filteredDependencies.map((dep) => (
                <div
                  key={dep.id}
                  onMouseEnter={(e) =>
                    onHoverInfo({
                      kind: 'edge',
                      objectTypeLabel: t('hover.objDep'),
                      subtypeLabel: dep.relationship,
                      name: `${dep.from_name} → ${dep.to_name}`,
                      origin: `${
                        t(`obj.${dep.from_type}` as TranslationKey) || dep.from_type
                      } → ${t(`obj.${dep.to_type}` as TranslationKey) || dep.to_type}`,
                      extraDetail: dep.detail,
                      location: dep.location,
                      x: e.clientX,
                      y: e.clientY,
                    })
                  }
                  onMouseLeave={() => onHoverInfo(null)}
                  onClick={() => onFocusNode(dep.from_id, dep.location)}
                  className="p-2.5 rounded-lg bg-sherlock-50/60 hover:bg-sherlock-50 border border-sherlock-200/90 hover:border-sherlock-300 dark:bg-sherlock-900/80 dark:hover:bg-[#162430] dark:border-[#213343] dark:hover:border-[#2D465B] cursor-pointer space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold bg-sherlock-100 text-sherlock-800 border border-sherlock-200 dark:bg-sherlock-500/20 dark:text-sherlock-300 dark:border-sherlock-400/35">
                      <GitCompare className="w-3 h-3" />
                      {dep.relationship}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpToCode(dep.location, dep.from_id);
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200"
                    >
                      <Code2 className="w-3 h-3" /> L{dep.location.start_line}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs font-mono flex-wrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusNode(dep.from_id, dep.location);
                      }}
                      className="text-sherlock-700 dark:text-sky-300 hover:underline font-semibold break-all text-left"
                    >
                      {dep.from_name}
                    </button>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusNode(dep.to_id, dep.location);
                      }}
                      className="text-emerald-700 dark:text-emerald-300 hover:underline font-semibold break-all text-left"
                    >
                      {dep.to_name}
                    </button>
                  </div>

                  {dep.detail && (
                    <p className="text-[10.5px] font-mono text-slate-600 dark:text-slate-400 bg-white dark:bg-sherlock-950/80 px-2 py-1 rounded border border-sherlock-200/80 dark:border-[#1E2E3D] break-words">
                      {dep.detail}
                    </p>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </div>
    </aside>
  );
};
