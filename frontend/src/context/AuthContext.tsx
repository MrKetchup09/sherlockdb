import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchServerClock } from '../api/client';
import {
  BillingCycle,
  DEMO_ACCOUNTS,
  PaidPlanId,
  PlanEntitlements,
  PlanId,
  PLANS,
} from '../config/plans';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  plan: Exclude<PlanId, 'guest'>;
  billingCycle?: BillingCycle;
  subscriptionId?: string;
  licenseKey?: string;
  isDemo?: boolean;
}

export interface SavedAnalysisItem {
  id: string;
  title: string;
  dialect: string;
  sql: string;
  nodeCount: number;
  savedAt: string;
}

export interface SimulatedReceipt {
  transactionId: string;
  plan: PaidPlanId;
  billingCycle: BillingCycle;
  amount: number;
  paymentMethod: string;
  dateIso: string;
}

interface StoredAccount {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  plan: Exclude<PlanId, 'guest'>;
  billingCycle?: BillingCycle;
  subscriptionId?: string;
  licenseKey?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  currentPlan: PlanId;
  entitlements: PlanEntitlements;
  dailyUsageCount: number;
  remainingAnalyses: number | null; // null = unlimited
  serverDateKey: string;
  nextResetUtcIso: string | null;
  history: SavedAnalysisItem[];
  signIn: (email: string, password: string) => Promise<{ ok: boolean; errorKey?: 'auth.errCreds' }>;
  signUp: (
    name: string,
    email: string,
    password: string
  ) => Promise<{ ok: boolean; errorKey?: 'auth.errExists' }>;
  signInDemo: (presetId?: string) => void;
  signOut: () => void;
  upgradePlan: (
    plan: PaidPlanId,
    billingCycle: BillingCycle,
    paymentMethod: string
  ) => SimulatedReceipt;
  downgradeToFree: () => void;
  recordAnalysisUsage: () => void;
  saveToHistory: (item: Omit<SavedAnalysisItem, 'id' | 'savedAt'>) => void;
  removeHistoryItem: (id: string) => void;
}

const SESSION_KEY = 'sherlock-db-session-v2';
const ACCOUNTS_KEY = 'sherlock-db-accounts-v2';
const USAGE_KEY_PREFIX = 'sherlock-db-usage';
const HISTORY_KEY_PREFIX = 'sherlock-db-history';

function fallbackUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function generateLicenseKey(): string {
  const seg = () => Math.random().toString(36).substring(2, 6).toUpperCase();
  return `SDB-ENT-${seg()}-${seg()}-${seg()}`;
}

async function hashPassword(password: string): Promise<string> {
  try {
    const enc = new TextEncoder().encode(`sherlock-db::${password}`);
    const digest = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return btoa(`sdb:${password}`);
  }
}

function readAccounts(): StoredAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as StoredAccount[]) : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: StoredAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore
  }
}

function readUsageCount(ownerId: string, dateKey: string): number {
  try {
    const raw = localStorage.getItem(`${USAGE_KEY_PREFIX}:${ownerId}:${dateKey}`);
    return raw ? Math.max(0, parseInt(raw, 10) || 0) : 0;
  } catch {
    return 0;
  }
}

function writeUsageCount(ownerId: string, dateKey: string, count: number) {
  try {
    localStorage.setItem(`${USAGE_KEY_PREFIX}:${ownerId}:${dateKey}`, String(count));
  } catch {
    // ignore
  }
}

function readHistory(ownerId: string): SavedAnalysisItem[] {
  try {
    const raw = localStorage.getItem(`${HISTORY_KEY_PREFIX}:${ownerId}`);
    return raw ? (JSON.parse(raw) as SavedAnalysisItem[]) : [];
  } catch {
    return [];
  }
}

function writeHistory(ownerId: string, items: SavedAnalysisItem[]) {
  try {
    localStorage.setItem(`${HISTORY_KEY_PREFIX}:${ownerId}`, JSON.stringify(items));
  } catch {
    // ignore
  }
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  currentPlan: 'guest',
  entitlements: PLANS.guest,
  dailyUsageCount: 0,
  remainingAnalyses: PLANS.guest.maxAnalysesPerDay,
  serverDateKey: fallbackUtcDateKey(),
  nextResetUtcIso: null,
  history: [],
  signIn: async () => ({ ok: false }),
  signUp: async () => ({ ok: false }),
  signInDemo: () => {},
  signOut: () => {},
  upgradePlan: () => ({
    transactionId: '',
    plan: 'pro',
    billingCycle: 'monthly',
    amount: 0,
    paymentMethod: 'card',
    dateIso: new Date().toISOString(),
  }),
  downgradeToFree: () => {},
  recordAnalysisUsage: () => {},
  saveToHistory: () => {},
  removeHistoryItem: () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AuthUser;
      if (!parsed.plan) parsed.plan = 'free';
      return parsed;
    } catch {
      return null;
    }
  });

  const ownerId = user ? user.id : 'guest';
  const currentPlan: PlanId = user ? user.plan : 'guest';
  const entitlements = PLANS[currentPlan];

  const [serverDateKey, setServerDateKey] = useState<string>(() => fallbackUtcDateKey());
  const [nextResetUtcIso, setNextResetUtcIso] = useState<string | null>(null);
  const [dailyUsageCount, setDailyUsageCount] = useState<number>(() =>
    readUsageCount(ownerId, fallbackUtcDateKey())
  );
  const [history, setHistory] = useState<SavedAnalysisItem[]>(() =>
    user ? readHistory(user.id) : []
  );

  // Sync daily quota reset date directly with the server's UTC clock
  useEffect(() => {
    let active = true;
    let resetTimer: number | undefined;

    const syncClock = async () => {
      try {
        const clock = await fetchServerClock();
        if (!active) return;
        setServerDateKey(clock.server_date);
        setNextResetUtcIso(clock.next_reset_utc_iso);
        // Re-check right after server UTC midnight (clamped to avoid 32-bit timer overflow)
        const waitMs = Math.min(Math.max(1000, (clock.seconds_until_reset + 1) * 1000), 2147483000);
        if (resetTimer) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(syncClock, waitMs);
      } catch {
        if (!active) return;
        setServerDateKey(fallbackUtcDateKey());
      }
    };

    syncClock();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncClock();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      if (resetTimer) window.clearTimeout(resetTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Sync usage & history when switching user / guest or when server day rolls over
  useEffect(() => {
    setDailyUsageCount(readUsageCount(ownerId, serverDateKey));
    setHistory(user ? readHistory(user.id) : []);
  }, [ownerId, user, serverDateKey]);

  useEffect(() => {
    try {
      if (user) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // ignore
    }
  }, [user]);

  const remainingAnalyses = useMemo(() => {
    if (entitlements.maxAnalysesPerDay === null) return null;
    return Math.max(0, entitlements.maxAnalysesPerDay - dailyUsageCount);
  }, [entitlements.maxAnalysesPerDay, dailyUsageCount]);

  const signIn = useCallback(async (email: string, password: string) => {
    const normalized = email.trim().toLowerCase();
    const accounts = readAccounts();
    const hash = await hashPassword(password);
    const found = accounts.find((a) => a.email === normalized && a.passwordHash === hash);
    if (!found) {
      return { ok: false, errorKey: 'auth.errCreds' as const };
    }
    setUser({
      id: found.id,
      name: found.name,
      email: found.email,
      plan: found.plan || 'free',
      billingCycle: found.billingCycle,
      subscriptionId: found.subscriptionId,
      licenseKey: found.licenseKey,
    });
    return { ok: true };
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    const normalized = email.trim().toLowerCase();
    const accounts = readAccounts();
    if (accounts.some((a) => a.email === normalized)) {
      return { ok: false, errorKey: 'auth.errExists' as const };
    }
    const passwordHash = await hashPassword(password);
    const newAccount: StoredAccount = {
      id: `usr_${Date.now()}`,
      name: name.trim(),
      email: normalized,
      passwordHash,
      plan: 'free',
    };
    writeAccounts([...accounts, newAccount]);
    setUser({
      id: newAccount.id,
      name: newAccount.name,
      email: newAccount.email,
      plan: 'free',
    });
    return { ok: true };
  }, []);

  const signInDemo = useCallback((presetId?: string) => {
    const preset = DEMO_ACCOUNTS.find((p) => p.id === presetId) || DEMO_ACCOUNTS[0];
    setUser({
      id: preset.id,
      name: preset.name,
      email: preset.email,
      plan: preset.plan,
      billingCycle: preset.plan === 'free' ? undefined : 'yearly',
      subscriptionId: preset.plan === 'free' ? undefined : `SUB-DEMO-${preset.plan.toUpperCase()}`,
      licenseKey: preset.plan === 'enterprise' ? 'SDB-ENT-DEMO-8842-9910' : undefined,
      isDemo: true,
    });
  }, []);

  const signOut = useCallback(() => {
    setUser(null);
  }, []);

  const upgradePlan = useCallback(
    (plan: PaidPlanId, billingCycle: BillingCycle, paymentMethod: string): SimulatedReceipt => {
      const planCfg = PLANS[plan];
      const amount =
        billingCycle === 'yearly' ? planCfg.yearlyMonthlyPrice * 12 : planCfg.monthlyPrice;
      const transactionId = `TXN-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .substring(2, 6)
        .toUpperCase()}`;
      const subId = `SUB-${plan.toUpperCase()}-${Math.random()
        .toString(36)
        .substring(2, 8)
        .toUpperCase()}`;
      const licenseKey = plan === 'enterprise' ? generateLicenseKey() : undefined;

      setUser((prev) => {
        if (!prev) return prev;
        const updated: AuthUser = {
          ...prev,
          plan,
          billingCycle,
          subscriptionId: subId,
          licenseKey: licenseKey ?? prev.licenseKey,
        };
        if (!prev.isDemo) {
          const accounts = readAccounts().map((a) =>
            a.id === prev.id
              ? {
                  ...a,
                  plan,
                  billingCycle,
                  subscriptionId: subId,
                  licenseKey: licenseKey ?? a.licenseKey,
                }
              : a
          );
          writeAccounts(accounts);
        }
        return updated;
      });

      return {
        transactionId,
        plan,
        billingCycle,
        amount,
        paymentMethod,
        dateIso: new Date().toISOString(),
      };
    },
    []
  );

  const downgradeToFree = useCallback(() => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated: AuthUser = {
        ...prev,
        plan: 'free',
        billingCycle: undefined,
        subscriptionId: undefined,
        licenseKey: undefined,
      };
      if (!prev.isDemo) {
        const accounts = readAccounts().map((a) =>
          a.id === prev.id
            ? {
                ...a,
                plan: 'free' as const,
                billingCycle: undefined,
                subscriptionId: undefined,
                licenseKey: undefined,
              }
            : a
        );
        writeAccounts(accounts);
      }
      return updated;
    });
  }, []);

  const recordAnalysisUsage = useCallback(() => {
    setDailyUsageCount((prev) => {
      const next = prev + 1;
      writeUsageCount(ownerId, serverDateKey, next);
      return next;
    });
  }, [ownerId, serverDateKey]);

  const saveToHistory = useCallback(
    (item: Omit<SavedAnalysisItem, 'id' | 'savedAt'>) => {
      if (!user || entitlements.maxSavedHistory === 0) return;
      setHistory((prev) => {
        // Deduplicate by normalized SQL so switching dialect on the same script updates it cleanly
        const normalizedSql = item.sql.trim();
        const filtered = prev.filter((p) => p.sql.trim() !== normalizedSql);
        const entry: SavedAnalysisItem = {
          ...item,
          id: `hist_${Date.now()}`,
          savedAt: new Date().toISOString(),
        };
        const limit = entitlements.maxSavedHistory ?? 50;
        const next = [entry, ...filtered].slice(0, limit);
        writeHistory(user.id, next);
        return next;
      });
    },
    [user, entitlements.maxSavedHistory]
  );

  const removeHistoryItem = useCallback(
    (id: string) => {
      if (!user) return;
      setHistory((prev) => {
        const next = prev.filter((item) => item.id !== id);
        writeHistory(user.id, next);
        return next;
      });
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        currentPlan,
        entitlements,
        dailyUsageCount,
        remainingAnalyses,
        serverDateKey,
        nextResetUtcIso,
        history,
        signIn,
        signUp,
        signInDemo,
        signOut,
        upgradePlan,
        downgradeToFree,
        recordAnalysisUsage,
        saveToHistory,
        removeHistoryItem,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => useContext(AuthContext);
