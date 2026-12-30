"use client";

import ModuleGate from "@/components/ModuleGate";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import { payrollApi } from "@/lib/api/payroll";
import { attendanceApi } from "@/lib/api/attendance";
import { EXPORT_EXCEL_OUTLINE_BTN } from "@/lib/ui-styles";
import {
  Calculator,
  CheckCircle2,
  AlertCircle,
  Settings2,
  PlayCircle,
  ClipboardCheck,
  Banknote,
  ArrowRight,
  FileSpreadsheet,
  Download,
  Loader2,
  ShieldCheck,
  HeartPulse,
  Sheet as SheetIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { TableSkeleton } from "@/components/skeletons";
import { useCurrency } from "@/lib/currency";
import { useToast } from "@/components/ToastProvider";
import { PageHeader, SectionCard, StatusChip, btn, DataTableShell, th, td } from "@/components/ui/kit";

const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// Client-side status guards for the bulk bar: only Draft/Pending records can
// be approved, only Approved records can be marked paid. The backend enforces
// the same rules (skipped ids come back in the response).
const isApproveable = (status: string) => status === "DRAFT" || status === "PENDING";
const isPayable = (status: string) => status === "APPROVED";

function PayrollDashboardInner() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [activeTab, setActiveTab] = useState("run");

  // State for the Salary Structure Modal
  const [selectedEmpId, setSelectedEmpId] = useState("");
  const [structForm, setStructForm] = useState({ basicSalary: 0, hra: 0, otherAllowances: 0, pfContribution: 0, taxDeduction: 0 });
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Review & Approve state: row selection + bulk confirm + header downloads
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [bulkAction, setBulkAction] = useState<"APPROVED" | "PAID" | null>(null);
  const [downloading, setDownloading] = useState<
    "payroll" | "attendance" | "pf-challan" | "esic-challan" | null
  >(null);

  // 1. Fetch all employees (Assume your /employees endpoint returns their salaryStructure)
  const { data: employees, isLoading } = useQuery({
    queryKey: ["employeesPayrollData"],
    queryFn: async () => {
      // Central api instance attaches the JWT and gateway routing automatically.
      const res = await api.get(`/employees`);
      return res.data;
    }
  });

  // 1b. Payroll records for the loaded month — drives the stepper stage,
  // the Review & Approve tab and the bulk actions.
  const { data: payrolls, isLoading: loadingPayrolls } = useQuery({
    queryKey: ["companyPayroll", String(month), String(year)],
    queryFn: async () => {
      const res = await api.get(`/payroll/company`, {
        params: { month: String(month), year: String(year) },
      });
      return res.data;
    },
  });

  // Company-configured currency (defaults to INR)
  const { format: fmt } = useCurrency();

  // 2. Mutation: Process Payroll
  const processMutation = useMutation({
    mutationFn: async (empId: string) => {
      await api.post(`/payroll/generate`, { employeeId: empId, month, year });
    },
    onSuccess: () => {
      alert("Payroll processed successfully!");
      queryClient.invalidateQueries({ queryKey: ["employeesPayrollData"] });
      queryClient.invalidateQueries({ queryKey: ["companyPayroll", String(month), String(year)] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to process payroll.");
    }
  });

  // 3. Mutation: Update Salary Structure
  const structureMutation = useMutation({
    mutationFn: async () => {
      const token = localStorage.getItem("hrms_token");
      // Convert string inputs to numbers
      const payload = {
        employeeId: selectedEmpId,
        basicSalary: Number(structForm.basicSalary),
        hra: Number(structForm.hra),
        otherAllowances: Number(structForm.otherAllowances),
        pfContribution: Number(structForm.pfContribution),
        taxDeduction: Number(structForm.taxDeduction),
      };
      await api.post(`/payroll/salary-structure`, payload);
    },
    onSuccess: () => {
      setIsModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["employeesPayrollData"] });
    }
  });

  // Bulk status transition (DRAFT/PENDING → APPROVED, APPROVED → PAID) via
  // POST /payroll/bulk-status { ids, status } → { updated, skipped }
  const [payoutMeta, setPayoutMeta] = useState({
    paymentMode: "NEFT",
    paymentBankName: "",
    paymentBankAccount: "",
    paymentRef: "",
    paidDate: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()),
    paymentRemarks: "",
  });

  const bulkMutation = useMutation({
    mutationFn: async ({
      ids,
      status,
      paymentMeta,
    }: {
      ids: string[];
      status: "APPROVED" | "PAID";
      paymentMeta?: typeof payoutMeta;
    }) => payrollApi.bulkStatus(ids, status, paymentMeta),
    onSuccess: (result: { updated: number; skipped?: Array<{ id: string; reason: string }> }, vars) => {
      queryClient.invalidateQueries({ queryKey: ["companyPayroll"] });
      const verb = vars.status === "APPROVED" ? "approved" : "marked paid";
      // v3.37.0 FIX — skipped rows are { id, reason } objects; the old
      // string[] typing made id.slice throw, so the bulk bar never reset.
      const skipped = ((result as any)?.skipped || []).map((s: any) =>
        typeof s === "string" ? { id: s, reason: "" } : s,
      );
      if (skipped.length > 0) {
        const skippedNames = skipped.map(
          (s: { id: string; reason: string }) =>
            `${payrollNameById[s.id] || `#${String(s.id).slice(0, 8)}`}${s.reason ? ` — ${s.reason}` : ""}`
        );
        toast({
          title: `${result.updated} record${result.updated === 1 ? "" : "s"} ${verb}.`,
          description: `Skipped ${skipped.length} record${skipped.length === 1 ? "" : "s"} (wrong status): ${skippedNames.slice(0, 6).join(", ")}${skippedNames.length > 6 ? ` +${skippedNames.length - 6} more` : ""}`,
          variant: "warning",
        });
      } else {
        toast({
          title: `${result.updated} record${result.updated === 1 ? "" : "s"} ${verb} successfully.`,
        });
      }
      setBulkAction(null);
      setSelectedIds(new Set());
    },
    onError: (err: any) => {
      toast(err.response?.data?.message || "Bulk status update failed.", "error");
      setBulkAction(null);
    },
  });

  const openStructureModal = (emp: any) => {
    setSelectedEmpId(emp.id);
    setStructForm({
      basicSalary: emp.salaryStructure?.basicSalary || 0,
      hra: emp.salaryStructure?.hra || 0,
      otherAllowances: emp.salaryStructure?.otherAllowances || 0,
      pfContribution: emp.salaryStructure?.pfContribution || 0,
      taxDeduction: emp.salaryStructure?.taxDeduction || 0,
    });
    setIsModalOpen(true);
  };

  // ── Month payroll status summary (stepper + review tab) ────────────────────
  const records: any[] = Array.isArray(payrolls) ? payrolls : [];
  const pendingRecords = records.filter((r) => isApproveable(r.status));
  const approvedRecords = records.filter((r) => isPayable(r.status));
  const heldRecords = records.filter((r) => r.status === "HELD");
  const unstructuredCount = (employees || []).filter((e: any) => !e.salaryStructure).length;

  // Current stage of the monthly cycle for the loaded month:
  // 1 templates → 2 generate → 3 review/approve → 4 mark paid → 5 outputs
  const currentStage: number | null =
    isLoading || loadingPayrolls
      ? null
      : records.length === 0
        ? unstructuredCount > 0
          ? 1
          : 2
        : pendingRecords.length > 0
          ? 3
          : approvedRecords.length > 0
            ? 4
            : 5;

  const payrollNameById = useMemo(() => {
    const map: Record<string, string> = {};
    records.forEach((r) => {
      const emp = r.employee || {};
      map[r.id] = `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || r.employee?.employeeCode || "";
    });
    return map;
  }, [payrolls]);

  const steps = [
    {
      n: 1,
      title: "Assign salary templates",
      where: "Settings → Payroll → Salary Templates → Assign to Employees",
      done: (employees || []).length > 0 && unstructuredCount === 0,
      href: "/workspace/settings/payroll",
    },
    {
      n: 2,
      title: "Generate month payroll",
      where: "Run Payroll tab below → Process Pay for each employee",
      done: records.length > 0,
      tab: "run",
    },
    {
      n: 3,
      title: "Review & Approve",
      where: "Review & Approve tab → tick rows → Approve selected",
      done: records.length > 0 && pendingRecords.length === 0,
      tab: "review",
    },
    {
      n: 4,
      title: "Mark paid",
      where: "Review & Approve tab → Mark paid selected after the bank transfer",
      done: records.length > 0 && approvedRecords.length === 0,
      tab: "review",
    },
    {
      n: 5,
      title: "Payslips, ECR & bank advice",
      where: "Payroll Management → payslips & ECR · Statutory → EPFO / ESIC files",
      done: false,
      href: "/workspace/payroll/admin",
    },
  ];

  // ── Review & Approve: filter + selection helpers ───────────────────────────
  const filteredRecords =
    statusFilter === "ALL"
      ? records
      : statusFilter === "PENDING"
        ? records.filter((r) => isApproveable(r.status))
        : records.filter((r) => r.status === statusFilter);

  const selectableIds = filteredRecords.map((r) => r.id as string);
  const allFilteredSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));
  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        selectableIds.forEach((id) => next.delete(id));
      } else {
        selectableIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const selectedRecords = records.filter((r) => selectedIds.has(r.id));
  const approveableSelected = selectedRecords.filter((r) => isApproveable(r.status));
  const payableSelected = selectedRecords.filter((r) => isPayable(r.status));
  const eligibleForBulk =
    bulkAction === "APPROVED" ? approveableSelected.length : payableSelected.length;

  const statusChip = (status: string) => {
    switch (status) {
      case "PAID":
        return <StatusChip tone="success"><CheckCircle2 className="h-3 w-3" /> Paid</StatusChip>;
      case "APPROVED":
        return <StatusChip tone="info">Approved</StatusChip>;
      case "HELD":
        return <StatusChip tone="danger">On Hold</StatusChip>;
      case "PENDING":
        return <StatusChip tone="warning">Pending</StatusChip>;
      case "DRAFT":
        return <StatusChip tone="warning">Draft</StatusChip>;
      default:
        return <StatusChip tone="neutral">{status}</StatusChip>;
    }
  };

  // ── Header XLSX downloads (blob flow mirrors the Register (Excel) export) ──
  const downloadWorkbook = async (kind: "payroll" | "attendance") => {
    setDownloading(kind);
    try {
      const res =
        kind === "payroll"
          ? await payrollApi.getDetailedReportXlsx(month, year)
          : await attendanceApi.getReportXlsx(month, year);
      const url = window.URL.createObjectURL(
        new Blob([res.data], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        kind === "payroll"
          ? `Payroll-Detailed-${MONTH_LABELS[month - 1]}-${year}.xlsx`
          : `Attendance-${MONTH_LABELS[month - 1]}-${year}.xlsx`
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      let msg =
        kind === "payroll"
          ? "No payroll records found for this period. Please process payroll first."
          : "No attendance records found for this period.";
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed.message) msg = parsed.message;
        } catch {}
      } else if (err.response?.data?.message) {
        msg = err.response.data.message;
      }
      toast(msg, "error");
    } finally {
      setDownloading(null);
    }
  };

  // ── v3.18.0: Employer statutory challan workbooks (PF / ESIC) ───────────────
  // GET /payroll/pf-challan-xlsx & /payroll/esic-challan-xlsx → blob download,
  // same flow as the Detailed Payroll button above.
  const downloadChallan = async (kind: "pf" | "esi") => {
    const key = kind === "pf" ? "pf-challan" : "esic-challan";
    setDownloading(key);
    try {
      const res =
        kind === "pf"
          ? await payrollApi.getPfChallanXlsx(month, year)
          : await payrollApi.getEsicChallanXlsx(month, year);
      const url = window.URL.createObjectURL(
        new Blob([res.data], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        kind === "pf"
          ? `PF-Challan-${MONTH_LABELS[month - 1]}-${year}.xlsx`
          : `ESIC-Challan-${MONTH_LABELS[month - 1]}-${year}.xlsx`
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      let msg =
        kind === "pf"
          ? "Could not generate the PF challan workbook for this period."
          : "Could not generate the ESIC challan workbook for this period.";
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed.message) msg = parsed.message;
        } catch {}
      } else if (err.response?.data?.message) {
        msg = err.response.data.message;
      }
      toast(msg, "error");
    } finally {
      setDownloading(null);
    }
  };

  // Renders amounts from the payroll record; old rows may not carry the new
  // employer fields — show an em-dash instead of ₹0 so missing ≠ zero.
  const moneyOrDash = (v: any) =>
    v === null || v === undefined ? "—" : fmt(Number(v));

  // Employer contribution totals across the loaded month's payroll rows
  // (0-safe: absent/null fields count as 0).
  const employerPfTotal = records.reduce(
    (sum, r) => sum + (Number(r.employerPf) || 0),
    0
  );
  const employerEsiTotal = records.reduce(
    (sum, r) => sum + (Number(r.employerEsi) || 0),
    0
  );

  if (isLoading) {
    return (
      <div className="p-4 md:p-8 max-w-6xl mx-auto">
        <TableSkeleton rowCount={6} columnCount={6} title="Payroll Console" subtitle="Run, review and pay the monthly payroll cycle." />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* ── PAGE HEADER ─────────────────────────────────────────────────────── */}
      <PageHeader
        icon={Calculator}
        title="Payroll Console"
        description="Run the monthly payroll, review & approve payouts, mark them paid and download the detailed payroll / attendance workbooks — the whole cycle in one place."
        actions={
          <>
            <button
              type="button"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={() => downloadWorkbook("payroll")}
              disabled={downloading !== null}
            >
              {downloading === "payroll" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" />
              )}
              Detailed Payroll (Excel)
            </button>
            <button
              type="button"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={() => downloadWorkbook("attendance")}
              disabled={downloading !== null}
            >
              {downloading === "attendance" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" />
              )}
              Attendance (Excel)
            </button>
            {/* employer statutory challans (same Excel group) */}
            <button
              type="button"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={() => downloadChallan("pf")}
              disabled={downloading !== null}
              title="Employer PF challan workbook — remittance summary + ECR rows"
            >
              {downloading === "pf-challan" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              PF Challan (Excel)
            </button>
            <button
              type="button"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={() => downloadChallan("esi")}
              disabled={downloading !== null}
              title="Employer ESIC challan workbook — contribution summary"
            >
              {downloading === "esic-challan" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <HeartPulse className="h-4 w-4" />
              )}
              ESIC Challan (Excel)
            </button>
          </>
        }
      />

      {/* ── HOW PAYROLL RUNS — 5-step stepper strip ─────────────────────────── */}
      <SectionCard
        title="How payroll runs"
        subtitle="The monthly cycle — the glowing step is where your data is right now."
        icon={PlayCircle}
      >
        <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1">
          {steps.map((step, idx) => {
            const isActive = currentStage === step.n;
            const body = (
              <>
                <span className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      isActive
                        ? "bg-indigo-600 text-white shadow-[0_0_0_4px_rgba(99,102,241,0.18)]"
                        : step.done
                          ? "bg-emerald-500 text-white"
                          : "border border-slate-300 bg-white text-slate-500"
                    }`}
                  >
                    {step.done && !isActive ? <CheckCircle2 className="h-3.5 w-3.5" /> : step.n}
                  </span>
                  <span className={`text-xs font-bold ${isActive ? "text-indigo-900" : "text-slate-700"}`}>
                    {step.title}
                  </span>
                </span>
                <span className="mt-1 block text-[11px] leading-snug text-slate-500">{step.where}</span>
              </>
            );
            const cls = `min-w-[170px] flex-1 rounded-lg border p-2.5 text-left transition-colors ${
              isActive
                ? "border-indigo-300 bg-indigo-50/80 ring-2 ring-indigo-200"
                : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
            }`;
            return (
              <div key={step.n} className="flex w-[186px] flex-none items-center gap-1.5 lg:w-auto lg:flex-1">
                {step.href ? (
                  <Link href={step.href} className={`${cls} w-full`}>{body}</Link>
                ) : (
                  <button type="button" onClick={() => step.tab && setActiveTab(step.tab)} className={`${cls} w-full cursor-pointer`}>
                    {body}
                  </button>
                )}
                {idx < steps.length - 1 && (
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* ── PERIOD — drives payroll generation, review and the downloads ────── */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="flex items-end gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Month</label>
            <select
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{MONTH_LABELS[i]}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Year</label>
            <Input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-9 w-24" />
          </div>
        </div>
        <p className="max-w-sm text-[11px] text-slate-400">
          Period drives payroll generation, the Review &amp; Approve table and the Excel downloads above.
        </p>
      </div>

      {/* v3.40.3 — entry point to the Excel-like all-employee salary sheet */}
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={() => router.push("/workspace/payroll/salary-sheet")}
        >
          <SheetIcon className="w-4 h-4 mr-1.5" /> Salary Sheet (Excel view)
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full max-w-xl grid grid-cols-3 bg-muted/60 border border-border">
          <TabsTrigger value="run"><PlayCircle className="w-4 h-4 mr-2" /> Run Payroll</TabsTrigger>
          <TabsTrigger value="review"><ClipboardCheck className="w-4 h-4 mr-2" /> Review &amp; Approve</TabsTrigger>
          <TabsTrigger value="structures"><Settings2 className="w-4 h-4 mr-2" /> Salary Structures</TabsTrigger>
        </TabsList>

        {/* TAB 1: RUN PAYROLL */}
        <TabsContent value="run" className="mt-6 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Employee Roster</CardTitle>
              <CardDescription>Click process to calculate attendance, deductions, and generate payslips for {month}/{year}.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {/* v3.37.0 FIX — only ACTIVE employees can be paid: INVITED
                    staff have no credentials/structure and the backend
                    rejects them with a cryptic error. */}
                {employees?.filter((emp: any) => (emp.employmentStatus || "ACTIVE") === "ACTIVE").map((emp: any) => (
                  <div key={emp.id} className="flex items-center justify-between p-4 border rounded-lg hover:bg-slate-50 transition-colors">
                    <div>
                      <p className="font-semibold text-slate-900">{emp.firstName} {emp.lastName}</p>
                      <p className="text-sm text-slate-500">{emp.email}</p>
                    </div>
                    <div>
                      {!emp.salaryStructure ? (
                        <div className="flex items-center text-amber-600 text-sm font-medium">
                          <AlertCircle className="w-4 h-4 mr-1" /> Needs Setup
                        </div>
                      ) : (
                        <Button
                          onClick={() => processMutation.mutate(emp.id)}
                          disabled={processMutation.isPending}
                          className="bg-slate-900 hover:bg-slate-800 text-white"
                        >
                          <PlayCircle className="w-4 h-4 mr-2" /> Process Pay
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: REVIEW & APPROVE — bulk actions on the month's payroll records */}
        <TabsContent value="review" className="mt-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip tone="warning">{pendingRecords.length} pending approval</StatusChip>
              <StatusChip tone="info">{approvedRecords.length} approved</StatusChip>
              <StatusChip tone="success">{records.filter((r) => r.status === "PAID").length} paid</StatusChip>
              {heldRecords.length > 0 && (
                <StatusChip tone="danger">{heldRecords.length} on hold</StatusChip>
              )}
              {/* v3.18.0: employer contribution totals for the loaded month */}
              <StatusChip tone="violet" className="tabular-nums">
                Employer PF total {fmt(employerPfTotal)}
              </StatusChip>
              <StatusChip tone="info" className="tabular-nums">
                Employer ESI total {fmt(employerEsiTotal)}
              </StatusChip>
            </div>
            <select
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter payroll records by status"
            >
              <option value="ALL">All statuses</option>
              <option value="PENDING">Pending approval (Draft)</option>
              <option value="APPROVED">Approved</option>
              <option value="PAID">Paid</option>
              <option value="HELD">On hold</option>
            </select>
          </div>

          {/* BULK BAR — appears when at least one row is selected */}
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2">
              <StatusChip tone="info">{selectedIds.size} selected</StatusChip>
              <button
                className={btn.success}
                disabled={approveableSelected.length === 0 || bulkMutation.isPending}
                onClick={() => setBulkAction("APPROVED")}
                title={approveableSelected.length === 0 ? "Only Draft / Pending records can be approved" : undefined}
              >
                <CheckCircle2 className="h-4 w-4" /> Approve selected
              </button>
              <button
                className={btn.primary}
                disabled={payableSelected.length === 0 || bulkMutation.isPending}
                onClick={() => setBulkAction("PAID")}
                title={payableSelected.length === 0 ? "Only Approved records can be marked paid" : undefined}
              >
                <Banknote className="h-4 w-4" /> Mark paid selected
              </button>
              <button className={btn.ghost} onClick={() => setSelectedIds(new Set())}>Clear</button>
              <span className="text-[11px] text-slate-500">
                Only Draft / Pending rows can be approved; only Approved rows can be marked paid — the rest are skipped.
              </span>
            </div>
          )}

          {loadingPayrolls ? (
            <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-10 text-sm text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading payroll records…
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white py-12 text-center">
              <ClipboardCheck className="mx-auto mb-2 h-10 w-10 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">No payroll records {statusFilter === "ALL" ? "" : "match this filter "}for {MONTH_LABELS[month - 1]} {year}</p>
              <p className="mt-1 text-xs text-slate-400">Run the payroll above (Run Payroll tab) to generate salaries for this period.</p>
            </div>
          ) : (
            <DataTableShell>
              <thead>
                <tr>
                  <th className={`${th} w-10`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-indigo-600"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label="Select all filtered payroll records"
                    />
                  </th>
                  <th className={th}>Employee</th>
                  <th className={th}>Working Days</th>
                  <th className={`${th} text-right`}>Gross</th>
                  <th className={`${th} text-right`}>Employer PF</th>
                  <th className={`${th} text-right`}>Employer ESI</th>
                  <th className={`${th} text-right`}>Deductions</th>
                  <th className={`${th} text-right`}>Net Salary</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map((record: any) => (
                  <tr key={record.id} className="hover:bg-slate-50/70">
                    <td className={td}>
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-indigo-600"
                        checked={selectedIds.has(record.id)}
                        onChange={() =>
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(record.id)) next.delete(record.id);
                            else next.add(record.id);
                            return next;
                          })
                        }
                        aria-label={`Select payroll record for ${record.employee?.firstName || ""} ${record.employee?.lastName || ""}`}
                      />
                    </td>
                    <td className={td}>
                      <div className="font-semibold text-slate-900">
                        {record.employee?.firstName} {record.employee?.lastName}
                      </div>
                      <div className="text-[11px] text-slate-500">{record.employee?.employeeCode}</div>
                    </td>
                    <td className={td}>
                      <div className="tabular-nums">{record.presentDays} / {record.totalWorkingDays} days</div>
                      {record.unpaidLeaves > 0 && (
                        <div className="text-[11px] font-medium text-rose-500">{record.unpaidLeaves} LOP days</div>
                      )}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{fmt(Number(record.basicPay || 0) + Number(record.allowances || 0))}</td>
                    <td className={`${td} whitespace-nowrap text-right tabular-nums text-indigo-700`}>{moneyOrDash(record.employerPf)}</td>
                    <td className={`${td} whitespace-nowrap text-right tabular-nums text-rose-600`}>{moneyOrDash(record.employerEsi)}</td>
                    <td className={`${td} text-right tabular-nums text-rose-600`}>- {fmt(Number(record.deductions || 0))}</td>
                    <td className={`${td} text-right font-bold tabular-nums text-slate-900`}>{fmt(Number(record.netSalary || 0))}</td>
                    <td className={td}>{statusChip(record.status)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTableShell>
          )}
        </TabsContent>

        {/* TAB 3: SALARY STRUCTURES */}
        <TabsContent value="structures" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>Financial Templates</CardTitle>
              <CardDescription>Set the base pay and static allowances/deductions for each employee.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {employees?.map((emp: any) => (
                  <div key={emp.id} className="flex flex-col md:flex-row items-center justify-between p-4 border rounded-lg bg-white shadow-sm">
                    <div className="flex-1 mb-2 md:mb-0">
                      <p className="font-semibold text-slate-900">{emp.firstName} {emp.lastName}</p>
                      <p className="text-sm text-slate-500">{emp.department?.name || 'No Department'}</p>
                    </div>

                    <div className="flex-1 flex space-x-8 text-sm">
                      <div>
                        <p className="text-slate-500">Basic Pay</p>
                        <p className="font-medium">{fmt(emp.salaryStructure?.basicSalary || 0)}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Total Deductions</p>
                        {/* v3.37.0 FIX — include professional tax, which the
                            old sum silently ignored. */}
                        <p className="font-medium text-rose-600">
                          {fmt((emp.salaryStructure?.pfContribution || 0) + (emp.salaryStructure?.taxDeduction || 0) + (emp.salaryStructure?.professionalTax || 0))}
                        </p>
                      </div>
                    </div>

                    <Button variant="outline" onClick={() => openStructureModal(emp)}>
                      <Settings2 className="w-4 h-4 mr-2" /> Edit Config
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* SETUP SALARY MODAL */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Configure Salary Structure</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Basic Salary</label>
                <Input type="number" value={structForm.basicSalary} onChange={(e) => setStructForm({...structForm, basicSalary: e.target.value as any})} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">HRA</label>
                <Input type="number" value={structForm.hra} onChange={(e) => setStructForm({...structForm, hra: e.target.value as any})} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Other Fixed Allowances</label>
              <Input type="number" value={structForm.otherAllowances} onChange={(e) => setStructForm({...structForm, otherAllowances: e.target.value as any})} />
            </div>
            <hr />
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-rose-600">PF Contribution</label>
                <Input type="number" value={structForm.pfContribution} onChange={(e) => setStructForm({...structForm, pfContribution: e.target.value as any})} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-rose-600">Standard Tax Deduction</label>
                <Input type="number" value={structForm.taxDeduction} onChange={(e) => setStructForm({...structForm, taxDeduction: e.target.value as any})} />
              </div>
            </div>
            <Button className="w-full mt-4 bg-emerald-600 hover:bg-emerald-700" onClick={() => structureMutation.mutate()} disabled={structureMutation.isPending}>
              {structureMutation.isPending ? "Saving..." : "Save Structure"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* BULK STATUS CONFIRM DIALOG */}
      <Dialog open={bulkAction !== null} onOpenChange={(open) => { if (!open) setBulkAction(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {bulkAction === "APPROVED" ? "Approve selected payroll records?" : "Mark selected records as paid?"}
            </DialogTitle>
            <DialogDescription>
              {bulkAction === "APPROVED"
                ? "Approved records unlock the Mark paid step. Only Draft / Pending records can be approved."
                : "Mark paid confirms the bank transfer is done. Only Approved records can be marked paid."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <p>
              <strong>{selectedIds.size}</strong> record{selectedIds.size === 1 ? "" : "s"} selected ·{" "}
              <strong>{eligibleForBulk}</strong> will be {bulkAction === "APPROVED" ? "approved" : "marked paid"}.
            </p>
            {selectedIds.size - eligibleForBulk > 0 && (
              <p className="text-xs text-amber-700">
                {selectedIds.size - eligibleForBulk} record{(selectedIds.size - eligibleForBulk) === 1 ? "" : "s"} with a
                different status will be skipped.
              </p>
            )}
          </div>
          {bulkAction === "PAID" && (
            <div className="space-y-2.5 text-xs pt-1">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="font-medium text-foreground">Payment Mode</span>
                  <select
                    className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                    value={payoutMeta.paymentMode}
                    onChange={(e) => setPayoutMeta((p) => ({ ...p, paymentMode: e.target.value }))}
                  >
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="IMPS">IMPS</option>
                    <option value="UPI">UPI</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="CASH">Cash</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-foreground">Paid Date (IST)</span>
                  <Input
                    type="date"
                    className="h-9 text-xs"
                    value={payoutMeta.paidDate}
                    onChange={(e) => setPayoutMeta((p) => ({ ...p, paidDate: e.target.value }))}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="font-medium text-foreground">Source Bank Name</span>
                  <Input
                    placeholder="e.g. HDFC Bank"
                    className="h-9 text-xs"
                    value={payoutMeta.paymentBankName}
                    onChange={(e) => setPayoutMeta((p) => ({ ...p, paymentBankName: e.target.value }))}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-foreground">Source A/C (last 4)</span>
                  <Input
                    placeholder="e.g. ••4821"
                    className="h-9 text-xs font-mono"
                    value={payoutMeta.paymentBankAccount}
                    onChange={(e) => setPayoutMeta((p) => ({ ...p, paymentBankAccount: e.target.value }))}
                  />
                </label>
              </div>
              <label className="space-y-1 block">
                <span className="font-medium text-foreground">UTR / Transaction / Cheque Ref</span>
                <Input
                  placeholder="Optional bank transfer reference"
                  className="h-9 text-xs font-mono"
                  value={payoutMeta.paymentRef}
                  onChange={(e) => setPayoutMeta((p) => ({ ...p, paymentRef: e.target.value }))}
                />
              </label>
              <label className="space-y-1 block">
                <span className="font-medium text-foreground">Remarks (Finance Ledger)</span>
                <Input
                  placeholder="e.g. Dec 2026 salary batch"
                  className="h-9 text-xs"
                  value={payoutMeta.paymentRemarks}
                  onChange={(e) => setPayoutMeta((p) => ({ ...p, paymentRemarks: e.target.value }))}
                />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkAction(null)}>Cancel</Button>
            <Button
              className={bulkAction === "APPROVED" ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-indigo-600 hover:bg-indigo-700 text-white"}
              onClick={() =>
                bulkMutation.mutate({
                  ids: (bulkAction === "APPROVED" ? approveableSelected : payableSelected).map((r) => r.id),
                  status: bulkAction!,
                  paymentMeta:
                    bulkAction === "PAID"
                      ? {
                          ...payoutMeta,
                          paidDate: payoutMeta.paidDate
                            ? new Date(`${payoutMeta.paidDate}T12:00:00+05:30`).toISOString()
                            : undefined,
                        }
                      : undefined,
                })
              }
              disabled={bulkMutation.isPending || eligibleForBulk === 0}
            >
              {bulkMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4 mr-2" />
              )}
              Confirm {bulkAction === "APPROVED" ? "Approve" : "Mark paid"} ({eligibleForBulk})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// v3.14.0: plan gate — upgrade prompt when "payroll_console" is not in the
// tenant's plan. Key mirrors src/lib/plan-modules.ts and the backend registry.
export default function PayrollDashboard() {
  return (
    <ModuleGate moduleKey="payroll_console">
      <PayrollDashboardInner />
    </ModuleGate>
  );
}
