"use client";

import Link from "next/link";

import ModuleGate from "@/components/ModuleGate";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api, { leavesApi } from "@/lib/api";
import {
  Loader2,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  X,
  XCircle,
  Clock,
  AlertCircle,
  BarChart3,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  btn,
  PageHeader,
  StatCard,
  StatusChip,
  SectionCard,
  DataTableShell,
  th,
  td,
  statsGrid,
  twoCol,
} from "@/components/ui/kit";
import { BarChart, HBars } from "@/components/ui/charts";
import { useViewMode } from "@/context/ViewModeContext";
import { useBulkSelection, SelectAllCheckbox, BulkActionBar } from "@/components/ui/bulk-select";
import { useToast } from "@/components/ToastProvider";

const prettyLeaveType = (t?: string) =>
  (t || "—").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function AdminLeaveApprovalPageInner() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();

  // Fetch current user details from global workspace ViewModeContext
  const { user, activeRole, isLoading: isLoadingUser } = useViewMode();

  // Rejection Dialog State
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  // v3.51.0 — Revert APPROVED leave dialog state (back to PENDING or REJECTED)
  const [revertModalOpen, setRevertModalOpen] = useState(false);
  const [revertTargetId, setRevertTargetId] = useState<string | null>(null);
  const [revertTargetStatus, setRevertTargetStatus] = useState<"PENDING" | "REJECTED">("PENDING");
  const [revertReason, setRevertReason] = useState("");

  // Redirect users in Employee mode back to the standard leaves page
  useEffect(() => {
    if (!isLoadingUser && activeRole === "EMPLOYEE") {
      router.push("/workspace/leave");
    }
  }, [activeRole, isLoadingUser, router]);

  // Fetch leave requests for approvals
  const { data: leaves, isLoading: isLoadingLeaves, error } = useQuery({
    queryKey: ["adminCompanyLeaves", activeRole],
    queryFn: async () => {
      const endpoint = activeRole === 'MANAGER' ? 'approvals' : 'company';
      const res = await api.get(`/leaves/${endpoint}`);
      return res.data;
    },
    enabled: !!activeRole,
  });

  // Mutation to update leave status (APPROVE / REJECT)
  const statusMutation = useMutation({
    onError: (err: any) => {
      toast(err?.response?.data?.message || 'Leave action failed — the request is still pending.', 'error');
    },
    mutationFn: ({
      id,
      status,
      rejectionReason,
    }: {
      id: string;
      status: string;
      rejectionReason?: string;
    }) => leavesApi.updateStatus(id, { status, rejectionReason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminCompanyLeaves"] });
      setRejectModalOpen(false);
      setRejectTargetId(null);
      setRejectionReason("");
    },
  });

  const handleOpenReject = (id: string) => {
    setRejectTargetId(id);
    setRejectionReason("");
    setRejectModalOpen(true);
  };

  // v3.51.0 — revert mutation (POST /leaves/:id/revert, management-only)
  const revertMutation = useMutation({
    mutationFn: ({ id, targetStatus, reason }: { id: string; targetStatus: "PENDING" | "REJECTED"; reason: string }) =>
      leavesApi.revertLeave(id, { targetStatus, reason }),
    onSuccess: (_res, vars) => {
      toast(
        vars.targetStatus === "PENDING"
          ? "Leave reverted to pending — it now needs approval again."
          : "Leave reverted and marked as rejected.",
        "success"
      );
      queryClient.invalidateQueries({ queryKey: ["adminCompanyLeaves"] });
      setRevertModalOpen(false);
      setRevertTargetId(null);
      setRevertReason("");
    },
    onError: (err: any) => {
      toast(err?.response?.data?.message || "Revert failed — the leave is still approved.", "error");
    },
  });

  const handleOpenRevert = (id: string, target: "PENDING" | "REJECTED") => {
    setRevertTargetId(id);
    setRevertTargetStatus(target);
    setRevertReason("");
    setRevertModalOpen(true);
  };

  const handleConfirmRevert = () => {
    if (!revertReason.trim()) {
      alert("A revert reason is required — it is recorded on the audit trail and shared with the employee.");
      return;
    }
    if (revertTargetId) {
      revertMutation.mutate({ id: revertTargetId, targetStatus: revertTargetStatus, reason: revertReason.trim() });
    }
  };

  const handleConfirmReject = () => {
    if (!rejectionReason.trim()) {
      // CLAUSE: rejections must carry a reason (also enforced server-side)
      alert("A rejection reason is required — tell the employee why.");
      return;
    }
    if (rejectTargetId) {
      statusMutation.mutate({
        id: rejectTargetId,
        status: "REJECTED",
        rejectionReason: rejectionReason.trim(),
      });
    }
  };

  const isLoading = isLoadingUser || isLoadingLeaves;

  // ----- Derived stats & charts (computed from the loaded leave list) -----
  const leaveList: Array<any> = useMemo(
    () => (Array.isArray(leaves) ? leaves : []),
    [leaves]
  );

  // ── Bulk selection (mark-all + bulk approve/reject) ────────────────────────
  // Selectable ids = the VISIBLE requests that actually show Approve/Reject
  // buttons: PENDING rows that are not the viewer's own (self-approval is
  // escalated to a higher authority, same condition as the row actions).
  const actionablePendingIds = useMemo(
    () =>
      leaveList
        .filter(
          (r: any) =>
            r.status === "PENDING" && (r as any).employeeId !== (user as any)?.id
        )
        .map((r: any) => r.id),
    [leaveList, user]
  );
  const bulk = useBulkSelection(actionablePendingIds);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Loops the SAME single-request endpoint the row buttons call
  // (leavesApi.updateStatus → PATCH /leaves/:id/status), sequentially with
  // per-row error capture, then invalidates the same query key.
  const runBulkStatus = async (
    status: "APPROVED" | "REJECTED",
    rejectionReason?: string
  ) => {
    const ids = Array.from(bulk.selected);
    if (ids.length === 0) return;
    setBulkBusy(true);
    let failed = 0;
    try {
      for (const id of ids) {
        try {
          await leavesApi.updateStatus(id, { status, rejectionReason });
        } catch {
          failed += 1;
        }
      }
    } finally {
      queryClient.invalidateQueries({ queryKey: ["adminCompanyLeaves"] });
      bulk.clear();
      setBulkBusy(false);
    }
    const verb = status === "APPROVED" ? "Approved" : "Rejected";
    alert(
      `${verb} ${ids.length - failed} request(s)${failed > 0 ? ` (${failed} failed)` : ""}`
    );
  };

  // Rejections must carry a reason (enforced server-side) — prompt once and
  // apply it to every selected request, mirroring the per-row reject modal.
  const handleBulkReject = () => {
    const reason = window.prompt(
      `Rejection reason (applied to all ${bulk.count} selected request(s)):`
    );
    if (!reason || !reason.trim()) {
      alert("A rejection reason is required — tell the employee why.");
      return;
    }
    runBulkStatus("REJECTED", reason.trim());
  };


  const now = new Date();
  const pendingCount = leaveList.filter((r) => r.status === "PENDING").length;
  const approvedThisMonth = leaveList.filter((r) => {
    if (r.status !== "APPROVED") return false;
    const d = new Date(r.startDate);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const rejectedCount = leaveList.filter((r) => r.status === "REJECTED").length;

  // HBars data — leave requests grouped by type
  const leaveTypeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of leaveList) {
      const label = prettyLeaveType(r.type);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 7);
  }, [leaveList]);

  // BarChart data — requests started per month over the last 6 months
  const monthlyCounts = useMemo(() => {
    const buckets: Array<{ label: string; value: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const label = d.toLocaleDateString("en-IN", { month: "short" });
      const value = leaveList.filter((r) => {
        const rd = new Date(r.startDate);
        return rd.getMonth() === d.getMonth() && rd.getFullYear() === d.getFullYear();
      }).length;
      buckets.push({ label, value });
    }
    return buckets;
  }, [leaveList]);

  const getStatusChip = (status: string) => {
    switch (status) {
      case "APPROVED":
        return <StatusChip tone="success">Approved</StatusChip>;
      case "REJECTED":
        return <StatusChip tone="danger">Rejected</StatusChip>;
      case "WITHDRAWN":
        return <StatusChip tone="neutral">Withdrawn</StatusChip>;
      case "PENDING":
        return <StatusChip tone="warning">Pending</StatusChip>;
      default:
        return <StatusChip tone="info">{status}</StatusChip>;
    }
  };

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
      <PageHeader
        icon={CalendarCheck}
        title="Leave Approvals"
        description="Review and manage pending time-off requests from your team members."
        badge={
          pendingCount > 0 ? (
            <StatusChip tone="warning">{pendingCount} pending</StatusChip>
          ) : undefined
        }
      />

      {/* STAT CARDS */}
      <div className={statsGrid}>
        <StatCard label="Pending Requests" value={pendingCount} icon={Clock} tone="amber" hint="Awaiting your decision" />
        <StatCard
          label="Approved This Month"
          value={approvedThisMonth}
          icon={CheckCircle2}
          tone="emerald"
          hint={now.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
        />
        <StatCard label="Total Requests" value={leaveList.length} icon={CalendarDays} tone="indigo" />
        <StatCard label="Rejected" value={rejectedCount} icon={XCircle} tone="rose" />
      </div>

      {/* CHART ROW — computed from the loaded leave list */}
      {!isLoading && leaveList.length > 0 && (
        <div className={twoCol}>
          <SectionCard
            title="Leave Types by Request Count"
            subtitle="Which time-off types your team uses most"
            icon={BarChart3}
          >
            <HBars data={leaveTypeCounts} />
          </SectionCard>
          <SectionCard
            title="Requests per Month"
            subtitle="Leave requests started — last 6 months"
            icon={CalendarDays}
          >
            <BarChart data={monthlyCounts} height={150} />
          </SectionCard>
        </div>
      )}

      <SectionCard
        title="Company Leave Requests"
        subtitle="Approve or reject employee leave applications."
        icon={CalendarCheck}
        bodyClassName="p-0"
      >
        {isLoading ? (
          <div className="flex justify-center items-center h-48 text-indigo-500">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : error ? (
          <div className="p-6 text-center text-rose-600">Failed to load leave requests. (Ensure you are logged in as Admin/HR).</div>
        ) : leaveList.length === 0 ? (
          <div className="p-12 text-center text-slate-500">No leave requests found from your employees yet.</div>
        ) : (
          <DataTableShell className="rounded-t-none border-0 shadow-none border-t border-slate-100">
            <thead>
              <tr>
                <th className={`${th} w-10`}>
                  <SelectAllCheckbox
                    checked={bulk.isAllSelected}
                    indeterminate={bulk.count > 0 && !bulk.isAllSelected}
                    onChange={bulk.toggleAll}
                    label="Select all pending requests"
                  />
                </th>
                <th className={th}>Employee</th>
                <th className={th}>Branch</th>
                <th className={th}>Type</th>
                <th className={th}>Dates</th>
                <th className={th}>Days</th>
                <th className={th}>Reason</th>
                <th className={th}>Status</th>
                <th className={`${th} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {leaveList.map((req: any) => (
                <tr key={req.id} className="transition-colors hover:bg-slate-50/70">
                  <td className={td}>
                    {req.status === "PENDING" &&
                      (req as any).employeeId !== (user as any)?.id && (
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-indigo-600 cursor-pointer"
                          checked={bulk.isSelected(req.id)}
                          onChange={() => bulk.toggle(req.id)}
                          aria-label={`Select leave request from ${req.employee?.firstName} ${req.employee?.lastName}`}
                        />
                      )}
                  </td>
                  <td className={td}>
                    <Link
                      href={`/workspace/employees/${req.employeeId || req.employee?.id}`}
                      className="font-medium text-foreground hover:text-primary hover:underline transition-colors"
                      title="Open employee profile"
                    >
                      {req.employee?.firstName} {req.employee?.lastName}
                    </Link>
                    <span className="block text-xs text-muted-foreground font-normal">
                      {req.employee?.employeeCode ? `${req.employee.employeeCode} · ` : ""}
                      {req.employee?.email}
                    </span>
                  </td>
                  <td className={td}>
                    <Badge variant="outline" className="text-[10px] font-medium bg-muted/40">
                      {req.employee?.department?.branch?.name || "—"}
                    </Badge>
                  </td>
                  <td className={td}>
                    <Badge variant="outline" className="font-semibold">{prettyLeaveType(req.type)}</Badge>
                  </td>
                  <td className={`${td} text-slate-600 text-xs whitespace-nowrap`}>
                    {new Date(req.startDate).toLocaleDateString("en-IN")} → {new Date(req.endDate).toLocaleDateString("en-IN")}
                  </td>
                  <td className={`${td} font-semibold text-slate-900 text-xs tabular-nums`}>
                    {req.totalDays} {req.totalDays === 1 ? "day" : "days"}
                  </td>
                  <td className={`${td} text-slate-600 italic max-w-xs truncate`}>{req.reason}</td>
                  <td className={td}>
                    {getStatusChip(req.status)}
                    {req.rejectionReason && (
                      <span className="block text-[11px] text-rose-600 not-italic mt-0.5 truncate max-w-[140px]" title={req.rejectionReason}>
                        Reason: {req.rejectionReason}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right`}>
                    <div className="inline-flex items-center gap-2">
                      {req.status === 'PENDING' && (
                        <>
                          {(req as any).employeeId === (user as any)?.id ? (
                            <span className="text-[11px] text-amber-600" title="Self-approval is not allowed: your own request goes to your higher authority (reporting manager / HR) for approval or rejection with a reason.">
                              Escalated to your higher authority
                            </span>
                          ) : (
                            <>
                              <button
                                className={btn.success}
                                onClick={() => statusMutation.mutate({ id: req.id, status: 'APPROVED' })}
                                disabled={statusMutation.isPending}
                              >
                                <Check className="h-4 w-4" /> Approve
                              </button>
                              <button
                                className={btn.danger}
                                onClick={() => handleOpenReject(req.id)}
                                disabled={statusMutation.isPending}
                              >
                                <X className="h-4 w-4" /> Reject
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {req.status === 'APPROVED' && (
                        <button
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                          title="Revert this approved leave back to Pending or Rejected (management only). Balance days are returned and the action is audited."
                          onClick={() => handleOpenRevert(req.id, 'PENDING')}
                          disabled={revertMutation.isPending}
                        >
                          <Undo2 className="h-3.5 w-3.5" /> Revert
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTableShell>
        )}
      </SectionCard>

      {/* Bulk actions — approve/reject every selected pending request */}
      <BulkActionBar count={bulk.count} onClear={bulk.clear}>
        <button
          className={btn.success}
          onClick={() => runBulkStatus("APPROVED")}
          disabled={bulkBusy}
        >
          <Check className="h-4 w-4" /> Approve selected
        </button>
        <button className={btn.danger} onClick={handleBulkReject} disabled={bulkBusy}>
          <X className="h-4 w-4" /> Reject selected
        </button>
      </BulkActionBar>

      {/* v3.51.0 — REVERT APPROVED LEAVE MODAL */}
      <Dialog open={revertModalOpen} onOpenChange={setRevertModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Undo2 className="w-5 h-5 text-amber-500" />
              Revert Approved Leave
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              The approved days are returned to the employee's balance inside a single transaction, an audit entry is written and the employee is notified. Blocked automatically if that month's payroll is already approved/paid.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <label className="block text-xs font-semibold text-slate-700">Revert to</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRevertTargetStatus("PENDING")}
                className={`rounded-lg border p-3 text-left transition-colors ${revertTargetStatus === "PENDING" ? "border-indigo-500 bg-indigo-50 ring-1 ring-indigo-300" : "border-slate-200 bg-white hover:bg-slate-50"}`}
              >
                <span className="block text-sm font-semibold text-slate-900">Back to Pending</span>
                <span className="block text-[11px] text-slate-500 mt-0.5">Needs approval again (corrections to dates/details first)</span>
              </button>
              <button
                type="button"
                onClick={() => setRevertTargetStatus("REJECTED")}
                className={`rounded-lg border p-3 text-left transition-colors ${revertTargetStatus === "REJECTED" ? "border-rose-500 bg-rose-50 ring-1 ring-rose-300" : "border-slate-200 bg-white hover:bg-slate-50"}`}
              >
                <span className="block text-sm font-semibold text-slate-900">Mark as Rejected</span>
                <span className="block text-[11px] text-slate-500 mt-0.5">Undo the approval and reject outright</span>
              </button>
            </div>
            <label className="block text-xs font-semibold text-slate-700">Reason (required)</label>
            <textarea
              rows={3}
              placeholder="e.g. Duplicate request, wrong dates, employee was actually on duty..."
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              className="w-full text-sm rounded-md border border-slate-300 p-2.5 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRevertModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleConfirmRevert}
              disabled={revertMutation.isPending}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {revertMutation.isPending ? "Reverting..." : revertTargetStatus === "PENDING" ? "Revert to Pending" : "Revert & Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REJECTION REASON MODAL */}
      <Dialog open={rejectModalOpen} onOpenChange={setRejectModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-500" />
              Reject Leave Request
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Provide an optional or required reason explaining why this request cannot be approved.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            <label className="text-xs font-semibold text-slate-700">Rejection Note / Reason</label>
            <textarea
              rows={3}
              placeholder="e.g. Critical project deadline, overlapping team leaves, insufficient coverage..."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              className="w-full text-sm rounded-md border border-slate-300 p-2.5 focus:outline-none focus:ring-1 focus:ring-rose-500"
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmReject}
              disabled={statusMutation.isPending}
            >
              {statusMutation.isPending ? "Rejecting..." : "Confirm Rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// v3.14.0: plan gate — upgrade prompt when "leave_approvals" is not in the
// tenant's plan. Key mirrors src/lib/plan-modules.ts and the backend registry.
export default function AdminLeaveApprovalPage() {
  return (
    <ModuleGate moduleKey="leave_approvals">
      <AdminLeaveApprovalPageInner />
    </ModuleGate>
  );
}
