import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronDown,
  Crown,
  Database,
  Download,
  FileCode2,
  FileText,
  FileUp,
  FolderGit2,
  Gauge,
  Globe,
  Home,
  LayoutDashboard,
  LogIn,
  LogOut,
  Moon,
  Play,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { isDialectAllowed } from '../config/plans';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { SavedQuery, useRepository } from '../context/RepositoryContext';
import { useTheme } from '../context/ThemeContext';
import { AnalyzeResponse, DialectInfo } from '../types/analysis';
import { useResetCountdown } from '../utils/resetCountdown';

export type AppView = 'home' | 'workspace' | 'repository' | 'examples' | 'docs';

interface TopBarProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  dialects: DialectInfo[];
  selectedDialect: string;
  onSelectDialect: (dialectId: string) => void;
  examplesCount: number;
  onUploadFile: (file: File) => void;
  onAnalyze: () => void;
  onOpenSaveQuery: () => void;
  onOpenSavedQuery: (item: SavedQuery) => void;
  onOpenExport: () => void;
  onOpenLogin: () => void;
  isAnalyzing: boolean;
  canAnalyze?: boolean;
  hasPendingChanges?: boolean;
  isSavedClean?: boolean;
  savedVersion?: number | null;
  analysis: AnalyzeResponse | null;
  currentFilename: string | null;
}

const PLAN_BADGE_STYLE: Record<string, string> = {
  free: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  pro: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/40',
  enterprise:
    'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40',
};

const iconBtn =
  'inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-sherlock-800 hover:bg-sherlock-100/80 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#1A2B39] transition-colors';

const toolBtn =
  'inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-xs font-medium text-sherlock-700 hover:bg-sherlock-100/80 dark:text-slate-300 dark:hover:bg-[#1A2B39] dark:hover:text-white transition-colors';

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onChangeView,
  dialects,
  selectedDialect,
  onSelectDialect,
  examplesCount,
  onUploadFile,
  onAnalyze,
  onOpenSaveQuery,
  onOpenSavedQuery,
  onOpenExport,
  onOpenLogin,
  isAnalyzing,
  canAnalyze = true,
  hasPendingChanges = false,
  isSavedClean = false,
  savedVersion = null,
  analysis,
  currentFilename,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const { isDark, toggleTheme } = useTheme();
  const { locale, setLocale, detectedRegion, t } = useI18n();
  const {
    user,
    currentPlan,
    entitlements,
    remainingAnalyses,
    nextResetUtcIso,
    signOut,
  } = useAuth();
  const { queries, projects, deleteQuery } = useRepository();
  const resetCountdown = useResetCountdown(nextResetUtcIso);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
      if (historyRef.current && !historyRef.current.contains(e.target as Node)) {
        setHistoryOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  const navItems: { id: AppView; label: string; icon: React.ElementType; badge?: string }[] = [
    { id: 'home', label: t('nav.home'), icon: Home },
    { id: 'workspace', label: t('nav.workspace'), icon: LayoutDashboard },
    {
      id: 'repository',
      label: t('nav.repository'),
      icon: FolderGit2,
      badge: queries.length > 0 ? String(queries.length) : undefined,
    },
    {
      id: 'examples',
      label: t('nav.examples'),
      icon: BookOpen,
      badge: examplesCount > 0 ? String(examplesCount) : undefined,
    },
    { id: 'docs', label: t('nav.docs'), icon: FileText },
  ];

  const initials = user
    ? user.name
        .split(' ')
        .map((p) => p[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : '';

  const isWorkspace = activeView === 'workspace';
  const quotaLimited = entitlements.maxAnalysesPerDay !== null && remainingAnalyses !== null;

  return (
    <>
      {/* ───────── Primary navigation bar ───────── */}
      <header className="relative h-14 shrink-0 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md px-2.5 sm:px-4 lg:px-6 grid grid-cols-[auto_1fr_auto] items-center gap-1.5 sm:gap-4 select-none z-30 transition-colors duration-150">
        {/* Brand (compact mark on < lg to prevent 375px & 768px squeezing) */}
        <button
          type="button"
          onClick={() => onChangeView('home')}
          className="flex items-center justify-center shrink-0 h-9 w-9 lg:w-auto focus:outline-none hover:opacity-85 transition-opacity"
          title="Sherlock DB"
        >
          <img
            src={isDark ? '/logo-mark-dark.png' : '/logo-mark-light.png'}
            alt="Sherlock DB"
            className="h-7 w-7 lg:hidden object-contain"
          />
          <img
            src={isDark ? '/logo-dark.png' : '/logo-light.png'}
            alt="Sherlock DB"
            className="hidden lg:block h-7 w-auto object-contain"
          />
        </button>

        {/* Centered nav — hidden on phone (< md); iPads/tablets and desktops see full navigation */}
        <nav aria-label="Main navigation" className="hidden md:flex items-center justify-center gap-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                aria-label={item.label}
                title={item.label}
                className={`relative inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 h-14 min-w-[38px] sm:min-w-[44px] text-[13px] font-medium whitespace-nowrap focus:outline-none transition-colors ${
                  isActive
                    ? 'text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-sherlock-600 dark:text-sky-400' : ''
                  }`}
                />
                <span className="hidden lg:inline">{item.label}</span>
                {item.id === 'workspace' && analysis && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                )}
                {item.badge && (
                  <span className="hidden lg:inline text-[11px] font-medium tabular-nums text-[var(--ink-muted)]">
                    {item.badge}
                  </span>
                )}
                {isActive && (
                  <span className="absolute left-3 right-3 bottom-0 h-[1.5px] rounded-full bg-[var(--accent)]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right cluster */}
        <div className="flex items-center justify-end gap-0.5 sm:gap-1 shrink-0 col-start-3">
          <button
            type="button"
            onClick={() => setLocale(locale === 'es' ? 'en' : 'es')}
            title={`${t('nav.language')} (${detectedRegion})`}
            aria-label={t('nav.language')}
            className={`${iconBtn} w-auto px-1.5 sm:px-2 gap-1 text-xs font-medium uppercase whitespace-nowrap`}
          >
            <Globe className="w-4 h-4" />
            <span>{locale}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={isDark}
            aria-label={isDark ? t('nav.toggleLight') : t('nav.toggleDark')}
            title={isDark ? t('nav.toggleLight') : t('nav.toggleDark')}
            className={iconBtn}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <span className="hidden sm:block w-px h-5 mx-1 bg-sherlock-200 dark:bg-[#243748]" />

          {user ? (
            <div className="relative hidden md:block" ref={menuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 pl-1 pr-2 h-9 rounded-full hover:bg-sherlock-100/80 dark:hover:bg-[#1A2B39] transition-colors"
                title={user.email}
              >
                <span className="w-7 h-7 rounded-full bg-gradient-to-br from-sherlock-700 to-sherlock-500 dark:from-[#2F75A3] dark:to-[#4FA3D6] text-white text-[10px] font-bold flex items-center justify-center shrink-0 ring-2 ring-white dark:ring-sherlock-900">
                  {initials}
                </span>
                <span
                  className={`hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold uppercase border ${
                    PLAN_BADGE_STYLE[user.plan] || PLAN_BADGE_STYLE.free
                  }`}
                >
                  {user.plan !== 'free' && <Crown className="w-2.5 h-2.5" />}
                  {user.plan}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl border border-sherlock-200 dark:border-[#24384A] bg-white dark:bg-[#0F1820] shadow-corp-lg py-1.5 z-50 animate-fade-up">
                  <div className="px-3.5 py-2.5 border-b border-sherlock-100 dark:border-[#1E3040]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-sherlock-800 dark:text-white truncate">
                        {user.name}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border shrink-0 ${
                          PLAN_BADGE_STYLE[user.plan] || PLAN_BADGE_STYLE.free
                        }`}
                      >
                        {user.plan}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {user.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      signOut();
                      setUserMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('nav.signOut')}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={onOpenLogin}
                className="hidden md:inline-flex items-center justify-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold whitespace-nowrap text-sherlock-700 hover:bg-sherlock-100/80 dark:text-slate-200 dark:hover:bg-[#1A2B39] transition-colors"
                aria-label={t('nav.signIn')}
              >
                <LogIn className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('nav.signIn')}</span>
              </button>
              {!isWorkspace && (
                <button
                  type="button"
                  onClick={() => onChangeView('workspace')}
                  className="hidden lg:inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg text-xs font-semibold whitespace-nowrap bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp transition-colors"
                >
                  <span>{t('nav.openWorkspace')}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* ───────── Workspace tool strip (only in Workspace, hidden on mobile) ───────── */}
      {isWorkspace && (
        <div className="hidden md:flex h-11 shrink-0 border-b border-[var(--border)] bg-[var(--bg)] px-4 lg:px-6 items-center justify-between gap-3 select-none z-20 transition-colors duration-150">
          {/* Left: engine + current file */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-lg bg-white dark:bg-[#121D27] border border-sherlock-200 dark:border-[#253849]">
              <Database className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400 shrink-0" />
              <select
                aria-label="Database engine"
                value={selectedDialect}
                onChange={(e) => onSelectDialect(e.target.value)}
                className="bg-transparent text-xs font-semibold text-sherlock-800 dark:text-slate-100 focus:outline-none cursor-pointer pr-1 max-w-[170px]"
              >
                {dialects.map((d) => {
                  const allowed = isDialectAllowed(currentPlan, d.id);
                  const freeUnlock = !user && !allowed && isDialectAllowed('free', d.id);
                  return (
                    <option
                      key={d.id}
                      value={d.id}
                      className="bg-white dark:bg-sherlock-900 text-sherlock-800 dark:text-slate-100"
                    >
                      {allowed ? d.name : `🔒 ${d.name} (${freeUnlock ? 'Free' : 'Pro'})`}
                    </option>
                  );
                })}
              </select>
            </div>

            {currentFilename && (
              <div className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                <FileCode2 className="w-3.5 h-3.5 text-sherlock-600 dark:text-sherlock-400 shrink-0" />
                <span className="truncate max-w-[220px] font-mono font-medium text-sherlock-700 dark:text-slate-300">
                  {currentFilename}
                </span>
              </div>
            )}
          </div>

          {/* Right: tools + primary action */}
          <div className="flex items-center gap-1">
            {quotaLimited && (
              <div
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg font-mono text-[11px] font-semibold transition-colors ${
                  remainingAnalyses === 0
                    ? 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-500/15'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
                title={resetCountdown ? `${t('limit.resetIn')} ${resetCountdown} (UTC)` : undefined}
              >
                <Gauge className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {remainingAnalyses}/{entitlements.maxAnalysesPerDay}
                </span>
                {resetCountdown && (
                  <span className="hidden lg:inline text-[10px] opacity-80 font-normal border-l border-current/20 pl-1.5 tabular-nums">
                    {t('limit.resetIn')} {resetCountdown}
                  </span>
                )}
              </div>
            )}

            {user && (
              <div className="relative" ref={historyRef}>
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  className={toolBtn}
                  title={t('nav.myQueries')}
                >
                  <FolderGit2 className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{t('nav.myQueries')}</span>
                  {queries.length > 0 && (
                    <span className="font-mono text-[10px] px-1 rounded bg-sherlock-200/70 dark:bg-[#223546]">
                      {queries.length}
                    </span>
                  )}
                </button>

                {historyOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-xl border border-sherlock-200 dark:border-[#24384A] bg-white dark:bg-[#0F1820] shadow-corp-lg overflow-hidden z-50 animate-fade-up">
                    <div className="px-3.5 py-2.5 border-b border-sherlock-100 dark:border-[#1E3040] flex items-center justify-between">
                      <span className="text-xs font-bold text-sherlock-800 dark:text-white">
                        {t('nav.myQueries')}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {entitlements.maxSavedQueries === null
                          ? `${queries.length}/∞`
                          : `${queries.length}/${entitlements.maxSavedQueries}`}
                      </span>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-sherlock-100 dark:divide-[#1B2B38]">
                      {queries.length === 0 ? (
                        <p className="p-4 text-xs text-slate-400 text-center">
                          {t('repo.emptyTitle')}
                        </p>
                      ) : (
                        queries.slice(0, 12).map((item) => {
                          const pName = item.projectId
                            ? projects.find((p) => p.id === item.projectId)?.name
                            : null;
                          return (
                            <div
                              key={item.id}
                              className="px-3.5 py-2.5 hover:bg-sherlock-50 dark:hover:bg-[#162430] flex items-center justify-between gap-2 transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenSavedQuery(item);
                                  setHistoryOpen(false);
                                }}
                                className="min-w-0 text-left flex-1"
                              >
                                <div className="text-xs font-mono font-semibold text-sherlock-800 dark:text-white truncate">
                                  {item.title}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                                  {item.dialect.toUpperCase()} · v{item.version}
                                  {pName ? ` · ${pName}${item.folderPath ? `/${item.folderPath}` : ''}` : ''}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteQuery(item.id)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                                aria-label="Remove"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryOpen(false);
                        onChangeView('repository');
                      }}
                      className="w-full px-3.5 py-2 text-center text-[11px] font-semibold text-sherlock-700 hover:bg-sherlock-50 dark:text-sky-300 dark:hover:bg-[#162430] border-t border-sherlock-100 dark:border-[#1E3040] transition-colors"
                    >
                      {t('repo.viewAllRepo')}
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onOpenSaveQuery}
              disabled={!canAnalyze}
              className={`${toolBtn} disabled:opacity-40 disabled:cursor-not-allowed ${
                isSavedClean
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : ''
              }`}
              title={t('nav.saveQuery')}
            >
              {isSavedClean ? (
                <>
                  <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden xl:inline">
                    {t('nav.saved')}
                    {savedVersion ? ` (v${savedVersion})` : ''}
                  </span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{t('nav.saveQuery')}</span>
                </>
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".sql,.ddl,.dml,.prc,.fnc,.pkb,.pks,.vw,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={toolBtn}
              title={t('nav.uploadSql')}
            >
              <FileUp className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{t('nav.uploadSql')}</span>
            </button>

            {analysis && analysis.nodes.length > 0 && (
              <button
                type="button"
                onClick={onOpenExport}
                className={toolBtn}
                title={t('nav.export')}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{t('nav.export')}</span>
              </button>
            )}

            <span className="w-px h-5 mx-1.5 bg-sherlock-200 dark:bg-[#243748]" />

            <button
              type="button"
              onClick={onAnalyze}
              disabled={isAnalyzing || !canAnalyze}
              className="relative inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              title={hasPendingChanges ? t('nav.pendingChanges') : 'Ctrl + Enter'}
            >
              {hasPendingChanges && !isAnalyzing && (
                <span
                  className="w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white dark:ring-[#0E171F] animate-pulse shrink-0"
                  aria-hidden="true"
                />
              )}
              {isAnalyzing ? (
                <>
                  <Sparkles className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('nav.analyzing')}</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{t('nav.analyzeSql')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
