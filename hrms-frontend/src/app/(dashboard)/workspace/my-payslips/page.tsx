"use client";

import api, { API_BASE_URL } from "@/lib/api";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  Banknote,
  Calendar,
  Download,
  FileText,
  Loader2,
  ShieldCheck,
  CreditCard,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Clock,
  Printer,
  ChevronRight,
  HeartPulse,
  Plus,
  Ban,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CardGridSkeleton } from "@/components/skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard, StatusChip, btn } from "@/components/ui/kit";
import { AreaTrend, DonutChart, compact } from "@/components/ui/charts";
import { payrollApi } from "@/lib/api/payroll";
import { insuranceApi } from "@/lib/api/insurance";
import { useToast } from "@/components/ToastProvider";
import { generatePayslipPdf, downloadPdf, loadLogoDataUrl } from "@/lib/pdf";
import { EXPORT_PDF_BTN } from "@/lib/ui-styles";
import { usePdfBranding } from "@/lib/use-pdf-branding";
import { getCompanyCurrency } from "@/lib/currency";

export default function EmployeePayslipPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"payslips" | "tax" | "form16" | "loans">("payslips");
  const [selectedPayslip, setSelectedPayslip] = useState<any>(null);
  const [payslipDownloading, setPayslipDownloading] = useState(false);
  const [selectedFy, setSelectedFy] = useState("2026-2027");
  const [form16ModalOpen, setForm16ModalOpen] = useState(false);
  const [form16Data, setForm16Data] = useState<any>(null);
  const [isForm16Loading, setIsForm16Loading] = useState(false);
  // v3.9.8: branding for the PDF header/footer (logo, address, powered-by)
  const branding = usePdfBranding();

  // ✅ Payslip PDF via jsPDF (real text PDF — no canvas capture). When
  // printView is true the generated PDF opens in a new tab instead.
  const handleDownloadPayslip = async (payslip: any, printView = false) => {
    try {
      setPayslipDownloading(true);
      const bd = payslip.breakdown || {};
      const currency =
        payslip.company?.settings?.currency ||
        getCompanyCurrency(
          JSON.parse(localStorage.getItem("user") || "{}")
        );
      const earnings = Array.isArray(bd.earnings) && bd.earnings.length > 0
        ? bd.earnings.map((e: any) => ({ label: e.label || e.name || "Earning", amount: Number(e.amount ?? 0) }))
        : [
            { label: "Basic Pay", amount: Number(payslip.basicPay ?? 0) },
            { label: "Allowances", amount: Number(payslip.allowances ?? 0) },
            ...(Number(payslip.arrearsPay ?? 0) > 0 ? [{ label: "Arrears", amount: Number(payslip.arrearsPay) }] : []),
          ];
      const deductions = Array.isArray(bd.deductions) && bd.deductions.length > 0
        ? bd.deductions.map((e: any) => ({ label: e.label || e.name || "Deduction", amount: Number(e.amount ?? 0) }))
        : [{ label: "Total Deductions", amount: Number(payslip.deductions ?? 0) }];
      const emp = payslip.employee || {};
      // v3.9.8 branding: prefer the (signed) payload logo, else the settings one
      const logoDataUrl =
        (await loadLogoDataUrl(payslip.company?.settings?.payslipLogo || payslip.company?.settings?.companyLogo)) ?? branding.logoDataUrl;
      const cSettings = payslip.company?.settings || {};
      const empBranch = emp.branch || emp.department?.branch || {};
      const hqAddress = [cSettings.officeAddress, cSettings.city, cSettings.state, cSettings.zipCode]
        .filter(Boolean)
        .join(", ") || branding.address;
      const branchAddress = [empBranch.address, empBranch.city, empBranch.state]
        .filter(Boolean)
        .join(", ");
      const primarySigUrl = empBranch.payslipSignatureUrl || cSettings.payslipSignatureUrl;
      const [primarySigImg, secondarySigImg] = await Promise.all([
        primarySigUrl ? loadLogoDataUrl(primarySigUrl) : Promise.resolve(null),
        cSettings.payslipSecondarySignatureUrl
          ? loadLogoDataUrl(cSettings.payslipSecondarySignatureUrl)
          : Promise.resolve(null),
      ]);
      const doc = await generatePayslipPdf({
        month: payslip.month,
        year: payslip.year,
        employeeName: `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
        employeeCode: emp.employeeCode,
        designation: emp.designation?.name || emp.designation,
        department: emp.department?.name || emp.department,
        branchName: empBranch.name || bd.meta?.branchName,
        joiningDate: emp.joiningDate,
        uanNumber: emp.uanNumber,
        esicIpNumber: emp.esicIpNumber,
        panNumber: emp.panNumber,
        bankName: emp.bankName,
        accountNumber: emp.accountNumber,
        ifscCode: emp.ifscCode,
        totalWorkingDays: payslip.totalWorkingDays ?? bd.meta?.totalWorkingDays,
        presentDays: payslip.presentDays ?? bd.meta?.paidDays,
        paidDays: payslip.presentDays ?? bd.meta?.paidDays,
        lopDays: payslip.unpaidLeaves ?? undefined,
        currency,
        templateId: empBranch.payslipTemplate || cSettings.payslipTemplate || "classic-bank",
        customTemplates: cSettings.payslipCustomTemplates,
        addressMode: empBranch.payslipAddressMode || cSettings.payslipAddressMode || "BRANCH",
        showBankDetails: cSettings.payslipShowBankDetails,
        showSignature: cSettings.payslipShowSignature !== false,
        primarySignature: {
          name: empBranch.payslipSignatoryName || cSettings.payslipSignatoryName,
          designation: empBranch.payslipSignatoryDesignation || cSettings.payslipSignatoryDesignation,
          imageDataUrl: primarySigImg,
        },
        secondarySignature: {
          name: cSettings.payslipSecondarySignatoryName,
          designation: cSettings.payslipSecondarySignatoryDesignation,
          imageDataUrl: secondarySigImg,
        },
        paymentMode: payslip.paymentMode || undefined,
        paymentRef: payslip.paymentRef || undefined,
        company: {
          name: bd.meta?.companyName || payslip.company?.name || branding.companyName,
          address: hqAddress,
          hqAddress,
          branchAddress,
          gstin: cSettings.taxId || undefined,
          logo: undefined,
          logoDataUrl,
          poweredBy: branding.poweredBy,
        },
        earnings,
        deductions,
        employerContribs: {
          epfEr:
            Number(bd.statutory?.employerPf ?? payslip.employerPf ?? emp.salaryStructure?.pfContribution ?? 0) ||
            undefined,
          eps: Number(bd.statutory?.employerEps ?? 0) || undefined,
          edli:
            Number(bd.statutory?.pfWages ?? payslip.pfWages ?? 0) > 0
              ? Math.round(Math.min(Number(bd.statutory?.pfWages ?? payslip.pfWages), 15000) * 0.005)
              : undefined,
          esicEr:
            Number(bd.statutory?.employerEsi ?? payslip.employerEsi ?? 0) ||
            (emp.salaryStructure && Number(payslip.basicPay ?? 0) + Number(payslip.allowances ?? 0) <= 21000
              ? Math.ceil((Number(payslip.basicPay ?? 0) + Number(payslip.allowances ?? 0)) * 0.0325)
              : undefined),
        },
        grossEarnings: Number(payslip.grossEarnings ?? (Number(payslip.basicPay ?? 0) + Number(payslip.allowances ?? 0))),
        totalDeductions: Number(payslip.deductions ?? 0),
        netSalary: Number(payslip.netSalary ?? 0),
        payslipNumber: payslip.id?.slice(0, 8)?.toUpperCase(),
      });
      if (printView) {
        const blobUrl = doc.output("bloburl");
        window.open(String(blobUrl), "_blank");
      } else {
        downloadPdf(doc, `payslip_${String(payslip.month).padStart(2, "0")}_${payslip.year}.pdf`);
        // Audit-log the download (same as HR-side flow; best-effort)
        api.post(`/payroll/${payslip.id}/log-download`, {}).catch(() => undefined);
      }
    } finally {
      setPayslipDownloading(false);
    }
  };

  // Tax declaration state
  const [taxForm, setTaxForm] = useState({
    financialYear: "2026-2027",
    regime: "NEW" as "OLD" | "NEW",
    section80C: 0,
    section80D: 0,
    section24b: 0,
    section80E: 0,
    section80G: 0,
    otherExemptions: 0,
    annualRentPaid: 0,
    landlordPan: "",
    landlordName: "",
    rentalAddress: "",
    isMetro: false,
  });

    const getToken = () => localStorage.getItem("hrms_token");

  // 1. Fetch Employee's Own Payslips
  const { data: payslips, isLoading: isPayslipsLoading } = useQuery({
    queryKey: ["myPayslips"],
    queryFn: async () => {
      const res = await api.get(`/payroll/my-payslips`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      return res.data;
    },
  });

  // 2. Fetch Employee's Tax Declaration
  const { data: taxDeclaration, isLoading: isTaxLoading } = useQuery({
    queryKey: ["myTaxDeclaration", selectedFy],
    queryFn: async () => {
      try {
        return await payrollApi.getMyTaxDeclaration(selectedFy);
      } catch {
        return null;
      }
    },
  });

  // Sync loaded tax declaration into form
  useState(() => {
    if (taxDeclaration) {
      setTaxForm({
        financialYear: taxDeclaration.financialYear || selectedFy,
        regime: taxDeclaration.regime || "NEW",
        section80C: taxDeclaration.section80C || 0,
        section80D: taxDeclaration.section80D || 0,
        section24b: taxDeclaration.section24b || 0,
        section80E: taxDeclaration.section80E || 0,
        section80G: taxDeclaration.section80G || 0,
        otherExemptions: taxDeclaration.otherExemptions || 0,
        annualRentPaid: taxDeclaration.annualRentPaid || 0,
        landlordPan: taxDeclaration.landlordPan || "",
        landlordName: taxDeclaration.landlordName || "",
        rentalAddress: taxDeclaration.rentalAddress || "",
        isMetro: taxDeclaration.isMetro || false,
      });
    }
  });

  // 3. Save / Submit Tax Declaration Mutation
  const taxMutation = useMutation({
    mutationFn: async (status: "DRAFT" | "SUBMITTED") => {
      return payrollApi.upsertTaxDeclaration({
        ...taxForm,
        financialYear: selectedFy,
        status,
      });
    },
    onSuccess: (_, status) => {
      alert(status === "SUBMITTED" ? "Tax declaration submitted for HR verification!" : "Draft saved successfully.");
      queryClient.invalidateQueries({ queryKey: ["myTaxDeclaration", selectedFy] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to save tax declaration.");
    },
  });

  // 4. Fetch My Loans
  const { data: loans, isLoading: isLoansLoading } = useQuery({
    queryKey: ["myLoans"],
    queryFn: async () => {
      try {
        return await payrollApi.getMyLoans();
      } catch {
        return [];
      }
    },
  });

  // ── v3.18.0 — My Insurance & Tax (employee self-service) ───────────────────
  // GET /insurance/mine → { enrollments: [...], monthlyTotal }. Fails soft.
  const { data: insuranceMine, isLoading: insuranceMineLoading } = useQuery({
    queryKey: ["insuranceMine"],
    queryFn: async () => {
      try {
        return await insuranceApi.getMine();
      } catch {
        return null;
      }
    },
  });

  // Scheme catalogue for the self-request dialog (public GET /insurance/schemes;
  // if employees are not allowed, we fall back to the schemes already on the
  // employee's own enrollments or plain policy fields).
  const { data: schemeCatalog, isLoading: schemeCatalogLoading } = useQuery({
    queryKey: ["insuranceSchemeCatalog"],
    queryFn: async () => {
      try {
        return await insuranceApi.listSchemes();
      } catch {
        return null;
      }
    },
  });

  const myEnrollments: any[] = Array.isArray(insuranceMine?.enrollments)
    ? insuranceMine.enrollments
    : [];
  const myMonthlyTotal = Number(insuranceMine?.monthlyTotal) || myEnrollments.reduce(
    (sum, e) => sum + (Number(e.monthlyPremium) || 0),
    0
  );

  const INSURANCE_STATUS_TONES: Record<string, "warning" | "success" | "neutral"> = {
    REQUESTED: "warning",
    ACTIVE: "success",
    CANCELLED: "neutral",
  };

  const schemeTypeTone = (t?: string) =>
    t === "HEALTH" ? "success" : t === "NPS" ? "violet" : t === "LIC" ? "info" : "neutral";

  // Self-request dialog state
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestForm, setRequestForm] = useState({
    schemeId: "",
    policyNumber: "",
    monthlyPremium: 0,
  });

  // Catalogue available? Otherwise rebuild options from the employee's own
  // enrollments (re-request an existing scheme with a new policy number).
  const hasCatalog = Array.isArray(schemeCatalog) && schemeCatalog.length > 0;
  const fallbackSchemeOptions = (() => {
    const seen = new Set<string>();
    const list: Array<{ schemeId: string; label: string; premium?: number }> = [];
    myEnrollments.forEach((e: any) => {
      const key = e.schemeId || e.schemeName;
      if (!key || seen.has(String(key))) return;
      seen.add(String(key));
      list.push({
        schemeId: e.schemeId || "",
        label: e.schemeName || String(key),
        premium: Number(e.monthlyPremium) || undefined,
      });
    });
    return list;
  })();
  const schemeOptions: Array<{ schemeId: string; label: string; premium?: number }> = hasCatalog
    ? (schemeCatalog as any[]).map((s) => ({
        schemeId: s.id,
        label: `${s.name}${s.taxSection ? ` (Tax ${s.taxSection})` : ""}`,
        premium: Number(s.defaultPremium) || undefined,
      }))
    : fallbackSchemeOptions;

  // Submit a self-request (POST /insurance/mine)
  const requestMutation = useMutation({
    mutationFn: async () => {
      if (!requestForm.schemeId) throw new Error("Pick a scheme to request.");
      return insuranceApi.requestEnrollment({
        schemeId: requestForm.schemeId,
        policyNumber: requestForm.policyNumber.trim() || undefined,
        monthlyPremium: Number(requestForm.monthlyPremium) || 0,
      });
    },
    onSuccess: () => {
      setRequestOpen(false);
      toast({
        title: "Enrollment request submitted.",
        description: "HR will approve it — the status shows REQUESTED until then.",
      });
      queryClient.invalidateQueries({ queryKey: ["insuranceMine"] });
    },
    onError: (err: any) => {
      toast(
        err?.message || err?.response?.data?.message || "Failed to submit the request.",
        "error"
      );
    },
  });

  // Cancel a REQUESTED self-request (PATCH /insurance/mine/:id)
  const cancelMineMutation = useMutation({
    mutationFn: (id: string) => insuranceApi.cancelMine(id),
    onSuccess: () => {
      toast({ title: "Request cancelled." });
      queryClient.invalidateQueries({ queryKey: ["insuranceMine"] });
    },
    onError: (err: any) => {
      toast(err?.response?.data?.message || "Failed to cancel the request.", "error");
    },
  });

  // ── Tax regime switch (PATCH /employees/me/tax-regime) ─────────────────────
  const regimeMutation = useMutation({
    mutationFn: (regime: "OLD" | "NEW") => insuranceApi.updateTaxRegime(regime),
    onSuccess: (_d, regime) => {
      toast({
        title: `Tax regime switched to ${regime}.`,
        description: "Future payslips compute TDS under the selected regime.",
      });
      queryClient.invalidateQueries({ queryKey: ["myPayslips"] });
      queryClient.invalidateQueries({ queryKey: ["myTaxDeclaration"] });
    },
    onError: (err: any) => {
      toast(err?.response?.data?.message || "Failed to update the tax regime.", "error");
    },
  });

  // ── v3.18.0 — payslip detail statutory extras (render only when present) ───
  const detailBd = (selectedPayslip as any)?.breakdown || {};
  const detailEmployerPf =
    (selectedPayslip as any)?.employerPf ?? detailBd?.employerPf ?? detailBd?.meta?.employerPf;
  const detailEmployerEsi =
    (selectedPayslip as any)?.employerEsi ?? detailBd?.employerEsi ?? detailBd?.meta?.employerEsi;
  const detailInsuranceItems: any[] =
    detailBd?.insurance?.items ??
    (selectedPayslip as any)?.insuranceItems ??
    detailBd?.insuranceItems ??
    [];
  const detailInsuranceTotal =
    detailBd?.insurance?.total ??
    (selectedPayslip as any)?.insuranceTotal ??
    detailBd?.insuranceTotal;
  const detailIncomeTax =
    (selectedPayslip as any)?.incomeTax ??
    (selectedPayslip as any)?.monthlyTds ??
    detailBd?.incomeTax ??
    detailBd?.monthlyTds;
  const detailPfWages =
    (selectedPayslip as any)?.pfWages ?? detailBd?.pfWages ?? detailBd?.meta?.pfWages;
  const detailEsiWages =
    (selectedPayslip as any)?.esiWages ?? detailBd?.esiWages ?? detailBd?.meta?.esiWages;
  const detailRegime =
    (selectedPayslip as any)?.regime ??
    detailBd?.regime ??
    detailBd?.meta?.regime ??
    (selectedPayslip as any)?.taxRegime;

  // 5. Load Form 16
  const loadForm16 = async () => {
    setIsForm16Loading(true);
    try {
      const data = await payrollApi.getMyForm16(selectedFy);
      setForm16Data(data);
      setForm16ModalOpen(true);
    } catch (err: any) {
      alert(err.response?.data?.message || "Failed to load Form 16 certificate.");
    } finally {
      setIsForm16Loading(false);
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount || 0);
  };

  const getMonthName = (monthNum: number) => {
    const date = new Date();
    date.setMonth(monthNum - 1);
    return date.toLocaleString("default", { month: "long" });
  };

  // v3.14.0: salary visuals derived from the already-loaded payslip history
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sortedPayslips = useMemo(
    () =>
      [...(payslips || [])].sort(
        (a: any, b: any) => a.year - b.year || a.month - b.month,
      ),
    [payslips],
  );

  const netPayTrend = useMemo(
    () =>
      sortedPayslips.map((p: any) => ({
        label: `${MONTHS_SHORT[(p.month - 1) % 12]} ${String(p.year).slice(2)}`,
        value: Number(p.netSalary ?? 0),
      })),
    [sortedPayslips],
  );

  const latestPayslip = sortedPayslips.length > 0 ? sortedPayslips[sortedPayslips.length - 1] : null;

  const latestComposition = useMemo(() => {
    if (!latestPayslip) return [];
    const parts = [
      { label: "Basic pay", value: Number(latestPayslip.basicPay ?? 0) },
      { label: "Allowances", value: Number(latestPayslip.allowances ?? 0) },
      { label: "Arrears", value: Number(latestPayslip.arrearsPay ?? 0) },
    ].filter((p) => p.value > 0);
    return parts;
  }, [latestPayslip]);

  // v3.18.0 — current tax regime: latest payslip's regime, else the IT
  // declaration's (defaults to NEW, the statutory default).
  const currentRegime: "OLD" | "NEW" =
    ((latestPayslip as any)?.regime ??
    (latestPayslip as any)?.breakdown?.meta?.regime ??
    (latestPayslip as any)?.breakdown?.regime ??
    (latestPayslip as any)?.taxRegime ??
    taxDeclaration?.regime ??
    "NEW") === "OLD"
      ? "OLD"
      : "NEW";

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="type-large-title font-bold text-foreground tracking-tight flex items-center">
            <Banknote className="size-8 mr-3 text-primary stroke-[1.5]" />
            Payroll & Tax Portal
          </h1>
          <p className="type-subhead text-label-secondary mt-1">
            Access your monthly payslips, Income Tax declarations, Form 16, and salary advances.
          </p>
        </div>
      </div>

      {/* TABS NAVIGATION */}
      <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
        <TabsList className="bg-slate-100 p-1 rounded-xl">
          <TabsTrigger value="payslips" className="rounded-lg text-sm font-medium">
            <FileText className="w-4 h-4 mr-2" /> Payslips
          </TabsTrigger>
          <TabsTrigger value="tax" className="rounded-lg text-sm font-medium">
            <ShieldCheck className="w-4 h-4 mr-2" /> IT Declaration & Regime
          </TabsTrigger>
          <TabsTrigger value="form16" className="rounded-lg text-sm font-medium">
            <FileSpreadsheet className="w-4 h-4 mr-2" /> Form 16 Certificate
          </TabsTrigger>
          <TabsTrigger value="loans" className="rounded-lg text-sm font-medium">
            <CreditCard className="w-4 h-4 mr-2" /> Loans & Advances
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: PAYSLIPS */}
        <TabsContent value="payslips" className="space-y-6 pt-4">
          {/* v3.18.0 — MY INSURANCE & TAX (employee self-service) */}
          <SectionCard
            title="My Insurance & Tax"
            subtitle="Your group insurance enrollments and the income-tax regime your TDS follows"
            icon={HeartPulse}
            actions={
              <button className={btn.outline} onClick={() => setRequestOpen(true)}>
                <Plus className="h-4 w-4" /> Request enrollment
              </button>
            }
          >
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* LEFT: my enrollments */}
              <div className="min-w-0">
                {insuranceMineLoading ? (
                  <div className="flex items-center justify-center py-6 text-sm text-slate-400">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading your enrollments…
                  </div>
                ) : insuranceMine === null ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 py-5 text-center">
                    <p className="text-sm font-semibold text-slate-700">
                      Insurance enrollments are unavailable right now
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      The service did not respond — try again shortly.
                    </p>
                  </div>
                ) : myEnrollments.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 py-5 text-center">
                    <HeartPulse className="mx-auto mb-1.5 h-7 w-7 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">No insurance enrollments yet</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Use "Request enrollment" to ask HR to add you to a group scheme.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {myEnrollments.map((e: any) => (
                      <div
                        key={e.id}
                        className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-semibold text-slate-900">{e.schemeName || "Scheme"}</p>
                            {e.schemeType && (
                              <StatusChip tone={schemeTypeTone(e.schemeType)}>{e.schemeType}</StatusChip>
                            )}
                            {e.taxSection && <StatusChip tone="violet">Tax {e.taxSection}</StatusChip>}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {e.policyNumber ? `Policy ${e.policyNumber} · ` : ""}
                            {e.startDate
                              ? `from ${new Date(e.startDate).toLocaleDateString("en-IN")}`
                              : ""}
                            {e.endDate
                              ? ` to ${new Date(e.endDate).toLocaleDateString("en-IN")}`
                              : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-sm font-bold tabular-nums text-slate-900">
                            {formatCurrency(Number(e.monthlyPremium) || 0)}
                            <span className="ml-0.5 text-[10px] font-medium text-slate-400">/mo</span>
                          </span>
                          <StatusChip tone={INSURANCE_STATUS_TONES[e.status] || "neutral"}>
                            {e.status}
                          </StatusChip>
                          {e.status === "REQUESTED" && (
                            <button
                              className={btn.danger}
                              onClick={() => cancelMineMutation.mutate(e.id)}
                              disabled={cancelMineMutation.isPending}
                              title="Cancel this pending request"
                            >
                              <Ban className="h-3.5 w-3.5" /> Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center justify-between rounded-lg bg-indigo-50 px-3 py-2 text-sm font-bold text-indigo-900">
                      <span>Total deducted per month</span>
                      <span className="tabular-nums">{formatCurrency(myMonthlyTotal)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* RIGHT: tax regime selector */}
              <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-bold text-slate-800">Tax regime</p>
                  <StatusChip tone={currentRegime === "NEW" ? "info" : "violet"}>
                    Current: {currentRegime}
                  </StatusChip>
                </div>
                <div className="space-y-2">
                  {(["NEW", "OLD"] as const).map((regime) => (
                    <label
                      key={regime}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border-2 bg-white p-3 transition-all ${
                        currentRegime === regime
                          ? "border-indigo-600 ring-1 ring-indigo-200"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="my-tax-regime"
                        className="mt-0.5 h-4 w-4 accent-indigo-600"
                        checked={currentRegime === regime}
                        onChange={() => {
                          if (regime !== currentRegime) regimeMutation.mutate(regime);
                        }}
                        disabled={regimeMutation.isPending}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-slate-900">
                          {regime === "NEW" ? "NEW regime" : "OLD regime"}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                          {regime === "NEW"
                            ? "NEW regime: lower slabs, standard deduction ₹75,000, insurance premiums do NOT reduce tax."
                            : "OLD regime: higher slabs but insurance (80C/80D) and HRA reduce tax."}
                        </span>
                      </span>
                      {regimeMutation.isPending && regimeMutation.variables === regime && (
                        <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-indigo-600" />
                      )}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-400">
                  Switching applies to future payroll runs — already-processed payslips are unchanged.
                </p>
              </div>
            </div>
          </SectionCard>

          {/* Salary visuals (v3.14.0) — derived from the loaded payslip history */}
          {payslips && payslips.length >= 2 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SectionCard title="Net take-home trend" subtitle={`${sortedPayslips.length} payslip(s) on record`}>
                <AreaTrend data={netPayTrend} format={(n) => `₹${compact(n)}`} />
              </SectionCard>
              {latestComposition.length > 0 && latestPayslip && (
                <SectionCard
                  title="Latest payslip composition"
                  subtitle={`${getMonthName(latestPayslip.month)} ${latestPayslip.year} gross split`}
                >
                  <DonutChart
                    data={latestComposition}
                    format={(n) => `₹${compact(n)}`}
                    centerValue={formatCurrency(
                      Number(latestPayslip.grossEarnings ?? (Number(latestPayslip.basicPay ?? 0) + Number(latestPayslip.allowances ?? 0))),
                    )}
                    centerLabel="gross"
                  />
                </SectionCard>
              )}
            </div>
          )}
          {isPayslipsLoading ? (
            <CardGridSkeleton count={6} columns={3} showAvatar={false} />
          ) : payslips?.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No Payslips Available"
              description="Your payslips will appear here once processed and approved by HR."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              {payslips?.map((payslip: any) => (
                <Card
                  key={payslip.id}
                  className="hover:scale-[1.01] transition-transform cursor-pointer group bg-card"
                  onClick={() => setSelectedPayslip(payslip)}
                >
                  <CardHeader className="pb-3 flex flex-row items-start justify-between space-y-0 border-b border-hairline border-separator/50">
                    <div>
                      <CardTitle className="type-headline font-semibold text-foreground">
                        {getMonthName(payslip.month)} {payslip.year}
                      </CardTitle>
                      <p className="type-caption font-semibold text-label-secondary tracking-wider mt-1 uppercase">
                        Processed Salary
                      </p>
                    </div>
                    <div className="size-10 rounded-[12px] bg-primary/12 text-primary flex items-center justify-center transition-colors">
                      <FileText className="size-5 stroke-[1.5]" />
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="flex justify-between items-end mb-4">
                      <p className="type-subhead text-label-secondary font-medium">Net Take-Home</p>
                      <p className="type-title-1 font-bold text-foreground tabular-nums">
                        {formatCurrency(payslip.netSalary)}
                      </p>
                    </div>

                    <div className="flex justify-between items-center type-caption text-label-secondary pt-3 border-t border-hairline border-separator/40">
                      <span className="flex items-center">
                        <Calendar className="size-3.5 mr-1 stroke-[1.5]" />
                        {payslip.totalWorkingDays} Scheduled Days
                      </span>
                      {payslip.unpaidLeaves > 0 && (
                        <span className="text-destructive font-medium tabular-nums">
                          {payslip.unpaidLeaves} LOP Days
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: IT DECLARATION & REGIME */}
        <TabsContent value="tax" className="space-y-6 pt-4">
          <Card className="bg-white border-slate-200">
            <CardHeader className="border-b border-slate-100 pb-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <CardTitle className="text-lg font-bold text-slate-900">
                    Income Tax (IT) Declarations & Regime Selection
                  </CardTitle>
                  <CardDescription>
                    Submit investment declarations to optimize TDS deductions for Financial Year {selectedFy}.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    className={
                      taxDeclaration?.status === "APPROVED"
                        ? "bg-emerald-100 text-emerald-800"
                        : taxDeclaration?.status === "SUBMITTED"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-100 text-slate-700"
                    }
                  >
                    Status: {taxDeclaration?.status || "NOT_SUBMITTED"}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              {/* Regime Selector */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <label className="text-sm font-bold text-slate-800 block">
                  Select Tax Regime for FY {selectedFy}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div
                    onClick={() => setTaxForm({ ...taxForm, regime: "NEW" })}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                      taxForm.regime === "NEW"
                        ? "border-indigo-600 bg-indigo-50/50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-slate-900">New Tax Regime (Default)</span>
                      {taxForm.regime === "NEW" && <CheckCircle2 className="w-5 h-5 text-indigo-600" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Lower tax slab rates, ₹75,000 standard deduction. Zero tax up to ₹12,75,000 annual gross salary (₹12,00,000 taxable + marginal relief above). No investment proofs required.
                    </p>
                  </div>

                  <div
                    onClick={() => setTaxForm({ ...taxForm, regime: "OLD" })}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                      taxForm.regime === "OLD"
                        ? "border-indigo-600 bg-indigo-50/50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-slate-900">Old Tax Regime</span>
                      {taxForm.regime === "OLD" && <CheckCircle2 className="w-5 h-5 text-indigo-600" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Allows Section 80C (₹1.5L), 80D, HRA rent exemption, and Section 24(b) housing loan interest. Requires proof submissions.
                    </p>
                  </div>
                </div>
              </div>

              {/* Deductions Inputs (Shown for Old Regime) */}
              {taxForm.regime === "OLD" && (
                <div className="space-y-5 border-t border-slate-200 pt-5">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Chapter VI-A Deductions & HRA Exemptions
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">
                        Section 80C (PPF, ELSS, EPF, Life Insurance, Tuition Fees)
                      </label>
                      <Input
                        type="number"
                        placeholder="Max ₹1,50,000"
                        value={taxForm.section80C}
                        onChange={(e) => setTaxForm({ ...taxForm, section80C: Number(e.target.value) })}
                      />
                      <p className="text-[11px] text-slate-400">Statutory limit: ₹1,50,000/year</p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">
                        Section 80D (Health Insurance for Self & Parents)
                      </label>
                      <Input
                        type="number"
                        placeholder="e.g. 25000"
                        value={taxForm.section80D}
                        onChange={(e) => setTaxForm({ ...taxForm, section80D: Number(e.target.value) })}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">
                        Section 24(b) (Home Loan Interest - Self Occupied)
                      </label>
                      <Input
                        type="number"
                        placeholder="Max ₹2,00,000"
                        value={taxForm.section24b}
                        onChange={(e) => setTaxForm({ ...taxForm, section24b: Number(e.target.value) })}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700">
                        Section 80E / 80G / NPS 80CCD(1B)
                      </label>
                      <Input
                        type="number"
                        placeholder="Additional deductions"
                        value={taxForm.otherExemptions}
                        onChange={(e) => setTaxForm({ ...taxForm, otherExemptions: Number(e.target.value) })}
                      />
                    </div>
                  </div>

                  {/* HRA Rent Details */}
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      House Rent Allowance (HRA) Exemption Details
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-xs font-medium text-slate-600">Annual Rent Paid (₹)</label>
                        <Input
                          type="number"
                          placeholder="e.g. 180000"
                          value={taxForm.annualRentPaid}
                          onChange={(e) => setTaxForm({ ...taxForm, annualRentPaid: Number(e.target.value) })}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-600">Landlord PAN (if rent &gt; ₹1L)</label>
                        <Input
                          placeholder="ABCDE1234F"
                          value={taxForm.landlordPan}
                          onChange={(e) => setTaxForm({ ...taxForm, landlordPan: e.target.value.toUpperCase() })}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-600">Landlord Name</label>
                        <Input
                          placeholder="Landlord Name"
                          value={taxForm.landlordName}
                          onChange={(e) => setTaxForm({ ...taxForm, landlordName: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <Button
                  variant="outline"
                  onClick={() => taxMutation.mutate("DRAFT")}
                  disabled={taxMutation.isPending}
                >
                  Save Draft
                </Button>
                <Button
                  onClick={() => taxMutation.mutate("SUBMITTED")}
                  disabled={taxMutation.isPending}
                  className="bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  {taxMutation.isPending ? "Submitting..." : "Submit for Verification"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: FORM 16 CERTIFICATE */}
        <TabsContent value="form16" className="space-y-6 pt-4">
          <Card className="bg-white border-slate-200">
            <CardHeader className="border-b border-slate-100 pb-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <CardTitle className="text-lg font-bold text-slate-900">
                    Form 16 (TDS Certificate on Salary)
                  </CardTitle>
                  <CardDescription>
                    Official certificate under Section 203 of the Income Tax Act, 1961 for tax deducted at source.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    onClick={loadForm16}
                    disabled={isForm16Loading}
                    className="bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    {isForm16Loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 mr-2" />}
                    View Form 16 (FY {selectedFy})
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="text-center py-8 border-2 border-dashed border-slate-200 rounded-xl space-y-3">
                <FileSpreadsheet className="w-12 h-12 mx-auto text-indigo-400 stroke-1" />
                <h3 className="font-bold text-slate-800">Generate Form 16 for Assessment</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Click the button above to view your quarterly tax summary (Part A) and detailed Chapter VI-A taxable income calculations (Part B).
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: LOANS & ADVANCES */}
        <TabsContent value="loans" className="space-y-6 pt-4">
          <Card className="bg-white border-slate-200">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-lg font-bold text-slate-900">
                My Salary Advances & Company Loans
              </CardTitle>
              <CardDescription>
                Track your active loan balances, tenure, and monthly payroll deductions.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              {isLoansLoading ? (
                <div className="py-8 text-center text-slate-400">Loading loans...</div>
              ) : loans?.length === 0 ? (
                <EmptyState
                  icon={CreditCard}
                  title="No Active Loans"
                  description="You do not have any active salary advances or company loans."
                />
              ) : (
                <div className="space-y-6">
                  {loans?.map((loan: any) => (
                    <div key={loan.id} className="p-5 border border-slate-200 rounded-xl bg-slate-50/50 space-y-4">
                      <div className="flex justify-between items-start">
                        <div>
                          <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">
                            {loan.type.replace(/_/g, " ")}
                          </span>
                          <h4 className="text-lg font-bold text-slate-900 mt-0.5">
                            {formatCurrency(loan.principalAmount)}
                          </h4>
                          <p className="text-xs text-slate-500">
                            Tenure: {loan.tenureMonths} Months | Monthly EMI: {formatCurrency(loan.monthlyEmi)}
                          </p>
                        </div>
                        <Badge
                          className={
                            loan.status === "ACTIVE"
                              ? "bg-emerald-100 text-emerald-800"
                              : loan.status === "PAID_OFF"
                              ? "bg-slate-100 text-slate-700"
                              : "bg-amber-100 text-amber-800"
                          }
                        >
                          {loan.status}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white p-3 rounded-lg border border-slate-200 text-xs">
                        <div>
                          <p className="text-slate-400 font-medium">Principal</p>
                          <p className="font-bold text-slate-800">{formatCurrency(loan.principalAmount)}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-medium">Total Repaid</p>
                          <p className="font-bold text-emerald-600">{formatCurrency(loan.totalPaid)}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-medium">Remaining Balance</p>
                          <p className="font-bold text-rose-600">{formatCurrency(loan.remainingBalance)}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-medium">Monthly Deduction</p>
                          <p className="font-bold text-slate-800">{formatCurrency(loan.monthlyEmi)}</p>
                        </div>
                      </div>

                      {loan.repayments?.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs font-bold text-slate-700">Recent Deductions</p>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="text-xs">Month / Year</TableHead>
                                <TableHead className="text-xs">Amount Paid</TableHead>
                                <TableHead className="text-xs">Date</TableHead>
                                <TableHead className="text-xs text-right">Status</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {loan.repayments.slice(0, 5).map((rep: any) => (
                                <TableRow key={rep.id}>
                                  <TableCell className="text-xs font-medium">
                                    {getMonthName(rep.month)} {rep.year}
                                  </TableCell>
                                  <TableCell className="text-xs font-bold text-slate-800">
                                    {formatCurrency(rep.amount)}
                                  </TableCell>
                                  <TableCell className="text-xs text-slate-500">
                                    {new Date(rep.repaymentDate).toLocaleDateString()}
                                  </TableCell>
                                  <TableCell className="text-xs text-right">
                                    <Badge variant="outline" className="text-emerald-700 border-emerald-300">
                                      {rep.status}
                                    </Badge>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* MODAL: FORM 16 VIEW & PRINT */}
      <Dialog open={form16ModalOpen} onOpenChange={setForm16ModalOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-card border-border p-6">
          <DialogHeader className="print:hidden border-b pb-4">
            <div className="flex justify-between items-center">
              <div>
                <DialogTitle className="text-xl font-bold text-slate-900">
                  Form 16 Certificate - FY {selectedFy}
                </DialogTitle>
                <DialogDescription>
                  Certificate under Section 203 of the Income-Tax Act, 1961
                </DialogDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                className="print:hidden"
              >
                <Printer className="w-4 h-4 mr-2" /> Print Certificate
              </Button>
            </div>
          </DialogHeader>

          {form16Data && (
            <div className="space-y-6 pt-4 text-xs text-slate-800">
              {/* Employer / Employee Details */}
              <div className="grid grid-cols-2 gap-4 p-4 border border-slate-300 rounded-lg bg-slate-50">
                <div>
                  <p className="font-bold text-slate-900 uppercase">Employer Details</p>
                  <p className="text-sm font-semibold">{form16Data.employer?.name}</p>
                  <p>TAN: <span className="font-mono font-bold">{form16Data.employer?.tan}</span></p>
                  <p>PAN: <span className="font-mono font-bold">{form16Data.employer?.pan}</span></p>
                </div>
                <div>
                  <p className="font-bold text-slate-900 uppercase">Employee Details</p>
                  <p className="text-sm font-semibold">{form16Data.employee?.name}</p>
                  <p>PAN: <span className="font-mono font-bold">{form16Data.employee?.pan}</span></p>
                  <p>Employee Code: <span className="font-mono">{form16Data.employee?.employeeCode}</span></p>
                </div>
              </div>

              {/* Part A: Quarterly TDS Table */}
              <div className="space-y-2">
                <h4 className="font-bold text-sm text-slate-900 border-b pb-1">
                  PART A: Quarterly Summary of Tax Deducted & Deposited
                </h4>
                <Table className="border border-slate-200">
                  <TableHeader className="bg-slate-100">
                    <TableRow>
                      <TableHead>Quarter</TableHead>
                      <TableHead>Receipt / Challan No.</TableHead>
                      <TableHead className="text-right">Amount Paid (₹)</TableHead>
                      <TableHead className="text-right">Tax Deducted (₹)</TableHead>
                      <TableHead className="text-right">Tax Deposited (₹)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {form16Data.partA?.quarterlySummary?.map((q: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{q.quarter}</TableCell>
                        <TableCell className="font-mono text-[11px]">{q.receiptNumber}</TableCell>
                        <TableCell className="text-right">{formatCurrency(q.amountPaid)}</TableCell>
                        <TableCell className="text-right font-semibold text-rose-600">{formatCurrency(q.taxDeducted)}</TableCell>
                        <TableCell className="text-right font-bold text-emerald-600">{formatCurrency(q.taxDeposited)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Part B: Tax Computation */}
              <div className="space-y-2">
                <h4 className="font-bold text-sm text-slate-900 border-b pb-1">
                  PART B: Details of Salary Paid and Total Tax Computed
                </h4>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="flex justify-between p-2.5 bg-slate-50 border-b">
                    <span>1. Gross Salary (under section 17)</span>
                    <span className="font-bold">{formatCurrency(form16Data.partB?.grossSalary)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 border-b">
                    <span>2. Less: Standard Deduction (u/s 16(ia))</span>
                    <span className="font-semibold text-emerald-600">- {formatCurrency(form16Data.partB?.standardDeduction)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 border-b">
                    <span>3. Less: Professional Tax (u/s 16(iii))</span>
                    <span className="font-semibold text-emerald-600">- {formatCurrency(form16Data.partB?.professionalTax)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 border-b">
                    <span>4. Chapter VI-A Total Deductions (80C, 80D, 24b)</span>
                    <span className="font-semibold text-emerald-600">- {formatCurrency(form16Data.partB?.chapterVIA?.totalDeductions)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 bg-slate-50 border-b font-bold">
                    <span>5. Total Taxable Income</span>
                    <span>{formatCurrency(form16Data.partB?.totalTaxableIncome)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 border-b">
                    <span>6. Tax on Total Income</span>
                    <span>{formatCurrency(form16Data.partB?.taxOnTotalIncome)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 border-b">
                    <span>7. Less: Rebate u/s 87A</span>
                    <span className="font-semibold text-emerald-600">- {formatCurrency(form16Data.partB?.rebate87A)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 border-b">
                    <span>8. Health and Education Cess @ 4%</span>
                    <span>{formatCurrency(form16Data.partB?.healthAndEducationCess)}</span>
                  </div>
                  <div className="flex justify-between p-2.5 bg-indigo-50 font-bold text-indigo-900">
                    <span>9. Total Tax Payable (Net)</span>
                    <span>{formatCurrency(form16Data.partB?.taxPayable)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* v3.18.0 — SELF-REQUEST ENROLLMENT DIALOG */}
      <Dialog open={requestOpen} onOpenChange={setRequestOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Request insurance enrollment</DialogTitle>
            <DialogDescription>
              Pick a group scheme and confirm the monthly premium — HR reviews the request before it
              goes ACTIVE.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Scheme</label>
              {hasCatalog || fallbackSchemeOptions.length > 0 ? (
                <select
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
                  value={requestForm.schemeId}
                  onChange={(e) => {
                    const picked = schemeOptions.find((o) => o.schemeId === e.target.value);
                    setRequestForm({
                      ...requestForm,
                      schemeId: e.target.value,
                      monthlyPremium:
                        picked?.premium && picked.premium > 0
                          ? picked.premium
                          : requestForm.monthlyPremium,
                    });
                  }}
                >
                  <option value="">Select scheme…</option>
                  {schemeOptions.map((o) => (
                    <option key={o.schemeId || o.label} value={o.schemeId}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
                  The scheme catalogue is not available for your account — please ask HR to enroll you.
                </p>
              )}
              {schemeCatalogLoading && (
                <p className="text-[11px] text-slate-400">Loading schemes…</p>
              )}
              {!hasCatalog && fallbackSchemeOptions.length > 0 && (
                <p className="text-[11px] text-slate-400">
                  Showing schemes from your existing enrollments (catalogue unavailable).
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Policy number</label>
                <Input
                  placeholder="Policy / member id"
                  value={requestForm.policyNumber}
                  onChange={(e) => setRequestForm({ ...requestForm, policyNumber: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Monthly premium (₹)</label>
                <Input
                  type="number"
                  value={requestForm.monthlyPremium}
                  onChange={(e) =>
                    setRequestForm({ ...requestForm, monthlyPremium: Number(e.target.value) })
                  }
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRequestOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-indigo-600 text-white hover:bg-indigo-700"
              onClick={() => requestMutation.mutate()}
              disabled={requestMutation.isPending || !requestForm.schemeId}
            >
              {requestMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : null}
              Submit request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: PAYSLIP PREVIEW (EXISTING) */}
      <Dialog
        open={selectedPayslip !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelectedPayslip(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl bg-card border-border max-h-[90vh] overflow-y-auto">
          <DialogHeader className="print:hidden">
            <DialogTitle>Monthly Payslip Breakdown</DialogTitle>
            <DialogDescription className="hidden">Official payslip breakdown</DialogDescription>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => selectedPayslip && handleDownloadPayslip(selectedPayslip)}
                disabled={payslipDownloading}
                className={EXPORT_PDF_BTN}
              >
                <FileText className="h-3.5 w-3.5" />
                {payslipDownloading ? "Generating…" : "Download PDF"}
              </button>
              <button
                type="button"
                onClick={() => selectedPayslip && handleDownloadPayslip(selectedPayslip, true)}
                disabled={payslipDownloading}
                className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg border border-border bg-background text-foreground text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60"
              >
                Print View
              </button>
            </div>
          </DialogHeader>

          {selectedPayslip && (
            <div className="space-y-4 pt-2 text-xs">
              <div className="text-center border-b pb-4">
                <h3 className="text-lg font-bold text-slate-900 uppercase">
                  {selectedPayslip.breakdown?.meta?.companyName || selectedPayslip.company?.name || "Company"}
                </h3>
                <p className="text-slate-500">
                  Payslip for {getMonthName(selectedPayslip.month)} {selectedPayslip.year}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h4 className="font-bold text-slate-800 border-b pb-1 mb-2">Earnings</h4>
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Basic Pay:</span>
                      <span className="font-semibold">{formatCurrency(selectedPayslip.basicPay)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Allowances:</span>
                      <span className="font-semibold">{formatCurrency(selectedPayslip.allowances)}</span>
                    </div>
                  </div>
                </div>
                <div>
                  <h4 className="font-bold text-slate-800 border-b pb-1 mb-2">Deductions</h4>
                  <div className="space-y-1">
                    {/* v3.18.0: TDS row (only when the payslip carries it) */}
                    {detailIncomeTax != null && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Income Tax (TDS):</span>
                        <span className="font-semibold text-rose-600">
                          {formatCurrency(Number(detailIncomeTax) || 0)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Deductions:</span>
                      <span className="font-semibold text-rose-600">{formatCurrency(selectedPayslip.deductions)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* v3.18.0 — EMPLOYER CONTRIBUTIONS (rendered only when present) */}
              {(detailEmployerPf != null || detailEmployerEsi != null) && (
                <div className="rounded-lg border border-emerald-100 bg-emerald-50/60 p-3">
                  <h4 className="mb-2 border-b border-emerald-100 pb-1 font-bold text-emerald-900">
                    Employer Contributions <span className="font-medium text-emerald-700">(paid by the company — not deducted from you)</span>
                  </h4>
                  <div className="space-y-1">
                    {detailEmployerPf != null && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Employer PF:</span>
                        <span className="font-semibold">{formatCurrency(Number(detailEmployerPf) || 0)}</span>
                      </div>
                    )}
                    {detailEmployerEsi != null && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Employer ESI:</span>
                        <span className="font-semibold">{formatCurrency(Number(detailEmployerEsi) || 0)}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* v3.18.0 — INSURANCE (EMPLOYEE-PAID) (rendered only when present) */}
              {(detailInsuranceItems.length > 0 || detailInsuranceTotal != null) && (
                <div className="rounded-lg border border-violet-100 bg-violet-50/60 p-3">
                  <h4 className="mb-2 border-b border-violet-100 pb-1 font-bold text-violet-900">
                    Insurance (employee-paid)
                  </h4>
                  <div className="space-y-1">
                    {detailInsuranceItems.map((it: any, idx: number) => (
                      <div key={it.id || idx} className="flex justify-between">
                        <span className="text-slate-600">
                          {it.label || it.name || it.schemeName || "Insurance"}
                          {it.taxSection ? ` (${it.taxSection})` : ""}
                          :
                        </span>
                        <span className="font-semibold">
                          {formatCurrency(Number(it.amount ?? it.premium ?? it.monthlyPremium ?? 0))}
                        </span>
                      </div>
                    ))}
                    {detailInsuranceTotal != null && (
                      <div className="flex justify-between border-t border-violet-100 pt-1 font-bold text-violet-900">
                        <span>Insurance total:</span>
                        <span className="tabular-nums">
                          {formatCurrency(Number(detailInsuranceTotal) || 0)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* v3.18.0 — STATUTORY SUMMARY (EPF/ESI wages + regime) */}
              {(detailPfWages != null || detailEsiWages != null || detailRegime) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                  <span className="font-semibold uppercase tracking-wide text-slate-400">Statutory:</span>
                  {detailPfWages != null && (
                    <span>
                      EPF wages:{" "}
                      <strong className="tabular-nums text-slate-700">
                        {formatCurrency(Number(detailPfWages) || 0)}
                      </strong>
                    </span>
                  )}
                  {detailEsiWages != null && (
                    <span>
                      ESI wages:{" "}
                      <strong className="tabular-nums text-slate-700">
                        {formatCurrency(Number(detailEsiWages) || 0)}
                      </strong>
                    </span>
                  )}
                  {detailRegime && (
                    <span>
                      Regime: <strong className="text-slate-700">{String(detailRegime)}</strong>
                    </span>
                  )}
                </div>
              )}

              <div className="p-3 bg-indigo-50 rounded-lg flex justify-between items-center font-bold text-sm text-indigo-900">
                <span>Net Salary Payable:</span>
                <span>{formatCurrency(selectedPayslip.netSalary)}</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
