"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import api from "@/lib/api";

/**
 * Plan-wise module gating for the workspace UI.
 *
 * Reads the effective module matrix for the tenant's plan
 * (GET /organization/subscription/modules) and exposes it to the sidebar
 * and pages, so modules not included in the plan are hidden and any direct
 * navigation shows an upgrade prompt instead of a dead 403.
 *
 * v3.35.0 fix — this used to be a raw fetch("/organization/…"), which
 * bypassed the shared axios base URL. In deployments where the API is served
 * under a prefix (e.g. NEXT_PUBLIC_API_URL="/api"), the request hit the Next
 * server instead of the backend and returned 404 for EVERY tenant session
 * (the console error reported repeatedly). It now goes through the same
 * `api` instance as the rest of the app, so it works behind any gateway.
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
  /**
   * v3.30.0 — moduleKey → the plan tier (from the DB entitlement matrix the
   * super admin configured) that unlocks it. Empty when nothing is locked.
   */
  moduleUpgradePlan: Record<string, PlanTier>;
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
  moduleUpgradePlan: {},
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
    moduleUpgradePlan: {},
  });

  const load = useCallback(async () => {
    try {
      const token =
        localStorage.getItem("hrms_token") || localStorage.getItem("token");
      if (!token) return;
      // v3.35.0 — via the shared axios instance (correct base URL + auth header)
      const res = await api.get("/organization/subscription/modules");
      const d = res.data;
      if (!d) return;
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
        moduleUpgradePlan:
          d.moduleUpgradePlan && typeof d.moduleUpgradePlan === "object"
            ? Object.fromEntries(
                Object.entries(d.moduleUpgradePlan)
                  .filter(([, v]) => v && typeof v === "object")
                  .map(([k, v]: any) => [
                    String(k),
                    {
                      code: String(v.code ?? ""),
                      name: String(v.name ?? v.code ?? "a higher plan"),
                      monthlyPrice: Number(v.monthlyPrice ?? 0),
                      isPaid: Boolean(v.isPaid),
                    },
                  ]),
              )
            : {},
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

  // v3.31.0 — keep the plan matrix in sync with the super admin: re-pull
  // when the tab becomes visible / window regains focus (throttled), so a
  // plan change made in Platform Admin reaches a live tenant session
  // without a logout.
  useEffect(() => {
    let last = 0;
    const maybeReload = () => {
      const now = Date.now();
      if (now - last < 30_000) return;
      last = now;
      load();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") maybeReload();
    };
    window.addEventListener("focus", maybeReload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", maybeReload);
      document.removeEventListener("visibilitychange", onVisible);
    };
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
