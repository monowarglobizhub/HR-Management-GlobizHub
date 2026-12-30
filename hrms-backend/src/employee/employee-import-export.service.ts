// v3.22: Employee import template + company-wide employee export workbooks.
//
// Two responsibilities (same exceljs style as payroll-register-xlsx.service.ts):
//  1. GET /employees/import-template → a two-sheet .xlsx template ("Employees"
//     with header + 2 sample rows, and "Instructions" with the import rules)
//     that the Bulk Import modal documents and the parser understands.
//  2. GET /employees/export?branchId=all|<uuid>&format=xlsx|csv → an export
//     workbook with an "All Employees" sheet plus ONE SHEET PER BRANCH (the
//     branchless employees land in a "No Branch" sheet), or a single flat CSV.
//
// Salary columns mirror how the payroll detailed report service reads
// SalaryStructure: Monthly Gross = basic + DA + HRA + other + conveyance +
// medical + special; Monthly Basic = basicSalary.
//
// Statutory columns (UAN / ESIC IP / PAN / bank / IFSC) follow the same
// resolution order as the payroll Register of Wages export: encrypted
// Employee.uanNumber / panNumber / accountNumber / ifscCode are decrypted, the
// statutory-profile UAN / ESIC IP are used as fallbacks; a decryption failure
// degrades to blank for that field only.

import * as ExcelJS from 'exceljs';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt } from '../common/utils/encryption.util';
import { journeyOf } from '../common/employee-journey.util';

// v3.23.0 — export now carries the journey (employment type, probation /
// confirmation) and statutory enrollment (PF / ESI) so admins can slice the
// directory "with & without PF / ESIC", probation-only, part-time, etc. and
// export the exact slice to Excel, CSV or PDF with a date-of-joining filter.
const EXPORT_HEADERS = [
  'Employee ID',
  'First Name',
  'Last Name',
  'Email',
  'Phone',
  'Department',
  'Designation',
  'Branch',
  'Role',
  'Employment Status',
  'Date Of Joining',
  'Employment Type',
  'Journey Phase',
  'Probation Until',
  'Confirmed On',
  'PF Enrolled',
  'ESI Enrolled',
  'Monthly Gross',
  'Monthly Basic',
  'UAN',
  'ESIC IP',
  'PAN',
  'Bank A/C',
  'IFSC',
] as const;

// v3.22: headers of the IMPORT template's "Employees" sheet — the fields the
// bulk-import parser understands (required fields marked with an asterisk).
// Kept separate from EXPORT_HEADERS so the export's salary/statutory columns
// stay untouched; the sample rows below follow this exact order.
const IMPORT_TEMPLATE_HEADERS = [
  'Employee ID',
  'Full Name',
  'First Name*',
  'Last Name*',
  'Email*',
  'Phone',
  'Department',
  'Designation',
  'Branch',
  'Role',
  'Date of Joining',
  'Employment Type',
  'Gender',
  'Monthly Salary',
  'Salary Basis',
  // v3.39.0 — salary-template component columns: mapped through the selected
  // SalaryTemplate on import (explicit values override the template math).
  'Annual CTC',
  'Monthly Basic',
  'Monthly HRA',
  'Monthly DA',
  'Monthly Conveyance',
  'Monthly Medical',
  'Monthly Special Allowance',
  'PF Employer (Monthly)',
  'Professional Tax (Monthly)',
  'TDS (Monthly)',
  // v3.40.1 — statutory + deduction lines (branch-wise payroll workbook)
  'PF Employee (Monthly)',
  'ESIC Employee (Monthly)',
  'ESIC Employer (Monthly)',
  'Loan Deduction (Monthly)',
  'Probation Months',
  'UAN',
  'PF Number',
] as const;

const IMPORT_TEMPLATE_COL_WIDTHS = [26, 
  14, 16, 16, 34, 18, 18, 22, 20, 12, 14, 16, 12, 14, 13, 15, 16, 18,
  14, 14, 13, 12, 14, 14, 15, 16, 15, 13, 14, 14, 14, 14,
];

const EXPORT_COL_WIDTHS = [
  14, 16, 16, 30, 16, 20, 22, 20, 12, 16, 14, 15, 14, 14, 14, 11, 11, 14, 14,
  16, 16, 18, 20, 14,
];

// v3.23.0 — filters accepted by the export endpoints (same vocabulary as the
// directory's QueryEmployeesDto journey/statutory params).
export interface EmployeeExportFilters {
  employmentType?: string; // ALL | FULL_TIME | PART_TIME | INTERN | CONTRACT
  statutory?: string; // ALL | PF | NO_PF | ESI | NO_ESI
  journeyPhase?: string; // ALL | PROBATION | CONFIRMED
  joinedFrom?: string; // ISO date
  joinedTo?: string; // ISO date
}

const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function todayFileStamp(): string {
  return new Date().toISOString().split('T')[0];
}

interface ExportEmployeeRow {
  id: string;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  role: string;
  employmentStatus: string;
  joiningDate: Date;
  bankName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  panNumber: string | null;
  uanNumber: string | null;
  // v3.23.0 — journey + statutory columns
  employmentType?: string | null;
  probationMonths?: number | null;
  confirmationDate?: Date | null;
  pfAccountNumber?: string | null;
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
  statutoryProfiles?: { epfoUan: string | null; esicIpNumber: string | null }[];
}

@Injectable()
export class EmployeeImportExportService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // IMPORT TEMPLATE workbook (Employees + Instructions sheets)
  // ============================================================
  async generateImportTemplateWorkbook(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';

    const sheet = workbook.addWorksheet('Employees');
    sheet.columns = IMPORT_TEMPLATE_HEADERS.map((header, i) => ({
      header,
      key: `col${i}`,
      width: IMPORT_TEMPLATE_COL_WIDTHS[i],
    }));

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.alignment = { vertical: 'middle' };

    // 2 sample rows — the second deliberately uses a DD-MM-YYYY date and an
    // unknown branch to demonstrate the tolerant parsing rules.
    sheet.addRow([
      'EMP-001',
      'Alexander Wright',
      'Alexander',
      'Wright',
      'alexander.wright@acmecorp.com',
      '+91 98400 11111',
      'IT',
      'Senior Developer',
      'Headquarters',
      'EMPLOYEE',
      '2026-01-15',
      'FULL_TIME',
      'MALE',
      48000,
      'GROSS',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      3,
      '101010101010',
      '',
    ]);
    sheet.addRow([
      'EMP-002',
      'Sophia Chen',
      'Sophia',
      'Chen',
      'sophia.chen@acmecorp.com',
      '+91 98400 22222',
      'HR',
      'HR Specialist',
      'Bangalore Branch',
      'HR_HEAD',
      '15-02-2026',
      'PART_TIME',
      'FEMALE',
      300000,
      'CTC_ANNUAL',
      100000,
      40000,
      20000,
      20000,
      1600,
      1250,
      '',
      4800,
      208,
      0,
      6,
      '',
      '',
    ]);

    const instructions = workbook.addWorksheet('Instructions');
    instructions.getColumn(1).width = 110;
    const lines: string[] = [
      'Bulk employee import — instructions',
      '',
      '- Mandatory fields: First Name*, Last Name*, Email* (marked with an asterisk). Everything else is optional.',
      '- Email must be unique — duplicates inside the file and employees that already exist are skipped.',
      '- Phone and Employee ID are optional. Employee ID must be unique; duplicate IDs are skipped with a warning.',
      '- Accepted Date of Joining formats: YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY (day first), or a real Excel date cell. Invalid dates fall back to today.',
      '- Branch and Department are matched by name (case-insensitive, trimmed). Unknown branch → the matched department\'s branch, else blank (with a per-row warning).',
      '- Role must be one of EMPLOYEE / MANAGER / HR_HEAD — anything else imports as EMPLOYEE.',
      '- Employment Type accepts FULL_TIME / PART_TIME / INTERN / CONTRACT (also PERMANENT, PROBATIONARY, FREELANCER); Gender accepts MALE / FEMALE / OTHER.',
      '- v3.23 salary columns (optional): "Monthly Salary" + "Salary Basis" — the basis says what the figure means: GROSS = monthly gross (default), BASIC = monthly basic pay, CTC_ANNUAL = yearly CTC, NONE = skip salary. The system derives the full structure with the Register-of-Wages split (Basic 50% · DA 20% · HRA 10% · other allowances) and statutory PF / Professional Tax.',
      '- v3.39 salary-template mapping: pick a Salary Template in the import dialog and every salary is mapped through it (Basic/HRA/DA % of CTC, employer PF % of Basic, fixed allowances). The component columns "Annual CTC", "Monthly Basic", "Monthly HRA", "Monthly DA", "Monthly Conveyance", "Monthly Medical", "Monthly Special Allowance", "PF Employer (Monthly)", "Professional Tax (Monthly)" and "TDS (Monthly)" (all monthly INR amounts, Annual CTC yearly) override the computed values per component — leave them blank to use the template math as-is.',
      '- "Probation Months" (default 3) drives the employee journey; the admin can confirm an employee out of probation from the employees page at any time.',
      '- UAN / PF Number mark the employee PF-enrolled for the with/without-PF views and exports; ESIC IP is collected on onboarding.',
      '- Imported employees are created with status INVITED and receive an onboarding invite email.',
    ];
    for (const [idx, line] of lines.entries()) {
      const row = instructions.getRow(idx + 1);
      row.getCell(1).value = line;
      if (idx === 0) {
        row.getCell(1).font = { bold: true, size: 13 };
      }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  // ============================================================
  // EXPORT workbook (All Employees + one sheet per branch)
  // ============================================================
  async generateEmployeesExportWorkbook(
    companyId: string,
    branchId?: string,
    filters?: EmployeeExportFilters,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { branches, rows } = await this.loadExportRows(
      companyId,
      branchId,
      filters,
    );

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';

    const writeSheet = (title: string, data: ExportEmployeeRow[]) => {
      const sheet = workbook.addWorksheet(title);
      sheet.columns = EXPORT_HEADERS.map((header, i) => ({
        header,
        key: `col${i}`,
        width: EXPORT_COL_WIDTHS[i],
      }));
      sheet.getRow(1).font = { bold: true };
      for (const row of data) {
        sheet.addRow(this.exportRowValues(row));
      }
    };

    // All Employees sheet (ordered by branch then code)
    writeSheet('All Employees', rows);

    if (branchId && branchId !== 'all') {
      // Single-branch export: one sheet for just that branch (already filtered)
      const branchName =
        branches.find((b) => b.id === branchId)?.name || 'Branch';
      if (rows.length > 0) {
        writeSheet(this.sanitizeSheetTitle(branchName, new Set()), rows);
      }
    } else {
      // Branch-wise export: one sheet per branch (+ No Branch for the rest)
      const used = new Set<string>(['all employees']);
      for (const branch of branches) {
        const branchRows = rows.filter(
          (r) => r.branchName === branch.name,
        );
        writeSheet(
          this.sanitizeSheetTitle(branch.name, used),
          branchRows,
        );
      }
      const branchless = rows.filter((r) => !r.branchName);
      if (branchless.length > 0) {
        writeSheet(this.sanitizeSheetTitle('No Branch', used), branchless);
      }
    }

    const raw = await workbook.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(raw as ArrayBuffer),
      filename: `employees-export-${todayFileStamp()}.xlsx`,
    };
  }

  // Single flat CSV — same columns, no branch sheets
  async generateEmployeesExportCsv(
    companyId: string,
    branchId?: string,
    filters?: EmployeeExportFilters,
  ): Promise<{ content: string; filename: string }> {
    const { rows } = await this.loadExportRows(
      companyId,
      branchId,
      filters,
    );
    const escape = (value: unknown) => {
      const str = value === null || value === undefined ? '' : String(value);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const lines = [EXPORT_HEADERS.map(escape).join(',')];
    for (const row of rows) {
      lines.push(
        this.exportRowValues(row)
          .map((v) => escape(v))
          .join(','),
      );
    }
    return {
      content: '\uFEFF' + lines.join('\r\n'),
      filename: `employees-export-${todayFileStamp()}.csv`,
    };
  }

  // ============================================================
  // Shared data loading
  // ============================================================
  private async loadExportRows(
    companyId: string,
    branchId?: string,
    filters?: EmployeeExportFilters,
  ): Promise<{
    branches: { id: string; name: string }[];
    rows: (ExportEmployeeRow & { branchName: string | null })[];
  }> {
    const branches = await this.prisma.branch.findMany({
      where: { companyId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    const where: any = { companyId };
    if (branchId && branchId !== 'all') {
      where.branchId = branchId;
    }
    // v3.23.0 — mirror the directory's journey / statutory / DOJ filters so
    // "what you see filtered in the UI" is exactly "what you get exported".
    if (filters?.employmentType && filters.employmentType !== 'ALL') {
      where.employmentType = filters.employmentType;
    }
    if (filters?.joinedFrom || filters?.joinedTo) {
      where.joiningDate = {
        ...(filters.joinedFrom ? { gte: new Date(filters.joinedFrom) } : {}),
        ...(filters.joinedTo
          ? { lte: new Date(`${filters.joinedTo}T23:59:59.999Z`) }
          : {}),
      };
    }
    if (filters?.statutory && filters.statutory !== 'ALL') {
      const pfEnrolled = {
        OR: [
          { pfAccountNumber: { not: null } },
          { uanNumber: { not: null } },
          { statutoryProfiles: { some: { epfoUan: { not: null } } } },
        ],
      };
      if (filters.statutory === 'PF') where.AND = [...(where.AND ?? []), pfEnrolled];
      if (filters.statutory === 'NO_PF')
        where.AND = [
          ...(where.AND ?? []),
          { pfAccountNumber: null, uanNumber: null },
          { statutoryProfiles: { none: { epfoUan: { not: null } } } },
        ];
      if (filters.statutory === 'ESI')
        where.AND = [
          ...(where.AND ?? []),
          { statutoryProfiles: { some: { esicIpNumber: { not: null } } } },
        ];
      if (filters.statutory === 'NO_ESI')
        where.AND = [
          ...(where.AND ?? []),
          { statutoryProfiles: { none: { esicIpNumber: { not: null } } } },
        ];
    }

    const employees = (await this.prisma.employee.findMany({
      where,
      orderBy: [{ branch: { name: 'asc' } }, { employeeCode: 'asc' }],
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        employmentStatus: true,
        joiningDate: true,
        employmentType: true,
        probationMonths: true,
        confirmationDate: true,
        pfAccountNumber: true,
        bankName: true,
        accountNumber: true,
        ifscCode: true,
        panNumber: true,
        uanNumber: true,
        department: { select: { name: true } },
        designation: { select: { name: true } },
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
          },
        },
        statutoryProfiles: {
          select: { epfoUan: true, esicIpNumber: true },
        },
      },
    })) as unknown as (ExportEmployeeRow & { branchName: string | null })[];

    for (const e of employees) {
      e.branchName = e.branch?.name ?? null;
    }
    // Date-derived phase filter (probation pipeline vs confirmed staff)
    let rows = employees;
    if (filters?.journeyPhase && filters.journeyPhase !== 'ALL') {
      rows = employees.filter(
        (e) => journeyOf(e).phase === filters.journeyPhase,
      );
    }
    return { branches, rows };
  }

  // One export row (24 columns) — mirrors the payroll detailed report's field
  // resolution (decrypt PAN / bank / IFSC / UAN; statutory profile fallbacks)
  // plus the v3.23.0 journey + statutory-enrollment columns.
  private exportRowValues(row: ExportEmployeeRow): (string | number)[] {
    const s = row.salaryStructure;
    const gross = s
      ? s.basicSalary +
        s.dearnessAllowance +
        s.hra +
        s.otherAllowances +
        s.conveyanceAllowance +
        s.medicalAllowance +
        s.specialAllowance
      : null;
    const basic = s ? s.basicSalary : null;
    const uan = this.decryptField(row.uanNumber) ?? this.resolveProfile(row, 'epfoUan');
    const doj = row.joiningDate
      ? new Date(row.joiningDate).toISOString().split('T')[0]
      : '';
    const journey = journeyOf(row);
    const date = (d?: Date | null) => (d ? new Date(d).toISOString().split('T')[0] : '');
    const pfEnrolled = !!(
      row.pfAccountNumber ||
      row.uanNumber ||
      this.resolveProfile(row, 'epfoUan')
    );
    const esiEnrolled = !!this.resolveProfile(row, 'esicIpNumber');
    return [
      row.employeeCode ?? '',
      row.firstName ?? '',
      row.lastName ?? '',
      row.email ?? '',
      row.phone ?? '',
      row.department?.name ?? '',
      row.designation?.name ?? '',
      row.branch?.name ?? '',
      row.role ?? '',
      row.employmentStatus ?? '',
      doj,
      row.employmentType ?? 'FULL_TIME',
      journey.phase,
      journey.isOnProbation ? date(journey.probationEndDate) : '',
      date(row.confirmationDate),
      pfEnrolled ? 'Yes' : 'No',
      esiEnrolled ? 'Yes' : 'No',
      gross ?? '',
      basic ?? '',
      uan ?? '',
      this.resolveProfile(row, 'esicIpNumber') ?? '',
      this.decryptField(row.panNumber) ?? '',
      this.decryptField(row.accountNumber) ?? '',
      this.decryptField(row.ifscCode) ?? '',
    ];
  }

  // ============================================================
  // v3.23.0 — PDF export (landscape A4, pdfkit). Same filtered slice as the
  // workbook: journey + statutory columns, auto-paginated with a filter
  // summary line so the printed register matches the on-screen view.
  // ============================================================
  async generateEmployeesExportPdf(
    companyId: string,
    branchId?: string,
    filters?: EmployeeExportFilters,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const PDFDocument = require('pdfkit');
    const { branches, rows } = await this.loadExportRows(
      companyId,
      branchId,
      filters,
    );

    const cols: { key: string; label: string; width: number; align?: 'right' }[] =
      [
        { key: 'code', label: 'Emp ID', width: 46 },
        { key: 'name', label: 'Name', width: 96 },
        { key: 'dept', label: 'Department', width: 70 },
        { key: 'branch', label: 'Branch', width: 70 },
        { key: 'type', label: 'Type', width: 50 },
        { key: 'phase', label: 'Phase', width: 52 },
        { key: 'probation', label: 'Prob. Until', width: 52 },
        { key: 'doj', label: 'DOJ', width: 52 },
        { key: 'gross', label: 'Gross', width: 52, align: 'right' },
        { key: 'basic', label: 'Basic', width: 52, align: 'right' },
        { key: 'pf', label: 'PF', width: 28 },
        { key: 'esi', label: 'ESI', width: 30 },
        { key: 'uan', label: 'UAN / ESIC IP', width: 84 },
      ];

    const filterBits: string[] = [];
    if (filters?.employmentType && filters.employmentType !== 'ALL')
      filterBits.push(`Type: ${filters.employmentType}`);
    if (filters?.statutory && filters.statutory !== 'ALL')
      filterBits.push(`Statutory: ${filters.statutory}`);
    if (filters?.journeyPhase && filters.journeyPhase !== 'ALL')
      filterBits.push(`Phase: ${filters.journeyPhase}`);
    if (filters?.joinedFrom) filterBits.push(`Joined from ${filters.joinedFrom}`);
    if (filters?.joinedTo) filterBits.push(`Joined to ${filters.joinedTo}`);

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
    // Register DejaVu Sans so the Indian Rupee sign (₹) renders cleanly (never Helvetica garbage)
    let pdfReg = 'Helvetica';
    let pdfBold = 'Helvetica-Bold';
    try {
      const fsMod = require('fs');
      const pathMod = require('path');
      const regPath = pathMod.join(process.cwd(), 'assets', 'fonts', 'DejaVuSans.ttf');
      const boldPath = pathMod.join(process.cwd(), 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
      if (fsMod.existsSync(regPath) && fsMod.existsSync(boldPath)) {
        doc.registerFont('GlobizHR', regPath);
        doc.registerFont('GlobizHR-Bold', boldPath);
        pdfReg = 'GlobizHR';
        pdfBold = 'GlobizHR-Bold';
      }
    } catch { /* fallback to Helvetica if fonts missing */ }
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) =>
      doc.on('end', () => resolve(Buffer.concat(chunks))),
    );

    doc
      .font(pdfBold)
      .fontSize(13)
      .fillColor('#0f172a')
      .text('Employee Directory — Filtered Export', { continued: false });
    doc
      .font(pdfReg)
      .fontSize(8)
      .fillColor('#64748b')
      .text(
        `${filterBits.length ? filterBits.join('  ·  ') : 'No filters — all employees'}  ·  ${rows.length} employee(s)  ·  generated ${todayFileStamp()}`,
      );
    doc.moveDown(0.6);

    const left = 28;
    const tableWidth = cols.reduce((s, c) => s + c.width, 0);
    const rowH = 16;
    const drawHeader = () => {
      const y = doc.y;
      doc.rect(left, y, tableWidth, rowH).fill('#0f172a');
      let x = left;
      doc.font(pdfBold).fontSize(7.5).fillColor('#ffffff');
      for (const c of cols) {
        doc.text(c.label, x + 3, y + 4, { width: c.width - 6, ellipsis: true });
        x += c.width;
      }
      doc.y = y + rowH;
      doc.fillColor('#0f172a');
    };

    drawHeader();
    doc.font(pdfReg).fontSize(7.5);
    rows.forEach((row, idx) => {
      if (doc.y + rowH > doc.page.height - 40) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
        drawHeader();
        doc.font('Helvetica').fontSize(7.5);
      }
      const s = row.salaryStructure;
      const gross = s
        ? s.basicSalary +
          s.dearnessAllowance +
          s.hra +
          s.otherAllowances +
          s.conveyanceAllowance +
          s.medicalAllowance +
          s.specialAllowance
        : '';
      const journey = journeyOf(row);
      const pfEnrolled = !!(
        row.pfAccountNumber ||
        row.uanNumber ||
        this.resolveProfile(row, 'epfoUan')
      );
      const values: Record<string, string> = {
        code: row.employeeCode ?? '',
        name: `${row.firstName} ${row.lastName}`.trim(),
        dept: row.department?.name ?? '',
        branch: row.branch?.name ?? '',
        type: (row.employmentType ?? 'FULL_TIME').replace('_', ' '),
        phase: journey.phase,
        probation: journey.isOnProbation
          ? journey.probationEndDate?.toISOString().split('T')[0] ?? ''
          : '',
        doj: row.joiningDate
          ? new Date(row.joiningDate).toISOString().split('T')[0]
          : '',
        gross: gross === '' ? '' : `₹${gross.toLocaleString('en-IN')}`,
        basic: s ? `₹${s.basicSalary.toLocaleString('en-IN')}` : '',
        pf: pfEnrolled ? 'Yes' : 'No',
        esi: this.resolveProfile(row, 'esicIpNumber') ? 'Yes' : 'No',
        uan:
          this.decryptField(row.uanNumber) ??
          this.resolveProfile(row, 'epfoUan') ??
          this.resolveProfile(row, 'esicIpNumber') ??
          '',
      };
      const y = doc.y;
      if (idx % 2 === 1) {
        doc.rect(left, y, tableWidth, rowH).fill('#f1f5f9');
        doc.fillColor('#0f172a');
      }
      let x = left;
      for (const c of cols) {
        doc
          .font(c.align === 'right' ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(7.5)
          .fillColor('#0f172a')
          .text(values[c.key] ?? '', x + 3, y + 4.5, {
            width: c.width - 6,
            ellipsis: true,
            align: c.align ?? 'left',
          });
        x += c.width;
      }
      doc.y = y + rowH;
    });

    doc.end();
    const buffer = await done;
    return {
      buffer,
      filename: `employees-export-${todayFileStamp()}.pdf`,
    };
  }

  private resolveProfile(
    row: ExportEmployeeRow,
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

  // Excel sheet titles: 1-31 chars, no \ / ? * [ ] : — cap at 28 and dedupe.
  private sanitizeSheetTitle(name: string, used: Set<string>): string {
    const base =
      name
        .replace(/[\\/?*[\]:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .substring(0, 28) || 'Sheet';
    let title = base;
    let i = 2;
    while (used.has(title.toLowerCase())) {
      const suffix = ` ${i}`;
      title = base.substring(0, 28 - suffix.length) + suffix;
      i += 1;
    }
    used.add(title.toLowerCase());
    return title;
  }
}
