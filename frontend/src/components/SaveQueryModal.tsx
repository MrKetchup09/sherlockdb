import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Folder, FolderPlus, Save, Tag, X } from 'lucide-react';
import { useI18n, TranslationKey } from '../context/I18nContext';
import {
  inferQueryRole,
  normalizeFolderPath,
  QueryRole,
  SavedQuery,
  useRepository,
} from '../context/RepositoryContext';

interface SaveQueryModalProps {
  isOpen: boolean;
  onClose: () => void;
  sql: string;
  dialect: string;
  defaultTitle: string;
  existingQuery: SavedQuery | null;
  nodeCount: number;
  edgeCount: number;
  onSaved: (saved: SavedQuery) => void;
  onUpgradeRequested: () => void;
}

const ROLE_OPTIONS: { id: QueryRole; key: TranslationKey }[] = [
  { id: 'query', key: 'repo.role.query' },
  { id: 'ddl', key: 'repo.role.ddl' },
  { id: 'view', key: 'repo.role.view' },
  { id: 'procedure', key: 'repo.role.procedure' },
  { id: 'etl', key: 'repo.role.etl' },
];

export const SaveQueryModal: React.FC<SaveQueryModalProps> = ({
  isOpen,
  onClose,
  sql,
  dialect,
  defaultTitle,
  existingQuery,
  nodeCount,
  edgeCount,
  onSaved,
  onUpgradeRequested,
}) => {
  const { projects, createProject, saveQuery, getProjectFolders } = useRepository();
  const { locale, t } = useI18n();
  const isEs = locale === 'es';

  const [saveMode, setSaveMode] = useState<'update' | 'new'>('new');
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [folderPath, setFolderPath] = useState<string>('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [role, setRole] = useState<QueryRole>('query');
  const [tagsInput, setTagsInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const mouseDownOnBackdropRef = useRef(false);
  const wasOpenRef = useRef(false);

  // Only initialize/reset fields when the modal transitions from closed -> open
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setError(null);
      setCreatingProject(false);
      setNewProjectName('');
      if (existingQuery) {
        setSaveMode('update');
        setTitle(existingQuery.title);
        setProjectId(existingQuery.projectId || '');
        setFolderPath(existingQuery.folderPath || '');
        setRole(existingQuery.role);
        setTagsInput(existingQuery.tags.join(', '));
      } else {
        setSaveMode('new');
        setTitle(defaultTitle || `${dialect}_query.sql`);
        setProjectId(projects[0]?.id || '');
        setFolderPath('');
        setRole(inferQueryRole(sql));
        setTagsInput('');
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, existingQuery, defaultTitle, dialect, sql, projects]);

  const availableFolders = useMemo(
    () => (projectId && !creatingProject ? getProjectFolders(projectId) : []),
    [projectId, creatingProject, getProjectFolders]
  );

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let targetProjectId: string | null = projectId || null;

    if (creatingProject && newProjectName.trim()) {
      const pRes = createProject({
        name: newProjectName.trim(),
        defaultDialect: dialect,
      });
      if (!pRes.ok) {
        if (pRes.reason === 'limit') {
          setError(
            isEs
              ? 'Alcanzaste el límite de proyectos de tu plan Free (máx. 2). Actualiza a Pro para proyectos ilimitados.'
              : 'You reached your Free plan project limit (max 2). Upgrade to Pro for unlimited projects.'
          );
          return;
        }
        if (pRes.reason === 'duplicate') {
          setError(
            isEs ? 'Ya existe un proyecto con ese nombre.' : 'A project with that name already exists.'
          );
          return;
        }
      } else if (pRes.project) {
        targetProjectId = pRes.project.id;
      }
    }

    const tags = tagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const res = saveQuery({
      existingId: saveMode === 'update' && existingQuery ? existingQuery.id : null,
      projectId: targetProjectId,
      folderPath: targetProjectId ? normalizeFolderPath(folderPath) : '',
      title: title.trim() || `${dialect}_query.sql`,
      dialect,
      role,
      sql,
      tags,
      nodeCount,
      edgeCount,
    });

    if (!res.ok || !res.query) {
      if (res.reason === 'limit') {
        setError(
          isEs
            ? 'Alcanzaste el límite de 15 scripts guardados en el plan Free. Actualiza a Pro para repositorio ilimitado.'
            : 'You reached the 15 saved scripts limit on Free. Upgrade to Pro for an unlimited repository.'
        );
        return;
      }
      return;
    }

    onSaved(res.query);
    onClose();
  };

  return (
    <div
      className="sdb-modal-backdrop animate-fade-up"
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
      <div
        onClick={(e) => e.stopPropagation()}
        className="sdb-modal-panel max-w-md"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-sherlock-200 dark:border-[#1E3040] bg-sherlock-50/80 dark:bg-sherlock-950/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sherlock-800 dark:bg-[#2F75A3] text-white flex items-center justify-center shrink-0">
              <Bookmark className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-sherlock-800 dark:text-white">
                {existingQuery ? t('save.titleEdit') : t('save.titleNew')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {dialect.toUpperCase()} · {sql.split(/\r?\n/).length} {t('home.examples.lines')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-sherlock-800 hover:bg-sherlock-100 dark:hover:text-white dark:hover:bg-[#192836] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {existingQuery && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200/80 dark:border-[#223546]">
              <button
                type="button"
                onClick={() => setSaveMode('update')}
                className={`py-1.5 rounded-lg text-[11.5px] font-semibold transition-all ${
                  saveMode === 'update'
                    ? 'bg-white dark:bg-[#192A38] text-sherlock-800 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {t('save.modeUpdate')} (v{existingQuery.version} → v{existingQuery.version + 1})
              </button>
              <button
                type="button"
                onClick={() => setSaveMode('new')}
                className={`py-1.5 rounded-lg text-[11.5px] font-semibold transition-all ${
                  saveMode === 'new'
                    ? 'bg-white dark:bg-[#192A38] text-sherlock-800 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {t('save.modeNew')}
              </button>
            </div>
          )}

          {/* Title */}
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
              {t('save.nameLabel')}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('save.namePlaceholder')}
              className="w-full px-3 py-2 rounded-xl font-mono text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white focus:outline-none"
            />
          </div>

          {/* Project selector + inline new project */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
                {t('save.projectLabel')}
              </label>
              <button
                type="button"
                onClick={() => setCreatingProject((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sherlock-600 hover:text-sherlock-800 dark:text-sky-400 dark:hover:text-sky-300"
              >
                <FolderPlus className="w-3 h-3" />
                <span>{t('repo.newProject')}</span>
              </button>
            </div>

            {creatingProject ? (
              <input
                type="text"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder={t('save.newProjectPlaceholder')}
                autoFocus
                className="w-full px-3 py-2 rounded-xl text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-500 dark:border-sky-400 text-sherlock-800 dark:text-white focus:outline-none"
              />
            ) : (
              <select
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setFolderPath('');
                }}
                className="w-full px-3 py-2 rounded-xl text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white focus:outline-none"
              >
                <option value="">{t('save.noProject')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Subfolder inside project */}
          {(projectId || (creatingProject && newProjectName.trim())) && (
            <div className="space-y-1">
              <label className="flex items-center gap-1 text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
                <Folder className="w-3 h-3" />
                <span>{t('save.folderLabel')}</span>
              </label>
              <input
                type="text"
                list="sherlock-save-folder-suggestions"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder={t('save.folderPlaceholder')}
                className="w-full px-3 py-2 rounded-xl font-mono text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white focus:outline-none"
              />
              <datalist id="sherlock-save-folder-suggestions">
                {availableFolders.map((fp) => (
                  <option key={fp} value={fp} />
                ))}
              </datalist>
            </div>
          )}

          {/* Role */}
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
              {t('save.roleLabel')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ROLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRole(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    role === opt.id
                      ? 'bg-sherlock-800 text-white border-sherlock-800 dark:bg-[#2F75A3] dark:border-[#2F75A3]'
                      : 'bg-sherlock-50 text-slate-600 border-sherlock-200 hover:bg-sherlock-100 dark:bg-sherlock-950 dark:text-slate-300 dark:border-[#243748]'
                  }`}
                >
                  {t(opt.key)}
                </button>
              ))}
            </div>
          </div>

          {/* Tags */}
          <div className="space-y-1">
            <label className="flex items-center gap-1 text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
              <Tag className="w-3 h-3" />
              <span>{t('save.tagsLabel')}</span>
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder={t('save.tagsPlaceholder')}
              className="w-full px-3 py-2 rounded-xl text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-500/40 p-3 text-[11.5px] text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onUpgradeRequested();
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3] shrink-0"
              >
                {t('limit.upgradeCta')}
              </button>
            </div>
          )}

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white hover:bg-sherlock-100 text-sherlock-800 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1F3242] dark:text-slate-300 dark:border-[#2A3F52] transition-colors"
            >
              {t('exp.cancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp-md transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {existingQuery && saveMode === 'update'
                  ? t('save.submitUpdate')
                  : t('save.submitNew')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
