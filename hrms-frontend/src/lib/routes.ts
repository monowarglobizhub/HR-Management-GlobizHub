// ============================================================
// Workspace Route Access Map — single source of truth
// ============================================================
// Both the Sidebar and the client-side RouteGuard derive their
// decisions from these rules, so navigation and direct-URL
// access can never drift apart. The BACKEND remains the real
// enforcement layer (PermissionsGuard / ModuleEntitlementGuard);
// this map only shapes the UI so users never land on pages
// they cannot use.
//
// v3.14.0 — CEO requirement: EVERY page is plan-selectable. Each
// rule now carries the canonical planModuleKey (keys match
// src/lib/plan-modules.ts / the backend module registry exactly).
// Always-on modules (dashboard, my_profile, billing, settings)
// intentionally have no planModuleKey.
// ============================================================

import { MODULE_REGISTRY } from "@/lib/plan-modules";

export interface RouteRule {
  /** Pathname prefix, e.g. "/workspace/leave/admin" (longest prefix wins) */
  prefix: string;
  /**
   * Sidebar module key required. For NON-adminOnly rules, non-admins
   * additionally pass when their designation/sidebar config includes this
   * key (mirrors Sidebar logic). adminOnly rules ignore it for access
   * purposes (v3.21.0) — it is only used for the blocked-screen label.
   */
  moduleKey?: string;
  /**
   * Admins = SUPER_ADMIN / OWNER / HR_HEAD. Non-admins are ALWAYS denied
   * (v3.21.0: designation-level grants do not open admin-only routes).
   */
  adminOnly?: boolean;
  /** Plan entitlement key — denied with an "upgrade" reason when not in plan */
  planModuleKey?: string;
}

/** Ordered evaluation happens by longest-prefix match — order here is irrelevant */
export const WORKSPACE_ROUTE_RULES: RouteRule[] = [
  // ----- Settings (most specific first conceptually; matching is longest-prefix) -----
  { prefix: "/workspace/settings/billing", moduleKey: "billing" }, // v3.31.0 designation-toggleable
  { prefix: "/workspace/leave/holidays", planModuleKey: "leave" },
  { prefix: "/workspace/settings/designations", adminOnly: true, planModuleKey: "designations" },
  { prefix: "/workspace/settings/user-access", moduleKey: "user_access", planModuleKey: "user_access" }, // v3.31.0 grantable
  { prefix: "/workspace/settings/access-grants", moduleKey: "user_access", planModuleKey: "user_access" }, // v3.31.0 grantable
  { prefix: "/workspace/settings/approval-hierarchy", moduleKey: "user_access", planModuleKey: "user_access" }, // v3.31.0 grantable
  { prefix: "/workspace/settings/payroll", adminOnly: true, planModuleKey: "salary_templates" },
  { prefix: "/workspace/settings", moduleKey: "settings" },

  // ----- Workspace console pages -----
  { prefix: "/workspace/reports", adminOnly: true, moduleKey: "reports", planModuleKey: "reports" },
  // v3.21.0: Finance dashboard — admin/HR cost, bonus & register console.
  // Rides on the "payroll" plan entitlement: all finance APIs are /payroll/*
  // and are backend-enforced under the "payroll" module (ROUTE_MODULE_MAP),
  // so the UI gate must match or plans with reports ON + payroll OFF would
  // open a page whose every call 403s. No moduleKey (admin-only access is
  // enforced strictly by role in resolveRouteAccess).
  { prefix: "/workspace/finance", adminOnly: true, planModuleKey: "payroll" },
  { prefix: "/workspace/surveys", planModuleKey: "surveys" },
  { prefix: "/workspace/onboarding", moduleKey: "onboarding", planModuleKey: "onboarding" },
  { prefix: "/workspace/recruitment", moduleKey: "recruitment", planModuleKey: "recruitment" },
  { prefix: "/workspace/training", adminOnly: true, moduleKey: "training", planModuleKey: "training" },
  // Org Chart is a sub-page of employees — the longer prefix keeps it separate
  { prefix: "/workspace/employees/org-chart", adminOnly: true, moduleKey: "employees", planModuleKey: "org_chart" },
  { prefix: "/workspace/employees", moduleKey: "employees", planModuleKey: "employees" },
  { prefix: "/workspace/resignation", moduleKey: "resignation", planModuleKey: "resignation" },
  { prefix: "/workspace/outsource", adminOnly: true, moduleKey: "outsource", planModuleKey: "outsource" },
  // v3.14: gated on its own key, not "appraisal" — plans can pick it separately
  { prefix: "/workspace/performance-monthly", moduleKey: "performance_monthly", planModuleKey: "performance_monthly" },
  { prefix: "/workspace/appraisal", moduleKey: "appraisal", planModuleKey: "appraisal" },
  { prefix: "/workspace/assets", moduleKey: "assets", planModuleKey: "assets" },
  // Peer Talk is available to ALL employee roles (CEO requirement, Dec 2026):
  // no sidebar-module requirement — only the tenant plan gate applies. The
  // sidebar entry is likewise shown to every signed-in role.
  // v3.14: canonical key "messages" (was the legacy "messaging")
  { prefix: "/workspace/messages", planModuleKey: "messages" },
  // AI Studio / OCR Assistant add-ons are plan-selectable
  { prefix: "/workspace/ai", planModuleKey: "ai_studio" },
  { prefix: "/workspace/ocr", planModuleKey: "ocr_assistant" },
  { prefix: "/workspace/billing", adminOnly: true },
  { prefix: "/workspace/attendance/approvals", adminOnly: true, planModuleKey: "attendance" },
  { prefix: "/workspace/attendance", moduleKey: "attendance", planModuleKey: "attendance" },

  // ----- Leave -----
  // v3.14: leave policies / approvals / self-service are separately selectable
  { prefix: "/workspace/leave/admin/settings", adminOnly: true, planModuleKey: "leave_policies" },
  { prefix: "/workspace/leave/admin", moduleKey: "leave_approvals", planModuleKey: "leave_approvals" },
  { prefix: "/workspace/leave", moduleKey: "leave", planModuleKey: "leave" },

  // ----- Schedules / shifts -----
  // v3.14: canonical keys per page (was the shared legacy "shift-swaps")
  { prefix: "/workspace/schedules/admin", moduleKey: "manage_schedules", planModuleKey: "manage_schedules" },
  { prefix: "/workspace/schedules/shift-swaps", moduleKey: "shifts", planModuleKey: "shift_swaps_request" },
  { prefix: "/workspace/schedules", moduleKey: "schedules", planModuleKey: "schedules" },
  { prefix: "/workspace/shifts", moduleKey: "shifts", planModuleKey: "shift_swaps" },

  // ----- Payroll & money -----
  { prefix: "/workspace/payroll/admin", adminOnly: true, planModuleKey: "payroll" },
  // v3.15.0: Gratuity (India) estimator — own page, rides on the payroll module
  // (same rule pattern as the payroll admin page)
  { prefix: "/workspace/payroll/gratuity", adminOnly: true, planModuleKey: "payroll" },
  // v3.14: the console page carries its own key (was "payroll")
  { prefix: "/workspace/payroll", adminOnly: true, planModuleKey: "payroll_console" },
  // v3.14: payslips carry their own key (was "payroll")
  { prefix: "/workspace/my-payslips", moduleKey: "payslips", planModuleKey: "payslips" },
  // Loans page self-selects the admin console vs employee self-service view
  { prefix: "/workspace/loans", planModuleKey: "loans" },
  // Expenses page self-selects: claim form + history for employees,
  // approvals & reimbursement console for HR / managers / owner
  { prefix: "/workspace/expenses", planModuleKey: "expenses" },

  // ----- Documents / tasks -----
  // v3.14: admin hub and employee vault are separately selectable
  { prefix: "/workspace/documents/admin", adminOnly: true, planModuleKey: "documents_admin" },
  { prefix: "/workspace/documents", moduleKey: "documents", planModuleKey: "documents" },
  { prefix: "/workspace/tasks", moduleKey: "tasks", planModuleKey: "tasks" },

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

// v3.14: module labels come from the canonical registry so the blocked
// screen, sidebar and plan matrix always agree on names.
const MODULE_LABELS: Record<string, string> = {
  ...Object.fromEntries(MODULE_REGISTRY.map((m) => [m.key, m.name])),
  // Keys that predate the registry but can still surface on the block screen
  shifts: "My Shifts",
  settings: "Settings",
};

export function moduleLabel(key?: string): string | undefined {
  if (!key) return undefined;
  return MODULE_LABELS[key] ?? key;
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
    // v3.21.0 security fix: admin-only routes no longer honour the
    // designation-level sidebar override. A designation whose config happens
    // to include the module key (e.g. "reports") previously passed this check
    // and could open admin-only consoles by typing the URL. Admin-only means
    // admin-only — only ctx.isAdminOrHR gets through.
    return {
      allowed: false,
      reason: "role",
      moduleLabel: moduleLabel(rule.moduleKey),
    };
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
