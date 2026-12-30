"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import platformApi from "@/lib/platform-api";
import {
  PageHeader,
  SectionCard,
  StatusChip,
  StatCard,
  DataTableShell,
  th,
  td,
  btn,
  statsGrid,
} from "@/components/ui/kit";
import {
  MODULE_REGISTRY,
  ALWAYS_ON_MODULE_KEYS,
  type PlanModuleRegistryEntry,
} from "@/lib/plan-modules";
import { cn } from "@/lib/utils";
import {
  CreditCard,
  Plus,
  SlidersHorizontal,
  Edit2,
  Check,
  X,
  Users,
  HardDrive,
  Calendar,
  Loader2,
  AlertCircle,
  Trash2,
  Search,
  Lock,
  ListChecks,
  ListX,
  Layers,
  RefreshCw,
} from "lucide-react";

// ── Types ────────────────────────────────────────────────────────────────────

interface PlanRecord {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  monthlyPrice?: number | string;
  annualPrice?: number | string;
  maxEmployees?: number;
  maxStorageGb?: number;
  trialDays?: number;
  entitlements?: { moduleKey: string; isEnabled: boolean }[];
  _count?: { subscriptions?: number };
}

type ModuleMatrix = Record<string, Record<string, boolean>>;

/**
 * v3.14.0 — Subscription Plans & Tiers.
 *
 * CEO requirement: every page is plan-selectable per subscription and the
 * Super Admin UI must show a clear, detailed plan × module matrix. The
 * per-plan entitlement modal was replaced by a full matrix table: one row
 * per module (name + description + group badge, from the backend registry
 * with a local fallback), one column per plan, toggle per cell that saves
 * through the existing plan-entitlements endpoint, All/None per column and
 * per-plan enabled-count StatCards. Pricing/quotas/create/delete unchanged.
 */

// v3.28.0 fix: legacy stored spellings → canonical registry keys. Older plan
// rows were saved under route keys ('messaging', 'shift-swaps', 'analytics'),
// while this editor reads/writes canonical keys ('messages', …). Without
// normalization the console displayed modules as off while they were on, and
// a save could flip unrelated modules. Keep in sync with the backend map.
const LEGACY_MODULE_ALIASES: Record<string, string> = {
  messaging: "messages",
  "shift-swaps": "shift_swaps",
  analytics: "reports",
};

function normalizeRegistryEntry(e: unknown): PlanModuleRegistryEntry | null {
  if (!e || typeof e !== "object") return null;
  const rec = e as Record<string, unknown>;
  if (typeof rec.key !== "string" || !rec.key) return null;
  return {
    key: rec.key,
    name: typeof rec.name === "string" && rec.name ? rec.name : rec.key,
    description: typeof rec.description === "string" ? rec.description : "",
    group: typeof rec.group === "string" && rec.group ? rec.group : "Modules",
    alwaysOn: Boolean(rec.alwaysOn) || ALWAYS_ON_MODULE_KEYS.includes(rec.key),
  };
}

function buildMatrix(plans: PlanRecord[]): ModuleMatrix {
  const matrix: ModuleMatrix = {};
  for (const plan of plans) {
    const row: Record<string, boolean> = {};
    for (const ent of plan.entitlements || []) {
      if (ent && typeof ent.moduleKey === "string") {
        const key = LEGACY_MODULE_ALIASES[ent.moduleKey] ?? ent.moduleKey;
        row[key] = Boolean(ent.isEnabled);
      }
    }
    // Always-on modules are part of every plan
    for (const key of ALWAYS_ON_MODULE_KEYS) {
      row[key] = row[key] ?? true;
    }
    matrix[plan.id] = row;
  }
  return matrix;
}

export default function SubscriptionPlansPage() {
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  // Registry defaults to the local canonical list so the UI always renders;
  // GET /platform/subscriptions/modules/registry overrides it when available.
  const [registry, setRegistry] = useState<PlanModuleRegistryEntry[]>(MODULE_REGISTRY);
  const [registrySource, setRegistrySource] = useState<"remote" | "local">("local");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Matrix of moduleKey -> enabled per plan id (source of truth while editing)
  const [matrix, setMatrix] = useState<ModuleMatrix>({});
  const [savingPlanIds, setSavingPlanIds] = useState<string[]>([]);

  // Matrix filters
  const [search, setSearch] = useState("");
  const [activeGroup, setActiveGroup] = useState<string>("All");
  const [highlightPlanId, setHighlightPlanId] = useState<string | null>(null);

  // Modal States
  const [editingPlan, setEditingPlan] = useState<PlanRecord | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form State for Plan
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [monthlyPrice, setMonthlyPrice] = useState(0);
  const [annualPrice, setAnnualPrice] = useState(0);
  const [maxEmployees, setMaxEmployees] = useState(25);
  const [maxBranches, setMaxBranches] = useState<string>("");
  const [maxStorageGb, setMaxStorageGb] = useState(5);
  const [trialDays, setTrialDays] = useState(14);
  const [isPublic, setIsPublic] = useState(true);
  const [isActive, setIsActive] = useState(true);

  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);

  // Refs so the persistence queue always sees the latest registry
  const registryRef = useRef<PlanModuleRegistryEntry[]>(MODULE_REGISTRY);
  useEffect(() => {
    registryRef.current = registry;
  }, [registry]);

  // Coalescing save queue: rapid toggles for one plan collapse into the
  // next request instead of firing one PUT per click.
  const saveQueue = useRef<{
    saving: Set<string>;
    pending: Map<string, Record<string, boolean>>;
  }>({ saving: new Set(), pending: new Map() });

  // ── Data loading ───────────────────────────────────────────────────────────

  const fetchPlans = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const plansRes = await platformApi.get("/platform/plans");
      const list: PlanRecord[] = Array.isArray(plansRes.data) ? plansRes.data : [];
      setPlans(list);
      setMatrix(buildMatrix(list));
    } catch (err) {
      console.error("Failed to load plans", err);
      setLoadError("Failed to load subscription plans. Check the platform API and retry.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchRegistry = useCallback(async () => {
    try {
      const res = await platformApi.get("/platform/subscriptions/modules/registry");
      const raw = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.modules)
        ? res.data.modules
        : null;
      const list = (raw || [])
        .map(normalizeRegistryEntry)
        .filter((e): e is PlanModuleRegistryEntry => e !== null);
      if (list.length > 0) {
        setRegistry(list);
        setRegistrySource("remote");
        return;
      }
    } catch {
      // Registry endpoint not deployed yet / unreachable — local fallback below
    }
    setRegistry(MODULE_REGISTRY);
    setRegistrySource("local");
  }, []);

  useEffect(() => {
    fetchPlans();
    fetchRegistry();
  }, [fetchPlans, fetchRegistry]);

  // ── Entitlement persistence (existing plan-update endpoint) ────────────────

  const persistPlan = useCallback(
    async (planId: string, row: Record<string, boolean>) => {
      const queue = saveQueue.current;
      if (queue.saving.has(planId)) {
        // A save for this plan is in flight — queue the newest row; the loop
        // below (or the in-flight call) will push it right after.
        queue.pending.set(planId, row);
        return;
      }
      queue.saving.add(planId);
      setSavingPlanIds((prev) => (prev.includes(planId) ? prev : [...prev, planId]));
      try {
        let currentRow = row;
        for (;;) {
          queue.pending.delete(planId);
          const reg = registryRef.current;
          const regKeys = new Set(reg.map((m) => m.key));
          const entitlements: { moduleKey: string; isEnabled: boolean }[] = reg.map(
            (m) => ({ moduleKey: m.key, isEnabled: currentRow[m.key] ?? false }),
          );
          // Preserve keys the registry does not know about (backend drift safety)
          for (const [k, v] of Object.entries(currentRow)) {
            if (!regKeys.has(k) && !ALWAYS_ON_MODULE_KEYS.includes(k)) {
              entitlements.push({ moduleKey: k, isEnabled: Boolean(v) });
            }
          }
          await platformApi.put(`/platform/plans/${planId}/entitlements`, {
            entitlements,
          });
          const next = queue.pending.get(planId);
          if (!next) break;
          currentRow = next;
        }
      } catch (err: any) {
        alert(err.response?.data?.message || "Failed to save plan entitlements");
        // Re-sync the local matrix from the server truth
        await fetchPlans();
      } finally {
        queue.saving.delete(planId);
        setSavingPlanIds((prev) => prev.filter((id) => id !== planId));
      }
    },
    [fetchPlans],
  );

  const toggleModule = useCallback(
    (plan: PlanRecord, moduleKey: string) => {
      const current = matrix[plan.id] ?? {};
      const next = { ...current, [moduleKey]: !(current[moduleKey] ?? false) };
      setMatrix((prev) => ({ ...prev, [plan.id]: next }));
      persistPlan(plan.id, next);
    },
    [matrix, persistPlan],
  );

  // All / None for a plan column — every non-alwaysOn module flips
  const setPlanAll = useCallback(
    (plan: PlanRecord, enabled: boolean) => {
      const next: Record<string, boolean> = { ...(matrix[plan.id] ?? {}) };
      for (const m of registry) {
        if (!m.alwaysOn) next[m.key] = enabled;
      }
      for (const k of ALWAYS_ON_MODULE_KEYS) next[k] = true;
      setMatrix((prev) => ({ ...prev, [plan.id]: next }));
      persistPlan(plan.id, next);
    },
    [matrix, registry, persistPlan],
  );

  const planEnabledCount = useCallback(
    (planId: string) =>
      registry.filter((m) => matrix[planId]?.[m.key] ?? Boolean(m.alwaysOn)).length,
    [registry, matrix],
  );

  const focusPlanInMatrix = useCallback((plan: PlanRecord) => {
    setHighlightPlanId(plan.id);
    document
      .getElementById("plan-module-matrix")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(
      () => setHighlightPlanId((prev) => (prev === plan.id ? null : prev)),
      3000,
    );
  }, []);

  // ── Plan CRUD (unchanged capabilities) ─────────────────────────────────────

  const openEditModal = (plan: PlanRecord) => {
    setEditingPlan(plan);
    setName(plan.name);
    setCode(plan.code);
    setDescription(plan.description || "");
    setMonthlyPrice(Number(plan.monthlyPrice) || 0);
    setAnnualPrice(Number(plan.annualPrice) || 0);
    setMaxEmployees(plan.maxEmployees || 25);
    setMaxBranches((plan as any).maxBranches != null ? String((plan as any).maxBranches) : "");
    setMaxStorageGb(plan.maxStorageGb || 5);
    setTrialDays(plan.trialDays || 14);
    setIsPublic((plan as any).isPublic !== false);
    setIsActive((plan as any).isActive !== false);
    setError(null);
  };

  const openCreateModal = () => {
    setEditingPlan(null);
    setName("");
    setCode("PLAN_CUSTOM");
    setDescription("");
    setMonthlyPrice(2999);
    setAnnualPrice(29990);
    setMaxEmployees(100);
    setMaxBranches("");
    setMaxStorageGb(15);
    setTrialDays(14);
    setIsPublic(true);
    setIsActive(true);
    setError(null);
    setIsCreateModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const commonBody = {
        name,
        description,
        monthlyPrice: Number(monthlyPrice),
        annualPrice: Number(annualPrice),
        maxEmployees: Number(maxEmployees),
        maxBranches: maxBranches.trim() ? Number(maxBranches) : undefined,
        maxStorageGb: Number(maxStorageGb),
        trialDays: Number(trialDays),
        isPublic,
        isActive,
      };
      if (editingPlan) {
        await platformApi.put(`/platform/plans/${editingPlan.id}`, commonBody);
      } else {
        await platformApi.post("/platform/plans", { ...commonBody, code });
      }

      setEditingPlan(null);
      setIsCreateModalOpen(false);
      await fetchPlans();
    } catch (err: any) {
      setError(err.response?.data?.message || "Failed to save plan");
    } finally {
      setIsSubmitting(false);
    }
  };

  // v3.9: delete a plan (server refuses structural plans / plans in use)
  const handleDeletePlan = async (plan: PlanRecord) => {
    if (
      !window.confirm(
        `Delete plan "${plan.name}" (${plan.code})? This removes its entitlement matrix and cannot be undone.`
      )
    ) {
      return;
    }
    setDeletingPlanId(plan.id);
    try {
      await platformApi.delete(`/platform/plans/${plan.id}`);
      await fetchPlans();
    } catch (err: any) {
      alert(err.response?.data?.message || "Failed to delete the plan");
    } finally {
      setDeletingPlanId(null);
    }
  };

  // ── Matrix filtering ───────────────────────────────────────────────────────

  const moduleGroups = useMemo(
    () => [...new Set(registry.map((m) => m.group))],
    [registry],
  );

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return registry.filter((m) => {
      if (activeGroup !== "All" && m.group !== activeGroup) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.key.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [registry, search, activeGroup]);

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <PageHeader
        icon={CreditCard}
        title="Subscription Plans & Tiers"
        badge={
          <StatusChip tone="info">{plans.length} Tiers</StatusChip>
        }
        description="Configure pricing, quotas, employee limits — and the full plan × module entitlement matrix per tier."
        actions={
          <button onClick={openCreateModal} className={btn.primary}>
            <Plus className="h-4 w-4" />
            <span>Create New Tier</span>
          </button>
        }
      />

      {loadError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
          <button
            onClick={() => {
              fetchPlans();
              fetchRegistry();
            }}
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="py-20 text-center text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary mb-2" />
          <p className="text-xs">Loading subscription plans & entitlements...</p>
        </div>
      ) : (
        <>
          {/* ── Plan cards (pricing / quotas / actions) ─────────────────── */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {plans.map((plan) => {
              const subscribers = plan._count?.subscriptions || 0;
              const enabledCount = planEnabledCount(plan.id);

              return (
                <div
                  key={plan.id}
                  className="p-6 rounded-2xl bg-card border border-border hover:border-primary/40 shadow-xl flex flex-col justify-between transition-all"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary bg-primary/15 px-2 py-0.5 rounded border border-primary/25">
                        {plan.code}
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {subscribers} Tenants
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-foreground tracking-tight">{plan.name}</h3>
                    <p className="text-xs text-muted-foreground mt-1 min-h-[36px] line-clamp-2">
                      {plan.description || "Configurable organization tier"}
                    </p>

                    <div className="mt-4 pt-4 border-t border-border">
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-bold text-foreground">
                          ₹{Number(plan.monthlyPrice).toLocaleString()}
                        </span>
                        <span className="text-xs text-muted-foreground">/ month</span>
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        Annual: ₹{Number(plan.annualPrice).toLocaleString()} / year
                      </p>
                    </div>

                    {/* Quotas */}
                    <div className="mt-4 space-y-2 py-3 border-y border-border text-xs">
                      <div className="flex items-center justify-between text-foreground">
                        <span className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                          <Users className="h-3.5 w-3.5 text-muted-foreground" /> Max Seats
                        </span>
                        <span className="font-semibold text-foreground">{plan.maxEmployees}</span>
                      </div>
                      <div className="flex items-center justify-between text-foreground">
                        <span className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                          <HardDrive className="h-3.5 w-3.5 text-muted-foreground" /> Storage Limit
                        </span>
                        <span className="font-semibold text-foreground">{plan.maxStorageGb} GB</span>
                      </div>
                      <div className="flex items-center justify-between text-foreground">
                        <span className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                          <Calendar className="h-3.5 w-3.5 text-muted-foreground" /> Trial Period
                        </span>
                        <span className="font-semibold text-foreground">{plan.trialDays} Days</span>
                      </div>
                    </div>

                    {/* Entitlements Count */}
                    <div className="mt-3 flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground">Feature Entitlements:</span>
                      <span className="font-semibold text-teal-400">
                        {enabledCount} of {registry.length} Modules
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-6 pt-2 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => openEditModal(plan)}
                      className={cn(btn.outline, "justify-center")}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      <span>Edit Tier</span>
                    </button>
                    <button
                      onClick={() => focusPlanInMatrix(plan)}
                      className="px-3 py-2 rounded-xl bg-primary/15 hover:bg-primary/20 text-foreground border border-primary/25 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>Edit Modules</span>
                    </button>
                    {/* v3.9: delete plan (structural plans / plans in use are refused) */}
                    <button
                      onClick={() => handleDeletePlan(plan)}
                      disabled={
                        deletingPlanId === plan.id ||
                        plan.code === "PLAN_FREE" ||
                        plan.code === "PLAN_TRIAL" ||
                        subscribers > 0
                      }
                      title={
                        plan.code === "PLAN_FREE" || plan.code === "PLAN_TRIAL"
                          ? "Structural freemium/trial plans cannot be deleted"
                          : subscribers > 0
                          ? `${subscribers} tenant(s) still subscribe to this plan — deactivate it instead`
                          : "Delete this plan"
                      }
                      className="col-span-2 px-3 py-2 rounded-xl border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {deletingPlanId === plan.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <span>Delete Plan</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {plans.length === 0 ? (
            <SectionCard title="No plans yet">
              <p className="text-xs text-muted-foreground">
                Create the first subscription tier to start configuring its module
                matrix, pricing and quotas.
              </p>
            </SectionCard>
          ) : (
            <>
              {/* ── Per-plan enabled-count StatCards ─────────────────────── */}
              <div className={statsGrid}>
                {plans.map((plan) => (
                  <StatCard
                    key={plan.id}
                    icon={Layers}
                    label={plan.name}
                    value={`${planEnabledCount(plan.id)} / ${registry.length}`}
                    hint={`${plan.code} · ₹${Number(plan.monthlyPrice).toLocaleString()}/mo`}
                    tone={highlightPlanId === plan.id ? "amber" : "indigo"}
                  />
                ))}
              </div>

              {/* ── Plan × Module Matrix ────────────────────────────────── */}
              <SectionCard
                title={
                  <span id="plan-module-matrix" className="scroll-mt-6">
                    Plan × Module Matrix
                  </span>
                }
                subtitle="Toggle any cell — every change saves to the plan's entitlement matrix automatically. Always-on modules ship with every plan."
                icon={SlidersHorizontal}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {savingPlanIds.length > 0 && (
                      <StatusChip tone="warning">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Saving {savingPlanIds.length} plan
                        {savingPlanIds.length > 1 ? "s" : ""}…
                      </StatusChip>
                    )}
                    <span
                      title={
                        registrySource === "remote"
                          ? "Module registry served by GET /platform/subscriptions/modules/registry"
                          : "Registry endpoint unavailable — showing the built-in canonical registry"
                      }
                    >
                      <StatusChip tone={registrySource === "remote" ? "success" : "warning"}>
                        {registrySource === "remote"
                          ? `Backend registry · ${registry.length} modules`
                          : `Local fallback registry · ${registry.length} modules`}
                      </StatusChip>
                    </span>
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search modules…"
                        className="h-9 w-48 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                }
                bodyClassName="p-0 sm:p-0"
              >
                {/* Group filter chips */}
                <div className="flex flex-wrap items-center gap-1.5 px-4 pt-4">
                  <button
                    type="button"
                    onClick={() => setActiveGroup("All")}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                      activeGroup === "All"
                        ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                    )}
                  >
                    All groups
                  </button>
                  {moduleGroups.map((group) => (
                    <button
                      key={group}
                      type="button"
                      onClick={() => setActiveGroup(group)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                        activeGroup === group
                          ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                          : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                      )}
                    >
                      {group}
                    </button>
                  ))}
                  <span className="ml-auto text-[11px] text-slate-400">
                    {filteredModules.length} of {registry.length} modules shown
                  </span>
                </div>

                <div className="p-4">
                  <DataTableShell className="max-h-[70vh] overflow-y-auto">
                    <thead>
                      <tr>
                        <th
                          className={cn(
                            th,
                            "sticky left-0 top-0 z-40 w-[300px] min-w-[300px] bg-slate-50",
                          )}
                        >
                          Module ({registry.length})
                        </th>
                        {plans.map((plan) => (
                          <th
                            key={plan.id}
                            className={cn(
                              th,
                              "sticky top-0 z-30 min-w-[132px] text-center",
                              highlightPlanId === plan.id ? "bg-amber-50" : "bg-slate-50",
                            )}
                          >
                            <div className="flex flex-col items-center gap-1 py-1">
                              <span className="text-xs font-bold text-slate-800">
                                {plan.name}
                              </span>
                              <span className="font-mono text-[10px] font-medium text-slate-400">
                                {plan.code}
                              </span>
                              <span className="text-[10px] font-semibold tabular-nums text-slate-500">
                                {planEnabledCount(plan.id)}/{registry.length}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setPlanAll(plan, true)}
                                  title={`Enable every selectable module for ${plan.name}`}
                                  className="inline-flex items-center gap-0.5 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                  disabled={savingPlanIds.includes(plan.id)}
                                >
                                  <ListChecks className="h-3 w-3" />
                                  All
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPlanAll(plan, false)}
                                  title={`Disable every selectable module for ${plan.name}`}
                                  className="inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                  disabled={savingPlanIds.includes(plan.id)}
                                >
                                  <ListX className="h-3 w-3" />
                                  None
                                </button>
                                {savingPlanIds.includes(plan.id) && (
                                  <Loader2 className="h-3 w-3 animate-spin text-indigo-500" />
                                )}
                              </div>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredModules.length === 0 ? (
                        <tr>
                          <td
                            colSpan={plans.length + 1}
                            className="px-4 py-10 text-center text-xs text-slate-400"
                          >
                            No modules match the current search / group filter.
                          </td>
                        </tr>
                      ) : (
                        filteredModules.map((m) => (
                          <tr key={m.key} className="hover:bg-slate-50/70">
                            <td
                              className={cn(td, "sticky left-0 z-10 w-[300px] min-w-[300px] bg-white")}
                            >
                              <div className="flex items-start gap-2">
                                <StatusChip tone="violet" className="mt-0.5 shrink-0">
                                  {m.group}
                                </StatusChip>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-slate-800">{m.name}</span>
                                    <span className="font-mono text-[10px] text-slate-400">
                                      {m.key}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                                    {m.description}
                                  </p>
                                </div>
                              </div>
                            </td>
                            {plans.map((plan) => (
                              <td
                                key={plan.id}
                                className={cn(
                                  td,
                                  "text-center",
                                  highlightPlanId === plan.id ? "bg-amber-50" : "bg-white",
                                )}
                              >
                                {m.alwaysOn ? (
                                  <StatusChip tone="info" className="justify-center">
                                    <Lock className="h-3 w-3" />
                                    Always on
                                  </StatusChip>
                                ) : (
                                  <MatrixSwitch
                                    checked={matrix[plan.id]?.[m.key] ?? false}
                                    onChange={() => toggleModule(plan, m.key)}
                                    label={`${m.name} for plan ${plan.name}`}
                                    disabled={savingPlanIds.includes(plan.id)}
                                  />
                                )}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </DataTableShell>
                </div>
              </SectionCard>
            </>
          )}
        </>
      )}

      {/* Plan Edit / Create Modal */}
      {(isCreateModalOpen || editingPlan) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl p-6 text-foreground relative">
            <button
              onClick={() => {
                setIsCreateModalOpen(false);
                setEditingPlan(null);
              }}
              className="absolute top-4 right-4 p-1 rounded-lg text-muted-foreground hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-foreground mb-1">
              {editingPlan ? `Edit ${editingPlan.name}` : "Create New Subscription Plan"}
            </h3>
            <p className="text-xs text-muted-foreground mb-4">
              Define the price tier and resource limits for this organization package.
            </p>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-destructive/15 border border-destructive/25 text-xs text-destructive">
                {error}
              </div>
            )}

            <form onSubmit={handleSavePlan} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Plan Name *</label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Professional" className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary placeholder:text-muted-foreground"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Code *</label>
                  <input
                    required
                    disabled={!!editingPlan}
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="PLAN_PRO" className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 placeholder:text-muted-foreground"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Comprehensive HR automation for high-growth businesses." className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary placeholder:text-muted-foreground"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Monthly Price (₹) *</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={monthlyPrice}
                    onChange={(e) => setMonthlyPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Annual Price (₹) *</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={annualPrice}
                    onChange={(e) => setAnnualPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Max Employees *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={maxEmployees}
                    onChange={(e) => setMaxEmployees(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Max Branches</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Unlimited"
                    value={maxBranches}
                    onChange={(e) => setMaxBranches(e.target.value)}
                    className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Storage (GB) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={maxStorageGb}
                    onChange={(e) => setMaxStorageGb(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Trial Days *</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={trialDays}
                    onChange={(e) => setTrialDays(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                    className="h-4 w-4"
                  />
                  Publicly listed on pricing page
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4"
                  />
                  Plan active (available for assignment)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateModalOpen(false);
                    setEditingPlan(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>Save Plan Tier</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Matrix switch — accessible toggle pill used in every plan cell ──────────

function MatrixSwitch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 disabled:opacity-50",
        checked ? "bg-emerald-500" : "bg-slate-300",
      )}
    >
      <span
        className={cn(
          "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[19px]" : "translate-x-[3px]",
        )}
      />
    </button>
  );
}
