import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Layers, PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import {
  analyzeSqlCode,
  decodeSqlFileText,
  fetchDialects,
  fetchExamples,
} from './api/client';
import { DiagramCanvas } from './components/DiagramCanvas';
import { DocumentationView } from './components/DocumentationView';
import { ExamplesGalleryView } from './components/ExamplesGalleryView';
import { ExportModal } from './components/ExportModal';
import { HoverTooltip } from './components/HoverTooltip';
import { LandingView } from './components/LandingView';
import { LoginModal } from './components/LoginModal';
import { RepositoryView } from './components/RepositoryView';
import { SaveQueryModal } from './components/SaveQueryModal';
import { SqlCodeEditor } from './components/SqlCodeEditor';
import { SummaryPanel } from './components/SummaryPanel';
import { AppView, TopBar } from './components/TopBar';
import { WorkspaceRepoSidebar } from './components/WorkspaceRepoSidebar';
import { WorkspaceTabsBar, WorkspaceTabSummary } from './components/WorkspaceTabsBar';
import { isDialectAllowed } from './config/plans';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider, useI18n } from './context/I18nContext';
import {
  RepositoryProvider,
  SavedQuery,
  useRepository,
} from './context/RepositoryContext';
import { ThemeProvider } from './context/ThemeContext';
import {
  AnalyzeResponse,
  DialectInfo,
  HoverInspectorInfo,
  SampleQuery,
  SourceLocation,
} from './types/analysis';
import { DiagramExportContext } from './utils/diagramExporter';
import { useResetCountdown } from './utils/resetCountdown';

const FALLBACK_DIALECTS: DialectInfo[] = [
  {
    id: 'tsql',
    name: 'SQL Server (T-SQL)',
    vendor: 'Microsoft',
    sqlglot_dialect: 'tsql',
    description: 'Microsoft SQL Server & Azure SQL static analyzer',
    features: ['Linked Servers', '#Temp', 'SPs'],
  },
  {
    id: 'oracle',
    name: 'Oracle Database (PL/SQL)',
    vendor: 'Oracle',
    sqlglot_dialect: 'oracle',
    description: 'Oracle SQL & PL/SQL static analyzer',
    features: ['@dblink', 'PL/SQL', 'MERGE'],
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    vendor: 'PostgreSQL',
    sqlglot_dialect: 'postgres',
    description: 'PostgreSQL static analyzer',
    features: ['PL/pgSQL $$', 'FDW', 'LATERAL'],
  },
  {
    id: 'mysql',
    name: 'MySQL',
    vendor: 'Oracle / MySQL',
    sqlglot_dialect: 'mysql',
    description: 'MySQL static analyzer',
    features: ['DELIMITER', 'FEDERATED', 'CTEs'],
  },
];

interface WorkspaceTab {
  id: string;
  title: string;
  dialect: string;
  sql: string;
  savedQueryId: string | null;
  projectId: string | null;
  isProjectBundle?: boolean;
  isShowcaseExample?: boolean;
  analysis: AnalyzeResponse | null;
  lastAnalyzed: { sql: string; dialect: string } | null;
}

const INITIAL_TAB_ID = 'tab_initial';
const WORKSPACE_SESSION_PREFIX = 'sherlock-db-workspace-session-v1';
const REPO_SIDEBAR_OPEN_KEY = 'sherlock-db-ws-repo-sidebar-v1';
const VALID_VIEWS: AppView[] = ['home', 'workspace', 'repository', 'examples', 'docs'];

interface PersistedWorkspaceSession {
  activeTabId: string;
  tabs: Omit<WorkspaceTab, 'analysis' | 'lastAnalyzed'>[];
}

function readPersistedWorkspace(userId: string): { tabs: WorkspaceTab[]; activeTabId: string } | null {
  try {
    const raw = localStorage.getItem(`${WORKSPACE_SESSION_PREFIX}:${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceSession>;
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    const restored: WorkspaceTab[] = parsed.tabs
      .filter((tb) => tb && typeof tb.id === 'string' && typeof tb.dialect === 'string')
      .map((tb) => ({
        id: tb.id,
        title: typeof tb.title === 'string' ? tb.title : '',
        dialect: tb.dialect,
        sql: typeof tb.sql === 'string' ? tb.sql : '',
        savedQueryId: tb.savedQueryId ?? null,
        projectId: tb.projectId ?? null,
        isProjectBundle: Boolean(tb.isProjectBundle),
        isShowcaseExample: Boolean(tb.isShowcaseExample),
        analysis: null,
        lastAnalyzed: null,
      }));
    if (restored.length === 0) return null;
    const activeId =
      parsed.activeTabId && restored.some((tb) => tb.id === parsed.activeTabId)
        ? parsed.activeTabId
        : restored[0].id;
    return { tabs: restored, activeTabId: activeId };
  } catch {
    return null;
  }
}

function writePersistedWorkspace(userId: string, tabs: WorkspaceTab[], activeTabId: string) {
  try {
    const payload: PersistedWorkspaceSession = {
      activeTabId,
      tabs: tabs.map((tb) => ({
        id: tb.id,
        title: tb.title,
        dialect: tb.dialect,
        sql: tb.sql,
        savedQueryId: tb.savedQueryId,
        projectId: tb.projectId,
        isProjectBundle: tb.isProjectBundle,
        isShowcaseExample: tb.isShowcaseExample,
      })),
    };
    localStorage.setItem(`${WORKSPACE_SESSION_PREFIX}:${userId}`, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

function makeBlankTab(dialect = 'tsql'): WorkspaceTab {
  return {
    id: makeTabId(),
    title: '',
    dialect,
    sql: '',
    savedQueryId: null,
    projectId: null,
    analysis: null,
    lastAnalyzed: null,
  };
}

function readViewFromHash(): AppView {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return VALID_VIEWS.includes(raw as AppView) ? (raw as AppView) : 'home';
}

function viewToHash(view: AppView): string {
  return view === 'home' ? '#/' : `#/${view}`;
}

function makeTabId(): string {
  return `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

const AppWorkspace: React.FC = () => {
  const {
    user,
    currentPlan,
    entitlements,
    remainingAnalyses,
    nextResetUtcIso,
    recordAnalysisUsage,
    saveToHistory,
  } = useAuth();
  const resetCountdown = useResetCountdown(nextResetUtcIso);
  const { projects, queries, buildProjectUnifiedSql } = useRepository();
  const { locale, t } = useI18n();
  const isEs = locale === 'es';

  const [activeView, setActiveView] = useState<AppView>(() => readViewFromHash());
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  const isPopStateRef = useRef(false);

  // Track phone viewport (< 768px) — iPads/tablets (>= 768px) and desktops get full app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const effectiveView: AppView = isMobile ? 'home' : activeView;
  const [dialects, setDialects] = useState<DialectInfo[]>(FALLBACK_DIALECTS);
  const [examples, setExamples] = useState<SampleQuery[]>([]);

  const [tabs, setTabs] = useState<WorkspaceTab[]>([
    {
      id: INITIAL_TAB_ID,
      title: '',
      dialect: 'tsql',
      sql: '',
      savedQueryId: null,
      projectId: null,
      analysis: null,
      lastAnalyzed: null,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(INITIAL_TAB_ID);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [limitBanner, setLimitBanner] = useState<{
    message: string;
    requireAuth?: boolean;
  } | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusRequestSeq, setFocusRequestSeq] = useState<number>(0);
  const [highlightedLocation, setHighlightedLocation] = useState<SourceLocation | null>(null);
  const [highlightSeq, setHighlightSeq] = useState<number>(0);
  const [hoverInfo, setHoverInfo] = useState<HoverInspectorInfo | null>(null);

  // Collapsible side panels, Diagram Fullscreen & Modal state
  const [isRepoSidebarOpen, setIsRepoSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REPO_SIDEBAR_OPEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isSqlCollapsed, setIsSqlCollapsed] = useState<boolean>(false);
  const [isSummaryCollapsed, setIsSummaryCollapsed] = useState<boolean>(true);
  const [isDiagramFullscreen, setIsDiagramFullscreen] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(REPO_SIDEBAR_OPEN_KEY, isRepoSidebarOpen ? '1' : '0');
    } catch {
      // ignore
    }
  }, [isRepoSidebarOpen]);
  // Single active modal state — guarantees zero nested dialogs
  const [activeModal, setActiveModal] = useState<'login' | 'export' | 'saveQuery' | null>(null);
  const [exportContext, setExportContext] = useState<DiagramExportContext | null>(null);

  // Resizable panel widths (%)
  const [leftWidthPct, setLeftWidthPct] = useState<number>(29);
  const [rightWidthPct, setRightWidthPct] = useState<number>(25);
  const draggingDivider = useRef<'left' | 'right' | null>(null);

  // Track unique scripts already charged in this session so re-analyzing or switching engines never double-charges
  const chargedScriptsRef = useRef<Set<string>>(new Set());
  const prevUserIdRef = useRef<string | null>(user?.id ?? null);

  // Sync browser Back / Forward buttons with activeView using URL hash history
  useEffect(() => {
    const initialView = readViewFromHash();
    window.history.replaceState({ view: initialView }, '', viewToHash(initialView));

    const handlePopState = () => {
      const nextView = readViewFromHash();
      isPopStateRef.current = true;
      setHoverInfo(null);
      setActiveModal(null);
      setIsDiagramFullscreen(false);
      setActiveView(nextView);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (activeView !== 'workspace') {
      setHoverInfo(null);
    }
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const targetHash = viewToHash(activeView);
    if (window.location.hash !== targetHash) {
      window.history.pushState({ view: activeView }, '', targetHash);
    }
  }, [activeView]);

  // Persist workspace tabs for logged-in users so their last session restores seamlessly
  useEffect(() => {
    if (!user) return;
    writePersistedWorkspace(user.id, tabs, activeTabId);
  }, [user, tabs, activeTabId]);

  // Restore or reset workspace tabs when signing in, signing out, or switching accounts
  useEffect(() => {
    const prevUserId = prevUserIdRef.current;
    const currentUserId = user?.id ?? null;

    if (prevUserId !== currentUserId) {
      chargedScriptsRef.current = new Set();
      setSelectedNodeId(null);
      setHighlightedLocation(null);
      setHoverInfo(null);
      setErrorBanner(null);
      setLimitBanner(null);
      setActiveModal((m) => (m === 'saveQuery' || m === 'export' ? null : m));

      if (currentUserId !== null) {
        // Signed in or switched to a logged-in account: restore persisted session or start clean
        const restored = readPersistedWorkspace(currentUserId);
        if (restored) {
          setTabs(restored.tabs);
          setActiveTabId(restored.activeTabId);
          const activeRestored =
            restored.tabs.find((tb) => tb.id === restored.activeTabId) || restored.tabs[0];
          if (activeRestored && activeRestored.sql.trim()) {
            analyzeSqlCode(activeRestored.sql, activeRestored.dialect, activeRestored.title || null)
              .then((res) => {
                setTabs((prev) =>
                  prev.map((tb) =>
                    tb.id === activeRestored.id
                      ? {
                          ...tb,
                          analysis: res,
                          lastAnalyzed: {
                            sql: activeRestored.sql.trim(),
                            dialect: activeRestored.dialect,
                          },
                        }
                      : tb
                  )
                );
              })
              .catch(() => {});
          }
        } else if (prevUserId !== null) {
          // Switched from Account A to fresh Account B -> clean empty workspace
          const blank = makeBlankTab();
          setTabs([blank]);
          setActiveTabId(blank.id);
        } else {
          // Guest -> fresh logged-in user: drop showcase example so workspace starts clean,
          // but preserve any custom SQL the user had already pasted as a guest.
          setTabs((prev) => {
            const customTabs = prev.filter((tb) => !tb.isShowcaseExample && tb.sql.trim().length > 0);
            if (customTabs.length > 0) {
              setActiveTabId(customTabs[0].id);
              return customTabs;
            }
            const blank = makeBlankTab();
            setActiveTabId(blank.id);
            return [blank];
          });
        }
      } else if (prevUserId !== null) {
        // Signed out back to guest: strip account-owned tabs
        setTabs((prev) => {
          const nonAccountTabs = prev.filter(
            (tb) => !tb.savedQueryId && !tb.projectId && !tb.isProjectBundle
          );
          if (nonAccountTabs.length > 0) {
            const limited = [nonAccountTabs[0]];
            setActiveTabId(limited[0].id);
            return limited;
          }
          const blank = makeBlankTab();
          setActiveTabId(blank.id);
          return [blank];
        });
      }

      prevUserIdRef.current = currentUserId;
    }
  }, [user?.id]);

  const activeTab = useMemo(
    () => tabs.find((tb) => tb.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const selectedDialect = activeTab.dialect;
  const sqlText = activeTab.sql;
  const currentFilename = activeTab.title || null;
  const analysis = activeTab.analysis;

  const existingSavedQuery = useMemo(
    () =>
      activeTab.savedQueryId
        ? queries.find((q) => q.id === activeTab.savedQueryId) || null
        : null,
    [activeTab.savedQueryId, queries]
  );

  const isSavedClean = Boolean(
    existingSavedQuery &&
      existingSavedQuery.sql.trim() === sqlText.trim() &&
      existingSavedQuery.dialect === selectedDialect
  );

  const updateTab = useCallback(
    (tabId: string, updater: (prev: WorkspaceTab) => WorkspaceTab) => {
      setTabs((prev) => prev.map((tb) => (tb.id === tabId ? updater(tb) : tb)));
    },
    []
  );

  const getDialectLimitBanner = useCallback(
    (dialectId: string) => {
      const dName =
        dialects.find((d) => d.id.toLowerCase() === dialectId.toLowerCase())?.name ||
        dialectId.toUpperCase();
      const unlockedOnFree = !user && isDialectAllowed('free', dialectId);
      return {
        message: unlockedOnFree
          ? isEs
            ? `El motor ${dName} se desbloquea gratis al iniciar sesión o crear tu cuenta.`
            : `${dName} is unlocked for free when you sign in or create an account.`
          : isEs
          ? `El motor ${dName} está disponible en los planes Pro y Enterprise.`
          : `${dName} is available on Pro and Enterprise plans.`,
        requireAuth: !user,
      };
    },
    [dialects, isEs, user]
  );

  const runAnalysis = useCallback(
    async (
      sqlToRun: string,
      dialectId: string,
      fname?: string | null,
      options?: { silentQuota?: boolean; saveHistoryOnly?: boolean; targetTabId?: string }
    ) => {
      const normalizedSql = sqlToRun.trim();
      if (!normalizedSql) return;

      const tabId = options?.targetTabId || activeTab.id;
      const isShowcaseSql = examples.some((ex) => ex.sql.trim() === normalizedSql);
      const isSavedRepoSql = queries.some((q) => q.sql.trim() === normalizedSql);
      const shouldChargeQuota =
        !options?.silentQuota &&
        !isShowcaseSql &&
        !isSavedRepoSql &&
        !chargedScriptsRef.current.has(normalizedSql);

      if (!options?.silentQuota) {
        if (!isDialectAllowed(currentPlan, dialectId)) {
          setLimitBanner(getDialectLimitBanner(dialectId));
          return;
        }
        const lineCount = sqlToRun.split(/\r?\n/).length;
        if (
          !isShowcaseSql &&
          entitlements.maxLinesPerScript !== null &&
          lineCount > entitlements.maxLinesPerScript
        ) {
          setLimitBanner({
            message: isEs
              ? `Tu plan permite hasta ${entitlements.maxLinesPerScript} líneas por script (actual: ${lineCount}).`
              : `Your plan allows up to ${entitlements.maxLinesPerScript} lines per script (current: ${lineCount}).`,
            requireAuth: !user,
          });
          return;
        }
        if (shouldChargeQuota && remainingAnalyses !== null && remainingAnalyses <= 0) {
          setLimitBanner({
            message: isEs
              ? `Alcanzaste el límite diario de ${entitlements.maxAnalysesPerDay} análisis de tu plan.`
              : `You reached your daily limit of ${entitlements.maxAnalysesPerDay} analyses.`,
            requireAuth: !user,
          });
          return;
        }
      }

      setIsAnalyzing(true);
      setHoverInfo(null);
      setErrorBanner(null);
      setLimitBanner(null);
      try {
        const res = await analyzeSqlCode(sqlToRun, dialectId, fname);
        updateTab(tabId, (prev) => ({
          ...prev,
          analysis: res,
          lastAnalyzed: { sql: normalizedSql, dialect: dialectId },
        }));
        setSelectedNodeId(null);
        setHighlightedLocation(null);
        if (shouldChargeQuota) {
          chargedScriptsRef.current.add(normalizedSql);
          recordAnalysisUsage();
        }
        if ((!options?.silentQuota || options?.saveHistoryOnly) && !isShowcaseSql) {
          saveToHistory({
            title: fname || `${dialectId.toUpperCase()} script`,
            dialect: dialectId,
            sql: sqlToRun,
            nodeCount: res.nodes.length,
          });
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : isEs
            ? 'Error inesperado al analizar SQL.'
            : 'Unexpected error while analyzing SQL.'
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      activeTab.id,
      currentPlan,
      entitlements.maxAnalysesPerDay,
      entitlements.maxLinesPerScript,
      examples,
      getDialectLimitBanner,
      isEs,
      queries,
      recordAnalysisUsage,
      remainingAnalyses,
      saveToHistory,
      updateTab,
      user,
    ]
  );

  // Initial load: run ONCE on mount.
  // - Guests get the showcase example automatically for an instant demo.
  // - Logged-in users restore their previous Workspace session (or get a clean empty state).
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [dList, exList] = await Promise.all([fetchDialects(), fetchExamples()]);
        if (!mounted) return;
        if (dList.length > 0) setDialects(dList);
        setExamples(exList);

        if (user) {
          const restored = readPersistedWorkspace(user.id);
          if (restored) {
            setTabs(restored.tabs);
            setActiveTabId(restored.activeTabId);
            const activeRestored =
              restored.tabs.find((tb) => tb.id === restored.activeTabId) || restored.tabs[0];
            if (activeRestored && activeRestored.sql.trim()) {
              setIsAnalyzing(true);
              try {
                const res = await analyzeSqlCode(
                  activeRestored.sql,
                  activeRestored.dialect,
                  activeRestored.title || null
                );
                if (!mounted) return;
                setTabs((prev) =>
                  prev.map((tb) =>
                    tb.id === activeRestored.id
                      ? {
                          ...tb,
                          analysis: res,
                          lastAnalyzed: {
                            sql: activeRestored.sql.trim(),
                            dialect: activeRestored.dialect,
                          },
                        }
                      : tb
                  )
                );
              } catch {
                // ignore background restore error
              } finally {
                if (mounted) setIsAnalyzing(false);
              }
            }
          }
          return;
        }

        if (exList.length > 0) {
          const initial = exList[0];
          const initialFname = `${initial.id}.sql`;
          setTabs([
            {
              id: INITIAL_TAB_ID,
              title: initialFname,
              dialect: initial.dialect,
              sql: initial.sql,
              savedQueryId: null,
              projectId: null,
              isShowcaseExample: true,
              analysis: null,
              lastAnalyzed: null,
            },
          ]);
          setIsAnalyzing(true);
          try {
            const res = await analyzeSqlCode(initial.sql, initial.dialect, initialFname);
            if (!mounted) return;
            setTabs((prev) =>
              prev.map((tb) =>
                tb.id === INITIAL_TAB_ID
                  ? {
                      ...tb,
                      analysis: res,
                      lastAnalyzed: { sql: initial.sql.trim(), dialect: initial.dialect },
                    }
                  : tb
              )
            );
          } catch (err) {
            if (mounted) {
              setErrorBanner(
                err instanceof Error ? err.message : 'Error inesperado al analizar SQL.'
              );
            }
          } finally {
            if (mounted) setIsAnalyzing(false);
          }
        }
      } catch (err) {
        if (mounted) {
          setErrorBanner(
            err instanceof Error
              ? err.message
              : 'No se pudo conectar con el motor de análisis estático.'
          );
        }
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle diagram fullscreen (syncing with Browser Fullscreen API when available)
  const toggleDiagramFullscreen = useCallback(async () => {
    setHoverInfo(null);
    setIsDiagramFullscreen((prev) => {
      const next = !prev;
      if (next) {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      } else {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
      return next;
    });
  }, []);

  // Sync Escape / Browser fullscreenchange & 'F' shortcut
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsDiagramFullscreen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest('.cm-editor')));

      if (e.key === 'Escape') {
        if (activeModal) {
          setActiveModal(null);
          return;
        }
        if (isDiagramFullscreen) {
          if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          }
          setIsDiagramFullscreen(false);
          return;
        }
      }

      if (
        (e.key === 'f' || e.key === 'F') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isEditingText &&
        activeView === 'workspace'
      ) {
        e.preventDefault();
        toggleDiagramFullscreen();
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeModal, activeView, isDiagramFullscreen, toggleDiagramFullscreen]);

  const handleSelectTab = useCallback((tabId: string) => {
    setHoverInfo(null);
    setSelectedNodeId(null);
    setHighlightedLocation(null);
    setActiveTabId(tabId);
  }, []);

  const handleNewTab = useCallback(
    (presetProjectId?: string | null) => {
      setHoverInfo(null);
      setActiveView('workspace');

      if (tabs.length >= entitlements.maxWorkspaceTabs) {
        setLimitBanner({
          message: !user
            ? isEs
              ? 'Crea una cuenta gratuita para trabajar con hasta 3 pestañas SQL simultáneas (o 12 en Pro).'
              : 'Create a free account to work with up to 3 simultaneous SQL tabs (or 12 on Pro).'
            : isEs
            ? `Tu plan permite hasta ${entitlements.maxWorkspaceTabs} pestañas abiertas en simultáneo. Cierra una pestaña o actualiza a Pro.`
            : `Your plan allows up to ${entitlements.maxWorkspaceTabs} open tabs at once. Close a tab or upgrade to Pro.`,
          requireAuth: !user,
        });
        return;
      }

      const proj = presetProjectId ? projects.find((p) => p.id === presetProjectId) : null;
      const defaultEngine =
        proj && isDialectAllowed(currentPlan, proj.defaultDialect)
          ? proj.defaultDialect
          : isDialectAllowed(currentPlan, selectedDialect)
          ? selectedDialect
          : 'tsql';

      const newTab: WorkspaceTab = {
        id: makeTabId(),
        title: '',
        dialect: defaultEngine,
        sql: '',
        savedQueryId: null,
        projectId: presetProjectId ?? null,
        analysis: null,
        lastAnalyzed: null,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
      setSelectedNodeId(null);
      setHighlightedLocation(null);
      setIsSqlCollapsed(false);
    },
    [currentPlan, entitlements.maxWorkspaceTabs, isEs, projects, selectedDialect, tabs.length, user]
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setHoverInfo(null);
      setTabs((prev) => {
        if (prev.length <= 1) {
          return [
            {
              ...prev[0],
              title: '',
              sql: '',
              savedQueryId: null,
              projectId: null,
              isShowcaseExample: false,
              isProjectBundle: false,
              analysis: null,
              lastAnalyzed: null,
            },
          ];
        }
        const idx = prev.findIndex((tb) => tb.id === tabId);
        const next = prev.filter((tb) => tb.id !== tabId);
        if (tabId === activeTabId) {
          const fallback = next[Math.max(0, idx - 1)] || next[0];
          setActiveTabId(fallback.id);
          setSelectedNodeId(null);
          setHighlightedLocation(null);
        }
        return next;
      });
    },
    [activeTabId]
  );

  const handleSqlChange = useCallback(
    (nextSql: string) => {
      updateTab(activeTab.id, (prev) => {
        const wasExample = Boolean(prev.isShowcaseExample && nextSql.trim() !== prev.sql.trim());
        return {
          ...prev,
          sql: nextSql,
          isShowcaseExample: wasExample ? false : prev.isShowcaseExample,
          title: wasExample ? '' : prev.title,
        };
      });
    },
    [activeTab.id, updateTab]
  );

  const handleClearWorkspace = useCallback(() => {
    updateTab(activeTab.id, (prev) => ({
      ...prev,
      title: '',
      sql: '',
      savedQueryId: null,
      isShowcaseExample: false,
      isProjectBundle: false,
      analysis: null,
      lastAnalyzed: null,
    }));
    setSelectedNodeId(null);
    setHighlightedLocation(null);
    setHoverInfo(null);
    setErrorBanner(null);
    setLimitBanner(null);
    setIsSqlCollapsed(false);
  }, [activeTab.id, updateTab]);

  const handleSelectDialect = (newDialect: string) => {
    if (newDialect === selectedDialect) return;
    if (!isDialectAllowed(currentPlan, newDialect)) {
      setLimitBanner(getDialectLimitBanner(newDialect));
      return;
    }
    setLimitBanner(null);
    updateTab(activeTab.id, (prev) => ({ ...prev, dialect: newDialect }));

    const normalizedSql = sqlText.trim();
    if (!normalizedSql) return;

    const matchedExample = examples.find((ex) => ex.sql.trim() === normalizedSql);
    if (matchedExample) {
      if (matchedExample.dialect.toLowerCase() === newDialect.toLowerCase()) {
        runAnalysis(sqlText, newDialect, currentFilename, {
          silentQuota: true,
          targetTabId: activeTab.id,
        });
      }
      return;
    }

    const wasAlreadyAnalyzed = Boolean(
      activeTab.lastAnalyzed && activeTab.lastAnalyzed.sql === normalizedSql
    );
    runAnalysis(sqlText, newDialect, currentFilename, {
      silentQuota: true,
      saveHistoryOnly: wasAlreadyAnalyzed,
      targetTabId: activeTab.id,
    });
  };

  const handleLoadExample = (sample: SampleQuery) => {
    setHoverInfo(null);
    const fname = `${sample.id}.sql`;
    const existingTab = tabs.find(
      (tb) => tb.isShowcaseExample && tb.title === fname
    );
    if (existingTab) {
      setActiveTabId(existingTab.id);
      setActiveView('workspace');
      return;
    }

    let targetId = activeTab.id;
    if (!activeTab.sql.trim() || activeTab.isShowcaseExample) {
      updateTab(activeTab.id, (prev) => ({
        ...prev,
        title: fname,
        dialect: sample.dialect,
        sql: sample.sql,
        savedQueryId: null,
        projectId: null,
        isShowcaseExample: true,
        isProjectBundle: false,
      }));
    } else if (tabs.length < entitlements.maxWorkspaceTabs) {
      targetId = makeTabId();
      setTabs((prev) => [
        ...prev,
        {
          id: targetId,
          title: fname,
          dialect: sample.dialect,
          sql: sample.sql,
          savedQueryId: null,
          projectId: null,
          isShowcaseExample: true,
          analysis: null,
          lastAnalyzed: null,
        },
      ]);
      setActiveTabId(targetId);
    } else {
      updateTab(activeTab.id, (prev) => ({
        ...prev,
        title: fname,
        dialect: sample.dialect,
        sql: sample.sql,
        savedQueryId: null,
        projectId: null,
        isShowcaseExample: true,
        isProjectBundle: false,
      }));
    }

    setActiveView('workspace');
    runAnalysis(sample.sql, sample.dialect, fname, {
      silentQuota: true,
      targetTabId: targetId,
    });
  };

  const handleOpenSavedQuery = (saved: SavedQuery) => {
    setHoverInfo(null);
    chargedScriptsRef.current.add(saved.sql.trim());

    const alreadyOpen = tabs.find((tb) => tb.savedQueryId === saved.id);
    if (alreadyOpen) {
      const needsRefresh =
        alreadyOpen.sql.trim() !== saved.sql.trim() || alreadyOpen.dialect !== saved.dialect;
      if (needsRefresh) {
        updateTab(alreadyOpen.id, (prev) => ({
          ...prev,
          title: saved.title,
          dialect: saved.dialect,
          sql: saved.sql,
          projectId: saved.projectId,
        }));
        runAnalysis(saved.sql, saved.dialect, saved.title, {
          silentQuota: true,
          targetTabId: alreadyOpen.id,
        });
      }
      setActiveTabId(alreadyOpen.id);
      setActiveView('workspace');
      return;
    }

    let targetId = activeTab.id;
    const reuseActive = !activeTab.sql.trim() || Boolean(activeTab.isShowcaseExample);

    if (reuseActive || tabs.length >= entitlements.maxWorkspaceTabs) {
      updateTab(activeTab.id, (prev) => ({
        ...prev,
        title: saved.title,
        dialect: saved.dialect,
        sql: saved.sql,
        savedQueryId: saved.id,
        projectId: saved.projectId,
        isShowcaseExample: false,
        isProjectBundle: false,
      }));
    } else {
      targetId = makeTabId();
      setTabs((prev) => [
        ...prev,
        {
          id: targetId,
          title: saved.title,
          dialect: saved.dialect,
          sql: saved.sql,
          savedQueryId: saved.id,
          projectId: saved.projectId,
          analysis: null,
          lastAnalyzed: null,
        },
      ]);
      setActiveTabId(targetId);
    }

    setActiveView('workspace');
    runAnalysis(saved.sql, saved.dialect, saved.title, {
      silentQuota: true,
      targetTabId: targetId,
    });
  };

  const handleAnalyzeFullProject = (projectId: string) => {
    setHoverInfo(null);
    if (!entitlements.canAnalyzeProject) {
      setLimitBanner({
        message: isEs
          ? 'El Linaje Cruzado Multi-Script de Proyecto (con resolución DDL SELECT *) está disponible en los planes Pro y Enterprise.'
          : 'Full Project Cross-Script Lineage (with DDL SELECT * resolution) is available on Pro and Enterprise plans.',
        requireAuth: !user,
      });
      return;
    }

    const unified = buildProjectUnifiedSql(projectId);
    if (!unified) return;

    const existingBundleTab = tabs.find(
      (tb) => tb.isProjectBundle && tb.projectId === projectId
    );
    let targetId = existingBundleTab ? existingBundleTab.id : activeTab.id;

    if (existingBundleTab) {
      updateTab(existingBundleTab.id, (prev) => ({
        ...prev,
        title: unified.title,
        dialect: unified.dialect,
        sql: unified.combinedSql,
      }));
      setActiveTabId(existingBundleTab.id);
    } else if (!activeTab.sql.trim() || activeTab.isShowcaseExample || tabs.length >= entitlements.maxWorkspaceTabs) {
      updateTab(activeTab.id, (prev) => ({
        ...prev,
        title: unified.title,
        dialect: unified.dialect,
        sql: unified.combinedSql,
        savedQueryId: null,
        projectId,
        isShowcaseExample: false,
        isProjectBundle: true,
      }));
    } else {
      targetId = makeTabId();
      setTabs((prev) => [
        ...prev,
        {
          id: targetId,
          title: unified.title,
          dialect: unified.dialect,
          sql: unified.combinedSql,
          savedQueryId: null,
          projectId,
          isProjectBundle: true,
          analysis: null,
          lastAnalyzed: null,
        },
      ]);
      setActiveTabId(targetId);
    }

    setActiveView('workspace');
    runAnalysis(unified.combinedSql, unified.dialect, unified.title, {
      silentQuota: true,
      targetTabId: targetId,
    });
  };

  const handleOpenSaveQuery = () => {
    setHoverInfo(null);
    if (!sqlText.trim()) return;
    if (!user || entitlements.maxSavedQueries === 0) {
      setLimitBanner({
        message: isEs
          ? 'Crea una cuenta gratuita para guardar hasta 15 scripts y organizarlos en proyectos.'
          : 'Create a free account to save up to 15 scripts and organize them into projects.',
        requireAuth: true,
      });
      return;
    }
    setActiveModal('saveQuery');
  };

  const handleOpenExport = () => {
    setHoverInfo(null);
    if (entitlements.allowedExportFormats.length === 0) {
      setLimitBanner({
        message: isEs
          ? 'Crea una cuenta gratuita para exportar diagramas en PNG, o actualiza a Pro para PDF y SVG.'
          : 'Create a free account to export PNG diagrams, or upgrade to Pro for PDF & SVG.',
        requireAuth: !user,
      });
      return;
    }
    setActiveModal('export');
  };

  const handleUploadFile = async (file: File) => {
    setHoverInfo(null);
    setActiveView('workspace');
    if (!entitlements.canUploadFiles) {
      setLimitBanner({
        message: isEs
          ? 'La carga de archivos .SQL está disponible al crear tu cuenta gratuita.'
          : '.SQL file upload is unlocked when you create a free account.',
        requireAuth: true,
      });
      return;
    }
    try {
      const decodedSql = await decodeSqlFileText(file);
      if (!decodedSql.trim()) {
        setErrorBanner(
          isEs ? 'El archivo SQL seleccionado está vacío.' : 'The selected SQL file is empty.'
        );
        return;
      }

      let targetId = activeTab.id;
      const reuseActive = !activeTab.sql.trim() || Boolean(activeTab.isShowcaseExample);
      if (reuseActive || tabs.length >= entitlements.maxWorkspaceTabs) {
        updateTab(activeTab.id, (prev) => ({
          ...prev,
          title: file.name,
          sql: decodedSql,
          savedQueryId: null,
          isShowcaseExample: false,
          isProjectBundle: false,
        }));
      } else {
        targetId = makeTabId();
        setTabs((prev) => [
          ...prev,
          {
            id: targetId,
            title: file.name,
            dialect: selectedDialect,
            sql: decodedSql,
            savedQueryId: null,
            projectId: activeTab.projectId,
            analysis: null,
            lastAnalyzed: null,
          },
        ]);
        setActiveTabId(targetId);
      }

      if (isSqlCollapsed) setIsSqlCollapsed(false);
      await runAnalysis(decodedSql, selectedDialect, file.name, { targetTabId: targetId });
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : isEs
          ? 'Error al leer el archivo SQL.'
          : 'Failed to read SQL file.'
      );
    }
  };

  const handleJumpToCode = useCallback(
    (loc: SourceLocation, nodeId?: string) => {
      if (nodeId) setSelectedNodeId(nodeId);
      setHighlightedLocation(loc);
      setHighlightSeq((s) => s + 1);
      if (!isDiagramFullscreen && isSqlCollapsed) {
        setIsSqlCollapsed(false);
      }
    },
    [isDiagramFullscreen, isSqlCollapsed]
  );

  const handleFocusNodeFromSummary = useCallback((nodeId: string, loc: SourceLocation) => {
    setSelectedNodeId(nodeId);
    setFocusRequestSeq((s) => s + 1);
    setHighlightedLocation(loc);
    setHighlightSeq((s) => s + 1);
  }, []);

  // Mouse handlers for smooth 3-pane resizing
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingDivider.current) return;
      const totalW = window.innerWidth;
      if (totalW <= 0) return;
      if (draggingDivider.current === 'left') {
        const pct = (e.clientX / totalW) * 100;
        setLeftWidthPct(Math.min(48, Math.max(18, pct)));
      } else if (draggingDivider.current === 'right') {
        const pct = ((totalW - e.clientX) / totalW) * 100;
        setRightWidthPct(Math.min(42, Math.max(18, pct)));
      }
    };
    const onMouseUp = () => {
      draggingDivider.current = null;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const checkTabPending = useCallback((tb: WorkspaceTab) => {
    return (
      Boolean(tb.sql.trim()) &&
      (!tb.analysis ||
        !tb.lastAnalyzed ||
        tb.sql.trim() !== tb.lastAnalyzed.sql ||
        tb.dialect !== tb.lastAnalyzed.dialect)
    );
  }, []);

  const hasPendingChanges = checkTabPending(activeTab);

  const tabSummaries: WorkspaceTabSummary[] = useMemo(
    () =>
      tabs.map((tb) => ({
        id: tb.id,
        title: tb.title,
        dialect: tb.dialect,
        savedQueryId: tb.savedQueryId,
        isProjectBundle: tb.isProjectBundle,
        hasPendingChanges: checkTabPending(tb),
      })),
    [tabs, checkTabPending]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-sherlock-50 dark:bg-sherlock-950 text-sherlock-800 dark:text-slate-100 overflow-hidden transition-colors duration-200">
      {!isDiagramFullscreen && (
        <TopBar
          activeView={effectiveView}
          onChangeView={(v) => {
            if (isMobile) return;
            if (v !== 'workspace') setHoverInfo(null);
            setActiveView(v);
          }}
          dialects={dialects}
          selectedDialect={selectedDialect}
          onSelectDialect={handleSelectDialect}
          examplesCount={examples.length}
          onUploadFile={handleUploadFile}
          onAnalyze={() =>
            runAnalysis(sqlText, selectedDialect, currentFilename, {
              targetTabId: activeTab.id,
            })
          }
          onOpenSaveQuery={handleOpenSaveQuery}
          onOpenSavedQuery={handleOpenSavedQuery}
          onOpenExport={handleOpenExport}
          onOpenLogin={() => {
            setHoverInfo(null);
            setActiveModal('login');
          }}
          isAnalyzing={isAnalyzing}
          canAnalyze={Boolean(sqlText.trim())}
          hasPendingChanges={hasPendingChanges}
          isSavedClean={isSavedClean}
          savedVersion={existingSavedQuery?.version ?? null}
          analysis={analysis}
          currentFilename={currentFilename}
        />
      )}

      {!isDiagramFullscreen && limitBanner && (
        <div className="shrink-0 bg-amber-50 dark:bg-amber-950/70 border-b border-amber-300 dark:border-amber-500/40 px-4 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium">{limitBanner.message}</span>
            {remainingAnalyses === 0 && resetCountdown && (
              <span className="px-2 py-0.5 rounded-md font-mono text-[10.5px] font-semibold bg-amber-200/70 dark:bg-amber-500/20 text-amber-950 dark:text-amber-100 tabular-nums">
                {t('limit.resetIn')} {resetCountdown} (UTC)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {limitBanner.requireAuth && !user && (
              <button
                type="button"
                onClick={() => {
                  setLimitBanner(null);
                  setActiveModal('login');
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sherlock-800 text-white dark:bg-[#2F75A3]"
              >
                {t('limit.signInCta')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setLimitBanner(null)}
              className="text-amber-800 dark:text-amber-300 hover:underline font-semibold ml-1"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {!isDiagramFullscreen && errorBanner && (
        <div className="shrink-0 bg-rose-50 dark:bg-rose-950/90 border-b border-rose-300 dark:border-rose-500/50 px-4 py-1.5 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between">
          <span className="font-medium">{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-700 dark:text-rose-300 hover:text-rose-950 dark:hover:text-white font-semibold ml-4"
          >
            {t('nav.close')}
          </button>
        </div>
      )}

      {/* Main View Router — on mobile (< 768px) only Landing is shown */}
      {effectiveView === 'home' && !isDiagramFullscreen ? (
        <LandingView
          dialects={dialects}
          examples={examples}
          analysis={analysis}
          onOpenWorkspace={() => setActiveView('workspace')}
          onOpenExamples={() => setActiveView('examples')}
          onOpenPricing={() => setActiveView('workspace')}
          onLoadExample={handleLoadExample}
          onUploadFile={handleUploadFile}
          onSelectEngine={(dialectId) => {
            const matchingExample = examples.find(
              (ex) => ex.dialect.toLowerCase() === dialectId.toLowerCase()
            );
            if (matchingExample) {
              handleLoadExample(matchingExample);
            } else {
              handleSelectDialect(dialectId);
              setActiveView('workspace');
            }
          }}
        />
      ) : effectiveView === 'repository' && !isDiagramFullscreen ? (
        <RepositoryView
          dialects={dialects}
          onOpenQueryInWorkspace={handleOpenSavedQuery}
          onAnalyzeFullProject={handleAnalyzeFullProject}
          onNewScriptInWorkspace={(projId) => handleNewTab(projId)}
          onOpenLogin={() => setActiveModal('login')}
          onOpenPricing={() => setActiveView('workspace')}
        />
      ) : effectiveView === 'examples' && !isDiagramFullscreen ? (
        <ExamplesGalleryView
          examples={examples}
          dialects={dialects}
          onLoadExample={handleLoadExample}
          onUploadFile={handleUploadFile}
        />
      ) : effectiveView === 'docs' && !isDiagramFullscreen ? (
        <DocumentationView
          dialects={dialects}
          onOpenWorkspace={() => setActiveView('workspace')}
          onOpenExamples={() => setActiveView('examples')}
          onSelectDialect={(dialectId) => {
            handleSelectDialect(dialectId);
            setActiveView('workspace');
          }}
        />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col w-full overflow-hidden">
          {!isDiagramFullscreen && (
            <WorkspaceTabsBar
              tabs={tabSummaries}
              activeTabId={activeTab.id}
              onSelectTab={handleSelectTab}
              onCloseTab={handleCloseTab}
              onNewTab={() => handleNewTab(activeTab.projectId)}
              showExplorerToggle={Boolean(user)}
              isExplorerOpen={isRepoSidebarOpen}
              onToggleExplorer={() => setIsRepoSidebarOpen((v) => !v)}
            />
          )}

          <main className="flex-1 min-h-0 flex w-full overflow-hidden">
            {/* Optional Collapsible Repository Explorer Sidebar (logged-in users) */}
            {!isDiagramFullscreen && user && isRepoSidebarOpen && (
              <WorkspaceRepoSidebar
                activeSavedQueryId={activeTab.savedQueryId}
                onOpenQuery={handleOpenSavedQuery}
                onAnalyzeProject={handleAnalyzeFullProject}
                onOpenFullRepository={() => setActiveView('repository')}
                onClose={() => setIsRepoSidebarOpen(false)}
              />
            )}

            {/* Left Pane: Collapsible SQL Code Editor */}
            {!isDiagramFullscreen &&
              (isSqlCollapsed ? (
                <button
                  type="button"
                  onClick={() => setIsSqlCollapsed(false)}
                  className="w-8 h-full shrink-0 bg-white hover:bg-sherlock-100/80 dark:bg-sherlock-900 dark:hover:bg-[#182734] border-r border-sherlock-200 dark:border-[#1E2E3D] flex flex-col items-center py-3 gap-3 text-sherlock-700 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-sherlock-300 transition-colors group"
                  title={t('diag.showSql')}
                >
                  <PanelLeftOpen className="w-4 h-4 text-sherlock-600 dark:text-sherlock-400 group-hover:scale-110 transition-transform" />
                  <Code2 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 group-hover:text-sherlock-600 dark:group-hover:text-sherlock-400" />
                  <span
                    style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                    className="text-[11px] font-semibold tracking-wider uppercase select-none"
                  >
                    {t('ed.title')}
                  </span>
                </button>
              ) : (
                <>
                  <section
                    style={{ width: `${leftWidthPct}%` }}
                    className="h-full min-w-[240px] shrink-0"
                  >
                    <SqlCodeEditor
                      value={sqlText}
                      onChange={handleSqlChange}
                      onClear={handleClearWorkspace}
                      dialect={selectedDialect}
                      highlightedLocation={highlightedLocation}
                      highlightSeq={highlightSeq}
                      onAnalyzeShortcut={() =>
                        runAnalysis(sqlText, selectedDialect, currentFilename, {
                          targetTabId: activeTab.id,
                        })
                      }
                      onDropFile={handleUploadFile}
                      diagnostics={analysis?.diagnostics ?? []}
                      executionMs={analysis?.execution_ms}
                      onCollapse={() => {
                        setHoverInfo(null);
                        setIsSqlCollapsed(true);
                      }}
                    />
                  </section>
                  <div
                    onMouseDown={() => {
                      draggingDivider.current = 'left';
                      document.body.style.cursor = 'col-resize';
                    }}
                    className="w-1 hover:w-1.5 bg-sherlock-200/70 hover:bg-sherlock-500 dark:bg-[#16232F] dark:hover:bg-sherlock-400/70 cursor-col-resize transition-all shrink-0 z-20"
                  />
                </>
              ))}

            {/* Center Pane: Interactive Visual SQL Diagram */}
            <section className="h-full min-w-[300px] flex-1">
              <DiagramCanvas
                sql={sqlText}
                analysis={analysis}
                selectedNodeId={selectedNodeId}
                focusRequestSeq={focusRequestSeq}
                onSelectNode={setSelectedNodeId}
                onJumpToCode={handleJumpToCode}
                onHoverInfo={setHoverInfo}
                isFullscreen={isDiagramFullscreen}
                onToggleFullscreen={toggleDiagramFullscreen}
                isSqlCollapsed={isSqlCollapsed}
                onExpandSql={() => setIsSqlCollapsed(false)}
                isSummaryCollapsed={isSummaryCollapsed}
                onExpandSummary={() => setIsSummaryCollapsed(false)}
                onRegisterExportContext={setExportContext}
                onOpenExport={handleOpenExport}
                onEmptyUploadFile={handleUploadFile}
                onEmptyOpenRepository={user ? () => setActiveView('repository') : undefined}
                onEmptyLoadSample={
                  examples.length > 0 ? () => handleLoadExample(examples[0]) : undefined
                }
              />
            </section>

            {/* Right Pane: Collapsible Summary & Dependencies Explorer */}
            {!isDiagramFullscreen &&
              (isSummaryCollapsed ? (
                <button
                  type="button"
                  onClick={() => setIsSummaryCollapsed(false)}
                  className="w-8 h-full shrink-0 bg-white hover:bg-sherlock-100/80 dark:bg-sherlock-900 dark:hover:bg-[#182734] border-l border-sherlock-200 dark:border-[#1E2E3D] flex flex-col items-center py-3 gap-3 text-sherlock-700 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-sherlock-300 transition-colors group"
                  title={t('sum.title')}
                >
                  <PanelRightOpen className="w-4 h-4 text-sherlock-600 dark:text-sherlock-400 group-hover:scale-110 transition-transform" />
                  <Layers className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 group-hover:text-sherlock-600 dark:group-hover:text-sherlock-400" />
                  <span
                    style={{ writingMode: 'vertical-rl' }}
                    className="text-[11px] font-semibold tracking-wider uppercase select-none"
                  >
                    {t('sum.title')}
                  </span>
                </button>
              ) : (
                <>
                  <div
                    onMouseDown={() => {
                      draggingDivider.current = 'right';
                      document.body.style.cursor = 'col-resize';
                    }}
                    className="w-1 hover:w-1.5 bg-sherlock-200/70 hover:bg-sherlock-500 dark:bg-[#16232F] dark:hover:bg-sherlock-400/70 cursor-col-resize transition-all shrink-0 z-20"
                  />
                  <section
                    style={{ width: `${rightWidthPct}%` }}
                    className="h-full min-w-[260px] shrink-0"
                  >
                    <SummaryPanel
                      analysis={analysis}
                      selectedNodeId={selectedNodeId}
                      onFocusNode={handleFocusNodeFromSummary}
                      onJumpToCode={handleJumpToCode}
                      onHoverInfo={setHoverInfo}
                      onCollapse={() => {
                        setHoverInfo(null);
                        setIsSummaryCollapsed(true);
                      }}
                    />
                  </section>
                </>
              ))}
          </main>
        </div>
      )}

      {/* Contextual Floating Hover Inspector */}
      <HoverTooltip info={hoverInfo} />

      {/* Save SQL to Repository Modal (strictly mutually exclusive — zero nested dialogs) */}
      <SaveQueryModal
        isOpen={activeModal === 'saveQuery'}
        onClose={() => setActiveModal(null)}
        sql={sqlText}
        dialect={selectedDialect}
        defaultTitle={currentFilename || `${selectedDialect}_query.sql`}
        existingQuery={existingSavedQuery}
        nodeCount={analysis?.nodes.length ?? 0}
        edgeCount={analysis?.edges.length ?? 0}
        onSaved={(saved) => {
          chargedScriptsRef.current.add(saved.sql.trim());
          updateTab(activeTab.id, (prev) => ({
            ...prev,
            title: saved.title,
            savedQueryId: saved.id,
            projectId: saved.projectId,
            isShowcaseExample: false,
            isProjectBundle: false,
          }));
        }}
        onUpgradeRequested={() => {
          setActiveModal(null);
        }}
      />

      {/* Multi-Format Export Modal */}
      <ExportModal
        isOpen={activeModal === 'export'}
        onClose={() => setActiveModal(null)}
        exportContext={exportContext}
        analysis={analysis}
        currentFilename={currentFilename}
        onUpgradeRequested={() => {
          setActiveModal(null);
        }}
      />

      {/* Local Sign In / Sign Up Modal */}
      <LoginModal
        isOpen={activeModal === 'login'}
        onClose={() => {
          setActiveModal(null);
        }}
        onSuccess={() => {
          setLimitBanner(null);
          setActiveModal(null);
        }}
      />
    </div>
  );
};

export const App: React.FC = () => (
  <ThemeProvider>
    <I18nProvider>
      <AuthProvider>
        <RepositoryProvider>
          <AppWorkspace />
        </RepositoryProvider>
      </AuthProvider>
    </I18nProvider>
  </ThemeProvider>
);

export default App;
