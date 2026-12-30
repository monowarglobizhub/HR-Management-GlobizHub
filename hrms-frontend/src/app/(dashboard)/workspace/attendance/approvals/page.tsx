"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { attendanceApi } from "@/lib/api";
import { buildISTIso, istLocalInput } from "@/lib/ist";
import { CheckCircle, XCircle, Clock, Calendar, MessageSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export default function AttendanceApprovalsPage() {
  const queryClient = useQueryClient();
  const [reviewNotes, setReviewNotes] = useState<{ [key: string]: string }>({});
  // v3.42.5 — admin-corrected approval times. Requests filed before the
  // timezone fix may store shifted instants; the reviewer can fix the wall
  // clock times here and the APPROVED values win over the stored ones.
  const [reviewTimes, setReviewTimes] = useState<{
    [id: string]: { in?: string; out?: string };
  }>({});

  // HH:MM of an instant in IST, for <input type="time"> defaults.
  const istHHMM = (v?: string | null) => (istLocalInput(v) || "").slice(11, 16);

  // 1. Fetch Pending Corrections
  const { data: corrections, isLoading } = useQuery({
    queryKey: ["pendingCorrections"],
    queryFn: attendanceApi.getApprovals,
  });

  // 2. Mutation to Review (Approve/Reject)
  const reviewMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      note,
      approvedCheckIn,
      approvedCheckOut,
    }: {
      id: string;
      status: "APPROVED" | "REJECTED";
      note?: string;
      approvedCheckIn?: string;
      approvedCheckOut?: string;
    }) => {
      return attendanceApi.approveCorrection(id, {
        status,
        note,
        ...(approvedCheckIn ? { approvedCheckIn } : {}),
        ...(approvedCheckOut ? { approvedCheckOut } : {}),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pendingCorrections"] });
    }
  });

  const handleReview = (
    id: string,
    status: "APPROVED" | "REJECTED",
    req?: any
  ) => {
    const day = String(req?.date || "").slice(0, 10);
    const times = reviewTimes[id] || {};
    const inVal = times.in?.trim();
    const outVal = times.out?.trim();
    // Overrides only matter on approval, and only for the fields this
    // request type actually patches.
    const type = String(req?.type || "CHECK_IN_OUT");
    const wantIn = status === "APPROVED" && type !== "EARLY_LEAVE" && inVal;
    const wantOut = status === "APPROVED" && type !== "LATE_ARRIVAL" && outVal;
    reviewMutation.mutate({
      id,
      status,
      note: reviewNotes[id],
      approvedCheckIn: wantIn && day ? buildISTIso(day, inVal) : undefined,
      approvedCheckOut: wantOut && day ? buildISTIso(day, outVal) : undefined,
    });
  };

  // Punch times render as h:mm AM/PM; "—" when there is no punch on record.
  const formatTime = (dateString?: string | null) => {
    if (!dateString) return "—";
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return "—";
    // v3.42.2 — pinned to IST: this list shows the requested/actual punch
    // times admins review; device-timezone rendering showed wrong hours.
    return d.toLocaleTimeString("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  };

  if (isLoading) return <div className="p-8 text-slate-500">Loading pending requests...</div>;

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Attendance Approvals</h1>
        <p className="text-slate-500 mt-1">Review and approve manual clock-in corrections and overtime requests.</p>
      </div>

      {corrections?.length === 0 ? (
        <Card className="bg-slate-50 border-dashed">
          <CardContent className="flex flex-col items-center justify-center h-48 text-slate-500">
            <CheckCircle className="w-12 h-12 text-emerald-400 mb-4" />
            <p className="font-medium">All caught up!</p>
            <p className="text-sm">There are no pending attendance corrections.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {corrections?.map((req: any) => (
            <Card key={req.id} className="border-slate-200 shadow-sm overflow-hidden">
              <div className="flex flex-col md:flex-row">
                
                {/* Left Side: Details */}
                <div className="p-6 flex-1 bg-white">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="font-bold text-lg text-slate-900">{req.employee.firstName} {req.employee.lastName}</h3>
                      <p className="text-sm text-slate-500">{req.employee.email}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Submitted{" "}
                          {req.createdAt
                            ? new Date(req.createdAt).toLocaleString("en-US", {
                                timeZone: "Asia/Kolkata",
                                day: "2-digit",
                                month: "short",
                                hour: "numeric",
                                minute: "2-digit",
                                hour12: true,
                              }) + " IST"
                            : "—"}
                        </p>
                      <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700">
                          {req.employee?.department?.branch?.name || "No branch"}
                        </span>
                        {req.employee?.department?.name ? (
                          <span className="text-slate-400">· {req.employee.department.name}</span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {req.type === "LATE_ARRIVAL" && (
                        <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">Late arrival</Badge>
                      )}
                      {req.type === "EARLY_LEAVE" && (
                        <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200">Early leave</Badge>
                      )}
                      {req.type === "OUT_PERMISSION" && (
                        <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200">Permission (out)</Badge>
                      )}
                      {req.type === "HOLIDAY_WORK" && (
                        <Badge variant="outline" className="bg-violet-50 text-violet-700 border-violet-200">Work on holiday</Badge>
                      )}
                      {(!req.type || req.type === "CHECK_IN_OUT") && (
                        <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200">Clock fix</Badge>
                      )}
                      <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Pending Review</Badge>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-4">
                    <div className="space-y-1">
                      <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center"><Calendar className="w-3 h-3 mr-1"/> Date</span>
                      <p className="font-medium">{new Date(req.date).toLocaleDateString()}</p>
                    </div>
                    {req.type === "OUT_PERMISSION" ? (
                      <div className="space-y-1">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center"><Clock className="w-3 h-3 mr-1"/> Away window (permission)</span>
                        <p className="font-medium text-sky-700">
                          {formatTime(req.fromTime)} – {formatTime(req.toTime)}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-1">
                          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center"><Clock className="w-3 h-3 mr-1"/> Clock In (requested)</span>
                          <p className="font-medium text-emerald-600">
                            {formatTime(req.requestedCheckIn)}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center"><Clock className="w-3 h-3 mr-1"/> Clock Out (requested)</span>
                          <p className="font-medium text-emerald-600">
                            {formatTime(req.requestedCheckOut)}
                          </p>
                        </div>
                      </>
                    )}
                    {/* The punch currently on record for that day — shown when
                        the corrections payload carries the original times. */}
                    {(req.originalCheckIn || req.attendance?.checkInTime || req.checkInTime) && (
                      <div className="col-span-2 sm:col-span-3 space-y-1">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center"><Clock className="w-3 h-3 mr-1"/> Recorded punch (current)</span>
                        <p className="font-medium text-slate-600 tabular-nums">
                          {formatTime(req.originalCheckIn || req.attendance?.checkInTime || req.checkInTime)}
                          {" — "}
                          {formatTime(req.originalCheckOut || req.attendance?.checkOutTime || req.checkOutTime)}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-50 p-3 rounded-md text-sm text-slate-700 border border-slate-100 flex items-start">
                    <MessageSquare className="w-4 h-4 mr-2 text-slate-400 mt-0.5 shrink-0" />
                    <p><strong>Reason:</strong> {req.reason}</p>
                  </div>
                </div>

                {/* Right Side: Action Area */}
                <div className="bg-slate-50 p-6 md:w-72 flex flex-col justify-center border-t md:border-t-0 md:border-l border-slate-100">
                  <label className="text-xs font-semibold text-slate-500 mb-2">Manager Note (Optional)</label>
                  <Input 
                    placeholder="e.g. Approved, please remember next time." 
                    className="mb-4 bg-white text-sm"
                    value={reviewNotes[req.id] || ""}
                    onChange={(e) => setReviewNotes({ ...reviewNotes, [req.id]: e.target.value })}
                  />
                  
                  {req.type !== "OUT_PERMISSION" && (
                    <div className="mb-4 p-3 rounded-md bg-white border border-slate-200 space-y-2">
                      <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Approve as (IST) — fix if shifted
                      </p>
                      {req.type !== "EARLY_LEAVE" && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500 w-16">Clock In</span>
                          <Input
                            type="time"
                            className="h-8 text-sm"
                            value={reviewTimes[req.id]?.in ?? istHHMM(req.requestedCheckIn)}
                            onChange={(e) =>
                              setReviewTimes({
                                ...reviewTimes,
                                [req.id]: { ...reviewTimes[req.id], in: e.target.value },
                              })
                            }
                          />
                        </div>
                      )}
                      {req.type !== "LATE_ARRIVAL" && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500 w-16">Clock Out</span>
                          <Input
                            type="time"
                            className="h-8 text-sm"
                            value={reviewTimes[req.id]?.out ?? istHHMM(req.requestedCheckOut)}
                            onChange={(e) =>
                              setReviewTimes({
                                ...reviewTimes,
                                [req.id]: { ...reviewTimes[req.id], out: e.target.value },
                              })
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex space-x-2">
                    <Button 
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                      onClick={() => handleReview(req.id, 'APPROVED', req)}
                      disabled={reviewMutation.isPending}
                    >
                      <CheckCircle className="w-4 h-4 mr-1" /> Approve
                    </Button>
                    <Button 
                      variant="outline"
                      className="flex-1 text-rose-600 hover:bg-rose-50 hover:text-rose-700 border-rose-200"
                      onClick={() => handleReview(req.id, 'REJECTED', req)}
                      disabled={reviewMutation.isPending}
                    >
                      <XCircle className="w-4 h-4 mr-1" /> Reject
                    </Button>
                  </div>
                </div>

              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}