// v3.21.0: Corporate 4-sheet payroll register workbook — replicates the user's
// uploaded multi-sheet payroll register template 1:1 (sheet names, group headers,
// colors, cross-sheet formulas and the Statutory_Config master sheet):
//
//   1_Earnings ............... attendance + fixed/variable earnings master (feeds 2-4)
//   2_Deductions ............. employee-share statutory + organisational deductions
//   3_Employer_Contributions . employer EPF/EPS/ESI, gratuity & funded benefits (CTC)
//   4_Final_Calculation ...... net pay, bank transfer, total employer cost
//   Dep_wise_Summary ......... COUNTIF/SUMIF roll-up per department
//   Statutory_Config ......... rates/ceilings master — Sheets 1-4 recalculate from it
//
// Layout convention for Sheets 1-4: row 1 title (14pt bold white on group color),
// row 2 subtitle (10pt white italic on FF2C4D75), row 3 merged group headers,
// row 4 wrapped column headers on FF333F4F, data from row 5, frozen at A5,
// '#,##0' money formats, thin borders, a TOTAL row whose B cell reads
// `=COUNTA(A5:A<n>)&" Employees"` and whose numeric columns carry SUM formulas.
//
// The formulas reference Statutory_Config!$B$5..$B$15, so the config rows are
// written at exactly rows 5..15 (title r1, note r2, headers r4). The cached
// formula results written alongside every formula use the SAME constants as the
// config sheet (CFG below) so the workbook reads correctly before Excel
// recalculates — identical math, one source of truth.

import * as ExcelJS from 'exceljs';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// ---- Month label: uppercase short month + year ("DEC 2026") ----
const MONTHS_SHORT = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
] as const;

// ---- Statutory configuration (mirrors Statutory_Config rows 5..15) ----
const CFG = {
  epfEmployeeRate: 0.12, // B5
  pfEmployerTotalRate: 0.12, // B6
  epsRate: 0.0833, // B7
  pfWageCeiling: 25000, // B8
  esiEmployeeRate: 0.0075, // B9
  esiEmployerRate: 0.0325, // B10
  esiWageCeiling: 21000, // B11
  gratuityRate: 0.0481, // B12
  monthlyDivisor: 30, // B13
  dailyHours: 8, // B14
  otMultiplier: 2, // B15
} as const;

// Statutory_Config sheet rows (A label, B value, C unit, D note) — order matters:
// B5..B15 are referenced by the Sheets 1-3 formulas.
const CONFIG_ROWS: { label: string; value: number; unit: string; note: string }[] = [
  {
    label: 'Employee EPF Rate',
    value: CFG.epfEmployeeRate,
    unit: 'Percentage',
    note: '12% of PF Wages (Basic + DA), capped at PF Wage Ceiling',
  },
  {
    label: 'Employer Total PF Rate',
    value: CFG.pfEmployerTotalRate,
    unit: 'Percentage',
    note: '12% total employer PF allocation (split between EPS & EPF Diff)',
  },
  {
    label: 'Employer EPS Rate',
    value: CFG.epsRate,
    unit: 'Percentage',
    note: '8.33% allocated to Pension Fund (capped at the wage ceiling)',
  },
  {
    label: 'PF / EPS Wage Ceiling',
    value: CFG.pfWageCeiling,
    unit: 'Currency (INR)',
    note: 'Statutory monthly wage ceiling — ₹25,000 effective 17 Sep 2026 (₹15,000 before) per EPF/EPS Schemes 2026',
  },
  {
    label: 'Employee ESI Rate',
    value: CFG.esiEmployeeRate,
    unit: 'Percentage',
    note: '0.75% of Gross Earnings if Gross <= ESI Wage Ceiling',
  },
  {
    label: 'Employer ESI Rate',
    value: CFG.esiEmployerRate,
    unit: 'Percentage',
    note: '3.25% of Gross Earnings if Gross <= ESI Wage Ceiling',
  },
  {
    label: 'ESI Wage Ceiling',
    value: CFG.esiWageCeiling,
    unit: 'Currency (INR)',
    note: 'Applicable only to employees with Gross Earnings <= ₹21,000',
  },
  {
    label: 'Gratuity Provision Rate',
    value: CFG.gratuityRate,
    unit: 'Percentage',
    note: '4.81% of (Basic + DA) monthly accrual (15/26 ÷ 12)',
  },
  {
    label: 'Standard Monthly Divisor',
    value: CFG.monthlyDivisor,
    unit: 'Numeric',
    note: 'Default divisor for LOP & daily rate calculation',
  },
  {
    label: 'Standard Daily Working Hours',
    value: CFG.dailyHours,
    unit: 'Numeric',
    note: 'Used to derive hourly rate for overtime',
  },
  {
    label: 'Overtime Multiplier',
    value: CFG.otMultiplier,
    unit: 'Numeric',
    note: '2.0x ordinary hourly rate for approved overtime',
  },
];

// ---- Template palette ----
const C = {
  white: 'FFFFFFFF',
  slate: 'FF333F4F', // group/employee headers
  teal: 'FF1F6E6C', // sheet 1 title + fixed earnings group
  tealVar: 'FF2A7B78', // sheet 1 variable earnings group
  navy: 'FF1B365D', // totals groups + Statutory_Config title
  plum: 'FF6B3A5E', // sheet 2 title + statutory deductions group
  plumLight: 'FF834B74', // sheet 2 attendance/loans group
  amber: 'FF8A5A19', // sheet 3 title + statutory contributions group
  amberLight: 'FFA67122', // sheet 3 employer-funded benefits group
  green: 'FF2E6B4E', // sheet 4 title + salary & disbursement group
  blue: 'FF2C4D75', // subtitle rows + Dep_wise_Summary title
} as const;

// exceljs formula cell (cached result shown until Excel recalculates)
interface FormulaCell {
  formula: string;
  result?: string | number;
}

// One data row of Sheets 1-4, keyed by 1-based column index
type CellMap = Record<number, string | number | FormulaCell>;

// Shape of the bonusBreakdown JSON snapshot (array of BonusAward snapshots)
interface BonusBreakdownEntry {
  id?: string;
  type?: string;
  label?: string;
  amount?: number;
}

interface PayrollRecordData {
  status: string;
  totalWorkingDays: number;
  presentDays: number;
  unpaidLeaves: number;
  overtimeHours: number;
  basicPay: number;
  allowances: number;
  deductions: number;
  netSalary: number;
  arrearsPay: number;
  nightShiftAllowance: number;
  loanDeductions: number;
  tdsDeduction: number;
  bonusAmount: number;
  bonusBreakdown: unknown;
  pfWages: number;
  employeePf: number;
  employerPf: number;
  employeeEsi: number;
  employerEsi: number;
  insuranceDeduction: number;
  incomeTaxDeduction: number;
  employee: {
    employeeCode: string | null;
    firstName: string;
    lastName: string;
    department?: { name: string } | null;
    designation?: { name: string } | null;
    branch?: { name: string } | null;
    salaryStructure?: {
      basicSalary: number;
      dearnessAllowance: number;
      hra: number;
      otherAllowances: number;
      conveyanceAllowance: number;
      medicalAllowance: number;
      specialAllowance: number;
    } | null;
  } | null;
}

// Fully computed row (all values + cached formula results) shared by the sheets
interface FourSheetRow {
  code: string;
  name: string;
  dept: string;
  designation: string;
  branch: string;
  status: string;
  // attendance
  totalWorkingDays: number;
  presentDays: number;
  paidLeave: number;
  unpaidLeaves: number;
  overtimeHours: number;
  payableDays: number;
  // earnings (sheet 1)
  basicPay: number;
  da: number;
  hra: number;
  conveyance: number;
  medical: number;
  special: number;
  otherAllowances: number;
  attendanceBonus: number;
  festivalBonus: number;
  overtimePay: number;
  nightShift: number;
  arrears: number;
  gross: number;
  // deductions (sheet 2)
  employeePf: number;
  employeeEsi: number;
  profTax: number;
  tds: number;
  lopDeduction: number;
  loanEmi: number;
  insurance: number;
  totalDeductions: number;
  // employer contributions (sheet 3)
  employerEps: number;
  employerEpfDiff: number;
  employerEsi: number;
  gratuity: number;
  employerTotal: number;
  // final (sheet 4)
  netPay: number;
  bankTransfer: number;
  employerCost: number;
}

const FESTIVAL_TYPES = [
  'FESTIVAL',
  'PERFORMANCE',
  'PROMOTION',
  'REFERRAL',
  'EX_GRATIA',
  'OTHER',
];

@Injectable()
export class PayrollRegister4SheetService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // Public API — the payroll controller routes on this signature
  // ============================================================
  async generate4Sheet(
    month: number,
    year: number,
    companyId: string,
  ): Promise<Buffer> {
    const records = await this.prisma.payrollRecord.findMany({
      where: { companyId, month, year },
      orderBy: { employee: { employeeCode: 'asc' } },
      include: {
        employee: {
          include: {
            department: true,
            designation: true,
            branch: true,
            salaryStructure: true,
          },
        },
      },
    });

    const rows = (records as unknown as PayrollRecordData[]).map((rec) =>
      this.computeRow(rec),
    );

    const monthLabel =
      MONTHS_SHORT[month - 1] || String(month).padStart(2, '0').toUpperCase();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';

    this.writeEarningsSheet(workbook, rows, monthLabel, year);
    this.writeDeductionsSheet(workbook, rows, monthLabel, year);
    this.writeEmployerSheet(workbook, rows, monthLabel, year);
    this.writeFinalCalculationSheet(workbook, rows, monthLabel, year);
    this.writeDepartmentSummarySheet(workbook, rows, monthLabel, year);
    this.writeStatutoryConfigSheet(workbook);

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  // ============================================================
  // Row computation — cached values for every cross-sheet formula
  // ============================================================
  private computeRow(rec: PayrollRecordData): FourSheetRow {
    const emp = rec.employee;
    const st = emp?.salaryStructure;
    const num = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) ? v : 0;
    const r2 = (v: number): number => Math.round(v * 100) / 100;

    // ---- Attendance (sheet 1 A..N) ----
    const totalWorkingDays = num(rec.totalWorkingDays);
    const presentDays = num(rec.presentDays);
    const unpaidLeaves = num(rec.unpaidLeaves);
    const paidLeave = Math.max(0, totalWorkingDays - presentDays - unpaidLeaves);
    // =MIN(G,H+I+J)
    const payableDays = Math.min(
      totalWorkingDays,
      presentDays + paidLeave + 0,
    );
    const overtimeHours = num(rec.overtimeHours);

    // ---- Earnings (sheet 1 O..AI) ----
    const basicPay = num(rec.basicPay);
    const da = num(st?.dearnessAllowance);
    const hra = num(st?.hra);
    const conveyance = num(st?.conveyanceAllowance);
    const medical = num(st?.medicalAllowance);
    const special = num(st?.specialAllowance);
    const otherAllowances = num(st?.otherAllowances);
    const nightShift = num(rec.nightShiftAllowance);
    const arrears = num(rec.arrearsPay);

    // bonusBreakdown snapshot → Attendance Bonus (X) vs Annual/Fest. Bonus (AD)
    let attendanceBonus = 0;
    let festivalBonus = 0;
    if (Array.isArray(rec.bonusBreakdown)) {
      for (const entry of rec.bonusBreakdown as BonusBreakdownEntry[]) {
        const amount = num(entry?.amount);
        const type = String(entry?.type || '').toUpperCase();
        if (type === 'ATTENDANCE') attendanceBonus += amount;
        else if (FESTIVAL_TYPES.includes(type)) festivalBonus += amount;
      }
    }

    // Z = ROUND(((O+P)/divisor/hours)*multiplier*M, 0)
    const overtimePay = Math.round(
      ((basicPay + da) / CFG.monthlyDivisor / CFG.dailyHours) *
        CFG.otMultiplier *
        overtimeHours,
    );

    // AH = SUM(O:AG)
    const gross =
      basicPay +
      da +
      hra +
      conveyance +
      medical +
      special +
      otherAllowances +
      attendanceBonus +
      overtimePay +
      nightShift +
      festivalBonus +
      arrears;

    // ---- Deductions (sheet 2) ----
    const employeePf = Math.round(
      Math.min(basicPay + da, CFG.pfWageCeiling) * CFG.epfEmployeeRate,
    );
    const employeeEsi =
      gross <= CFG.esiWageCeiling
        ? Math.ceil(gross * CFG.esiEmployeeRate)
        : 0;
    const tds = num(rec.tdsDeduction);
    const insurance = num(rec.insuranceDeduction);
    const loanEmi = num(rec.loanDeductions);
    const deductions = num(rec.deductions);
    // G = leftover after the itemised statutory/loan/insurance heads (Prof. Tax)
    const profTax = r2(
      Math.max(
        0,
        deductions -
          num(rec.employeePf) -
          num(rec.employeeEsi) -
          tds -
          insurance -
          loanEmi,
      ),
    );
    // K = LOP portion: deductions minus profTax (G) and every other itemised head
    const lopDeduction = r2(
      Math.max(
        0,
        deductions -
          profTax -
          num(rec.employeePf) -
          num(rec.employeeEsi) -
          tds -
          insurance -
          loanEmi,
      ),
    );
    // R = SUM(D:Q)
    const totalDeductions =
      employeePf +
      employeeEsi +
      profTax +
      tds +
      lopDeduction +
      loanEmi +
      insurance;

    // ---- Employer contributions (sheet 3) ----
    const employerEps = Math.round(
      Math.min(basicPay + da, CFG.pfWageCeiling) * CFG.epsRate,
    );
    const employerEpfDiff = Math.round(
      Math.min(basicPay + da, CFG.pfWageCeiling) * CFG.pfEmployerTotalRate,
    ) - employerEps;
    const employerEsi =
      gross <= CFG.esiWageCeiling ? Math.ceil(gross * CFG.esiEmployerRate) : 0;
    const gratuity = Math.round((basicPay + da) * CFG.gratuityRate);
    // L = SUM(D:K)
    const employerTotal = employerEps + employerEpfDiff + employerEsi + gratuity;

    // ---- Final calculation (sheet 4) ----
    const netPay = gross - totalDeductions; // I = G-H
    const bankTransfer = netPay + 0; // K = I+J (reimbursements AI = 0)
    const employerCost = gross + employerTotal; // M = G+L

    return {
      code: emp?.employeeCode ?? '',
      name: emp ? `${emp.firstName} ${emp.lastName}`.trim() : '',
      dept: emp?.department?.name || 'Unassigned',
      designation: emp?.designation?.name || 'Unassigned',
      branch: emp?.branch?.name || 'Unassigned',
      status: rec.status || 'DRAFT',
      totalWorkingDays,
      presentDays,
      paidLeave,
      unpaidLeaves,
      overtimeHours,
      payableDays,
      basicPay,
      da,
      hra,
      conveyance,
      medical,
      special,
      otherAllowances,
      attendanceBonus,
      festivalBonus,
      overtimePay,
      nightShift,
      arrears,
      gross,
      employeePf,
      employeeEsi,
      profTax,
      tds,
      lopDeduction,
      loanEmi,
      insurance,
      totalDeductions,
      employerEps,
      employerEpfDiff,
      employerEsi,
      gratuity,
      employerTotal,
      netPay,
      bankTransfer,
      employerCost,
    };
  }

  // ============================================================
  // Sheet 1: EMPLOYEE ATTENDANCE & EARNINGS REGISTER (A..AI, 35 cols)
  // ============================================================
  private writeEarningsSheet(
    workbook: ExcelJS.Workbook,
    rows: FourSheetRow[],
    monthLabel: string,
    year: number,
  ): void {
    const sheet = workbook.addWorksheet('1_Earnings', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const widths: Record<number, number> = {
      1: 12, 2: 22, 3: 16, 4: 16, 5: 14, 6: 13, 14: 13, 34: 14, 35: 13,
    };
    for (let c = 7; c <= 13; c++) widths[c] = 9;
    for (let c = 15; c <= 33; c++) widths[c] = 12;

    const groups = [
      { from: 1, to: 14, label: 'EMPLOYEE & ATTENDANCE', color: C.slate },
      { from: 15, to: 21, label: 'FIXED EARNINGS', color: C.teal },
      { from: 22, to: 33, label: 'VARIABLE & ONE-TIME EARNINGS', color: C.tealVar },
      { from: 34, to: 35, label: 'EARNINGS TOTAL & REIMBURSEMENTS', color: C.navy },
    ];

    const headers = [
      'Emp ID', 'Employee Name', 'Department', 'Designation', 'Branch',
      'Employment Type', 'Working Days', 'Present Days', 'Paid Leave',
      'Holidays & WO', 'Payable Days', 'LOP Days', 'Approved OT Hrs',
      'Payroll Status', 'Basic Salary', 'DA', 'HRA', 'Conveyance Allow.',
      'Medical Allow.', 'Special Allow.', 'Other Fixed Allow.',
      'Perf. Incentive', 'Sales Commission', 'Attendance Bonus',
      'Productivity Inc.', 'Overtime Payment', 'Night Shift Allow.',
      'Holiday/WO Allow.', 'On-Call/Duty Allow.', 'Annual/Fest. Bonus',
      'Leave Encashment', 'Arrears', 'Ex-Gratia / Other', 'GROSS EARNINGS',
      'Approved Reimb.',
    ];

    const rowMaps: CellMap[] = rows.map((row, i) =>
      this.earningsRowMap(row, 5 + i),
    );

    this.renderRegisterSheet(sheet, {
      title: `SHEET 1: EMPLOYEE ATTENDANCE & EARNINGS REGISTER (${monthLabel} ${year})`,
      subtitle:
        'Master source for Employee Info, Attendance, Fixed/Variable Earnings — feeds Sheets 2, 3, and 4.',
      titleColor: C.teal,
      groups,
      headers,
      widths,
      moneyFrom: 15,
      moneyTo: 35,
      centerCols: [6, 7, 8, 9, 10, 11, 12, 13, 14],
      rowMaps,
      // TOTAL: G..AI per column except N (status)
      totalCols: [7, 8, 9, 10, 11, 12, 13, ...this.range(15, 35)],
    });
  }

  // Sheet 1 cell map for data row r
  private earningsRowMap(row: FourSheetRow, r: number): CellMap {
    return {
      1: row.code,
      2: row.name,
      3: row.dept,
      4: row.designation,
      5: row.branch,
      6: 'Permanent',
      7: row.totalWorkingDays,
      8: row.presentDays,
      9: row.paidLeave, // = MAX(0, G-H-L) — written as a value
      10: 0,
      11: { formula: `MIN(G${r},H${r}+I${r}+J${r})`, result: row.payableDays },
      12: row.unpaidLeaves,
      13: row.overtimeHours,
      14: row.status,
      // fixed earnings O..U
      15: row.basicPay,
      16: row.da,
      17: row.hra,
      18: row.conveyance,
      19: row.medical,
      20: row.special,
      21: row.otherAllowances,
      // variable & one-time earnings V..AG
      22: 0, // Perf. Incentive
      23: 0, // Sales Commission
      24: row.attendanceBonus,
      25: 0, // Productivity Inc.
      26: {
        formula: `ROUND(((O${r}+P${r})/Statutory_Config!$B$13/Statutory_Config!$B$14)*Statutory_Config!$B$15*M${r},0)`,
        result: row.overtimePay,
      },
      27: row.nightShift,
      28: 0, // Holiday/WO Allow.
      29: 0, // On-Call/Duty Allow.
      30: row.festivalBonus,
      31: 0, // Leave Encashment
      32: row.arrears,
      33: 0, // Ex-Gratia / Other
      34: { formula: `SUM(O${r}:AG${r})`, result: row.gross },
      35: 0, // Approved Reimb.
    };
  }

  // ============================================================
  // Sheet 2: STATUTORY & OTHER DEDUCTIONS (A..R, 18 cols)
  // ============================================================
  private writeDeductionsSheet(
    workbook: ExcelJS.Workbook,
    rows: FourSheetRow[],
    monthLabel: string,
    year: number,
  ): void {
    const sheet = workbook.addWorksheet('2_Deductions', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const widths: Record<number, number> = {
      1: 12, 2: 22, 3: 16, 18: 15,
    };
    for (let c = 4; c <= 17; c++) widths[c] = 12;

    const groups = [
      { from: 1, to: 3, label: 'EMPLOYEE', color: C.slate },
      { from: 4, to: 10, label: 'STATUTORY DEDUCTIONS', color: C.plum },
      { from: 11, to: 17, label: 'ATTENDANCE, LOANS & ORGANISATIONAL', color: C.plumLight },
      { from: 18, to: 18, label: 'DEDUCTIONS TOTAL', color: C.navy },
    ];

    const headers = [
      'Emp ID', 'Employee Name', 'Department', 'Employee PF', 'VPF',
      'Employee ESI', 'Professional Tax', 'TDS / Income Tax', 'LWF',
      'Employee NPS', 'LOP Deduction', 'Unauth./Late Ded.', 'Loan EMI',
      'Salary/Fest. Adv.', 'Health/Grp Ins.', 'Canteen/Transport',
      'Notice/Asset/Other', 'TOTAL DEDUCTIONS',
    ];

    const rowMaps: CellMap[] = rows.map((row, i) =>
      this.deductionsRowMap(row, 5 + i),
    );

    this.renderRegisterSheet(sheet, {
      title: `SHEET 2: STATUTORY & OTHER DEDUCTIONS (${monthLabel} ${year})`,
      subtitle:
        'Employee-share deductions computed against Statutory_Config and cross-referenced from Sheet 1.',
      titleColor: C.plum,
      groups,
      headers,
      widths,
      moneyFrom: 4,
      moneyTo: 18,
      centerCols: [],
      rowMaps,
      totalCols: this.range(4, 18),
    });
  }

  // Sheet 2 cell map for data row r
  private deductionsRowMap(row: FourSheetRow, r: number): CellMap {
    return {
      1: { formula: `'1_Earnings'!A${r}`, result: row.code },
      2: { formula: `'1_Earnings'!B${r}`, result: row.name },
      3: { formula: `'1_Earnings'!C${r}`, result: row.dept },
      4: {
        formula: `ROUND(MIN('1_Earnings'!O${r}+'1_Earnings'!P${r},Statutory_Config!$B$8)*Statutory_Config!$B$5,0)`,
        result: row.employeePf,
      },
      5: 0, // VPF
      6: {
        formula: `IF('1_Earnings'!AH${r}<=Statutory_Config!$B$11,ROUNDUP('1_Earnings'!AH${r}*Statutory_Config!$B$9,0),0)`,
        result: row.employeeEsi,
      },
      7: row.profTax, // leftover of record.deductions — written as a value
      8: row.tds,
      9: 0, // LWF
      10: 0, // Employee NPS
      11: row.lopDeduction, // LOP portion of record.deductions — written as a value
      12: 0, // Unauth./Late Ded.
      13: row.loanEmi,
      14: 0, // Salary/Fest. Adv.
      15: row.insurance,
      16: 0, // Canteen/Transport
      17: 0, // Notice/Asset/Other
      18: { formula: `SUM(D${r}:Q${r})`, result: row.totalDeductions },
    };
  }

  // ============================================================
  // Sheet 3: EMPLOYER CONTRIBUTIONS & CTC PROVISIONS (A..L, 12 cols)
  // ============================================================
  private writeEmployerSheet(
    workbook: ExcelJS.Workbook,
    rows: FourSheetRow[],
    monthLabel: string,
    year: number,
  ): void {
    const sheet = workbook.addWorksheet('3_Employer_Contributions', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const widths: Record<number, number> = {
      1: 12, 2: 22, 3: 16, 12: 15,
    };
    for (let c = 4; c <= 11; c++) widths[c] = 13;

    const groups = [
      { from: 1, to: 3, label: 'EMPLOYEE', color: C.slate },
      { from: 4, to: 8, label: 'STATUTORY CONTRIBUTIONS & PROVISIONS', color: C.amber },
      { from: 9, to: 11, label: 'EMPLOYER-FUNDED BENEFITS', color: C.amberLight },
      { from: 12, to: 12, label: 'TOTAL', color: C.navy },
    ];

    const headers = [
      'Emp ID', 'Employee Name', 'Department', 'Employer EPS',
      'Employer EPF Diff.', 'Employer ESI', 'Employer NPS',
      'Gratuity Provision', 'Grp Medical Ins.', 'Grp Accident Ins.',
      'Other Empr. Ben.', 'TOTAL EMPR. CONTR.',
    ];

    const rowMaps: CellMap[] = rows.map((row, i) =>
      this.employerRowMap(row, 5 + i),
    );

    this.renderRegisterSheet(sheet, {
      title: `SHEET 3: EMPLOYER CONTRIBUTIONS & CTC PROVISIONS (${monthLabel} ${year})`,
      subtitle:
        'Employer statutory contributions (EPF / EPS / ESI), gratuity provision & employer-funded benefits — cost provisions, not employee deductions.',
      titleColor: C.amber,
      groups,
      headers,
      widths,
      moneyFrom: 4,
      moneyTo: 12,
      centerCols: [],
      rowMaps,
      totalCols: this.range(4, 12),
    });
  }

  // Sheet 3 cell map for data row r
  private employerRowMap(row: FourSheetRow, r: number): CellMap {
    return {
      1: { formula: `'1_Earnings'!A${r}`, result: row.code },
      2: { formula: `'1_Earnings'!B${r}`, result: row.name },
      3: { formula: `'1_Earnings'!C${r}`, result: row.dept },
      4: {
        formula: `ROUND(MIN('1_Earnings'!O${r}+'1_Earnings'!P${r},Statutory_Config!$B$8)*Statutory_Config!$B$7,0)`,
        result: row.employerEps,
      },
      5: {
        formula: `ROUND(MIN('1_Earnings'!O${r}+'1_Earnings'!P${r},Statutory_Config!$B$8)*Statutory_Config!$B$6,0)-D${r}`,
        result: row.employerEpfDiff,
      },
      6: {
        formula: `IF('1_Earnings'!AH${r}<=Statutory_Config!$B$11,ROUNDUP('1_Earnings'!AH${r}*Statutory_Config!$B$10,0),0)`,
        result: row.employerEsi,
      },
      7: 0, // Employer NPS
      8: {
        formula: `ROUND(('1_Earnings'!O${r}+'1_Earnings'!P${r})*Statutory_Config!$B$12,0)`,
        result: row.gratuity,
      },
      9: 0, // Grp Medical Ins.
      10: 0, // Grp Accident Ins.
      11: 0, // Other Empr. Ben.
      12: { formula: `SUM(D${r}:K${r})`, result: row.employerTotal },
    };
  }

  // ============================================================
  // Sheet 4: FINAL CALCULATION — NET PAY & TOTAL EMPLOYER COST (A..M, 13 cols)
  // ============================================================
  private writeFinalCalculationSheet(
    workbook: ExcelJS.Workbook,
    rows: FourSheetRow[],
    monthLabel: string,
    year: number,
  ): void {
    const sheet = workbook.addWorksheet('4_Final_Calculation', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const widths: Record<number, number> = {
      1: 12, 2: 22, 3: 16, 4: 13, 5: 11, 6: 10, 9: 14, 11: 15, 13: 16,
    };
    for (let c = 7; c <= 8; c++) widths[c] = 14;
    widths[10] = 14;
    widths[12] = 14;

    const groups = [
      { from: 1, to: 6, label: 'EMPLOYEE & ATTENDANCE', color: C.slate },
      { from: 7, to: 11, label: 'SALARY & DISBURSEMENT', color: C.green },
      { from: 12, to: 13, label: 'EMPLOYER COST (CTC)', color: C.navy },
    ];

    const headers = [
      'Emp ID', 'Employee Name', 'Department', 'Payroll Status',
      'Payable Days', 'LOP Days', 'Gross Earnings (A)', 'Total Deductions (B)',
      'NET PAY (N = A - B)', 'Reimbursements (R)', 'BANK TRANSFER (N+R)',
      'Employer Contr. (C)', 'TOTAL EMPLOYER COST (A+C)',
    ];

    const rowMaps: CellMap[] = rows.map((row, i) =>
      this.finalRowMap(row, 5 + i),
    );

    this.renderRegisterSheet(sheet, {
      title: `SHEET 4: FINAL CALCULATION — NET PAY & TOTAL EMPLOYER COST (${monthLabel} ${year})`,
      subtitle:
        'Net pay & bank transfer computed from Sheets 1-3 — plus the total employer cost (CTC) per employee.',
      titleColor: C.green,
      groups,
      headers,
      widths,
      moneyFrom: 7,
      moneyTo: 13,
      centerCols: [4, 5, 6],
      rowMaps,
      totalCols: this.range(7, 13),
    });
  }

  // Sheet 4 cell map for data row r
  private finalRowMap(row: FourSheetRow, r: number): CellMap {
    return {
      1: { formula: `'1_Earnings'!A${r}`, result: row.code },
      2: { formula: `'1_Earnings'!B${r}`, result: row.name },
      3: { formula: `'1_Earnings'!C${r}`, result: row.dept },
      4: { formula: `'1_Earnings'!N${r}`, result: row.status },
      5: { formula: `'1_Earnings'!K${r}`, result: row.payableDays },
      6: { formula: `'1_Earnings'!L${r}`, result: row.unpaidLeaves },
      7: { formula: `'1_Earnings'!AH${r}`, result: row.gross },
      8: { formula: `'2_Deductions'!R${r}`, result: row.totalDeductions },
      9: { formula: `G${r}-H${r}`, result: row.netPay },
      10: { formula: `'1_Earnings'!AI${r}`, result: 0 },
      11: { formula: `I${r}+J${r}`, result: row.bankTransfer },
      12: { formula: `'3_Employer_Contributions'!L${r}`, result: row.employerTotal },
      13: { formula: `G${r}+L${r}`, result: row.employerCost },
    };
  }

  // ============================================================
  // Shared register layout for Sheets 1-4 (title/subtitle/groups/headers/
  // data/TOTAL, frozen at A5, thin borders, '#,##0' money formats)
  // ============================================================
  private renderRegisterSheet(
    sheet: ExcelJS.Worksheet,
    opts: {
      title: string;
      subtitle: string;
      titleColor: string;
      groups: { from: number; to: number; label: string; color: string }[];
      headers: string[];
      widths: Record<number, number>;
      moneyFrom: number;
      moneyTo: number;
      centerCols: number[];
      rowMaps: CellMap[];
      totalCols: number[];
    },
  ): void {
    const lastCol = opts.headers.length;
    for (const [col, w] of Object.entries(opts.widths)) {
      sheet.getColumn(Number(col)).width = w;
    }

    // Row 1: sheet title — 14pt bold white on the sheet's group color
    sheet.mergeCells(1, 1, 1, lastCol);
    const title = sheet.getCell(1, 1);
    title.value = opts.title;
    title.font = { bold: true, size: 14, color: { argb: C.white } };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.titleColor } };
    sheet.getRow(1).height = 26;

    // Row 2: subtitle — 10pt white italic on navy blue
    sheet.mergeCells(2, 1, 2, lastCol);
    const subtitle = sheet.getCell(2, 1);
    subtitle.value = opts.subtitle;
    subtitle.font = { italic: true, size: 10, color: { argb: C.white } };
    subtitle.alignment = { horizontal: 'center', vertical: 'middle' };
    subtitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.blue } };
    sheet.getRow(2).height = 16;

    // Row 3: merged group headers — 11pt bold white on group colors
    for (const g of opts.groups) {
      sheet.mergeCells(3, g.from, 3, g.to);
      const cell = sheet.getCell(3, g.from);
      cell.value = g.label;
      cell.font = { bold: true, size: 11, color: { argb: C.white } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: g.color } };
    }
    sheet.getRow(3).height = 20;

    // Row 4: column headers — 10pt bold white on slate, wrapped
    for (let c = 1; c <= lastCol; c++) {
      const cell = sheet.getCell(4, c);
      cell.value = opts.headers[c - 1] ?? '';
      cell.font = { bold: true, size: 10, color: { argb: C.white } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.slate } };
      cell.border = this.thinBorder();
    }
    sheet.getRow(4).height = 32;

    const firstDataRow = 5;

    // No payroll records: single note row, no TOTAL row
    if (opts.rowMaps.length === 0) {
      sheet.mergeCells(firstDataRow, 1, firstDataRow, Math.min(8, lastCol));
      const note = sheet.getCell(firstDataRow, 1);
      note.value = 'No payroll records for this period.';
      note.font = { italic: true, size: 10 };
      note.alignment = { horizontal: 'left', vertical: 'middle' };
      for (let c = 1; c <= lastCol; c++) {
        sheet.getCell(firstDataRow, c).border = this.thinBorder();
      }
      sheet.views = [{ state: 'frozen', ySplit: 4 }];
      return;
    }

    // Data rows from row 5
    let r = firstDataRow;
    for (const map of opts.rowMaps) {
      for (let c = 1; c <= lastCol; c++) {
        const v = map[c];
        const cell = sheet.getCell(r, c);
        if (v !== undefined) {
          cell.value = v as ExcelJS.CellValue;
        }
        cell.border = this.thinBorder();
        cell.font = { size: 10 };
        const isText =
          typeof v === 'string' ||
          (this.isFormulaCell(v) && typeof v.result === 'string');
        if (opts.centerCols.includes(c)) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else if (isText) {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
        if (c >= opts.moneyFrom && c <= opts.moneyTo) {
          cell.numFmt = '#,##0';
        }
      }
      r++;
    }
    const lastDataRow = r - 1;

    // TOTAL row: label in A, employee count in B, SUM formulas elsewhere
    const totalRow = r;
    const sums: Record<number, number> = {};
    for (const c of opts.totalCols) sums[c] = 0;
    for (const map of opts.rowMaps) {
      for (const c of opts.totalCols) {
        const v = map[c];
        if (typeof v === 'number') {
          sums[c] += v;
        } else if (this.isFormulaCell(v) && typeof v.result === 'number') {
          sums[c] += v.result;
        }
      }
    }

    sheet.getCell(totalRow, 1).value = 'TOTAL';
    sheet.getCell(totalRow, 2).value = {
      formula: `COUNTA(A${firstDataRow}:A${lastDataRow})&" Employees"`,
      result: `${opts.rowMaps.length} Employees`,
    };
    for (const c of opts.totalCols) {
      const letter = this.colLetter(c);
      sheet.getCell(totalRow, c).value = {
        formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`,
        result: Math.round(sums[c] * 100) / 100,
      };
    }
    for (let c = 1; c <= lastCol; c++) {
      const cell = sheet.getCell(totalRow, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 10 };
      if (c >= opts.moneyFrom && c <= opts.moneyTo) {
        cell.numFmt = '#,##0';
      } else if (opts.centerCols.includes(c)) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    }
    sheet.getCell(totalRow, 1).alignment = { horizontal: 'left', vertical: 'middle' };

    // Freeze rows 1-4 (pane starts at A5)
    sheet.views = [{ state: 'frozen', ySplit: 4 }];
  }

  // ============================================================
  // Dep_wise_Summary — COUNTIF/SUMIF roll-up per department (A..G)
  // ============================================================
  private writeDepartmentSummarySheet(
    workbook: ExcelJS.Workbook,
    rows: FourSheetRow[],
    monthLabel: string,
    year: number,
  ): void {
    const sheet = workbook.addWorksheet('Dep_wise_Summary', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const widths: Record<number, number> = { 1: 24, 2: 12 };
    for (let c = 3; c <= 7; c++) widths[c] = 16;
    for (const [col, w] of Object.entries(widths)) {
      sheet.getColumn(Number(col)).width = w;
    }

    // Row 1: title
    sheet.mergeCells(1, 1, 1, 7);
    const title = sheet.getCell(1, 1);
    title.value = `DEPARTMENT-WISE PAYROLL COST SUMMARY (${monthLabel} ${year})`;
    title.font = { bold: true, size: 14, color: { argb: C.white } };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.blue } };
    sheet.getRow(1).height = 26;

    // Row 3: header row (FF333F4F, white)
    const headers = [
      'Department', 'Headcount', 'Gross Earnings', 'Total Deductions',
      'Net Pay', 'Employer Contr.', 'Total Employer Cost',
    ];
    for (let c = 1; c <= 7; c++) {
      const cell = sheet.getCell(3, c);
      cell.value = headers[c - 1];
      cell.font = { bold: true, size: 10, color: { argb: C.white } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.slate } };
      cell.border = this.thinBorder();
    }
    sheet.getRow(3).height = 24;

    if (rows.length === 0) {
      sheet.mergeCells(4, 1, 4, 7);
      const note = sheet.getCell(4, 1);
      note.value = 'No payroll records for this period.';
      note.font = { italic: true, size: 10 };
      note.alignment = { horizontal: 'left', vertical: 'middle' };
      for (let c = 1; c <= 7; c++) {
        sheet.getCell(4, c).border = this.thinBorder();
      }
      return;
    }

    // Distinct departments, alphabetical — with cached COUNTIF/SUMIF results
    const byDept = new Map<string, FourSheetRow[]>();
    for (const row of rows) {
      const list = byDept.get(row.dept) || [];
      list.push(row);
      byDept.set(row.dept, list);
    }
    const deptNames = [...byDept.keys()].sort((a, b) => a.localeCompare(b));

    // Last data row on 4_Final_Calculation (data starts at row 5 there)
    const n = 4 + rows.length;
    const sumIf = (r: number, sumCol: string): string =>
      `SUMIF('4_Final_Calculation'!$C$5:$C$${n},$A${r},'4_Final_Calculation'!$${sumCol}$5:$${sumCol}$${n})`;

    let r = 4;
    for (const dept of deptNames) {
      const list = byDept.get(dept) || [];
      const sumOf = (pick: (row: FourSheetRow) => number): number =>
        Math.round(list.reduce((acc, row) => acc + pick(row), 0) * 100) / 100;
      sheet.getCell(r, 1).value = dept;
      sheet.getCell(r, 2).value = {
        formula: `COUNTIF('4_Final_Calculation'!$C$5:$C$${n},$A${r})`,
        result: list.length,
      };
      sheet.getCell(r, 3).value = { formula: sumIf(r, 'G'), result: sumOf((x) => x.gross) };
      sheet.getCell(r, 4).value = { formula: sumIf(r, 'H'), result: sumOf((x) => x.totalDeductions) };
      sheet.getCell(r, 5).value = { formula: sumIf(r, 'I'), result: sumOf((x) => x.netPay) };
      sheet.getCell(r, 6).value = { formula: sumIf(r, 'L'), result: sumOf((x) => x.employerTotal) };
      sheet.getCell(r, 7).value = { formula: sumIf(r, 'M'), result: sumOf((x) => x.employerCost) };
      for (let c = 1; c <= 7; c++) {
        const cell = sheet.getCell(r, c);
        cell.border = this.thinBorder();
        cell.font = { size: 10 };
        cell.alignment =
          c === 1
            ? { horizontal: 'left', vertical: 'middle' }
            : { horizontal: 'right', vertical: 'middle' };
        if (c === 2) cell.numFmt = '0';
        if (c >= 3 && c <= 7) cell.numFmt = '#,##0';
      }
      r++;
    }

    // GRAND TOTAL row
    const sumAll = (pick: (row: FourSheetRow) => number): number =>
      Math.round(rows.reduce((acc, row) => acc + pick(row), 0) * 100) / 100;
    sheet.getCell(r, 1).value = 'GRAND TOTAL';
    const totalCols: [number, number][] = [
      [2, rows.length],
      [3, sumAll((x) => x.gross)],
      [4, sumAll((x) => x.totalDeductions)],
      [5, sumAll((x) => x.netPay)],
      [6, sumAll((x) => x.employerTotal)],
      [7, sumAll((x) => x.employerCost)],
    ];
    for (const [c, cached] of totalCols) {
      const letter = this.colLetter(c);
      sheet.getCell(r, c).value = {
        formula: `SUM(${letter}4:${letter}${r - 1})`,
        result: cached,
      };
    }
    for (let c = 1; c <= 7; c++) {
      const cell = sheet.getCell(r, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 10 };
      cell.alignment =
        c === 1
          ? { horizontal: 'left', vertical: 'middle' }
          : { horizontal: 'right', vertical: 'middle' };
      if (c === 2) cell.numFmt = '0';
      if (c >= 3 && c <= 7) cell.numFmt = '#,##0';
    }
  }

  // ============================================================
  // Statutory_Config — rates/ceilings master (A..D, rows 5..15 are
  // referenced by the Sheets 1-3 formulas — do not reorder)
  // ============================================================
  private writeStatutoryConfigSheet(workbook: ExcelJS.Workbook): void {
    const sheet = workbook.addWorksheet('Statutory_Config', {
      pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const widths: Record<number, number> = { 1: 34, 2: 16, 3: 16, 4: 60 };
    for (const [col, w] of Object.entries(widths)) {
      sheet.getColumn(Number(col)).width = w;
    }

    // Row 1: title
    sheet.mergeCells(1, 1, 1, 4);
    const title = sheet.getCell(1, 1);
    title.value = 'INDIAN STATUTORY & PAYROLL CONFIGURATION MASTER';
    title.font = { bold: true, size: 14, color: { argb: C.white } };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.navy } };
    sheet.getRow(1).height = 26;

    // Row 2: note
    sheet.mergeCells(2, 1, 2, 4);
    const note = sheet.getCell(2, 1);
    note.value =
      'Update rates/ceilings here — Sheets 1, 2, 3, and 4 recalculate automatically.';
    note.font = { italic: true, size: 10, color: { argb: C.white } };
    note.alignment = { horizontal: 'center', vertical: 'middle' };
    note.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.blue } };
    sheet.getRow(2).height = 16;

    // Row 4: headers
    const headers = ['Parameter', 'Configured Value', 'Unit / Type', 'Statutory Rule / Notes'];
    for (let c = 1; c <= 4; c++) {
      const cell = sheet.getCell(4, c);
      cell.value = headers[c - 1];
      cell.font = { bold: true, size: 10, color: { argb: C.white } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.slate } };
      cell.border = this.thinBorder();
    }
    sheet.getRow(4).height = 24;

    // Rows 5..15: the config master (B5..B15 feed the Sheets 1-3 formulas)
    let r = 5;
    for (const row of CONFIG_ROWS) {
      sheet.getCell(r, 1).value = row.label;
      sheet.getCell(r, 2).value = row.value;
      sheet.getCell(r, 3).value = row.unit;
      sheet.getCell(r, 4).value = row.note;
      for (let c = 1; c <= 4; c++) {
        const cell = sheet.getCell(r, c);
        cell.border = this.thinBorder();
        cell.font = { size: 10 };
        cell.alignment = {
          horizontal: c === 1 || c === 4 ? 'left' : 'center',
          vertical: 'middle',
          wrapText: c === 4,
        };
      }
      r++;
    }
  }

  // ============================================================
  // Small helpers
  // ============================================================
  private isFormulaCell(v: unknown): v is FormulaCell {
    return (
      !!v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      typeof (v as FormulaCell).formula === 'string'
    );
  }

  // 1-based column index → letter (1=A, 26=Z, 27=AA, ...)
  private colLetter(n: number): string {
    let s = '';
    let x = n;
    while (x > 0) {
      const m = (x - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      x = Math.floor((x - 1) / 26);
    }
    return s;
  }

  // [from..to] inclusive
  private range(from: number, to: number): number[] {
    const out: number[] = [];
    for (let c = from; c <= to; c++) out.push(c);
    return out;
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
