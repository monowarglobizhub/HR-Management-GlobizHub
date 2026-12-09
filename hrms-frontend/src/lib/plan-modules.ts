// ============================================================
// Plan Module Registry — single source of truth for module keys
// ============================================================
// v3.14.0 — CEO requirement: every page is plan-selectable per
// subscription. This local registry mirrors the backend registry
// served at GET /platform/subscriptions/modules/registry (auth:
// platform admin). It is used as a FALLBACK when that endpoint is
// unavailable and as tenant-side metadata (labels, grouping,
// always-on flags) for gates and upgrade prompts.
//
// Keys MUST match the backend exactly. `alwaysOn` modules are part
// of every plan and are never hidden or gated.
// ============================================================

export interface PlanModuleRegistryEntry {
  /** Canonical module key — matches the backend registry exactly */
  key: string;
  /** Human-readable module name */
  name: string;
  /** One-line description shown in the plan matrix ("details") */
  description: string;
  /** Grouping shown as a badge in the matrix (mirrors sidebar sections) */
  group: string;
  /** Always on in every plan — never hidden, never gated */
  alwaysOn?: boolean;
}

export const MODULE_REGISTRY: PlanModuleRegistryEntry[] = [
  // ── Workspace ────────────────────────────────────────────────
  {
    key: "dashboard",
    name: "Dashboard",
    description: "Personalized home with KPIs, quick actions and announcements.",
    group: "Workspace",
    alwaysOn: true,
  },
  {
    key: "my_profile",
    name: "My Profile",
    description: "Employee self-service profile, employment data and skills.",
    group: "Workspace",
    alwaysOn: true,
  },
  {
    key: "reports",
    name: "Reports",
    description: "Cross-module reports and exportable analytics for admins.",
    group: "Workspace",
  },

  // ── Communicate ──────────────────────────────────────────────
  {
    key: "messages",
    name: "Peer Talk (Messages)",
    description: "Staff messaging, group chats and file sharing.",
    group: "Communicate",
  },

  // ── Feedback ─────────────────────────────────────────────────
  {
    key: "surveys",
    name: "Employee Survey",
    description: "Surveys, pulse checks and feedback analytics.",
    group: "Feedback",
  },

  // ── Talent Management ────────────────────────────────────────
  {
    key: "onboarding",
    name: "Employee Onboarding",
    description: "Structured onboarding journeys for new joiners.",
    group: "Talent Management",
  },
  {
    key: "recruitment",
    name: "Recruitment Management",
    description: "Recruitment ATS — openings, pipeline and offers.",
    group: "Talent Management",
  },
  {
    key: "training",
    name: "Learning Management",
    description: "Courses, training sessions and competency tracking.",
    group: "Talent Management",
  },

  // ── Employee Management ──────────────────────────────────────
  {
    key: "employees",
    name: "Core HR",
    description: "Employee directory, records and lifecycle events.",
    group: "Employee Management",
  },
  {
    key: "org_chart",
    name: "Org Chart",
    description: "Visual organization chart across departments.",
    group: "Employee Management",
  },
  {
    key: "designations",
    name: "Designations",
    description: "Designation master, grades and designation colors.",
    group: "Employee Management",
  },
  {
    key: "user_access",
    name: "User Access",
    description: "Roles, permissions and access-control console.",
    group: "Employee Management",
  },
  {
    key: "resignation",
    name: "Exit Management",
    description: "Resignations, clearances and exit tracking.",
    group: "Employee Management",
  },

  // ── Attendance & Leave ───────────────────────────────────────
  {
    key: "attendance",
    name: "Attendance",
    description: "Attendance capture, regularization and reports.",
    group: "Attendance & Leave",
  },
  {
    key: "leave_approvals",
    name: "Leave Approvals",
    description: "Leave approval console for managers and HR.",
    group: "Attendance & Leave",
  },
  {
    key: "leave",
    name: "Leave",
    description: "Employee leave balances, applications and history.",
    group: "Attendance & Leave",
  },
  {
    key: "leave_policies",
    name: "Leave Policies",
    description: "Leave types, quotas and policy configuration.",
    group: "Attendance & Leave",
  },
  {
    key: "shift_swaps",
    name: "My Shifts",
    description: "Personal roster and self-service shift swap requests.",
    group: "Attendance & Leave",
  },
  {
    key: "shift_swaps_request",
    name: "Shift Swaps",
    description: "Shift swap marketplace between colleagues.",
    group: "Attendance & Leave",
  },
  {
    key: "manage_schedules",
    name: "Manage Schedules",
    description: "Admin roster builder and shift assignment.",
    group: "Attendance & Leave",
  },
  {
    key: "schedules",
    name: "My Schedules",
    description: "Personal shift timetable for employees.",
    group: "Attendance & Leave",
  },

  // ── Payroll ──────────────────────────────────────────────────
  {
    key: "payroll",
    name: "Payroll Management",
    description: "Payroll processing with India statutory compliance.",
    group: "Payroll",
  },
  {
    key: "payslips",
    name: "My Payslips",
    description: "Employee payslip history, viewing and downloads.",
    group: "Payroll",
  },
  {
    key: "payroll_console",
    name: "Payroll Console",
    description: "Payslip dispatch overview and statutory quick actions.",
    group: "Payroll",
  },
  {
    key: "salary_templates",
    name: "Salary Templates",
    description: "Salary structure templates and earning components.",
    group: "Payroll",
  },
  {
    key: "expenses",
    name: "Expense Management",
    description: "Expense claims, approvals and reimbursement.",
    group: "Payroll",
  },
  {
    key: "loans",
    name: "Loans & Advances",
    description: "Salary advances and loans with EMI tracking.",
    group: "Payroll",
  },

  // ── Performance ──────────────────────────────────────────────
  {
    key: "appraisal",
    name: "Performance Management",
    description: "Appraisal cycles, goals and performance reviews.",
    group: "Performance",
  },
  {
    key: "performance_monthly",
    name: "Monthly Targets",
    description: "Monthly targets, self-assessment and review flow.",
    group: "Performance",
  },

  // ── Operations ───────────────────────────────────────────────
  {
    key: "tasks",
    name: "Tasks",
    description: "Task assignment and tracking across teams.",
    group: "Operations",
  },
  {
    key: "documents_admin",
    name: "Documents (Admin)",
    description: "Company-wide document hub and policy publishing.",
    group: "Operations",
  },
  {
    key: "documents",
    name: "Documents",
    description: "Personal document vault for employees.",
    group: "Operations",
  },
  {
    key: "assets",
    name: "Asset Management",
    description: "Company asset allocation, custody and returns.",
    group: "Operations",
  },
  {
    key: "outsource",
    name: "Outsource",
    description: "Outsourced partner staff and vendor management.",
    group: "Operations",
  },

  // ── System & AI ──────────────────────────────────────────────
  {
    key: "billing",
    name: "Subscription & Billing",
    description: "Plan, seats and billing for the workspace.",
    group: "System & AI",
    alwaysOn: true,
  },
  {
    key: "settings",
    name: "Settings",
    description: "Workspace configuration and preferences.",
    group: "System & AI",
    alwaysOn: true,
  },
  {
    key: "ai_studio",
    name: "AI Studio",
    description: "AI content and insight generation for HR.",
    group: "System & AI",
  },
  {
    key: "ocr_assistant",
    name: "OCR Assistant",
    description: "OCR extraction for documents and ID proofs.",
    group: "System & AI",
  },
];

/** Registry entries that are part of every plan (never gated). */
export const ALWAYS_ON_MODULE_KEYS: string[] = MODULE_REGISTRY.filter(
  (m) => m.alwaysOn,
).map((m) => m.key);

/** Plan-selectable (non-alwaysOn) registry entries. */
export const SELECTABLE_MODULES: PlanModuleRegistryEntry[] = MODULE_REGISTRY.filter(
  (m) => !m.alwaysOn,
);

/** All distinct groups in registry order. */
export const MODULE_GROUPS: string[] = [
  ...new Set(MODULE_REGISTRY.map((m) => m.group)),
];

export function findModuleEntry(
  key: string,
): PlanModuleRegistryEntry | undefined {
  return MODULE_REGISTRY.find((m) => m.key === key);
}

/** Friendly label for a module key (falls back to the key itself). */
export function moduleDisplayName(key: string): string {
  return findModuleEntry(key)?.name ?? key;
}
