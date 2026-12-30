"use client";

import ModuleGate from "@/components/ModuleGate";

import { useBranchStore } from "@/store/useBranchStore";
import { AddEmployeeModal } from "@/components/employees/AddEmployeeModal";
import { BulkImportEmployeesModal } from "@/components/employees/BulkImportEmployeesModal";
import { BulkAssignTemplateDialog } from "@/components/payroll/BulkAssignTemplateDialog";
import { BulkAssignDepartmentDialog } from "@/components/employees/BulkAssignDepartmentDialog";
import { HrBranchAccessDialog } from "@/components/employees/HrBranchAccessDialog";
import { useEffect, useState, useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import api, { resolveAssetUrl, employeesApi, API_BASE_URL } from "@/lib/api";
import { downloadEmployeeBlob } from "@/lib/api/employees";
import {
  Loader2,
  Search,
  Trash2,
  LayoutGrid,
  List,
  Users,
  UserPlus,
  User,
  Mail,
  Building,
  MapPin,
  IdCard,
  MoreHorizontal,
  Building2,
  Pencil,
  Send,
  Clock,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  Network,
  Briefcase,
  Download,
  FileSpreadsheet,
  FileText,
  UserX,
  X
} from "lucide-react";
import {
  EXPORT_EXCEL_BTN,
  EXPORT_EXCEL_OUTLINE_BTN,
  EXPORT_PDF_BTN,
} from "@/lib/ui-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CardGridSkeleton, TableSkeleton } from "@/components/skeletons";
import { useModulePermission } from "@/context/PermissionContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Link from "next/link";
import {
  btn,
  PageHeader,
  StatCard,
  StatusChip,
  DataTableShell,
  th,
  td,
} from "@/components/ui/kit";

interface Employee {
  id: string;
  employeeCode?: string;
  firstName: string;
  lastName: string;
  email: string | null;
  loginUsername?: string | null;
  role: "SUPER_ADMIN" | "HR_HEAD" | "OWNER" | "MANAGER" | "EMPLOYEE";
  employmentStatus?: "INVITED" | "ONBOARDING" | "ACTIVE" | "NOTICE_PERIOD" | "TERMINATED" | "RESIGNED";
  isActive?: boolean; // v3.42.1 — false = login blocked ("account deactivated")
  branchId?: string | null;
  branch?: { id: string; name: string; isHeadquarters: boolean } | null;
  department?: { id: string; name: string; branch?: { id: string; name: string } | null };
  designation?: { id: string; name: string; color?: string };
  reportingManager?: { id: string; firstName: string; lastName: string };
  reportingManagerId?: string;
  departmentId?: string;
  profilePhoto?: string;
  gender?: string;
  joiningDate?: string;
  createdAt?: string;
  // Journey & salary fields returned by GET /employees (salaryStructure is
  // admin/HR only; journey summarizes probation/confirmation state)
  employmentType?: string;
  monthlyGross?: number | null;
  pfEnrolled?: boolean;
  esiEnrolled?: boolean;
  uanNumber?: string | null;
  pfAccountNumber?: string | null;
  journey?: {
    phase: "PROBATION" | "CONFIRMED";
    isOnProbation?: boolean;
    probationEndDate?: string | null;
    confirmationDate?: string | null;
    monthsSinceJoining?: number;
  } | null;
  salaryStructure?: Record<string, number> | null;
}

function EmployeeDirectoryPageInner() {
  const searchParams = useSearchParams();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; isHeadquarters?: boolean }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedRole, setSelectedRole] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  // Branch awareness: the navbar branch selector (useBranchStore) drives this
  // page — picking a branch in the header filters the directory immediately.
  const { selectedBranchId: storeBranchId } = useBranchStore();
  useEffect(() => {
    setSelectedBranch(storeBranchId && storeBranchId !== "all" ? storeBranchId : "");
  }, [storeBranchId]);
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  // Journey & salary type filters (server-side, appended to GET /employees)
  const [selectedEmploymentType, setSelectedEmploymentType] = useState("ALL");
  const [selectedJourneyPhase, setSelectedJourneyPhase] = useState("ALL");
  const [selectedStatutory, setSelectedStatutory] = useState("ALL");
  const [joinedFrom, setJoinedFrom] = useState("");
  const [joinedTo, setJoinedTo] = useState("");
  const [viewMode, setViewMode] = useState<"card" | "list">("card");
  // v3.40.5 — HR branch jurisdiction dialog
  const [hrAccessEmployee, setHrAccessEmployee] = useState<any>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);

  // Bulk actions (CEO req, Dec 2026): row multi-select + bulk bar
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  // v3.40.1 — bulk "assign a department" dialog
  const [isBulkDeptOpen, setIsBulkDeptOpen] = useState(false);
  // v3.39.0 — bulk deactivation in flight (POST /employees/bulk-deactivate)
  const [isBulkDeactivating, setIsBulkDeactivating] = useState(false);
  // v3.42.1 — bulk re-activation in flight (POST /employees/bulk-activate)
  const [isBulkActivating, setIsBulkActivating] = useState(false);
  // v3.22: company-wide Excel/CSV/PDF export in flight (shared by the export buttons)
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  // employeeId → assigned salary-structure summary (shared cache key with the
  // bulk-assign dialog, so it refreshes automatically after assignment)
  const { data: salaryAssignments } = useQuery({
    queryKey: ["salaryTemplateAssignments"],
    queryFn: () =>
      api.get("/payroll/templates/assignments").then((res) => res.data),
  });

  useEffect(() => {
    setSearchTerm(searchParams.get("search") || "");
  }, [searchParams]);

  const canCreate = useModulePermission("employees", "create");
  const canEdit = useModulePermission("employees", "edit");
  const canDelete = useModulePermission("employees", "delete");

  // Bulk-selection audit (v3.21.0): mirror the backend PermissionsGuard's
  // "manage" semantics — manage passes when ANY of create/edit/delete is
  // granted on the module. The bulk bar's buttons hit:
  //   GET /employees/export               → employee.manage
  //   POST /payroll/templates/bulk-assign → payroll.manage
  // so the checkboxes and each action are only shown when the caller can
  // actually pass the backend guard (e.g. a view-only designation or a
  // manager with payroll view no longer sees 403-bound controls).
  const canManageEmployees = canCreate || canEdit || canDelete;
  const canPayrollManage =
    useModulePermission("payroll", "create") ||
    useModulePermission("payroll", "edit") ||
    useModulePermission("payroll", "delete");
  const canBulkAct = canManageEmployees || canPayrollManage;

  // Fetch unique department list from company
  useEffect(() => {
    api.get("/organization/departments")
      .then((res) => setDepartments(res.data || []))
      .catch(() => {});
  }, []);

  // Fetch branch list for the Branch filter (branch is the root org unit)
  useEffect(() => {
    api.get("/organization/branches")
      .then((res) => setBranches(res.data || []))
      .catch(() => {});
  }, []);

  // Fetch employees with server-side query filters
  const fetchEmployees = useCallback(async () => {
    try {
      setLoading(true);
      const params: any = {};
      if (selectedStatus && selectedStatus !== "ALL") {
        params.status = selectedStatus;
      } else {
        params.status = "ALL";
      }
      if (searchTerm.trim()) {
        params.search = searchTerm.trim();
      }
      if (selectedBranch) {
        // Backend matches direct branch OR department branch
        params.branchId = selectedBranch;
      }
      if (selectedDepartment) {
        params.departmentId = selectedDepartment;
      }
      if (selectedRole) {
        params.role = selectedRole;
      }
      if (selectedEmploymentType && selectedEmploymentType !== "ALL") {
        params.employmentType = selectedEmploymentType;
      }
      if (selectedJourneyPhase && selectedJourneyPhase !== "ALL") {
        params.journeyPhase = selectedJourneyPhase;
      }
      if (selectedStatutory && selectedStatutory !== "ALL") {
        params.statutory = selectedStatutory;
      }
      if (joinedFrom) {
        params.joinedFrom = joinedFrom;
      }
      if (joinedTo) {
        params.joinedTo = joinedTo;
      }

      const data = await employeesApi.getAll(params);
      setEmployees(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Failed to fetch employees", error);
    } finally {
      setLoading(false);
    }
  }, [selectedStatus, searchTerm, selectedDepartment, selectedRole, selectedBranch, selectedEmploymentType, selectedJourneyPhase, selectedStatutory, joinedFrom, joinedTo]);

  useEffect(() => {
    const handler = setTimeout(() => {
      fetchEmployees();
    }, 250);
    return () => clearTimeout(handler);
  }, [fetchEmployees]);

  async function handleDeleteEmployee(employeeId: string) {
    const confirmDelete = window.confirm("Are you sure you want to deactivate and remove this employee?");
    if (!confirmDelete) return;

    try {
      await employeesApi.delete(employeeId);
      setEmployees(employees.filter(emp => emp.id !== employeeId));
    } catch (error: any) {
      console.error("Failed to delete employee", error);
      alert(error.response?.data?.message || "Failed to delete employee");
    }
  }

  async function handleResendInvite(employeeId: string, email: string | null) {
    try {
      setResendingId(employeeId);
      await employeesApi.resendInvite(employeeId);
      alert(`Invitation email resent successfully to ${email}`);
    } catch (error: any) {
      alert(error.response?.data?.message || "Failed to resend invitation.");
    } finally {
      setResendingId(null);
    }
  }

  const getProfilePhotoUrl = (photoPath?: string | null) => {
    // v3.32.1 — delegate to resolveAssetUrl: prefixes the API origin AND
    // re-anchors legacy localhost-absolute rows that used to 404.
    return resolveAssetUrl(photoPath);
  };

  const getInitials = (firstName?: string, lastName?: string) => {
    if (!firstName) return "E";
    return `${firstName.charAt(0)}${lastName?.charAt(0) || ""}`.toUpperCase();
  };

  const getBadgeStyle = (emp: Employee) => {
    if (emp.designation) {
      return {
        backgroundColor: `${emp.designation.color || '#F97316'}15`,
        color: emp.designation.color || '#F97316',
        borderColor: `${emp.designation.color || '#F97316'}30`
      };
    }
    const roleColors: Record<string, string> = {
      SUPER_ADMIN: "#EA580C",
      HR_HEAD: "#DB2777",
      OWNER: "#7C3AED",
      MANAGER: "#2563EB",
      EMPLOYEE: "#059669",
    };
    const color = roleColors[emp.role] || "#4B5563";
    return {
      backgroundColor: `${color}15`,
      color: color,
      borderColor: `${color}30`
    };
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case "ACTIVE":
        return (
          <StatusChip tone="success">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Active
          </StatusChip>
        );
      case "INVITED":
        return (
          <StatusChip tone="warning">
            <Clock className="h-2.5 w-2.5" />
            Invited
          </StatusChip>
        );
      case "ONBOARDING":
        return (
          <StatusChip tone="info">
            <Loader2 className="h-2.5 w-2.5 animate-spin" />
            Onboarding
          </StatusChip>
        );
      case "NOTICE_PERIOD":
        return <StatusChip tone="violet">Notice Period</StatusChip>;
      case "TERMINATED":
        return <StatusChip tone="danger">Terminated</StatusChip>;
      case "RESIGNED":
        return <StatusChip tone="neutral">Resigned</StatusChip>;
      default:
        return <StatusChip tone="success">Active</StatusChip>;
    }
  };

  // Branch display: direct branch, else the department's branch
  const getBranchName = (emp: Employee) =>
    emp.branch?.name ?? emp.department?.branch?.name ?? null;

  // Employment type display label (humanizes unexpected backend values too)
  const employmentTypeLabels: Record<string, string> = {
    FULL_TIME: "Full-time",
    PART_TIME: "Part-time",
    INTERN: "Intern",
    CONTRACT: "Contract",
  };
  const getEmploymentTypeLabel = (emp: Employee) => {
    const raw = emp.employmentType || "";
    if (!raw) return "";
    return (
      employmentTypeLabels[raw] ||
      raw.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
    );
  };

  // Journey phase badge: amber while on probation (with the probation end
  // date, YYYY-MM-DD), emerald outline once confirmed
  const getJourneyBadge = (emp: Employee) => {
    const journey = emp.journey;
    if (!journey) return null;
    if (journey.phase === "PROBATION") {
      // v3.24.0 — format the ISO end date ("2027-03-14") as "14 Mar 2027"
      // and clamp the chip: the raw ISO timestamp overflowed the card.
      const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const iso = journey.probationEndDate ?? "";
      const endLabel = /^\d{4}-\d{2}-\d{2}/.test(iso)
        ? `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`
        : iso;
      return (
        <Badge
          variant="outline"
          className="border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 text-[10px] px-1.5 py-0 font-medium max-w-full overflow-hidden text-ellipsis whitespace-nowrap"
          title={endLabel ? `Probation ends ${endLabel}` : "Probation"}
        >
          Probation{endLabel ? ` · ends ${endLabel}` : ""}
        </Badge>
      );
    }
    if (journey.phase === "CONFIRMED") {
      return (
        <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300 text-[10px] px-1.5 py-0 font-medium">
          Confirmed
        </Badge>
      );
    }
    return null;
  };

  // Tiny statutory enrollment chips (PF / ESI) shown next to the journey badge
  const getStatutoryChips = (emp: Employee) => {
    if (!emp.pfEnrolled && !emp.esiEnrolled) return null;
    return (
      <span className="inline-flex items-center gap-1">
        {emp.pfEnrolled && (
          <Badge variant="outline" className="text-[9px] px-1 py-0 text-slate-500">
            PF
          </Badge>
        )}
        {emp.esiEnrolled && (
          <Badge variant="outline" className="text-[9px] px-1 py-0 text-slate-500">
            ESI
          </Badge>
        )}
      </span>
    );
  };

  // Instant client-side matching fallback
  const filteredEmployees = employees.filter(emp => {
    const matchesSearch = 
      `${emp.firstName} ${emp.lastName}`.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (emp.email || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (emp.employeeCode && emp.employeeCode.toLowerCase().includes(searchTerm.toLowerCase()));
      
    const matchesRole = selectedRole ? emp.role === selectedRole : true;
    
    const matchesDept = selectedDepartment 
      ? emp.departmentId === selectedDepartment || emp.department?.name === selectedDepartment
      : true;

    const matchesBranch = selectedBranch
      ? emp.branchId === selectedBranch || emp.branch?.id === selectedBranch || emp.department?.branch?.id === selectedBranch
      : true;

    const matchesStatus =
      selectedStatus === "ALL"
        ? true
        : emp.employmentStatus === selectedStatus;
      
    return matchesSearch && matchesRole && matchesDept && matchesBranch && matchesStatus;
  });

  // --- Bulk selection helpers (CEO req, Dec 2026) ---
  const toggleEmployeeSelection = (employeeId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(employeeId)) next.delete(employeeId);
      else next.add(employeeId);
      return next;
    });
  };

  const allFilteredSelected =
    filteredEmployees.length > 0 &&
    filteredEmployees.every(emp => selectedIds.has(emp.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds(prev => {
      if (filteredEmployees.length > 0 && filteredEmployees.every(emp => prev.has(emp.id))) {
        // Deselect only the currently filtered rows, keep any others
        const next = new Set(prev);
        filteredEmployees.forEach(emp => next.delete(emp.id));
        return next;
      }
      const next = new Set(prev);
      filteredEmployees.forEach(emp => next.add(emp.id));
      return next;
    });
  };

  // --- Bulk deactivation (v3.39.0): POST /employees/bulk-deactivate ---
  // Disables the selected employees' logins (Employee + unified User),
  // keeping employment history, salary structures and payroll records — a
  // reversible alternative to the exit flow. The backend refuses self-
  // deactivation and Owner targets with a per-item reason; the summary is
  // surfaced after the call and the directory refreshes.
  async function handleBulkDeactivate() {
    const count = selectedIds.size;
    const confirmed = window.confirm(
      `Deactivate ${count} selected employee${count === 1 ? "" : "s"}?\n\n` +
        "Their login access is disabled immediately. Employment history, salary structures and payroll records are kept, and every decision is recorded in the audit log.",
    );
    if (!confirmed) return;
    setIsBulkDeactivating(true);
    try {
      const result = await employeesApi.bulkDeactivate([...selectedIds]);
      fetchEmployees();
      setSelectedIds(new Set());
      const skipped: Array<{ id: string; name: string; reason: string }> =
        result?.skipped ?? [];
      const skippedMsg = skipped.length
        ? `\n\nSkipped:\n${skipped
            .map((s) => `• ${s.name || s.id}: ${s.reason}`)
            .join("\n")}`
        : "";
      alert(
        `${result?.deactivatedCount ?? 0} employee${(result?.deactivatedCount ?? 0) === 1 ? "" : "s"} deactivated.${skippedMsg}`,
      );
    } catch (error: any) {
      console.error("Bulk deactivation failed:", error);
      alert(
        error?.response?.data?.message ||
          "Failed to deactivate the selected employees",
      );
    } finally {
      setIsBulkDeactivating(false);
    }
  }

  // --- Bulk re-activation (v3.42.1): POST /employees/bulk-activate ---
  // Restores login access for employees blocked with "your account is
  // deactivated by your HR admin" (mobile/app login) — mirrors the bulk
  // deactivation guardrails and shows the same per-item skip summary.
  async function handleBulkActivate() {
    const count = selectedIds.size;
    const confirmed = window.confirm(
      `Re-activate ${count} selected employee${count === 1 ? "" : "s"}?\n\n` +
        "Their login access is restored immediately (app + web). The action is recorded in the audit log.",
    );
    if (!confirmed) return;
    setIsBulkActivating(true);
    try {
      const result = await employeesApi.bulkActivate([...selectedIds]);
      fetchEmployees();
      setSelectedIds(new Set());
      const skipped: Array<{ id: string; name: string; reason: string }> =
        result?.skipped ?? [];
      const skippedMsg = skipped.length
        ? `\n\nSkipped:\n${skipped
            .map((s) => `• ${s.name || s.id}: ${s.reason}`)
            .join("\n")}`
        : "";
      alert(
        `${result?.activatedCount ?? 0} employee${(result?.activatedCount ?? 0) === 1 ? "" : "s"} re-activated.${skippedMsg}`,
      );
    } catch (error: any) {
      console.error("Bulk activation failed:", error);
      alert(
        error?.response?.data?.message ||
          "Failed to re-activate the selected employees",
      );
    } finally {
      setIsBulkActivating(false);
    }
  }

  // --- Export Selected (CSV): name / code / dept / DOJ / salary fields ---
  // Exports every selected employee (in directory order), even if a filter
  // change removed them from the current view after selection.
  const exportSelectedCsv = () => {
    const rows = employees.filter(emp => selectedIds.has(emp.id));
    if (rows.length === 0) return;
    const escapeCsv = (value: unknown) => {
      const str = value === null || value === undefined ? "" : String(value);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const header = [
      "Name",
      "Employee ID",
      "Email",
      "Department",
      "Designation",
      "Branch",
      "Status",
      "Date of Joining",
      "Salary Template",
      "Monthly Gross (INR)",
      "Monthly Basic (INR)",
    ];
    const lines = [header.map(escapeCsv).join(",")];
    rows.forEach(emp => {
      const assignment = (salaryAssignments as Record<string, any> | undefined)?.[emp.id];
      lines.push([
        `${emp.firstName} ${emp.lastName}`,
        emp.employeeCode || "",
        emp.email || "",
        emp.department?.name || "",
        emp.designation?.name || "",
        getBranchName(emp) || "",
        emp.employmentStatus || "",
        emp.joiningDate ? new Date(emp.joiningDate).toLocaleDateString("en-IN") : "",
        assignment
          ? assignment.matchedTemplateName || "Custom / Assigned values"
          : "",
        assignment?.gross ?? "",
        assignment?.basicSalary ?? "",
      ].map(escapeCsv).join(","));
    });
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `employees-selected-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const selectedEmployees = useMemo(
    () => employees.filter(emp => selectedIds.has(emp.id)),
    [employees, selectedIds]
  );

  // v3.42.1 — how many selected employees are currently deactivated (drives
  // the "Activate Selected" button visibility)
  const selectedInactiveCount = selectedEmployees.filter((emp) => emp.isActive === false).length;
  const selectedActiveCount = selectedEmployees.length - selectedInactiveCount;

  // v3.22: name of the branch currently active in the branch filter (null when
  // "All Branches") — passed to the bulk-import modal as the fallback branch
  // for rows whose Branch cell is empty, and used by the branch-wise export.
  const selectedBranchName = selectedBranch
    ? branches.find((b) => b.id === selectedBranch)?.name || null
    : null;

  // Active journey/statutory/type/DOJ filters → query params shared by the
  // employees fetch and every export call, so downloads match what is on screen.
  const getJourneyFilterParams = useCallback(() => {
    const params: Record<string, string> = {};
    if (selectedEmploymentType !== "ALL") params.employmentType = selectedEmploymentType;
    if (selectedJourneyPhase !== "ALL") params.journeyPhase = selectedJourneyPhase;
    if (selectedStatutory !== "ALL") params.statutory = selectedStatutory;
    if (joinedFrom) params.joinedFrom = joinedFrom;
    if (joinedTo) params.joinedTo = joinedTo;
    return params;
  }, [selectedEmploymentType, selectedJourneyPhase, selectedStatutory, joinedFrom, joinedTo]);

  // v3.22: company-wide employee export — GET /employees/export?branchId&format
  // (branchId "all" → All Employees sheet + one sheet per branch; a branch id
  // → that branch only; format "xlsx" → workbook, "csv" → single flat file,
  // "pdf" → PDF document). The active journey/statutory/type/DOJ filters are
  // appended so every export matches the directory. Blobs are downloaded with
  // the shared helper.
  const handleExport = async (branchId: string, format: "xlsx" | "csv" | "pdf") => {
    try {
      setIsExportingExcel(true);
      const res = await api.get("/employees/export", {
        params: { branchId: branchId || "all", format, ...getJourneyFilterParams() },
        responseType: "blob",
      });
      downloadEmployeeBlob(
        res,
        `employees-export-${new Date().toISOString().split("T")[0]}.${format}`
      );
    } catch (error: any) {
      console.error("Failed to export employees:", error);
      alert(error?.response?.data?.message || "Failed to export employees.");
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Salary-template badge label for an employee (from the assignments endpoint)
  const getSalaryTemplateLabel = (emp: Employee) => {
    const assignment = (salaryAssignments as Record<string, any> | undefined)?.[emp.id];
    if (!assignment) return null;
    return assignment.matchedTemplateName || "Custom / Assigned values";
  };


  // Calculate statistics across current pool
  const totalCount = employees.length;
  const activeCount = employees.filter(emp => emp.employmentStatus === 'ACTIVE' || !emp.employmentStatus).length;
  const invitedCount = employees.filter(emp => emp.employmentStatus === 'INVITED').length;
  const onboardingCount = employees.filter(emp => emp.employmentStatus === 'ONBOARDING').length;
  const terminatedCount = employees.filter(emp => emp.employmentStatus === 'TERMINATED' || emp.employmentStatus === 'RESIGNED').length;
  // New joiners this month (joining date, falling back to record creation date)
  const nowDate = new Date();
  const newThisMonth = employees.filter((emp) => {
    const d = emp.joiningDate
      ? new Date(emp.joiningDate)
      : emp.createdAt
      ? new Date(emp.createdAt)
      : null;
    return (
      !!d &&
      d.getMonth() === nowDate.getMonth() &&
      d.getFullYear() === nowDate.getFullYear()
    );
  }).length;

  // Active extra (journey/salary) filters → clearable chips above the list
  const statutoryLabels: Record<string, string> = {
    PF: "With PF",
    NO_PF: "Without PF",
    ESI: "With ESI",
    NO_ESI: "Without ESI",
  };
  const activeJourneyChips: Array<{ label: string; clear: () => void }> = [];
  if (selectedEmploymentType !== "ALL") {
    activeJourneyChips.push({
      label: `Type: ${employmentTypeLabels[selectedEmploymentType] || selectedEmploymentType}`,
      clear: () => setSelectedEmploymentType("ALL"),
    });
  }
  if (selectedJourneyPhase !== "ALL") {
    activeJourneyChips.push({
      label: selectedJourneyPhase === "PROBATION" ? "Journey: On probation" : "Journey: Confirmed",
      clear: () => setSelectedJourneyPhase("ALL"),
    });
  }
  if (selectedStatutory !== "ALL") {
    activeJourneyChips.push({
      label: `Statutory: ${statutoryLabels[selectedStatutory] || selectedStatutory}`,
      clear: () => setSelectedStatutory("ALL"),
    });
  }
  if (joinedFrom) {
    activeJourneyChips.push({ label: `Joined from ${joinedFrom}`, clear: () => setJoinedFrom("") });
  }
  if (joinedTo) {
    activeJourneyChips.push({ label: `Joined to ${joinedTo}`, clear: () => setJoinedTo("") });
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header section */}
      <PageHeader
        icon={Users}
        title="Employee Directory"
        description="Search, filter, invite, and manage team members across all organizational departments."
        actions={
          <>
            <Link href="/workspace/employees/org-chart" className={btn.outline}>
              <Network className="h-4 w-4 text-indigo-600" />
              <span className="hidden sm:inline">Org Chart</span>
            </Link>
            {canCreate && (
              <>
                <BulkImportEmployeesModal
                  onImportSuccess={fetchEmployees}
                  fallbackBranchName={selectedBranchName}
                />
                <AddEmployeeModal />
              </>
            )}
          </>
        }
      />

      {/* Dynamic Statistics Cards — click a tile to filter the directory */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => setSelectedStatus("ALL")}
          className="cursor-pointer text-left focus:outline-none"
        >
          <StatCard
            label="All Staff"
            value={totalCount}
            icon={Users}
            tone="indigo"
            className={`h-full w-full transition-all ${
              selectedStatus === "ALL" ? "border-indigo-300 ring-2 ring-indigo-500" : "hover:border-indigo-300"
            }`}
          />
        </button>
        <button
          type="button"
          onClick={() => setSelectedStatus("ACTIVE")}
          className="cursor-pointer text-left focus:outline-none"
        >
          <StatCard
            label="Active"
            value={activeCount}
            icon={UserCheck}
            tone="emerald"
            className={`h-full w-full transition-all ${
              selectedStatus === "ACTIVE" ? "border-emerald-300 ring-2 ring-emerald-500" : "hover:border-emerald-300"
            }`}
          />
        </button>
        <button
          type="button"
          onClick={() => setSelectedStatus("INVITED")}
          className="cursor-pointer text-left focus:outline-none"
        >
          <StatCard
            label="Invited"
            value={invitedCount}
            icon={Clock}
            tone="amber"
            className={`h-full w-full transition-all ${
              selectedStatus === "INVITED" ? "border-amber-300 ring-2 ring-amber-500" : "hover:border-amber-300"
            }`}
          />
        </button>
        <button
          type="button"
          onClick={() => setSelectedStatus("TERMINATED")}
          className="cursor-pointer text-left focus:outline-none"
        >
          <StatCard
            label="Terminated"
            value={terminatedCount}
            icon={Trash2}
            tone="rose"
            className={`h-full w-full transition-all ${
              selectedStatus === "TERMINATED" ? "border-rose-300 ring-2 ring-rose-500" : "hover:border-rose-300"
            }`}
          />
        </button>
        <StatCard
          label="New This Month"
          value={newThisMonth}
          icon={UserPlus}
          tone="violet"
          hint={
            onboardingCount > 0 ? `${onboardingCount} onboarding` : undefined
          }
        />
      </div>

      {/* Status Filter Tab Pills */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-muted/40 rounded-xl border border-border w-fit">
        {[
          { label: "All", value: "ALL", count: totalCount },
          { label: "Active", value: "ACTIVE", count: activeCount },
          { label: "Invited", value: "INVITED", count: invitedCount },
          { label: "Onboarding", value: "ONBOARDING", count: onboardingCount },
          { label: "Notice Period", value: "NOTICE_PERIOD" },
          { label: "Terminated", value: "TERMINATED", count: terminatedCount },
          { label: "Resigned", value: "RESIGNED" },
        ].map((tab) => {
          const active = selectedStatus === tab.value;
          return (
            <button
              key={tab.value}
              onClick={() => setSelectedStatus(tab.value)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                active
                  ? "bg-card text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  active ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                }`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filters & View Toggle Bar */}
      <div className="bg-card border border-border/80 rounded-[16px] p-3 sm:p-4 apple-shadow-card flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          {/* Search by Name/Email/ID */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/60" />
            <Input 
              placeholder="Search by name, email, or employee ID..." 
              className="pl-9 bg-fill border-0 h-10 rounded-[10px] text-[13px]"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          {/* Select Branch */}
          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className="h-10 px-3 py-1.5 rounded-[10px] border-0 bg-fill text-foreground text-[13px] focus:outline-none focus:ring-1 focus:ring-primary w-full sm:w-44 cursor-pointer"
          >
            <option value="">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.isHeadquarters ? " (HQ)" : ""}
              </option>
            ))}
          </select>

          {/* Select Department */}
          <select
            value={selectedDepartment}
            onChange={(e) => setSelectedDepartment(e.target.value)}
            className="h-10 px-3 py-1.5 rounded-[10px] border-0 bg-fill text-foreground text-[13px] focus:outline-none focus:ring-1 focus:ring-primary w-full sm:w-48 cursor-pointer"
          >
            <option value="">All Departments</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>

          {/* Select Role */}
          <select 
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="h-10 px-3 py-1.5 rounded-[10px] border-0 bg-fill text-foreground text-[13px] focus:outline-none focus:ring-1 focus:ring-primary w-full sm:w-40 capitalize cursor-pointer"
          >
            <option value="">All Roles</option>
            <option value="HR_HEAD">HR Head</option>
            <option value="OWNER">Owner</option>
            <option value="MANAGER">Manager</option>
            <option value="ACCOUNTANT">Accountant</option>
            <option value="EMPLOYEE">Employee</option>
          </select>
        </div>

        {/* Layout Switch Toggle */}
        <div className="flex items-center gap-2 self-end md:self-auto">
          <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider hidden sm:inline mr-1">View</span>
          <div className="flex items-center rounded-[10px] p-1 bg-fill gap-1">
            <Button
              variant={viewMode === "card" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 w-9 p-0 cursor-pointer"
              onClick={() => setViewMode("card")}
              title="Card View"
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
            <Button
              variant={viewMode === "list" ? "secondary" : "ghost"}
              size="sm"
              className="h-8 w-9 p-0 cursor-pointer"
              onClick={() => setViewMode("list")}
              title="List View"
            >
              <List className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Journey & salary type filter row (server-side filters, wraps on mobile) */}
      <div className="bg-card border border-border/80 rounded-[16px] p-3 sm:p-4 apple-shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mr-1">
            Journey &amp; Salary
          </span>
          <select
            value={selectedEmploymentType}
            onChange={(e) => setSelectedEmploymentType(e.target.value)}
            className="h-9 px-3 py-1.5 rounded-[10px] border-0 bg-fill text-foreground text-[13px] focus:outline-none focus:ring-1 focus:ring-primary w-full sm:w-36 cursor-pointer"
            aria-label="Filter by employment type"
          >
            <option value="ALL">All types</option>
            <option value="FULL_TIME">Full-time</option>
            <option value="PART_TIME">Part-time</option>
            <option value="INTERN">Intern</option>
            <option value="CONTRACT">Contract</option>
          </select>
          <select
            value={selectedJourneyPhase}
            onChange={(e) => setSelectedJourneyPhase(e.target.value)}
            className="h-9 px-3 py-1.5 rounded-[10px] border-0 bg-fill text-foreground text-[13px] focus:outline-none focus:ring-1 focus:ring-primary w-full sm:w-40 cursor-pointer"
            aria-label="Filter by journey phase"
          >
            <option value="ALL">All</option>
            <option value="PROBATION">On probation</option>
            <option value="CONFIRMED">Confirmed</option>
          </select>
          <select
            value={selectedStatutory}
            onChange={(e) => setSelectedStatutory(e.target.value)}
            className="h-9 px-3 py-1.5 rounded-[10px] border-0 bg-fill text-foreground text-[13px] focus:outline-none focus:ring-1 focus:ring-primary w-full sm:w-40 cursor-pointer"
            aria-label="Filter by statutory enrollment"
          >
            <option value="ALL">All</option>
            <option value="PF">With PF</option>
            <option value="NO_PF">Without PF</option>
            <option value="ESI">With ESI</option>
            <option value="NO_ESI">Without ESI</option>
          </select>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground shrink-0">Joined</span>
            <Input
              type="date"
              value={joinedFrom}
              onChange={(e) => setJoinedFrom(e.target.value)}
              className="h-9 bg-fill border-0 rounded-[10px] text-[13px] w-full sm:w-36"
              aria-label="Joined from"
              title="Joined from"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground shrink-0">To</span>
            <Input
              type="date"
              value={joinedTo}
              onChange={(e) => setJoinedTo(e.target.value)}
              className="h-9 bg-fill border-0 rounded-[10px] text-[13px] w-full sm:w-36"
              aria-label="Joined to"
              title="Joined to"
            />
          </div>
        </div>
      </div>

      {/* Active journey/salary filter chips + result count (hidden when none) */}
      {activeJourneyChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {filteredEmployees.length} employee{filteredEmployees.length === 1 ? "" : "s"} match
          </span>
          {activeJourneyChips.map((chip) => (
            <Badge
              key={chip.label}
              variant="outline"
              className="gap-1 bg-card text-[11px] font-medium text-foreground"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.clear}
                className="hover:text-destructive cursor-pointer"
                aria-label={`Clear ${chip.label} filter`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      {/* Bulk action bar (CEO req, Dec 2026) — appears when 1+ rows selected.
          Only for users who can actually call one of the bar's endpoints. */}
      {canBulkAct && selectedIds.size > 0 && (
        <div className="bg-card border border-primary/30 rounded-[16px] px-3 py-2.5 sm:px-4 apple-shadow-card flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-primary text-primary-foreground text-xs font-bold tabular-nums">
              {selectedIds.size}
            </span>
            <span className="text-sm font-medium text-foreground truncate">
              employee{selectedIds.size === 1 ? "" : "s"} selected
            </span>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer ml-1"
              title="Clear selection"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {canManageEmployees && selectedInactiveCount > 0 && (
              <button
                className={`${btn.outline} text-emerald-700 hover:bg-emerald-500/10`}
                onClick={handleBulkActivate}
                disabled={isBulkActivating}
                title="Restore login access for every selected deactivated employee (reversible; mobile + web login work again immediately)"
              >
                {isBulkActivating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserCheck className="h-4 w-4" />
                )}
                {isBulkActivating ? "Activating..." : `Activate Selected (${selectedInactiveCount})`}
              </button>
            )}
            {canManageEmployees && (
              <button
                className={`${btn.outline} text-destructive hover:bg-destructive/10`}
                onClick={handleBulkDeactivate}
                disabled={isBulkDeactivating}
                title="Disable login access for every selected employee (reversible; keeps history, salary structures and payroll records)"
              >
                {isBulkDeactivating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserX className="h-4 w-4" />
                )}
                {isBulkDeactivating ? "Deactivating..." : "Deactivate Selected"}
              </button>
            )}
            {canPayrollManage && (
              <button className={btn.primary} onClick={() => setIsBulkAssignOpen(true)}>
                <Briefcase className="h-4 w-4" />
                Assign Salary Template
              </button>
            )}
            {canManageEmployees && (
              <button className={btn.outline} onClick={() => setIsBulkDeptOpen(true)} title="Move every selected employee into one department">
                <Building className="h-4 w-4" />
                Assign Department
              </button>
            )}
            {canManageEmployees && (
              <button
                className={EXPORT_EXCEL_BTN}
                onClick={() => handleExport("all", "xlsx")}
                disabled={isExportingExcel}
                title="Export every employee matching the active filters (All Employees sheet + one sheet per branch) to Excel"
              >
                <FileSpreadsheet className="h-4 w-4" />
                {isExportingExcel ? "Exporting..." : "Export Excel (All Branches)"}
              </button>
            )}
            {canManageEmployees && (
              <button
                className={EXPORT_EXCEL_OUTLINE_BTN}
                onClick={() => handleExport(selectedBranch || "all", "xlsx")}
                disabled={isExportingExcel}
                title={
                  selectedBranch
                    ? `Export the "${selectedBranchName || "selected"}" branch to Excel`
                    : "Export branch-wise Excel (one sheet per branch)"
                }
              >
                <FileSpreadsheet className="h-4 w-4" />
                Export Branch-wise (Excel)
              </button>
            )}
            {canManageEmployees && (
              <button
                className={EXPORT_PDF_BTN}
                onClick={() => handleExport(selectedBranch || "all", "pdf")}
                disabled={isExportingExcel}
                title="Export the directory with the active journey / statutory / DOJ filters to PDF"
              >
                <FileText className="h-4 w-4" />
                Export PDF
              </button>
            )}
            <button
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={exportSelectedCsv}
              disabled={selectedEmployees.length === 0}
              title="Export the selected employees to CSV"
            >
              <Download className="h-4 w-4" />
              Export Selected (CSV)
            </button>
          </div>
        </div>
      )}

      {loading ? (
        viewMode === "card" ? (
          <CardGridSkeleton count={8} columns={4} />
        ) : (
          <TableSkeleton rowCount={8} columnCount={8} showSearch={false} />
        )
      ) : (
        <>
          {/* Card View */}
          {viewMode === "card" && (
            <div>
              {filteredEmployees.length === 0 ? (
                <div className="p-12 text-center text-muted-foreground border border-dashed border-border rounded-2xl">
                  No employees found matching the selected filters.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {filteredEmployees.map((emp) => {
                    const badgeStyle = getBadgeStyle(emp);
                    const designationName = emp.designation?.name || (emp.role || '').replace('_', ' ').toLowerCase();
                    const isInvited = emp.employmentStatus === "INVITED";

                    return (
                      <div 
                        key={emp.id} 
                        className="bg-card border border-border/70 rounded-[20px] apple-shadow-card relative p-5 flex flex-col items-center text-center transition-all hover:scale-[1.01] group"
                      >
                        {/* Status Badge at Top Left */}
                        <div className="absolute top-4 left-4 z-10 flex flex-col items-start gap-1">
                          {getStatusBadge(emp.employmentStatus)}
                          {emp.isActive === false && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-400/40 bg-slate-500/15 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              <UserX className="h-3 w-3" /> Login blocked
                            </span>
                          )}
                        </div>

                        {/* Settings Ellipsis Dropdown (Edit / Delete / Resend Invite) */}
                        <div className="absolute top-4 right-4 z-10">
                          <DropdownMenu>
                            <DropdownMenuTrigger className="h-8 w-8 hover:bg-muted flex items-center justify-center rounded-full cursor-pointer border-0 bg-transparent focus:outline-none">
                              <MoreHorizontal className="h-4 w-4 text-muted-foreground/80" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44 bg-card border border-border shadow-md rounded-xl p-1">
                              {isInvited && canCreate && (
                                <div className="w-full px-0.5 py-0.5" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    onClick={() => handleResendInvite(emp.id, emp.email)}
                                    disabled={resendingId === emp.id}
                                    className="w-full flex items-center px-2 py-1.5 text-xs text-amber-700 hover:bg-amber-50 rounded-md cursor-pointer font-medium transition-colors"
                                  >
                                    <Send className="h-3.5 w-3.5 mr-2 text-amber-600" /> Resend Invite
                                  </button>
                                </div>
                              )}
                              {canEdit && (
                                <div className="w-full px-0.5 py-0.5" onClick={(e) => e.stopPropagation()}>
                                  <Link
                                    href={`/workspace/employees/${emp.id}`}
                                    className="w-full flex items-center px-2 py-1.5 text-xs text-foreground hover:bg-muted rounded-md cursor-pointer font-medium transition-colors"
                                  >
                                    <Pencil className="h-3.5 w-3.5 mr-2 text-primary" /> Edit Details
                                  </Link>
                                </div>
                              )}
                              {/* v3.40.5 — HR branch jurisdiction (HR Heads only) */}
                              {canEdit && emp.role === "HR_HEAD" && (
                                <div className="w-full px-0.5 py-0.5" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    onClick={() => setHrAccessEmployee(emp)}
                                    className="w-full flex items-center px-2 py-1.5 text-xs text-foreground hover:bg-muted rounded-md cursor-pointer font-medium transition-colors"
                                  >
                                    <Building2 className="h-3.5 w-3.5 mr-2 text-sky-600" /> HR Branches
                                  </button>
                                </div>
                              )}
                              {canDelete && emp.isActive === false && (
                                  <div className="px-1 py-0.5 border-t border-border mt-0.5" onClick={(e) => e.stopPropagation()}>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="w-full justify-start text-emerald-700 hover:bg-emerald-500/10 text-left h-8 font-medium text-xs"
                                      onClick={() => {
                                        setSelectedIds(new Set([emp.id]));
                                        setTimeout(() => handleBulkActivate(), 0);
                                      }}
                                    >
                                      <UserCheck className="size-3.5 mr-2" /> Activate login
                                    </Button>
                                  </div>
                                )}
                                {canDelete && emp.isActive !== false && (
                                <div className="px-1 py-0.5 border-t border-border mt-0.5" onClick={(e) => e.stopPropagation()}>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive text-left h-8 font-medium text-xs"
                                    onClick={() => handleDeleteEmployee(emp.id)}
                                  >
                                    <Trash2 className="size-3.5 mr-2" /> Deactivate
                                  </Button>
                                </div>
                                )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        {/* Centered Profile Photo */}
                        <Avatar className="h-20 w-20 border-2 border-background shadow-sm mt-5">
                          <AvatarImage
                            src={getProfilePhotoUrl(emp.profilePhoto)}
                            alt={`${emp.firstName} ${emp.lastName}`}
                            className="object-cover"
                          />
                          <AvatarFallback className="bg-primary/10 text-primary font-bold text-lg">
                            {getInitials(emp.firstName, emp.lastName)}
                          </AvatarFallback>
                        </Avatar>

                        {/* Employee Name */}
                        <h3 className="font-bold text-base text-foreground mt-3 leading-snug">
                          {emp.firstName} {emp.lastName}
                        </h3>

                        {/* Designation/Role Badge */}
                        <span 
                          className="inline-block px-3 py-0.5 rounded-full text-[11px] font-semibold border capitalize mt-1.5 mb-3"
                          style={badgeStyle}
                        >
                          {designationName}
                        </span>

                        {/* Branch badge (direct branch, else department branch) */}
                        {getBranchName(emp) && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-muted/70 text-muted-foreground border border-border -mt-2 mb-3">
                            <MapPin className="h-3 w-3" />
                            {getBranchName(emp)}
                          </span>
                        )}

                        {/* Employee Details (ID, Email, Dept) */}
                        <div className="w-full space-y-2 text-left text-xs border-t border-border/80 pt-3 mt-auto">
                          {/* ID */}
                          <div className="flex items-center text-muted-foreground gap-2">
                            <IdCard className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                            <span className="font-semibold uppercase tracking-wider text-muted-foreground/50 w-10">ID</span>
                            <span className="font-mono text-[10px] text-foreground font-semibold bg-muted/60 px-1.5 py-0.5 rounded border border-border">
                              {emp.employeeCode || "Pending"}
                            </span>
                          </div>
                          
                          {/* Email (or admin-issued login when the employee has no email) */}
                          <div className="flex items-center text-muted-foreground gap-2">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                            <span className="font-semibold uppercase tracking-wider text-muted-foreground/50 w-10">Email</span>
                            {emp.email ? (
                              <span className="text-foreground font-medium truncate flex-1" title={emp.email}>
                                {emp.email}
                              </span>
                            ) : (
                              <span className="text-foreground font-medium truncate flex-1" title="No email — logs in with admin-issued credentials">
                                {emp.loginUsername || emp.employeeCode || "—"}
                                <span className="ml-1.5 text-[10px] italic text-muted-foreground/60 font-normal">No email</span>
                              </span>
                            )}
                          </div>

                          {/* Department */}
                          <div className="flex items-center text-muted-foreground gap-2">
                            <Building className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                            <span className="font-semibold uppercase tracking-wider text-muted-foreground/50 w-10">Dept</span>
                            <span className="text-foreground font-medium truncate flex-1">
                              {emp.department?.name || "Unassigned"}
                            </span>
                          </div>

                          {/* Employment type + journey phase + PF/ESI chips */}
                          {(getEmploymentTypeLabel(emp) || getJourneyBadge(emp)) && (
                            <div className="flex items-center text-muted-foreground gap-2">
                              <Briefcase className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                              <span className="font-semibold uppercase tracking-wider text-muted-foreground/50 w-10">Type</span>
                              <span className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                                <span className="text-foreground font-medium">
                                  {getEmploymentTypeLabel(emp) || "—"}
                                </span>
                                {getJourneyBadge(emp)}
                                {getStatutoryChips(emp)}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Action Buttons */}
                        <div className="flex items-center gap-3 mt-4 border-t border-border/50 w-full pt-3 justify-center">
                          {isInvited ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleResendInvite(emp.id, emp.email)}
                              disabled={resendingId === emp.id}
                              className="text-xs h-8 border-amber-300 text-amber-800 hover:bg-amber-50 gap-1.5"
                            >
                              <Send className="h-3.5 w-3.5 text-amber-600" />
                              {resendingId === emp.id ? "Sending..." : "Resend Invite"}
                            </Button>
                          ) : (
                            <>
                              {emp.email ? (
                                <a
                                  href={`mailto:${emp.email}`}
                                  className="flex items-center justify-center h-8 w-8 rounded-full bg-orange-100 hover:bg-orange-200 text-orange-600 transition-colors shadow-xs cursor-pointer"
                                  title={`Email ${emp.firstName}`}
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                </a>
                              ) : (
                                <span
                                  className="flex items-center justify-center h-8 w-8 rounded-full bg-muted text-muted-foreground/40 cursor-not-allowed"
                                  title="No email on file"
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                </span>
                              )}
                              <Link 
                                href={`/workspace/employees/${emp.id}`} 
                                className="flex items-center justify-center h-8 w-8 rounded-full bg-blue-100 hover:bg-blue-200 text-blue-600 transition-colors shadow-xs cursor-pointer"
                                title="View Profile Details"
                              >
                                <User className="h-3.5 w-3.5" />
                              </Link>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* List View */}
          {viewMode === "list" && (
            <DataTableShell>
              <thead>
                <tr>
                  <th className={`${th} w-10`}>
                    {canBulkAct && (
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-indigo-600 cursor-pointer"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        aria-label="Select all filtered employees"
                        title="Select all filtered employees"
                      />
                    )}
                  </th>
                  <th className={th}>Name</th>
                  <th className={th}>Employee ID</th>
                  <th className={th}>Status</th>
                  <th className={th}>Type / Phase</th>
                  <th className={th}>Email</th>
                  <th className={th}>Role</th>
                  <th className={th}>Branch</th>
                  <th className={th}>Department</th>
                  <th className={th}>Designation</th>
                  <th className={th}>Salary Template</th>
                  <th className={th}>Date of Joining</th>
                  <th className={`${th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.length === 0 ? (
                  <tr>
                    <td className={`${td} h-24 text-center text-slate-400`} colSpan={13}>
                      No employees found matching the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp) => {
                    const isInvited = emp.employmentStatus === "INVITED";
                    return (
                      <tr key={emp.id} className="transition-colors hover:bg-slate-50/70">
                        <td className={td}>
                          {canBulkAct && (
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-indigo-600 cursor-pointer"
                              checked={selectedIds.has(emp.id)}
                              onChange={() => toggleEmployeeSelection(emp.id)}
                              aria-label={`Select ${emp.firstName} ${emp.lastName}`}
                            />
                          )}
                        </td>
                        <td className={td}>
                          <Link
                            href={`/workspace/employees/${emp.id}`}
                            className="flex items-center gap-2 font-medium text-slate-900 transition-colors hover:text-indigo-600 hover:underline"
                          >
                            <Avatar className="h-6 w-6">
                              <AvatarImage src={getProfilePhotoUrl(emp.profilePhoto)} />
                              <AvatarFallback className="text-[10px] font-bold">
                                {getInitials(emp.firstName, emp.lastName)}
                              </AvatarFallback>
                            </Avatar>
                            <span>{emp.firstName} {emp.lastName}</span>
                          </Link>
                        </td>

                        <td className={`${td} whitespace-nowrap`}>
                          {emp.employeeCode ? (
                            <span className="inline-flex rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums tracking-wider text-slate-600">
                              {emp.employeeCode}
                            </span>
                          ) : (
                            <span className="text-xs italic text-slate-400">Pending</span>
                          )}
                        </td>

                        <td className={td}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {getStatusBadge(emp.employmentStatus)}
                            {emp.isActive === false && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-slate-400/40 bg-slate-500/15 px-1.5 py-0.5 text-[10px] font-bold text-slate-600" title="Login blocked — deactivated by an HR admin">
                                <UserX className="h-3 w-3" /> Login blocked
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Employee Type / Phase cell: employment type label +
                            journey badge + tiny PF/ESI enrollment chips */}
                        <td className={td}>
                          <div className="flex flex-col items-start gap-1">
                            {getEmploymentTypeLabel(emp) ? (
                              <span className="text-xs font-medium text-slate-700">
                                {getEmploymentTypeLabel(emp)}
                              </span>
                            ) : (
                              <span className="text-xs italic text-slate-400">—</span>
                            )}
                            {(getJourneyBadge(emp) || getStatutoryChips(emp)) && (
                              <span className="inline-flex flex-wrap items-center gap-1">
                                {getJourneyBadge(emp)}
                                {getStatutoryChips(emp)}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className={`${td} text-xs text-slate-500`}>
                          {emp.email ? (
                            emp.email
                          ) : (
                            <>
                              <span className="font-medium text-slate-700">{emp.loginUsername || emp.employeeCode || "—"}</span>
                              <span className="ml-1.5 italic text-slate-400">No email</span>
                            </>
                          )}
                        </td>

                        <td className={td}>
                          <span className="inline-flex items-center rounded-full border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-indigo-700" title={emp.role === "EMPLOYEE" && emp.designation?.name ? emp.designation.name : undefined}>
                            {/* v3.35.3 — designation first for standard
                                employees; role stays the fallback. */}
                            {emp.role === "EMPLOYEE" && emp.designation?.name
                              ? emp.designation.name
                              : (emp.role || '').replace('_', ' ').toLowerCase()}
                          </span>
                        </td>

                        <td className={td}>
                          {getBranchName(emp) ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                              <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                              {getBranchName(emp)}
                            </span>
                          ) : (
                            <span className="text-xs italic text-slate-400">—</span>
                          )}
                        </td>

                        <td className={`${td} text-xs text-slate-500`}>
                          {emp.department?.name || 'Unassigned'}
                        </td>

                        <td className={td}>
                          {emp.designation ? (
                            <span
                              className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                              style={{
                                backgroundColor: `${emp.designation.color || '#6366F1'}20`,
                                borderColor: `${emp.designation.color || '#6366F1'}40`,
                                color: emp.designation.color || '#6366F1',
                              }}
                            >
                              {emp.designation.name}
                            </span>
                          ) : (
                            <span className="text-xs italic text-slate-400">Unassigned</span>
                          )}
                        </td>

                        {/* Salary Template cell (CEO req, Dec 2026): shows
                            the template/structure already assigned */}
                        <td className={td}>
                          {(() => {
                            const assignment = (salaryAssignments as Record<string, any> | undefined)?.[emp.id];
                            const label = getSalaryTemplateLabel(emp);
                            if (!assignment || !label) {
                              return <span className="text-xs italic text-slate-400">—</span>;
                            }
                            return (
                              <span
                                className="inline-flex max-w-[180px] items-center truncate rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700"
                                title={`${label} · ${new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(assignment.gross)}/mo gross`}
                              >
                                {label}
                              </span>
                            );
                          })()}
                        </td>

                        <td className={`${td} whitespace-nowrap text-xs tabular-nums`}>
                          {emp.joiningDate ? (
                            <span className="text-slate-700">
                              {new Date(emp.joiningDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className={`${td} text-right`}>
                          <div className="inline-flex items-center gap-1">
                            {isInvited && canCreate && (
                              <button
                                className={btn.outline}
                                onClick={() => handleResendInvite(emp.id, emp.email)}
                                disabled={resendingId === emp.id}
                                title="Resend Invitation Email"
                              >
                                <Send className="h-3.5 w-3.5 text-amber-600" />
                                {resendingId === emp.id ? "Sending..." : "Resend"}
                              </button>
                            )}
                            {canEdit && (
                              <Link href={`/workspace/employees/${emp.id}`} className={btn.ghost}>
                                <Pencil className="h-3.5 w-3.5 text-indigo-600" /> Edit
                              </Link>
                            )}
                            {canDelete && emp.isActive === false && (
                              <button
                                className={`${btn.ghost} text-emerald-700 hover:bg-emerald-500/10`}
                                onClick={() => {
                                  setSelectedIds(new Set([emp.id]));
                                  setTimeout(() => handleBulkActivate(), 0);
                                }}
                                title="Re-activate login (un-blocks the app login)"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canDelete && emp.isActive !== false && (
                              <button
                                className={btn.danger}
                                onClick={() => handleDeleteEmployee(emp.id)}
                                title="Deactivate employee"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </DataTableShell>
          )}
        </>
      )}

      {/* Bulk Assign Salary Template dialog (CEO req, Dec 2026) — reuses the
          shared component; selection is passed as preselected employees and
          cleared once the assignment succeeds. */}
      <BulkAssignTemplateDialog
        open={isBulkAssignOpen}
        onOpenChange={setIsBulkAssignOpen}
        preselectedEmployeeIds={Array.from(selectedIds)}
        onAssigned={(result) => {
          if (result.assigned > 0) {
            setSelectedIds(new Set());
            fetchEmployees();
          }
        }}
      />

      {/* v3.40.1 — bulk "assign a department" dialog (multi-select moves) */}
      {/* v3.40.5 — HR branch jurisdiction */}
      <HrBranchAccessDialog
        open={!!hrAccessEmployee}
        onOpenChange={(o) => !o && setHrAccessEmployee(null)}
        hrEmployee={hrAccessEmployee}
      />
      <BulkAssignDepartmentDialog
        open={isBulkDeptOpen}
        onOpenChange={setIsBulkDeptOpen}
        preselectedEmployeeIds={Array.from(selectedIds)}
        onAssigned={(result) => {
          if (result.assigned > 0) {
            setSelectedIds(new Set());
            fetchEmployees();
          }
        }}
      />
    </div>
  );
}

// v3.14.0: plan gate — upgrade prompt when "employees" is not in the
// tenant's plan. Key mirrors src/lib/plan-modules.ts and the backend registry.
export default function EmployeeDirectoryPage() {
  return (
    <ModuleGate moduleKey="employees">
      <EmployeeDirectoryPageInner />
    </ModuleGate>
  );
}
