import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Database,
  Eye,
  FileCode2,
  Folder,
  FolderInput,
  FunctionSquare,
  GitBranch,
  GitFork,
  Globe,
  History,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { analyzeSqlCode } from '../api/client';
import { isDialectAllowed, PlanId } from '../config/plans';
import { TranslationKey, useI18n } from '../context/I18nContext';
import {
  normalizeFolderPath,
  QueryRole,
  RepoProject,
  SavedQuery,
} from '../context/RepositoryContext';
import { AnalyzeResponse, ObjectType } from '../types/analysis';
import { OBJECT_STYLES } from '../utils/objectStyles';
import {
  CrossScriptLink,
  InspectedSqlObject,
  mergeQuickWithAst,
  QuickSqlInspection,
} from '../utils/sqlQuickInspector';
import { SqlSyntaxPreview } from './SqlSyntaxPreview';

interface RepositorySmartPreviewProps {
  query: SavedQuery;
  project: RepoProject | null;
  projects: RepoProject[];
  dialectLabel: string;
  currentPlan: PlanId;
  quickInspection: QuickSqlInspection;
  crossLinks: CrossScriptLink[];
  getProjectFolders: (projectId: string) => string[];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onClose: () => void;
  onPrevScript?: () => void;
  onNextScript?: () => void;
  scriptPositionLabel?: string | null;
  onOpenInWorkspace: (query: SavedQuery) => void;
  onSelectScriptById: (scriptId: string) => void;
  onMoveQuery: (queryId: string, projectId: string | null, folderPath: string) => void;
  onDuplicate: (queryId: string) => void;
  onDelete: (queryId: string) => void;
  onRestoreSnapshot: (queryId: string, version: number) => void;
}

const ROLE_BADGE_STYLE: Record<QueryRole, string> = {
  ddl: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35',
  view: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35',
  procedure:
    'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/35',
  etl: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35',
  query:
    'bg-sherlock-100 text-sherlock-800 border-sherlock-200 dark:bg-sherlock-500/20 dark:text-slate-200 dark:border-sherlock-400/35',
};

// Session cache for silent AST enrichment (zero repeated API hits)
const astCache = new Map<string, AnalyzeResponse>();

function renderTypeMiniIcon(type: ObjectType) {
  switch (type) {
    case 'table':
      return <Database className="w-3 h-3 shrink-0" />;
    case 'view':
      return <Eye className="w-3 h-3 shrink-0" />;
    case 'stored_procedure':
      return <Cpu className="w-3 h-3 shrink-0" />;
    case 'function':
      return <FunctionSquare className="w-3 h-3 shrink-0" />;
    case 'cte':
      return <GitBranch className="w-3 h-3 shrink-0" />;
    case 'temp_table':
      return <Clock className="w-3 h-3 shrink-0" />;
    case 'linked_server':
      return <Globe className="w-3 h-3 shrink-0" />;
    default:
      return <FileCode2 className="w-3 h-3 shrink-0" />;
  }
}

export const RepositorySmartPreview: React.FC<RepositorySmartPreviewProps> = ({
  query,
  project,
  projects,
  dialectLabel,
  currentPlan,
  quickInspection,
  crossLinks,
  getProjectFolders,
  isExpanded,
  onToggleExpand,
  onClose,
  onPrevScript,
  onNextScript,
  scriptPositionLabel,
  onOpenInWorkspace,
  onSelectScriptById,
  onMoveQuery,
  onDuplicate,
  onDelete,
  onRestoreSnapshot,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<'objects' | 'dependencies' | 'versions'>('objects');
  const [highlightRange, setHighlightRange] = useState<{
    from: number;
    to: number;
    seq: number;
  } | null>(null);
  const [astAnalysis, setAstAnalysis] = useState<AnalyzeResponse | null>(null);
  const [isEnriching, setIsEnriching] = useState(false);

  // Move to folder popover state
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveProjectId, setMoveProjectId] = useState<string>(query.projectId || '');
  const [moveFolderPath, setMoveFolderPath] = useState<string>(query.folderPath || '');
  const moveRef = useRef<HTMLDivElement>(null);
  const mouseDownOnBackdropRef = useRef(false);

  // Reset per-script transient UI state when switching previewed script
  useEffect(() => {
    setHighlightRange(null);
    setMoveOpen(false);
    setMoveProjectId(query.projectId || '');
    setMoveFolderPath(query.folderPath || '');
    if (activeTab === 'versions' && query.snapshots.length === 0) {
      setActiveTab('objects');
    }
  }, [query.id, query.projectId, query.folderPath, query.snapshots.length, activeTab]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (moveRef.current && !moveRef.current.contains(e.target as Node)) {
        setMoveOpen(false);
      }
    };
    if (moveOpen) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [moveOpen]);

  // Silent background AST enrichment via /api/v1/analyze (respects plan dialect gate, cached, zero quota cost)
  useEffect(() => {
    const trimmed = query.sql.trim();
    if (!trimmed || !isDialectAllowed(currentPlan, query.dialect)) {
      setAstAnalysis(null);
      setIsEnriching(false);
      return;
    }

    const cacheKey = `${query.dialect}::${trimmed}`;
    const cached = astCache.get(cacheKey);
    if (cached) {
      setAstAnalysis(cached);
      setIsEnriching(false);
      return;
    }

    let cancelled = false;
    setAstAnalysis(null);
    setIsEnriching(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await analyzeSqlCode(query.sql, query.dialect, query.title);
        if (!cancelled) {
          astCache.set(cacheKey, res);
          setAstAnalysis(res);
        }
      } catch {
        // Fallback silently to instant static inspection
      } finally {
        if (!cancelled) setIsEnriching(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query.sql, query.dialect, query.title, currentPlan]);

  const inspection = useMemo(
    () => (astAnalysis ? mergeQuickWithAst(quickInspection, astAnalysis) : quickInspection),
    [quickInspection, astAnalysis]
  );

  const jumpToOffset = (startOffset: number, endOffset: number) => {
    if (endOffset <= startOffset) return;
    setHighlightRange((prev) => ({
      from: startOffset,
      to: endOffset,
      seq: (prev?.seq ?? 0) + 1,
    }));
  };

  const routines = useMemo(
    () => [...inspection.procedures, ...inspection.functions],
    [inspection.procedures, inspection.functions]
  );

  const otherObjects = useMemo(
    () => [...inspection.ctes, ...inspection.tempTables, ...inspection.remotes],
    [inspection.ctes, inspection.tempTables, inspection.remotes]
  );

  const totalObjects =
    inspection.tables.length +
    inspection.views.length +
    routines.length +
    otherObjects.length;

  const totalDependencies = inspection.dependencies.length + crossLinks.length;
  const upstreamLinks = crossLinks.filter((l) => l.direction === 'upstream');
  const downstreamLinks = crossLinks.filter((l) => l.direction === 'downstream');

  const availableMoveFolders = useMemo(
    () => (moveProjectId ? getProjectFolders(moveProjectId) : []),
    [moveProjectId, getProjectFolders]
  );

  const handleMoveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onMoveQuery(
      query.id,
      moveProjectId || null,
      moveProjectId ? normalizeFolderPath(moveFolderPath) : ''
    );
    setMoveOpen(false);
  };

  const renderObjectGroup = (
    title: string,
    items: InspectedSqlObject[],
    emptyHidden = true
  ) => {
    if (items.length === 0 && emptyHidden) return null;
    return (
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <span>{title}</span>
          <span className="font-mono text-[10px] px-1.5 rounded bg-sherlock-100 dark:bg-[#192835] text-sherlock-700 dark:text-slate-300">
            {items.length}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {items.map((obj) => {
            const style = OBJECT_STYLES[obj.objectType] || OBJECT_STYLES.table;
            return (
              <button
                key={obj.id}
                type="button"
                onClick={() => jumpToOffset(obj.startOffset, obj.endOffset)}
                title={`${obj.detail || obj.action} · L${obj.line}`}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-mono border transition-all hover:scale-[1.01] ${style.badgeClass}`}
              >
                {renderTypeMiniIcon(obj.objectType)}
                <span className="font-semibold max-w-[200px] truncate">{obj.name}</span>
                {obj.action === 'defines' && (
                  <span className="px-1 rounded text-[9px] font-sans font-bold uppercase bg-white/70 dark:bg-black/30">
                    DEF
                  </span>
                )}
                {obj.action === 'writes' && (
                  <span className="px-1 rounded text-[9px] font-sans font-bold uppercase bg-white/70 dark:bg-black/30">
                    OUT
                  </span>
                )}
                <span className="text-[9.5px] opacity-70">L{obj.line}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={query.title}
      className="sdb-modal-backdrop sm:p-5 lg:p-6 animate-panel-in"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (mouseDownOnBackdropRef.current && e.target === e.currentTarget) {
          onClose();
        }
        mouseDownOnBackdropRef.current = false;
      }}
    >
      <section
        onClick={(e) => e.stopPropagation()}
        className={`sdb-modal-panel flex flex-col transition-all duration-150 ${
          isExpanded
            ? 'max-w-[96vw] h-[92vh]'
            : 'max-w-5xl max-h-[88vh]'
        }`}
      >
        {/* GitHub-style Modal File Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-sherlock-200/80 dark:border-[#1E2E3D] bg-sherlock-50/90 dark:bg-[#0F1821] space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              {/* Path breadcrumb */}
              <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex-wrap">
                <Folder className="w-3 h-3 shrink-0 text-sherlock-500 dark:text-sky-400" />
                <span>{project ? project.name : t('repo.uncategorized')}</span>
                {query.folderPath &&
                  query.folderPath.split('/').map((seg, idx) => (
                    <React.Fragment key={`${seg}-${idx}`}>
                      <span className="opacity-50">/</span>
                      <span>{seg}</span>
                    </React.Fragment>
                  ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-mono font-bold text-sm sm:text-base text-sherlock-800 dark:text-white truncate">
                  {query.title}
                </h2>
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${ROLE_BADGE_STYLE[query.role]}`}>
                  {t(`repo.role.${query.role}` as TranslationKey)}
                </span>
                <span className="sdb-badge">{dialectLabel}</span>
                <span className="sdb-badge font-mono">v{query.version}</span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {onPrevScript && onNextScript && (
                <div className="inline-flex items-center gap-0.5 mr-1 rounded-lg border border-sherlock-200 dark:border-[#263B4D] bg-white dark:bg-[#162430] p-0.5">
                  <button
                    type="button"
                    onClick={onPrevScript}
                    title="Previous script (↑)"
                    className="p-1 rounded-md text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1F3142] transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  {scriptPositionLabel && (
                    <span className="px-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums select-none">
                      {scriptPositionLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onNextScript}
                    title="Next script (↓)"
                    className="p-1 rounded-md text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1F3142] transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onToggleExpand}
                title={isExpanded ? t('repo.previewSplit') : t('repo.previewExpand')}
                className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1A2B39] transition-colors"
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                title={`${t('nav.close')} (ESC)`}
                className="p-1.5 rounded-lg text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1A2B39] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

        {/* Action Bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onOpenInWorkspace(query)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-sm transition-colors"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{t('repo.openInTab')}</span>
            </button>

            {/* Move to Project / Folder Popover */}
            <div className="relative" ref={moveRef}>
              <button
                type="button"
                onClick={() => setMoveOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium bg-white dark:bg-[#162430] text-sherlock-700 dark:text-slate-200 border border-sherlock-200 dark:border-[#263B4D] hover:bg-sherlock-100 dark:hover:bg-[#1F3142] transition-colors"
              >
                <FolderInput className="w-3.5 h-3.5" />
                <span>{t('repo.moveScript')}</span>
              </button>

              {moveOpen && (
                <form
                  onSubmit={handleMoveSubmit}
                  className="absolute left-0 mt-1.5 w-72 rounded-xl border border-sherlock-200 dark:border-[#263B4D] bg-white dark:bg-[#0F1820] shadow-corp-lg p-3 space-y-2.5 z-40"
                >
                  <div className="text-[11px] font-bold text-sherlock-800 dark:text-white">
                    {t('repo.moveScriptTitle')}
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                      {t('save.projectLabel')}
                    </label>
                    <select
                      value={moveProjectId}
                      onChange={(e) => {
                        setMoveProjectId(e.target.value);
                        setMoveFolderPath('');
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] text-sherlock-800 dark:text-white focus:outline-none"
                    >
                      <option value="">{t('save.noProject')}</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {moveProjectId && (
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                        {t('repo.folderLabel')}
                      </label>
                      <input
                        type="text"
                        list="sherlock-move-folder-list"
                        value={moveFolderPath}
                        onChange={(e) => setMoveFolderPath(e.target.value)}
                        placeholder={t('repo.folderPathPlaceholder')}
                        className="w-full px-2.5 py-1.5 rounded-lg font-mono text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] text-sherlock-800 dark:text-white focus:outline-none"
                      />
                      <datalist id="sherlock-move-folder-list">
                        {availableMoveFolders.map((fp) => (
                          <option key={fp} value={fp} />
                        ))}
                      </datalist>
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setMoveOpen(false)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:bg-sherlock-100 dark:hover:bg-[#192836]"
                    >
                      {t('exp.cancel')}
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3]"
                    >
                      {t('repo.moveApply')}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <button
              type="button"
              onClick={() => onDuplicate(query.id)}
              title={t('repo.duplicate')}
              className="p-1.5 rounded-lg text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1A2B39] border border-transparent hover:border-sherlock-200 dark:hover:border-[#263B4D]"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(query.id)}
              title={t('repo.delete')}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-slate-400">
            {inspection.isAstEnriched ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 font-semibold">
                <Sparkles className="w-3 h-3" />
                <span>{t('repo.previewAstVerified')}</span>
              </span>
            ) : isEnriching ? (
              <span className="inline-flex items-center gap-1 text-sherlock-600 dark:text-sky-400">
                <Sparkles className="w-3 h-3 animate-spin" />
                <span>AST...</span>
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {new Date(query.updatedAt).toLocaleDateString()}
            </span>
          </div>
        </div>
      </div>

      {/* Scrollable Modal Body */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        {/* Smart SQL Intelligence Section */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-sherlock-200/80 dark:border-[#1E2E3D] bg-white dark:bg-[#0D161E] space-y-3">
        {/* Quick Metrics Pills */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35">
              <Database className="w-3 h-3" />
              {inspection.tables.length} {t('sum.kpi.tables')}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-semibold bg-sky-50 text-sky-800 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35">
              <Eye className="w-3 h-3" />
              {inspection.views.length} {t('sum.kpi.views')}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-semibold bg-purple-50 text-purple-800 border border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/35">
              <Cpu className="w-3 h-3" />
              {routines.length} {t('sum.kpi.routines')}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-semibold bg-sherlock-100 text-sherlock-800 border border-sherlock-200 dark:bg-[#192835] dark:text-sky-200 dark:border-[#283E52]">
              <GitFork className="w-3 h-3" />
              {totalDependencies} {t('sum.tab.dependencies')}
            </span>
          </div>

          {/* Inspector Sub-tabs */}
          <div className="inline-flex p-0.5 rounded-lg bg-sherlock-100/80 dark:bg-[#14222D] border border-sherlock-200/80 dark:border-[#223546] text-[11px]">
            <button
              type="button"
              onClick={() => setActiveTab('objects')}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                activeTab === 'objects'
                  ? 'bg-white dark:bg-[#1E3244] text-sherlock-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-white'
              }`}
            >
              {t('repo.previewObjectsTab')} ({totalObjects})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dependencies')}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                activeTab === 'dependencies'
                  ? 'bg-white dark:bg-[#1E3244] text-sherlock-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-white'
              }`}
            >
              {t('sum.tab.dependencies')} ({totalDependencies})
            </button>
            {query.snapshots.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('versions')}
                className={`px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 transition-colors ${
                  activeTab === 'versions'
                    ? 'bg-white dark:bg-[#1E3244] text-sherlock-800 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-white'
                }`}
              >
                <History className="w-3 h-3" />
                <span>{query.snapshots.length}</span>
              </button>
            )}
          </div>
        </div>

        {/* Inspector Tab Content */}
        <div className="max-h-48 overflow-y-auto pr-1 space-y-2.5">
          {activeTab === 'objects' && (
            <>
              {totalObjects === 0 ? (
                <p className="text-xs text-slate-400 py-1">{t('repo.previewNoObjects')}</p>
              ) : (
                <div className="space-y-2.5">
                  {renderObjectGroup(t('obj.plural.table'), inspection.tables)}
                  {renderObjectGroup(t('obj.plural.view'), inspection.views)}
                  {renderObjectGroup(t('sum.tab.routines'), routines)}
                  {renderObjectGroup(t('repo.previewOtherObjects'), otherObjects)}
                  <p className="text-[10.5px] text-slate-400">{t('repo.previewClickToJump')}</p>
                </div>
              )}
            </>
          )}

          {activeTab === 'dependencies' && (
            <div className="space-y-3">
              {/* Cross-script Project Links */}
              {crossLinks.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sherlock-600 dark:text-sky-400">
                    {t('repo.previewCrossScript')}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-1.5">
                    {upstreamLinks.map((lnk) => (
                      <button
                        key={`up-${lnk.scriptId}-${lnk.objectName}`}
                        type="button"
                        onClick={() => onSelectScriptById(lnk.scriptId)}
                        className="px-2.5 py-1.5 rounded-lg text-left border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 transition-colors"
                      >
                        <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                          <ArrowDownLeft className="w-3 h-3" />
                          <span>{t('repo.previewDefinedIn')}</span>
                        </div>
                        <div className="font-mono text-[11px] font-semibold text-sherlock-800 dark:text-white truncate">
                          {lnk.folderPath ? `${lnk.folderPath}/${lnk.scriptTitle}` : lnk.scriptTitle}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {lnk.objectName}
                        </div>
                      </button>
                    ))}
                    {downstreamLinks.map((lnk) => (
                      <button
                        key={`down-${lnk.scriptId}-${lnk.objectName}`}
                        type="button"
                        onClick={() => onSelectScriptById(lnk.scriptId)}
                        className="px-2.5 py-1.5 rounded-lg text-left border border-sky-200/80 dark:border-sky-500/30 bg-sky-50/50 dark:bg-sky-950/30 hover:bg-sky-100/70 dark:hover:bg-sky-950/60 transition-colors"
                      >
                        <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">
                          <ArrowUpRight className="w-3 h-3" />
                          <span>{t('repo.previewUsedBy')}</span>
                        </div>
                        <div className="font-mono text-[11px] font-semibold text-sherlock-800 dark:text-white truncate">
                          {lnk.folderPath ? `${lnk.folderPath}/${lnk.scriptTitle}` : lnk.scriptTitle}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {lnk.objectName}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Intra-script object dependencies */}
              {inspection.dependencies.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t('repo.previewIntraDeps')}
                  </div>
                  <div className="space-y-1">
                    {inspection.dependencies.map((dep) => (
                      <button
                        key={dep.id}
                        type="button"
                        onClick={() => jumpToOffset(dep.startOffset, dep.endOffset)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-sherlock-200/80 dark:border-[#1E3040] bg-sherlock-50/60 dark:bg-[#111D27] hover:border-sherlock-400 dark:hover:border-sky-500/50 flex items-center justify-between gap-2 text-[11px] font-mono transition-colors text-left"
                      >
                        <span className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <span className="font-semibold text-sherlock-800 dark:text-slate-100 truncate">
                            {dep.fromName}
                          </span>
                          <ArrowRight className="w-3 h-3 text-sherlock-500 dark:text-sky-400 shrink-0" />
                          <span className="font-semibold text-sherlock-800 dark:text-slate-100 truncate">
                            {dep.toName}
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-sans font-bold uppercase bg-white dark:bg-[#192A38] border border-sherlock-200 dark:border-[#263B4D] text-sherlock-700 dark:text-sky-300">
                            {dep.relationship}
                          </span>
                          <span className="text-[10px] text-slate-400">L{dep.line}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                crossLinks.length === 0 && (
                  <p className="text-xs text-slate-400 py-1">{t('repo.previewNoDeps')}</p>
                )
              )}
            </div>
          )}

          {activeTab === 'versions' && (
            <div className="space-y-1.5">
              {query.snapshots.map((snap) => (
                <div
                  key={snap.version}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sherlock-50 dark:bg-[#111D27] border border-sherlock-200/70 dark:border-[#1E3040] text-[11px]"
                >
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    v{snap.version} · {new Date(snap.savedAt).toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRestoreSnapshot(query.id, snap.version)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-[#172531] border border-sherlock-200 dark:border-[#2A3F52] text-[10.5px] font-semibold text-sherlock-800 dark:text-sky-200 hover:bg-sherlock-100"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t('repo.restoreVersion')}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

        {/* Syntax-Highlighted SQL CodeMirror Viewer */}
        <div className="flex-1 min-h-[280px] p-3.5 sm:p-4 bg-sherlock-50/40 dark:bg-[#091016]">
          <SqlSyntaxPreview
            code={query.sql}
            dialect={query.dialect}
            highlightRange={highlightRange}
            maxHeightClass={isExpanded ? 'h-[56vh]' : 'h-[44vh]'}
          />
        </div>
      </div>
      </section>
    </div>
  );
};
