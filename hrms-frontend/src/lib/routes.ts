// ============================================================
// Workspace Route Access Map — single source of truth
// ============================================================
// Both the Sidebar and the client-side RouteGuard derive their
// decisions from these rules, so navigation and direct-URL
// access can never drift apart. The BACKEND remains the real
// enforcement layer (PermissionsGuard / ModuleEntitlementGuard);
// this map only shapes the UI so users never land on pages
// they cannot use.
// ============================================================

export interface RouteRule {
  /** Pathname prefix, e.g. "/workspace/leave/admin" (longest prefix wins) */
  prefix: string;
  /**
   * Sidebar module key required. Non-admins additionally pass when their
   * designation/sidebar config includes this key (mirrors Sidebar logic).
   */
  moduleKey?: string;
  /** Admins = SUPER_ADMIN / OWNER / HR_HEAD. Non-admins need moduleKey (above). */
  adminOnly?: boolean;
  /** Plan entitlement key — denied with an "upgrade" reason when not in plan */
  planModuleKey?: string;
}

/** Ordered evaluation happens by longest-prefix match — order here is irrelevant */
export const WORKSPACE_ROUTE_RULES: RouteRule[] = [
  // ----- Settings (most specific first conceptually; matching is longest-prefix) -----
  { prefix: "/workspace/settings/billing", adminOnly: true },
  { prefix: "/workspace/settings/designations", adminOnly: true },
  { prefix: "/workspace/settings/user-access", adminOnly: true },
  { prefix: "/workspace/settings", moduleKey: "settings" },

  // ----- Workspace console pages -----
  { prefix: "/workspace/reports", adminOnly: true, moduleKey: "reports", planModuleKey: "reports" },
  { prefix: "/workspace/onboarding", moduleKey: "onboarding" },
  { prefix: "/workspace/recruitment", moduleKey: "recruitment", planModuleKey: "recruitment" },
  { prefix: "/workspace/training", adminOnly: true, moduleKey: "training", planModuleKey: "training" },
  { prefix: "/workspace/employees", moduleKey: "employees" },
  { prefix: "/workspace/resignation", moduleKey: "resignation" },
  { prefix: "/workspace/outsource", adminOnly: true, moduleKey: "outsource" },
  { prefix: "/workspace/performance-monthly", moduleKey: "performance_monthly", planModuleKey: "appraisal" },
  { prefix: "/workspace/appraisal", moduleKey: "appraisal", planModuleKey: "appraisal" },
  { prefix: "/workspace/assets", moduleKey: "assets", planModuleKey: "assets" },
  { prefix: "/workspace/messages", moduleKey: "messages", planModuleKey: "messaging" },
  { prefix: "/workspace/billing", adminOnly: true },
  { prefix: "/workspace/attendance/approvals", adminOnly: true },
  { prefix: "/workspace/attendance", moduleKey: "attendance" },

  // ----- Leave -----
  { prefix: "/workspace/leave/admin/settings", adminOnly: true },
  { prefix: "/workspace/leave/admin", moduleKey: "leave_approvals" },
  { prefix: "/workspace/leave", moduleKey: "leave" },

  // ----- Schedules / shifts -----
  { prefix: "/workspace/schedules/admin", moduleKey: "manage_schedules" },
  { prefix: "/workspace/schedules/shift-swaps", moduleKey: "shifts", planModuleKey: "shift-swaps" },
  { prefix: "/workspace/schedules", moduleKey: "schedules" },
  { prefix: "/workspace/shifts", moduleKey: "shifts", planModuleKey: "shift-swaps" },

  // ----- Payroll & money -----
  { prefix: "/workspace/payroll/admin", adminOnly: true, planModuleKey: "payroll" },
  { prefix: "/workspace/payroll", adminOnly: true, planModuleKey: "payroll" },
  { prefix: "/workspace/my-payslips", moduleKey: "payslips", planModuleKey: "payroll" },
  // Loans page self-selects the admin console vs employee self-service view
  { prefix: "/workspace/loans", planModuleKey: "loans" },
  // Expenses page self-selects: claim form + history for employees,
  // approvals & reimbursement console for HR / managers / owner
  { prefix: "/workspace/expenses" },

  // ----- Documents / tasks -----
  { prefix: "/workspace/documents/admin", adminOnly: true },
  { prefix: "/workspace/documents", moduleKey: "documents" },
  { prefix: "/workspace/tasks", moduleKey: "tasks" },

  // NOTE: /workspace/dashboard, /workspace/profile, /workspace/support and
  // any future self-service page intentionally have NO rule — they are
  // available to every authenticated workspace user.
];

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; reason: "role" | "module" | "plan"; moduleLabel?: string; planModuleKey?: string };

export interface RouteAccessContext {
  /** SUPER_ADMIN / OWNER / HR_HEAD */
  isAdminOrHR: boolean;
  /** Sidebar module keys of the effective user (view-as aware) */
  sidebarModuleKeys: string[];
  /** Plan entitlement check (defaults to true when plan data not loaded) */
  planEnabled: (moduleKey: string) => boolean;
}

/** Human labels for plan modules on the blocked screen */
const PLAN_MODULE_LABELS: Record<string, string> = {
  payroll: "Payroll & statutory compliance",
  recruitment: "Recruitment ATS",
  training: "Training & competency",
  credentials: "Professional credentials",
  india: "India statutory (EPF/ESI/PT)",
  loans: "Loans & advances",
  reports: "Reports & exports",
  "shift-swaps": "Shift swaps",
  appraisal: "Performance & appraisals",
  messaging: "Messages",
  assets: "Assets",
};

const MODULE_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  onboarding: "Onboarding",
  recruitment: "Recruitment",
  training: "Training & Development",
  employees: "Employees",
  attendance: "Attendance",
  schedules: "Schedules",
  leave: "Leave",
  leave_approvals: "Leave Approvals",
  leave_policies: "Leave Policies",
  payslips: "My Payslips",
  payroll: "Payroll Processing",
  expenses: "Expenses",
  shifts: "Shifts",
  tasks: "Tasks",
  documents: "Documents",
  documents_admin: "Documents (Admin)",
  manage_schedules: "Manage Schedules",
  resignation: "Resignations",
  settings: "Settings",
  reports: "Reports",
  outsource: "Outsourced Staffing",
  appraisal: "Performance Appraisals",
  performance_monthly: "Monthly Performance Targets",
  messages: "Messages",
  assets: "Assets",
  loans: "Loans & Advances",
};

export function moduleLabel(key?: string): string | undefined {
  if (!key) return undefined;
  return MODULE_LABELS[key] ?? PLAN_MODULE_LABELS[key] ?? key;
}

/**
 * Decide whether the current user may open a workspace path.
 * Longest matching prefix wins; paths without a rule are open to
 * every authenticated workspace user (dashboard, profile, support...).
 */
export function resolveRouteAccess(
  pathname: string,
  ctx: RouteAccessContext,
): AccessDecision {
  const candidates = WORKSPACE_ROUTE_RULES.filter(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`),
  );
  // Longest prefix wins (most specific rule)
  const rule = candidates.sort((a, b) => b.prefix.length - a.prefix.length)[0];
  if (!rule) return { allowed: true };

  if (rule.planModuleKey && !ctx.planEnabled(rule.planModuleKey)) {
    return {
      allowed: false,
      reason: "plan",
      planModuleKey: rule.planModuleKey,
      moduleLabel: moduleLabel(rule.planModuleKey),
    };
  }

  const hasModule = rule.moduleKey
    ? ctx.isAdminOrHR || ctx.sidebarModuleKeys.includes(rule.moduleKey)
    : true;

  if (rule.adminOnly && !ctx.isAdminOrHR) {
    // Designation-level override: non-admins may still pass when their
    // sidebar config explicitly grants the module (mirrors the Sidebar)
    if (!rule.moduleKey || !ctx.sidebarModuleKeys.includes(rule.moduleKey)) {
      return {
        allowed: false,
        reason: "role",
        moduleLabel: moduleLabel(rule.moduleKey),
      };
    }
  }

  if (!rule.adminOnly && rule.moduleKey && !hasModule) {
    return {
      allowed: false,
      reason: "module",
      moduleLabel: moduleLabel(rule.moduleKey),
    };
  }

  return { allowed: true };
}
