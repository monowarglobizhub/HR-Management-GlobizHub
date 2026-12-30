// Payroll Challan Workbooks (Excel) — CEO requirement: separate register-style
// PF and ESIC challan exports, in the same workbook style as the customer's own
// Register of Wages ("Orginal ZNS LABS PAYROLL - PF (1).xlsx", reproduced by
// payroll-register-xlsx.service.ts): two-row merged grouped headers, thin
// borders, plain integer rupee formats, a bold totals row.
//
// GET /payroll/pf-challan-xlsx?month=&year=&establishmentId?
//   Sheet 1 "PF Challan" — establishment (EPFO code from the statutory
//     establishment profile), wage month, TRRN-style A/c-wise summary box:
//     EPF wages total, EE 12% (A/c 1), EPS 8.33% (A/c 10), ER 3.67% (A/c 2),
//     EDLI 0.5% (A/c 21), Admin 0.5% (A/c 22, min ₹500), TOTAL PF remittance.
//   Sheet 2 "ECR rows" — per employee: UAN, name, EPF wages, EE, EPS, ER
//     (mirroring the register layout with merged grouped headers).
//
// GET /payroll/esic-challan-xlsx?month=&year=
//   Establishment ESIC code, wages total, employee count, EE 0.75% total,
//   ER 3.25% total, total contribution + per-employee rows (ESIC IP, name,
//   wages, EE, ER).
//
// The numbers come from the ONE shared statutory wage engine
// (statutory-wage.engine.ts) via the per-record statutory snapshot columns
// (pfWages/employeePf/employerPf/employeeEsi/employerEsi) written by the
// monthly payroll run; historical months without those columns are recomputed
// with the same engine so the challan can never drift from the register.

import * as ExcelJS from 'exceljs';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt } from '../common/utils/encryption.util';
import {
  computeEpfoShares,
  computeEsicShares,
  EPF_WAGE_CEILING,
  EPS_MAX_SHARE,
} from './statutory-compliance/common/statutory-wage.engine';
import { MONTH_NAMES } from './payroll-register-xlsx.service';

const EDLI_RATE = 0.005; // A/c 21 — EDLI charges
const ADMIN_RATE = 0.005; // A/c 22 — EPF admin charges (min ₹500)
const ADMIN_MIN = 500;

interface ChallanRecordData {
  id: string;
  basicPay: number;
  allowances: number;
  pfWages: number;
  employeePf: number;
  employerPf: number;
  employeeEsi: number;
  employerEsi: number;
  unpaidLeaves: number;
  breakdown: unknown;
  employee: {
    employeeCode: string | null;
    firstName: string;
    lastName: string;
    uanNumber: string | null;
    statutoryProfiles?: {
      epfoUan: string | null;
      esicIpNumber: string | null;
    }[];
  } | null;
}

interface PfChallanRow {
  uan: string;
  employeeCode: string | null;
  name: string;
  epfWages: number;
  eeShare: number;
  epsShare: number;
  erDiff: number;
  edliWages: number;
  edliCharge: number;
  ncpDays: number;
}

interface EsicChallanRow {
  ipNumber: string;
  employeeCode: string | null;
  name: string;
  wages: number;
  eeShare: number;
  erShare: number;
}

@Injectable()
export class PayrollChallanXlsxService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // PF CHALLAN workbook (Sheet 1: challan summary, Sheet 2: ECR rows)
  // ============================================================
  async generatePfChallanWorkbook(
    companyId: string,
    month: number,
    year: number,
    establishmentId?: string,
  ): Promise<Buffer> {
    const [company, establishment, records] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { name: true },
      }),
      establishmentId
        ? this.prisma.statutoryEstablishment.findFirst({
            where: { id: establishmentId, companyId },
          })
        : this.prisma.statutoryEstablishment.findFirst({
            where: { companyId },
            orderBy: { name: 'asc' },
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
              uanNumber: true,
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

    const rows: PfChallanRow[] = [];
    for (const record of records as unknown as ChallanRecordData[]) {
      const uan = this.resolveUan(record.employee);
      if (!uan) continue; // the PF challan/ECR only carries UAN members

      const shares = this.resolvePfShares(record);
      rows.push({
        uan,
        employeeCode: record.employee?.employeeCode ?? null,
        name: record.employee
          ? `${record.employee.firstName} ${record.employee.lastName}`.trim()
          : '',
        epfWages: shares.pfWages,
        eeShare: shares.employeePf,
        epsShare: shares.eps,
        erDiff: shares.epfDiff,
        edliWages: shares.edliWages,
        edliCharge: Math.round(shares.edliWages * EDLI_RATE),
        ncpDays: record.unpaidLeaves || 0,
      });
    }

    if (rows.length === 0) {
      throw new NotFoundException(
        `No UAN-bearing payroll members found for ${month}/${year} — PF challan cannot be generated.`,
      );
    }

    const totalEpfWages = rows.reduce((s, r) => s + r.epfWages, 0);
    const totalEe = rows.reduce((s, r) => s + r.eeShare, 0);
    const totalEps = rows.reduce((s, r) => s + r.epsShare, 0);
    const totalErDiff = rows.reduce((s, r) => s + r.erDiff, 0);
    const totalEdli = rows.reduce((s, r) => s + r.edliCharge, 0);
    const totalAdmin =
      totalEpfWages > 0 ? Math.max(ADMIN_MIN, Math.round(totalEpfWages * ADMIN_RATE)) : 0;
    const totalRemittance = totalEe + totalEps + totalErDiff + totalEdli + totalAdmin;

    const monthLabel = MONTH_NAMES[month - 1] || String(month);
    const companyName = (company?.name || 'COMPANY').trim().toUpperCase();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';

    // ---------- Sheet 1: PF Challan (TRRN-style A/c summary box) ----------
    const sheet = workbook.addWorksheet('PF Challan', {
      pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.getColumn(1).width = 46;
    sheet.getColumn(2).width = 18;
    sheet.getColumn(3).width = 30;
    // Set explicit widths for IP-wise table columns 4-6 (Wages, EE, ER) so Excel never shows ###
    sheet.getColumn(4).width = 16;
    sheet.getColumn(5).width = 14;
    sheet.getColumn(6).width = 14;

    let r = 1;
    r = this.writeTitle(
      sheet,
      r,
      `${companyName} — EPF CHALLAN (TRRN SUMMARY)`,
      `Wage Month : ${monthLabel} - ${year}`,
    );
    r = this.writeKeyValueBlock(sheet, r, [
      ['Establishment Name', establishment?.name || companyName],
      ['EPFO Establishment Code', establishment?.epfoEstablishmentCode || '—'],
      ['Extension Code', establishment?.epfoExtension || '—'],
      ['Wage Month', `${monthLabel} - ${year}`],
      ['Statutory Due Date', '15th of the following month'],
      ['Member Count (UANs)', rows.length],
    ]);

    r += 1;
    const accountsHeader = ['A/c Head', 'Amount (₹)', 'Basis'];
    for (let c = 0; c < accountsHeader.length; c++) {
      const cell = sheet.getCell(r, c + 1);
      cell.value = accountsHeader[c];
      cell.font = { bold: true, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = this.thinBorder();
    }
    r += 1;

    const accounts: [string, number, string][] = [
      ['A/c 1 — EPF (Employee) 12%', totalEe, `12% of EPF wages (ceiling ₹${EPF_WAGE_CEILING.toLocaleString('en-IN')})`],
      ['A/c 10 — EPS (Employer) 8.33%', totalEps, `8.33% of EPF wages, capped ₹${EPS_MAX_SHARE}/member`],
      ['A/c 2 — EPF (Employer) 3.67%', totalErDiff, '12% − 8.33% employer balance'],
      ['A/c 21 — EDLI 0.5%', totalEdli, '0.5% of EPF (EDLI) wages'],
      ['A/c 22 — EPF Admin 0.5%', totalAdmin, `0.5% of EPF wages (min ₹${ADMIN_MIN})`],
    ];
    for (const [label, amount, basis] of accounts) {
      sheet.getCell(r, 1).value = label;
      sheet.getCell(r, 2).value = amount;
      sheet.getCell(r, 3).value = basis;
      for (let c = 1; c <= 3; c++) {
        const cell = sheet.getCell(r, c);
        cell.border = this.thinBorder();
        cell.font = { size: 10 };
        if (c === 2) cell.numFmt = '0';
        if (c === 3) cell.alignment = { vertical: 'middle', wrapText: true };
      }
      r += 1;
    }

    // TOTAL PF remittance box
    sheet.getCell(r, 1).value = 'TOTAL PF REMITTANCE';
    sheet.getCell(r, 2).value = totalRemittance;
    sheet.getCell(r, 3).value = 'A/c 1 + 10 + 2 + 21 + 22';
    for (let c = 1; c <= 3; c++) {
      const cell = sheet.getCell(r, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 11 };
      if (c === 2) cell.numFmt = '0';
    }
    r += 2;

    const note = sheet.getCell(r, 1);
    note.value =
      `Methodology: EPF wages = min(basic + DA earned, ₹${EPF_WAGE_CEILING.toLocaleString('en-IN')}) per the ` +
      "customer's Register of Wages (Form No. XXVII, Rule 78(1)(a)); EE = ER = round(12% of EPF wages); " +
      `EPS = 8.33% capped at ₹${EPS_MAX_SHARE}; EDLI/Admin at 0.5% (Admin min ₹${ADMIN_MIN}).`;
    note.font = { size: 9, italic: true };
    note.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    sheet.mergeCells(r, 1, r + 1, 3);
    sheet.getRow(r).height = 26;

    // ---------- Sheet 2: ECR rows (register-style grouped headers) ----------
    const ecr = workbook.addWorksheet('ECR rows', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const ECR_COL = {
      slNo: 1,
      uan: 2,
      employeeCode: 3,
      name: 4,
      epfWages: 5,
      ee: 6,
      eps: 7,
      er: 8,
      edliWages: 9,
      edli: 10,
      ncp: 11,
    } as const;
    const ecrLast = 11;
    const widths: Record<number, number> = {
      1: 6,
      2: 16,
      3: 14,
      4: 26,
      11: 7,
    };
    for (let c = 5; c <= 10; c++) widths[c] = 11;
    for (const [c, w] of Object.entries(widths)) {
      ecr.getColumn(Number(c)).width = w;
    }

    const headerRow1 = 1;
    const headerRow2 = 2;
    for (const [col, label] of [
      [ECR_COL.slNo, 'Sl. No.'],
      [ECR_COL.uan, 'UAN'],
      [ECR_COL.employeeCode, "EMPLOYEES ID NO'S"],
      [ECR_COL.name, 'Name of the Workman'],
    ] as [number, string][]) {
      ecr.mergeCells(headerRow1, col, headerRow2, col);
      ecr.getCell(headerRow1, col).value = label;
    }
    ecr.mergeCells(headerRow1, ECR_COL.epfWages, headerRow1, ECR_COL.er);
    ecr.getCell(headerRow1, ECR_COL.epfWages).value = 'EPF Wages & Contribution';
    for (const [col, label] of [
      [ECR_COL.epfWages, 'EPF Wages'],
      [ECR_COL.ee, 'EE 12% (A/c 1)'],
      [ECR_COL.eps, 'EPS 8.33% (A/c 10)'],
      [ECR_COL.er, 'ER 3.67% (A/c 2)'],
    ] as [number, string][]) {
      ecr.getCell(headerRow2, col).value = label;
    }
    for (const [col, label] of [
      [ECR_COL.edliWages, 'EDLI Wages'],
      [ECR_COL.edli, 'EDLI 0.5% (A/c 21)'],
      [ECR_COL.ncp, 'NCP Days'],
    ] as [number, string][]) {
      ecr.mergeCells(headerRow1, col, headerRow2, col);
      ecr.getCell(headerRow1, col).value = label;
    }
    for (let c = 1; c <= ecrLast; c++) {
      for (const row of [headerRow1, headerRow2]) {
        const cell = ecr.getCell(row, c);
        cell.font = { bold: true, size: 9 };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = this.thinBorder();
      }
    }
    ecr.getRow(headerRow2).height = 26;

    let dataRow = headerRow2 + 1;
    rows.forEach((row, idx) => {
      ecr.getCell(dataRow, ECR_COL.slNo).value = idx + 1;
      ecr.getCell(dataRow, ECR_COL.uan).value = row.uan;
      if (row.employeeCode) {
        ecr.getCell(dataRow, ECR_COL.employeeCode).value = row.employeeCode;
      }
      ecr.getCell(dataRow, ECR_COL.name).value = row.name;
      const money: [number, number][] = [
        [ECR_COL.epfWages, row.epfWages],
        [ECR_COL.ee, row.eeShare],
        [ECR_COL.eps, row.epsShare],
        [ECR_COL.er, row.erDiff],
        [ECR_COL.edliWages, row.edliWages],
        [ECR_COL.edli, row.edliCharge],
        [ECR_COL.ncp, row.ncpDays],
      ];
      for (const [c, v] of money) {
        const cell = ecr.getCell(dataRow, c);
        cell.value = v;
        cell.numFmt = '0';
      }
      for (let c = 1; c <= ecrLast; c++) {
        const cell = ecr.getCell(dataRow, c);
        cell.border = this.thinBorder();
        cell.alignment = { vertical: 'middle', horizontal: c <= 4 ? 'left' : 'center' };
        cell.font = { size: 10 };
      }
      dataRow += 1;
    });

    // Totals row (SUM formulas like the register)
    const totalRow = dataRow;
    const sums: Record<number, number> = {
      [ECR_COL.epfWages]: totalEpfWages,
      [ECR_COL.ee]: totalEe,
      [ECR_COL.eps]: totalEps,
      [ECR_COL.er]: totalErDiff,
      [ECR_COL.edliWages]: rows.reduce((s, x) => s + x.edliWages, 0),
      [ECR_COL.edli]: totalEdli,
      [ECR_COL.ncp]: rows.reduce((s, x) => s + x.ncpDays, 0),
    };
    ecr.getCell(totalRow, ECR_COL.name).value = 'Total';
    const firstDataRow = headerRow2 + 1;
    for (const [c, v] of Object.entries(sums)) {
      const col = Number(c);
      const letter = ecr.getColumn(col).letter;
      ecr.getCell(totalRow, col).value = {
        formula: `SUM(${letter}${firstDataRow}:${letter}${totalRow - 1})`,
        result: Math.round(v),
      };
      ecr.getCell(totalRow, col).numFmt = '0';
    }
    for (let c = 1; c <= ecrLast; c++) {
      const cell = ecr.getCell(totalRow, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  // ============================================================
  // ESIC CHALLAN workbook (summary + per-IP rows)
  // ============================================================
  async generateEsicChallanWorkbook(
    companyId: string,
    month: number,
    year: number,
    establishmentId?: string,
  ): Promise<Buffer> {
    const [company, establishment, records] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { name: true },
      }),
      establishmentId
        ? this.prisma.statutoryEstablishment.findFirst({
            where: { id: establishmentId, companyId },
          })
        : this.prisma.statutoryEstablishment.findFirst({
            where: { companyId },
            orderBy: { name: 'asc' },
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
              uanNumber: true,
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

    const rows: EsicChallanRow[] = [];
    for (const record of records as unknown as ChallanRecordData[]) {
      const esi = this.resolveEsicShares(record);
      if (!esi) continue; // gross earned above the ₹21,000 ceiling — out of coverage
      rows.push({
        ipNumber: this.resolveEsicIp(record.employee) || '—',
        employeeCode: record.employee?.employeeCode ?? null,
        name: record.employee
          ? `${record.employee.firstName} ${record.employee.lastName}`.trim()
          : '',
        wages: esi.esiWages,
        eeShare: esi.employeeEsi,
        erShare: esi.employerEsi,
      });
    }

    if (rows.length === 0) {
      throw new NotFoundException(
        `No ESIC-covered employees found for ${month}/${year} — ESIC challan cannot be generated.`,
      );
    }

    const totalWages = rows.reduce((s, x) => s + x.wages, 0);
    const totalEe = rows.reduce((s, x) => s + x.eeShare, 0);
    const totalEr = rows.reduce((s, x) => s + x.erShare, 0);
    const totalContribution = totalEe + totalEr;

    const monthLabel = MONTH_NAMES[month - 1] || String(month);
    const companyName = (company?.name || 'COMPANY').trim().toUpperCase();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';
    const sheet = workbook.addWorksheet('ESIC Challan', {
      pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.getColumn(1).width = 46;
    sheet.getColumn(2).width = 18;
    sheet.getColumn(3).width = 30;
    // Set explicit widths for IP-wise table columns 4-6 (Wages, EE, ER) so Excel never shows ###
    sheet.getColumn(4).width = 16;
    sheet.getColumn(5).width = 14;
    sheet.getColumn(6).width = 14;

    let r = 1;
    r = this.writeTitle(
      sheet,
      r,
      `${companyName} — ESIC CHALLAN (CONTRIBUTION SUMMARY)`,
      `Wage Month : ${monthLabel} - ${year}`,
    );
    r = this.writeKeyValueBlock(sheet, r, [
      ['Establishment Name', establishment?.name || companyName],
      ['ESIC Employer Code', establishment?.esicEmployerCode || '—'],
      ['Wage Month', `${monthLabel} - ${year}`],
      ['Statutory Due Date', '15th of the following month'],
      ['Insured Persons (IP count)', rows.length],
    ]);

    r += 1;
    const header = ['Contribution Head', 'Amount (₹)', 'Basis'];
    for (let c = 0; c < header.length; c++) {
      const cell = sheet.getCell(r, c + 1);
      cell.value = header[c];
      cell.font = { bold: true, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = this.thinBorder();
    }
    r += 1;
    const lines: [string, number, string][] = [
      ['ESIC Wages (gross earned ≤ ₹21,000)', totalWages, 'Total earned wages of covered IPs'],
      ['Employee Share — 0.75%', totalEe, 'ceil(ESIC wages × 0.75%)'],
      ['Employer Share — 3.25%', totalEr, 'ceil(ESIC wages × 3.25%)'],
    ];
    for (const [label, amount, basis] of lines) {
      sheet.getCell(r, 1).value = label;
      sheet.getCell(r, 2).value = amount;
      sheet.getCell(r, 3).value = basis;
      for (let c = 1; c <= 3; c++) {
        const cell = sheet.getCell(r, c);
        cell.border = this.thinBorder();
        cell.font = { size: 10 };
        if (c === 2) cell.numFmt = '0';
        if (c === 3) cell.alignment = { vertical: 'middle', wrapText: true };
      }
      r += 1;
    }
    sheet.getCell(r, 1).value = 'TOTAL ESIC CONTRIBUTION';
    sheet.getCell(r, 2).value = totalContribution;
    sheet.getCell(r, 3).value = 'EE 0.75% + ER 3.25%';
    for (let c = 1; c <= 3; c++) {
      const cell = sheet.getCell(r, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 11 };
      if (c === 2) cell.numFmt = '0';
    }

    // ---------- Per-employee rows (register style) ----------
    r += 2;
    sheet.mergeCells(r, 1, r, 3);
    const perEmpTitle = sheet.getCell(r, 1);
    perEmpTitle.value = 'IP-WISE CONTRIBUTION';
    perEmpTitle.font = { bold: true, size: 12 };
    perEmpTitle.alignment = { horizontal: 'center', vertical: 'middle' };
    r += 1;

    const rowHeader = ['ESIC IP Number', "EMPLOYEES ID NO'S", 'Name of the IP', 'Wages', 'EE (0.75%)', 'ER (3.25%)'];
    for (let c = 0; c < rowHeader.length; c++) {
      const cell = sheet.getCell(r, c + 1);
      cell.value = rowHeader[c];
      cell.font = { bold: true, size: 9 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = this.thinBorder();
    }
    r += 1;
    const firstDataRow = r;
    for (const row of rows) {
      sheet.getCell(r, 1).value = row.ipNumber;
      if (row.employeeCode) sheet.getCell(r, 2).value = row.employeeCode;
      sheet.getCell(r, 3).value = row.name;
      sheet.getCell(r, 4).value = row.wages;
      sheet.getCell(r, 5).value = row.eeShare;
      sheet.getCell(r, 6).value = row.erShare;
      for (let c = 1; c <= 6; c++) {
        const cell = sheet.getCell(r, c);
        cell.border = this.thinBorder();
        cell.font = { size: 10 };
        cell.alignment = {
          horizontal: c <= 3 ? 'left' : 'center',
          vertical: 'middle',
        };
        if (c >= 4) cell.numFmt = '0';
      }
      r += 1;
    }
    const colLetter = (c: number) => sheet.getColumn(c).letter;
    const totals: [number, string, number][] = [
      [4, 'Wages', totalWages],
      [5, 'EE', totalEe],
      [6, 'ER', totalEr],
    ];
    sheet.getCell(r, 3).value = 'Total';
    for (const [c, , v] of totals) {
      const letter = colLetter(c);
      sheet.getCell(r, c).value = {
        formula: `SUM(${letter}${firstDataRow}:${letter}${r - 1})`,
        result: Math.round(v),
      };
      sheet.getCell(r, c).numFmt = '0';
    }
    for (let c = 1; c <= 6; c++) {
      const cell = sheet.getCell(r, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 10 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    r += 2;
    const note = sheet.getCell(r, 1);
    note.value =
      'Methodology: ESI applies when gross EARNED wages ≤ ₹21,000; EE = ceil(0.75%), ' +
      "ER = ceil(3.25%) per the customer's Register of Wages (Form No. XXVII, Rule 78(1)(a)).";
    note.font = { size: 9, italic: true };
    note.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    sheet.mergeCells(r, 1, r + 1, 6);
    sheet.getRow(r).height = 26;

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  // ============================================================
  // Shared resolution: stored statutory columns first, engine fallback
  // ============================================================

  /** EPF wages / EE / EPS / ER-diff for one payroll record. */
  private resolvePfShares(record: ChallanRecordData) {
    const storedPfWages = Number(record.pfWages) || 0;
    const storedEe = Number(record.employeePf) || 0;
    const storedEr = Number(record.employerPf) || 0;
    if (storedPfWages > 0 && storedEe > 0 && storedEr > 0) {
      const eps = Math.min(Math.round(storedPfWages * 0.0833), EPS_MAX_SHARE);
      return {
        pfWages: storedPfWages,
        employeePf: storedEe,
        employerPf: storedEr,
        eps,
        epfDiff: Math.max(0, storedEr - eps),
        edliWages: storedPfWages,
      };
    }
    // Historical months: recompute with the ONE shared engine. The earned
    // basic is the record's basicPay snapshot; DA comes from the breakdown.
    const breakdown = (record.breakdown || {}) as any;
    const da = Number(breakdown?.earnings?.dearnessAllowance) || 0;
    return computeEpfoShares({
      earnedBasic: Math.round(record.basicPay),
      earnedDa: Math.round(da),
    });
  }

  /** ESI shares for one record — null when out of coverage (> ₹21,000). */
  private resolveEsicShares(record: ChallanRecordData) {
    const storedEe = Number(record.employeeEsi) || 0;
    const storedEr = Number(record.employerEsi) || 0;
    const breakdown = (record.breakdown || {}) as any;
    if (storedEe > 0 || storedEr > 0) {
      const wages =
        Number(breakdown?.statutory?.esiWages) ||
        Math.round(record.basicPay + record.allowances);
      return { esiWages: wages, employeeEsi: storedEe, employerEsi: storedEr };
    }
    const gross =
      Number(breakdown?.statutory?.esiWages) ||
      Math.round(record.basicPay + record.allowances);
    return computeEsicShares({
      earnedGross: gross,
      presentDays: (record as any).presentDays || 0,
    });
  }

  private resolveUan(emp: ChallanRecordData['employee']): string {
    if (emp?.uanNumber) {
      try {
        const decrypted = decrypt(emp.uanNumber);
        if (decrypted) return decrypted.replace(/\D/g, '').trim();
      } catch {
        /* fall through to the statutory profile */
      }
    }
    const profileUan = emp?.statutoryProfiles?.find((p) => p.epfoUan)?.epfoUan;
    return (profileUan || '').replace(/\D/g, '').trim();
  }

  private resolveEsicIp(emp: ChallanRecordData['employee']): string | null {
    const ip = emp?.statutoryProfiles?.find((p) => p.esicIpNumber)?.esicIpNumber;
    return ip || null;
  }

  // ============================================================
  // Styling helpers (register-workbook conventions)
  // ============================================================
  private writeTitle(
    sheet: ExcelJS.Worksheet,
    row: number,
    title: string,
    subtitle: string,
  ): number {
    sheet.mergeCells(row, 1, row, 3);
    const titleCell = sheet.getCell(row, 1);
    titleCell.value = title;
    titleCell.font = { bold: true, size: 14 };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(row).height = 26;
    row += 1;
    sheet.mergeCells(row, 1, row, 3);
    const subCell = sheet.getCell(row, 1);
    subCell.value = subtitle;
    subCell.font = { bold: true, size: 11 };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(row).height = 18;
    return row + 1;
  }

  private writeKeyValueBlock(
    sheet: ExcelJS.Worksheet,
    row: number,
    pairs: [string, string | number][],
  ): number {
    for (const [key, value] of pairs) {
      const keyCell = sheet.getCell(row, 1);
      keyCell.value = key;
      keyCell.font = { bold: true, size: 10 };
      keyCell.border = this.thinBorder();
      const valueCell = sheet.getCell(row, 2);
      valueCell.value = value;
      valueCell.font = { size: 10 };
      valueCell.border = this.thinBorder();
      sheet.mergeCells(row, 2, row, 3);
      row += 1;
    }
    return row;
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
