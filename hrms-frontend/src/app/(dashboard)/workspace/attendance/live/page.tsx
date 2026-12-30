"use client";

import Link from "next/link";

// v3.26.0 — Live clock-in board: everyone's attendance for a day at a
// glance — who is in right now, who left, who is late, on leave or absent.
// Opened from the clock-in counter in the top navbar.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { formatHM } from "@/lib/hours";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Users, Clock, UserCheck, UserX, Coffee, CalendarOff } from "lucide-react";
import { PunchLocation } from "@/components/attendance/PunchLocation";

const err = (e: any, fallback: string) => e?.response?.data?.message ?? e?.message ?? fallback;

function todayStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const STATUS_STYLES: Record<string, string> = {
  PRESENT: "bg-emerald-100 text-emerald-700 border-emerald-200",
  LATE: "bg-amber-100 text-amber-700 border-amber-200",
  ON_LEAVE: "bg-sky-100 text-sky-700 border-sky-200",
  HALF_DAY: "bg-orange-100 text-orange-700 border-orange-200",
  ABSENT: "bg-rose-100 text-rose-600 border-rose-200",
  HOLIDAY: "bg-violet-100 text-violet-700 border-violet-200",
  // v3.25.1 — weekly-off is a rest day, not an absence
  WEEK_OFF: "bg-slate-100 text-slate-600 border-slate-200",
};
const STATUS_LABELS: Record<string, string> = {
  PRESENT: "Present",
  LATE: "Late",
  ON_LEAVE: "On leave",
  HALF_DAY: "Half day",
  ABSENT: "Absent",
  HOLIDAY: "Holiday",
  WEEK_OFF: "Week off",
};

function fmtTime(v: string | null): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

export default function LiveAttendancePage() {
  const [date, setDate] = useState(todayStr());

  const countQ = useQuery({
    queryKey: ["clockinCount", date],
    queryFn: async () => (await api.get("/attendance/clockin-count")).data,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const recordsQ = useQuery({
    queryKey: ["attendanceRecords", date],
    queryFn: async () => {
      const res = await api.get("/attendance/records", { params: { date } });
      // v3.26.0 — endpoint returns { date, stats, records } (older shape: array)
      return (res.data?.records ?? (Array.isArray(res.data) ? res.data : [])) as any[];
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const rows: any[] = useMemo(() => {
    const list = Array.isArray(recordsQ.data) ? recordsQ.data : [];
    return [...list].sort((a, b) => {
      const inA = a.checkInTime ? new Date(a.checkInTime).getTime() : Infinity;
      const inB = b.checkInTime ? new Date(b.checkInTime).getTime() : Infinity;
      return inA - inB;
    });
  }, [recordsQ.data]);

  const stats = useMemo(() => {
    const list = rows;
    const present = list.filter((r) => r.checkInTime);
    const now = list.filter((r) => r.checkInTime && !r.checkOutTime);
    const late = list.filter((r) => r.isLate || r.status === "LATE");
    const leave = list.filter((r) => r.status === "ON_LEAVE");
    const absent = list.filter((r) => !r.checkInTime && r.status === "ABSENT");
    return { present, now, late, leave, absent };
  }, [rows]);

  const forbidden = recordsQ.error && (recordsQ.error as any)?.response?.status === 403;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight flex items-center gap-2">
            <Clock className="size-6 text-emerald-600" /> Clock-ins — {new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </h1>
          <p className="text-sm text-label-tertiary mt-1">
            Live board of who is at work — refreshes every 30 seconds.
          </p>
        </div>
        <input
          type="date"
          value={date}
          max={todayStr()}
          onChange={(e) => setDate(e.target.value || todayStr())}
          className="h-9 rounded-lg border border-border bg-card px-3 text-sm text-foreground"
        />
      </div>

      {/* Summary chips */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { icon: UserCheck, label: "Present today", value: stats.present.length, tone: "text-emerald-600 bg-emerald-50" },
          { icon: Clock, label: "Clocked in now", value: countQ.data?.currentlyClockedIn ?? stats.now.length, tone: "text-sky-600 bg-sky-50" },
          { icon: Users, label: "Late arrivals", value: stats.late.length, tone: "text-amber-600 bg-amber-50" },
          { icon: CalendarOff, label: "On leave", value: stats.leave.length, tone: "text-violet-600 bg-violet-50" },
          { icon: UserX, label: "Absent", value: stats.absent.length, tone: "text-rose-600 bg-rose-50" },
        ].map((s) => (
          <Card key={s.label} className="rounded-2xl">
            <CardContent className="p-4 flex items-center gap-3">
              <span className={`size-10 rounded-xl flex items-center justify-center ${s.tone}`}>
                <s.icon className="size-5" />
              </span>
              <div>
                <p className="text-xl font-bold text-foreground leading-none">{recordsQ.isLoading ? "…" : s.value}</p>
                <p className="text-[11px] text-label-tertiary mt-1">{s.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Attendance register</CardTitle>
          <CardDescription>
            {rows.length} team member{rows.length === 1 ? "" : "s"} ·{" "}
            <span className="text-emerald-600 font-medium">{stats.now.length} on the floor right now</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {recordsQ.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-lg" />
              ))}
            </div>
          ) : forbidden ? (
            <div className="p-6 text-sm text-label-tertiary">
              Attendance records are visible to admins, HR and managers. The live count still updates in the navbar.
            </div>
          ) : rows.length === 0 ? (
            <div className="p-6 text-sm text-label-tertiary">No records for this date.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[880px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-label-tertiary border-b border-border">
                    <th className="py-2 pr-3 font-medium">Employee</th>
                    <th className="py-2 pr-3 font-medium">Department</th>
                    <th className="py-2 pr-3 font-medium">Check-in</th>
                    <th className="py-2 pr-3 font-medium">Check-out</th>
                    {/* v3.36.0 — exact punch location for field staff */}
                    <th className="py-2 pr-3 font-medium">Location</th>
                    <th className="py-2 pr-3 font-medium">Hours</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const live = !!r.checkInTime && !r.checkOutTime;
                    const style = STATUS_STYLES[r.status] || "bg-muted text-muted-foreground border-border";
                    return (
                      <tr key={r.id} className="border-b border-hairline last:border-0">
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            {live && <span className="size-2 rounded-full bg-emerald-500 animate-pulse shrink-0" title="On the floor" />}
                            <div className="min-w-0">
                              <Link
                                href={`/workspace/employees/${r.employeeId}`}
                                className="font-medium text-foreground truncate hover:text-primary hover:underline block transition-colors"
                                title={`Open ${r.name}'s profile`}
                              >
                                {r.name}
                              </Link>
                              <p className="text-[11px] text-label-tertiary">{r.employeeCode} · {r.designation}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-label-secondary">
                          {r.department}
                          {r.branch ? <span className="block text-[11px] text-label-tertiary">{r.branch}</span> : null}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-foreground">{fmtTime(r.checkInTime)}</td>
                        <td className="py-2.5 pr-3 font-mono text-label-secondary">
                          {r.checkOutTime ? fmtTime(r.checkOutTime) : live ? <span className="text-emerald-600 font-medium">In now</span> : "—"}
                        </td>
                        {/* v3.36.0 — exact punch location for field staff */}
                        <td className="py-2.5 pr-3 min-w-[150px]">
                          <PunchLocation record={r} />
                        </td>
                        <td className="py-2.5 pr-3 text-label-secondary font-mono">{formatHM(r.workingHours)}</td>
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style}`}>
                              {STATUS_LABELS[r.status] || r.status}
                              {r.isLate && r.status !== "LATE" ? " · late" : ""}
                              {r.isEarlyLeave ? " · early leave" : ""}
                            </span>
                            {r.verificationMethod === "AUTO_CLOCKOUT" && (
                              <span className="inline-block rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                                Auto out
                              </span>
                            )}
                            {r.status === "HOLIDAY" && r.holidayName && (
                              <span className="text-[10px] text-muted-foreground">{r.holidayName}</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
