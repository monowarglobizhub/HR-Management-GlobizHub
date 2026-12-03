"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Clock,
  Calendar,
  Settings,
  CheckSquare,
  FolderOpen,
  Banknote,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useViewMode } from "@/context/ViewModeContext";
import { usePermissions } from "@/context/PermissionContext";
import { getDefaultSidebarModules } from "@/lib/permissions";

interface TabDef {
  name: string;
  href: string;
  icon: LucideIcon;
  /** Sidebar module key required (undefined = everyone) */
  moduleKey?: string;
}

/** Candidate tabs in priority order — first N allowed tabs are shown */
const TAB_CANDIDATES: TabDef[] = [
  { name: "Dashboard", href: "/workspace/dashboard", icon: LayoutDashboard },
  { name: "Leaves", href: "/workspace/leave", icon: Calendar, moduleKey: "leave" },
  { name: "Attendance", href: "/workspace/attendance", icon: Clock, moduleKey: "attendance" },
  { name: "Directory", href: "/workspace/employees", icon: Users, moduleKey: "employees" },
  { name: "Tasks", href: "/workspace/tasks", icon: CheckSquare, moduleKey: "tasks" },
  { name: "Documents", href: "/workspace/documents", icon: FolderOpen, moduleKey: "documents" },
  { name: "Payslips", href: "/workspace/my-payslips", icon: Banknote, moduleKey: "payslips" },
  { name: "Expenses", href: "/workspace/expenses", icon: Receipt, moduleKey: "expenses" },
  { name: "Settings", href: "/workspace/settings", icon: Settings, moduleKey: "settings" },
];

const MAX_TABS = 5;

export function MobileTabBar() {
  const pathname = usePathname();
  const { user, isViewAsUser } = useViewMode();
  const { sidebarModuleKeys } = usePermissions();

  const isAdminOrHR =
    user?.role === "SUPER_ADMIN" || user?.role === "OWNER" || user?.role === "HR_HEAD";

  const effectiveKeys = isViewAsUser
    ? getDefaultSidebarModules("EMPLOYEE").filter((k) => k !== "onboarding")
    : sidebarModuleKeys;

  const tabs = TAB_CANDIDATES.filter(
    (tab) =>
      !tab.moduleKey ||
      isAdminOrHR ||
      effectiveKeys.includes(tab.moduleKey),
  ).slice(0, MAX_TABS);

  return (
    <nav
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 material-translucent border-t border-hairline border-separator pb-[env(safe-area-inset-bottom,0px)]"
      aria-label="Mobile Navigation Bar"
    >
      <div className="flex items-center justify-around h-[49px] px-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive =
            pathname === tab.href ||
            (tab.href !== "/workspace/dashboard" && pathname.startsWith(tab.href));

          return (
            <Link
              key={tab.name}
              href={tab.href}
              className={cn(
                "flex flex-col items-center justify-center min-w-[56px] min-h-[44px] gap-0.5 rounded-[8px] transition-colors ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-95",
                isActive
                  ? "text-primary font-semibold"
                  : "text-label-secondary hover:text-foreground"
              )}
            >
              <Icon className={cn("size-5", isActive ? "stroke-[2.2]" : "stroke-[1.5]")} />
              <span className="text-[10px] tracking-tight">{tab.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
