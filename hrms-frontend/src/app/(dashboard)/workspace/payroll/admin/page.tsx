"use client";

import api, { API_BASE_URL } from "@/lib/api";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { payrollApi } from "@/lib/api/payroll";
import PreRunAdjustments from "@/components/payroll/PreRunAdjustments";
import { financeApi } from "@/lib/api/finance";
import {
  Calculator,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  FileSpreadsheet,
  AlertCircle,
  Ban,
  RefreshCw,
  UserMinus,
  Check,
  X,
  Gift,
  Landmark,
  Mail,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
  DialogDescription,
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
import { TableSkeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { generatePayslipPdf, generateTablePdf, downloadPdf, loadLogoDataUrl } from "@/lib/pdf";
import { EXPORT_EXCEL_OUTLINE_BTN, EXPORT_PDF_BTN, EXPORT_PDF_OUTLINE_BTN } from "@/lib/ui-styles";
import { SectionCard, twoCol } from "@/components/ui/kit";
import { AreaTrend, DonutChart, compact } from "@/components/ui/charts";
import { usePdfBranding } from "@/lib/use-pdf-branding";
import { getCompanyCurrency, useCurrency } from "@/lib/currency";
import BatchPayrollPanel from "@/components/payroll/BatchPayrollPanel";
import { PayrollImportModal } from "@/components/payroll/PayrollImportModal";
import { ComingSoonStrip } from "@/components/common/ComingSoon";

// Month names for the statutory Register of Wages (Excel) download filename
const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function HRPayrollDashboard() {
  const queryClient = useQueryClient();

  // v3.9.8: branding for payslip PDFs (logo, office address, powered-by)
  const branding = usePdfBranding();

  // State for Month/Year filtering
  const currentDate = new Date();
  const [selectedMonth, setSelectedMonth] = useState(
    (currentDate.getMonth() + 1).toString(),
  );
  const [selectedYear, setSelectedYear] = useState(
    currentDate.getFullYear().toString(),
  );

  // v3.13.0: graphical payroll insights (12-month trend + department split)
  const { data: insights } = useQuery({
    queryKey: ["payrollInsights", selectedYear],
    queryFn: () => payrollApi.insights(Number(selectedYear)),
  });


  // State for the Payslip View Modal
  const [selectedPayslip, setSelectedPayslip] = useState<any>(null);

  // State for Generation Modal
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [empToGenerate, setEmpToGenerate] = useState("");

  // --- NEW: Template Engine State ---
  const [annualCtc, setAnnualCtc] = useState<number | "">("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");

    const getToken = () => localStorage.getItem("hrms_token");

  // --- ADD THESE STATE VARIABLES ---
  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState(false);
  const [empForSalary, setEmpForSalary] = useState("");
  const [salaryForm, setSalaryForm] = useState({
    basicSalary: 0,
    hra: 0,
    conveyanceAllowance: 0,
    medicalAllowance: 0,
    specialAllowance: 0,
    pfContribution: 0,
    taxDeduction: 0,
    professionalTax: 0,
  });
  const [customSalaryComponents, setCustomSalaryComponents] = useState<any[]>([]);

  // Hold / Release state
  const [isHoldModalOpen, setIsHoldModalOpen] = useState(false);
  const [holdRecordId, setHoldRecordId] = useState("");
  const [holdReason, setHoldReason] = useState("");

  // v3.51.0 — bulk import modals (salary structures / historical payrolls)
  const [importModalMode, setImportModalMode] = useState<"salary-structures" | "historical" | null>(null);

  // F&F Settlement state
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false);
  const [settlementEmpId, setSettlementEmpId] = useState("");
  const [settlementExitDate, setSettlementExitDate] = useState(new Date().toISOString().split("T")[0]);
  const [settlementShortfall, setSettlementShortfall] = useState(0);
  const [settlementBonus, setSettlementBonus] = useState(0);
  const [settlementDeductions, setSettlementDeductions] = useState(0);
  const [settlementRemarks, setSettlementRemarks] = useState("");
  const [settlementData, setSettlementData] = useState<any>(null);
  const [isCalculatingSettlement, setIsCalculatingSettlement] = useState(false);
  const [isProcessingSettlement, setIsProcessingSettlement] = useState(false);

  // Tax Declarations Verification dialog state
  const [isTaxVerifModalOpen, setIsTaxVerifModalOpen] = useState(false);

  // Fetch Templates
  const { data: templates } = useQuery({
    queryKey: ["salaryTemplates"],
    queryFn: async () => {
      const res = await api.get(`/payroll/templates`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      return res.data;
    },
  });

  // --- ADD THIS MUTATION ---
  const salaryMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/payroll/salary-structure`,
        {
          employeeId: empForSalary,
          annualCTC: Number(annualCtc) || (salaryForm.basicSalary * 12) || 0,
          ...salaryForm,
          customComponents: customSalaryComponents,
        },
        { headers: { Authorization: `Bearer ${getToken()}` } },
      );
    },
    onSuccess: () => {
      setIsSalaryModalOpen(false);
      alert("Salary structure assigned! You can now run their payroll.");
      // Reset form
      setEmpForSalary("");
      setAnnualCtc("");
      setSelectedTemplateId("");
      setCustomSalaryComponents([]);
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || err.message || "Failed to assign salary structure");
    },
  });

  // 1. Fetch Payroll Records for the selected month
  const { data: payrolls, isLoading: loadingPayrolls } = useQuery({
    queryKey: ["companyPayroll", selectedMonth, selectedYear],
    queryFn: async () => {
      const res = await api.get(`/payroll/company`, {
        params: { month: selectedMonth, year: selectedYear },
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      return res.data;
    },
  });

  // 2. Fetch Employees (for the dropdown in the Generate Modal)
  const { data: employees } = useQuery({
    queryKey: ["companyEmployees"],
    queryFn: async () => {
      const res = await api.get(`/employees`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      return res.data;
    },
  });

  // 3. Generate Payroll Mutation
  const generateMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/payroll/generate`,
        {
          employeeId: empToGenerate,
          month: parseInt(selectedMonth),
          year: parseInt(selectedYear),
        },
        { headers: { Authorization: `Bearer ${getToken()}` } },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["companyPayroll", selectedMonth, selectedYear],
      });
      setIsGenerateModalOpen(false);
      setEmpToGenerate("");
      alert("Payroll generated successfully!");
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || "Failed to generate payroll");
    },
  });

  // UI Helpers — company-configured currency (defaults to INR)
  const { format: formatCompanyCurrency } = useCurrency();
  const formatCurrency = (amount: number) => {
    return formatCompanyCurrency(amount, { decimals: 2 });
  };

  // v3.37.0 FIX — India FY runs April–March: Jan–Mar belong to the
  // PREVIOUS year's FY (Form 24Q Q4 of Jan 2026 = FY 2025-26, not 2026-27).
  const financialYearFor = (year: number, month: number) =>
    month <= 3 ? `${year - 1}-${year}` : `${year}-${year + 1}`;

  // v3.37.0 FIX — the toolbar "Search employee..." input was never wired
  // to state and filtered nothing.
  const [adminSearch, setAdminSearch] = useState("");
  const filteredPayrolls = (payrolls || []).filter((record: any) => {
    const q = adminSearch.trim().toLowerCase();
    if (!q) return true;
    const name =
      `${record.employee?.firstName || ""} ${record.employee?.lastName || ""}`.toLowerCase();
    return (
      name.includes(q) ||
      (record.employee?.employeeCode || "").toLowerCase().includes(q) ||
      (record.employee?.loginUsername || "").toLowerCase().includes(q)
    );
  });

  // ✅ Official payslip PDF via jsPDF (replaces window.print canvas flow)
  const handleAdminPayslipPdf = async (payslip: any) => {
    const bd = payslip.breakdown || {};
    const currency =
      payslip.company?.settings?.currency ||
      getCompanyCurrency(JSON.parse(localStorage.getItem("user") || "{}"));
    const earningLabels: Record<string, string> = {
      basic: "Basic Pay", dearnessAllowance: "Dearness Allowance", hra: "HRA", conveyance: "Conveyance",
      medical: "Medical", special: "Special Allowance", otherAllowances: "Other Allowances",
      customEarnings: "Custom Earnings", overtimePay: "Overtime",
      nightShift: "Night Shift Allowance", arrearsPay: "Arrears",
    };
    const deductionLabels: Record<string, string> = {
      pf: "Provident Fund", employeeEsi: "ESI", profTax: "Professional Tax",
      tax: "TDS", loanDeduction: "Loan EMI", customDeductions: "Other Deductions",
      lop: "Unpaid Leave LOP",
    };
    // v3.37.0 FIX — the payslip must show EARNED amounts and only real
    // employee deductions. The old code iterated every breakdown key,
    // printing "₹NaN" for object/string keys (insurance, tdsSource) and
    // listing employer costs (employerPf/employerEsi) as deductions.
    const EARNED_KEYS = [
      "earnedBasic", "earnedDa", "earnedHra", "earnedConveyance",
      "earnedMedical", "earnedSpecial", "earnedOtherAllowances",
      "earnedCustomEarnings", "overtimePay", "arrearsPay",
    ];
    const DEDUCTION_KEYS = [
      "pf", "employeeEsi", "profTax", "tax", "loanDeduction",
      "customDeductions", "lop",
    ];
    const pickEntries = (obj: any, keys: string[], labels: Record<string, string>) =>
      keys
        .map((k) => ({ k, v: Number(obj?.[k]) }))
        .filter(({ v }) => Number.isFinite(v) && v !== 0)
        .map(({ k, v }) => ({ label: labels[k] || k, amount: v }));
    const emp = payslip.employee || {};
    // v3.9.8 branding: signed payload logo, else the Settings → Branding one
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
      designation: emp.designation?.name,
      department: emp.department?.name,
      branchName: empBranch.name || bd.meta?.branchName,
      joiningDate: emp.joiningDate,
      uanNumber: emp.uanNumber || emp.uanNumberValue,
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
        logoDataUrl,
        poweredBy: branding.poweredBy,
      },
      earnings: [
        ...pickEntries(bd.earnings, EARNED_KEYS, earningLabels),
        // Bonus is paid in full on top of earned wages
        ...(Number(bd.bonuses?.total) ? [{ label: "Bonus", amount: Number(bd.bonuses.total) }] : []),
      ],
      deductions: [
        ...pickEntries(bd.deductions, DEDUCTION_KEYS, deductionLabels),
        // Group-insurance premium is part of the deduction total
        ...(Number(bd.deductions?.insurance?.total)
          ? [{ label: "Insurance", amount: Number(bd.deductions.insurance.total) }]
          : []),
      ],
      // v3.37.0 FIX — employer contributions come from the statutory
      // snapshot the engine already computed (the old recomputation
      // divided the annual EPF ceiling by 12 and called it EPS).
      employerContribs: {
        epfEr: Number(bd.statutory?.employerPf ?? 0) || undefined,
        eps: Number(bd.statutory?.employerEps ?? 0) || undefined,
        edli:
          Number(bd.statutory?.pfWages ?? 0) > 0
            ? Math.round(Math.min(Number(bd.statutory.pfWages), 25000) * 0.005)
            : undefined,
        esicEr: Number(bd.statutory?.employerEsi ?? 0) || undefined,
      },
      grossEarnings: Number(
        bd.earnings?.earnedGross ?? bd.earnings?.total ?? payslip.netSalary ?? 0,
      ) + Number(bd.bonuses?.total ?? 0),
      totalDeductions: Number(bd.deductions?.total ?? payslip.deductions ?? 0),
      netSalary: Number(payslip.netSalary ?? 0),
      payslipNumber: payslip.id?.slice(0, 8)?.toUpperCase(),
    });
    downloadPdf(doc, `payslip_${emp.employeeCode || emp.id || "employee"}_${String(payslip.month).padStart(2, "0")}_${payslip.year}.pdf`);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "APPROVED":
      case "PAID":
        return (
          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
            <CheckCircle2 className="w-3 h-3 mr-1" /> {status}
          </Badge>
        );
      case "DRAFT":
        return (
          <Badge className="bg-amber-50 text-amber-700 border-amber-200">
            <Clock className="w-3 h-3 mr-1" /> Draft
          </Badge>
        );
      case "HELD":
        return (
          <Badge className="bg-rose-50 text-rose-700 border-rose-200">
            <AlertCircle className="w-3 h-3 mr-1" /> On Hold
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  // Status Update Mutation (DRAFT -> APPROVED)
  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      await api.patch(`/payroll/${id}/status`,
        { status },
        { headers: { Authorization: `Bearer ${getToken()}` } },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["companyPayroll", selectedMonth, selectedYear],
      });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || "Failed to update status");
    },
  });

  // Hold Payroll Mutation
  const holdMutation = useMutation({
    mutationFn: async () => {
      return payrollApi.holdPayroll(holdRecordId, holdReason);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["companyPayroll", selectedMonth, selectedYear],
      });
      setIsHoldModalOpen(false);
      setHoldRecordId("");
      setHoldReason("");
      alert("Payroll placed on hold.");
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to hold payroll");
    },
  });

  // Release Payroll Mutation
  const releaseMutation = useMutation({
    mutationFn: async (id: string) => {
      return payrollApi.releasePayroll(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["companyPayroll", selectedMonth, selectedYear],
      });
      alert("Payroll released from hold and marked as APPROVED.");
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to release payroll");
    },
  });

  // Query Company Tax Declarations
  const { data: companyTaxDeclarations, refetch: refetchTaxDecs } = useQuery({
    queryKey: ["companyTaxDeclarations", selectedYear],
    queryFn: async () => {
      try {
        const fy = financialYearFor(Number(selectedYear), Number(selectedMonth));
        return await payrollApi.listCompanyTaxDeclarations(fy);
      } catch {
        return [];
      }
    },
    enabled: isTaxVerifModalOpen,
  });

  // Verify Tax Declaration Mutation
  const verifyTaxMutation = useMutation({
    mutationFn: async ({ id, status, rejectionReason }: { id: string; status: "APPROVED" | "REJECTED"; rejectionReason?: string }) => {
      return payrollApi.verifyTaxDeclaration(id, { status, rejectionReason });
    },
    onSuccess: () => {
      refetchTaxDecs();
      alert("Tax declaration status updated!");
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to update tax declaration");
    },
  });

  // Handle Calculate Settlement
  const handleCalculateSettlement = async () => {
    if (!settlementEmpId) {
      alert("Please select an employee.");
      return;
    }
    setIsCalculatingSettlement(true);
    try {
      const data = await payrollApi.calculateSettlement({
        employeeId: settlementEmpId,
        exitDate: settlementExitDate,
        noticeShortfallDays: Number(settlementShortfall) || 0,
        additionalBonus: Number(settlementBonus) || 0,
        additionalDeductions: Number(settlementDeductions) || 0,
        remarks: settlementRemarks,
      });
      setSettlementData(data);
    } catch (err: any) {
      alert(err.response?.data?.message || "Settlement calculation failed.");
    } finally {
      setIsCalculatingSettlement(false);
    }
  };

  // Handle Process Settlement
  const handleProcessSettlement = async () => {
    if (!confirm("Are you sure you want to process Full & Final settlement? This will mark the employee as TERMINATED.")) {
      return;
    }
    setIsProcessingSettlement(true);
    try {
      await payrollApi.processSettlement({
        employeeId: settlementEmpId,
        exitDate: settlementExitDate,
        noticeShortfallDays: Number(settlementShortfall) || 0,
        additionalBonus: Number(settlementBonus) || 0,
        additionalDeductions: Number(settlementDeductions) || 0,
        remarks: settlementRemarks,
      });
      alert("Full & Final Settlement completed successfully!");
      setIsSettlementModalOpen(false);
      setSettlementData(null);
      setSettlementEmpId("");
      queryClient.invalidateQueries({ queryKey: ["companyPayroll", selectedMonth, selectedYear] });
    } catch (err: any) {
      alert(err.response?.data?.message || "Failed to process settlement.");
    } finally {
      setIsProcessingSettlement(false);
    }
  };

  // Calculate Summary Stats
  const totalPayout =
    payrolls?.reduce((sum: number, record: any) => sum + record.netSalary, 0) ||
    0;
  const totalDeductions =
    payrolls?.reduce(
      (sum: number, record: any) => sum + record.deductions,
      0,
    ) || 0;

  useEffect(() => {
    if (selectedTemplateId === "custom") {
      // Manual input mode for contractual / custom fixed salary
      return;
    }

    if (
      selectedTemplateId &&
      selectedTemplateId !== "none" &&
      annualCtc &&
      Number(annualCtc) > 0
    ) {
      const template = templates?.find((t: any) => t.id === selectedTemplateId);
      if (template) {
        const monthlyCtc = Number(annualCtc) / 12;

        // Calculate standard percentages
        const basic = monthlyCtc * (template.basicPercentOfCtc / 100);
        const hra = monthlyCtc * (template.hraPercentOfCtc / 100);
        const pf = basic * (template.pfPercentOfBasic / 100);

        // Fixed/Percentage Monthly Allowances
        const conveyance = template.isConveyancePercent
          ? monthlyCtc * (template.conveyanceFixed / 100)
          : template.conveyanceFixed;
        
        const medical = template.isMedicalPercent
          ? monthlyCtc * (template.medicalFixed / 100)
          : template.medicalFixed;
        
        const profTax = template.isProfTaxPercent
          ? monthlyCtc * (template.profTaxFixed / 100)
          : template.profTaxFixed;

        // Custom Components Calculation
        let customEarningsTotal = 0;
        const calculatedCustom = (Array.isArray(template.customComponents) ? template.customComponents : []).map((comp: any) => {
          let calculatedValue = Number(comp.value) || 0;
          if (comp.calculationType === "PERCENT_OF_CTC") {
            calculatedValue = monthlyCtc * (Number(comp.value) / 100);
          } else if (comp.calculationType === "PERCENT_OF_BASIC") {
            calculatedValue = basic * (Number(comp.value) / 100);
          }
          calculatedValue = Math.round(calculatedValue);

          if (comp.type === "EARNING") {
            customEarningsTotal += calculatedValue;
          }

          return {
            ...comp,
            value: calculatedValue,
          };
        });
        setCustomSalaryComponents(calculatedCustom);

        // Special Allowance is the "Balance" (Monthly CTC minus all other fixed components & PF)
        const fixedComponents =
          basic + hra + conveyance + medical + pf + customEarningsTotal;
        const special = monthlyCtc - fixedComponents;

        // Auto-fill the form with calculations
        setSalaryForm({
          basicSalary: Math.round(basic),
          hra: Math.round(hra),
          conveyanceAllowance: Math.round(conveyance),
          medicalAllowance: Math.round(medical),
          specialAllowance: Math.round(special > 0 ? special : 0), // Prevents negative allowance
          pfContribution: Math.round(pf),
          taxDeduction: 0, // Defaults to 0 since it's typically a manual variable
          professionalTax: Math.round(profTax),
        });
      }
    }
  }, [annualCtc, selectedTemplateId, templates]);

  // Mapping lists for Base UI Select value lookup
  const employeeSelectItems = employees?.map((emp: any) => ({
    value: emp.id,
    label: `${emp.firstName} ${emp.lastName}`
  })) || [];

  const generateEmployeeSelectItems = employees?.map((emp: any) => ({
    value: emp.id,
    label: `${emp.firstName} ${emp.lastName} (${emp.employeeCode || ""})`
  })) || [];

  const templateSelectItems = [
    { value: "custom", label: "Custom / Fixed Salary (Contractual)" },
    ...(templates?.map((t: any) => ({
      value: t.id,
      label: t.name
    })) || [])
  ];

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      {/* HEADER & CONTROLS */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
        {/* Header */}
        <div>
          <h1 className="type-large-title font-bold text-foreground tracking-tight">Payroll Management</h1>
          <p className="type-subhead text-label-secondary mt-1">Review, approve, and print employee payslips.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link href="/workspace/payroll/statutory">
            <Button variant="outline" className="gap-2 bg-card text-foreground border border-slate-200 apple-shadow-card">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              Statutory Compliance (PF & ESI)
            </Button>
          </Link>

          <div className="flex items-center gap-2 bg-card p-1.5 rounded-[12px] apple-shadow-card border-0 dark:border dark:border-hairline dark:border-separator">
            <CalendarIcon className="w-5 h-5 text-slate-400 ml-2" />
          <Select
            value={selectedMonth}
            onValueChange={(val) => setSelectedMonth(val || "")}
          >
            <SelectTrigger className="w-[140px] border-none shadow-none focus:ring-0">
              <SelectValue placeholder="Month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">January</SelectItem>
              <SelectItem value="2">February</SelectItem>
              <SelectItem value="3">March</SelectItem>
              <SelectItem value="4">April</SelectItem>
              <SelectItem value="5">May</SelectItem>
              <SelectItem value="6">June</SelectItem>
              <SelectItem value="7">July</SelectItem>
              <SelectItem value="8">August</SelectItem>
              <SelectItem value="9">September</SelectItem>
              <SelectItem value="10">October</SelectItem>
              <SelectItem value="11">November</SelectItem>
              <SelectItem value="12">December</SelectItem>
            </SelectContent>
          </Select>

          <div className="w-px h-6 bg-slate-200"></div>

          <Select
            value={selectedYear}
            onValueChange={(val) => setSelectedYear(val || "")}
          >
            <SelectTrigger className="w-[100px] border-none shadow-none focus:ring-0">
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {/* v3.37.0 — dynamic years: the hardcoded 2024–2026 list
                  would have broken in Jan 2027. */}
              {Array.from({ length: 8 }, (_, i) => new Date().getFullYear() + 1 - i).map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          </div>
        </div>
      </div>

      {/* AI Studio cross-link: pre-disbursement anomaly checks (v3.9.6) */}
      <ComingSoonStrip
        title="AI payroll anomaly guard"
        description="EPF-applicability, gross-variance, duplicate-payout and impossible-paid-days checks — try the live detector in AI Studio; auto-run during Review & Approve ships next."
        href="/workspace/ai"
        hrefLabel="Open AI Studio"
      />

      {/* STATS CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-card rounded-[20px] p-5 sm:p-6 apple-shadow-card border-0 dark:border dark:border-hairline dark:border-separator flex items-center space-x-4">
          <div className="size-12 rounded-[12px] bg-primary/12 text-primary flex items-center justify-center">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div>
            <p className="type-caption font-semibold text-label-secondary uppercase tracking-wider">
              Total Net Payout
            </p>
            <h3 className="type-title-1 font-bold text-foreground tabular-nums mt-1">
              {formatCurrency(totalPayout)}
            </h3>
          </div>
        </div>

        <div className="bg-card rounded-[20px] p-5 sm:p-6 apple-shadow-card border-0 dark:border dark:border-hairline dark:border-separator flex items-center space-x-4">
          <div className="size-12 rounded-[12px] bg-[rgba(255,59,48,0.15)] text-destructive flex items-center justify-center">
            <TrendingDown className="w-6 h-6" />
          </div>
          <div>
            <p className="type-caption font-semibold text-label-secondary uppercase tracking-wider">
              Total Deductions
            </p>
            <h3 className="type-title-1 font-bold text-foreground tabular-nums mt-1">
              {formatCurrency(totalDeductions)}
            </h3>
          </div>
        </div>

        <div className="bg-card rounded-[20px] p-5 sm:p-6 apple-shadow-card border-0 dark:border dark:border-hairline dark:border-separator flex items-center space-x-4">
          <div className="size-12 rounded-[12px] bg-[rgba(52,199,89,0.15)] text-status-green flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <p className="type-caption font-semibold text-label-secondary uppercase tracking-wider">
              Processed Employees
            </p>
            <h3 className="type-title-1 font-bold text-foreground tabular-nums mt-1">
              {payrolls?.length || 0}
            </h3>
          </div>
        </div>
      </div>

      {/* ✅ BATCH PAYROLL — process multiple employees at once */}
      {/* ✅ PRE-RUN ADJUSTMENTS — manual LOP & extras (v3.42.6) */}
      <PreRunAdjustments month={selectedMonth} year={selectedYear} />

      <BatchPayrollPanel month={selectedMonth} year={selectedYear} />

      {/* TABLE AND ACTIONS */}
      <div className="bg-card rounded-[20px] border-0 dark:border dark:border-hairline dark:border-separator apple-shadow-card overflow-hidden">
        {/* Table Toolbar */}
        <div className="p-4 border-b border-hairline border-separator/50 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search employee..."
              value={adminSearch}
              onChange={(e) => setAdminSearch(e.target.value)}
              className="pl-9 h-9 bg-fill border-0 rounded-[10px] text-[13px]"
            />
          </div>

          <div className="flex gap-2 flex-wrap">
            {/* SALARY SHEET PDF (jsPDF, client-side) */}
            <Button
              variant="outline"
              className={EXPORT_PDF_OUTLINE_BTN}
              onClick={async () => {
                const rows = (payrolls || []).map((p: any) => [
                  `${p.employee?.firstName || ""} ${p.employee?.lastName || ""}`.trim(),
                  p.employee?.employeeCode || "—",
                  Number(p.basicPay ?? 0),
                  Number(p.allowances ?? 0),
                  Number(p.deductions ?? 0),
                  Number(p.netSalary ?? 0),
                ]);
                if (rows.length === 0) {
                  alert("No payroll records found for this period. Please process payroll first.");
                  return;
                }
                const doc = await generateTablePdf({
                  title: "Monthly Salary Sheet (ECR)",
                  orgName: payrolls?.[0]?.company?.name || branding.companyName || "",
                  subtitle: `Month: ${new Date(Number(selectedYear), Number(selectedMonth) - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" })}`,
                  filename: `salary_sheet_${selectedMonth}_${selectedYear}.pdf`,
                  currency: getCompanyCurrency(JSON.parse(localStorage.getItem("user") || "{}")),
                  logoDataUrl: branding.logoDataUrl,
                  poweredBy: branding.poweredBy,
                  signature:
                    branding.showSignature && (branding.signatoryName || branding.signatureDataUrl)
                      ? {
                          name: branding.signatoryName,
                          designation: branding.signatoryDesignation,
                          imageDataUrl: branding.signatureDataUrl,
                        }
                      : undefined,
                  columns: [
                    { header: "Employee", width: 2.4 },
                    { header: "Code", width: 1 },
                    { header: "Basic", width: 1.2, align: "right" },
                    { header: "Allowances", width: 1.2, align: "right" },
                    { header: "Deductions", width: 1.2, align: "right" },
                    { header: "Net Pay", width: 1.3, align: "right" },
                  ],
                  rows,
                  moneyCols: [2, 3, 4, 5],
                  footerRow: [
                    "Total", "",
                    (payrolls || []).reduce((a: number, p: any) => a + Number(p.basicPay ?? 0), 0),
                    (payrolls || []).reduce((a: number, p: any) => a + Number(p.allowances ?? 0), 0),
                    (payrolls || []).reduce((a: number, p: any) => a + Number(p.deductions ?? 0), 0),
                    (payrolls || []).reduce((a: number, p: any) => a + Number(p.netSalary ?? 0), 0),
                  ],
                });
                downloadPdf(doc, `salary_sheet_${selectedMonth}_${selectedYear}.pdf`);
              }}
            >
              <FileText className="w-3.5 h-3.5 mr-1.5 text-rose-600" /> Salary Sheet PDF
            </Button>

            {/* MONTHLY SALARY SHEET & ECR COMPLIANCE EXPORT */}
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={async () => {
                try {
                  const res = await payrollApi.getMonthlySalarySheet(Number(selectedMonth), Number(selectedYear));
                  const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv;charset=utf-8;" }));
                  const link = document.createElement("a");
                  link.href = url;
                  link.setAttribute("download", `salary_sheet_ecr_${selectedMonth.padStart(2, "0")}_${selectedYear}.csv`);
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
              <Download className="w-3.5 h-3.5 mr-1.5 text-emerald-600" /> Salary Sheet (ECR)
            </Button>

            {/* v3.51.0 — BULK IMPORT: salary structures + historical payrolls */}
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              title="Bulk import salary structures from an Excel/CSV file (upserts each employee's structure)"
              onClick={() => setImportModalMode("salary-structures")}
            >
              <Upload className="w-3.5 h-3.5 mr-1.5 text-indigo-600" /> Import Salary Structures
            </Button>
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              title="Bulk import old payroll months (records saved as PAID so history stays complete)"
              onClick={() => setImportModalMode("historical")}
            >
              <Upload className="w-3.5 h-3.5 mr-1.5 text-violet-600" /> Import Historical Payrolls
            </Button>

            {/* STATUTORY REGISTER OF WAGES (EXCEL) — mirrors the business payroll template */}
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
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
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5 text-emerald-600" /> Register (Excel)
            </Button>

            {/* v3.21.0: 4-SHEET PAYROLL REGISTER (EXCEL) — corporate template */}
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={async () => {
                try {
                  const res = await financeApi.getRegister4SheetXlsx(Number(selectedMonth), Number(selectedYear));
                  const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
                  const link = document.createElement("a");
                  const monthName = MONTH_LABELS[Number(selectedMonth) - 1] || selectedMonth;
                  link.href = url;
                  link.setAttribute("download", `Payroll_Register_4Sheet_${monthName}_${selectedYear}.xlsx`);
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
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5 text-emerald-600" /> Register (4-Sheet)
            </Button>

            {/* v3.21.0: FINANCE DASHBOARD — employer cost, bonuses & registers */}
            <Link
              href="/workspace/finance"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
            >
              <Landmark className="w-3.5 h-3.5 mr-1.5 text-indigo-600" /> Finance Dashboard
            </Link>

            {/* BANK PAYOUT ADVICE CSV (NEFT / RTGS BULK UPLOAD) */}
            <button
              type="button"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              title="Download NEFT/RTGS bank payout advice CSV for this month"
              onClick={async () => {
                try {
                  const res = await api.get("/payroll/bank-advice", {
                    params: { month: Number(selectedMonth), year: Number(selectedYear) },
                    responseType: "blob",
                  });
                  const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv;charset=utf-8;" }));
                  const link = document.createElement("a");
                  link.href = url;
                  link.setAttribute("download", `bank_payout_advice_${selectedMonth.padStart(2, "0")}_${selectedYear}.csv`);
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  window.URL.revokeObjectURL(url);
                } catch (err: any) {
                  alert(err?.response?.data?.message || "No approved payroll records found for bank advice.");
                }
              }}
            >
              <Landmark className="w-3.5 h-3.5" /> Bank Advice (.csv)
            </button>

            {/* ACCOUNTING JOURNAL VOUCHER (JV) EXPORT */}
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={async () => {
                try {
                  const res = await payrollApi.getJournalVoucher(Number(selectedMonth), Number(selectedYear), "csv");
                  const url = window.URL.createObjectURL(new Blob([res.data]));
                  const link = document.createElement("a");
                  link.href = url;
                  link.setAttribute("download", `payroll_jv_${selectedMonth}_${selectedYear}.csv`);
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  window.URL.revokeObjectURL(url);
                } catch (err: any) {
                  let msg = "No payroll records found for this period. Please run payroll first.";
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
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5 text-indigo-600" /> Accounting JV
            </Button>

            {/* FORM 24Q e-TDS EXPORT */}
            <Button
              variant="outline"
              className={EXPORT_EXCEL_OUTLINE_BTN}
              onClick={async () => {
                try {
                  const m = Number(selectedMonth);
                  const q = m <= 3 ? "Q4" : m <= 6 ? "Q1" : m <= 9 ? "Q2" : "Q3";
                  const fy = financialYearFor(m, m);
                  const res = await payrollApi.downloadForm24Q(q as any, fy);
                  const url = window.URL.createObjectURL(new Blob([res.data]));
                  const link = document.createElement("a");
                  link.href = url;
                  link.setAttribute("download", `FORM24Q_${fy}_${q}.txt`);
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  window.URL.revokeObjectURL(url);
                } catch (err: any) {
                  let msg = "Failed to export Form 24Q text file.";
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
              <Download className="w-3.5 h-3.5 mr-1.5 text-emerald-600" /> Form 24Q
            </Button>

            {/* TAX DECLARATIONS REVIEW BUTTON */}
            <Button
              variant="outline"
              className="h-9 text-slate-700 border-slate-200 text-xs font-semibold"
              onClick={() => setIsTaxVerifModalOpen(true)}
            >
              <ShieldCheck className="w-3.5 h-3.5 mr-1.5 text-amber-600" /> IT Declarations
            </Button>

            {/* FULL & FINAL SETTLEMENT BUTTON */}
            <Button
              variant="outline"
              className="h-9 text-rose-700 border-rose-200 hover:bg-rose-50 text-xs font-semibold"
              onClick={() => {
                setSettlementData(null);
                setIsSettlementModalOpen(true);
              }}
            >
              <UserMinus className="w-3.5 h-3.5 mr-1.5" /> F&F Settlement
            </Button>

            {/* PAYROLL INSIGHTS — v3.13.0: graphical year overview */}
            <div className="w-full basis-full">
              <SectionCard
                title={`Payroll Insights — ${selectedYear}`}
                subtitle="Net payout trend, department-wise cost split and YTD totals (generated payroll only)"
              >
                {insights ? (
                  <div className={twoCol}>
                    <div>
                      <p className="mb-2 text-xs font-semibold text-slate-600">
                        Net payout by month (₹) · peak month {insights.totals.peakMonth}
                      </p>
                      <AreaTrend
                        data={insights.monthly.map((m: any) => ({ label: m.label, value: m.net }))}
                        format={compact}
                      />
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold text-slate-600">Department-wise net cost (YTD)</p>
                      <DonutChart
                        data={insights.byDepartment.map((d: any) => ({ label: d.name, value: d.total }))}
                        format={compact}
                        centerValue={compact(insights.totals.ytdNet)}
                        centerLabel="YTD net"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Loading insights…</p>
                )}
              </SectionCard>
            </div>

            {/* GRATUITY (INDIA) — v3.15.0: moved to its own page
                (/workspace/payroll/gratuity); quick link kept here */}
            <Link
              href="/workspace/payroll/gratuity"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs sm:text-sm font-semibold text-amber-800 shadow-xs hover:bg-amber-100"
            >
              <Gift className="w-4 h-4" /> Open Gratuity
            </Link>

            {/* NEW SET SALARY BUTTON (MODIFIED & RESPONSIVE) */}
            <Dialog
              open={isSalaryModalOpen}
              onOpenChange={setIsSalaryModalOpen}
            >
              <DialogTrigger className="inline-flex h-9 items-center justify-center rounded-lg border border-indigo-200 bg-white px-2.5 text-sm font-medium text-indigo-600 transition-colors hover:bg-indigo-50">
                <Calculator className="mr-2 h-4 w-4" /> Assign Salary
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Set Employee Salary Structure</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  {/* Employee Selection */}
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700">
                      Select Employee
                    </label>
                    <Select
                      value={empForSalary}
                      onValueChange={(val) => setEmpForSalary(val || "")}
                      items={employeeSelectItems}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select an employee..." />
                      </SelectTrigger>
                      <SelectContent>
                        {employees?.map((emp: any) => (
                          <SelectItem key={emp.id} value={emp.id}>
                            {emp.firstName} {emp.lastName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Template & CTC Selection (Responsive Grid) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-700">
                        Salary Template
                      </label>
                      <Select
                        value={selectedTemplateId}
                        onValueChange={(val) => {
                          setSelectedTemplateId(val || "");
                          if (val === "custom") {
                            setAnnualCtc("");
                            setSalaryForm({
                              basicSalary: 0,
                              hra: 0,
                              conveyanceAllowance: 0,
                              medicalAllowance: 0,
                              specialAllowance: 0,
                              pfContribution: 0,
                              taxDeduction: 0,
                              professionalTax: 0,
                            });
                          }
                        }}
                        items={templateSelectItems}
                      >
                        <SelectTrigger className="bg-white">
                          <SelectValue placeholder="Select Template..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none" disabled>
                            Select Template
                          </SelectItem>
                          <SelectItem value="custom" className="text-indigo-600 font-semibold">
                            Custom / Fixed Salary (Contractual)
                          </SelectItem>
                          {templates?.map((t: any) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {selectedTemplateId !== "custom" && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-slate-700">
                          Annual CTC (₹)
                        </label>
                        <Input
                          type="number"
                          placeholder="e.g., 600000"
                          className="bg-white font-bold"
                          value={annualCtc}
                          onChange={(e) =>
                            setAnnualCtc(
                              e.target.value === "" ? "" : Number(e.target.value),
                            )
                          }
                          disabled={
                            !selectedTemplateId || selectedTemplateId === "none"
                          }
                        />
                      </div>
                    )}
                  </div>

                  {/* Calculated/Editable Salary Components */}
                  {selectedTemplateId && selectedTemplateId !== "none" && (
                    <div className="pt-4 border-t border-slate-100 space-y-3">
                      <div className="flex justify-between items-center">
                        <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Salary Components (Monthly)</h4>
                        {selectedTemplateId !== "custom" && (
                          <span className="text-[10px] bg-indigo-50 text-indigo-700 font-semibold px-2 py-0.5 rounded-full">
                            Calculated from CTC
                          </span>
                        )}
                        {selectedTemplateId === "custom" && (
                          <span className="text-[10px] bg-amber-50 text-amber-700 font-semibold px-2 py-0.5 rounded-full animate-pulse">
                            Manual Editing Mode
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">Basic Pay (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.basicSalary}
                            onChange={(e) => setSalaryForm({ ...salaryForm, basicSalary: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">HRA (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.hra}
                            onChange={(e) => setSalaryForm({ ...salaryForm, hra: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">Conveyance (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.conveyanceAllowance}
                            onChange={(e) => setSalaryForm({ ...salaryForm, conveyanceAllowance: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">Medical (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.medicalAllowance}
                            onChange={(e) => setSalaryForm({ ...salaryForm, medicalAllowance: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">Special Allowance (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.specialAllowance}
                            onChange={(e) => setSalaryForm({ ...salaryForm, specialAllowance: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">Employer PF (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.pfContribution}
                            onChange={(e) => setSalaryForm({ ...salaryForm, pfContribution: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="space-y-1 col-span-2">
                          <label className="text-[11px] font-medium text-rose-500">Professional Tax (₹)</label>
                          <Input
                            type="number"
                            value={salaryForm.professionalTax}
                            onChange={(e) => setSalaryForm({ ...salaryForm, professionalTax: Number(e.target.value) })}
                            className="h-8 text-xs font-semibold text-rose-600 border-rose-200"
                          />
                        </div>
                      </div>

                      {/* Custom Components section in Assign Salary Modal */}
                      {customSalaryComponents.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <label className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">
                            Custom Template Components
                          </label>
                          <div className="space-y-1.5">
                            {customSalaryComponents.map((comp, idx) => (
                              <div key={comp.id || idx} className="flex justify-between items-center bg-slate-50 p-2 rounded text-xs border border-slate-200">
                                <span className="font-medium text-slate-700 flex items-center gap-1.5">
                                  <span className={`w-1.5 h-1.5 rounded-full ${comp.type === "EARNING" ? "bg-emerald-500" : "bg-rose-500"}`} />
                                  {comp.name} ({comp.type === "EARNING" ? "+ Earning" : "- Deduction"}):
                                </span>
                                <div className="flex items-center gap-1">
                                  <span className="text-[11px] text-slate-400 font-bold">₹</span>
                                  <Input
                                    type="number"
                                    value={comp.value}
                                    onChange={(e) => {
                                      const newVal = Number(e.target.value);
                                      setCustomSalaryComponents((prev) =>
                                        prev.map((c, i) => (i === idx ? { ...c, value: newVal } : c))
                                      );
                                    }}
                                    className="w-24 h-7 text-xs font-semibold bg-white"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setIsSalaryModalOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => salaryMutation.mutate()}
                    disabled={
                      !empForSalary ||
                      !selectedTemplateId ||
                      selectedTemplateId === "none" ||
                      (selectedTemplateId !== "custom" && !annualCtc) ||
                      salaryMutation.isPending
                    }
                    className="bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    {salaryMutation.isPending ? "Saving..." : "Save Salary"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* EXISTING Run Payroll Button... */}
            <Dialog
              open={isGenerateModalOpen}
              onOpenChange={setIsGenerateModalOpen}
            >
              <DialogTrigger className="inline-flex h-9 items-center justify-center rounded-lg bg-indigo-600 px-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700">
                <Plus className="mr-2 h-4 w-4" /> Run Payroll Engine
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Run Payroll Calculation</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <p className="text-sm text-slate-500">
                    This will calculate Loss of Pay (LOP), taxes, and net salary
                    for the selected employee for{" "}
                    <strong>
                      Month {selectedMonth}/{selectedYear}
                    </strong>
                    .
                  </p>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700">
                      Select Employee
                    </label>
                    <Select
                      value={empToGenerate}
                      onValueChange={(val) => setEmpToGenerate(val || "")}
                      items={generateEmployeeSelectItems}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select an employee..." />
                      </SelectTrigger>
                      <SelectContent>
                        {employees?.map((emp: any) => (
                          <SelectItem key={emp.id} value={emp.id}>
                            {emp.firstName} {emp.lastName} ({emp.employeeCode})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setIsGenerateModalOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => generateMutation.mutate()}
                    disabled={!empToGenerate || generateMutation.isPending}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    {generateMutation.isPending ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Calculator className="w-4 h-4 mr-2" />
                    )}
                    Calculate Now
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Data Table */}
        {loadingPayrolls ? (
          <TableSkeleton rowCount={6} columnCount={7} showSearch={false} />
        ) : filteredPayrolls.length === 0 ? (
          <div className="p-16 text-center text-slate-500">
            <Calculator className="w-12 h-12 mx-auto text-slate-300 mb-3" />
            <p className="text-lg font-medium text-slate-900">
              {(payrolls || []).length === 0
                ? "No payroll records found"
                : "No employees match your search"}
            </p>
            <p className="text-sm mt-1">
              {(payrolls || []).length === 0
                ? `Run the payroll engine to generate salaries for ${selectedMonth}/${selectedYear}.`
                : `Nothing matches "${adminSearch}" — clear the search box to see everyone.`}
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/50 hover:bg-slate-50/50">
                <TableHead>Employee</TableHead>
                <TableHead>Working Days</TableHead>
                <TableHead className="text-right">Gross Earnings</TableHead>
                <TableHead className="text-right text-rose-600">
                  Deductions (inc. LOP)
                </TableHead>
                <TableHead className="text-right font-bold">
                  Net Salary
                </TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredPayrolls.map((record: any) => (
                <TableRow
                  key={record.id}
                  className="hover:bg-muted/40 cursor-pointer"
                >
                  <TableCell>
                    <Link
                      href={`/workspace/employees/${record.employeeId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-semibold text-foreground hover:text-primary hover:underline transition-colors"
                      title="Open employee profile & bank details"
                    >
                      {record.employee.firstName} {record.employee.lastName}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {record.employee.employeeCode}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="text-sm text-foreground/90">
                      {record.presentDays} / {record.totalWorkingDays} days
                    </div>
                    {record.unpaidLeaves > 0 && (
                      <div className="text-xs text-rose-500 font-medium">
                        {record.unpaidLeaves} LOP days
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-sm text-slate-700">
                    {formatCurrency(record.basicPay + record.allowances)}
                  </TableCell>
                  <TableCell className="text-right text-sm text-rose-600 font-medium">
                    - {formatCurrency(record.deductions)}
                  </TableCell>
                  <TableCell className="text-right font-bold text-slate-900">
                    {formatCurrency(record.netSalary)}
                  </TableCell>
                  <TableCell>{getStatusBadge(record.status)}</TableCell>
                  <TableCell className="text-right flex justify-end gap-1.5 flex-wrap">
                    {/* Approve Button (Only show if DRAFT) */}
                    {record.status === "DRAFT" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-emerald-600 border-emerald-200 hover:bg-emerald-50 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          statusMutation.mutate({
                            id: record.id,
                            status: "APPROVED",
                          });
                        }}
                        disabled={statusMutation.isPending}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                      </Button>
                    )}

                    {/* Mark Paid Button (Show if APPROVED) */}
                    {record.status === "APPROVED" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-emerald-700 border-emerald-300 hover:bg-emerald-50 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          statusMutation.mutate({
                            id: record.id,
                            status: "PAID",
                          });
                        }}
                        disabled={statusMutation.isPending}
                      >
                        <Check className="w-3.5 h-3.5 mr-1" /> Mark Paid
                      </Button>
                    )}

                    {/* Hold Button (Show if DRAFT or APPROVED) */}
                    {["DRAFT", "APPROVED"].includes(record.status) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-amber-700 border-amber-300 hover:bg-amber-50 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoldRecordId(record.id);
                          setHoldReason("");
                          setIsHoldModalOpen(true);
                        }}
                      >
                        <Ban className="w-3.5 h-3.5 mr-1" /> Hold
                      </Button>
                    )}

                    {/* Release Button (Show if HELD) */}
                    {record.status === "HELD" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-emerald-700 border-emerald-300 hover:bg-emerald-50 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          releaseMutation.mutate(record.id);
                        }}
                        disabled={releaseMutation.isPending}
                      >
                        <RefreshCw className="w-3.5 h-3.5 mr-1" /> Release
                      </Button>
                    )}

                    {/* Recalculate Single Payroll Record */}
                    {record.status !== "PAID" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Recalculate this payroll record from latest attendance & salary structure"
                        className="text-muted-foreground hover:text-foreground text-xs"
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            await api.post(`/payroll/${record.id}/recalculate`);
                            queryClient.invalidateQueries({ queryKey: ["companyPayroll"] });
                          } catch (err: any) {
                            alert(err?.response?.data?.message || "Could not recalculate payroll record.");
                          }
                        }}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </Button>
                    )}

                    {/* Send Payslip Email */}
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Email this payslip to the employee"
                      className="text-muted-foreground hover:text-foreground text-xs"
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          await api.post(`/payroll/${record.id}/send-email`);
                          alert("Payslip email sent.");
                        } catch (err: any) {
                          alert(err?.response?.data?.message || "Could not send payslip email.");
                        }
                      }}
                    >
                      <Mail className="w-3.5 h-3.5" />
                    </Button>

                    {/* Fixed Payslip Preview Button */}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-primary hover:bg-primary/10 text-xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPayslip(record); // This triggers the Modal!
                      }}
                    >
                      <FileText className="w-3.5 h-3.5 mr-1" /> Payslip
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* THE PRINTABLE PAYSLIP MODAL */}
      <Dialog
        open={selectedPayslip !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelectedPayslip(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl bg-card border-border max-h-[90vh] overflow-y-auto">
          <DialogHeader className="print:hidden">
            <DialogTitle>Official Payslip</DialogTitle>
            <DialogDescription className="hidden">
              View and print the official salary breakdown.
            </DialogDescription>
          </DialogHeader>

          {selectedPayslip && (
            <div
              className="p-6 border border-slate-200 rounded-lg mt-2 bg-white"
              id="printable-payslip"
            >
              {/* Header */}
              <div className="text-center mb-8 border-b border-slate-200 pb-6">
                {selectedPayslip.breakdown?.meta?.letterheadUrl ||
                selectedPayslip.company?.settings?.payslipHeaderUrl ? (
                  <img
                    src={
                      selectedPayslip.breakdown?.meta?.letterheadUrl ||
                      selectedPayslip.company?.settings?.payslipHeaderUrl
                    }
                    alt="Company letterhead"
                    className="mx-auto mb-4 h-auto max-h-32 w-full object-contain"
                  />
                ) : (
                  <h2 className="text-2xl font-bold text-slate-900 uppercase tracking-widest">
                    {selectedPayslip.breakdown?.meta?.companyName ||
                      selectedPayslip.company?.name ||
                      "Company Name"}
                  </h2>
                )}
                <p className="text-slate-500 mt-1">
                  Payslip for the month of{" "}
                  {new Date(
                    selectedPayslip.year,
                    selectedPayslip.month - 1,
                  ).toLocaleString("default", { month: "long" })}{" "}
                  {selectedPayslip.year}
                </p>
              </div>

              {/* Employee Additional Summary (From PDF) */}
              <div className="grid grid-cols-2 gap-8 mb-8 text-sm">
                <div className="space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Employee Name:</span>{" "}
                    <span className="font-semibold text-slate-900">
                      {selectedPayslip.employee?.firstName}{" "}
                      {selectedPayslip.employee?.lastName}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Employee ID:</span>{" "}
                    <span className="font-semibold text-slate-900">
                      {selectedPayslip.employee?.employeeCode || "N/A"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Designation:</span>{" "}
                    <span className="font-semibold text-slate-900">
                      {selectedPayslip.employee?.designation?.name || "N/A"}
                    </span>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">PF A/C Number:</span>{" "}
                    <span className="font-semibold text-slate-900">
                      {selectedPayslip.employee?.pfAccountNumber || "N/A"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">UAN Number:</span>{" "}
                    <span className="font-semibold text-slate-900">
                      {selectedPayslip.employee?.uanNumber || "N/A"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Paid Days / LOP:</span>{" "}
                    <span className="font-semibold text-slate-900">
                      {selectedPayslip.presentDays} /{" "}
                      <span className="text-rose-600">
                        {selectedPayslip.unpaidLeaves}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Salary Breakdown Tables */}
              <div className="grid grid-cols-2 gap-0 border-t border-l border-slate-200 mb-8">
                {/* EARNINGS */}
                <div>
                  <div className="bg-slate-50 p-3 border-r border-b border-slate-200 font-bold text-slate-700 uppercase text-xs tracking-wider flex justify-between">
                    <span>Earnings</span>
                    <span>Amount</span>
                  </div>
                  {/* v3.37.0 FIX — data-driven earned rows: the rows now add
                      up to the Total shown below them (old modal listed 5
                      hardcoded rows while the total included DA, custom
                      earnings, overtime, arrears and bonus). */}
                  {(() => {
                    const e = selectedPayslip.breakdown?.earnings || {};
                    const rows: Array<{ label: string; amount: number }> = [];
                    const push = (label: string, v: any) => {
                      const n = Number(v);
                      if (Number.isFinite(n) && n !== 0) rows.push({ label, amount: n });
                    };
                    if (e.earnedBasic != null) {
                      push("Basic Pay", e.earnedBasic);
                      push("Dearness Allowance", e.earnedDa);
                      push("House Rent Allowance", e.earnedHra);
                      push("Conveyance Allowance", e.earnedConveyance);
                      push("Medical Allowance", e.earnedMedical);
                      push("Special Allowance", e.earnedSpecial);
                      push("Other Allowances", e.earnedOtherAllowances);
                      push("Custom Earnings", e.earnedCustomEarnings);
                      push("Overtime", e.overtimePay);
                      push("Arrears", e.arrearsPay);
                    } else {
                      // legacy records: contracted breakdown
                      push("Basic", e.basic);
                      push("Dearness Allowance", e.dearnessAllowance);
                      push("House Rent Allowance", e.hra);
                      push("Conveyance Allowance", e.conveyance);
                      push("Medical Allowance", e.medical);
                      push("Special Allowance", e.special);
                      push("Other Allowances", e.otherAllowances);
                      push("Custom Earnings", e.customEarnings);
                      push("Overtime", e.overtimePay);
                      push("Arrears", e.arrearsPay);
                    }
                    push("Bonus", selectedPayslip.breakdown?.bonuses?.total);
                    return (
                      <>
                        {rows.map((r) => (
                          <div key={r.label} className="p-3 border-r border-b border-slate-200 flex justify-between text-sm">
                            <span className="text-slate-600">{r.label}</span>
                            <span className="font-medium text-slate-900">
                              {formatCurrency(r.amount)}
                            </span>
                          </div>
                        ))}
                        <div className="p-3 border-r border-b border-slate-200 flex justify-between font-bold bg-slate-50">
                          <span className="text-slate-900">Total Earnings</span>
                          <span className="text-emerald-600">
                            {formatCurrency(
                              Number(
                                selectedPayslip.breakdown?.earnings?.earnedGross ??
                                  selectedPayslip.breakdown?.earnings?.total ??
                                  0,
                              ) +
                                (Number(selectedPayslip.breakdown?.bonuses?.total) || 0),
                            )}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* DEDUCTIONS */}
                <div>
                  <div className="bg-slate-50 p-3 border-r border-b border-slate-200 font-bold text-slate-700 uppercase text-xs tracking-wider flex justify-between">
                    <span>Deductions</span>
                    <span>Amount</span>
                  </div>
                  {/* v3.37.0 FIX — data-driven deduction rows (ESI, insurance,
                      loan and custom deductions were silently missing) and
                      the leftover invisible "Spacer" text node removed. */}
                  {(() => {
                    const d = selectedPayslip.breakdown?.deductions || {};
                    const rows: Array<{ label: string; amount: number; danger?: boolean }> = [];
                    const push = (label: string, v: any, danger = false) => {
                      const n = Number(v);
                      if (Number.isFinite(n) && n !== 0) rows.push({ label, amount: n, danger });
                    };
                    push("EPF contribution", d.pf);
                    push("ESI", d.employeeEsi);
                    push("Income Tax (TDS)", d.tax);
                    push("Professional Tax", d.profTax);
                    push("Insurance", d.insurance?.total);
                    push("Loan EMI", d.loanDeduction);
                    push("Other Deductions", d.customDeductions);
                    push("Loss of Pay", d.lop, true);
                    return (
                      <>
                        {rows.map((r) => (
                          <div key={r.label} className="p-3 border-r border-b border-slate-200 flex justify-between text-sm">
                            <span className="text-slate-600 flex items-center">
                              {r.label}
                              {r.danger && selectedPayslip.unpaidLeaves ? (
                                <Badge
                                  variant="outline"
                                  className="ml-2 text-[10px] py-0"
                                >
                                  {selectedPayslip.unpaidLeaves} days
                                </Badge>
                              ) : null}
                            </span>
                            <span
                              className={`font-medium ${
                                r.danger ? "text-rose-600" : "text-slate-900"
                              }`}
                            >
                              {formatCurrency(r.amount)}
                            </span>
                          </div>
                        ))}
                        <div className="p-3 border-r border-b border-slate-200 flex justify-between font-bold bg-slate-50">
                          <span className="text-slate-900">Total Deductions</span>
                          <span className="text-rose-600">
                            {formatCurrency(
                              selectedPayslip.breakdown?.deductions?.total || 0,
                            )}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Net Salary Highlight */}
              <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-6 flex justify-between items-center">
                <div>
                  <p className="text-sm font-semibold text-indigo-900 uppercase tracking-wider">
                    Net Salary Payable
                  </p>
                  <p className="text-xs text-indigo-700 mt-1">
                    Total Earnings minus Total Deductions
                  </p>
                </div>
                <div className="text-3xl font-black text-indigo-700">
                  {formatCurrency(selectedPayslip.netSalary)}
                </div>
              </div>

              <div className="mt-8 text-center text-xs text-slate-400">
                This is a computer-generated document. No signature is required.
              </div>
            </div>
          )}

          <DialogFooter className="print:hidden mt-4">
            <Button variant="outline" onClick={() => setSelectedPayslip(null)}>
              Close
            </Button>
            <button
              type="button"
              className={EXPORT_PDF_BTN}
              onClick={() => {
                api.post(`/payroll/${selectedPayslip.id}/log-download`, {}, {
                  headers: { Authorization: `Bearer ${getToken()}` }
                }).catch(err => console.error("Failed to log download:", err));
                handleAdminPayslipPdf(selectedPayslip);
              }}
            >
              <FileText className="w-4 h-4" /> Download PDF
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* HOLD SALARY DIALOG */}
      <Dialog open={isHoldModalOpen} onOpenChange={setIsHoldModalOpen}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center text-amber-700">
              <Ban className="w-5 h-5 mr-2" /> Place Salary on Hold
            </DialogTitle>
            <DialogDescription>
              Holding salary prevents disbursement during pending verification, notice periods, or clearance.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-3">
            <label className="text-xs font-semibold text-slate-700">Hold Reason / Remarks</label>
            <Input
              placeholder="e.g. Pending asset clearance / attendance dispute"
              value={holdReason}
              onChange={(e) => setHoldReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsHoldModalOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={() => holdMutation.mutate()}
              disabled={holdMutation.isPending}
            >
              {holdMutation.isPending ? "Holding..." : "Confirm Hold"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* FULL & FINAL SETTLEMENT (F&F) DIALOG */}
      <Dialog open={isSettlementModalOpen} onOpenChange={setIsSettlementModalOpen}>
        <DialogContent className="max-w-2xl bg-card border-border max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center text-rose-700">
              <UserMinus className="w-5 h-5 mr-2" /> Full & Final Settlement (F&F Engine)
            </DialogTitle>
            <DialogDescription>
              Calculate gratuity, leave encashment, notice period recovery, and finalize severance payout.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Select Resigning Employee</label>
                <Select value={settlementEmpId} onValueChange={(val) => setSettlementEmpId(val || "")}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Choose employee" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees?.map((emp: any) => (
                      <SelectItem key={emp.id} value={emp.id}>
                        {emp.firstName} {emp.lastName} ({emp.employeeCode || "N/A"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Exit Date</label>
                <Input
                  type="date"
                  className="h-9 text-xs"
                  value={settlementExitDate}
                  onChange={(e) => setSettlementExitDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Notice Shortfall Days</label>
                <Input
                  type="number"
                  className="h-9 text-xs"
                  value={settlementShortfall}
                  onChange={(e) => setSettlementShortfall(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Additional Bonus (₹)</label>
                <Input
                  type="number"
                  className="h-9 text-xs"
                  value={settlementBonus}
                  onChange={(e) => setSettlementBonus(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Other Deductions (₹)</label>
                <Input
                  type="number"
                  className="h-9 text-xs"
                  value={settlementDeductions}
                  onChange={(e) => setSettlementDeductions(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCalculateSettlement}
                disabled={isCalculatingSettlement || !settlementEmpId}
              >
                {isCalculatingSettlement ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Calculator className="w-3.5 h-3.5 mr-1.5" />}
                Calculate Severance Breakdown
              </Button>
            </div>

            {settlementData && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex justify-between items-center border-b pb-2">
                  <span className="font-bold text-slate-900">Service Tenure:</span>
                  <span className="font-semibold">{settlementData.employee?.tenureYears} Years</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-slate-500">Prorated Pay (Exit Month):</p>
                    <p className="font-bold text-emerald-600">₹{settlementData.earnings?.proratedSalary}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Leave Encashment ({settlementData.earnings?.unusedPaidLeaveDays} Days):</p>
                    <p className="font-bold text-emerald-600">₹{settlementData.earnings?.leaveEncashment}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Gratuity (Payment of Gratuity Act):</p>
                    <p className="font-bold text-emerald-600">₹{settlementData.earnings?.gratuity}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Notice Recovery Shortfall:</p>
                    <p className="font-bold text-rose-600">- ₹{settlementData.recoveries?.noticeRecovery}</p>
                  </div>
                </div>
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded flex justify-between items-center font-bold text-sm text-indigo-900">
                  <span>Net Settlement Payable:</span>
                  <span className="text-base">₹{settlementData.netSettlementAmount}</span>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsSettlementModalOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-rose-600 hover:bg-rose-700 text-white"
              onClick={handleProcessSettlement}
              disabled={isProcessingSettlement || !settlementData}
            >
              {isProcessingSettlement ? "Processing..." : "Finalize & Terminate Employee"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* TAX DECLARATIONS VERIFICATION DIALOG */}
      <Dialog open={isTaxVerifModalOpen} onOpenChange={setIsTaxVerifModalOpen}>
        <DialogContent className="max-w-3xl bg-card border-border max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center text-indigo-700">
              <ShieldCheck className="w-5 h-5 mr-2" /> Income Tax (IT) Declarations & Proofs Review
            </DialogTitle>
            <DialogDescription>
              Review employee declarations for Section 80C, 80D, 24b, and HRA rent receipts.
            </DialogDescription>
          </DialogHeader>
          <div className="py-3">
            {companyTaxDeclarations?.length === 0 ? (
              <p className="text-center py-8 text-slate-400">No declarations submitted for review.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Regime</TableHead>
                    <TableHead className="text-right">Sec 80C</TableHead>
                    <TableHead className="text-right">Sec 80D</TableHead>
                    <TableHead className="text-right">Rent Paid</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companyTaxDeclarations?.map((dec: any) => (
                    <TableRow key={dec.id}>
                      <TableCell className="font-medium text-xs">
                        {dec.employee?.firstName} {dec.employee?.lastName}
                        <div className="text-[11px] text-slate-400">{dec.employee?.employeeCode}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{dec.regime}</Badge>
                      </TableCell>
                      <TableCell className="text-right text-xs">₹{dec.section80C || 0}</TableCell>
                      <TableCell className="text-right text-xs">₹{dec.section80D || 0}</TableCell>
                      <TableCell className="text-right text-xs">₹{dec.annualRentPaid || 0}</TableCell>
                      <TableCell>
                        <Badge
                          className={
                            dec.status === "APPROVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : dec.status === "REJECTED"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                          }
                        >
                          {dec.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-emerald-700 border-emerald-300 hover:bg-emerald-50 text-xs"
                          onClick={() => verifyTaxMutation.mutate({ id: dec.id, status: "APPROVED" })}
                          disabled={dec.status === "APPROVED"}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-rose-700 border-rose-300 hover:bg-rose-50 text-xs"
                          onClick={() => verifyTaxMutation.mutate({ id: dec.id, status: "REJECTED", rejectionReason: "Documents incomplete" })}
                          disabled={dec.status === "REJECTED"}
                        >
                          Reject
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsTaxVerifModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v3.51.0 — bulk import modals (salary structures / historical payrolls) */}
      {importModalMode && (
        <PayrollImportModal
          open
          onOpenChange={(op) => !op && setImportModalMode(null)}
          mode={importModalMode}
        />
      )}
    </div>
  );
}
