"use client";

// ============================================================
// v3.21.0 — Finance dashboard (admin/HR)
// Employer-cost analytics over an arbitrary period: KPIs,
// department / branch / designation breakdowns, per-employee
// cost detail, bonus ledger (+ add / delete) and the export row
// (4-sheet register, detailed payroll workbook, PDF summary).
// Access: /workspace/finance is adminOnly (routes.ts) and plan-
// gated on "payroll" (layout.tsx) — the same entitlement the
// backend enforces on every /payroll/* API used here; employees
// never land here.
// ============================================================

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Banknote,
  Briefcase,
  Building2,
  CalendarRange,
  Download,
  FileSpreadsheet,
  FileText,
  Gift,
  HeartPulse,
  Landmark,
  Loader2,
  PiggyBank,
  Plus,
  ShieldCheck,
  TrendingDown,
  Trash2,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionCard, StatCard, StatusChip } from "@/components/ui/kit";
import { compact } from "@/components/ui/charts";
import { TableSkeleton } from "@/components/skeletons";
import { useToast } from "@/components/ToastProvider";
import { employeesApi, organizationApi } from "@/lib/api";
import {
  financeApi,
  type FinanceBonus,
  type FinanceBreakdownRow,
  type FinanceEmployeeRow,
  type FinanceSummary,
} from "@/lib/api/finance";
import { payrollApi } from "@/lib/api/payroll";
import { useCurrency } from "@/lib/currency";
import { useViewMode } from "@/context/ViewModeContext";
import { generateTablePdf, downloadPdf } from "@/lib/pdf";

// ── Date helpers ─────────────────────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, "0");
const toDateStr = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
const monthYearLabel = (month: number, year: number) =>
  `${MONTHS_SHORT[(Number(month) - 1 + 12) % 12]} ${year}`;

type PresetKey = "this_month" | "last_month" | "this_quarter" | "ytd";
const PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: "this_month", label: "This Month" },
  { key: "last_month", label: "Last Month" },
  { key: "this_quarter", label: "This Quarter" },
  { key: "ytd", label: "YTD" },
];

function presetRange(key: PresetKey): { from: string; to: string } {
  const t = new Date();
  if (key === "this_month") {
    return {
      from: toDateStr(new Date(t.getFullYear(), t.getMonth(), 1)),
      to: toDateStr(new Date(t.getFullYear(), t.getMonth() + 1, 0)),
    };
  }
  if (key === "last_month") {
    return {
      from: toDateStr(new Date(t.getFullYear(), t.getMonth() - 1, 1)),
      to: toDateStr(new Date(t.getFullYear(), t.getMonth(), 0)),
    };
  }
  if (key === "this_quarter") {
    const qStart = Math.floor(t.getMonth() / 3) * 3; // calendar quarter
    return {
      from: toDateStr(new Date(t.getFullYear(), qStart, 1)),
      to: toDateStr(new Date(t.getFullYear(), qStart + 3, 0)),
    };
  }
  // YTD — calendar year to date
  return {
    from: toDateStr(new Date(t.getFullYear(), 0, 1)),
    to: toDateStr(t),
  };
}

// ── Bonus metadata ───────────────────────────────────────────────────────────
const BONUS_TYPES: Array<{ value: string; label: string }> = [
  { value: "FESTIVAL", label: "Festival" },
  { value: "PERFORMANCE", label: "Performance" },
  { value: "PROMOTION", label: "Promotion" },
  { value: "ATTENDANCE", label: "Attendance" },
  { value: "REFERRAL", label: "Referral" },
  { value: "EX_GRATIA", label: "Ex-gratia" },
  { value: "OTHER", label: "Other" },
];

const bonusChipTone = (status?: string) => {
  const s = (status || "").toUpperCase();
  if (s === "PAID") return "success";
  if (s === "PENDING") return "warning";
  if (s === "APPROVED") return "info";
  if (s === "REJECTED") return "danger";
  return "neutral";
};

const bonusBadgeTone = (type: string) => {
  switch (type) {
    case "FESTIVAL": return "emerald";
    case "PERFORMANCE": return "indigo";
    case "PROMOTION": return "violet";
    case "ATTENDANCE": return "amber";
    case "REFERRAL": return "sky";
    case "EX_GRATIA": return "rose";
    default: return "slate";
  }
};

// ── Extended summary shapes ──────────────────────────────────────────────────
// The backend also returns employment-type / journey-phase breakdowns and tags
// every employee row with its type + phase; not yet part of the shared
// FinanceSummary interface, so widen it locally here.
type FinanceSummaryExt = FinanceSummary & {
  byEmploymentType?: FinanceBreakdownRow[];
  byPhase?: FinanceBreakdownRow[];
};
type FinanceEmployeeRowExt = FinanceEmployeeRow & {
  employmentType?: string;
  phase?: string;
};

const PHASE_DOT_CLASS: Record<string, string> = {
  PROBATION: "bg-amber-400",
  CONFIRMED: "bg-emerald-500",
};
const phaseDotClass = (name: string) =>
  PHASE_DOT_CLASS[(name || "").toUpperCase()] ?? "bg-slate-300";

// ── Shared breakdown table (Department / Branch / Designation) ───────────────
function BreakdownTable({
  rows,
  format,
  emptyLabel,
  dotTone,
}: {
  rows: FinanceBreakdownRow[];
  format: (n: number | null | undefined) => string;
  emptyLabel: string;
  dotTone?: (name: string) => string;
}) {
  if (!rows.length) {
    return <p className="py-6 text-center text-xs text-slate-400">{emptyLabel}</p>;
  }
  const totals = rows.reduce(
    (a, r) => ({
      headcount: a.headcount + Number(r.headcount || 0),
      gross: a.gross + Number(r.gross || 0),
      deductions: a.deductions + Number(r.deductions || 0),
      net: a.net + Number(r.net || 0),
      employerCost: a.employerCost + Number(r.employerCost || 0),
    }),
    { headcount: 0, gross: 0, deductions: 0, net: 0, employerCost: 0 },
  );
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Headcount</TableHead>
            <TableHead className="text-right">Gross</TableHead>
            <TableHead className="text-right">Deductions</TableHead>
            <TableHead className="text-right">Net</TableHead>
            <TableHead className="text-right">Employer cost</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={`${r.name}-${i}`}>
              <TableCell className="font-medium text-slate-800">
                {dotTone && (
                  <span
                    className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${dotTone(r.name)}`}
                  />
                )}
                {r.name || "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{r.headcount}</TableCell>
              <TableCell className="text-right tabular-nums">{format(r.gross)}</TableCell>
              <TableCell className="text-right tabular-nums">{format(r.deductions)}</TableCell>
              <TableCell className="text-right tabular-nums">{format(r.net)}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{format(r.employerCost)}</TableCell>
            </TableRow>
          ))}
          <TableRow className="bg-slate-50 font-semibold">
            <TableCell>Total</TableCell>
            <TableCell className="text-right tabular-nums">{totals.headcount}</TableCell>
            <TableCell className="text-right tabular-nums">{format(totals.gross)}</TableCell>
            <TableCell className="text-right tabular-nums">{format(totals.deductions)}</TableCell>
            <TableCell className="text-right tabular-nums">{format(totals.net)}</TableCell>
            <TableCell className="text-right tabular-nums">{format(totals.employerCost)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function FinancePage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { currency, format } = useCurrency();
  const { user } = useViewMode();
  const orgName =
    user?.company?.name || user?.company?.companyName || undefined;

  const initial = presetRange("this_month");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [branchId, setBranchId] = useState("all");
  const [search, setSearch] = useState("");
  const [wageRegisterPending, setWageRegisterPending] = useState(false);

  // Add-bonus dialog state
  const [bonusOpen, setBonusOpen] = useState(false);
  const now = new Date();
  const [bonusEmployeeId, setBonusEmployeeId] = useState("");
  const [bonusMonth, setBonusMonth] = useState(String(now.getMonth() + 1));
  const [bonusYear, setBonusYear] = useState(String(now.getFullYear()));
  const [bonusType, setBonusType] = useState("");
  const [bonusLabel, setBonusLabel] = useState("");
  const [bonusAmount, setBonusAmount] = useState("");
  const [bonusNote, setBonusNote] = useState("");

  // ── Queries ────────────────────────────────────────────────────────────────
  const summary = useQuery({
    queryKey: ["financeSummary", from, to, branchId],
    queryFn: () => financeApi.getSummary({ from, to, branchId }),
    enabled: !!from && !!to,
  });

  const branchesQ = useQuery({
    queryKey: ["financeBranches"],
    queryFn: () => organizationApi.getBranches(),
  });

  // Employee options for the Add Bonus dialog (admin employees list)
  const employeesQ = useQuery({
    queryKey: ["financeEmployeeOptions"],
    queryFn: () => employeesApi.getAll(),
  });

  const employeeOptions = useMemo(() => {
    const raw: any = employeesQ.data;
    const list: any[] = Array.isArray(raw)
      ? raw
      : raw?.data ?? raw?.employees ?? raw?.items ?? [];
    return list.map((e: any) => ({
      id: e.id,
      name: `${e.firstName || ""} ${e.lastName || ""}`.trim(),
      code: e.employeeCode || "",
    }));
  }, [employeesQ.data]);

  const branches = Array.isArray(branchesQ.data) ? branchesQ.data : [];

  // ── Derived data ───────────────────────────────────────────────────────────
  const kpis = summary.data?.kpis;
  const bonuses: FinanceBonus[] = summary.data?.bonuses ?? [];
  const byEmploymentType =
    (summary.data as FinanceSummaryExt | undefined)?.byEmploymentType ?? [];
  const byPhase = (summary.data as FinanceSummaryExt | undefined)?.byPhase ?? [];

  const employeeRows = useMemo(() => {
    const list = ((summary.data?.employees ?? []) as FinanceEmployeeRowExt[]).map((e) => {
      const totals = (e.months ?? []).reduce(
        (a, m) => ({
          gross: a.gross + Number(m.gross || 0),
          deductions: a.deductions + Number(m.deductions || 0),
          net: a.net + Number(m.net || 0),
          bonus: a.bonus + Number(m.bonus || 0),
          employerCost: a.employerCost + Number(m.employerCost || 0),
        }),
        { gross: 0, deductions: 0, net: 0, bonus: 0, employerCost: 0 },
      );
      const monthDetail = (e.months ?? [])
        .slice()
        .sort((a, b) => a.year - b.year || a.month - b.month)
        .map(
          (m) =>
            `${monthYearLabel(m.month, m.year)}: net ${format(m.net)} · cost ${format(m.employerCost)}`,
        )
        .join("  ·  ");
      return { ...e, totals, monthDetail };
    });
    const q = search.trim().toLowerCase();
    const filtered = q
      ? list.filter((e) =>
          [e.name, e.employeeCode, e.department, e.designation, e.branch].some(
            (v) => (v || "").toLowerCase().includes(q),
          ),
        )
      : list;
    return filtered.sort(
      (a, b) => b.totals.employerCost - a.totals.employerCost,
    );
  }, [summary.data, search, format]);

  // Exports use the month/year of the period start date
  const exportDate = parseDate(from);
  const exportMonth = exportDate.getMonth() + 1;
  const exportYear = exportDate.getFullYear();

  // ── Blob download helper (same pattern as the payroll console) ─────────────
  const saveBlob = (data: Blob, filename: string) => {
    const blobUrl = window.URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
  };

  const blobErrorMessage = async (err: any, fallback: string) => {
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.message) return parsed.message as string;
      } catch {
        /* not JSON — keep fallback */
      }
    }
    return err?.response?.data?.message || fallback;
  };

  // ── Mutations ──────────────────────────────────────────────────────────────
  const invalidateSummary = () =>
    queryClient.invalidateQueries({
      queryKey: ["financeSummary", from, to, branchId],
    });

  const addBonus = useMutation({
    mutationFn: () =>
      financeApi.createBonus({
        employeeId: bonusEmployeeId,
        month: Number(bonusMonth),
        year: Number(bonusYear),
        type: bonusType as any,
        label: bonusLabel.trim() || undefined,
        amount: Number(bonusAmount),
        note: bonusNote.trim() || undefined,
      }),
    onSuccess: () => {
      toast({ title: "Bonus added" });
      setBonusOpen(false);
      setBonusEmployeeId("");
      setBonusType("");
      setBonusLabel("");
      setBonusAmount("");
      setBonusNote("");
      invalidateSummary();
    },
    onError: async (err: any) => {
      toast({
        title: "Failed to add bonus",
        description: await blobErrorMessage(err, "Please try again."),
        variant: "destructive",
      });
    },
  });

  const deleteBonus = useMutation({
    mutationFn: (id: string) => financeApi.deleteBonus(id),
    onSuccess: () => {
      toast({ title: "Bonus deleted" });
      invalidateSummary();
    },
    onError: async (err: any) => {
      toast({
        title: "Failed to delete bonus",
        description: await blobErrorMessage(
          err,
          "Paid bonuses cannot be deleted.",
        ),
        variant: "destructive",
      });
    },
  });

  const bonusValid =
    !!bonusEmployeeId &&
    !!bonusType &&
    Number(bonusAmount) > 0 &&
    Number(bonusMonth) >= 1 &&
    Number(bonusMonth) <= 12 &&
    Number(bonusYear) >= 2000;

  // ── Export handlers ────────────────────────────────────────────────────────
  const handleRegister4Sheet = async () => {
    try {
      const res = await financeApi.getRegister4SheetXlsx(exportMonth, exportYear);
      saveBlob(
        res.data,
        `Payroll_Register_4Sheet_${MONTHS[exportMonth - 1]}_${exportYear}.xlsx`,
      );
      toast({ title: "Register (4-sheet) downloaded" });
    } catch (err: any) {
      toast({
        title: "Download failed",
        description: await blobErrorMessage(
          err,
          "No payroll records found for this month.",
        ),
        variant: "destructive",
      });
    }
  };

  const handleDetailedPayroll = async () => {
    try {
      const res = await payrollApi.getDetailedReportXlsx(exportMonth, exportYear);
      saveBlob(
        res.data,
        `Detailed_Payroll_Report_${MONTHS[exportMonth - 1]}_${exportYear}.xlsx`,
      );
      toast({ title: "Detailed payroll workbook downloaded" });
    } catch (err: any) {
      toast({
        title: "Download failed",
        description: await blobErrorMessage(
          err,
          "No payroll records found for this month.",
        ),
        variant: "destructive",
      });
    }
  };

  const handleWageRegister = async () => {
    setWageRegisterPending(true);
    try {
      const res = await payrollApi.getWageRegisterXlsx(
        exportMonth,
        exportYear,
        branchId,
      );
      saveBlob(
        res.data,
        `Register_of_Wages_Form_XXVII_${MONTHS[exportMonth - 1]}_${exportYear}.xlsx`,
      );
      toast({ title: "Register of Wages (Form XXVII) downloaded" });
    } catch (err: any) {
      toast({
        title: "Download failed",
        description: await blobErrorMessage(
          err,
          "No payroll records found for this month.",
        ),
        variant: "destructive",
      });
    } finally {
      setWageRegisterPending(false);
    }
  };

  const handleSummaryPdf = async () => {
    const rows = summary.data?.byDepartment ?? [];
    if (!rows.length) {
      toast({
        title: "Nothing to export",
        description: "No department data for this period.",
        variant: "destructive",
      });
      return;
    }
    const sum = (pick: (r: FinanceBreakdownRow) => number) =>
      rows.reduce((a, r) => a + Number(pick(r) || 0), 0);
    const doc = await generateTablePdf({
      title: "Finance — Department Cost Summary",
      orgName,
      subtitle: `${from} → ${to}${branchId !== "all" ? ` · branch: ${branches.find((b) => b.id === branchId)?.name ?? branchId}` : ""}`,
      filename: `finance_summary_${from}_${to}.pdf`,
      currency,
      columns: [
        { header: "Department", width: 2.2 },
        { header: "Headcount", width: 1, align: "right" },
        { header: "Gross", width: 1.3, align: "right" },
        { header: "Deductions", width: 1.3, align: "right" },
        { header: "Net", width: 1.3, align: "right" },
        { header: "Employer cost", width: 1.4, align: "right" },
      ],
      rows: rows.map((r) => [
        r.name || "—",
        Number(r.headcount || 0),
        Number(r.gross || 0),
        Number(r.deductions || 0),
        Number(r.net || 0),
        Number(r.employerCost || 0),
      ]),
      moneyCols: [2, 3, 4, 5],
      footerRow: [
        "Total",
        sum((r) => Number(r.headcount || 0)),
        sum((r) => Number(r.gross || 0)),
        sum((r) => Number(r.deductions || 0)),
        sum((r) => Number(r.net || 0)),
        sum((r) => Number(r.employerCost || 0)),
      ],
    });
    downloadPdf(doc, `finance_summary_${from}_${to}.pdf`);
    toast({ title: "PDF downloaded" });
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  // Container mirrors the Reports page (same plan family, same UI kit):
  // centered max-width column instead of a full-bleed stretch.
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        icon={Landmark}
        title="Finance"
        description="Employer cost, bonuses and payroll registers for the selected period"
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-500">
            <CalendarRange className="h-3.5 w-3.5 text-indigo-600" />
            {from} → {to}
          </span>
        }
      />

      {/* Period filter row */}
      <SectionCard title="Period & scope" subtitle="KPIs, breakdowns, employee costs and bonuses follow this period">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              From
            </label>
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 bg-fill text-[13px]"
            />
          </div>
          <div className="w-40">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              To
            </label>
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 bg-fill text-[13px]"
            />
          </div>
          <div className="w-48">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Branch
            </label>
            <Select value={branchId} onValueChange={(v) => setBranchId(v ?? "all")}>
              <SelectTrigger className="h-9 text-[13px]">
                <SelectValue placeholder="All Branches" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Branches</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <Button
                key={p.key}
                variant="outline"
                className="h-9 text-xs font-semibold"
                onClick={() => {
                  const r = presetRange(p.key);
                  setFrom(r.from);
                  setTo(r.to);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>
      </SectionCard>

      {/* Loading / error states */}
      {summary.isLoading ? (
        <SectionCard title="Loading finance data">
          <TableSkeleton />
        </SectionCard>
      ) : summary.isError ? (
        <SectionCard title="Finance">
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <AlertCircle className="h-8 w-8 text-rose-500" />
            <p className="text-sm font-medium text-slate-700">
              Failed to load the finance summary.
            </p>
            <Button variant="outline" className="h-9 text-xs" onClick={() => summary.refetch()}>
              <Loader2 className={summary.isFetching ? "h-4 w-4 animate-spin" : "hidden"} />
              Retry
            </Button>
          </div>
        </SectionCard>
      ) : !summary.data ? null : (
        <>
          {/* KPI cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Headcount"
              value={Number(kpis?.headcount ?? 0)}
              icon={Users}
              tone="indigo"
              hint="Paid payroll records in period"
            />
            <StatCard
              label="Gross payout"
              value={`₹${compact(Number(kpis?.gross ?? 0))}`}
              icon={Banknote}
              tone="indigo"
              hint={format(kpis?.gross ?? 0)}
            />
            <StatCard
              label="Total deductions"
              value={`₹${compact(Number(kpis?.totalDeductions ?? 0))}`}
              icon={TrendingDown}
              tone="rose"
              hint={format(kpis?.totalDeductions ?? 0)}
            />
            <StatCard
              label="Net payout"
              value={`₹${compact(Number(kpis?.net ?? 0))}`}
              icon={Wallet}
              tone="emerald"
              hint={format(kpis?.net ?? 0)}
            />
            <StatCard
              label="Employer PF"
              value={`₹${compact(Number(kpis?.employerPf ?? 0))}`}
              icon={ShieldCheck}
              tone="emerald"
              hint={format(kpis?.employerPf ?? 0)}
            />
            <StatCard
              label="Employer ESI"
              value={`₹${compact(Number(kpis?.employerEsi ?? 0))}`}
              icon={HeartPulse}
              tone="emerald"
              hint={format(kpis?.employerEsi ?? 0)}
            />
            <StatCard
              label="Gratuity provision"
              value={`₹${compact(Number(kpis?.gratuityProvision ?? 0))}`}
              icon={PiggyBank}
              tone="amber"
              hint={format(kpis?.gratuityProvision ?? 0)}
            />
            <StatCard
              label="Bonuses"
              value={`₹${compact(Number(kpis?.bonusTotal ?? 0))}`}
              icon={Gift}
              tone="violet"
              hint={format(kpis?.bonusTotal ?? 0)}
            />
            <StatCard
              label="Total employer cost"
              value={`₹${compact(Number(kpis?.totalEmployerCost ?? 0))}`}
              icon={Landmark}
              tone="slate"
              hint={format(kpis?.totalEmployerCost ?? 0)}
            />
          </div>

          {/* Export row */}
          <SectionCard
            title="Exports"
            subtitle="Register & detailed workbook use the month of the period start date"
            icon={FileSpreadsheet}
          >
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="h-9 cursor-pointer text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50"
                onClick={handleRegister4Sheet}
              >
                <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                Register (4-Sheet Excel)
              </Button>
              <Button
                variant="outline"
                className="h-auto cursor-pointer py-1.5 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50"
                onClick={handleWageRegister}
                disabled={wageRegisterPending}
              >
                {wageRegisterPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                )}
                <span className="inline-flex flex-col items-start leading-tight">
                  Register of Wages (Form XXVII)
                  <span className="text-[10px] font-normal text-slate-400">
                    Excel · Tamil Nadu Rule 78(1)(a) format
                  </span>
                </span>
              </Button>
              <Button
                variant="outline"
                className="h-9 cursor-pointer text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50"
                onClick={handleDetailedPayroll}
              >
                <Download className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                Detailed Payroll (Excel)
              </Button>
              <Button
                variant="outline"
                className="h-9 cursor-pointer text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50/50"
                onClick={handleSummaryPdf}
              >
                <FileText className="mr-1.5 h-3.5 w-3.5 text-rose-600" />
                Download PDF
              </Button>
            </div>
          </SectionCard>

          {/* Breakdowns */}
          {[
            { key: "dept", title: "Department-wise cost", icon: Building2, rows: summary.data.byDepartment },
            { key: "branch", title: "Branch-wise cost", icon: Landmark, rows: summary.data.byBranch },
            { key: "desig", title: "Designation-wise cost", icon: Users, rows: summary.data.byDesignation },
            { key: "etype", title: "Salary by employment type", icon: Briefcase, rows: byEmploymentType },
            { key: "phase", title: "Payroll by journey phase", icon: UserCheck, rows: byPhase },
          ].map((sec) => (
            <SectionCard
              key={sec.key}
              title={sec.title}
              subtitle="Headcount, gross, deductions, net and employer cost for the period"
              icon={sec.icon}
            >
              <BreakdownTable
                rows={sec.rows ?? []}
                format={format}
                emptyLabel="No payroll data for this period."
                dotTone={sec.key === "phase" ? phaseDotClass : undefined}
              />
            </SectionCard>
          ))}

          {/* Employee cost detail */}
          <SectionCard
            title="Employee cost detail"
            subtitle="Totals over the period, sorted by employer cost"
            icon={Wallet}
            actions={
              <div className="relative w-full sm:w-56">
                <Input
                  placeholder="Search name, code, dept…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 bg-fill pl-3 text-[13px]"
                />
              </div>
            }
          >
            {employeeRows.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No data for this period"
                description="No payroll records matched the selected period / branch / search."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead>Designation</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Phase</TableHead>
                      <TableHead className="text-right">Gross</TableHead>
                      <TableHead className="text-right">Deductions</TableHead>
                      <TableHead className="text-right">Net</TableHead>
                      <TableHead className="text-right">Bonus</TableHead>
                      <TableHead className="text-right">Employer cost</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {employeeRows.map((e) => (
                      <TableRow key={e.employeeId}>
                        <TableCell>
                          <div className="font-medium text-slate-800">{e.name || "—"}</div>
                          <div className="text-[11px] text-slate-400">{e.employeeCode || "—"}</div>
                          {e.monthDetail && (
                            <div className="mt-1 max-w-[320px] text-[11px] leading-snug text-slate-400">
                              {e.monthDetail}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>{e.department || "—"}</TableCell>
                        <TableCell>{e.designation || "—"}</TableCell>
                        <TableCell>{e.branch || "—"}</TableCell>
                        <TableCell className="whitespace-nowrap">{e.employmentType || "—"}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {e.phase ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                e.phase === "CONFIRMED"
                                  ? "bg-emerald-100 text-emerald-700"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  e.phase === "CONFIRMED" ? "bg-emerald-500" : "bg-amber-400"
                                }`}
                              />
                              {e.phase === "CONFIRMED" ? "Confirmed" : "Probation"}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{format(e.totals.gross)}</TableCell>
                        <TableCell className="text-right tabular-nums">{format(e.totals.deductions)}</TableCell>
                        <TableCell className="text-right tabular-nums">{format(e.totals.net)}</TableCell>
                        <TableCell className="text-right tabular-nums">{format(e.totals.bonus)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {format(e.totals.employerCost)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>

          {/* Bonuses */}
          <SectionCard
            title="Bonuses"
            subtitle="One-off bonuses in the period — paid rows are locked"
            icon={Gift}
            actions={
              <Button
                variant="outline"
                className="h-9 text-xs font-semibold"
                onClick={() => setBonusOpen(true)}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5 text-indigo-600" />
                Add Bonus
              </Button>
            }
          >
            {bonuses.length === 0 ? (
              <EmptyState
                icon={Gift}
                title="No bonuses for this period"
                description="Use “Add Bonus” to record a festival, performance or other one-off payment."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Label</TableHead>
                      <TableHead>Month</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bonuses.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell>
                          <div className="font-medium text-slate-800">{b.employeeName || "—"}</div>
                          <div className="text-[11px] text-slate-400">{b.employeeCode || "—"}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={BONUS_BADGE_CLASS[bonusBadgeTone(b.type)] ?? ""}>
                            {BONUS_TYPES.find((t) => t.value === b.type)?.label ?? b.type}
                          </Badge>
                        </TableCell>
                        <TableCell>{b.label || "—"}</TableCell>
                        <TableCell>{monthYearLabel(b.month, b.year)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {format(b.amount)}
                        </TableCell>
                        <TableCell>
                          <StatusChip tone={bonusChipTone(b.status)}>{b.status || "—"}</StatusChip>
                        </TableCell>
                        <TableCell className="text-right">
                          {(b.status || "").toUpperCase() !== "PAID" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                              disabled={deleteBonus.isPending}
                              onClick={() => {
                                if (
                                  confirm(
                                    `Delete the ${b.label || b.type} bonus of ${format(b.amount)} for ${b.employeeName} (${monthYearLabel(b.month, b.year)})? This cannot be undone.`,
                                  )
                                ) {
                                  deleteBonus.mutate(b.id);
                                }
                              }}
                            >
                              {deleteBonus.isPending && deleteBonus.variables === b.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              Delete
                            </Button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Locked</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>
        </>
      )}

      {/* Add Bonus dialog */}
      <Dialog open={bonusOpen} onOpenChange={setBonusOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Bonus</DialogTitle>
            <DialogDescription>
              Record a one-off bonus for an employee. It appears in the ledger
              immediately and flows into payroll per the backend rules.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Employee
              </label>
              <Select value={bonusEmployeeId} onValueChange={(v) => setBonusEmployeeId(v ?? "")}>
                <SelectTrigger className="h-9 text-[13px]">
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {employeeOptions.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                      {e.code ? ` (${e.code})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Month
                </label>
                <Select value={bonusMonth} onValueChange={(v) => setBonusMonth(v ?? "")}>
                  <SelectTrigger className="h-9 text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m, i) => (
                      <SelectItem key={m} value={String(i + 1)}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Year
                </label>
                <Select value={bonusYear} onValueChange={(v) => setBonusYear(v ?? "")}>
                  <SelectTrigger className="h-9 text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 3 }, (_, i) => now.getFullYear() - 1 + i).map((y) => (
                      <SelectItem key={y} value={String(y)}>
                        {y}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Type
              </label>
              <Select value={bonusType} onValueChange={(v) => setBonusType(v ?? "FESTIVAL")}>
                <SelectTrigger className="h-9 text-[13px]">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {BONUS_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Label
                </label>
                <Input
                  value={bonusLabel}
                  onChange={(e) => setBonusLabel(e.target.value)}
                  placeholder="e.g. Diwali 2026"
                  className="h-9 bg-fill text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Amount (₹)
                </label>
                <Input
                  type="number"
                  min="0"
                  value={bonusAmount}
                  onChange={(e) => setBonusAmount(e.target.value)}
                  placeholder="0"
                  className="h-9 bg-fill text-[13px]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Note
              </label>
              <Input
                value={bonusNote}
                onChange={(e) => setBonusNote(e.target.value)}
                placeholder="Optional note"
                className="h-9 bg-fill text-[13px]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="h-9 text-xs" onClick={() => setBonusOpen(false)}>
              Cancel
            </Button>
            <Button
              className="h-9 bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700"
              disabled={!bonusValid || addBonus.isPending}
              onClick={() => addBonus.mutate()}
            >
              {addBonus.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Add Bonus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Badge classes per bonus type (kept next to the page for easy theming)
const BONUS_BADGE_CLASS: Record<string, string> = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  indigo: "border-indigo-200 bg-indigo-50 text-indigo-700",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  sky: "border-sky-200 bg-sky-50 text-sky-700",
  rose: "border-rose-200 bg-rose-50 text-rose-700",
  slate: "border-slate-200 bg-slate-50 text-slate-600",
};
