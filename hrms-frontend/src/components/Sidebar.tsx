"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  CalendarClock,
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
  KeyRound,
  Goal,
  FileStack,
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
  const { isEnabled: planModuleEnabled } = usePlanModules();

  const isManagerMode = user?.role === "MANAGER" && !isViewAsUser;
  const isSimulatedUser = user?.role === "MANAGER" && isViewAsUser;
  const isAdminOrHR =
    user?.role === "SUPER_ADMIN" ||
    user?.role === "OWNER" ||
    user?.role === "HR_HEAD";

  // v3.8: collapsible sidebar (icons-only rail). The choice persists per
  // browser in localStorage so the workspace opens the way the user left it.
  const { sidebarLogoUrl } = useBranding();

  // v3.27.0 — white-labeling: paid (premium) workspaces get THEIR OWN logo
  // in the sidebar; freemium workspaces keep the GlobizHR brand. The company
  // name always comes from the workspace itself.
  const paidPlans = ["NORMAL", "PRO", "ENTERPRISE"];
  const isPaidWorkspace = paidPlans.includes(user?.company?.subscription);
  const companyLogoUrl: string =
    isPaidWorkspace && user?.company?.settings?.companyLogo
      ? user.company.settings.companyLogo
      : "";
  const companyName: string =
    user?.company?.name || (user as any)?.companyName || "Workspace";
  // Platform CMS branding (GlobizHR's own mark) is used for freemium.
  const brandLogoUrl: string = !companyLogoUrl ? sidebarLogoUrl || "" : "";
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
      title: "Feedback",
      items: [
        {
          key: "surveys",
          name: "Employee Survey",
          href: "/workspace/surveys",
          icon: BarChart3,
          badge: "New",
          planModuleKey: "surveys",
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
          key: "user_access",
          name: "User Access",
          href: "/workspace/settings/user-access",
          icon: KeyRound,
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
          key: "attendance",
          name: "Attendance",
          href: "/workspace/attendance",
          icon: Clock,
          planModuleKey: "attendance",
        },
        // For Admin/Manager: Leave Approvals; For Employee: Leave
        isAdminOrHR || isManagerMode
          ? {
              key: "leave_approvals",
              name: "Leave Approvals",
              href: "/workspace/leave/admin",
              icon: CalendarCheck,
              planModuleKey: "leave_approvals",
            }
          : {
              key: "leave",
              name: "Leave",
              href: "/workspace/leave",
              icon: CalendarClock,
              planModuleKey: "leave",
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
          key: "shift_swaps",
          name: "My Shifts",
          href: "/workspace/shifts",
          icon: ArrowLeftRight,
          planModuleKey: "shift_swaps",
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
        // For Admin: Payroll Processing; For Employee: My Payslips
        isAdminOrHR
          ? {
              key: "payroll",
              name: "Payroll Management",
              href: "/workspace/payroll/admin",
              icon: Calculator,
              planModuleKey: "payroll",
            }
          : {
              key: "payslips",
              name: "My Payslips",
              href: "/workspace/my-payslips",
              icon: Banknote,
              planModuleKey: "payslips",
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
                // v3.15.0: Gratuity (India) — Payment of Gratuity Act 1972
                // estimator on its own page under the payroll module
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
        {
          key: "performance_monthly",
          name: "Monthly Targets",
          href: "/workspace/performance-monthly",
          icon: Goal,
          planModuleKey: "performance_monthly",
        },
      ],
    },
    {
      // v3.9.9: day-to-day operational modules grouped together
      title: "Operations",
      items: [
        {
          key: "tasks",
          name: "Tasks",
          href: "/workspace/tasks",
          icon: CheckSquare,
          planModuleKey: "tasks",
        },
        // For Admin: Documents (Admin); For Employee: Documents
        isAdminOrHR
          ? {
              key: "documents_admin",
              name: "Documents (Admin)",
              href: "/workspace/documents/admin",
              icon: FileStack,
              planModuleKey: "documents_admin",
            }
          : {
              key: "documents",
              name: "Documents",
              href: "/workspace/documents",
              icon: FolderOpen,
              planModuleKey: "documents",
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
          key: "billing",
          name: "Subscription & Billing",
          href: "/workspace/settings/billing",
          icon: CreditCard,
          adminOnly: true,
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
          badge: "New",
          planModuleKey: "ocr_assistant",
        },
      ],
    },
  ];

  // Helper to test if a user has access to a nav item
  const isItemVisible = (item: NavItem): boolean => {
    if (item.adminOnly && !isAdminOrHR) return false;

    // Plan-wise gating: hide modules not included in the tenant's plan
    if (item.planModuleKey && !planModuleEnabled(item.planModuleKey)) {
      return false;
    }

    // v3.22.1: EMPLOYEES see ONLY their own related items. The blanket
    // bypasses further below (loans, messages, assets, appraisal, expenses,
    // my_profile, ocr/surveys) were hardcoded-visible for every role; from
    // now on employees get exactly what their designation/role grants via
    // permissions.ts SIDEBAR_MODULES defaultRoles, plus dashboard and
    // my_profile. The adminOnly + plan gates above still apply to them.
    if (role === "EMPLOYEE") {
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

    // User Access is an admin/HR console
    if (item.key === "user_access") {
      return isAdminOrHR;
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
    if (item.key === "billing") {
      return isAdminOrHR;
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
        {/* Brand Header */}
        <div
          className={cn(
            "h-16 flex border-b border-hairline border-separator shrink-0",
            collapsed ? "flex-col items-center justify-center gap-1 px-1.5" : "flex-col justify-center px-4"
          )}
        >
          <div className="flex items-center justify-between gap-1 w-full">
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
                  <Logo variant="emblem" size="sm" />
                )}
              </Link>
            ) : (
              <Link href="/workspace/dashboard" className="flex items-center gap-2.5" title={companyName}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {companyLogoUrl ? (
                  <img
                    src={companyLogoUrl}
                    alt={companyName}
                    className="h-8 w-auto max-w-[150px] object-contain"
                  />
                ) : brandLogoUrl ? (
                  <Image
                    src={brandLogoUrl}
                    alt="GlobizHR"
                    width={150}
                    height={32}
                    className="h-8 w-auto max-w-[150px] object-contain"
                  />
                ) : (
                  <Logo variant="text-lockup" size="sm" />
                )}
              </Link>
            )}

            {!collapsed && (
              <div className="flex items-center gap-1.5">
                {/* Role Badge */}
                {isManagerMode && (
                  <span className="text-[10px] font-semibold bg-primary/15 text-primary px-2 py-0.5 rounded-full border border-primary/20">
                    Manager
                  </span>
                )}
                {isSimulatedUser && (
                  <span className="text-[10px] font-semibold bg-muted text-muted-foreground px-2 py-0.5 rounded-full border border-border">
                    User
                  </span>
                )}
                {isAdminOrHR && !isManagerMode && !isSimulatedUser && (
                  <span className="text-[10px] font-semibold bg-primary/15 text-primary px-2 py-0.5 rounded-full border border-primary/20">
                    Admin
                  </span>
                )}
                {!isAdminOrHR && !isManagerMode && !isSimulatedUser && (
                  <span className="text-[10px] font-semibold bg-muted text-muted-foreground px-2 py-0.5 rounded-full border border-border">
                    Employee
                  </span>
                )}

                {/* Collapse toggle */}
                <button
                  type="button"
                  onClick={toggleCollapse}
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <PanelLeftClose className="size-4" />
                </button>
              </div>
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

          {!collapsed && designation && !isSimulatedUser && (
            <span
              className="mt-1 self-start text-[10px] font-medium px-2 py-0.5 rounded-full border border-hairline"
              style={{
                backgroundColor: `${designation.color}15`,
                borderColor: `${designation.color}40`,
                color: designation.color,
              }}
            >
              {designation.name}
            </span>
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

        {/* v3.27.0 — seller attribution: "Powered by GlobizHR" */}
        {collapsed ? (
          <p className="mt-1 text-center text-[9px] font-semibold tracking-wide text-label-tertiary select-none">
            GB
          </p>
        ) : (
          <p className="mt-1.5 text-center text-[10px] font-medium text-label-tertiary select-none">
            Powered by <span className="font-semibold text-label-secondary">GlobizHR</span>
          </p>
        )}
      </div>
    </aside>
  );
}
