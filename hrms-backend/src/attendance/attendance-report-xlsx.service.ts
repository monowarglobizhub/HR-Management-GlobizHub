// Monthly Attendance Register (Excel) — CEO requirement, Dec 2026.
//
// Reproduces the customer's own attendance sheet layout
// ("ATTENDANCE - SHEET FOR MONTH OF DECEMBER.xlsx", one sheet per month):
//
//   Row 1   merged company header ("ZN SYNERGIES PVT LTD ... — BRANCH")
//   Row 2   subtitle: "ATTENDANCE REGISTER — {MONTH} {YEAR}"
//   Row 3   SL NO | NAME | per-day DATE headers (each merged across its
//           Time-In/Time-Out pair) | P | A | L | OD
//   Row 4   'Time In' | 'Time Out' pairs under every date
//   Row 5+  one row per employee, values in the customer's free-text style:
//             "9.58AM"  punch time (h.mmAM/PM, tenant timezone)
//             "OD-9.43AM" on-duty / field punch (deputationPoint present)
//             "A" absent, "L" leave (approved LeaveRequest or ON_LEAVE row),
//             "H" half-day, "NA" no record, "OD" on-duty checkout
//   Trail   P / A / L / OD day-count totals
//
// Day bounds use the SAME tenant-timezone convention as attendance.service.ts
// (getTenantDayBounds) so every day lines up exactly with the live register.

import * as ExcelJS from 'exceljs';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

interface DayCell {
  inValue: string;
  outValue: string;
  /** true when the day is a HALF_DAY row (counts 0.5 toward P) */
  halfDay?: boolean;
}

interface RegisterEmployeeRow {
  slNo: number;
  name: string;
  employeeCode: string | null;
  days: DayCell[];
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  odCount: number;
  // Late-coming totals (CEO: "No late coming information is shown") — count of
  // punch rows flagged isLate by the shift-aware pipeline and the summed
  // lateMinutes (measured from shift start, beyond the grace period).
  lateDays: number;
  lateMinutes: number;
  // v3.21.0 Break system — summed totalBreakMinutes across the month's
  // attendance rows (minutes spent on paid/unpaid breaks per the tap system).
  breakMinutes: number;
}

@Injectable()
export class AttendanceReportXlsxService {
  constructor(private readonly prisma: PrismaService) {}

  async generateAttendanceReportWorkbook(
    companyId: string,
    month: number,
    year: number,
    branchId?: string,
    employeeIds?: string[], // v3.23.1 — bulk "export selected" from the register
  ): Promise<Buffer> {
    const [company, timeZone] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { name: true },
      }),
      this.getCompanyTimeZone(companyId),
    ]);
    if (!company) {
      throw new NotFoundException('Company not found.');
    }

    const branch = branchId
      ? await this.prisma.branch.findFirst({
          where: { id: branchId, companyId },
          select: { name: true },
        })
      : null;

    // ---- Month window in the tenant timezone (register convention) ----
    const firstDayRef = new Date(Date.UTC(year, month - 1, 1));
    const { startOfDay: monthStart } = this.getTenantDayBounds(timeZone, firstDayRef);
    const { startOfDay: nextMonthStart } = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(year, month, 1)),
    );
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    // ---- Employees (same active filter as the daily register) ----
    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: { not: 'TERMINATED' },
        ...(branchId ? { branchId } : {}),
        ...(employeeIds?.length ? { id: { in: employeeIds } } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        isFieldStaff: true,
      },
      orderBy: [{ employeeCode: 'asc' }, { firstName: 'asc' }],
    });
    if (employees.length === 0) {
      throw new NotFoundException(
        `No active employees found${branchId ? ' for the selected branch' : ''}.`,
      );
    }

    // ---- Attendance rows for the whole month ----
    const attendanceRows = await this.prisma.attendance.findMany({
      where: {
        companyId,
        date: { gte: monthStart, lt: nextMonthStart },
        employeeId: { in: employees.map((e) => e.id) },
      },
      select: {
        employeeId: true,
        date: true,
        checkInTime: true,
        checkOutTime: true,
        status: true,
        isHalfDay: true,
        isLate: true,
        lateMinutes: true,
        totalBreakMinutes: true,
        isCrossMidnight: true,
        deputationPoint: true,
        fieldApprovalStatus: true,
        verificationMethod: true,
      },
    });

    // Approved leaves overlapping the month (ON_LEAVE fallback for days
    // without an attendance row, exactly like the daily register)
    const approvedLeaves = await this.prisma.leaveRequest.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        startDate: { lt: nextMonthStart },
        endDate: { gte: monthStart },
        employeeId: { in: employees.map((e) => e.id) },
      },
      select: { employeeId: true, startDate: true, endDate: true, type: true },
    });

    // ---- Grid ----
    // employeeId -> day-of-month -> attendance record
    const attByEmpDay = new Map<string, Map<number, (typeof attendanceRows)[number]>>();
    for (const att of attendanceRows) {
      // Day-of-month of `date` as seen on the tenant wall clock
      const dayNum = this.tenantDayOfMonth(att.date, timeZone);
      if (dayNum < 1 || dayNum > daysInMonth) continue; // cross-midnight shift spillover
      let perEmp = attByEmpDay.get(att.employeeId);
      if (!perEmp) {
        perEmp = new Map<number, (typeof attendanceRows)[number]>();
        attByEmpDay.set(att.employeeId, perEmp);
      }
      if (!perEmp.has(dayNum)) perEmp.set(dayNum, att);
    }

    // employeeId -> Set<day> covered by an approved leave
    const leaveDaysByEmp = new Map<string, Set<number>>();
    for (const leave of approvedLeaves) {
      let set = leaveDaysByEmp.get(leave.employeeId);
      if (!set) {
        set = new Set<number>();
        leaveDaysByEmp.set(leave.employeeId, set);
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const { startOfDay, endOfDay } = this.getTenantDayBounds(
          timeZone,
          new Date(Date.UTC(year, month - 1, d)),
        );
        if (leave.startDate <= endOfDay && leave.endDate >= startOfDay) {
          set.add(d);
        }
      }
    }

    const rows: RegisterEmployeeRow[] = employees.map((emp, idx) => {
      const perEmp = attByEmpDay.get(emp.id);
      const leaveDays = leaveDaysByEmp.get(emp.id) || new Set<number>();
      const days: DayCell[] = [];
      let presentCount = 0;
      let absentCount = 0;
      let leaveCount = 0;
      let odCount = 0;
      let lateDays = 0;
      let lateMinutes = 0;
      let breakMinutes = 0;

      // Late totals: every punch row in the month flagged isLate counts once;
      // lateMinutes is summed from shift start beyond the grace period.
      const empAttendance = attendanceRows.filter((a) => a.employeeId === emp.id);
      for (const att of empAttendance) {
        if (att.isLate) {
          lateDays += 1;
          lateMinutes += att.lateMinutes ?? 0;
        }
        breakMinutes += att.totalBreakMinutes ?? 0;
      }

      for (let d = 1; d <= daysInMonth; d++) {
        const cell = this.buildDayCell(perEmp?.get(d), leaveDays.has(d), timeZone);
        days.push(cell);
        if (cell.inValue.startsWith('OD-')) {
          odCount++;
        } else if (cell.halfDay) presentCount += 0.5;
        else if (cell.inValue === 'A') absentCount++;
        else if (cell.inValue === 'L') leaveCount++;
        else if (cell.inValue !== 'NA') presentCount++;
      }

      return {
        slNo: idx + 1,
        name: `${emp.firstName} ${emp.lastName}`.trim(),
        employeeCode: emp.employeeCode,
        days,
        presentCount: Math.floor(presentCount),
        absentCount,
        leaveCount,
        odCount,
        lateDays,
        lateMinutes,
        breakMinutes,
      };
    });

    return this.renderWorkbook(
      (company.name || 'COMPANY').toUpperCase(),
      branch?.name || null,
      MONTH_NAMES[month - 1] || String(month),
      month,
      year,
      daysInMonth,
      rows,
    );
  }

  // ============================================================
  // Cell semantics (customer free-text style)
  // ============================================================
  private buildDayCell(
    att:
      | {
          checkInTime: Date | null;
          checkOutTime: Date | null;
          status: string;
          isHalfDay: boolean;
          deputationPoint: string | null;
          fieldApprovalStatus: string;
        }
      | undefined,
    onApprovedLeave: boolean,
    timeZone: string,
  ): DayCell {
    // No attendance row: approved leave → L, else NA
    if (!att) {
      if (onApprovedLeave) return { inValue: 'L', outValue: 'L' };
      return { inValue: 'NA', outValue: 'NA' };
    }

    const status = (att.status || '').toUpperCase();
    const isOd =
      !!att.deputationPoint ||
      (att.fieldApprovalStatus === 'APPROVED' && !!att.checkInTime);
    const fmtIn = att.checkInTime
      ? this.formatPunchTime(att.checkInTime, timeZone)
      : null;
    const fmtOut = att.checkOutTime
      ? this.formatPunchTime(att.checkOutTime, timeZone)
      : null;

    if (status === 'ABSENT') return { inValue: 'A', outValue: 'A' };
    if (status === 'ON_LEAVE') return { inValue: 'L', outValue: 'L' };
    if (status === 'HALF_DAY' || att.isHalfDay) {
      return { inValue: fmtIn || 'H', outValue: fmtOut || 'H', halfDay: true };
    }
    // On-duty / field punch (customer style: "od-9.43AM" in, "OD" out)
    if (isOd) {
      return {
        inValue: fmtIn ? `OD-${fmtIn}` : 'OD-NA',
        outValue: fmtOut || 'OD',
      };
    }
    if (onApprovedLeave) return { inValue: 'L', outValue: 'L' };
    return {
      inValue: fmtIn || (status === 'LATE' ? 'A' : 'NA'),
      outValue: fmtOut || 'NA',
    };
  }

  // "9.58AM" / "10.00AM" / "12.30PM" / "12.00AM" — h.mmAM/PM on the tenant wall clock
  private formatPunchTime(at: Date, timeZone: string): string {
    let h: number;
    let m: number;
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone || 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(at);
      h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
      m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    } catch {
      h = at.getUTCHours();
      m = at.getUTCMinutes();
    }
    if (h === 24) h = 0;
    const meridian = h >= 12 ? 'PM' : 'AM';
    let h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return `${h12}.${String(m).padStart(2, '0')}${meridian}`;
  }

  // ============================================================
  // Tenant day bounds — SAME math as attendance.service.ts
  // (getTenantDayBounds) so report days match the live register.
  // ============================================================
  private async getCompanyTimeZone(companyId: string): Promise<string> {
    try {
      const settings = await this.prisma.companySettings.findUnique({
        where: { companyId },
        select: { timeZone: true },
      });
      return settings?.timeZone || 'Asia/Kolkata';
    } catch {
      return 'Asia/Kolkata';
    }
  }

  private getTenantDayBounds(
    timeZone: string = 'Asia/Kolkata',
    refDate: Date = new Date(),
  ): { startOfDay: Date; endOfDay: Date } {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const dateStr = formatter.format(refDate);
      const [year, month, day] = dateStr.split('-').map(Number);
      const utcMidnight = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone || 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(utcMidnight);

      const tzH = Number(parts.find((p) => p.type === 'hour')?.value || 0);
      const tzM = Number(parts.find((p) => p.type === 'minute')?.value || 0);

      let offsetHours = tzH;
      if (offsetHours > 12) offsetHours -= 24;
      const offsetMs = (offsetHours * 60 + tzM) * 60 * 1000;

      const startOfDay = new Date(utcMidnight.getTime() - offsetMs);
      const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000 - 1);
      return { startOfDay, endOfDay };
    } catch {
      const startOfDay = new Date(refDate);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(startOfDay);
      endOfDay.setHours(23, 59, 59, 999);
      return { startOfDay, endOfDay };
    }
  }

  /** Calendar day-of-month (1..31) of an instant on the tenant wall clock. */
  private tenantDayOfMonth(at: Date, timeZone: string): number {
    try {
      const dayStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'Asia/Kolkata',
        day: '2-digit',
      }).format(at);
      return Number(dayStr);
    } catch {
      return at.getUTCDate();
    }
  }

  // ============================================================
  // Workbook rendering (customer sheet layout)
  // ============================================================
  private async renderWorkbook(
    companyName: string,
    branchName: string | null,
    monthLabel: string,
    month: number,
    year: number,
    daysInMonth: number,
    rows: RegisterEmployeeRow[],
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'HRMS';
    const sheet = workbook.addWorksheet(
      `${monthLabel.toUpperCase()} ${year}`.slice(0, 31),
      {
        pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      },
    );

    // Columns: A SL NO, B NAME, then 2 per day, then P/A/L/OD, then Late Days/Late Mins/Break
    const firstDayCol = 3;
    const lastDayCol = firstDayCol + daysInMonth * 2 - 1;
    const colP = lastDayCol + 1;
    const colA = colP + 1;
    const colL = colA + 1;
    const colOD = colL + 1;
    const colLateDays = colOD + 1;
    const colLateMins = colLateDays + 1;
    const colBreak = colLateMins + 1; // v3.21.0 — total break minutes (m)
    const lastCol = colBreak;

    sheet.getColumn(1).width = 6; // SL NO
    sheet.getColumn(2).width = 26; // NAME
    for (let c = firstDayCol; c <= lastDayCol; c++) {
      // Wide enough for OD-12.30PM / leave / time strings with zero clipping
      sheet.getColumn(c).width = 11.5;
    }
    for (let c = colP; c <= colOD; c++) {
      sheet.getColumn(c).width = 6.5;
    }
    sheet.getColumn(colLateDays).width = 10; // Late Days
    sheet.getColumn(colLateMins).width = 11; // Late Mins
    sheet.getColumn(colBreak).width = 10; // Break (m)

    // Row 1: company header (customer repeats it across the top)
    sheet.mergeCells(1, 1, 1, lastCol);
    const headerCell = sheet.getCell(1, 1);
    headerCell.value = branchName
      ? `${companyName} — ${branchName.toUpperCase()} BRANCH`
      : companyName;
    headerCell.font = { bold: true, size: 14 };
    headerCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 24;

    // Row 2: subtitle
    sheet.mergeCells(2, 1, 2, lastCol);
    const subtitle = sheet.getCell(2, 1);
    subtitle.value = `ATTENDANCE REGISTER — ${monthLabel.toUpperCase()} ${year}`;
    subtitle.font = { bold: true, size: 11 };
    subtitle.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(2).height = 18;

    // Row 3: SL NO / NAME / per-day dates / trailing totals
    const dateHeaderRow = 3;
    const timeRow = 4;
    sheet.mergeCells(dateHeaderRow, 1, timeRow, 1);
    sheet.getCell(dateHeaderRow, 1).value = 'SL NO';
    sheet.mergeCells(dateHeaderRow, 2, timeRow, 2);
    sheet.getCell(dateHeaderRow, 2).value = 'NAME';
    for (let d = 1; d <= daysInMonth; d++) {
      const c0 = firstDayCol + (d - 1) * 2;
      sheet.mergeCells(dateHeaderRow, c0, dateHeaderRow, c0 + 1);
      const cell = sheet.getCell(dateHeaderRow, c0);
      cell.value = new Date(Date.UTC(year, month - 1, d));
      cell.numFmt = 'dd-mm-yyyy';
    }
    for (const [c, label] of [
      [colP, 'P'],
      [colA, 'A'],
      [colL, 'L'],
      [colOD, 'OD'],
      [colLateDays, 'Late Days'],
      [colLateMins, 'Late Mins'],
      [colBreak, 'Break (m)'],
    ] as [number, string][]) {
      sheet.mergeCells(dateHeaderRow, c, timeRow, c);
      sheet.getCell(dateHeaderRow, c).value = label;
    }

    // Row 4: Time In / Time Out pairs
    for (let d = 1; d <= daysInMonth; d++) {
      const c0 = firstDayCol + (d - 1) * 2;
      sheet.getCell(timeRow, c0).value = 'Time In';
      sheet.getCell(timeRow, c0 + 1).value = 'Time Out';
    }

    // Header styling
    for (let c = 1; c <= lastCol; c++) {
      for (const r of [dateHeaderRow, timeRow]) {
        const cell = sheet.getCell(r, c);
        cell.font = { bold: true, size: 8 };
        cell.alignment = {
          horizontal: 'center',
          vertical: 'middle',
          wrapText: true,
        };
        cell.border = this.thinBorder();
      }
    }
    sheet.getRow(dateHeaderRow).height = 18;
    sheet.getRow(timeRow).height = 16;

    // Data rows
    let dataRow = timeRow + 1;
    for (const row of rows) {
      sheet.getCell(dataRow, 1).value = row.slNo;
      sheet.getCell(dataRow, 2).value = row.name;
      for (let d = 1; d <= daysInMonth; d++) {
        const cell = row.days[d - 1];
        sheet.getCell(dataRow, firstDayCol + (d - 1) * 2).value = cell.inValue;
        sheet.getCell(dataRow, firstDayCol + (d - 1) * 2 + 1).value = cell.outValue;
      }
      sheet.getCell(dataRow, colP).value = row.presentCount;
      sheet.getCell(dataRow, colA).value = row.absentCount;
      sheet.getCell(dataRow, colL).value = row.leaveCount;
      sheet.getCell(dataRow, colOD).value = row.odCount;
      sheet.getCell(dataRow, colLateDays).value = row.lateDays;
      sheet.getCell(dataRow, colLateMins).value = row.lateMinutes;
      sheet.getCell(dataRow, colBreak).value = row.breakMinutes;
      for (let c = 1; c <= lastCol; c++) {
        const cell = sheet.getCell(dataRow, c);
        cell.border = this.thinBorder();
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = {
          size: 9,
          bold: c >= colP, // day-count totals stand out slightly
        };
        if (cell.value === 'A' || cell.value === 'L') {
          cell.font = { size: 9, bold: true };
        }
        // Highlight late-coming figures so they cannot be missed
        if (c === colLateDays && row.lateDays > 0) {
          cell.font = { size: 9, bold: true, color: { argb: 'FFB45309' } };
        }
      }
      sheet.getCell(dataRow, 2).alignment = {
        horizontal: 'left',
        vertical: 'middle',
      };
      dataRow++;
    }

    // Totals row (column sums across all employees)
    const totalRow = dataRow;
    sheet.getCell(totalRow, 2).value = 'Total';
    const sumTrailing = (pick: (r: RegisterEmployeeRow) => number): number =>
      rows.reduce((acc, r) => acc + pick(r), 0);
    sheet.getCell(totalRow, colP).value = sumTrailing((r) => r.presentCount);
    sheet.getCell(totalRow, colA).value = sumTrailing((r) => r.absentCount);
    sheet.getCell(totalRow, colL).value = sumTrailing((r) => r.leaveCount);
    sheet.getCell(totalRow, colOD).value = sumTrailing((r) => r.odCount);
    sheet.getCell(totalRow, colLateDays).value = sumTrailing((r) => r.lateDays);
    sheet.getCell(totalRow, colLateMins).value = sumTrailing((r) => r.lateMinutes);
    sheet.getCell(totalRow, colBreak).value = sumTrailing((r) => r.breakMinutes);
    for (let c = 1; c <= lastCol; c++) {
      const cell = sheet.getCell(totalRow, c);
      cell.border = this.thinBorder();
      cell.font = { bold: true, size: 9 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    // Legend note under the table
    const noteRow = totalRow + 2;
    sheet.mergeCells(noteRow, 1, noteRow, Math.min(lastCol, 20));
    const note = sheet.getCell(noteRow, 1);
    note.value =
      'Legend: punch times h.mmAM/PM · OD- = on-duty / field duty · A = absent · L = leave · H = half-day · NA = no record. ' +
      'P counts full + half present days; A / L / OD are day counts. Late Days / Late Mins count punch rows flagged ' +
      'late vs the shift start (beyond grace) and their summed minutes. Break (m) = total break minutes for the ' +
      'month (v3.21.0 tap-to-break system). Times shown in the company timezone.';
    note.font = { size: 8, italic: true };
    note.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: timeRow }];

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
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
