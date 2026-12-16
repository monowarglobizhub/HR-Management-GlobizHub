/**
 * Plan module registry — maps API route prefixes to plan module keys.
 *
 * The ModuleEntitlementGuard derives the module from the request path so
 * EVERY controller is plan-gated without touching each one. A controller
 * can override with @RequirePlanModule('key') or opt out with
 * @SkipPlanModuleCheck().
 */

/** All configurable modules (super-admin matrix: plan x module). */
export const ALL_MODULE_KEYS = [
  'employees',
  'attendance',
  'leave',
  'schedules',
  'shift-swaps',
  'documents',
  'tasks',
  'announcements',
  'onboarding',
  'organization',
  'resignation',
  'settings',
  'support',
  'reports',
  'loans',
  'audit',
  'messaging',
  'assets',
  'appraisal',
  'outsource',
  // Paid/advanced modules — disabled on PLAN_FREE by default
  'payroll',
  'recruitment',
  'training',
  'credentials',
  'india',
] as const;

export type ModuleKey = (typeof ALL_MODULE_KEYS)[number];

/** Modules unlocked on the freemium (PLAN_FREE) tier by default. */
export const FREEMIUM_CORE_MODULES: Set<string> = new Set([
  'employees',
  'attendance',
  'leave',
  'schedules',
  'shift-swaps',
  'documents',
  'tasks',
  'announcements',
  'onboarding',
  'organization',
  'resignation',
  'settings',
  'support',
  'reports',
  'loans',
  'audit',
  'messaging',
  'assets',
  'appraisal',
  'outsource',
]);

/**
 * Route prefix (first path segment(s)) -> module key. Longest prefix wins.
 */
export const ROUTE_MODULE_MAP: Array<[string, string]> = [
  ['payroll/statutory', 'india'],
  ['payroll', 'payroll'],
  ['recruitment/public/careers', 'recruitment'],
  ['recruitment/applications', 'recruitment'],
  ['recruitment/jobs', 'recruitment'],
  ['recruitment/manpower', 'recruitment'],
  ['recruitment/requisitions', 'recruitment'],
  ['recruitment', 'recruitment'],
  ['training/competencies', 'training'],
  ['training/position-changes', 'training'],
  ['training/my-learning', 'training'],
  ['training/categories', 'training'],
  ['training/evaluations', 'training'],
  ['training/expenses', 'training'],
  ['training/plans', 'training'],
  ['training/programs', 'training'],
  ['training/sessions', 'training'],
  ['training', 'training'],
  ['credentials', 'credentials'],
  ['attendance', 'attendance'],
  ['leaves', 'leave'],
  ['employees', 'employees'],
  ['documents', 'documents'],
  ['tasks', 'tasks'],
  ['announcements', 'announcements'],
  ['onboarding', 'onboarding'],
  ['organization', 'organization'],
  ['resignation', 'resignation'],
  ['schedules', 'schedules'],
  ['shift-swaps', 'shift-swaps'],
  ['settings', 'settings'],
  ['support', 'support'],
  ['loans', 'loans'],
  ['messaging', 'messaging'],
  ['assets', 'assets'],
  ['appraisal', 'appraisal'],
  ['performance', 'performance_monthly'],
  ['expenses', 'expenses'],
  ['reports', 'reports'],
  ['audit', 'audit'],
  ['outsource', 'outsource'],
];

/**
 * Resolve the module key for a request path.
 * Returns null when the path is not module-gated (auth, platform, public...).
 */
export function resolveModuleKey(path: string): string | null {
  const clean = path.split('?')[0].replace(/^\/+/, '');
  if (!clean) return null;
  // Longest-prefix match
  let best: { prefix: string; module: string } | null = null;
  for (const [prefix, module] of ROUTE_MODULE_MAP) {
    if (
      (clean === prefix || clean.startsWith(prefix + '/')) &&
      (!best || prefix.length > best.prefix.length)
    ) {
      best = { prefix, module };
    }
  }
  return best ? best.module : null;
}

/**
 * Route prefixes that are NEVER plan-gated (platform surface, auth, public,
 * self-service endpoints that must stay reachable per SubscriptionGuard).
 */
export const UNGATED_PREFIXES = [
  'auth',
  'uploads',
  'careers',
  'platform',
  'notifications',
  'support',
];

// ─────────────────────────────────────────────────────────────────────────────
// CANONICAL MODULE REGISTRY (v3.14)
//
// Single source of truth for the per-plan module system. Keys equal the
// workspace sidebar keys (hrms-frontend Sidebar items), so the effective
// matrix returned by GET /organization/subscription/modules and the plan
// matrix edited by platform admins use exactly these keys.
//
// Legacy stored keys (route prefixes such as "messaging"/"shift-swaps") keep
// working through LEGACY_MODULE_ALIASES below — no data migration needed.
// ─────────────────────────────────────────────────────────────────────────────

export type ModuleGroup =
  | 'workspace'
  | 'communicate'
  | 'talent'
  | 'core_hr'
  | 'attendance_leave'
  | 'payroll'
  | 'performance'
  | 'operations'
  | 'system';

export interface ModuleRegistryEntry {
  /** Canonical key — equals the frontend sidebar key. */
  key: string;
  name: string;
  description: string;
  group: ModuleGroup;
  /** Core modules that are always available and never plan-gated. */
  alwaysOn?: boolean;
}

export const MODULE_REGISTRY: ModuleRegistryEntry[] = [
  // ── workspace ──
  {
    key: 'dashboard',
    name: 'Dashboard',
    description:
      'Workspace home with attendance, leave, payroll and task at-a-glance widgets',
    group: 'workspace',
    alwaysOn: true,
  },
  {
    key: 'my_profile',
    name: 'My Profile',
    description:
      'Personal profile, own documents, payslips entry point and employee self-service',
    group: 'workspace',
    alwaysOn: true,
  },
  {
    key: 'reports',
    name: 'Analytics & Reports',
    description:
      'Cross-module dashboards, headcount, attrition and exportable reports',
    group: 'workspace',
  },
  // ── communicate ──
  {
    key: 'messages',
    name: 'Peer Talk — internal chat',
    description:
      'Internal 1:1 & group chat with file sharing and read receipts',
    group: 'communicate',
  },
  {
    key: 'surveys',
    name: 'Employee Surveys',
    description:
      'Pulse checks, eNPS and custom survey forms with response analytics',
    group: 'communicate',
  },
  {
    key: 'onboarding',
    name: 'Employee Onboarding',
    description:
      'Digital onboarding checklists, KYC document collection and day-one tracking',
    group: 'communicate',
  },
  {
    key: 'recruitment',
    name: 'Recruitment Management',
    description:
      'Job requisitions, candidate pipelines, interview scorecards and offers',
    group: 'communicate',
  },
  // ── talent ──
  {
    key: 'training',
    name: 'Learning Management / Training',
    description:
      'Training plans, programs, sessions, competencies and assessments',
    group: 'talent',
  },
  // ── core_hr ──
  {
    key: 'employees',
    name: 'Core HR',
    description:
      'Employee master data, profiles, transfers, HR workflows and directory',
    group: 'core_hr',
  },
  {
    key: 'org_chart',
    name: 'Org Chart',
    description:
      'Visual reporting hierarchy across branches, departments and positions',
    group: 'core_hr',
  },
  {
    key: 'designations',
    name: 'Designations',
    description:
      'Designation and grade catalogue mapped to departments and levels',
    group: 'core_hr',
  },
  {
    key: 'user_access',
    name: 'User Access & Roles',
    description:
      'Role-based permissions, sidebar module access and admin assignment',
    group: 'core_hr',
  },
  {
    key: 'resignation',
    name: 'Exit Management',
    description:
      'Resignation requests, notice period tracking and exit clearance',
    group: 'core_hr',
  },
  // ── attendance_leave ──
  {
    key: 'attendance',
    name: 'Attendance',
    description:
      'Web, mobile GPS and geo-fenced clock-in with regularization',
    group: 'attendance_leave',
  },
  {
    key: 'leave_approvals',
    name: 'Leave Approvals',
    description:
      'Manager inbox to approve, reject and track team leave requests',
    group: 'attendance_leave',
  },
  {
    key: 'leave',
    name: 'Leave Management',
    description:
      'Leave requests, quota balances and multi-level approval workflows',
    group: 'attendance_leave',
  },
  {
    key: 'leave_policies',
    name: 'Leave Policies',
    description:
      'Leave types, accrual rules, quota policies and holiday calendars',
    group: 'attendance_leave',
  },
  {
    key: 'shift_swaps',
    name: 'My Shifts',
    description: 'Personal shift calendar with upcoming assigned shifts',
    group: 'attendance_leave',
  },
  {
    key: 'shift_swaps_request',
    name: 'Shift Swap Requests',
    description: 'Raise and track peer shift-swap requests for approval',
    group: 'attendance_leave',
  },
  {
    key: 'manage_schedules',
    name: 'Manage Schedules',
    description:
      'Create, publish and manage team rosters and shift schedules',
    group: 'attendance_leave',
  },
  {
    key: 'schedules',
    name: 'My Schedules',
    description:
      'Personal published roster — upcoming shifts and schedule changes',
    group: 'attendance_leave',
  },
  // ── payroll ──
  {
    key: 'payroll',
    name: 'Payroll Management',
    description:
      'Salary structures, monthly pay runs, statutory deductions and disbursals',
    group: 'payroll',
  },
  {
    key: 'payslips',
    name: 'My Payslips',
    description: 'Employee self-service view and download of monthly payslips',
    group: 'payroll',
  },
  {
    key: 'payroll_console',
    name: 'Payroll Console',
    description:
      'Admin console to run, review, approve and lock monthly payroll cycles',
    group: 'payroll',
  },
  {
    key: 'salary_templates',
    name: 'Salary Templates',
    description:
      'Salary structure templates with earnings, deductions and CTC breakdowns',
    group: 'payroll',
  },
  {
    // v3.35.0 — statutory compliance is now a FIRST-CLASS matrix column.
    // Previously `india` only existed in ALL_MODULE_KEYS/ROUTE_MODULE_MAP, so
    // the super-admin plan matrix had no India/Statutory column and the
    // PayrollTierGuard hardcoded establishment access to the ENTERPRISE plan
    // code. With a registry entry the matrix controls it directly.
    key: 'india',
    name: 'Statutory Compliance (PF · ESI · PT · TDS)',
    description:
      'PF/ESI establishments, statutory rules, challans and monthly/annual returns',
    group: 'payroll',
  },
  {
    key: 'payroll_advanced',
    name: 'Advanced Payroll (Form 24Q/16 · JV · Arrears)',
    description:
      'Enterprise payroll extras: multi-branch establishment administration, Form 24Q quarterly statements, Form 16/16A, accounting JV export, custom cut-offs and arrears',
    group: 'payroll',
  },
  {
    key: 'expenses',
    name: 'Expense Management',
    description:
      'Expense claims with receipts, multi-level approvals and reimbursements',
    group: 'payroll',
  },
  {
    key: 'loans',
    name: 'Loans & Advances',
    description: 'Salary advances and EMI recovery tracking',
    group: 'payroll',
  },
  // ── performance ──
  {
    key: 'appraisal',
    name: 'Performance Management',
    description:
      'Goals/KRAs, appraisal cycles, 360 feedback and review outcomes',
    group: 'performance',
  },
  {
    key: 'performance_monthly',
    name: 'Monthly Targets',
    description:
      'Monthly target setting, achievement tracking and scorecards',
    group: 'performance',
  },
  // ── operations ──
  {
    key: 'tasks',
    name: 'Tasks & Checklists',
    description: 'Departmental task assignments, due dates and completion',
    group: 'operations',
  },
  {
    key: 'documents_admin',
    name: 'Documents (Admin)',
    description:
      'Admin-managed document templates, e-signatures and company library',
    group: 'operations',
  },
  {
    key: 'documents',
    name: 'Documents',
    description:
      'Personal and company documents, e-sign requests and downloads',
    group: 'operations',
  },
  {
    key: 'assets',
    name: 'Asset Management',
    description: 'Company asset register, custodian assignment and returns',
    group: 'operations',
  },
  {
    key: 'outsource',
    name: 'Outsource Management',
    description: 'Outsourced/contract staff records, access and compliance',
    group: 'operations',
  },
  // ── system ──
  {
    key: 'billing',
    name: 'Subscription & Billing',
    description:
      'Plan, seats, invoices and payment history for the organization',
    group: 'system',
    alwaysOn: true,
  },
  {
    key: 'settings',
    name: 'Settings',
    description:
      'Workspace configuration — holidays, payroll policy, access, integrations',
    group: 'system',
    alwaysOn: true,
  },
  {
    key: 'ai_studio',
    name: 'AI Studio',
    description:
      'AI assistants for HR letters, policy drafts and HRMS automation',
    group: 'system',
  },
  {
    key: 'ocr_assistant',
    name: 'OCR Assistant',
    description:
      'Scan documents and extract structured data into HR records',
    group: 'system',
  },
];

export const MODULE_REGISTRY_KEYS: ReadonlySet<string> = new Set(
  MODULE_REGISTRY.map((m) => m.key),
);

export const MODULE_REGISTRY_BY_KEY: ReadonlyMap<string, ModuleRegistryEntry> =
  new Map(MODULE_REGISTRY.map((m) => [m.key, m]));

/**
 * Legacy stored/route keys -> canonical registry key. Entitlement rows and
 * overrides written before the canonical registry keep working: lookups fall
 * back to the alias row.
 */
export const LEGACY_MODULE_ALIASES: Readonly<Record<string, string>> = {
  messaging: 'messages',
  'shift-swaps': 'shift_swaps',
  // v3.15.0: pre-registry plans stored an "analytics" entitlement row for
  // the Reports module — accept it in the matrix and map it to reports.
  analytics: 'reports',
};

/** Canonical registry key -> legacy stored/route key. */
export const CANONICAL_TO_LEGACY_KEY: Readonly<Record<string, string>> = {
  messages: 'messaging',
  shift_swaps: 'shift-swaps',
};

/**
 * Every module key a platform admin may write into the plan matrix:
 * canonical registry keys + every legacy key ever shipped (route map,
 * legacy catalog, statutory add-ons). Unknown keys are rejected.
 */
export const KNOWN_PLAN_MODULE_KEYS: ReadonlySet<string> = new Set<string>([
  ...MODULE_REGISTRY_KEYS,
  ...ALL_MODULE_KEYS,
]);

/**
 * Tier defaults for registry keys that have NO stored PlanEntitlement row —
 * newly shipped modules default per the plan's tier instead of staying
 * undefined. Plan codes come from the seeded SaaS tiers (see
 * PlatformSubscriptionService.seedDefaultPlans):
 * PLAN_FREE / PLAN_STARTER / PLAN_PRO / PLAN_ENTERPRISE (+PLAN_TRIAL and
 * PLAN_ULTIMATE honoured defensively).
 */
const TIER_ALL_KEYS: Set<string> = new Set(MODULE_REGISTRY_KEYS);

const TIER_ALL_EXCEPT_AI: Set<string> = new Set(
  MODULE_REGISTRY.filter(
    (m) => m.key !== 'ai_studio' && m.key !== 'ocr_assistant',
  ).map((m) => m.key),
);

// v3.35.0 — PLAN_STARTER (legacy ladder weight 1): everything except the AI
// suite AND the statutory/advanced payroll packs. The old PayrollTierGuard
// encoded this as plan-code weights (STARTER=1 < GROWTH/PRO=2); the matrix
// now expresses it and the admin can override per plan.
const TIER_STARTER_KEYS: Set<string> = new Set(
  [...TIER_ALL_EXCEPT_AI].filter(
    (k) => k !== 'india' && k !== 'payroll_advanced',
  ),
);

// Freemium: workspace + core_hr + attendance_leave basics only (alwaysOn
// keys are forced open by the resolver regardless of the tier set).
const TIER_FREE_KEYS: Set<string> = new Set(
  MODULE_REGISTRY.filter(
    (m) =>
      m.group === 'workspace' ||
      m.group === 'core_hr' ||
      m.group === 'attendance_leave',
  ).map((m) => m.key),
);

export const TIER_DEFAULT_MODULES: Readonly<Record<string, ReadonlySet<string>>> =
  {
    PLAN_FREE: TIER_FREE_KEYS,
    PLAN_STARTER: TIER_STARTER_KEYS,
    PLAN_PRO: TIER_ALL_KEYS,
    PLAN_ENTERPRISE: TIER_ALL_KEYS,
    PLAN_ULTIMATE: TIER_ALL_KEYS,
    // Structural trial plan: showcase the full feature set.
    PLAN_TRIAL: TIER_ALL_KEYS,
  };

/**
 * Fixed purchase ladder for upgrade prompts, lowest → highest. PLAN_TRIAL is
 * a structural, non-purchasable tier and is intentionally NOT part of the
 * ladder (tenant-billing resolves it against its underlying paid tier).
 * PLAN_ULTIMATE is honoured defensively by TIER_DEFAULT_MODULES but sits at
 * the ladder top, so it never gets a nextPlan either.
 */
export const PLAN_TIER_LADDER: readonly string[] = [
  'PLAN_FREE',
  'PLAN_STARTER',
  'PLAN_PRO',
  'PLAN_ENTERPRISE',
];

/** Tier set for a plan code; paid plans fall back to PRO, free to FREE. */
export function tierDefaultSet(
  planCode?: string | null,
  isPaidPlan?: boolean,
): ReadonlySet<string> {
  if (planCode && TIER_DEFAULT_MODULES[planCode]) {
    return TIER_DEFAULT_MODULES[planCode];
  }
  return isPaidPlan ? TIER_ALL_KEYS : TIER_FREE_KEYS;
}

export interface EffectiveModuleInput {
  /** organizationFeatureOverride rows for the company (moduleKey -> on?). */
  overrideMap: Map<string, boolean>;
  /** PlanEntitlement rows of the plan (moduleKey -> on?). */
  entitlementMap: Map<string, boolean>;
  planCode?: string | null;
  isPaidPlan: boolean;
}

/**
 * Effective module availability, shared by the ModuleEntitlementGuard and
 * the tenant effective-matrix endpoint so enforcement and UI never diverge.
 *
 * Resolution order per key:
 *   1. alwaysOn registry modules are ALWAYS true (never gated);
 *   2. organization feature override (canonical or legacy spelling);
 *   3. stored plan entitlement row (canonical or legacy spelling);
 *   4. plans with no matrix at all keep the legacy default: paid plans
 *      unlock everything, freemium unlocks FREEMIUM_CORE_MODULES;
 *   5. plans WITH a matrix: registry keys fall back to their tier default
 *      (TIER_DEFAULT_MODULES) so newly shipped modules are never undefined;
 *      unknown/legacy keys default to false (existing allow-list semantics).
 */
export function resolveEffectiveModules(input: EffectiveModuleInput): Map<string, boolean> {
  const { overrideMap, entitlementMap, planCode, isPaidPlan } = input;
  const planHasMatrix = entitlementMap.size > 0;
  const tierSet = tierDefaultSet(planCode, isPaidPlan);

  const universe = new Set<string>(MODULE_REGISTRY_KEYS);
  for (const k of entitlementMap.keys()) {
    universe.add(k);
    const canonical = LEGACY_MODULE_ALIASES[k];
    if (canonical) universe.add(canonical);
  }
  for (const k of overrideMap.keys()) {
    universe.add(k);
    const canonical = LEGACY_MODULE_ALIASES[k];
    if (canonical) universe.add(canonical);
  }
  // Legacy freemium-core keys (announcements, support, audit, ...) stay in
  // the universe exactly as before the registry existed.
  for (const k of FREEMIUM_CORE_MODULES) universe.add(k);

  // All stored spellings of a module, canonical first: "messages" and
  // "messaging" resolve to the same effective value whichever spelling the
  // plan matrix happens to use.
  const spellings = (key: string): string[] => {
    const canonicalKey = LEGACY_MODULE_ALIASES[key] ?? key;
    const legacyKey = CANONICAL_TO_LEGACY_KEY[key];
    const list = [canonicalKey];
    if (key !== canonicalKey) list.push(key);
    if (legacyKey && !list.includes(legacyKey)) list.push(legacyKey);
    return list;
  };

  const freemiumAlias = (key: string): boolean =>
    FREEMIUM_CORE_MODULES.has(key) ||
    FREEMIUM_CORE_MODULES.has(LEGACY_MODULE_ALIASES[key] ?? '') ||
    FREEMIUM_CORE_MODULES.has(CANONICAL_TO_LEGACY_KEY[key] ?? '');

  const out = new Map<string, boolean>();
  for (const key of universe) {
    const entry = MODULE_REGISTRY_BY_KEY.get(key);
    if (entry?.alwaysOn) {
      out.set(key, true);
      continue;
    }

    const variants = spellings(key);

    // 1) organization override wins (any stored spelling)
    const overrideHit = variants.find((k) => overrideMap.has(k));
    if (overrideHit !== undefined) {
      out.set(key, overrideMap.get(overrideHit)!);
      continue;
    }
    // 2) stored plan entitlement row (any stored spelling)
    const rowHit = variants.find((k) => entitlementMap.has(k));
    if (rowHit !== undefined) {
      out.set(key, entitlementMap.get(rowHit)!);
      continue;
    }
    // 3) no stored row
    if (!planHasMatrix) {
      // Legacy plan without any matrix: keep the historical default.
      out.set(key, isPaidPlan || freemiumAlias(key));
      continue;
    }
    if (MODULE_REGISTRY_KEYS.has(key)) {
      // Newly shipped module: default to the plan's tier default.
      out.set(key, tierSet.has(key));
      continue;
    }
    // Legacy/custom key the plan matrix does not know: off (allow-list).
    out.set(key, false);
  }
  return out;
}
