import api from "../api";

export const payrollApi = {
  getMyPayslips: async (params?: any) => {
    const res = await api.get("/payroll/my-payslips", { params });
    return res.data;
  },

  getSettings: async () => {
    try {
      const res = await api.get("/settings");
      return res.data;
    } catch {
      const res = await api.get("/payroll/settings");
      return res.data;
    }
  },

  updateSettings: async (data: any) => {
    try {
      const res = await api.patch("/settings", data);
      return res.data;
    } catch {
      const res = await api.put("/settings", data);
      return res.data;
    }
  },

  // v3.42.6 — manual pre-run adjustments (LOP / extras)
  listPayrollAdjustments: async (params: { month: number; year: number }) => {
    const res = await api.get("/payroll/adjustments", { params });
    return res.data;
  },

  savePayrollAdjustments: async (data: {
    month: number;
    year: number;
    adjustments: Array<{
      employeeId: string;
      lopDaysOverride?: number | null;
      extraEarnings?: number;
      extraDeductions?: number;
      note?: string;
    }>;
  }) => {
    const res = await api.put("/payroll/adjustments", data);
    return res.data;
  },

  deletePayrollAdjustment: async (id: string) => {
    const res = await api.delete(`/payroll/adjustments/${id}`);
    return res.data;
  },

  // v3.40.3 — SALARY SHEET (Excel-like all-employee grid)
  getSalarySheet: async (): Promise<any> => {
    const res = await api.get("/payroll/salary-sheet");
    return res.data;
  },

  saveSalarySheet: async (
    rows: Array<{ employeeId: string; [key: string]: any }>,
  ): Promise<any> => {
    const res = await api.post("/payroll/salary-sheet/save", { rows });
    return res.data;
  },

  previewSalaryTemplate: async (
    templateId: string,
    annualCtc: number,
  ): Promise<any> => {
    const res = await api.post("/payroll/salary-sheet/preview-template", {
      templateId,
      annualCtc,
    });
    return res.data;
  },

  getSalaryStructure: async (employeeId: string) => {
    const res = await api.get(`/payroll/salary-structure/${employeeId}`);
    return res.data;
  },

  saveSalaryStructure: async (employeeId: string, data: any) => {
    const res = await api.post(`/payroll/salary-structure/${employeeId}`, data);
    return res.data;
  },

  getSalaryTemplates: async () => {
    const res = await api.get("/payroll/templates");
    return res.data;
  },

  createSalaryTemplate: async (data: any) => {
    const res = await api.post("/payroll/templates", data);
    return res.data;
  },

  updateSalaryTemplate: async (id: string, data: any) => {
    const res = await api.patch(`/payroll/templates/${id}`, data);
    return res.data;
  },

  deleteSalaryTemplate: async (id: string) => {
    const res = await api.delete(`/payroll/templates/${id}`);
    return res.data;
  },

  // Statutory Compliance APIs
  listEstablishments: async () => {
    const res = await api.get("/payroll/statutory/establishments");
    return res.data;
  },

  createEstablishment: async (data: any) => {
    const res = await api.post("/payroll/statutory/establishments", data);
    return res.data;
  },

  updateEstablishment: async (id: string, data: any) => {
    const res = await api.patch(`/payroll/statutory/establishments/${id}`, data);
    return res.data;
  },

  // v3.35.0 — establishment delete (edit/delete actions on PF/ESI cards)
  deleteEstablishment: async (id: string) => {
    const res = await api.delete(`/payroll/statutory/establishments/${id}`);
    return res.data;
  },

  listRules: async (establishmentId: string) => {
    const res = await api.get(`/payroll/statutory/rules/${establishmentId}`);
    return res.data;
  },

  upsertRule: async (data: any) => {
    const res = await api.post("/payroll/statutory/rules", data);
    return res.data;
  },

  listEmployeeProfiles: async (establishmentId: string) => {
    const res = await api.get(`/payroll/statutory/employee-profiles/${establishmentId}`);
    return res.data;
  },

  upsertEmployeeProfile: async (data: any) => {
    const res = await api.post("/payroll/statutory/employee-profile", data);
    return res.data;
  },

  calculateStatutory: async (data: { establishmentId: string; month: number; year: number; type: string }) => {
    const res = await api.post("/payroll/statutory/calculate", data);
    return res.data;
  },

  generateFile: async (data: { establishmentId: string; month: number; year: number; type: "PF" | "ESI" }) => {
    const res = await api.post("/payroll/statutory/generate-file", data, {
      responseType: "blob",
    });
    return res;
  },

  // v3.10.0: A/c-wise EPFO + ESIC challan preview (portal-filing ready)
  challanPreview: async (data: { establishmentId: string; month: number; year: number }) => {
    const res = await api.post("/payroll/statutory/challan-preview", data);
    return res.data;
  },

  // v3.10.0: transparent per-employee PF/ESIC calculation breakdown
  calculationDetails: async (data: { establishmentId: string; month: number; year: number }) => {
    const res = await api.post("/payroll/statutory/calculation-details", data);
    return res.data;
  },

  // v3.11.0: yearly statutory coverage + financial summary (Reports tab)
  statutoryReportsSummary: async (data: { establishmentId: string; year: number }) => {
    const res = await api.post("/payroll/statutory/reports/summary", data);
    return res.data;
  },

  // v3.12.0: gratuity per the Payment of Gratuity Act, 1972 (India)
  gratuitySummary: async () => {
    const res = await api.get("/payroll/gratuity/summary");
    return res.data;
  },

  // v3.22.0: per-employee gratuity detail — service history, act estimate,
  // payouts and net liability. GET /payroll/gratuity/:employeeId/detail
  gratuityDetail: async (employeeId: string) => {
    const res = await api.get(`/payroll/gratuity/${employeeId}/detail`);
    return res.data;
  },

  // v3.22.0: record a gratuity payout.
  // POST /payroll/gratuity/payouts { employeeId, amount, paidDate?, mode?,
  // reference?, notes? } → { success, payout, message }
  createGratuityPayout: async (data: {
    employeeId: string;
    amount: number;
    paidDate?: string;
    mode?: "CASH" | "CHEQUE" | "NEFT";
    reference?: string;
    notes?: string;
  }) => {
    const res = await api.post("/payroll/gratuity/payouts", data);
    return res.data as { success: boolean; payout: any; message: string };
  },

  // v3.22.0: company-wide gratuity payout ledger.
  // GET /payroll/gratuity/payouts?from&to → { payouts, totals: { count, totalPaid } }
  listGratuityPayouts: async (params?: { from?: string; to?: string }) => {
    const res = await api.get("/payroll/gratuity/payouts", { params });
    return res.data;
  },

  // v3.13.0: graphical payroll insights — 12-month trend + department split
  insights: async (year: number) => {
    const res = await api.get("/payroll/insights", { params: { year } });
    return res.data;
  },

  submitReturn: async (data: { returnId: string; portalReference: string; documentPath: string }) => {
    const res = await api.post("/payroll/statutory/submit", data);
    return res.data;
  },

  createChallan: async (data: { returnId: string; challanNumber: string; trrn: string; amount: number; dueDate: string }) => {
    const res = await api.post("/payroll/statutory/challans", data);
    return res.data;
  },

  recordPayment: async (data: { challanId: string; paymentReference: string; amount: number; paymentDate: string; method: string; receiptPath: string }) => {
    const res = await api.post("/payroll/statutory/record-payment", data);
    return res.data;
  },

  listReturns: async (params?: { establishmentId?: string; year?: number }) => {
    const res = await api.get("/payroll/statutory/returns", { params });
    return res.data;
  },

  reconcileReturn: async (returnId: string, notes?: string) => {
    const res = await api.post(`/payroll/statutory/reconcile/${returnId}`, { notes });
    return res.data;
  },

  listReconciliations: async (params?: { returnId?: string; establishmentId?: string }) => {
    const res = await api.get("/payroll/statutory/reconciliations", { params });
    return res.data;
  },

  // Salary Hold & Release
  holdPayroll: async (id: string, reason: string) => {
    const res = await api.patch(`/payroll/${id}/hold`, { reason });
    return res.data;
  },

  releasePayroll: async (id: string) => {
    const res = await api.patch(`/payroll/${id}/release`);
    return res.data;
  },

  // Full & Final Settlement (F&F)
  calculateSettlement: async (data: {
    employeeId: string;
    exitDate: string;
    noticeShortfallDays?: number;
    additionalBonus?: number;
    additionalDeductions?: number;
    remarks?: string;
  }) => {
    const res = await api.post("/payroll/settlement/calculate", data);
    return res.data;
  },

  processSettlement: async (data: {
    employeeId: string;
    exitDate: string;
    noticeShortfallDays?: number;
    additionalBonus?: number;
    additionalDeductions?: number;
    remarks?: string;
  }) => {
    const res = await api.post("/payroll/settlement/process", data);
    return res.data;
  },

  // Income Tax & IT Declarations
  upsertTaxDeclaration: async (data: any) => {
    const res = await api.post("/payroll/tax-declarations", data);
    return res.data;
  },

  getMyTaxDeclaration: async (financialYear?: string) => {
    const res = await api.get("/payroll/tax-declarations/my", {
      params: { financialYear },
    });
    return res.data;
  },

  listCompanyTaxDeclarations: async (financialYear?: string) => {
    const res = await api.get("/payroll/tax-declarations/company", {
      params: { financialYear },
    });
    return res.data;
  },

  verifyTaxDeclaration: async (id: string, data: { status: "APPROVED" | "REJECTED"; rejectionReason?: string }) => {
    const res = await api.patch(`/payroll/tax-declarations/${id}/verify`, data);
    return res.data;
  },

  // Form 16 & Form 24Q
  getMyForm16: async (financialYear?: string) => {
    const res = await api.get("/payroll/form16/my", {
      params: { financialYear },
    });
    return res.data;
  },

  getEmployeeForm16: async (employeeId: string, financialYear?: string) => {
    const res = await api.get(`/payroll/form16/${employeeId}`, {
      params: { financialYear },
    });
    return res.data;
  },

  downloadForm24Q: async (quarter: "Q1" | "Q2" | "Q3" | "Q4", financialYear: string) => {
    const res = await api.get("/payroll/form24q", {
      params: { quarter, financialYear },
      responseType: "blob",
    });
    return res;
  },

  // Loans & Salary Advances
  createLoan: async (data: any) => {
    const res = await api.post("/payroll/loans", data);
    return res.data;
  },

  getMyLoans: async () => {
    const res = await api.get("/payroll/loans/my");
    return res.data;
  },

  listCompanyLoans: async (params?: { status?: string; employeeId?: string }) => {
    const res = await api.get("/payroll/loans/company", { params });
    return res.data;
  },

  updateLoanStatus: async (id: string, data: { status: string; rejectionReason?: string }) => {
    const res = await api.patch(`/payroll/loans/${id}/status`, data);
    return res.data;
  },

  // Accounting Journal Voucher (JV)
  getJournalVoucher: async (month: number, year: number, format?: "json" | "csv") => {
    if (format === "csv") {
      const res = await api.get("/payroll/journal-voucher", {
        params: { month, year, format: "csv" },
        responseType: "blob",
      });
      return res;
    }
    const res = await api.get("/payroll/journal-voucher", {
      params: { month, year },
    });
    return res.data;
  },

  // Monthly Salary Sheet / ECR Salary Register CSV
  getMonthlySalarySheet: async (month: number, year: number) => {
    const res = await api.get("/payroll/monthly-salary-sheet", {
      params: { month, year },
      responseType: "blob",
    });
    return res;
  },

  // Statutory Register of Wages (Excel) — mirrors the business payroll template
  getSalaryRegisterXlsx: async (month: number, year: number) => {
    const res = await api.get("/payroll/salary-register-xlsx", {
      params: { month, year },
      responseType: "blob",
    });
    return res;
  },

  // v3.22.0: Register of Wages (Form XXVII — Tamil Nadu Rule 78(1)(a)) Excel.
  // GET /payroll/wage-register-xlsx?month=&year=&branchId=<id|all> → blob.
  getWageRegisterXlsx: async (month: number, year: number, branchId?: string) => {
    const res = await api.get("/payroll/wage-register-xlsx", {
      params: { month, year, branchId: branchId || "all" },
      responseType: "blob",
    });
    return res;
  },

  // Bulk status transitions from the Payroll Console (DRAFT/PENDING → APPROVED,
  // APPROVED → PAID). Backend contract: POST /payroll/bulk-status
  // { ids: string[], status } → { updated: number, skipped: { id, reason }[] }
  // v3.37.0 FIX — skipped rows are objects (id + reason), not strings.
  bulkStatus: async (
    ids: string[],
    status: string,
    paymentMeta?: {
      paymentMode?: string;
      paymentRef?: string;
      paidDate?: string;
      paymentBankName?: string;
      paymentBankAccount?: string;
      paymentRemarks?: string;
    },
  ) => {
    const res = await api.post("/payroll/bulk-status", {
      ids,
      status,
      ...(paymentMeta || {}),
    });
    return res.data as { updated: number; skipped: Array<{ id: string; reason: string }> };
  },

  // Detailed payroll rows as JSON (Reports → Payroll details view) — the
  // same computation the Excel workbook carries, plus column totals.
  getDetailedReport: async (month: number, year: number) => {
    const res = await api.get("/payroll/detailed-report", {
      params: { month, year },
    });
    return res.data;
  },

  // Detailed payroll workbook (per-employee earnings/deductions, Excel)
  getDetailedReportXlsx: async (month: number, year: number) => {
    const res = await api.get("/payroll/detailed-report-xlsx", {
      params: { month, year },
      responseType: "blob",
    });
    return res;
  },

  // v3.18.0: Employer PF challan workbook (remittance summary + ECR rows).
  // GET /payroll/pf-challan-xlsx?month=&year=&establishmentId? → blob.
  // Filename from the backend: PF-Challan-<Month>-<Year>.xlsx
  getPfChallanXlsx: async (month: number, year: number, establishmentId?: string) => {
    const res = await api.get("/payroll/pf-challan-xlsx", {
      params: { month, year, ...(establishmentId ? { establishmentId } : {}) },
      responseType: "blob",
    });
    return res;
  },

  // v3.18.0: Employer ESIC challan workbook (EE 0.75% + ER 3.25%).
  // GET /payroll/esic-challan-xlsx?month=&year= → blob.
  // Filename from the backend: ESIC-Challan-<Month>-<Year>.xlsx
  getEsicChallanXlsx: async (month: number, year: number) => {
    const res = await api.get("/payroll/esic-challan-xlsx", {
      params: { month, year },
      responseType: "blob",
    });
    return res;
  },

  // ── v3.51.0 — bulk imports (salary structures / historical payrolls) ──
  // POST /payroll/import/salary-structures — rows matched by employeeCode or
  // email, structures upserted; per-row errors are returned for reporting.
  importSalaryStructures: async (
    rows: Array<Record<string, any>>,
  ): Promise<{ saved: number; failed: number; errors: Array<{ row: number; reason: string }> }> => {
    const res = await api.post("/payroll/import/salary-structures", { rows });
    return res.data;
  },

  // POST /payroll/import/historical — old payroll months imported as PAID
  // records so payroll history / registers / Form 16 stay complete.
  importHistoricalPayrolls: async (
    rows: Array<Record<string, any>>,
  ): Promise<{ saved: number; failed: number; errors: Array<{ row: number; reason: string }> }> => {
    const res = await api.post("/payroll/import/historical", { rows });
    return res.data;
  },

  // ── v3.51.0 — Section 194J consultant payouts & Form 16A ──
  // GET /payroll/consultant/payouts?month=&year= — consultant/professional-fee
  // payments for the wage month with TDS-under-194J breakdown.
  getConsultantPayouts: async (month: number, year: number) => {
    const res = await api.get("/payroll/consultant/payouts", {
      params: { month, year },
    });
    return res.data;
  },

  // GET /payroll/consultant/:employeeId/form16a?financialYear=&quarter=
  generateForm16A: async (
    employeeId: string,
    financialYear: string,
    quarter: number,
  ) => {
    const res = await api.get(`/payroll/consultant/${employeeId}/form16a`, {
      params: { financialYear, quarter },
    });
    return res.data;
  },
};
