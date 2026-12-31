import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Clock,
  Copy,
  CornerLeftUp,
  Cpu,
  Database,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  Folder,
  FolderGit2,
  FolderPlus,
  GitFork,
  History,
  LayoutGrid,
  Layers,
  Lock,
  Network,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { TranslationKey, useI18n } from '../context/I18nContext';
import {
  normalizeFolderPath,
  QueryRole,
  SavedQuery,
  useRepository,
} from '../context/RepositoryContext';
import { DialectInfo } from '../types/analysis';
import {
  computeProjectCrossLinks,
  inspectSqlQuick,
  QuickSqlInspection,
  tokenizeSqlLine,
} from '../utils/sqlQuickInspector';
import { exportRepositoryAsZip } from '../utils/zipExporter';
import { RepositorySmartPreview } from './RepositorySmartPreview';
import { RepoScope, RepositoryTreeExplorer } from './RepositoryTreeExplorer';

interface RepositoryViewProps {
  dialects: DialectInfo[];
  onOpenQueryInWorkspace: (query: SavedQuery) => void;
  onAnalyzeFullProject: (projectId: string) => void;
  onNewScriptInWorkspace: (projectId?: string | null) => void;
  onOpenLogin: () => void;
  onOpenPricing: () => void;
}

type ViewMode = 'table' | 'cards';
type SortField = 'title' | 'role' | 'dialect' | 'lines' | 'updatedAt';
type SortDir = 'asc' | 'desc';

const VIEW_MODE_KEY = 'sherlock-db-repo-view-mode-v1';

const ROLE_BADGE_STYLE: Record<QueryRole, string> = {
  ddl: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35',
  view: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35',
  procedure:
    'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/35',
  etl: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35',
  query:
    'bg-sherlock-100 text-sherlock-800 border-sherlock-200 dark:bg-sherlock-500/20 dark:text-slate-200 dark:border-sherlock-400/35',
};

const ROLE_ICON_COLOR: Record<QueryRole, string> = {
  ddl: 'text-emerald-600 dark:text-emerald-400',
  view: 'text-sky-600 dark:text-sky-400',
  procedure: 'text-purple-600 dark:text-purple-400',
  etl: 'text-amber-600 dark:text-amber-400',
  query: 'text-sherlock-500 dark:text-slate-400',
};

const TOKEN_CLASSES: Record<string, string> = {
  keyword: 'text-sky-300 font-semibold',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  identifier: 'text-slate-100',
  plain: 'text-slate-300',
};

const HighlightedMiniSql: React.FC<{ sql: string; maxLines?: number }> = ({
  sql,
  maxLines = 5,
}) => {
  const lines = sql.trim().split(/\r?\n/).slice(0, maxLines);
  return (
    <pre className="p-2.5 rounded-xl bg-sherlock-950 border border-sherlock-800 dark:border-[#1E3040] text-[11px] font-mono overflow-x-auto leading-relaxed max-h-[116px]">
      <code>
        {lines.map((line, lineIdx) => (
          <div key={lineIdx} className="whitespace-pre">
            <span className="inline-block w-5 mr-2 text-right select-none text-slate-600 text-[10px]">
              {lineIdx + 1}
            </span>
            {tokenizeSqlLine(line).map((tok, tokIdx) => (
              <span key={tokIdx} className={TOKEN_CLASSES[tok.type] || 'text-slate-200'}>
                {tok.text}
              </span>
            ))}
          </div>
        ))}
      </code>
    </pre>
  );
};

export const RepositoryView: React.FC<RepositoryViewProps> = ({
  dialects,
  onOpenQueryInWorkspace,
  onAnalyzeFullProject,
  onNewScriptInWorkspace,
  onOpenLogin,
  onOpenPricing,
}) => {
  const { user, currentPlan, entitlements } = useAuth();
  const {
    projects,
    queries,
    createProject,
    deleteProject,
    createFolder,
    deleteFolder,
    moveQueryToFolder,
    getProjectFolders,
    duplicateQuery,
    restoreSnapshot,
    deleteQuery,
    loadSampleProject,
  } = useRepository();
  const { locale, t } = useI18n();
  const isEs = locale === 'es';

  const [scope, setScope] = useState<RepoScope>({ kind: 'all' });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      if (saved === 'table' || saved === 'cards') return saved;
    } catch {
      // ignore
    }
    return 'table';
  });
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(true);
  const [roleFilter, setRoleFilter] = useState<'all' | QueryRole>('all');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  // Smart Preview & Delete Confirmation modal state
  const [previewQueryId, setPreviewQueryId] = useState<string | null>(null);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState<boolean>(false);
  const [pendingDeleteProjectId, setPendingDeleteProjectId] = useState<string | null>(null);

  // Inline new folder input in breadcrumb bar
  const [showInlineFolderForm, setShowInlineFolderForm] = useState(false);
  const [inlineFolderName, setInlineFolderName] = useState('');

  const [expandedSnapshotsId, setExpandedSnapshotsId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'info' | 'warn';
    text: string;
    showUpgrade?: boolean;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  const dialectNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of dialects) m.set(d.id, d.name);
    return m;
  }, [dialects]);

  const projectMap = useMemo(() => {
    const m = new Map<string, (typeof projects)[number]>();
    for (const p of projects) m.set(p.id, p);
    return m;
  }, [projects]);

  const activeProject = useMemo(
    () => (scope.kind === 'project' && scope.projectId ? projectMap.get(scope.projectId) || null : null),
    [scope, projectMap]
  );

  const currentFolderPath = useMemo(
    () => (scope.kind === 'project' ? normalizeFolderPath(scope.folderPath) : ''),
    [scope]
  );

  // Precompute quick static SQL inspection for all scripts (fast <2ms per script, memoized)
  const inspectionsById = useMemo(() => {
    // First pass: collect known views per project for better classification
    const viewsByProject = new Map<string, Set<string>>();
    for (const q of queries) {
      if (!q.projectId) continue;
      const quick0 = inspectSqlQuick(q.sql);
      if (quick0.views.length > 0) {
        const set = viewsByProject.get(q.projectId) || new Set<string>();
        for (const v of quick0.views) {
          if (v.action === 'defines') set.add(v.normalizedName);
        }
        viewsByProject.set(q.projectId, set);
      }
    }

    const map = new Map<string, QuickSqlInspection>();
    for (const q of queries) {
      const knownViews = q.projectId ? viewsByProject.get(q.projectId) : undefined;
      map.set(q.id, inspectSqlQuick(q.sql, knownViews));
    }
    return map;
  }, [queries]);

  // Direct subfolders under current project/folder scope (for GitHub-style directory browsing)
  const directSubfolders = useMemo(() => {
    if (!activeProject) return [];
    const allFolders = getProjectFolders(activeProject.id);
    const projQueries = queries.filter((q) => q.projectId === activeProject.id);
    const prefix = currentFolderPath ? `${currentFolderPath}/` : '';

    const childNames = new Set<string>();
    for (const fp of allFolders) {
      if (prefix) {
        if (!fp.startsWith(prefix)) continue;
        const rest = fp.slice(prefix.length);
        const firstSeg = rest.split('/')[0];
        if (firstSeg) childNames.add(firstSeg);
      } else {
        const firstSeg = fp.split('/')[0];
        if (firstSeg) childNames.add(firstSeg);
      }
    }

    return Array.from(childNames)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => {
        const fullPath = prefix ? `${prefix}${name}` : name;
        const matching = projQueries.filter((q) => {
          const qPath = normalizeFolderPath(q.folderPath);
          return qPath === fullPath || qPath.startsWith(`${fullPath}/`);
        });
        const latestUpdated = matching.reduce<string>(
          (latest, q) => (q.updatedAt > latest ? q.updatedAt : latest),
          ''
        );
        return {
          name,
          fullPath,
          scriptCount: matching.length,
          latestUpdated,
        };
      });
  }, [activeProject, currentFolderPath, getProjectFolders, queries]);

  const filteredQueries = useMemo(() => {
    const qText = search.trim().toLowerCase();
    const isFiltering = Boolean(qText || roleFilter !== 'all');

    const matches = queries.filter((item) => {
      if (scope.kind === 'none' && item.projectId !== null) return false;
      if (scope.kind === 'project') {
        if (item.projectId !== scope.projectId) return false;
        const itemFolder = normalizeFolderPath(item.folderPath);
        if (currentFolderPath) {
          if (includeSubfolders || isFiltering) {
            if (itemFolder !== currentFolderPath && !itemFolder.startsWith(`${currentFolderPath}/`)) {
              return false;
            }
          } else if (itemFolder !== currentFolderPath) {
            return false;
          }
        } else if (!includeSubfolders && !isFiltering && itemFolder !== '') {
          return false;
        }
      }

      if (roleFilter !== 'all' && item.role !== roleFilter) return false;
      if (!qText) return true;

      const insp = inspectionsById.get(item.id);
      const projName = item.projectId ? projectMap.get(item.projectId)?.name || '' : '';
      const objectNamesMatch = insp
        ? [
            ...insp.tables,
            ...insp.views,
            ...insp.procedures,
            ...insp.functions,
            ...insp.ctes,
            ...insp.remotes,
          ].some((o) => o.normalizedName.includes(qText))
        : false;

      return (
        item.title.toLowerCase().includes(qText) ||
        (item.folderPath || '').toLowerCase().includes(qText) ||
        projName.toLowerCase().includes(qText) ||
        item.dialect.toLowerCase().includes(qText) ||
        item.sql.toLowerCase().includes(qText) ||
        item.tags.some((tg) => tg.toLowerCase().includes(qText)) ||
        objectNamesMatch
      );
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...matches].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return a.title.localeCompare(b.title) * mult;
        case 'role':
          return a.role.localeCompare(b.role) * mult;
        case 'dialect':
          return a.dialect.localeCompare(b.dialect) * mult;
        case 'lines': {
          const la = inspectionsById.get(a.id)?.lineCount ?? 0;
          const lb = inspectionsById.get(b.id)?.lineCount ?? 0;
          return (la - lb) * mult;
        }
        case 'updatedAt':
        default:
          return a.updatedAt.localeCompare(b.updatedAt) * mult;
      }
    });
  }, [
    queries,
    scope,
    currentFolderPath,
    includeSubfolders,
    roleFilter,
    search,
    inspectionsById,
    projectMap,
    sortField,
    sortDir,
  ]);

  const previewQuery = useMemo(
    () => (previewQueryId ? queries.find((q) => q.id === previewQueryId) || null : null),
    [previewQueryId, queries]
  );

  const previewProject = useMemo(
    () => (previewQuery?.projectId ? projectMap.get(previewQuery.projectId) || null : null),
    [previewQuery, projectMap]
  );

  const previewCrossLinks = useMemo(() => {
    if (!previewQuery || !previewQuery.projectId) return [];
    const siblings = queries.filter((q) => q.projectId === previewQuery.projectId);
    return computeProjectCrossLinks(previewQuery, siblings, inspectionsById);
  }, [previewQuery, queries, inspectionsById]);

  // Keyboard navigation while Smart Preview is open (Up/Down to flip scripts, Esc to close)
  useEffect(() => {
    if (!previewQueryId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditing) return;

      if (e.key === 'Escape') {
        setPreviewQueryId(null);
        setIsPreviewExpanded(false);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const idx = filteredQueries.findIndex((q) => q.id === previewQueryId);
        if (idx === -1 || filteredQueries.length <= 1) return;
        e.preventDefault();
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % filteredQueries.length
            : (idx - 1 + filteredQueries.length) % filteredQueries.length;
        setPreviewQueryId(filteredQueries[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewQueryId, filteredQueries]);

  // Guest Showcase & Conversion Screen
  if (!user) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto sdb-page">
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-14 lg:py-20 space-y-10">
          <div className="text-center space-y-4 max-w-xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--ink)]">
              {t('repo.guestTitle')}
            </h1>
            <p className="text-sm sm:text-[15px] sdb-muted leading-relaxed">
              {t('repo.guestSub')}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenLogin}
                className="sdb-btn sdb-btn-primary h-9 px-4"
              >
                <span>{t('nav.signIn')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-4 pt-4 border-t border-[var(--border)]">
            {[
              {
                icon: Folder,
                title: t('repo.guestFeat1Title'),
                desc: t('repo.guestFeat1Desc'),
              },
              {
                icon: Layers,
                title: t('repo.guestFeat2Title'),
                desc: t('repo.guestFeat2Desc'),
              },
              {
                icon: Network,
                title: t('repo.guestFeat3Title'),
                desc: t('repo.guestFeat3Desc'),
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="p-4 space-y-2">
                  <Icon className="w-4 h-4 text-[var(--accent)]" />
                  <h2 className="text-sm font-semibold text-[var(--ink)]">
                    {card.title}
                  </h2>
                  <p className="text-[13px] sdb-muted leading-relaxed">
                    {card.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const handleCreateProject = (name: string, dialect: string) => {
    const res = createProject({ name, defaultDialect: dialect });
    if (!res.ok) {
      if (res.reason === 'limit') {
        setFeedbackBanner({
          type: 'warn',
          text: isEs
            ? `Tu plan Free permite hasta ${entitlements.maxProjects} proyectos. Actualiza a Pro para proyectos ilimitados.`
            : `Your Free plan allows up to ${entitlements.maxProjects} projects. Upgrade to Pro for unlimited projects.`,
          showUpgrade: true,
        });
      } else if (res.reason === 'duplicate') {
        setFeedbackBanner({
          type: 'warn',
          text: isEs
            ? 'Ya existe un proyecto con ese nombre.'
            : 'A project with that name already exists.',
        });
      }
      return;
    }
    if (res.project) {
      setScope({ kind: 'project', projectId: res.project.id, folderPath: '' });
    }
    setFeedbackBanner(null);
  };

  const handleRequestDeleteProject = (projectId: string) => {
    setPendingDeleteProjectId(projectId);
  };

  const handleConfirmDeleteProject = () => {
    if (!pendingDeleteProjectId) return;
    const targetId = pendingDeleteProjectId;
    if (scope.kind === 'project' && scope.projectId === targetId) {
      setScope({ kind: 'all' });
    }
    if (previewQuery && previewQuery.projectId === targetId) {
      setPreviewQueryId(null);
      setIsPreviewExpanded(false);
    }
    deleteProject(targetId, true);
    setPendingDeleteProjectId(null);
  };

  const handleExportZip = (projectId?: string | null) => {
    const res = exportRepositoryAsZip({
      projects,
      queries,
      projectId,
      unassignedFolderName: isEs ? 'sin_asignar' : 'unassigned',
    });
    if (res.count === 0) {
      setFeedbackBanner({
        type: 'warn',
        text: isEs
          ? 'No hay scripts disponibles para exportar en .zip.'
          : 'There are no scripts available to export as .zip.',
      });
      return;
    }
    setFeedbackBanner({
      type: 'info',
      text: isEs
        ? `Exportado "${res.filename}" con ${res.count} script(s).`
        : `Exported "${res.filename}" with ${res.count} script(s).`,
    });
  };

  const handleCreateFolder = (projectId: string, folderPath: string) => {
    const res = createFolder(projectId, folderPath);
    if (!res.ok) {
      if (res.reason === 'duplicate') {
        setFeedbackBanner({
          type: 'warn',
          text: isEs
            ? 'Esa carpeta ya existe en el proyecto.'
            : 'That folder already exists in the project.',
        });
      }
      return;
    }
    if (res.normalizedPath) {
      setScope({ kind: 'project', projectId, folderPath: res.normalizedPath });
      setFeedbackBanner(null);
    }
  };

  const handleDeleteFolder = (projectId: string, folderPath: string) => {
    const norm = normalizeFolderPath(folderPath);
    const parentPath = norm.includes('/') ? norm.slice(0, norm.lastIndexOf('/')) : '';
    deleteFolder(projectId, norm);
    if (
      scope.kind === 'project' &&
      scope.projectId === projectId &&
      (currentFolderPath === norm || currentFolderPath.startsWith(`${norm}/`))
    ) {
      setScope({ kind: 'project', projectId, folderPath: parentPath });
    }
  };

  const handleInlineFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !inlineFolderName.trim()) return;
    const combined = currentFolderPath
      ? `${currentFolderPath}/${inlineFolderName.trim()}`
      : inlineFolderName.trim();
    handleCreateFolder(activeProject.id, combined);
    setInlineFolderName('');
    setShowInlineFolderForm(false);
  };

  const handleLoadSample = () => {
    const res = loadSampleProject();
    if (!res.ok) {
      setFeedbackBanner({
        type: 'warn',
        text: isEs
          ? 'No hay espacio suficiente en tu cuota Free (máx. 2 proyectos / 15 scripts). Libera espacio o actualiza a Pro.'
          : 'Not enough room in your Free quota (max 2 projects / 15 scripts). Free up space or upgrade to Pro.',
        showUpgrade: true,
      });
      return;
    }
    if (res.project) {
      setScope({ kind: 'project', projectId: res.project.id, folderPath: '' });
      setFeedbackBanner({
        type: 'info',
        text: isEs
          ? `Proyecto "${res.project.name}" cargado con 3 scripts organizados en carpetas (01_ddl, 02_views, 03_routines).`
          : `Project "${res.project.name}" loaded with 3 scripts organized in folders (01_ddl, 02_views, 03_routines).`,
      });
    }
  };

  const handleDuplicate = (queryId: string) => {
    const res = duplicateQuery(queryId);
    if (!res.ok && res.reason === 'limit') {
      setFeedbackBanner({
        type: 'warn',
        text: isEs
          ? 'Alcanzaste el límite de 15 scripts guardados en Free.'
          : 'Reached the 15 saved scripts limit on Free.',
        showUpgrade: true,
      });
    }
  };

  const handleDelete = (queryId: string) => {
    if (previewQueryId === queryId) {
      setPreviewQueryId(null);
      setIsPreviewExpanded(false);
    }
    deleteQuery(queryId);
  };

  const handleSelectPreview = (q: SavedQuery) => {
    setPreviewQueryId(q.id);
    if (q.projectId) {
      setScope({
        kind: 'project',
        projectId: q.projectId,
        folderPath: normalizeFolderPath(q.folderPath),
      });
    }
  };

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'title' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 opacity-40" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-sherlock-700 dark:text-sky-400" />
    ) : (
      <ArrowDown className="w-3 h-3 text-sherlock-700 dark:text-sky-400" />
    );
  };

  const previewIndex = useMemo(
    () => (previewQueryId ? filteredQueries.findIndex((q) => q.id === previewQueryId) : -1),
    [previewQueryId, filteredQueries]
  );

  const handleStepPreview = (delta: -1 | 1) => {
    if (previewIndex === -1 || filteredQueries.length <= 1) return;
    const nextIdx = (previewIndex + delta + filteredQueries.length) % filteredQueries.length;
    setPreviewQueryId(filteredQueries[nextIdx].id);
  };

  const showDirectoryRows =
    Boolean(activeProject) && !search.trim() && roleFilter === 'all';
  const parentFolderPath = currentFolderPath.includes('/')
    ? currentFolderPath.slice(0, currentFolderPath.lastIndexOf('/'))
    : '';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto sdb-page">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-5">
        {/* Clean flat header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div className="space-y-1">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h1 className="sdb-page-title">{t('repo.title')}</h1>
              <span className="text-xs sdb-muted tabular-nums">
                {entitlements.maxSavedQueries === null
                  ? `${queries.length} ${t('repo.scriptsCount')}`
                  : `${queries.length} / ${entitlements.maxSavedQueries} ${t('repo.scriptsCount')}`}
              </span>
            </div>
            <p className="text-sm sdb-muted">{t('repo.subtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExportZip(null)}
              disabled={queries.length === 0}
              className="sdb-btn sdb-btn-secondary h-9 px-3"
              title={t('repo.exportZipAll')}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('repo.exportZipAll')}</span>
            </button>

            <button
              type="button"
              onClick={handleLoadSample}
              className="sdb-btn sdb-btn-secondary h-9 px-3"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>{t('repo.loadSampleProject')}</span>
            </button>

            <button
              type="button"
              onClick={() => onNewScriptInWorkspace(activeProject?.id ?? null)}
              className="sdb-btn sdb-btn-primary h-9 px-3.5"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{t('repo.newScriptInWorkspace')}</span>
            </button>
          </div>
        </div>

        {feedbackBanner && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs border flex items-center justify-between gap-3 flex-wrap ${
              feedbackBanner.type === 'warn'
                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <span className="font-medium">{feedbackBanner.text}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFeedbackBanner(null)}
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main GitHub-style Grid: Left Tree Explorer + Right Explorer & Smart Preview */}
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Hierarchical Explorer (Project -> Folders -> Scripts) */}
          <div className="lg:col-span-3 lg:sticky lg:top-4">
            <RepositoryTreeExplorer
              projects={projects}
              queries={queries}
              dialects={dialects}
              maxProjects={entitlements.maxProjects}
              scope={scope}
              previewQueryId={previewQueryId}
              getProjectFolders={getProjectFolders}
              onSelectScope={(next) => {
                setScope(next);
                setIsPreviewExpanded(false);
              }}
              onPreviewQuery={handleSelectPreview}
              onOpenQueryInWorkspace={onOpenQueryInWorkspace}
              onCreateProject={handleCreateProject}
              onDeleteProject={handleRequestDeleteProject}
              onCreateFolder={handleCreateFolder}
              onDeleteFolder={handleDeleteFolder}
            />
          </div>

          {/* Right Column: Project Banner, Breadcrumbs, Toolbar, Table/Cards + Smart Preview */}
          <div className="lg:col-span-9 space-y-4 min-w-0">
            {/* Project Cross-Script Unified Lineage Banner */}
            {activeProject && (
              <div className="rounded-2xl border border-sherlock-300 dark:border-sky-500/35 bg-white dark:bg-[#101C26] p-4 shadow-corp flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <FolderGit2 className="w-4 h-4 text-sherlock-700 dark:text-sky-400 shrink-0" />
                    <h2 className="text-base font-bold text-sherlock-800 dark:text-white truncate">
                      {activeProject.name}
                    </h2>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-sherlock-100 text-sherlock-700 dark:bg-[#192835] dark:text-sky-200">
                      {dialectNameMap.get(activeProject.defaultDialect) ||
                        activeProject.defaultDialect.toUpperCase()}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {queries.filter((q) => q.projectId === activeProject.id).length}{' '}
                      {t('repo.scriptsCount')} · {getProjectFolders(activeProject.id).length}{' '}
                      {t('repo.foldersCount')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {activeProject.description || t('repo.analyzeProjectSub')}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleExportZip(activeProject.id)}
                    disabled={queries.filter((q) => q.projectId === activeProject.id).length === 0}
                    className="sdb-btn sdb-btn-secondary h-9 px-3"
                    title={t('repo.exportZipProject')}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t('repo.exportZipProject')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onAnalyzeFullProject(activeProject.id)}
                    disabled={queries.filter((q) => q.projectId === activeProject.id).length === 0}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp-md disabled:opacity-40 shrink-0 transition-all"
                  >
                    {entitlements.canAnalyzeProject ? (
                      <Network className="w-4 h-4" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    <span>{t('repo.analyzeProject')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* GitHub-Style Breadcrumb & Folder Controls Bar */}
            <div className="rounded-xl border border-sherlock-200 dark:border-[#223546] bg-white dark:bg-sherlock-900 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              {/* Breadcrumbs */}
              <nav aria-label="Repository breadcrumb" className="flex items-center gap-1 flex-wrap font-mono min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setScope({ kind: 'all' });
                    setIsPreviewExpanded(false);
                  }}
                  className={`px-1.5 py-0.5 rounded hover:bg-sherlock-100 dark:hover:bg-[#172531] font-semibold transition-colors ${
                    scope.kind === 'all'
                      ? 'text-sherlock-800 dark:text-white'
                      : 'text-sherlock-600 dark:text-sky-400'
                  }`}
                >
                  {t('nav.repository')}
                </button>

                {scope.kind === 'none' && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-semibold text-sherlock-800 dark:text-white">
                      {t('repo.uncategorized')}
                    </span>
                  </>
                )}

                {activeProject && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() => {
                        setScope({ kind: 'project', projectId: activeProject.id, folderPath: '' });
                        setIsPreviewExpanded(false);
                      }}
                      className={`px-1.5 py-0.5 rounded hover:bg-sherlock-100 dark:hover:bg-[#172531] font-semibold transition-colors ${
                        !currentFolderPath
                          ? 'text-sherlock-800 dark:text-white'
                          : 'text-sherlock-600 dark:text-sky-400'
                      }`}
                    >
                      {activeProject.name}
                    </button>

                    {currentFolderPath &&
                      currentFolderPath.split('/').map((seg, idx, arr) => {
                        const segPath = arr.slice(0, idx + 1).join('/');
                        const isLast = idx === arr.length - 1;
                        return (
                          <React.Fragment key={segPath}>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <button
                              type="button"
                              onClick={() => {
                                setScope({
                                  kind: 'project',
                                  projectId: activeProject.id,
                                  folderPath: segPath,
                                });
                                setIsPreviewExpanded(false);
                              }}
                              className={`px-1.5 py-0.5 rounded hover:bg-sherlock-100 dark:hover:bg-[#172531] transition-colors ${
                                isLast
                                  ? 'font-bold text-sherlock-800 dark:text-white'
                                  : 'font-semibold text-sherlock-600 dark:text-sky-400'
                              }`}
                            >
                              {seg}
                            </button>
                          </React.Fragment>
                        );
                      })}
                  </>
                )}
              </nav>

              {/* Right Breadcrumb Controls: + New Folder & Recursive Toggle */}
              <div className="flex items-center gap-2 shrink-0">
                {activeProject && (
                  <>
                    <button
                      type="button"
                      onClick={() => setIncludeSubfolders((v) => !v)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        includeSubfolders
                          ? 'bg-sherlock-50 text-sherlock-800 border-sherlock-200 dark:bg-[#172531] dark:text-sky-200 dark:border-[#2A3F52]'
                          : 'bg-white text-slate-500 border-sherlock-200/80 dark:bg-sherlock-950 dark:text-slate-400 dark:border-[#223546]'
                      }`}
                      title={t('repo.includeSubfoldersHint')}
                    >
                      {includeSubfolders ? t('repo.scopeRecursive') : t('repo.scopeFolderOnly')}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowInlineFolderForm((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sherlock-50 hover:bg-sherlock-100 text-sherlock-700 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3142] dark:text-sky-300 dark:border-[#2A3F52] transition-colors"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{t('repo.newFolder')}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Inline New Folder Form */}
            {showInlineFolderForm && activeProject && (
              <form
                onSubmit={handleInlineFolderSubmit}
                className="rounded-xl border border-sherlock-300 dark:border-sky-500/40 bg-white dark:bg-sherlock-900 px-3.5 py-2.5 flex items-center gap-2 text-xs"
              >
                <Folder className="w-4 h-4 text-sherlock-500 dark:text-sky-400 shrink-0" />
                {currentFolderPath && (
                  <span className="font-mono text-slate-400 shrink-0">{currentFolderPath}/</span>
                )}
                <input
                  type="text"
                  value={inlineFolderName}
                  onChange={(e) => setInlineFolderName(e.target.value)}
                  placeholder={t('repo.folderNamePlaceholder')}
                  autoFocus
                  className="flex-1 min-w-0 px-2.5 py-1 rounded-lg font-mono text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] text-sherlock-800 dark:text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3]"
                >
                  {t('repo.createBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowInlineFolderForm(false);
                    setInlineFolderName('');
                  }}
                  className="p-1 text-slate-400 hover:text-sherlock-800 dark:hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {/* Search, Role Filters & Table/Cards Switch Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: t('ex.all') },
                    { id: 'ddl', label: t('repo.role.ddl') },
                    { id: 'view', label: t('repo.role.view') },
                    { id: 'procedure', label: t('repo.role.procedure') },
                    { id: 'etl', label: t('repo.role.etl') },
                    { id: 'query', label: t('repo.role.query') },
                  ] as { id: 'all' | QueryRole; label: string }[]
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRoleFilter(r.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      roleFilter === r.id
                        ? 'bg-sherlock-800 text-white border-sherlock-800 dark:bg-[#2F75A3] dark:border-[#2F75A3]'
                        : 'bg-white text-sherlock-700 hover:bg-sherlock-100 border-sherlock-200 dark:bg-sherlock-900 dark:text-slate-300 dark:border-[#243748]'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 md:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('repo.searchPlaceholder')}
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-white dark:bg-sherlock-900 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-xs text-sherlock-800 dark:text-white focus:outline-none"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sherlock-800 dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* View Mode Segmented Control: Table vs Cards */}
                <div
                  role="group"
                  aria-label={t('repo.viewModeLabel')}
                  className="inline-flex p-0.5 rounded-xl bg-white dark:bg-sherlock-900 border border-sherlock-200 dark:border-[#243748] shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      viewMode === 'table'
                        ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
                        : 'text-slate-500 hover:text-sherlock-800 dark:text-slate-400 dark:hover:text-white'
                    }`}
                    title={t('repo.viewTable')}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('repo.viewTable')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      viewMode === 'cards'
                        ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
                        : 'text-slate-500 hover:text-sherlock-800 dark:text-slate-400 dark:hover:text-white'
                    }`}
                    title={t('repo.viewCards')}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('repo.viewCards')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* File List (Table View OR Cards View) — Full width since Smart Preview opens as a Modal */}
            <div className="min-w-0 space-y-3">
              {filteredQueries.length === 0 && directSubfolders.length === 0 && !currentFolderPath ? (
                <div className="rounded-2xl border border-dashed border-sherlock-300 dark:border-[#2A3F52] bg-white/70 dark:bg-sherlock-900/50 p-12 text-center space-y-2">
                  <FileCode2 className="w-8 h-8 text-sherlock-400 mx-auto" />
                  <p className="text-sm font-semibold text-sherlock-800 dark:text-slate-200">
                    {t('repo.emptyTitle')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {t('repo.emptySub')}
                  </p>
                </div>
              ) : viewMode === 'table' ? (
                /* ───────── GITHUB-STYLE TABLE VIEW ───────── */
                <div className="sdb-panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface-raised)] text-xs font-medium text-[var(--ink-muted)]">
                          <th className="py-2.5 pl-3.5 pr-2">
                            <button
                              type="button"
                              onClick={() => handleToggleSort('title')}
                              className="inline-flex items-center gap-1 hover:text-sherlock-800 dark:hover:text-white"
                            >
                              <span>{t('repo.colName')}</span>
                              {renderSortIcon('title')}
                            </button>
                          </th>
                          <th className="py-2.5 px-2">
                            <button
                              type="button"
                              onClick={() => handleToggleSort('role')}
                              className="inline-flex items-center gap-1 hover:text-sherlock-800 dark:hover:text-white"
                            >
                              <span>{t('repo.colRole')}</span>
                              {renderSortIcon('role')}
                            </button>
                          </th>
                          <th className="py-2.5 px-2 hidden sm:table-cell">
                            <button
                              type="button"
                              onClick={() => handleToggleSort('dialect')}
                              className="inline-flex items-center gap-1 hover:text-sherlock-800 dark:hover:text-white"
                            >
                              <span>{t('repo.colEngine')}</span>
                              {renderSortIcon('dialect')}
                            </button>
                          </th>
                          <th className="py-2.5 px-2 hidden md:table-cell">
                            {t('repo.colObjects')}
                          </th>
                          <th className="py-2.5 px-2 hidden lg:table-cell text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleSort('lines')}
                              className="inline-flex items-center gap-1 hover:text-sherlock-800 dark:hover:text-white"
                            >
                              <span>{t('repo.colLines')}</span>
                              {renderSortIcon('lines')}
                            </button>
                          </th>
                          <th className="py-2.5 px-2 hidden xl:table-cell text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleSort('updatedAt')}
                              className="inline-flex items-center gap-1 hover:text-sherlock-800 dark:hover:text-white"
                            >
                              <span>{t('repo.colUpdated')}</span>
                              {renderSortIcon('updatedAt')}
                            </button>
                          </th>
                          <th className="py-2.5 pl-2 pr-3.5 text-right">{t('repo.colActions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-sherlock-100 dark:divide-[#1A2A37]">
                        {/* Parent Directory Row (..) */}
                        {showDirectoryRows && activeProject && currentFolderPath && (
                          <tr
                            onClick={() =>
                              setScope({
                                kind: 'project',
                                projectId: activeProject.id,
                                folderPath: parentFolderPath,
                              })
                            }
                            className="cursor-pointer hover:bg-sherlock-50/90 dark:hover:bg-[#152330] transition-colors"
                          >
                            <td colSpan={7} className="py-2 pl-3.5 pr-3">
                              <div className="inline-flex items-center gap-2 font-mono font-semibold text-sherlock-600 dark:text-sky-400">
                                <CornerLeftUp className="w-3.5 h-3.5" />
                                <span>..</span>
                                <span className="font-sans font-normal text-[11px] text-slate-400">
                                  ({parentFolderPath || activeProject.name})
                                </span>
                              </div>
                            </td>
                          </tr>
                        )}

                        {/* Subfolder Directory Rows */}
                        {showDirectoryRows &&
                          activeProject &&
                          directSubfolders.map((sub) => (
                            <tr
                              key={`dir-${sub.fullPath}`}
                              onClick={() =>
                                setScope({
                                  kind: 'project',
                                  projectId: activeProject.id,
                                  folderPath: sub.fullPath,
                                })
                              }
                              className="cursor-pointer hover:bg-sherlock-50/90 dark:hover:bg-[#152330] transition-colors"
                            >
                              <td className="py-2.5 pl-3.5 pr-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Folder className="w-4 h-4 text-sherlock-500 dark:text-sky-400 shrink-0" />
                                  <span className="font-mono font-semibold text-sherlock-800 dark:text-white truncate">
                                    {sub.name}/
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-2">
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-sherlock-50 text-slate-500 border border-sherlock-200/80 dark:bg-[#162430] dark:text-slate-400 dark:border-[#243748]">
                                  {t('repo.folderBadge')}
                                </span>
                              </td>
                              <td className="py-2.5 px-2 hidden sm:table-cell text-slate-400">
                                —
                              </td>
                              <td className="py-2.5 px-2 hidden md:table-cell font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {sub.scriptCount} {t('repo.scriptsCount')}
                              </td>
                              <td className="py-2.5 px-2 hidden lg:table-cell text-right text-slate-400">
                                —
                              </td>
                              <td className="py-2.5 px-2 hidden xl:table-cell text-right font-mono text-[11px] text-slate-400 tabular-nums">
                                {sub.latestUpdated
                                  ? new Date(sub.latestUpdated).toLocaleDateString()
                                  : '—'}
                              </td>
                              <td className="py-2.5 pl-2 pr-3.5 text-right">
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 inline-block" />
                              </td>
                            </tr>
                          ))}

                        {/* Script Rows */}
                        {filteredQueries.map((item) => {
                          const insp =
                            inspectionsById.get(item.id) || inspectSqlQuick(item.sql);
                          const routinesCount =
                            insp.procedures.length + insp.functions.length;
                          const isSelected = previewQueryId === item.id;
                          const proj = item.projectId ? projectMap.get(item.projectId) : null;
                          const folderDisplay = normalizeFolderPath(item.folderPath);

                          const objectTooltip = [
                            ...insp.tables.map((o) => `T: ${o.name}`),
                            ...insp.views.map((o) => `V: ${o.name}`),
                            ...insp.procedures.map((o) => `SP: ${o.name}`),
                            ...insp.functions.map((o) => `FN: ${o.name}`),
                          ]
                            .slice(0, 10)
                            .join('\n');

                          return (
                            <tr
                              key={item.id}
                              onClick={() => setPreviewQueryId(item.id)}
                              onDoubleClick={() => onOpenQueryInWorkspace(item)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-sherlock-100/80 dark:bg-[#172B3B]'
                                  : 'hover:bg-sherlock-50/80 dark:hover:bg-[#13202B]'
                              }`}
                            >
                              {/* Script Name & Path */}
                              <td className="py-2.5 pl-3.5 pr-2 max-w-[300px]">
                                <div className="flex items-start gap-2 min-w-0">
                                  <FileCode2
                                    className={`w-4 h-4 shrink-0 mt-0.5 ${ROLE_ICON_COLOR[item.role]}`}
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-semibold text-sherlock-800 dark:text-white truncate">
                                        {item.title}
                                      </span>
                                      <span className="px-1 rounded text-[9.5px] font-mono font-bold bg-sherlock-100 text-sherlock-700 dark:bg-[#1D3040] dark:text-sky-300 shrink-0">
                                        v{item.version}
                                      </span>
                                    </div>
                                    {(scope.kind === 'all' || folderDisplay) && (
                                      <div className="text-[10.5px] font-mono text-slate-400 truncate mt-0.5">
                                        {scope.kind === 'all' && proj ? proj.name : ''}
                                        {scope.kind === 'all' && proj && folderDisplay ? ' / ' : ''}
                                        {folderDisplay ? `${folderDisplay}/` : ''}
                                        {scope.kind === 'all' && !proj ? t('repo.uncategorized') : ''}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Role */}
                              <td className="py-2.5 px-2 whitespace-nowrap">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                    ROLE_BADGE_STYLE[item.role]
                                  }`}
                                >
                                  {t(`repo.role.${item.role}` as TranslationKey)}
                                </span>
                              </td>

                              {/* Dialect */}
                              <td className="py-2.5 px-2 hidden sm:table-cell whitespace-nowrap">
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-sherlock-50 text-sherlock-700 border border-sherlock-200 dark:bg-[#172531] dark:text-slate-300 dark:border-[#263B4D]">
                                  {dialectNameMap.get(item.dialect) || item.dialect.toUpperCase()}
                                </span>
                              </td>

                              {/* Quick SQL Objects & Dependencies */}
                              <td
                                className="py-2.5 px-2 hidden md:table-cell whitespace-nowrap"
                                title={objectTooltip || undefined}
                              >
                                <div className="flex items-center gap-1 font-mono text-[10px]">
                                  {insp.tables.length > 0 && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
                                      <Database className="w-2.5 h-2.5" />
                                      {insp.tables.length}
                                    </span>
                                  )}
                                  {insp.views.length > 0 && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
                                      <Eye className="w-2.5 h-2.5" />
                                      {insp.views.length}
                                    </span>
                                  )}
                                  {routinesCount > 0 && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200/80 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30">
                                      <Cpu className="w-2.5 h-2.5" />
                                      {routinesCount}
                                    </span>
                                  )}
                                  {insp.dependencies.length > 0 && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sherlock-100 text-sherlock-700 border border-sherlock-200 dark:bg-[#192835] dark:text-sky-200 dark:border-[#283E52]">
                                      <GitFork className="w-2.5 h-2.5" />
                                      {insp.dependencies.length}
                                    </span>
                                  )}
                                  {insp.tables.length === 0 &&
                                    insp.views.length === 0 &&
                                    routinesCount === 0 && (
                                      <span className="text-slate-400">—</span>
                                    )}
                                </div>
                              </td>

                              {/* Lines */}
                              <td className="py-2.5 px-2 hidden lg:table-cell text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {insp.lineCount}
                              </td>

                              {/* Updated */}
                              <td className="py-2.5 px-2 hidden xl:table-cell text-right font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                                {new Date(item.updatedAt).toLocaleDateString()}
                              </td>

                              {/* Actions */}
                              <td
                                onClick={(e) => e.stopPropagation()}
                                className="py-2.5 pl-2 pr-3.5 text-right whitespace-nowrap"
                              >
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewQueryId(item.id)}
                                    title={t('repo.smartPreview')}
                                    className={`p-1.5 rounded-lg transition-colors ${
                                      isSelected
                                        ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
                                        : 'text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1C2F3E]'
                                    }`}
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenQueryInWorkspace(item)}
                                    title={t('repo.openInTab')}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white transition-colors"
                                  >
                                    <Play className="w-3 h-3 fill-current" />
                                    <span className="hidden sm:inline">{t('repo.openInTab')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDuplicate(item.id)}
                                    title={t('repo.duplicate')}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-sherlock-800 hover:bg-sherlock-100 dark:hover:text-white dark:hover:bg-[#182836]"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(item.id)}
                                    title={t('repo.delete')}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/40"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Table Footer Hint */}
                  <div className="px-3.5 py-2 border-t border-sherlock-100 dark:border-[#1A2A37] bg-sherlock-50/60 dark:bg-[#0E171F] flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono">
                      {filteredQueries.length} {t('repo.scriptsCount')}
                      {showDirectoryRows && directSubfolders.length > 0
                        ? ` · ${directSubfolders.length} ${t('repo.foldersCount')}`
                        : ''}
                    </span>
                    <span className="hidden sm:inline">{t('repo.tablePreviewHint')}</span>
                  </div>
                </div>
              ) : (
                /* ───────── ENHANCED CARDS VIEW ───────── */
                <div className="space-y-4">
                  {/* Subfolder Quick Cards Strip */}
                  {showDirectoryRows && activeProject && (directSubfolders.length > 0 || currentFolderPath) && (
                    <div className="flex flex-wrap gap-2">
                      {currentFolderPath && (
                        <button
                          type="button"
                          onClick={() =>
                            setScope({
                              kind: 'project',
                              projectId: activeProject.id,
                              folderPath: parentFolderPath,
                            })
                          }
                          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-sherlock-200 dark:border-[#243748] bg-white dark:bg-sherlock-900 hover:border-sherlock-400 text-xs font-mono font-semibold text-sherlock-600 dark:text-sky-400 transition-colors"
                        >
                          <CornerLeftUp className="w-3.5 h-3.5" />
                          <span>..</span>
                        </button>
                      )}
                      {directSubfolders.map((sub) => (
                        <button
                          key={sub.fullPath}
                          type="button"
                          onClick={() =>
                            setScope({
                              kind: 'project',
                              projectId: activeProject.id,
                              folderPath: sub.fullPath,
                            })
                          }
                          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-sherlock-200 dark:border-[#243748] bg-white dark:bg-sherlock-900 hover:border-sherlock-400 dark:hover:border-sky-400/60 text-xs transition-all shadow-corp"
                        >
                          <Folder className="w-4 h-4 text-sherlock-500 dark:text-sky-400" />
                          <span className="font-mono font-semibold text-sherlock-800 dark:text-white">
                            {sub.name}/
                          </span>
                          <span className="font-mono text-[10.5px] px-1.5 rounded bg-sherlock-100 dark:bg-[#192835] text-slate-500 dark:text-slate-300">
                            {sub.scriptCount}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid md:grid-cols-2 gap-4">
                    {filteredQueries.map((item) => {
                      const insp = inspectionsById.get(item.id) || inspectSqlQuick(item.sql);
                      const routinesCount = insp.procedures.length + insp.functions.length;
                      const projName = item.projectId ? projectMap.get(item.projectId)?.name : null;
                      const folderDisplay = normalizeFolderPath(item.folderPath);
                      const showSnaps = expandedSnapshotsId === item.id;
                      const isSelected = previewQueryId === item.id;

                      return (
                        <article
                          key={item.id}
                          onClick={() => setPreviewQueryId(item.id)}
                          className={`cursor-pointer rounded-2xl border bg-white dark:bg-sherlock-900 shadow-corp hover:shadow-corp-md overflow-hidden flex flex-col justify-between transition-all ${
                            isSelected
                              ? 'border-sherlock-600 ring-1 ring-sherlock-600/30 dark:border-sky-400 dark:ring-sky-400/30'
                              : 'border-sherlock-200 dark:border-[#223546] hover:border-sherlock-400 dark:hover:border-sky-400/60'
                          }`}
                        >
                          <div className="p-4 space-y-3">
                            {/* Top Badges */}
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                    ROLE_BADGE_STYLE[item.role]
                                  }`}
                                >
                                  {t(`repo.role.${item.role}` as TranslationKey)}
                                </span>
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-sherlock-50 text-sherlock-700 border border-sherlock-200 dark:bg-[#172531] dark:text-slate-300 dark:border-[#263B4D]">
                                  {dialectNameMap.get(item.dialect) || item.dialect.toUpperCase()}
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-sherlock-100 text-sherlock-800 dark:bg-[#1D3040] dark:text-sky-300">
                                  v{item.version}
                                </span>
                              </div>

                              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                {insp.lineCount} {t('home.examples.lines')}
                              </span>
                            </div>

                            {/* Title & Project/Folder Path */}
                            <div>
                              <h3 className="font-mono font-bold text-sm text-sherlock-800 dark:text-white truncate">
                                {item.title}
                              </h3>
                              {(projName || folderDisplay) && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  <Folder className="w-3 h-3 text-sherlock-500 dark:text-sky-400 shrink-0" />
                                  <span>
                                    {projName || ''}
                                    {projName && folderDisplay ? ' / ' : ''}
                                    {folderDisplay}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Quick Detected SQL Objects Strip */}
                            {(insp.tables.length > 0 ||
                              insp.views.length > 0 ||
                              routinesCount > 0 ||
                              insp.dependencies.length > 0) && (
                              <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                                {insp.tables.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35">
                                    <Database className="w-2.5 h-2.5" />
                                    {insp.tables.length} {t('sum.kpi.tables')}
                                  </span>
                                )}
                                {insp.views.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35">
                                    <Eye className="w-2.5 h-2.5" />
                                    {insp.views.length} {t('sum.kpi.views')}
                                  </span>
                                )}
                                {routinesCount > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/35">
                                    <Cpu className="w-2.5 h-2.5" />
                                    {routinesCount} {t('sum.kpi.routines')}
                                  </span>
                                )}
                                {insp.dependencies.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sherlock-100 text-sherlock-700 border border-sherlock-200 dark:bg-[#192835] dark:text-sky-200 dark:border-[#283E52]">
                                    <GitFork className="w-2.5 h-2.5" />
                                    {insp.dependencies.length}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Tags */}
                            {item.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {item.tags.map((tg) => (
                                  <span
                                    key={tg}
                                    className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-sherlock-50 dark:bg-sherlock-950 text-slate-600 dark:text-slate-400 border border-sherlock-200/70 dark:border-[#223546]"
                                  >
                                    #{tg}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Syntax-Highlighted Mini SQL Preview */}
                            <HighlightedMiniSql sql={item.sql} maxLines={5} />

                            {/* Snapshot History Drawer */}
                            {showSnaps && item.snapshots.length > 0 && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="p-2.5 rounded-xl bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] space-y-1.5 text-[11px]"
                              >
                                <div className="font-semibold text-sherlock-700 dark:text-slate-300 flex items-center gap-1">
                                  <History className="w-3.5 h-3.5" />
                                  <span>{t('repo.snapshots')}</span>
                                </div>
                                {item.snapshots.map((snap) => (
                                  <div
                                    key={snap.version}
                                    className="flex items-center justify-between gap-2 py-1 border-t border-sherlock-200/70 dark:border-[#1E3040]"
                                  >
                                    <span className="font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                                      v{snap.version} · {new Date(snap.savedAt).toLocaleString()}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const restored = restoreSnapshot(item.id, snap.version);
                                        if (restored) onOpenQueryInWorkspace(restored);
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-[#172531] border border-sherlock-200 dark:border-[#2A3F52] text-[10px] font-semibold text-sherlock-800 dark:text-sky-200 hover:bg-sherlock-100"
                                    >
                                      <RotateCcw className="w-2.5 h-2.5" />
                                      <span>{t('repo.restoreVersion')}</span>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Card Footer */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="px-4 py-2.5 border-t border-sherlock-100 dark:border-[#1E3040] bg-sherlock-50/70 dark:bg-[#0F1820] flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-1">
                              <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 mr-1">
                                <Clock className="w-3 h-3" />
                                {new Date(item.updatedAt).toLocaleDateString()}
                              </span>

                              {item.snapshots.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSnapshotsId((prev) =>
                                      prev === item.id ? null : item.id
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold text-sherlock-700 hover:bg-sherlock-100 dark:text-sky-300 dark:hover:bg-[#182836]"
                                >
                                  <History className="w-3 h-3" />
                                  <span>{item.snapshots.length}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDuplicate(item.id)}
                                title={t('repo.duplicate')}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-sherlock-800 hover:bg-sherlock-100 dark:hover:text-white dark:hover:bg-[#182836]"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                title={t('repo.delete')}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewQueryId(item.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border bg-white text-sherlock-700 border-sherlock-200 hover:bg-sherlock-100 dark:bg-[#162430] dark:text-slate-200 dark:border-[#263B4D] transition-colors"
                              >
                                <Eye className="w-3 h-3" />
                                <span>{t('repo.smartPreviewShort')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenQueryInWorkspace(item)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-sm transition-colors"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>{t('repo.openInTab')}</span>
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Delete Project Confirmation Modal */}
      {pendingDeleteProjectId && (() => {
        const projToDelete = projectMap.get(pendingDeleteProjectId);
        if (!projToDelete) return null;
        const projScriptCount = queries.filter((q) => q.projectId === projToDelete.id).length;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('repo.deleteProjectConfirmTitle')}
            className="sdb-modal-backdrop animate-fade-up"
            onClick={() => setPendingDeleteProjectId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="sdb-modal-panel max-w-md p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--ink)]">
                    {t('repo.deleteProjectConfirmTitle')}
                  </h2>
                  <p className="text-xs sdb-muted leading-relaxed">
                    {isEs
                      ? `¿Seguro que deseas eliminar el proyecto "${projToDelete.name}"? Se eliminarán permanentemente todos sus ${projScriptCount} script(s) y carpetas. Esta acción no se puede deshacer.`
                      : `Are you sure you want to delete "${projToDelete.name}"? All ${projScriptCount} script(s) and folders inside it will be permanently deleted. This action cannot be undone.`}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setPendingDeleteProjectId(null)}
                  className="sdb-btn sdb-btn-secondary"
                >
                  {t('exp.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteProject}
                  className="sdb-btn bg-rose-600 hover:bg-rose-700 text-white border border-transparent"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('repo.deleteProjectConfirmBtn')}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Smart SQL Preview Modal */}
      {previewQuery && (
        <RepositorySmartPreview
          query={previewQuery}
          project={previewProject}
          projects={projects}
          dialectLabel={
            dialectNameMap.get(previewQuery.dialect) || previewQuery.dialect.toUpperCase()
          }
          currentPlan={currentPlan}
          quickInspection={
            inspectionsById.get(previewQuery.id) || inspectSqlQuick(previewQuery.sql)
          }
          crossLinks={previewCrossLinks}
          getProjectFolders={getProjectFolders}
          isExpanded={isPreviewExpanded}
          onToggleExpand={() => setIsPreviewExpanded((v) => !v)}
          onClose={() => {
            setPreviewQueryId(null);
            setIsPreviewExpanded(false);
          }}
          onPrevScript={
            previewIndex >= 0 && filteredQueries.length > 1
              ? () => handleStepPreview(-1)
              : undefined
          }
          onNextScript={
            previewIndex >= 0 && filteredQueries.length > 1
              ? () => handleStepPreview(1)
              : undefined
          }
          scriptPositionLabel={
            previewIndex >= 0 && filteredQueries.length > 1
              ? `${previewIndex + 1} / ${filteredQueries.length}`
              : null
          }
          onOpenInWorkspace={(q) => {
            setPreviewQueryId(null);
            setIsPreviewExpanded(false);
            onOpenQueryInWorkspace(q);
          }}
          onSelectScriptById={(id) => {
            const target = queries.find((q) => q.id === id);
            if (target) handleSelectPreview(target);
          }}
          onMoveQuery={moveQueryToFolder}
          onDuplicate={handleDuplicate}
          onDelete={handleDelete}
          onRestoreSnapshot={(qId, ver) => {
            const restored = restoreSnapshot(qId, ver);
            if (restored) setPreviewQueryId(restored.id);
          }}
        />
      )}
    </div>
  );
};
