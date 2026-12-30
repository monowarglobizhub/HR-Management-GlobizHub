"use client";

import api, { resolveAssetUrl, settingsApi, organizationApi, employeesApi } from "@/lib/api";
// v3.41.0 — searchable employee pickers for branch head / HR head
import EmployeeSearchSelect from "@/components/ui/employee-search-select";
import { MapsLinkField } from "@/components/settings/MapsLinkField";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState, useEffect, useRef } from "react";
import { COUNTRIES, INDIA_STATES, detectTimeFormat, formatClockLabel } from "@/lib/locations";
import {
  Loader2,
  Save,
  MapPin,
  Wifi,
  Clock,
  Shield,
  Building,
  Network,
  Banknote,
  Plus,
  Trash2,
  Upload,
  X,
  IdCard,
  Sparkles,
  Check,
  Calendar,
  CreditCard,
  Mail,
  Database,
  Megaphone,
  HeartPulse,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SettingsSkeleton } from "@/components/skeletons";
import EmailSettingsTab from "@/components/settings/EmailSettingsTab";
import MarqueeAdminSection from "@/components/settings/MarqueeAdminSection";
import InsuranceAdminSection from "@/components/settings/InsuranceAdminSection";
import StateCitySelect from "@/components/common/StateCitySelect";
import { useViewMode } from "@/context/ViewModeContext";
import { usePdfBranding } from "@/lib/use-pdf-branding";
import * as XLSX from "xlsx";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

const HOURS = Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => i.toString().padStart(2, "0"));

// ── v3.36.0 — Settings navigation moved to the second sidebar
// (settings/layout.tsx + components/settings/settingsNav.ts). The old
// in-page tile grid (navTiles / NAV_TILE_TONES) is retired.

const WORKING_DAYS = [
  { key: "MONDAY", label: "Monday" },
  { key: "TUESDAY", label: "Tuesday" },
  { key: "WEDNESDAY", label: "Wednesday" },
  { key: "THURSDAY", label: "Thursday" },
  { key: "FRIDAY", label: "Friday" },
  { key: "SATURDAY", label: "Saturday" },
  { key: "SUNDAY", label: "Sunday" },
];

function parse24hTo12h(timeStr: string) {
  if (!timeStr) return { hour: 9, minute: 0, period: "AM" };
  const [hStr, mStr] = timeStr.split(":");
  let h24 = parseInt(hStr) || 0;
  const m = parseInt(mStr) || 0;
  const period = h24 >= 12 ? "PM" : "AM";
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return { hour: h12, minute: m, period };
}

function format12hTo24h(hour: number, minute: number, period: string) {
  let h24 = hour % 12;
  if (period === "PM") h24 += 12;
  const hStr = h24.toString().padStart(2, "0");
  const mStr = minute.toString().padStart(2, "0");
  return `${hStr}:${mStr}`;
}

export default function SettingsPage() {
  // v3.36.0 — Suspense boundary: the inner page reads the ?tab= query
  // param (useSearchParams) which requires one for static prerendering.
  return (
    <Suspense fallback={null}>
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const { user: viewUser } = useViewMode();
  const router = useRouter();
  // v3.36.0 — the second sidebar (settings/layout.tsx) drives the active
  // section through the ?tab= query param, so every settings section
  // stays linkable and the browser back/forward buttons work.
  const searchParams = useSearchParams();
  const activeTab = searchParams?.get("tab") ?? "general";
  const setActiveTab = (v: string) =>
    router.replace(`/workspace/settings?tab=${v}`, { scroll: false });
  const canManageEmail = ["SUPER_ADMIN", "OWNER", "HR_HEAD", "MANAGER"].includes(
    viewUser?.role || "",
  );
  const canManageDataImport = ["SUPER_ADMIN", "OWNER", "HR_HEAD"].includes(
    viewUser?.role || "",
  );
  // Marquee / announcements ticker management (org admin side)
  const canManageMarquee = ["SUPER_ADMIN", "OWNER", "HR_HEAD"].includes(
    viewUser?.role || "",
  );
  // v3.18.0 — Insurance schemes & enrollments (org admin side)
  const canManageInsurance = ["SUPER_ADMIN", "OWNER", "HR_HEAD"].includes(
    viewUser?.role || "",
  );

  const { data: branches } = useQuery({
    queryKey: ["branches"],
    queryFn: () => organizationApi.getBranches(),
  });

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => organizationApi.getDepartments(),
  });

  // v3.40.1 — directory list for the department-head picker and the
  // add/remove roster. Only ACTIVE, assigned staff are useful here.
  const { data: directoryEmployees } = useQuery({
    queryKey: ["settings-employee-directory"],
    queryFn: async () => {
      const res = await api.get("/employees");
      return (res.data || []) as any[];
    },
  });

  const { data: roles } = useQuery({
    queryKey: ["roles"],
    queryFn: () => organizationApi.getRoles(),
  });

  const queryClient = useQueryClient();
  const [formData, setFormData] = useState<any>({});

  const handleStartTimeChange = (type: "hour" | "minute" | "period", val: string) => {
    const timeVal = formData.officeStartTime || "09:00";
    const { hour, minute, period } = parse24hTo12h(timeVal);
    let newHour = hour;
    let newMinute = minute;
    let newPeriod = period;
    if (type === "hour") newHour = parseInt(val) || 12;
    if (type === "minute") newMinute = parseInt(val) || 0;
    if (type === "period") newPeriod = val as any;
    
    const time24h = format12hTo24h(newHour, newMinute, newPeriod);
    setFormData((prev: any) => ({ ...prev, officeStartTime: time24h }));
  };

  const handleEndTimeChange = (type: "hour" | "minute" | "period", val: string) => {
    const timeVal = formData.officeEndTime || "18:00";
    const { hour, minute, period } = parse24hTo12h(timeVal);
    let newHour = hour;
    let newMinute = minute;
    let newPeriod = period;
    if (type === "hour") newHour = parseInt(val) || 12;
    if (type === "minute") newMinute = parseInt(val) || 0;
    if (type === "period") newPeriod = val as any;
    
    const time24h = format12hTo24h(newHour, newMinute, newPeriod);
    setFormData((prev: any) => ({ ...prev, officeEndTime: time24h }));
  };
  const [isUploading, setIsUploading] = useState(false); // <-- NEW STATE FOR UPLOAD

  // State for Add forms in settings
  const [isAddingBranch, setIsAddingBranch] = useState(false);
  // v3.24.0 — "Other" mode for the company location State / City selects
  const [stateMode, setStateMode] = useState<"list" | "other">("list");
  const [cityMode, setCityMode] = useState<"list" | "other">("list");
  const [newBranchName, setNewBranchName] = useState("");
  // Branch-wise attendance + Branch Head configuration (new branch form)
  const [newBranch, setNewBranch] = useState<any>({
    name: "",
    address: "",
    // v3.24.0 — statutory/contact + per-branch employee ID template
    gstNumber: "",
    panNumber: "",
    contactPhone: "",
    contactEmail: "",
    employeeIdPrefix: "",
    employeeIdDigits: "",
    latitude: "",
    longitude: "",
    allowedRadiusMeters: "",
    isHeadquarters: false,
    headEmployeeId: "",
    // v3.41.0 — per-branch HR head
    hrHeadEmployeeId: "",
    // v3.9.9: per-branch attendance network policy
    wifiSsids: "",
    officeIpAddress: "",
    isIpRestrictionOn: false,
  });
  // Inline per-branch editor state
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [editingBranch, setEditingBranch] = useState<any>(null);

  const [isAddingDept, setIsAddingDept] = useState(false);
  const [newDeptName, setNewDeptName] = useState("");
  // v3.40.1 — department head on creation + department-wise roster management
  const [newDeptHeadId, setNewDeptHeadId] = useState("");
  const [newDeptBranchId, setNewDeptBranchId] = useState("");
  // v3.40.2 — full department CRUD: inline edit (rename / re-branch / head)
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [editingDept, setEditingDept] = useState<{
    name: string;
    branchId: string;
    headId: string;
  } | null>(null);
  const [expandedDeptId, setExpandedDeptId] = useState<string | null>(null);
  const [addingMemberDept, setAddingMemberDept] = useState<string | null>(null);
  const [memberPick, setMemberPick] = useState<string>("");

  const [isAddingRole, setIsAddingRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");

  // Employees list (for Branch Head assignment)
  const { data: allEmployees = [] } = useQuery({
    queryKey: ["employeesForBranchHead"],
    queryFn: () => employeesApi.getAll(),
    staleTime: 5 * 60 * 1000,
  });

  // Branches mutations
  const addBranchMutation = useMutation({
    mutationFn: (data: {
      name: string;
      address?: string;
      latitude?: number | null;
      longitude?: number | null;
      allowedRadiusMeters?: number | null;
      isHeadquarters?: boolean;
      headEmployeeId?: string | null;
      // v3.41.0 — per-branch HR head
      hrHeadEmployeeId?: string | null;
      // v3.9.9: per-branch attendance network policy
      wifiSsids?: string[];
      officeIpAddress?: string | null;
      isIpRestrictionOn?: boolean;
      // v3.24.0 — statutory/contact + per-branch employee ID template
      gstNumber?: string | null;
      panNumber?: string | null;
      contactPhone?: string | null;
      contactEmail?: string | null;
      employeeIdPrefix?: string | null;
      employeeIdDigits?: number | null;
    }) => organizationApi.createBranch(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      setIsAddingBranch(false);
      setNewBranchName("");
      setNewBranch({
        name: "",
        address: "",
        latitude: "",
        longitude: "",
        allowedRadiusMeters: "",
        isHeadquarters: false,
        headEmployeeId: "",
        hrHeadEmployeeId: "",
      });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to add branch");
    },
  });

  const updateBranchMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      organizationApi.updateBranch(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      setEditingBranchId(null);
      setEditingBranch(null);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to update branch");
    },
  });

  // Capture the browser's current GPS coordinates into a branch form
  const captureCurrentLocation = (setter: (v: any) => void, current: any) => {
    if (!navigator.geolocation) {
      alert("Geolocation is not available in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setter({
          ...current,
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        });
      },
      () => alert("Could not capture your location. Enter it manually."),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  const deleteBranchMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteBranch(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to delete branch");
    },
  });

  // Departments mutations
  const addDeptMutation = useMutation({
    // v3.40.1 — create with the branch and the department head (the
    // department's default reporting manager) in one go.
    mutationFn: (data: { name: string; branchId?: string; headId?: string }) =>
      organizationApi.createDepartment({
        name: data.name,
        branchId: data.branchId || undefined,
        headId: data.headId || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      setIsAddingDept(false);
      setNewDeptName("");
      setNewDeptHeadId("");
      setNewDeptBranchId("");
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to add department");
    },
  });

  // v3.40.1 — set / change the department head after creation.
  const setDeptHeadMutation = useMutation({
    mutationFn: ({ id, headId }: { id: string; headId: string | null }) =>
      organizationApi.updateDepartment(id, { headId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to set the department head");
    },
  });

  // v3.40.2 — department edit (rename / branch / head) via PATCH
  const updateDeptMutation = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: { name?: string; branchId?: string | null; headId?: string | null };
    }) => organizationApi.updateDepartment(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      setEditingDeptId(null);
      setEditingDept(null);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to update department");
    },
  });

  // v3.40.2 — per-branch department heads
  const setBranchHeadMutation = useMutation({
    mutationFn: ({
      deptId,
      branchId,
      headId,
    }: {
      deptId: string;
      branchId: string;
      headId: string | null;
    }) => organizationApi.setDepartmentBranchHead(deptId, branchId, headId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to set the branch-wise head");
    },
  });

  // v3.40.1 — department roster add / remove.
  const addMembersMutation = useMutation({
    mutationFn: ({ deptId, employeeIds }: { deptId: string; employeeIds: string[] }) =>
      organizationApi.addDepartmentMembers(deptId, employeeIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      queryClient.invalidateQueries({ queryKey: ["settings-employee-directory"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to add members");
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: ({ deptId, employeeId }: { deptId: string; employeeId: string }) =>
      organizationApi.removeDepartmentMember(deptId, employeeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      queryClient.invalidateQueries({ queryKey: ["settings-employee-directory"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to remove member");
    },
  });

  const deleteDeptMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteDepartment(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to delete department");
    },
  });

  // Roles mutations
  const addRoleMutation = useMutation({
    mutationFn: (name: string) => organizationApi.createRole({ name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles"] });
      setIsAddingRole(false);
      setNewRoleName("");
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to add role");
    },
  });

  const deleteRoleMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteRole(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to delete role");
    },
  });

  // 1. Fetch Current Settings
  const { data: settings, isLoading } = useQuery({
    queryKey: ["companySettings"],
    queryFn: () => settingsApi.getSettings(),
  });

  useEffect(() => {
    if (settings) setFormData(settings);
  }, [settings]);

  // 2. Mutation to Save Settings
  const saveMutation = useMutation({
    mutationFn: (updatedData: any) => settingsApi.updateSettings(updatedData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companySettings"] });
      alert("Settings saved successfully!");
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to save settings");
    },
  });

  // ── v3.9.8: Branding (company logo + PDF powered-by footer) ─────────────
  const branding = usePdfBranding();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const invalidateBranding = () => {
    // v3.32.0 — the sidebar reads the logo from /auth/me (userProfileBase):
    // invalidate it too so a new logo shows instantly, not after 5 min.
    queryClient.invalidateQueries({ queryKey: ["userProfileBase"] });
    queryClient.invalidateQueries({ queryKey: ["companySettings"] });
    queryClient.invalidateQueries({ queryKey: ["companyPdfBrandingSettings"] });
    queryClient.invalidateQueries({ queryKey: ["companyLogoDataUrl"] });
  };
  // v3.29.0 — three independent branding surfaces: the general/report mark
  // (PDFs), the sidebar mark and the payslip header mark.
  const KIND_LABEL: Record<string, string> = {
    general: "Company logo",
    sidebar: "Sidebar logo",
    payslip: "Payslip logo",
  };
  const logoUploadM = useMutation({
    mutationFn: async ({ file, kind }: { file: File; kind: string }) => {
      const fd = new FormData();
      fd.append("logo", file);
      const res = await api.patch(`/settings/company/logo?kind=${kind}`, fd);
      return res.data;
    },
    onSuccess: (_d, vars) => {
      invalidateBranding();
      brandLogosQ.refetch();
      alert(`${KIND_LABEL[vars.kind] || "Logo"} updated.`);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Logo upload failed");
    },
  });
  const logoRemoveM = useMutation({
    mutationFn: async (kind: string) => {
      const res = await api.delete(`/settings/company/logo?kind=${kind}`);
      return res.data;
    },
    onSuccess: (_d, kind) => {
      invalidateBranding();
      brandLogosQ.refetch();
      alert(`${KIND_LABEL[kind] || "Logo"} removed.`);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Could not remove logo");
    },
  });

  // v3.29.0 — dedicated logo slots + sidebar branding toggles
  const brandLogosQ = useQuery({
    queryKey: ["sidebarBranding"],
    queryFn: async () => (await api.get("/settings/branding")).data,
    staleTime: 30 * 1000,
  });
  const logoInputRefs = {
    general: useRef<HTMLInputElement>(null),
    sidebar: useRef<HTMLInputElement>(null),
    payslip: useRef<HTMLInputElement>(null),
  };
  const [sidebarBrandForm, setSidebarBrandForm] = useState({
    showPoweredBy: true,
    showVersionNo: true,
  });
  useEffect(() => {
    if (brandLogosQ.data) {
      setSidebarBrandForm({
        showPoweredBy: brandLogosQ.data.showPoweredBy !== false,
        showVersionNo: brandLogosQ.data.showVersionNo !== false,
      });
    }
  }, [brandLogosQ.data]);
  const sidebarBrandSaveM = useMutation({
    mutationFn: async () =>
      (await api.put("/settings", sidebarBrandForm)).data,
    onSuccess: () => {
      brandLogosQ.refetch();
      alert("Sidebar branding saved.");
    },
    onError: (err: any) =>
      alert(err.response?.data?.message || "Could not save sidebar branding"),
  });

  // Track explicit time-format overrides — when untouched, the backend
  // re-derives 12h/24h from the company location automatically
  const [timeFormatDirty, setTimeFormatDirty] = useState(false);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { name, value, type } = e.target;
    const finalValue =
      type === "checkbox" ? (e.target as HTMLInputElement).checked : value;
    if (name === "timeFormat") setTimeFormatDirty(true);
    setFormData((prev: any) => ({ ...prev, [name]: finalValue }));
  };

  // Location cascades (BRANCH IS THE ROOT — country → state → city)
  const handleCountryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const country = e.target.value;
    setTimeFormatDirty(false);
    setFormData((prev: any) => ({
      ...prev,
      country,
      state: country === "India" ? prev.state : "",
      city: "",
    }));
  };

  const handleStateChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const state = e.target.value;
    setFormData((prev: any) => ({ ...prev, state, city: "" }));
  };

  const handleSave = () => {
    const dataToSave = {
      ...formData,
      allowedRadiusMeters: parseInt(formData.allowedRadiusMeters || 100, 10),
      gracePeriodMinutes: parseInt(formData.gracePeriodMinutes || 15, 10),
      minimumHoursForFullDay: formData.minimumHoursForFullDay !== undefined && formData.minimumHoursForFullDay !== null && formData.minimumHoursForFullDay !== ""
        ? parseFloat(formData.minimumHoursForFullDay)
        : 8.0,
      halfDayMinHours: formData.halfDayMinHours !== undefined && formData.halfDayMinHours !== null && formData.halfDayMinHours !== ""
        ? parseFloat(formData.halfDayMinHours)
        : 4.0,
      defaultCasualLeaves: parseInt(formData.defaultCasualLeaves || 12, 10),
      defaultSickLeaves: parseInt(formData.defaultSickLeaves || 10, 10),
      defaultEarnedLeaves: parseInt(formData.defaultEarnedLeaves || 15, 10),
      noticePeriodDays: parseInt(formData.noticePeriodDays || 30, 10),
      sessionTimeoutHours: parseInt(formData.sessionTimeoutHours || 24, 10),
      officeLatitude: formData.officeLatitude
        ? parseFloat(formData.officeLatitude)
        : null,
      officeLongitude: formData.officeLongitude
        ? parseFloat(formData.officeLongitude)
        : null,
      employeeIdDigits: parseInt(formData.employeeIdDigits || 3, 10),
      payCycleStartDay: parseInt(formData.payCycleStartDay || 1, 10),
      payCycleEndDay: parseInt(formData.payCycleEndDay || 0, 10),
      nightShiftAllowanceRate: formData.nightShiftAllowanceRate !== undefined && formData.nightShiftAllowanceRate !== null && formData.nightShiftAllowanceRate !== ""
        ? parseFloat(formData.nightShiftAllowanceRate)
        : 0,
      // Break policy (daily base allowance; weekly/monthly empty → null = no cap)
      breakAllowanceDailyMinutes:
        formData.breakAllowanceDailyMinutes !== undefined &&
        formData.breakAllowanceDailyMinutes !== null &&
        formData.breakAllowanceDailyMinutes !== ""
          ? parseInt(formData.breakAllowanceDailyMinutes, 10)
          : undefined,
      breakAllowanceWeeklyMinutes:
        formData.breakAllowanceWeeklyMinutes !== undefined &&
        formData.breakAllowanceWeeklyMinutes !== null &&
        formData.breakAllowanceWeeklyMinutes !== ""
          ? parseInt(formData.breakAllowanceWeeklyMinutes, 10)
          : null,
      breakAllowanceMonthlyMinutes:
        formData.breakAllowanceMonthlyMinutes !== undefined &&
        formData.breakAllowanceMonthlyMinutes !== null &&
        formData.breakAllowanceMonthlyMinutes !== ""
          ? parseInt(formData.breakAllowanceMonthlyMinutes, 10)
          : null,
      breakEnforcement: formData.breakEnforcement === "BLOCK" ? "BLOCK" : "WARN",
      // v3.44.0 — break movement geofence + Face ID policy
      breakMovementEnabled: formData.breakMovementEnabled !== false,
      breakMovementRadiusMeters:
        formData.breakMovementRadiusMeters !== undefined &&
        formData.breakMovementRadiusMeters !== null &&
        formData.breakMovementRadiusMeters !== ""
          ? parseInt(formData.breakMovementRadiusMeters, 10)
          : 50,
      faceIdEnabled: formData.faceIdEnabled !== false,
      faceIdMaxDistance:
        formData.faceIdMaxDistance !== undefined &&
        formData.faceIdMaxDistance !== null &&
        formData.faceIdMaxDistance !== ""
          ? parseFloat(formData.faceIdMaxDistance)
          : 0.55,
      workingDays: Array.isArray(formData.workingDays)
        ? formData.workingDays.map((d: string) => d.toUpperCase())
        : undefined,
    };
    // Omit timeFormat when untouched so the backend re-derives 12h/24h
    // from the company location automatically
    if (!timeFormatDirty) {
      delete dataToSave.timeFormat;
    }
    saveMutation.mutate(dataToSave);
  };

  // ============================================================
  // Data Import — Leave opening balances & Loans & Advances.
  // Files (.xlsx / .csv) are parsed entirely client-side with the
  // `xlsx` package, then POSTed as JSON to the import endpoints.
  // ============================================================
  const [importYear, setImportYear] = useState(new Date().getFullYear().toString());
  const [importingKind, setImportingKind] = useState<"leaves" | "loans" | null>(null);
  const [importResult, setImportResult] = useState<null | {
    kind: "leaves" | "loans";
    total: number;
    applied: number;
    errors: Array<{ row: number; message: string }>;
  }>(null);
  const [parseIssues, setParseIssues] = useState<Array<{ row: number; message: string }>>([]);

  const normalizeHeader = (h: any) => String(h ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();

  const toNumber = (v: any): number => {
    if (typeof v === "number") return v;
    if (v instanceof Date) return NaN;
    const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : NaN;
  };

  // Accepts ISO strings, native spreadsheet dates and dd-mm-yyyy / dd/mm/yyyy.
  const toIsoDate = (v: any): string | undefined => {
    if (!v) return undefined;
    if (v instanceof Date) return v.toISOString();
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s);
      return isNaN(d.getTime()) ? undefined : d.toISOString();
    }
    const m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
    if (m) {
      const d = new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
      return isNaN(d.getTime()) ? undefined : d.toISOString();
    }
    const parsed = new Date(s);
    return isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
  };

  const readSheetRows = (file: File): Promise<Record<string, any>[]> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the file."));
      reader.onload = (e) => {
        try {
          const wb = XLSX.read(new Uint8Array(e.target?.result as ArrayBuffer), {
            type: "array",
            cellDates: true,
          });
          const ws = wb.Sheets[wb.SheetNames[0]];
          if (!ws) {
            reject(new Error("The file does not contain any sheets."));
            return;
          }
          resolve(XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: "" }));
        } catch (err: any) {
          reject(new Error(err?.message || "Could not parse the spreadsheet."));
        }
      };
      reader.readAsArrayBuffer(file);
    });

  // Case-insensitive header lookup with alias support
  const pickHeader = (row: Record<string, any>, aliases: string[]): any => {
    const normalized: Record<string, any> = {};
    for (const key of Object.keys(row)) normalized[normalizeHeader(key)] = row[key];
    for (const alias of aliases) {
      const v = normalized[alias];
      if (v !== undefined && v !== null && String(v).trim() !== "") return v;
    }
    return undefined;
  };

  const importLeavesMutation = useMutation({
    mutationFn: async (rows: any[]) => {
      const res = await api.post("/leaves/import-opening", {
        year: parseInt(importYear, 10) || new Date().getFullYear(),
        rows,
      });
      return res.data as { total: number; updated: number; errors: Array<{ row: number; message: string }> };
    },
    onSuccess: (data) => {
      setImportResult({
        kind: "leaves",
        total: data.total ?? 0,
        applied: data.updated ?? 0,
        errors: data.errors || [],
      });
      setImportingKind(null);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to import leave opening balances.");
      setImportingKind(null);
    },
  });

  const importLoansMutation = useMutation({
    mutationFn: async (rows: any[]) => {
      const res = await api.post("/loans/import", { rows });
      return res.data as { total: number; created: number; errors: Array<{ row: number; message: string }> };
    },
    onSuccess: (data) => {
      setImportResult({
        kind: "loans",
        total: data.total ?? 0,
        applied: data.created ?? 0,
        errors: data.errors || [],
      });
      setImportingKind(null);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to import loans.");
      setImportingKind(null);
    },
  });

  const handleLeavesImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    setImportingKind("leaves");
    setImportResult(null);
    setParseIssues([]);
    try {
      const raw = await readSheetRows(file);
      const entries: any[] = [];
      const issues: Array<{ row: number; message: string }> = [];
      raw.forEach((r, i) => {
        const code = pickHeader(r, ["employeecode", "code"]);
        const employeeId = pickHeader(r, ["employeeid", "id"]);
        const leaveType = pickHeader(r, ["leavetype", "type"]);
        const availed = toNumber(pickHeader(r, ["availeddays", "availed"]));
        const entitled = toNumber(pickHeader(r, ["entitleddays", "entitled"]));
        if ((!code && !employeeId) || !leaveType || !Number.isFinite(availed)) {
          issues.push({ row: i + 2, message: "Missing EmployeeCode / LeaveType / AvailedDays" });
          return;
        }
        entries.push({
          ...(code ? { employeeCode: String(code).trim() } : {}),
          ...(employeeId ? { employeeId: String(employeeId).trim() } : {}),
          leaveType: String(leaveType).trim(),
          availedDays: availed,
          ...(Number.isFinite(entitled) ? { entitledDays: entitled } : {}),
        });
      });
      setParseIssues(issues);
      if (entries.length === 0) {
        alert("No valid rows found. Required headers: EmployeeCode (or Code), LeaveType (or Type), AvailedDays (or Availed).");
        setImportingKind(null);
        return;
      }
      importLeavesMutation.mutate(entries);
    } catch (err: any) {
      alert(err?.message || "Failed to read the file.");
      setImportingKind(null);
    }
  };

  const handleLoansImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportingKind("loans");
    setImportResult(null);
    setParseIssues([]);
    try {
      const raw = await readSheetRows(file);
      const entries: any[] = [];
      const issues: Array<{ row: number; message: string }> = [];
      raw.forEach((r, i) => {
        const code = pickHeader(r, ["employeecode", "code"]);
        const employeeId = pickHeader(r, ["employeeid", "id"]);
        const loanType = pickHeader(r, ["loantype", "type"]);
        const principal = toNumber(pickHeader(r, ["principal"]));
        const emi = toNumber(pickHeader(r, ["emiamount", "emi"]));
        const installments = toNumber(pickHeader(r, ["installmentsremaining", "installments"]));
        const startDate = toIsoDate(pickHeader(r, ["startdate", "start"]));
        const description = pickHeader(r, ["description"]);
        if ((!code && !employeeId) || !Number.isFinite(principal) || !Number.isFinite(emi) || !Number.isFinite(installments)) {
          issues.push({ row: i + 2, message: "Missing EmployeeCode / Principal / EmiAmount / InstallmentsRemaining" });
          return;
        }
        entries.push({
          ...(code ? { employeeCode: String(code).trim() } : {}),
          ...(employeeId ? { employeeId: String(employeeId).trim() } : {}),
          ...(loanType ? { loanType: String(loanType).trim() } : {}),
          principal,
          emiAmount: emi,
          installmentsRemaining: installments,
          ...(startDate ? { startDate } : {}),
          ...(description ? { description: String(description).trim() } : {}),
        });
      });
      setParseIssues(issues);
      if (entries.length === 0) {
        alert("No valid rows found. Required headers: EmployeeCode (or Code), Principal, EmiAmount (or EMI), InstallmentsRemaining (or Installments).");
        setImportingKind(null);
        return;
      }
      importLoansMutation.mutate(entries);
    } catch (err: any) {
      alert(err?.message || "Failed to read the file.");
      setImportingKind(null);
    }
  };

  const [localPreview, setLocalPreview] = useState<string | null>(null);

  const handleHeaderUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // ✅ INSTANT LOCAL PREVIEW
    const objectUrl = URL.createObjectURL(file);
    setLocalPreview(objectUrl);
    setIsUploading(true);

    const uploadData = new FormData();
    uploadData.append("file", file);

    try {
      const res = await settingsApi.uploadPayslipHeader(uploadData);
      setFormData((prev: any) => ({
        ...prev,
        payslipHeaderUrl: res.fileUrl,
      }));
      queryClient.invalidateQueries({ queryKey: ["companySettings"] });
    } catch (error: any) {
      alert(error.response?.data?.message || "Failed to upload header image.");
      setLocalPreview(null);
    } finally {
      setIsUploading(false);
    }
  };

  const removeHeader = async () => {
    try {
      await api.delete("/documents/payslip-letterhead");
      setFormData((prev: any) => ({ ...prev, payslipHeaderUrl: null }));
      setLocalPreview(null);
      queryClient.invalidateQueries({ queryKey: ["companySettings"] });
    } catch (error) {
      alert("Failed to remove header image.");
    }
  };

  // --- Auto-Detect Utilities ---
  const handleAutoLocation = () => {
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFormData((prev: any) => ({
          ...prev,
          officeLatitude: position.coords.latitude.toString(),
          officeLongitude: position.coords.longitude.toString(),
        }));
      },
      () =>
        alert(
          "Unable to retrieve your location. Please allow location access.",
        ),
    );
  };

  const handleAutoIP = async () => {
    try {
      const res = await fetch("https://api.ipify.org?format=json");
      const data = await res.json();
      setFormData((prev: any) => ({
        ...prev,
        officeIpAddress: data.ip,
      }));
    } catch (error) {
      alert("Failed to fetch IP address.");
    }
  };

  const previewFormat = formData.employeeIdFormat || "{PREFIX}-{DEPT}-{NUMBER}";
  const defaultCompPrefix = formData.companyName
    ? formData.companyName.replace(/[^a-zA-Z0-9]/g, "").substring(0, 3).toUpperCase()
    : "EMP";
  const previewPrefix = formData.employeeIdPrefix || defaultCompPrefix;
  const previewDigits = parseInt(formData.employeeIdDigits || 3, 10);
  const currentYear = new Date().getFullYear().toString();
  const shortYear = currentYear.slice(-2);
  const previewSeq = "1".padStart(previewDigits || 3, "0");

  let previewEmployeeId = previewFormat
    .replace(/\{PREFIX\}|\[PREFIX\]/gi, previewPrefix || "EMP")
    .replace(/\{DEPT\}|\[DEPT\]/gi, "HR")
    .replace(/\{YEAR\}|\[YEAR\]/gi, currentYear)
    .replace(/\{YY\}|\[YY\]/gi, shortYear);

  if (/\{NUMBER\}|\[NUMBER\]/gi.test(previewEmployeeId)) {
    previewEmployeeId = previewEmployeeId.replace(/\{NUMBER\}|\[NUMBER\]/gi, previewSeq);
  } else {
    previewEmployeeId = `${previewEmployeeId}-${previewSeq}`;
  }

  if (isLoading) {
    return <SettingsSkeleton />;
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="type-large-title font-bold text-foreground tracking-tight">Company Settings</h1>


          <p className="text-slate-500 mt-1">
            Manage your organization's core configuration and rules.
          </p>
        </div>
        {!["organization", "import", "email", "ticker", "insurance"].includes(activeTab) && (
          <Button
            onClick={handleSave}
            disabled={saveMutation.isPending || isUploading}
            variant="default"
            size="default"
            className="w-full shrink-0 sm:w-auto"
          >
            {saveMutation.isPending ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Save className="w-4 h-4 mr-2" />
            )}
            Save Changes
          </Button>
        )}
      </div>

      {/* v3.36.0 — navigation lives in the settings second sidebar
          (settings/layout.tsx). This Tabs root is controlled by the ?tab=
          query param so sections stay linkable and back/forward work. */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">

        {/* ... TAB 1: GENERAL ... */}
        <TabsContent value="general" className="mt-6 space-y-6">
          {/* Quick link to Subscription & Billing */}
          <div className="p-4 rounded-xl border border-border bg-gradient-to-r from-violet-500/5 via-violet-500/10 to-transparent flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-violet-600" />
                Subscription, Quotas & Invoices
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                View your active plan, employee capacity usage, cloud storage, and download official tax receipts.
              </p>
            </div>
            <Button asChild variant="outline" className="shrink-0 bg-background">
              <Link href="/workspace/settings/billing">
                Manage Subscription &rarr;
              </Link>
            </Button>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Corporate Identity</CardTitle>
              <CardDescription>
                Your official registered company details.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Display Name (Brand)
                </label>
                <Input
                  name="companyName"
                  value={formData.companyName || ""}
                  onChange={handleChange}
                  placeholder="e.g. Acme Corp"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Legal Entity Name</label>
                <Input
                  name="legalName"
                  value={formData.legalName || ""}
                  onChange={handleChange}
                  placeholder="e.g. Acme Corporation Pvt. Ltd."
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Industry / Sector</label>
                <Input
                  name="industry"
                  value={formData.industry || ""}
                  onChange={handleChange}
                  placeholder="e.g. SaaS, Healthcare"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Company Website</label>
                <Input
                  name="website"
                  type="url"
                  value={formData.website || ""}
                  onChange={handleChange}
                  placeholder="https://..."
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Brand Theme Color</label>
                <div className="flex items-center space-x-3">
                  <Input
                    type="color"
                    name="themeColor"
                    value={formData.themeColor || "#10b981"}
                    onChange={handleChange}
                    className="w-16 h-10 p-1 cursor-pointer"
                  />
                  <span className="text-sm text-slate-500">
                    {formData.themeColor || "#10b981"}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Legal & Compliance</CardTitle>
              <CardDescription>
                Tax and government registration numbers.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Registration No. (CIN)
                </label>
                <Input
                  name="registrationNumber"
                  value={formData.registrationNumber || ""}
                  onChange={handleChange}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Tax ID (GSTIN/VAT/EIN)
                </label>
                <Input
                  name="taxId"
                  value={formData.taxId || ""}
                  onChange={handleChange}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Date of Incorporation
                </label>
                <Input
                  type="date"
                  name="incorporationDate"
                  value={formData.incorporationDate || ""}
                  onChange={handleChange}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Contact & Headquarters</CardTitle>
              <CardDescription>
                Primary communication and billing address.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Official Email</label>
                  <Input
                    type="email"
                    name="officialEmail"
                    value={formData.officialEmail || ""}
                    onChange={handleChange}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Support/Contact Phone
                  </label>
                  <Input
                    type="tel"
                    name="officialPhone"
                    value={formData.officialPhone || ""}
                    onChange={handleChange}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Time Zone</label>
                  <select
                    name="timeZone"
                    value={formData.timeZone || "UTC"}
                    onChange={handleChange}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="America/New_York">
                      America/New_York (EST)
                    </option>
                    <option value="Europe/London">Europe/London (GMT)</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
                {/* ✅ Company-wide currency for payroll/payslips/billing (default INR) */}
                <div className="space-y-2">
                  <label className="text-sm font-medium">Currency</label>
                  <select
                    name="currency"
                    value={formData.currency || "INR"}
                    onChange={handleChange}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                    <option value="AED">AED — UAE Dirham (د.إ)</option>
                    <option value="SGD">SGD — Singapore Dollar (S$)</option>
                  </select>
                </div>
              </div>

              <div className="border-t pt-6 grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="md:col-span-4 space-y-2">
                  <label className="text-sm font-medium">Street Address</label>
                  <Input
                    name="officeAddress"
                    value={formData.officeAddress || ""}
                    onChange={handleChange}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Country</label>
                  <select
                    name="country"
                    value={formData.country || "India"}
                    onChange={handleCountryChange}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    State / Province
                  </label>
                  {formData.country && formData.country !== "India" ? (
                    <Input
                      name="state"
                      value={formData.state || ""}
                      onChange={handleChange}
                    />
                  ) : stateMode === "other" ? (
                    /* v3.24.0 — state not in the list: type it */
                    <div className="space-y-1">
                      <Input
                        name="state"
                        value={formData.state || ""}
                        onChange={handleChange}
                        placeholder="Type your state / UT"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setStateMode("list");
                          setFormData((prev: any) => ({ ...prev, state: "", city: "" }));
                        }}
                        className="text-[11px] text-emerald-700 underline"
                      >
                        Choose from list instead
                      </button>
                    </div>
                  ) : (
                    <select
                      name="state"
                      value={formData.state || ""}
                      onChange={(e) => {
                        if (e.target.value === "__OTHER__") {
                          setStateMode("other");
                          setFormData((prev: any) => ({ ...prev, state: "", city: "" }));
                        } else {
                          setCityMode("list");
                          const state = e.target.value;
                          setFormData((prev: any) => ({ ...prev, state, city: "" }));
                        }
                      }}
                      className="w-full border rounded-md p-2 text-sm bg-white"
                    >
                      <option value="">Select state</option>
                      {INDIA_STATES.map((s) => (
                        <option key={s.state} value={s.state}>
                          {s.state}
                        </option>
                      ))}
                      <option value="__OTHER__">Other (not listed)</option>
                    </select>
                  )}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">City</label>
                  {formData.country && formData.country !== "India" ? (
                    <Input
                      name="city"
                      value={formData.city || ""}
                      onChange={handleChange}
                    />
                  ) : stateMode === "other" || cityMode === "other" ? (
                    /* v3.24.0 — city not in the list (or custom state): type it */
                    <div className="space-y-1">
                      <Input
                        name="city"
                        value={formData.city || ""}
                        onChange={handleChange}
                        placeholder="Type your city / town"
                      />
                      {stateMode === "list" && (
                        <button
                          type="button"
                          onClick={() => {
                            setCityMode("list");
                            setFormData((prev: any) => ({ ...prev, city: "" }));
                          }}
                          className="text-[11px] text-emerald-700 underline"
                        >
                          Choose from list instead
                        </button>
                      )}
                    </div>
                  ) : (
                    <select
                      name="city"
                      value={formData.city || ""}
                      onChange={(e) => {
                        if (e.target.value === "__OTHER__") {
                          setCityMode("other");
                          setFormData((prev: any) => ({ ...prev, city: "" }));
                        } else {
                          handleChange(e);
                        }
                      }}
                      className="w-full border rounded-md p-2 text-sm bg-white"
                    >
                      <option value="">Select city</option>
                      {(
                        INDIA_STATES.find((s) => s.state === formData.state)
                          ?.cities ?? []
                      ).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="__OTHER__">Other (not listed)</option>
                    </select>
                  )}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    ZIP / Postal Code
                  </label>
                  <Input
                    name="zipCode"
                    value={formData.zipCode || ""}
                    onChange={handleChange}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Time Format</label>
                  <select
                    name="timeFormat"
                    value={
                      formData.timeFormat ||
                      detectTimeFormat(formData.country)
                    }
                    onChange={handleChange}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="12h">12-hour (09:30 PM)</option>
                    <option value="24h">24-hour (21:30)</option>
                  </select>
                  <p className="text-[11px] text-muted-foreground">
                    Auto-detected from your location —{" "}
                    {formatClockLabel(detectTimeFormat(formData.country))}.
                    Override if needed.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 1b: BRANDING (v3.9.8) ... */}
        <TabsContent value="branding" className="mt-6 space-y-6">
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Company logo */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-primary" /> Company logo
                </CardTitle>
                <CardDescription>
                  Appears in the header of every generated PDF — payslips, invoices and report exports.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="size-20 shrink-0 rounded-xl border border-border bg-muted/40 flex items-center justify-center overflow-hidden">
                    {branding.logoDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={branding.logoDataUrl}
                        alt="Company logo preview"
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <span className="px-2 text-center text-xs font-bold text-foreground leading-tight break-words">
                        {formData.companyName || "Organisation name"}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 min-w-0">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) logoUploadM.mutate({ file: f, kind: "general" });
                        e.currentTarget.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={logoUploadM.isPending}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      {logoUploadM.isPending ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="mr-1.5 h-4 w-4" />
                      )}
                      {branding.logoDataUrl ? "Replace logo" : "Upload logo"}
                    </Button>
                    {branding.logoDataUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={logoRemoveM.isPending}
                        onClick={() => logoRemoveM.mutate("general")}
                      >
                        {logoRemoveM.isPending ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="mr-1.5 h-4 w-4" />
                        )}
                        Remove logo
                      </Button>
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1.5">
                  <p className="font-semibold text-foreground">Logo size guide — where it appears</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-card border border-hairline p-2">
                      <p className="font-semibold text-foreground">Sidebar (workspace)</p>
                      <p>• Horizontal logo, source ≥ 512×128 px — renders up to 150×32 px.</p>
                      <p>• Collapsed rail uses the same file at 60×28 px (leave padding).</p>
                    </div>
                    <div className="rounded-md bg-card border border-hairline p-2">
                      <p className="font-semibold text-foreground">PDF header (payslips &amp; letters)</p>
                      <p>• Square 512×512 px PNG with a transparent background.</p>
                      <p>• Renders inside a white plate — dark-on-transparent art reads best.</p>
                    </div>
                  </div>
                  <p>• Formats: PNG, JPG, WEBP or SVG — keep files under 2 MB.</p>
                  <p>• <span className="font-semibold text-foreground">Branding rule:</span> paid (premium) workspaces show their own logo in the sidebar; freemium workspaces keep the GlobizHR brand with a “Powered by GlobizHR” note. Without a logo, PDFs use the organisation name only.</p>
                </div>
              </CardContent>
            </Card>

            {/* v3.29.0 — dedicated Sidebar & Payslip logo slots */}
            {([
              {
                kind: "sidebar",
                title: "Sidebar logo",
                desc: "Shown in the workspace sidebar (left rail) for paid workspaces — overrides the general logo there. Horizontal mark works best.",
                preview: brandLogosQ.data?.sidebarLogo || brandLogosQ.data?.companyLogo || null,
              },
              {
                kind: "payslip",
                title: "Payslip logo",
                desc: "Shown in the header of generated payslips — overrides the general logo there. Square mark with transparent background works best.",
                preview: brandLogosQ.data?.payslipLogo || brandLogosQ.data?.companyLogo || null,
              },
            ] as const).map((slot) => (
              <Card key={slot.kind}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Sparkles className="h-4 w-4 text-primary" /> {slot.title}
                  </CardTitle>
                  <CardDescription>{slot.desc}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-4 flex-wrap">
                    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40">
                      {slot.preview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={resolveAssetUrl(slot.preview)}
                          alt={`${slot.title} preview`}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="px-2 text-center text-[10px] text-muted-foreground">
                          Not set — falls back to the general logo
                        </span>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-col gap-2">
                      <input
                        ref={logoInputRefs[slot.kind]}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) logoUploadM.mutate({ file: f, kind: slot.kind });
                          e.currentTarget.value = "";
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={logoUploadM.isPending}
                        onClick={() => logoInputRefs[slot.kind].current?.click()}
                      >
                        {logoUploadM.isPending ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Upload className="mr-1.5 h-4 w-4" />
                        )}
                        {slot.preview ? `Replace ${slot.title.toLowerCase()}` : `Upload ${slot.title.toLowerCase()}`}
                      </Button>
                      {slot.preview && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={logoRemoveM.isPending}
                          onClick={() => logoRemoveM.mutate(slot.kind)}
                        >
                          {logoRemoveM.isPending ? (
                            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="mr-1.5 h-4 w-4" />
                          )}
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* v3.29.0 — Sidebar attribution toggles (org level; the super
                admin's platform-wide defaults are combined with these) */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CreditCard className="h-4 w-4 text-primary" /> Sidebar footer
                </CardTitle>
                <CardDescription>
                  Controls the sidebar footer in this workspace. The platform-wide
                  defaults set by the super admin are combined with these switches.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <label className="flex cursor-pointer select-none items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-emerald-600"
                    checked={sidebarBrandForm.showPoweredBy}
                    onChange={(e) =>
                      setSidebarBrandForm((prev) => ({ ...prev, showPoweredBy: e.target.checked }))
                    }
                  />
                  <span className="text-sm text-foreground">
                    Show “Powered by GlobizHR” in the sidebar
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Hidden automatically if the platform default disables it.
                    </span>
                  </span>
                </label>
                <label className="flex cursor-pointer select-none items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-emerald-600"
                    checked={sidebarBrandForm.showVersionNo}
                    onChange={(e) =>
                      setSidebarBrandForm((prev) => ({ ...prev, showVersionNo: e.target.checked }))
                    }
                  />
                  <span className="text-sm text-foreground">
                    Show the version number next to it
                  </span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  disabled={sidebarBrandSaveM.isPending}
                  onClick={() => sidebarBrandSaveM.mutate()}
                >
                  {sidebarBrandSaveM.isPending ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 h-4 w-4" />
                  )}
                  Save sidebar footer
                </Button>
              </CardContent>
            </Card>

            {/* Powered-by footer */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CreditCard className="h-4 w-4 text-primary" /> PDF footer — “Powered by GlobizHR”
                </CardTitle>
                <CardDescription>
                  Shown at the bottom of payslips, tax invoices and report exports.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {branding.isPaid ? (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700">
                    Your plan is paid — the footer is hidden automatically. Nothing to configure.
                  </div>
                ) : (
                  <>
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 accent-emerald-600"
                        checked={formData.showPoweredBy !== false}
                        onChange={(e) =>
                          setFormData((prev: any) => ({ ...prev, showPoweredBy: e.target.checked }))
                        }
                      />
                      <span className="text-sm text-foreground">
                        Show “Powered by GlobizHR” on generated PDFs
                        <span className="block text-xs text-muted-foreground mt-0.5">
                          Uncheck to hide it. On paid plans it is always hidden, whatever this setting says.
                        </span>
                      </span>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      disabled={saveMutation.isPending}
                      onClick={() => saveMutation.mutate({ ...formData, showPoweredBy: formData.showPoweredBy !== false })}
                    >
                      {saveMutation.isPending ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="mr-1.5 h-4 w-4" />
                      )}
                      Save footer setting
                    </Button>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Office address on PDFs comes from the General tab (Office address) and the selected
                  branch details where available.
                </p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ... TAB 2: ORGANIZATION ... */}
        <TabsContent value="organization" className="mt-6 space-y-6">
          {/* Quick link to Designations & Permissions */}
          <div className="p-4 rounded-xl border border-border bg-gradient-to-r from-primary/5 via-primary/10 to-transparent flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                <Shield className="w-5 h-5 text-primary" />
                Designations & Permission Matrix
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Configure job titles, customizable sidebar visibility, and granular module access control.
              </p>
            </div>
            <Button asChild variant="outline" className="shrink-0 bg-background">
              <Link href="/workspace/settings/designations">
                Manage Designations &rarr;
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
            <Card className="col-span-1">
              <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-lg">Branches</CardTitle>
                  <CardDescription>Manage office locations.</CardDescription>
                </div>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="h-8 shrink-0"
                  onClick={() => setIsAddingBranch(true)}
                >
                  <Plus className="w-4 h-4 mr-1" /> Add
                </Button>
              </CardHeader>
              <CardContent>
                {isAddingBranch && (
                  <div className="mb-4 mt-2 p-3 border rounded-lg bg-slate-50 space-y-2">
                    <div className="flex gap-2 items-center">
                      <Input
                        placeholder="Branch Name"
                        value={newBranchName}
                        onChange={(e) => {
                          setNewBranchName(e.target.value);
                          setNewBranch((p: any) => ({ ...p, name: e.target.value }));
                        }}
                        className="h-8 text-sm"
                      />
                      <Button
                        size="sm"
                          onClick={() =>
                            addBranchMutation.mutate({
                              name: newBranchName,
                              address:
                                [newBranch.address, newBranch.city, newBranch.state]
                                  .filter(Boolean)
                                  .join(", ") || undefined,
                            latitude:
                              newBranch.latitude !== "" && newBranch.latitude != null
                                ? Number(newBranch.latitude)
                                : null,
                            longitude:
                              newBranch.longitude !== "" && newBranch.longitude != null
                                ? Number(newBranch.longitude)
                                : null,
                            allowedRadiusMeters:
                              newBranch.allowedRadiusMeters !== "" && newBranch.allowedRadiusMeters != null
                                ? Number(newBranch.allowedRadiusMeters)
                                : null,
                            isHeadquarters: newBranch.isHeadquarters,
                            headEmployeeId: newBranch.headEmployeeId || null,
                            hrHeadEmployeeId: newBranch.hrHeadEmployeeId || null,
                            // v3.9.9: per-branch attendance network policy
                            wifiSsids: newBranch.wifiSsids
                              ? String(newBranch.wifiSsids)
                                  .split(",")
                                  .map((s: string) => s.trim())
                                  .filter(Boolean)
                              : [],
                            officeIpAddress: newBranch.officeIpAddress || null,
                            isIpRestrictionOn: newBranch.isIpRestrictionOn,
                            // v3.24.0 — statutory/contact + per-branch ID template
                            gstNumber: newBranch.gstNumber || null,
                            panNumber: newBranch.panNumber || null,
                            contactPhone: newBranch.contactPhone || null,
                            contactEmail: newBranch.contactEmail || null,
                            employeeIdPrefix: newBranch.employeeIdPrefix || null,
                            employeeIdDigits:
                              newBranch.employeeIdDigits !== "" && newBranch.employeeIdDigits != null
                                ? Number(newBranch.employeeIdDigits)
                                : null,
                          })
                        }
                        disabled={addBranchMutation.isPending || !newBranchName.trim()}
                        className="h-8"
                      >
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setIsAddingBranch(false);
                          setNewBranchName("");
                        }}
                        className="h-8 px-2"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>
                    <Input
                      placeholder="Address (optional)"
                      value={newBranch.address}
                      onChange={(e) => setNewBranch((p: any) => ({ ...p, address: e.target.value }))}
                      className="h-8 text-sm"
                    />
                    {/* v3.36.0 — paste a Google Maps link to auto-fill
                        coordinates + address (share links, pin links,
                        place links or raw "lat,lng"). */}
                    <MapsLinkField
                      onApply={({ lat, lng, address }) =>
                        setNewBranch((p: any) => ({
                          ...p,
                          latitude: String(lat),
                          longitude: String(lng),
                          address: address || p.address,
                        }))
                      }
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <Input
                        placeholder="Latitude"
                        type="number" step="any"
                        value={newBranch.latitude}
                        onChange={(e) => setNewBranch((p: any) => ({ ...p, latitude: e.target.value }))}
                        className="h-8 text-sm"
                      />
                      <Input
                        placeholder="Longitude"
                        type="number" step="any"
                        value={newBranch.longitude}
                        onChange={(e) => setNewBranch((p: any) => ({ ...p, longitude: e.target.value }))}
                        className="h-8 text-sm"
                      />
                      <Input
                        placeholder="Radius (m)"
                        type="number"
                        value={newBranch.allowedRadiusMeters}
                        onChange={(e) => setNewBranch((p: any) => ({ ...p, allowedRadiusMeters: e.target.value }))}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        onClick={() => captureCurrentLocation(setNewBranch, newBranch)}
                        className="h-8 text-xs"
                      >
                        <MapPin className="w-3.5 h-3.5 mr-1" /> Use my location
                      </Button>
                      <label className="flex items-center gap-1.5 text-xs text-slate-600">
                        <input
                          type="checkbox"
                          checked={newBranch.isHeadquarters}
                          onChange={(e) => setNewBranch((p: any) => ({ ...p, isHeadquarters: e.target.checked }))}
                        />
                        Headquarters
                      </label>
                    </div>
                    {/* State / City from the bundled geo dataset */}
                    <StateCitySelect
                      state={newBranch.state || ""}
                      city={newBranch.city || ""}
                      onStateChange={(v) => setNewBranch((p: any) => ({ ...p, state: v }))}
                      onCityChange={(v) => setNewBranch((p: any) => ({ ...p, city: v }))}
                    />
                    {/* v3.9.9: per-branch attendance network policy */}
                    {/* v3.24.0 — per-branch statutory/contact details + Employee ID
                        template. Empty values inherit from HQ / company. */}
                      <div className="grid grid-cols-2 gap-2">
                        <Input placeholder="GST No. (branch)" value={newBranch.gstNumber || ""} onChange={(e) => setNewBranch((p: any) => ({ ...p, gstNumber: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="PAN (branch)" value={newBranch.panNumber || ""} onChange={(e) => setNewBranch((p: any) => ({ ...p, panNumber: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="Contact phone" value={newBranch.contactPhone || ""} onChange={(e) => setNewBranch((p: any) => ({ ...p, contactPhone: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="Contact email" value={newBranch.contactEmail || ""} onChange={(e) => setNewBranch((p: any) => ({ ...p, contactEmail: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="ID prefix (e.g. AMB)" value={newBranch.employeeIdPrefix || ""} onChange={(e) => setNewBranch((p: any) => ({ ...p, employeeIdPrefix: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="ID digits (e.g. 3)" type="number" value={newBranch.employeeIdDigits ?? ""} onChange={(e) => setNewBranch((p: any) => ({ ...p, employeeIdDigits: e.target.value }))} className="h-8 text-sm" />
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Empty fields inherit from HQ / company defaults. The Employee ID template in
                        company settings formats IDs as PREFIX-DEPT-NUMBER, so a branch prefix makes
                        every ID branch-scoped (e.g. AMB-SAL-001).
                      </p>
<div className="rounded-lg border border-dashed border-border p-2 space-y-2 bg-muted/20">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Attendance network policy (optional — falls back to company settings)
                      </p>
                      <Input
                        placeholder="Office Wi-Fi SSIDs (comma-separated)"
                        value={newBranch.wifiSsids}
                        onChange={(e) => setNewBranch((p: any) => ({ ...p, wifiSsids: e.target.value }))}
                        className="h-8 text-sm"
                      />
                      <div className="flex items-center gap-2 flex-wrap">
                        <Input
                          placeholder="Office IP (e.g. 103.21.58.66)"
                          value={newBranch.officeIpAddress}
                          onChange={(e) => setNewBranch((p: any) => ({ ...p, officeIpAddress: e.target.value }))}
                          className="h-8 text-sm flex-1 min-w-[160px]"
                        />
                        <label className="flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={newBranch.isIpRestrictionOn}
                            onChange={(e) => setNewBranch((p: any) => ({ ...p, isIpRestrictionOn: e.target.checked }))}
                          />
                          Verify office Wi-Fi/IP at this branch
                        </label>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 block mb-1">
                          Branch Head (optional)
                        </label>
                        <EmployeeSearchSelect
                          employees={allEmployees}
                          value={newBranch.headEmployeeId || null}
                          onChange={(id) => setNewBranch((p: any) => ({ ...p, headEmployeeId: id || "" }))}
                          placeholder="Search employee by name…"
                          emptyLabel="No branch head"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 block mb-1">
                          Branch HR Head (optional)
                        </label>
                        <EmployeeSearchSelect
                          employees={allEmployees}
                          value={newBranch.hrHeadEmployeeId || null}
                          onChange={(id) => setNewBranch((p: any) => ({ ...p, hrHeadEmployeeId: id || "" }))}
                          placeholder="Search employee by name…"
                          emptyLabel="No HR head"
                        />
                      </div>
                    </div>
                  </div>
                )}
                <div className="space-y-3 mt-4">
                  {branches?.length === 0 && (
                    <p className="text-sm text-slate-500">No branches added.</p>
                  )}
                  {branches?.map((branch: any) => (
                    <div
                      key={branch.id}
                      className="p-3 border rounded-lg bg-slate-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {branch.name}
                            {branch.isHeadquarters ? (
                              <span className="ml-1.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-primary/15 text-primary">
                                HQ
                              </span>
                            ) : null}
                          </span>
                          <span className="block text-[10px] text-slate-500 truncate">
                            {branch.headEmployee
                              ? `Head: ${branch.headEmployee.firstName} ${branch.headEmployee.lastName}`
                              : "No branch head assigned"}
                            {branch.latitude != null && branch.longitude != null
                              ? ` · GPS ${branch.latitude}, ${branch.longitude}`
                              : ""}
                            {(branch.wifiSsids?.length ?? 0) > 0
                              ? ` · Wi-Fi ${branch.wifiSsids.length} network${branch.wifiSsids.length > 1 ? "s" : ""}`
                              : (branch.effective?.wifiSsids?.length ?? 0) > 0
                              ? ` · Wi-Fi ${branch.effective!.wifiSsids.length} (inherited)`
                              : ""}
                            {branch.gstNumber ? ` · GST ${branch.gstNumber}` : ""}
                            {!branch.gstNumber && branch.panNumber ? ` · PAN ${branch.panNumber}` : ""}
                            {branch.officeIpAddress
                              ? ` · IP ${branch.officeIpAddress}${branch.isIpRestrictionOn ? " (verified)" : ""}`
                              : ""}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-slate-500 hover:text-slate-800"
                            onClick={() => {
                              setEditingBranchId(branch.id === editingBranchId ? null : branch.id);
                              setEditingBranch({
                                name: branch.name,
                                address: branch.address || "",
                                latitude: branch.latitude ?? "",
                                longitude: branch.longitude ?? "",
                                allowedRadiusMeters: branch.allowedRadiusMeters ?? "",
                                isHeadquarters: branch.isHeadquarters ?? false,
                                headEmployeeId: branch.headEmployeeId || "",
                                hrHeadEmployeeId: branch.hrHeadEmployeeId || "",
                                // v3.40.2 — prefill EVERYTHING the save sends,
                                // otherwise an edit wipes these settings
                                state: branch.state || "",
                                city: branch.city || "",
                                // v3.9.9: per-branch attendance network policy
                                wifiSsids: (branch.wifiSsids ?? []).join(", "),
                                officeIpAddress: branch.officeIpAddress || "",
                                isIpRestrictionOn: branch.isIpRestrictionOn ?? false,
                                // v3.38.1 — per-branch clock-out policy
                                clockOutRadiusEnforced: branch.clockOutRadiusEnforced ?? true,
                                // v3.24.0 — statutory/contact + ID template
                                gstNumber: branch.gstNumber || "",
                                panNumber: branch.panNumber || "",
                                contactPhone: branch.contactPhone || "",
                                contactEmail: branch.contactEmail || "",
                                employeeIdPrefix: branch.employeeIdPrefix || "",
                                employeeIdDigits: branch.employeeIdDigits ?? "",
                              });
                            }}
                            title="Edit branch / location / head"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              if (confirm(`Are you sure you want to delete branch "${branch.name}"?`)) {
                                deleteBranchMutation.mutate(branch.id);
                              }
                            }}
                            disabled={deleteBranchMutation.isPending}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>

                      {editingBranchId === branch.id && editingBranch && (
                        <div className="mt-3 pt-3 border-t space-y-2">
                          <Input
                            placeholder="Branch Name"
                            value={editingBranch.name}
                            onChange={(e) => setEditingBranch((p: any) => ({ ...p, name: e.target.value }))}
                            className="h-8 text-sm"
                          />
                          <Input
                            placeholder="Address"
                            value={editingBranch.address}
                            onChange={(e) => setEditingBranch((p: any) => ({ ...p, address: e.target.value }))}
                            className="h-8 text-sm"
                          />
                          {/* v3.36.0 — Google Maps link auto-fill (same as
                              the add form). */}
                          <MapsLinkField
                            onApply={({ lat, lng, address }) =>
                              setEditingBranch((p: any) => ({
                                ...p,
                                latitude: String(lat),
                                longitude: String(lng),
                                address: address || p.address,
                              }))
                            }
                          />
                          <div className="grid grid-cols-3 gap-2">
                            <Input
                              placeholder="Latitude"
                              type="number" step="any"
                              value={editingBranch.latitude}
                              onChange={(e) => setEditingBranch((p: any) => ({ ...p, latitude: e.target.value }))}
                              className="h-8 text-sm"
                            />
                            <Input
                              placeholder="Longitude"
                              type="number" step="any"
                              value={editingBranch.longitude}
                              onChange={(e) => setEditingBranch((p: any) => ({ ...p, longitude: e.target.value }))}
                              className="h-8 text-sm"
                            />
                            <Input
                              placeholder="Radius (m)"
                              type="number"
                              value={editingBranch.allowedRadiusMeters}
                              onChange={(e) => setEditingBranch((p: any) => ({ ...p, allowedRadiusMeters: e.target.value }))}
                              className="h-8 text-sm"
                            />
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              type="button"
                              onClick={() => captureCurrentLocation(setEditingBranch, editingBranch)}
                              className="h-8 text-xs"
                            >
                              <MapPin className="w-3.5 h-3.5 mr-1" /> Use my location
                            </Button>
                            <label className="flex items-center gap-1.5 text-xs text-slate-600">
                              <input
                                type="checkbox"
                                checked={editingBranch.isHeadquarters}
                                onChange={(e) => setEditingBranch((p: any) => ({ ...p, isHeadquarters: e.target.checked }))}
                              />
                              Headquarters
                            </label>
                          </div>
                          {/* v3.40.2 — branch-wise clock-out policy */}
                          <label className="flex items-start gap-1.5 text-xs text-slate-600">
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              checked={editingBranch.clockOutRadiusEnforced !== false}
                              onChange={(e) => setEditingBranch((p: any) => ({ ...p, clockOutRadiusEnforced: e.target.checked }))}
                            />
                            <span>
                              <strong>Clock-out must stay inside the geofence</strong> — when unchecked,
                              staff at this branch may clock out from any location (coordinates are still recorded).
                              Clock-IN always verifies the geofence.
                            </span>
                          </label>
                          {/* State / City from the bundled geo dataset */}
                          <StateCitySelect
                            state={editingBranch.state || ""}
                            city={editingBranch.city || ""}
                            onStateChange={(v) => setEditingBranch((p: any) => ({ ...p, state: v }))}
                            onCityChange={(v) => setEditingBranch((p: any) => ({ ...p, city: v }))}
                          />
                          {/* v3.9.9: per-branch attendance network policy */}
                          {/* v3.24.0 — per-branch statutory/contact details + Employee ID
                        template. Empty values inherit from HQ / company. */}
                      <div className="grid grid-cols-2 gap-2">
                        <Input placeholder="GST No. (branch)" value={editingBranch.gstNumber || ""} onChange={(e) => setEditingBranch((p: any) => ({ ...p, gstNumber: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="PAN (branch)" value={editingBranch.panNumber || ""} onChange={(e) => setEditingBranch((p: any) => ({ ...p, panNumber: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="Contact phone" value={editingBranch.contactPhone || ""} onChange={(e) => setEditingBranch((p: any) => ({ ...p, contactPhone: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="Contact email" value={editingBranch.contactEmail || ""} onChange={(e) => setEditingBranch((p: any) => ({ ...p, contactEmail: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="ID prefix (e.g. AMB)" value={editingBranch.employeeIdPrefix || ""} onChange={(e) => setEditingBranch((p: any) => ({ ...p, employeeIdPrefix: e.target.value }))} className="h-8 text-sm" />
                        <Input placeholder="ID digits (e.g. 3)" type="number" value={editingBranch.employeeIdDigits ?? ""} onChange={(e) => setEditingBranch((p: any) => ({ ...p, employeeIdDigits: e.target.value }))} className="h-8 text-sm" />
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Empty fields inherit from HQ / company defaults. The Employee ID template in
                        company settings formats IDs as PREFIX-DEPT-NUMBER, so a branch prefix makes
                        every ID branch-scoped (e.g. AMB-SAL-001).
                      </p>
<div className="rounded-lg border border-dashed border-border p-2 space-y-2 bg-muted/20">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              Attendance network policy (optional — falls back to company settings)
                            </p>
                            <Input
                              placeholder="Office Wi-Fi SSIDs (comma-separated)"
                              value={editingBranch.wifiSsids}
                              onChange={(e) => setEditingBranch((p: any) => ({ ...p, wifiSsids: e.target.value }))}
                              className="h-8 text-sm"
                            />
                            <div className="flex items-center gap-2 flex-wrap">
                              <Input
                                placeholder="Office IP (e.g. 103.21.58.66)"
                                value={editingBranch.officeIpAddress}
                                onChange={(e) => setEditingBranch((p: any) => ({ ...p, officeIpAddress: e.target.value }))}
                                className="h-8 text-sm flex-1 min-w-[160px]"
                              />
                              <label className="flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
                                <input
                                  type="checkbox"
                                  checked={!!editingBranch.isIpRestrictionOn}
                                  onChange={(e) => setEditingBranch((p: any) => ({ ...p, isIpRestrictionOn: e.target.checked }))}
                                />
                                Verify office Wi-Fi/IP at this branch
                              </label>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 block mb-1">
                                Branch Head
                              </label>
                              <EmployeeSearchSelect
                                employees={allEmployees}
                                value={editingBranch.headEmployeeId || null}
                                onChange={(id) => setEditingBranch((p: any) => ({ ...p, headEmployeeId: id || "" }))}
                                placeholder="Search employee by name…"
                                emptyLabel="No branch head"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 block mb-1">
                                Branch HR Head
                              </label>
                              <EmployeeSearchSelect
                                employees={allEmployees}
                                value={editingBranch.hrHeadEmployeeId || null}
                                onChange={(id) => setEditingBranch((p: any) => ({ ...p, hrHeadEmployeeId: id || "" }))}
                                placeholder="Search employee by name…"
                                emptyLabel="No HR head"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8"
                              onClick={() => {
                                setEditingBranchId(null);
                                setEditingBranch(null);
                              }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              className="h-8"
                              disabled={updateBranchMutation.isPending}
                              onClick={() =>
                                updateBranchMutation.mutate({
                                  id: branch.id,
                                  data: {
                                    hrHeadEmployeeId: editingBranch.hrHeadEmployeeId || null,
                                    name: editingBranch.name,
                                    address:
                                      [editingBranch.address, editingBranch.city, editingBranch.state]
                                        .filter(Boolean)
                                        .join(", ") || undefined,
                                    latitude:
                                      editingBranch.latitude !== "" && editingBranch.latitude != null
                                        ? Number(editingBranch.latitude)
                                        : null,
                                    longitude:
                                      editingBranch.longitude !== "" && editingBranch.longitude != null
                                        ? Number(editingBranch.longitude)
                                        : null,
                                    allowedRadiusMeters:
                                      editingBranch.allowedRadiusMeters !== "" && editingBranch.allowedRadiusMeters != null
                                        ? Number(editingBranch.allowedRadiusMeters)
                                        : null,
                                    isHeadquarters: editingBranch.isHeadquarters,
                                    headEmployeeId: editingBranch.headEmployeeId || null,
                                    // v3.40.2 — persist state/city + the
                                    // branch clock-out policy
                                    state: editingBranch.state || null,
                                    city: editingBranch.city || null,
                                    clockOutRadiusEnforced: editingBranch.clockOutRadiusEnforced !== false,
                                    // v3.9.9: per-branch attendance network policy
                                    wifiSsids: editingBranch.wifiSsids
                                      ? String(editingBranch.wifiSsids)
                                          .split(",")
                                          .map((s: string) => s.trim())
                                          .filter(Boolean)
                                      : [],
                                    officeIpAddress: editingBranch.officeIpAddress || null,
                                    isIpRestrictionOn: !!editingBranch.isIpRestrictionOn,
                                    // v3.24.0 — statutory/contact + per-branch ID template
                                    gstNumber: editingBranch.gstNumber || null,
                                    panNumber: editingBranch.panNumber || null,
                                    contactPhone: editingBranch.contactPhone || null,
                                    contactEmail: editingBranch.contactEmail || null,
                                    employeeIdPrefix: editingBranch.employeeIdPrefix || null,
                                    employeeIdDigits:
                                      editingBranch.employeeIdDigits !== "" && editingBranch.employeeIdDigits != null
                                        ? Number(editingBranch.employeeIdDigits)
                                        : null,
                                  },
                                })
                              }
                            >
                              Save Changes
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="col-span-1">
              <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-lg">Departments</CardTitle>
                  <CardDescription>Company divisions.</CardDescription>
                </div>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="h-8 shrink-0"
                  onClick={() => setIsAddingDept(true)}
                >
                  <Plus className="w-4 h-4 mr-1" /> Add
                </Button>
              </CardHeader>
              <CardContent>
                {isAddingDept && (
                  <div className="mb-4 mt-2 p-2 border rounded-lg bg-slate-50 space-y-2">
                    <Input 
                      placeholder="Department Name" 
                      value={newDeptName} 
                      onChange={(e) => setNewDeptName(e.target.value)} 
                      className="h-8 text-sm"
                    />
                    {/* v3.40.1 — branch + department head assigned on creation */}
                    <select
                      value={newDeptBranchId}
                      onChange={(e) => setNewDeptBranchId(e.target.value)}
                      className="h-8 w-full text-sm rounded-md border border-input bg-white px-2"
                    >
                      <option value="">Branch (optional)</option>
                      {(branches || []).map((b: any) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                    <select
                      value={newDeptHeadId}
                      onChange={(e) => setNewDeptHeadId(e.target.value)}
                      className="h-8 w-full text-sm rounded-md border border-input bg-white px-2"
                    >
                      <option value="">Department Head (optional — becomes the default reporting manager)</option>
                      {(directoryEmployees || []).map((e: any) => (
                        <option key={e.id} value={e.id}>
                          {e.firstName} {e.lastName} ({String(e.role || "").replace("_", " ").toLowerCase()})
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <Button 
                        size="sm" 
                        onClick={() => addDeptMutation.mutate({ name: newDeptName, branchId: newDeptBranchId, headId: newDeptHeadId })} 
                        disabled={addDeptMutation.isPending || !newDeptName.trim()}
                        className="h-8"
                      >
                        Save
                      </Button>
                      <Button 
                        size="sm" 
                        variant="ghost" 
                        onClick={() => {
                          setIsAddingDept(false);
                          setNewDeptName("");
                          setNewDeptHeadId("");
                          setNewDeptBranchId("");
                        }}
                        className="h-8 px-2"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                )}
                <div className="space-y-3 mt-4">
                  {departments?.length === 0 && (
                    <p className="text-sm text-slate-500">
                      No departments added.
                    </p>
                  )}
                  {departments?.map((dept: any) => (
                    <div
                      key={dept.id}
                      className="border rounded-lg bg-slate-50 overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 p-3">
                        <div className="min-w-0 flex-1">
                          <span className="text-sm font-medium">{dept.name}</span>
                          {/* v3.40.1 — department head + live member count */}
                          <span className="text-[11px] text-slate-500 block truncate">
                            {dept.head
                              ? `Head: ${dept.head.firstName} ${dept.head.lastName}`
                              : "No head assigned"}
                            {" · "}
                            {dept._count?.employees ?? 0} member(s)
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() =>
                              setExpandedDeptId(expandedDeptId === dept.id ? null : dept.id)
                            }
                          >
                            {expandedDeptId === dept.id ? "Hide staff" : "View staff"}
                          </Button>
                          {/* v3.40.2 — full department CRUD: edit */}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-slate-500 hover:text-slate-800"
                            title="Rename / move branch / change head"
                            onClick={() => {
                              setEditingDeptId(dept.id === editingDeptId ? null : dept.id);
                              setEditingDept({
                                name: dept.name,
                                branchId: dept.branchId || "",
                                headId: dept.head?.id || "",
                              });
                            }}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              if (confirm(`Are you sure you want to delete department "${dept.name}"?`)) {
                                deleteDeptMutation.mutate(dept.id);
                              }
                            }}
                            disabled={deleteDeptMutation.isPending}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      {editingDeptId === dept.id && editingDept && (
                        <div className="border-t border-slate-200 bg-emerald-50/40 p-3 space-y-2">
                          <Input
                            placeholder="Department name"
                            value={editingDept.name}
                            onChange={(e) => setEditingDept((prev: any) => ({ ...prev, name: e.target.value }))}
                            className="h-8 text-sm"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              value={editingDept.branchId}
                              onChange={(e) => setEditingDept((prev: any) => ({ ...prev, branchId: e.target.value }))}
                              className="h-8 text-sm rounded-md border border-input bg-white px-2"
                            >
                              <option value="">Branch: none (company-wide)</option>
                              {(branches || []).map((b: any) => (
                                <option key={b.id} value={b.id}>{b.name}</option>
                              ))}
                            </select>
                            <select
                              value={editingDept.headId}
                              onChange={(e) => setEditingDept((prev: any) => ({ ...prev, headId: e.target.value }))}
                              className="h-8 text-sm rounded-md border border-input bg-white px-2"
                            >
                              <option value="">Department-wide head: none</option>
                              {(directoryEmployees || []).map((e: any) => (
                                <option key={e.id} value={e.id}>
                                  {e.firstName} {e.lastName} ({String(e.role || "").replace("_", " ").toLowerCase()})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8"
                              onClick={() => {
                                setEditingDeptId(null);
                                setEditingDept(null);
                              }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              className="h-8"
                              disabled={updateDeptMutation.isPending || !editingDept.name.trim()}
                              onClick={() =>
                                updateDeptMutation.mutate({
                                  id: dept.id,
                                  data: {
                                    name: editingDept.name.trim(),
                                    branchId: editingDept.branchId || null,
                                    headId: editingDept.headId || null,
                                  },
                                })
                              }
                            >
                              Save changes
                            </Button>
                          </div>
                        </div>
                      )}
                      {expandedDeptId === dept.id && (
                        <DeptRosterPanel
                          deptId={dept.id}
                          deptName={dept.name}
                          headId={dept.head?.id || null}
                          branchHeads={dept.branchHeads || []}
                          branches={branches || []}
                          directoryEmployees={directoryEmployees || []}
                          addMembersMutation={addMembersMutation}
                          removeMemberMutation={removeMemberMutation}
                          setDeptHeadMutation={setDeptHeadMutation}
                          setBranchHeadMutation={setBranchHeadMutation}
                          addingMemberDept={addingMemberDept}
                          setAddingMemberDept={setAddingMemberDept}
                          memberPick={memberPick}
                          setMemberPick={setMemberPick}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="col-span-1">
              <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-lg">Roles</CardTitle>
                  <CardDescription>Job designations.</CardDescription>
                </div>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="h-8 shrink-0"
                  onClick={() => setIsAddingRole(true)}
                >
                  <Plus className="w-4 h-4 mr-1" /> Add
                </Button>
              </CardHeader>
              <CardContent>
                {isAddingRole && (
                  <div className="flex gap-2 items-center mb-4 mt-2 p-2 border rounded-lg bg-slate-50">
                    <Input 
                      placeholder="Role Name" 
                      value={newRoleName} 
                      onChange={(e) => setNewRoleName(e.target.value)} 
                      className="h-8 text-sm"
                    />
                    <Button 
                      size="sm" 
                      onClick={() => addRoleMutation.mutate(newRoleName)} 
                      disabled={addRoleMutation.isPending}
                      className="h-8"
                    >
                      Save
                    </Button>
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => {
                        setIsAddingRole(false);
                        setNewRoleName("");
                      }}
                      className="h-8 px-2"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                )}
                <div className="space-y-3 mt-4">
                  {roles?.length === 0 && (
                    <p className="text-sm text-slate-500">No roles added.</p>
                  )}
                  {roles?.map((role: any) => (
                    <div
                      key={role.id}
                      className="flex items-center justify-between gap-2 p-3 border rounded-lg bg-slate-50"
                    >
                      <span className="min-w-0 truncate text-sm font-medium">
                        {role.name}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                        onClick={() => {
                          if (confirm(`Are you sure you want to delete role "${role.name}"?`)) {
                            deleteRoleMutation.mutate(role.id);
                          }
                        }}
                        disabled={deleteRoleMutation.isPending}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* EMPLOYEE ID FORMAT & GENERATION CARD */}
          <Card className="mt-6 border-border shadow-sm">
            <CardHeader className="border-b border-border/50 pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-xl">
                    <IdCard className="w-5 h-5" />
                  </div>
                  <div>
                    <CardTitle className="text-lg">Employee ID Format & Generation</CardTitle>
                    <CardDescription>
                      Configure the automated numbering pattern assigned to employees upon onboarding activation.
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2 bg-emerald-50/80 border border-emerald-200/80 px-3.5 py-1.5 rounded-xl self-start sm:self-auto">
                  <Sparkles className="w-4 h-4 text-emerald-600 animate-pulse" />
                  <span className="text-xs font-medium text-slate-600">Live Preview:</span>
                  <Badge variant="outline" className="font-mono bg-white text-emerald-700 border-emerald-300 font-bold text-xs tracking-wide shadow-xs">
                    {previewEmployeeId}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              {/* Presets Grid */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700">Choose a Format Template</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      label: "Company - Dept - Number",
                      value: "{PREFIX}-{DEPT}-{NUMBER}",
                      desc: "Default standard pattern (e.g. EMP-HR-001)",
                    },
                    {
                      label: "Company - Number",
                      value: "{PREFIX}-{NUMBER}",
                      desc: "Simple sequence (e.g. EMP-001)",
                    },
                    {
                      label: "Company - Year - Number",
                      value: "{PREFIX}-{YEAR}-{NUMBER}",
                      desc: "Yearly batch tracking (e.g. EMP-2026-001)",
                    },
                    {
                      label: "Company - Dept - Year - No",
                      value: "{PREFIX}-{DEPT}-{YEAR}-{NUMBER}",
                      desc: "Comprehensive breakdown (e.g. EMP-HR-2026-001)",
                    },
                  ].map((preset) => {
                    const isSelected = (formData.employeeIdFormat || "{PREFIX}-{DEPT}-{NUMBER}") === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() =>
                          setFormData((prev: any) => ({
                            ...prev,
                            employeeIdFormat: preset.value,
                          }))
                        }
                        className={`text-left p-3.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                          isSelected
                            ? "border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/20 text-emerald-950 font-medium shadow-xs"
                            : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold">{preset.label}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </div>
                        <span className="text-[11px] text-slate-500">{preset.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Detailed Configuration */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-2">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-700">Company ID Prefix</label>
                  <Input
                    name="employeeIdPrefix"
                    value={formData.employeeIdPrefix ?? ""}
                    onChange={(e) =>
                      setFormData((prev: any) => ({
                        ...prev,
                        employeeIdPrefix: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder={defaultCompPrefix}
                    className="font-mono uppercase text-xs"
                    maxLength={10}
                  />
                  <p className="text-[11px] text-slate-500">
                    Default is first 3 letters of company name ({defaultCompPrefix}).
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-700">Sequence Digits</label>
                  <select
                    name="employeeIdDigits"
                    value={formData.employeeIdDigits || 3}
                    onChange={handleChange}
                    className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    <option value={3}>3 Digits (e.g. 001, 002...)</option>
                    <option value={4}>4 Digits (e.g. 0001, 0002...)</option>
                    <option value={5}>5 Digits (e.g. 00001, 00002...)</option>
                    <option value={6}>6 Digits (e.g. 000001+)</option>
                  </select>
                  <p className="text-[11px] text-slate-500">
                    Zero-padding length for the sequential number.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-700">Custom Format Pattern</label>
                  <Input
                    name="employeeIdFormat"
                    value={formData.employeeIdFormat || "{PREFIX}-{DEPT}-{NUMBER}"}
                    onChange={handleChange}
                    placeholder="{PREFIX}-{DEPT}-{NUMBER}"
                    className="font-mono text-xs"
                  />
                  <p className="text-[11px] text-slate-500">
                    Supports delimiters like <code className="font-mono text-emerald-600">-</code> or <code className="font-mono text-emerald-600">/</code>
                  </p>
                </div>
              </div>

              {/* Available Tokens helper chips */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2">
                <span className="text-xs font-semibold text-slate-700 block">
                  Click a token to append to custom format:
                </span>
                <div className="flex flex-wrap gap-2">
                  {[
                    { token: "{PREFIX}", label: "Prefix", desc: formData.employeeIdPrefix || defaultCompPrefix },
                    { token: "{DEPT}", label: "Dept", desc: "3-letter department code" },
                    { token: "{YEAR}", label: "Year (4-digit)", desc: new Date().getFullYear().toString() },
                    { token: "{YY}", label: "Year (2-digit)", desc: new Date().getFullYear().toString().slice(-2) },
                    { token: "{NUMBER}", label: "Sequential Number", desc: previewSeq },
                  ].map((item) => (
                    <button
                      key={item.token}
                      type="button"
                      onClick={() => {
                        const current = formData.employeeIdFormat || "";
                        if (!current.includes(item.token)) {
                          const separator = current.endsWith("-") || current.endsWith("/") || !current ? "" : "-";
                          setFormData((prev: any) => ({
                            ...prev,
                            employeeIdFormat: `${current}${separator}${item.token}`,
                          }));
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 hover:border-emerald-500 hover:bg-emerald-50/50 hover:text-emerald-900 transition-colors shadow-2xs font-mono"
                    >
                      <span className="font-bold text-emerald-600">{item.token}</span>
                      <span className="text-slate-400 font-sans text-[11px]">({item.desc})</span>
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 3: ATTENDANCE ... */}
        <TabsContent value="attendance" className="mt-6 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>GPS & Wi-Fi Restrictions</CardTitle>
              <CardDescription>
                Configure how employees can clock in.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-4">
                <h3 className="font-semibold text-slate-700 border-b pb-2">
                  Location Setup
                </h3>
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    name="enableGps"
                    checked={formData.enableGps || false}
                    onChange={handleChange}
                    className="w-4 h-4 text-emerald-600"
                  />
                  <label className="text-sm font-medium">
                    Enable GPS Verification
                  </label>
                </div>

                {/* v3.42.6 — auto clock-out at shift end */}
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    name="autoClockOutEnabled"
                    checked={formData.autoClockOutEnabled !== false}
                    onChange={handleChange}
                    className="w-4 h-4 text-emerald-600"
                  />
                  <label className="text-sm font-medium">
                    Auto clock-out at shift end (closes forgotten sessions after the grace window)
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">
                      Auto clock-out grace (minutes)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      name="autoClockOutGraceMinutes"
                      value={formData.autoClockOutGraceMinutes ?? 60}
                      onChange={handleChange}
                      placeholder="60"
                    />
                  </div>
                </div>

                {/* v3.45.0 — Overall every-minute GPS & break movement geofence toggle */}
                <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/40 p-4 space-y-3 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                  <div className="flex items-start space-x-2">
                    <input
                      type="checkbox"
                      name="breakMovementEnabled"
                      checked={formData.breakMovementEnabled !== false}
                      onChange={handleChange}
                      className="mt-0.5 w-4 h-4 text-emerald-600"
                    />
                    <div className="space-y-0.5">
                      <label className="text-sm font-medium">
                        Every-minute GPS tracking &amp; break movement geofence (Company Default)
                      </label>
                      <p className="text-[11px] text-muted-foreground">
                        Checks employee GPS every 60 seconds while clocked in. You can override this ON/OFF per branch in{" "}
                        <a href="/workspace/settings/branches" className="text-primary underline">
                          Branches settings
                        </a>
                        .
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">
                        Movement radius (meters, default 50)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        name="breakMovementRadiusMeters"
                        value={formData.breakMovementRadiusMeters ?? 50}
                        onChange={handleChange}
                        placeholder="50"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Within this distance of the work location is fine; beyond it the app prompts to record a break (out &amp; in).
                      </p>
                    </div>
                  </div>
                </div>

                {/* v3.45.0 — Face ID attendance (Coming Soon mode while under development) */}
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={false}
                        disabled
                        className="h-4 w-4 opacity-50"
                      />
                      <label className="text-sm font-medium text-muted-foreground">
                        Face ID attendance (biometric clock-in/out from device camera)
                      </label>
                    </div>
                    <span className="inline-flex items-center rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      Coming Soon
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Currently in active development &amp; testing. Once live, every employee
                    (including staff who cannot type credentials) will be able to punch via the
                    Face ID Kiosk — laying the foundation for our upcoming daily wages system.{" "}
                    <a href="/workspace/attendance/face" className="text-primary underline">
                      Preview page
                    </a>
                    .
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">
                      Office Latitude
                    </label>
                    <Input
                      type="number"
                      step="any"
                      name="officeLatitude"
                      value={formData.officeLatitude || ""}
                      onChange={handleChange}
                      placeholder="e.g. 28.6139"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">
                      Office Longitude
                    </label>
                    <Input
                      type="number"
                      step="any"
                      name="officeLongitude"
                      value={formData.officeLongitude || ""}
                      onChange={handleChange}
                      placeholder="e.g. 77.2090"
                    />
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleAutoLocation}
                  className="w-full bg-blue-50 text-blue-600 hover:bg-blue-100 border border-blue-200"
                >
                  <MapPin className="w-4 h-4 mr-2" /> Detect Current Location
                </Button>

                <div className="space-y-2 pt-2">
                  <label className="text-sm font-medium">
                    Allowed Radius (meters)
                  </label>
                  <select
                    name="allowedRadiusMeters"
                    value={formData.allowedRadiusMeters || 100}
                    onChange={handleChange}
                    className="w-full border rounded-md p-2 text-sm bg-white"
                  >
                    <option value="25">25m (Very Strict)</option>
                    <option value="50">50m</option>
                    <option value="100">100m (Standard)</option>
                    <option value="200">200m</option>
                  </select>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold text-slate-700 border-b pb-2">
                  Network Setup
                </h3>
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    name="isIpRestrictionOn"
                    checked={formData.isIpRestrictionOn || false}
                    onChange={handleChange}
                    className="w-4 h-4 text-emerald-600"
                  />
                  <label className="text-sm font-medium">
                    Enable Wi-Fi / IP Restriction
                  </label>
                </div>

                <div className="space-y-2 pt-2">
                  <label className="text-sm font-medium">
                    Office IP Address
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      type="text"
                      name="officeIpAddress"
                      value={formData.officeIpAddress || ""}
                      onChange={handleChange}
                      placeholder="e.g., 192.168.1.38"
                      className="flex-1"
                    />
                    <Button
                      variant="secondary"
                      onClick={handleAutoIP}
                      className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                    >
                      <Wifi className="w-4 h-4 mr-2" /> Detect IP
                    </Button>
                  </div>
                  <p className="text-xs text-slate-500">
                    Employees must be on this network to clock in.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Field Staff Access</CardTitle>
              <CardDescription>
                Exempt field employees from GPS / Wi-Fi clock-in restrictions.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  name="fieldStaffUnrestricted"
                  checked={formData.fieldStaffUnrestricted ?? true}
                  onChange={handleChange}
                  className="w-4 h-4 text-emerald-600"
                />
                <label className="text-sm font-medium">
                  Field staff can clock in / log in from any location
                </label>
              </div>
              <p className="text-xs text-slate-500">
                When enabled, employees marked as field staff (set per employee on their profile page) are not
                blocked by the GPS geofence or IP restriction above. Defaults to on.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Break Policy</CardTitle>
              <CardDescription>
                Set the paid break allowances employees can take per day, week and month, and what happens when a cap is exceeded.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Daily Allowance (minutes)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    name="breakAllowanceDailyMinutes"
                    value={formData.breakAllowanceDailyMinutes ?? ""}
                    onChange={handleChange}
                    placeholder="e.g. 60"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Weekly Allowance (minutes)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    name="breakAllowanceWeeklyMinutes"
                    value={formData.breakAllowanceWeeklyMinutes ?? ""}
                    onChange={handleChange}
                    placeholder="No separate cap"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Monthly Allowance (minutes)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    name="breakAllowanceMonthlyMinutes"
                    value={formData.breakAllowanceMonthlyMinutes ?? ""}
                    onChange={handleChange}
                    placeholder="No separate cap"
                  />
                </div>
              </div>
              <div className="space-y-2 max-w-xs">
                <label className="text-sm font-medium">
                  When a cap is exceeded
                </label>
                <select
                  name="breakEnforcement"
                  value={formData.breakEnforcement || "WARN"}
                  onChange={handleChange}
                  className="w-full border rounded-md p-2 text-sm bg-white"
                >
                  <option value="WARN">Warn only — allow but flag the break</option>
                  <option value="BLOCK">Block break — refuse once cap is exceeded</option>
                </select>
                <p className="text-xs text-slate-500">
                  Employees see live break usage on their dashboard. Weekly and monthly caps are optional — leave them empty for no separate cap.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 4: SHIFTS ... */}
        <TabsContent value="shifts" className="mt-6 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Shift & Timing Rules</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Office Start Time
                  </label>
                  {(() => {
                    const { hour, minute, period } = parse24hTo12h(formData.officeStartTime || "09:00");
                    return (
                      <div className="flex gap-2">
                        <select
                          value={hour.toString().padStart(2, "0")}
                          onChange={(e) => handleStartTimeChange("hour", e.target.value)}
                          className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          {HOURS.map(h => <option key={h} value={h}>{h}</option>)}
                        </select>
                        <select
                          value={minute.toString().padStart(2, "0")}
                          onChange={(e) => handleStartTimeChange("minute", e.target.value)}
                          className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          {MINUTES.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                        <select
                          value={period}
                          onChange={(e) => handleStartTimeChange("period", e.target.value)}
                          className="flex h-10 w-[80px] rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 font-bold"
                        >
                          <option value="AM">AM</option>
                          <option value="PM">PM</option>
                        </select>
                      </div>
                    );
                  })()}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Office End Time</label>
                  {(() => {
                    const { hour, minute, period } = parse24hTo12h(formData.officeEndTime || "18:00");
                    return (
                      <div className="flex gap-2">
                        <select
                          value={hour.toString().padStart(2, "0")}
                          onChange={(e) => handleEndTimeChange("hour", e.target.value)}
                          className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          {HOURS.map(h => <option key={h} value={h}>{h}</option>)}
                        </select>
                        <select
                          value={minute.toString().padStart(2, "0")}
                          onChange={(e) => handleEndTimeChange("minute", e.target.value)}
                          className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          {MINUTES.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                        <select
                          value={period}
                          onChange={(e) => handleEndTimeChange("period", e.target.value)}
                          className="flex h-10 w-[80px] rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 font-bold"
                        >
                          <option value="AM">AM</option>
                          <option value="PM">PM</option>
                        </select>
                      </div>
                    );
                  })()}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Grace Period (Minutes)
                  </label>
                  <Input
                    type="number"
                    name="gracePeriodMinutes"
                    value={formData.gracePeriodMinutes || 15}
                    onChange={handleChange}
                  />
                </div>
              </div>

              {/* Full-Day & Half-Day Hour Thresholds */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 pt-4 border-t">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Minimum Hours for Full Day
                  </label>
                  <Input
                    type="number"
                    step="0.5"
                    min="1"
                    max="24"
                    name="minimumHoursForFullDay"
                    value={formData.minimumHoursForFullDay ?? 8.0}
                    onChange={handleChange}
                    placeholder="e.g. 8.0"
                  />
                  <p className="text-xs text-muted-foreground">Required working hours to be marked as PRESENT.</p>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Minimum Hours for Half Day
                  </label>
                  <Input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="12"
                    name="halfDayMinHours"
                    value={formData.halfDayMinHours ?? 4.0}
                    onChange={handleChange}
                    placeholder="e.g. 4.0"
                  />
                  <p className="text-xs text-muted-foreground">Threshold required to qualify for HALF_DAY instead of ABSENT.</p>
                </div>
              </div>

              {/* v3.25.1 — SIMPLE WORK SETUP: one-click weekly template.
                  Sunday off + daily office times is the India default; the
                  shift engine stays available as the "advanced" layer. */}
              <div className="space-y-3 pt-4 border-t">
                <div>
                  <label className="text-sm font-medium">Simple Work Setup</label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Pick the weekly-off day and daily work schedule — done. For
                    per-team rotations and night shifts use{" "}
                    <span className="font-semibold">Advanced shifts</span> below.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { label: "Sunday off · 9:30–18:30", days: ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY"], start: "09:30", end: "18:30" },
                    { label: "Sunday off · 9:00–18:00", days: ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY"], start: "09:00", end: "18:00" },
                    { label: "Mon–Fri · 9:00–18:00", days: ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY"], start: "09:00", end: "18:00" },
                    { label: "Mon–Fri · 9:30–18:30", days: ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY"], start: "09:30", end: "18:30" },
                    { label: "All days · 9:00–18:00", days: ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"], start: "09:00", end: "18:00" },
                    { label: "Sunday off · 10:00–19:00", days: ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY"], start: "10:00", end: "19:00" },
                  ].map((preset) => {
                    const active =
                      preset.start === formData.officeStartTime &&
                      preset.end === formData.officeEndTime &&
                      JSON.stringify([...(formData.workingDays || [])].map((d: string) => d.toUpperCase()).sort()) ===
                        JSON.stringify([...preset.days].sort());
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            workingDays: preset.days,
                            officeStartTime: preset.start,
                            officeEndTime: preset.end,
                          })
                        }
                        className={`text-xs rounded-lg border px-3 py-2 font-medium text-left transition-colors ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-input text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {preset.label}
                        {active ? " ✓" : ""}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Presets fill the Working Days + office times below — review and press Save to apply.
                </p>
              </div>

              <div className="space-y-3 pt-4 border-t">
                <label className="text-sm font-medium">Working Days</label>
                <div className="flex flex-wrap gap-2">
                  {WORKING_DAYS.map((day) => {
                    const isSelected = formData.workingDays?.some(
                      (d: string) => d.toUpperCase() === day.key
                    );
                    return (
                      <label
                        key={day.key}
                        className={`px-4 py-2 border rounded-full text-sm cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-emerald-100 border-emerald-500 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-600 dark:text-emerald-300"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="hidden"
                          checked={isSelected || false}
                          onChange={(e) => {
                            const current = (formData.workingDays || []).map((d: string) => d.toUpperCase());
                            const next = e.target.checked
                              ? [...current.filter((d: string) => d !== day.key), day.key]
                              : current.filter((d: string) => d !== day.key);
                            setFormData({ ...formData, workingDays: next });
                          }}
                        />
                        {day.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 5: LEAVES ... */}
        <TabsContent value="leaves" className="mt-6 space-y-6">
          {/* Quick link to Holidays */}
          <div className="p-4 rounded-xl border border-border bg-gradient-to-r from-emerald-500/5 via-emerald-500/10 to-transparent flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                <Calendar className="w-5 h-5 text-emerald-600" />
                Public & Company Holidays
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Manage non-working public holidays, regional festival calendars, and declared company off-days.
              </p>
            </div>
            <Button asChild variant="outline" className="shrink-0 bg-background">
              <Link href="/workspace/settings/holidays">
                Holiday Calendar &rarr;
              </Link>
            </Button>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Default Leave Quotas</CardTitle>
              <CardDescription>
                Set the standard annual leave balances for new employees.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">Casual Leaves</label>
                <Input
                  type="number"
                  name="defaultCasualLeaves"
                  value={formData.defaultCasualLeaves || 12}
                  onChange={handleChange}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Sick/Medical Leaves
                </label>
                <Input
                  type="number"
                  name="defaultSickLeaves"
                  value={formData.defaultSickLeaves || 10}
                  onChange={handleChange}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Earned Leaves</label>
                <Input
                  type="number"
                  name="defaultEarnedLeaves"
                  value={formData.defaultEarnedLeaves || 15}
                  onChange={handleChange}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 6: PAYROLL (MODIFIED) ... */}
        <TabsContent value="payroll" className="mt-6 space-y-6">
          <Card className="overflow-hidden">
            <CardHeader className="bg-gradient-to-r from-indigo-50 to-white">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Banknote className="h-5 w-5 text-indigo-600" /> Payroll
                    templates
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Create reusable salary structures for consistent CTC
                    calculations.
                  </CardDescription>
                </div>
                <Button
                  asChild
                  className="w-full shrink-0 bg-indigo-600 text-white hover:bg-indigo-700 sm:w-auto"
                >
                  <Link href="/workspace/settings/payroll">
                    Manage templates
                  </Link>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 p-6 text-sm text-slate-600 sm:grid-cols-3">
              <p>
                <span className="font-semibold text-slate-900">CTC rules</span>
                <br />
                Basic, HRA and PF percentages.
              </p>
              <p>
                <span className="font-semibold text-slate-900">Allowances</span>
                <br />
                Fixed conveyance and medical amounts.
              </p>
              <p>
                <span className="font-semibold text-slate-900">Deductions</span>
                <br />
                Professional tax configuration.
              </p>
            </CardContent>
          </Card>

          {/* PAY CYCLE & ATTENDANCE CUTOFF RULES */}
          <Card>
            <CardHeader>
              <CardTitle>Pay Cycle & Attendance Cutoff Rules</CardTitle>
              <CardDescription>
                Configure monthly salary calculation periods, attendance cutoffs, and night shift allowances.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">Pay Cycle Mode</label>
                <select
                  name="payCycleType"
                  value={formData.payCycleType || "CALENDAR_MONTH"}
                  onChange={handleChange}
                  className="w-full border rounded-md p-2 text-sm bg-background border-input"
                >
                  <option value="CALENDAR_MONTH">Calendar Month (1st to Month End)</option>
                  <option value="CUSTOM_CUTOFF">Custom Monthly Cutoff (e.g. 26th to 25th)</option>
                </select>
                <p className="text-xs text-muted-foreground">Determines the payroll cycle range and cutoff for automated processing.</p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Night Shift Allowance (₹ / shift)</label>
                <Input
                  type="number"
                  step="any"
                  name="nightShiftAllowanceRate"
                  value={formData.nightShiftAllowanceRate ?? 0}
                  onChange={handleChange}
                  placeholder="e.g. 250"
                />
                <p className="text-xs text-muted-foreground">Standard bonus credited for each night shift completed by workers.</p>
              </div>

              {formData.payCycleType === "CUSTOM_CUTOFF" && (
                <>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Cutoff Start Day (1 - 31)</label>
                    <Input
                      type="number"
                      min="1"
                      max="31"
                      name="payCycleStartDay"
                      value={formData.payCycleStartDay || 26}
                      onChange={handleChange}
                    />
                    <p className="text-xs text-muted-foreground">Start day of the pay period from the previous month.</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Cutoff End Day (1 - 31)</label>
                    <Input
                      type="number"
                      min="1"
                      max="31"
                      name="payCycleEndDay"
                      value={formData.payCycleEndDay || 25}
                      onChange={handleChange}
                    />
                    <p className="text-xs text-muted-foreground">End day of the pay period in the current month.</p>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* NEW UPLOAD CARD */}
          <Card>
            <CardHeader>
              <CardTitle>Payslip Letterhead</CardTitle>
              <CardDescription>
                Upload a wide image to be displayed at the top of all PDF
                payslips.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="max-w-2xl">
                {/* ✅ Use localPreview first, fallback to formData */}
                {localPreview || formData.payslipHeaderUrl ? (
                  <div className="relative group rounded-lg border border-slate-200 overflow-hidden bg-slate-50">
                    <img
                      src={localPreview || formData.payslipHeaderUrl}
                      alt="Payslip Header Preview"
                      className="w-full h-auto object-contain"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={removeHeader}
                      >
                        <X className="w-4 h-4 mr-2" /> Remove Image
                      </Button>
                    </div>
                  </div>
                ) : (
                  <label
                    className={`flex flex-col items-center justify-center w-full h-32 sm:h-48 border-2 border-dashed rounded-lg cursor-pointer transition-colors ${isUploading ? "bg-slate-50 border-slate-300" : "bg-slate-50/50 hover:bg-slate-50 border-slate-300 hover:border-indigo-400"}`}
                  >
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                      {isUploading ? (
                        <>
                          <Loader2 className="w-8 h-8 text-indigo-500 animate-spin mb-3" />
                          <p className="text-sm text-slate-500">Uploading...</p>
                        </>
                      ) : (
                        <>
                          <Upload className="w-8 h-8 text-slate-400 mb-3" />
                          <p className="mb-2 text-sm text-slate-500 font-medium">
                            Click to upload header image
                          </p>
                          <p className="text-xs text-slate-400">
                            PNG, JPG, or WEBP — max 2 MB (recommended: 800×200
                            px)
                          </p>
                        </>
                      )}
                    </div>
                    <input
                      type="file"
                      className="hidden"
                      accept="image/png, image/jpeg, image/webp"
                      onChange={handleHeaderUpload}
                      disabled={isUploading}
                    />
                  </label>
                )}
                <p className="text-xs text-slate-500 mt-3 flex items-center">
                  <Shield className="w-3 h-3 mr-1" />
                  If no image is provided, payslips will default to rendering
                  the company name as text.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 7: SECURITY ... */}
        <TabsContent value="security" className="mt-6 space-y-6">
          {/* Quick link to Audit Logs */}
          <div className="p-4 rounded-xl border border-border bg-gradient-to-r from-slate-500/5 via-slate-500/10 to-transparent flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                <Shield className="w-5 h-5 text-slate-700 dark:text-slate-300" />
                Security & Audit Trail
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Inspect immutable system logs, employee changes, logins, and approvals across your workspace.
              </p>
            </div>
            <Button asChild variant="outline" className="shrink-0 bg-background">
              <Link href="/workspace/settings/audit-logs">
                View Audit Logs &rarr;
              </Link>
            </Button>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Security & Access</CardTitle>
              <CardDescription>
                Configure session timeouts and device restrictions.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  name="allowMultipleDevices"
                  checked={formData.allowMultipleDevices || false}
                  onChange={handleChange}
                  className="w-4 h-4 text-emerald-600"
                />
                <label className="text-sm font-medium">
                  Allow Multiple Devices
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  name="auditLogsEnabled"
                  checked={formData.auditLogsEnabled ?? true}
                  onChange={handleChange}
                  className="w-4 h-4 text-emerald-600"
                />
                <label className="text-sm font-medium">
                  Enable Audit Logs (Recommended)
                </label>
              </div>
              <div className="space-y-2 max-w-sm">
                <label className="text-sm font-medium">
                  Session Timeout (Hours)
                </label>
                <Input
                  type="number"
                  name="sessionTimeoutHours"
                  value={formData.sessionTimeoutHours || 24}
                  onChange={handleChange}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ... TAB 8: DATA IMPORT (Owner / HR only) ... */}
        {canManageDataImport && (
          <TabsContent value="import" className="mt-6 space-y-6">
            <div className="p-4 rounded-xl border border-border bg-gradient-to-r from-emerald-500/5 via-emerald-500/10 to-transparent">
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                <Database className="w-5 h-5 text-primary" />
                Bulk Data Import
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Upload .xlsx or .csv files to seed leave opening balances and existing loans &amp; advances.
                Files are parsed in your browser — headers are matched case-insensitively.
              </p>
            </div>

            {/* Leave opening balances */}
            <Card>
              <CardHeader>
                <CardTitle>Leave Opening Balances</CardTitle>
                <CardDescription>
                  Seed per-employee leave entitlements for a year. Expected columns:{" "}
                  <span className="font-mono text-xs">EmployeeCode</span> (or <span className="font-mono text-xs">Code</span>),{" "}
                  <span className="font-mono text-xs">LeaveType</span> (or <span className="font-mono text-xs">Type</span>),{" "}
                  <span className="font-mono text-xs">AvailedDays</span> (or <span className="font-mono text-xs">Availed</span>),{" "}
                  <span className="font-mono text-xs">EntitledDays</span> (or <span className="font-mono text-xs">Entitled</span>, optional).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Year</label>
                    <Input
                      type="number"
                      value={importYear}
                      onChange={(e) => setImportYear(e.target.value)}
                      placeholder={String(new Date().getFullYear())}
                    />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <label className="text-sm font-medium">Spreadsheet (.xlsx or .csv)</label>
                    <Input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleLeavesImport}
                      disabled={importingKind !== null}
                    />
                  </div>
                </div>
                {importingKind === "leaves" && (
                  <p className="text-sm text-muted-foreground flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Parsing file and importing opening balances…
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Loans & advances */}
            <Card>
              <CardHeader>
                <CardTitle>Loans &amp; Advances</CardTitle>
                <CardDescription>
                  Import existing loans with their remaining EMI schedule. Expected columns:{" "}
                  <span className="font-mono text-xs">EmployeeCode</span> (or <span className="font-mono text-xs">Code</span>),{" "}
                  <span className="font-mono text-xs">LoanType</span> (or <span className="font-mono text-xs">Type</span>, optional),{" "}
                  <span className="font-mono text-xs">Principal</span>,{" "}
                  <span className="font-mono text-xs">EmiAmount</span> (or <span className="font-mono text-xs">EMI</span>),{" "}
                  <span className="font-mono text-xs">InstallmentsRemaining</span> (or <span className="font-mono text-xs">Installments</span>),{" "}
                  <span className="font-mono text-xs">StartDate</span> (optional),{" "}
                  <span className="font-mono text-xs">Description</span> (optional).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Spreadsheet (.xlsx or .csv)</label>
                  <Input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleLoansImport}
                    disabled={importingKind !== null}
                  />
                </div>
                {importingKind === "loans" && (
                  <p className="text-sm text-muted-foreground flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Parsing file and importing loans…
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Result panel */}
            {importResult && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2">
                    {importResult.errors.length === 0 && parseIssues.length === 0 ? (
                      <Check className="w-5 h-5 text-emerald-600" />
                    ) : (
                      <X className="w-5 h-5 text-amber-600" />
                    )}
                    Import Result — {importResult.kind === "leaves" ? "Leave Opening Balances" : "Loans & Advances"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-3">
                    <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 font-semibold px-3 py-1">
                      Rows received: {importResult.total}
                    </Badge>
                    <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold px-3 py-1">
                      {importResult.kind === "leaves" ? "Updated" : "Created"}: {importResult.applied}
                    </Badge>
                    {(importResult.errors.length > 0 || parseIssues.length > 0) && (
                      <Badge className="bg-red-100 text-red-800 border border-red-200 font-semibold px-3 py-1">
                        Failed rows: {importResult.errors.length + parseIssues.length}
                      </Badge>
                    )}
                  </div>

                  {(parseIssues.length > 0 || importResult.errors.length > 0) && (
                    <div className="border border-red-200 rounded-xl overflow-hidden">
                      <div className="bg-red-50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-red-700">
                        Per-row errors
                      </div>
                      <ul className="divide-y divide-red-100 max-h-64 overflow-y-auto">
                        {parseIssues.map((iss, i) => (
                          <li key={`p${i}`} className="px-4 py-2 text-xs text-slate-700">
                            <span className="font-mono font-bold text-red-600 mr-2">Row {iss.row}</span>
                            {iss.message} <span className="text-slate-400">(file could not be parsed)</span>
                          </li>
                        ))}
                        {importResult.errors.map((err, i) => (
                          <li key={`e${i}`} className="px-4 py-2 text-xs text-slate-700">
                            <span className="font-mono font-bold text-red-600 mr-2">Row {err.row}</span>
                            {err.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </TabsContent>
        )}

        {/* ... TAB 9: EMAIL & TEMPLATES (Admin/HR only) ... */}
        {canManageEmail && (
          <TabsContent value="email" className="mt-6">
            <EmailSettingsTab />
          </TabsContent>
        )}

        {/* ... TAB 10: MARQUEE / ANNOUNCEMENTS TICKER (Owner/HR only, v3.16.0) ... */}
        {canManageMarquee && (
          <TabsContent value="ticker" className="mt-6 space-y-6">
            <MarqueeAdminSection />
          </TabsContent>
        )}

        {/* ... TAB 11: INSURANCE — group schemes & enrollments (Owner/HR only, v3.18.0) ... */}
        {canManageInsurance && (
          <TabsContent value="insurance" className="mt-6 space-y-6">
            <InsuranceAdminSection />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}


// v3.40.1 — department-wise roster: see the current employees of a
// department and add / remove them; the department head (the default
// reporting manager for the department) can be changed inline.
function DeptRosterPanel({
  deptId,
  deptName,
  headId,
  branchHeads,
  branches,
  directoryEmployees,
  addMembersMutation,
  removeMemberMutation,
  setDeptHeadMutation,
  setBranchHeadMutation,
  addingMemberDept,
  setAddingMemberDept,
  memberPick,
  setMemberPick,
}: {
  deptId: string;
  deptName: string;
  headId: string | null;
  branchHeads: { branchId: string; headId: string; head: { id: string; firstName: string; lastName: string }; branch: { id: string; name: string } }[];
  branches: any[];
  directoryEmployees: any[];
  addMembersMutation: any;
  removeMemberMutation: any;
  setDeptHeadMutation: any;
  setBranchHeadMutation: any;
  addingMemberDept: string | null;
  setAddingMemberDept: (v: string | null) => void;
  memberPick: string;
  setMemberPick: (v: string) => void;
}) {
  const { data: members, isLoading } = useQuery({
    queryKey: ["dept-members", deptId],
    queryFn: () => organizationApi.getDepartmentMembers(deptId),
  });

  const memberIds = new Set((members || []).map((m: any) => m.id));
  const candidates = (directoryEmployees || []).filter(
    (e: any) => !memberIds.has(e.id),
  );

  return (
    <div className="border-t border-slate-200 bg-white p-3 space-y-3">
      {/* Department head (default reporting manager) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">
          Department Head (reports here by default):
        </span>
        <select
          value={headId || ""}
          onChange={(e) =>
            setDeptHeadMutation.mutate({
              id: deptId,
              headId: e.target.value || null,
            })
          }
          className="h-7 text-xs rounded-md border border-input bg-white px-2 max-w-[260px]"
        >
          <option value="">None</option>
          {(members || []).map((m: any) => (
            <option key={m.id} value={m.id}>
              {m.firstName} {m.lastName}
            </option>
          ))}
        </select>
        <span className="text-[10px] text-slate-400">
          Members without their own reporting manager report to this person; leave approvals follow the same line.
        </span>
      </div>

      {/* v3.40.2 — branch-wise department heads: the SAME department can
          have a DIFFERENT head per branch. It wins over the dept-wide head
          for members working in that branch, then falls back to the branch
          head, so reporting flows correctly across multi-branch teams. */}
      {branches.length > 1 && (
        <div>
          <p className="text-xs font-semibold text-slate-600 mb-1.5">
            Branch-wise heads of {deptName} {branchHeads.length > 0 ? `(${branchHeads.length} set)` : ""}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {branches.map((b: any) => {
              const mapping = (branchHeads || []).find((bh) => bh.branchId === b.id);
              return (
                <div key={b.id} className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 w-24 shrink-0 truncate" title={b.name}>
                    {b.name}
                  </span>
                  <select
                    value={mapping?.headId || ""}
                    onChange={(e) =>
                      setBranchHeadMutation.mutate({
                        deptId,
                        branchId: b.id,
                        headId: e.target.value || null,
                      })
                    }
                    className="h-7 flex-1 min-w-0 text-xs rounded-md border border-input bg-white px-1.5"
                  >
                    <option value="">Default (department head)</option>
                    {(members || []).map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.firstName} {m.lastName}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-slate-400 mt-1">
            Department members working in a branch report to that branch's department head (if set), then the department-wide head, then the branch head. Leave approvals follow the same line.
          </p>
        </div>
      )}

      {/* Current members */}
      <div>
        <p className="text-xs font-semibold text-slate-600 mb-1.5">
          Current employees {(members || []).length > 0 ? `(${(members || []).length})` : ""}
        </p>
        {isLoading ? (
          <p className="text-xs text-slate-400">Loading…</p>
        ) : (members || []).length === 0 ? (
          <p className="text-xs text-slate-400">No employees in this department yet.</p>
        ) : (
          <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
            {(members || []).map((m: any) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border border-slate-100 bg-slate-50"
              >
                <span className="min-w-0 truncate text-xs">
                  <span className="font-medium">
                    {m.firstName} {m.lastName}
                  </span>
                  <span className="text-slate-400">
                    {" · "}
                    {m.designation?.name ||
                      String(m.role || "").replace("_", " ").toLowerCase()}
                    {m.employeeCode ? ` · ${m.employeeCode}` : ""}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px] text-rose-500 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                  onClick={() =>
                    removeMemberMutation.mutate({
                      deptId,
                      employeeId: m.id,
                    })
                  }
                  disabled={removeMemberMutation.isPending}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add members */}
      {addingMemberDept === deptId ? (
        <div className="flex flex-wrap gap-2 items-center">
          <select
            value={memberPick}
            onChange={(e) => setMemberPick(e.target.value)}
            className="h-8 text-sm rounded-md border border-input bg-white px-2 max-w-[320px]"
          >
            <option value="">Select an employee…</option>
            {candidates.map((e: any) => (
              <option key={e.id} value={e.id}>
                {e.firstName} {e.lastName}
                {e.department?.name ? ` (now: ${e.department.name})` : ""}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            className="h-8"
            disabled={!memberPick || addMembersMutation.isPending}
            onClick={() => {
              addMembersMutation.mutate(
                { deptId, employeeIds: [memberPick] },
                {
                  onSuccess: () => {
                    setMemberPick("");
                    setAddingMemberDept(null);
                  },
                },
              );
            }}
          >
            Add
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            onClick={() => setAddingMemberDept(null)}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      ) : (
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          onClick={() => {
            setMemberPick("");
            setAddingMemberDept(deptId);
          }}
          disabled={candidates.length === 0}
        >
          + Add employee
        </Button>
      )}
      {candidates.length === 0 && addingMemberDept !== deptId && (
        <p className="text-[10px] text-slate-400">
          Everyone in the directory is already assigned — employees not in this department will be moved here.
        </p>
      )}
      <p className="text-[10px] text-slate-400">{deptName}: adding an employee moves them from their current department into this one.</p>
    </div>
  );
}
