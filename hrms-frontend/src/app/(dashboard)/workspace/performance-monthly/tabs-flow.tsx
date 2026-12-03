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
import {
  PerformanceAnalytics, PerformanceApprovalStep, PerformanceCycle,
  PerformanceEmployeeCycle, PerformanceQuery, PerformanceTarget,
  performanceApi,
} from "@/lib/api/performance";
import { useToast } from "@/components/ToastProvider";
import {
  EC_STATUS_LABELS, EC_STATUS_STYLES, QUERY_STATUS_LABELS, QUERY_STATUS_STYLES,
  fmtDate, fmtDateTime, downloadTextFile, scoreColor,
} from "./shared";

const err = (e: any, fallback: string) => e?.response?.data?.message ?? e?.message ?? fallback;

// ---------------------------------------------------------------------------
// REVIEW — Reporting Officer verification & scoring
// ---------------------------------------------------------------------------

export function ReviewTab({ selected, isAdmin, isManagerOrAbove, user }: {
  selected: PerformanceCycle;
  isAdmin: boolean;
  isManagerOrAbove: boolean;
  user: any;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [scores, setScores] = useState<Record<string, { reviewScore: string; reviewComments: string; adjustmentNote: string }>>({});
  const [officerRemarks, setOfficerRemarks] = useState("");
  const [salaryInputs, setSalaryInputs] = useState({ incrementPct: "", bonusAmount: "", note: "" });

  const detailQ = useQuery({
    queryKey: ["performanceCycleDetail", selected.id],
    queryFn: () => performanceApi.cycle(selected.id),
  });
  const targetsQ = useQuery({
    queryKey: ["performanceTargets", selected.id, employeeId],
    queryFn: () => performanceApi.targets(selected.id, { employeeId }),
    enabled: !!employeeId,
  });

  const employees = (detailQ.data?.employees ?? []).filter((ec: PerformanceEmployeeCycle) =>
    ["SELF_ASSESSED", "UNDER_REVIEW"].includes(ec.status),
  );
  const chosen = employees.find((ec: PerformanceEmployeeCycle) => ec.employeeId === employeeId);
  const targets = targetsQ.data ?? [];
  const weightSum = useMemo(() => targets.reduce((s, t) => s + t.weight, 0), [targets]);

  const pick = (id: string) => {
    setEmployeeId(id);
    const ec = employees.find((e) => e.employeeId === id);
    setScores({});
    setOfficerRemarks(ec?.officerRemarks ?? "");
    const si = (ec?.salaryInputs ?? {}) as Record<string, unknown>;
    setSalaryInputs({
      incrementPct: si.incrementPct !== undefined && si.incrementPct !== null ? String(si.incrementPct) : "",
      bonusAmount: si.bonusAmount !== undefined && si.bonusAmount !== null ? String(si.bonusAmount) : "",
      note: typeof si.note === "string" ? si.note : "",
    });
  };

  const previewScore = useMemo(() => {
    let total = 0;
    let complete = true;
    for (const t of targets) {
      const v = scores[t.id]?.reviewScore;
      if (v === undefined || v === "") { complete = false; continue; }
      total += ((Number(v) || 0) * t.weight) / 100;
    }
    return complete ? Math.round(total * 100) / 100 : null;
  }, [scores, targets]);

  const submit = async () => {
    if (!employeeId) return;
    if (weightSum !== 100) {
      toast({ title: `Weights total ${weightSum}% — they must total exactly 100% before review`, variant: "destructive" });
      return;
    }
    const missing = targets.filter((t) => scores[t.id]?.reviewScore === undefined || scores[t.id]?.reviewScore === "");
    if (missing.length) {
      toast({ title: `Score every target (${missing.length} missing)`, variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await performanceApi.submitReview(selected.id, employeeId, {
        officerRemarks: officerRemarks || null,
        salaryInputs: salaryInputs.incrementPct || salaryInputs.bonusAmount || salaryInputs.note
          ? {
              incrementPct: salaryInputs.incrementPct === "" ? null : Number(salaryInputs.incrementPct),
              bonusAmount: salaryInputs.bonusAmount === "" ? null : Number(salaryInputs.bonusAmount),
              note: salaryInputs.note || null,
            }
          : undefined,
        targets: targets.map((t) => ({
          targetId: t.id,
          reviewScore: Number(scores[t.id].reviewScore),
          reviewComments: scores[t.id].reviewComments || null,
          adjustmentNote: scores[t.id].adjustmentNote || null,
        })),
      });
      toast({ title: `Review submitted — final score ${previewScore ?? "-"}/100. The approval chain has been notified.` });
      qc.invalidateQueries({ queryKey: ["performanceCycleDetail", selected.id] });
      qc.invalidateQueries({ queryKey: ["performanceTargets", selected.id] });
    } catch (e) {
      toast({ title: "Could not submit review", description: err(e, "Review failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Reporting Officer review</CardTitle>
          <p className="text-sm text-muted-foreground">
            Verify each self-assessment, set the final score per target (0-100), justify adjustments, and add salary inputs for Accounts.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label>Employee awaiting review</Label>
            <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={employeeId} onChange={(e) => pick(e.target.value)}>
              <option value="">Select employee…</option>
              {employees.map((ec) => (
                <option key={ec.id} value={ec.employeeId}>
                  {ec.employee.firstName} {ec.employee.lastName} ({ec.employee.employeeCode}) — {EC_STATUS_LABELS[ec.status] ?? ec.status}
                </option>
              ))}
            </select>
            {employees.length === 0 && <p className="text-sm text-muted-foreground">No employee is waiting for review right now.</p>}
          </div>

          {employeeId && targets.length > 0 && (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <Table className="min-w-[880px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Target (weight)</TableHead>
                      <TableHead>Self-assessment</TableHead>
                      <TableHead>Final score 0-100</TableHead>
                      <TableHead>Feedback</TableHead>
                      <TableHead>Adjustment justification</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {targets.map((t: PerformanceTarget) => {
                      const differs = t.selfAchievementPct !== null && t.selfAchievementPct !== undefined
                        && scores[t.id]?.reviewScore !== "" && scores[t.id]?.reviewScore !== undefined
                        && Math.abs(Number(scores[t.id]?.reviewScore) - Number(t.selfAchievementPct)) > 0.5;
                      return (
                        <TableRow key={t.id}>
                          <TableCell>
                            <p className="font-medium">{t.title}</p>
                            <p className="text-xs text-muted-foreground">{t.weight}% · due {fmtDate(t.dueDate)}</p>
                          </TableCell>
                          <TableCell className="text-sm">
                            {t.selfStatus ?? "—"}{t.selfAchievementPct !== null && t.selfAchievementPct !== undefined ? ` · ${t.selfAchievementPct}%` : ""}
                            {t.selfRemarks && <p className="text-xs text-muted-foreground max-w-[220px]">{t.selfRemarks}</p>}
                            {t.selfEvidenceUrl && <a className="text-xs underline" href={t.selfEvidenceUrl} target="_blank" rel="noreferrer">evidence</a>}
                          </TableCell>
                          <TableCell>
                            <Input type="number" min={0} max={100} className="w-24" value={scores[t.id]?.reviewScore ?? ""} onChange={(e) => setScores({ ...scores, [t.id]: { ...scores[t.id], reviewScore: e.target.value } })} />
                          </TableCell>
                          <TableCell>
                            <Textarea className="min-w-[160px]" value={scores[t.id]?.reviewComments ?? ""} onChange={(e) => setScores({ ...scores, [t.id]: { ...scores[t.id], reviewComments: e.target.value } })} />
                          </TableCell>
                          <TableCell>
                            <Textarea className="min-w-[160px]" placeholder={differs ? "Required — self % differs from score" : ""} value={scores[t.id]?.adjustmentNote ?? ""} onChange={(e) => setScores({ ...scores, [t.id]: { ...scores[t.id], adjustmentNote: e.target.value } })} />
                            {differs && <p className="text-xs text-red-600 mt-1">Justification required</p>}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <p className="text-sm">Weights: <span className={weightSum === 100 ? "text-emerald-600" : "text-red-600"}>{weightSum}%</span></p>
                <p className="text-sm">Projected final score: <span className="font-semibold">{previewScore ?? "—"}{previewScore !== null ? `/100` : ""}</span></p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label>Overall feedback to the employee</Label>
                  <Textarea value={officerRemarks} onChange={(e) => setOfficerRemarks(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Performance-linked salary inputs (for Accounts)</Label>
                  <div className="flex gap-2">
                    <Input type="number" placeholder="Increment %" value={salaryInputs.incrementPct} onChange={(e) => setSalaryInputs({ ...salaryInputs, incrementPct: e.target.value })} />
                    <Input type="number" placeholder="Bonus ₹" value={salaryInputs.bonusAmount} onChange={(e) => setSalaryInputs({ ...salaryInputs, bonusAmount: e.target.value })} />
                  </div>
                  <Input placeholder="Note for payroll (optional)" value={salaryInputs.note} onChange={(e) => setSalaryInputs({ ...salaryInputs, note: e.target.value })} />
                </div>
              </div>

              <Button disabled={busy} onClick={submit}>Submit review &amp; start approval chain</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// APPROVALS — my pending chain steps
// ---------------------------------------------------------------------------

export function ApprovalsTab({ selected, isAdmin }: {
  selected: PerformanceCycle;
  isAdmin: boolean;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<PerformanceApprovalStep | null>(null);
  const [comments, setComments] = useState("");

  const approvalsQ = useQuery({ queryKey: ["performanceMyApprovals"], queryFn: performanceApi.myApprovals });
  const rows = (approvalsQ.data ?? []).filter((s) => s.employeeCycle?.cycleId === selected.id);

  const act = async (action: "APPROVED" | "REJECTED") => {
    if (!step) return;
    setBusy(true);
    try {
      await performanceApi.actApproval(step.id, action, comments || undefined);
      toast({ title: action === "APPROVED" ? "Approved" : "Returned for re-review" });
      setStep(null);
      setComments("");
      qc.invalidateQueries({ queryKey: ["performanceMyApprovals"] });
      qc.invalidateQueries({ queryKey: ["performanceCycleDetail", selected.id] });
    } catch (e) {
      toast({ title: "Action failed", description: err(e, "Approval failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Approvals awaiting my sign-off</CardTitle>
        <p className="text-sm text-muted-foreground">The chain is sequential — each authority approves in order until the final authority (GM / MD).</p>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>My role in chain</TableHead>
                <TableHead>Targets (self → score)</TableHead>
                <TableHead>Final score</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => {
                const ec = s.employeeCycle as any;
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      {ec?.employee?.firstName} {ec?.employee?.lastName}
                      <p className="text-xs text-muted-foreground">{ec?.employee?.department?.name} · {ec?.cycle?.name}</p>
                    </TableCell>
                    <TableCell>Level {s.level} · {s.label}{s.isFinal ? " (final authority)" : ""}</TableCell>
                    <TableCell className="text-xs">
                      {(ec?.targets ?? []).slice(0, 4).map((t: any) => (
                        <p key={t.title}>{t.title}: {t.selfAchievementPct ?? "—"}% → {t.reviewScore ?? "—"}</p>
                      ))}
                    </TableCell>
                    <TableCell><span className={`font-semibold ${scoreColor(ec?.finalScore)}`}>{ec?.finalScore ?? "—"}{ec?.finalRating ? ` (${ec.finalRating})` : ""}</span></TableCell>
                    <TableCell>
                      <Button size="sm" onClick={() => { setStep(s); setComments(""); }}>Review</Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-sm text-muted-foreground">Nothing awaiting your approval in this cycle.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{step?.label} — sign-off</DialogTitle>
            <DialogDescription>Approve to pass the assessment to the next authority, or reject to send it back to the Reporting Officer.</DialogDescription>
          </DialogHeader>
          <Textarea placeholder="Comments (required when rejecting)" value={comments} onChange={(e) => setComments(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setStep(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => act("REJECTED")}>Reject</Button>
            <Button disabled={busy} onClick={() => act("APPROVED")}>Approve</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// QUERIES — dispute resolution
// ---------------------------------------------------------------------------

export function QueriesTab({ selected, isAdmin, isManagerOrAbove, user }: {
  selected: PerformanceCycle;
  isAdmin: boolean;
  isManagerOrAbove: boolean;
  user: any;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [showRaise, setShowRaise] = useState(false);
  const [qText, setQText] = useState("");
  const [qTarget, setQTarget] = useState("");
  const [respondFor, setRespondFor] = useState<PerformanceQuery | null>(null);
  const [response, setResponse] = useState("");
  const [escalateId, setEscalateId] = useState("");

  const queriesQ = useQuery({ queryKey: ["performanceQueries", selected.id], queryFn: () => performanceApi.queries(selected.id) });
  const myQ = useQuery({ queryKey: ["performanceMy", selected.id], queryFn: () => performanceApi.my(selected.id) });
  const detailQ = useQuery({ queryKey: ["performanceCycleDetail", selected.id], queryFn: () => performanceApi.cycle(selected.id) });

  const now = new Date();
  const queryOpen = now >= new Date(selected.queryWindowStart) && now <= new Date(selected.queryWindowEnd);
  const myTargets = myQ.data?.record?.targets ?? [];
  const canRespond = (q: PerformanceQuery) => isAdmin || isManagerOrAbove;

  const raise = async () => {
    if (!qText.trim()) {
      toast({ title: "Describe the discrepancy", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await performanceApi.raiseQuery(selected.id, { text: qText, targetId: qTarget || null });
      toast({ title: "Query raised — routed to your Reporting Officer" });
      setShowRaise(false);
      setQText("");
      setQTarget("");
      qc.invalidateQueries({ queryKey: ["performanceQueries", selected.id] });
    } catch (e) {
      toast({ title: "Could not raise query", description: err(e, "Query failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const respond = async () => {
    if (!respondFor) return;
    if (!response.trim() && !escalateId) {
      toast({ title: "Write a response or escalate", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await performanceApi.respondQuery(respondFor.id, { response: response || undefined, escalateToId: escalateId || null });
      toast({ title: escalateId ? "Query escalated" : "Query resolved" });
      setRespondFor(null);
      setResponse("");
      setEscalateId("");
      qc.invalidateQueries({ queryKey: ["performanceQueries", selected.id] });
    } catch (e) {
      toast({ title: "Could not respond", description: err(e, "Response failed"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const rows = queriesQ.data ?? [];

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Employee queries &amp; dispute resolution</CardTitle>
        <Button size="sm" disabled={!queryOpen} onClick={() => setShowRaise(true)} title={queryOpen ? "" : `Query window ${fmtDate(selected.queryWindowStart)} – ${fmtDate(selected.queryWindowEnd)}`}>
          + Raise query
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {!queryOpen && <p className="text-sm text-muted-foreground">Query window: {fmtDate(selected.queryWindowStart)} – {fmtDate(selected.queryWindowEnd)}</p>}
        <div className="overflow-x-auto">
          <Table className="min-w-[780px]">
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Query</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Response / Escalation</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((q) => (
                <TableRow key={q.id}>
                  <TableCell>{q.raisedBy?.firstName} {q.raisedBy?.lastName}</TableCell>
                  <TableCell className="max-w-[260px] text-sm">{q.text}</TableCell>
                  <TableCell className="text-xs">{q.target?.title ?? "—"}</TableCell>
                  <TableCell><Badge className={QUERY_STATUS_STYLES[q.status]} variant="outline">{QUERY_STATUS_LABELS[q.status] ?? q.status}</Badge></TableCell>
                  <TableCell className="text-xs max-w-[240px]">
                    {q.response && <p>“{q.response}” — {q.respondedBy?.firstName} {q.respondedBy?.lastName}</p>}
                    {q.escalatedTo && <p className="text-red-600">Escalated to {q.escalatedTo.firstName} {q.escalatedTo.lastName}</p>}
                    {!q.response && !q.escalatedTo && "—"}
                  </TableCell>
                  <TableCell>
                    {q.status === "OPEN" && canRespond(q) && (
                      <Button size="sm" variant="outline" onClick={() => { setRespondFor(q); setResponse(""); setEscalateId(""); }}>Respond</Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground">No queries in this cycle.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      {/* raise query */}
      <Dialog open={showRaise} onOpenChange={setShowRaise}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Raise a query / report a discrepancy</DialogTitle>
            <DialogDescription>Your query goes to your Reporting Officer for clarification and resolution.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Related target (optional)</Label>
              <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={qTarget} onChange={(e) => setQTarget(e.target.value)}>
                <option value="">General</option>
                {myTargets.map((t: PerformanceTarget) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </div>
            <Textarea placeholder="Describe the discrepancy or your question…" value={qText} onChange={(e) => setQText(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRaise(false)}>Cancel</Button>
            <Button disabled={busy} onClick={raise}>Raise query</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* respond dialog */}
      <Dialog open={!!respondFor} onOpenChange={(v) => !v && setRespondFor(null)}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Respond to query</DialogTitle>
            <DialogDescription>Clarify and resolve, or escalate to the next authority in the chain.</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">“{respondFor?.text}”</p>
          <Textarea placeholder="Your clarification / resolution…" value={response} onChange={(e) => setResponse(e.target.value)} />
          <div className="space-y-1">
            <Label>Escalate to (optional — unresolved disputes)</Label>
            <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={escalateId} onChange={(e) => setEscalateId(e.target.value)}>
              <option value="">Do not escalate</option>
              {(detailQ.data?.employees ?? []).map((ec: PerformanceEmployeeCycle) => (
                <option key={ec.id} value={ec.employeeId}>{ec.employee.firstName} {ec.employee.lastName}</option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRespondFor(null)}>Cancel</Button>
            <Button disabled={busy} onClick={respond}>Send</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// REPORTS & ANALYTICS
// ---------------------------------------------------------------------------

const REPORT_ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];

export function ReportsTab({ selected, isAdmin, user }: {
  selected: PerformanceCycle;
  isAdmin: boolean;
  user: any;
}) {
  const { toast } = useToast();
  const [reportEmp, setReportEmp] = useState("");
  const [reportData, setReportData] = useState<any>(null);

  const detailQ = useQuery({ queryKey: ["performanceCycleDetail", selected.id], queryFn: () => performanceApi.cycle(selected.id) });
  const analyticsQ = useQuery({ queryKey: ["performanceAnalytics", selected.id], queryFn: () => performanceApi.analytics(selected.id) });
  const analytics = analyticsQ.data as PerformanceAnalytics | undefined;

  const canSeeAccounts = isAdmin || REPORT_ADMIN_ROLES.includes(user?.role);
  const accountsReady = selected.status === "CLOSED" && (selected.forwardedToAccountsAt || isAdmin);

  const downloadCsv = async () => {
    try {
      const res = await performanceApi.accountsReport(selected.id, "csv");
      await downloadTextFile(res.content, res.filename || "accounts-report.csv");
    } catch (e) {
      toast({ title: "Could not generate report", description: err(e, "Report failed"), variant: "destructive" });
    }
  };

  const loadEmployeeReport = async (employeeId: string) => {
    setReportEmp(employeeId);
    setReportData(null);
    if (!employeeId) return;
    try {
      const data = await performanceApi.employeeReport(selected.id, employeeId);
      setReportData(data);
    } catch (e) {
      toast({ title: "Could not load report", description: err(e, "Report failed"), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Accounts Report — final scores &amp; salary inputs</CardTitle>
          {canSeeAccounts && (
            <Button size="sm" variant="outline" disabled={!accountsReady} onClick={downloadCsv} title={accountsReady ? "" : "Available after the cycle is locked and forwarded"}>
              Download CSV
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!canSeeAccounts && <p className="text-sm text-muted-foreground">The Accounts report is restricted to HR/Admin/Accounts.</p>}
          {canSeeAccounts && !accountsReady && <p className="text-sm text-muted-foreground">Available once the cycle is locked and forwarded to Accounts.</p>}
          {canSeeAccounts && accountsReady && (
            <p className="text-sm text-muted-foreground">
              Contains final performance scores and performance-linked salary inputs for every approved employee in {selected.name}.
              {selected.forwardedToAccountsAt ? ` Forwarded ${fmtDateTime(selected.forwardedToAccountsAt)}.` : ""}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Employee Report — individual performance summary</CardTitle>
          <select className="h-9 rounded-md border bg-background px-3 text-sm" value={reportEmp} onChange={(e) => loadEmployeeReport(e.target.value)}>
            <option value="">Select employee…</option>
            {(detailQ.data?.employees ?? []).map((ec: PerformanceEmployeeCycle) => (
              <option key={ec.id} value={ec.employeeId}>{ec.employee.firstName} {ec.employee.lastName}</option>
            ))}
          </select>
        </CardHeader>
        <CardContent>
          {reportData ? (
            <div className="space-y-4" id="employee-report">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <p className="font-semibold">{reportData.employee.firstName} {reportData.employee.lastName} ({reportData.employee.employeeCode})</p>
                  <p className="text-xs text-muted-foreground">{reportData.employee.designation?.name} · {reportData.employee.department?.name} · {reportData.employee.branch?.name}</p>
                </div>
                <Badge className={EC_STATUS_STYLES[reportData.record.status]} variant="outline">{EC_STATUS_LABELS[reportData.record.status] ?? reportData.record.status}</Badge>
                {reportData.record.finalScore !== null && (
                  <p className={`text-lg font-bold ${scoreColor(reportData.record.finalScore)}`}>{reportData.record.finalScore}/100 · {reportData.record.finalRating}</p>
                )}
                <Button size="sm" variant="outline" className="ml-auto" onClick={() => window.print()}>Print</Button>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Target</TableHead>
                    <TableHead>Weight</TableHead>
                    <TableHead>Self %</TableHead>
                    <TableHead>Final score</TableHead>
                    <TableHead>Officer feedback</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reportData.targets.map((t: PerformanceTarget) => (
                    <TableRow key={t.id}>
                      <TableCell>{t.title}</TableCell>
                      <TableCell>{t.weight}%</TableCell>
                      <TableCell>{t.selfAchievementPct ?? "—"}</TableCell>
                      <TableCell className={scoreColor(t.reviewScore)}>{t.reviewScore ?? "—"}</TableCell>
                      <TableCell className="text-xs max-w-[260px]">{t.reviewComments ?? "—"}{t.adjustmentNote ? <p className="text-muted-foreground">Justification: {t.adjustmentNote}</p> : null}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {reportData.record.officerRemarks && <p className="text-sm">Feedback: {reportData.record.officerRemarks}</p>}
              <div>
                <p className="text-sm font-medium mb-2">Approval chain</p>
                <div className="flex flex-wrap gap-2">
                  {reportData.approvals.map((s: any) => (
                    <span key={s.id} className={`rounded-full border px-3 py-1 text-xs ${s.status === "APPROVED" ? "bg-emerald-500/15 text-emerald-600" : s.status === "REJECTED" ? "bg-red-500/15 text-red-600" : "bg-muted text-muted-foreground"}`}>
                      {s.level}. {s.label} — {s.approver?.firstName} {s.approver?.lastName} · {s.status}
                    </span>
                  ))}
                </div>
              </div>
              {reportData.queries?.length > 0 && (
                <div>
                  <p className="text-sm font-medium mb-2">Queries raised</p>
                  {reportData.queries.map((q: any) => (
                    <p key={q.id} className="text-xs text-muted-foreground">“{q.text}” — {q.status}{q.response ? ` · “${q.response}”` : ""}</p>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">Dates: assignment {fmtDate(reportData.cycle.dates.assignment.start)} → closure {fmtDate(reportData.cycle.dates.closure)}</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select an employee to render their monthly performance summary (targets, self vs final scores, approvals, queries).</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Department-wise analytics</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {analytics && (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                {[
                  { label: "Employees", value: analytics.totals.employees },
                  { label: "Assessed", value: analytics.totals.assessed },
                  { label: "Approved", value: analytics.totals.approved },
                  { label: "Awaiting approval", value: analytics.totals.awaitingApproval },
                  { label: "Avg score", value: analytics.totals.avgScore ?? "—" },
                ].map((c) => (
                  <div key={c.label} className="rounded-lg border p-3 text-center">
                    <p className="text-xl font-semibold">{c.value}</p>
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                  </div>
                ))}
              </div>
              {[
                { title: "By department", rows: analytics.byDepartment },
                { title: "By branch", rows: analytics.byBranch },
              ].map((sec) => (
                <div key={sec.title}>
                  <p className="text-sm font-medium mb-2">{sec.title}</p>
                  <div className="overflow-x-auto">
                    <Table className="min-w-[640px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Employees</TableHead>
                          <TableHead>Assessed</TableHead>
                          <TableHead>Approved</TableHead>
                          <TableHead>Pending</TableHead>
                          <TableHead>Avg score</TableHead>
                          <TableHead>Avg self-achievement</TableHead>
                          <TableHead>On-time self-assessment</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sec.rows.map((g) => (
                          <TableRow key={g.name}>
                            <TableCell className="font-medium">{g.name}</TableCell>
                            <TableCell>{g.employees}</TableCell>
                            <TableCell>{g.assessed}</TableCell>
                            <TableCell>{g.approved}</TableCell>
                            <TableCell>{g.pending}</TableCell>
                            <TableCell className={scoreColor(g.avgScore)}>{g.avgScore ?? "—"}</TableCell>
                            <TableCell>{g.avgSelfAchievement !== null ? `${g.avgSelfAchievement}%` : "—"}</TableCell>
                            <TableCell>{g.onTimeRate !== null ? `${g.onTimeRate}%` : "—"}</TableCell>
                          </TableRow>
                        ))}
                        {sec.rows.length === 0 && (
                          <TableRow><TableCell colSpan={8} className="text-center text-sm text-muted-foreground">No data yet.</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ))}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
