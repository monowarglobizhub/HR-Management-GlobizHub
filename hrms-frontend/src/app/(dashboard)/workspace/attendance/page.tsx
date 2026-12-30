"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { attendanceApi, adminAttendanceApi } from "@/lib/api/attendance";
import api from "@/lib/api"
import { buildISTIso } from "@/lib/ist";
import { useBranchStore } from "@/store/useBranchStore";
import {
  CalendarClock,
  Clock,
  Download,
  Search,
  Users,
  UserCheck,
  UserX,
  AlertCircle,
  FileSpreadsheet,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  FileText,
  Building,
  RefreshCw,
  Plus,
  ShieldCheck,
  CalendarDays,
  Wrench,
  RotateCcw,
  MapPinned,
  Activity,
  BarChart3,
  Filter,
  Moon,
  X,
  History,
  Loader2,
  AlarmClock,
  Timer,
  Upload,
} from "lucide-react";
import { BulkImportAttendanceModal } from "@/components/attendance/BulkImportAttendanceModal";
import { EXPORT_EXCEL_BTN, EXPORT_EXCEL_OUTLINE_BTN, SECONDARY_ACTION_BTN } from "@/lib/ui-styles";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PunchLocation } from "@/components/attendance/PunchLocation";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableSkeleton } from "@/components/skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { useModulePermission } from "@/context/PermissionContext";
import { useToast } from "@/components/ToastProvider";
import { formatHM } from "@/lib/hours";
import { FieldApprovalsCard } from "@/components/dashboard/FieldApprovalsCard";
import { useViewMode } from "@/context/ViewModeContext";
import { StatCard, StatusChip, SectionCard, statsGrid, DataTableShell, th, td, btn } from "@/components/ui/kit";
import { useBulkSelection, SelectAllCheckbox, BulkActionBar } from "@/components/ui/bulk-select";
import { BarChart, CHART_COLORS } from "@/components/ui/charts";
import Link from "next/link";

// Status Badge with Apple HIG styling
const getStatusBadge = (status: string) => {
  switch (status) {
    case "PRESENT":
      return <Badge variant="success">Present</Badge>;
    case "LATE":
      return <Badge variant="warning">Late</Badge>;
    case "HALF_DAY":
      return (
        <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200">
          Half Day
        </Badge>
      );
    case "ABSENT":
      return <Badge variant="destructive">Absent</Badge>;
    case "ON_LEAVE":
      return (
        <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border-blue-200">
          On Leave
        </Badge>
      );
    // v3.25.1 — holidays and weekly-offs are NOT absences
    case "HOLIDAY":
      return (
        <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300 border-violet-200">
          Holiday
        </Badge>
      );
    case "WEEK_OFF":
      return (
        <Badge className="bg-slate-100 text-slate-700 dark:bg-slate-800/60 dark:text-slate-300 border-slate-200">
          Week Off
        </Badge>
      );
    case "SHIFT_GIVEN":
      return <Badge variant="secondary">Shift Given</Badge>;
    case "PROXY_SHIFT_SWAP":
      return <Badge variant="default">Proxy Present</Badge>;
    case "PENDING":
      return (
        <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200">
          Pending approval
        </Badge>
      );
    case "REJECTED":
      return <Badge variant="destructive">Rejected</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
};

const getVerificationBadge = (method?: string | null) => {
  if (!method || method === "NONE") return null;
  switch (method) {
    case "GPS":
      return (
        <span className="inline-flex items-center text-[11px] font-medium text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-200">
          GPS Verified
        </span>
      );
    case "WIFI_IP":
      return (
        <span className="inline-flex items-center text-[11px] font-medium text-blue-700 bg-blue-50 dark:bg-blue-950/40 dark:text-blue-400 px-2 py-0.5 rounded-full border border-blue-200">
          Office Wi-Fi
        </span>
      );
    case "AUTO_CLOCKOUT":
      return (
        <span className="inline-flex items-center text-[11px] font-medium text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-400 px-2 py-0.5 rounded-full border border-amber-200">
          Auto out (shift end)
        </span>
      );
    case "MANUAL_CORRECTION":
      return (
        <span className="inline-flex items-center text-[11px] font-medium text-purple-700 bg-purple-50 dark:bg-purple-950/40 dark:text-purple-400 px-2 py-0.5 rounded-full border border-purple-200">
          Regularized
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center text-[11px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
          {method}
        </span>
      );
  }
};

// Clock punch times render as h:mm AM/PM in the viewer's (tenant) timezone.
// No punch (absent / leave / not yet clocked out) reads as "—".
const formatTime = (dateString?: string | null) => {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

// ── Tenant timezone helpers (IST) ────────────────────────────────────────────
// The tenant operates in Asia/Kolkata. A UTC-based `toISOString().split("T")[0]`
// shows the previous day between 00:00–05:30 IST, so every "today" default and
// displayed record date is derived in the tenant timezone instead.
const TENANT_TZ = "Asia/Kolkata";

/** Current instant formatted as YYYY-MM-DD in the tenant timezone (IST). */
const getTenantToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TENANT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

/** Record date rendered in the tenant timezone, e.g. "Fri, Dec 12". */
const formatTenantDate = (dateString?: string | null) => {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    timeZone: TENANT_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
};

/** Break minutes column value: 45 → "45m", 100 → "1h 40m", 0/null → "—". */
const formatBreakMinutes = (minutes?: number | null) => {
  const m = Math.max(0, Math.round(Number(minutes ?? 0)));
  if (!m) return "—";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h ? (rem ? `${h}h ${rem}m` : `${h}h`) : `${m}m`;
};

export default function AttendanceHubPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canEdit = useModulePermission("attendance", "edit");
  const canView = useModulePermission("attendance", "view");
  const { user, activeRole, isViewAsUser } = useViewMode();
  const searchParams = useSearchParams();

  // Strictly respect "User View" toggle & authoritative roles:
  // Plain EMPLOYEEs NEVER see Company Register / Pending Approvals / exports
  // (even if viewing My Attendance). Only management roles, branch heads, or
  // users switched OFF User View with explicit admin attendance access do.
  const roleKey = isViewAsUser ? "EMPLOYEE" : String(activeRole || user?.role || "");
  const effectiveRoles = isViewAsUser
    ? ["EMPLOYEE"]
    : Array.from(
        new Set([
          ...(roleKey ? [roleKey] : []),
          ...(Array.isArray((user as any)?.extraRoles) ? (user as any).extraRoles : []),
          ...(Array.isArray((user as any)?.effectiveRoles) ? (user as any).effectiveRoles : []),
        ]),
      );
  const isManagementRole = effectiveRoles.some((r) =>
    ["HR_HEAD", "OWNER", "SUPER_ADMIN", "MANAGER"].includes(String(r)),
  );
  const isBranchHead = !isViewAsUser && Boolean((user as any)?.isBranchHead);
  const isPrivileged = isManagementRole || isBranchHead;

  // FIELD / DEPUTATION APPROVALS: visible to HR Heads / Owners / Super Admins
  // and Managers (the backend scopes Managers to the department they head).
  const canReviewFieldAttendance = isPrivileged && isManagementRole;

  // Tabs state — sync to "register" once permissions resolve, AND reset back
  // to "personal" immediately if the user switches to User View / lacks access.
  const [activeTab, setActiveTab] = useState(isPrivileged ? "register" : "personal");
  const tabAutoSyncedRef = useRef(false);
  useEffect(() => {
    if (!isPrivileged && activeTab !== "personal") {
      setActiveTab("personal");
      tabAutoSyncedRef.current = false;
      return;
    }
    if (isPrivileged && !tabAutoSyncedRef.current && !searchParams.get("tab")) {
      tabAutoSyncedRef.current = true;
      setActiveTab("register");
    }
  }, [isPrivileged, activeTab, searchParams]);

  // Company Register Filters
  const [selectedDate, setSelectedDate] = useState<string>(getTenantToday());
  const [selectedDepartment, setSelectedDepartment] = useState<string>("");
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const [searchTerm, setSearchTerm] = useState<string>("");

  // CROSS-LINK from Schedules ("On Shift Now" → "View attendance"):
  // /workspace/attendance?date=YYYY-MM-DD&shift=<shiftId> opens the register
  // on that day prefilters to the employees assigned that shift (client-side
  // filter of the loaded rows) and highlights them.
  const [shiftFilter, setShiftFilter] = useState<string>("");
  useEffect(() => {
    const dateParam = searchParams.get("date");
    if (dateParam) setSelectedDate(dateParam);
    setShiftFilter(searchParams.get("shift") || "");
  }, [searchParams]);

  // Regularization Dialog State
  const [isRegularizeOpen, setIsRegularizeOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [regularizeDate, setRegularizeDate] = useState(getTenantToday());
  const [requestedCheckIn, setRequestedCheckIn] = useState("09:00");
  const [requestedCheckOut, setRequestedCheckOut] = useState("18:00");
  const [regularizeReason, setRegularizeReason] = useState("");
  // v3.40.5 — typed timing requests
  const [correctionType, setCorrectionType] = useState<
    "CHECK_IN_OUT" | "LATE_ARRIVAL" | "EARLY_LEAVE" | "OUT_PERMISSION" | "HOLIDAY_WORK"
  >("CHECK_IN_OUT");
  const [permissionFrom, setPermissionFrom] = useState("14:00");
  const [permissionTo, setPermissionTo] = useState("16:00");
  const [regularizeError, setRegularizeError] = useState("");
  const [regularizeSuccess, setRegularizeSuccess] = useState("");

  // Admin Fix / Re-issue Clock state
  const [fixRecord, setFixRecord] = useState<any>(null);
  const [fixCheckIn, setFixCheckIn] = useState("09:00");
  const [fixCheckOut, setFixCheckOut] = useState("18:00");
  const [fixStatus, setFixStatus] = useState("AUTO");
  const [fixReason, setFixReason] = useState("");
  const [fixError, setFixError] = useState("");
  const [reissueRecord, setReissueRecord] = useState<any>(null);
  const [reissueReason, setReissueReason] = useState("");
  const [reissueError, setReissueError] = useState("");
  // v3.42.3 — bulk re-issue dialog: all active employees or the selected set
  const [bulkReissue, setBulkReissue] = useState<
    { scope: "all" } | { scope: "selected"; ids: string[] } | null
  >(null);
  const [bulkReason, setBulkReason] = useState("");
  const [bulkError, setBulkError] = useState("");

  // Correction audit trail (History) dialog state
  const [historyRecord, setHistoryRecord] = useState<any>(null);
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Fix dialog mode: "replace" = admin manual set (POST /attendance/admin/manual),
  // "edit" = in-place edit of the existing record (PATCH /attendance/admin/records/:id)
  const [fixMode, setFixMode] = useState<"replace" | "edit">("replace");

  // 1. Fetch Personal Attendance History (My Attendance)
  const {
    data: personalHistory,
    isLoading: personalLoading,
    error: personalError,
  } = useQuery({
    queryKey: ["attendanceHistory"],
    queryFn: attendanceApi.getMyHistory,
  });

  // 2. Fetch Personal Dashboard Stats (My Attendance)
  const { data: myStats } = useQuery({
    queryKey: ["myDashboardStats"],
    queryFn: attendanceApi.getMyStats,
  });

  // 3. Fetch Company Attendance Register (Admin / HR). The navbar branch
  // selector (HeaderBranchControl → useBranchStore) drives the scope: changing
  // branch changes the queryKey → refetch with branchId (v3.20.1 fix — the
  // page previously ignored the selector entirely).
  const { selectedBranchId } = useBranchStore();
  const {
    data: companyData,
    isLoading: registerLoading,
    refetch: refetchRegister,
  } = useQuery({
    queryKey: [
      "companyAttendanceRecords",
      selectedDate,
      selectedDepartment,
      selectedStatus,
      searchTerm,
      selectedBranchId,
    ],
    queryFn: () =>
      attendanceApi.getCompanyRecords({
        date: selectedDate,
        departmentId: selectedDepartment || undefined,
        branchId: selectedBranchId !== "all" ? selectedBranchId : undefined,
        status: selectedStatus !== "ALL" ? selectedStatus : undefined,
        search: searchTerm || undefined,
      }),
    enabled: isPrivileged,
  });

  // 3a'. Real department list for the filter dropdown — ids as values so the
  // backend FK filter matches (v3.20.1 fix: the dropdown previously sent the
  // department NAME as departmentId, wiping the register).
  const { data: deptList = [] } = useQuery({
    queryKey: ["organizationDepartments"],
    queryFn: async () => {
      try {
        return ((await api.get("/organization/departments")).data) || [];
      } catch {
        return [];
      }
    },
    enabled: isPrivileged,
  });

  // 3b. "On duty now" totals from the schedules live roster (CEO cross-link:
  // shift management and attendance correlate). Fails soft when the viewer
  // lacks schedule.view permission — the tile simply shows "—".
  const { data: onShiftNow } = useQuery({
    queryKey: ["onShiftNowTotals"],
    queryFn: async () => {
      try {
        return await attendanceApi.getOnShiftNow();
      } catch {
        return null;
      }
    },
    enabled: isPrivileged,
    refetchInterval: 60000,
    staleTime: 30000,
  });

  // 3c. Per-day attendance intensity (last 14 days) for the insight strip
  // chart — attendance % per day = (present + late) ÷ records marked.
  const { data: intensity } = useQuery({
    queryKey: ["attendanceIntensity", 14],
    queryFn: () =>
      attendanceApi.getWorkingIntensity({ scope: "company", days: 14 }),
    enabled: isPrivileged,
    retry: false,
  });

  // 3d. v3.18.0 — Monthly late-coming summary (admin): GET /attendance/late-summary
  // ?month=&year= → [{ employeeId, employeeName, employeeCode, lateDays,
  // totalLateMinutes, worstLateMinutes }]. Month/year follow the register's
  // selected date. Fails soft — the card shows an "unavailable" note instead.
  const lateMonth = Number(selectedDate.slice(5, 7));
  const lateYear = Number(selectedDate.slice(0, 4));
  const { data: lateSummary, isLoading: lateSummaryLoading } = useQuery({
    queryKey: ["attendanceLateSummary", lateMonth, lateYear],
    queryFn: async () => {
      try {
        const data = await attendanceApi.getLateSummary(lateMonth, lateYear);
        return Array.isArray(data) ? data : [];
      } catch {
        return null;
      }
    },
    enabled: isPrivileged,
  });

  const lateRows: any[] = Array.isArray(lateSummary) ? lateSummary : [];
  const lateTotals = {
    days: lateRows.reduce((s, r) => s + (Number(r.lateDays) || 0), 0),
    minutes: lateRows.reduce((s, r) => s + (Number(r.totalLateMinutes) || 0), 0),
    repeatOffenders: lateRows.filter((r) => (Number(r.lateDays) || 0) >= 3).length,
  };

  // 4. Regularization Mutation
  const regularizeMutation = useMutation({
    mutationFn: async (payload: {
      date: string;
      requestedCheckIn?: string;
      requestedCheckOut?: string;
      type?: string;
      fromTime?: string;
      toTime?: string;
      reason: string;
    }) => attendanceApi.requestCorrection(payload),
    onSuccess: () => {
      setRegularizeSuccess("Regularization request submitted successfully!");
      setRegularizeError("");
      queryClient.invalidateQueries({ queryKey: ["attendanceHistory"] });
      queryClient.invalidateQueries({ queryKey: ["pendingCorrections"] });
      setTimeout(() => {
        setIsRegularizeOpen(false);
        setRegularizeSuccess("");
        setRegularizeReason("");
      }, 1500);
    },
    onError: (err: any) => {
      setRegularizeError(
        err.response?.data?.message || "Failed to submit regularization request."
      );
    },
  });

  const handleRegularizeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRegularizeError("");
    setRegularizeSuccess("");

    if (!regularizeReason.trim()) {
      setRegularizeError("Please provide a reason for the attendance correction.");
      return;
    }

    // v3.40.5 — build the ISO payload per request type
    // v3.42.2 — every wall-clock time now carries an explicit +05:30 offset
    // (buildISTIso). Offset-less ISO strings are parsed as SERVER-local (UTC
    // in deployment), which shifted every regularization by -5:30: the user
    // set 10:00 and the approval list showed 3:30 PM. This is that fix.
    const checkInIso = requestedCheckIn
      ? buildISTIso(regularizeDate, requestedCheckIn)
      : undefined;
    const checkOutIso = requestedCheckOut
      ? buildISTIso(regularizeDate, requestedCheckOut)
      : undefined;
    const fromIso = buildISTIso(regularizeDate, permissionFrom);
    const toIso = buildISTIso(regularizeDate, permissionTo);

    const payload: {
      date: string;
      requestedCheckIn?: string;
      requestedCheckOut?: string;
      type?: string;
      fromTime?: string;
      toTime?: string;
      reason: string;
    } = { date: regularizeDate, reason: regularizeReason.trim() };

    if (correctionType === "CHECK_IN_OUT") {
      payload.type = "CHECK_IN_OUT";
      payload.requestedCheckIn = checkInIso;
      payload.requestedCheckOut = checkOutIso;
    } else if (correctionType === "HOLIDAY_WORK") {
      // v3.25.1 — work-on-holiday permission request: date + reason only.
      payload.type = "HOLIDAY_WORK";
    } else if (correctionType === "LATE_ARRIVAL") {
      payload.type = "LATE_ARRIVAL";
      payload.requestedCheckIn = checkInIso;
    } else if (correctionType === "EARLY_LEAVE") {
      payload.type = "EARLY_LEAVE";
      payload.requestedCheckOut = checkOutIso;
    } else {
      if (permissionTo <= permissionFrom) {
        setRegularizeError("The away window must end after it starts.");
        return;
      }
      payload.type = "OUT_PERMISSION";
      payload.fromTime = fromIso;
      payload.toTime = toIso;
    }

    regularizeMutation.mutate(payload);
  };

  // Admin: set attendance for one employee (create or replace the day's record)
  const fixMutation = useMutation({
    mutationFn: async (payload: {
      employeeId: string;
      date: string;
      checkInTime?: string;
      checkOutTime?: string;
      status?: string;
      reason: string;
    }) => adminAttendanceApi.setAttendance(payload),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["companyAttendanceRecords"] });
      setFixError("");
      setFixRecord(null);
      setFixReason("");
      toast({
        title: "Attendance corrected",
        description: data?.message || "The record was updated.",
        variant: "success",
      });
    },
    onError: (err: any) => {
      setFixError(
        err.response?.data?.message || "Failed to update attendance."
      );
    },
  });

  // Admin: re-issue (void) an employee's clock for the selected day
  const reissueMutation = useMutation({
    mutationFn: async (payload: {
      employeeId: string;
      date: string;
      reason: string;
    }) => adminAttendanceApi.reissueClock(payload),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["companyAttendanceRecords"] });
      setReissueError("");
      setReissueRecord(null);
      setReissueReason("");
      toast({
        title: "Clock re-issued",
        description: data?.message || "The employee can now clock in again.",
        variant: "success",
      });
    },
    onError: (err: any) => {
      setReissueError(
        err.response?.data?.message || "Failed to re-issue clock."
      );
    },
  });

  // v3.42.3 — bulk re-issue (POST /attendance/admin/reissue-clock-bulk):
  // voids the stuck clock for every selected employee — or ALL active
  // employees — in one call. Per-employee results come back in data.results.
  const bulkReissueMutation = useMutation({
    mutationFn: async () => {
      if (!bulkReissue) throw new Error("Nothing selected");
      return bulkReissue.scope === "all"
        ? adminAttendanceApi.reissueClockBulk({
            all: true,
            date: selectedDate,
            reason: bulkReason.trim(),
          })
        : adminAttendanceApi.reissueClockBulk({
            employeeIds: bulkReissue.ids,
            date: selectedDate,
            reason: bulkReason.trim(),
          });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["companyAttendanceRecords"] });
      setBulkReissue(null);
      setBulkReason("");
      toast({
        title: "Bulk re-issue complete",
        description:
          data?.message || "The affected employees can clock in again.",
        variant: "success",
      });
    },
    onError: (err: any) => {
      setBulkError(
        err.response?.data?.message || "Bulk re-issue failed."
      );
    },
  });

  function handleBulkReissueSubmit() {
    setBulkError("");
    if (!bulkReason.trim()) {
      setBulkError("Please enter the reason for re-issuing the clocks.");
      return;
    }
    const scopeLabel =
      bulkReissue?.scope === "all"
        ? "ALL active employees"
        : `${bulkReissue && "ids" in bulkReissue ? bulkReissue.ids.length : 0} selected employee(s)`;
    if (
      !window.confirm(
        `Void the ${selectedDate} clock records for ${scopeLabel}? They can immediately clock in again. This is audit-logged.`
      )
    )
      return;
    bulkReissueMutation.mutate();
  }

  // Admin: in-place edit of an existing attendance record (PATCH /attendance/admin/records/:id)
  const editFixMutation = useMutation({
    mutationFn: async (payload: {
      id: string;
      checkInTime?: string;
      checkOutTime?: string;
      status?: string;
      reason: string;
    }) =>
      adminAttendanceApi.updateAttendance(payload.id, {
        checkInTime: payload.checkInTime,
        checkOutTime: payload.checkOutTime,
        status: payload.status,
        reason: payload.reason,
      }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["companyAttendanceRecords"] });
      setFixError("");
      setFixRecord(null);
      setFixReason("");
      setFixMode("replace");
      toast({
        title: "Record edited",
        description: data?.message || "The attendance record was updated in place.",
        variant: "success",
      });
    },
    onError: (err: any) => {
      setFixError(
        err.response?.data?.message || "Failed to edit the attendance record."
      );
    },
  });

  // Admin: correction audit trail for one employee (GET /attendance/admin/audit/:employeeId)
  const openHistory = async (record: any) => {
    setHistoryRecord(record);
    setHistoryRows([]);
    setHistoryLoading(true);
    try {
      const d: any = await adminAttendanceApi.auditTrail(record.employeeId);
      setHistoryRows(Array.isArray(d) ? d : d?.entries ?? d?.items ?? d?.data ?? []);
    } catch (err: any) {
      toast({
        title: "Could not load audit trail",
        description: err?.response?.data?.message ?? err?.message,
        variant: "destructive",
      });
    } finally {
      setHistoryLoading(false);
    }
  };

  const openFixDialog = (record: any) => {
    setFixError("");
    setFixRecord(record);
    setFixStatus("AUTO");
    setFixReason("");
    setFixMode("replace");
    setFixCheckIn(
      record.checkInTime
        ? new Date(record.checkInTime).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : "09:00"
    );
    setFixCheckOut(
      record.checkOutTime
        ? new Date(record.checkOutTime).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : "18:00"
    );
  };

  const handleFixSubmit = () => {
    setFixError("");
    if (!fixReason.trim()) {
      setFixError("A reason is required (stored on the audit trail).");
      return;
    }
    const checkInIso = fixCheckIn
      ? buildISTIso(selectedDate, fixCheckIn)
      : undefined;
    const checkOutIso = fixCheckOut
      ? buildISTIso(selectedDate, fixCheckOut)
      : undefined;
    const common = {
      checkInTime: fixStatus === "ABSENT" || fixStatus === "ON_LEAVE" ? undefined : checkInIso,
      checkOutTime: fixStatus === "ABSENT" || fixStatus === "ON_LEAVE" ? undefined : checkOutIso,
      status: fixStatus === "AUTO" ? undefined : fixStatus,
      reason: fixReason.trim(),
    };
    if (fixMode === "edit" && fixRecord?.id && !String(fixRecord.id).startsWith("virt-")) {
      editFixMutation.mutate({ id: String(fixRecord.id), ...common });
    } else {
      fixMutation.mutate({
        employeeId: fixRecord.employeeId,
        date: selectedDate,
        ...common,
      });
    }
  };

  const handleReissueSubmit = () => {
    setReissueError("");
    if (!reissueReason.trim()) {
      setReissueError("Please enter the reason for re-issuing the clock.");
      return;
    }
    reissueMutation.mutate({
      employeeId: reissueRecord.employeeId,
      date: selectedDate,
      reason: reissueReason.trim(),
    });
  };

  // 5. Export Company Register to CSV
  const handleExportCsv = async () => {
    try {
      const blob = await attendanceApi.exportAttendanceCsv({
        date: selectedDate,
        departmentId: selectedDepartment || undefined,
        branchId: selectedBranchId !== "all" ? selectedBranchId : undefined,
        status: selectedStatus !== "ALL" ? selectedStatus : undefined,
        search: searchTerm || undefined,
      });
      const url = window.URL.createObjectURL(new Blob([blob]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `attendance_register_${selectedDate}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export failed", err);
    }
  };

  // 5b. Export the monthly attendance workbook (Excel) for the register's
  // month — GET /attendance/report-xlsx?month=&year= streamed as a Blob.
  const [exportingExcel, setExportingExcel] = useState(false);
  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const month = Number(selectedDate.slice(5, 7));
      const year = Number(selectedDate.slice(0, 4));
      const res = await adminAttendanceApi.getReportXlsx(month, year);
      const monthName = new Date(year, month - 1, 1).toLocaleString("en-US", {
        month: "long",
      });
      const url = window.URL.createObjectURL(
        new Blob([res.data], {
          type:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `Attendance-${monthName}-${year}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({
        title: "Excel export failed",
        description:
          err?.response?.status === 404
            ? "The monthly workbook service is not available yet."
            : err?.response?.data?.message ||
              "Could not download the attendance Excel report.",
        variant: "destructive",
      });
      console.error("Excel export failed", err);
    } finally {
      setExportingExcel(false);
    }
  };

  // Date stepper
  const handleStepDay = (days: number) => {
    const current = new Date(selectedDate);
    current.setDate(current.getDate() + days);
    setSelectedDate(current.toISOString().split("T")[0]);
  };

  // Department filter options come from the org department list (stable —
  // not derived from the current register rows, which collapse once filtered).
  const departments = deptList;

  // ── Shift-aware register derivation ────────────────────────────────────────
  // Client-side prefilter for the ?shift=<shiftId> cross-link: rows carry the
  // employee's assigned shift for the day (shiftId / shiftName / shiftTime
  // joined from the Schedule roster by the backend).
  const allRecords: any[] = companyData?.records || [];
  const filteredRecords = shiftFilter
    ? allRecords.filter((r) => r.shiftId === shiftFilter)
    : allRecords;
  const activeShiftRecord = shiftFilter
    ? allRecords.find((r: any) => r.shiftId === shiftFilter)
    : null;
  const activeShiftName = activeShiftRecord?.shiftName || "selected shift";
  const activeShiftTime = activeShiftRecord?.shiftTime || null;

  // ── Bulk selection (mark-all + bulk export) over the VISIBLE register rows.
  // Keyed on employeeId (stable per employee) with a record-id fallback.
  const visibleRegisterIds = useMemo(
    () => filteredRecords.map((r: any) => String(r.employeeId || r.id)),
    [filteredRecords]
  );
  const registerBulk = useBulkSelection(visibleRegisterIds);

  // Attendance % by day for the insight strip (present + late ÷ marked).
  const attendanceSeries = ((intensity?.series as any[]) || [])
    .slice(-14)
    .filter((d) => (d.present || 0) + (d.late || 0) + (d.absent || 0) > 0)
    .map((d) => ({
      label: `${Number(d.date.slice(8, 10))}/${Number(d.date.slice(5, 7))}`,
      value: Math.round(
        ((d.present + d.late) / (d.present + d.late + d.absent)) * 100
      ),
    }));

  return (
    <div className="max-w-[1300px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border/40 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight flex items-center gap-2">
            <Clock className="w-7 h-7 text-primary" />
            Time & Attendance
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Enterprise daily muster roll, personal check-ins, and regularization workflow.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCorrectionType("CHECK_IN_OUT");
              setIsRegularizeOpen(true);
            }}
            className={SECONDARY_ACTION_BTN}
          >
            <CalendarDays className="w-4 h-4 text-primary" />
            Request Regularization
          </button>

          {isPrivileged && (
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className={SECONDARY_ACTION_BTN}
              title="Bulk import historical attendance from Excel or CSV with column mapping"
            >
              <Upload className="w-4 h-4 text-emerald-600" />
              Import Attendance
            </button>
          )}

          {isPrivileged && (
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel}
              className={EXPORT_EXCEL_OUTLINE_BTN}
              title={`Download the monthly attendance workbook for ${new Date(
                Number(selectedDate.slice(0, 4)),
                Number(selectedDate.slice(5, 7)) - 1,
                1
              ).toLocaleString("en-US", { month: "long", year: "numeric" })}`}
            >
              {exportingExcel ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              Export Excel
            </button>
          )}

          {isPrivileged && (
            <button
              type="button"
              onClick={handleExportCsv}
              className={EXPORT_EXCEL_BTN}
            >
              <Download className="w-4 h-4" />
              Export Register (.csv)
            </button>
          )}
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-muted/60 p-1 rounded-xl">
          {isPrivileged && (
            <TabsTrigger value="register" className="flex items-center gap-2 rounded-lg font-medium text-sm">
              <Users className="w-4 h-4" />
              Company Register
            </TabsTrigger>
          )}
          <TabsTrigger value="personal" className="flex items-center gap-2 rounded-lg font-medium text-sm">
            <CalendarClock className="w-4 h-4" />
            My Attendance
          </TabsTrigger>
          {isPrivileged && (
            <TabsTrigger value="approvals" className="flex items-center gap-2 rounded-lg font-medium text-sm">
              <ShieldCheck className="w-4 h-4" />
              Pending Approvals
            </TabsTrigger>
          )}
          {canReviewFieldAttendance && (
            <TabsTrigger value="field-approvals" className="flex items-center gap-2 rounded-lg font-medium text-sm">
              <MapPinned className="w-4 h-4" />
              Field Approvals
            </TabsTrigger>
          )}
        </TabsList>

        {/* ========================================================================= */}
        {/* TAB 1: COMPANY REGISTER (ENTERPRISE MUSTER ROLL) */}
        {/* ========================================================================= */}
        {isPrivileged && (
          <TabsContent value="register" className="space-y-6">
            {/* SHIFT ↔ ATTENDANCE INSIGHT STRIP (CEO cross-link): live roster
                totals from /schedules/on-shift-now + attendance % by day. */}
            <SectionCard
              title="Shift & attendance insights"
              icon={BarChart3}
              subtitle="Today's shift roster and attendance, connected live — late arrivals are measured against each employee's assigned shift start"
            >
              <div className={statsGrid}>
                <StatCard
                  label="Present today"
                  value={companyData?.stats?.present ?? "—"}
                  hint="incl. late & proxy clock-ins"
                  icon={UserCheck}
                  tone="emerald"
                />
                <StatCard
                  label="Absent"
                  value={companyData?.stats?.absent ?? "—"}
                  hint="no clock-in record for the day"
                  icon={UserX}
                  tone="rose"
                />
                <StatCard
                  label="Late arrivals"
                  value={companyData?.stats?.late ?? "—"}
                  hint="checked in past shift start + grace"
                  icon={AlertCircle}
                  tone="amber"
                />
                <StatCard
                  label="On duty now"
                  value={onShiftNow ? onShiftNow.totalOnDutyEmployees : "—"}
                  hint={
                    onShiftNow
                      ? `across ${onShiftNow.totalShifts} scheduled shift${onShiftNow.totalShifts === 1 ? "" : "s"}`
                      : "from the live shift roster"
                  }
                  icon={Activity}
                  tone="indigo"
                />
              </div>
              {attendanceSeries.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-700">
                      Attendance % by day (last 14 active days)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      (present + late) ÷ records marked
                    </p>
                  </div>
                  <BarChart
                    data={attendanceSeries}
                    height={110}
                    color={CHART_COLORS[1]}
                    format={(n: number) => `${n}%`}
                  />
                </div>
              )}
            </SectionCard>

            {/* v3.18.0 — LATE COMING MONTH SUMMARY (admin view) */}
            <SectionCard
              title="Late coming"
              subtitle={`Monthly summary for ${new Date(lateYear, lateMonth - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" })} — lateness is measured against each employee's shift start`}
              icon={AlarmClock}
            >
              {lateSummaryLoading ? (
                <div className="flex items-center justify-center py-6 text-sm text-slate-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading late-coming summary…
                </div>
              ) : lateRows.length === 0 ? (
                <div className="py-6 text-center">
                  <AlarmClock className="mx-auto mb-2 h-9 w-9 text-slate-300" />
                  <p className="text-sm font-semibold text-slate-700">
                    {lateSummary === null
                      ? "Late-coming summary is unavailable right now"
                      : "No late arrivals recorded this month"}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {lateSummary === null
                      ? "The summary service did not respond — try again shortly."
                      : "On-time starts across the register month — nothing to review."}
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <StatCard
                      label="Total late days"
                      value={lateTotals.days}
                      hint="sum across all employees"
                      icon={AlarmClock}
                      tone="amber"
                    />
                    <StatCard
                      label="Total late minutes"
                      value={lateTotals.minutes}
                      hint="minutes past shift start"
                      icon={Timer}
                      tone="rose"
                    />
                    <StatCard
                      label="Late ≥ 3 days"
                      value={lateTotals.repeatOffenders}
                      hint="employees to watch this month"
                      icon={Users}
                      tone="indigo"
                    />
                  </div>
                  <div className="mt-4">
                    <DataTableShell>
                      <thead>
                        <tr>
                          <th className={th}>Employee</th>
                          <th className={th}>Code</th>
                          <th className={`${th} text-right`}>Late Days</th>
                          <th className={`${th} text-right`}>Total Minutes</th>
                          <th className={`${th} text-right`}>Worst</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lateRows.map((row: any) => (
                          <tr key={row.employeeId} className="hover:bg-slate-50/70">
                            <td className={`${td} font-semibold text-slate-900`}>
                              {row.employeeName || "—"}
                            </td>
                            <td className={`${td} font-mono text-xs text-slate-500`}>
                              {row.employeeCode || "—"}
                            </td>
                            <td className={`${td} text-right tabular-nums`}>
                              <span
                                className={
                                  (Number(row.lateDays) || 0) >= 3
                                    ? "font-bold text-amber-700"
                                    : "text-slate-700"
                                }
                              >
                                {row.lateDays ?? 0}
                              </span>
                            </td>
                            <td className={`${td} text-right tabular-nums`}>{row.totalLateMinutes ?? 0}</td>
                            <td className={`${td} text-right tabular-nums text-rose-600`}>
                              {row.worstLateMinutes ?? 0}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </DataTableShell>
                  </div>
                </>
              )}
            </SectionCard>

            {/* KPI Cards Row */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <Card className="bg-card shadow-sm border-border/60">
                <CardContent className="p-4">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Total Staff
                  </span>
                  <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">
                    {companyData?.stats?.total ?? "--"}
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border/60">
                <CardContent className="p-4">
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                    Present
                  </span>
                  <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                    {companyData?.stats?.present ?? "--"}
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border/60">
                <CardContent className="p-4">
                  <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                    Late
                  </span>
                  <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                    {companyData?.stats?.late ?? "--"}
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border/60">
                <CardContent className="p-4">
                  <span className="text-xs font-semibold text-orange-600 dark:text-orange-400 uppercase tracking-wider">
                    Half-Day
                  </span>
                  <p className="text-2xl font-bold text-orange-600 dark:text-orange-400 mt-1 tabular-nums">
                    {companyData?.stats?.halfDay ?? "--"}
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border/60">
                <CardContent className="p-4">
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider">
                    Absent
                  </span>
                  <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                    {companyData?.stats?.absent ?? "--"}
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border/60">
                <CardContent className="p-4">
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
                    On Leave
                  </span>
                  <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                    {companyData?.stats?.onLeave ?? "--"}
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Filter Bar */}
            <Card className="shadow-sm border-border/60">
              <CardContent className="p-4 space-y-4 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4">
                {/* Date Stepper */}
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => handleStepDay(-1)}
                    className="h-9 w-9 shrink-0"
                    title="Previous Day"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>

                  <Input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="h-9 w-40 text-sm font-medium tabular-nums"
                  />

                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => handleStepDay(1)}
                    className="h-9 w-9 shrink-0"
                    title="Next Day"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedDate(getTenantToday())}
                    className="text-xs text-primary font-medium"
                  >
                    Today
                  </Button>

                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs text-amber-700 border-amber-200 hover:bg-amber-50"
                      onClick={() => {
                        setBulkReason("");
                        setBulkError("");
                        setBulkReissue({ scope: "all" });
                      }}
                      title="Mass reset: void today's clock for EVERY active employee (they can punch again immediately)"
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1" /> Re-issue All
                    </Button>
                  )}
                </div>

                {/* Search & Select Filters */}
                <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-2xl justify-end">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search member, code, or email..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-8 h-9 text-sm"
                    />
                  </div>

                  <select
                    value={selectedDepartment}
                    onChange={(e) => setSelectedDepartment(e.target.value)}
                    className="h-9 px-3 rounded-md border border-input bg-background text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="">All Departments</option>
                    {departments.map((dept: any) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    className="h-9 px-3 rounded-md border border-input bg-background text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PRESENT">Present</option>
                    <option value="LATE">Late</option>
                    <option value="HALF_DAY">Half-Day</option>
                    <option value="ABSENT">Absent</option>
                    <option value="ON_LEAVE">On Leave</option>
                    {/* v3.25.1 — rest days are filterable, not absences */}
                    <option value="HOLIDAY">Holiday</option>
                    <option value="WEEK_OFF">Week Off</option>
                    <option value="PENDING">Pending Approval (Field)</option>
                  </select>

                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => refetchRegister()}
                    className="h-9 w-9 shrink-0"
                    title="Refresh Data"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* SHIFT FILTER BANNER (cross-link from Schedules "On Shift Now") */}
            {shiftFilter && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs text-indigo-900">
                  <Filter className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Showing attendance for shift{" "}
                    <strong className="font-semibold">{activeShiftName}</strong>
                    {activeShiftTime ? (
                      <span className="tabular-nums"> · {activeShiftTime}</span>
                    ) : null}{" "}
                    — {filteredRecords.length} employee
                    {filteredRecords.length === 1 ? "" : "s"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShiftFilter("")}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <X className="h-3 w-3" />
                  Show all shifts
                </button>
              </div>
            )}

            {/* Daily Register Table */}
            <Card className="shadow-sm border-border/60">
              <CardContent className="p-0">
                {registerLoading ? (
                  <div className="p-4">
                    <TableSkeleton
                      rowCount={8}
                      columnCount={7}
                      showSearch={false}
                      showAvatar={true}
                    />
                  </div>
                ) : companyData?.records?.length === 0 || (shiftFilter && filteredRecords.length === 0) ? (
                  <EmptyState
                    icon={shiftFilter ? Filter : Users}
                    title={shiftFilter ? "No Employees On This Shift" : "No Attendance Records"}
                    description={
                      shiftFilter
                        ? "No employees are assigned to this shift on the selected date, or they are outside the current filters."
                        : "No employees matched your current date or filter criteria."
                    }
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <Table className="min-w-[1080px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10">
                            <SelectAllCheckbox
                              checked={registerBulk.isAllSelected}
                              indeterminate={
                                registerBulk.count > 0 && !registerBulk.isAllSelected
                              }
                              onChange={registerBulk.toggleAll}
                              label="Select all visible employees"
                            />
                          </TableHead>
                          <TableHead>Employee</TableHead>
                          <TableHead>Department & Role</TableHead>
                          <TableHead>Branch</TableHead>
                          <TableHead>Assigned Shift</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Clock In</TableHead>
                          <TableHead>Clock Out</TableHead>
                          <TableHead>Location</TableHead>
                          <TableHead>Work Hours</TableHead>
                          <TableHead>Overtime</TableHead>
                          <TableHead>Break</TableHead>
                          <TableHead>Verification</TableHead>
                          {canEdit && <TableHead className="text-right">Actions</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredRecords.map((record: any) => (
                          <TableRow
                            key={record.id}
                            className={
                              shiftFilter && record.shiftId === shiftFilter
                                ? "bg-indigo-50/50 hover:bg-indigo-50"
                                : "hover:bg-muted/40"
                            }
                          >
                            {/* Bulk select */}
                            <TableCell>
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-indigo-600 cursor-pointer"
                                checked={registerBulk.isSelected(
                                  String(record.employeeId || record.id)
                                )}
                                onChange={() =>
                                  registerBulk.toggle(
                                    String(record.employeeId || record.id)
                                  )
                                }
                                aria-label={`Select ${record.name}`}
                              />
                            </TableCell>

                            {/* Employee Info */}
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                                  {record.name
                                    ?.split(" ")
                                    .map((n: string) => n[0])
                                    .join("")
                                    .substring(0, 2)
                                    .toUpperCase() || "EM"}
                                </div>
                                <div className="truncate">
                                  <Link
                                    href={`/workspace/employees/${record.employeeId}`}
                                    className="font-semibold text-foreground text-sm leading-tight hover:text-primary hover:underline transition-colors"
                                    title={`Open ${record.name}'s full profile`}
                                  >
                                    {record.name}
                                  </Link>
                                  <p className="text-xs text-muted-foreground font-mono mt-0.5">
                                    {record.employeeCode} · {record.email}
                                  </p>
                                </div>
                              </div>
                            </TableCell>

                            {/* Department & Role */}
                            <TableCell>
                              <p className="text-xs font-medium text-foreground">
                                {record.department}
                              </p>
                              <p className="text-[11px] text-muted-foreground capitalize">
                                {record.designation?.toLowerCase()}
                              </p>
                            </TableCell>

                            {/* Branch (v3.9.9) */}
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] font-medium bg-muted/40">
                                {record.branch || "—"}
                              </Badge>
                            </TableCell>

                            {/* Assigned Shift (CEO cross-link: shifts ↔ attendance) */}
                            <TableCell>
                              {record.isDayOff ? (
                                <StatusChip tone="neutral">Day Off</StatusChip>
                              ) : record.shiftId ? (
                                <div
                                  className="flex flex-col items-start gap-0.5"
                                  title={`${record.shiftName} (${record.shiftTime || "—"})`}
                                >
                                  <StatusChip
                                    tone={record.shiftIsNightShift ? "violet" : "info"}
                                  >
                                    {record.shiftIsNightShift && (
                                      <Moon className="h-3 w-3" />
                                    )}
                                    {record.shiftName}
                                  </StatusChip>
                                  {record.shiftTime && (
                                    <span className="text-[10px] tabular-nums text-slate-400">
                                      {record.shiftTime}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">
                                  {record.shiftName || "Standard"}
                                </span>
                              )}
                            </TableCell>

                            {/* Status Badge */}
                            <TableCell>{getStatusBadge(record.status)}</TableCell>

                            {/* Punch In — v3.18.0: "(+Xm late)" suffix when lateMinutes > 0 */}
                            <TableCell className="tabular-nums text-sm text-foreground">
                              {formatTime(record.checkInTime)}
                              {record.isLate && record.lateMinutes ? (
                                <span
                                  className="ml-1.5 whitespace-nowrap text-[10px] font-semibold text-amber-600"
                                  title={`Checked in ${record.lateMinutes} min after shift start (${record.shiftStartTime || "09:00"})`}
                                >
                                  (+{record.lateMinutes}m late)
                                </span>
                              ) : null}
                            </TableCell>

                            {/* Punch Out */}
                            <TableCell className="tabular-nums text-sm text-foreground">
                              {formatTime(record.checkOutTime)}
                              {record.isEarlyLeave && record.earlyLeaveMinutes ? (
                                <span
                                  className="ml-1.5 whitespace-nowrap text-[10px] font-semibold text-rose-600"
                                  title={`Clocked out ${record.earlyLeaveMinutes} min before shift end`}
                                >
                                  (-{record.earlyLeaveMinutes}m early)
                                </span>
                              ) : null}
                            </TableCell>

                            {/* v3.36.0 — exact punch location for field staff:
                                GPS coords, address, deputation point + Maps link */}
                            <TableCell>
                              <PunchLocation record={record} />
                            </TableCell>

                            {/* Working Hours — v3.25.1 HH:MM format */}
                            <TableCell className="tabular-nums text-sm font-medium text-foreground">
                              {formatHM(record.workingHours)}
                            </TableCell>

                            {/* Overtime — v3.25.1 HH:MM format */}
                            <TableCell className="tabular-nums text-sm font-medium text-amber-600 dark:text-amber-400">
                              {record.overtimeHours > 0
                                ? `+${formatHM(record.overtimeHours)}`
                                : "--"}
                            </TableCell>

                            {/* Break (total break minutes taken that day) */}
                            <TableCell className="tabular-nums text-sm font-medium text-muted-foreground">
                              {formatBreakMinutes(record.totalBreakMinutes ?? 0)}
                            </TableCell>

                            {/* Verification Badge */}
                            <TableCell>
                              {getVerificationBadge(record.verificationMethod)}
                            </TableCell>

                            {canEdit && (
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => openHistory(record)}
                                    title="Correction audit trail for this employee"
                                  >
                                    <History className="w-3.5 h-3.5 mr-1" />
                                    History
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => openFixDialog(record)}
                                    title="Fix attendance (set exact in/out times)"
                                  >
                                    <Wrench className="w-3.5 h-3.5 mr-1" />
                                    Fix
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 px-2.5 text-xs text-amber-700 border-amber-200 hover:bg-amber-50"
                                    onClick={() => {
                                      setReissueRecord(record);
                                      setReissueReason("");
                                      setReissueError("");
                                    }}
                                    title="Void this day's clock so the employee can punch again"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                                    Re-issue
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Bulk export bar — v3.23.1: GET /attendance/report-xlsx accepts
                employeeIds, so the selection narrows the workbook to exactly
                the marked employees. */}
            <BulkActionBar count={registerBulk.count} onClear={registerBulk.clear}>
              {canEdit && (
                <button
                  className={`${btn.outline} text-amber-700`}
                  onClick={() => {
                    setBulkReason("");
                    setBulkError("");
                    setBulkReissue({ scope: "selected", ids: [...registerBulk.selected] });
                  }}
                  title="Void the selected employees' clocks for this day so they can punch again"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Re-issue Clock
                </button>
              )}
              <button
                className={btn.success}
                onClick={async () => {
                  const ids = [...registerBulk.selected];
                  const month = Number(selectedDate.slice(5, 7));
                  const year = Number(selectedDate.slice(0, 4));
                  setExportingExcel(true);
                  try {
                    const res = await adminAttendanceApi.getReportXlsx(
                      month,
                      year,
                      undefined,
                      ids
                    );
                    const url = window.URL.createObjectURL(
                      new Blob([res.data], {
                        type:
                          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                      })
                    );
                    const link = document.createElement("a");
                    link.href = url;
                    link.setAttribute(
                      "download",
                      `Attendance-Register-selected-${ids.length}.xlsx`
                    );
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    window.URL.revokeObjectURL(url);
                    toast({
                      title: "Export ready",
                      description: `Monthly workbook for ${ids.length} selected employee(s).`,
                    });
                    registerBulk.clear();
                  } catch (e: any) {
                    toast({
                      title: "Excel export failed",
                      description:
                        e?.response?.data?.message ||
                        "Could not download the attendance Excel report.",
                      variant: "destructive",
                    });
                  } finally {
                    setExportingExcel(false);
                  }
                }}
                title="Downloads the monthly workbook for only the selected employees"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Export selected ({registerBulk.count})
              </button>
            </BulkActionBar>
          </TabsContent>
        )}

        {/* ADMIN: FIX ATTENDANCE DIALOG */}
        <Dialog open={fixRecord !== null} onOpenChange={(o) => !o && setFixRecord(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-primary" />
                Fix Attendance
              </DialogTitle>
              <DialogDescription>
                Set exact in/out times for{" "}
                <span className="font-semibold text-foreground">
                  {fixRecord?.name}
                </span>{" "}
                on {selectedDate}. Hours, late flag and status are recomputed
                automatically and the employee is notified.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-1">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Check In
                  </label>
                  <Input
                    type="time"
                    value={fixCheckIn}
                    onChange={(e) => setFixCheckIn(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Check Out
                  </label>
                  <Input
                    type="time"
                    value={fixCheckOut}
                    onChange={(e) => setFixCheckOut(e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Status
                </label>
                <select
                  value={fixStatus}
                  onChange={(e) => setFixStatus(e.target.value)}
                  className="mt-1 w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="AUTO">Auto (derive from times)</option>
                  <option value="PRESENT">Force Present</option>
                  <option value="LATE">Force Late</option>
                  <option value="HALF_DAY">Force Half Day</option>
                  <option value="ABSENT">Mark Absent</option>
                  <option value="ON_LEAVE">Mark On Leave</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Reason (audit trail) *
                </label>
                <Input
                  value={fixReason}
                  onChange={(e) => setFixReason(e.target.value)}
                  placeholder="e.g. Missed punch — biometric device offline"
                  className="mt-1"
                />
              </div>
              {fixError && (
                <p className="text-xs text-rose-600">{fixError}</p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setFixRecord(null)}>
                Cancel
              </Button>
              <Button
                onClick={handleFixSubmit}
                disabled={fixMutation.isPending || editFixMutation.isPending}
              >
                {fixMutation.isPending || editFixMutation.isPending ? "Saving..." : "Save Correction"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ADMIN: RE-ISSUE CLOCK DIALOG */}
        <Dialog
          open={reissueRecord !== null}
          onOpenChange={(o) => !o && setReissueRecord(null)}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-600" />
                Re-issue Clock
              </DialogTitle>
              <DialogDescription>
                This voids{" "}
                <span className="font-semibold text-foreground">
                  {reissueRecord?.name}
                </span>
                {"'"}s clock for {selectedDate} so they can clock in again.
                The removed record and your reason are kept in the audit
                trail.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-1">
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {reissueRecord?.status !== "ABSENT" &&
                String(reissueRecord?.id || "").startsWith("virt-")
                  ? "No existing clock record for this day — the employee can clock in normally."
                  : "The existing record will be deleted. If the employee is currently clocked in, their active session is also cleared."}
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Reason (audit trail) *
                </label>
                <Input
                  value={reissueReason}
                  onChange={(e) => setReissueReason(e.target.value)}
                  placeholder="e.g. Admin misclick — wrong person marked"
                  className="mt-1"
                />
              </div>
              {reissueError && (
                <p className="text-xs text-rose-600">{reissueError}</p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReissueRecord(null)}>
                Cancel
              </Button>
              <Button
                onClick={handleReissueSubmit}
                disabled={reissueMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {reissueMutation.isPending
                  ? "Re-issuing..."
                  : "Void & Re-issue Clock"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ADMIN: BULK RE-ISSUE CLOCK (v3.42.3) */}
        <Dialog
          open={bulkReissue !== null}
          onOpenChange={(o) => !o && setBulkReissue(null)}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-600" />
                Re-issue Clock —{" "}
                {bulkReissue?.scope === "all"
                  ? "All Active Employees"
                  : `${bulkReissue && "ids" in bulkReissue ? bulkReissue.ids.length : 0} Selected`}
              </DialogTitle>
              <DialogDescription>
                Voids each employee's clock for{" "}
                <span className="font-semibold text-foreground">{selectedDate}</span>{" "}
                (or their stuck open session). They can clock in again
                immediately. Every void is audit-logged and the employee is
                notified.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-1">
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Employees with no record that day are skipped automatically —
                nothing is created for them. Records already complete for the
                day are deleted and the employee simply punches again.
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Reason (audit trail) *
                </label>
                <Input
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder="e.g. Timezone fix — resetting all clocks after IST correction"
                  className="mt-1"
                />
              </div>
              {bulkError && <p className="text-xs text-rose-600">{bulkError}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setBulkReissue(null)}>
                Cancel
              </Button>
              <Button
                onClick={handleBulkReissueSubmit}
                disabled={bulkReissueMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {bulkReissueMutation.isPending
                  ? "Re-issuing..."
                  : "Void & Re-issue Clocks"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ADMIN: CORRECTION AUDIT TRAIL (HISTORY) DIALOG */}
        <Dialog open={historyRecord !== null} onOpenChange={(o) => !o && setHistoryRecord(null)}>
          <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <History className="w-4 h-4 text-primary" />
                Correction history — {historyRecord?.name}
              </DialogTitle>
              <DialogDescription>
                Audit trail of corrections made to this employee&apos;s attendance — who changed what and when.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-1">
              {historyLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                </div>
              ) : historyRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No corrections recorded for this employee yet.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {historyRows.map((h: any, i: number) => {
                    const when = h.at || h.createdAt || h.changedAt || h.timestamp;
                    const changeText =
                      h.change ||
                      h.description ||
                      h.details ||
                      h.reason ||
                      (h.previous !== undefined || h.after !== undefined
                        ? `${JSON.stringify(h.previous ?? h.before ?? null)} → ${JSON.stringify(h.after ?? h.new ?? null)}`
                        : JSON.stringify(h));
                    return (
                      <li key={h.id ?? i} className="rounded-md border px-3 py-2 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            {h.actor?.firstName || h.actorName || h.changedBy || h.by || "Admin"}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {when && !isNaN(new Date(when).getTime())
                              ? new Date(when).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
                              : "—"}
                          </span>
                        </div>
                        <p className="mt-0.5 break-words text-xs text-muted-foreground">{changeText}</p>
                        {h.date ? (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">For date: {h.date}</p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setHistoryRecord(null)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ========================================================================= */}
        {/* TAB 2: MY ATTENDANCE (PERSONAL 30-DAY LOG) */}
        {/* ========================================================================= */}
        <TabsContent value="personal" className="space-y-6">
          {/* Quick Stats Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Card className="bg-card shadow-sm border-border/60">
              <CardContent className="p-4">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Today's Status
                </span>
                <div className="mt-2">
                  {myStats?.todayFieldApprovalStatus === "PENDING" ? (
                    getStatusBadge("PENDING")
                  ) : myStats?.todayStatus ? (
                    getStatusBadge(myStats.todayStatus)
                  ) : (
                    <Badge variant="outline">Not Clocked In</Badge>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card shadow-sm border-border/60">
              <CardContent className="p-4">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Monthly Attendance
                </span>
                <p className="text-2xl font-bold text-primary mt-1 tabular-nums">
                  {myStats?.attendancePercentage ?? 0}%
                </p>
              </CardContent>
            </Card>

            <Card className="bg-card shadow-sm border-border/60">
              <CardContent className="p-4">
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                  Days Present
                </span>
                <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">
                  {myStats?.presentDays ?? 0}
                </p>
              </CardContent>
            </Card>

            <Card className="bg-card shadow-sm border-border/60">
              <CardContent className="p-4">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider">
                  Days Absent
                </span>
                <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">
                  {myStats?.absentDays ?? 0}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card className="shadow-sm border-border/60">
            <CardHeader className="pb-3 border-b border-border/50 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold text-foreground flex items-center">
                  <CalendarClock className="size-4 mr-2 text-primary stroke-[1.5]" />
                  Last 30 Days
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  A log of your daily check-in and check-out records.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {personalLoading ? (
                <div className="p-4">
                  <TableSkeleton
                    rowCount={6}
                    columnCount={5}
                    showSearch={false}
                    showAvatar={false}
                  />
                </div>
              ) : personalError ? (
                <div className="p-8 text-center text-destructive text-sm">
                  Failed to load attendance history.
                </div>
              ) : personalHistory?.length === 0 ? (
                <EmptyState
                  icon={CalendarClock}
                  title="No Attendance Records"
                  description="No attendance records found. Start clocking in from your workspace dashboard!"
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table className="min-w-[680px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Shift</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Clock In</TableHead>
                        <TableHead>Clock Out</TableHead>
                        <TableHead className="text-right">Total Hours</TableHead>
                        <TableHead className="text-right">Break</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {personalHistory.map((record: any) => {
                        const isGiver = record.status === "SHIFT_GIVEN";
                        const isProxy = record.status === "PROXY_SHIFT_SWAP";

                        return (
                          <TableRow key={record.id} className="hover:bg-muted/30">
                            <TableCell className="font-medium text-foreground text-sm">
                              {formatTenantDate(record.date)}
                            </TableCell>
                            <TableCell>
                              <div className="text-[13px]">
                                <p className="font-semibold text-foreground">
                                  {record.shift?.name || "Standard Shift"}
                                </p>
                                {isGiver && (
                                  <p className="text-xs text-primary font-medium">
                                    Given to:{" "}
                                    {record.shiftSwapRequest?.requester?.firstName}{" "}
                                    {record.shiftSwapRequest?.requester?.lastName}
                                  </p>
                                )}
                                {isProxy && (
                                  <p className="text-xs text-emerald-600 font-medium">
                                    Proxy for:{" "}
                                    {record.shiftSwapRequest?.target?.firstName}{" "}
                                    {record.shiftSwapRequest?.target?.lastName}
                                  </p>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>{getStatusBadge(record.status)}</TableCell>
                            <TableCell className="text-muted-foreground tabular-nums text-sm">
                              {formatTime(record.checkInTime)}
                            </TableCell>
                            <TableCell className="text-muted-foreground tabular-nums text-sm">
                              {formatTime(record.checkOutTime)}
                            </TableCell>
                            <TableCell className="text-right font-medium text-foreground tabular-nums text-sm">
                              {formatHM(record.workingHours)}
                            </TableCell>
                            <TableCell className="text-right font-medium text-muted-foreground tabular-nums text-sm">
                              {formatBreakMinutes(record.totalBreakMinutes ?? 0)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 3: PENDING APPROVALS SHORTCUT */}
        {/* ========================================================================= */}
        {isPrivileged && (
          <TabsContent value="approvals" className="space-y-4">
            <Card className="border-border/60">
              <CardHeader>
                <CardTitle className="text-lg font-bold text-foreground">
                  Attendance Regularization Approvals
                </CardTitle>
                <CardDescription>
                  Review and action employee requests for missed punches, biometric corrections, and half-day adjustments.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Navigate to the dedicated approvals interface to inspect reasons, timestamps, and leave notes.
                </p>
                <Link href="/workspace/attendance/approvals">
                  <Button className="bg-primary hover:bg-primary/90 text-secondary font-semibold">
                    Open Attendance Approvals Desk →
                  </Button>
                </Link>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: FIELD / DEPUTATION ATTENDANCE APPROVALS */}
        {/* ========================================================================= */}
        {canReviewFieldAttendance && (
          <TabsContent value="field-approvals" className="space-y-6">
            <FieldApprovalsCard />
          </TabsContent>
        )}
      </Tabs>

      {/* ========================================================================= */}
      {/* REQUEST REGULARIZATION DIALOG */}
      {/* ========================================================================= */}
      <Dialog open={isRegularizeOpen} onOpenChange={setIsRegularizeOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
              <CalendarDays className="w-5 h-5 text-primary" />
              Request Attendance Regularization
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Submit a correction request for missed clock-ins, biometric failures, or on-duty client visits.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRegularizeSubmit} className="space-y-4 py-2">
            {regularizeError && (
              <div className="p-3 text-xs text-rose-700 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 rounded-lg flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{regularizeError}</span>
              </div>
            )}

            {regularizeSuccess && (
              <div className="p-3 text-xs text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 rounded-lg flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{regularizeSuccess}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                Date to Regularize *
              </label>
              <Input
                type="date"
                required
                value={regularizeDate}
                onChange={(e) => setRegularizeDate(e.target.value)}
                className="text-sm"
              />
            </div>

            {/* v3.40.5 — request type */}
            <p className="text-[11px] text-muted-foreground">
              Apply in advance or after the fact — e.g. pick
              <span className="font-semibold"> Late arrival</span> this morning
              before you reach the office. Once HR approves, no shift time or
              salary is deducted for it.{" "}
              <span className="font-semibold">Permission (go out)</span> never
              touches your clock at all.
            </p>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                Request Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: "CHECK_IN_OUT", label: "Fix clock times" },
                  { value: "LATE_ARRIVAL", label: "Late arrival" },
                  { value: "EARLY_LEAVE", label: "Early leave" },
                  { value: "OUT_PERMISSION", label: "Permission (go out)" },
                  { value: "HOLIDAY_WORK", label: "Work on holiday" },
                ].map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setCorrectionType(t.value as any)}
                    className={`text-xs rounded-md border px-2 py-1.5 font-medium transition-colors ${
                      correctionType === t.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {correctionType === "OUT_PERMISSION" ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                    Going Out At
                  </label>
                  <Input
                    type="time"
                    value={permissionFrom}
                    onChange={(e) => setPermissionFrom(e.target.value)}
                    className="text-sm font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                    Back By
                  </label>
                  <Input
                    type="time"
                    value={permissionTo}
                    onChange={(e) => setPermissionTo(e.target.value)}
                    className="text-sm font-mono"
                  />
                </div>
              </div>
            ) : correctionType === "HOLIDAY_WORK" ? (
              // v3.25.1 — work-on-holiday request: date + reason only, no clock
              // times. HR/management approves it, then the day counts as work.
              <p className="text-xs text-muted-foreground rounded-md border border-dashed border-input bg-muted/40 p-2.5">
                You are asking {""}
                <span className="font-semibold text-foreground">permission to work on the selected day</span>
                {" "}(a holiday or weekly off). Once HR / management approves, clock in that
                day and the hours will count as work.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {correctionType !== "EARLY_LEAVE" && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                      {correctionType === "LATE_ARRIVAL" ? "Actual Check-In Time" : "Check-In Time"}
                    </label>
                    <Input
                      type="time"
                      value={requestedCheckIn}
                      onChange={(e) => setRequestedCheckIn(e.target.value)}
                      className="text-sm font-mono"
                    />
                  </div>
                )}
                {correctionType !== "LATE_ARRIVAL" && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                      {correctionType === "EARLY_LEAVE" ? "Actual Check-Out Time" : "Check-Out Time"}
                    </label>
                    <Input
                      type="time"
                      value={requestedCheckOut}
                      onChange={(e) => setRequestedCheckOut(e.target.value)}
                      className="text-sm font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                Reason / Note *
              </label>
              <textarea
                required
                rows={3}
                placeholder="e.g. Forgot to clock in, on-site client presentation in morning, biometric scanner offline..."
                value={regularizeReason}
                onChange={(e) => setRegularizeReason(e.target.value)}
                className="w-full text-sm rounded-md border border-input bg-background p-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsRegularizeOpen(false)}
                disabled={regularizeMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={regularizeMutation.isPending}
                className="bg-primary hover:bg-primary/90 text-secondary font-semibold"
              >
                {regularizeMutation.isPending ? "Submitting..." : "Submit Correction"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <BulkImportAttendanceModal
        open={isImportOpen}
        onOpenChange={setIsImportOpen}
        onImported={() => {
          void queryClient.invalidateQueries({ queryKey: ["attendanceRecords"] });
          void queryClient.invalidateQueries({ queryKey: ["attendanceStats"] });
        }}
      />
    </div>
  );
}
