"use client";

import { useState, useEffect } from "react";
import api, { API_BASE_URL } from "@/lib/api";
import { GettingStartedCard, GettingStartedModal } from "@/components/dashboard/GettingStarted";

import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import Link from "next/link";
import { Users, UserCheck, UserX, Clock, Settings, Calendar, CalendarOff, ShieldCheck, Activity, Megaphone, LayoutDashboard } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { BroadcastNotificationModal } from "@/components/notifications/BroadcastNotificationModal";
import { useBranchStore } from "@/store/useBranchStore";
import MiniCalendar from "@/components/dashboard/MiniCalendar";
import WorkingIntensity from "@/components/dashboard/WorkingIntensity";
import { AttendanceWidget } from "@/components/dashboard/AttendanceWidget";
import { btn, PageHeader, StatCard, SectionCard, th, td, twoCol } from "@/components/ui/kit";
import { DonutChart, HBars } from "@/components/ui/charts";

export function AdminDashboardView() {
    const getToken = () => localStorage.getItem("hrms_token");
    // BRANCH-WISE dashboard: selected branch (or company-wide) from the navbar
    const { selectedBranchId, selectedBranchName } = useBranchStore();

    // v3.25.0 — getting-started guide: opens automatically right after
    // registration (?welcome=1, once) and can be re-opened from the card.
    const [guideOpen, setGuideOpen] = useState(false);
    useEffect(() => {
      if (
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("welcome") === "1" &&
        localStorage.getItem("gettingStartedSeen") !== "1"
      ) {
        setGuideOpen(true);
        localStorage.setItem("gettingStartedSeen", "1");
      }
    }, []);

  // 1. Fetch Admin Stats (branch-scoped when a branch is selected)
  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["adminDashboardStats", selectedBranchId],
    queryFn: async () => {
      const qs = selectedBranchId && selectedBranchId !== "all" ? `?branchId=${selectedBranchId}` : "";
      const response = await api.get(`/attendance/admin-stats${qs}`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return response.data;
    },
    refetchInterval: 60000,
  });

  // 1b. Company holidays for the dashboard calendar
  const { data: holidays } = useQuery({
    queryKey: ["adminDashboardHolidays"],
    queryFn: async () => {
      const response = await api.get(`/leaves/holidays`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return response.data;
    },
  });

  // 1c. Working intensity across the company / selected branch
  const { data: intensity } = useQuery({
    queryKey: ["companyWorkingIntensity", selectedBranchId],
    queryFn: async () => {
      const params = new URLSearchParams({ scope: "company", days: "30" });
      if (selectedBranchId && selectedBranchId !== "all") params.append("branchId", selectedBranchId);
      const response = await api.get(`/attendance/intensity?${params.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return response.data;
    },
    staleTime: 2 * 60 * 1000,
  });

  // 2. Fetch company announcements
  const { data: announcements } = useQuery({
    queryKey: ["adminAnnouncements"],
    queryFn: async () => {
      const response = await api.get(`/announcements`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return response.data;
    },
  });

  // 3. Fetch Recent Audit Logs
  const { data: auditLogs, isLoading: logsLoading } = useQuery({
    queryKey: ["adminAuditLogs"],
    queryFn: async () => {
      const response = await api.get(`/audit?limit=8`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return response.data;
    },
    refetchInterval: 30000,
    retry: false,
  });

  // 4. Fetch All Employees Leave Balances
  const { data: leaveBalances, isLoading: balancesLoading } = useQuery({
    queryKey: ["companyLeaveBalances"],
    queryFn: async () => {
      const response = await api.get(`/leaves/company-balances`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return response.data;
    },
    retry: false,
  });

  const formatLogMessage = (log: any) => {
    if (log.newValue?.description) {
      return log.newValue.description;
    }
    const actorName = log.actor ? `${log.actor.firstName} ${log.actor.lastName}` : "System";
    switch (log.action) {
      case "LOGIN":
        return `${actorName} logged in to HRMS.`;
      case "LOGOUT":
        return `${actorName} logged out of HRMS.`;
      case "DOWNLOAD":
        return `${actorName} downloaded a payslip.`;
      case "APPROVE":
        return `${actorName} approved a leave request.`;
      case "REJECT":
        return `${actorName} rejected a request.`;
      default:
        return `${actorName} performed ${log.action.toLowerCase()} on ${log.module || "the system"}.`;
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      {/* v3.25.0 — setup checklist + full getting-started guide */}
      <GettingStartedCard onViewGuide={() => setGuideOpen(true)} />
      <GettingStartedModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      {/* Unified page header */}
      <PageHeader
        icon={LayoutDashboard}
        title="Admin Dashboard"
        description={
          selectedBranchId && selectedBranchId !== "all" ? (
            <>Branch-wise view: <span className="font-semibold text-slate-900">{selectedBranchName}</span> — here is what is happening today.</>
          ) : (
            <>Here is what is happening across your workspace today.</>
          )
        }
        actions={
          <BroadcastNotificationModal
            trigger={
              <button className={`${btn.primary} shrink-0`}>
                <Megaphone className="size-4" /> Broadcast Notification
              </button>
            }
          />
        }
      />

      {/* STAT CARDS ROW */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <Link href="/workspace/employees" className="block cursor-pointer">
          <StatCard
            label="Total Employees"
            value={statsLoading ? <Skeleton className="h-7 w-16" /> : stats?.totalEmployees ?? 0}
            icon={Users}
            tone="indigo"
            className="transition-transform duration-150 hover:scale-[1.01]"
          />
        </Link>

        <Link href="/workspace/attendance" className="block cursor-pointer">
          <StatCard
            label="Present Today"
            value={statsLoading ? <Skeleton className="h-7 w-16" /> : stats?.presentToday ?? 0}
            icon={UserCheck}
            tone="emerald"
            className="transition-transform duration-150 hover:scale-[1.01]"
          />
        </Link>

        <Link href="/workspace/attendance" className="block cursor-pointer">
          <StatCard
            label={stats?.isHoliday || stats?.isWeekOff ? stats?.dayLabel || "Holiday" : "Absent / Pending"}
            value={
              statsLoading ? (
                <Skeleton className="h-7 w-16" />
              ) : stats?.isHoliday || stats?.isWeekOff ? (
                // v3.25.1 — rest day: nobody is absent, show a check instead
                // of a red wall of absences
                "—"
              ) : (
                stats?.absentToday ?? 0
              )
            }
            icon={stats?.isHoliday || stats?.isWeekOff ? CalendarOff : UserX}
            tone={stats?.isHoliday || stats?.isWeekOff ? "slate" : "rose"}
            className="transition-transform duration-150 hover:scale-[1.01]"
          />
        </Link>

        <Link href="/workspace/attendance" className="block cursor-pointer">
          <StatCard
            label="Late Arrivals"
            value={statsLoading ? <Skeleton className="h-7 w-16" /> : stats?.lateToday ?? 0}
            icon={Clock}
            tone="amber"
            className="transition-transform duration-150 hover:scale-[1.01]"
          />
        </Link>
      </div>

      {/* VISUAL OVERVIEW — charts computed from the stats already loaded */}
      <div className={twoCol}>
        <SectionCard
          title="Attendance Mix Today"
          subtitle={selectedBranchId && selectedBranchId !== "all" ? selectedBranchName : "Company-wide"}
          icon={UserCheck}
        >
          <DonutChart
            data={[
              { label: "Present", value: Number(stats?.presentToday ?? 0) },
              // v3.25.1 — rest day: the absent slice disappears entirely
              ...(stats?.isHoliday || stats?.isWeekOff
                ? []
                : [{ label: "Absent / Pending", value: Number(stats?.absentToday ?? 0) }]),
              { label: "Late Arrivals", value: Number(stats?.lateToday ?? 0) },
            ]}
            centerValue={Number(stats?.presentToday ?? 0)}
            centerLabel="present"
          />
        </SectionCard>
        <SectionCard
          title="Leave Balance Leaders"
          subtitle="Top 8 employees by total days remaining"
          icon={Calendar}
        >
          <HBars
            data={(leaveBalances || [])
              .map((emp: any) => ({
                label: `${emp.firstName} ${emp.lastName}`.trim(),
                value:
                  Number(emp.balance?.casual ?? 0) +
                  Number(emp.balance?.medical ?? 0) +
                  Number(emp.balance?.earned ?? 0),
              }))
              .sort((a: { value: number }, b: { value: number }) => b.value - a.value)
              .slice(0, 8)}
            format={(n) => `${n} days`}
          />
        </SectionCard>
      </div>

      {/* CALENDAR + WORKING INTENSITY ROW */}
      {/* v3.16.0 — Clock In/Out widget is auto-enabled for every role, so the
          Owner / Super Admin dashboard carries it too (previously admin views
          had no punch widget at all). */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <MiniCalendar holidays={holidays || []} />
        <WorkingIntensity
          series={intensity?.series || []}
          avgHours={intensity?.avgHours}
          title={selectedBranchId && selectedBranchId !== "all" ? `Working Intensity — ${selectedBranchName}` : "Working Intensity — Company"}
        />
        <AttendanceWidget />
      </div>

      {/* DUAL SECTION LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Live Activities Feed */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3 border-b border-hairline border-separator/50 flex flex-row items-center justify-between">
            <div className="space-y-0.5">
              <CardTitle className="type-headline font-semibold text-foreground flex items-center">
                <Activity className="size-4 mr-2 text-primary animate-pulse stroke-[1.5]" /> Live Activities
              </CardTitle>
              <CardDescription className="type-footnote text-label-secondary">
                Real-time feed of employee logins, logouts, and actions.
              </CardDescription>
            </div>
            <Badge variant="default">Live Feed</Badge>
          </CardHeader>
          <CardContent className="p-0">
            {logsLoading ? (
              <div className="p-5 divide-y divide-separator/40 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={`log-skel-${i}`} className="pt-3 first:pt-0 flex justify-between items-start gap-4">
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3 w-1/3" />
                    </div>
                    <Skeleton className="h-4 w-12" />
                  </div>
                ))}
              </div>
            ) : !auditLogs || auditLogs.length === 0 ? (
              <p className="type-footnote text-label-tertiary text-center py-12">No recent employee activities logged.</p>
            ) : (
              <div className="divide-y divide-separator/40 max-h-[340px] overflow-y-auto">
                {auditLogs.map((log: any) => (
                  <div key={log.id} className="p-4 hover:bg-fill/40 flex justify-between items-start gap-4 transition-colors">
                    <div className="space-y-1">
                      <p className="type-body text-foreground font-medium">
                        {formatLogMessage(log)}
                      </p>
                      <p className="type-caption text-label-tertiary">
                        {log.actor?.email || "System"} {log.ipAddress && `• ${log.ipAddress}`}
                      </p>
                    </div>
                    <span className="type-caption text-label-secondary bg-fill px-2 py-0.5 rounded-[6px] shrink-0 tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Column: Admin Shortcuts */}
        <div className="lg:col-span-1 space-y-6">
          <Card>
            <CardHeader className="pb-3 border-b border-hairline border-separator/50">
              <CardTitle className="type-headline font-semibold text-foreground flex items-center">
                <Settings className="size-4 mr-2 text-primary stroke-[1.5]" /> Admin Shortcuts
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 sm:p-5 space-y-2.5">
              <Link href="/workspace/settings" className="flex items-center justify-between p-3 bg-fill/50 hover:bg-fill rounded-[12px] text-[14px] font-medium text-foreground transition-all active:scale-[0.98]">
                <span className="flex items-center"><Settings className="size-4 mr-2.5 text-label-secondary stroke-[1.5]" /> Company Settings</span>
                <span className="type-caption text-label-tertiary">Configure →</span>
              </Link>
              <Link href="/workspace/schedules/admin" className="flex items-center justify-between p-3 bg-fill/50 hover:bg-fill rounded-[12px] text-[14px] font-medium text-foreground transition-all active:scale-[0.98]">
                <span className="flex items-center"><Calendar className="size-4 mr-2.5 text-label-secondary stroke-[1.5]" /> Shift Schedules</span>
                <span className="type-caption text-label-tertiary">Manage →</span>
              </Link>
              <Link href="/workspace/employees" className="flex items-center justify-between p-3 bg-fill/50 hover:bg-fill rounded-[12px] text-[14px] font-medium text-foreground transition-all active:scale-[0.98]">
                <span className="flex items-center"><ShieldCheck className="size-4 mr-2.5 text-label-secondary stroke-[1.5]" /> System Roles & Directory</span>
                <span className="type-caption text-label-tertiary">Modify →</span>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ROW 3: LEAVE BALANCES & ANNOUNCEMENTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Leave Balances Table */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3 border-b border-hairline border-separator/50">
            <CardTitle className="type-headline font-semibold text-foreground flex items-center">
              <Calendar className="size-4 mr-2 text-primary stroke-[1.5]" /> Employee Leave Balances
            </CardTitle>
            <CardDescription className="type-footnote text-label-secondary">Direct overview of casual, medical, and earned leaves remaining.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {balancesLoading ? (
              <div className="p-5 divide-y divide-separator/40 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={`bal-skel-${i}`} className="pt-3 first:pt-0 flex items-center justify-between gap-4">
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                    <div className="flex gap-2">
                      <Skeleton className="h-6 w-20 rounded-full" />
                      <Skeleton className="h-6 w-20 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : !leaveBalances || leaveBalances.length === 0 ? (
              <div className="p-12 text-center text-label-tertiary text-sm">No employee leave balance allocations found.</div>
            ) : (
              <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead className="sticky top-0 material-translucent">
                    <tr>
                      <th className={`${th} pl-5`}>Employee</th>
                      <th className={th}>Casual</th>
                      <th className={th}>Medical</th>
                      <th className={`${th} pr-5`}>Earned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaveBalances.map((emp: any) => (
                      <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className={`${td} pl-5`}>
                          <div className="font-semibold text-slate-900">{emp.firstName} {emp.lastName}</div>
                          <div className="type-caption text-label-tertiary font-normal">{emp.employeeCode || "N/A"}</div>
                        </td>
                        <td className={td}>
                          <Badge variant="default" className="tabular-nums font-medium">
                            {emp.balance?.casual ?? 0} days
                          </Badge>
                        </td>
                        <td className={td}>
                          <Badge variant="secondary" className="tabular-nums font-medium">
                            {emp.balance?.medical ?? 0} days
                          </Badge>
                        </td>
                        <td className={`${td} pr-5`}>
                          <Badge variant="success" className="tabular-nums font-medium">
                            {emp.balance?.earned ?? 0} days
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Broadcast Announcements */}
        <Card className="lg:col-span-1">
          <CardHeader className="pb-3 border-b border-hairline border-separator/50 flex items-center justify-between">
            <CardTitle className="type-headline font-semibold text-foreground flex items-center">
              <Megaphone className="size-4 mr-2 text-primary stroke-[1.5]" /> Announcements
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5">
            {announcements?.length === 0 ? (
              <p className="type-footnote text-label-tertiary italic text-center py-8">No recent notices published.</p>
            ) : (
              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                {announcements?.slice(0, 3).map((ann: any) => (
                  <div key={ann.id} className="p-3.5 bg-fill/40 rounded-[14px] border-0 space-y-1">
                    <h4 className="type-subhead font-semibold text-foreground">{ann.title}</h4>
                    <p className="type-footnote text-label-secondary line-clamp-3 leading-relaxed">{ann.content}</p>
                    <span className="type-caption text-label-tertiary block pt-1">{new Date(ann.createdAt).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
