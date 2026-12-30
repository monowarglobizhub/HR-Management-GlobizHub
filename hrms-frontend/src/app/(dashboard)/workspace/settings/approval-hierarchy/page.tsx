"use client";

// v3.30.0 — Power Hierarchy + Approval Workflow Manager.
// 1) Rank the org's power bands visually (0 = top).
// 2) Build custom approval chains per event (LEAVE / EXPENSE) scoped
//    company-wide, branch-wise, department-wise, role- or designation-wise.
//    The most specific active scope wins at runtime.

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  GitBranch,
  Loader2,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import api from "@/lib/api";

const err = (e: any, fallback: string) =>
  e?.response?.data?.message ?? e?.message ?? fallback;

const ROLE_OPTIONS = [
  { key: "SUPER_ADMIN", label: "Super Admin" },
  { key: "OWNER", label: "Owner" },
  { key: "HR_HEAD", label: "HR Head" },
  { key: "MANAGER", label: "Manager / Branch Head" },
  { key: "EMPLOYEE", label: "Employee" },
];

const APPROVER_TYPES = [
  { key: "REPORTING_MANAGER", label: "Reporting Manager", needsValue: false },
  { key: "DEPARTMENT_HEAD", label: "Department Head", needsValue: false },
  { key: "BRANCH_HEAD", label: "Branch Head", needsValue: false },
  { key: "BRANCH_HR_HEAD", label: "Branch HR Head", needsValue: false },
  { key: "SPECIFIC_EMPLOYEE", label: "Specific Employee", needsValue: true },
  { key: "ROLE", label: "Custom Role holders", needsValue: true },
  { key: "DESIGNATION", label: "Designation holders", needsValue: true },
  { key: "POWER_RANK", label: "Power Level", needsValue: true },
  { key: "COMPANY_OWNER", label: "Main Owner (always)", needsValue: false },
  { key: "CHAIN", label: "Hand off to another chain…", needsValue: true },
];

const SCOPE_TYPES = ["COMPANY", "BRANCH", "DEPARTMENT", "ROLE", "DESIGNATION"];

interface PowerRank {
  id?: string;
  rank: number;
  label: string;
  roleKeys: string[];
}

interface WfStep {
  level: number;
  label: string;
  approverType: string;
  approverValue?: string | null;
  isFinal?: boolean;
  approverIds?: string[];
  approverNames?: string[];
}

interface Workflow {
  id: string;
  name: string;
  eventType: string;
  scopeType: string;
  scopeId: string | null;
  isActive: boolean;
  fallbackToCompany?: boolean;
  steps: WfStep[];
}

export default function ApprovalHierarchyPage() {
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");

  const { data: ranks = [], isLoading: ranksLoading } = useQuery({
    queryKey: ["powerRanks"],
    queryFn: async () => (await api.get("/approval-hierarchy/power-ranks")).data as PowerRank[],
  });
  const { data: pickers } = useQuery({
    queryKey: ["hierarchyPickers"],
    queryFn: async () => (await api.get("/approval-hierarchy/pickers")).data,
    staleTime: 60 * 1000,
  });
  const { data: workflows = [], isLoading: wfLoading } = useQuery({
    queryKey: ["approvalWorkflows"],
    queryFn: async () => (await api.get("/approval-hierarchy/workflows")).data as Workflow[],
  });

  // ── Power ranks editing state ────────────────────────────────────────────
  const [rankDraft, setRankDraft] = useState<PowerRank[] | null>(null);
  const [savingRanks, setSavingRanks] = useState(false);
  const draft = rankDraft ?? (ranks.length ? ranks : [
    { rank: 0, label: "Admin / Owner", roleKeys: ["SUPER_ADMIN", "OWNER"] },
    { rank: 1, label: "HR Head", roleKeys: ["HR_HEAD"] },
    { rank: 2, label: "Branch Head", roleKeys: ["MANAGER"] },
    { rank: 3, label: "Employees", roleKeys: ["EMPLOYEE"] },
  ]);

  const moveRank = (idx: number, dir: -1 | 1) => {
    const next = [...draft];
    const to = idx + dir;
    if (to < 0 || to >= next.length) return;
    [next[idx], next[to]] = [next[to], next[idx]];
    setRankDraft(next.map((r, i) => ({ ...r, rank: i })));
  };

  const updateRank = (idx: number, patch: Partial<PowerRank>) => {
    setRankDraft(draft.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const toggleRankRole = (idx: number, roleKey: string) => {
    const cur = draft[idx];
    const roleKeys = cur.roleKeys.includes(roleKey)
      ? cur.roleKeys.filter((k) => k !== roleKey)
      : [...cur.roleKeys, roleKey];
    updateRank(idx, { roleKeys });
  };

  const saveRanks = async () => {
    setSavingRanks(true);
    setMsg("");
    try {
      await api.put("/approval-hierarchy/power-ranks", { ranks: draft });
      setRankDraft(null);
      await qc.invalidateQueries({ queryKey: ["powerRanks"] });
      setMsg("Power hierarchy saved — approval chains referencing a Power Level use these bands.");
    } catch (e) {
      setMsg(err(e, "Could not save the power hierarchy"));
    } finally {
      setSavingRanks(false);
    }
  };

  // ── Workflow builder state ───────────────────────────────────────────────
  const [eventType, setEventType] = useState<"LEAVE" | "EXPENSE">("LEAVE");
  const [wfName, setWfName] = useState("");
  const [scopeType, setScopeType] = useState("COMPANY");
  const [scopeId, setScopeId] = useState("");
  const [steps, setSteps] = useState<WfStep[]>([{ level: 1, label: "Reporting Manager", approverType: "REPORTING_MANAGER", approverValue: "", isFinal: false }]);
  const [creating, setCreating] = useState(false);
  // v3.42.0 — when this scoped chain resolves to nobody, fall back to the
  // company-wide chain, then to the owner.
  const [fallbackToCompany, setFallbackToCompany] = useState(true);
  const [preview, setPreview] = useState<any>(null);
  const [previewing, setPreviewing] = useState(false);
  // v3.42.0 — preview overrides: simulate a request from any branch/department
  const [previewEmployeeId, setPreviewEmployeeId] = useState("");
  const [previewBranchId, setPreviewBranchId] = useState("");
  const [previewDeptId, setPreviewDeptId] = useState("");

  const scopeTargets = useMemo(() => {
    if (!pickers) return [];
    if (scopeType === "BRANCH") return (pickers.branches || []).map((b: any) => ({ id: b.id, name: b.name }));
    if (scopeType === "DEPARTMENT") return (pickers.departments || []).map((d: any) => ({ id: d.id, name: d.name }));
    if (scopeType === "ROLE") return (pickers.roles || []).map((r: any) => ({ id: r.id, name: r.name }));
    if (scopeType === "DESIGNATION") return (pickers.designations || []).map((d: any) => ({ id: d.id, name: d.name }));
    return [];
  }, [pickers, scopeType]);

  const addStep = () => {
    const level = steps.length + 1;
    setSteps([...steps, { level, label: `Level ${level}`, approverType: "REPORTING_MANAGER", approverValue: "", isFinal: false }]);
  };

  const updateStep = (idx: number, patch: Partial<WfStep>) => {
    setSteps(steps.map((st, i) => (i === idx ? { ...st, ...patch } : st)));
  };

  const removeStep = (idx: number) => {
    if (steps.length <= 1) return;
    setSteps(steps.filter((_, i) => i !== idx).map((st, i) => ({ ...st, level: i + 1 })));
  };

  const valueOptions = (approverType: string) => {
    if (!pickers) return [];
    if (approverType === "SPECIFIC_EMPLOYEE")
      return (pickers.users || []).map((u: any) => ({ id: u.id, name: `${u.firstName || ""} ${u.lastName || ""}`.trim() }));
    if (approverType === "ROLE") return (pickers.roles || []).map((r: any) => ({ id: r.id, name: r.name }));
    if (approverType === "DESIGNATION") return (pickers.designations || []).map((d: any) => ({ id: d.id, name: d.name }));
    if (approverType === "POWER_RANK") return (pickers.powerRanks || []).map((r: any) => ({ id: String(r.rank), name: `Level ${r.rank} — ${r.label}` }));
    if (approverType === "CHAIN")
      return (pickers.workflows || []).map((w: any) => ({
        id: w.id,
        name: `${w.name} (${w.eventType} · ${w.scopeType})`,
      }));
    return [];
  };

  const createWorkflow = async () => {
    setCreating(true);
    setMsg("");
    try {
      await api.post("/approval-hierarchy/workflows", {
        name: wfName || `${eventType} chain`,
        eventType,
        scopeType,
        scopeId: scopeType === "COMPANY" ? null : scopeId,
        fallbackToCompany,
        steps: steps.map((st) => ({
          level: st.level,
          label: st.label,
          approverType: st.approverType,
          approverValue: st.approverValue || null,
          isFinal: st.isFinal || st.level === steps.length,
        })),
      });
      setWfName("");
      setSteps([{ level: 1, label: "Reporting Manager", approverType: "REPORTING_MANAGER", approverValue: "", isFinal: false }]);
      await qc.invalidateQueries({ queryKey: ["approvalWorkflows"] });
      setMsg("Approval hierarchy created — new requests follow this chain.");
    } catch (e) {
      setMsg(err(e, "Could not create the approval hierarchy"));
    } finally {
      setCreating(false);
    }
  };

  const deleteWorkflow = async (id: string) => {
    try {
      await api.delete(`/approval-hierarchy/workflows/${id}`);
      await qc.invalidateQueries({ queryKey: ["approvalWorkflows"] });
    } catch (e) {
      setMsg(err(e, "Could not delete the hierarchy"));
    }
  };

  const toggleWorkflow = async (wf: Workflow) => {
    try {
      await api.put(`/approval-hierarchy/workflows/${wf.id}`, { isActive: !wf.isActive });
      await qc.invalidateQueries({ queryKey: ["approvalWorkflows"] });
    } catch (e) {
      setMsg(err(e, "Could not update the hierarchy"));
    }
  };

  const runPreview = async () => {
    setPreviewing(true);
    try {
      const r = await api.post("/approval-hierarchy/preview", {
        eventType,
        employeeId: previewEmployeeId || undefined,
        // empty select = no override (use the employee's own assignment)
        branchId: previewEmployeeId ? previewBranchId || undefined : undefined,
        departmentId: previewEmployeeId ? previewDeptId || undefined : undefined,
      });
      setPreview(r.data);
    } catch (e) {
      setMsg(err(e, "Preview failed"));
    } finally {
      setPreviewing(false);
    }
  };

  const scopeNameOf = (wf: Workflow) => {
    if (wf.scopeType === "COMPANY") return "Company-wide default";
    const list =
      wf.scopeType === "BRANCH"
        ? pickers?.branches
        : wf.scopeType === "DEPARTMENT"
          ? pickers?.departments
          : wf.scopeType === "ROLE"
            ? pickers?.roles
            : pickers?.designations;
    const t = (list || []).find((x: any) => x.id === wf.scopeId);
    return `${wf.scopeType}: ${t?.name || "unknown"}`;
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-primary/15 p-2.5 text-primary">
          <GitBranch className="size-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Power &amp; Approval Hierarchy</h1>
          <p className="text-xs text-muted-foreground">
            Rank who holds power in the org, then build custom approval chains for
            leaves and expenses — branch-wise, department-wise, role-wise or company-wide.
          </p>
        </div>
      </div>

      {msg && (
        <p className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-primary">{msg}</p>
      )}

      {/* ── Power hierarchy ── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Power hierarchy</CardTitle>
          <CardDescription>
            Top of the list holds the highest authority (Level 0). Approval steps can
            target any band below — e.g. &quot;Level 1 approves after the reporting manager&quot;.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {ranksLoading ? (
            <p className="flex items-center py-4 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
            </p>
          ) : (
            <>
              {draft.map((r, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5"
                >
                  <div className="flex flex-col gap-0.5">
                    <button onClick={() => moveRank(idx, -1)} className="text-muted-foreground hover:text-foreground" title="Move up (more power)">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => moveRank(idx, 1)} className="text-muted-foreground hover:text-foreground" title="Move down">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="w-14 shrink-0 rounded-full bg-primary/15 px-2 py-1 text-center text-[11px] font-bold text-primary">
                    Lv {r.rank}
                  </span>
                  <input
                    className="h-8 w-44 rounded-md border bg-background px-2.5 text-sm"
                    value={r.label}
                    onChange={(e) => updateRank(idx, { label: e.target.value })}
                    placeholder="Band name"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {ROLE_OPTIONS.map((ro) => (
                      <button
                        key={ro.key}
                        onClick={() => toggleRankRole(idx, ro.key)}
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          r.roleKeys.includes(ro.key)
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {ro.label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setRankDraft(draft.filter((_, i) => i !== idx).map((x, i) => ({ ...x, rank: i })))}
                    className="ml-auto text-muted-foreground hover:text-destructive"
                    title="Remove band"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRankDraft([...draft, { rank: draft.length, label: `Band ${draft.length}`, roleKeys: [] }])}
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Add band
                </Button>
                <Button size="sm" onClick={saveRanks} disabled={savingRanks}>
                  {savingRanks ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                  Save hierarchy
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Approval workflows ── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Approval hierarchies</CardTitle>
          <CardDescription>
            Custom approval chains for leaves and expenses. Scope a chain to a branch,
            department, role or designation; the most specific active chain wins over
            the company-wide default. Requests move level by level, top to bottom.
          </CardDescription>
          <div className="flex gap-2 pt-1">
            {(["LEAVE", "EXPENSE"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setEventType(t)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  eventType === t
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {t === "LEAVE" ? "Leave requests" : "Expense claims"}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Existing chains */}
          <div className="space-y-2">
            {wfLoading ? (
              <p className="flex items-center py-3 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
              </p>
            ) : workflows.filter((w) => w.eventType === eventType).length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                No custom chain for {eventType.toLowerCase()} events yet — the built-in
                default flow applies.
              </p>
            ) : (
              workflows
                .filter((w) => w.eventType === eventType)
                .map((w) => (
                  <div key={w.id} className="rounded-xl border border-border bg-card p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{w.name}</span>
                      <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                        {scopeNameOf(w)}
                      </span>
                      {w.scopeType !== "COMPANY" && w.fallbackToCompany !== false && (
                        <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-600">
                          ↳ falls back to company chain
                        </span>
                      )}
                      <button
                        onClick={() => toggleWorkflow(w)}
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          w.isActive
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
                            : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        {w.isActive ? "Active" : "Paused"}
                      </button>
                      <button
                        onClick={() => deleteWorkflow(w.id)}
                        className="ml-auto text-muted-foreground hover:text-destructive"
                        title="Delete chain"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {w.steps
                        .slice()
                        .sort((a, b) => a.level - b.level)
                        .map((st) => (
                          <span
                            key={st.level}
                            className="flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"
                          >
                            {st.level}. {st.label}
                            {st.isFinal && " • final"}
                          </span>
                        ))}
                      <span className="text-[10px] text-muted-foreground">→ decision</span>
                    </div>
                  </div>
                ))
            )}
          </div>

          {/* Builder */}
          <div className="rounded-xl border border-dashed border-border p-3.5 space-y-3">
            <p className="text-sm font-semibold text-foreground">Build a new chain</p>
            <div className="flex flex-wrap gap-3">
              <input
                className="h-9 flex-1 min-w-48 rounded-md border bg-background px-3 text-sm"
                placeholder="Chain name (e.g. Mumbai branch expense flow)"
                value={wfName}
                onChange={(e) => setWfName(e.target.value)}
              />
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={scopeType}
                onChange={(e) => {
                  setScopeType(e.target.value);
                  setScopeId("");
                }}
              >
                {SCOPE_TYPES.map((st) => (
                  <option key={st} value={st}>
                    Scope: {st === "COMPANY" ? "Company-wide" : st}
                  </option>
                ))}
              </select>
              {scopeType !== "COMPANY" && (
                <select
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                  value={scopeId}
                  onChange={(e) => setScopeId(e.target.value)}
                >
                  <option value="">— Pick {scopeType.toLowerCase()} —</option>
                  {scopeTargets.map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {scopeType !== "COMPANY" && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-violet-600"
                  checked={fallbackToCompany}
                  onChange={(e) => setFallbackToCompany(e.target.checked)}
                />
                <span>
                  <span className="font-semibold text-foreground">Chain fallback:</span> if nobody in this
                  chain is resolvable, hand the request to the company-wide chain, and finally to the
                  main owner — no request ever gets stuck.
                </span>
              </label>
            )}

            <div className="space-y-2">
              {steps.map((st, idx) => {
                const typeDef = APPROVER_TYPES.find((t) => t.key === st.approverType);
                return (
                  <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-2">
                    <span className="w-12 shrink-0 rounded-full bg-primary/15 px-2 py-1 text-center text-[10px] font-bold text-primary">
                      Lv {st.level}
                    </span>
                    <input
                      className="h-8 w-40 rounded-md border bg-background px-2.5 text-xs"
                      value={st.label}
                      onChange={(e) => updateStep(idx, { label: e.target.value })}
                      placeholder="Step label"
                    />
                    <select
                      className="h-8 rounded-md border bg-background px-2 text-xs"
                      value={st.approverType}
                      onChange={(e) => updateStep(idx, { approverType: e.target.value, approverValue: "" })}
                    >
                      {APPROVER_TYPES.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    {typeDef?.needsValue && (
                      <select
                        className="h-8 max-w-52 rounded-md border bg-background px-2 text-xs"
                        value={st.approverValue || ""}
                        onChange={(e) => updateStep(idx, { approverValue: e.target.value })}
                      >
                        <option value="">— pick —</option>
                        {valueOptions(st.approverType).map((v: any) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-emerald-600"
                        checked={!!st.isFinal}
                        onChange={(e) => updateStep(idx, { isFinal: e.target.checked })}
                      />
                      Final decision
                    </label>
                    <button
                      onClick={() => removeStep(idx)}
                      className="ml-auto text-muted-foreground hover:text-destructive"
                      title="Remove step"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={addStep}>
                <Plus className="mr-1.5 h-4 w-4" /> Add level
              </Button>
              <Button
                size="sm"
                onClick={createWorkflow}
                disabled={creating || (scopeType !== "COMPANY" && !scopeId)}
              >
                {creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                Create {eventType.toLowerCase()} chain
              </Button>
              <Button size="sm" variant="ghost" onClick={runPreview} disabled={previewing}>
                {previewing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Eye className="mr-1.5 h-4 w-4" />}
                Preview resolution
              </Button>
            </div>

            {/* v3.42.0 — preview simulator: pick an employee and optionally
                override the branch/department to test cross-branch chains */}
            <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-muted/30 p-2.5">
              <select
                className="h-8 max-w-56 rounded-md border bg-background px-2 text-xs"
                value={previewEmployeeId}
                onChange={(e) => setPreviewEmployeeId(e.target.value)}
              >
                <option value="">Simulate as: sample owner</option>
                {(pickers?.users || []).map((u: any) => (
                  <option key={u.id} value={u.id}>
                    {`${u.firstName || ""} ${u.lastName || ""}`.trim()}
                  </option>
                ))}
              </select>
              <select
                className="h-8 max-w-48 rounded-md border bg-background px-2 text-xs"
                value={previewBranchId}
                onChange={(e) => setPreviewBranchId(e.target.value)}
                disabled={!previewEmployeeId}
                title="Simulate the request coming from this branch"
              >
                <option value="">Branch: employee's own</option>
                {(pickers?.branches || []).map((b: any) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
              <select
                className="h-8 max-w-48 rounded-md border bg-background px-2 text-xs"
                value={previewDeptId}
                onChange={(e) => setPreviewDeptId(e.target.value)}
                disabled={!previewEmployeeId}
                title="Simulate the request coming from this department"
              >
                <option value="">Department: employee's own</option>
                {(pickers?.departments || []).map((d: any) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>

            {preview && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-foreground">
                    Sample resolution — {preview.employee?.name}
                  </p>
                  {preview.workflow?.fallbackApplied && (
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600">
                      fallback → {preview.workflow.fallbackApplied}
                    </span>
                  )}
                </div>
                {preview.workflow ? (
                  <ol className="mt-1.5 space-y-1 text-muted-foreground">
                    {preview.workflow.steps.map((st: WfStep) => (
                      <li key={st.level}>
                        <span className="font-semibold text-foreground">Lv {st.level} — {st.label}:</span>{" "}
                        {st.approverNames?.length ? st.approverNames.slice(0, 3).join(", ") : "no eligible approver found (auto-skipped)"}
                        {st.isFinal ? " (final)" : ""}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-1 text-muted-foreground">No active chain matches — the default flow applies.</p>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
