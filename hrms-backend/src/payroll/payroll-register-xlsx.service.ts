// v3.11.0: statutory Register of Wages (Excel) — mirrors the ZNS LABS business template
// ("Orginal ZNS LABS PAYROLL - PF (1).xlsx", Tamil Nadu Contract Labour Rules Rule 78(1)(a)).
//
// The template's column order, widths, merged header wording (including its own typos
// "Actutal" / "Employes PF" / "con tractor") and number formats are reproduced 1:1.
// Computation follows the customer's own register formulas exactly (verified against
// the sheet's real rows) via the ONE shared statutory wage engine
// (statutory-wage.engine.ts):
//   - EPF Wages (AC) = min(basic + DA EARNED, ₹15,000) — the customer's ground truth
//     (KIRUBAKARAN 27,000+10,800 → 15,000; MAKIMA 10,000+4,000 → 14,000;
//     ALEENA LOP 2/31 → 9,355+3,742 = 13,097). Stored per-record columns
//     (pfWages/employeePf/employerPf/employeeEsi/employerEsi) are authoritative for
//     new payroll runs; historical months are recomputed with the same engine.
//   - Employee PF (AD) = Employer PF (AE) = round(EPF wages × 12%) —
//     15,000→1,800 / 14,000→1,680 / 13,097→1,572 / 11,106→1,333.
//   - ESI (AF/AG) applies when gross EARNED ≤ ₹21,000:
//     EE = ceil(earned gross × 0.75%), ER = ceil(earned gross × 3.25%) —
//     20,000→150/650; 18,710→141/609; 15,866→119/516.
//   - Prof. Tax (AH) — Tamil Nadu: ₹208 flat for earned gross > ₹12,500 (₹115
//     for ₹7,501–₹12,500), per the customer sheet.
//
// Column map (template -> PayrollRecord / SalaryStructure):
//   I  = calendar days in the wage month
//   J  = totalWorkingDays (template J = days in the wage period, e.g. 31)
//   K  = payableDays = J - LOP (template K = J - M; equals presentDays for normal months)
//   L  = 0 (overtime rate — overtime earned is not supported by the structure snapshot)
//   M  = unpaidLeaves (LOP days)
//   N..S = actual wages from SalaryStructure (N basic, O DA, P HRA, Q other cash,
//          R/S = 0), T = N..S sum
//   U..Z = ROUND(component / J * K)  (template U5=ROUND(N5/J5*K5))
//   AA = ROUND(T / J * M) — LOP days wages, DISPLAY ONLY: the template's AB formula is
//          AB5=ROUND(U5+V5+W5+X5+Y5+Z5,0) and deliberately excludes AA
//   AB = Bonus (v3.21.0: PayrollRecord.bonusAmount — periodic BonusAward payouts)
//   AC = ROUND(U+V+W+X+Y+Z+AB) — Gross Wages earned (includes the Bonus column;
//          every template column from the old AC (EPF Wages) onward shifts one
//          letter right: AD..AM = EPF wages, EE PF, ER PF, EE ESI, ER ESI, PT,
//          LWP, other deductions, total deductions, net wages)
//   AD = MIN(basic + DA earned, 15000)   (template: the ₹15,000 EPF wage ceiling)
//   AE = AF = ROUND(AD*12%)              Employee/Employer PF (template does exactly this)
//   AG = earned gross>21000 ? 0 : CEILING(AC*0.75%)   Employee ESI
//   AH = earned gross>21000 ? 0 : CEILING(AC*3.25%)   Employer ESI
//   AI = Professional Tax (payroll run snapshot, SalaryStructure fallback)
//   AJ = 0 (template puts 0 in LWP; the LOP effect is already shown in AA / prorated U..Z)
//   AK = other deductions derived from the PayrollRecord snapshot (see below)
//   AL = AE+AG+AI+AJ+AK  (template AL5=AD5+AF5+AH5+AI5+AJ5 — Employer PF excluded)
//   AM = AC - AL
//
// AK derivation: PayrollRecord.deductions = employee PF + employee ESI + TDS +
// insurance premiums + professionalTax + customDeductions + loanEMI + lopDeduction.
// So AK = deductions − AE (PF EE) − AG (ESI EE, when deducted) − AI (PT) − TDS −
// insurance − the LOP deduction (already reflected in the prorated earned wages,
// keeping it would double-count), floored at 0.

import * as ExcelJS from 'exceljs';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt } from '../common/utils/encryption.util';
import {
  computeEpfoShares,
  computeEsicShares,
} from './statutory-compliance/common/statutory-wage.engine';

// ---- Statutory constants (from the ONE shared statutory wage engine) ----

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const LAST_COL = 41; // AO — register spans A..AO (v3.21.0 Bonus column inserted at AB)

// Exact template column widths (A..AN, plus the template's trailing AO..AW stubs).
// B/C/D (UAN / ESI number / employee code) and Z are left at default width by the
// template; they are given usable widths here because real exports populate them.
// v3.21.0: columns from the old AB (Gross Wages earned) onward shifted one right
// when the Bonus column was inserted at AB; the trailing stubs shifted with them.
const COLUMN_WIDTHS: Record<number, number> = {
  1: 5.28515625, // A
  2: 16, // B (UAN — template default, widened for 12-digit UANs)
  3: 16, // C (ESI number — template default, widened)
  4: 14, // D (employee code — template default, widened)
  5: 34.28515625, // E
  6: 7.28515625, // F
  7: 6.85546875, // G
  8: 7.5703125, // H
  9: 5.42578125, // I
  10: 6.85546875, // J
  11: 8.42578125, // K
  12: 6.85546875, // L
  13: 7.28515625, // M
  14: 8.7109375, // N
  15: 10.5703125, // O
  16: 7.85546875, // P
  17: 9.5703125, // Q
  18: 5.5703125, // R
  19: 8.140625, // S
  20: 10.28515625, // T
  21: 8.7109375, // U
  22: 9.85546875, // V
  23: 8.0, // W
  24: 8.140625, // X
  25: 6.140625, // Y
  26: 8.140625, // Z (template default, mirrors S)
  27: 8.7109375, // AA
  28: 8.140625, // AB (Bonus — v3.21.0)
  29: 10.28515625, // AC (Gross Wages earned)
  30: 8.140625, // AD (EPF wages)
  31: 8.42578125, // AE (Employee PF)
  32: 6.42578125, // AF (Employer PF)
  33: 6.7109375, // AG (Employee ESI)
  34: 6.5703125, // AH (Employer ESI)
  35: 6.7109375, // AI (Prof. Tax)
  36: 5.28515625, // AJ (LWP)
  37: 8.28515625, // AK (Other deductions)
  38: 8.0, // AL (Total deductions)
  39: 8.85546875, // AM (Net wages)
  40: 6.85546875, // AN (signature)
  41: 3.5703125, // AO (initials)
  42: 8.7109375, // AP (template trailing stubs below)
  43: 6.85546875, // AQ
  48: 29.0, // AU
  49: 7.85546875, // AV
  50: 6.85546875, // AW
};

// Two-row merged header — wording copied verbatim from the template (typos included).
const MERGED_LABELS: Record<number, string> = {
  1: 'Sl. No.',
  2: 'UAN',
  3: 'ESI Number',
  4: "EMPLOYEES ID NO'S",
  5: 'Name of the Workman',
  6: 'Sex',
  7: 'Designation (Nature of Work)',
  8: 'Location',
  9: 'Wage Period - Week/FN/Month',
  10: 'Total Number of days worked during the Week/FN/Month',
  11: 'Units of work done / Number of days worked',
  12: 'Overtime rate',
  13: 'LOP Days',
};

const ACTUAL_LABELS: Record<number, string> = {
  14: 'Basic wages',
  15: 'DA',
  16: 'HRA',
  17: 'Other cash payments (Nature of payment to be indicated)',
  18: 'Overtime earned',
  19: 'Leave wages including cash in lieu of kinds',
  20: 'Gross Wages',
};

const EARNED_LABELS: Record<number, string> = {
  21: 'Basic wages',
  22: 'DA',
  23: 'HRA',
  24: 'Medical reimbursement',
  25: 'Overtime earned',
  26: 'Leave wages including cash in lieu of kinds',
  27: 'LOP Days Wages',
  28: 'Bonus', // v3.21.0 — PayrollRecord.bonusAmount, included in Gross Wages
  29: 'Gross Wages',
};

const DEDUCTION_LABELS: Record<number, string> = {
  31: 'Employes PF',
  32: 'Employer PF',
  33: 'Employes ESI',
  34: 'Employer ESI',
  35: 'Prof.Tax',
  36: 'LWP',
  37: 'Other deductions/Bonus/12',
  38: 'Total Deductions',
};

// Money columns N..AM get the template's plain integer rupee format.
const MONEY_FIRST_COL = 14;
const MONEY_LAST_COL = 39;

interface RegisterRow {
  uan: string | null;
  esicIp: string | null;
  employeeCode: string | null;
  name: string;
  sex: string;
  designation: string;
  location: string;
  daysInMonth: number;
  periodDays: number;
  payableDays: number;
  overtimeRate: number;
  lopDays: number;
  // Amount of wages Actual (N..T)
  basic: number;
  da: number;
  hra: number;
  otherCash: number;
  overtimeEarned: number;
  leaveWages: number;
  grossActual: number;
  // Amount of wages Earned (U..AC)
  earnedBasic: number;
  earnedDa: number;
  earnedHra: number;
  earnedMedical: number;
  earnedOvertime: number;
  earnedLeave: number;
  bonus: number;
  lopWages: number;
  grossEarned: number;
  // EPF wages + Deductions (AD..AM). PF/ESI cells are null for the NON-PF block
  // (the template leaves them blank for uncovered workmen).
  pfWages: number | null;
  pfEe: number | null;
  pfEr: number | null;
  esiEe: number | null;
  esiEr: number | null;
  profTax: number;
  lwp: number;
  otherDeductions: number;
  totalDeductions: number;
  netWages: number;
}

interface RegisterRecordData {
  basicPay: number;
  allowances: number;
  totalWorkingDays: number;
  presentDays: number;
  unpaidLeaves: number;
  deductions: number;
  tdsDeduction: number | null;
  insuranceDeduction: number | null;
  // v3.21.0 Periodic bonus (festival/performance/...) pulled from approved
  // BonusAward rows for this month — own column AB in the earned block
  bonusAmount: number;
  // Statutory snapshot columns (new payroll runs); 0 for historical months
  pfWages: number | null;
  employeePf: number | null;
  employerPf: number | null;
  employeeEsi: number | null;
  employerEsi: number | null;
  breakdown: unknown;
  employee: {
    employeeCode: string | null;
    firstName: string;
    lastName: string;
    gender: string | null;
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
      retainerFee: number;
      professionalTax: number;
    } | null;
    statutoryProfiles?: { epfoUan: string | null; esicIpNumber: string | null }[];
  } | null;
}

@Injectable()
export class PayrollRegisterXlsxService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // REGISTER OF WAGES workbook (one sheet: PF register + NON-PF block)
  // ============================================================
  async generateSalaryRegisterWorkbook(
    companyId: string,
    month: number,
    year: number,
  ): Promise<Buffer> {
    const [company, records] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { name: true },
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
              gender: true,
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
                  retainerFee: true,
                  professionalTax: true,
                },
              },
              statutoryProfiles: {
                select: { epfoUan: true, esicIpNumber: true },
              },
            },
          },
        },
      }),
    ]);

    if (!records || records.length === 0) {
      throw new NotFoundException(
        `No payroll records found for ${month}/${year}. Please process payroll first.`,
      );
    }

    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthLabel = (MONTH_NAMES[month - 1] || String(month)).toUpperCase();

    // PF-covered employees carry a UAN (encrypted Employee.uanNumber, falling back
    // to the statutory profile); everyone else lands in the NON-PF block below.
    const pfRows: RegisterRow[] = [];
    const nonPfRows: RegisterRow[] = [];
    for (const record of records as unknown as RegisterRecordData[]) {
      const emp = record.employee;
      const uan = this.resolveUan(emp);
      const row = this.buildRegisterRow(record, daysInMonth);
      if (uan) {
        row.uan = uan;
        pfRows.push(row);
      } else {
        nonPfRows.push(row);
      }
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';
    const sheet = workbook.addWorksheet('Register of Wages', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    for (const [col, width] of Object.entries(COLUMN_WIDTHS)) {
      sheet.getColumn(Number(col)).width = width;
    }

    // --- Main register: all PF-covered employees ---
    let currentRow = 1;
    currentRow = this.writeRegisterBlock(
      sheet,
      currentRow,
      `REGISTER OF WAGES ( Wages Period : ${monthLabel} - ${year})`,
      pfRows,
      true,
    );

    // --- NON-PF block: employees without a UAN, 2 rows below the register's Total row ---
    if (nonPfRows.length > 0) {
      const companyName = (company?.name || 'COMPANY').trim().toUpperCase();
      this.writeRegisterBlock(
        sheet,
        currentRow + 2,
        `${companyName} NON-PF SALARY DETAILS FOR THE MONTH ${monthLabel} - ${year}.`,
        nonPfRows,
        false,
      );
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  // UAN: encrypted Employee.uanNumber first, statutory profile EPFO UAN as fallback
  // (same resolution order as the ECR CSV export). A decryption failure is treated
  // as "no UAN" so one bad row cannot break the whole statutory export.
  private resolveUan(
    emp: RegisterRecordData['employee'],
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

  private resolveEsicIp(emp: RegisterRecordData['employee']): string | null {
    const ip = emp?.statutoryProfiles?.find((p) => p.esicIpNumber)?.esicIpNumber;
    return ip || null;
  }

  // Computes every register cell for one payroll record, mirroring the template's
  // formulas (see the column map in the file header comment).
  private buildRegisterRow(
    record: RegisterRecordData,
    daysInMonth: number,
  ): RegisterRow {
    const emp = record.employee;
    const structure = emp?.salaryStructure;
    const s = {
      basicSalary: structure?.basicSalary ?? 0,
      dearnessAllowance: structure?.dearnessAllowance ?? 0,
      hra: structure?.hra ?? 0,
      otherAllowances: structure?.otherAllowances ?? 0,
      conveyanceAllowance: structure?.conveyanceAllowance ?? 0,
      medicalAllowance: structure?.medicalAllowance ?? 0,
      specialAllowance: structure?.specialAllowance ?? 0,
      retainerFee: structure?.retainerFee ?? 0,
      professionalTax: structure?.professionalTax ?? 0,
    };

    // Attendance columns: J = wage-period days, K = J - LOP (payable days),
    // M = LOP days. K equals presentDays for a normal month.
    const periodDays = record.totalWorkingDays || 0;
    const lopDays = record.unpaidLeaves || 0;
    const payableDays = Math.max(0, periodDays - lopDays);

    // Amount of wages Actual (N..T) — straight from the SalaryStructure, not the
    // template's 50/20/10 split formula.
    const basic = s.basicSalary;
    const da = s.dearnessAllowance;
    const hra = s.hra;
    const otherCash =
      s.otherAllowances +
      s.conveyanceAllowance +
      s.medicalAllowance +
      s.specialAllowance +
      s.retainerFee;
    const overtimeEarned = 0; // no overtime rate in the structure snapshot
    const leaveWages = 0;
    const grossActual = basic + da + hra + otherCash + overtimeEarned + leaveWages;

    // Earned (U..AA) = ROUND(component / periodDays * payableDays); AA is the
    // informational LOP-days wages (template AB formula excludes it from the sum).
    const prorate = (component: number): number =>
      periodDays > 0 ? Math.round((component / periodDays) * payableDays) : 0;
    const earnedBasic = prorate(basic);
    const earnedDa = prorate(da);
    const earnedHra = prorate(hra);
    const earnedMedical = prorate(otherCash);
    const earnedOvertime = prorate(overtimeEarned);
    const earnedLeave = prorate(leaveWages);
    // v3.21.0 Bonus (AB): the month's periodic bonus payout, added to the
    // earned gross as-is (not prorated — it is a fixed award for the period).
    const bonus = Math.round(Number(record.bonusAmount) || 0);
    const lopWages =
      periodDays > 0 ? Math.round((grossActual / periodDays) * lopDays) : 0;
    const grossEarned = Math.round(
      earnedBasic +
        earnedDa +
        earnedHra +
        earnedMedical +
        earnedOvertime +
        earnedLeave +
        bonus,
    );

    const isNonPf = !this.resolveUan(emp);
    const breakdown = (record.breakdown || {}) as any;
    const bd = breakdown?.deductions || {};
    const profTax =
      Number(bd.profTax) > 0
        ? Number(bd.profTax)
        : s.professionalTax || 0;
    const lwp = 0;

    let pfWages: number | null = null;
    let pfEe: number | null = null;
    let pfEr: number | null = null;
    let esiEe: number | null = null;
    let esiEr: number | null = null;
    let statutoryDeduction = 0; // PF EE + ESI EE + PT actually deducted from the record snapshot
    if (!isNonPf) {
      // Register-of-Wages math via the ONE shared engine: EPF wages =
      // min(basic + DA EARNED, ₹15,000); EE = ER = round(12%). The payroll
      // run's stored snapshot columns are authoritative when present.
      const storedPfWages = Number(record.pfWages) || 0;
      const storedEe = Number(record.employeePf) || 0;
      const storedEr = Number(record.employerPf) || 0;
      if (storedPfWages > 0 && storedEe > 0 && storedEr > 0) {
        pfWages = storedPfWages;
        pfEe = storedEe;
        pfEr = storedEr;
      } else {
        const shares = computeEpfoShares({
          earnedBasic: earnedBasic,
          earnedDa: earnedDa,
        });
        pfWages = shares.pfWages;
        pfEe = shares.employeePf;
        pfEr = shares.employerPf;
      }

      // ESI: applies when gross EARNED ≤ ₹21,000; EE/ER = ceil on earned gross.
      const storedEsiEe = Number(record.employeeEsi) || 0;
      const storedEsiEr = Number(record.employerEsi) || 0;
      if (storedEsiEe > 0 || storedEsiEr > 0) {
        esiEe = storedEsiEe;
        esiEr = storedEsiEr;
      } else {
        const esi = computeEsicShares({
          earnedGross: grossEarned,
          presentDays: payableDays,
        });
        esiEe = esi ? esi.employeeEsi : 0;
        esiEr = esi ? esi.employerEsi : 0;
      }
      statutoryDeduction = (pfEe || 0) + (esiEe || 0) + profTax;
    } else {
      statutoryDeduction = profTax;
    }

    // AJ "Other deductions": the record's deductions snapshot minus the items
    // already shown in their own columns (PF EE, ESI EE, PT, TDS, insurance,
    // LOP). The LOP deduction is already reflected in the prorated earned
    // wages — subtract it (snapshot value when present, else the estimate)
    // to avoid double-counting.
    const tds = Number(record.tdsDeduction) || 0;
    const insurance = Number(record.insuranceDeduction) || 0;
    const lop =
      Number(bd.lop) ||
      (periodDays > 0 ? Math.round((record.basicPay / periodDays) * lopDays) : 0);
    const otherDeductions = Math.max(
      0,
      (record.deductions || 0) - statutoryDeduction - tds - insurance - lop,
    );

    // AK = AD+AF+AH+AI+AJ (employer PF is not an employee deduction), AL = AB - AK
    const totalDeductions =
      (pfEe || 0) + (esiEe || 0) + profTax + lwp + otherDeductions;
    const netWages = grossEarned - totalDeductions;

    const genderMap: Record<string, string> = { MALE: 'M', FEMALE: 'F', OTHER: 'O' };

    return {
      uan: null,
      esicIp: this.resolveEsicIp(emp),
      employeeCode: emp?.employeeCode ?? null,
      name: emp ? `${emp.firstName} ${emp.lastName}`.trim() : '',
      sex: emp?.gender ? genderMap[emp.gender] ?? '' : '',
      designation: emp?.designation?.name ?? '',
      location: emp?.branch?.name || emp?.department?.name || '',
      daysInMonth,
      periodDays,
      payableDays,
      overtimeRate: 0,
      lopDays,
      basic,
      da,
      hra,
      otherCash,
      overtimeEarned,
      leaveWages,
      grossActual,
      earnedBasic,
      earnedDa,
      earnedHra,
      earnedMedical,
      earnedOvertime,
      earnedLeave,
      bonus,
      lopWages,
      grossEarned,
      pfWages,
      pfEe,
      pfEr,
      esiEe,
      esiEr,
      profTax,
      lwp,
      otherDeductions,
      totalDeductions,
      netWages,
    };
  }

  // Writes one complete register block (title + 2-row merged header + one row per
  // employee + bold Total row) and returns the row index just below the Total row.
  private writeRegisterBlock(
    sheet: ExcelJS.Worksheet,
    startRow: number,
    title: string,
    rows: RegisterRow[],
    hasStatutory: boolean,
  ): number {
    const titleRow = startRow;
    const headerRow1 = startRow + 1;
    const headerRow2 = startRow + 2;
    const firstDataRow = startRow + 3;

    // --- Title row ---
    sheet.mergeCells(titleRow, 1, titleRow, LAST_COL);
    const titleCell = sheet.getCell(titleRow, 1);
    titleCell.value = title;
    titleCell.font = { bold: true, size: 14 };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(titleRow).height = 28;

    // --- Two-row merged header ---
    for (const [col, label] of Object.entries(MERGED_LABELS)) {
      const c = Number(col);
      sheet.mergeCells(headerRow1, c, headerRow2, c);
      sheet.getCell(headerRow1, c).value = label;
    }
    sheet.mergeCells(headerRow1, 14, headerRow1, 20);
    sheet.getCell(headerRow1, 14).value = 'Amount of wages Actutal'; // template typo kept
    for (const [col, label] of Object.entries(ACTUAL_LABELS)) {
      sheet.getCell(headerRow2, Number(col)).value = label;
    }
    sheet.mergeCells(headerRow1, 21, headerRow1, 29);
    sheet.getCell(headerRow1, 21).value = 'Amount of wages Earned';
    for (const [col, label] of Object.entries(EARNED_LABELS)) {
      sheet.getCell(headerRow2, Number(col)).value = label;
    }
    sheet.mergeCells(headerRow1, 30, headerRow2, 30);
    sheet.getCell(headerRow1, 30).value = 'EPF Wages';
    sheet.mergeCells(headerRow1, 31, headerRow1, 38);
    sheet.getCell(headerRow1, 31).value = 'Deductions, if any (indicate nature)';
    for (const [col, label] of Object.entries(DEDUCTION_LABELS)) {
      sheet.getCell(headerRow2, Number(col)).value = label;
    }
    sheet.mergeCells(headerRow1, 39, headerRow2, 39);
    sheet.getCell(headerRow1, 39).value = 'Net Wages';
    sheet.mergeCells(headerRow1, 40, headerRow2, 40);
    sheet.getCell(headerRow1, 40).value = 'Signature /Thumb impression of workman';
    sheet.mergeCells(headerRow1, 41, headerRow2, 41);
    sheet.getCell(headerRow1, 41).value = 'Initials of  con tractor the representative'; // template typo kept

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
    sheet.getRow(headerRow1).height = 38;
    sheet.getRow(headerRow2).height = 56;

    // --- Employee rows ---
    const sums: number[] = new Array(LAST_COL + 1).fill(0);
    let dataRowIndex = 0;
    for (const row of rows) {
      const r = firstDataRow + dataRowIndex;
      dataRowIndex += 1;
      this.writeDataRow(sheet, r, row, hasStatutory, dataRowIndex);
      // Accumulate the totals for the SUM() cached results (N..AL)
      const rowValues = this.dataRowValues(row);
      for (let c = MONEY_FIRST_COL; c <= MONEY_LAST_COL; c++) {
        sums[c] += rowValues[c] || 0;
      }
    }
    const lastDataRow = firstDataRow + Math.max(0, dataRowIndex - 1);

    // --- Bold Total row (label in H, SUM over every numeric column N..AL) ---
    let currentRow: number;
    if (dataRowIndex > 0) {
      const totalRow = lastDataRow + 1;
      sheet.getCell(totalRow, 8).value = 'Total';
      for (let c = MONEY_FIRST_COL; c <= MONEY_LAST_COL; c++) {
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
      currentRow = totalRow;
    } else {
      currentRow = headerRow2;
    }

    return currentRow;
  }

  // N..AL values of a computed row, keyed by column index
  private dataRowValues(row: RegisterRow): number[] {
    const v: number[] = [];
    v[14] = row.basic;
    v[15] = row.da;
    v[16] = row.hra;
    v[17] = row.otherCash;
    v[18] = row.overtimeEarned;
    v[19] = row.leaveWages;
    v[20] = row.grossActual;
    v[21] = row.earnedBasic;
    v[22] = row.earnedDa;
    v[23] = row.earnedHra;
    v[24] = row.earnedMedical;
    v[25] = row.earnedOvertime;
    v[26] = row.earnedLeave;
    v[27] = row.lopWages;
    v[28] = row.bonus;
    v[29] = row.grossEarned;
    v[30] = row.pfWages ?? 0;
    v[31] = row.pfEe ?? 0;
    v[32] = row.pfEr ?? 0;
    v[33] = row.esiEe ?? 0;
    v[34] = row.esiEr ?? 0;
    v[35] = row.profTax;
    v[36] = row.lwp;
    v[37] = row.otherDeductions;
    v[38] = row.totalDeductions;
    v[39] = row.netWages;
    return v;
  }

  private writeDataRow(
    sheet: ExcelJS.Worksheet,
    rowIndex: number,
    row: RegisterRow,
    hasStatutory: boolean,
    slNo: number,
  ): void {
    sheet.getCell(rowIndex, 1).value = slNo;
    if (row.uan) sheet.getCell(rowIndex, 2).value = row.uan;
    if (row.esicIp) sheet.getCell(rowIndex, 3).value = row.esicIp;
    if (row.employeeCode) sheet.getCell(rowIndex, 4).value = row.employeeCode;
    sheet.getCell(rowIndex, 5).value = row.name;
    if (row.sex) sheet.getCell(rowIndex, 6).value = row.sex;
    if (row.designation) sheet.getCell(rowIndex, 7).value = row.designation;
    if (row.location) sheet.getCell(rowIndex, 8).value = row.location;
    sheet.getCell(rowIndex, 9).value = row.daysInMonth;
    sheet.getCell(rowIndex, 10).value = row.periodDays;
    sheet.getCell(rowIndex, 11).value = row.payableDays;
    sheet.getCell(rowIndex, 12).value = row.overtimeRate;
    sheet.getCell(rowIndex, 13).value = row.lopDays;

    const values = this.dataRowValues(row);
    for (let c = MONEY_FIRST_COL; c <= MONEY_LAST_COL; c++) {
      const cell = sheet.getCell(rowIndex, c);
      if (c >= 30 && c <= 34 && !hasStatutory) {
        // PF/ESI columns stay blank for the NON-PF block (template does the same)
        continue;
      }
      cell.value = values[c] || 0;
      cell.numFmt = '0'; // plain integer rupees, matching the template
    }

    for (let c = 1; c <= LAST_COL; c++) {
      const cell = sheet.getCell(rowIndex, c);
      cell.border = this.thinBorder();
      const alignment: Partial<ExcelJS.Alignment> = {
        vertical: 'middle',
        wrapText: c >= 2 && c <= 8,
      };
      if (c === 1 || (c >= 6 && c <= 13)) {
        // Sl. No., Sex, Designation, Location and the day-count columns are centered
        alignment.horizontal = 'center';
      } else if (c >= 2 && c <= 5) {
        // UAN / ESI number / employee code / name read better left-aligned
        alignment.horizontal = 'left';
      }
      // Money columns N..AL keep Excel's default right alignment for numbers
      cell.alignment = alignment;
      cell.font = { size: 10 };
    }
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
