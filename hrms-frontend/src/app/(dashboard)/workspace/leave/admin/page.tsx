"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api, { leavesApi } from "@/lib/api";
import { Loader2, CalendarCheck, Check, X, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useViewMode } from "@/context/ViewModeContext";

export default function AdminLeaveApprovalPage() {
  const queryClient = useQueryClient();
  const router = useRouter();

  // Fetch current user details from global workspace ViewModeContext
  const { user, activeRole, isLoading: isLoadingUser } = useViewMode();

  // Rejection Dialog State
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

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

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Leave Approvals</h1>
        <p className="text-slate-500 mt-1">Review and manage pending time-off requests from your team members.</p>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="bg-slate-50/50 border-b border-slate-100">
          <CardTitle className="flex items-center text-lg text-slate-800">
            <CalendarCheck className="mr-2 h-5 w-5 text-emerald-500" />
            Company Leave Requests
          </CardTitle>
          <CardDescription>Approve or reject employee leave applications.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center items-center h-48 text-emerald-500">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : error ? (
            <div className="p-6 text-center text-red-500">Failed to load leave requests. (Ensure you are logged in as Admin/HR).</div>
          ) : leaves?.length === 0 ? (
            <div className="p-12 text-center text-slate-500">No leave requests found from your employees yet.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/50 hover:bg-slate-50/50">
                  <TableHead className="font-semibold text-slate-700">Employee</TableHead>
                  <TableHead className="font-semibold text-slate-700">Branch</TableHead>
                  <TableHead className="font-semibold text-slate-700">Type</TableHead>
                  <TableHead className="font-semibold text-slate-700">Dates</TableHead>
                  <TableHead className="font-semibold text-slate-700">Days</TableHead>
                  <TableHead className="font-semibold text-slate-700">Reason</TableHead>
                  <TableHead className="font-semibold text-slate-700">Status</TableHead>
                  <TableHead className="font-semibold text-slate-700 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leaves.map((req: any) => (
                  <TableRow key={req.id}>
                    <TableCell className="font-medium text-slate-900">
                      {req.employee?.firstName} {req.employee?.lastName}
                      <span className="block text-xs text-slate-400 font-normal">
                        {req.employee?.employeeCode ? `${req.employee.employeeCode} · ` : ""}
                        {req.employee?.email}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] font-medium bg-slate-50">
                        {req.employee?.department?.branch?.name || "—"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-semibold">{req.type}</Badge>
                    </TableCell>
                    <TableCell className="text-slate-600 text-xs">
                      {new Date(req.startDate).toLocaleDateString()} → {new Date(req.endDate).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-slate-900 font-medium text-xs tabular-nums">
                      {req.totalDays} {req.totalDays === 1 ? "day" : "days"}
                    </TableCell>
                    <TableCell className="text-slate-600 italic max-w-xs truncate">{req.reason}</TableCell>
                    <TableCell>
                      <Badge className={
                        req.status === 'APPROVED' ? 'bg-emerald-500' :
                        req.status === 'REJECTED' ? 'bg-rose-500' :
                        req.status === 'WITHDRAWN' ? 'bg-slate-400' : 'bg-amber-500'
                      }>
                        {req.status}
                      </Badge>
                      {req.rejectionReason && (
                        <span className="block text-[11px] text-rose-600 not-italic mt-0.5 truncate max-w-[140px]" title={req.rejectionReason}>
                          Reason: {req.rejectionReason}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      {req.status === 'PENDING' && (
                        <>
                          {(req as any).employeeId === (user as any)?.id ? (
                            <span className="text-[11px] text-amber-600" title="Self-approval is not allowed: your own request goes to your higher authority (reporting manager / HR) for approval or rejection with a reason.">
                              Escalated to your higher authority
                            </span>
                          ) : (
                            <>
                          <Button 
                            size="sm" 
                            className="bg-emerald-500 hover:bg-emerald-600 text-white h-8 px-3"
                            onClick={() => statusMutation.mutate({ id: req.id, status: 'APPROVED' })}
                            disabled={statusMutation.isPending}
                          >
                            <Check className="w-4 h-4 mr-1" /> Approve
                          </Button>
                          <Button 
                            size="sm" 
                            variant="destructive"
                            className="h-8 px-3"
                            onClick={() => handleOpenReject(req.id)}
                            disabled={statusMutation.isPending}
                          >
                            <X className="w-4 h-4 mr-1" /> Reject
                          </Button>
                            </>
                          )}
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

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