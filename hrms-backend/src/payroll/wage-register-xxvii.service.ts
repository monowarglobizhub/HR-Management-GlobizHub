// v3.23.0 — REGISTER OF WAGES (Form No. XXVII, Rule 78(1)(a) of the Tamil
// Nadu Contract Labour (Regulation & Abolition) Rules, 1975).
//
// Reproduces the customer's uploaded workbook ("Orginal ZNS LABS PAYROLL -
// PF.xlsx") column-for-column with the SAME live formulas, driven from
// GlobizHR data for any wage period:
//   Sl.No | UAN | ESI No | Emp ID | Name | Sex | Designation | Location |
//   Wage Period | Days worked | Paid days | OT rate | LOP |
//   [Amount of wages ACTUAL: Basic 50% · DA 20% · HRA 10% · Other · OT ·
//    Leave wages · Gross] |
//   [Amount of wages EARNED (prorated by paid days): Basic · DA · HRA ·
//    Medical/Other · OT · Leave wages · LOP wages · Gross] |
//   [EPF wages · EE PF · ER PF · EE ESI · ER ESI · Prof.Tax · LWP ·
//    Other deductions · Total deductions] | Net wages | signature columns.
//
// Statutory methodology (identical to the customer's sheet):
//   EPF wages = MIN(ROUND(earnedGross×70%), 15000); EE/ER PF = MIN(12%, 1800)
//   ESI = 0 when quoted gross > ₹21,000, else CEILING of EE 0.75% / ER 3.25%
//   Prof.Tax = Tamil Nadu monthly slab (25/53/115/171/208)
//
// Data sources per employee & wage period:
//   - SalaryStructure monthly gross (Basic+DA+HRA+other+conv+medical+special)
//   - PayrollRecord for the period when payroll has run: unpaid leaves → LOP
//     days, loan/insurance/TDS → other deductions, overtime hours → OT rate.
//   - Without a payroll run the register still renders: full period, no LOP.

import * as ExcelJS from 'exceljs';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt } from '../common/utils/encryption.util';

const MONTHS = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

// Column indices (1-based ExcelJS) — mirrors the customer's layout.
const COL = {
  sl: 1, uan: 2, esi: 3, empId: 4, name: 5, sex: 6, designation: 7,
  location: 8, wagePeriod: 9, daysWorked: 10, paidDays: 11, otRate: 12,
  lop: 13,
  // Amount of wages ACTUAL
  aBasic: 14, aDa: 15, aHra: 16, aOther: 17, aOt: 18, aLeave: 19, aGross: 20,
  // Amount of wages EARNED
  eBasic: 21, eDa: 22, eHra: 23, eMedical: 24, eOt: 25, eLeave: 26,
  eLop: 27, eGross: 28,
  // Statutory & deductions
  epfWages: 29, eePf: 30, erPf: 31, eeEsi: 32, erEsi: 33, profTax: 34,
  lwp: 35, otherDed: 36, totalDed: 37,
  netWages: 38, signature: 39, contractor: 40,
} as const;

const GROUP_FILL = {
  actual: 'FFF4F7FB', // soft blue — wages actual
  earned: 'FFE8F5EF', // soft green — wages earned
  deduction: 'FFFFF7E6', // soft amber — deductions
  net: 'FFECFDF3', // soft emerald — net wages
  id: 'FFF1F5F9', // slate — identity columns
  header: 'FF0F172A',
  title: 'FF111827',
};

interface WageRowSource {
  id: string;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  gender: string | null;
  uanNumber: string | null;
  pfAccountNumber: string | null;
  branch?: { name: string } | null;
  designation?: { name: string } | null;
  salaryStructure?: {
    basicSalary: number;
    dearnessAllowance: number;
    hra: number;
    otherAllowances: number;
    conveyanceAllowance: number;
    medicalAllowance: number;
    specialAllowance: number;
  } | null;
  statutoryProfiles?: { epfoUan: string | null; esicIpNumber: string | null }[];
  payroll?: {
    totalWorkingDays: number;
    presentDays: number;
    unpaidLeaves: number;
    overtimeHours: number;
    loanDeductions: number;
    insuranceDeduction: number;
    incomeTaxDeduction: number;
  } | null;
}

@Injectable()
export class WageRegisterXxviiService {
  constructor(private readonly prisma: PrismaService) {}

  async generateWageRegisterWorkbook(
    companyId: string,
    month: number,
    year: number,
    branchId?: string,
  ): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
    const periodDays = new Date(year, month, 0).getDate();
    const monthLabel = `${MONTHS[month - 1]} - ${year}`;

    const where: any = {
      companyId,
      employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] },
    };
    if (branchId && branchId !== 'all') where.branchId = branchId;

    const employees = (await this.prisma.employee.findMany({
      where,
      orderBy: [{ branch: { name: 'asc' } }, { employeeCode: 'asc' }],
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        gender: true,
        uanNumber: true,
        pfAccountNumber: true,
        branch: { select: { name: true } },
        designation: { select: { name: true } },
        salaryStructure: {
          select: {
            basicSalary: true,
            dearnessAllowance: true,
            hra: true,
            otherAllowances: true,
            conveyanceAllowance: true,
            medicalAllowance: true,
            specialAllowance: true,
          },
        },
        statutoryProfiles: { select: { epfoUan: true, esicIpNumber: true } },
      },
    })) as unknown as WageRowSource[];

    // Payroll records for the wage period (per-employee attendance + loans)
    const records = await this.prisma.payrollRecord.findMany({
      where: { companyId, month, year },
      select: {
        employeeId: true,
        totalWorkingDays: true,
        presentDays: true,
        unpaidLeaves: true,
        overtimeHours: true,
        loanDeductions: true,
        insuranceDeduction: true,
        incomeTaxDeduction: true,
      },
    });
    const recordByEmp = new Map(records.map((r) => [r.employeeId, r]));

    // v3.23.1 — LOP fallback from raw attendance when payroll has not run for
    // the period: ABSENT counts a full unpaid day, HALF_DAY half a day. With a
    // payroll run, the record's unpaidLeaves stays authoritative.
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);
    const attGroups = await this.prisma.attendance.groupBy({
      by: ['employeeId', 'status'],
      where: {
        companyId,
        date: { gte: monthStart, lte: monthEnd },
        status: { in: ['ABSENT', 'HALF_DAY'] },
      },
      _count: { _all: true },
    });
    const attLopByEmp = new Map<string, number>();
    for (const g of attGroups) {
      const days =
        g.status === 'ABSENT'
          ? g._count._all
          : g._count._all * 0.5;
      attLopByEmp.set(
        g.employeeId,
        Math.round((attLopByEmp.get(g.employeeId) ?? 0) + days),
      );
    }

    const rows = employees
      .filter((e) => e.salaryStructure) // register covers waged staff with a structure
      .map((e) => ({
        e,
        payroll: recordByEmp.get(e.id) ?? null,
        attLop: attLopByEmp.get(e.id) ?? 0,
      }));

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GlobizHR';
    const sheet = workbook.addWorksheet('Register of Wages', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    this.writeTitleBlock(sheet, monthLabel);
    this.writeHeaderRows(sheet);
    this.writeDataRows(sheet, rows, periodDays);
    this.writeTotalsRow(sheet, 4 + rows.length);

    const raw = await workbook.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(raw as ArrayBuffer),
      filename: `register-of-wages-${MONTHS[month - 1].toLowerCase()}-${year}.xlsx`,
      rowCount: rows.length,
    };
  }

  // ── layout pieces ──────────────────────────────────────────────────────────

  private writeTitleBlock(sheet: ExcelJS.Worksheet, monthLabel: string) {
    sheet.mergeCells(1, 1, 1, COL.contractor);
    const t = sheet.getCell(1, 1);
    t.value = `FORM No. XXVII  ·  REGISTER OF WAGES ( Wages Period : ${monthLabel} )`;
    t.font = { bold: true, size: 13, color: { argb: GROUP_FILL.title } };
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 24;

    sheet.mergeCells(2, 1, 2, COL.contractor);
    const sub = sheet.getCell(2, 1);
    sub.value =
      '[see Rule 78(1)(a) of the Tamil Nadu Contract Labour (Regulation and Abolition) Rules, 1975]  ·  generated by GlobizHR';
    sub.font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
    sub.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  private writeHeaderRows(sheet: ExcelJS.Worksheet) {
    // Row 3 (group header) + Row 4 (column header). Merges mirror the upload.
    const merge = (c1: number, c2: number, text: string, fill?: string) => {
      sheet.mergeCells(3, c1, 3, c2);
      const cell = sheet.getCell(3, c1);
      cell.value = text;
      cell.font = { bold: true, size: 8, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill ?? GROUP_FILL.header } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    };

    merge(COL.sl, COL.lop, 'EMPLOYEE & WAGE PERIOD DETAILS');
    merge(COL.aBasic, COL.aGross, 'Amount of wages Actual');
    merge(COL.eBasic, COL.eGross, 'Amount of wages Earned');
    merge(COL.epfWages, COL.totalDed, 'Deductions, if any (indicate nature)');
    merge(COL.netWages, COL.netWages, 'Net Wages');
    merge(COL.signature, COL.contractor, 'Signature / Thumb impression & contractor representative');

    const sub = (col: number, text: string, fill: string) => {
      const c = sheet.getCell(4, col);
      c.value = text;
      c.font = { bold: true, size: 7.5, color: { argb: 'FF1F2937' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    };

    const id = GROUP_FILL.id;
    sub(COL.sl, 'Sl. No.', id);
    sub(COL.uan, 'UAN', id);
    sub(COL.esi, 'ESI Number', id);
    sub(COL.empId, "EMPLOYEES ID NO'S", id);
    sub(COL.name, 'Name of the Workman', id);
    sub(COL.sex, 'Sex', id);
    sub(COL.designation, 'Designation (Nature of Work)', id);
    sub(COL.location, 'Location', id);
    sub(COL.wagePeriod, 'Wage Period - Week/FN/Month', id);
    sub(COL.daysWorked, 'Total Number of days worked during the Week/FN/Month', id);
    sub(COL.paidDays, 'Units of work done / Number of days worked', id);
    sub(COL.otRate, 'Overtime rate', id);
    sub(COL.lop, 'LOP Days', id);

    sub(COL.aBasic, 'Basic wages', GROUP_FILL.actual);
    sub(COL.aDa, 'DA', GROUP_FILL.actual);
    sub(COL.aHra, 'HRA', GROUP_FILL.actual);
    sub(COL.aOther, 'Other cash payments (Nature of payment to be indicated)', GROUP_FILL.actual);
    sub(COL.aOt, 'Overtime earned', GROUP_FILL.actual);
    sub(COL.aLeave, 'Leave wages including cash in lieu of kinds', GROUP_FILL.actual);
    sub(COL.aGross, 'Gross Wages', GROUP_FILL.actual);

    sub(COL.eBasic, 'Basic wages', GROUP_FILL.earned);
    sub(COL.eDa, 'DA', GROUP_FILL.earned);
    sub(COL.eHra, 'HRA', GROUP_FILL.earned);
    sub(COL.eMedical, 'Medical reimbursement', GROUP_FILL.earned);
    sub(COL.eOt, 'Overtime earned', GROUP_FILL.earned);
    sub(COL.eLeave, 'Leave wages including cash in lieu of kinds', GROUP_FILL.earned);
    sub(COL.eLop, 'LOP Days Wages', GROUP_FILL.earned);
    sub(COL.eGross, 'Gross Wages', GROUP_FILL.earned);

    sub(COL.epfWages, 'EPF Wages', GROUP_FILL.deduction);
    sub(COL.eePf, 'Employes PF', GROUP_FILL.deduction);
    sub(COL.erPf, 'Employer PF', GROUP_FILL.deduction);
    sub(COL.eeEsi, 'Employes ESI', GROUP_FILL.deduction);
    sub(COL.erEsi, 'Employer ESI', GROUP_FILL.deduction);
    sub(COL.profTax, 'Prof.Tax', GROUP_FILL.deduction);
    sub(COL.lwp, 'LWP', GROUP_FILL.deduction);
    sub(COL.otherDed, 'Other deductions/Bonus/12', GROUP_FILL.deduction);
    sub(COL.totalDed, 'Total Deductions', GROUP_FILL.deduction);

    sub(COL.netWages, 'Net Wages', GROUP_FILL.net);
    sub(COL.signature, 'Signature /Thumb impression of workman', id);
    sub(COL.contractor, 'Initials of contractor the representative', id);

    sheet.getRow(3).height = 18;
    sheet.getRow(4).height = 52;

    const widths: Record<number, number> = {
      1: 6, 2: 14, 3: 14, 4: 12, 5: 20, 6: 6, 7: 18, 8: 14, 9: 10, 10: 11,
      11: 11, 12: 9, 13: 8,
      14: 11, 15: 10, 16: 10, 17: 12, 18: 11, 19: 11, 20: 12,
      21: 11, 22: 10, 23: 10, 24: 12, 25: 11, 26: 11, 27: 11, 28: 12,
      29: 11, 30: 11, 31: 11, 32: 11, 33: 11, 34: 10, 35: 8, 36: 13, 37: 12,
      38: 13, 39: 14, 40: 14,
    };
    for (let c = 1; c <= COL.contractor; c++) {
      sheet.getColumn(c).width = widths[c] ?? 11;
    }
  }

  private writeDataRows(
    sheet: ExcelJS.Worksheet,
    rows: { e: WageRowSource; payroll: WageRowSource['payroll']; attLop?: number }[],
    periodDays: number,
  ) {
    const border: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };

    rows.forEach(({ e, payroll, attLop }, idx) => {
      const r = 5 + idx;
      const gross = e.salaryStructure
        ? Math.round(
            e.salaryStructure.basicSalary +
              e.salaryStructure.dearnessAllowance +
              e.salaryStructure.hra +
              e.salaryStructure.otherAllowances +
              e.salaryStructure.conveyanceAllowance +
              e.salaryStructure.medicalAllowance +
              e.salaryStructure.specialAllowance,
          )
        : 0;
      // Days worked: from the payroll run when it exists (working days of the
      // period), else the full calendar month. LOP = unpaid leaves.
      const daysWorked = payroll?.totalWorkingDays || periodDays;
      const lop = Math.max(0, payroll?.unpaidLeaves ?? attLop ?? 0);
      // OT rate kept in the customer's unit (₹ per paid day equivalent); when
      // payroll approved OT hours we back out a per-day rate from the gross.
      const otRate = payroll && payroll.overtimeHours > 0
        ? Math.round((gross / Math.max(daysWorked, 1)) * 1.0)
        : 0;
      const otherDeductions = payroll
        ? Math.round(
            (payroll.loanDeductions ?? 0) +
              (payroll.insuranceDeduction ?? 0) +
              (payroll.incomeTaxDeduction ?? 0),
          )
        : 0;

      const uan =
        this.decryptField(e.uanNumber) ?? this.profile(e, 'epfoUan') ?? '';
      const esi = this.profile(e, 'esicIpNumber') ?? '';
      const sex =
        (e.gender || '').toUpperCase().startsWith('M')
          ? 'M'
          : (e.gender || '').toUpperCase().startsWith('F')
            ? 'F'
            : '';

      const set = (
        col: number,
        value: string | number | ExcelJS.CellFormulaValue,
        fill?: string,
        numeric = false,
      ) => {
        const c = sheet.getCell(r, col);
        c.value = value;
        c.border = border;
        c.font = { size: 8, color: { argb: 'FF111827' } };
        c.alignment = {
          horizontal: numeric ? 'right' : col >= COL.aBasic && col <= COL.totalDed ? 'right' : 'center',
          vertical: 'middle',
          wrapText: col === COL.name || col === COL.designation,
        };
        if (fill) {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
        }
        // Apply number format to BOTH numeric literals AND formula objects ({ formula })
        if (numeric) c.numFmt = '#,##0';
      };

      set(COL.sl, idx + 1, GROUP_FILL.id);
      set(COL.uan, uan, GROUP_FILL.id);
      set(COL.esi, esi, GROUP_FILL.id);
      set(COL.empId, e.employeeCode ?? '', GROUP_FILL.id);
      set(COL.name, `${e.firstName} ${e.lastName}`.trim(), GROUP_FILL.id);
      set(COL.sex, sex, GROUP_FILL.id);
      set(COL.designation, e.designation?.name ?? '', GROUP_FILL.id);
      set(COL.location, e.branch?.name ?? '', GROUP_FILL.id);
      set(COL.wagePeriod, periodDays, GROUP_FILL.id);
      set(COL.daysWorked, daysWorked, GROUP_FILL.id);
      set(COL.paidDays, { formula: `J${r}-M${r}` }, GROUP_FILL.id);
      set(COL.otRate, otRate, GROUP_FILL.id);
      set(COL.lop, lop, GROUP_FILL.id);

      // Amount of wages ACTUAL — customer's formulas verbatim
      set(COL.aBasic, { formula: `ROUND(T${r}*50%,0)` }, GROUP_FILL.actual, true);
      set(COL.aDa, { formula: `ROUND(T${r}*20%,0)` }, GROUP_FILL.actual, true);
      set(COL.aHra, { formula: `ROUND(T${r}*10%,0)` }, GROUP_FILL.actual, true);
      set(COL.aOther, { formula: `T${r}-N${r}-O${r}-P${r}` }, GROUP_FILL.actual, true);
      set(COL.aOt, { formula: `ROUND(T${r}/J${r}*L${r},0)` }, GROUP_FILL.actual, true);
      set(COL.aLeave, 0, GROUP_FILL.actual, true);
      set(COL.aGross, gross, GROUP_FILL.actual, true);

      // Amount of wages EARNED — prorated by paid days K = J − M
      set(COL.eBasic, { formula: `ROUND(N${r}/J${r}*K${r},0)` }, GROUP_FILL.earned, true);
      set(COL.eDa, { formula: `ROUND(O${r}/J${r}*K${r},0)` }, GROUP_FILL.earned, true);
      set(COL.eHra, { formula: `ROUND(P${r}/J${r}*K${r},0)` }, GROUP_FILL.earned, true);
      set(COL.eMedical, { formula: `ROUND(Q${r}/J${r}*K${r},0)` }, GROUP_FILL.earned, true);
      set(COL.eOt, { formula: `R${r}` }, GROUP_FILL.earned, true);
      set(COL.eLeave, { formula: `S${r}` }, GROUP_FILL.earned, true);
      set(COL.eLop, { formula: `ROUND(T${r}/J${r}*M${r},0)` }, GROUP_FILL.earned, true);
      set(COL.eGross, { formula: `ROUND(U${r}+V${r}+W${r}+X${r}+Y${r}+Z${r},0)` }, GROUP_FILL.earned, true);

      // Statutory deductions — customer's formulas verbatim
      set(COL.epfWages, { formula: `MIN(ROUND((AB${r})*70%,0),15000)` }, GROUP_FILL.deduction, true);
      set(COL.eePf, { formula: `MIN(ROUND((AC${r})*0.12,0),1800)` }, GROUP_FILL.deduction, true);
      set(COL.erPf, { formula: `MIN(ROUND((AC${r})*0.12,0),1800)` }, GROUP_FILL.deduction, true);
      set(COL.eeEsi, { formula: `IF(T${r}>21000,0,CEILING(AB${r}*0.0075,1))` }, GROUP_FILL.deduction, true);
      set(COL.erEsi, { formula: `IF(T${r}>21000,0,CEILING(AB${r}*0.0325,1))` }, GROUP_FILL.deduction, true);
      set(
        COL.profTax,
        {
          formula:
            `IF(AND(AB${r}>=3501,AB${r}<=5000),25,IF(AND(AB${r}>=5001,AB${r}<=7500),53,` +
            `IF(AND(AB${r}>=7501,AB${r}<=10000),115,IF(AND(AB${r}>=10001,AB${r}<=12500),171,` +
            `IF(AB${r}>=12501,208,0)))))`,
        },
        GROUP_FILL.deduction,
        true,
      );
      set(COL.lwp, 0, GROUP_FILL.deduction, true);
      set(COL.otherDed, otherDeductions, GROUP_FILL.deduction, true);
      set(COL.totalDed, { formula: `AD${r}+AF${r}+AH${r}+AI${r}+AJ${r}` }, GROUP_FILL.deduction, true);

      set(COL.netWages, { formula: `AB${r}-AK${r}` }, GROUP_FILL.net, true);
      set(COL.signature, '', GROUP_FILL.id);
      set(COL.contractor, '', GROUP_FILL.id);
    });
  }

  private writeTotalsRow(sheet: ExcelJS.Worksheet, afterRow: number) {
    if (afterRow < 5) return; // no data rows
    const r = afterRow + 1;
    const border: Partial<ExcelJS.Borders> = {
      top: { style: 'medium', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
    };
    sheet.mergeCells(r, 1, r, COL.aGross - 1);
    const label = sheet.getCell(r, 1);
    label.value = 'TOTAL';
    label.font = { bold: true, size: 9, color: { argb: 'FF0F172A' } };
    label.alignment = { horizontal: 'right', vertical: 'middle' };
    for (let c = 1; c <= COL.contractor; c++) {
      sheet.getCell(r, c).border = border;
      sheet.getCell(r, c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
    }
    for (let c = COL.aBasic; c <= COL.netWages; c++) {
      const cell = sheet.getCell(r, c);
      const L = sheet.getColumn(c).letter;
      cell.value = { formula: `SUM(${L}5:${L}${afterRow})` };
      cell.font = { bold: true, size: 8.5, color: { argb: 'FF0F172A' } };
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: 'right' };
    }
  }

  private profile(
    row: WageRowSource,
    field: 'epfoUan' | 'esicIpNumber',
  ): string | null {
    const profile = row.statutoryProfiles?.find((p) => p[field])?.[field];
    return profile || null;
  }

  private decryptField(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
      return decrypt(value) || null;
    } catch {
      return null;
    }
  }
}
