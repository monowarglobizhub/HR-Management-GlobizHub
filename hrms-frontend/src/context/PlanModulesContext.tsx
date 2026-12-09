"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

/**
 * Plan-wise module gating for the workspace UI.
 *
 * Reads the effective module matrix for the tenant's plan
 * (GET /organization/subscription/modules) and exposes it to the sidebar
 * and pages, so modules not included in the plan are hidden and any direct
 * navigation shows an upgrade prompt instead of a dead 403.
 */

export interface PlanModuleState {
  key: string;
  enabled: boolean;
}

/** A purchasable plan tier (defensive shape — backend may omit fields). */
export interface PlanTier {
  code: string;
  name: string;
  monthlyPrice: number;
  isPaid: boolean;
}

/** The next plan above the tenant's current plan, with the modules it unlocks. */
export interface NextPlanInfo extends PlanTier {
  unlocks?: { key: string; name: string }[];
}

interface PlanModulesContextValue {
  loading: boolean;
  plan: { code: string; name: string; monthlyPrice: number; isPaid: boolean } | null;
  subscriptionStatus: string | null;
  freemiumEndsAt: string | null;
  freemiumActive: boolean;
  modules: PlanModuleState[];
  /** The immediate next plan (upgrade target), or null when on the top tier. */
  nextPlan: NextPlanInfo | null;
  /** All plan tiers, ordered cheapest first (when the backend provides them). */
  planTiers: PlanTier[];
  /** Is the module included in the tenant's plan? (defaults true while loading) */
  isEnabled: (moduleKey: string) => boolean;
  refresh: () => Promise<void>;
}

const PlanModulesContext = createContext<PlanModulesContextValue>({
  loading: true,
  plan: null,
  subscriptionStatus: null,
  freemiumEndsAt: null,
  freemiumActive: false,
  modules: [],
  nextPlan: null,
  planTiers: [],
  isEnabled: () => true,
  refresh: async () => {},
});

export function PlanModulesProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Omit<PlanModulesContextValue, "isEnabled" | "refresh">>({
    loading: true,
    plan: null,
    subscriptionStatus: null,
    freemiumEndsAt: null,
    freemiumActive: false,
    modules: [],
    nextPlan: null,
    planTiers: [],
  });

  const load = useCallback(async () => {
    try {
      const token =
        localStorage.getItem("hrms_token") || localStorage.getItem("token");
      if (!token) return;
      const res = await fetch("/organization/subscription/modules", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const d = await res.json();
      setState({
        loading: false,
        plan: d.plan ?? null,
        subscriptionStatus: d.subscriptionStatus ?? null,
        freemiumEndsAt: d.freemiumEndsAt ?? null,
        freemiumActive: Boolean(d.freemiumActive),
        modules: Array.isArray(d.modules) ? d.modules : [],
        // Upgrade info (defensive defaults — the backend may not send these yet)
        nextPlan:
          d.nextPlan && typeof d.nextPlan === "object"
            ? {
                code: String(d.nextPlan.code ?? ""),
                name: String(d.nextPlan.name ?? "the next plan"),
                monthlyPrice: Number(d.nextPlan.monthlyPrice ?? 0),
                isPaid: Boolean(d.nextPlan.isPaid),
                unlocks: Array.isArray(d.nextPlan.unlocks)
                  ? d.nextPlan.unlocks
                      .filter((u: any) => u && typeof u === "object")
                      .map((u: any) => ({
                        key: String(u.key ?? ""),
                        name: String(u.name ?? u.key ?? ""),
                      }))
                  : [],
              }
            : null,
        planTiers: Array.isArray(d.planTiers)
          ? d.planTiers
              .filter((t: any) => t && typeof t === "object")
              .map((t: any) => ({
                code: String(t.code ?? ""),
                name: String(t.name ?? t.code ?? ""),
                monthlyPrice: Number(t.monthlyPrice ?? 0),
                isPaid: Boolean(t.isPaid),
              }))
          : [],
      });
    } catch {
      // On failure keep defaults (everything enabled) — the backend guard
      // remains the enforcement layer.
      setState((s) => ({ ...s, loading: false }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const isEnabled = useCallback(
    (moduleKey: string) => {
      if (state.modules.length === 0) return true;
      const m = state.modules.find((x) => x.key === moduleKey);
      return m ? m.enabled : true;
    },
    [state.modules],
  );

  const refresh = useCallback(async () => {
    await load();
  }, [load]);

  const value = useMemo(
    () => ({ ...state, isEnabled, refresh }),
    [state, isEnabled, refresh],
  );

  return (
    <PlanModulesContext.Provider value={value}>
      {children}
    </PlanModulesContext.Provider>
  );
}

export function usePlanModules() {
  return useContext(PlanModulesContext);
}
