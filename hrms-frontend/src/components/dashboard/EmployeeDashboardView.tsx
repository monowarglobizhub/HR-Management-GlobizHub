"use client";

import api, { API_BASE_URL } from "@/lib/api";
import { formatHM } from "@/lib/hours";

import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import Link from "next/link";
import { Clock, Calendar, Users, MessageSquare, Megaphone, Award, FileText, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/context/PermissionContext";
import { AttendanceWidget } from "@/components/dashboard/AttendanceWidget";
import MiniCalendar from "@/components/dashboard/MiniCalendar";
import WorkingIntensity from "@/components/dashboard/WorkingIntensity";

export function EmployeeDashboardView() {
    const { isWidgetEnabled } = usePermissions();
  const showClockIn = isWidgetEnabled("clock_in_widget");

  // 1. Fetch Attendance Stats
  const { data: stats } = useQuery({
    queryKey: ["myDashboardStats"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const response = await api.get(`/attendance/my-stats`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    },
  });

  // 2. Fetch Current Employee Profile (for the name)
  const { data: currentUser } = useQuery({
    queryKey: ["currentUserProfile"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      // Adjust this endpoint if your actual route is /auth/me or /users/me
      const response = await api.get(`/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    },
  });

  // 3. Fetch All Employees (for Coworker listing)
  const { data: employees } = useQuery({
    queryKey: ["allEmployees"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const response = await api.get(`/employees`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    },
  });

  // 4. Fetch Announcements
  const { data: announcements } = useQuery({
    queryKey: ["myDashboardAnnouncements"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const response = await api.get(`/announcements`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    },
  });

  // 5. Fetch Holidays
  const { data: holidays } = useQuery({
    queryKey: ["myDashboardHolidays"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const response = await api.get(`/leaves/holidays`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    },
  });

  // Filter department coworkers (exclude self)
  const coworkers = employees?.filter(
    (emp: any) => emp.department?.name === currentUser?.department?.name && emp.id !== currentUser?.id
  ) || [];

  // Working-intensity series (last 30 days of own working hours)
  const { data: intensity } = useQuery({
    queryKey: ["myWorkingIntensity"],
    queryFn: async () => {
      const response = await api.get(`/attendance/intensity?scope=self&days=30`);
      return response.data;
    },
    staleTime: 2 * 60 * 1000,
  });

  // Own leave requests (for calendar dots)
  const { data: myLeaves } = useQuery({
    queryKey: ["myLeaveDates"],
    queryFn: async () => {
      const response = await api.get(`/leaves/my`).catch(() => ({ data: [] }));
      return response.data;
    },
  });
  const leaveDates = Array.isArray(myLeaves)
    ? myLeaves.flatMap((l: any) => {
        if (!l?.startDate) return [];
        const out: string[] = [];
        const s = new Date(l.startDate);
        const e = l.endDate ? new Date(l.endDate) : s;
        for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
          out.push(new Date(d).toISOString().slice(0, 10));
        }
        return out;
      })
    : [];

  // Count upcoming holidays
  const upcomingHolidaysCount = holidays?.filter((h: any) => new Date(h.date) >= new Date()).length || 0;

  // 6. Time-based Greeting
  const getGreeting = () => {
    // v3.42.4 — greeting follows IST, not the viewer's device timezone
    const currentHour = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        hourCycle: "h23",
      }).format(new Date())
    );
    if (currentHour < 12) return "Good morning";
    if (currentHour < 17) return "Good afternoon";
    return "Good evening";
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      
      {/* TOP ROW: Welcome Banner & Quick Timer Widget */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Welcome Card — compact height balanced alongside Clock Widget */}
        <div className={`${showClockIn ? "lg:col-span-2" : "lg:col-span-3"} bg-gradient-to-r from-secondary to-primary rounded-2xl p-5 sm:p-6 text-white flex flex-col justify-between shadow-sm relative overflow-hidden`}>
          <div className="relative z-10">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="bg-white/20 text-[11px] px-2.5 py-0.5 rounded-full font-medium">Employee Portal</span>
              {(currentUser as any)?.department?.branch?.name && (
                <span className="bg-white/20 text-[11px] px-2.5 py-0.5 rounded-full font-medium inline-flex items-center gap-1">
                  {(currentUser as any).department.branch.name}
                </span>
              )}
              <span className="text-[11px] text-white/80 hidden sm:inline">
                {new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              </span>
            </div>

            {/* ✅ Dynamic Greeting, Name and Organization */}
            <h1 className="text-2xl sm:text-[26px] font-bold mt-3 text-white leading-tight">
              {getGreeting()}, {currentUser?.firstName || 'Employee'}!
            </h1>

            <p className="text-white/85 mt-1.5 max-w-lg text-xs sm:text-sm">
              You are working at{" "}
              <span className="font-semibold text-white">
                {(currentUser as any)?.company?.name || (currentUser as any)?.companyName || "your organization"}
              </span>
              {(currentUser as any)?.department?.branch?.name ? (
                <>
                  {" "}· <span className="font-semibold text-white">{(currentUser as any).department.branch.name}</span> branch
                </>
              ) : null}
              . Your status today is{" "}
              <span className="font-semibold text-white">{stats?.todayStatus === 'PENDING' ? 'not clocked in' : (stats?.todayStatus || 'being updated').toLowerCase().replace('_', ' ')}</span>.
            </p>
          </div>
          <div className="mt-4 flex items-center relative z-10 flex-wrap gap-2.5">
            <div className="bg-white/15 px-3.5 py-2 rounded-xl backdrop-blur-sm min-w-[110px]">
              <p className="text-[11px] text-white/80">Monthly Attendance</p>
              <p className="text-lg font-bold text-white leading-snug">{stats?.attendancePercentage || 0}%</p>
            </div>
            <div className="bg-white/15 px-3.5 py-2 rounded-xl backdrop-blur-sm min-w-[100px]">
              <p className="text-[11px] text-white/80">Hours Today</p>
              <p className="text-lg font-bold text-white leading-snug">{formatHM(stats?.workingHours ?? 0)}</p>
            </div>
            <div className="bg-white/15 px-3.5 py-2 rounded-xl backdrop-blur-sm min-w-[100px]">
              <p className="text-[11px] text-white/80">Days Present</p>
              <p className="text-lg font-bold text-white leading-snug">{stats?.presentDays || 0}</p>
            </div>
          </div>
        </div>

        {/* Attendance Action Widget */}
        {showClockIn && (
          <div>
            <AttendanceWidget />
          </div>
        )}

      </div>

      {/* SECOND ROW: Grid Layout matching your Mockup */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column (Team & Notifications) */}
        <div className="space-y-6">
          
          {/* Your Team Card */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-foreground flex items-center">
                <Users className="w-4 h-4 mr-2 text-primary" /> Your Team
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center space-x-2">
                {coworkers.slice(0, 3).map((emp: any, index: number) => {
                  const initials = `${emp.firstName?.[0] || ""}${emp.lastName?.[0] || ""}`.toUpperCase();
                  const bgColors = [
                    "bg-primary/20 text-secondary border border-primary/10",
                    "bg-muted text-muted-foreground border border-border",
                    "bg-secondary text-primary border border-secondary",
                  ];
                  return (
                    <div
                      key={emp.id}
                      className={`w-10 h-10 rounded-full ${bgColors[index % bgColors.length]} font-bold flex items-center justify-center text-sm border-2 border-white ${
                        index > 0 ? "-ml-4" : ""
                      }`}
                      title={`${emp.firstName} ${emp.lastName}`}
                    >
                      {initials}
                    </div>
                  );
                })}
                {coworkers.length > 3 && (
                  <div className="w-10 h-10 rounded-full bg-muted text-muted-foreground font-semibold flex items-center justify-center text-xs border-2 border-white -ml-4">
                    +{coworkers.length - 3}
                  </div>
                )}
                {coworkers.length === 0 && (
                  <p className="text-xs text-muted-foreground italic">No department coworkers found.</p>
                )}
              </div>
              <p className="text-xs text-muted-foreground/60 mt-4">
                {currentUser?.department?.name || "General"} Department Members
              </p>
            </CardContent>
          </Card>

          {/* HR Chat Widget */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-foreground flex items-center">
                <MessageSquare className="w-4 h-4 mr-2 text-primary" /> HR Chat Support
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">Have questions about your payroll, leaves, or policies? Reach out directly.</p>
              <Button asChild className="w-full bg-secondary hover:bg-secondary/90 text-secondary-foreground font-bold text-xs h-9">
                <Link href="/workspace/support">Contact HR support</Link>
              </Button>
            </CardContent>
          </Card>

        </div>

        {/* Middle Column (Holidays & Leave Info) */}
        <div className="space-y-6">

          {/* ✅ Calendar with holidays & leave markers */}
          <MiniCalendar holidays={holidays || []} leaveDates={leaveDates} />

          {/* ✅ Working intensity (own hours, last 30 days) */}
          <WorkingIntensity
            series={intensity?.series || []}
            avgHours={intensity?.avgHours}
            title="My Working Intensity"
          />

          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-foreground flex items-center">
                <Calendar className="w-4 h-4 mr-2 text-primary" /> Holidays & Leaves
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 text-center">
              <div className="bg-muted/10 p-4 rounded-xl border border-border">
                <p className="text-2xl font-bold text-foreground">{upcomingHolidaysCount}</p>
                <p className="text-xs text-muted-foreground mt-1">Upcoming Holidays</p>
              </div>
              <div className="bg-muted/10 p-4 rounded-xl border border-border">
                <p className="text-2xl font-bold text-secondary">{stats?.presentDays || 0}</p>
                <p className="text-xs text-muted-foreground mt-1">Days Present</p>
              </div>
            </CardContent>
          </Card>

          {/* Last Reports Card */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-foreground flex items-center">
                <FileText className="w-4 h-4 mr-2 text-primary" /> Quick Reports
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Link href="/workspace/attendance" className="flex justify-between items-center p-2.5 bg-muted/10 hover:bg-muted/30 border border-border rounded-lg cursor-pointer text-xs font-medium text-foreground transition-colors">
                <span>Overtime Balance</span>
                <span className="text-primary font-bold">View →</span>
              </Link>
              <Link href="/workspace/leave" className="flex justify-between items-center p-2.5 bg-muted/10 hover:bg-muted/30 border border-border rounded-lg cursor-pointer text-xs font-medium text-foreground transition-colors">
                <span>Leave Summary</span>
                <span className="text-primary font-bold">View →</span>
              </Link>
              <Link href="/workspace/my-payslips" className="flex justify-between items-center p-2.5 bg-muted/10 hover:bg-muted/30 border border-border rounded-lg cursor-pointer text-xs font-medium text-foreground transition-colors">
                <span>Payslips</span>
                <span className="text-primary font-bold">View →</span>
              </Link>
            </CardContent>
          </Card>

        </div>

        {/* Right Column (Announcements) */}
        <div>
          <Card className="border-border bg-card shadow-sm h-full flex flex-col justify-between">
            <div>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-foreground flex items-center">
                  <Megaphone className="w-4 h-4 mr-2 text-primary" /> Announcements
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {announcements && announcements.length > 0 ? (
                  announcements.slice(0, 3).map((ann: any) => (
                    <div key={ann.id} className="bg-muted/10 p-4 rounded-xl border border-border space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold bg-primary/20 text-secondary px-2 py-0.5 rounded-full border border-primary/10">
                          Update
                        </span>
                        <span className="text-[10px] text-muted-foreground/60">
                          {new Date(ann.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-foreground">{ann.title}</h4>
                      <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">{ann.content}</p>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-8 text-muted-foreground/60 text-xs border border-dashed border-border rounded-xl bg-muted/10">
                    No active company announcements.
                  </div>
                )}
              </CardContent>
            </div>
            <div className="p-6 pt-0">
              <p className="text-[11px] text-muted-foreground/60 text-center font-medium">GlobizHR System v1.0</p>
            </div>
          </Card>
        </div>

      </div>

    </div>
  );
}
