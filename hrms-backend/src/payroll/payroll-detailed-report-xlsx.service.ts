// Detailed Payroll Report (Excel) — CEO requirement, Dec 2026.
//
// Mirrors the customer's own PF sheet style ("Orginal ZNS LABS PAYROLL - PF (1).xlsx",
// reproduced 1:1 by payroll-register-xlsx.service.ts): two-row merged grouped headers,
// thin borders, plain integer rupee formats, a bold totals row — but with ALL the
// columns the CEO asked for, in a single unified PF + NON-PF sheet:
//
//   • Employer stats ...... UAN, ESIC IP, PAN, bank name + A/C (both decrypted like
//                           the bank advice CSV), department, designation, location,
//                           days worked/present, days in period, unpaid leaves (LOP)
//   • Earnings ............ Basic, DA, HRA, Conveyance, Medical, Special, Other
//                           allowances, Overtime, Night-shift allowance, Arrears,
//                           GROSS (broken out from the PayrollRecord.breakdown
//                           snapshot, falling back to the SalaryStructure)
//   • Statutory deductions  EPF Wages (min(basic + DA earned, ₹15,000) — the
//                           customer Register of Wages ground truth), Employee
//                           PF (12%), EPS (8.33% employer share), Employer EPF
//                           (12% − EPS), ESI employee (0.75%), ESI employer
//                           (3.25%), Professional Tax, TDS/IT, Insurance
//                           premiums, LWF — the India math is REUSED from the
//                           ONE shared statutory wage engine
//                           (statutory-wage.engine.ts — same engine that feeds
//                           the monthly run, the EPFO ECR and the challans):
//                             - EPF wage ceiling ₹15,000 (Register of Wages
//                               methodology), EPS capped at ₹1,250, no EPS at 58+
//                             - ESIC wage ceiling ₹21,000 (₹25,000 disability)
//                               on the gross EARNED wages; employee share exempt
//                               for daily wage ≤ ₹176
//                             - PT per state slabs (Tamil Nadu: ₹208 flat above
//                               ₹12,500 earned gross, ₹115 for 7,501–12,500)
//                             - LWF per state + deduction month (MH/KA/GJ)
//                           The payroll run's stored snapshot columns
//                           (pfWages/employeePf/employerPf/employeeEsi/
//                           employerEsi/insuranceDeduction/incomeTaxDeduction)
//                           are authoritative; historical months fall back to
//                           the same engine recomputed on earned wages.
//   • Other deductions .... Loan EMI, Salary Advance (split from the record's
//                           LoanRepayment rows by loan type), Other (custom
//                           deductions + LOP recovery), TOTAL deductions, NET PAY
//
// Sheet 2 "Statutory Summary" carries the challan-ready totals (EPF EE / EPS /
// EPF-ER, ESI EE / ER, PT, LWF, TDS) with member counts.

import * as ExcelJS from 'exceljs';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt } from '../common/utils/encryption.util';
import { EpfoCalculatorService } from './statutory-compliance/epfo/epfo-calculator.service';
import { EsicCalculatorService } from './statutory-compliance/esic/esic-calculator.service';
import {
  computeEsicShares,
} from './statutory-compliance/common/statutory-wage.engine';
import {
  calculateStateProfessionalTax,
  calculateStateLwf,
} from './statutory-compliance/common/state-statutory.util';
import { MONTH_NAMES } from './payroll-register-xlsx.service';

const DEFAULT_RATES = { EPF: 0.12, EPS: 0.0833, ESI_EE: 0.0075, ESI_ER: 0.0325 };

// ---- Column map (Sheet 1 "Detailed Payroll") ----
const COL = {
  slNo: 1, // A
  employeeCode: 2, // B
  name: 3, // C
  department: 4, // D
  designation: 5, // E
  location: 6, // F
  uan: 7, // G
  esicIp: 8, // H
  pan: 9, // I
  bankName: 10, // J
  bankAccount: 11, // K
  daysWorked: 12, // L
  daysInPeriod: 13, // M
  unpaidLeaves: 14, // N
  // Earnings O..Z
  basic: 15,
  da: 16,
  hra: 17,
  conveyance: 18,
  medical: 19,
  special: 20,
  otherAllowances: 21,
  overtime: 22,
  nightShift: 23,
  arrears: 24,
  bonus: 25, // v3.21.0 — PayrollRecord.bonusAmount (periodic BonusAward payouts)
  gross: 26,
  // Statutory deductions AA..AJ
  pfWages: 27,
  pfEe: 28,
  eps: 29,
  pfEr: 30,
  esiEe: 31,
  esiEr: 32,
  profTax: 33,
  tds: 34,
  insurance: 35,
  lwf: 36,
  // Other deductions + totals AK..AO
  loanEmi: 37,
  salaryAdvance: 38,
  otherDeductions: 39,
  totalDeductions: 40,
  netPay: 41,
} as const;

const LAST_COL = 41; // AO

// Columns carrying money (rupees) — SUM'd in the totals row
const MONEY_FIRST_COL = COL.basic;
const MONEY_LAST_COL = COL.netPay;

const EARNINGS_GROUP: Record<number, string> = {
  [COL.basic]: 'Basic',
  [COL.da]: 'DA',
  [COL.hra]: 'HRA',
  [COL.conveyance]: 'Conveyance',
  [COL.medical]: 'Medical',
  [COL.special]: 'Special Allowance',
  [COL.otherAllowances]: 'Other Allowances',
  [COL.overtime]: 'Overtime',
  [COL.nightShift]: 'Night Shift Allow.',
  [COL.arrears]: 'Arrears',
  [COL.bonus]: 'Bonus',
  [COL.gross]: 'GROSS Earnings',
};

const STATUTORY_GROUP: Record<number, string> = {
  [COL.pfWages]: 'EPF Wages',
  [COL.pfEe]: 'Employee PF (12%)',
  [COL.eps]: 'EPS 8.33% (Employer)',
  [COL.pfEr]: 'Employer EPF (Diff)',
  [COL.esiEe]: 'ESI Employee (0.75%)',
  [COL.esiEr]: 'ESI Employer (3.25%)',
  [COL.profTax]: 'Prof. Tax',
  [COL.tds]: 'TDS / Income Tax',
  [COL.insurance]: 'Insurance / Schemes',
  [COL.lwf]: 'LWF',
};

const OTHER_GROUP: Record<number, string> = {
  [COL.loanEmi]: 'Loan EMI',
  [COL.salaryAdvance]: 'Salary Advance',
  [COL.otherDeductions]: 'Other Deductions',
  [COL.totalDeductions]: 'TOTAL Deductions',
  [COL.netPay]: 'NET PAY',
};

const TOP_LABELS: Record<number, string> = {
  [COL.slNo]: 'Sl. No.',
  [COL.employeeCode]: "EMPLOYEES ID NO'S",
  [COL.name]: 'Name of the Employee',
  [COL.department]: 'Department',
  [COL.designation]: 'Designation',
  [COL.location]: 'Location / Branch',
  [COL.uan]: 'UAN',
  [COL.esicIp]: 'ESI IP Number',
  [COL.pan]: 'PAN',
  [COL.bankName]: 'Bank Name',
  [COL.bankAccount]: 'Bank A/C No.',
  [COL.daysWorked]: 'Days Worked / Present',
  [COL.daysInPeriod]: 'Days in Period',
  [COL.unpaidLeaves]: 'Unpaid Leaves (LOP)',
};

export interface DetailedRow {
  employeeCode: string | null;
  name: string;
  department: string;
  designation: string;
  location: string;
  uan: string | null;
  esicIp: string | null;
  pan: string | null;
  bankName: string | null;
  bankAccount: string | null;
  daysWorked: number;
  daysInPeriod: number;
  unpaidLeaves: number;
  basic: number;
  da: number;
  hra: number;
  conveyance: number;
  medical: number;
  special: number;
  otherAllowances: number;
  overtime: number;
  nightShift: number;
  arrears: number;
  bonus: number;
  gross: number;
  pfWages: number | null;
  pfEe: number | null;
  eps: number | null;
  pfEr: number | null;
  esiEe: number | null;
  esiEr: number | null;
  profTax: number;
  tds: number;
  insurance: number;
  lwf: number;
  loanEmi: number;
  salaryAdvance: number;
  otherDeductions: number;
  totalDeductions: number;
  netPay: number;
}

interface PayrollRecordRowData {
  id: string;
  basicPay: number;
  allowances: number;
  deductions: number;
  netSalary: number;
  arrearsPay: number;
  nightShiftAllowance: number;
  bonusAmount: number; // v3.21.0 periodic bonus snapshot
  totalWorkingDays: number;
  presentDays: number;
  unpaidLeaves: number;
  overtimeHours: number;
  loanDeductions: number;
  tdsDeduction: number;
  // Statutory snapshot columns (new payroll runs); 0/undefined for historical months
  pfWages: number;
  employeePf: number;
  employerPf: number;
  employeeEsi: number;
  employerEsi: number;
  insuranceDeduction: number;
  incomeTaxDeduction: number;
  breakdown: unknown;
  employee: {
    employeeCode: string | null;
    firstName: string;
    lastName: string;
    bankName: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
    panNumber: string | null;
    uanNumber: string | null;
    designation?: { name: string } | null;
    department?: { name: string } | null;
    branch?: { name: string } | null;
    salaryStructure?: {
      basicSalary: number;
      dearnessAllowance: number;
      hra: number;
      otherAllowances: number;
      conveyanceAllowance: number;
      medicalAllowance: number;
      specialAllowance: number;
      professionalTax: number;
    } | null;
    statutoryProfiles?: { epfoUan: string | null; esicIpNumber: string | null }[];
  } | null;
  loanRepayments: {
    amount: number;
    loan?: { type: string } | null;
  }[];
}

// Safe shape of the immutable breakdown snapshot written by generateMonthlyPayroll
interface BreakdownShape {
  earnings?: {
    basic?: number;
    da?: number;
    hra?: number;
    conveyance?: number;
    medical?: number;
    special?: number;
    otherAllowances?: number;
    customEarnings?: number;
    overtimePay?: number;
    arrearsPay?: number;
  };
  deductions?: {
    pf?: number;
    tax?: number;
    profTax?: number;
    insurance?: { total?: number; items?: any[] };
    employeeEsi?: number;
    employerPf?: number;
    employerEsi?: number;
    loanDeduction?: number;
    customDeductions?: number;
    lop?: number;
  };
  statutory?: {
    pfWages?: number;
    employeePf?: number;
    employerPf?: number;
    employerEps?: number;
    employerEpfDiff?: number;
    esiWages?: number;
    employeeEsi?: number;
    employerEsi?: number;
  };
}

@Injectable()
export class PayrollDetailedReportXlsxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly epfoCalculator: EpfoCalculatorService,
    private readonly esicCalculator: EsicCalculatorService,
  ) {}

  async generateDetailedPayrollWorkbook(
    companyId: string,
    month: number,
    year: number,
  ): Promise<Buffer> {
    const { company, rows } = await this.loadDetailedPayrollRows(
      companyId,
      month,
      year,
    );

    if (!rows || rows.length === 0) {
      throw new NotFoundException(
        `No payroll records found for ${month}/${year}. Please process payroll first.`,
      );
    }

    const companyState = (company?.state || 'TAMIL NADU').toUpperCase().trim();
    const monthLabel = (MONTH_NAMES[month - 1] || String(month)).toUpperCase();

    // ---- Sheet 1: Detailed Payroll ----
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';
    const sheet = workbook.addWorksheet('Detailed Payroll', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const companyName = (company?.name || 'COMPANY').trim().toUpperCase();
    this.writeSheetHeader(sheet, companyName, monthLabel, year);
    this.writeDataRows(sheet, rows);
    this.writeTotalsRow(sheet, rows);

    // ---- Sheet 2: Statutory Summary (challan-ready) ----
    this.writeStatutorySummarySheet(workbook, rows, companyName, monthLabel, year, companyState, month);

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  /**
   * JSON view of the Detailed Payroll Report (Reports → Payroll details) —
   * the exact same rows the Excel workbook carries, plus column totals, so
   * the reports page can render the detail table without duplicating the
   * statutory fallback logic.
   */
  async getDetailedPayrollRows(
    companyId: string,
    month: number,
    year: number,
  ): Promise<{
    month: number;
    year: number;
    rows: DetailedRow[];
    summary: Record<string, number>;
  }> {
    const { rows } = await this.loadDetailedPayrollRows(companyId, month, year);
    const sum = (pick: (r: DetailedRow) => number): number =>
      Number(rows.reduce((acc, r) => acc + (pick(r) || 0), 0).toFixed(2));
    return {
      month,
      year,
      rows,
      summary: {
        employees: rows.length,
        gross: sum((r) => r.gross),
        netPay: sum((r) => r.netPay),
        pfEe: sum((r) => r.pfEe ?? 0),
        eps: sum((r) => r.eps ?? 0),
        pfEr: sum((r) => r.pfEr ?? 0),
        esiEe: sum((r) => r.esiEe ?? 0),
        esiEr: sum((r) => r.esiEr ?? 0),
        profTax: sum((r) => r.profTax),
        tds: sum((r) => r.tds),
        totalDeductions: sum((r) => r.totalDeductions),
      },
    };
  }

  /** Shared loader: company header + computed DetailedRow list. */
  private async loadDetailedPayrollRows(
    companyId: string,
    month: number,
    year: number,
  ): Promise<{
    company: {
      name?: string | null;
      state?: string | null;
      city?: string | null;
    } | null;
    rows: DetailedRow[];
  }> {
    const [company, records] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { name: true, state: true, city: true },
      }),
      this.prisma.payrollRecord.findMany({
        where: { companyId, month, year },
        orderBy: { employee: { employeeCode: 'asc' } },
        include: {
          employee: {
            select: {
              employeeCode: true,
              firstName: true,
              lastName: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
              panNumber: true,
              uanNumber: true,
              designation: { select: { name: true } },
              department: { select: { name: true } },
              branch: { select: { name: true } },
              salaryStructure: {
                select: {
                  basicSalary: true,
                  dearnessAllowance: true,
                  hra: true,
                  otherAllowances: true,
                  conveyanceAllowance: true,
                  medicalAllowance: true,
                  specialAllowance: true,
                  professionalTax: true,
                },
              },
              statutoryProfiles: {
                select: { epfoUan: true, esicIpNumber: true },
              },
            },
          },
          loanRepayments: {
            where: { month, year, status: 'PAID' },
            select: { amount: true, loan: { select: { type: true } } },
          },
        },
      }),
    ]);

    const companyState = (company?.state || 'TAMIL NADU').toUpperCase().trim();

    const rows: DetailedRow[] = [];
    for (const record of records as unknown as PayrollRecordRowData[]) {
      rows.push(
        this.buildDetailedRow(record, {
          month,
          companyState,
        }),
      );
    }

    return { company, rows };
  }

  // ============================================================
  // Row computation
  // ============================================================
  private buildDetailedRow(
    record: PayrollRecordRowData,
    ctx: { month: number; companyState: string },
  ): DetailedRow {
    const emp = record.employee;
    const structure = emp?.salaryStructure;
    const breakdown = (record.breakdown || {}) as BreakdownShape;
    const be = breakdown.earnings || {};
    const bd = breakdown.deductions || {};

    // ---- Employer stats ----
    const uan = this.resolveUan(emp);
    const esicIp = this.resolveEsicIp(emp);
    const pan = this.resolvePan(emp);

    // ---- Earnings: breakdown snapshot first, SalaryStructure fallback ----
    const basic = this.num(be.basic, structure?.basicSalary, record.basicPay);
    const da = this.num(be.da, structure?.dearnessAllowance, 0);
    const hra = this.num(be.hra, structure?.hra, 0);
    const conveyance = this.num(be.conveyance, structure?.conveyanceAllowance, 0);
    const medical = this.num(be.medical, structure?.medicalAllowance, 0);
    const special = this.num(be.special, structure?.specialAllowance, 0);
    const otherAllowances = this.num(
      be.otherAllowances,
      structure?.otherAllowances,
      0,
    );
    const overtime = this.num(be.overtimePay, undefined, 0);

    // gross = every earnings column summed. When the breakdown is missing,
    // record.allowances already includes overtime + night-shift pay, so the
    // night-shift figure is only added when we have the explicit snapshot.
    // v3.21.0: the periodic bonus snapshot (own Bonus column) is always added
    // on top — it is stored separately from allowances, like arrearsPay.
    const bonus = Math.round(Number(record.bonusAmount) || 0);
    let gross: number;
    if (breakdown.earnings) {
      const nightShift = record.nightShiftAllowance || 0;
      gross = Math.round(
        basic +
          da +
          hra +
          conveyance +
          medical +
          special +
          otherAllowances +
          overtime +
          nightShift +
          (record.arrearsPay || 0) +
          bonus,
      );
    } else {
      gross = Math.round(
        record.basicPay +
          record.allowances +
          (record.arrearsPay || 0) +
          bonus,
      );
    }

    // ---- Statutory deductions: stored snapshot first, ONE shared engine fallback ----
    // Earned wages (Register-of-Wages basis): the contracted snapshot minus the
    // LOP deduction, prorated per component like the customer's sheet.
    const periodDays = record.totalWorkingDays || 0;
    const lopDays = record.unpaidLeaves || 0;
    const payableDays = Math.max(0, periodDays - lopDays);
    const prorate = (v: number): number =>
      periodDays > 0 ? Math.round((v || 0) / periodDays * payableDays) : 0;
    const earnedBasicFallback = prorate(record.basicPay);
    const earnedDaFallback = prorate(
      Number((breakdown.earnings || {}).da) || 0,
    );
    const grossEarnedFallback =
      record.basicPay +
      record.allowances -
      (Number(bd.lop) || 0);

    let pfWages: number | null = null;
    let pfEe: number | null = null;
    let eps: number | null = null;
    let pfEr: number | null = null;
    let esiEe: number | null = null;
    let esiEr: number | null = null;

    const storedPfWages = Number(record.pfWages) || 0;
    const storedEe = Number(record.employeePf) || 0;
    const storedEr = Number(record.employerPf) || 0;
    if (uan && (storedPfWages > 0 || storedEe > 0 || storedEr > 0)) {
      // New payroll runs: the stored snapshot columns are authoritative.
      pfWages = storedPfWages || null;
      pfEe = storedEe || null;
      pfEr = storedEr || null;
      const epsStored = Number((breakdown.statutory || {}).employerEps);
      eps = Number.isFinite(epsStored) && epsStored > 0
        ? epsStored
        : pfWages
          ? Math.min(Math.round(pfWages * DEFAULT_RATES.EPS), 1250)
          : 0;
    } else if (uan) {
      // Historical months: recompute with the SAME engine (via the EPFO
      // calculator, which delegates to statutory-wage.engine.ts) on EARNED wages.
      const pf = this.epfoCalculator.calculateMember({
        uan,
        memberName: emp ? `${emp.firstName} ${emp.lastName}`.trim() : '',
        grossSalary: grossEarnedFallback,
        basicSalary: earnedBasicFallback,
        dearnessAllowance: earnedDaFallback,
        unpaidLeaves: record.unpaidLeaves || 0,
        totalWorkingDays: record.totalWorkingDays || 0,
        rates: { EPF: DEFAULT_RATES.EPF, EPS: DEFAULT_RATES.EPS },
      });
      pfWages = pf.epfWages;
      pfEe = pf.eeEpfShare;
      eps = pf.erEpsShare;
      pfEr = pf.erEpfDiff;
    }

    const storedEsiEe = Number(record.employeeEsi) || 0;
    const storedEsiEr = Number(record.employerEsi) || 0;
    if (storedEsiEe > 0 || storedEsiEr > 0) {
      esiEe = storedEsiEe;
      esiEr = storedEsiEr;
    } else {
      const esi = computeEsicShares({
        earnedGross: Math.max(0, grossEarnedFallback),
        presentDays: payableDays,
      });
      esiEe = esi ? esi.employeeEsi : null;
      esiEr = esi ? esi.employerEsi : null;
    }

    const profTax =
      bd.profTax ??
      (structure && structure.professionalTax > 0
        ? structure.professionalTax
        : calculateStateProfessionalTax({
            state: ctx.companyState,
            grossSalary: gross,
            month: ctx.month,
          }));
    const tds = Math.round(
      Number(record.incomeTaxDeduction) ||
        Number(bd.tax) ||
        Number(record.tdsDeduction) ||
        0,
    );
    const insurance = Math.round(
      Number(record.insuranceDeduction) ||
        Number(bd.insurance?.total) ||
        0,
    );

    const lwfResult = calculateStateLwf({
      state: ctx.companyState,
      grossSalary: gross,
      month: ctx.month,
    });
    const lwf = lwfResult.isDeductionMonth
      ? lwfResult.employeeContribution
      : 0;

    // ---- Other deductions: split loan repayments by loan type ----
    let loanEmi = 0;
    let salaryAdvance = 0;
    for (const rp of record.loanRepayments || []) {
      if (rp.loan?.type === 'SALARY_ADVANCE') salaryAdvance += rp.amount;
      else loanEmi += rp.amount;
    }
    if (loanEmi + salaryAdvance === 0 && (record.loanDeductions || 0) > 0) {
      // No per-loan repayment rows (older records) — report the snapshot under
      // Loan EMI so the columns still reconcile with the record.
      loanEmi = record.loanDeductions || 0;
    }
    const otherDeductions =
      bd.pf !== undefined
        ? // breakdown snapshot present: custom deductions + LOP recovery
          // (PF / TDS / PT / insurance / loan already have their own columns)
          (bd.customDeductions || 0) + (bd.lop || 0)
        : Math.max(
            0,
            (record.deductions || 0) -
              (pfEe ?? 0) -
              (esiEe ?? 0) -
              tds -
              insurance -
              profTax -
              (record.loanDeductions || 0),
          );

    const totalDeductions = Math.round(
      (pfEe || 0) +
        (esiEe || 0) +
        profTax +
        tds +
        insurance +
        lwf +
        loanEmi +
        salaryAdvance +
        otherDeductions,
    );
    const netPay = gross - totalDeductions;

    return {
      employeeCode: emp?.employeeCode ?? null,
      name: emp ? `${emp.firstName} ${emp.lastName}`.trim() : '',
      department: emp?.department?.name ?? '',
      designation: emp?.designation?.name ?? '',
      location: emp?.branch?.name || emp?.department?.name || '',
      uan,
      esicIp,
      pan,
      bankName: emp?.bankName ?? null,
      bankAccount: emp ? this.decryptField(emp.accountNumber) : null,
      daysWorked: record.presentDays || 0,
      daysInPeriod: record.totalWorkingDays || 0,
      unpaidLeaves: record.unpaidLeaves || 0,
      basic: Math.round(basic),
      da: Math.round(da),
      hra: Math.round(hra),
      conveyance: Math.round(conveyance),
      medical: Math.round(medical),
      special: Math.round(special),
      otherAllowances: Math.round(otherAllowances),
      overtime: Math.round(overtime),
      nightShift: Math.round(record.nightShiftAllowance || 0),
      arrears: Math.round(record.arrearsPay || 0),
      bonus,
      gross,
      pfWages,
      pfEe,
      eps,
      pfEr,
      esiEe,
      esiEr,
      profTax: Math.round(profTax || 0),
      tds,
      insurance,
      lwf: Math.round(lwf || 0),
      loanEmi: Math.round(loanEmi),
      salaryAdvance: Math.round(salaryAdvance),
      otherDeductions: Math.round(otherDeductions),
      totalDeductions,
      netPay,
    };
  }

  // UAN: encrypted Employee.uanNumber first, statutory profile EPFO UAN as
  // fallback (same resolution order as the Register of Wages export).
  private resolveUan(
    emp: PayrollRecordRowData['employee'],
  ): string | null {
    if (!emp) return null;
    if (emp.uanNumber) {
      try {
        const decrypted = decrypt(emp.uanNumber);
        if (decrypted) return decrypted;
      } catch {
        return null;
      }
    }
    const profileUan = emp.statutoryProfiles?.find((p) => p.epfoUan)?.epfoUan;
    return profileUan || null;
  }

  private resolveEsicIp(emp: PayrollRecordRowData['employee']): string | null {
    const ip = emp?.statutoryProfiles?.find((p) => p.esicIpNumber)?.esicIpNumber;
    return ip || null;
  }

  // PAN (and bank account) are stored encrypted — same treatment as the
  // bank-advice CSV. A decryption failure degrades to null for that field only.
  private resolvePan(emp: PayrollRecordRowData['employee']): string | null {
    return emp ? this.decryptField(emp.panNumber) : null;
  }

  private decryptField(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
      return decrypt(value) || null;
    } catch {
      return null;
    }
  }

  // breakdown value if it is a finite number, else fallback1, else fallback2
  private num(...candidates: (number | undefined | null)[]): number {
    for (const c of candidates) {
      if (typeof c === 'number' && Number.isFinite(c)) return c;
    }
    return 0;
  }

  // ============================================================
  // Sheet 1 rendering
  // ============================================================
  private writeSheetHeader(
    sheet: ExcelJS.Worksheet,
    companyName: string,
    monthLabel: string,
    year: number,
  ): void {
    const widths: Record<number, number> = {
      1: 6.5, // A Sl. No.
      2: 12, // B Employee code
      3: 22, // C Name
      4: 14, // D Department
      5: 14, // E Designation
      6: 14, // F Location
      7: 15, // G UAN
      8: 13, // H ESIC IP
      9: 13, // I PAN
      10: 12, // J Bank name
      11: 16, // K Bank A/C
      12: 8, // L Days worked
      13: 8, // M Days in period
      14: 8, // N Unpaid leaves
      40: 3.5,
    };
    for (let c = COL.basic; c <= LAST_COL; c++) widths[c] = 9.5;
    for (const [c, w] of Object.entries(widths)) {
      sheet.getColumn(Number(c)).width = w;
    }

    // Company header (customer sheet style: merged title across the register)
    sheet.mergeCells(1, 1, 1, LAST_COL);
    const nameCell = sheet.getCell(1, 1);
    nameCell.value = companyName;
    nameCell.font = { bold: true, size: 14 };
    nameCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 24;

    sheet.mergeCells(2, 1, 2, LAST_COL);
    const subtitle = sheet.getCell(2, 1);
    subtitle.value = `DETAILED PAYROLL REPORT ( Wages Period : ${monthLabel} - ${year} )`;
    subtitle.font = { bold: true, size: 11 };
    subtitle.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(2).height = 18;

    // --- Two-row grouped header ---
    const headerRow1 = 3;
    const headerRow2 = 4;
    for (const [col, label] of Object.entries(TOP_LABELS)) {
      const c = Number(col);
      sheet.mergeCells(headerRow1, c, headerRow2, c);
      sheet.getCell(headerRow1, c).value = label;
    }
    sheet.mergeCells(headerRow1, COL.basic, headerRow1, COL.gross);
    sheet.getCell(headerRow1, COL.basic).value = 'Earnings';
    for (const [col, label] of Object.entries(EARNINGS_GROUP)) {
      sheet.getCell(headerRow2, Number(col)).value = label;
    }
    sheet.mergeCells(headerRow1, COL.pfEe, headerRow1, COL.lwf);
    sheet.getCell(headerRow1, COL.pfEe).value = 'Statutory Deductions';
    for (const [col, label] of Object.entries(STATUTORY_GROUP)) {
      sheet.getCell(headerRow2, Number(col)).value = label;
    }
    sheet.mergeCells(headerRow1, COL.loanEmi, headerRow1, COL.netPay);
    sheet.getCell(headerRow1, COL.loanEmi).value = 'Other Deductions & Net';
    for (const [col, label] of Object.entries(OTHER_GROUP)) {
      sheet.getCell(headerRow2, Number(col)).value = label;
    }

    for (let c = 1; c <= LAST_COL; c++) {
      for (const r of [headerRow1, headerRow2]) {
        const cell = sheet.getCell(r, c);
        cell.font = { bold: true, size: 8 };
        cell.alignment = {
          horizontal: 'center',
          vertical: 'middle',
          wrapText: true,
        };
      }
    }
    sheet.getRow(headerRow1).height = 24;
    sheet.getRow(headerRow2).height = 42;
    sheet.views = [{ state: 'frozen', ySplit: 4 }];
  }

  private writeDataRows(sheet: ExcelJS.Worksheet, rows: DetailedRow[]): void {
    const firstDataRow = 5;
    for (let i = 0; i < rows.length; i++) {
      this.writeDataRow(sheet, firstDataRow + i, rows[i], i + 1);
    }
  }

  private writeDataRow(
    sheet: ExcelJS.Worksheet,
    rowIndex: number,
    row: DetailedRow,
    slNo: number,
  ): void {
    sheet.getCell(rowIndex, COL.slNo).value = slNo;
    if (row.employeeCode) sheet.getCell(rowIndex, COL.employeeCode).value = row.employeeCode;
    sheet.getCell(rowIndex, COL.name).value = row.name;
    if (row.department) sheet.getCell(rowIndex, COL.department).value = row.department;
    if (row.designation) sheet.getCell(rowIndex, COL.designation).value = row.designation;
    if (row.location) sheet.getCell(rowIndex, COL.location).value = row.location;
    if (row.uan) sheet.getCell(rowIndex, COL.uan).value = row.uan;
    if (row.esicIp) sheet.getCell(rowIndex, COL.esicIp).value = row.esicIp;
    if (row.pan) sheet.getCell(rowIndex, COL.pan).value = row.pan;
    if (row.bankName) sheet.getCell(rowIndex, COL.bankName).value = row.bankName;
    if (row.bankAccount) sheet.getCell(rowIndex, COL.bankAccount).value = row.bankAccount;
    sheet.getCell(rowIndex, COL.daysWorked).value = row.daysWorked;
    sheet.getCell(rowIndex, COL.daysInPeriod).value = row.daysInPeriod;
    sheet.getCell(rowIndex, COL.unpaidLeaves).value = row.unpaidLeaves;

    const money: Partial<Record<number, number>> = {
      [COL.basic]: row.basic,
      [COL.da]: row.da,
      [COL.hra]: row.hra,
      [COL.conveyance]: row.conveyance,
      [COL.medical]: row.medical,
      [COL.special]: row.special,
      [COL.otherAllowances]: row.otherAllowances,
      [COL.overtime]: row.overtime,
      [COL.nightShift]: row.nightShift,
      [COL.arrears]: row.arrears,
      [COL.bonus]: row.bonus,
      [COL.gross]: row.gross,
      [COL.pfWages]: row.pfWages ?? 0,
      [COL.pfEe]: row.pfEe ?? 0,
      [COL.eps]: row.eps ?? 0,
      [COL.pfEr]: row.pfEr ?? 0,
      [COL.esiEe]: row.esiEe ?? 0,
      [COL.esiEr]: row.esiEr ?? 0,
      [COL.profTax]: row.profTax,
      [COL.tds]: row.tds,
      [COL.insurance]: row.insurance,
      [COL.lwf]: row.lwf,
      [COL.loanEmi]: row.loanEmi,
      [COL.salaryAdvance]: row.salaryAdvance,
      [COL.otherDeductions]: row.otherDeductions,
      [COL.totalDeductions]: row.totalDeductions,
      [COL.netPay]: row.netPay,
    };
    for (let c: number = MONEY_FIRST_COL; c <= MONEY_LAST_COL; c++) {
      const cell = sheet.getCell(rowIndex, c);
      // PF cells stay blank for employees outside the scheme (template
      // convention from the customer's own register)
      if (
        (c === COL.pfWages || c === COL.pfEe || c === COL.eps || c === COL.pfEr) &&
        row.pfEe === null
      ) {
        continue;
      }
      if ((c === COL.esiEe || c === COL.esiEr) && row.esiEe === null) {
        continue;
      }
      cell.value = money[c] || 0;
      cell.numFmt = '0'; // plain integer rupees, matching the template
    }

    for (let c = 1; c <= LAST_COL; c++) {
      const cell = sheet.getCell(rowIndex, c);
      cell.border = this.thinBorder();
      const alignment: Partial<ExcelJS.Alignment> = {
        vertical: 'middle',
        wrapText: c >= COL.employeeCode && c <= COL.bankAccount,
      };
      if (
        c === COL.slNo ||
        (c >= COL.daysWorked && c <= COL.unpaidLeaves) ||
        (c >= COL.basic && c <= COL.netPay)
      ) {
        alignment.horizontal = 'center';
      } else if (c >= COL.employeeCode && c <= COL.bankAccount) {
        alignment.horizontal = 'left';
      }
      cell.alignment = alignment;
      cell.font = { size: 10 };
    }
  }

  private writeTotalsRow(sheet: ExcelJS.Worksheet, rows: DetailedRow[]): void {
    const firstDataRow = 5;
    const lastDataRow = firstDataRow + rows.length - 1;
    const totalRow = lastDataRow + 1;

    sheet.getCell(totalRow, COL.name).value = 'Total';
    const sums: number[] = new Array(LAST_COL + 1).fill(0);
    for (const row of rows) {
      for (let c = MONEY_FIRST_COL; c <= MONEY_LAST_COL; c++) {
        const v = this.moneyValueForTotal(row, c);
        sums[c] += v;
      }
    }
    for (let c: number = MONEY_FIRST_COL; c <= MONEY_LAST_COL; c++) {
      const letter = sheet.getColumn(c).letter;
      sheet.getCell(totalRow, c).value = {
        formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`,
        result: Math.round(sums[c]),
      };
    }
    for (let c = 1; c <= LAST_COL; c++) {
      const cell = sheet.getCell(totalRow, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 10 };
      if (c >= MONEY_FIRST_COL && c <= MONEY_LAST_COL) {
        cell.numFmt = '0';
      }
    }
    // Grand-total recap line under the totals row
    const grossTotal = sums[COL.gross];
    const dedTotal = sums[COL.totalDeductions];
    const netTotal = sums[COL.netPay];
    const recapRow = totalRow + 1;
    sheet.mergeCells(recapRow, 1, recapRow, COL.netPay);
    const recap = sheet.getCell(recapRow, 1);
    recap.value =
      `GROSS Earnings ₹${Math.round(grossTotal).toLocaleString('en-IN')}  |  ` +
      `TOTAL Deductions ₹${Math.round(dedTotal).toLocaleString('en-IN')}  |  ` +
      `NET PAY ₹${Math.round(netTotal).toLocaleString('en-IN')}`;
    recap.font = { bold: true, size: 10 };
    recap.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  // Totals accumulate what the cell shows: blank (null) statutory cells count 0
  private moneyValueForTotal(row: DetailedRow, col: number): number {
    switch (col) {
      case COL.basic: return row.basic;
      case COL.da: return row.da;
      case COL.hra: return row.hra;
      case COL.conveyance: return row.conveyance;
      case COL.medical: return row.medical;
      case COL.special: return row.special;
      case COL.otherAllowances: return row.otherAllowances;
      case COL.overtime: return row.overtime;
      case COL.nightShift: return row.nightShift;
      case COL.arrears: return row.arrears;
      case COL.bonus: return row.bonus;
      case COL.gross: return row.gross;
      case COL.pfWages: return row.pfWages ?? 0;
      case COL.pfEe: return row.pfEe ?? 0;
      case COL.eps: return row.eps ?? 0;
      case COL.pfEr: return row.pfEr ?? 0;
      case COL.esiEe: return row.esiEe ?? 0;
      case COL.esiEr: return row.esiEr ?? 0;
      case COL.profTax: return row.profTax;
      case COL.tds: return row.tds;
      case COL.insurance: return row.insurance;
      case COL.lwf: return row.lwf;
      case COL.loanEmi: return row.loanEmi;
      case COL.salaryAdvance: return row.salaryAdvance;
      case COL.otherDeductions: return row.otherDeductions;
      case COL.totalDeductions: return row.totalDeductions;
      case COL.netPay: return row.netPay;
      default: return 0;
    }
  }

  // ============================================================
  // Sheet 2: Statutory Summary (challan-ready figures)
  // ============================================================
  private writeStatutorySummarySheet(
    workbook: ExcelJS.Workbook,
    rows: DetailedRow[],
    companyName: string,
    monthLabel: string,
    year: number,
    companyState: string,
    month: number,
  ): void {
    const sheet = workbook.addWorksheet('Statutory Summary', {
      pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.getColumn(1).width = 34;
    sheet.getColumn(2).width = 16;
    sheet.getColumn(3).width = 16;
    sheet.getColumn(4).width = 16;
    sheet.getColumn(5).width = 14;

    sheet.mergeCells(1, 1, 1, 5);
    const title = sheet.getCell(1, 1);
    title.value = `${companyName} — STATUTORY SUMMARY (CHALLAN-READY) : ${monthLabel} - ${year}`;
    title.font = { bold: true, size: 13 };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 24;

    const lwfResult = calculateStateLwf({
      state: companyState,
      grossSalary: 0,
      month,
    });

    const sum = (pick: (r: DetailedRow) => number | null): number =>
      rows.reduce((acc, r) => acc + (pick(r) ?? 0), 0);

    const pfMembers = rows.filter((r) => r.uan).length;
    const esiMembers = rows.filter((r) => r.esiEe !== null).length;
    const pfEe = sum((r) => r.pfEe);
    const eps = sum((r) => r.eps);
    const pfEr = sum((r) => r.pfEr);
    const esiEe = sum((r) => r.esiEe);
    const esiEr = sum((r) => r.esiEr);
    const pt = sum((r) => r.profTax);
    const insuranceTotal = sum((r) => r.insurance);
    const lwfEe = sum((r) => r.lwf);
    const lwfEr = lwfResult.isDeductionMonth ? lwfResult.employerContribution * pfMembers : 0;
    const tds = sum((r) => r.tds);
    const gross = sum((r) => r.gross);
    const totalDed = sum((r) => r.totalDeductions);
    const net = sum((r) => r.netPay);

    let r = 3;
    const header = ['Contribution Head', 'Employee Share', 'Employer Share', 'Total', 'Members'];
    for (let c = 0; c < header.length; c++) {
      const cell = sheet.getCell(r, c + 1);
      cell.value = header[c];
      cell.font = { bold: true, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = this.thinBorder();
    }
    sheet.getRow(r).height = 22;
    r++;

    const section = (label: string) => {
      sheet.mergeCells(r, 1, r, 5);
      const cell = sheet.getCell(r, 1);
      cell.value = label;
      cell.font = { bold: true, size: 10 };
      cell.border = this.thinBorder();
      r++;
    };
    const line = (
      label: string,
      ee: number,
      er: number,
      members?: string,
    ): void => {
      sheet.getCell(r, 1).value = label;
      sheet.getCell(r, 2).value = ee;
      sheet.getCell(r, 3).value = er;
      sheet.getCell(r, 4).value = {
        formula: `SUM(B${r}:C${r})`,
        result: Math.round(ee + er),
      };
      sheet.getCell(r, 5).value = members ?? '';
      for (let c = 1; c <= 5; c++) {
        const cell = sheet.getCell(r, c);
        cell.border = this.thinBorder();
        if (c >= 2 && c <= 4) cell.numFmt = '0';
        cell.font = { size: 10 };
      }
      r++;
    };

    section('EPF — Employees Provident Fund (Challan A/c 1 / 10 / 2 & 22)');
    line('EPF Employee Share (A/c 1) — 12%', pfEe, 0, `${pfMembers} UAN(s)`);
    line('EPS Employer Share (A/c 10) — 8.33% capped ₹1,250', 0, eps);
    line('EPF Employer Share (A/c 2 & 22) — 12% − EPS', 0, pfEr);
    line('TOTAL PF REMITTANCE', pfEe, eps + pfEr);

    r++; // spacer
    section('ESI — Employee State Insurance (gross earned ceiling ₹21,000)');
    line('ESI Employee Share — 0.75%', esiEe, 0, `${esiMembers} IP(s)`);
    line('ESI Employer Share — 3.25%', 0, esiEr);
    line('TOTAL ESI REMITTANCE', esiEe, esiEr);

    r++;
    section(`Professional Tax (${companyState}) & Labour Welfare Fund`);
    line('Professional Tax', pt, 0);
    line(
      `LWF${lwfResult.isDeductionMonth ? '' : ' (no deduction month this month)'}`,
      lwfEe,
      lwfEr,
    );

    r++;
    section('Income Tax, Insurance & Payout Recap');
    line('TDS / Income Tax deducted (Sec. 192/194J)', tds, 0);
    line('Insurance / Scheme premiums', insuranceTotal, 0);
    line('GROSS Earnings (all employees)', gross, 0);
    line('TOTAL Deductions (all heads)', totalDed, 0);
    line('NET PAY (all employees)', net, 0);

    r++;
    sheet.mergeCells(r, 1, r, 5);
    const note = sheet.getCell(r, 1);
    note.value =
      `Basis: EPF wages = min(basic + DA earned, ₹15,000) per the customer's Register of Wages (Form No. XXVII) — ` +
      'EE = ER = round(12% of EPF wages), EPS 8.33% capped at ₹1,250; ' +
      'ESI levied on gross EARNED ≤ ₹21,000 at 0.75% (employee) / 3.25% (employer); PT per state slabs ' +
      '(Tamil Nadu: ₹208 flat above ₹12,500 earned gross); ' +
      'figures come from the payroll run statutory snapshot, falling back to the shared statutory wage engine.';
    note.font = { size: 9, italic: true };
    note.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    sheet.getRow(r).height = 30;
  }

  private thinBorder(): Partial<ExcelJS.Borders> {
    return {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF000000' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF000000' } },
    };
  }
}
