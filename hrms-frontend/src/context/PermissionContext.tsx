"use client";

import React, { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { authApi } from "@/lib/api";
import {
  type Designation,
  SIDEBAR_MODULES,
  DASHBOARD_WIDGETS,
  getDefaultSidebarModules,
  getDefaultDashboardWidgets,
  getDefaultModulePermissions,
  type PermissionAction,
} from "@/lib/permissions";
import { useViewMode } from "@/context/ViewModeContext";

// ============================================================
// PermissionContext
// ============================================================
// Fetches the current user's designation-based permissions and
// exposes easy-to-use hooks for the entire app.
//
// If no designation is assigned to the user (or the API isn't
// available yet), it falls back to the hardcoded defaults based
// on the user's system role — so existing behavior is preserved.
// ============================================================

interface PermissionContextType {
  /** The full designation object, or null if using fallback */
  designation: Designation | null;
  /** Whether designation data is still loading */
  isLoading: boolean;
  /** Re-pull the current user's effective permissions (v3.31.0 unified refresh). */
  refreshPermissions: () => Promise<void>;
  /** Ordered list of sidebar module keys the current user can see */
  sidebarModuleKeys: string[];
  /** Ordered list of dashboard widget keys enabled for the user */
  dashboardWidgetKeys: string[];
  /** Check if user can access a specific sidebar module */
  canAccessModule: (moduleKey: string) => boolean;
  /** Check if user has a specific CRUD permission on a module */
  hasPermission: (moduleKey: string, action: PermissionAction) => boolean;
  /** Check if a specific dashboard widget is enabled */
  isWidgetEnabled: (widgetKey: string) => boolean;
}

const PermissionContext = createContext<PermissionContextType | undefined>(undefined);

export function PermissionProvider({ children }: { children: React.ReactNode }) {
  const { user, activeRole, isViewAsUser, isLoading: userLoading } = useViewMode();

  // Fetch designation permissions for the current user.
  // v3.31.0 — LIVE permissions: refetch on window focus + expose refresh()
  // so designation/access-grant saves propagate to the sidebar instantly.
  const { data: designation, isLoading: designationLoading, refetch: refetchDesignation } = useQuery<Designation | null>({
    queryKey: ["userDesignation", user?.id],
    queryFn: async () => {
      if (typeof window !== "undefined" && window.location.pathname.startsWith("/platform-admin")) return null;
      try {
        const data = await authApi.getMyPermissions();
        // v3.38.0 FIX — the backend returns { designation, role, branchAccess, grants }
        // but the UI read only `designation`: access-granted modules stayed
        // hidden while the backend allowed them. Merge the grants in.
        if (data?.grants) {
          const merged = { ...(data.designation || {}) } as any;
          // Backend returns grants[k] = { sidebar: boolean, actions: string[] }
          // (handle boolean OR legacy array gracefully).
          const grantedSidebar = Object.entries(data.grants as Record<string, any>)
            .filter(([, g]) =>
              typeof g?.sidebar === "boolean"
                ? g.sidebar
                : Array.isArray(g?.sidebar) && g.sidebar.length > 0,
            )
            .flatMap(([k, g]) => (Array.isArray(g?.sidebar) ? [k, ...g.sidebar] : [k]));
          if (grantedSidebar.length > 0) {
            merged.sidebarModules = Array.from(
              new Set([...(merged.sidebarModules || []), ...grantedSidebar]),
            );
          }
          // Merge grant actions ON TOP of default role permissions when the
          // designation had no explicit modulePermissions map, so a single
          // grant never wipes out defaults for every other module.
          const basePerms =
            data.designation?.modulePermissions &&
            Object.keys(data.designation.modulePermissions).length > 0
              ? data.designation.modulePermissions
              : getDefaultModulePermissions(data.role || "EMPLOYEE");
          merged.modulePermissions = { ...basePerms };
          for (const [k, g] of Object.entries(data.grants as Record<string, any>)) {
            const extraActions = Array.isArray(g?.actions) ? g.actions : [];
            if (extraActions.length > 0) {
              merged.modulePermissions[k] = Array.from(
                new Set([...(merged.modulePermissions[k] || []), ...extraActions]),
              );
            }
          }
          if (Array.isArray(data.effectiveRoles)) {
            merged._effectiveRoles = data.effectiveRoles;
          }
          return merged;
        }
        return data?.designation || null;
      } catch {
        // API not available yet — fall back to defaults
        return null;
      }
    },
    enabled:
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/platform-admin") &&
      Boolean(user?.id),
    retry: false,
    staleTime: 30 * 1000, // short freshness window — saves invalidate explicitly
    refetchOnWindowFocus: true,
  });

  const isLoading = userLoading || designationLoading;
  const effectiveRole = isViewAsUser ? "EMPLOYEE" : (activeRole || "EMPLOYEE");

  // v3.17.0 — empty-array trap fix: `??` only catches null/undefined, so a
  // designation saved with an EMPTY sidebarModules/dashboardWidgets array used
  // to blank the whole sidebar/dashboard for its holders. Now an empty stored
  // list is treated as "never configured" and falls back to the role defaults;
  // only an explicit NON-empty list overrides the defaults.
  const storedSidebarModules = designation?.sidebarModules;
  const storedDashboardWidgets = designation?.dashboardWidgets;
  const storedModulePermissions = designation?.modulePermissions;
  const hasStoredSidebar = Array.isArray(storedSidebarModules) && storedSidebarModules.length > 0;
  const hasStoredWidgets = Array.isArray(storedDashboardWidgets) && storedDashboardWidgets.length > 0;
  const hasStoredPermissions =
    !!storedModulePermissions && Object.keys(storedModulePermissions).length > 0;

  // Resolve sidebar modules:
  // When in User View (isViewAsUser), strictly use standard EMPLOYEE modules without onboarding.
  // Otherwise use designation config if available, fallback to effectiveRole defaults.
  const rawSidebarModules = isViewAsUser
    ? getDefaultSidebarModules("EMPLOYEE").filter((k) => k !== "onboarding")
    : hasStoredSidebar
      ? storedSidebarModules!
      : getDefaultSidebarModules(effectiveRole);

  // Ensure "resignation" is included if the role has default access to it, even for pre-existing designations
  const resignationAllowed = SIDEBAR_MODULES.find((m) => m.key === "resignation")?.defaultRoles.includes(effectiveRole);
  const sidebarModuleKeys = (rawSidebarModules.includes("resignation") || !resignationAllowed)
    ? rawSidebarModules
    : [...rawSidebarModules, "resignation"];

  // Resolve dashboard widgets
  const dashboardWidgetKeys = isViewAsUser
    ? getDefaultDashboardWidgets("EMPLOYEE")
    : hasStoredWidgets
      ? storedDashboardWidgets!
      : getDefaultDashboardWidgets(effectiveRole);

  // Resolve module permissions
  const modulePermissions = isViewAsUser
    ? getDefaultModulePermissions("EMPLOYEE")
    : hasStoredPermissions
      ? storedModulePermissions!
      : getDefaultModulePermissions(effectiveRole);

  const canAccessModule = (moduleKey: string): boolean => {
    return sidebarModuleKeys.includes(moduleKey);
  };

  const hasPermission = (moduleKey: string, action: PermissionAction): boolean => {
    const perms = modulePermissions[moduleKey];
    if (!perms) return false;
    return perms.includes(action);
  };

  const isWidgetEnabled = (widgetKey: string): boolean => {
    // v3.16.0 — the Clock In/Out widget is AUTO-ENABLED for every employee:
    // designation configs saved before this change may omit the key (or an
    // admin may have switched it off), but attendance punching is core
    // functionality so the widget is always on and opt-in gating is ignored.
    if (widgetKey === "clock_in_widget") return true;
    return dashboardWidgetKeys.includes(widgetKey);
  };

  // v3.31.0 — refresh helper: re-pull this user's effective permissions now
  const refreshPermissions = async () => {
    await refetchDesignation();
  };

  return (
    <PermissionContext.Provider
      value={{
        designation: designation ?? null,
        isLoading,
        refreshPermissions,
        sidebarModuleKeys,
        dashboardWidgetKeys,
        canAccessModule,
        hasPermission,
        isWidgetEnabled,
      }}
    >
      {children}
    </PermissionContext.Provider>
  );
}

// ============================================================
// Hooks
// ============================================================

/** Access the full permission context */
export function usePermissions() {
  const context = useContext(PermissionContext);
  if (!context) {
    throw new Error("usePermissions must be used within a PermissionProvider");
  }
  return context;
}

/** Check if user can access a sidebar module */
export function useCanAccess(moduleKey: string): boolean {
  const { canAccessModule } = usePermissions();
  return canAccessModule(moduleKey);
}

/** Check a specific CRUD permission: useModulePermission("employees", "edit") */
export function useModulePermission(moduleKey: string, action: PermissionAction): boolean {
  const { hasPermission } = usePermissions();
  return hasPermission(moduleKey, action);
}

/** Get the list of enabled dashboard widget keys */
export function useDashboardWidgets(): string[] {
  const { dashboardWidgetKeys } = usePermissions();
  return dashboardWidgetKeys;
}
