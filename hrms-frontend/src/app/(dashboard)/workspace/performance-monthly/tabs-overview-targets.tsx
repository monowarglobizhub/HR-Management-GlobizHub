"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { employeesApi } from "@/lib/api/employees";
import {
  PerformanceCycle, PerformanceEmployeeCycle, PerformanceTarget,
  performanceApi,
} from "@/lib/api/performance";
import { useToast } from "@/components/ToastProvider";
import {
  CYCLE_STATUS_STYLES, EC_STATUS_LABELS, EC_STATUS_STYLES, OPERATION_DATE_FIELDS,
  TARGET_STATUS_STYLES, fmtDate, fmtDateTime, scoreColor, toLocalInput,
} from "./shared";

const err = (e: any, fallback: string) => e?.response?.data?.message ?? e?.message ?? fallback;

// ---------------------------------------------------------------------------
// CYCLE — configuration, dates, lifecycle
// ---------------------------------------------------------------------------

function blankDates() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  const iso = (day: number, end = false) =>
    toLocalInput(new Date(y, m, day, end ? 23 : 0, end ? 59 : 0).toISOString());
  const out: Record<string, string> = {};
  OPERATION_DATE_FIELDS.forEach((f) => {
    out[f.key] = "";
  });
  out.assignmentStart = iso(1);
  out.assignmentDeadline = iso(5, true);
  out.acknowledgementDeadline = iso(7, true);
  out.selfAssessmentStart = iso(Math.min(25, last - 3));
  out.selfAssessmentDeadline = iso(last - 3, true);
  out.officerReviewDeadline = iso(last - 2, true);
  out.queryWindowStart = iso(last - 2);
  out.queryWindowEnd = iso(last - 1, true);
  out.approvalDeadline = iso(last, true);
  out.closureDate = iso(last, true);
  return out;
}

export function OverviewTab({ selected, cycles, isAdmin }: {
  selected: PerformanceCycle;
  cycles: PerformanceCycle[];
  isAdmin: boolean;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showDates, setShowDates] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", month: String(new Date().getMonth() + 1), year: String(new Date().getFullYear()), ...blankDates() });
  const [dateForm, setDateForm] = useState<Record<string, string>>({});

  const detailQ = useQuery({
    queryKey: ["performanceCycleDetail", selected.id],
    queryFn: () => performanceApi.cycle(selected.id),
  });

  const openEditDates = () => {
    const f: Record<string, string> = {};
    OPERATION_DATE_FIELDS.forEach((field) => {
      f[field.key] = toLocalInput((selected as unknown as Record<string, string>)[field.key]);
    });
    setDateForm(f);
    setShowDates(true);
  };

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["performanceCycles"] });
    qc.invalidateQueries({ queryKey: ["performanceCycleDetail", selected.id] });
  };

  const createCycle = async () => {
    if (!createForm.name.trim()) {
      toast({ title: "Name required", variant: "destructive" });
      return;
    }
    const missing = OPERATION_DATE_FIELDS.find((f) => !createForm[f.key]);
    if (missing) {
      toast({ title: "All ten operation dates are required", description: missing.label, variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await performanceApi.createCycle({
        ...createForm,
        name: createForm.name,
        month: Number(createForm.month),
        year: Number(createForm.year),
      });
      toast({ title: "Cycle created (DRAFT)" });
      setShowCreate(false);
      invalidate();
    } catch (e) {
      toast({ title: "Could not create cycle", description: err(e, "Check the date order"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const saveDates = async () => {
    setBusy(true);
    try {
      const patch: Record<string, unknown> = { name: selected.name };
      OPERATION_DATE_FIELDS.forEach((f) => {
        patch[f.key] = dateForm[f.key] ? new Date(dateForm[f.key]).toISOString() : null;
      });
      await performanceApi.updateCycle(selected.id, patch);
      toast({ title: "Dates updated" });
      setShowDates(false);
      invalidate();
    } catch (e) {
      toast({ title: "Could not update dates", description: err(e, "Dates must stay in workflow order"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const lifecycle = async (action: "activate" | "lock" | "forward" | "cancel") => {
    setBusy(true);
    try {
      if (action === "activate") await performanceApi.activateCycle(selected.id);
      if (action === "lock") await performanceApi.lockCycle(selected.id);
      if (action === "forward") await performanceApi.forwardAccounts(selected.id);
      if (action === "cancel") await performanceApi.cancelCycle(selected.id);
      toast({ title: `Cycle ${action === "forward" ? "forwarded to Accounts" : action + "ed"}` });
      invalidate();
    } catch (e) {
      toast({ title: "Action failed", description: err(e, "Lifecycle action failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const ecs = detailQ.data?.employees ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Cycle status &amp; operations</CardTitle>
          {isAdmin && (
            <div className="flex gap-2 flex-wrap">
              <Button size="sm" variant="outline" onClick={() => setShowCreate(true)}>+ New cycle</Button>
              {selected.status === "DRAFT" && (
                <Button size="sm" disabled={busy} onClick={() => lifecycle("activate")}>Activate</Button>
              )}
              {selected.status === "ACTIVE" && (
                <>
                  <Button size="sm" variant="outline" disabled={busy} onClick={openEditDates}>Edit dates</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => lifecycle("lock")}>Lock &amp; close</Button>
                </>
              )}
              {selected.status === "CLOSED" && !selected.forwardedToAccountsAt && (
                <Button size="sm" disabled={busy} onClick={() => lifecycle("forward")}>Forward to Accounts</Button>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-2">
            {OPERATION_DATE_FIELDS.map((f) => (
              <div key={f.key} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                <div>
                  <p className="text-sm font-medium">{f.label}</p>
                  <p className="text-xs text-label-secondary">{f.hint}</p>
                </div>
                <p className="text-sm whitespace-nowrap">{fmtDateTime((selected as unknown as Record<string, string>)[f.key])}</p>
              </div>
            ))}
          </div>
          {selected.lockedAt && (
            <p className="text-xs text-muted-foreground">Locked {fmtDateTime(selected.lockedAt)}
              {selected.forwardedToAccountsAt ? ` · forwarded to Accounts ${fmtDateTime(selected.forwardedToAccountsAt)}` : ""}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Employees in this cycle</CardTitle></CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Targets</TableHead>
                  <TableHead>Final score</TableHead>
                  <TableHead>Open queries</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ecs.map((ec: PerformanceEmployeeCycle) => (
                  <TableRow key={ec.id}>
                    <TableCell>{ec.employee.firstName} {ec.employee.lastName} <span className="text-xs text-muted-foreground">({ec.employee.employeeCode})</span></TableCell>
                    <TableCell>{ec.employee.department?.name ?? "—"}</TableCell>
                    <TableCell><Badge className={EC_STATUS_STYLES[ec.status]} variant="outline">{EC_STATUS_LABELS[ec.status] ?? ec.status}</Badge></TableCell>
                    <TableCell>{ec._count?.targets ?? 0}</TableCell>
                    <TableCell><span className={scoreColor(ec.finalScore)}>{ec.finalScore ?? "—"}{ec.finalRating ? ` · ${ec.finalRating}` : ""}</span></TableCell>
                    <TableCell>{ec._count?.queries ?? 0}</TableCell>
                  </TableRow>
                ))}
                {ecs.length === 0 && (
                  <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground">No targets assigned in this cycle yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* create dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create monthly performance cycle</DialogTitle>
            <DialogDescription>Every operation gets its own individual date window.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1">
              <Label>Cycle name</Label>
              <Input value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} placeholder="e.g. December 2026 Targets" />
            </div>
            <div className="space-y-1">
              <Label>Month</Label>
              <Input type="number" min={1} max={12} value={createForm.month} onChange={(e) => setCreateForm({ ...createForm, month: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Year</Label>
              <Input type="number" value={createForm.year} onChange={(e) => setCreateForm({ ...createForm, year: e.target.value })} />
            </div>
            {OPERATION_DATE_FIELDS.map((f) => (
              <div key={f.key} className="col-span-2 space-y-1">
                <Label>{f.label}</Label>
                <Input type="datetime-local" value={createForm[f.key]} onChange={(e) => setCreateForm({ ...createForm, [f.key]: e.target.value })} />
                <p className="text-xs text-muted-foreground">{f.hint}</p>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button disabled={busy} onClick={createCycle}>Create cycle</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* edit dates dialog */}
      <Dialog open={showDates} onOpenChange={setShowDates}>
        <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit operation dates</DialogTitle>
            <DialogDescription>Dates must stay in workflow order; per-employee overrides remain available in Targets.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {OPERATION_DATE_FIELDS.map((f) => (
              <div key={f.key} className="space-y-1">
                <Label>{f.label}</Label>
                <Input type="datetime-local" value={dateForm[f.key] ?? ""} onChange={(e) => setDateForm({ ...dateForm, [f.key]: e.target.value })} />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDates(false)}>Cancel</Button>
            <Button disabled={busy} onClick={saveDates}>Save dates</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TARGETS — officer assignment + employee acknowledgement & self-assessment
// ---------------------------------------------------------------------------

const EMPTY_TARGET = { title: "", deliverable: "", expectedOutcome: "", weight: "20", dueDate: "" };

export function TargetsTab({ selected, isAdmin, isManagerOrAbove, user }: {
  selected: PerformanceCycle;
  isAdmin: boolean;
  isManagerOrAbove: boolean;
  user: any;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [assignRows, setAssignRows] = useState([{ ...EMPTY_TARGET }]);
  const [assignEmpId, setAssignEmpId] = useState("");
  const [showAck, setShowAck] = useState(false);
  const [ackNote, setAckNote] = useState("");
  const [selfForm, setSelfForm] = useState<Record<string, { selfStatus: string; selfAchievementPct: string; selfRemarks: string; selfEvidenceUrl: string }>>({});
  const [showSelf, setShowSelf] = useState(false);
  const [showDates, setShowDates] = useState(false);
  const [dateEmp, setDateEmp] = useState<PerformanceEmployeeCycle | null>(null);
  const [dateForm, setDateForm] = useState<Record<string, string>>({});
  const [editTarget, setEditTarget] = useState<PerformanceTarget | null>(null);
  const [targetForm, setTargetForm] = useState({ title: "", deliverable: "", expectedOutcome: "", weight: "20", dueDate: "" });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["performanceCycleDetail", selected.id] });
    qc.invalidateQueries({ queryKey: ["performanceMy", selected.id] });
    qc.invalidateQueries({ queryKey: ["performanceTargets", selected.id] });
  };

  const myQ = useQuery({ queryKey: ["performanceMy", selected.id], queryFn: () => performanceApi.my(selected.id) });
  const detailQ = useQuery({ queryKey: ["performanceCycleDetail", selected.id], queryFn: () => performanceApi.cycle(selected.id) });
  const empsQ = useQuery({
    queryKey: ["performanceAllEmployees"],
    queryFn: async () => {
      const d = await employeesApi.getAll({ limit: 500 });
      return Array.isArray(d) ? d : d?.data ?? d?.employees ?? [];
    },
  });

  const my = myQ.data?.record ?? null;
  const isEmployeeView = !isManagerOrAbove;

  const allEmployees = empsQ.data ?? [];
  const inCycle = new Set((detailQ.data?.employees ?? []).map((e: PerformanceEmployeeCycle) => e.employeeId));
  const assignable = allEmployees.filter((e: any) => e.employmentStatus === "ACTIVE");

  const now = new Date();
  const assignOpen = now >= new Date(selected.assignmentStart) && now <= new Date(selected.assignmentDeadline);
  const selfOpen = my ? now >= new Date(selected.selfAssessmentStart) && now <= new Date(my.deadlines?.selfAssessment ?? selected.selfAssessmentDeadline) : false;
  const ackOpen = my ? now <= new Date(my.deadlines?.acknowledgement ?? selected.acknowledgementDeadline) : false;
  const queryOpen = now >= new Date(selected.queryWindowStart) && now <= new Date(selected.queryWindowEnd);

  const weightSum = useMemo(
    () => assignRows.reduce((s, r) => s + (Number(r.weight) || 0), 0),
    [assignRows],
  );

  const assign = async () => {
    if (!assignEmpId) {
      toast({ title: "Choose an employee", variant: "destructive" });
      return;
    }
    const bad = assignRows.find((r) => !r.title.trim());
    if (bad) {
      toast({ title: "Every target needs a title", variant: "destructive" });
      return;
    }
    if (weightSum > 100) {
      toast({ title: `Weights total ${weightSum}% — must not exceed 100%`, variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await performanceApi.assignTargets(selected.id, [{
        employeeId: assignEmpId,
        targets: assignRows.map((r) => ({
          title: r.title,
          deliverable: r.deliverable || null,
          expectedOutcome: r.expectedOutcome || null,
          weight: Number(r.weight) || 20,
          dueDate: r.dueDate ? new Date(r.dueDate).toISOString() : null,
        })),
      }]);
      toast({ title: `${assignRows.length} target(s) assigned` });
      setShowAssign(false);
      setAssignRows([{ ...EMPTY_TARGET }]);
      invalidate();
    } catch (e) {
      toast({ title: "Could not assign targets", description: err(e, "Assignment failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const acknowledge = async () => {
    setBusy(true);
    try {
      await performanceApi.acknowledge(selected.id, ackNote || undefined);
      toast({ title: "Targets acknowledged — self-assessment window is open from " + fmtDate(selected.selfAssessmentStart) });
      setShowAck(false);
      invalidate();
    } catch (e) {
      toast({ title: "Could not acknowledge", description: err(e, "Acknowledgement failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const openSelf = () => {
    if (!my) return;
    const f: Record<string, { selfStatus: string; selfAchievementPct: string; selfRemarks: string; selfEvidenceUrl: string }> = {};
    my.targets.forEach((t: PerformanceTarget) => {
      f[t.id] = {
        selfStatus: t.selfStatus ?? "COMPLETED",
        selfAchievementPct: t.selfAchievementPct !== null && t.selfAchievementPct !== undefined ? String(t.selfAchievementPct) : "",
        selfRemarks: t.selfRemarks ?? "",
        selfEvidenceUrl: t.selfEvidenceUrl ?? "",
      };
    });
    setSelfForm(f);
    setShowSelf(true);
  };

  const submitSelf = async () => {
    if (!my) return;
    setBusy(true);
    try {
      await performanceApi.submitSelfAssessment(
        selected.id,
        my.targets.map((t: PerformanceTarget) => ({
          targetId: t.id,
          selfStatus: selfForm[t.id]?.selfStatus ?? "IN_PROGRESS",
          selfAchievementPct: selfForm[t.id]?.selfAchievementPct === "" ? null : Number(selfForm[t.id]?.selfAchievementPct ?? 0),
          selfRemarks: selfForm[t.id]?.selfRemarks || null,
          selfEvidenceUrl: selfForm[t.id]?.selfEvidenceUrl || null,
        })),
      );
      toast({ title: "Self-assessment submitted — your Reporting Officer will review it" });
      setShowSelf(false);
      invalidate();
    } catch (e) {
      toast({ title: "Could not submit", description: err(e, "Self-assessment failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const saveEmployeeDates = async () => {
    if (!dateEmp) return;
    setBusy(true);
    try {
      const patch: Record<string, unknown> = {};
      if (dateForm.acknowledgementDeadline !== undefined) patch.acknowledgementDeadline = dateForm.acknowledgementDeadline ? new Date(dateForm.acknowledgementDeadline).toISOString() : null;
      if (dateForm.selfAssessmentDeadline !== undefined) patch.selfAssessmentDeadline = dateForm.selfAssessmentDeadline ? new Date(dateForm.selfAssessmentDeadline).toISOString() : null;
      if (dateForm.officerReviewDeadline !== undefined) patch.officerReviewDeadline = dateForm.officerReviewDeadline ? new Date(dateForm.officerReviewDeadline).toISOString() : null;
      await performanceApi.overrideDates(selected.id, dateEmp.employeeId, patch);
      toast({ title: "Individual dates updated" });
      setShowDates(false);
      invalidate();
    } catch (e) {
      toast({ title: "Could not update dates", description: err(e, "Update failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const removeTarget = async (t: PerformanceTarget) => {
    try {
      await performanceApi.deleteTarget(t.id);
      toast({ title: "Target removed" });
      invalidate();
    } catch (e) {
      toast({ title: "Could not remove", description: err(e, "Delete failed"), variant: "destructive" });
    }
  };

  const openEditTarget = (t: PerformanceTarget) => {
    setEditTarget(t);
    setTargetForm({
      title: t.title,
      deliverable: t.deliverable ?? "",
      expectedOutcome: t.expectedOutcome ?? "",
      weight: String(t.weight ?? 20),
      dueDate: t.dueDate ? String(t.dueDate).slice(0, 10) : "",
    });
  };

  const saveTarget = async () => {
    if (!editTarget) return;
    if (!targetForm.title.trim()) {
      toast({ title: "Title is required", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await performanceApi.updateTarget(editTarget.id, {
        title: targetForm.title,
        deliverable: targetForm.deliverable || null,
        expectedOutcome: targetForm.expectedOutcome || null,
        weight: Number(targetForm.weight) || 20,
        dueDate: targetForm.dueDate ? new Date(targetForm.dueDate).toISOString() : null,
      });
      toast({ title: "Target updated" });
      setEditTarget(null);
      invalidate();
    } catch (e) {
      toast({ title: "Could not update target", description: err(e, "Update failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const targetCols = (showEmployee: boolean) => showEmployee ? 8 : 7;

  const renderTargets = (targets: PerformanceTarget[], showEmployee: boolean) => (
    <div className="overflow-x-auto">
      <Table className="min-w-[860px]">
        <TableHeader>
          <TableRow>
            {showEmployee && <TableHead>Employee</TableHead>}
            <TableHead>Target</TableHead>
            <TableHead>Deliverable / Expected outcome</TableHead>
            <TableHead>Weight</TableHead>
            <TableHead>Due</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Self → Review</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {targets.map((t) => (
            <TableRow key={t.id}>
              {showEmployee && <TableCell>{t.employee?.firstName} {t.employee?.lastName}</TableCell>}
              <TableCell className="font-medium">{t.title}</TableCell>
              <TableCell className="text-xs text-muted-foreground max-w-[260px]">{t.deliverable ?? "—"}<br />{t.expectedOutcome ?? ""}</TableCell>
              <TableCell>{t.weight}%</TableCell>
              <TableCell>{fmtDate(t.dueDate)}</TableCell>
              <TableCell><Badge className={TARGET_STATUS_STYLES[t.status]} variant="outline">{t.status}</Badge></TableCell>
              <TableCell className="text-sm">
                {t.selfAchievementPct !== null && t.selfAchievementPct !== undefined ? `self ${t.selfAchievementPct}%` : "—"}
                {t.reviewScore !== null && t.reviewScore !== undefined ? <span className={scoreColor(t.reviewScore)}> → {t.reviewScore}</span> : ""}
              </TableCell>
              <TableCell>
                {isManagerOrAbove && t.status === "ASSIGNED" && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => openEditTarget(t)}>Edit</Button>
                    <Button size="sm" variant="ghost" className="text-red-600" onClick={() => removeTarget(t)}>Remove</Button>
                  </>
                )}
              </TableCell>
            </TableRow>
          ))}
          {targets.length === 0 && (
            <TableRow><TableCell colSpan={targetCols(showEmployee)} className="text-center text-sm text-muted-foreground">No targets.</TableCell></TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <div className="space-y-4">
      {isEmployeeView ? (
        my ? (
          <>
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">My targets — {selected.name}</CardTitle>
                <div className="flex gap-2">
                  {my.status === "PENDING_ACKNOWLEDGEMENT" && ackOpen && (
                    <Button size="sm" onClick={() => setShowAck(true)}>Acknowledge targets</Button>
                  )}
                  {["SELF_ASSESSMENT_PENDING", "SELF_ASSESSED"].includes(my.status) && selfOpen && (
                    <Button size="sm" variant="outline" onClick={openSelf}>Self-assess</Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2 items-center flex-wrap text-sm">
                  <Badge className={EC_STATUS_STYLES[my.status]} variant="outline">{EC_STATUS_LABELS[my.status] ?? my.status}</Badge>
                  <span className="text-muted-foreground">Acknowledge by {fmtDate(my.deadlines?.acknowledgement ?? selected.acknowledgementDeadline)} · Self-assessment by {fmtDate(my.deadlines?.selfAssessment ?? selected.selfAssessmentDeadline)}</span>
                </div>
                {!ackOpen && my.status === "PENDING_ACKNOWLEDGEMENT" && (
                  <p className="text-sm text-red-600">The acknowledgement deadline has passed — contact your Reporting Officer for an extension.</p>
                )}
                {renderTargets(my.targets ?? [], false)}
                {my.finalScore !== null && my.finalScore !== undefined && (
                  <p className="text-sm">Final score: <span className={`font-semibold ${scoreColor(my.finalScore)}`}>{my.finalScore}/100 ({my.finalRating})</span></p>
                )}
                {my.officerRemarks && <p className="text-sm text-muted-foreground">Officer feedback: {my.officerRemarks}</p>}
              </CardContent>
            </Card>
            {my.approvals?.length > 0 && (
              <Card>
                <CardHeader><CardTitle className="text-base">Approval chain</CardTitle></CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    {my.approvals.map((s) => (
                      <span key={s.id} className={`rounded-full border px-3 py-1 text-xs ${s.status === "APPROVED" ? "bg-emerald-500/15 text-emerald-600" : s.status === "REJECTED" ? "bg-red-500/15 text-red-600" : "bg-muted text-muted-foreground"}`}>
                        {s.level}. {s.label} — {s.approver?.firstName} {s.approver?.lastName} · {s.status}
                      </span>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        ) : (
          <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No targets assigned to you in this cycle yet.</CardContent></Card>
        )
      ) : (
        <>
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Assign monthly targets</CardTitle>
              <Button size="sm" disabled={!assignOpen} onClick={() => setShowAssign(true)} title={assignOpen ? "" : `Assignment window ${fmtDate(selected.assignmentStart)} – ${fmtDate(selected.assignmentDeadline)}`}>
                + Assign targets
              </Button>
            </CardHeader>
            <CardContent>
              {!assignOpen && <p className="text-sm text-muted-foreground mb-3">Assignment window: {fmtDate(selected.assignmentStart)} – {fmtDate(selected.assignmentDeadline)}</p>}
              <div className="overflow-x-auto">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead>Targets</TableHead>
                      <TableHead>Self-assessed</TableHead>
                      <TableHead>Individual dates</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detailQ.data?.employees ?? []).map((ec: PerformanceEmployeeCycle) => (
                      <TableRow key={ec.id}>
                        <TableCell>{ec.employee.firstName} {ec.employee.lastName} <span className="text-xs text-muted-foreground">({ec.employee.employeeCode})</span></TableCell>
                        <TableCell><Badge className={EC_STATUS_STYLES[ec.status]} variant="outline">{EC_STATUS_LABELS[ec.status] ?? ec.status}</Badge></TableCell>
                        <TableCell><span className={scoreColor(ec.finalScore)}>{ec.finalScore ?? "—"}</span></TableCell>
                        <TableCell>{ec._count?.targets ?? 0}</TableCell>
                        <TableCell>{fmtDate(ec.selfSubmittedAt)}</TableCell>
                        <TableCell className="text-xs">
                          {ec.acknowledgementDeadlineOverride || ec.selfAssessmentDeadlineOverride || ec.officerReviewDeadlineOverride ? "overridden" : "cycle defaults"}
                        </TableCell>
                        <TableCell>
                          {(isAdmin || ec.reportingOfficerId === user?.sub) && (
                            <Button size="sm" variant="outline" onClick={() => {
                              setDateEmp(ec);
                              setDateForm({
                                acknowledgementDeadline: toLocalInput(ec.acknowledgementDeadlineOverride),
                                selfAssessmentDeadline: toLocalInput(ec.selfAssessmentDeadlineOverride),
                                officerReviewDeadline: toLocalInput(ec.officerReviewDeadlineOverride),
                              });
                              setShowDates(true);
                            }}>Set dates</Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {(detailQ.data?.employees ?? []).length === 0 && (
                      <TableRow><TableCell colSpan={7} className="text-center text-sm text-muted-foreground">Use “Assign targets” to add employees to this cycle.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* assign dialog */}
      <Dialog open={showAssign} onOpenChange={setShowAssign}>
        <DialogContent className="sm:max-w-[720px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Assign targets for {selected.name}</DialogTitle>
            <DialogDescription>Deliverables, expected outcomes, weightage and deadline — weights must total ≤ 100%.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Employee</Label>
              <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={assignEmpId} onChange={(e) => setAssignEmpId(e.target.value)}>
                <option value="">Select employee…</option>
                {assignable.map((e: any) => (
                  <option key={e.id} value={e.id}>{e.firstName} {e.lastName} ({e.employeeCode}){inCycle.has(e.id) ? " · already in cycle" : ""}</option>
                ))}
              </select>
            </div>
            {assignRows.map((row, idx) => (
              <div key={idx} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Target {idx + 1}</p>
                  {assignRows.length > 1 && (
                    <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setAssignRows(assignRows.filter((_, i) => i !== idx))}>Remove</Button>
                  )}
                </div>
                <Input placeholder="Target title (e.g. Dispatch SLA)" value={row.title} onChange={(e) => setAssignRows(assignRows.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))} />
                <Textarea placeholder="Deliverable — what exactly is to be produced" value={row.deliverable} onChange={(e) => setAssignRows(assignRows.map((r, i) => (i === idx ? { ...r, deliverable: e.target.value } : r)))} />
                <Textarea placeholder="Expected outcome — measurable result" value={row.expectedOutcome} onChange={(e) => setAssignRows(assignRows.map((r, i) => (i === idx ? { ...r, expectedOutcome: e.target.value } : r)))} />
                <div className="flex gap-2">
                  <div className="flex-1 space-y-1">
                    <Label>Weight %</Label>
                    <Input type="number" min={1} max={100} value={row.weight} onChange={(e) => setAssignRows(assignRows.map((r, i) => (i === idx ? { ...r, weight: e.target.value } : r)))} />
                  </div>
                  <div className="flex-1 space-y-1">
                    <Label>Target deadline</Label>
                    <Input type="date" value={row.dueDate} onChange={(e) => setAssignRows(assignRows.map((r, i) => (i === idx ? { ...r, dueDate: e.target.value } : r)))} />
                  </div>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button size="sm" variant="outline" onClick={() => setAssignRows([...assignRows, { ...EMPTY_TARGET }])}>+ Add target</Button>
              <p className={`text-sm ${weightSum > 100 ? "text-red-600" : "text-muted-foreground"}`}>Total weight: {weightSum}%</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAssign(false)}>Cancel</Button>
            <Button disabled={busy} onClick={assign}>Assign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* acknowledge dialog */}
      <Dialog open={showAck} onOpenChange={setShowAck}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Acknowledge your targets</DialogTitle>
            <DialogDescription>Confirm you have read and accepted the assigned targets and deadlines.</DialogDescription>
          </DialogHeader>
          <Textarea placeholder="Optional note (questions, clarifications requested…)" value={ackNote} onChange={(e) => setAckNote(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAck(false)}>Cancel</Button>
            <Button disabled={busy} onClick={acknowledge}>Acknowledge</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* self-assessment dialog */}
      <Dialog open={showSelf} onOpenChange={setShowSelf}>
        <DialogContent className="sm:max-w-[720px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Month-end self-assessment</DialogTitle>
            <DialogDescription>Completion status, achievement %, remarks and evidence for every target.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {(my?.targets ?? []).map((t: PerformanceTarget) => (
              <div key={t.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t.title} <span className="text-muted-foreground">({t.weight}%)</span></p>
                  <p className="text-xs text-muted-foreground">due {fmtDate(t.dueDate)}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Completion status</Label>
                    <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={selfForm[t.id]?.selfStatus ?? "COMPLETED"} onChange={(e) => setSelfForm({ ...selfForm, [t.id]: { ...selfForm[t.id], selfStatus: e.target.value } })}>
                      {["COMPLETED", "IN_PROGRESS", "NOT_STARTED", "BLOCKED"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Achievement %</Label>
                    <Input type="number" min={0} max={100} value={selfForm[t.id]?.selfAchievementPct ?? ""} onChange={(e) => setSelfForm({ ...selfForm, [t.id]: { ...selfForm[t.id], selfAchievementPct: e.target.value } })} />
                  </div>
                </div>
                <Textarea placeholder="Remarks — what was achieved, blockers, context" value={selfForm[t.id]?.selfRemarks ?? ""} onChange={(e) => setSelfForm({ ...selfForm, [t.id]: { ...selfForm[t.id], selfRemarks: e.target.value } })} />
                <Input placeholder="Supporting evidence link (optional — drive/report URL)" value={selfForm[t.id]?.selfEvidenceUrl ?? ""} onChange={(e) => setSelfForm({ ...selfForm, [t.id]: { ...selfForm[t.id], selfEvidenceUrl: e.target.value } })} />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSelf(false)}>Cancel</Button>
            <Button disabled={busy} onClick={submitSelf}>Submit self-assessment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* edit target dialog (updateTarget) */}
      <Dialog open={!!editTarget} onOpenChange={(v) => !v && setEditTarget(null)}>
        <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Edit target{editTarget?.employee ? ` — ${editTarget.employee.firstName} ${editTarget.employee.lastName}` : ""}
            </DialogTitle>
            <DialogDescription>Update the assignment while the target is still awaiting acknowledgement.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Title</Label>
              <Input value={targetForm.title} onChange={(e) => setTargetForm({ ...targetForm, title: e.target.value })} />
            </div>
            <Textarea placeholder="Deliverable — what exactly is to be produced" value={targetForm.deliverable} onChange={(e) => setTargetForm({ ...targetForm, deliverable: e.target.value })} />
            <Textarea placeholder="Expected outcome — measurable result" value={targetForm.expectedOutcome} onChange={(e) => setTargetForm({ ...targetForm, expectedOutcome: e.target.value })} />
            <div className="flex gap-2">
              <div className="flex-1 space-y-1">
                <Label>Weight %</Label>
                <Input type="number" min={1} max={100} value={targetForm.weight} onChange={(e) => setTargetForm({ ...targetForm, weight: e.target.value })} />
              </div>
              <div className="flex-1 space-y-1">
                <Label>Due date</Label>
                <Input type="date" value={targetForm.dueDate} onChange={(e) => setTargetForm({ ...targetForm, dueDate: e.target.value })} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button disabled={busy} onClick={saveTarget}>Save target</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* per-employee dates dialog */}
      <Dialog open={showDates} onOpenChange={setShowDates}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Individual dates — {dateEmp?.employee.firstName} {dateEmp?.employee.lastName}</DialogTitle>
            <DialogDescription>Leave a field empty to fall back to the cycle default for that operation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {[
              { key: "acknowledgementDeadline", label: "Acknowledgement deadline" },
              { key: "selfAssessmentDeadline", label: "Self-assessment deadline" },
              { key: "officerReviewDeadline", label: "Officer review deadline" },
            ].map((f) => (
              <div key={f.key} className="space-y-1">
                <Label>{f.label}</Label>
                <Input type="datetime-local" value={dateForm[f.key] ?? ""} onChange={(e) => setDateForm({ ...dateForm, [f.key]: e.target.value })} />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDates(false)}>Cancel</Button>
            <Button disabled={busy} onClick={saveEmployeeDates}>Save dates</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
