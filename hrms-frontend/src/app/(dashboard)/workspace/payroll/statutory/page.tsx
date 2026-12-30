"use client";

import { useState } from "react";
import { EXPORT_EXCEL_OUTLINE_BTN } from "@/lib/ui-styles";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { payrollApi } from "@/lib/api/payroll";
import Link from "next/link";
import {
  ShieldCheck,
  Building2,
  Calendar as CalendarIcon,
  Download,
  FileText,
  FileSpreadsheet,
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  CreditCard,
  Send,
  Loader2,
  ArrowLeft,
  Settings,
  Scale,
  RefreshCw,
  Printer,
  ReceiptText,
  ChevronDown,
  ListChecks,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
import { SectionCard, btn, twoCol } from "@/components/ui/kit";
import { useToast } from "@/components/ToastProvider";

function getDefaultDueDate(): string {
  return new Date(Date.now() + 15 * 86400000).toISOString().split("T")[0];
}

// Month names for the statutory Register of Wages (Excel) download filename
const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function getDefaultPaymentDate(): string {
  return new Date().toISOString().split("T")[0];
}

// v3.10.0 — RFC4180-safe CSV download used by the challan & calculation exports
function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(","),
    )
    .join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export default function StatutoryCompliancePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const currentDate = new Date();
  const [selectedMonth, setSelectedMonth] = useState((currentDate.getMonth() + 1).toString());
  const [selectedYear, setSelectedYear] = useState(currentDate.getFullYear().toString());
  const [selectedEstId, setSelectedEstId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"overview" | "challans" | "reports" | "reconciliation" | "establishments" | "rules" | "uan-ip" | "tds-194j">("overview");

  // v3.51.0 — Statutory Rules Editor state (POST /payroll/statutory/rules upserts
  // by establishment+category+effectiveFrom, so editing a row = same key + new rate)
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    category: "EPF",
    ratePercent: "12",
    effectiveFrom: new Date().toISOString().split("T")[0],
    effectiveTo: "",
  });
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);

  // v3.51.0 — UAN / ESIC IP profile mapping state (per-row editable inputs)
  const [uanDrafts, setUanDrafts] = useState<Record<string, { epfoUan: string; esicIpNumber: string }>>({});
  const [uanSearch, setUanSearch] = useState("");

  // v3.51.0 — Section 194J / Form 16A state
  const currentFY = (() => {
    const now = new Date();
    const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return `${startYear}-${startYear + 1}`;
  })();
  const [fy16a, setFy16a] = useState(currentFY);
  const [qtr16a, setQtr16a] = useState("1");
  const [consultant16a, setConsultant16a] = useState("");
  const [form16aData, setForm16aData] = useState<any>(null);

  // Modals state
  const [isEstModalOpen, setIsEstModalOpen] = useState(false);
  // v3.35.0 — establishment edit/delete: holds the establishment being edited
  const [editingEst, setEditingEst] = useState<any | null>(null);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isChallanModalOpen, setIsChallanModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isReconcileModalOpen, setIsReconcileModalOpen] = useState(false);
  const [selectedReturn, setSelectedReturn] = useState<any>(null);
  const [selectedChallan, setSelectedChallan] = useState<any>(null);
  const [reconcileNotes, setReconcileNotes] = useState("");

  // v3.18.0 — employer challan workbook downloads (Challans & Calc tab)
  const [challanDownloading, setChallanDownloading] = useState<"pf" | "esi" | null>(null);

  // Guided Setup accordion — which step is expanded (one at a time).
  // null = "auto": every step collapsed, except when NO step is completed yet
  // (fresh organisation) where the first step opens by default as an invite.
  const [guideOpenStep, setGuideOpenStep] = useState<number | null>(null);
  // v3.19.2 — the Guided Setup itself is a COLLAPSIBLE banner, collapsed by
  // default; whether it is open is remembered in localStorage.
  const [guideExpanded, setGuideExpanded] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("statutory_guide_expanded") === "1";
    } catch {
      return false;
    }
  });

  // Form states
  const [estForm, setEstForm] = useState({
    name: "",
    epfoEstablishmentCode: "",
    epfoExtension: "",
    esicEmployerCode: "",
  });

  const [submitForm, setSubmitForm] = useState({
    portalReference: "",
    documentPath: "",
  });

  const [challanForm, setChallanForm] = useState(() => ({
    challanNumber: "",
    trrn: "",
    amount: 0,
    dueDate: getDefaultDueDate(),
  }));

  const [paymentForm, setPaymentForm] = useState(() => ({
    paymentReference: "",
    amount: 0,
    paymentDate: getDefaultPaymentDate(),
    method: "NET_BANKING",
    receiptPath: "",
  }));

  // 1. Fetch Establishments (v3.35.0 — 403 surfaces a plan-gate panel,
  // not a silent console error, when the module isn't in the plan matrix)
  const { data: establishments, isLoading: isEstLoading, error: estError } = useQuery({
    queryKey: ["statutoryEstablishments"],
    queryFn: async () => {
      const data = await payrollApi.listEstablishments();
      if (data && data.length > 0 && !selectedEstId) {
        setSelectedEstId(data[0].id);
      }
      return data;
    },
    retry: false,
  });

  // 2. Fetch Returns
  const { data: returns, isLoading: isReturnsLoading } = useQuery({
    queryKey: ["statutoryReturns", selectedEstId, selectedYear],
    queryFn: () =>
      payrollApi.listReturns({
        establishmentId: selectedEstId || undefined,
        year: parseInt(selectedYear),
      }),
    enabled: true,
  });

  // 3. Fetch Rules
  const { data: rules, isLoading: isRulesLoading } = useQuery({
    queryKey: ["statutoryRules", selectedEstId],
    queryFn: () => (selectedEstId ? payrollApi.listRules(selectedEstId) : []),
    enabled: !!selectedEstId,
  });

  // v3.51.0 — Fetch employee statutory profiles (UAN / ESIC IP mapping)
  const { data: statProfiles, isLoading: isProfilesLoading } = useQuery({
    queryKey: ["statutoryEmployeeProfiles", selectedEstId],
    queryFn: () =>
      selectedEstId ? payrollApi.listEmployeeProfiles(selectedEstId) : [],
    enabled: !!selectedEstId,
  });

  // v3.51.0 — Section 194J consultant payouts for the selected wage month
  const { data: payouts194j, isLoading: isPayoutsLoading } = useQuery({
    queryKey: ["consultantPayouts194j", selectedMonth, selectedYear],
    queryFn: () =>
      payrollApi.getConsultantPayouts(Number(selectedMonth), Number(selectedYear)),
    enabled: activeTab === "tds-194j",
    retry: false,
  });

  // 4. Fetch Reconciliations
  const { data: reconciliations, isLoading: isReconLoading } = useQuery({
    queryKey: ["statutoryReconciliations", selectedEstId],
    queryFn: async () => {
      const data = await payrollApi.listReconciliations({
        establishmentId: selectedEstId || undefined,
      });
      return data;
    },
  });

  // Mutations
  const reconcileMutation = useMutation({
    mutationFn: ({ returnId, notes }: { returnId: string; notes?: string }) =>
      payrollApi.reconcileReturn(returnId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryReconciliations"] });
      queryClient.invalidateQueries({ queryKey: ["statutoryReturns"] });
      setIsReconcileModalOpen(false);
      setReconcileNotes("");
      alert("Reconciliation report computed successfully!");
    },
    onError: (err: any) => alert(err.response?.data?.message || "Reconciliation failed"),
  });
  const createEstMutation = useMutation({
    mutationFn: (data: typeof estForm) => payrollApi.createEstablishment(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryEstablishments"] });
      setIsEstModalOpen(false);
      setEditingEst(null);
      setEstForm({ name: "", epfoEstablishmentCode: "", epfoExtension: "", esicEmployerCode: "" });
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to create establishment"),
  });

  // v3.35.0 — establishment edit/delete (PF/ESI details stay correct)
  const updateEstMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: typeof estForm }) =>
      payrollApi.updateEstablishment(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryEstablishments"] });
      setIsEstModalOpen(false);
      setEditingEst(null);
      setEstForm({ name: "", epfoEstablishmentCode: "", epfoExtension: "", esicEmployerCode: "" });
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to update establishment"),
  });

  const deleteEstMutation = useMutation({
    mutationFn: (id: string) => payrollApi.deleteEstablishment(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryEstablishments"] });
    },
    onError: (err: any) =>
      alert(err.response?.data?.message || "Failed to delete establishment"),
  });

  // v3.51.0 — Statutory rule upsert (create + edit; keyed by establishment/category/effectiveFrom)
  const upsertRuleMutation = useMutation({
    mutationFn: (data: any) => payrollApi.upsertRule(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryRules", selectedEstId] });
      setRuleModalOpen(false);
      setEditingRuleId(null);
      alert("Statutory rule saved. New calculations will use it from the effective date.");
    },
    onError: (err: any) =>
      alert(err.response?.data?.message || "Failed to save statutory rule"),
  });

  // v3.51.0 — UAN / ESIC IP profile upsert
  const upsertProfileMutation = useMutation({
    mutationFn: (data: any) => payrollApi.upsertEmployeeProfile(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryEmployeeProfiles", selectedEstId] });
      alert("Employee statutory profile saved.");
    },
    onError: (err: any) =>
      alert(err.response?.data?.message || "Failed to save statutory profile"),
  });

  const calculateMutation = useMutation({
    mutationFn: () =>
      payrollApi.calculateStatutory({
        establishmentId: selectedEstId,
        month: parseInt(selectedMonth),
        year: parseInt(selectedYear),
        type: "ALL",
      }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["statutoryReturns"] });
      alert(
        `Calculations complete!\nEPFO Members: ${data.epfo.memberCount} (Total: ₹${data.epfo.grandTotal})\nESIC Members: ${data.esic.memberCount} (Total: ₹${data.esic.grandTotal})`
      );
    },
    onError: (err: any) => alert(err.response?.data?.message || "Calculation failed"),
  });

  // v3.10.0 — challan preview (A/c-wise EPFO + ESIC breakdown, filing-ready)
  const challanPreviewMutation = useMutation({
    mutationFn: () =>
      payrollApi.challanPreview({
        establishmentId: selectedEstId,
        month: parseInt(selectedMonth),
        year: parseInt(selectedYear),
      }),
    onError: (err: any) => alert(err.response?.data?.message || "Challan preview failed"),
  });

  const submitMutation = useMutation({
    mutationFn: (data: any) => payrollApi.submitReturn(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryReturns"] });
      setIsSubmitModalOpen(false);
      setSubmitForm({ portalReference: "", documentPath: "" });
      alert("Portal submission recorded successfully!");
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to record submission"),
  });

  const createChallanMutation = useMutation({
    mutationFn: (data: any) => payrollApi.createChallan(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryReturns"] });
      setIsChallanModalOpen(false);
      alert("Challan details saved!");
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to create challan"),
  });

  const recordPaymentMutation = useMutation({
    mutationFn: (data: any) => payrollApi.recordPayment(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["statutoryReturns"] });
      setIsPaymentModalOpen(false);
      alert("Government payment reference recorded!");
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to record payment"),
  });

  // File Download Handler
  const handleDownloadFile = async (type: "PF" | "ESI") => {
    if (!selectedEstId) {
      alert("Please select or create an establishment first.");
      return;
    }
    try {
      const response = await payrollApi.generateFile({
        establishmentId: selectedEstId,
        month: parseInt(selectedMonth),
        year: parseInt(selectedYear),
        type,
      });

      const disposition = response.headers["content-disposition"] || "";
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match ? match[1] : `${type}_Return_${selectedMonth}_${selectedYear}.${type === "PF" ? "txt" : "csv"}`;

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      queryClient.invalidateQueries({ queryKey: ["statutoryReturns"] });
    } catch (err: any) {
      let errorMessage = "Failed to generate return file.";
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed.message) errorMessage = parsed.message;
        } catch {
          // fallback to default
        }
      } else if (err.response?.data?.message) {
        errorMessage = err.response.data.message;
      }
      alert(errorMessage);
    }
  };

  // v3.18.0 — Employer challan workbooks (Excel). GET /payroll/pf-challan-xlsx
  // & /payroll/esic-challan-xlsx → blob, same flow as the console's Detailed
  // Payroll download. establishmentId rides along when one is selected above.
  const downloadChallanWorkbook = async (kind: "pf" | "esi") => {
    setChallanDownloading(kind);
    try {
      const monthNum = parseInt(selectedMonth);
      const yearNum = parseInt(selectedYear);
      const res =
        kind === "pf"
          ? await payrollApi.getPfChallanXlsx(monthNum, yearNum, selectedEstId || undefined)
          : await payrollApi.getEsicChallanXlsx(monthNum, yearNum);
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
          ? `PF-Challan-${MONTH_LABELS[monthNum - 1]}-${yearNum}.xlsx`
          : `ESIC-Challan-${MONTH_LABELS[monthNum - 1]}-${yearNum}.xlsx`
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
      setChallanDownloading(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PAID":
        return (
          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
            <CheckCircle2 className="w-3 h-3 mr-1" /> Paid
          </Badge>
        );
      case "CHALLAN_GENERATED":
        return (
          <Badge className="bg-blue-50 text-blue-700 border-blue-200">
            <CreditCard className="w-3 h-3 mr-1" /> Challan Ready
          </Badge>
        );
      case "PORTAL_ACCEPTED":
      case "SUBMITTED":
        return (
          <Badge className="bg-purple-50 text-purple-700 border-purple-200">
            <Send className="w-3 h-3 mr-1" /> Submitted
          </Badge>
        );
      case "AWAITING_PORTAL_SUBMISSION":
      case "FILE_GENERATED":
        return (
          <Badge className="bg-amber-50 text-amber-700 border-amber-200">
            <Clock className="w-3 h-3 mr-1" /> File Ready
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  // Name of the establishment selected in the shared selector above (used for
  // the challan workbook cards' month/establishment context line).
  const selectedEstName = (establishments || []).find(
    (e: any) => e.id === selectedEstId
  )?.name || "";

  return (
    <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      {/* HERO — full-width title block. The Guided Setup lives in a slim
          collapsible banner below (collapsed by default), not inside the
          header. */}
      <div>
        {/* LEFT: back link, big title with shield tile + India badge, description */}
        <div>
          <Link
            href="/workspace/payroll/admin"
            className="mb-3 inline-flex items-center text-sm text-slate-500 hover:text-slate-800 transition"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Payroll Admin
          </Link>
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-100 dark:bg-blue-900/30">
              <ShieldCheck className="h-7 w-7" />
            </span>
            <div className="min-w-0">
              <h1 className="text-3xl sm:text-4xl font-extrabold leading-[1.08] tracking-tight text-foreground">
                Statutory Compliance (PF &amp; ESI)
                <span className="ml-3 inline-flex items-center whitespace-nowrap rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold px-2.5 py-1 border border-emerald-200 align-middle">
                  🇮🇳 India
                </span>
              </h1>
              <p className="mt-2.5 max-w-md text-sm text-slate-500">
                Calculate statutory returns, generate official EPFO Revamped ECR and ESIC files, and track portal submissions.
              </p>
            </div>
          </div>
        </div>

      </div>

      {/* v3.19.2 — GUIDED SETUP: slim collapsible banner, COLLAPSED by default.
          Clicking the bar expands the 5-step checklist; each step is one row
          (number circle + title + chevron + "Open …" action) expanding only
          its own instructions, one open at a time. */}
      {(() => {
            const hasPf = (establishments || []).some((e: any) => !!e.epfoEstablishmentCode);
            const hasEsic = (establishments || []).some((e: any) => !!e.esicEmployerCode);
            const hasRates = (rules || []).length > 0;
            const profileCount = (establishments || []).reduce((s: number, e: any) => s + (e._count?.employeeProfiles ?? 0), 0);
            const steps = [
              { done: hasPf, label: "Add your PF establishment with the EPFO establishment code", guide: "Where: Establishments tab → Add Establishment → enter the 7-char EPFO code (e.g. TB/BGD/1234567). UANs of employees map against this establishment.", action: () => setActiveTab("establishments"), actionLabel: "Open Establishments" },
              { done: hasEsic, label: "Add your ESIC establishment with the employer code", guide: "Where: Establishments tab → Add Establishment → ESIC employer code (e.g. 31000123450000109). Employees earning ≤ ₹21,000/month gross must be ESIC-covered.", action: () => setActiveTab("establishments"), actionLabel: "Open Establishments" },
              { done: hasRates, label: "Configure statutory contribution rates (EPF 12%, EPS 8.33%, ESIC 0.75%/3.25%)", guide: "Where: Rules tab → set each rate and its effective date. Changing a rate notifies the Finance Head & Management automatically.", action: () => setActiveTab("rules"), actionLabel: "Open Rules" },
              { done: profileCount > 0, label: "Map employees' UAN / ESIC IP numbers", guide: "Where: Employees → open employee → Statutory Compliance section → enter UAN and ESIC IP. Without a UAN the ECR file skips the employee.", action: undefined, actionLabel: undefined },
              { done: false, label: "Assign salary templates & run payroll to generate the ECR", guide: "Where: Settings → Payroll → 'Assign to Employees' (bulk, common or individual CTC), then Payroll Console → Run Payroll → EPFO ECR / ESIC file.", action: undefined, actionLabel: undefined },
            ];
            const doneCount = steps.filter((s) => s.done).length;
            // One open at a time. -1 = "user collapsed everything"; null = auto.
            const autoOpen = doneCount === 0 ? 0 : null;
            const openIdx =
              guideOpenStep === null
                ? autoOpen
                : guideOpenStep < 0
                  ? null
                  : guideOpenStep;
            return (
              <div className="w-full overflow-hidden rounded-xl border border-indigo-200 bg-white shadow-sm">
                {/* The collapsible bar — the whole checklist hides behind it */}
                <button
                  type="button"
                  onClick={() => {
                    const next = !guideExpanded;
                    setGuideExpanded(next);
                    try {
                      localStorage.setItem("statutory_guide_expanded", next ? "1" : "0");
                    } catch {}
                  }}
                  aria-expanded={guideExpanded}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-indigo-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <ListChecks className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-indigo-900">
                      Guided Setup — get PF &amp; ESIC filing-ready
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {doneCount} of 5 steps done · tap to {guideExpanded ? "hide" : "show"} the checklist
                    </span>
                  </span>
                  {/* progress pips: green = step done */}
                  <span className="hidden shrink-0 items-center gap-1 sm:flex" aria-hidden>
                    {steps.map((s, i) => (
                      <span
                        key={i}
                        className={`h-1.5 w-4 rounded-full transition-colors ${
                          s.done ? "bg-emerald-500" : "bg-slate-200"
                        }`}
                      />
                    ))}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                      guideExpanded ? "rotate-180 text-indigo-600" : ""
                    }`}
                  />
                </button>
                {/* Collapsible body — same grid-rows trick as the step accordion */}
                <div
                  className={`grid transition-all duration-300 ease-in-out ${
                    guideExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="border-t border-slate-100 px-4 pb-3 pt-1.5">
                      <ol className="divide-y divide-slate-100">
                  {steps.map((s, i) => {
                    const isOpen = openIdx === i;
                    return (
                      <li key={i} className="py-1">
                        <div className="flex items-center gap-2.5">
                          {/* Row toggle: number circle + bold title + chevron */}
                          <button
                            type="button"
                            onClick={() => setGuideOpenStep(isOpen ? -1 : i)}
                            aria-expanded={isOpen}
                            className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                          >
                            <span
                              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-colors ${
                                s.done
                                  ? "bg-emerald-500 text-white"
                                  : isOpen
                                    ? "bg-indigo-600 text-white border border-indigo-600"
                                    : "bg-white text-slate-500 border border-slate-300 group-hover:border-indigo-300"
                              }`}
                            >
                              {s.done ? "✓" : i + 1}
                            </span>
                            <span
                              className={`min-w-0 flex-1 text-[13px] font-semibold leading-snug ${
                                s.done ? "text-emerald-800" : "text-slate-800 group-hover:text-indigo-900"
                              }`}
                            >
                              {s.label}
                            </span>
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-indigo-600 ${
                                isOpen ? "rotate-180 text-indigo-600" : ""
                              }`}
                            />
                          </button>
                          {/* "Open …" action stays on the row, outside the toggle */}
                          {s.action && !s.done && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                s.action?.();
                              }}
                              className="shrink-0 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                            >
                              {s.actionLabel}
                            </button>
                          )}
                        </div>
                        {/* Expands ONLY this step's instructions (smooth height) */}
                        <div
                          className={`grid transition-all duration-300 ease-in-out ${
                            isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                          }`}
                        >
                          <div className="overflow-hidden">
                            <p
                              className={`pb-2.5 pl-[34px] pr-1 text-xs leading-relaxed text-slate-500 ${
                                s.done ? "hidden" : ""
                              }`}
                            >
                              <span className="font-semibold text-slate-600">Where: </span>
                              {s.guide.replace(/^Where: /, "")}
                            </p>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                      </ol>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Tap a step to expand its instructions — only one stays open.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

      {/* ESTABLISHMENT SELECTOR & TABS — clean 2-row unified layout (zero wrapping/clipping) */}
      <div className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Building2 className="h-4 w-4 text-primary shrink-0" />
              <span>Establishment</span>
            </div>
            <Select value={selectedEstId} onValueChange={(val) => setSelectedEstId(val || "")}>
              <SelectTrigger className="h-9 min-w-[230px] max-w-[300px] whitespace-nowrap rounded-lg border-border bg-card text-xs font-medium">
                <SelectValue placeholder="Select Establishment" />
              </SelectTrigger>
              <SelectContent>
                {establishments?.map((est: any) => (
                  <SelectItem key={est.id} value={est.id}>
                    {est.name} ({est.epfoEstablishmentCode || "No EPFO Code"})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsEstModalOpen(true)}
              className="h-9 whitespace-nowrap rounded-lg text-xs font-semibold"
              title="Add a new PF/ESIC establishment"
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> New
            </Button>
          </div>

          <div className="flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5">
            <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Select value={selectedMonth} onValueChange={(val) => setSelectedMonth(val || "")}>
              <SelectTrigger className="h-7 w-[125px] border-none bg-transparent text-xs font-medium shadow-none focus:ring-0">
                <SelectValue placeholder="Month" />
              </SelectTrigger>
              <SelectContent>
                {[
                  "January", "February", "March", "April", "May", "June",
                  "July", "August", "September", "October", "November", "December",
                ].map((m, idx) => (
                  <SelectItem key={m} value={(idx + 1).toString()}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="h-4 w-px bg-border" />
            <Select value={selectedYear} onValueChange={(val) => setSelectedYear(val || "")}>
              <SelectTrigger className="h-7 w-[78px] border-none bg-transparent text-xs font-medium shadow-none focus:ring-0">
                <SelectValue placeholder="Year" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="2024">2024</SelectItem>
                <SelectItem value="2025">2025</SelectItem>
                <SelectItem value="2026">2026</SelectItem>
                <SelectItem value="2027">2027</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Full-width single-line tab bar — scrolls smoothly on small screens, zero clipping */}
        <div className="flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-border bg-muted/60 p-1">
          {(
            [
              { key: "overview", label: "Returns & Submissions" },
              { key: "challans", label: "Challans & Calc" },
              { key: "reports", label: "Reports" },
              { key: "establishments", label: `Establishments (${establishments?.length || 0})` },
              { key: "rules", label: "Rates & Rules" },
              { key: "uan-ip", label: "UAN / IP Profiles" },
              { key: "tds-194j", label: "194J / Form 16A" },
              { key: "reconciliation", label: "Reconciliation & Audit" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                activeTab === tab.key
                  ? "bg-card text-foreground shadow-sm ring-1 ring-border/60"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: OVERVIEW & RETURNS */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* ACTION TOOLBAR */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">
                Monthly Actions ({selectedMonth}/{selectedYear})
              </h3>
              <p className="text-xs text-slate-500">
                Run calculation snapshot, then download official files for portal upload.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="bg-white border-blue-200 text-blue-700 hover:bg-blue-50"
                onClick={() => calculateMutation.mutate()}
                disabled={calculateMutation.isPending || !selectedEstId}
              >
                {calculateMutation.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4 mr-2" />
                )}
                Calculate Snapshot
              </Button>

              <Button
                variant="outline"
                className="border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                onClick={async () => {
                  try {
                    const res = await payrollApi.getMonthlySalarySheet(Number(selectedMonth), Number(selectedYear));
                    const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv;charset=utf-8;" }));
                    const link = document.createElement("a");
                    link.href = url;
                    link.setAttribute("download", `salary_sheet_ecr_${String(selectedMonth).padStart(2, "0")}_${selectedYear}.csv`);
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    window.URL.revokeObjectURL(url);
                  } catch (err: any) {
                    let msg = "No payroll records found for this period. Please process payroll first.";
                    if (err.response?.data instanceof Blob) {
                      try {
                        const text = await err.response.data.text();
                        const parsed = JSON.parse(text);
                        if (parsed.message) msg = parsed.message;
                      } catch {}
                    } else if (err.response?.data?.message) {
                      msg = err.response.data.message;
                    }
                    alert(msg);
                  }
                }}
              >
                <FileSpreadsheet className="w-4 h-4 mr-2 text-primary" />
                ECR Salary Sheet (.csv)
              </Button>

              {/* STATUTORY REGISTER OF WAGES (EXCEL) — mirrors the business payroll template */}
              <Button
                variant="outline"
                className="border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                onClick={async () => {
                  try {
                    const res = await payrollApi.getSalaryRegisterXlsx(Number(selectedMonth), Number(selectedYear));
                    const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
                    const link = document.createElement("a");
                    const monthName = MONTH_LABELS[Number(selectedMonth) - 1] || selectedMonth;
                    link.href = url;
                    link.setAttribute("download", `Payroll_Register_${monthName}_${selectedYear}.xlsx`);
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    window.URL.revokeObjectURL(url);
                  } catch (err: any) {
                    let msg = "No payroll records found for this period. Please process payroll first.";
                    if (err.response?.data instanceof Blob) {
                      try {
                        const text = await err.response.data.text();
                        const parsed = JSON.parse(text);
                        if (parsed.message) msg = parsed.message;
                      } catch {}
                    } else if (err.response?.data?.message) {
                      msg = err.response.data.message;
                    }
                    alert(msg);
                  }
                }}
              >
                <FileSpreadsheet className="w-4 h-4 mr-2 text-primary" />
                Register (Excel)
              </Button>

              <Button
                variant="default"
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
                onClick={() => handleDownloadFile("PF")}
                disabled={!selectedEstId}
              >
                <Download className="w-4 h-4 mr-2" />
                Download EPFO ECR (.txt)
              </Button>

              <Button
                variant="default"
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => handleDownloadFile("ESI")}
                disabled={!selectedEstId}
              >
                <Download className="w-4 h-4 mr-2" />
                Download ESIC File (.csv)
              </Button>
            </div>
          </div>

          {/* RETURNS TABLE */}
          <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6">
              <CardTitle className="text-base font-semibold text-slate-800 flex items-center justify-between">
                <span>Filed & Pending Returns</span>
                <span className="text-xs font-normal text-slate-500">
                  {returns?.length || 0} Records Found
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>Month / Year</TableHead>
                    <TableHead>Establishment</TableHead>
                    <TableHead>Version</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Portal Ref / TRRN</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isReturnsLoading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-400">
                        <Loader2 className="w-6 h-6 mx-auto animate-spin mb-2" />
                        Loading returns...
                      </TableCell>
                    </TableRow>
                  ) : returns?.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-500">
                        No returns found for the selected year. Run "Calculate Snapshot" to begin.
                      </TableCell>
                    </TableRow>
                  ) : (
                    returns?.map((ret: any) => {
                      const latestSubmission = ret.submissions?.[ret.submissions.length - 1];
                      const latestChallan = ret.challans?.[ret.challans.length - 1];

                      return (
                        <TableRow key={ret.id}>
                          <TableCell className="font-semibold">
                            <span
                              className={`px-2 py-0.5 rounded text-xs ${
                                ret.type === "PF"
                                  ? "bg-indigo-50 text-indigo-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {ret.type === "PF" ? "EPFO ECR" : "ESIC Return"}
                            </span>
                          </TableCell>
                          <TableCell>
                            {new Date(ret.month).toLocaleDateString("en-IN", {
                              month: "short",
                              year: "numeric",
                            })}
                          </TableCell>
                          <TableCell className="text-slate-600">
                            {ret.establishment?.name}
                          </TableCell>
                          <TableCell className="text-slate-500">v{ret.version}</TableCell>
                          <TableCell>{getStatusBadge(ret.status)}</TableCell>
                          <TableCell className="text-xs text-slate-600 font-mono">
                            {latestChallan?.trrn ? (
                              <span className="text-blue-600 font-semibold">TRRN: {latestChallan.trrn}</span>
                            ) : latestSubmission?.portalReference ? (
                              <span>Ack: {latestSubmission.portalReference}</span>
                            ) : (
                              <span className="text-slate-400">Not submitted</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right space-x-2">
                            {/* Record Submission */}
                            {ret.status === "AWAITING_PORTAL_SUBMISSION" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-xs text-purple-700 border-purple-200 hover:bg-purple-50"
                                onClick={() => {
                                  setSelectedReturn(ret);
                                  setIsSubmitModalOpen(true);
                                }}
                              >
                                <Send className="w-3 h-3 mr-1" /> Record Submission
                              </Button>
                            )}

                            {/* Create Challan */}
                            {(ret.status === "PORTAL_ACCEPTED" || ret.status === "SUBMITTED") && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-xs text-blue-700 border-blue-200 hover:bg-blue-50"
                                onClick={() => {
                                  setSelectedReturn(ret);
                                  setIsChallanModalOpen(true);
                                }}
                              >
                                <CreditCard className="w-3 h-3 mr-1" /> Add Challan/TRRN
                              </Button>
                            )}

                            {/* Record Payment */}
                            {ret.status === "CHALLAN_GENERATED" && latestChallan && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                                onClick={() => {
                                  setSelectedChallan(latestChallan);
                                  setPaymentForm((prev) => ({
                                    ...prev,
                                    amount: Number(latestChallan.amount),
                                  }));
                                  setIsPaymentModalOpen(true);
                                }}
                              >
                                <CheckCircle2 className="w-3 h-3 mr-1" /> Record Payment
                              </Button>
                            )}
                            {/* Reconcile Return */}
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-xs text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                              onClick={() => {
                                setSelectedReturn(ret);
                                setIsReconcileModalOpen(true);
                              }}
                            >
                              <Scale className="w-3 h-3 mr-1" /> Reconcile
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 1.5: CHALLANS & CALCULATION (v3.10.0) */}
      {activeTab === "challans" && (() => {
        const preview = challanPreviewMutation.data as any;
        const pf = preview?.pf;
        const esic = preview?.esic;
        const inr = (n: number | null | undefined) =>
          n === null || n === undefined ? "—" : `₹${Number(n).toLocaleString("en-IN")}`;
        const monthLabel = new Date(parseInt(selectedYear), parseInt(selectedMonth) - 1, 1).toLocaleDateString(
          "en-IN",
          { month: "long", year: "numeric" }
        );

        return (
          <div className="space-y-6">
            {/* v3.18.0 — EMPLOYER CHALLAN WORKBOOKS (Excel downloads) */}
            <div className={twoCol}>
              <SectionCard
                title="PF Challan"
                subtitle={`${monthLabel} · ${selectedEstName || "no establishment selected"}`}
                icon={Building2}
              >
                <p className="text-xs leading-relaxed text-slate-500">
                  EE 12% + ER 12% + EPS 8.33% + EDLI + admin — remittance summary + ECR rows, keyed to
                  this month's payroll. Use the establishment selector above to scope the workbook.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    className={btn.outline}
                    onClick={() => downloadChallanWorkbook("pf")}
                    disabled={challanDownloading !== null}
                  >
                    {challanDownloading === "pf" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
                    )}
                    PF Challan (Excel)
                  </button>
                  <span className="text-[11px] text-slate-400">PF-Challan-{MONTH_LABELS[parseInt(selectedMonth) - 1]}-{selectedYear}.xlsx</span>
                </div>
              </SectionCard>

              <SectionCard
                title="ESIC Challan"
                subtitle={`${monthLabel} · ${selectedEstName || "no establishment selected"}`}
                icon={ShieldCheck}
              >
                <p className="text-xs leading-relaxed text-slate-500">
                  EE 0.75% + ER 3.25% of gross ≤ ₹21,000 — contribution summary for every insured person
                  on payroll this month.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    className={btn.outline}
                    onClick={() => downloadChallanWorkbook("esi")}
                    disabled={challanDownloading !== null}
                  >
                    {challanDownloading === "esi" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    )}
                    ESIC Challan (Excel)
                  </button>
                  <span className="text-[11px] text-slate-400">ESIC-Challan-{MONTH_LABELS[parseInt(selectedMonth) - 1]}-{selectedYear}.xlsx</span>
                </div>
              </SectionCard>
            </div>

            {/* GENERATE BAR */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">
                  Filing-Ready Challans ({monthLabel})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  A/c-wise EPFO challan and ESIC challan computed from this month's payroll — key these
                  amounts straight into the EPFO / ESIC portal payment screens.
                </p>
              </div>
              <Button
                variant="default"
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
                onClick={() => challanPreviewMutation.mutate()}
                disabled={challanPreviewMutation.isPending || !selectedEstId}
              >
                {challanPreviewMutation.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <ReceiptText className="w-4 h-4 mr-2" />
                )}
                Generate Challan Preview
              </Button>
            </div>

            {!preview ? (
              <Card className="rounded-xl border border-slate-200 shadow-sm">
                <CardContent className="py-14 text-center">
                  <ReceiptText className="w-10 h-10 mx-auto text-slate-300 mb-3" />
                  <p className="text-sm text-slate-500 font-medium">No challan generated yet</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    Pick the month and establishment above, then click "Generate Challan Preview". The
                    breakdown reuses the exact same calculators as the official ECR files, so the challan
                    always matches what you upload.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* PF CHALLAN */}
                <Card className="rounded-xl border border-indigo-200 overflow-hidden shadow-sm">
                  <CardHeader className="bg-indigo-50/60 border-b border-indigo-100 py-4 px-6 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-indigo-950 flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-indigo-600" /> EPFO Challan — A/c-wise Breakup
                      </CardTitle>
                      <p className="text-xs text-indigo-700/70 mt-0.5">
                        {pf?.establishmentName} · Code {pf?.establishmentCode || "—"}
                        {pf?.extensionCode ? ` · Ext ${pf.extensionCode}` : ""} · {pf?.memberCount} members
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge className="bg-white text-indigo-800 border-indigo-200 border">
                        <Clock className="w-3 h-3 mr-1" /> Due {pf?.dueDate ? new Date(pf.dueDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                      </Badge>
                      <button
                        type="button"
                        className={EXPORT_EXCEL_OUTLINE_BTN}
                        onClick={() =>
                          downloadCsv(`EPFO_challan_${selectedMonth}_${selectedYear}.csv`, [
                            ["EPFO Challan (A/c-wise breakup)", pf?.establishmentName || ""],
                            ["Establishment Code", pf?.establishmentCode || ""],
                            ["Month", `${selectedMonth}/${selectedYear}`],
                            ["Due Date", pf?.dueDate || ""],
                            ["Members", pf?.memberCount ?? 0],
                            [],
                            ["A/c No", "Description", "Calculation Basis", "Amount (INR)"],
                            ...(pf?.accounts || []).map((a: any) => [a.accountNo, a.label, a.basis, a.amount]),
                            ["", "", "Total Remittance", pf?.grandTotal ?? 0],
                          ])
                        }
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
                      </button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        onClick={() => window.print()}
                      >
                        <Printer className="w-3.5 h-3.5 mr-1" /> Print
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/60">
                          <TableHead className="w-24">A/c No</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead>Calculation Basis</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(pf?.accounts || []).map((a: any) => (
                          <TableRow key={a.accountNo}>
                            <TableCell className="font-mono text-xs font-bold text-indigo-700">{a.accountNo}</TableCell>
                            <TableCell className="font-medium text-slate-800">{a.label}</TableCell>
                            <TableCell className="text-xs text-slate-500">{a.basis}</TableCell>
                            <TableCell className="text-right font-mono font-semibold text-slate-900">{inr(a.amount)}</TableCell>
                          </TableRow>
                        ))}
                        <TableRow className="bg-indigo-50/50 border-t-2 border-indigo-200">
                          <TableCell colSpan={3} className="font-bold text-indigo-950">
                            Total Remittance ({pf?.memberCount} members
                            {pf?.excludedCount > 0 ? `, ${pf.excludedCount} excluded — see notes below` : ""})
                          </TableCell>
                          <TableCell className="text-right font-bold text-indigo-950 font-mono">{inr(pf?.grandTotal)}</TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                    {pf?.excludedCount > 0 && (
                      <div className="px-6 py-3 bg-amber-50 border-t border-amber-100 text-xs text-amber-800">
                        <AlertCircle className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                        {pf.excludedCount} employee(s) are not in this challan — no UAN configured. Add UANs
                        under Employees → Statutory Compliance, then regenerate.
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* ESIC CHALLAN */}
                <Card className="rounded-xl border border-emerald-200 overflow-hidden shadow-sm">
                  <CardHeader className="bg-emerald-50/60 border-b border-emerald-100 py-4 px-6 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-emerald-950 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" /> ESIC Challan — Contribution Summary
                      </CardTitle>
                      <p className="text-xs text-emerald-700/70 mt-0.5">
                        {esic?.establishmentName} · Employer Code {esic?.employerCode || "—"} · {esic?.ipCount} insured
                        persons · Total wages {inr(esic?.totalWages)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge className="bg-white text-emerald-800 border border-emerald-200">
                        <Clock className="w-3 h-3 mr-1" /> Due {esic?.dueDate ? new Date(esic.dueDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                      </Badge>
                      <button
                        type="button"
                        className={EXPORT_EXCEL_OUTLINE_BTN}
                        onClick={() =>
                          downloadCsv(`ESIC_challan_${selectedMonth}_${selectedYear}.csv`, [
                            ["ESIC Challan (contribution summary)", esic?.establishmentName || ""],
                            ["Employer Code", esic?.employerCode || ""],
                            ["Month", `${selectedMonth}/${selectedYear}`],
                            ["Due Date", esic?.dueDate || ""],
                            ["Insured Persons", esic?.ipCount ?? 0],
                            ["Total Monthly Wages", esic?.totalWages ?? 0],
                            [],
                            ["Component", "Amount (INR)"],
                            ...(esic?.lines || []).map((l: any) => [l.label, l.amount]),
                            ["Total Contribution", esic?.grandTotal ?? 0],
                          ])
                        }
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
                      </button>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/60">
                          <TableHead>Component</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(esic?.lines || []).map((l: any) => (
                          <TableRow key={l.label}>
                            <TableCell className="font-medium text-slate-800">{l.label}</TableCell>
                            <TableCell className="text-right font-mono font-semibold text-slate-900">{inr(l.amount)}</TableCell>
                          </TableRow>
                        ))}
                        <TableRow className="bg-emerald-50/50 border-t-2 border-emerald-200">
                          <TableCell className="font-bold text-emerald-950">
                            Total Contribution
                            {esic?.excludedCount > 0 ? ` (${esic.excludedCount} excluded — gross above ₹21,000 ceiling or no IP number)` : ""}
                          </TableCell>
                          <TableCell className="text-right font-bold text-emerald-950 font-mono">{inr(esic?.grandTotal)}</TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                {/* PER-EMPLOYEE CALCULATION DETAILS */}
                <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                  <CardHeader className="bg-white border-b border-slate-100 py-4 px-6 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-semibold text-slate-800">
                        Employee Calculation Details — how every rupee was computed
                      </CardTitle>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Same engine as the official ECR files. Wage heads, rates, caps and exemption notes for each employee.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={EXPORT_EXCEL_OUTLINE_BTN}
                        onClick={() =>
                          downloadCsv(`PF_calculation_details_${selectedMonth}_${selectedYear}.csv`, [
                            ["Emp Code", "Name", "UAN", "Gross ₹", "Basic ₹", "EPF Wage ₹", "EPS Wage ₹", "EDLI Wage ₹", "EE 12% ₹", "EPS 8.33% ₹", "ER Diff ₹", "EDLI ₹", "Notes"],
                            ...(pf?.members || [])
                              .filter((m: any) => m.included)
                              .map((m: any) => [
                                m.employeeCode || "", m.name, m.uan || "", m.grossSalary, m.basicPay, m.epfWage, m.epsWage, m.edliWage,
                                m.eeEpfShare, m.erEpsShare, m.erEpfDiff, m.edliCharge, (m.notes || []).join("; "),
                              ]),
                          ])
                        }
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" /> PF CSV
                      </button>
                      <button
                        type="button"
                        className={EXPORT_EXCEL_OUTLINE_BTN}
                        onClick={() =>
                          downloadCsv(`ESIC_calculation_details_${selectedMonth}_${selectedYear}.csv`, [
                            ["Emp Code", "Name", "IP Number", "Gross ₹", "ESIC Wage ₹", "EE 0.75% ₹", "ER 3.25% ₹", "Included", "Notes"],
                            ...(esic?.members || []).map((m: any) => [
                              m.employeeCode || "", m.name, m.ipNumber || "", m.grossSalary, m.esicWage ?? "",
                              m.eeContribution ?? "", m.erContribution ?? "", m.included ? "Yes" : "No", (m.notes || []).join("; "),
                            ]),
                          ])
                        }
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" /> ESIC CSV
                      </button>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 space-y-6">
                    {/* PF TABLE */}
                    <div>
                      <div className="px-6 py-2 bg-indigo-50/40 text-xs font-bold text-indigo-800 uppercase tracking-wide">
                        EPF — per member
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Employee</TableHead>
                            <TableHead>UAN</TableHead>
                            <TableHead className="text-right">Gross</TableHead>
                            <TableHead className="text-right">PF Wage</TableHead>
                            <TableHead className="text-right">EE 12%</TableHead>
                            <TableHead className="text-right">EPS 8.33%</TableHead>
                            <TableHead className="text-right">ER Diff</TableHead>
                            <TableHead className="text-right">EDLI</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(pf?.members || [])
                            .filter((m: any) => m.included)
                            .map((m: any, i: number) => (
                              <TableRow key={`pf-${i}`}>
                                <TableCell>
                                  <span className="font-medium text-slate-800">{m.name}</span>
                                  {m.employeeCode && <span className="text-xs text-slate-400 ml-1">({m.employeeCode})</span>}
                                </TableCell>
                                <TableCell className="font-mono text-xs">{m.uan}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{inr(m.grossSalary)}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{inr(m.epfWage)}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{inr(m.eeEpfShare)}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{inr(m.erEpsShare)}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{inr(m.erEpfDiff)}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{inr(m.edliCharge)}</TableCell>
                                <TableCell className="text-xs text-slate-500 max-w-[180px]">
                                  {(m.notes || []).join("; ") || "—"}
                                </TableCell>
                              </TableRow>
                            ))}
                          {(pf?.members || []).filter((m: any) => m.included).length === 0 && (
                            <TableRow>
                              <TableCell colSpan={9} className="text-center py-6 text-slate-400 text-sm">
                                No members with UAN found for this month.
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                    {/* ESIC TABLE */}
                    <div>
                      <div className="px-6 py-2 bg-emerald-50/40 text-xs font-bold text-emerald-800 uppercase tracking-wide">
                        ESIC — per insured person
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Employee</TableHead>
                            <TableHead>IP Number</TableHead>
                            <TableHead className="text-right">Gross</TableHead>
                            <TableHead className="text-right">ESIC Wage</TableHead>
                            <TableHead className="text-right">EE 0.75%</TableHead>
                            <TableHead className="text-right">ER 3.25%</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(esic?.members || []).map((m: any, i: number) => (
                            <TableRow key={`esic-${i}`}>
                              <TableCell>
                                <span className="font-medium text-slate-800">{m.name}</span>
                                {m.employeeCode && <span className="text-xs text-slate-400 ml-1">({m.employeeCode})</span>}
                              </TableCell>
                              <TableCell className="font-mono text-xs">{m.ipNumber || "—"}</TableCell>
                              <TableCell className="text-right font-mono text-xs">{inr(m.grossSalary)}</TableCell>
                              <TableCell className="text-right font-mono text-xs">{inr(m.esicWage)}</TableCell>
                              <TableCell className="text-right font-mono text-xs">{inr(m.eeContribution)}</TableCell>
                              <TableCell className="text-right font-mono text-xs">{inr(m.erContribution)}</TableCell>
                              <TableCell>
                                {m.included ? (
                                  <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">Filed</Badge>
                                ) : (
                                  <Badge className="bg-slate-100 text-slate-600 border-slate-200">Excluded</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-slate-500 max-w-[200px]">
                                {(m.notes || []).join("; ") || "—"}
                              </TableCell>
                            </TableRow>
                          ))}
                          {(esic?.members || []).length === 0 && (
                            <TableRow>
                              <TableCell colSpan={8} className="text-center py-6 text-slate-400 text-sm">
                                No ESIC members found for this month.
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>

                {/* RULES USED */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  <span className="font-semibold text-slate-800">Rules applied this month: </span>
                  PF wage ceiling ₹25,000 (w.e.f. 17 Sep 2026) · EPS max ₹2,083/member ·
                  EDLI {((preview?.rates?.EDLI ?? 0.005) * 100).toFixed(2)}% · EPF Admin {(preview?.rates?.EPF_ADMIN ?? 0.005) * 100}% (min ₹500) ·
                  ESIC ceiling ₹21,000 gross (₹25,000 for PwD) · ESIC employee share exempt if daily wage ≤ ₹176.
                  Contribution for a month is due by the 15th of the following month.
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* TAB 1.7: STATUTORY REPORTS (v3.11.0) — audience-grouped */}
      {activeTab === "reports" && (() => {
        const year = parseInt(selectedYear);
        const { data: summary, isLoading, refetch } = useQuery({
          queryKey: ["statutoryReportsSummary", selectedEstId, year],
          queryFn: () => payrollApi.statutoryReportsSummary({ establishmentId: selectedEstId, year }),
          enabled: !!selectedEstId,
        });
        const inr = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
        const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">Statutory Reports — {year}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Grouped for their audience — <b>Management</b>: who is covered (employee counts);
                  <b> Finance</b>: what was contributed (EE/ER financials); <b>Operations</b>: filing follow-up (challan due dates).
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => refetch()}>
                <RefreshCw className="w-3.5 h-3.5 mr-1" /> Refresh
              </Button>
            </div>
            {!summary ? (
              <Card className="rounded-xl border border-slate-200 shadow-sm">
                <CardContent className="py-12 text-center text-sm text-slate-400">
                  {isLoading ? <Loader2 className="w-6 h-6 mx-auto animate-spin mb-2" /> : "No report data. Run payroll + statutory calculation snapshots first."}
                </CardContent>
              </Card>
            ) : (
              <>
                {/* MANAGEMENT VIEW — coverage */}
                <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                  <CardHeader className="bg-white border-b border-slate-100 py-4 px-6">
                    <CardTitle className="text-base font-semibold text-slate-800">
                      Management — Employee Coverage ({summary.establishmentName})
                    </CardTitle>
                    <p className="text-xs text-slate-500">Number of employees covered under PF and ESIC per month.</p>
                  </CardHeader>
                  <CardContent className="p-0 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/60">
                          <TableHead>Month</TableHead>
                          <TableHead className="text-right">PF Members</TableHead>
                          <TableHead className="text-right">ESIC Insured Persons</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.months.filter((m: any) => m.pf.members > 0 || m.esic.members > 0).map((m: any) => (
                          <TableRow key={m.month}>
                            <TableCell className="font-medium">{M[m.month - 1]}</TableCell>
                            <TableCell className="text-right font-mono">{m.pf.members}</TableCell>
                            <TableCell className="text-right font-mono">{m.esic.members}</TableCell>
                          </TableRow>
                        ))}
                        {summary.months.every((m: any) => m.pf.members === 0 && m.esic.members === 0) && (
                          <TableRow><TableCell colSpan={3} className="text-center py-6 text-slate-400 text-sm">No statutory snapshots recorded for {year} yet.</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
                {/* FINANCE VIEW — contributions */}
                <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                  <CardHeader className="bg-white border-b border-slate-100 py-4 px-6">
                    <CardTitle className="text-base font-semibold text-slate-800">Finance — Monthly Contributions (EE vs ER)</CardTitle>
                    <p className="text-xs text-slate-500">
                      Year totals: PF EE {inr(summary.totals.pfEe)} · PF ER {inr(summary.totals.pfEr)} · EDLI {inr(summary.totals.edli)} · ESIC EE {inr(summary.totals.esicEe)} · ESIC ER {inr(summary.totals.esicEr)}
                    </p>
                  </CardHeader>
                  <CardContent className="p-0 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/60">
                          <TableHead>Month</TableHead>
                          <TableHead className="text-right">PF Employee (EE)</TableHead>
                          <TableHead className="text-right">PF Employer (ER)</TableHead>
                          <TableHead className="text-right">EDLI</TableHead>
                          <TableHead className="text-right">ESIC EE</TableHead>
                          <TableHead className="text-right">ESIC ER</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.months.filter((m: any) => m.pf.ee > 0 || m.esic.ee > 0).map((m: any) => (
                          <TableRow key={m.month}>
                            <TableCell className="font-medium">{M[m.month - 1]}</TableCell>
                            <TableCell className="text-right font-mono">{inr(m.pf.ee)}</TableCell>
                            <TableCell className="text-right font-mono">{inr(m.pf.er)}</TableCell>
                            <TableCell className="text-right font-mono">{inr(m.pf.edli)}</TableCell>
                            <TableCell className="text-right font-mono">{inr(m.esic.ee)}</TableCell>
                            <TableCell className="text-right font-mono">{inr(m.esic.er)}</TableCell>
                          </TableRow>
                        ))}
                        {summary.months.every((m: any) => m.pf.ee === 0 && m.esic.ee === 0) && (
                          <TableRow><TableCell colSpan={6} className="text-center py-6 text-slate-400 text-sm">No contribution snapshots recorded for {year} yet.</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  <b>Operations view:</b> filing deadlines and challan status live in the{" "}
                  <button className="text-indigo-700 underline" onClick={() => setActiveTab("overview")}>Returns & Submissions</button> and{" "}
                  <button className="text-indigo-700 underline" onClick={() => setActiveTab("challans")}>Challans & Calc</button> tabs (due date: 15th of the following month).
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* TAB 2: ESTABLISHMENTS — hidden behind the plan matrix gate when the
          "Advanced Payroll" module isn't enabled for the tenant's plan */}
      {activeTab === "establishments" && (estError as any)?.response?.status === 403 && (
        <Card className="rounded-xl border border-amber-200 bg-amber-50/40 shadow-sm">
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-amber-800">
              Statutory establishment administration is not included in your current plan
            </p>
            <p className="text-xs text-amber-700/90 mt-1.5 leading-relaxed">
              {(estError as any)?.response?.data?.message ||
                'This feature requires the "Advanced Payroll" module, which is not enabled for your plan.'}{" "}
              Your HR admin can request it from the plan entitlement matrix (Super Admin console) — statutory returns, challans and calculations keep working; only multi-establishment administration is gated.
            </p>
          </CardContent>
        </Card>
      )}

      {activeTab === "establishments" && (estError as any)?.response?.status !== 403 && (
        <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <CardHeader className="bg-white border-b border-slate-100 py-4 px-6 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base font-semibold text-slate-800">
                Registered Establishments
              </CardTitle>
              <p className="text-xs text-slate-500">
                Manage multi-establishment registrations under your company.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setEditingEst(null);
                setEstForm({ name: "", epfoEstablishmentCode: "", epfoExtension: "", esicEmployerCode: "" });
                setIsEstModalOpen(true);
              }}
            >
              <Plus className="w-4 h-4 mr-1" /> Add Establishment
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Establishment Name</TableHead>
                  <TableHead>EPFO Establishment Code</TableHead>
                  <TableHead>EPFO Extension</TableHead>
                  <TableHead>ESIC Employer Code</TableHead>
                  <TableHead>Employees</TableHead>
                  <TableHead>Returns Filed</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {establishments?.map((est: any) => (
                  <TableRow key={est.id}>
                    <TableCell className="font-semibold text-slate-800">{est.name}</TableCell>
                    <TableCell className="font-mono text-sm">{est.epfoEstablishmentCode || "-"}</TableCell>
                    <TableCell className="font-mono text-sm">{est.epfoExtension || "-"}</TableCell>
                    <TableCell className="font-mono text-sm">{est.esicEmployerCode || "-"}</TableCell>
                    <TableCell>{est._count?.employeeProfiles || 0}</TableCell>
                    <TableCell>{est._count?.returns || 0}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setEditingEst(est);
                            setEstForm({
                              name: est.name || "",
                              epfoEstablishmentCode: est.epfoEstablishmentCode || "",
                              epfoExtension: est.epfoExtension || "",
                              esicEmployerCode: est.esicEmployerCode || "",
                            });
                            setIsEstModalOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                          disabled={deleteEstMutation.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete establishment "${est.name}"? This cannot be undone. Establishments with linked employee statutory profiles must be reassigned first.`,
                              )
                            ) {
                              deleteEstMutation.mutate(est.id);
                            }
                          }}
                        >
                          {deleteEstMutation.isPending && deleteEstMutation.variables === est.id ? "Deleting…" : "Delete"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: STATUTORY RATES & RULES — v3.51.0 EDITOR */}
      {activeTab === "rules" && (
        <div className="space-y-6">
          {/* EDITOR — establishment-driven, upsert-backed */}
          <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold text-slate-800">
                  Statutory Rules Editor — {establishments?.find((e: any) => e.id === selectedEstId)?.name || "Select an establishment"}
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Rates are stored per establishment with effective dates. When an official government notification changes a rate, add the new effective-dated row — the engine always uses the rule valid for the wage period.
                </p>
              </div>
              <Button
                size="sm"
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs h-9"
                disabled={!selectedEstId}
                onClick={() => {
                  setEditingRuleId(null);
                  setRuleForm({
                    category: "EPF",
                    ratePercent: "12",
                    effectiveFrom: new Date().toISOString().split("T")[0],
                    effectiveTo: "",
                  });
                  setRuleModalOpen(true);
                }}
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Rule
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {!selectedEstId ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Pick an establishment above to view and edit its statutory rules.
                </div>
              ) : isRulesLoading ? (
                <div className="p-8 text-center text-indigo-500">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto" />
                </div>
              ) : !rules || rules.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No custom rules yet for this establishment — the engine falls back to the statutory defaults below. Add a rule to override a rate.
                </div>
              ) : (
                <Table>
                  <TableHeader className="bg-slate-50 text-xs">
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead>Rate</TableHead>
                      <TableHead>Effective From</TableHead>
                      <TableHead>Effective To</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {(rules as any[]).slice().sort((a: any, b: any) => a.category.localeCompare(b.category) || new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime()).map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-semibold text-slate-900">{r.category}</TableCell>
                        <TableCell className="font-mono">{(Number(r.rate) * 100).toFixed(2)}%</TableCell>
                        <TableCell>{new Date(r.effectiveFrom).toLocaleDateString("en-IN")}</TableCell>
                        <TableCell>{r.effectiveTo ? new Date(r.effectiveTo).toLocaleDateString("en-IN") : <span className="text-slate-400">Open-ended</span>}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7"
                            title="Load into the editor and save a new effective-dated revision"
                            onClick={() => {
                              setEditingRuleId(r.id);
                              setRuleForm({
                                category: r.category,
                                ratePercent: String(Number(r.rate) * 100),
                                effectiveFrom: new Date(r.effectiveFrom).toISOString().split("T")[0],
                                effectiveTo: r.effectiveTo ? new Date(r.effectiveTo).toISOString().split("T")[0] : "",
                              });
                              setRuleModalOpen(true);
                            }}
                          >
                            Edit
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* REFERENCE — statutory defaults */}
          <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6">
              <CardTitle className="text-base font-semibold text-slate-800">
                Statutory Default Rates (Indian Labour Standards)
              </CardTitle>
              <p className="text-xs text-slate-500">
                Reference values used when an establishment has no overriding rule for the wage period.
              </p>
            </CardHeader>
            <CardContent className="p-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100">
                  <span className="text-xs font-semibold text-indigo-700 uppercase">EPF (Employee Share)</span>
                  <div className="text-2xl font-bold text-indigo-950 mt-1">12.00%</div>
                  <p className="text-xs text-slate-500 mt-1">Capped at ₹25,000 monthly wage ceiling (₹3,000 max) — revised w.e.f. 17 Sep 2026</p>
                </div>

                <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100">
                  <span className="text-xs font-semibold text-indigo-700 uppercase">EPS (Pension - Employer)</span>
                  <div className="text-2xl font-bold text-indigo-950 mt-1">8.33%</div>
                  <p className="text-xs text-slate-500 mt-1">Capped at ₹2,083 max (Zero for age &gt;= 58)</p>
                </div>

                <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100">
                  <span className="text-xs font-semibold text-indigo-700 uppercase">EDLI (Insurance - Employer)</span>
                  <div className="text-2xl font-bold text-indigo-950 mt-1">0.50%</div>
                  <p className="text-xs text-slate-500 mt-1">Capped at ₹125 max (0.5% of ₹25,000)</p>
                </div>

                <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100">
                  <span className="text-xs font-semibold text-indigo-700 uppercase">EPF Admin Charges</span>
                  <div className="text-2xl font-bold text-indigo-950 mt-1">0.50%</div>
                  <p className="text-xs text-slate-500 mt-1">Minimum ₹500 per month per establishment</p>
                </div>

                <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100">
                  <span className="text-xs font-semibold text-emerald-700 uppercase">ESIC (Employee Share)</span>
                  <div className="text-2xl font-bold text-emerald-950 mt-1">0.75%</div>
                  <p className="text-xs text-slate-500 mt-1">Ceiling ₹21,000/mo (Exempt if daily wage &lt;= ₹176)</p>
                </div>

                <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100">
                  <span className="text-xs font-semibold text-emerald-700 uppercase">ESIC (Employer Share)</span>
                  <div className="text-2xl font-bold text-emerald-950 mt-1">3.25%</div>
                  <p className="text-xs text-slate-500 mt-1">Applied on Gross wages of eligible employees</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* v3.51.0 — RULE ADD/EDIT MODAL */}
          <Dialog open={ruleModalOpen} onOpenChange={setRuleModalOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base">
                  {editingRuleId ? "Revise Statutory Rule" : "Add Statutory Rule"}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-2 text-xs">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Category</label>
                  <select
                    className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                    value={ruleForm.category}
                    onChange={(e) => setRuleForm({ ...ruleForm, category: e.target.value })}
                  >
                    {["EPF", "EPS", "EDLI", "EPF_ADMIN", "ESI_EE", "ESI_ER", "PT", "LWF", "OTHER"].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Rate (%) — e.g. 12 or 8.33</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={ruleForm.ratePercent}
                    onChange={(e) => setRuleForm({ ...ruleForm, ratePercent: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Effective From</label>
                    <Input
                      type="date"
                      value={ruleForm.effectiveFrom}
                      onChange={(e) => setRuleForm({ ...ruleForm, effectiveFrom: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Effective To (optional)</label>
                    <Input
                      type="date"
                      value={ruleForm.effectiveTo}
                      onChange={(e) => setRuleForm({ ...ruleForm, effectiveTo: e.target.value })}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Saving with the same category + effective-from updates that row; a new effective-from creates a new dated revision (old history is preserved for audits).
                </p>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setRuleModalOpen(false)}>Cancel</Button>
                <Button
                  className="bg-indigo-600 hover:bg-indigo-700 text-white"
                  disabled={
                    upsertRuleMutation.isPending ||
                    !ruleForm.ratePercent ||
                    !ruleForm.effectiveFrom ||
                    Number(ruleForm.ratePercent) < 0 ||
                    Number(ruleForm.ratePercent) > 100
                  }
                  onClick={() =>
                    upsertRuleMutation.mutate({
                      establishmentId: selectedEstId,
                      category: ruleForm.category,
                      rate: Number(ruleForm.ratePercent) / 100,
                      effectiveFrom: new Date(ruleForm.effectiveFrom).toISOString(),
                      effectiveTo: ruleForm.effectiveTo
                        ? new Date(ruleForm.effectiveTo).toISOString()
                        : undefined,
                    })
                  }
                >
                  {upsertRuleMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <CheckCircle2 className="w-4 h-4 mr-1" />}
                  Save Rule
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* TAB: UAN / IP PROFILE MAPPING (v3.51.0) */}
      {activeTab === "uan-ip" && (
        <div className="space-y-6">
          <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6 flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold text-slate-800">
                  Employee UAN / ESIC IP Profile Mapping — {establishments?.find((e: any) => e.id === selectedEstId)?.name || "Select an establishment"}
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Map each covered employee's EPFO Universal Account Number (UAN) and ESIC Insurance Number (IP). These identifiers flow into ECR / ESIC returns and challans.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  placeholder="Search employee / code…"
                  value={uanSearch}
                  onChange={(e) => setUanSearch(e.target.value)}
                  className="h-9 w-48 text-xs"
                />
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {!selectedEstId ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Pick an establishment above to manage its employee UAN / IP profiles.
                </div>
              ) : isProfilesLoading ? (
                <div className="p-8 text-center text-indigo-500">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto" />
                </div>
              ) : !statProfiles || (statProfiles as any[]).length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No statutory employee profiles recorded for this establishment yet. Employees appear here after their first covered wage month, or add them from the employee's payroll page.
                </div>
              ) : (
                <Table>
                  <TableHeader className="bg-slate-50 text-xs">
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>EPFO UAN</TableHead>
                      <TableHead>ESIC IP Number</TableHead>
                      <TableHead>Effective From</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {(statProfiles as any[])
                      .filter((p: any) => {
                        const q = uanSearch.trim().toLowerCase();
                        if (!q) return true;
                        const emp = p.employee || {};
                        return `${emp.firstName || ""} ${emp.lastName || ""} ${emp.employeeCode || ""}`.toLowerCase().includes(q);
                      })
                      .map((p: any) => {
                        const draft =
                          uanDrafts[p.id] ?? {
                            epfoUan: p.epfoUan || "",
                            esicIpNumber: p.esicIpNumber || "",
                          };
                        const dirty =
                          draft.epfoUan !== (p.epfoUan || "") ||
                          draft.esicIpNumber !== (p.esicIpNumber || "");
                        return (
                          <TableRow key={p.id}>
                            <TableCell>
                              <span className="font-semibold text-slate-900">
                                {p.employee?.firstName} {p.employee?.lastName}
                              </span>
                              <span className="block text-[11px] text-slate-500">
                                {p.employee?.employeeCode || ""}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Input
                                className="h-8 w-40 text-xs font-mono"
                                placeholder="12-digit UAN"
                                maxLength={12}
                                value={draft.epfoUan}
                                onChange={(e) =>
                                  setUanDrafts({ ...uanDrafts, [p.id]: { ...draft, epfoUan: e.target.value.replace(/\D/g, "") } })
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                className="h-8 w-40 text-xs font-mono"
                                placeholder="ESIC IP number"
                                value={draft.esicIpNumber}
                                onChange={(e) =>
                                  setUanDrafts({ ...uanDrafts, [p.id]: { ...draft, esicIpNumber: e.target.value } })
                                }
                              />
                            </TableCell>
                            <TableCell className="text-slate-600">
                              {p.effectiveFrom ? new Date(p.effectiveFrom).toLocaleDateString("en-IN") : "—"}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                className={`h-8 text-xs text-white ${dirty ? "bg-indigo-600 hover:bg-indigo-700" : "bg-slate-300"}`}
                                disabled={!dirty || upsertProfileMutation.isPending}
                                onClick={() =>
                                  upsertProfileMutation.mutate({
                                    employeeId: p.employeeId,
                                    establishmentId: selectedEstId,
                                    epfoUan: draft.epfoUan || undefined,
                                    esicIpNumber: draft.esicIpNumber || undefined,
                                    effectiveFrom: p.effectiveFrom
                                      ? new Date(p.effectiveFrom).toISOString()
                                      : undefined,
                                  })
                                }
                              >
                                {upsertProfileMutation.isPending ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                )}
                                Save
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB: SECTION 194J TDS & FORM 16A (v3.51.0) */}
      {activeTab === "tds-194j" && (
        <div className="space-y-6">
          <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6">
              <CardTitle className="text-base font-semibold text-slate-800">
                Section 194J — Professional / Technical Fees ({MONTH_LABELS[Number(selectedMonth) - 1] || selectedMonth} {selectedYear})
              </CardTitle>
              <p className="text-xs text-slate-500">
                Consultant & professional-fee payouts with TDS deducted under Section 194J (10%). Generate a quarterly Form 16A certificate for any consultant below.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {isPayoutsLoading ? (
                <div className="p-8 text-center text-indigo-500">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto" />
                </div>
              ) : !payouts194j || (payouts194j as any).records?.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No 194J consultant payouts recorded for this month. Consultants appear here after their payroll record is processed with TDS section 194J / worker type CONSULTANT.
                </div>
              ) : (
                <>
                  {/* Summary strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 border-b border-slate-100">
                    <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-100">
                      <p className="text-[10px] font-semibold text-indigo-700 uppercase">Consultants</p>
                      <p className="text-xl font-bold text-indigo-950 tabular-nums">{(payouts194j as any).totalConsultants}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-[10px] font-semibold text-slate-600 uppercase">Gross Professional Fees</p>
                      <p className="text-xl font-bold text-slate-900 tabular-nums">₹{(payouts194j as any).totalGrossProfessionalFees?.toLocaleString("en-IN")}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-rose-50/60 border border-rose-100">
                      <p className="text-[10px] font-semibold text-rose-700 uppercase">TDS 194J Deducted</p>
                      <p className="text-xl font-bold text-rose-900 tabular-nums">₹{(payouts194j as any).totalTds194jDeducted?.toLocaleString("en-IN")}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
                      <p className="text-[10px] font-semibold text-emerald-700 uppercase">Net Payout</p>
                      <p className="text-xl font-bold text-emerald-900 tabular-nums">₹{(payouts194j as any).totalNetPayout?.toLocaleString("en-IN")}</p>
                    </div>
                  </div>
                  <Table>
                    <TableHeader className="bg-slate-50 text-xs">
                      <TableRow>
                        <TableHead>Consultant</TableHead>
                        <TableHead>PAN</TableHead>
                        <TableHead className="text-right">Professional Fees</TableHead>
                        <TableHead className="text-right">TDS Deducted</TableHead>
                        <TableHead className="text-right">Net Paid</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Form 16A</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="text-xs">
                      {(payouts194j as any).records.map((r: any) => (
                        <TableRow key={r.id}>
                          <TableCell>
                            <span className="font-semibold text-slate-900">
                              {r.employee?.firstName} {r.employee?.lastName}
                            </span>
                            <span className="block text-[11px] text-slate-500">
                              {r.employee?.employeeCode || ""}
                              {r.employee?.designation?.name ? ` · ${r.employee.designation.name}` : ""}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono">{r.employee?.panNumber || <span className="text-rose-600">No PAN</span>}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            ₹{(Number(r.professionalFees) || Number(r.basicPay) + Number(r.allowances))?.toLocaleString("en-IN")}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-rose-700">
                            ₹{Number(r.tdsDeduction || 0)?.toLocaleString("en-IN")}
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold">
                            ₹{Number(r.netSalary || 0)?.toLocaleString("en-IN")}
                          </TableCell>
                          <TableCell>{r.status}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-[11px]"
                              onClick={() => {
                                setConsultant16a(r.employeeId);
                                setForm16aData(null);
                                const el = document.getElementById("form16a-panel");
                                el?.scrollIntoView({ behavior: "smooth", block: "center" });
                              }}
                            >
                              Select
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>

          {/* FORM 16A GENERATOR */}
          <Card id="form16a-panel" className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6">
              <CardTitle className="text-base font-semibold text-slate-800">
                Generate Form 16A (TDS Certificate — Section 194J)
              </CardTitle>
              <p className="text-xs text-slate-500">
                Quarterly TDS certificate for a consultant. Pick the consultant, financial year and quarter — the certificate aggregates all covered wage months in that quarter.
              </p>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Consultant</label>
                  <select
                    className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                    value={consultant16a}
                    onChange={(e) => setConsultant16a(e.target.value)}
                  >
                    <option value="">Select consultant…</option>
                    {((payouts194j as any)?.records || []).map((r: any) => (
                      <option key={r.employeeId} value={r.employeeId}>
                        {r.employee?.firstName} {r.employee?.lastName} ({r.employee?.employeeCode || "—"})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Financial Year</label>
                  <select
                    className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                    value={fy16a}
                    onChange={(e) => setFy16a(e.target.value)}
                  >
                    {[0, 1, 2].map((back) => {
                      const y = new Date().getFullYear() - back;
                      const s = new Date().getMonth() >= 3 ? y : y - 1;
                      const fy = `${s}-${s + 1}`;
                      return <option key={fy} value={fy}>{fy}</option>;
                    })}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Quarter</label>
                  <select
                    className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                    value={qtr16a}
                    onChange={(e) => setQtr16a(e.target.value)}
                  >
                    <option value="1">Q1 (Apr–Jun)</option>
                    <option value="2">Q2 (Jul–Sep)</option>
                    <option value="3">Q3 (Oct–Dec)</option>
                    <option value="4">Q4 (Jan–Mar)</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <Button
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white"
                    disabled={!consultant16a}
                    onClick={async () => {
                      try {
                        const data = await payrollApi.generateForm16A(
                          consultant16a,
                          fy16a,
                          Number(qtr16a),
                        );
                        setForm16aData(data);
                      } catch (err: any) {
                        alert(err?.response?.data?.message || "Form 16A generation failed");
                      }
                    }}
                  >
                    <FileText className="w-4 h-4 mr-1.5" /> Generate Form 16A
                  </Button>
                </div>
              </div>

              {form16aData && (
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{form16aData.certificateNumber}</p>
                      <p className="text-[11px] text-slate-500">
                        {form16aData.section} · {form16aData.natureOfPayment} · {form16aData.financialYear} {form16aData.quarter}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const lines = [
                          `FORM 16A — TDS CERTIFICATE (Section ${form16aData.section})`,
                          `Certificate No: ${form16aData.certificateNumber}`,
                          `Financial Year: ${form16aData.financialYear}  Quarter: ${form16aData.quarter}`,
                          `Nature of Payment: ${form16aData.natureOfPayment}`,
                          "",
                          `DEDUCTOR: ${form16aData.deductor?.name}`,
                          `  TAN: ${form16aData.deductor?.tan}  PAN: ${form16aData.deductor?.pan}`,
                          "",
                          `DEDUCTEE: ${form16aData.deductee?.name}`,
                          `  PAN: ${form16aData.deductee?.pan}  Code: ${form16aData.deductee?.employeeCode}`,
                          "",
                          `Gross Amount Credited: Rs. ${form16aData.summary?.grossAmountCredited}`,
                          `Tax Deducted: Rs. ${form16aData.summary?.taxDeducted}`,
                          `Tax Deposited: Rs. ${form16aData.summary?.taxDeposited}`,
                          "",
                          "MONTHLY BREAKDOWN",
                          ...((form16aData.monthlyBreakdown || []).map(
                            (m: any) => `${m.month}/${m.year}  Gross Rs.${m.grossPaid}  TDS Rs.${m.tdsDeducted}  Net Rs.${m.netPaid}  (${m.status})`
                          )),
                        ];
                        const blob = new Blob([lines.join("\n")], { type: "text/plain" });
                        const url = window.URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.setAttribute("download", `Form16A_${form16aData.deductee?.employeeCode || "consultant"}_${form16aData.financialYear}_${form16aData.quarter}.txt`);
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        window.URL.revokeObjectURL(url);
                      }}
                    >
                      <Download className="w-3.5 h-3.5 mr-1" /> Download
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-[10px] font-semibold text-slate-600 uppercase">Gross Amount Credited</p>
                      <p className="text-lg font-bold text-slate-900 tabular-nums">₹{form16aData.summary?.grossAmountCredited?.toLocaleString("en-IN")}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-rose-50/60 border border-rose-100">
                      <p className="text-[10px] font-semibold text-rose-700 uppercase">Tax Deducted</p>
                      <p className="text-lg font-bold text-rose-900 tabular-nums">₹{form16aData.summary?.taxDeducted?.toLocaleString("en-IN")}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
                      <p className="text-[10px] font-semibold text-emerald-700 uppercase">Tax Deposited</p>
                      <p className="text-lg font-bold text-emerald-900 tabular-nums">₹{form16aData.summary?.taxDeposited?.toLocaleString("en-IN")}</p>
                    </div>
                  </div>
                  {(form16aData.monthlyBreakdown || []).length > 0 && (
                    <Table>
                      <TableHeader className="bg-slate-50 text-xs">
                        <TableRow>
                          <TableHead>Month</TableHead>
                          <TableHead className="text-right">Gross Paid</TableHead>
                          <TableHead className="text-right">TDS</TableHead>
                          <TableHead className="text-right">Net Paid</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="text-xs">
                        {form16aData.monthlyBreakdown.map((m: any, i: number) => (
                          <TableRow key={i}>
                            <TableCell>{MONTH_LABELS[m.month - 1] || m.month} {m.year}</TableCell>
                            <TableCell className="text-right tabular-nums">₹{Number(m.grossPaid)?.toLocaleString("en-IN")}</TableCell>
                            <TableCell className="text-right tabular-nums text-rose-700">₹{Number(m.tdsDeducted)?.toLocaleString("en-IN")}</TableCell>
                            <TableCell className="text-right tabular-nums">₹{Number(m.netPaid)?.toLocaleString("en-IN")}</TableCell>
                            <TableCell>{m.status}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                  <p className="px-4 py-3 text-[11px] text-slate-500 border-t border-slate-100">
                    Deductor: {form16aData.deductor?.name} (TAN {form16aData.deductor?.tan}) · Deductee PAN: {form16aData.deductee?.pan}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: RECONCILIATION */}
      {activeTab === "reconciliation" && (
        <div className="space-y-6">
          <Card className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <CardHeader className="bg-white border-b border-slate-100 py-4 px-6 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold text-slate-800">
                  Statutory Reconciliation & Discrepancy Audits
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Cross-verify payroll computed amounts, generated returns, challans, and portal payments.
                </p>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Return</TableHead>
                    <TableHead>Establishment</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Contributions</TableHead>
                    <TableHead>Challan Total</TableHead>
                    <TableHead>Paid Total</TableHead>
                    <TableHead>Audited At</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isReconLoading ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-8 text-slate-400">
                        <Loader2 className="w-6 h-6 mx-auto animate-spin mb-2" />
                        Loading reconciliation audits...
                      </TableCell>
                    </TableRow>
                  ) : reconciliations?.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-8 text-slate-500">
                        No reconciliation audits recorded yet. Click "Reconcile" on any return in the Returns tab to run an audit.
                      </TableCell>
                    </TableRow>
                  ) : (
                    reconciliations?.map((rec: any) => {
                      const diff = rec.discrepancies;
                      return (
                        <TableRow key={rec.id}>
                          <TableCell className="font-semibold text-xs">
                            <span
                              className={`px-2 py-0.5 rounded ${
                                rec.return?.type === "PF"
                                  ? "bg-indigo-50 text-indigo-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {rec.return?.type === "PF" ? "EPFO ECR" : "ESIC"}
                            </span>{" "}
                            {rec.return?.month &&
                              new Date(rec.return.month).toLocaleDateString("en-IN", {
                                month: "short",
                                year: "numeric",
                              })}
                          </TableCell>
                          <TableCell className="text-slate-600 text-xs">
                            {rec.return?.establishment?.name}
                          </TableCell>
                          <TableCell>
                            {rec.status === "MATCHED" ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 mr-1" /> MATCHED
                              </Badge>
                            ) : (
                              <Badge className="bg-rose-50 text-rose-700 border-rose-200">
                                <AlertCircle className="w-3 h-3 mr-1" /> MISMATCH
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-mono font-medium">
                            ₹{diff?.totalContributions ?? "0.00"}
                          </TableCell>
                          <TableCell className="text-xs font-mono font-medium">
                            ₹{diff?.totalChallanAmount ?? "0.00"}
                          </TableCell>
                          <TableCell className="text-xs font-mono font-medium">
                            ₹{diff?.totalPaidAmount ?? "0.00"}
                          </TableCell>
                          <TableCell className="text-xs text-slate-500">
                            {new Date(rec.createdAt).toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 max-w-xs truncate" title={rec.notes}>
                            {rec.notes || "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50"
                              disabled={reconcileMutation.isPending}
                              onClick={() => {
                                reconcileMutation.mutate({
                                  returnId: rec.returnId || rec.return?.id,
                                  notes: "Re-audited and verified with contributions",
                                });
                              }}
                            >
                              <RefreshCw
                                className={`w-3 h-3 mr-1 ${
                                  reconcileMutation.isPending ? "animate-spin" : ""
                                }`}
                              />
                              Re-audit
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* MODAL 1: ADD / EDIT ESTABLISHMENT */}
      <Dialog open={isEstModalOpen} onOpenChange={setIsEstModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{editingEst ? "Edit Establishment" : "Register New Establishment"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-medium text-slate-700">Establishment Name *</label>
              <Input
                placeholder="e.g. Headquarters / Mumbai Branch"
                value={estForm.name}
                onChange={(e) => setEstForm({ ...estForm, name: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">EPFO Establishment Code</label>
              <Input
                placeholder="e.g. DLCPM0012345000"
                value={estForm.epfoEstablishmentCode}
                onChange={(e) => setEstForm({ ...estForm, epfoEstablishmentCode: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">EPFO Extension</label>
              <Input
                placeholder="e.g. 000"
                value={estForm.epfoExtension}
                onChange={(e) => setEstForm({ ...estForm, epfoExtension: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">ESIC Employer Code</label>
              <Input
                placeholder="e.g. 11000123450001001"
                value={estForm.esicEmployerCode}
                onChange={(e) => setEstForm({ ...estForm, esicEmployerCode: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEstModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (editingEst) {
                  updateEstMutation.mutate({ id: editingEst.id, data: estForm });
                } else {
                  createEstMutation.mutate(estForm);
                }
              }}
              disabled={createEstMutation.isPending || updateEstMutation.isPending || !estForm.name}
            >
              {(createEstMutation.isPending || updateEstMutation.isPending) && (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              )}
              {editingEst ? "Save Changes" : "Save Establishment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: RECORD PORTAL SUBMISSION */}
      <Dialog open={isSubmitModalOpen} onOpenChange={setIsSubmitModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Record Government Portal Upload</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-xs text-slate-500">
              Enter the official reference received after uploading the return to the EPFO/ESIC portal.
            </p>
            <div>
              <label className="text-xs font-medium text-slate-700">Portal Acknowledgment Ref *</label>
              <Input
                placeholder="e.g. ECR Ack No. 12345678"
                value={submitForm.portalReference}
                onChange={(e) => setSubmitForm({ ...submitForm, portalReference: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Acknowledgment PDF URL / Path *</label>
              <Input
                placeholder="e.g. https://... or storage/receipt.pdf"
                value={submitForm.documentPath}
                onChange={(e) => setSubmitForm({ ...submitForm, documentPath: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsSubmitModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                submitMutation.mutate({
                  returnId: selectedReturn?.id,
                  portalReference: submitForm.portalReference,
                  documentPath: submitForm.documentPath,
                })
              }
              disabled={submitMutation.isPending || !submitForm.portalReference}
            >
              Confirm Submission
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 3: ADD CHALLAN / TRRN */}
      <Dialog open={isChallanModalOpen} onOpenChange={setIsChallanModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Record Portal Challan & TRRN</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-medium text-slate-700">Challan Number *</label>
              <Input
                placeholder="e.g. CHN-2026-001"
                value={challanForm.challanNumber}
                onChange={(e) => setChallanForm({ ...challanForm, challanNumber: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">TRRN (Temporary Return Ref No.) *</label>
              <Input
                placeholder="e.g. 1012604001234"
                value={challanForm.trrn}
                onChange={(e) => setChallanForm({ ...challanForm, trrn: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Challan Amount (₹) *</label>
              <Input
                type="number"
                placeholder="0"
                value={challanForm.amount || ""}
                onChange={(e) => setChallanForm({ ...challanForm, amount: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Due Date *</label>
              <Input
                type="date"
                value={challanForm.dueDate}
                onChange={(e) => setChallanForm({ ...challanForm, dueDate: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsChallanModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                createChallanMutation.mutate({
                  returnId: selectedReturn?.id,
                  ...challanForm,
                })
              }
              disabled={createChallanMutation.isPending || !challanForm.trrn}
            >
              Save Challan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 4: RECORD PAYMENT */}
      <Dialog open={isPaymentModalOpen} onOpenChange={setIsPaymentModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Record Official Payment Evidence</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-medium text-slate-700">Bank / EPFO Payment Reference *</label>
              <Input
                placeholder="e.g. UTR / Transaction No. 2026041512345"
                value={paymentForm.paymentReference}
                onChange={(e) => setPaymentForm({ ...paymentForm, paymentReference: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Paid Amount (₹) *</label>
              <Input
                type="number"
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm({ ...paymentForm, amount: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Payment Date *</label>
              <Input
                type="date"
                value={paymentForm.paymentDate}
                onChange={(e) => setPaymentForm({ ...paymentForm, paymentDate: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Payment Method</label>
              <Select
                value={paymentForm.method}
                onValueChange={(val) => setPaymentForm({ ...paymentForm, method: val || "NET_BANKING" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NET_BANKING">Net Banking (Authorized Portal Bank)</SelectItem>
                  <SelectItem value="NEFT_RTGS">NEFT / RTGS</SelectItem>
                  <SelectItem value="PORTAL_GATEWAY">Portal Direct Payment</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">Official Receipt PDF URL / Path *</label>
              <Input
                placeholder="e.g. storage/receipts/epfo_challan_10126.pdf"
                value={paymentForm.receiptPath}
                onChange={(e) => setPaymentForm({ ...paymentForm, receiptPath: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsPaymentModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                recordPaymentMutation.mutate({
                  challanId: selectedChallan?.id,
                  ...paymentForm,
                })
              }
              disabled={recordPaymentMutation.isPending || !paymentForm.paymentReference}
            >
              Verify & Record Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 5: RECONCILE RETURN */}
      <Dialog open={isReconcileModalOpen} onOpenChange={setIsReconcileModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Audit & Reconcile Statutory Return</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-xs text-slate-500">
              Run automated reconciliation cross-checking payroll snapshot contributions against portal challans and payments for{" "}
              <span className="font-semibold text-slate-800">
                {selectedReturn?.type === "PF" ? "EPFO ECR" : "ESIC Return"} (v{selectedReturn?.version})
              </span>.
            </p>
            <div>
              <label className="text-xs font-medium text-slate-700">Audit Notes (Optional)</label>
              <Input
                placeholder="e.g. Verified by Compliance Officer"
                value={reconcileNotes}
                onChange={(e) => setReconcileNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsReconcileModalOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
              onClick={() =>
                reconcileMutation.mutate({
                  returnId: selectedReturn?.id,
                  notes: reconcileNotes,
                })
              }
              disabled={reconcileMutation.isPending}
            >
              {reconcileMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Run Audit & Reconciliation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

