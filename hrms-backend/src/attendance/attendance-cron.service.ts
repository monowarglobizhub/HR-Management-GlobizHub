import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from './attendance.service';
import { OverrideSource } from '../../generated/prisma/client';

// Fixed title so the shift-start reminder is deduped per employee per day
const SHIFT_REMINDER_TITLE = 'Shift Reminder';

@Injectable()
export class AttendanceCronService {
  private readonly logger = new Logger(AttendanceCronService.name);

  constructor(
    private prisma: PrismaService,
    // v3.37.0 — stale-session sweep reuses the sealing logic on the service.
    private attendanceService: AttendanceService,
  ) {}

  /**
   * Minutes-of-day (0..1439) of an instant as seen on the wall clock in the
   * tenant timezone — shift-start comparisons work no matter which timezone
   * the server itself runs in.
   */
  private getWallClockMinutes(date: Date, timeZone: string): number {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timeZone || 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(date);
      let h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
      const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
      if (h === 24) h = 0; // some ICU versions render midnight as "24"
      return h * 60 + m;
    } catch {
      return date.getUTCHours() * 60 + date.getUTCMinutes();
    }
  }

  // Helper to calculate shift duration in hours
  private getShiftDurationHours(
    startTimeStr: string,
    endTimeStr: string,
    isNightShift: boolean,
  ): number {
    const [startH, startM] = startTimeStr.split(':').map(Number);
    const [endH, endM] = endTimeStr.split(':').map(Number);

    const start = startH + startM / 60;
    let end = endH + endM / 60;

    if (isNightShift || end < start) {
      end += 24; // spans past midnight
    }

    return Math.round((end - start) * 100) / 100;
  }

  /**
   * Helper to compute exact calendar day boundaries in the tenant's configured timezone
   */
  private getTenantDayBounds(
    timeZone: string = 'Asia/Kolkata',
    refDate: Date = new Date(),
  ): { today: Date; endOfDay: Date } {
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

      const today = new Date(utcMidnight.getTime() - offsetMs);
      const endOfDay = new Date(today.getTime() + 24 * 60 * 60 * 1000 - 1);
      return { today, endOfDay };
    } catch {
      // Fallback strictly to IST (Asia/Kolkata), never server-local TZ
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(refDate);
      return {
        today: new Date(`${key}T00:00:00.000+05:30`),
        endOfDay: new Date(`${key}T23:59:59.999+05:30`),
      };
    }
  }

  // v3.37.0 — STALE SESSION SWEEP, nightly at 00:10: any clock-in that was
  // never clocked out (forgotten button, closed tab, early exit) is sealed
  // at the end of ITS OWN day, so nobody wakes up blocked with "already
  // clocked in" from yesterday. The per-punch path (clock-in / my-stats)
  // also self-heals; this cron covers employees who never come back.
  @Cron('10 0 * * *', { timeZone: 'Asia/Kolkata' })
  async handleStaleSessionSweep() {
    try {
      const closed = await this.attendanceService.sweepAllStaleSessions();
      if (closed > 0) {
        this.logger.log(
          `Stale-session sweep closed ${closed} forgotten clock-in(s).`,
        );
      }
    } catch (err: any) {
      this.logger.error(
        `Stale-session sweep failed: ${err?.message}`,
      );
    }
  }

  // This runs automatically every night at 11:59 PM
  @Cron('59 23 * * *', { timeZone: 'Asia/Kolkata' })
  async handleDailyAttendanceCalculation() {
    this.logger.log('Starting daily attendance calculation...');

    // 1. Fetch all active employees
    const employees = await this.prisma.employee.findMany({
      include: { company: { include: { settings: true } } },
    });

    const BATCH_SIZE = 25;
    for (let i = 0; i < employees.length; i += BATCH_SIZE) {
      const batch = employees.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((employee) =>
          this.processSingleEmployeeDailyAttendance(employee).catch((err) => {
            this.logger.error(
              `Error processing daily attendance for employee ${employee.id}: ${err?.message}`,
            );
          }),
        ),
      );

      // Cooperative event-loop yield to keep the main event loop responsive
      await new Promise((resolve) => setImmediate(resolve));
    }

    this.logger.log(
      `Daily attendance calculation completed for ${employees.length} employees.`,
    );
  }

  async processSingleEmployeeDailyAttendance(employee: any) {
    const timeZone = employee.company?.settings?.timeZone || 'Asia/Kolkata';
    const { today, endOfDay } = this.getTenantDayBounds(timeZone, new Date());

    // Find their attendance record for today
    const record = await this.prisma.attendance.findFirst({
      where: {
        employeeId: employee.id,
        date: { gte: today, lte: endOfDay },
      },
    });

    // v3.25.1 — approved "work on holiday" permission: when the employee
    // asked to work on this holiday / weekly-off and management approved,
    // the day is treated as a WORKING day (normal present/absent/half-day
    // rules instead of the HOLIDAY / WEEK-OFF skip).
    const holidayWorkApproved = await this.prisma.attendanceCorrection
      .findFirst({
        where: {
          employeeId: employee.id,
          status: 'APPROVED',
          type: 'HOLIDAY_WORK',
          date: { gte: today, lte: endOfDay },
        },
        select: { id: true },
      })
      .catch(() => null);

    // Check if employee has a shift transfer override (meaning they gave their shift away)
    const override = await this.prisma.shiftAssignmentOverride.findFirst({
      where: {
        employeeId: employee.id,
        date: today,
        status: 'ACTIVE',
      },
    });

    // 2. Mark SHIFT_GIVEN if they gave their shift away and didn't clock in
    if (
      !record &&
      override &&
      override.overrideShiftId === null &&
      override.source === OverrideSource.SHIFT_SWAP
    ) {
      await this.prisma.attendance.create({
        data: {
          employeeId: employee.id,
          companyId: employee.companyId,
          date: today,
          status: 'SHIFT_GIVEN',
          workingHours: 0,
          overtimeHours: 0,
          shiftId: override.originalShiftId,
          shiftSwapRequestId: override.relatedSwapRequestId,
        },
      });
      return;
    }

    // 3. Handle employees with no attendance record today
    if (!record) {
      // A. Check if employee has a scheduled day off for today
      const schedule = await this.prisma.schedule.findFirst({
        where: { employeeId: employee.id, date: { gte: today, lte: endOfDay } },
      });
      if (schedule && schedule.shiftId === null && !holidayWorkApproved) {
        this.logger.log(
          `Skipping absent marking for employee ${employee.id}: Scheduled Day Off.`,
        );
        return;
      }

      // B. Check Company Working Days in the TENANT timezone (NOT server UTC!
      // On UTC servers 00:00 IST is the previous day 18:30 UTC, so getDay()
      // returned SATURDAY instead of SUNDAY and marked Sunday as ABSENT).
      const tenantTz = employee.company.settings?.timeZone || 'Asia/Kolkata';
      const todayDayName = new Intl.DateTimeFormat('en-US', {
        timeZone: tenantTz,
        weekday: 'long',
      })
        .format(new Date(today.getTime() + 12 * 3600_000))
        .toUpperCase();
      const workingDays = employee.company.settings?.workingDays;
      // Case-insensitive: legacy settings rows may store Title-case day names
      const normalizedWorkingDays = Array.isArray(workingDays)
        ? workingDays.map((d) => String(d).toUpperCase())
        : [];
      if (
        normalizedWorkingDays.length > 0 &&
        !normalizedWorkingDays.includes(todayDayName) &&
        !holidayWorkApproved
      ) {
        this.logger.log(
          `Skipping absent marking for employee ${employee.id}: Non-working day (${todayDayName}).`,
        );
        return;
      }

      // C. Check Official Company / Branch Holiday (branch-scoped!)
      const empBranchId =
        (employee as any).branchId || (employee as any).department?.branchId || null;
      const holiday = await this.prisma.holiday.findFirst({
        where: {
          companyId: employee.companyId,
          date: { gte: today, lte: endOfDay },
          OR: empBranchId
            ? [{ branchId: null }, { branchId: empBranchId }]
            : [{ branchId: null }],
        },
      });
      if (holiday && !holidayWorkApproved) {
        this.logger.log(
          `Skipping absent marking for employee ${employee.id}: Public/Company Holiday (${holiday.name}).`,
        );
        return;
      }

      // D. Check Approved Leave Request
      const approvedLeave = await this.prisma.leaveRequest.findFirst({
        where: {
          employeeId: employee.id,
          status: 'APPROVED',
          startDate: { lte: endOfDay },
          endDate: { gte: today },
        },
      });
      if (approvedLeave) {
        this.logger.log(
          `Marking ON_LEAVE for employee ${employee.id}: Approved Leave (${approvedLeave.type}).`,
        );
        await this.prisma.attendance.create({
          data: {
            employeeId: employee.id,
            companyId: employee.companyId,
            date: today,
            status: 'ON_LEAVE',
            workingHours: 0,
            overtimeHours: 0,
          },
        });
        return;
      }

      // E. True unexcused absence on a working day
      await this.prisma.attendance.create({
        data: {
          employeeId: employee.id,
          companyId: employee.companyId,
          date: today,
          status: 'ABSENT',
          workingHours: 0,
          overtimeHours: 0,
        },
      });
      return;
    }

    // 4. If they have a record, calculate Late Status, Working Hours, and Overtime
    let shift: any = null;
    if (record.shiftId) {
      shift = await this.prisma.shift.findUnique({
        where: { id: record.shiftId },
      });
    } else {
      const schedule = await this.prisma.schedule.findFirst({
        where: { employeeId: employee.id, date: { gte: today, lte: endOfDay } },
        include: { shift: true },
      });
      shift = schedule?.shift || null;
    }

    const shiftStartTimeStr =
      shift?.startTime || employee.company.settings?.officeStartTime || '09:00';
    const shiftEndTimeStr =
      shift?.endTime || employee.company.settings?.officeEndTime || '18:00';
    const [startH, startM] = shiftStartTimeStr.split(':').map(Number);
    const [endH, endM] = shiftEndTimeStr.split(':').map(Number);
    const isNight =
      record.isCrossMidnight || shift?.isNightShift || endH < startH;
    const grace = employee.company.settings?.gracePeriodMinutes ?? 15;

    // Cross-midnight protection
    if (!record.checkOutTime && isNight) {
      this.logger.log(
        `Skipping midnight auto-checkout for employee ${employee.id}: Active night shift in progress.`,
      );
      return;
    }

    let finalStatus = record.status;
    let totalHours = 0;
    let overtimeHours = 0;
    let isLate = false;
    let lateMinutes: number | null = null;

    // v3.21.0: tenant-TZ shift end. `today` is the tenant day-start instant
    // (getTenantDayBounds), so shift end = day start + shift minutes. The old
    // code used server-local setHours() which put the auto-checkout at the
    // wrong instant whenever the server TZ differed from the tenant TZ.
    const defaultCheckOut = new Date(
      today.getTime() + (endH * 60 + endM) * 60 * 1000,
    );
    if (isNight) {
      defaultCheckOut.setDate(defaultCheckOut.getDate() + 1);
    }

    const checkOutTime = record.checkOutTime || defaultCheckOut;

    // v3.21.0 Break system: close an open break at the auto-checkout instant
    // (endedBy SYSTEM) so its minutes count, then subtract ALL closed break
    // minutes from the day's worked hours (session hours include breaks).
    const openBreak = await this.prisma.attendanceBreak.findFirst({
      where: { attendanceId: record.id, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    if (openBreak) {
      await this.prisma.attendanceBreak.update({
        where: { id: openBreak.id },
        data: {
          endedAt: checkOutTime,
          minutes: Math.max(
            1,
            Math.round(
              (checkOutTime.getTime() - openBreak.startedAt.getTime()) / 60000,
            ),
          ),
          endedBy: 'SYSTEM',
        },
      });
    }
    const closedBreakAgg = await this.prisma.attendanceBreak.aggregate({
      where: { attendanceId: record.id, endedAt: { not: null } },
      _sum: { minutes: true },
    });
    const totalBreakMinutes = closedBreakAgg._sum.minutes || 0;

    const sessions = await this.prisma.attendanceSession.findMany({
      where: { attendanceId: record.id },
    });

    if (sessions.length > 0) {
      const sumSessionHours = sessions.reduce(
        (sum, s) => sum + (s.workingHours || 0),
        0,
      );
      totalHours = Math.round(sumSessionHours * 100) / 100;
    } else if (record.checkInTime) {
      const diffMs = checkOutTime.getTime() - record.checkInTime.getTime();
      totalHours = Math.round((diffMs / (1000 * 60 * 60)) * 100) / 100;
    }

    const minFullDay = employee.company.settings?.minimumHoursForFullDay ?? 8.0;
    let isHalfDay = false;

    // v3.21.0: worked hours are NET of breaks.
    if (totalBreakMinutes > 0) {
      totalHours = Math.max(
        0,
        Math.round((totalHours - totalBreakMinutes / 60) * 100) / 100,
      );
    }

    if (record.checkInTime) {
      // Late determination on the WALL-CLOCK time of the check-in in the
      // tenant timezone (same rule as the live clock-in and admin manual
      // pipelines): check-in after shift/office start + grace is late.
      // lateMinutes is measured from the start time itself.
      const [lateStartH, lateStartM] = shiftStartTimeStr
        .split(':')
        .map(Number);
      const shiftStartMinutes = lateStartH * 60 + lateStartM;
      const checkInMinutes = this.getWallClockMinutes(
        record.checkInTime,
        timeZone,
      );
      if (checkInMinutes > shiftStartMinutes + grace) {
        isLate = true;
        lateMinutes = Math.max(1, checkInMinutes - shiftStartMinutes);
      }

      // FIELD / DEPUTATION: a punch awaiting HR / Dept-Head approval (or one
      // that was rejected) must never be promoted to PRESENT/LATE by the
      // nightly calculation. Hours and late flags are still accumulated so
      // the approver sees the worked time; the approval decision recomputes
      // the final status exactly like a normal clock-in.
      const fieldApprovalGated =
        record.fieldApprovalStatus === 'PENDING' ||
        record.fieldApprovalStatus === 'REJECTED';

      if (fieldApprovalGated) {
        finalStatus = record.status;
        isHalfDay = false;
      } else if (record.shiftSwapRequestId) {
        finalStatus = 'PROXY_SHIFT_SWAP';
      } else if (totalHours > 0 && totalHours < minFullDay) {
        finalStatus = 'HALF_DAY';
        isHalfDay = true;
      } else {
        finalStatus = isLate ? 'LATE' : 'PRESENT';
        isHalfDay = false;
      }

      const shiftDuration = this.getShiftDurationHours(
        shiftStartTimeStr,
        shiftEndTimeStr,
        isNight,
      );
      if (totalHours > shiftDuration) {
        const extra = totalHours - shiftDuration;
        if (record.shiftSwapRequestId) {
          const otIncludesSwap =
            employee.company.settings?.overtimeIncludesShiftSwaps ?? false;
          overtimeHours = otIncludesSwap ? extra : 0;
        } else {
          overtimeHours = extra;
        }
      }
    }

    await this.prisma.attendance.update({
      where: { id: record.id },
      data: {
        status: finalStatus,
        workingHours: totalHours,
        overtimeHours,
        isLate,
        lateMinutes,
        isHalfDay,
        totalBreakMinutes,
        checkOutTime: record.checkOutTime ? record.checkOutTime : checkOutTime,
      },
    });
  }

  // ==========================================
  // SHIFT-START REMINDERS — every 10 minutes.
  // For each employee with a shift assigned for "today" in their tenant
  // timezone (Schedule row, adjusted by any active ShiftAssignmentOverride),
  // fires an in-app reminder when the shift starts within the employee's
  // configured reminder window (shiftReminderMinutes, default 15).
  // Deduped: one reminder per employee per tenant day (fixed title).
  // ==========================================
  // v3.40.6 — shift-end overtime auto-close, every 10 minutes: ends every
  // open, unacknowledged session whose shift ended ≥10 minutes ago.
  @Cron('*/10 * * * *', { timeZone: 'Asia/Kolkata' })
  async handleOvertimeAutoEnd() {
    try {
      const ended = await this.attendanceService.sweepUnacknowledgedOvertime();
      if (ended > 0) {
        console.log(
          `[attendance-cron] auto-ended ${ended} unacknowledged overtime session(s)`,
        );
      }
    } catch (err: any) {
      console.warn(
        `[attendance-cron] overtime auto-end sweep failed: ${err?.message}`,
      );
    }
  }

  // v3.42.6 — auto clock-out at shift end (company setting can disable it)
  @Cron('*/5 * * * *', { timeZone: 'Asia/Kolkata' })
  async handleAutoClockOut() {
    try {
      const closed = await this.attendanceService.sweepAutoClockOuts();
      if (closed > 0) {
        console.log(
          `[attendance-cron] auto clocked out ${closed} forgotten session(s) at shift end`,
        );
      }
    } catch (err: any) {
      console.warn(
        `[attendance-cron] auto clock-out sweep failed: ${err?.message}`,
      );
    }
  }

  @Cron('*/10 * * * *', { timeZone: 'Asia/Kolkata' })
  async handleShiftStartReminders() {
    try {
      const companies = await this.prisma.company.findMany({
        include: { settings: true },
      });

      for (const company of companies) {
        const timeZone = company.settings?.timeZone || 'Asia/Kolkata';
        const { today, endOfDay } = this.getTenantDayBounds(
          timeZone,
          new Date(),
        );
        const nowMinutes = this.getWallClockMinutes(new Date(), timeZone);

        const schedules = await this.prisma.schedule.findMany({
          where: {
            companyId: company.id,
            date: { gte: today, lte: endOfDay },
            isDayOff: false,
            shiftId: { not: null },
            employee: { employmentStatus: { not: 'TERMINATED' } },
          },
          include: {
            shift: true,
            employee: { select: { id: true, shiftReminderMinutes: true } },
          },
        });
        if (schedules.length === 0) continue;

        // Active overrides can replace (or remove) the scheduled shift:
        // overrideShiftId === null means the employee gave the shift away.
        const overrides = await this.prisma.shiftAssignmentOverride.findMany({
          where: { companyId: company.id, date: today, status: 'ACTIVE' },
          select: { employeeId: true, overrideShiftId: true },
        });
        const overrideMap = new Map(
          overrides.map((o) => [o.employeeId, o.overrideShiftId]),
        );

        for (const schedule of schedules) {
          const employee = schedule.employee;
          if (!employee) continue;

          const overrideShiftId = overrideMap.get(employee.id);
          if (overrideShiftId === null) continue;
          const shiftId = overrideShiftId || schedule.shiftId;
          if (!shiftId) continue;

          const shift =
            shiftId === schedule.shift?.id
              ? schedule.shift
              : await this.prisma.shift.findUnique({
                  where: { id: shiftId },
                });
          if (!shift?.startTime) continue;

          const reminderMinutes = employee.shiftReminderMinutes ?? 15;
          const [startH, startM] = shift.startTime.split(':').map(Number);
          const minutesUntil = startH * 60 + startM - nowMinutes;
          if (minutesUntil <= 0 || minutesUntil > reminderMinutes) continue;

          // Dedupe: skip if a reminder was already created for this employee
          // today (same employee + same title, since tenant-day start).
          const alreadySent = await this.prisma.notification.findFirst({
            where: {
              userId: employee.id,
              title: SHIFT_REMINDER_TITLE,
              createdAt: { gte: today },
            },
            select: { id: true },
          });
          if (alreadySent) continue;

          await this.prisma.notification.create({
            data: {
              companyId: company.id,
              userId: employee.id,
              title: SHIFT_REMINDER_TITLE,
              message: `⏰ Your shift ${shift.name} starts in ${minutesUntil} min (starts at ${shift.startTime}).`,
              type: 'ATTENDANCE',
            },
          });
        }
      }
    } catch (err: any) {
      this.logger.error(`Shift-start reminder sweep failed: ${err?.message}`);
    }
  }
}
