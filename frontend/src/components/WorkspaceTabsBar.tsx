import React from 'react';
import { BookmarkCheck, FileCode2, FolderGit2, FolderTree, Lock, Plus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';

export interface WorkspaceTabSummary {
  id: string;
  title: string;
  dialect: string;
  savedQueryId: string | null;
  isProjectBundle?: boolean;
  hasPendingChanges: boolean;
}

interface WorkspaceTabsBarProps {
  tabs: WorkspaceTabSummary[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
  showExplorerToggle?: boolean;
  isExplorerOpen?: boolean;
  onToggleExplorer?: () => void;
}

const SHORT_DIALECT: Record<string, string> = {
  tsql: 'TSQL',
  oracle: 'ORA',
  postgres: 'PG',
  mysql: 'MYSQL',
  mariadb: 'MARIA',
  snowflake: 'SNOW',
  bigquery: 'BQ',
  duckdb: 'DUCK',
  sqlite: 'SQLITE',
  spark: 'SPARK',
  redshift: 'RS',
  trino: 'TRINO',
};

export const WorkspaceTabsBar: React.FC<WorkspaceTabsBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  showExplorerToggle = false,
  isExplorerOpen = false,
  onToggleExplorer,
}) => {
  const { entitlements } = useAuth();
  const { t } = useI18n();

  const atLimit = tabs.length >= entitlements.maxWorkspaceTabs;

  return (
    <div className="h-8 shrink-0 border-b border-[var(--border)] bg-[var(--surface-raised)]/80 px-2 sm:px-3 flex items-center gap-1 overflow-x-auto scrollbar-thin select-none z-10">
      {showExplorerToggle && onToggleExplorer && (
        <>
          <button
            type="button"
            onClick={onToggleExplorer}
            title={t('repo.explorerHeading')}
            className={`inline-flex items-center gap-1.5 px-2 h-6 rounded-md text-xs font-medium border transition-colors shrink-0 ${
              isExplorerOpen
                ? 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)] shadow-[var(--shadow-xs)]'
                : 'bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]/60 border-transparent'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline text-[11.5px]">{t('repo.explorerHeading')}</span>
          </button>
          <span className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0" />
        </>
      )}
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const shortEngine = SHORT_DIALECT[tab.dialect] || tab.dialect.toUpperCase();

        return (
          <div
            key={tab.id}
            onClick={() => onSelectTab(tab.id)}
            role="tab"
            aria-selected={isActive}
            className={`group inline-flex items-center gap-1.5 pl-2.5 pr-1.5 h-[26px] rounded-md text-xs font-medium cursor-pointer border transition-colors shrink-0 max-w-[230px] ${
              isActive
                ? 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)] shadow-[var(--shadow-xs)]'
                : 'bg-transparent hover:bg-[var(--surface)]/60 text-[var(--ink-muted)] border-transparent'
            }`}
          >
            {tab.isProjectBundle ? (
              <FolderGit2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : tab.savedQueryId ? (
              <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <FileCode2 className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400 shrink-0" />
            )}

            <span className="text-[10px] font-mono text-[var(--ink-muted)] shrink-0">
              {shortEngine}
            </span>

            <span className="truncate font-mono text-[11.5px] font-normal">
              {tab.title || t('tabs.untitled')}
            </span>

            {tab.hasPendingChanges && (
              <span
                title={t('tabs.unsavedChanges')}
                className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400 shrink-0"
              />
            )}

            {tabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                title={t('tabs.closeTab')}
                aria-label={t('tabs.closeTab')}
                className="ml-0.5 p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-300 dark:hover:bg-rose-950/40 transition-colors shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={onNewTab}
        title={`${t('tabs.newTab')} (${tabs.length}/${entitlements.maxWorkspaceTabs})`}
        className={`inline-flex items-center gap-1 px-2 h-6 rounded-md text-[11px] font-semibold transition-colors shrink-0 ${
          atLimit
            ? 'text-slate-400 hover:text-sherlock-700 dark:text-slate-500 dark:hover:text-slate-300'
            : 'text-sherlock-700 hover:bg-white/80 dark:text-sky-300 dark:hover:bg-[#152330]'
        }`}
      >
        {atLimit ? <Lock className="w-3 h-3" /> : <Plus className="w-3.5 h-3.5" />}
        <span className="font-mono text-[10px]">
          {tabs.length}/{entitlements.maxWorkspaceTabs}
        </span>
      </button>
    </div>
  );
};
