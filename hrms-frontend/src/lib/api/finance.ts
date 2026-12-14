import api from "../api";

// ============================================================
// v3.21.0 — Finance dashboard API (admin/HR)
// Endpoints are implemented by the backend payroll module:
//   GET    /payroll/finance-summary?from&to&branchId
//   GET    /payroll/bonuses?from&to
//   POST   /payroll/bonuses
//   DELETE /payroll/bonuses/:id          (only while not PAID)
//   GET    /payroll/register-4sheet-xlsx?month&year → xlsx blob
// ============================================================

export interface FinanceMonthRow {
  month: number;
  year: number;
  gross: number;
  deductions: number;
  net: number;
  bonus: number;
  employerCost: number;
}

export interface FinanceBreakdownRow {
  name: string;
  headcount: number;
  gross: number;
  deductions: number;
  net: number;
  employerCost: number;
}

export interface FinanceEmployeeRow {
  employeeId: string;
  employeeCode: string;
  name: string;
  department: string;
  designation: string;
  branch: string;
  months: FinanceMonthRow[];
}

export interface FinanceBonus {
  id: string;
  employeeName: string;
  employeeCode: string;
  month: number;
  year: number;
  type: string;
  label?: string | null;
  amount: number;
  status: string;
}

export interface FinanceKpis {
  headcount: number;
  gross: number;
  net: number;
  totalDeductions: number;
  employerPf: number;
  employerEsi: number;
  gratuityProvision: number;
  bonusTotal: number;
  totalEmployerCost: number;
}

export interface FinanceSummary {
  from: string;
  to: string;
  kpis: FinanceKpis;
  byDepartment: FinanceBreakdownRow[];
  byBranch: FinanceBreakdownRow[];
  byDesignation: FinanceBreakdownRow[];
  employees: FinanceEmployeeRow[];
  bonuses: FinanceBonus[];
}

export type FinanceBonusType =
  | "FESTIVAL"
  | "PERFORMANCE"
  | "PROMOTION"
  | "ATTENDANCE"
  | "REFERRAL"
  | "EX_GRATIA"
  | "OTHER";

export const financeApi = {
  /** KPIs + department/branch/designation/employee cost breakdown + bonuses */
  getSummary: async (params: { from: string; to: string; branchId?: string }) => {
    const res = await api.get("/payroll/finance-summary", { params });
    return res.data as FinanceSummary;
  },

  /** Bonuses in a period — same row shape as finance-summary.bonuses */
  getBonuses: async (params: { from: string; to: string }) => {
    const res = await api.get("/payroll/bonuses", { params });
    return res.data as { bonuses: FinanceBonus[] };
  },

  createBonus: async (data: {
    employeeId: string;
    month: number;
    year: number;
    type: FinanceBonusType;
    label?: string;
    amount: number;
    note?: string;
  }) => {
    const res = await api.post("/payroll/bonuses", data);
    return res.data;
  },

  /** Server rejects deleting a bonus that is already PAID */
  deleteBonus: async (id: string) => {
    const res = await api.delete(`/payroll/bonuses/${id}`);
    return res.data;
  },

  /** 4-sheet payroll register workbook (corporate template) → blob response */
  getRegister4SheetXlsx: async (month: number, year: number) => {
    const res = await api.get("/payroll/register-4sheet-xlsx", {
      params: { month, year },
      responseType: "blob",
    });
    return res;
  },
};
