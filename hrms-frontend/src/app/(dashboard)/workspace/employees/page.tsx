"use client";

import ModuleGate from "@/components/ModuleGate";

import { useBranchStore } from "@/store/useBranchStore";
import { AddEmployeeModal } from "@/components/employees/AddEmployeeModal";
import { BulkImportEmployeesModal } from "@/components/employees/BulkImportEmployeesModal";
import { BulkAssignTemplateDialog } from "@/components/payroll/BulkAssignTemplateDialog";
import { useEffect, useState, useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import api, { employeesApi, API_BASE_URL } from "@/lib/api";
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
  Pencil,
  Send,
  Clock,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  Network,
  Briefcase,
  Download,
  X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const [viewMode, setViewMode] = useState<"card" | "list">("card");
  const [resendingId, setResendingId] = useState<string | null>(null);

  // Bulk actions (CEO req, Dec 2026): row multi-select + bulk bar
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);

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

      const data = await employeesApi.getAll(params);
      setEmployees(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Failed to fetch employees", error);
    } finally {
      setLoading(false);
    }
  }, [selectedStatus, searchTerm, selectedDepartment, selectedRole, selectedBranch]);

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

  const getProfilePhotoUrl = (photoPath?: string) => {
    if (!photoPath) return "";
    if (photoPath.startsWith("http://") || photoPath.startsWith("https://")) {
      return photoPath;
    }
    return `${API_BASE_URL}${photoPath}`;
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
                <BulkImportEmployeesModal onImportSuccess={fetchEmployees} />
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
            <option value="SUPER_ADMIN">Super Admin</option>
            <option value="HR_HEAD">HR Head</option>
            <option value="OWNER">Owner</option>
            <option value="MANAGER">Manager</option>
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

      {/* Bulk action bar (CEO req, Dec 2026) — appears when 1+ rows selected */}
      {selectedIds.size > 0 && (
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
            <button className={btn.primary} onClick={() => setIsBulkAssignOpen(true)}>
              <Briefcase className="h-4 w-4" />
              Assign Salary Template
            </button>
            <button
              className={btn.outline}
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
                        <div className="absolute top-4 left-4 z-10">
                          {getStatusBadge(emp.employmentStatus)}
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
                              {canDelete && (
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
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-indigo-600 cursor-pointer"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label="Select all filtered employees"
                      title="Select all filtered employees"
                    />
                  </th>
                  <th className={th}>Name</th>
                  <th className={th}>Employee ID</th>
                  <th className={th}>Status</th>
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
                    <td className={`${td} h-24 text-center text-slate-400`} colSpan={12}>
                      No employees found matching the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp) => {
                    const isInvited = emp.employmentStatus === "INVITED";
                    return (
                      <tr key={emp.id} className="transition-colors hover:bg-slate-50/70">
                        <td className={td}>
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-indigo-600 cursor-pointer"
                            checked={selectedIds.has(emp.id)}
                            onChange={() => toggleEmployeeSelection(emp.id)}
                            aria-label={`Select ${emp.firstName} ${emp.lastName}`}
                          />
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
                          {getStatusBadge(emp.employmentStatus)}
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
                          <span className="inline-flex items-center rounded-full border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-indigo-700">
                            {(emp.role || '').replace('_', ' ').toLowerCase()}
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
                            {canDelete && (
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
