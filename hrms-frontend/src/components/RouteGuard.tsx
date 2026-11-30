"use client";

// src/components/RouteGuard.tsx
// Client-side access guard for every /workspace page. Mirrors the Sidebar's
// visibility rules (same source: src/lib/routes.ts) so a user can never
// open a page their role/designation/plan does not include — whether by
// typing the URL, using a stale bookmark or a stale link.
// The backend guard chain (AuthGuard → PermissionsGuard →
// ModuleEntitlementGuard → SubscriptionGuard) remains the enforcement layer.

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useViewMode } from "@/context/ViewModeContext";
import { usePermissions } from "@/context/PermissionContext";
import { usePlanModules } from "@/context/PlanModulesContext";
import { getDefaultSidebarModules } from "@/lib/permissions";
import { resolveRouteAccess } from "@/lib/routes";
import UnauthorizedPage from "@/components/UnauthorizedPage";

export default function RouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, isViewAsUser } = useViewMode();
  const { sidebarModuleKeys, isLoading } = usePermissions();
  const { isEnabled: planModuleEnabled } = usePlanModules();

  const decision = useMemo(() => {
    const isAdminOrHR =
      user?.role === "SUPER_ADMIN" || user?.role === "OWNER" || user?.role === "HR_HEAD";

    // View-as (admin simulating an employee) uses the strict employee set
    const keys = isViewAsUser
      ? getDefaultSidebarModules("EMPLOYEE").filter((k) => k !== "onboarding")
      : sidebarModuleKeys;

    return resolveRouteAccess(pathname, {
      isAdminOrHR: isAdminOrHR && !isViewAsUser,
      sidebarModuleKeys: keys,
      planEnabled: planModuleEnabled,
    });
  }, [pathname, user?.role, isViewAsUser, sidebarModuleKeys, planModuleEnabled]);

  // Wait for designation permissions before deciding — avoids flashing
  // "Access denied" while the permission query is still in flight.
  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!decision.allowed) {
    return (
      <UnauthorizedPage
        attemptedPath={pathname}
        reason={decision.reason}
        moduleLabel={decision.moduleLabel}
        planModuleKey={decision.planModuleKey}
      />
    );
  }

  return <>{children}</>;
}
