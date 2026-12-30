"use client";

import { istDayKey } from "@/lib/ist";
import { useState, useEffect, useRef, type ReactNode } from "react";
import api from "@/lib/api";
import { resolveAssetUrl } from "@/lib/api";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api";
import {
  Calendar as CalendarIcon,
  Plus,
  Clock,
  Loader2,
  Pencil,
  Trash2,
  Grid,
  ChevronLeft,
  ChevronRight,
  Repeat,
  AlertTriangle,
  CheckCircle2,
  Filter,
  Moon,
  Sun,
  Layers,
  ArrowRight,
  Activity,
  ClipboardCheck,
  ChevronDown,
  Clock3,
  LayoutTemplate, Copy,
} from "lucide-react";
import { attendanceApi } from "@/lib/api/attendance";
import { scheduleApi } from "@/lib/api/schedule";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { TableSkeleton } from "@/components/skeletons";
import { SectionCard, StatusChip, btn } from "@/components/ui/kit";
import { HBars, ProgressBar } from "@/components/ui/charts";

/** Org roles that can be targeted by "By Role" shift assignment. */
const ROLES_ASSIGNABLE = [
  { value: "EMPLOYEE", label: "Employees" },
  { value: "MANAGER", label: "Managers" },
  { value: "HR_HEAD", label: "HR Heads" },
  { value: "OWNER", label: "Owners" },
  { value: "SUPER_ADMIN", label: "Super Admins" },
];

export default function EnterpriseScheduleManager() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"matrix" | "bulk" | "templates" | "patterns">("matrix");

  // --- Date Range for Roster Matrix (Default current week Mon-Sun) ---
  const getInitialWeek = () => {
    const today = new Date();
    const day = today.getDay();
    const diff = today.getDate() - day + (day === 0 ? -6 : 1); // Adjust when day is Sunday
    const monday = new Date(today.setDate(diff));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return {
      start: istDayKey(monday),
      end: istDayKey(sunday),
    };
  };

  const initialWeek = getInitialWeek();
  const [matrixStartDate, setMatrixStartDate] = useState(initialWeek.start);
  const [matrixEndDate, setMatrixEndDate] = useState(initialWeek.end);
  const [departmentFilter, setDepartmentFilter] = useState("");

  // Shift Template Modal & Form
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<any | null>(null);
  const [shiftForm, setShiftForm] = useState({
    name: "",
    startTime: "09:00",
    endTime: "17:00",
    isNightShift: false,
    allowMultiPunch: false,
  });

  // Bulk Assignment Form
  const [bulkMode, setBulkMode] = useState<"RANGE" | "ROTATION">("RANGE");
  // v3.41.0 — weekly-pattern shift templates (save once, apply to any set of
  // employees over a date range) + copy-week for the roster grid.
  const [patternForm, setPatternForm] = useState<{
    name: string;
    description: string;
    slots: (string | null)[];
  }>({ name: "", description: "", slots: Array(7).fill(null) });
  const [applyTplId, setApplyTplId] = useState<string | null>(null);
  // v3.51.0 — when set, the pattern builder edits an existing template
  // (scheduleApi.updateTemplate) instead of creating a new one.
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [editingTplName, setEditingTplName] = useState<string>("");
  const [applyTplForm, setApplyTplForm] = useState<{
    startDate: string;
    weeks: number;
    employeeIds: string[];
    overwriteExisting: boolean;
  }>({ startDate: "", weeks: 1, employeeIds: [], overwriteExisting: false });
  const [isCopyWeekOpen, setIsCopyWeekOpen] = useState(false);
  const [copyWeekForm, setCopyWeekForm] = useState<{
    fromWeekStart: string;
    toWeekStart: string;
    overwriteExisting: boolean;
  }>({ fromWeekStart: "", toWeekStart: "", overwriteExisting: false });
  const [bulkForm, setBulkForm] = useState({
    // Who gets the shift: a whole department, a whole branch, everyone with a
    // given org role, or individually picked employees.
    targetType: "DEPARTMENT", // "DEPARTMENT" | "BRANCH" | "ROLE" | "EMPLOYEES"
    departmentId: "",
    branchId: "",
    role: "",
    employeeIds: [] as string[],
    shiftId: "",
    isDayOff: false,
    startDate: initialWeek.start,
    endDate: initialWeek.end,
    daysOfWeek: [1, 2, 3, 4, 5], // Mon-Fri default
    overrideConflict: false,
    overrideReason: "",
    // false (default): days that already have a schedule are left untouched;
    // true: existing assignments on the target dates are overwritten.
    overwrite: false,
  });
  // Search box for the individual-employee picker (shared by assign + rotation)
  const [employeePickerSearch, setEmployeePickerSearch] = useState("");

  // Cyclical Rotational Pattern Form
  const [rotationForm, setRotationForm] = useState({
    employeeIds: [] as string[],
    startDate: initialWeek.start,
    cycles: 2,
    pattern: [
      { shiftId: "", isDayOff: false },
      { shiftId: "", isDayOff: false },
      { shiftId: "", isDayOff: true },
    ],
    overrideConflict: false,
    overrideReason: "",
  });

  // Conflict Modal State
  const [complianceConflicts, setComplianceConflicts] = useState<any[]>([]);
  const [isConflictModalOpen, setIsConflictModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"BULK" | "BULK_DEPT" | "ROTATION" | null>(null);

  // v4.0: Department-wise shift management (CEO requirement, Dec 2026)
  // (a) "Group by Department" view toggle for the roster matrix grid
  const [groupByDepartment, setGroupByDepartment] = useState(false);

  // 1. Fetch Employees
  const { data: employees, isLoading: loadingEmps } = useQuery({
    queryKey: ["adminEmployees"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/employees`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
  });

  // 2. Fetch Departments
  const { data: departments } = useQuery({
    queryKey: ["adminDepartments"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/organization/departments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
  });

  // 2b. Fetch Branches (for "By Branch" shift assignment)
  const { data: branches } = useQuery({
    queryKey: ["adminBranches"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/organization/branches`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
  });

  // 3. Fetch Active Shift Templates
  const { data: shifts, isLoading: loadingShifts } = useQuery({
    queryKey: ["activeShifts"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/schedules/shifts`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
  });

  // 4. Fetch Visual Roster Matrix Grid
  const {
    data: rosterMatrix,
    isLoading: loadingMatrix,
    refetch: refetchMatrix,
  } = useQuery({
    queryKey: ["rosterMatrix", matrixStartDate, matrixEndDate, departmentFilter],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const params = new URLSearchParams({
        startDate: matrixStartDate,
        endDate: matrixEndDate,
      });
      if (departmentFilter) {
        params.append("departmentId", departmentFilter);
      }
      const res = await api.get(`/schedules/matrix?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
    enabled: activeTab === "matrix",
  });

  // 5. "On Shift Now" live roster (CEO requirement, 08/12/26) — today's
  // assignments grouped by shift with a live window flag; auto-refreshes
  // every 60 seconds so the ACTIVE NOW badges stay current.
  const { data: onShiftNow, isLoading: loadingOnShiftNow } = useQuery({
    queryKey: ["onShiftNow"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/schedules/on-shift-now`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
    refetchInterval: 60000,
  });

  // 6. "Attendance by shift" summary for today (CEO cross-link: shifts and
  // their attendance correlate) — per-shift Present / Late / Absent / On-leave
  // counts joined with Attendance. Refreshes with the live roster.
  const { data: shiftAttendance, isLoading: loadingShiftAttendance } = useQuery({
    queryKey: ["shiftAttendanceSummary"],
    queryFn: () => attendanceApi.getShiftAttendanceSummary(),
    refetchInterval: 60000,
  });

  // Shift-wise roster view (CEO requirement, 08/12/26): segmented control
  // filters the shift list by live status; each shift expands into status
  // groupings of its employees (on shift now / completed / missed, plus
  // on-leave and half-day).
  const [shiftView, setShiftView] = useState<"ACTIVE" | "UPCOMING" | "ENDED">("ACTIVE");
  // null = "follow the live data" (auto-expand ACTIVE shifts); after the first
  // manual toggle this holds the user's explicit expansion set.
  const [expandedShifts, setExpandedShifts] = useState<Set<string> | null>(null);

  // Deep link into the attendance register: opens the register on the live
  // roster's date (tenant "today" resolved by the backend).
  const crossLinkDate = onShiftNow?.date || shiftAttendance?.date || null;
  const attendanceRegisterHref = crossLinkDate
    ? `/workspace/attendance?date=${crossLinkDate}`
    : "/workspace/attendance";
  const shiftAttendanceHref = (shiftId: string) =>
    crossLinkDate
      ? `/workspace/attendance?date=${crossLinkDate}&shift=${shiftId}`
      : `/workspace/attendance?shift=${shiftId}`;

  // ── Shift-wise roster helpers (CEO requirement, 08/12/26) ────────────────
  // Clock times read as h:mm AM/PM in the viewer's (tenant) timezone.
  const formatClockTime = (iso?: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  };

  const nameInitials = (name?: string) =>
    name
      ? name
          .split(" ")
          .map((p) => p[0])
          .slice(0, 2)
          .join("")
          .toUpperCase()
      : "E";

  // Normalize the per-employee attendance status into one of the roster
  // groups. Handles the backend vocabulary (PRESENT/LATE/ABSENT/ON_LEAVE/
  // HALF_DAY/PENDING) plus defensive aliases, falling back to the punch
  // timestamps when status is blank.
  const normalizeEmployeeAttendance = (emp: any) => {
    const st = String(emp?.status || "").toUpperCase();
    if (st === "LATE" || (!st && emp?.lateMinutes > 0)) return "late";
    if (["PRESENT", "ACTIVE", "ON_SHIFT", "CLOCKED_IN", "WORKING"].includes(st))
      return "present";
    if (["ABSENT", "MISSED", "NO_PUNCH", "NO_SHOW"].includes(st)) return "absent";
    if (["ON_LEAVE", "LEAVE"].includes(st)) return "leave";
    if (["HALF_DAY", "HALFDAY"].includes(st)) return "halfDay";
    if (["PENDING", "PENDING_FIELD_APPROVAL", "FIELD_PENDING"].includes(st))
      return "pending";
    return emp?.checkInTime ? "present" : "absent";
  };

  // Split one shift's employees into the roster groups; "present" holds both
  // punctual and late punch-ins (late members keep their +Xm chip).
  const groupShiftEmployees = (shift: any) => {
    const groups: Record<string, any[]> = {
      present: [],
      absent: [],
      leave: [],
      halfDay: [],
      pending: [],
    };
    for (const emp of shift?.employees || []) {
      const kind = normalizeEmployeeAttendance(emp);
      if (kind === "late") groups.present.push(emp);
      else if (groups[kind]) groups[kind].push(emp);
      else groups.absent.push(emp);
    }
    return groups;
  };

  const presentGroupTitle = (shift: any) => {
    if (shift?.isNow || shift?.status === "ACTIVE") return "On shift now";
    if (shift?.status === "ENDED") return "Completed this shift";
    return "Punched in (shift not started)";
  };

  const shiftRowsAll: any[] = shiftAttendance?.shifts || [];
  const shiftViewCounts = {
    ACTIVE: shiftRowsAll.filter((s) => s.isNow || s.status === "ACTIVE").length,
    UPCOMING: shiftRowsAll.filter((s) => s.status === "UPCOMING").length,
    ENDED: shiftRowsAll.filter((s) => s.status === "ENDED").length,
  };
  const shiftRows =
    shiftView === "ACTIVE"
      ? shiftRowsAll.filter((s) => s.isNow || s.status === "ACTIVE")
      : shiftRowsAll.filter((s) => s.status === shiftView);

  const activeShiftIds = new Set(
    shiftRowsAll
      .filter((s) => s.isNow || s.status === "ACTIVE")
      .map((s) => s.shiftId)
  );
  const effectiveExpandedShifts = expandedShifts ?? activeShiftIds;
  const toggleShiftExpanded = (shiftId: string) => {
    const next = new Set(effectiveExpandedShifts);
    if (next.has(shiftId)) next.delete(shiftId);
    else next.add(shiftId);
    setExpandedShifts(next);
  };

  // Status chips per roster group (success present / rose absent / amber late
  // +Xm / slate on-leave / amber half-day / violet field-approval pending).
  const presentChip = (emp: any) => {
    const st = String(emp?.status || "").toUpperCase();
    if (st === "LATE" || (Number(emp?.lateMinutes) || 0) > 0) {
      return <StatusChip tone="warning">Late +{emp.lateMinutes || 0}m</StatusChip>;
    }
    return <StatusChip tone="success">Present</StatusChip>;
  };

  const renderRosterGroup = (
    title: string,
    members: any[],
    countTone: string,
    chipFor: (emp: any) => ReactNode
  ) => {
    if (!members.length) return null;
    return (
      <div>
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {title}
          </span>
          <StatusChip tone={countTone}>{members.length}</StatusChip>
        </div>
        <div className="space-y-1">
          {members.map((emp: any, idx: number) => (
            <div
              key={emp.employeeId || `${title}-${idx}`}
              className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50/60 px-2 py-1.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Avatar className="h-6 w-6">
                  <AvatarFallback className="text-[10px] font-bold bg-indigo-50 text-indigo-700">
                    {nameInitials(emp.employeeName)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 leading-tight">
                  <div className="text-xs font-semibold text-slate-800 truncate">
                    {emp.employeeName || "—"}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {[emp.employeeCode, emp.department].filter(Boolean).join(" • ") || "—"}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {emp.checkInTime && (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-medium tabular-nums text-slate-500"
                    title="Clock-in time"
                  >
                    <Clock3 className="w-3 h-3" />
                    {formatClockTime(emp.checkInTime)}
                  </span>
                )}
                {emp.checkOutTime && (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-medium tabular-nums text-slate-500"
                    title="Clock-out time"
                  >
                    <Clock3 className="w-3 h-3 -scale-x-100" />
                    {formatClockTime(emp.checkOutTime)}
                  </span>
                )}
                {chipFor(emp)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Shift Template Mutations
  const saveShiftMutation = useMutation({
    mutationFn: async (payload: typeof shiftForm) => {
      const token = localStorage.getItem("hrms_token");
      if (editingShift?.id) {
        return api.patch(`/schedules/shifts/${editingShift.id}`, payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      return api.post(`/schedules/shifts`, payload, {
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["activeShifts"] });
      setIsShiftModalOpen(false);
      setEditingShift(null);
      setShiftForm({ name: "", startTime: "09:00", endTime: "17:00", isNightShift: false, allowMultiPunch: false });
    },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: async (id: string) => {
      const token = localStorage.getItem("hrms_token");
      return api.delete(`/schedules/shifts/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["activeShifts"] });
    },
  });

  // Bulk Assign Schedule Mutation
  const bulkAssignMutation = useMutation({
    mutationFn: async (payload: any) => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.post(`/schedules/bulk-assign`, payload, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
    onSuccess: (data) => {
      if (data?.requiresOverride) {
        setComplianceConflicts(data.conflicts || []);
        setPendingAction("BULK");
        setIsConflictModalOpen(true);
      } else {
        alert(
          data?.message ||
            `Success: Assigned ${data.totalAssigned || 0} shift slots successfully!`
        );
        queryClient.invalidateQueries({ queryKey: ["rosterMatrix"] });
        // Assignments can affect today's live roster + attendance summary too
        queryClient.invalidateQueries({ queryKey: ["onShiftNow"] });
        queryClient.invalidateQueries({ queryKey: ["shiftAttendanceSummary"] });
        setIsConflictModalOpen(false);
      }
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to bulk assign schedules.");
    },
  });

  const applyRotationMutation = useMutation({
    mutationFn: async (payload: any) => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.post(`/schedules/apply-rotation`, payload, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
    onSuccess: (data) => {
      if (data?.requiresOverride) {
        setComplianceConflicts(data.conflicts || []);
        setPendingAction("ROTATION");
        setIsConflictModalOpen(true);
      } else {
        alert(`Success: Rotational schedule generated for ${data.totalAssigned || 0} shift days across ${data.cycles} cycles!`);
        queryClient.invalidateQueries({ queryKey: ["rosterMatrix"] });
        setIsConflictModalOpen(false);
      }
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to apply rotational pattern.");
    },
  });

  // Week Navigator Handlers
  // ── v3.41.0 weekly-pattern templates + copy-week ────────────────────────
  const { data: patternTemplates, isLoading: templatesLoading } = useQuery({
    queryKey: ["shiftTemplates"],
    queryFn: scheduleApi.getTemplates,
  });

  const createTemplateMutation = useMutation({
    mutationFn: scheduleApi.createTemplate,
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["shiftTemplates"] });
      setPatternForm({ name: "", description: "", slots: Array(7).fill(null) });
      alert(`Template "${data?.name || "pattern"}" saved.`);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to save template"),
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => scheduleApi.deleteTemplate(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["shiftTemplates"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to delete template"),
  });

  // v3.51.0 — edit an existing weekly pattern (PATCH /schedules/templates/:id)
  const updateTemplateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      scheduleApi.updateTemplate(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shiftTemplates"] });
      alert("Weekly pattern updated.");
      setEditingTplId(null);
      setEditingTplName("");
      setPatternForm({ name: "", description: "", slots: Array(7).fill(null) });
    },
    onError: (err: any) =>
      alert(err.response?.data?.message || "Failed to update template"),
  });

  // v3.51.0 — department-wide bulk assign (POST /schedules/bulk-assign-department).
  // The backend resolves all ACTIVE department employees itself and asserts
  // manager scope, so DEPARTMENT targets use this instead of /schedules/bulk-assign.
  const bulkAssignDeptMutation = useMutation({
    mutationFn: (payload: any) => scheduleApi.bulkAssignDepartment(payload),
    onSuccess: (data: any) => {
      if (data?.requiresOverride) {
        setComplianceConflicts(data.conflicts || []);
        setPendingAction("BULK_DEPT");
        setIsConflictModalOpen(true);
      } else {
        alert(
          data?.message ||
            `Success: Assigned ${data.totalAssigned || 0} department shift slots successfully!`
        );
        queryClient.invalidateQueries({ queryKey: ["rosterMatrix"] });
        queryClient.invalidateQueries({ queryKey: ["onShiftNow"] });
        queryClient.invalidateQueries({ queryKey: ["shiftAttendanceSummary"] });
        setIsConflictModalOpen(false);
      }
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to bulk assign department schedules.");
    },
  });

  const applyTemplateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      scheduleApi.applyTemplate(id, data),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["rosterMatrix"] });
      queryClient.invalidateQueries({ queryKey: ["shiftTemplates"] });
      alert(data?.message || "Template applied.");
      setApplyTplId(null);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to apply template"),
  });

  const copyWeekMutation = useMutation({
    mutationFn: scheduleApi.copyWeek,
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["rosterMatrix"] });
      alert(data?.message || "Week copied.");
      setIsCopyWeekOpen(false);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to copy week"),
  });

  // ── Unified bulk-assign preview ──────────────────────────────────────────
  // Active employees matching the selected department / branch / role, or the
  // individually picked set. Drives the live "who gets this shift" summary.
  const activeEmployees = (employees || []).filter(
    (emp: any) => emp.employmentStatus === "ACTIVE"
  );
  const bulkTargetEmployees = (() => {
    if (bulkForm.targetType === "EMPLOYEES") {
      return activeEmployees.filter((emp: any) =>
        bulkForm.employeeIds.includes(emp.id)
      );
    }
    return activeEmployees.filter((emp: any) => {
      if (bulkForm.targetType === "DEPARTMENT" && bulkForm.departmentId) {
        return (
          emp.department?.id === bulkForm.departmentId ||
          emp.departmentId === bulkForm.departmentId
        );
      }
      if (bulkForm.targetType === "BRANCH" && bulkForm.branchId) {
        return (
          emp.branch?.id === bulkForm.branchId ||
          emp.branchId === bulkForm.branchId
        );
      }
      if (bulkForm.targetType === "ROLE" && bulkForm.role) {
        return emp.role === bulkForm.role;
      }
      return false;
    });
  })();
  const BULK_NAMES_PREVIEW_LIMIT = 8;
  const bulkPreviewNames = bulkTargetEmployees
    .slice(0, BULK_NAMES_PREVIEW_LIMIT)
    .map((emp: any) => `${emp.firstName} ${emp.lastName}`.trim());
  const bulkSelectedShift = shifts?.find((s: any) => s.id === bulkForm.shiftId);
  const bulkCriteriaLabel =
    bulkForm.targetType === "DEPARTMENT"
      ? departments?.find((d: any) => d.id === bulkForm.departmentId)?.name
      : bulkForm.targetType === "BRANCH"
        ? branches?.find((b: any) => b.id === bulkForm.branchId)?.name
        : bulkForm.targetType === "ROLE"
          ? ROLES_ASSIGNABLE.find((r) => r.value === bulkForm.role)?.label
          : "selected employees";
  // Working days in range that match the selected weekdays
  const bulkDayCount = (() => {
    const s = new Date(`${bulkForm.startDate}T00:00:00Z`);
    const e = new Date(`${bulkForm.endDate}T00:00:00Z`);
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || s > e) return 0;
    let count = 0;
    const cur = new Date(s);
    while (cur <= e) {
      if (bulkForm.daysOfWeek.length === 0 || bulkForm.daysOfWeek.includes(cur.getUTCDay())) count++;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return count;
  })();
  // Employees shown in the individual picker (search-filtered actives)
  const pickerEmployees = activeEmployees.filter((emp: any) => {
    const q = employeePickerSearch.trim().toLowerCase();
    if (!q) return true;
    return `${emp.firstName} ${emp.lastName} ${emp.employeeCode || ""} ${emp.department?.name || ""}`
      .toLowerCase()
      .includes(q);
  });
  // Branch list can arrive as a bare array or wrapped — normalize once.
  const branchList: any[] = Array.isArray(branches)
    ? branches
    : branches?.branches ?? branches?.data ?? [];

  // Shared searchable employee picker (used by Assign-Shift "Pick Employees"
  // and the Rotation builder). Search filters ACTIVE employees by name, code
  // and department; "Select all shown" adds every filtered employee at once.
  const renderEmployeePicker = (
    selectedIds: string[],
    setSelectedIds: (ids: string[]) => void
  ) => (
    <div className="border rounded-md bg-white overflow-hidden">
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 bg-white">
        <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input
          value={employeePickerSearch}
          onChange={(e) => setEmployeePickerSearch(e.target.value)}
          placeholder="Search name, employee code, department…"
          className="flex-1 text-xs outline-none bg-transparent min-w-0"
        />
        <button
          type="button"
          onClick={() =>
            setSelectedIds(
              Array.from(new Set([...selectedIds, ...pickerEmployees.map((e: any) => e.id)]))
            )
          }
          className="text-[11px] font-semibold text-indigo-600 hover:underline shrink-0"
        >
          Select all shown
        </button>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 shrink-0"
          >
            Clear
          </button>
        )}
      </div>
      <div className="max-h-48 overflow-y-auto p-2 space-y-1 bg-slate-50/50">
        {pickerEmployees.length === 0 ? (
          <div className="text-center text-slate-400 text-xs py-3">
            No active employees match this search.
          </div>
        ) : (
          pickerEmployees.map((emp: any) => {
            const selected = selectedIds.includes(emp.id);
            return (
              <label
                key={emp.id}
                className="flex items-center gap-2 text-xs text-slate-700 hover:bg-slate-100 p-1.5 rounded cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={(e) =>
                    setSelectedIds(
                      e.target.checked
                        ? [...selectedIds, emp.id]
                        : selectedIds.filter((id) => id !== emp.id)
                    )
                  }
                />
                <span className="font-medium">
                  {emp.firstName} {emp.lastName}
                </span>
                <span className="text-slate-400">
                  ({emp.employeeCode ? `${emp.employeeCode} · ` : ""}
                  {emp.department?.name || "General"})
                </span>
              </label>
            );
          })
        )}
      </div>
      <div className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-400 bg-white">
        {selectedIds.length} selected · {pickerEmployees.length} shown · {activeEmployees.length}{" "}
        active employees in total
      </div>
    </div>
  );

  // "On Shift Now" chip helpers (same pattern as the employee directory)
  const getProfilePhotoUrl = (photoPath?: string | null) => {
    // v3.32.1 — delegate to resolveAssetUrl: prefixes the API origin AND
    // re-anchors legacy localhost-absolute rows that used to 404.
    return resolveAssetUrl(photoPath);
  };
  const getInitials = (firstName?: string, lastName?: string) => {
    if (!firstName) return "E";
    return `${firstName.charAt(0)}${lastName?.charAt(0) || ""}`.toUpperCase();
  };

  // Week Navigator Handlers
  const handleNavigateWeek = (offsetDays: number) => {
    const curStart = new Date(matrixStartDate);
    curStart.setDate(curStart.getDate() + offsetDays);
    const curEnd = new Date(curStart);
    curEnd.setDate(curStart.getDate() + 6);
    setMatrixStartDate(istDayKey(curStart));
    setMatrixEndDate(istDayKey(curEnd));
  };

  // Conflict Override Confirmation Handler
  const handleConfirmOverride = () => {
    if (pendingAction === "BULK") {
      // Same payload shape as the Assign button, forced through the override.
      const payload: any = {
        startDate: bulkForm.startDate,
        endDate: bulkForm.endDate,
        daysOfWeek: bulkForm.daysOfWeek,
        overwrite: bulkForm.overwrite,
        isDayOff: bulkForm.isDayOff,
        shiftId: bulkForm.isDayOff ? undefined : bulkForm.shiftId,
        overrideConflict: true,
        overrideReason: bulkForm.overrideReason || "Manager statutory emergency override",
      };
      if (bulkForm.targetType === "EMPLOYEES") payload.employeeIds = bulkForm.employeeIds;
      if (bulkForm.targetType === "DEPARTMENT") payload.departmentId = bulkForm.departmentId;
      if (bulkForm.targetType === "BRANCH") payload.branchId = bulkForm.branchId;
      if (bulkForm.targetType === "ROLE") payload.role = bulkForm.role;
      bulkAssignMutation.mutate(payload);
    } else if (pendingAction === "BULK_DEPT") {
      // v3.51.0 — department-wide endpoint override confirmation
      bulkAssignDeptMutation.mutate({
        departmentId: bulkForm.departmentId,
        shiftId: bulkForm.isDayOff ? undefined : bulkForm.shiftId,
        isDayOff: bulkForm.isDayOff,
        startDate: bulkForm.startDate,
        endDate: bulkForm.endDate,
        daysOfWeek: bulkForm.daysOfWeek,
        overwrite: bulkForm.overwrite,
      });
    } else if (pendingAction === "ROTATION") {
      applyRotationMutation.mutate({
        ...rotationForm,
        overrideConflict: true,
        overrideReason: rotationForm.overrideReason || "Manager rotational emergency override",
      });
    }
  };

  // When the active tab changes, re-anchor the view on the tab bar so the new
  // tab's content is immediately visible — previously the always-rendered
  // live sections kept the viewport anchored and tab switches appeared to
  // "do nothing" until the user scrolled down manually. scrollIntoView works
  // no matter which container actually scrolls (window or <main>).
  const lastTabRef = useRef(activeTab);
  useEffect(() => {
    if (lastTabRef.current !== activeTab) {
      lastTabRef.current = activeTab;
      document.getElementById("shift-tabs-bar")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [activeTab]);

  if (loadingEmps || loadingShifts) {
    return (
      <div className="p-8 max-w-7xl mx-auto">
        <TableSkeleton rowCount={6} columnCount={6} title="Enterprise Roster & Shift Center" subtitle="Manage bulk schedules, rotational shifts, and visual roster matrices." showAvatar={false} />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Page title */}
      <div className="pb-5">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Shifts & Schedule</h1>
        <p className="text-slate-500 mt-1 text-sm">
          See who is on shift right now, assign shifts to your team in a few clicks, and manage shift templates.
        </p>
      </div>

      {/* Sticky tab bar — stays pinned at the top of the page while the roster
          scrolls, so switching tabs is always one click away. (When the app
          shell constrains height this pins via position:sticky; either way the
          tab-change handler below re-anchors the view here.) */}
      <div
        id="shift-tabs-bar"
        className="sticky top-0 z-30 -mx-6 md:-mx-8 px-6 md:px-8 py-2.5 bg-background/95 backdrop-blur border-b border-slate-200 shadow-sm"
      >
        <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200 w-fit">
          <button
            onClick={() => setActiveTab("matrix")}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "matrix" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Grid className="w-3.5 h-3.5 text-indigo-500" /> Roster
          </button>
          <button
            onClick={() => setActiveTab("bulk")}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "bulk" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Repeat className="w-3.5 h-3.5 text-emerald-500" /> Assign Shift
          </button>
          <button
            onClick={() => setActiveTab("templates")}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "templates" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-500" /> Shift Templates
          </button>
          <button
            onClick={() => setActiveTab("patterns")}
            className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "patterns" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-violet-500" /> Weekly Patterns
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* ON SHIFT NOW — LIVE ROSTER (CEO requirement, 08/12/26)        */}
      {/* One card per shift scheduled today; employees who are inside  */}
      {/* their shift window right now are flagged ACTIVE NOW.          */}
      {/* Rendered inside the Roster tab only, so switching to Assign   */}
      {/* Shift or Templates puts that tab's content right at the top.  */}
      {/* ============================================================ */}
      {activeTab === "matrix" && (
      <>
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-500" />
                On Shift Now
              </CardTitle>
              <CardDescription className="text-xs">
                Employees scheduled on each shift today, checked live against the current shift window
                {onShiftNow?.timeZone ? ` (${onShiftNow.timeZone})` : ""}. Auto-refreshes every minute.
              </CardDescription>
            </div>
            {onShiftNow && (
              <Badge variant="secondary" className="text-xs font-medium w-fit">
                {onShiftNow.shifts?.length || 0} shifts · {onShiftNow.totalOnDutyEmployees || 0} employees on duty
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4">
          {loadingOnShiftNow ? (
            <div className="py-10 text-center text-slate-400 text-sm">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-500" />
              Checking today's roster...
            </div>
          ) : !onShiftNow?.shifts?.length ? (
            <div className="py-10 text-center text-slate-500 text-sm">
              No shifts scheduled for today.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {onShiftNow.shifts.map((group: any) => (
                <div
                  key={group.shiftId}
                  className={`rounded-xl border p-3 ${
                    group.isNow
                      ? "border-emerald-300 bg-emerald-50/50"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  {/* Shift header + live status badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {group.isNightShift || group.isOvernight ? (
                        <Moon className="w-4 h-4 text-indigo-600 shrink-0" />
                      ) : (
                        <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{group.shiftName}</div>
                        <div className="text-[11px] text-slate-500">
                          {group.startTime} – {group.endTime}
                          {group.isOvernight ? " (overnight)" : ""}
                        </div>
                      </div>
                    </div>
                    {group.isNow ? (
                      <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[10px] font-bold tracking-wide">
                        ACTIVE NOW
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold ${
                          group.status === "UPCOMING"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : "bg-slate-100 text-slate-400 border-slate-200"
                        }`}
                      >
                        {group.status === "UPCOMING" ? "Upcoming" : "Ended"}
                      </Badge>
                    )}
                  </div>

                  {/* Scheduled count + deep link into the attendance register
                      for this shift (CEO cross-link: shifts ↔ attendance) */}
                  <div className="flex items-center justify-between gap-2 mt-2 mb-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      {group.employees.length} employee{group.employees.length === 1 ? "" : "s"} scheduled
                    </div>
                    <Link
                      href={shiftAttendanceHref(group.shiftId)}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-600 shadow-xs hover:bg-indigo-50"
                      title={`Open the attendance register for ${group.shiftName}`}
                    >
                      View attendance
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>

                  {/* Employee chips: avatar, name, code, department, clock-in state */}
                  <div className="flex flex-wrap gap-2">
                    {group.employees.map((emp: any) => (
                      <div
                        key={emp.id}
                        className="flex items-center gap-2 rounded-full border border-slate-200 bg-white pl-1 pr-3 py-1"
                      >
                        <Avatar className="h-6 w-6">
                          <AvatarImage
                            src={getProfilePhotoUrl(emp.profilePhoto)}
                            alt={`${emp.firstName} ${emp.lastName}`}
                            className="object-cover"
                          />
                          <AvatarFallback className="text-[10px] font-bold bg-indigo-50 text-indigo-700">
                            {getInitials(emp.firstName, emp.lastName)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="leading-tight max-w-[190px]">
                          <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                            <span className="truncate">{emp.firstName} {emp.lastName}</span>
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                emp.clockedInToday ? "bg-emerald-500" : "bg-slate-300"
                              }`}
                              title={emp.clockedInToday ? "Clocked in today" : "Not clocked in yet"}
                            />
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {emp.employeeCode ? `${emp.employeeCode} • ` : ""}
                            {emp.department} • {emp.designation}
                            {emp.clockedInToday ? " • Clocked In" : ""}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ============================================================ */}
      {/* ATTENDANCE BY SHIFT — TODAY (CEO cross-link, 08/12/26)        */}
      {/* Per-shift Present / Late / Absent / On-leave counts joined    */}
      {/* with today's Attendance records so shifts and attendance      */}
      {/* read as one connected system.                                 */}
      {/* ============================================================ */}
      <SectionCard
        title="Attendance by shift — today"
        icon={ClipboardCheck}
        subtitle={`Shift-wise roster: expand a shift to see who is on shift now, who completed it, who missed the punch, plus on-leave and half-day groupings${shiftAttendance?.timeZone ? ` (${shiftAttendance.timeZone})` : ""}. Auto-refreshes every minute.`}
        actions={
          <Link href={attendanceRegisterHref} className={btn.outline} title="Open the full attendance register">
            Open attendance register
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      >
        {loadingShiftAttendance ? (
          <div className="py-8 text-center text-slate-400 text-sm">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-500" />
            Joining shifts with today's attendance...
          </div>
        ) : !shiftAttendance?.shifts?.length ? (
          <div className="py-8 text-center text-slate-500 text-sm">
            No shifts scheduled for today, so there is no per-shift attendance to correlate yet.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Totals strip */}
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-xs font-medium">
                {shiftAttendance.totals?.scheduled || 0} scheduled across {shiftAttendance.totals?.shifts || 0} shifts
              </Badge>
              <StatusChip tone="success">Present {shiftAttendance.totals?.present || 0}</StatusChip>
              <StatusChip tone="warning">Late {shiftAttendance.totals?.late || 0}</StatusChip>
              <StatusChip tone="danger">Absent {shiftAttendance.totals?.absent || 0}</StatusChip>
              <StatusChip tone="info">On leave {shiftAttendance.totals?.onLeave || 0}</StatusChip>
              {(shiftAttendance.totals?.halfDay || 0) > 0 && (
                <StatusChip tone="warning">Half day {shiftAttendance.totals.halfDay}</StatusChip>
              )}
              {(shiftAttendance.totals?.pendingFieldApproval || 0) > 0 && (
                <StatusChip tone="violet">Field approval pending {shiftAttendance.totals.pendingFieldApproval}</StatusChip>
              )}
              {(shiftAttendance.totals?.clockedIn || 0) > 0 && (
                <StatusChip tone="neutral">Clocked in {shiftAttendance.totals.clockedIn}</StatusChip>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              {/* Present counts per shift */}
              <div className="lg:col-span-2">
                <p className="mb-2 text-xs font-semibold text-slate-600">
                  Employees present (incl. late) per shift
                </p>
                <HBars
                  data={shiftAttendance.shifts.map((s: any) => ({
                    label: s.shiftName,
                    value: (s.present || 0) + (s.late || 0),
                  }))}
                  colors={["#059669"]}
                  format={(n: number) => `${n}`}
                />
              </div>

              {/* Shift-wise roster view: segmented status control + expandable
                  shift rows (CEO requirement, 08/12/26) */}
              <div className="lg:col-span-3 space-y-2.5">
                {/* Segmented control: Active now · Upcoming · Completed shifts */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200">
                    {(["ACTIVE", "UPCOMING", "ENDED"] as const).map((view) => (
                      <button
                        key={view}
                        type="button"
                        onClick={() => setShiftView(view)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                          shiftView === view
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {view === "ACTIVE" ? "Active now" : view === "UPCOMING" ? "Upcoming" : "Completed shifts"}
                        <span
                          className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums ${
                            shiftView === view
                              ? "bg-slate-900 text-white"
                              : "bg-slate-200 text-slate-500"
                          }`}
                        >
                          {shiftViewCounts[view]}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {shiftRows.length === 0 ? (
                  <div className="py-6 text-center text-slate-500 text-xs rounded-lg border border-dashed border-slate-200">
                    No {shiftView === "ACTIVE" ? "shifts are live right now" : shiftView === "UPCOMING" ? "upcoming shifts today" : "completed shifts today"}.
                  </div>
                ) : (
                  shiftRows.map((s: any) => {
                    const groups = groupShiftEmployees(s);
                    const isExpanded = effectiveExpandedShifts.has(s.shiftId);
                    return (
                      <div
                        key={s.shiftId}
                        className={`rounded-lg border ${
                          s.isNow ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200 bg-white"
                        }`}
                      >
                        {/* Shift header: expand toggle + deep link */}
                        <div className="flex items-start justify-between gap-2 p-2.5 pb-2">
                          <button
                            type="button"
                            onClick={() => toggleShiftExpanded(s.shiftId)}
                            className="flex-1 min-w-0 text-left group/shift"
                            title={isExpanded ? "Collapse shift roster" : "Expand shift roster"}
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              {s.isNightShift || s.isOvernight ? (
                                <Moon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              ) : (
                                <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              )}
                              <span className="truncate text-xs font-semibold text-slate-800">
                                {s.shiftName}
                                <span className="ml-1.5 font-normal tabular-nums text-slate-400">
                                  {s.startTime} – {s.endTime}
                                </span>
                              </span>
                              {s.isNow ? (
                                <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[9px] font-bold tracking-wide">
                                  ACTIVE NOW
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className={`text-[9px] font-semibold ${
                                    s.status === "UPCOMING"
                                      ? "bg-amber-50 text-amber-700 border-amber-200"
                                      : "bg-slate-100 text-slate-400 border-slate-200"
                                  }`}
                                >
                                  {s.status === "UPCOMING" ? "Upcoming" : "Ended"}
                                </Badge>
                              )}
                              <ChevronDown
                                className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${
                                  isExpanded ? "rotate-180" : ""
                                }`}
                              />
                            </div>
                            {/* Counts per group (mini chips) */}
                            <div className="flex flex-wrap items-center gap-1.5 mt-2">
                              <StatusChip tone="neutral">Scheduled {s.scheduled}</StatusChip>
                              <StatusChip tone="success">Present {s.present}</StatusChip>
                              <StatusChip tone="warning">Late {s.late}</StatusChip>
                              <StatusChip tone="danger">Absent {s.absent}</StatusChip>
                              <StatusChip tone="info">On leave {s.onLeave}</StatusChip>
                              {s.halfDay > 0 && <StatusChip tone="warning">Half day {s.halfDay}</StatusChip>}
                              {s.pendingFieldApproval > 0 && (
                                <StatusChip tone="violet">Field approval pending {s.pendingFieldApproval}</StatusChip>
                              )}
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <ProgressBar
                                value={s.attendanceRate}
                                tone={s.attendanceRate >= 80 ? "emerald" : s.attendanceRate >= 50 ? "amber" : "rose"}
                                className="flex-1"
                              />
                              <span className="text-[11px] font-semibold tabular-nums text-slate-500">
                                {s.attendanceRate}% attendance
                              </span>
                            </div>
                          </button>
                          <Link
                            href={shiftAttendanceHref(s.shiftId)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 mt-0.5 shrink-0"
                            title={`Open the attendance register for ${s.shiftName}`}
                          >
                            View attendance
                            <ArrowRight className="w-3 h-3" />
                          </Link>
                        </div>

                        {/* Expanded: employee-level status groupings */}
                        {isExpanded && (
                          <div className="border-t border-slate-100 px-2.5 py-2.5 space-y-3">
                            {renderRosterGroup(presentGroupTitle(s), groups.present, "success", presentChip)}
                            {renderRosterGroup("Missed / absent (no punch)", groups.absent, "danger", () => (
                              <StatusChip tone="danger">Absent</StatusChip>
                            ))}
                            {renderRosterGroup("On leave", groups.leave, "info", () => (
                              <StatusChip tone="neutral">On leave</StatusChip>
                            ))}
                            {renderRosterGroup("Half day", groups.halfDay, "warning", () => (
                              <StatusChip tone="warning">Half day</StatusChip>
                            ))}
                            {renderRosterGroup("Field approval pending", groups.pending, "violet", () => (
                              <StatusChip tone="violet">Pending</StatusChip>
                            ))}
                            {!s.employees?.length && (
                              <div className="text-[11px] text-slate-400 text-center py-1">
                                No employees scheduled on this shift today.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </SectionCard>
      </>
      )}

      {/* ============================================================ */}
      {/* TAB 1: VISUAL ROSTER MATRIX GRID */}
      {/* ============================================================ */}
      {activeTab === "matrix" && (
        <div className="space-y-4">
          {/* Filter & Navigation Bar */}
          <Card className="border-slate-200 shadow-sm">
            <CardContent className="p-4 flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 bg-slate-50 border rounded-md px-2 py-1">
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleNavigateWeek(-7)}>
                    <ChevronLeft className="w-4 h-4 text-slate-600" />
                  </Button>
                  <span className="text-xs font-medium text-slate-700 px-2">
                    {matrixStartDate} <span className="text-slate-400">to</span> {matrixEndDate}
                  </span>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleNavigateWeek(7)}>
                    <ChevronRight className="w-4 h-4 text-slate-600" />
                  </Button>
                </div>

                {/* v3.41.0 — copy this week's roster to another week */}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() => {
                    setCopyWeekForm({ fromWeekStart: matrixStartDate || "", toWeekStart: "", overwriteExisting: false });
                    setIsCopyWeekOpen(true);
                  }}
                >
                  <Copy className="w-3.5 h-3.5 mr-1 text-violet-500" /> Copy week
                </Button>

                <div className="flex items-center gap-2">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={departmentFilter}
                    onChange={(e) => setDepartmentFilter(e.target.value)}
                    className="border rounded-md px-2 py-1 text-xs bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="">All Departments</option>
                    {departments?.map((dept: any) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* v4.0: Department-wise grouping toggle (CEO requirement) */}
                <button
                  type="button"
                  onClick={() => setGroupByDepartment((v) => !v)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
                    groupByDepartment
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Group by Department
                </button>
              </div>

              {/* Legend */}
              <div className="flex items-center gap-3 text-xs text-slate-600">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Day Shift
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-600"></span> Night Shift 🌙
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300"></span> Day Off
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> Swap/Override
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Matrix Grid Table */}
          <Card className="border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-slate-800">Shift Roster Grid</CardTitle>
                  <CardDescription className="text-xs">
                    Showing scheduled shifts, rotational assignments, and approved swap overrides.
                  </CardDescription>
                </div>
                <Badge variant="secondary" className="text-xs font-medium">
                  {rosterMatrix?.totalEmployees || 0} Staff Members
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {loadingMatrix ? (
                <div className="py-16 text-center text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                  Loading Roster Matrix...
                </div>
              ) : rosterMatrix?.matrix?.length === 0 ? (
                <div className="py-16 text-center text-slate-500 text-sm">
                  No employee schedules found in the selected date window.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table className="w-full text-xs">
                    <TableHeader className="bg-slate-100/70 border-b border-slate-200">
                      <TableRow>
                        <TableHead className="min-w-[180px] font-semibold text-slate-900 sticky left-0 bg-slate-100 z-10">
                          Employee
                        </TableHead>
                        {rosterMatrix?.days?.map((d: string) => {
                          const dateObj = new Date(d);
                          const dayName = dateObj.toLocaleDateString("en-US", { weekday: "short" });
                          const isWeekend = dayName === "Sun" || dayName === "Sat";
                          return (
                            <TableHead
                              key={d}
                              className={`text-center min-w-[120px] font-semibold ${
                                isWeekend ? "bg-slate-200/50 text-slate-800" : "text-slate-700"
                              }`}
                            >
                              <div className="text-[11px] font-bold uppercase">{dayName}</div>
                              <div className="text-[10px] text-slate-500">{d.slice(5)}</div>
                            </TableHead>
                          );
                        })}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(() => {
                        // v4.0: "Group by Department" — when enabled, rows are
                        // grouped under department header rows.
                        const rows: any[] = rosterMatrix?.matrix || [];
                        const renderRow = (row: any) => (
                        <TableRow key={row.employeeId} className="hover:bg-slate-50/50">
                          {/* Sticky Employee Identity Cell */}
                          <TableCell className="font-medium sticky left-0 bg-white z-10 border-r border-slate-100">
                            <div className="font-semibold text-slate-900">{row.employeeName}</div>
                            <div className="text-[11px] text-slate-400">
                              {row.employeeCode ? `${row.employeeCode} • ` : ""}
                              {row.department}
                            </div>
                          </TableCell>

                          {/* Day Cells */}
                          {rosterMatrix?.days?.map((d: string) => {
                            const cell = row.days?.[d];
                            if (!cell || cell.shiftName === "Unassigned") {
                              return (
                                <TableCell key={d} className="text-center p-2 text-slate-300">
                                  —
                                </TableCell>
                              );
                            }

                            if (cell.isDayOff) {
                              return (
                                <TableCell key={d} className="text-center p-2">
                                  <span className="inline-block px-2 py-1 rounded bg-slate-100 text-slate-500 text-[11px] font-medium border border-slate-200">
                                    Off
                                  </span>
                                </TableCell>
                              );
                            }

                            return (
                              <TableCell key={d} className="text-center p-2">
                                <div
                                  className={`rounded-md p-1.5 text-[11px] border leading-tight ${
                                    cell.isOverride
                                      ? "bg-amber-50 text-amber-900 border-amber-200"
                                      : cell.isNightShift
                                      ? "bg-indigo-50 text-indigo-900 border-indigo-200"
                                      : "bg-emerald-50 text-emerald-900 border-emerald-200"
                                  }`}
                                >
                                  <div className="font-semibold truncate flex items-center justify-center gap-1">
                                    {cell.isNightShift && <Moon className="w-3 h-3 text-indigo-600" />}
                                    {cell.shiftName}
                                  </div>
                                  <div className="text-[10px] opacity-75 mt-0.5">
                                    {cell.startTime} - {cell.endTime}
                                  </div>
                                  {cell.isOverride && (
                                    <div className="text-[9px] font-medium text-amber-700 mt-0.5">
                                      Swap Override
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            );
                          })}
                        </TableRow>
                        );
                        if (!groupByDepartment) {
                          return rows.map(renderRow);
                        }
                        const groups = new Map<string, any[]>();
                        for (const row of rows) {
                          const key = row.department || "Unassigned";
                          if (!groups.has(key)) groups.set(key, []);
                          groups.get(key)!.push(row);
                        }
                        const elements: any[] = [];
                        Array.from(groups.keys())
                          .sort()
                          .forEach((deptName) => {
                            const members = groups.get(deptName)!;
                            elements.push(
                              <TableRow
                                key={`dept-header-${deptName}`}
                                className="bg-slate-100/80 hover:bg-slate-100/80"
                              >
                                <TableCell
                                  colSpan={(rosterMatrix?.days?.length || 0) + 1}
                                  className="py-2"
                                >
                                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                                    <Layers className="w-3.5 h-3.5 text-indigo-500" />
                                    {deptName}
                                    <Badge variant="secondary" className="text-[10px] font-semibold">
                                      {members.length} employees
                                    </Badge>
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                            members.forEach((row: any) => elements.push(renderRow(row)));
                          });
                        return elements;
                      })()}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: BULK & ROTATIONAL ROSTER GENERATOR */}
      {/* ============================================================ */}
      {activeTab === "bulk" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Generator Config Card */}
          <Card className="lg:col-span-2 border-slate-200 shadow-sm">
            <CardHeader className="bg-slate-50/75 border-b border-slate-100">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-slate-900">
                    {bulkMode === "RANGE" ? "Assign a Shift" : "Rotation Pattern (advanced)"}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {bulkMode === "RANGE"
                      ? "Pick who gets the shift, pick the shift, pick the days — done."
                      : "Build a repeating cycle (e.g. 2 Morning, 2 Evening, 2 Night, 1 Off) for selected employees."}
                  </CardDescription>
                </div>
                <div className="flex items-center bg-slate-200 p-0.5 rounded-md text-xs">
                  <button
                    onClick={() => setBulkMode("RANGE")}
                    className={`px-2.5 py-1 rounded font-medium ${
                      bulkMode === "RANGE" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                    }`}
                  >
                    Simple Assign
                  </button>
                  <button
                    onClick={() => setBulkMode("ROTATION")}
                    className={`px-2.5 py-1 rounded font-medium ${
                      bulkMode === "ROTATION" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                    }`}
                  >
                    Rotation Pattern
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-6 space-y-5">
              {bulkMode === "RANGE" ? (
              <>
              {/* STEP 1 — WHO */}
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Step 1 · Who should get this shift?
                </label>
                <div className="flex flex-wrap gap-2 mb-3 text-xs">
                  {(["DEPARTMENT", "BRANCH", "ROLE", "EMPLOYEES"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        setBulkForm({
                          ...bulkForm,
                          targetType: t,
                          // keep one criteria at a time clean
                          ...(t !== "DEPARTMENT" ? { departmentId: "" } : {}),
                          ...(t !== "BRANCH" ? { branchId: "" } : {}),
                          ...(t !== "ROLE" ? { role: "" } : {}),
                        })
                      }
                      className={`px-3 py-1.5 rounded-md font-semibold border transition-colors ${
                        bulkForm.targetType === t
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {t === "DEPARTMENT"
                        ? "By Department"
                        : t === "BRANCH"
                          ? "By Branch"
                          : t === "ROLE"
                            ? "By Role"
                            : "Pick Employees"}
                    </button>
                  ))}
                </div>

                {bulkForm.targetType === "DEPARTMENT" && (
                  <select
                    value={bulkForm.departmentId}
                    onChange={(e) => setBulkForm({ ...bulkForm, departmentId: e.target.value })}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="">— Choose department —</option>
                    {departments?.map((dept: any) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                )}

                {bulkForm.targetType === "BRANCH" && (
                  <select
                    value={bulkForm.branchId}
                    onChange={(e) => setBulkForm({ ...bulkForm, branchId: e.target.value })}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="">— Choose branch —</option>
                    {branchList.map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}

                {bulkForm.targetType === "ROLE" && (
                  <select
                    value={bulkForm.role}
                    onChange={(e) => setBulkForm({ ...bulkForm, role: e.target.value })}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="">— Choose role —</option>
                    {ROLES_ASSIGNABLE.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                )}

                {bulkForm.targetType === "EMPLOYEES" &&
                  renderEmployeePicker(bulkForm.employeeIds, (ids) =>
                    setBulkForm({ ...bulkForm, employeeIds: ids })
                  )}
              </div>

              {/* STEP 2 — WHICH SHIFT */}
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Step 2 · Which shift?
                </label>
                <select
                  value={bulkForm.isDayOff ? "OFF" : bulkForm.shiftId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "OFF") {
                      setBulkForm({ ...bulkForm, isDayOff: true, shiftId: "" });
                    } else {
                      setBulkForm({ ...bulkForm, isDayOff: false, shiftId: val });
                    }
                  }}
                  className="w-full border rounded-md p-2 text-sm bg-white"
                >
                  <option value="">— Choose shift —</option>
                  <option value="OFF">Day Off (no shift)</option>
                  {shifts?.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime} - {s.endTime}) {s.isNightShift ? "🌙 Night" : "☀️ Day"}
                    </option>
                  ))}
                </select>
              </div>

              {/* STEP 3 — WHICH DAYS */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">From</label>
                  <Input
                    type="date"
                    value={bulkForm.startDate}
                    onChange={(e) => setBulkForm({ ...bulkForm, startDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">To</label>
                  <Input
                    type="date"
                    value={bulkForm.endDate}
                    onChange={(e) => setBulkForm({ ...bulkForm, endDate: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Only on these days (leave all on to use every day in the range)
                </label>
                <div className="flex flex-wrap gap-2 text-xs">
                  {[
                    { label: "Mon", day: 1 },
                    { label: "Tue", day: 2 },
                    { label: "Wed", day: 3 },
                    { label: "Thu", day: 4 },
                    { label: "Fri", day: 5 },
                    { label: "Sat", day: 6 },
                    { label: "Sun", day: 0 },
                  ].map((item) => {
                    const active = bulkForm.daysOfWeek.includes(item.day);
                    return (
                      <button
                        key={item.day}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? bulkForm.daysOfWeek.filter((d) => d !== item.day)
                            : [...bulkForm.daysOfWeek, item.day];
                          setBulkForm({ ...bulkForm, daysOfWeek: next });
                        }}
                        className={`px-3 py-1.5 rounded-md font-medium border transition-colors ${
                          active
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* OPTIONS — overwrite semantics */}
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="bulkOverwrite"
                  checked={bulkForm.overwrite}
                  onChange={(e) => setBulkForm({ ...bulkForm, overwrite: e.target.checked })}
                  className="w-4 h-4 text-emerald-600 rounded"
                />
                <label htmlFor="bulkOverwrite" className="text-xs font-medium text-slate-700 cursor-pointer">
                  Replace existing schedules on those days
                  <span className="text-slate-400 font-normal">
                    {" "}
                    (leave unchecked to keep days that already have a schedule)
                  </span>
                </label>
              </div>

              {/* LIVE PREVIEW */}
              <div
                className={`rounded-md border p-3.5 text-xs space-y-1.5 ${
                  bulkTargetEmployees.length > 0 && (bulkForm.shiftId || bulkForm.isDayOff)
                    ? "border-indigo-200 bg-indigo-50/60"
                    : "border-slate-200 bg-slate-50"
                }`}
              >
                {!bulkForm.departmentId &&
                !bulkForm.branchId &&
                !bulkForm.role &&
                (bulkForm.targetType !== "EMPLOYEES" || bulkForm.employeeIds.length === 0) ? (
                  <div className="text-slate-500">
                    Choose a department, branch or role above — or pick employees — and a live
                    summary of who gets the shift appears here.
                  </div>
                ) : (
                  <>
                    <div className="font-semibold text-slate-800">
                      {bulkForm.isDayOff
                        ? "A Day Off"
                        : bulkSelectedShift
                          ? `${bulkSelectedShift.name} (${bulkSelectedShift.startTime} - ${bulkSelectedShift.endTime})`
                          : "The selected shift"}{" "}
                      →{" "}
                      <span className="text-indigo-700">
                        {bulkTargetEmployees.length} active employee{bulkTargetEmployees.length === 1 ? "" : "s"}
                      </span>
                      {bulkCriteriaLabel ? ` · ${bulkCriteriaLabel}` : ""} · {bulkDayCount} day
                      {bulkDayCount === 1 ? "" : "s"} ={" "}
                      {bulkTargetEmployees.length * bulkDayCount} schedule entr
                      {bulkTargetEmployees.length * bulkDayCount === 1 ? "y" : "ies"}
                    </div>
                    {bulkPreviewNames.length > 0 && (
                      <div className="text-slate-500 leading-relaxed">
                        {bulkPreviewNames.join(", ")}
                        {bulkTargetEmployees.length > BULK_NAMES_PREVIEW_LIMIT &&
                          ` and ${bulkTargetEmployees.length - BULK_NAMES_PREVIEW_LIMIT} more`}
                      </div>
                    )}
                    {bulkTargetEmployees.length === 0 && (
                      <div className="text-amber-700">
                        No active employees match this selection yet.
                      </div>
                    )}
                    <div className="text-slate-400">
                      {bulkForm.overwrite
                        ? "Existing schedules on the target days will be replaced."
                        : "Days that already have a schedule will be kept untouched."}
                      {bulkForm.daysOfWeek.length > 0 &&
                        bulkForm.daysOfWeek.length < 7 &&
                        " · Weekend/weekday filters apply."}
                    </div>
                  </>
                )}
              </div>

              <Button
                onClick={() => {
                  // v3.51.0 — DEPARTMENT targets go through the dedicated
                  // /schedules/bulk-assign-department endpoint (backend-side
                  // department resolution + manager-scope assertion).
                  if (bulkForm.targetType === "DEPARTMENT" && bulkForm.departmentId) {
                    bulkAssignDeptMutation.mutate({
                      departmentId: bulkForm.departmentId,
                      shiftId: bulkForm.isDayOff ? undefined : bulkForm.shiftId,
                      isDayOff: bulkForm.isDayOff,
                      startDate: bulkForm.startDate,
                      endDate: bulkForm.endDate,
                      daysOfWeek: bulkForm.daysOfWeek,
                      overwrite: bulkForm.overwrite,
                    });
                    return;
                  }
                  const payload: any = {
                    startDate: bulkForm.startDate,
                    endDate: bulkForm.endDate,
                    daysOfWeek: bulkForm.daysOfWeek,
                    overwrite: bulkForm.overwrite,
                    isDayOff: bulkForm.isDayOff,
                    shiftId: bulkForm.isDayOff ? undefined : bulkForm.shiftId,
                    overrideConflict: false,
                  };
                  if (bulkForm.targetType === "EMPLOYEES") payload.employeeIds = bulkForm.employeeIds;
                  if (bulkForm.targetType === "DEPARTMENT") payload.departmentId = bulkForm.departmentId;
                  if (bulkForm.targetType === "BRANCH") payload.branchId = bulkForm.branchId;
                  if (bulkForm.targetType === "ROLE") payload.role = bulkForm.role;
                  bulkAssignMutation.mutate(payload);
                }}
                disabled={
                  bulkAssignMutation.isPending ||
                  bulkAssignDeptMutation.isPending ||
                  (!bulkForm.shiftId && !bulkForm.isDayOff) ||
                  bulkTargetEmployees.length === 0 ||
                  bulkDayCount === 0
                }
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {bulkAssignMutation.isPending || bulkAssignDeptMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 mr-2" />
                )}
                Assign {bulkForm.isDayOff ? "Day Off" : bulkSelectedShift?.name || "shift"} to{" "}
                {bulkTargetEmployees.length} employee{bulkTargetEmployees.length === 1 ? "" : "s"}
              </Button>
              </>
              ) : (
                /* Mode 2: Rotational Pattern Builder */
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Step 1 · Who follows this rotation?
                    </label>
                    {renderEmployeePicker(rotationForm.employeeIds, (ids) =>
                      setRotationForm({ ...rotationForm, employeeIds: ids })
                    )}
                    <p className="text-[11px] text-slate-400 mt-1">
                      {rotationForm.employeeIds.length} employee
                      {rotationForm.employeeIds.length === 1 ? "" : "s"} selected
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Rotation Starts On</label>
                      <Input
                        type="date"
                        value={rotationForm.startDate}
                        onChange={(e) => setRotationForm({ ...rotationForm, startDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Number of Cycles to Repeat
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={12}
                        value={rotationForm.cycles}
                        onChange={(e) => setRotationForm({ ...rotationForm, cycles: parseInt(e.target.value) || 1 })}
                      />
                    </div>
                  </div>

                  {/* Pattern Steps Builder */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-semibold text-slate-700">
                        Cyclical Shift Pattern Sequence ({rotationForm.pattern.length} Days per Cycle)
                      </label>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setRotationForm({
                            ...rotationForm,
                            pattern: [...rotationForm.pattern, { shiftId: "", isDayOff: false }],
                          })
                        }
                        className="h-7 text-xs"
                      >
                        <Plus className="w-3 h-3 mr-1" /> Add Step
                      </Button>
                    </div>

                    <div className="space-y-2">
                      {rotationForm.pattern.map((step, idx) => (
                        <div key={idx} className="flex items-center gap-2 bg-slate-50 p-2 rounded-md border text-xs">
                          <span className="font-bold text-slate-500 w-12">Day {idx + 1}</span>
                          <select
                            value={step.shiftId || (step.isDayOff ? "OFF" : "")}
                            onChange={(e) => {
                              const val = e.target.value;
                              const updated = [...rotationForm.pattern];
                              if (val === "OFF") {
                                updated[idx] = { shiftId: "", isDayOff: true };
                              } else {
                                updated[idx] = { shiftId: val, isDayOff: false };
                              }
                              setRotationForm({ ...rotationForm, pattern: updated });
                            }}
                            className="flex-1 border rounded p-1.5 bg-white text-xs"
                          >
                            <option value="">-- Choose Shift or Off --</option>
                            <option value="OFF">⛔ Statutory Day Off</option>
                            {shifts?.map((s: any) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.startTime} - {s.endTime}) {s.isNightShift ? "🌙" : "☀️"}
                              </option>
                            ))}
                          </select>
                          {rotationForm.pattern.length > 1 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0 text-rose-500 hover:text-rose-700"
                              onClick={() => {
                                const updated = rotationForm.pattern.filter((_, i) => i !== idx);
                                setRotationForm({ ...rotationForm, pattern: updated });
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <Button
                    onClick={() => {
                      applyRotationMutation.mutate({
                        ...rotationForm,
                        overrideConflict: false,
                      });
                    }}
                    disabled={applyRotationMutation.isPending || rotationForm.employeeIds.length === 0}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {applyRotationMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <Repeat className="w-4 h-4 mr-2" />
                    )}
                    Generate & Rollout Rotational Roster
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Quick Info & Statutory Standards Card */}
          <Card className="border-slate-200 shadow-sm bg-slate-50/50">
            <CardHeader>
              <CardTitle className="text-sm font-semibold flex items-center text-slate-800">
                <AlertTriangle className="w-4 h-4 mr-2 text-amber-500" /> Statutory Compliance Engine
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="bg-white p-3 rounded-md border border-slate-200">
                <div className="font-semibold text-slate-800 mb-0.5">11-Hour Minimum Rest Period</div>
                <div>
                  Statutory labor law mandates at least 11 consecutive hours of rest between consecutive shifts.
                  Scheduling an early morning shift immediately following a night shift will trigger an automatic
                  compliance block.
                </div>
              </div>

              <div className="bg-white p-3 rounded-md border border-slate-200">
                <div className="font-semibold text-slate-800 mb-0.5">Max 6 Consecutive Working Days</div>
                <div>
                  Employees cannot be scheduled for more than 6 consecutive working days without a statutory weekly rest
                  day. Rotational patterns automatically audit consecutive stretches.
                </div>
              </div>

              <div className="bg-white p-3 rounded-md border border-slate-200">
                <div className="font-semibold text-slate-800 mb-0.5">Night Shift Payroll Premium</div>
                <div>
                  All night shifts completed in this roster automatically accrue into monthly payroll as the
                  configured Night Shift Allowance rate u/s company settings.
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: WEEKLY PATTERN TEMPLATES (v3.41.0)                     */}
      {/* Save a Mon→Sun plan once, apply it to any set of employees    */}
      {/* over a date range; or copy a whole roster week forward.       */}
      {/* ============================================================ */}
      {activeTab === "patterns" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Builder */}
          <Card className="lg:col-span-1 border-slate-200 shadow-sm">
            <CardHeader className="bg-slate-50/75 border-b border-slate-100">
              <CardTitle className="text-base font-semibold">
                {editingTplId ? "Edit weekly pattern" : "New weekly pattern"}
              </CardTitle>
              <CardDescription className="text-xs">
                {editingTplId
                  ? `Updating “${editingTplName}” — change the weekday slots and save.`
                  : "Pick a shift (or a day off) for each weekday, save it, then apply it to employees for any number of weeks."}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <Input
                value={patternForm.name}
                onChange={(e) => setPatternForm({ ...patternForm, name: e.target.value })}
                placeholder="Pattern name (e.g. 3-shift rotation)"
                className="text-xs"
              />
              <Input
                value={patternForm.description}
                onChange={(e) => setPatternForm({ ...patternForm, description: e.target.value })}
                placeholder="Description (optional)"
                className="text-xs"
              />
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => (
                <div key={day} className="flex items-center gap-2">
                  <span className="w-9 text-[11px] font-semibold text-slate-600">{day}</span>
                  <select
                    value={patternForm.slots[i] ?? ""}
                    onChange={(e) => {
                      const slots = [...patternForm.slots];
                      slots[i] = e.target.value || null;
                      setPatternForm({ ...patternForm, slots });
                    }}
                    className="flex-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="">Day off</option>
                    {shifts?.map((s: any) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.startTime}-{s.endTime})
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              {editingTplId && (
                <button
                  type="button"
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 text-left"
                  onClick={() => {
                    setEditingTplId(null);
                    setEditingTplName("");
                    setPatternForm({ name: "", description: "", slots: Array(7).fill(null) });
                  }}
                >
                  ← Cancel editing, build a new pattern instead
                </button>
              )}
              {editingTplId ? (
                <Button
                  className="w-full bg-violet-600 hover:bg-violet-700 text-white"
                  disabled={
                    updateTemplateMutation.isPending ||
                    patternForm.slots.every((s) => !s)
                  }
                  onClick={() =>
                    updateTemplateMutation.mutate({
                      id: editingTplId,
                      data: {
                        name: patternForm.name,
                        description: patternForm.description || null,
                        slots: patternForm.slots.map((shiftId, weekday) => ({
                          weekday,
                          shiftId,
                          isDayOff: !shiftId,
                        })),
                      },
                    })
                  }
                >
                  {updateTemplateMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                  )}
                  Save changes to “{editingTplName}”
                </Button>
              ) : (
                <Button
                  className="w-full bg-violet-600 hover:bg-violet-700 text-white"
                  disabled={
                    !patternForm.name.trim() ||
                    patternForm.slots.every((s) => !s) ||
                    createTemplateMutation.isPending
                  }
                  onClick={() =>
                    createTemplateMutation.mutate({
                      name: patternForm.name,
                      description: patternForm.description,
                      slots: patternForm.slots.map((shiftId, weekday) => ({
                        weekday,
                        shiftId,
                        isDayOff: !shiftId,
                      })),
                    })
                  }
                >
                  {createTemplateMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <LayoutTemplate className="w-4 h-4 mr-2" />
                  )}
                  Save weekly pattern
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Saved patterns */}
          <div className="lg:col-span-2 space-y-3">
            {templatesLoading ? (
              <Card className="border-slate-200 shadow-sm"><CardContent className="p-6 text-center text-xs text-slate-500">Loading templates…</CardContent></Card>
            ) : !patternTemplates || patternTemplates.length === 0 ? (
              <Card className="border-slate-200 shadow-sm">
                <CardContent className="p-8 text-center">
                  <LayoutTemplate className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  <p className="text-sm font-medium text-slate-700">No weekly patterns yet</p>
                  <p className="text-xs text-slate-500 mt-1">Build your first pattern on the left — e.g. Morning/Morning/Off/Evening/Evening/Night/Off.</p>
                </CardContent>
              </Card>
            ) : (
              patternTemplates.map((t: any) => (
                <Card key={t.id} className="border-slate-200 shadow-sm">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{t.name}</p>
                        {t.description && (
                          <p className="text-xs text-slate-500 truncate">{t.description}</p>
                        )}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button
                          size="sm" variant="outline" className="h-7 text-[11px]"
                          onClick={() => {
                            // v3.51.0 — load this pattern into the builder for editing
                            const slots: (string | null)[] = Array(7).fill(null);
                            for (const s of t.slots || []) {
                              if (typeof s.weekday === "number" && s.weekday >= 0 && s.weekday <= 6) {
                                slots[s.weekday] = s.isDayOff ? null : s.shiftId ?? s.shift?.id ?? null;
                              }
                            }
                            setEditingTplId(t.id);
                            setEditingTplName(t.name || "pattern");
                            setPatternForm({ name: t.name || "", description: t.description || "", slots });
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm" variant="outline" className="h-7 text-[11px]"
                          onClick={() => {
                            setApplyTplId(applyTplId === t.id ? null : t.id);
                            setApplyTplForm({ startDate: matrixStartDate || "", weeks: 1, employeeIds: [], overwriteExisting: false });
                          }}
                        >
                          {applyTplId === t.id ? "Close" : "Apply…"}
                        </Button>
                        <Button
                          size="sm" variant="ghost"
                          className="h-7 text-[11px] text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            if (window.confirm(`Delete template "${t.name}"?`)) deleteTemplateMutation.mutate(t.id);
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => {
                        const slot = (t.slots || []).find((s: any) => s.weekday === i);
                        return (
                          <div
                            key={day}
                            className={`rounded-md px-1 py-1.5 text-center text-[10px] font-semibold border ${
                              slot?.shift?.colorCode
                                ? "text-white border-transparent"
                                : slot?.shift
                                  ? "bg-indigo-50 text-indigo-800 border-indigo-100"
                                  : "bg-slate-100 text-slate-400 border-slate-200"
                            }`}
                            style={slot?.shift?.colorCode ? { background: slot.shift.colorCode } : undefined}
                          >
                            <div className="opacity-70">{day}</div>
                            <div className="truncate">{slot?.shift?.name ?? "OFF"}</div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Inline apply form */}
                    {applyTplId === t.id && (
                      <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3 space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] font-semibold text-slate-600 block mb-1">Start date</label>
                            <Input
                              type="date"
                              value={applyTplForm.startDate}
                              onChange={(e) => setApplyTplForm({ ...applyTplForm, startDate: e.target.value })}
                              className="text-xs"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-slate-600 block mb-1">Weeks</label>
                            <Input
                              type="number" min={1} max={52}
                              value={applyTplForm.weeks}
                              onChange={(e) => setApplyTplForm({ ...applyTplForm, weeks: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                              className="text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                            Employees ({applyTplForm.employeeIds.length} selected)
                          </label>
                          {renderEmployeePicker(applyTplForm.employeeIds, (ids) =>
                            setApplyTplForm({ ...applyTplForm, employeeIds: ids })
                          )}
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={applyTplForm.overwriteExisting}
                            onChange={(e) => setApplyTplForm({ ...applyTplForm, overwriteExisting: e.target.checked })}
                          />
                          Replace existing schedules in the range
                        </label>
                        <Button
                          className="w-full bg-violet-600 hover:bg-violet-700 text-white"
                          disabled={
                            applyTemplateMutation.isPending ||
                            !applyTplForm.startDate ||
                            applyTplForm.employeeIds.length === 0
                          }
                          onClick={() =>
                            applyTemplateMutation.mutate({
                              id: t.id,
                              data: {
                                employeeIds: applyTplForm.employeeIds,
                                startDate: applyTplForm.startDate,
                                weeks: applyTplForm.weeks,
                                overwriteExisting: applyTplForm.overwriteExisting,
                              },
                            })
                          }
                        >
                          {applyTemplateMutation.isPending ? (
                            <Loader2 className="w-4 h-4 animate-spin mr-2" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 mr-2" />
                          )}
                          Apply “{t.name}” to {applyTplForm.employeeIds.length} employee(s) × {applyTplForm.weeks} week(s)
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: SHIFT TEMPLATES MANAGEMENT */}
      {/* ============================================================ */}
      {activeTab === "templates" && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-4 border-b">
            <div>
              <CardTitle className="text-base font-semibold">Active Shift Templates</CardTitle>
              <CardDescription className="text-xs">
                Configure shift boundaries, cross-midnight flags, and split shift rules.
              </CardDescription>
            </div>
            <Button
              onClick={() => {
                setEditingShift(null);
                setShiftForm({
                  name: "",
                  startTime: "09:00",
                  endTime: "17:00",
                  isNightShift: false,
                  allowMultiPunch: false,
                });
                setIsShiftModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-9"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" /> Create Shift Template
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-slate-50 text-xs">
                <TableRow>
                  <TableHead>Shift Name</TableHead>
                  <TableHead>Timings</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Multi-Punch / Split</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {shifts?.map((s: any) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-semibold text-slate-900">{s.name}</TableCell>
                    <TableCell>
                      {s.startTime} - {s.endTime}
                    </TableCell>
                    <TableCell>
                      {s.isNightShift ? (
                        <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[11px]">
                          🌙 Night Shift
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[11px]">
                          ☀️ Day Shift
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {s.allowMultiPunch ? (
                        <span className="text-emerald-600 font-medium">Allowed</span>
                      ) : (
                        <span className="text-slate-400">Disabled</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingShift(s);
                          setShiftForm({
                            name: s.name,
                            startTime: s.startTime,
                            endTime: s.endTime,
                            isNightShift: s.isNightShift,
                            allowMultiPunch: s.allowMultiPunch || false,
                          });
                          setIsShiftModalOpen(true);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5 text-slate-600" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="hover:text-rose-600"
                        onClick={() => deleteShiftMutation.mutate(s.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* ============================================================ */}
      {/* MODAL 1: CREATE / EDIT SHIFT TEMPLATE */}
      {/* ============================================================ */}
      <Dialog open={isShiftModalOpen} onOpenChange={setIsShiftModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingShift ? "Edit Shift Template" : "New Shift Template"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Shift Name</label>
              <Input
                placeholder="e.g. Night Emergency Shift"
                value={shiftForm.name}
                onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Start Time</label>
                <Input
                  type="time"
                  value={shiftForm.startTime}
                  onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">End Time</label>
                <Input
                  type="time"
                  value={shiftForm.endTime}
                  onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                />
              </div>
            </div>
            <div className="flex items-center space-x-2 pt-2">
              <input
                type="checkbox"
                id="isNightShift"
                checked={shiftForm.isNightShift}
                onChange={(e) => setShiftForm({ ...shiftForm, isNightShift: e.target.checked })}
                className="w-4 h-4 text-emerald-600 rounded"
              />
              <label htmlFor="isNightShift" className="font-medium text-slate-700 cursor-pointer">
                Cross-midnight / Night Shift (Eligible for Night Shift Allowance)
              </label>
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="allowMultiPunch"
                checked={shiftForm.allowMultiPunch}
                onChange={(e) => setShiftForm({ ...shiftForm, allowMultiPunch: e.target.checked })}
                className="w-4 h-4 text-emerald-600 rounded"
              />
              <label htmlFor="allowMultiPunch" className="font-medium text-slate-700 cursor-pointer">
                Allow Split Sessions / Multi-Punch Verification
              </label>
            </div>
            <Button
              onClick={() => saveShiftMutation.mutate(shiftForm)}
              disabled={saveShiftMutation.isPending || !shiftForm.name}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white mt-2"
            >
              {saveShiftMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              {editingShift ? "Update Shift Template" : "Save Shift Template"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ============================================================ */}
      {/* MODAL 2: STATUTORY COMPLIANCE CONFLICT OVERRIDE DIALOG */}
      {/* ============================================================ */}
      {/* v3.41.0 — Copy week dialog */}
      <Dialog open={isCopyWeekOpen} onOpenChange={setIsCopyWeekOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">Copy roster week</DialogTitle>
            <DialogDescription className="text-xs">
              Clone the source week's shifts and day-offs onto the target week (same weekday alignment).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">From week (source)</label>
              <Input
                type="date"
                value={copyWeekForm.fromWeekStart}
                onChange={(e) => setCopyWeekForm({ ...copyWeekForm, fromWeekStart: e.target.value })}
                className="text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">To week (target)</label>
              <Input
                type="date"
                value={copyWeekForm.toWeekStart}
                onChange={(e) => setCopyWeekForm({ ...copyWeekForm, toWeekStart: e.target.value })}
                className="text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={copyWeekForm.overwriteExisting}
                onChange={(e) => setCopyWeekForm({ ...copyWeekForm, overwriteExisting: e.target.checked })}
              />
              Replace existing schedules in the target week
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsCopyWeekOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-violet-600 hover:bg-violet-700 text-white"
              disabled={
                copyWeekMutation.isPending ||
                !copyWeekForm.fromWeekStart ||
                !copyWeekForm.toWeekStart
              }
              onClick={() => copyWeekMutation.mutate(copyWeekForm)}
            >
              {copyWeekMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : (
                <Copy className="w-4 h-4 mr-2" />
              )}
              Copy week
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isConflictModalOpen} onOpenChange={setIsConflictModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600 text-base">
              <AlertTriangle className="w-5 h-5" /> Statutory Compliance Conflicts Detected
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              The automated compliance engine detected rest-period or consecutive-day labor law violations.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 max-h-60 overflow-y-auto py-2">
            {complianceConflicts.map((c, idx) => (
              <div key={idx} className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs">
                <div className="font-semibold text-rose-800 flex items-center justify-between">
                  <span>{c.type === "REST_PERIOD_VIOLATION" ? "Rest Period Violation (<11h)" : "Max 6 Days Violation"}</span>
                  <span className="text-[10px] text-rose-500">{c.date}</span>
                </div>
                <div className="text-rose-700 mt-1">{c.message}</div>
              </div>
            ))}
          </div>

          <div className="pt-2">
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Manager Justification Reason (Required for Audit Trail)
            </label>
            <Input
              placeholder="e.g. Critical hospital emergency / production line coverage"
              onChange={(e) => {
                if (pendingAction === "BULK") {
                  setBulkForm({ ...bulkForm, overrideReason: e.target.value });
                } else {
                  setRotationForm({ ...rotationForm, overrideReason: e.target.value });
                }
              }}
              className="text-xs"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button variant="outline" size="sm" onClick={() => setIsConflictModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmOverride}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              Acknowledge & Force Override
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
