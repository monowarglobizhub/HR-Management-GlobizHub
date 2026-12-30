"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Activity,
  ShieldCheck,
  Users,
  CalendarClock,
  CalendarDays,
  Settings,
  Clock,
  Calendar,
  Briefcase,
  CheckSquare,
  FolderOpen,
  HelpCircle,
  CalendarCheck,
  CalendarIcon,
  Banknote,
  Calculator,
  UserCheck,
  GraduationCap,
  Sparkles,
  Network,
  MapPin,
  CreditCard,
  Wallet,
  IndianRupee,
  FileBarChart2,
  PiggyBank,
  ArrowLeftRight,
  MessageSquare,
  Boxes,
  Target,
  Receipt,
  BrainCircuit,
  ScanLine,
  BarChart3,
  DoorOpen,
  Building2,
  BadgeCheck,
  FileBadge,
  KeyRound,
  Goal,
  FileStack,
  Lock,
  GitBranch,
  UserCog,
  ScrollText,
  FileSpreadsheet,
  PanelLeftClose,
  PanelLeftOpen,
  UserCircle,
  type LucideIcon,
} from "lucide-react";
import { useViewMode } from "@/context/ViewModeContext";
import { usePermissions } from "@/context/PermissionContext";
import { usePlanModules } from "@/context/PlanModulesContext";
import api, { resolveAssetUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import Logo from "@/components/brand/Logo";
import { useBranding } from "@/lib/use-branding";

interface NavItem {
  key: string;
  name: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  adminOnly?: boolean;
  /** Plan-wise gating: hide when the module is not in the tenant's plan */
  planModuleKey?: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

export default function Sidebar({
  role,
  className,
}: {
  role?: string;
  className?: string;
}) {
  const pathname = usePathname();
  const { user, isViewAsUser } = useViewMode();
  const { sidebarModuleKeys, designation, canAccessModule } = usePermissions();
  const { isEnabled: planModuleEnabled, moduleUpgradePlan } = usePlanModules();

  const effectiveRoles: string[] = Array.from(
    new Set([
      ...(user?.role ? [user.role] : []),
      ...(Array.isArray((user as any)?.extraRoles) ? (user as any).extraRoles : []),
      ...(Array.isArray((user as any)?.effectiveRoles) ? (user as any).effectiveRoles : []),
      ...(Array.isArray((designation as any)?._effectiveRoles)
        ? (designation as any)._effectiveRoles
        : []),
    ]),
  );
  const isManagerMode = effectiveRoles.includes("MANAGER") && !isViewAsUser;
  const isSimulatedUser = effectiveRoles.includes("MANAGER") && isViewAsUser;
  const isAdminOrHR =
    effectiveRoles.includes("SUPER_ADMIN") ||
    effectiveRoles.includes("OWNER") ||
    effectiveRoles.includes("HR_HEAD");
  const isManagerOrAbove = isAdminOrHR || isManagerMode;

  // v3.8: collapsible sidebar (icons-only rail). The choice persists per
  // browser in localStorage so the workspace opens the way the user left it.
  const { sidebarLogoUrl } = useBranding();

  // v3.32.0 — white-labeling for EVERY workspace (the paid-only gate made
  // uploads look broken): fallback chain is uploaded sidebar logo → general
  // company logo → platform CMS mark → org-name lockup (initials disc) →
  // product emblem. The company name always comes from the workspace itself.
  const companyLogoUrl: string =
    user?.company?.settings?.sidebarLogo || user?.company?.settings?.companyLogo
      ? resolveAssetUrl(user.company.settings.sidebarLogo || user.company.settings.companyLogo)
      : "";
  const companyName: string =
    user?.company?.name || (user as any)?.companyName || "Workspace";
  // Platform CMS branding (GlobizHR's own mark) is used when the org has no
  // logo of its own.
  const brandLogoUrl: string = !companyLogoUrl ? sidebarLogoUrl || "" : "";
  // Org-name lockup: initials disc + name when no logo exists at all.
  const orgInitials = companyName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "G";
  // v3.29.0 — sidebar branding: platform defaults ∩ org toggles
  const [sidebarBranding, setSidebarBranding] = useState({
    showPoweredBy: true,
    showVersionNo: true,
  });
  useEffect(() => {
    api
      .get("/settings/branding")
      .then((r) => {
        if (r.data) {
          setSidebarBranding({
            showPoweredBy: r.data.showPoweredBy !== false,
            showVersionNo: r.data.showVersionNo !== false,
          });
        }
      })
      .catch(() => {});
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("globizhr_sidebar_collapsed") === "1") {
        setCollapsed(true);
      }
    } catch {
      /* private mode — ignore */
    }
  }, []);
  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("globizhr_sidebar_collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // v3.30.0 — plan-locked nav keys (rendered disabled + upgrade badge)
  const planLockedKeys = new Set<string>();

  // v3.29.0 — keys every role can see (plan gate still applies)
  const MY_SPACE_KEYS = [
    "my_attendance",
    "my_leave",
    "holidays",
    "my_payslips",
    "my_shifts",
    "my_performance",
    "my_surveys",
    "my_tasks",
    "my_documents",
  ];

  // Navigation structure based on requested layout.
  // v3.13.0: Dashboard leads the sidebar; Peer Talk follows right after it.
  const sections: NavSection[] = [
    {
      title: "Workspace",
      items: [
        {
          key: "dashboard",
          name: "Dashboard",
          href: "/workspace/dashboard",
          icon: LayoutDashboard,
        },
        {
          // v4.0: Employee-portal "My Profile" — personal + employment data,
          // skills and courses/certifications, visible to every role.
          key: "my_profile",
          name: "My Profile",
          href: "/workspace/my-profile",
          icon: UserCircle,
        },
        {
          key: "reports",
          name: "Reports",
          href: "/workspace/reports",
          icon: FileBarChart2,
          adminOnly: true,
          planModuleKey: "reports",
        },
        {
          // v3.21.0: Finance dashboard (admin/HR) — employer cost, bonuses
          // and payroll registers; rides on the "payroll" plan entitlement
          // (all finance APIs are /payroll/*, backend-enforced on "payroll")
          key: "finance",
          name: "Finance",
          href: "/workspace/finance",
          icon: IndianRupee,
          adminOnly: true,
          planModuleKey: "payroll",
        },
      ],
    },
    {
      title: "Communicate",
      items: [
        {
          key: "messages",
          name: "Peer Talk",
          href: "/workspace/messages",
          icon: MessageSquare,
          planModuleKey: "messages",
        },
      ],
    },
    {
      // v3.29.0 — MY SPACE: self-service for EVERY role (employees and
      // leadership alike). Admins/HR additionally get the manage sections
      // below; employees see exactly these plan-permitted pages.
      title: "My Space",
      items: [
        {
          key: "my_attendance",
          name: "My Attendance",
          href: "/workspace/attendance",
          icon: Clock,
          planModuleKey: "attendance",
        },
        {
          key: "my_leave",
          name: "My Leave",
          href: "/workspace/leave",
          icon: CalendarClock,
          planModuleKey: "leave",
        },
        {
          key: "holidays",
          name: "Holidays",
          href: "/workspace/leave/holidays",
          icon: CalendarDays,
          planModuleKey: "leave",
        },
        {
          key: "my_payslips",
          name: "My Payslips",
          href: "/workspace/my-payslips",
          icon: Banknote,
          planModuleKey: "payslips",
        },
        {
          key: "my_shifts",
          name: "My Shifts",
          href: "/workspace/schedules",
          icon: ArrowLeftRight,
          planModuleKey: "schedules",
        },
        {
          key: "my_performance",
          name: "My Performance",
          href: "/workspace/performance-monthly",
          icon: Goal,
          planModuleKey: "performance_monthly",
        },
        {
          key: "my_surveys",
          name: "My Surveys",
          href: "/workspace/surveys",
          icon: BarChart3,
          planModuleKey: "surveys",
        },
        {
          key: "my_tasks",
          name: "My Tasks",
          href: "/workspace/tasks",
          icon: CheckSquare,
          planModuleKey: "tasks",
        },
        {
          key: "my_documents",
          name: "My Documents",
          href: "/workspace/documents",
          icon: FolderOpen,
          planModuleKey: "documents",
        },
      ],
    },
    {
      title: "Talent Management",
      items: [
        {
          key: "onboarding",
          name: "Employee Onboarding",
          href: "/workspace/onboarding",
          icon: UserCheck,
          planModuleKey: "onboarding",
        },
        {
          key: "recruitment",
          name: "Recruitment Management",
          href: "/workspace/recruitment",
          icon: Briefcase,
          planModuleKey: "recruitment",
        },
        {
          key: "training",
          name: "Learning Management",
          href: "/workspace/training",
          icon: GraduationCap,
          adminOnly: true,
          planModuleKey: "training",
        },
      ],
    },
    {
      title: "Employee Management",
      items: [
        {
          key: "employees",
          name: "Core HR",
          href: "/workspace/employees",
          icon: Users,
          planModuleKey: "employees",
        },
        {
          key: "org_chart",
          name: "Org Chart",
          href: "/workspace/employees/org-chart",
          icon: Network,
          planModuleKey: "org_chart",
        },
        {
          key: "designations",
          name: "Designations",
          href: "/workspace/settings/designations",
          icon: BadgeCheck,
          planModuleKey: "designations",
        },
        {
          // v3.51.0 — credentials compliance dashboard (verify/reject workflow)
          key: "credentials_compliance",
          name: "Credentials Compliance",
          href: "/workspace/credentials/compliance-dashboard",
          icon: ShieldCheck,
          adminOnly: true,
          planModuleKey: "employees",
        },
        {
          // v3.51.0 — company credential register with verify/reject actions
          key: "credentials_register",
          name: "Credential Register",
          href: "/workspace/credentials/company",
          icon: FileBadge,
          adminOnly: true,
          planModuleKey: "employees",
        },
        {
          // v3.35.0 — direct Core HR menu items (departments were previously
          // only reachable inside Company Settings and the list there was
          // reported as not showing)
          key: "departments",
          name: "Departments",
          href: "/workspace/settings/departments",
          icon: Network,
          planModuleKey: "organization",
        },
        {
          key: "branches",
          name: "Branches",
          href: "/workspace/settings/branches",
          icon: MapPin,
          planModuleKey: "organization",
        },
        {
          key: "user_access",
          name: "User Access",
          href: "/workspace/settings/user-access",
          icon: KeyRound,
          planModuleKey: "user_access",
        },
        {
          // v3.30.0 — grant any module to a user/dept/role/designation
          key: "access_grants",
          name: "Access Grants",
          href: "/workspace/settings/access-grants",
          icon: UserCog,
          adminOnly: true,
          planModuleKey: "user_access",
        },
        {
          // v3.30.0 — power hierarchy + custom approval chains
          key: "approval_hierarchy",
          name: "Approval Hierarchy",
          href: "/workspace/settings/approval-hierarchy",
          icon: GitBranch,
          adminOnly: true,
          planModuleKey: "user_access",
        },
        {
          key: "resignation",
          name: "Exit Management",
          href: "/workspace/resignation",
          icon: DoorOpen,
          planModuleKey: "resignation",
        },
      ],
    },
    {
      title: "Attendance & Leave",
      items: [
        {
          // v3.29.0 — renamed for admins/HR: the same page renders the
          // all-employee console for them; employees use My Attendance above.
          key: "attendance",
          name: "Manage Attendance",
          href: "/workspace/attendance",
          icon: Clock,
          adminOnly: true,
          planModuleKey: "attendance",
        },
        {
          key: "attendance_live",
          name: "Live Board",
          href: "/workspace/attendance/live",
          icon: Activity,
          adminOnly: true,
          planModuleKey: "attendance",
        },
        {
          key: "attendance_approvals",
          name: "Attendance Approvals",
          href: "/workspace/attendance/approvals",
          icon: UserCheck,
          adminOnly: true,
          planModuleKey: "attendance",
        },
        {
          key: "shift_templates",
          name: "Shift Templates",
          href: "/workspace/shifts",
          icon: Clock,
          adminOnly: true,
          planModuleKey: "shifts",
        },
        {
          key: "manage_holidays",
          name: "Holiday Calendar",
          href: "/workspace/settings/holidays",
          icon: CalendarDays,
          adminOnly: true,
          planModuleKey: "leave",
        },
        {
          key: "leave_approvals",
          name: "Leave Approvals",
          href: "/workspace/leave/admin",
          icon: CalendarCheck,
          adminOnly: true,
          planModuleKey: "leave_approvals",
        },
        {
          key: "leave_policies",
          name: "Leave Policies",
          href: "/workspace/leave/admin/settings",
          icon: ScrollText,
          adminOnly: true,
          planModuleKey: "leave_policies",
        },
        {
          key: "shift_swaps_request",
          name: "Shift Swaps",
          href: "/workspace/schedules/shift-swaps",
          icon: CalendarCheck,
          planModuleKey: "shift_swaps_request",
        },
        // For Admin: Manage Schedules; For Employee: Schedules / Shifts
        isAdminOrHR || isManagerMode
          ? {
              key: "manage_schedules",
              name: "Manage Schedules",
              href: "/workspace/schedules/admin",
              icon: CalendarIcon,
              planModuleKey: "manage_schedules",
            }
          : {
              key: "schedules",
              name: "My Schedules",
              href: "/workspace/schedules",
              icon: Calendar,
              planModuleKey: "schedules",
            },
      ],
    },
    {
      // v3.9.9: money-related modules grouped together — payroll, salary
      // templates (previously buried in Settings → Payroll), expenses and loans
      // v3.12.0: label reflects the payroll legislation country (India today —
      // CompanySettings.payrollCountry defaults to "IN"; more countries planned)
      title: "Payroll (India)",
      items: [
        {
          // v3.29.0 — admins/HR only; employees use My Payslips (My Space)
          key: "payroll",
          name: "Payroll Management",
          href: "/workspace/payroll/admin",
          icon: Calculator,
          adminOnly: true,
          planModuleKey: "payroll",
        },
        // Payroll console overview (HR/admin) — links payslip dispatch & statutory quick actions
        ...(isAdminOrHR
          ? [
              {
                key: "payroll_console",
                name: "Payroll Console",
                href: "/workspace/payroll",
                icon: Wallet,
                planModuleKey: "payroll_console",
              },
              {
                key: "salary_sheet",
                name: "Editable Salary Sheet",
                href: "/workspace/payroll/salary-sheet",
                icon: FileSpreadsheet,
                adminOnly: true,
                planModuleKey: "payroll",
              },
              {
                key: "statutory_epf_esi",
                name: "EPF & ESIC Statutory",
                href: "/workspace/payroll/statutory",
                icon: ShieldCheck,
                adminOnly: true,
                planModuleKey: "payroll",
              },
              {
                key: "gratuity",
                name: "Gratuity",
                href: "/workspace/payroll/gratuity",
                icon: PiggyBank,
                planModuleKey: "payroll",
              },
              {
                key: "salary_templates",
                name: "Salary Templates",
                href: "/workspace/settings/payroll",
                icon: FileSpreadsheet,
                adminOnly: true,
                planModuleKey: "salary_templates",
              },
            ]
          : []),
        // Expense claims (employee self-service) & approvals / reimbursement
        // console (HR, managers, owner) — the page switches per role
        {
          key: "expenses",
          name: "Expense Management",
          href: "/workspace/expenses",
          icon: Receipt,
          planModuleKey: "expenses",
        },
        // Loans & salary advances (admin console / employee self-service) —
        // the page renders the right experience per role; plan-gated only.
        {
          key: "loans",
          name: "Loans & Advances",
          href: "/workspace/loans",
          icon: PiggyBank,
          planModuleKey: "loans",
        },
      ],
    },
    {
      title: "Performance",
      items: [
        {
          key: "appraisal",
          name: "Performance Management",
          href: "/workspace/appraisal",
          icon: Target,
          planModuleKey: "appraisal",
        },

      ],
    },
    {
      // v3.9.9: day-to-day operational modules grouped together
      title: "Operations",
      items: [
        {
          // v3.29.0 — admin console; employees use My Tasks / My Documents
          key: "documents_admin",
          name: "Documents (Admin)",
          href: "/workspace/documents/admin",
          icon: FileStack,
          adminOnly: true,
          planModuleKey: "documents_admin",
        },
        {
          key: "assets",
          name: "Asset Management",
          href: "/workspace/assets",
          icon: Boxes,
          planModuleKey: "assets",
        },
        {
          key: "outsource",
          name: "Outsource",
          href: "/workspace/outsource",
          icon: Building2,
          planModuleKey: "outsource",
        },
      ],
    },
    {
      // v3.9.9: system / configuration + AI add-ons at the bottom
      title: "System & AI",
      items: [
        {
          // v3.31.0 — designation-toggleable: hide it from ANYONE (incl.
          // admins) by switching it off in the designation editor.
          key: "billing",
          name: "Subscription & Billing",
          href: "/workspace/settings/billing",
          icon: CreditCard,
        },
        {
          key: "settings",
          name: "Settings",
          href: "/workspace/settings",
          icon: Settings,
        },
        {
          key: "ai_studio",
          name: "AI Studio",
          href: "/workspace/ai",
          icon: BrainCircuit,
          badge: "New",
          // v3.16.0: admin/HR only — attrition, payroll and resume intelligence
          // is people-ops tooling; employees never see it in the nav.
          adminOnly: true,
          planModuleKey: "ai_studio",
        },
        {
          key: "ocr_assistant",
          name: "OCR Assistant",
          href: "/workspace/ocr",
          icon: ScanLine,
          adminOnly: true,
          badge: "New",
          planModuleKey: "ocr_assistant",
        },
      ],
    },
  ];

  // Helper to test if a user has access to a nav item
  const isItemVisible = (item: NavItem): boolean => {
    // Strict adminOnly gate: NEVER let plain EMPLOYEE see "Manage Attendance",
    // "Live Board", "Company Register", or "Leave Approvals" via the shared
    // "attendance" / "leave" self-service sidebar key!
    if (item.adminOnly && !isAdminOrHR) {
      const canUseManagerOps =
        !isViewAsUser &&
        isManagerMode &&
        [
          "attendance",
          "attendance_live",
          "attendance_approvals",
          "leave_approvals",
        ].includes(item.key);
      if (!canUseManagerOps) return false;
    }

    // v3.30.0 — plan-wise gating: modules NOT included in the tenant's plan
    // stay VISIBLE but render disabled with an "Upgrade to {plan}" badge
    // (the plan name comes from the DB entitlement matrix), so admins see
    // what exists and what to upgrade. Enforcement remains server-side.
    if (item.planModuleKey && !planModuleEnabled(item.planModuleKey)) {
      planLockedKeys.add(item.key);
    }

    // v3.29.0 — My Space self-service pages are visible to EVERY role
    // (plan-gated above; the pages themselves switch per role)
    if (item.key && MY_SPACE_KEYS.includes(item.key)) return true;

    // v3.22.1: EMPLOYEES see ONLY their own related items. The blanket
    // bypasses further below (loans, messages, assets, appraisal, expenses,
    // my_profile, ocr/surveys) were hardcoded-visible for every role; from
    // now on employees get exactly what their designation/role grants via
    // permissions.ts SIDEBAR_MODULES defaultRoles, plus dashboard and
    // my_profile. The adminOnly + plan gates above still apply to them.
    if (role === "EMPLOYEE") {
      // My Space keys already passed above; employees see only these plus
      // whatever their designation grants via permissions.ts.
      return (
        item.key === "dashboard" ||
        item.key === "my_profile" ||
        sidebarModuleKeys.includes(item.key) ||
        canAccessModule(item.key)
      );
    }

    // Designations is accessible for Admins and HR
    if (item.key === "designations") {
      return isAdminOrHR || sidebarModuleKeys.includes("designations");
    }

    // v3.35.0 — dedicated Departments / Branches pages ride the
    // organization module (Admin/HR by default, or when the user's
    // designation grants it)
    if (item.key === "departments" || item.key === "branches") {
      return (
        isAdminOrHR ||
        canAccessModule("organization") ||
        sidebarModuleKeys.includes("organization")
      );
    }

    // v3.31.0 — access consoles (User Access, Access Grants, Approval
    // Hierarchy) are visible to Admin/HR by default AND to anyone whose
    // designation explicitly includes the module, so access management is
    // fully delegable and honors the designation editor's toggles.
    if (item.key === "user_access") {
      return isAdminOrHR || sidebarModuleKeys.includes("user_access");
    }
    if (item.key === "access_grants" || item.key === "approval_hierarchy") {
      return isAdminOrHR || sidebarModuleKeys.includes("user_access");
    }

    // Org Chart rides on the Employees module (it was previously unreachable)
    if (item.key === "org_chart") {
      return isAdminOrHR || sidebarModuleKeys.includes("employees");
    }

    // Intelligence suite add-ons (OCR Assistant, Surveys) are self-service for
    // every signed-in role — no permission grant needed. AI Studio sits above
    // with adminOnly: true so the adminOnly check at the top hides it for
    // employees. Plan gating for these (and every other module) is applied
    // above via planModuleKey.
    if (["ocr_assistant", "surveys"].includes(item.key)) {
      return true;
    }

    // Loans self-service is available to everyone (plan gate still applies);
    // the page itself switches between admin console and self-service view
    if (item.key === "loans") {
      return true;
    }

    // Messaging, assets, performance and expenses pages follow the loans
    // pattern: everyone gets an entry, the page switches console vs self-service
    if (["messages", "assets", "appraisal", "expenses"].includes(item.key)) {
      return true;
    }

    // v4.0: My Profile is a self-service page — every signed-in role sees it
    if (item.key === "my_profile") {
      return true;
    }

    // Reports is an admin/HR console (or explicit designation grant)
    if (item.key === "reports") {
      return isAdminOrHR || sidebarModuleKeys.includes("reports");
    }

    // Direct access check via permissions
    // v3.31.0 — Subscription & Billing is a designation-level toggle (the
    // admin can hide it from admins/HR by switching it off in the
    // designation editor); defaults include it for Owner/Super Admin.
    if (item.key === "billing") {
      return sidebarModuleKeys.includes("billing");
    }
    if (sidebarModuleKeys.includes(item.key)) return true;

    // Admin has access to standard modules
    if (isAdminOrHR) {
      const adminKeys = [
        "dashboard",
        "reports",
        // v3.21.0: Finance dashboard (admin/HR console)
        "finance",
        "onboarding",
        "recruitment",
        "training",
        "employees",
        "org_chart",
        "designations",
        "resignation",
        "attendance",
        "leave_approvals",
        "leave_policies",
        "shift_swaps",
        "shift_swaps_request",
        "manage_schedules",
        "payroll",
        "payroll_console",
        // v3.15.0: gratuity estimator page (Payroll India section)
        "gratuity",
        // v3.9.9: salary templates now a first-class nav item (settings/payroll)
        "salary_templates",
        "loans",
        "expenses",
        "documents_admin",
        "tasks",
        "settings",
        // Modules that were previously orphaned (no SIDEBAR_MODULES entry,
        // so admins could never see them either)
        "outsource",
        "messages",
        "assets",
        "appraisal",
        "performance_monthly",
        // v3.9.7: new add-ons + feedback module
        "ai_studio",
        "ocr_assistant",
        "surveys",
      ];
      return adminKeys.includes(item.key);
    }

    return canAccessModule?.(item.key) ?? false;
  };

  // Filter sections and items based on permissions
  const filteredSections = sections
    .map((section) => ({
      ...section,
      items: section.items.filter(isItemVisible),
    }))
    .filter((section) => section.items.length > 0);

  // Collect all visible links for active URL calculation
  const allVisibleItems = filteredSections.flatMap((s) => s.items);

  // Longest-prefix match for active link
  const activeHref = allVisibleItems
    .filter(
      (link) => pathname === link.href || pathname.startsWith(`${link.href}/`)
    )
    .sort(
      (firstLink, secondLink) => secondLink.href.length - firstLink.href.length
    )[0]?.href;

  return (
    <aside
      className={cn(
        "shrink-0 flex flex-col justify-between border-r border-hairline border-separator material-translucent select-none bg-sidebar/80 backdrop-blur-xl transition-[width] duration-200 ease-out",
        collapsed ? "w-[76px]" : "w-[264px]",
        className
      )}
    >
      <div className="flex flex-col flex-1 min-h-0">
        {/* Brand Header — clean single-row layout (role & designation display lives cleanly in top Navbar) */}
        <div
          className={cn(
            "h-16 flex items-center border-b border-hairline border-separator shrink-0",
            collapsed ? "flex-col justify-center gap-1 px-1.5" : "justify-between gap-2 px-4"
          )}
        >
          <div className="flex items-center justify-between gap-2 w-full min-w-0">
            {collapsed ? (
              <Link
                href="/workspace/dashboard"
                className="flex items-center justify-center w-full"
                title={companyName}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {companyLogoUrl ? (
                  <img
                    src={companyLogoUrl}
                    alt={companyName}
                    className="h-7 w-auto max-w-[60px] object-contain"
                  />
                ) : brandLogoUrl ? (
                  <Image
                    src={brandLogoUrl}
                    alt="GlobizHR"
                    width={64}
                    height={28}
                    className="h-7 w-auto max-w-[60px] object-contain"
                  />
                ) : (
                  <span
                    className="flex items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-[11px] w-7 h-7 shrink-0"
                    title={companyName}
                  >
                    {orgInitials}
                  </span>
                )}
              </Link>
            ) : (
              <Link href="/workspace/dashboard" className="flex items-center gap-2.5 min-w-0" title={companyName}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {companyLogoUrl ? (
                  <img
                    src={companyLogoUrl}
                    alt={companyName}
                    className="h-8 w-auto max-w-[165px] object-contain"
                  />
                ) : brandLogoUrl ? (
                  <Image
                    src={brandLogoUrl}
                    alt="GlobizHR"
                    width={165}
                    height={32}
                    className="h-8 w-auto max-w-[165px] object-contain"
                  />
                ) : (
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="flex items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-[11px] w-8 h-8 shrink-0">
                      {orgInitials}
                    </span>
                    <span className="truncate text-sm font-semibold text-foreground">
                      {companyName}
                    </span>
                  </span>
                )}
              </Link>
            )}

            {!collapsed && (
              <button
                type="button"
                onClick={toggleCollapse}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="p-1.5 rounded-lg shrink-0 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <PanelLeftClose className="size-4" />
              </button>
            )}
          </div>

          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapse}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <PanelLeftOpen className="size-4" />
            </button>
          )}
        </div>

        {/* Grouped Navigation Links */}
        <nav
          className={cn(
            "flex-1 py-3 space-y-4 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:'none'] [scrollbar-width:'none']",
            collapsed ? "px-2" : "px-3"
          )}
        >
          {filteredSections.map((section) => (
            <div key={section.title} className="space-y-1">
              {/* Section Header (hidden in the icons-only rail) */}
              {!collapsed && (
                <div className="px-2.5 pb-1 pt-1 text-[11px] font-bold text-muted-foreground/70 uppercase tracking-[0.06em]">
                  {section.title}
                </div>
              )}

              {/* Section Links */}
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.href === activeHref;
                  // v3.30.0 — plan-locked: disabled row + "Upgrade to {plan}"
                  const upgradePlan = item.planModuleKey
                    ? moduleUpgradePlan[item.planModuleKey]
                    : undefined;
                  const planLocked = item.key ? planLockedKeys.has(item.key) : false;

                  if (planLocked) {
                    const tip = upgradePlan
                      ? `${item.name} — included in ${upgradePlan.name}. Upgrade to unlock.`
                      : `${item.name} — not included in your current plan.`;
                    return (
                      <div
                        key={item.href}
                        title={tip}
                        className="group relative flex items-center min-h-[36px] px-2.5 py-1.5 rounded-[10px] text-[13.5px] tracking-tight select-none opacity-55 cursor-not-allowed text-muted-foreground/70"
                      >
                        <Icon className={cn("size-[18px] shrink-0 text-muted-foreground/60 stroke-[1.6]", !collapsed && "mr-2.5")} />
                        {!collapsed && <span className="truncate">{item.name}</span>}
                        {!collapsed && (
                          <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25">
                            <Lock className="size-3" />
                            {upgradePlan ? `Upgrade to ${upgradePlan.name}` : "Upgrade"}
                          </span>
                        )}
                        {collapsed && (
                          <span className="absolute right-1 top-1 size-2 rounded-full bg-amber-500/80" />
                        )}
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.name : undefined}
                      className={cn(
                        "group relative flex items-center min-h-[36px] px-2.5 py-1.5 rounded-[10px] text-[13.5px] tracking-tight transition-all duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98]",
                        collapsed && "justify-center px-0 min-h-[38px]",
                        isActive
                          ? "bg-primary/12 text-primary font-semibold shadow-xs dark:bg-primary/20"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground font-medium"
                      )}
                    >
                      {/* Active indicator bar */}
                      {isActive && (
                        <span className="absolute left-1 top-2 bottom-2 w-1 rounded-full bg-primary" />
                      )}

                      <Icon
                        className={cn(
                          "size-[18px] shrink-0 transition-colors",
                          !collapsed && "mr-2.5",
                          isActive
                            ? "text-primary stroke-[2.2]"
                            : "text-muted-foreground group-hover:text-foreground stroke-[1.6]"
                        )}
                      />

                      {!collapsed && <span className="truncate">{item.name}</span>}

                      {!collapsed && item.badge && (
                        <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/20 text-primary">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Footer / Support Link */}
      <div
        className={cn(
          "p-3 border-t border-hairline border-separator shrink-0 material-translucent",
          collapsed && "px-2"
        )}
      >
        <Link
          href="/workspace/support"
          title={collapsed ? "Employee Helpdesk" : undefined}
          className={cn(
            "flex items-center w-full min-h-[36px] px-2.5 py-1.5 text-[13.5px] font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground rounded-[10px] transition-all duration-150 active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-primary",
            collapsed && "justify-center px-0"
          )}
        >
          <HelpCircle className="size-[18px] shrink-0 text-muted-foreground stroke-[1.6]" />
          {!collapsed && <span className="ml-2.5">Employee Helpdesk</span>}
        </Link>

        {/* v3.29.0 — seller attribution, now toggleable: platform defaults
            (super-admin) AND-ed with the org's own branding switches. The
            version number is likewise switchable. */}
        {sidebarBranding.showPoweredBy &&
          (collapsed ? (
            <p className="mt-1 text-center text-[9px] font-semibold tracking-wide text-label-tertiary select-none">
              GB
            </p>
          ) : (
            <p className="mt-1.5 text-center text-[10px] font-medium text-label-tertiary select-none">
              Powered by{" "}
              <span className="font-semibold text-label-secondary">GlobizHR</span>
              {sidebarBranding.showVersionNo && (
                <span className="ml-1 font-mono text-[9px] text-label-tertiary">
                  v3.33.0
                </span>
              )}
            </p>
          ))}
      </div>
    </aside>
  );
}
