import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderGit2,
  FolderOpen,
  Network,
  PanelLeftClose,
  Search,
  X,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import {
  normalizeFolderPath,
  QueryRole,
  SavedQuery,
  useRepository,
} from '../context/RepositoryContext';

interface WorkspaceRepoSidebarProps {
  activeSavedQueryId: string | null;
  onOpenQuery: (query: SavedQuery) => void;
  onAnalyzeProject: (projectId: string) => void;
  onOpenFullRepository: () => void;
  onClose: () => void;
}

interface TreeFolder {
  name: string;
  fullPath: string;
  children: TreeFolder[];
  scripts: SavedQuery[];
}

const ROLE_ICON_COLOR: Record<QueryRole, string> = {
  ddl: 'text-emerald-600 dark:text-emerald-400',
  view: 'text-sky-600 dark:text-sky-400',
  procedure: 'text-purple-600 dark:text-purple-400',
  etl: 'text-amber-600 dark:text-amber-400',
  query: 'text-slate-500 dark:text-slate-400',
};

function buildTree(folderPaths: string[], scripts: SavedQuery[]): {
  folders: TreeFolder[];
  rootScripts: SavedQuery[];
} {
  const map = new Map<string, TreeFolder>();

  const ensure = (fp: string): TreeFolder => {
    const norm = normalizeFolderPath(fp);
    const existing = map.get(norm);
    if (existing) return existing;
    const parts = norm.split('/');
    const node: TreeFolder = {
      name: parts[parts.length - 1],
      fullPath: norm,
      children: [],
      scripts: [],
    };
    map.set(norm, node);
    if (parts.length > 1) {
      const parent = ensure(parts.slice(0, -1).join('/'));
      if (!parent.children.some((c) => c.fullPath === norm)) {
        parent.children.push(node);
      }
    }
    return node;
  };

  for (const fp of folderPaths) {
    if (fp) ensure(fp);
  }

  const rootScripts: SavedQuery[] = [];
  for (const q of scripts) {
    const fp = normalizeFolderPath(q.folderPath);
    if (!fp) rootScripts.push(q);
    else ensure(fp).scripts.push(q);
  }

  const sortNode = (node: TreeFolder) => {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    node.scripts.sort((a, b) => a.title.localeCompare(b.title));
    node.children.forEach(sortNode);
  };

  const folders: TreeFolder[] = [];
  for (const node of map.values()) {
    if (!node.fullPath.includes('/')) {
      sortNode(node);
      folders.push(node);
    }
  }
  folders.sort((a, b) => a.name.localeCompare(b.name));
  rootScripts.sort((a, b) => a.title.localeCompare(b.title));

  return { folders, rootScripts };
}

export const WorkspaceRepoSidebar: React.FC<WorkspaceRepoSidebarProps> = ({
  activeSavedQueryId,
  onOpenQuery,
  onAnalyzeProject,
  onOpenFullRepository,
  onClose,
}) => {
  const { projects, queries, getProjectFolders } = useRepository();
  const { t } = useI18n();
  const [filter, setFilter] = useState('');
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  const qText = filter.trim().toLowerCase();

  const filteredQueries = useMemo(() => {
    if (!qText) return queries;
    return queries.filter(
      (q) =>
        q.title.toLowerCase().includes(qText) ||
        (q.folderPath || '').toLowerCase().includes(qText) ||
        q.dialect.toLowerCase().includes(qText)
    );
  }, [queries, qText]);

  const unassigned = useMemo(
    () =>
      filteredQueries
        .filter((q) => q.projectId === null)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [filteredQueries]
  );

  const toggleProject = (id: string) =>
    setCollapsedProjects((prev) => ({ ...prev, [id]: !prev[id] }));

  const toggleFolder = (key: string) =>
    setCollapsedFolders((prev) => ({ ...prev, [key]: !prev[key] }));

  const renderScript = (q: SavedQuery, depth: number) => {
    const active = q.id === activeSavedQueryId;
    return (
      <button
        key={q.id}
        type="button"
        onClick={() => onOpenQuery(q)}
        style={{ paddingLeft: `${depth * 12 + 10}px` }}
        title={`${q.title} · ${q.dialect.toUpperCase()} · v${q.version}`}
        className={`w-full pr-2 py-1 rounded-md text-[11.5px] font-mono flex items-center justify-between gap-1.5 text-left transition-colors ${
          active
            ? 'bg-[var(--accent)]/12 text-[var(--accent)] font-medium'
            : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--ink)]'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <FileCode2 className={`w-3.5 h-3.5 shrink-0 ${ROLE_ICON_COLOR[q.role]}`} />
          <span className="truncate">{q.title}</span>
        </span>
        <span className="text-[10px] opacity-60 shrink-0">v{q.version}</span>
      </button>
    );
  };

  const renderFolder = (projId: string, node: TreeFolder, depth: number) => {
    const key = `${projId}::${node.fullPath}`;
    const isCollapsed = !qText && Boolean(collapsedFolders[key]);
    return (
      <div key={key} className="space-y-0.5">
        <button
          type="button"
          onClick={() => toggleFolder(key)}
          style={{ paddingLeft: `${depth * 12 + 6}px` }}
          className="w-full pr-2 py-1 rounded-md text-[11.5px] font-mono text-[var(--ink-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--ink)] flex items-center gap-1.5 text-left transition-colors"
        >
          {isCollapsed ? (
            <ChevronRight className="w-3 h-3 shrink-0 opacity-60" />
          ) : (
            <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
          )}
          {isCollapsed ? (
            <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
          ) : (
            <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
        {!isCollapsed && (
          <div className="space-y-0.5">
            {node.children.map((ch) => renderFolder(projId, ch, depth + 1))}
            {node.scripts.map((q) => renderScript(q, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="w-60 h-full shrink-0 border-r border-[var(--border)] bg-[var(--surface)] flex flex-col select-none">
      {/* Header */}
      <div className="h-9 shrink-0 px-2.5 border-b border-[var(--border)] bg-[var(--surface-raised)]/80 flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--ink)] flex items-center gap-1.5 truncate">
          <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="truncate">{t('repo.explorerHeading')}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          title={t('ed.collapse')}
          className="p-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quick filter */}
      <div className="p-2 border-b border-[var(--border)]">
        <div className="relative">
          <Search className="w-3 h-3 text-[var(--ink-muted)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('repo.searchPlaceholder')}
            className="w-full h-7 pl-6 pr-6 rounded-md text-[11.5px] bg-[var(--bg)] text-[var(--ink)] border border-[var(--border)] focus:border-[var(--accent)] focus:outline-none placeholder:text-[var(--ink-muted)]"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Tree list */}
      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
        {projects.map((proj) => {
          const projScripts = filteredQueries.filter((q) => q.projectId === proj.id);
          if (qText && projScripts.length === 0) return null;
          const folders = qText ? [] : getProjectFolders(proj.id);
          const { folders: rootFolders, rootScripts } = buildTree(folders, projScripts);
          const isCollapsed = !qText && Boolean(collapsedProjects[proj.id]);

          return (
            <div key={proj.id} className="space-y-0.5">
              <div className="group px-1.5 py-1 rounded-md hover:bg-[var(--surface-raised)] flex items-center justify-between gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => toggleProject(proj.id)}
                  className="flex items-center gap-1 min-w-0 flex-1 text-left font-medium text-[var(--ink)]"
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--ink-muted)]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--ink-muted)]" />
                  )}
                  <FolderGit2 className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate">{proj.name}</span>
                </button>
                {projScripts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onAnalyzeProject(proj.id)}
                    title={t('repo.analyzeProject')}
                    className="p-1 rounded opacity-0 group-hover:opacity-100 text-[var(--ink-muted)] hover:text-[var(--accent)] transition-opacity shrink-0"
                  >
                    <Network className="w-3 h-3" />
                  </button>
                )}
              </div>

              {!isCollapsed && (
                <div className="space-y-0.5">
                  {rootFolders.map((f) => renderFolder(proj.id, f, 1))}
                  {rootScripts.map((q) => renderScript(q, 1))}
                </div>
              )}
            </div>
          );
        })}

        {unassigned.length > 0 && (
          <div className="space-y-0.5 pt-1 border-t border-[var(--border)]">
            <div className="px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)]">
              {t('repo.uncategorized')}
            </div>
            {unassigned.map((q) => renderScript(q, 0))}
          </div>
        )}

        {queries.length === 0 && (
          <p className="px-3 py-6 text-xs text-center text-[var(--ink-muted)]">
            {t('repo.emptyTitle')}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 p-2 border-t border-[var(--border)]">
        <button
          type="button"
          onClick={onOpenFullRepository}
          className="w-full h-7 rounded-md text-xs font-medium text-[var(--accent)] hover:bg-[var(--surface-raised)] transition-colors"
        >
          {t('repo.viewAllRepo')}
        </button>
      </div>
    </aside>
  );
};
