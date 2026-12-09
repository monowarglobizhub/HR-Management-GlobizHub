"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { attendanceApi } from "@/lib/api";
import {
  MapPin,
  CheckCircle,
  XCircle,
  Clock,
  Building2,
  History,
  Ruler,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ToastProvider";

/**
 * FIELD / DEPUTATION ATTENDANCE APPROVALS
 * Lists field punches (field staff / outsource deputation placements) that
 * await acceptance by an HR Head or the employee's Department Head, plus the
 * decision history. Until approved, such clock-ins do NOT count as present.
 */
export function FieldApprovalsCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [notes, setNotes] = useState<Record<string, string>>({});

  // Pending punches awaiting acceptance
  const { data: pending, isLoading } = useQuery({
    queryKey: ["fieldApprovals", "PENDING"],
    queryFn: () => attendanceApi.getFieldApprovals({ status: "PENDING" }),
  });

  // Decision history (APPROVED / REJECTED) — last 20
  const { data: history } = useQuery({
    queryKey: ["fieldApprovals", "HISTORY"],
    queryFn: () => attendanceApi.getFieldApprovals({ status: "ALL" }),
  });
  const historyRows = (Array.isArray(history) ? history : [])
    .filter((r: any) => r.fieldApprovalStatus !== "PENDING")
    .slice(0, 20);

  const decisionMutation = useMutation({
    mutationFn: (payload: {
      attendanceId: string;
      decision: "APPROVED" | "REJECTED";
      notes?: string;
    }) => attendanceApi.reviewFieldApproval(payload),
    onSuccess: (data: any) => {
      toast({
        title: data?.message || "Decision saved",
        description: "The employee has been notified.",
        variant: "success",
      });
      setNotes({});
      queryClient.invalidateQueries({ queryKey: ["fieldApprovals"] });
      queryClient.invalidateQueries({ queryKey: ["companyAttendanceRecords"] });
    },
    onError: (err: any) => {
      toast({
        title: "Failed to record decision",
        description:
          err?.response?.data?.message || "Please try again in a moment.",
        variant: "destructive",
      });
    },
  });

  const decide = (
    attendanceId: string,
    decision: "APPROVED" | "REJECTED"
  ) => {
    decisionMutation.mutate({
      attendanceId,
      decision,
      notes: notes[attendanceId]?.trim() || undefined,
    });
  };

  const formatCoords = (r: any) => {
    const lat = r.clockInLatitude ?? r.checkInLatitude;
    const lng = r.clockInLongitude ?? r.checkInLongitude;
    if (lat == null || lng == null) return null;
    return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
  };

  const formatAccuracy = (r: any) =>
    r.clockInAccuracy != null ? `±${Math.round(r.clockInAccuracy)}m` : null;

  return (
    <div className="space-y-6">
      {/* PENDING FIELD PUNCHES */}
      <Card className="shadow-sm border-border/60">
        <CardHeader className="pb-3 border-b border-border/50">
          <CardTitle className="text-base font-semibold text-foreground flex items-center">
            <ShieldCheck className="size-4 mr-2 text-primary stroke-[1.5]" />
            Field &amp; Deputation Attendance — Pending Approval
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Field staff and deputation clock-ins captured with GPS location.
            Accept (or reject) each punch — it counts as present only after
            your approval. HR Heads see the whole company; Department Heads see
            their own department.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              <span className="text-sm">Loading field punches...</span>
            </div>
          ) : !pending || pending.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No pending field attendance"
              description="All field staff and deputation clock-ins have been reviewed."
            />
          ) : (
            <div className="divide-y divide-border/60">
              {pending.map((r: any) => {
                const coords = formatCoords(r);
                const accuracy = formatAccuracy(r);
                const initials = `${r.employee?.firstName ?? ""} ${r.employee?.lastName ?? ""}`
                  .split(" ")
                  .map((n: string) => n[0])
                  .join("")
                  .substring(0, 2)
                  .toUpperCase();
                return (
                  <div
                    key={r.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center gap-4 hover:bg-muted/30"
                  >
                    {/* Employee */}
                    <div className="flex items-center gap-3 lg:w-64 shrink-0">
                      <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                        {initials || "EM"}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground text-sm leading-tight truncate">
                          {r.employee?.firstName} {r.employee?.lastName}
                        </p>
                        <p className="text-[11px] text-muted-foreground font-mono truncate">
                          {r.employee?.employeeCode || r.employeeId}
                          {r.employee?.department?.name
                            ? ` · ${r.employee.department.name}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    {/* Location / deputation context */}
                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="space-y-1">
                        <p className="flex items-center gap-1.5 text-foreground font-medium">
                          <Clock className="w-3 h-3 text-muted-foreground shrink-0" />
                          {new Date(r.checkInTime || r.date).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {r.employee?.isFieldStaff ? (
                            <Badge variant="outline" className="text-[10px] ml-1">
                              Field staff
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] ml-1">
                              Deputation
                            </Badge>
                          )}
                        </p>
                        <p className="flex items-start gap-1.5 text-muted-foreground">
                          <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                          <span className="min-w-0">
                            {r.clockInAddress || coords || "No GPS capture"}
                            {r.clockInAddress && coords ? (
                              <span className="block text-[10px] font-mono text-muted-foreground/70">
                                {coords} {accuracy || ""}
                              </span>
                            ) : null}
                          </span>
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="flex items-center gap-1.5 text-muted-foreground">
                          <Building2 className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {r.deputationPoint ||
                              r.branch?.name ||
                              "No deputation point"}
                          </span>
                        </p>
                        <p className="flex items-center gap-1.5 text-muted-foreground">
                          <Ruler className="w-3 h-3 shrink-0" />
                          {r.distanceFromExpected != null
                            ? `${r.distanceFromExpected}m from expected point`
                            : "No expected-point reference"}
                        </p>
                      </div>
                    </div>

                    {/* Decision */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:w-80 shrink-0">
                      <Input
                        placeholder="Note (optional)"
                        value={notes[r.id] || ""}
                        onChange={(e) =>
                          setNotes({ ...notes, [r.id]: e.target.value })
                        }
                        className="h-9 text-xs"
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="h-9 flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                          disabled={decisionMutation.isPending}
                          onClick={() => decide(r.id, "APPROVED")}
                        >
                          <CheckCircle className="w-3.5 h-3.5 mr-1" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 flex-1 text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700 text-xs"
                          disabled={decisionMutation.isPending}
                          onClick={() => decide(r.id, "REJECTED")}
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* DECISION HISTORY */}
      <Card className="shadow-sm border-border/60">
        <CardHeader className="pb-3 border-b border-border/50 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold text-foreground flex items-center">
              <History className="size-4 mr-2 text-primary stroke-[1.5]" />
              Recent Field Approval Decisions
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground">
              Last 20 accepted or rejected field punches.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {historyRows.length === 0 ? (
            <EmptyState
              icon={History}
              title="No decisions yet"
              description="Approved and rejected field punches will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Clock-in</TableHead>
                    <TableHead>Deputation Point</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Distance</TableHead>
                    <TableHead>Decision</TableHead>
                    <TableHead>Decided By</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyRows.map((r: any) => (
                    <TableRow key={r.id} className="hover:bg-muted/40">
                      <TableCell>
                        <p className="font-medium text-foreground text-sm">
                          {r.employee?.firstName} {r.employee?.lastName}
                        </p>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          {r.employee?.employeeCode || r.employeeId}
                        </p>
                      </TableCell>
                      <TableCell className="tabular-nums text-sm">
                        {new Date(r.checkInTime || r.date).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.deputationPoint || "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[220px] truncate">
                        {r.clockInAddress ||
                          formatCoords(r) ||
                          "No GPS capture"}
                      </TableCell>
                      <TableCell className="tabular-nums text-sm">
                        {r.distanceFromExpected != null
                          ? `${r.distanceFromExpected}m`
                          : "—"}
                      </TableCell>
                      <TableCell>
                        {r.fieldApprovalStatus === "APPROVED" ? (
                          <Badge variant="success">Approved</Badge>
                        ) : (
                          <Badge variant="destructive">Rejected</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {r.fieldApprovedByName || "—"}
                        {r.fieldApprovedAt ? (
                          <span className="block text-[10px]">
                            {new Date(r.fieldApprovedAt).toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
