"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  FileBarChart2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Users,
  CalendarCheck,
  CalendarDays,
  Banknote,
  PiggyBank,
  CalendarRange,
  CalendarClock,
  Receipt,
  AlarmClock,
  Mail,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { SectionCard } from "@/components/ui/kit";
import { HBars } from "@/components/ui/charts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ModuleGate from "@/components/ModuleGate";
import { useToast } from "@/components/ToastProvider";
import {
  reportsApi,
  ReportSummary,
  ReportTable,
  PeriodPreset,
  ReportDataset,
} from "@/lib/api/reports";
import api from "@/lib/api";
import { useViewMode } from "@/context/ViewModeContext";
import { useBranchStore } from "@/store/useBranchStore";
import { useCurrency } from "@/lib/currency";
import { generateTablePdf, downloadPdf } from "@/lib/pdf";
import { usePdfBranding } from "@/lib/use-pdf-branding";
import { organizationApi } from "@/lib/api";

const PRESETS: Array<{ key: PeriodPreset; label: string }> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last7", label: "Last 7 days" },
  { key: "last30", label: "Last 30 days" },
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "this_year", label: "This year" },
];

// Extended dataset keys — "late", "leave_balance" and "expenses" are served by
// the dedicated month/year/branch endpoints (late-report, leaves/report,
// expenses/report) rather than the generic period-based reports API.
type DatasetKey = ReportDataset | "late" | "leave_balance" | "expenses";
const MONTH_DATASETS: DatasetKey[] = ["late", "leave_balance", "expenses"];

const DATASETS: Array<{
  key: DatasetKey;
  label: string;
  icon: React.ElementType;
  description: string;
}> = [
  { key: "employees", label: "Employees", icon: Users, description: "New hires & exits in the period" },
  { key: "attendance", label: "Attendance", icon: CalendarCheck, description: "Per-employee presence, late marks & hours" },
  { key: "leave", label: "Leave", icon: CalendarDays, description: "Leave requests and approvals" },
  { key: "payroll", label: "Payroll", icon: Banknote, description: "Run register with gross, deductions & net pay" },
  { key: "loans", label: "Loans & advances", icon: PiggyBank, description: "Disbursements & repayment collections" },
  { key: "late", label: "Late Arrival", icon: CalendarClock, description: "Late check-ins, minutes lost & habitual late markers" },
  { key: "leave_balance", label: "Leave Balances", icon: CalendarRange, description: "Entitled vs availed vs balance per leave type" },
  { key: "expenses", label: "Expenses", icon: Receipt, description: "Expense claims, approvals & reimbursements" },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const EXPENSE_STATUS_OPTIONS = [
  "PENDING", "HR_APPROVED", "ACCOUNTS_APPROVED", "BRANCH_APPROVED", "APPROVED", "REIMBURSED", "REJECTED",
];

const money = (n: number | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const fmtCell = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    return new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }
  if (typeof v === "number") return v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return String(v);
};

const fmtDay = (v?: string | null): string =>
  v
    ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const COLUMN_LABELS: Record<string, string> = {
  code: "Employee ID",
  name: "Name",
  department: "Department",
  designation: "Designation",
  role: "Role",
  workerType: "Worker type",
  joiningDate: "Joined",
  employmentStatus: "Status",
  basicSalary: "Basic salary",
  exitDate: "Exit date",
  reason: "Reason",
  days: "Days",
  present: "Present",
  absent: "Absent",
  halfDay: "Half day",
  late: "Late",
  leave: "Leave",
  totalHours: "Hours",
  overtimeHours: "Overtime",
  attendanceRate: "Rate",
  type: "Type",
  startDate: "From",
  endDate: "To",
  status: "Status",
  month: "Period",
  basicPay: "Basic",
  allowances: "Allowances",
  arrearsPay: "Arrears",
  grossPay: "Gross",
  loanDeduction: "Loan EMI",
  tds: "TDS",
  totalDeductions: "Deductions",
  netSalary: "Net pay",
  principal: "Principal",
  interestRate: "Rate %",
  tenureMonths: "Tenure",
  emi: "EMI",
  disbursedDate: "Disbursed",
  outstanding: "Outstanding",
  amount: "Amount",
  principalPaid: "Principal paid",
  interestPaid: "Interest paid",
  method: "Method",
  repaymentDate: "Date",
  email: "Email",
  phone: "Phone",
};

// ---- Typed shapes for the month-based report endpoints (API contract) ----

interface LateReportRow {
  employeeId: string;
  employeeCode?: string;
  name: string;
  designation?: string;
  department?: string;
  branch?: string;
  lateCount: number;
  totalLateMinutes: number;
  habitualLate?: boolean;
  lastLateDate?: string | null;
  incidents: Array<{ date: string; checkInTime?: string; lateMinutes: number }>;
}

interface LateReportData {
  month: number;
  year: number;
  rows: LateReportRow[];
  summary: {
    employeesWithLates: number;
    totalLateIncidents: number;
    totalLateMinutes: number;
    habitualCount: number;
  };
}

interface LeaveReportRow {
  employeeId: string;
  employeeCode?: string;
  name: string;
  department?: string;
  branch?: string;
  byType: Array<{ leaveType: string; entitled: number; availed: number; pending: number; balance: number }>;
  totalAvailed: number;
  totalBalance: number;
}

interface LeaveReportData {
  month: number;
  year: number;
  rows: LeaveReportRow[];
  summary: { totalEmployees: number; totalAvailed: number; totalPending: number };
}

interface ExpenseReportRow {
  id: string;
  title: string;
  category: string;
  amount: number;
  expenseDate: string;
  status: string;
  employeeName?: string;
  employeeCode?: string;
  department?: string;
  branch?: string;
}

interface ExpenseReportData {
  month: number;
  year: number;
  rows: ExpenseReportRow[];
  summary: {
    totalClaimed: number;
    totalApprovedPlus: number;
    totalReimbursed: number;
    pendingCount: number;
    byCategory: Array<{ category: string; count: number; amount: number }>;
    byStatus: Array<{ status: string; count: number; amount: number }>;
  };
}

const prettyStatus = (s: string) => String(s || "").replace(/_/g, " ");

function SummaryChip({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-3 min-w-[150px]">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-bold text-foreground truncate">{value}</div>
    </div>
  );
}

function ReportsPageInner() {
  const { toast } = useToast();
  const { user } = useViewMode();
  const { selectedBranchId } = useBranchStore();
  const { format, currency: companyCurrency } = useCurrency();

  const [period, setPeriod] = useState<PeriodPreset>("last30");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [dataset, setDataset] = useState<DatasetKey>("employees");
  const [tables, setTables] = useState<ReportTable[]>([]);
  const [rangeLabel, setRangeLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);

  // Month/year/branch filters for the dedicated report endpoints
  const now = new Date();
  const [repMonth, setRepMonth] = useState(String(now.getMonth() + 1));
  const [repYear, setRepYear] = useState(String(now.getFullYear()));
  const [repBranchId, setRepBranchId] = useState<string>(selectedBranchId || "all");
  // Follow the navbar branch selector (date filter first, branch second)
  useEffect(() => {
    setRepBranchId(selectedBranchId || "all");
  }, [selectedBranchId]);
  const [expStatus, setExpStatus] = useState("all");
  const [expandedLateId, setExpandedLateId] = useState<string | null>(null);

  const isNewDataset = MONTH_DATASETS.includes(dataset);

  const orgName = user?.company?.name || user?.company?.companyName || undefined;
  // v3.9.8: PDF branding — logo header + powered-by footer on report exports
  const branding = usePdfBranding();

  const { data: branches } = useQuery({
    queryKey: ["branches"],
    queryFn: () => organizationApi.getBranches(),
    staleTime: 5 * 60 * 1000,
  });

  // Server-saved period presets (GET /reports/presets) — rendered as clickable
  // chips that prefill the report period selector; falls back to the built-in
  // preset list when the tenant has none saved.
  const { data: savedPresets } = useQuery({
    queryKey: ["reportPresets"],
    queryFn: () => reportsApi.presets(),
    staleTime: 5 * 60 * 1000,
  });
  const presetChips: Array<{ key: PeriodPreset; label: string }> =
    savedPresets && savedPresets.length > 0 ? savedPresets : PRESETS;

  const periodParams = useMemo(
    () => ({
      ...(period === "custom" ? { from: customFrom, to: customTo } : {}),
      ...(repBranchId !== "all" ? { branchId: repBranchId } : {}),
    }),
    [period, customFrom, customTo, repBranchId],
  );

  const load = useCallback(async () => {
    if (period === "custom" && (!customFrom || !customTo)) return;
    setLoading(true);
    try {
      const [s, d] = await Promise.all([
        reportsApi.summary(period, periodParams),
        reportsApi.data(dataset as ReportDataset, period, periodParams),
      ]);
      setSummary(s);
      setTables(d.tables ?? []);
      setRangeLabel(d.range?.label ?? "");
    } catch (e: any) {
      toast({
        title: "Report failed",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [dataset, period, periodParams, customFrom, customTo, toast]);

  useEffect(() => {
    if (!isNewDataset) {
      load();
    } else {
      setLoading(false);
      setTables([]);
      setSummary(null);
    }
  }, [load, isNewDataset]);

  // ----- Month-based report queries -----

  const repParams = useMemo(() => {
    const params: Record<string, string | number> = {
      month: parseInt(repMonth, 10),
      year: parseInt(repYear, 10),
    };
    if (repBranchId !== "all") params.branchId = repBranchId;
    return params;
  }, [repMonth, repYear, repBranchId]);

  const { data: lateReport, isLoading: lateLoading } = useQuery({
    queryKey: ["lateReport", repParams],
    queryFn: async () => {
      const res = await api.get("/attendance/late-report", { params: repParams });
      return res.data as LateReportData;
    },
    enabled: dataset === "late",
  });

  const { data: leaveReport, isLoading: leaveLoading } = useQuery({
    queryKey: ["leaveReport", repParams],
    queryFn: async () => {
      const res = await api.get("/leaves/report", { params: repParams });
      return res.data as LeaveReportData;
    },
    enabled: dataset === "leave_balance",
  });

  const expenseParams = useMemo(() => {
    const params: Record<string, string | number> = { ...repParams };
    if (expStatus !== "all") params.status = expStatus;
    return params;
  }, [repParams, expStatus]);

  const { data: expenseReport, isLoading: expenseLoading } = useQuery({
    queryKey: ["expenseReport", expenseParams],
    queryFn: async () => {
      const res = await api.get("/expenses/report", { params: expenseParams });
      return res.data as ExpenseReportData;
    },
    enabled: dataset === "expenses",
  });

  const monthLoading =
    (dataset === "late" && lateLoading) ||
    (dataset === "leave_balance" && leaveLoading) ||
    (dataset === "expenses" && expenseLoading);

  // ----- Exports -----

  const downloadBlobCsv = async (url: string, params: Record<string, string | number>, filename: string) => {
    const res = await api.get(url, { params, responseType: "blob" });
    const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
  };

  const doExport = async (format: "csv" | "excel" | "pdf") => {
    setExporting(format);
    try {
      if (dataset === "late") {
        const filename = `late-arrival-${repMonth}-${repYear}`;
        if (format === "csv") {
          await downloadBlobCsv("/attendance/late-report/csv", repParams, `${filename}.csv`);
        } else if (format === "pdf") {
          const rows = lateReport?.rows || [];
          const sumLateDays = rows.reduce((a, r) => a + Number(r.lateCount || 0), 0);
          const sumLateMins = rows.reduce((a, r) => a + Number(r.totalLateMinutes || 0), 0);
          const habitual = rows.filter((r) => r.habitualLate).length;
          const doc = generateTablePdf({
            title: "Late Arrival Report",
            orgName,
            logoDataUrl: branding.logoDataUrl,
            poweredBy: branding.poweredBy,
            subtitle: `${MONTHS[parseInt(repMonth, 10) - 1]} ${repYear}`,
            filename: `${filename}.pdf`,
            columns: [
              { header: "Employee", width: 2.2 },
              { header: "Dept", width: 1.6 },
              { header: "Branch", width: 1.6 },
              { header: "Late Days", width: 1.1, align: "right" },
              { header: "Late Minutes", width: 1.3, align: "right" },
              { header: "Habitual", width: 1, align: "center" },
            ],
            rows: rows.map((r) => [
              r.name || "—",
              r.department || "—",
              r.branch || "—",
              r.lateCount ?? 0,
              r.totalLateMinutes ?? 0,
              r.habitualLate ? "Yes" : "No",
            ]),
            footerRow: ["Totals", "", "", sumLateDays, sumLateMins, `${habitual} habitual`],
          });
          downloadPdf(doc, `${filename}.pdf`);
        }
        toast({ title: `${format.toUpperCase()} export downloaded` });
        return;
      }

      if (dataset === "leave_balance") {
        const filename = `leave-balances-${repMonth}-${repYear}`;
        if (format === "csv") {
          await downloadBlobCsv("/leaves/report/csv", repParams, `${filename}.csv`);
        } else if (format === "pdf") {
          const rows = leaveReport?.rows || [];
          const leaveTypes = Array.from(
            new Set(rows.flatMap((r) => (r.byType || []).map((t) => t.leaveType))),
          );
          const doc = generateTablePdf({
            title: "Leave Balances Report",
            orgName,
            logoDataUrl: branding.logoDataUrl,
            poweredBy: branding.poweredBy,
            subtitle: `${MONTHS[parseInt(repMonth, 10) - 1]} ${repYear} — Entitled/Availed/Balance per type`,
            filename: `${filename}.pdf`,
            columns: [
              { header: "Employee", width: 2 },
              { header: "Dept", width: 1.4 },
              { header: "Branch", width: 1.4 },
              ...leaveTypes.map((t) => ({ header: `${t} (E/A/B)`, width: 1.6, align: "right" as const })),
              { header: "Total Availed", width: 1.2, align: "right" },
              { header: "Total Balance", width: 1.2, align: "right" },
            ],
            rows: rows.map((r) => [
              r.name || "—",
              r.department || "—",
              r.branch || "—",
              ...leaveTypes.map((t) => {
                const bt = (r.byType || []).find((x) => x.leaveType === t);
                return bt ? `${bt.entitled}/${bt.availed}/${bt.balance}` : "—";
              }),
              r.totalAvailed ?? 0,
              r.totalBalance ?? 0,
            ]),
            footerRow: [
              "Totals",
              "",
              "",
              ...leaveTypes.map((t) =>
                rows.reduce((a, r) => a + Number((r.byType || []).find((x) => x.leaveType === t)?.availed || 0), 0),
              ),
              rows.reduce((a, r) => a + Number(r.totalAvailed || 0), 0),
              rows.reduce((a, r) => a + Number(r.totalBalance || 0), 0),
            ],
          });
          downloadPdf(doc, `${filename}.pdf`);
        }
        toast({ title: `${format.toUpperCase()} export downloaded` });
        return;
      }

      if (dataset === "expenses") {
        const filename = `expenses-${repMonth}-${repYear}`;
        if (format === "csv") {
          await downloadBlobCsv("/expenses/report/csv", expenseParams, `${filename}.csv`);
        } else if (format === "pdf") {
          const rows = expenseReport?.rows || [];
          const total = rows.reduce((a, r) => a + Number(r.amount || 0), 0);
          const doc = generateTablePdf({
            title: "Expenses Report",
            orgName,
            logoDataUrl: branding.logoDataUrl,
            poweredBy: branding.poweredBy,
            subtitle: `${MONTHS[parseInt(repMonth, 10) - 1]} ${repYear}${expStatus !== "all" ? ` — ${prettyStatus(expStatus)}` : ""}`,
            filename: `${filename}.pdf`,
            currency: companyCurrency,
            columns: [
              { header: "Employee", width: 2 },
              { header: "Category", width: 1.3 },
              { header: "Title", width: 2.4 },
              { header: "Amount", width: 1.3, align: "right" },
              { header: "Date", width: 1.3, align: "center" },
              { header: "Status", width: 1.4 },
            ],
            moneyCols: [3],
            rows: rows.map((r) => [
              r.employeeName || "—",
              r.category || "—",
              r.title || "—",
              Number(r.amount || 0),
              fmtDay(r.expenseDate),
              prettyStatus(r.status),
            ]),
            footerRow: ["Totals", "", "", total, "", ""],
          });
          downloadPdf(doc, `${filename}.pdf`);
        }
        toast({ title: `${format.toUpperCase()} export downloaded` });
        return;
      }

      // Legacy period-based datasets
      await reportsApi.downloadExport(dataset as ReportDataset, format, period, periodParams);
      toast({ title: `${format.toUpperCase()} export downloaded` });
    } catch (e: any) {
      toast({
        title: "Export failed",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setExporting(null);
    }
  };

  const columns = tables[0]?.rows?.length
    ? Object.keys(tables[0].rows[0]).filter((k) => k !== "id")
    : [];

  const summaryCards = summary
    ? [
        { label: "Headcount", value: String(summary.headcount), sub: `+${summary.newHires} / -${summary.exits} in period` },
        { label: "Attendance", value: summary.attendanceRate != null ? `${summary.attendanceRate}%` : "—", sub: `${summary.attendanceRecords} records` },
        { label: "Leave requests", value: String(summary.leaveRequests), sub: "submitted in period" },
        { label: "Payroll net", value: money(summary.payrollNet), sub: `${summary.payrollRuns} run(s)` },
        { label: "Loans disbursed", value: money(summary.loansPrincipal), sub: `${summary.loansCreated} new • ${money(summary.loansOutstanding)} outstanding` },
        { label: "Repayments", value: money(summary.loanRepaymentsAmount), sub: `${summary.loanRepayments} collection(s)` },
      ]
    : [];

  // Dynamic leave-type column set for the Leave Balances table
  const leaveTypes = useMemo(() => {
    const rows = leaveReport?.rows || [];
    return Array.from(new Set(rows.flatMap((r) => (r.byType || []).map((t) => t.leaveType))));
  }, [leaveReport]);

  const monthLabel = `${MONTHS[parseInt(repMonth, 10) - 1]} ${repYear}`;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground flex items-center gap-2">
            <FileBarChart2 className="h-6 w-6 text-primary" />
            Reports
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Any period, one selection — export on your company letterhead as CSV, Excel or PDF.
          </p>
        </div>
        {!isNewDataset && (
          <div className="flex flex-wrap items-center gap-2">
            {presetChips.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                  period === p.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              onClick={() => setPeriod("custom")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors inline-flex items-center gap-1 ${
                period === "custom"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
              }`}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              Custom
            </button>
          </div>
        )}
      </div>

      {/* Custom range */}
      {period === "custom" && !isNewDataset && (
        <Card>
          <CardContent className="p-4 flex flex-col sm:flex-row items-end gap-3">
            <div className="flex-1 w-full space-y-1.5">
              <label className="text-xs text-muted-foreground">From</label>
              <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            </div>
            <div className="flex-1 w-full space-y-1.5">
              <label className="text-xs text-muted-foreground">To</label>
              <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </div>
            <Button disabled={!customFrom || !customTo} onClick={load}>Apply range</Button>
          </CardContent>
        </Card>
      )}

      {/* Month / Year / Branch filters for the dedicated month-based reports */}
      {isNewDataset && (
        <Card>
          <CardContent className="p-4 flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Month</label>
              <Select value={repMonth} onValueChange={(val) => setRepMonth(val || "1")}>
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="Month" />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((m, i) => (
                    <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Year</label>
              <Select value={repYear} onValueChange={(val) => setRepYear(val || String(now.getFullYear()))}>
                <SelectTrigger className="w-[110px]">
                  <SelectValue placeholder="Year" />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 5 }, (_, i) => now.getFullYear() - 2 + i).map((y) => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Branch</label>
              <Select value={repBranchId} onValueChange={(val) => setRepBranchId(val || "all")}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Branch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Branches</SelectItem>
                  {(branches || []).map((b: any) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {dataset === "expenses" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Status</label>
                <Select value={expStatus} onValueChange={(val) => setExpStatus(val || "all")}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    {EXPENSE_STATUS_OPTIONS.map((s) => (
                      <SelectItem key={s} value={s}>{prettyStatus(s)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Branch filter for period-based reports (month reports have their own) */}
      {!isNewDataset && (
        <Card>
          <CardContent className="p-4 flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Branch (or All)</label>
              <Select value={repBranchId} onValueChange={(val) => setRepBranchId(val || "all")}>
                <SelectTrigger className="w-[220px]">
                  <SelectValue placeholder="Branch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Branches (overall)</SelectItem>
                  {(branches || []).map((b: any) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground pb-2">Period/date filter first, then branch — reports can be branch-specific or overall.</p>
          </CardContent>
        </Card>
      )}

      {/* Summary cards */}
      {summary && !isNewDataset && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {summaryCards.map((c) => (
            <Card key={c.label}>
              <CardContent className="p-3.5">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{c.label}</div>
                <div className="mt-1 text-lg font-bold text-foreground truncate">{c.value}</div>
                <div className="text-[10px] text-muted-foreground truncate">{c.sub}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dataset tabs */}
      <div className="flex flex-wrap gap-2">
        {DATASETS.map((d) => (
          <button
            key={d.key}
            onClick={() => setDataset(d.key)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition-colors ${
              dataset === d.key
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
            }`}
          >
            <d.icon className="h-4 w-4" />
            {d.label}
          </button>
        ))}
      </div>

      {/* Export bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <div className="text-sm">
          <span className="font-semibold text-foreground">
            {DATASETS.find((d) => d.key === dataset)?.label} report
          </span>
          <span className="text-muted-foreground"> — {isNewDataset ? monthLabel : rangeLabel}</span>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {DATASETS.find((d) => d.key === dataset)?.description} • PDFs carry your org name, branch, generation time and “Powered by GlobizHR” with page numbers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dataset === "attendance" && !isNewDataset && (
            <Button
              variant="outline"
              size="sm"
              disabled={exporting === "email"}
              onClick={async () => {
                setExporting("email");
                try {
                  const r = await reportsApi.emailNow(repBranchId !== "all" ? repBranchId : undefined);
                  toast({ title: `Attendance summary emailed`, description: `${(r.sentTo || []).length} recipient(s) · ${r.branch} · ${r.range}` });
                } catch (e: any) {
                  toast({ title: "Email failed", description: e?.response?.data?.message ?? e?.message ?? "Check Settings → Email SMTP + recipients", variant: "destructive" });
                } finally {
                  setExporting(null);
                }
              }}
            >
              {exporting === "email" ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Mail className="h-4 w-4 mr-1.5" />}
              Email now
            </Button>
          )}
          {isNewDataset ? (
            <>
              <Button variant="outline" size="sm" disabled={!!exporting} onClick={() => doExport("csv")}>
                {exporting === "csv" ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Download className="h-4 w-4 mr-1.5" />}
                CSV
              </Button>
              <Button size="sm" disabled={!!exporting} onClick={() => doExport("pdf")}>
                {exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <FileText className="h-4 w-4 mr-1.5" />}
                PDF
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" disabled={!!exporting} onClick={() => doExport("csv")}>
                {exporting === "csv" ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Download className="h-4 w-4 mr-1.5" />}
                CSV
              </Button>
              <Button variant="outline" size="sm" disabled={!!exporting} onClick={() => doExport("excel")}>
                {exporting === "excel" ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <FileSpreadsheet className="h-4 w-4 mr-1.5" />}
                Excel
              </Button>
              <Button size="sm" disabled={!!exporting} onClick={() => doExport("pdf")}>
                {exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <FileText className="h-4 w-4 mr-1.5" />}
                PDF
              </Button>
            </>
          )}
        </div>
      </div>

      {/* ==================== Attendance summary chips ==================== */}
      {dataset === "attendance" && !isNewDataset && tables.length > 0 && (() => {
        const rows: any[] = (tables[0]?.rows as any[]) ?? [];
        const employees = rows.length;
        const present = rows.reduce((a, r) => a + Number(r.present || 0), 0);
        const absent = rows.reduce((a, r) => a + Number(r.absent || 0), 0);
        const late = rows.reduce((a, r) => a + Number(r.late || 0), 0);
        const avgRate = employees
          ? Math.round(rows.reduce((a, r) => a + parseFloat(String(r.attendanceRate ?? "0")) || 0, 0) / employees)
          : 0;
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
            <SummaryChip label="Employees" value={employees} />
            <SummaryChip label="Present days" value={present} />
            <SummaryChip label="Absent days" value={absent} />
            <SummaryChip label="Late arrivals" value={late} />
            <SummaryChip label="Avg attendance" value={`${avgRate}%`} />
          </div>
        );
      })()}

      {/* ==================== NEW: Late Arrival report ==================== */}
      {dataset === "late" && (
        <>
          {lateReport && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <SummaryChip label="Employees with lates" value={lateReport.summary.employeesWithLates} />
              <SummaryChip label="Late incidents" value={lateReport.summary.totalLateIncidents} />
              <SummaryChip label="Total late minutes" value={lateReport.summary.totalLateMinutes} />
              <SummaryChip label="Habitual late" value={lateReport.summary.habitualCount} />
            </div>
          )}
          {lateReport && lateReport.rows.length > 0 && (
            <SectionCard title="Late minutes by employee" subtitle={`Top ${Math.min(8, lateReport.rows.length)} of ${lateReport.rows.length} — ${monthLabel}`}>
              <HBars
                data={[...lateReport.rows]
                  .sort((a, b) => Number(b.totalLateMinutes || 0) - Number(a.totalLateMinutes || 0))
                  .slice(0, 8)
                  .map((r) => ({ label: r.name || "—", value: Number(r.totalLateMinutes || 0) }))}
              />
            </SectionCard>
          )}
          <Card>
            <CardContent className="p-0">
              {monthLoading ? (
                <div className="py-16 flex justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              ) : !lateReport || lateReport.rows.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">
                  No late arrivals for {monthLabel}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="text-left text-[10px] sm:text-[11px] uppercase tracking-wide text-muted-foreground">
                        <TableHead className="w-8"></TableHead>
                        <TableHead>Employee</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Branch</TableHead>
                        <TableHead className="text-right">Late Days</TableHead>
                        <TableHead className="text-right">Late Minutes</TableHead>
                        <TableHead>Habitual</TableHead>
                        <TableHead>Last Late</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lateReport.rows.map((r) => (
                        <React.Fragment key={r.employeeId}>
                          <TableRow
                            className="border-b border-border/50 hover:bg-muted/30 cursor-pointer"
                            onClick={() => setExpandedLateId(expandedLateId === r.employeeId ? null : r.employeeId)}
                          >
                            <TableCell>
                              {expandedLateId === r.employeeId ? (
                                <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                              ) : (
                                <AlarmClock className="h-3.5 w-3.5 text-muted-foreground/60" />
                              )}
                            </TableCell>
                            <TableCell>
                              <span className="font-medium text-foreground">{r.name}</span>
                              {r.employeeCode && (
                                <span className="ml-2 text-[10px] font-mono text-muted-foreground">{r.employeeCode}</span>
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">{r.department || "—"}</TableCell>
                            <TableCell className="whitespace-nowrap">{r.branch || "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{r.lateCount}</TableCell>
                            <TableCell className="text-right tabular-nums">{r.totalLateMinutes}</TableCell>
                            <TableCell>
                              {r.habitualLate ? (
                                <Badge className="bg-red-100 text-red-800 border-red-200">Habitual</Badge>
                              ) : (
                                <span className="text-muted-foreground text-xs">—</span>
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">{fmtDay(r.lastLateDate)}</TableCell>
                          </TableRow>
                          {expandedLateId === r.employeeId && (
                            <TableRow key={`${r.employeeId}-incidents`}>
                              <TableCell colSpan={8} className="bg-muted/20 border-l-2 border-l-primary/30">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                                  Incidents — {r.incidents?.length ?? 0}
                                </p>
                                {!r.incidents || r.incidents.length === 0 ? (
                                  <p className="text-xs text-muted-foreground">No incident details recorded.</p>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <Table>
                                      <TableHeader>
                                        <TableRow>
                                          <TableHead className="text-xs">Date</TableHead>
                                          <TableHead className="text-xs">Check-in Time</TableHead>
                                          <TableHead className="text-xs text-right">Late Minutes</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {r.incidents.map((inc, i) => (
                                          <TableRow key={i}>
                                            <TableCell className="text-xs">{fmtDay(inc.date)}</TableCell>
                                            <TableCell className="text-xs font-mono">{inc.checkInTime || "—"}</TableCell>
                                            <TableCell className="text-xs text-right tabular-nums">{inc.lateMinutes}</TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* ==================== NEW: Leave Balances report ==================== */}
      {dataset === "leave_balance" && (
        <>
          {leaveReport && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <SummaryChip label="Employees" value={leaveReport.summary.totalEmployees} />
              <SummaryChip label="Total days availed" value={leaveReport.summary.totalAvailed} />
              <SummaryChip label="Pending requests" value={leaveReport.summary.totalPending} />
            </div>
          )}
          <Card>
            <CardContent className="p-0">
              {monthLoading ? (
                <div className="py-16 flex justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              ) : !leaveReport || leaveReport.rows.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">
                  No leave balance data for {monthLabel}.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="text-left text-[10px] sm:text-[11px] uppercase tracking-wide text-muted-foreground">
                          <TableHead>Employee</TableHead>
                          <TableHead>Department</TableHead>
                          <TableHead>Branch</TableHead>
                          {leaveTypes.map((t) => (
                            <TableHead key={t} className="text-right whitespace-nowrap">
                              {t} <span className="normal-case">(E/A/B)</span>
                            </TableHead>
                          ))}
                          <TableHead className="text-right">Total Availed</TableHead>
                          <TableHead className="text-right">Total Balance</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {leaveReport.rows.map((r) => (
                          <TableRow key={r.employeeId} className="border-b border-border/50 hover:bg-muted/30">
                            <TableCell>
                              <span className="font-medium text-foreground">{r.name}</span>
                              {r.employeeCode && (
                                <span className="ml-2 text-[10px] font-mono text-muted-foreground">{r.employeeCode}</span>
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">{r.department || "—"}</TableCell>
                            <TableCell className="whitespace-nowrap">{r.branch || "—"}</TableCell>
                            {leaveTypes.map((t) => {
                              const bt = (r.byType || []).find((x) => x.leaveType === t);
                              return (
                                <TableCell key={t} className="text-right whitespace-nowrap tabular-nums">
                                  {bt ? `${bt.entitled} / ${bt.availed} / ${bt.balance}` : "—"}
                                </TableCell>
                              );
                            })}
                            <TableCell className="text-right tabular-nums font-semibold">{r.totalAvailed}</TableCell>
                            <TableCell className="text-right tabular-nums font-semibold">{r.totalBalance}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="px-4 py-2 text-[11px] text-muted-foreground border-t border-border">
                    E/A/B = Entitled / Availed / Balance per leave type. Pending requests are excluded from availed days.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
          {leaveReport && leaveReport.rows.length > 0 && leaveTypes.length > 0 && (
            <SectionCard title="Availed days by leave type" subtitle={`Totals across ${leaveReport.rows.length} employee(s) — ${monthLabel}`}>
              <HBars
                data={leaveTypes.map((t) => ({
                  label: t,
                  value: leaveReport!.rows.reduce(
                    (a, r) => a + Number((r.byType || []).find((x) => x.leaveType === t)?.availed || 0),
                    0,
                  ),
                }))}
              />
            </SectionCard>
          )}
        </>
      )}

      {/* ==================== NEW: Expenses report ==================== */}
      {dataset === "expenses" && (
        <>
          {expenseReport && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <SummaryChip label="Total claimed" value={format(expenseReport.summary.totalClaimed)} />
              <SummaryChip label="Approved (incl. reimbursed)" value={format(expenseReport.summary.totalApprovedPlus)} />
              <SummaryChip label="Reimbursed" value={format(expenseReport.summary.totalReimbursed)} />
              <SummaryChip label="Pending claims" value={expenseReport.summary.pendingCount} />
            </div>
          )}
          <Card>
            <CardContent className="p-0">
              {monthLoading ? (
                <div className="py-16 flex justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              ) : !expenseReport || expenseReport.rows.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">
                  No expense claims for {monthLabel}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="text-left text-[10px] sm:text-[11px] uppercase tracking-wide text-muted-foreground">
                        <TableHead>Employee</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Title</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {expenseReport.rows.map((r) => (
                        <TableRow key={r.id} className="border-b border-border/50 hover:bg-muted/30">
                          <TableCell>
                            <span className="font-medium text-foreground">{r.employeeName || "—"}</span>
                            {r.employeeCode && (
                              <span className="ml-2 text-[10px] font-mono text-muted-foreground">{r.employeeCode}</span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{r.category || "—"}</TableCell>
                          <TableCell className="max-w-[280px] truncate">{r.title || "—"}</TableCell>
                          <TableCell className="text-right tabular-nums font-semibold">{format(r.amount, { decimals: 2 })}</TableCell>
                          <TableCell className="whitespace-nowrap">{fmtDay(r.expenseDate)}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="whitespace-nowrap font-medium">
                              {prettyStatus(r.status)}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
          {expenseReport && expenseReport.rows.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(expenseReport.summary.byCategory?.length ?? 0) > 0 && (
                <SectionCard title="Claimed by category" subtitle={monthLabel}>
                  <HBars
                    data={expenseReport.summary.byCategory.map((c) => ({
                      label: c.category || "Uncategorised",
                      value: Number(c.amount || 0),
                    }))}
                    format={(n) => format(n)}
                  />
                </SectionCard>
              )}
              {(expenseReport.summary.byStatus?.length ?? 0) > 0 && (
                <SectionCard title="Claimed by status" subtitle={monthLabel}>
                  <HBars
                    data={expenseReport.summary.byStatus.map((s) => ({
                      label: prettyStatus(s.status),
                      value: Number(s.amount || 0),
                    }))}
                    format={(n) => format(n)}
                  />
                </SectionCard>
              )}
            </div>
          )}
        </>
      )}

      {/* ==================== Legacy period-based tables ==================== */}
      {!isNewDataset && (
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="py-16 flex justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : tables.length === 0 || tables.every((t) => (t.rows?.length ?? 0) === 0) ? (
              <div className="py-16 text-center text-sm text-muted-foreground">
                No {DATASETS.find((d) => d.key === dataset)?.label?.toLowerCase() ?? "report"} data for {rangeLabel}.
              </div>
            ) : (
              <div className="space-y-6">
                {tables.map((t, ti) => {
                  const cols = t.rows?.length ? Object.keys(t.rows[0]).filter((k) => k !== "id") : [];
                  return (
                    <div key={ti}>
                      <div className="px-4 py-2.5 text-xs font-semibold text-foreground border-b border-border bg-muted/40">
                        {t.title}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs sm:text-sm">
                          <thead>
                            <tr className="text-left text-[10px] sm:text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border">
                              {cols.map((c) => (
                                <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                                  {COLUMN_LABELS[c] ?? c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {t.rows.map((row, ri) => (
                              <tr key={ri} className="border-b border-border/50 hover:bg-muted/30">
                                {cols.map((c) => (
                                  <td key={c} className="px-3 py-2 whitespace-nowrap text-foreground">
                                    {fmtCell(row[c])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function ReportsPage() {
  return (
    <ModuleGate moduleKey="reports">
      <ReportsPageInner />
    </ModuleGate>
  );
}
