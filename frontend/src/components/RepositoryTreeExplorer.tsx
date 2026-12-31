import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import {
  normalizeFolderPath,
  QueryRole,
  RepoProject,
  SavedQuery,
} from '../context/RepositoryContext';
import { DialectInfo } from '../types/analysis';

export interface RepoScope {
  kind: 'all' | 'none' | 'project';
  projectId?: string;
  folderPath?: string; // normalized relative path, '' for project root
}

interface FolderNode {
  name: string;
  fullPath: string;
  children: FolderNode[];
  directScripts: SavedQuery[];
  totalScripts: number;
}

interface RepositoryTreeExplorerProps {
  projects: RepoProject[];
  queries: SavedQuery[];
  dialects: DialectInfo[];
  maxProjects: number | null;
  scope: RepoScope;
  previewQueryId: string | null;
  getProjectFolders: (projectId: string) => string[];
  onSelectScope: (next: RepoScope) => void;
  onPreviewQuery: (query: SavedQuery) => void;
  onOpenQueryInWorkspace: (query: SavedQuery) => void;
  onCreateProject: (name: string, dialect: string) => void;
  onDeleteProject: (projectId: string) => void;
  onCreateFolder: (projectId: string, folderPath: string) => void;
  onDeleteFolder: (projectId: string, folderPath: string) => void;
}

const ROLE_ICON_COLOR: Record<QueryRole, string> = {
  ddl: 'text-emerald-600 dark:text-emerald-400',
  view: 'text-sky-600 dark:text-sky-400',
  procedure: 'text-purple-600 dark:text-purple-400',
  etl: 'text-amber-600 dark:text-amber-400',
  query: 'text-sherlock-500 dark:text-slate-400',
};

function buildFolderTree(folderPaths: string[], projectQueries: SavedQuery[]): {
  rootFolders: FolderNode[];
  rootScripts: SavedQuery[];
} {
  const nodeMap = new Map<string, FolderNode>();

  const ensureFolder = (fullPath: string): FolderNode => {
    const norm = normalizeFolderPath(fullPath);
    const existing = nodeMap.get(norm);
    if (existing) return existing;
    const parts = norm.split('/');
    const name = parts[parts.length - 1];
    const node: FolderNode = {
      name,
      fullPath: norm,
      children: [],
      directScripts: [],
      totalScripts: 0,
    };
    nodeMap.set(norm, node);
    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      if (!parent.children.some((c) => c.fullPath === norm)) {
        parent.children.push(node);
      }
    }
    return node;
  };

  for (const fp of folderPaths) {
    if (fp) ensureFolder(fp);
  }

  const rootScripts: SavedQuery[] = [];
  for (const q of projectQueries) {
    const fp = normalizeFolderPath(q.folderPath);
    if (!fp) {
      rootScripts.push(q);
    } else {
      const folderNode = ensureFolder(fp);
      folderNode.directScripts.push(q);
    }
  }

  const sortAndCount = (node: FolderNode): number => {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    node.directScripts.sort((a, b) => a.title.localeCompare(b.title));
    let count = node.directScripts.length;
    for (const child of node.children) {
      count += sortAndCount(child);
    }
    node.totalScripts = count;
    return count;
  };

  const rootFolders: FolderNode[] = [];
  for (const node of nodeMap.values()) {
    if (!node.fullPath.includes('/')) {
      sortAndCount(node);
      rootFolders.push(node);
    }
  }

  rootFolders.sort((a, b) => a.name.localeCompare(b.name));
  rootScripts.sort((a, b) => a.title.localeCompare(b.title));

  return { rootFolders, rootScripts };
}

export const RepositoryTreeExplorer: React.FC<RepositoryTreeExplorerProps> = ({
  projects,
  queries,
  dialects,
  maxProjects,
  scope,
  previewQueryId,
  getProjectFolders,
  onSelectScope,
  onPreviewQuery,
  onOpenQueryInWorkspace,
  onCreateProject,
  onDeleteProject,
  onCreateFolder,
  onDeleteFolder,
}) => {
  const { t } = useI18n();

  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const p of projects.slice(0, 3)) init[p.id] = true;
    return init;
  });
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [showNewProjectInput, setShowNewProjectInput] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDialect, setNewProjectDialect] = useState('postgres');

  // Inline folder creation inside a specific project (and optional parent folder)
  const [creatingFolderIn, setCreatingFolderIn] = useState<{
    projectId: string;
    parentPath: string;
  } | null>(null);
  const [newFolderSegment, setNewFolderSegment] = useState('');

  const uncategorizedCount = useMemo(
    () => queries.filter((q) => q.projectId === null).length,
    [queries]
  );

  const isProjectExpanded = (projId: string) => {
    if (expandedProjects[projId] !== undefined) return expandedProjects[projId];
    return projects.length <= 3 || (scope.kind === 'project' && scope.projectId === projId);
  };

  const toggleProject = (projId: string) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [projId]: !isProjectExpanded(projId),
    }));
  };

  const folderKey = (projId: string, fullPath: string) => `${projId}::${fullPath}`;

  const isFolderExpanded = (projId: string, fullPath: string) => {
    const k = folderKey(projId, fullPath);
    if (expandedFolders[k] !== undefined) return expandedFolders[k];
    if (
      scope.kind === 'project' &&
      scope.projectId === projId &&
      scope.folderPath &&
      (scope.folderPath === fullPath || scope.folderPath.startsWith(`${fullPath}/`))
    ) {
      return true;
    }
    // Expand top-level folders by default when total scripts in project <= 25 for immediate visibility
    const projCount = queries.filter((q) => q.projectId === projId).length;
    return !fullPath.includes('/') && projCount <= 25;
  };

  const toggleFolder = (projId: string, fullPath: string) => {
    const k = folderKey(projId, fullPath);
    setExpandedFolders((prev) => ({
      ...prev,
      [k]: !isFolderExpanded(projId, fullPath),
    }));
  };

  const handleProjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    onCreateProject(newProjectName.trim(), newProjectDialect);
    setNewProjectName('');
    setShowNewProjectInput(false);
  };

  const handleFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingFolderIn || !newFolderSegment.trim()) return;
    const combined = creatingFolderIn.parentPath
      ? `${creatingFolderIn.parentPath}/${newFolderSegment.trim()}`
      : newFolderSegment.trim();
    onCreateFolder(creatingFolderIn.projectId, combined);
    setExpandedProjects((prev) => ({ ...prev, [creatingFolderIn.projectId]: true }));
    if (creatingFolderIn.parentPath) {
      setExpandedFolders((prev) => ({
        ...prev,
        [folderKey(creatingFolderIn.projectId, creatingFolderIn.parentPath)]: true,
      }));
    }
    setNewFolderSegment('');
    setCreatingFolderIn(null);
  };

  const renderScriptLeaf = (q: SavedQuery, depth: number) => {
    const isPreviewing = previewQueryId === q.id;
    return (
      <button
        key={q.id}
        type="button"
        onClick={() => onPreviewQuery(q)}
        onDoubleClick={() => onOpenQueryInWorkspace(q)}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        title={`${q.title} · v${q.version}`}
        className={`w-full pr-2 py-1 rounded-lg text-[11.5px] font-mono flex items-center justify-between gap-1.5 transition-colors text-left ${
          isPreviewing
            ? 'bg-sherlock-100 text-sherlock-900 font-semibold dark:bg-[#1D3244] dark:text-sky-200'
            : 'text-slate-600 hover:bg-sherlock-50 hover:text-sherlock-800 dark:text-slate-400 dark:hover:bg-[#152330] dark:hover:text-slate-200'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <FileCode2 className={`w-3.5 h-3.5 shrink-0 ${ROLE_ICON_COLOR[q.role]}`} />
          <span className="truncate">{q.title}</span>
        </span>
        <span className="text-[9.5px] opacity-60 shrink-0">v{q.version}</span>
      </button>
    );
  };

  const renderFolderBranch = (projId: string, node: FolderNode, depth: number) => {
    const expanded = isFolderExpanded(projId, node.fullPath);
    const active =
      scope.kind === 'project' &&
      scope.projectId === projId &&
      normalizeFolderPath(scope.folderPath) === node.fullPath;

    return (
      <div key={node.fullPath} className="space-y-0.5">
        <div
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          className={`group pr-1.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-1 cursor-pointer transition-colors ${
            active
              ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
              : 'text-sherlock-700 hover:bg-sherlock-50 dark:text-slate-300 dark:hover:bg-[#162430]'
          }`}
          onClick={() => {
            onSelectScope({ kind: 'project', projectId: projId, folderPath: node.fullPath });
            setExpandedFolders((prev) => ({ ...prev, [folderKey(projId, node.fullPath)]: true }));
          }}
        >
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFolder(projId, node.fullPath);
              }}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
              aria-label="Toggle folder"
            >
              {expanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </button>
            {expanded ? (
              <FolderOpen
                className={`w-3.5 h-3.5 shrink-0 ${
                  active ? 'text-sky-200' : 'text-sherlock-500 dark:text-sky-400'
                }`}
              />
            ) : (
              <Folder
                className={`w-3.5 h-3.5 shrink-0 ${
                  active ? 'text-sky-200' : 'text-sherlock-500 dark:text-sky-400'
                }`}
              />
            )}
            <span className="font-mono font-medium truncate text-[11.5px]">{node.name}</span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <span className="font-mono text-[10px] opacity-75 mr-0.5">{node.totalScripts}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCreatingFolderIn({ projectId: projId, parentPath: node.fullPath });
                setNewFolderSegment('');
              }}
              title={t('repo.newSubfolder')}
              className={`p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                active ? 'hover:bg-white/20 text-white' : 'text-slate-400 hover:text-sherlock-800 dark:hover:text-white'
              }`}
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteFolder(projId, node.fullPath);
              }}
              title={t('repo.deleteFolder')}
              className={`p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                active ? 'hover:bg-white/20 text-white' : 'text-slate-400 hover:text-rose-600'
              }`}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Inline subfolder creator */}
        {creatingFolderIn?.projectId === projId && creatingFolderIn.parentPath === node.fullPath && (
          <form
            onSubmit={handleFolderSubmit}
            style={{ paddingLeft: `${(depth + 1) * 14 + 6}px` }}
            className="pr-1.5 py-1 flex items-center gap-1"
          >
            <input
              type="text"
              value={newFolderSegment}
              onChange={(e) => setNewFolderSegment(e.target.value)}
              placeholder={t('repo.folderNamePlaceholder')}
              autoFocus
              className="flex-1 min-w-0 px-2 py-1 rounded-md text-[11px] font-mono bg-white dark:bg-sherlock-950 border border-sherlock-400 dark:border-sky-500 text-sherlock-800 dark:text-white focus:outline-none"
            />
            <button
              type="submit"
              className="px-2 py-1 rounded-md text-[10px] font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3]"
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolderIn(null)}
              className="p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3 h-3" />
            </button>
          </form>
        )}

        {expanded && (
          <div className="space-y-0.5">
            {node.children.map((child) => renderFolderBranch(projId, child, depth + 1))}
            {node.directScripts.map((q) => renderScriptLeaf(q, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="sdb-panel p-3 flex flex-col gap-3">
      {/* Explorer Header */}
      <div className="px-1.5 flex items-center justify-between">
        <span className="text-xs font-medium text-[var(--ink-muted)]">
          {t('repo.explorerHeading')}
        </span>
      </div>

      {/* Top Quick Scopes */}
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => onSelectScope({ kind: 'all' })}
          className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
            scope.kind === 'all'
              ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
              : 'text-sherlock-700 hover:bg-sherlock-50 dark:text-slate-300 dark:hover:bg-[#162430]'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Database className="w-3.5 h-3.5" />
            <span>{t('repo.allScripts')}</span>
          </span>
          <span className="font-mono text-[10.5px] opacity-80">{queries.length}</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectScope({ kind: 'none' })}
          className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
            scope.kind === 'none'
              ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
              : 'text-sherlock-700 hover:bg-sherlock-50 dark:text-slate-300 dark:hover:bg-[#162430]'
          }`}
        >
          <span className="inline-flex items-center gap-2 truncate">
            <FileCode2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t('repo.uncategorized')}</span>
          </span>
          <span className="font-mono text-[10.5px] opacity-80">{uncategorizedCount}</span>
        </button>
      </div>

      {/* Projects Hierarchical Tree */}
      <div className="pt-2.5 border-t border-sherlock-100 dark:border-[#1E2E3D] space-y-2">
        <div className="px-1.5 flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--ink-muted)]">
            {t('repo.projectsHeading')}{' '}
            <span className="tabular-nums opacity-80">
              ({projects.length}
              {maxProjects !== null ? `/${maxProjects}` : ''})
            </span>
          </span>
          <button
            type="button"
            onClick={() => setShowNewProjectInput((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sherlock-600 hover:text-sherlock-800 dark:text-sky-400 dark:hover:text-sky-300"
            title={t('repo.newProject')}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>+</span>
          </button>
        </div>

        {showNewProjectInput && (
          <form
            onSubmit={handleProjectSubmit}
            className="p-2 rounded-xl bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] space-y-2"
          >
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder={t('repo.projectNamePlaceholder')}
              autoFocus
              className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-sherlock-900 border border-sherlock-200 dark:border-[#2A3F52] text-sherlock-800 dark:text-white focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              <select
                value={newProjectDialect}
                onChange={(e) => setNewProjectDialect(e.target.value)}
                className="flex-1 min-w-0 px-2 py-1 rounded-lg text-[11px] bg-white dark:bg-sherlock-900 border border-sherlock-200 dark:border-[#2A3F52] text-sherlock-800 dark:text-white focus:outline-none"
              >
                {dialects.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3]"
              >
                {t('repo.createBtn')}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-1 max-h-[540px] overflow-y-auto pr-0.5">
          {projects.length === 0 ? (
            <p className="px-2 py-3 text-[11px] text-slate-400 text-center">
              {t('repo.noProjectsHint')}
            </p>
          ) : (
            projects.map((proj) => {
              const projQueries = queries.filter((q) => q.projectId === proj.id);
              const folders = getProjectFolders(proj.id);
              const { rootFolders, rootScripts } = buildFolderTree(folders, projQueries);
              const expanded = isProjectExpanded(proj.id);
              const activeRoot =
                scope.kind === 'project' &&
                scope.projectId === proj.id &&
                !normalizeFolderPath(scope.folderPath);

              return (
                <div key={proj.id} className="space-y-0.5">
                  <div
                    className={`group px-2 py-1.5 rounded-xl text-xs flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                      activeRoot
                        ? 'bg-sherlock-800 text-white dark:bg-[#2F75A3]'
                        : 'text-sherlock-800 hover:bg-sherlock-50 dark:text-slate-200 dark:hover:bg-[#162430]'
                    }`}
                    onClick={() => {
                      onSelectScope({ kind: 'project', projectId: proj.id, folderPath: '' });
                      setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                    }}
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleProject(proj.id);
                        }}
                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                        aria-label="Toggle project"
                      >
                        {expanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <FolderGit2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          activeRoot ? 'text-sky-200' : 'text-sherlock-600 dark:text-sky-400'
                        }`}
                      />
                      <span className="font-semibold truncate">{proj.name}</span>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <span className="font-mono text-[10px] opacity-80 mr-0.5">
                        {projQueries.length}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                          setCreatingFolderIn({ projectId: proj.id, parentPath: '' });
                          setNewFolderSegment('');
                        }}
                        title={t('repo.newFolder')}
                        className={`p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                          activeRoot
                            ? 'hover:bg-white/20 text-white'
                            : 'text-slate-400 hover:text-sherlock-800 dark:hover:text-white'
                        }`}
                      >
                        <FolderPlus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteProject(proj.id);
                        }}
                        title={t('repo.deleteProject')}
                        className={`p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                          activeRoot
                            ? 'hover:bg-white/20 text-white'
                            : 'text-slate-400 hover:text-rose-600'
                        }`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Inline root folder creator */}
                  {creatingFolderIn?.projectId === proj.id && creatingFolderIn.parentPath === '' && (
                    <form
                      onSubmit={handleFolderSubmit}
                      className="pl-5 pr-1.5 py-1 flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={newFolderSegment}
                        onChange={(e) => setNewFolderSegment(e.target.value)}
                        placeholder={t('repo.folderNamePlaceholder')}
                        autoFocus
                        className="flex-1 min-w-0 px-2 py-1 rounded-md text-[11px] font-mono bg-white dark:bg-sherlock-950 border border-sherlock-400 dark:border-sky-500 text-sherlock-800 dark:text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-2 py-1 rounded-md text-[10px] font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3]"
                      >
                        OK
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingFolderIn(null)}
                        className="p-1 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </form>
                  )}

                  {expanded && (
                    <div className="space-y-0.5">
                      {rootFolders.map((folderNode) =>
                        renderFolderBranch(proj.id, folderNode, 1)
                      )}
                      {rootScripts.map((q) => renderScriptLeaf(q, 1))}
                      {rootFolders.length === 0 && rootScripts.length === 0 && (
                        <div className="pl-7 py-1 text-[10.5px] italic text-slate-400">
                          {t('repo.emptyFolder')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
};
