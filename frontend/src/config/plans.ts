export type PlanId = 'guest' | 'free' | 'pro' | 'enterprise';
export type PaidPlanId = 'pro' | 'enterprise';
export type BillingCycle = 'monthly' | 'yearly';

export interface PlanEntitlements {
  id: PlanId;
  monthlyPrice: number;
  yearlyMonthlyPrice: number;
  maxAnalysesPerDay: number | null; // null = unlimited
  maxLinesPerScript: number | null; // null = unlimited
  allowedDialects: string[] | 'all';
  canUploadFiles: boolean;
  canTraceColumnLineage: boolean;
  allowedExportFormats: ('png' | 'jpeg' | 'webp' | 'svg' | 'pdf')[];
  maxSavedHistory: number | null; // 0 = disabled, null = unlimited
  maxWorkspaceTabs: number;
  maxSavedQueries: number | null; // 0 = disabled, null = unlimited
  maxProjects: number | null; // 0 = disabled, null = unlimited
  canAnalyzeProject: boolean;
  canVersionQueries: boolean;
  canExportRepoBundle: boolean;
  selfHostedLicense: boolean;
  priorityBadge?: string;
}

const OSS_UNLIMITED: Omit<PlanEntitlements, 'id'> = {
  monthlyPrice: 0,
  yearlyMonthlyPrice: 0,
  maxAnalysesPerDay: null,
  maxLinesPerScript: null,
  allowedDialects: 'all',
  canUploadFiles: true,
  canTraceColumnLineage: true,
  allowedExportFormats: ['pdf', 'png', 'jpeg', 'webp', 'svg'],
  maxSavedHistory: null,
  maxWorkspaceTabs: 12,
  maxSavedQueries: null,
  maxProjects: null,
  canAnalyzeProject: true,
  canVersionQueries: true,
  canExportRepoBundle: true,
  selfHostedLicense: true,
};

// Open Source edition: all features unlocked with zero limits or pricing tiers.
export const PLANS: Record<PlanId, PlanEntitlements> = {
  guest: { id: 'guest', ...OSS_UNLIMITED },
  free: { id: 'free', ...OSS_UNLIMITED },
  pro: { id: 'pro', ...OSS_UNLIMITED },
  enterprise: { id: 'enterprise', ...OSS_UNLIMITED },
};

export interface DemoAccountPreset {
  id: string;
  name: string;
  email: string;
  plan: Exclude<PlanId, 'guest'>;
  roleLabel: string;
}

export const DEMO_ACCOUNTS: DemoAccountPreset[] = [
  {
    id: 'demo_oss',
    name: 'Open Source User',
    email: 'demo@sherlockdb.local',
    plan: 'enterprise',
    roleLabel: 'Open Source',
  },
];

export function isDialectAllowed(_plan: PlanId, _dialectId: string): boolean {
  return true;
}

export function isExportFormatAllowed(
  _plan: PlanId,
  _format: 'png' | 'jpeg' | 'webp' | 'svg' | 'pdf'
): boolean {
  return true;
}
