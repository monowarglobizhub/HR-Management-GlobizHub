import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { AuditService } from '../audit/audit.service';
import { ClockInDto, ClockOutDto } from './dto/clock-in.dto';

/** Roles allowed to list/decide field attendance approvals (company-wide). */
export const FIELD_APPROVAL_FULL_ACCESS_ROLES = [
  'HR_HEAD',
  'SUPER_ADMIN',
  'OWNER',
];

@Injectable()
export class AttendanceService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
    private audit: AuditService,
  ) {}

  // The Haversine Formula to calculate distance in meters
  private calculateDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371e3; // Earth's radius in meters

    const toRadians = (degrees: number) => degrees * (Math.PI / 180);

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  /**
   * Calculates the exact UTC date range for a calendar day in the tenant's configured timezone.
   */
  getTenantDayBounds(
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

  async getCompanyTimeZone(companyId: string): Promise<string> {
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

  /**
   * Minutes-of-day (0..1439) of an instant as seen on the wall clock in the
   * tenant timezone — lets shift-start comparisons work no matter which
   * timezone the server itself runs in.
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

  /** YYYY-MM-DD of an instant in the tenant timezone. */
  private formatTenantDate(date: Date, timeZone: string): string {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return date.toISOString().split('T')[0];
    }
  }

  /** HH:MM of an instant in the tenant timezone. */
  private formatTenantTime(date: Date, timeZone: string): string {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timeZone || 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(date);
      const h = (parts.find((p) => p.type === 'hour')?.value ?? '00').padStart(
        2,
        '0',
      );
      const m = (parts.find((p) => p.type === 'minute')?.value ?? '00').padStart(
        2,
        '0',
      );
      return `${h === '24' ? '00' : h}:${m}`;
    } catch {
      return '--:--';
    }
  }

  /**
   * Late-arrival determination shared by the live clock-in pipeline and the
   * admin/manual pipeline: compares the check-in WALL-CLOCK time (in the
   * tenant timezone) against the shift/office start time plus the company
   * grace period. `lateMinutes` is measured from the start time itself (so it
   * includes the grace window) — this is the number quoted in notifications
   * and reports ("{lateMinutes} min late").
   */
  private computeLateArrival(
    checkInAt: Date,
    startTimeStr: string,
    timeZone: string,
    graceMinutes: number,
  ): { isLate: boolean; lateMinutes: number | null } {
    const match = /^(\d{1,2}):(\d{2})$/.exec((startTimeStr || '').trim());
    if (!match) return { isLate: false, lateMinutes: null };
    const startMinutes = Number(match[1]) * 60 + Number(match[2]);
    const checkInMinutes = this.getWallClockMinutes(checkInAt, timeZone);
    const isLate = checkInMinutes > startMinutes + graceMinutes;
    return {
      isLate,
      lateMinutes: isLate ? Math.max(1, checkInMinutes - startMinutes) : null,
    };
  }

  // v3.24.0 — ONE definition of "has an open clock-in session": any unclosed
  // attendance row in the last 28h (cross-midnight shifts included). Used by
  // clockIn and my-stats so the widget can never disagree with the backend
  // about whether the employee is clocked in.
  // v3.37.0 — an open session can only belong to TODAY: clockIn / my-stats
  // run closeStaleSessions first, so a forgotten clock-out from yesterday
  // (closed tab, missed button, left early) can never block the next day's
  // punch again. It used to hold the button hostage for up to 28 hours.
  private async findOpenSession(employeeId: string, companyId: string) {
    const twentyEightHoursAgo = new Date(Date.now() - 28 * 60 * 60 * 1000);
    return this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        checkOutTime: null,
        createdAt: { gte: twentyEightHoursAgo },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * v3.37.0 — stale-session auto-close.
   *
   * Closes every unclosed attendance row of ONE employee whose attendance
   * date is before `todayStart` (the current tenant day). An employee who
   * never clocked out yesterday (closed the tab, forgot, left early) is
   * treated as checked out at the end of THAT day — the hours are counted,
   * the session is sealed, and today's clock-in proceeds normally. Active
   * cross-midnight night shifts (started yesterday, still inside their
   * shift window + 1h grace) are left untouched.
   *
   * Called from clockIn and my-stats so both the punch and the widget
   * self-heal. The nightly cron sweeps all employees via
   * sweepAllStaleSessions().
   */
  async closeStaleSessions(
    employeeId: string,
    companyId: string,
    todayStart: Date,
  ) {
    const now = new Date();
    const staleRecords = await this.prisma.attendance.findMany({
      where: {
        employeeId,
        companyId,
        checkOutTime: null,
        // v3.40.4 — stale is defined by TIME, not by the date column: a
        // record whose CHECK-IN happened before today is a previous day's
        // session even if its `date` column was bumped to today by a
        // cross-midnight split. Without the checkInTime arm, yesterday's
        // forgotten punch could still hold today's clock-in hostage
        // ("already clocked in") whenever the date column drifted.
        OR: [
          { date: { lt: todayStart } },
          { checkInTime: { lt: todayStart } },
        ],
      },
      include: {
        shift: true,
        sessions: { orderBy: { sessionIndex: 'asc' } },
      },
    });

    let closed = 0;
    for (const rec of staleRecords) {
      // Night shift crossing midnight that is still inside its expected
      // window (check-in + shift duration + 1h grace): keep it open — the
      // employee is genuinely still on shift.
      if (rec.isCrossMidnight && rec.shift) {
        const [sh, sm] = rec.shift.startTime.split(':').map(Number);
        const [eh, em] = rec.shift.endTime.split(':').map(Number);
        const startH = sh + sm / 60;
        let endH = eh + em / 60;
        if (rec.shift.isNightShift || endH < startH) endH += 24;
        const durationH = endH - startH;
        const expectedEnd = new Date(
          (rec.checkInTime?.getTime() ?? rec.date.getTime()) +
            durationH * 3600_000 +
            60 * 60_000, // grace
        );
        if (now < expectedEnd) continue;
      }
      await this.sealStaleRecord(rec);
      closed++;
    }
    return closed;
  }

  /**
   * v3.37.0 — nightly sweep (cron): close stale open sessions for EVERY
   * employee of every company, so the database self-heals even for people
   * who never open the app again that week.
   */
  async sweepAllStaleSessions(): Promise<number> {
    const companies = await this.prisma.company.findMany({
      select: { id: true },
    });
    let totalClosed = 0;
    for (const company of companies) {
      const timeZone = await this.getCompanyTimeZone(company.id);
      const { startOfDay: todayStart } = this.getTenantDayBounds(
        timeZone,
        new Date(),
      );
      const stale = await this.prisma.attendance.findMany({
        where: {
          companyId: company.id,
          checkOutTime: null,
          // v3.40.4 — mirror the time-based rule (see closeStaleSessions)
          OR: [
            { date: { lt: todayStart } },
            { checkInTime: { lt: todayStart } },
          ],
        },
        select: { employeeId: true, date: true },
      });
      const employeeIds = [...new Set(stale.map((r) => r.employeeId))];
      for (const employeeId of employeeIds) {
        try {
          totalClosed += await this.closeStaleSessions(
            employeeId,
            company.id,
            todayStart,
          );
        } catch (err: any) {
          console.warn(
            `[attendance] stale-session sweep failed for employee ${employeeId}: ${err?.message}`,
          );
        }
      }
    }
    return totalClosed;
  }

  /** Seal one stale record: close its open sessions/breaks at that day's end. */
  private async sealStaleRecord(rec: any) {
    const timeZone = await this.getCompanyTimeZone(rec.companyId);
    // v3.40.4 — seal at the day the session actually STARTED. When the
    // date column drifted (cross-midnight row carrying today's date),
    // rec.date would seal at TODAY's end and grossly inflate the hours.
    const checkInDay =
      rec.checkInTime && rec.checkInTime < rec.date ? rec.checkInTime : rec.date;
    const { endOfDay: recordDayEnd } = this.getTenantDayBounds(
      timeZone,
      checkInDay,
    );
    // Cross-midnight sessions run PAST the check-in day's end — don't cut
    // them off at 23:59. Seal at the shift's expected end (check-in +
    // shift duration, grace excluded) when the shift is known, otherwise a
    // full day later; always capped at now so the seal can't land in the
    // future.
    let sealAt = recordDayEnd;
    if (rec.isCrossMidnight) {
      let durationMs = 24 * 3600_000;
      if (rec.shift?.startTime && rec.shift?.endTime) {
        const [sh, sm] = String(rec.shift.startTime).split(':').map(Number);
        const [eh, em] = String(rec.shift.endTime).split(':').map(Number);
        const startH = sh + sm / 60;
        let endH = eh + em / 60;
        if (rec.shift.isNightShift || endH < startH) endH += 24;
        durationMs = Math.max(1, endH - startH) * 3600_000;
      }
      const startAt = rec.checkInTime ?? checkInDay;
      sealAt = new Date(Math.min(startAt.getTime() + durationMs, Date.now()));
      if (sealAt < recordDayEnd) sealAt = recordDayEnd;
    }

    // Close the open session(s): a session ends when the next one starts,
    // the last one at the record's day end.
    const openSessions = (rec.sessions || []).filter((s: any) => !s.checkOutTime);
    for (let i = 0; i < openSessions.length; i++) {
      const s = openSessions[i];
      const next = openSessions[i + 1];
      const endAt = next ? next.checkInTime : recordDayEnd;
      const hours =
        Math.round(
          ((endAt.getTime() - s.checkInTime.getTime()) / (1000 * 60 * 60)) *
            100,
        ) / 100;
      await this.prisma.attendanceSession.update({
        where: { id: s.id },
        data: { checkOutTime: endAt, workingHours: Math.max(0, hours) },
      });
    }

    // Close any open break the same way (endedBy SYSTEM, like clock-out).
    const openBreak = await this.prisma.attendanceBreak.findFirst({
      where: { attendanceId: rec.id, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    let totalBreakMinutes = rec.totalBreakMinutes ?? 0;
    if (openBreak) {
      const minutes = Math.max(
        1,
        Math.round((sealAt.getTime() - openBreak.startedAt.getTime()) / 60000),
      );
      await this.prisma.attendanceBreak.update({
        where: { id: openBreak.id },
        data: { endedAt: recordDayEnd, minutes, endedBy: 'SYSTEM' },
      });
      totalBreakMinutes += minutes;
    }

    const allSessions = await this.prisma.attendanceSession.findMany({
      where: { attendanceId: rec.id },
      select: { workingHours: true },
    });
    let totalWorkingHours = allSessions.reduce(
      (acc, s) => acc + (s.workingHours || 0),
      0,
    );
    totalWorkingHours = Math.max(
      0,
      Math.round(totalWorkingHours * 100) / 100 -
        totalBreakMinutes / 60,
    );
    totalWorkingHours = Math.round(totalWorkingHours * 100) / 100;

    // Status is intentionally left as-is: the daily cron already evaluated
    // that day, and silently flipping a forgotten punch to HALF_DAY could
    // wrongly penalize someone. Only the clock is sealed.
    await this.prisma.attendance.update({
      where: { id: rec.id },
      data: {
        checkOutTime: recordDayEnd,
        workingHours: totalWorkingHours,
        totalBreakMinutes,
      },
    });

    await this.writeAuditTrail({
      employeeId: rec.employeeId,
      date: rec.date,
      attendanceId: rec.id,
      checkIn: rec.checkInTime,
      checkOut: rec.checkOutTime,
      reason: 'Auto-closed: clock-out was never recorded (stale session from a previous day).',
      adminId: rec.employeeId,
      note: 'Session sealed automatically at day end',
    }).catch(() => undefined);
  }

  /**
   * v3.40.6 — was there an APPROVED timing request of one of `types` for
   * the tenant day containing `refDate`? Drives the "approved = excused,
   * no salary deduction" rule for late arrivals, early leaves and
   * out-permissions.
   */
  private async hasApprovedTimingRequest(
    companyId: string,
    employeeId: string,
    refDate: Date,
    types: string[],
  ): Promise<boolean> {
    const timeZone = await this.getCompanyTimeZone(companyId);
    const { startOfDay, endOfDay } = this.getTenantDayBounds(timeZone, refDate);
    const hit = await this.prisma.attendanceCorrection.findFirst({
      // NOTE: AttendanceCorrection has no companyId column — employeeId is
      // globally unique so the company scope holds implicitly.
      where: {
        employeeId,
        status: 'APPROVED',
        type: { in: types },
        date: { gte: startOfDay, lte: endOfDay },
      },
      select: { id: true },
    });
    return !!hit;
  }

  /**
   * v3.40.6 — the instant the shift ends for an open attendance record:
   * the assigned shift's end time placed on the check-in's tenant-local
   * calendar day (night shifts end the following day). Null when no shift
   * is linked — the prompt/auto-end then never fires (no expectation).
   */
  private computeShiftEndInstant(
    record: {
      shift?: { startTime: string; endTime: string; isNightShift?: boolean } | null;
      checkInTime: Date | null;
    },
    timeZone: string,
  ): Date | null {
    if (!record.shift || !record.checkInTime) return null;
    const [startH, startM] = String(record.shift.startTime)
      .split(':')
      .map(Number);
    const [endH, endM] = String(record.shift.endTime).split(':').map(Number);
    const startMinutes = startH * 60 + startM;
    let endMinutes = endH * 60 + endM;
    const crossesMidnight =
      record.shift.isNightShift || endMinutes <= startMinutes;
    if (crossesMidnight) endMinutes += 24 * 60;
    const parts = this.getTenantDateParts(record.checkInTime, timeZone);
    const offsetMs = this.getTenantUtcOffsetMs(record.checkInTime, timeZone);
    return new Date(
      new Date(
        Date.UTC(
          parts.year,
          parts.month - 1,
          parts.day,
          Math.floor(endMinutes / 60),
          endMinutes % 60,
          0,
        ),
      ).getTime() - offsetMs,
    );
  }

  async clockIn(
    employeeId: string,
    companyId: string,
    dto: ClockInDto,
    userIp: string,
  ) {
    const now = new Date();

    // 1. Fetch Company Settings & Tenant Timezone
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });

    if (!settings) {
      throw new BadRequestException('Company settings not configured.');
    }

    // FIELD-STAFF EXEMPTION + BRANCH-WISE LOCATION: resolve which branch the
    // employee is marking attendance at — explicit dto.branchId (validated)
    // first, otherwise the branch of the employee's department. The branch
    // geofence (lat/lng/radius) takes precedence over the single company-wide
    // office location.
    const employeeRecord = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        isFieldStaff: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        department: { select: { branchId: true, headId: true, name: true } },
      },
    });
    // Field staff may clock in from anywhere when the company opts in —
    // the radius/distance check is bypassed entirely (coordinates are
    // still captured and stored).
    const fieldStaffExempt =
      settings.fieldStaffUnrestricted === true &&
      employeeRecord?.isFieldStaff === true;

    // FIELD / DEPUTATION ATTENDANCE: an employee is clocking in "from the
    // field" when they are flagged as field staff OR when they have an
    // active outsource (deputation) placement at a client. Such clock-ins
    // are captured with their GPS location but do NOT count as present
    // until an HR Head / Department Head approves them.
    const activePlacement = await this.prisma.outsourcePlacement.findFirst({
      where: {
        employeeId,
        companyId,
        status: 'ACTIVE',
        OR: [{ endDate: null }, { endDate: { gte: now } }],
      },
      include: {
        client: { select: { id: true, name: true, address: true } },
      },
      orderBy: { startDate: 'desc' },
    });
    const isFieldClockIn =
      employeeRecord?.isFieldStaff === true || !!activePlacement;
    // Deputation point label: explicit dto value wins, else the placement's
    // client name (with the client's address as extra context when present).
    const deputationPointLabel =
      dto.deputationPoint?.trim() ||
      (activePlacement
        ? [
            activePlacement.client?.name,
            activePlacement.roleAtClient
              ? `(${activePlacement.roleAtClient})`
              : null,
          ]
            .filter(Boolean)
            .join(' ')
        : null);

    let branch: {
      id: string;
      name: string;
      latitude: number | null;
      longitude: number | null;
      allowedRadiusMeters: number | null;
      wifiSsids: string[];
      officeIpAddress: string | null;
      isIpRestrictionOn: boolean | null;
    } | null = null;
    if (dto.branchId) {
      branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, companyId },
        select: {
          id: true, name: true, latitude: true, longitude: true,
          allowedRadiusMeters: true,
          wifiSsids: true, officeIpAddress: true, isIpRestrictionOn: true,
        },
      });
      if (!branch) {
        throw new BadRequestException('Selected branch does not exist in your organization.');
      }
    } else {
      const deptBranchId = employeeRecord?.department?.branchId;
      if (deptBranchId) {
        branch = await this.prisma.branch.findUnique({
          where: { id: deptBranchId },
          select: {
            id: true, name: true, latitude: true, longitude: true,
            allowedRadiusMeters: true,
            wifiSsids: true, officeIpAddress: true, isIpRestrictionOn: true,
          },
        });
      }
    }

    // v3.9.9: effective NETWORK policy — a branch with its own WiFi SSIDs /
    // office IP / IP-restriction flag overrides the company-wide settings for
    // punches at that branch; unset values fall back to company settings.
    const effectiveIpRestriction =
      branch?.isIpRestrictionOn ?? settings.isIpRestrictionOn;
    const effectiveIpAddresses = [
      ...(branch?.officeIpAddress ? [branch.officeIpAddress] : []),
      ...(branch?.wifiSsids?.length ? branch.wifiSsids : []),
      ...(!branch?.officeIpAddress && !branch?.wifiSsids?.length && settings.officeIpAddress
        ? [settings.officeIpAddress]
        : []),
    ].filter((ip) => !!ip);

    const { startOfDay: today, endOfDay } = this.getTenantDayBounds(
      settings.timeZone || 'Asia/Kolkata',
      now,
    );

    // v3.37.0 — seal any forgotten clock-out from a PREVIOUS day first: an
    // open session can only belong to today. Then the 28h rule still guards
    // a genuinely active session (today's punch, cross-midnight shifts).
    await this.closeStaleSessions(employeeId, companyId, today);

    // 1b. Same rule the widget uses (v3.24.0): any unclosed session in 28h.
    const unclosedRecord = await this.findOpenSession(employeeId, companyId);

    if (unclosedRecord) {
      throw new BadRequestException(
        'You are already clocked in. Please clock out first before starting a new session.',
      );
    }

    let isVerified = false;
    let verificationMethod = 'NONE';

    // 3. Verification Method A: Geolocation
    // Branch geofence (per-branch latitude/longitude/radius) wins over the
    // company-wide office coordinates when the branch has a location set.
    const gpsTargetLat = branch?.latitude ?? settings.officeLatitude;
    const gpsTargetLng = branch?.longitude ?? settings.officeLongitude;
    const gpsRadius = branch?.allowedRadiusMeters ?? settings.allowedRadiusMeters;

    // FIELD / DEPUTATION: distance of the punch from the expected point
    // (the branch geofence center, falling back to the company office).
    // When neither the branch nor the company has coordinates (and the
    // placement does not provide one), no reference point exists —
    // distanceFromExpected stays null and no distance check is applied,
    // but the punch still requires HR/Dept-Head approval.
    let distanceFromExpected: number | null = null;
    if (
      dto.latitude != null &&
      dto.longitude != null &&
      gpsTargetLat != null &&
      gpsTargetLng != null
    ) {
      distanceFromExpected = Math.round(
        this.calculateDistance(gpsTargetLat, gpsTargetLng, dto.latitude, dto.longitude),
      );
    }

    if (
      fieldStaffExempt &&
      settings.enableGps &&
      dto.latitude &&
      dto.longitude
    ) {
      // Field-staff exemption: accept any coordinates, no radius check.
      // The captured coordinates are stored on the record as usual.
      isVerified = true;
      verificationMethod = 'GPS';
    } else if (
      settings.enableGps &&
      gpsTargetLat &&
      gpsTargetLng &&
      dto.latitude &&
      dto.longitude
    ) {
      const distanceMeters = this.calculateDistance(
        gpsTargetLat,
        gpsTargetLng,
        dto.latitude,
        dto.longitude,
      );

      if (distanceMeters <= gpsRadius) {
        isVerified = true;
        verificationMethod = 'GPS';
      }
    }

    // 4. Verification Method B: Network IP/WiFi (branch policy overrides
    // the company-wide office IP / SSIDs when the branch configures its own)
    if (!isVerified && effectiveIpRestriction) {
      if (effectiveIpAddresses.some((ip) => ip && userIp.includes(ip))) {
        isVerified = true;
        verificationMethod = 'WIFI_IP';
      }
    }

    // v3.24.0 — Verification Method B2: branch Wi-Fi SSID. The widget sends
    // the SSID the device reports; when the effective branch (or company)
    // configures SSIDs, a match verifies the punch as WIFI. GPS_OR_WIFI
    // companies still accept a GPS pass; WIFI punch policies now have a
    // real path. No SSID configured → behaviour unchanged.
    const effectiveWifiSsids = [
      ...(branch?.wifiSsids?.length ? branch.wifiSsids : []),
      ...(!branch?.wifiSsids?.length && settings.officeWifiSsids?.length
        ? settings.officeWifiSsids
        : []),
    ];
    const punchSsid = dto.wifiSsid?.trim().toLowerCase();
    if (
      !isVerified &&
      punchSsid &&
      effectiveWifiSsids.some(
        (ssid) => ssid.trim().toLowerCase() === punchSsid,
      )
    ) {
      isVerified = true;
      verificationMethod = 'WIFI';
    }
    // v3.24.0 — the device CLAIMED a network that doesn't match any
    // configured SSID: reject instead of silently falling back to MANUAL.
    // Punches without an SSID at all stay permissive (browsers can't always
    // detect the network; old clients unchanged).
    if (
      !isVerified &&
      !fieldStaffExempt &&
      punchSsid &&
      effectiveWifiSsids.length > 0
    ) {
      throw new BadRequestException(
        'You are not connected to the office Wi-Fi network. Connect to the branch network or clock in from inside the office geofence.',
      );
    }

    // 5. If no restriction is configured, allow manual clock-in
    const isGpsConfigured =
      settings.enableGps &&
      ((settings.officeLatitude !== null && settings.officeLongitude !== null) ||
        (branch?.latitude != null && branch?.longitude != null));

    const isIpConfigured =
      !!effectiveIpRestriction && effectiveIpAddresses.length > 0;

    if (!isVerified && !isGpsConfigured && !isIpConfigured) {
      isVerified = true;
      verificationMethod = 'MANUAL';
    }

    if (!isVerified) {
      if (isFieldClockIn) {
        // FIELD / DEPUTATION: never hard-deny a field punch. The punch (and
        // its GPS capture) is stored for HR / Dept-Head approval instead.
        isVerified = true;
        verificationMethod =
          dto.latitude != null && dto.longitude != null
            ? 'GPS'
            : 'FIELD_UNVERIFIED';
      } else {
        throw new UnauthorizedException(
          'Attendance Denied: You must be at the office location or connected to the Office Wi-Fi to clock in.',
        );
      }
    }

    // Check for shift assignment overrides for today
    const override = await this.prisma.shiftAssignmentOverride.findFirst({
      where: {
        employeeId,
        date: today,
        status: 'ACTIVE',
      },
    });

    if (override && override.overrideShiftId === null) {
      throw new BadRequestException(
        'Attendance Denied: You have given this shift away (Shift Transfer / Proxy).',
      );
    }

    let shiftId = override?.overrideShiftId || null;
    const shiftSwapRequestId = override?.relatedSwapRequestId || null;

    // Fall back to standard scheduled shift if no override exists
    if (!shiftId) {
      const schedule = await this.prisma.schedule.findFirst({
        where: { employeeId, date: today },
      });
      shiftId = schedule?.shiftId || null;
    }

    // Fetch Shift Details to evaluate Night Shift & Multi-Punch rules
    let shift: any = null;
    if (shiftId) {
      shift = await this.prisma.shift.findUnique({
        where: { id: shiftId },
      });
    }

    let isNightShift = shift?.isNightShift ?? false;
    if (shift?.startTime && shift?.endTime) {
      const [startH] = shift.startTime.split(':').map(Number);
      const [endH] = shift.endTime.split(':').map(Number);
      if (endH < startH) {
        isNightShift = true;
      }
    }

    // Evaluate multi-punch permission:
    // IT company 9-to-5 policy has allowMultiPunch = false (default).
    // Hospital / split shifts have allowMultiPunch = true on company or shift.
    const isMultiPunchAllowed =
      (settings as any).allowMultiPunch === true ||
      shift?.allowMultiPunch === true ||
      shift?.isSplitShift === true;

    // 6. Check if an attendance record already exists for today
    const existingRecord = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        date: {
          gte: today,
          lte: endOfDay,
        },
      },
      include: {
        sessions: true,
      },
    });

    if (existingRecord) {
      // If employee already completed attendance today and multi-punch is NOT allowed (e.g., IT 9-5 fixed schedule)
      if (!isMultiPunchAllowed) {
        throw new BadRequestException(
          'You have already completed your attendance for today.',
        );
      }

      // Multi-punch IS allowed (Hospital / Split shift / Emergency call-back):
      // Add a new session to the existing day's attendance record
      const sessionCount = await this.prisma.attendanceSession.count({
        where: { attendanceId: existingRecord.id },
      });
      const newSessionIndex = sessionCount + 1;

      const newSession = await this.prisma.attendanceSession.create({
        data: {
          attendanceId: existingRecord.id,
          sessionIndex: newSessionIndex,
          checkInTime: now,
          verificationMethod,
        },
      });

      const updatedAttendance = await this.prisma.attendance.update({
        where: { id: existingRecord.id },
        data: {
          checkOutTime: null, // Open new active session
          // Preserve a LATE status resolved by the first clock-in of the day.
          // FIELD / DEPUTATION: while the day's record awaits approval (or was
          // rejected), the status must stay PENDING / REJECTED — an extra
          // session never promotes it to present on its own.
          status:
            existingRecord.fieldApprovalStatus === 'PENDING' ||
            existingRecord.fieldApprovalStatus === 'REJECTED'
              ? existingRecord.status
              : existingRecord.isLate
                ? 'LATE'
                : 'PRESENT',
          branchId: branch?.id ?? existingRecord.branchId,
          checkInLatitude: dto.latitude ?? existingRecord.checkInLatitude,
          checkInLongitude: dto.longitude ?? existingRecord.checkInLongitude,
          clockInLatitude: dto.latitude ?? existingRecord.clockInLatitude,
          clockInLongitude: dto.longitude ?? existingRecord.clockInLongitude,
          clockInAccuracy: dto.accuracy ?? existingRecord.clockInAccuracy,
          clockInAddress: dto.address?.trim() || existingRecord.clockInAddress,
          deputationPoint:
            deputationPointLabel ?? existingRecord.deputationPoint,
          distanceFromExpected:
            distanceFromExpected ?? existingRecord.distanceFromExpected,
        },
        include: {
          branch: { select: { id: true, name: true } },
          sessions: {
            orderBy: { sessionIndex: 'asc' },
          },
        },
      });

      return {
        message: `Successfully clocked in for session #${newSessionIndex} via ${verificationMethod}${branch ? ` at ${branch.name}` : ''}${existingRecord.fieldApprovalStatus === 'PENDING' ? ' — field attendance pending HR/Dept Head approval' : ''}`,
        attendance: updatedAttendance,
        session: newSession,
      };
    }

    // LATE TRACKING: resolve lateness at clock-in against the same start-time
    // source the daily calculation uses (assigned shift start, falling back to
    // the company office start, then 09:00) plus the company grace period.
    const lateArrival = this.computeLateArrival(
      now,
      shift?.startTime || settings.officeStartTime || '09:00',
      settings.timeZone || 'Asia/Kolkata',
      settings.gracePeriodMinutes ?? 15,
    );

    // v3.40.6 — "I will arrive late today" was applied IN ADVANCE and
    // approved by HR: the late mark is excused entirely (status PRESENT,
    // no late minutes) so no shift time / salary is deducted.
    const lateArrivalExcused = await this.hasApprovedTimingRequest(
      companyId,
      employeeId,
      today,
      ['LATE_ARRIVAL'],
    );
    const effectiveLateArrival = lateArrivalExcused
      ? { isLate: false as const, lateMinutes: null }
      : lateArrival;

    // FIELD / DEPUTATION ATTENDANCE: the punch is captured but does NOT count
    // as present yet — it awaits HR / Dept-Head acceptance.
    const fieldApprovalStatus = isFieldClockIn ? 'PENDING' : 'NOT_REQUIRED';

    // 7. First clock-in of the day: create attendance record and session #1
    const attendance = await this.prisma.attendance.create({
      data: {
        employeeId,
        companyId,
        date: today,
        shiftDate: today,
        checkInTime: now,
        status: fieldApprovalStatus === 'PENDING' ? 'PENDING' : effectiveLateArrival.isLate ? 'LATE' : 'PRESENT',
        isLate: effectiveLateArrival.isLate,
        lateMinutes: effectiveLateArrival.lateMinutes,
        verificationMethod,
        shiftId,
        shiftSwapRequestId,
        isCrossMidnight: isNightShift,
        branchId: branch?.id ?? null,
        checkInLatitude: dto.latitude ?? null,
        checkInLongitude: dto.longitude ?? null,
        clockInLatitude: dto.latitude ?? null,
        clockInLongitude: dto.longitude ?? null,
        clockInAccuracy: dto.accuracy ?? null,
        clockInAddress: dto.address?.trim() || null,
        deputationPoint: deputationPointLabel,
        distanceFromExpected,
        fieldApprovalStatus,
      },
      include: { branch: { select: { id: true, name: true } } },
    });

    const firstSession = await this.prisma.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        sessionIndex: 1,
        checkInTime: now,
        verificationMethod,
      },
    });

    // HIERARCHY LATE NOTIFICATIONS: escalate this late arrival to HR, the
    // branch head and management (best-effort — never fail the clock-in).
    if (lateArrival.isLate) {
      await this.handleLateClockInNotifications({
        employeeId,
        companyId,
        checkInAt: now,
        lateMinutes: lateArrival.lateMinutes ?? 0,
        timeZone: settings.timeZone || 'Asia/Kolkata',
        dayStart: today,
        dayEnd: endOfDay,
      }).catch(() => undefined);
    }

    // FIELD / DEPUTATION: alert the approvers (HR Heads + the employee's
    // Department Head) that a field punch awaits their acceptance.
    if (fieldApprovalStatus === 'PENDING') {
      await this.notifyFieldClockInApprovers({
        companyId,
        employeeId,
        employeeName: `${employeeRecord?.firstName ?? ''} ${employeeRecord?.lastName ?? ''}`.trim(),
        employeeCode: employeeRecord?.employeeCode || null,
        checkInAt: now,
        timeZone: settings.timeZone || 'Asia/Kolkata',
        attendanceId: attendance.id,
        deputationPoint: deputationPointLabel,
        distanceFromExpected,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
      }).catch(() => undefined);
    }

    return {
      message: `Successfully clocked in via ${verificationMethod}${branch ? ` at ${branch.name}` : ''}${fieldApprovalStatus === 'PENDING' ? ' — field attendance pending HR/Dept Head approval' : ''}`,
      attendance,
      session: firstSession,
    };
  }

  async clockOut(
    employeeId: string,
    companyId: string,
    dto?: ClockOutDto,
    userIp?: string,
  ) {
    const now = new Date();
    // Search within 28 hours to cover cross-midnight night shifts (e.g., 20:00 yesterday to 08:00 today)
    const twentyEightHoursAgo = new Date(Date.now() - 28 * 60 * 60 * 1000);

    const record = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        checkOutTime: null,
        createdAt: {
          gte: twentyEightHoursAgo,
        },
      },
      include: {
        shift: true,
        sessions: {
          where: { checkOutTime: null },
          orderBy: { sessionIndex: 'desc' },
          take: 1,
        },
        branch: {
          select: {
            id: true,
            name: true,
            latitude: true,
            longitude: true,
            allowedRadiusMeters: true,
            clockOutRadiusEnforced: true,
            // v3.40.6 — network policy for the GPS-or-WiFi check
            wifiSsids: true,
            officeIpAddress: true,
            isIpRestrictionOn: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new BadRequestException(
        'No active clock-in record found for today.',
      );
    }

    // 0. v3.21.0 Break system: close any open break at clock-out (endedBy
    // SYSTEM) so its minutes count toward the day's break total.
    const openBreak = await this.prisma.attendanceBreak.findFirst({
      where: { employeeId, companyId, attendanceId: record.id, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    if (openBreak) {
      const breakMinutes = Math.max(
        1,
        Math.round((now.getTime() - openBreak.startedAt.getTime()) / 60000),
      );
      await this.prisma.attendanceBreak.update({
        where: { id: openBreak.id },
        data: { endedAt: now, minutes: breakMinutes, endedBy: 'SYSTEM' },
      });
    }

    // ── v3.38.1 Clock-out geofence (branch-wise policy) ───────────────────
    // Clock-in has always verified the branch/company geofence; clock-out
    // only stored coordinates. Companies now choose per branch (with a
    // company-wide fallback) whether clock-out must stay inside the radius
    // or is allowed from any location. Coordinates are stored either way.
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });

    const employeeRecord = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { isFieldStaff: true },
    });
    const fieldStaffExempt =
      settings?.fieldStaffUnrestricted === true &&
      employeeRecord?.isFieldStaff === true;

    // Branch geofence (per-branch lat/lng/radius) wins over the company-wide
    // office coordinates — same precedence as clock-in.
    const outRefLat = record.branch?.latitude ?? settings?.officeLatitude ?? null;
    const outRefLng = record.branch?.longitude ?? settings?.officeLongitude ?? null;
    const outRadius =
      record.branch?.allowedRadiusMeters ?? settings?.allowedRadiusMeters ?? null;
    const enforceOutRadius =
      !fieldStaffExempt &&
      (record.branch?.clockOutRadiusEnforced ??
        settings?.clockOutRadiusEnforced ??
        true);

    let checkOutDistanceMeters: number | null = null;
    if (
      dto?.latitude != null &&
      dto?.longitude != null &&
      outRefLat != null &&
      outRefLng != null
    ) {
      checkOutDistanceMeters = Math.round(
        this.calculateDistance(outRefLat, outRefLng, dto.latitude, dto.longitude),
      );
    }

    if (
      enforceOutRadius &&
      outRefLat != null &&
      outRefLng != null &&
      outRadius
    ) {
      if (dto?.latitude == null || dto?.longitude == null) {
        throw new BadRequestException(
          `Clock-out location is required${
            record.branch ? ` at ${record.branch.name}` : ''
          } — enable location services and try again, or ask HR to clock you out.`,
        );
      }
      if (checkOutDistanceMeters! > outRadius) {
        throw new BadRequestException(
          `Clock-out rejected: you are ${checkOutDistanceMeters} m from ${
            record.branch?.name ?? 'the office'
          } (allowed radius ${outRadius} m). Clock-out outside the geofence is disabled for this branch.`,
        );
      }
    }

    // ── v3.40.6 GPS-or-WiFi at clock-out ("check gps or wifi each time") ──
    // Same verification chain as clock-in: a pass on EITHER the branch
    // geofence OR the office network (IP/WiFi-IP/SSID) verifies the punch.
    // When the branch/company enforces network verification and NEITHER
    // passes, clock-out is rejected — HR can always clock the employee out
    // manually. Field staff (with the exemption flag) are never blocked.
    const outNetworkEnforced =
      !fieldStaffExempt &&
      (record.branch?.isIpRestrictionOn ?? settings?.isIpRestrictionOn) ===
        true;
    const outGpsPass =
      checkOutDistanceMeters != null &&
      (!outRadius || checkOutDistanceMeters <= outRadius);
    let outNetworkPass = false;
    if (outNetworkEnforced) {
      const outIps = [
        ...(record.branch?.officeIpAddress ? [record.branch.officeIpAddress] : []),
        ...(record.branch?.wifiSsids?.length ? record.branch.wifiSsids : []),
        ...(!record.branch?.officeIpAddress &&
        !record.branch?.wifiSsids?.length &&
        settings?.officeIpAddress
          ? [settings.officeIpAddress]
          : []),
      ].filter((x) => !!x);
      const outSsids = [
        ...(record.branch?.wifiSsids?.length ? record.branch.wifiSsids : []),
        ...(!record.branch?.wifiSsids?.length && settings?.officeWifiSsids?.length
          ? settings.officeWifiSsids
          : []),
      ];
      const punchIp = (userIp || '').toString();
      const punchSsidOut = dto?.wifiSsid?.trim().toLowerCase();
      outNetworkPass =
        outIps.some((x) => !!x && punchIp.includes(x)) ||
        (!!punchSsidOut &&
          outSsids.some((s) => s.trim().toLowerCase() === punchSsidOut));
      if (!outGpsPass && !outNetworkPass) {
        throw new BadRequestException(
          `Clock-out rejected: neither your GPS location nor the office network (Wi-Fi/IP) could be verified${
            record.branch ? ` at ${record.branch.name}` : ''
          }. Connect to the office Wi-Fi or move inside the branch area and try again.`,
        );
      }
    }

    let sessionHours = 0;

    // 1. Close active session if exists
    if (record.sessions && record.sessions.length > 0) {
      const activeSession = record.sessions[0];
      const diffMs = now.getTime() - activeSession.checkInTime.getTime();
      sessionHours = Math.round((diffMs / (1000 * 60 * 60)) * 100) / 100;

      await this.prisma.attendanceSession.update({
        where: { id: activeSession.id },
        data: {
          checkOutTime: now,
          workingHours: sessionHours,
        },
      });
    }

    // 2. Aggregate cumulative working hours across all sessions for this shift/date
    const allSessions = await this.prisma.attendanceSession.findMany({
      where: { attendanceId: record.id },
    });

    let totalWorkingHours = 0;
    if (allSessions.length > 0) {
      totalWorkingHours = allSessions.reduce(
        (acc, s) => acc + (s.workingHours || 0),
        0,
      );
      totalWorkingHours = Math.round(totalWorkingHours * 100) / 100;
    } else {
      const fallbackMs =
        now.getTime() - (record.checkInTime?.getTime() || now.getTime());
      totalWorkingHours =
        Math.round((fallbackMs / (1000 * 60 * 60)) * 100) / 100;
    }

    // v3.21.0 Break system: worked hours are NET of breaks. Session hours
    // (and the check-in→check-out fallback) include break time because breaks
    // run inside the clock-in window — subtract every closed break of the day.
    const closedBreaks = await this.prisma.attendanceBreak.findMany({
      where: { attendanceId: record.id, endedAt: { not: null } },
      select: { minutes: true },
    });
    const totalBreakMinutes = closedBreaks.reduce(
      (acc, b) => acc + (b.minutes || 0),
      0,
    );
    if (totalBreakMinutes > 0) {
      totalWorkingHours = Math.max(
        0,
        Math.round((totalWorkingHours - totalBreakMinutes / 60) * 100) / 100,
      );
    }

    // 3. Overtime calculation
    let overtimeHours = 0;
    if (record.shift) {
      const [startH, startM] = record.shift.startTime.split(':').map(Number);
      const [endH, endM] = record.shift.endTime.split(':').map(Number);
      const start = startH + startM / 60;
      let end = endH + endM / 60;
      if (record.shift.isNightShift || end < start) {
        end += 24;
      }
      const shiftDuration = Math.round((end - start) * 100) / 100;
      if (totalWorkingHours > shiftDuration) {
        overtimeHours =
          Math.round((totalWorkingHours - shiftDuration) * 100) / 100;
      }
    }

    // 4. Half-day and minimum hours evaluation
    const minFullDay = settings?.minimumHoursForFullDay ?? 8.0;
    let isHalfDay = false;
    let finalStatus = record.status;

    // FIELD / DEPUTATION: a punch awaiting HR / Dept-Head approval (or one
    // that was rejected) never becomes present on its own — clock-out only
    // closes the session and accumulates hours; the approval decision later
    // recomputes the final status exactly like a normal clock-in.
    const isFieldApprovalGated =
      record.fieldApprovalStatus === 'PENDING' ||
      record.fieldApprovalStatus === 'REJECTED';

    if (record.status !== 'PROXY_SHIFT_SWAP' && !isFieldApprovalGated) {
      // v3.40.6 — an APPROVED early-leave or out-permission request for
      // this day excuses the short-day penalty: no HALF_DAY, so payroll
      // does not deduct salary for the approved absence window.
      const approvedExcuse = await this.hasApprovedTimingRequest(
        companyId,
        employeeId,
        record.date,
        ['EARLY_LEAVE', 'OUT_PERMISSION'],
      );
      if (
        totalWorkingHours > 0 &&
        totalWorkingHours < minFullDay &&
        !approvedExcuse
      ) {
        finalStatus = 'HALF_DAY';
        isHalfDay = true;
      } else if (totalWorkingHours >= minFullDay) {
        finalStatus = record.isLate ? 'LATE' : 'PRESENT';
        isHalfDay = false;
      } else if (approvedExcuse) {
        finalStatus = record.isLate ? 'LATE' : 'PRESENT';
        isHalfDay = false;
      }
    }

    // ── v3.38.1 Early-leave detection ─────────────────────────────────────
    // Clocking out before the assigned shift end is flagged (minutes early)
    // so HR sees WHY a short day happened — the hours-based HALF_DAY rule
    // above still decides the final status. The late-marking grace period
    // is reused symmetrically so a 1-2 min early punch is not flagged.
    let earlyLeaveMinutes: number | null = null;
    let isEarlyLeave = false;
    if (record.shift && record.checkInTime) {
      const [startH, startM] = record.shift.startTime.split(':').map(Number);
      const [endH, endM] = record.shift.endTime.split(':').map(Number);
      const startMinutes = startH * 60 + startM;
      let endMinutes = endH * 60 + endM;
      const crossesMidnight =
        record.shift.isNightShift || endMinutes <= startMinutes;
      if (crossesMidnight) endMinutes += 24 * 60;

      // Rebuild the shift-end instant on the clock-in's tenant-local calendar
      // day (night shifts end the next day), using the same local-date parts
      // helper as the cron's late marking.
      const tz = settings?.timeZone || 'Asia/Kolkata';
      const parts = this.getTenantDateParts(record.checkInTime, tz);
      const offsetMs = this.getTenantUtcOffsetMs(record.checkInTime, tz);
      const shiftEndInstant = new Date(
        Date.UTC(
          parts.year,
          parts.month - 1,
          parts.day,
          Math.floor(endMinutes / 60),
          endMinutes % 60,
          0,
        ) - offsetMs,
      );

      if (now.getTime() < shiftEndInstant.getTime()) {
        const minutes = Math.round(
          (shiftEndInstant.getTime() - now.getTime()) / 60000,
        );
        const grace = settings?.gracePeriodMinutes ?? 15;
        if (minutes > 0) earlyLeaveMinutes = minutes;
        isEarlyLeave = minutes > grace;
      }
    }

    const updated = await this.prisma.attendance.update({
      where: { id: record.id },
      data: {
        checkOutTime: now,
        workingHours: totalWorkingHours,
        totalBreakMinutes,
        overtimeHours,
        status: finalStatus,
        isHalfDay,
        checkOutLatitude: dto?.latitude ?? null,
        checkOutLongitude: dto?.longitude ?? null,
        checkOutDistanceMeters,
        isEarlyLeave,
        earlyLeaveMinutes,
      },
      include: {
        branch: { select: { id: true, name: true } },
        sessions: {
          orderBy: { sessionIndex: 'asc' },
        },
      },
    });

    return {
      message:
        (isFieldApprovalGated
          ? 'Successfully clocked out! Field attendance is pending HR/Dept Head approval.'
          : 'Successfully clocked out!') +
        (isEarlyLeave && earlyLeaveMinutes
          ? ` Early leave: ${earlyLeaveMinutes} min before shift end.`
          : ''),
      data: updated,
      sessionHours,
      totalWorkingHours,
    };
  }

  // ── v3.21.0 Break system ──────────────────────────────────────────────────

  /** Tenant-TZ calendar parts (year / month / day / weekday) for an instant. */
  private getTenantDateParts(date: Date, timeZone: string) {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    });
    const parts = fmt.formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const wdIndex = weekdays.indexOf(get('weekday'));
    return {
      year: Number(get('year')),
      month: Number(get('month')),
      day: Number(get('day')),
      weekdayIndex: wdIndex < 0 ? 0 : wdIndex,
    };
  }

  /** v3.38.1 — UTC offset (ms) of a tenant timezone at the given instant. */
  private getTenantUtcOffsetMs(date: Date, timeZone: string): number {
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'longOffset',
      });
      const value =
        fmt.formatToParts(date).find((p) => p.type === 'timeZoneName')?.value ||
        'GMT+00:00';
      const match = value.match(/GMT([+-])(\d{2}):(\d{2})/);
      if (!match) return 0;
      const sign = match[1] === '-' ? -1 : 1;
      return sign * (Number(match[2]) * 60 + Number(match[3])) * 60000;
    } catch {
      return 0;
    }
  }

  /** Break policy for one employee — employee override ?? company default. */
  private resolveBreakPolicy(
    employee: {
      breakAllowanceDailyMinutes: number | null;
      breakAllowanceWeeklyMinutes: number | null;
      breakAllowanceMonthlyMinutes: number | null;
    } | null,
    settings: {
      breakAllowanceDailyMinutes?: number | null;
      breakAllowanceWeeklyMinutes?: number | null;
      breakAllowanceMonthlyMinutes?: number | null;
      breakEnforcement?: string | null;
    } | null,
  ) {
    return {
      daily:
        employee?.breakAllowanceDailyMinutes ??
        settings?.breakAllowanceDailyMinutes ??
        60,
      weekly:
        employee?.breakAllowanceWeeklyMinutes ??
        settings?.breakAllowanceWeeklyMinutes ??
        null,
      monthly:
        employee?.breakAllowanceMonthlyMinutes ??
        settings?.breakAllowanceMonthlyMinutes ??
        null,
      enforcement: settings?.breakEnforcement === 'BLOCK' ? 'BLOCK' : 'WARN',
    };
  }

  /** Closed-break minute sums per window (daily/weekly/monthly) + open break. */
  private async getBreakUsage(
    employeeId: string,
    companyId: string,
    timeZone: string,
    now: Date,
  ) {
    const { startOfDay: dayStart } = this.getTenantDayBounds(timeZone, now);
    const parts = this.getTenantDateParts(now, timeZone);
    const mondayOffset = (parts.weekdayIndex + 6) % 7; // Monday = week start
    const weekStart = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(parts.year, parts.month - 1, parts.day - mondayOffset)),
    ).startOfDay;
    const monthStart = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(parts.year, parts.month - 1, 1)),
    ).startOfDay;

    const breaks = await this.prisma.attendanceBreak.findMany({
      where: { employeeId, companyId, startedAt: { gte: monthStart } },
      orderBy: { startedAt: 'asc' },
    });
    const sumSince = (since: Date) =>
      breaks
        .filter((b) => b.endedAt && b.startedAt >= since)
        .reduce((acc, b) => acc + (b.minutes || 0), 0);
    return {
      openBreak: breaks.find((b) => !b.endedAt) || null,
      daily: sumSince(dayStart),
      weekly: sumSince(weekStart),
      monthly: sumSince(monthStart),
    };
  }

  async startBreak(employeeId: string, companyId: string, note?: string) {
    const now = new Date();
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const timeZone = settings?.timeZone || 'Asia/Kolkata';
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        breakAllowanceDailyMinutes: true,
        breakAllowanceWeeklyMinutes: true,
        breakAllowanceMonthlyMinutes: true,
      },
    });
    const policy = this.resolveBreakPolicy(employee, settings);
    const usage = await this.getBreakUsage(employeeId, companyId, timeZone, now);

    // Must be clocked in (28h window covers cross-midnight shifts).
    const record = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        checkOutTime: null,
        createdAt: { gte: new Date(Date.now() - 28 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!record) {
      throw new BadRequestException('Clock in before starting a break.');
    }
    if (usage.openBreak) {
      throw new BadRequestException(
        'You are already on a break. End it before starting another.',
      );
    }

    // Allowance enforcement — daily cap, then weekly, then monthly.
    const capChecks: Array<{ label: string; used: number; cap: number | null }> =
      [
        { label: 'daily', used: usage.daily, cap: policy.daily },
        { label: 'weekly', used: usage.weekly, cap: policy.weekly },
        { label: 'monthly', used: usage.monthly, cap: policy.monthly },
      ];
    const exceeded = capChecks.find(
      (c) => c.cap !== null && c.cap > 0 && c.used >= c.cap,
    );
    let warning: string | null = null;
    if (exceeded) {
      const msg = `Your ${exceeded.label} break allowance is used up (${exceeded.used}/${exceeded.cap} min).`;
      if (policy.enforcement === 'BLOCK') {
        throw new BadRequestException(msg);
      }
      warning = `${msg} Starting anyway (company policy: warn only).`;
    }

    const created = await this.prisma.attendanceBreak.create({
      data: {
        attendanceId: record.id,
        employeeId,
        companyId,
        startedAt: now,
        note: note?.trim() || null,
      },
    });
    return {
      breakId: created.id,
      startedAt: created.startedAt,
      warning,
      usage: {
        dailyMinutes: usage.daily,
        dailyAllowance: policy.daily,
        weeklyMinutes: usage.weekly,
        weeklyAllowance: policy.weekly,
        monthlyMinutes: usage.monthly,
        monthlyAllowance: policy.monthly,
      },
    };
  }

  async endBreak(employeeId: string, companyId: string) {
    const now = new Date();
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const timeZone = settings?.timeZone || 'Asia/Kolkata';
    const openBreak = await this.prisma.attendanceBreak.findFirst({
      where: { employeeId, companyId, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    if (!openBreak) {
      throw new BadRequestException('No open break found. Start a break first.');
    }
    const minutes = Math.max(
      1,
      Math.round((now.getTime() - openBreak.startedAt.getTime()) / 60000),
    );
    await this.prisma.attendanceBreak.update({
      where: { id: openBreak.id },
      data: { endedAt: now, minutes, endedBy: 'EMPLOYEE' },
    });
    const totalBreakMinutes = await this.prisma.attendanceBreak.aggregate({
      where: { attendanceId: openBreak.attendanceId, endedAt: { not: null } },
      _sum: { minutes: true },
    });
    const dayTotal = totalBreakMinutes._sum.minutes || 0;
    await this.prisma.attendance.update({
      where: { id: openBreak.attendanceId },
      data: { totalBreakMinutes: dayTotal },
    });

    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        breakAllowanceDailyMinutes: true,
        breakAllowanceWeeklyMinutes: true,
        breakAllowanceMonthlyMinutes: true,
      },
    });
    const policy = this.resolveBreakPolicy(employee, settings);
    const usage = await this.getBreakUsage(employeeId, companyId, timeZone, now);
    let warning: string | null = null;
    if (policy.daily !== null && policy.daily > 0 && usage.daily > policy.daily) {
      warning = `Daily break allowance exceeded (${usage.daily}/${policy.daily} min).`;
    }
    if (
      !warning &&
      policy.weekly !== null &&
      policy.weekly > 0 &&
      usage.weekly > policy.weekly
    ) {
      warning = `Weekly break allowance exceeded (${usage.weekly}/${policy.weekly} min).`;
    }
    return { minutes, totalBreakMinutes: dayTotal, warning };
  }

  async getMyHistory(employeeId: string, companyId: string) {
    return this.prisma.attendance.findMany({
      where: {
        employeeId,
        companyId,
      },
      include: {
        shift: true,
        sessions: {
          orderBy: { sessionIndex: 'asc' },
        },
        shiftSwapRequest: {
          include: {
            requester: {
              select: { id: true, firstName: true, lastName: true },
            },
            target: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
      orderBy: {
        date: 'desc',
      },
      take: 30,
    });
  }

  async getAdminTodayStats(companyId: string, branchId?: string) {
    const timeZone = await this.getCompanyTimeZone(companyId);
    const { startOfDay: today, endOfDay } = this.getTenantDayBounds(
      timeZone,
      new Date(),
    );

    // BRANCH-WISE DASHBOARD: when a branch is selected, count employees
    // assigned to that branch DIRECTLY or via their department (both org
    // layouts exist — the one-sided department-only filter emptied the
    // dashboard for branches whose people are assigned directly, v3.36.0).
    const employeeWhere: any = { companyId };
    if (branchId) {
      employeeWhere.OR = [{ branchId }, { department: { branchId } }];
    }

    const totalEmployees = await this.prisma.employee.count({
      where: employeeWhere,
    });

    const todayRecords = await this.prisma.attendance.findMany({
      where: {
        companyId,
        date: {
          gte: today,
          lte: endOfDay,
        },
        ...(branchId
          ? { employee: { OR: [{ branchId }, { department: { branchId } }] } }
          : {}),
      },
    });

    const presentToday = todayRecords.filter(
      (record) => record.status === 'PRESENT',
    ).length;

    const lateToday = todayRecords.filter(
      (record) => record.status === 'LATE',
    ).length;

    const absentToday = totalEmployees - todayRecords.length;

    return {
      totalEmployees,
      presentToday,
      lateToday,
      absentToday,
      branchId: branchId || null,
    };
  }

  /**
   * WORKING INTENSITY — per-day working-hours series for the dashboard
   * heatmap. mode 'self' uses one employee's records; mode 'company'
   * aggregates across the company (optionally branch-scoped).
   */
  async getWorkingIntensity(
    companyId: string,
    employeeId: string | null,
    branchId: string | null,
    days: number,
  ) {
    const daysClamped = Math.min(Math.max(days || 30, 7), 60);
    const timeZone = await this.getCompanyTimeZone(companyId);
    const { endOfDay } = this.getTenantDayBounds(timeZone, new Date());
    const start = new Date(endOfDay);
    start.setDate(start.getDate() - (daysClamped - 1));
    start.setHours(0, 0, 0, 0);

    const where: any = {
      companyId,
      date: { gte: start, lte: endOfDay },
    };
    if (employeeId) {
      where.employeeId = employeeId;
    } else if (branchId) {
      // v3.36.0 — direct branch assignment OR department-inherited branch.
      where.employee = { OR: [{ branchId }, { department: { branchId } }] };
    }

    const records = await this.prisma.attendance.findMany({
      where,
      select: { date: true, workingHours: true, status: true, branchId: true },
    });

    const byDay = new Map<string, { hours: number; present: number; late: number; absentish: number }>();
    for (let i = 0; i < daysClamped; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      byDay.set(key, { hours: 0, present: 0, late: 0, absentish: 0 });
    }

    for (const r of records) {
      const d = new Date(r.date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const bucket = byDay.get(key);
      if (!bucket) continue;
      bucket.hours += r.workingHours || 0;
      if (r.status === 'PRESENT') bucket.present += 1;
      else if (r.status === 'LATE') bucket.late += 1;
      else if (r.status === 'ABSENT' || r.status === 'HALF_DAY') bucket.absentish += 1;
    }

    const series = Array.from(byDay.entries()).map(([date, v]) => ({
      date,
      hours: Math.round(v.hours * 10) / 10,
      present: v.present,
      late: v.late,
      absent: v.absentish,
    }));

    const activeDays = series.filter((s) => s.present + s.late > 0);
    const avgHours = activeDays.length
      ? Math.round((series.reduce((a, s) => a + s.hours, 0) / activeDays.length) * 10) / 10
      : 0;

    return { days: daysClamped, avgHours, series };
  }

  async getMyDashboardStats(employeeId: string, companyId: string) {
    const timeZone = await this.getCompanyTimeZone(companyId);
    const { startOfDay: today, endOfDay } = this.getTenantDayBounds(
      timeZone,
      new Date(),
    );

    const todayRecord = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        date: {
          gte: today,
          lte: endOfDay,
        },
      },
    });

    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

    const monthRecords = await this.prisma.attendance.findMany({
      where: {
        employeeId,
        companyId,
        date: {
          gte: startOfMonth,
          lte: endOfDay,
        },
      },
    });

    const presentDays = monthRecords.filter(
      (record) => record.status === 'PRESENT' || record.status === 'LATE',
    ).length;

    const absentDays = monthRecords.filter(
      (record) => record.status === 'ABSENT',
    ).length;

    const currentDayOfMonth = today.getDate();

    const attendancePercentage =
      Math.round((presentDays / currentDayOfMonth) * 100) || 0;

    // FIELD / DEPUTATION self-view: expose the approval state of today's
    // punch, whether the employee is field staff, and their active
    // outsource placements (so the clock-in UI can offer the deputation
    // point select).
    const activePlacements = await this.prisma.outsourcePlacement.findMany({
      where: {
        employeeId,
        companyId,
        status: 'ACTIVE',
        OR: [{ endDate: null }, { endDate: { gte: endOfDay } }],
      },
      include: {
        client: { select: { id: true, name: true, address: true } },
      },
      orderBy: { startDate: 'desc' },
    });

    // v3.21.0 Break system state + company multi-punch flag for the widget.
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const employeeForPolicy = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        breakAllowanceDailyMinutes: true,
        breakAllowanceWeeklyMinutes: true,
        breakAllowanceMonthlyMinutes: true,
      },
    });
    const policy = this.resolveBreakPolicy(employeeForPolicy, settings);
    const breakUsage = await this.getBreakUsage(
      employeeId,
      companyId,
      timeZone,
      new Date(),
    );

    // Live effective worked seconds: clock-in → (check-out || now), net of
    // closed breaks and the running open break.
    let effectiveWorkedSeconds = 0;
    if (todayRecord?.checkInTime) {
      const end = todayRecord.checkOutTime || new Date();
      const grossSeconds = Math.max(
        0,
        Math.floor((end.getTime() - todayRecord.checkInTime.getTime()) / 1000),
      );
      const closedBreakSeconds = breakUsage.daily * 60;
      const openBreakSeconds = breakUsage.openBreak
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - breakUsage.openBreak.startedAt.getTime()) / 1000,
            ),
          )
        : 0;
      effectiveWorkedSeconds = Math.max(
        0,
        grossSeconds - closedBreakSeconds - openBreakSeconds,
      );
    }

    // v3.24.0 — the widget's source of truth for "clocked in": any unclosed
    // session in the last 28h, even one from yesterday (forgotten clock-out
    // or a cross-midnight shift). Clock Out is enabled exactly when this is
    // non-null, so "already clocked in" can no longer meet a disabled button.
    // v3.37.0 — stale sessions from previous days are sealed first, so the
    // widget never shows "already clocked in" for a forgotten yesterday punch.
    await this.closeStaleSessions(employeeId, companyId, today);
    // v3.40.6 — shift ended ≥10 min ago with no clock-out and no overtime
    // acknowledgement → auto shift-end fires here (widget self-heal) and in
    // the 10-minute cron for employees who never open the app.
    const autoEnded = await this.autoEndUnacknowledgedOvertime(
      employeeId,
      companyId,
    );
    const openSessionRecord = autoEnded
      ? null
      : await this.findOpenSession(employeeId, companyId);

    // v3.40.6 — overtime prompt for the widget banner: the shift has ended
    // but the session is still open and unacknowledged → the employee must
    // choose "continue overtime" or "end shift" before the 10-minute
    // deadline, otherwise the shift auto-ends at the shift-end time.
    let overtimePrompt: { shiftEndAt: string; autoEndAt: string } | null =
      null;
    if (openSessionRecord) {
      const withShift = await this.prisma.attendance.findUnique({
        where: { id: openSessionRecord.id },
        select: {
          checkInTime: true,
          overtimeAcknowledgedAt: true,
          shift: {
            select: { startTime: true, endTime: true, isNightShift: true },
          },
        },
      });
      const shiftEnd = withShift
        ? this.computeShiftEndInstant(
            withShift,
            settings?.timeZone || 'Asia/Kolkata',
          )
        : null;
      if (
        withShift &&
        shiftEnd &&
        new Date() > shiftEnd &&
        !withShift.overtimeAcknowledgedAt
      ) {
        overtimePrompt = {
          shiftEndAt: shiftEnd.toISOString(),
          autoEndAt: new Date(shiftEnd.getTime() + 10 * 60_000).toISOString(),
        };
      }
    }

    return {
      todayStatus: todayRecord ? todayRecord.status : 'PENDING',

      openSession: openSessionRecord
        ? {
            id: openSessionRecord.id,
            date: openSessionRecord.date,
            checkInTime: openSessionRecord.checkInTime,
          }
        : null,

      checkInTime: todayRecord?.checkInTime || null,

      checkOutTime: todayRecord?.checkOutTime || null,

      workingHours: todayRecord?.workingHours || 0,

      // v3.21.0: lets the widget re-enable Clock In for multi-punch companies.
      allowMultiPunch: settings?.allowMultiPunch ?? false,

      break: {
        onBreak: !!breakUsage.openBreak,
        breakStartedAt: breakUsage.openBreak?.startedAt || null,
        todayBreakMinutes: breakUsage.daily,
        todayBreakAllowanceMinutes: policy.daily,
        weekBreakMinutes: breakUsage.weekly,
        weekBreakAllowanceMinutes: policy.weekly,
        monthBreakMinutes: breakUsage.monthly,
        monthBreakAllowanceMinutes: policy.monthly,
        effectiveWorkedSeconds,
      },

      presentDays,
      absentDays,
      attendancePercentage,

      // v3.40.6 — shift-end overtime prompt (widget banner)
      overtimePrompt,

      // Field / deputation attendance extras
      todayFieldApprovalStatus: todayRecord?.fieldApprovalStatus ?? null,
      todayDeputationPoint: todayRecord?.deputationPoint ?? null,
      todayClockInAddress: todayRecord?.clockInAddress ?? null,
      todayDistanceFromExpected: todayRecord?.distanceFromExpected ?? null,
      isFieldStaff:
        (
          await this.prisma.employee.findUnique({
            where: { id: employeeId },
            select: { isFieldStaff: true },
          })
        )?.isFieldStaff ?? false,
      activePlacements: activePlacements.map((p) => ({
        id: p.id,
        clientName: p.client?.name || 'Client',
        clientAddress: p.client?.address || null,
        roleAtClient: p.roleAtClient || null,
      })),
    };
  }

  // ==========================================
  // v3.40.6 — SHIFT-END OVERTIME PROMPT + AUTO SHIFT-END
  // When the shift ends and the session is still open:
  //   • the widget shows "continue overtime or end shift?" (overtimePrompt)
  //   • "continue" → acknowledgeOvertime() → the auto-end is cancelled
  //   • no response within 10 minutes → the shift AUTO-ENDS at the shift
  //     end time (unapproved overtime is NOT counted), audit-trailed and
  //     notified. Runs on widget load (my-stats) and in the 10-min cron.
  // ==========================================

  /**
   * Auto-ends an open session whose shift ended ≥10 minutes ago without an
   * overtime acknowledgement. Returns true when a record was closed.
   */
  async autoEndUnacknowledgedOvertime(
    employeeId: string,
    companyId: string,
  ): Promise<boolean> {
    const now = new Date();
    const record = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        checkOutTime: null,
        createdAt: { gte: new Date(now.getTime() - 28 * 3600_000) },
      },
      include: {
        shift: { select: { startTime: true, endTime: true, isNightShift: true } },
        sessions: { where: { checkOutTime: null } },
      },
    });
    if (!record || record.overtimeAcknowledgedAt) return false;

    const timeZone = await this.getCompanyTimeZone(companyId);
    const shiftEnd = this.computeShiftEndInstant(record, timeZone);
    if (!shiftEnd) return false; // no assigned shift → no expectation
    const autoEndAt = new Date(shiftEnd.getTime() + 10 * 60_000);
    if (now <= autoEndAt) return false;

    // Close the open session AT the shift-end instant (not now): overtime
    // without approval is not counted.
    for (const s of record.sessions) {
      const hours = Math.max(
        0,
        Math.round(
          ((shiftEnd.getTime() - s.checkInTime.getTime()) / 3600000) * 100,
        ) / 100,
      );
      await this.prisma.attendanceSession.update({
        where: { id: s.id },
        data: { checkOutTime: shiftEnd, workingHours: hours },
      });
    }

    const allSessions = await this.prisma.attendanceSession.findMany({
      where: { attendanceId: record.id },
      select: { workingHours: true },
    });
    let totalWorkingHours = allSessions.reduce(
      (a, s) => a + (s.workingHours || 0),
      0,
    );

    // close any open break at the shift end too
    const openBreak = await this.prisma.attendanceBreak.findFirst({
      where: { attendanceId: record.id, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    let breakMinutesExtra = 0;
    if (openBreak) {
      breakMinutesExtra = Math.max(
        1,
        Math.round((shiftEnd.getTime() - openBreak.startedAt.getTime()) / 60000),
      );
      await this.prisma.attendanceBreak.update({
        where: { id: openBreak.id },
        data: {
          endedAt: shiftEnd,
          minutes: breakMinutesExtra,
          endedBy: 'SYSTEM',
        },
      });
    }

    const closedBreaks = await this.prisma.attendanceBreak.findMany({
      where: { attendanceId: record.id, endedAt: { not: null } },
      select: { minutes: true },
    });
    const totalBreakMinutes = closedBreaks.reduce(
      (a, b) => a + (b.minutes || 0),
      0,
    );
    totalWorkingHours = Math.max(
      0,
      Math.round((totalWorkingHours - totalBreakMinutes / 60) * 100) / 100,
    );

    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const minFullDay = settings?.minimumHoursForFullDay ?? 8.0;
    const finalStatus =
      totalWorkingHours >= minFullDay
        ? record.isLate
          ? 'LATE'
          : 'PRESENT'
        : totalWorkingHours > 0
          ? 'HALF_DAY'
          : record.status;

    await this.prisma.attendance.update({
      where: { id: record.id },
      data: {
        checkOutTime: shiftEnd,
        workingHours: totalWorkingHours,
        totalBreakMinutes,
        overtimeHours: 0,
        status: finalStatus,
      },
    });

    await this.writeAuditTrail({
      employeeId,
      date: record.date,
      attendanceId: record.id,
      checkIn: record.checkInTime,
      checkOut: record.checkOutTime,
      reason:
        'Auto shift-end: the shift ended more than 10 minutes ago with no clock-out and no overtime acknowledgement.',
      adminId: employeeId,
      note: 'Auto shift-end (overtime prompt unanswered)',
    }).catch(() => undefined);

    // In-app notification (Notification.userId → Employee.id in this schema)
    await this.prisma.notification
      .createMany({
        data: [
          {
            userId: employeeId,
            companyId,
            title: 'Shift auto-ended',
            message:
              'Your shift ended and no clock-out was recorded. The shift was closed automatically at the shift-end time (no overtime counted). Contact HR if this is wrong.',
            type: 'ATTENDANCE',
            link: '/workspace/attendance',
          },
        ],
      })
      .catch(() => undefined);

    return true;
  }

  /** The employee answered the overtime prompt with "continue working". */
  async acknowledgeOvertime(employeeId: string, companyId: string) {
    const record = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        companyId,
        checkOutTime: null,
        createdAt: { gte: new Date(Date.now() - 28 * 3600_000) },
      },
      select: { id: true },
    });
    if (!record) {
      throw new BadRequestException('No active session found.');
    }
    await this.prisma.attendance.update({
      where: { id: record.id },
      data: { overtimeAcknowledgedAt: new Date() },
    });
    return {
      message:
        'Overtime acknowledged — continue working and clock out when you finish.',
    };
  }

  /**
   * Nightly/self-heal sweep: auto-end every open, unacknowledged session
   * whose shift ended ≥10 minutes ago, for every employee of every company.
   */
  async sweepUnacknowledgedOvertime(): Promise<number> {
    const companies = await this.prisma.company.findMany({ select: { id: true } });
    let ended = 0;
    for (const company of companies) {
      const open = await this.prisma.attendance.findMany({
        where: {
          companyId: company.id,
          checkOutTime: null,
          overtimeAcknowledgedAt: null,
          createdAt: { gte: new Date(Date.now() - 28 * 3600_000) },
        },
        select: { employeeId: true },
      });
      const employeeIds = [...new Set(open.map((r) => r.employeeId))];
      for (const employeeId of employeeIds) {
        try {
          const done = await this.autoEndUnacknowledgedOvertime(
            employeeId,
            company.id,
          );
          if (done) ended++;
        } catch (err: any) {
          console.warn(
            `[attendance] overtime auto-end failed for employee ${employeeId}: ${err?.message}`,
          );
        }
      }
    }
    return ended;
  }

  async requestCorrection(
    employeeId: string,
    data: {
      date: Date;
      requestedCheckIn?: Date;
      requestedCheckOut?: Date;
      // v3.40.5 — typed timing requests
      type?: 'CHECK_IN_OUT' | 'LATE_ARRIVAL' | 'EARLY_LEAVE' | 'OUT_PERMISSION';
      fromTime?: Date;
      toTime?: Date;
      reason: string;
    },
  ) {
    // v3.40.5 — per-type validation so HR always receives an actionable,
    // unambiguous request.
    const type = data.type || 'CHECK_IN_OUT';
    if (type === 'LATE_ARRIVAL' && !data.requestedCheckIn) {
      throw new BadRequestException(
        'A late-arrival request needs the new (actual) clock-in time.',
      );
    }
    if (type === 'EARLY_LEAVE' && !data.requestedCheckOut) {
      throw new BadRequestException(
        'An early-leave request needs the new (actual) clock-out time.',
      );
    }
    if (type === 'OUT_PERMISSION') {
      if (!data.fromTime || !data.toTime) {
        throw new BadRequestException(
          'A permission request needs both the from and to times of the away window.',
        );
      }
      if (new Date(data.toTime) <= new Date(data.fromTime)) {
        throw new BadRequestException(
          'The away window must end after it starts.',
        );
      }
    }
    const employee = this.prisma.employee?.findUnique
      ? await this.prisma.employee.findUnique({
          where: { id: employeeId },
          select: { companyId: true },
        })
      : null;
    const timeZone = employee?.companyId
      ? await this.getCompanyTimeZone(employee.companyId)
      : 'Asia/Kolkata';
    const { startOfDay, endOfDay } = this.getTenantDayBounds(
      timeZone,
      new Date(data.date),
    );

    const existingAttendance = await this.prisma.attendance.findFirst({
      where: {
        employeeId,
        createdAt: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
    });

    return this.prisma.attendanceCorrection.create({
      data: {
        employeeId,
        attendanceId: existingAttendance?.id || null,

        date: new Date(data.date),

        requestedCheckIn: data.requestedCheckIn
          ? new Date(data.requestedCheckIn)
          : null,

        requestedCheckOut: data.requestedCheckOut
          ? new Date(data.requestedCheckOut)
          : null,

        reason: data.reason,
        // v3.40.5 — typed timing request fields
        type,
        fromTime: data.fromTime ? new Date(data.fromTime) : null,
        toTime: data.toTime ? new Date(data.toTime) : null,
        status: 'PENDING',
      },
    });
  }

  // Fetch pending corrections for HR
  async getPendingCorrections(companyId: string) {
    return this.prisma.attendanceCorrection.findMany({
      where: {
        employee: {
          companyId,
        },
        status: 'PENDING',
      },

      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
            // v3.9.9: branch context for approval cards
            department: {
              select: { id: true, name: true, branch: { select: { id: true, name: true } } },
            },
          },
        },
        attendance: true,
      },

      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  // HR approves/rejects correction
  async reviewCorrection(
    correctionId: string,
    reviewerId: string,
    companyId: string,
    status: 'APPROVED' | 'REJECTED',
    reviewerNote?: string,
    // v3.42.5 — admin-corrected times (fix requests stored before the
    // timezone fix, at approval time). Offset-less values parsed as IST.
    approvedCheckInOverride?: Date,
    approvedCheckOutOverride?: Date,
  ) {
    const correction = await this.prisma.attendanceCorrection.findUnique({
      where: {
        id: correctionId,
      },

      include: {
        employee: true,
      },
    });

    if (!correction || correction.employee.companyId !== companyId) {
      throw new NotFoundException('Correction request not found');
    }

    // Update correction status
    const updatedCorrection = await this.prisma.attendanceCorrection.update({
      where: {
        id: correctionId,
      },

      data: {
        status,
        reviewedById: reviewerId,
        reviewerNote,
        // v3.42.5 — the audit trail shows what was really approved
        ...(approvedCheckInOverride
          ? { requestedCheckIn: approvedCheckInOverride }
          : {}),
        ...(approvedCheckOutOverride
          ? { requestedCheckOut: approvedCheckOutOverride }
          : {}),
      },
    });

    // v3.42.5 — effective times: admin overrides win over stored values
    // (stored values may be shifted for requests filed before v3.42.2).
    const effCheckIn = approvedCheckInOverride ?? correction.requestedCheckIn;
    const effCheckOut =
      approvedCheckOutOverride ?? correction.requestedCheckOut;

    // v3.40.5 — approval effect depends on the request TYPE:
    //   CHECK_IN_OUT   → legacy full override of both clock times
    //   LATE_ARRIVAL   → patch ONLY the check-in, keep the real check-out,
    //                    hours recomputed, late penalty excused on approval
    //   EARLY_LEAVE    → patch ONLY the check-out, keep the real check-in,
    //                    hours recomputed, early penalty excused on approval
    //   OUT_PERMISSION → authorisation only — the attendance clock is NOT
    //                    touched (they clock out/in themselves as usual)
    if (status === 'APPROVED' && (correction as any).type !== 'OUT_PERMISSION') {
      const type = ((correction as any).type || 'CHECK_IN_OUT') as
        | 'CHECK_IN_OUT'
        | 'LATE_ARRIVAL'
        | 'EARLY_LEAVE';

      const settings = await this.prisma.companySettings.findUnique({
        where: { companyId },
      });
      const minFullDay = settings?.minimumHoursForFullDay ?? 8.0;

      // Resolve the target attendance row (explicit link, else the record
      // inside the request's tenant day).
      let attendance: any = null;
      if (correction.attendanceId) {
        attendance = await this.prisma.attendance.findUnique({
          where: { id: correction.attendanceId },
        });
      }
      if (!attendance) {
        const timeZone = await this.getCompanyTimeZone(companyId);
        const { startOfDay, endOfDay } = this.getTenantDayBounds(
          timeZone,
          correction.date,
        );
        attendance = await this.prisma.attendance.findFirst({
          where: {
            employeeId: correction.employeeId,
            createdAt: { gte: startOfDay, lte: endOfDay },
          },
        });
      }

      if (type === 'LATE_ARRIVAL' || type === 'EARLY_LEAVE') {
        if (!attendance) {
          // Nothing to patch yet (e.g. a late-arrival request filed before
          // clocking in) — approval authorises; the clock stays untouched.
          return updatedCorrection;
        }
        const newCheckIn =
          type === 'LATE_ARRIVAL'
            ? effCheckIn ?? attendance.checkInTime
            : attendance.checkInTime;
        const newCheckOut =
          type === 'EARLY_LEAVE'
            ? effCheckOut ?? attendance.checkOutTime
            : attendance.checkOutTime;

        let workingHours = 0;
        if (newCheckIn && newCheckOut) {
          workingHours =
            Math.round(
              ((newCheckOut.getTime() - newCheckIn.getTime()) / (1000 * 60 * 60) -
                (attendance.totalBreakMinutes ?? 0) / 60) *
                100,
            ) / 100;
          workingHours = Math.max(0, workingHours);
        }

        // Approved = excused: the partial-day penalty is waived even when
        // the recomputed hours fall below the full-day threshold.
        await this.prisma.attendance.update({
          where: { id: attendance.id },
          data: {
            checkInTime: newCheckIn,
            checkOutTime: newCheckOut,
            workingHours,
            overtimeHours:
              workingHours > 9 ? Math.round((workingHours - 9) * 100) / 100 : 0,
            status: 'PRESENT',
            isHalfDay: false,
          },
        });
        return updatedCorrection;
      }

      // ---- legacy CHECK_IN_OUT full override ----
      let workingHours = 0;
      let overtimeHours = 0;

      // Calculate working hours
      if (effCheckIn && effCheckOut) {
        const diffMs =
          effCheckOut.getTime() - effCheckIn.getTime();

        workingHours = Math.round((diffMs / (1000 * 60 * 60)) * 100) / 100;

        // Standard 9-hour workday threshold for overtime
        if (workingHours > 9) {
          overtimeHours = Math.round((workingHours - 9) * 100) / 100;
        }
      }

      const isHalfDay = workingHours > 0 && workingHours < minFullDay;
      const finalStatus = isHalfDay ? 'HALF_DAY' : 'PRESENT';

      if (correction.attendanceId) {
        // Update existing attendance
        await this.prisma.attendance.update({
          where: {
            id: correction.attendanceId,
          },

          data: {
            checkInTime: effCheckIn || undefined,

            checkOutTime: effCheckOut || undefined,

            workingHours,
            overtimeHours,
            status: finalStatus,
            isHalfDay,
          },
        });
      } else {
        // Create missing attendance
        await this.prisma.attendance.create({
          data: {
            employeeId: correction.employeeId,

            companyId: correction.employee.companyId,

            date: correction.date,

            checkInTime: effCheckIn,

            checkOutTime: effCheckOut,

            workingHours,
            overtimeHours,

            status: finalStatus,
            isHalfDay,

            verificationMethod: 'MANUAL_CORRECTION',
          },
        });
      }
    }

    return updatedCorrection;
  }

  // ==========================================
  // ADMIN MANUAL ATTENDANCE / RE-ISSUE CLOCK
  // Every mutation is written to AttendanceCorrection as an immutable
  // audit trail (status APPROVED, actor + reason stored) and the employee
  // is notified in-app.
  // ==========================================

  /**
   * Recomputes workingHours / overtime / isLate / isHalfDay / status for a
   * manual entry using the same rules as the live clock pipeline
   * (shift schedule + company grace period + minimum-hours-for-full-day).
   */
  private async deriveManualFields(
    companyId: string,
    employeeId: string,
    date: Date,
    checkIn?: Date | null,
    checkOut?: Date | null,
    forcedStatus?: string,
  ) {
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const minFullDay = settings?.minimumHoursForFullDay ?? 8.0;
    const grace = settings?.gracePeriodMinutes ?? 15;

    // Resolve the shift the same way clockIn() does (override -> schedule)
    const { startOfDay: dayStart, endOfDay: dayEnd } = this.getTenantDayBounds(
      settings?.timeZone || 'Asia/Kolkata',
      date,
    );
    const override = await this.prisma.shiftAssignmentOverride.findFirst({
      where: { employeeId, date: dayStart, status: 'ACTIVE' },
    });
    let shiftId = override?.overrideShiftId || null;
    if (!shiftId) {
      const schedule = await this.prisma.schedule.findFirst({
        where: { employeeId, date: dayStart },
      });
      shiftId = schedule?.shiftId || null;
    }
    const shift = shiftId
      ? await this.prisma.shift.findUnique({ where: { id: shiftId } })
      : null;

    let workingHours = 0;
    let overtimeHours = 0;
    if (checkIn && checkOut && checkOut > checkIn) {
      const diffMs = checkOut.getTime() - checkIn.getTime();
      workingHours = Math.round((diffMs / (1000 * 60 * 60)) * 100) / 100;
    }

    // Overtime vs the assigned shift duration (same rule as clockOut())
    if (shift?.startTime && shift?.endTime && workingHours > 0) {
      const [startH, startM] = shift.startTime.split(':').map(Number);
      const [endH, endM] = shift.endTime.split(':').map(Number);
      const start = startH + startM / 60;
      let end = endH + endM / 60;
      if (shift.isNightShift || end < start) end += 24;
      const shiftDuration = Math.round((end - start) * 100) / 100;
      if (workingHours > shiftDuration) {
        overtimeHours = Math.round((workingHours - shiftDuration) * 100) / 100;
      }
    }

    // Late: check-in after shift start + grace (compare wall-clock minutes
    // in the tenant timezone). lateMinutes is measured from the shift start.
    let isLate = false;
    let lateMinutes: number | null = null;
    if (checkIn && shift?.startTime) {
      const [startH, startM] = shift.startTime.split(':').map(Number);
      const tz = settings?.timeZone || 'Asia/Kolkata';
      const parts: Record<string, string> = {};
      try {
        const fmt = new Intl.DateTimeFormat('en-GB', {
          timeZone: tz,
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        for (const p of fmt.formatToParts(checkIn)) parts[p.type] = p.value;
      } catch {
        parts.hour = String(checkIn.getUTCHours()).padStart(2, '0');
        parts.minute = String(checkIn.getUTCMinutes()).padStart(2, '0');
      }
      const inMinutes = Number(parts.hour) * 60 + Number(parts.minute);
      const shiftStart = startH * 60 + startM;
      if (inMinutes > shiftStart + grace) {
        isLate = true;
        lateMinutes = Math.max(1, inMinutes - shiftStart);
      }
    }

    const isHalfDay = workingHours > 0 && workingHours < minFullDay;

    let status: string;
    if (forcedStatus) {
      status = forcedStatus;
    } else if (workingHours === 0) {
      status = 'ABSENT';
    } else if (isHalfDay) {
      status = 'HALF_DAY';
    } else {
      status = isLate ? 'LATE' : 'PRESENT';
    }

    return {
      workingHours,
      overtimeHours,
      isLate,
      isHalfDay,
      lateMinutes,
      status,
      shiftId,
    };
  }

  /** Audit-trail writer (immutable record of every admin change) */
  private async writeAuditTrail(params: {
    employeeId: string;
    date: Date;
    attendanceId?: string | null;
    checkIn?: Date | null;
    checkOut?: Date | null;
    reason: string;
    adminId: string;
    note?: string;
  }) {
    await this.prisma.attendanceCorrection.create({
      data: {
        employeeId: params.employeeId,
        attendanceId: params.attendanceId ?? null,
        date: params.date,
        requestedCheckIn: params.checkIn ?? null,
        requestedCheckOut: params.checkOut ?? null,
        reason: `[ADMIN] ${params.reason}`.slice(0, 500),
        status: 'APPROVED',
        reviewedById: params.adminId,
        reviewerNote: params.note?.slice(0, 500),
      },
    });
  }

  private async notifyEmployee(params: {
    companyId: string;
    employeeId: string;
    title: string;
    message: string;
  }) {
    try {
      const emp = await this.prisma.employee.findUnique({
        where: { id: params.employeeId },
        select: { userId: true },
      });
      if (emp?.userId) {
        await this.notifications.sendInternalNotification(
          params.companyId,
          emp.userId,
          params.title,
          params.message,
          'ATTENDANCE',
        );
      }
    } catch {
      // notification is best-effort; never block the correction itself
    }
  }

  /**
   * HIERARCHY LATE NOTIFICATIONS — fired on every late clock-in.
   *  Level 1 · Management:   OWNER / SUPER_ADMIN (Business Admin / Owner)
   *  Level 2 · Branch Head:  head of the employee's department branch; when the
   *                          employee has no branch (or it has no head), all
   *                          MANAGER users are notified instead
   *  Level 3 · Main HR Head: all HR_HEAD users
   *  Level 4 · Dept & Branch-wise: head of the employee's department, plus
   *                          custom roles named "HR" / "ACCOUNTS" (branch-wise
   *                          HR and accounts staff)
   * The late employee themself is never notified. A recipient that belongs to
   * several levels gets exactly ONE notification — the highest applicable
   * level wins (Level 1 > Level 2 > Level 3 > Level 4).
   */
  private async handleLateClockInNotifications(params: {
    employeeId: string;
    companyId: string;
    checkInAt: Date;
    lateMinutes: number;
    timeZone: string;
    dayStart: Date;
    dayEnd: Date;
  }) {
    try {
      const employee = await this.prisma.employee.findUnique({
        where: { id: params.employeeId },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeCode: true,
          department: {
            select: {
              headId: true,
              branch: { select: { headEmployeeId: true } },
            },
          },
        },
      });
      if (!employee) return;

      const displayName = `${employee.firstName} ${employee.lastName}`.trim();
      const code = employee.employeeCode || employee.id.slice(0, 8);
      const checkInLabel = this.formatTenantTime(
        params.checkInAt,
        params.timeZone,
      );
      const dateLabel = this.formatTenantDate(
        params.checkInAt,
        params.timeZone,
      );
      const baseMessage = `${displayName} (${code}) checked in at ${checkInLabel} — ${params.lateMinutes} min late on ${dateLabel}.`;

      // recipientId -> applicable level label (first level found wins)
      const recipients = new Map<string, string>();
      const addRecipient = (
        recipientId: string | null | undefined,
        label: string,
      ) => {
        if (!recipientId || recipientId === params.employeeId) return;
        if (!recipients.has(recipientId)) recipients.set(recipientId, label);
      };

      // Level 1 · Management (Business Admin / Owner)
      const management = await this.prisma.employee.findMany({
        where: {
          companyId: params.companyId,
          role: { in: ['OWNER', 'SUPER_ADMIN'] },
        },
        select: { id: true },
      });
      for (const mgmr of management) {
        addRecipient(mgmr.id, 'Level 1 · Management');
      }

      // Level 2 · Branch Head — falls back to all MANAGERs without a branch
      const branchHeadId = employee.department?.branch?.headEmployeeId;
      if (branchHeadId) {
        addRecipient(branchHeadId, 'Level 2 · Branch Head');
      } else {
        const managers = await this.prisma.employee.findMany({
          where: { companyId: params.companyId, role: 'MANAGER' },
          select: { id: true },
        });
        for (const mgr of managers) {
          addRecipient(mgr.id, 'Level 2 · Branch Head');
        }
      }

      // Level 3 · Main HR Head
      const mainHrUsers = await this.prisma.employee.findMany({
        where: { companyId: params.companyId, role: 'HR_HEAD' },
        select: { id: true },
      });
      for (const hr of mainHrUsers) {
        addRecipient(hr.id, 'Level 3 · Main HR Head');
      }

      // Level 4 · Department head + branch-wise HR / Accounts
      addRecipient(
        employee.department?.headId,
        'Level 4 · Dept & Branch-wise HR/Accounts',
      );
      const branchWiseStaff = await this.prisma.employee.findMany({
        where: {
          companyId: params.companyId,
          customRole: {
            name: { in: ['HR', 'ACCOUNTS'], mode: 'insensitive' },
          },
        },
        select: { id: true },
      });
      for (const staff of branchWiseStaff) {
        addRecipient(staff.id, 'Level 4 · Dept & Branch-wise HR/Accounts');
      }

      for (const [recipientId, label] of recipients) {
        await this.notifications.sendInternalNotification(
          params.companyId,
          recipientId,
          'Late Arrival Alert',
          `[Late Arrival · ${label}] ${baseMessage}`,
          'ATTENDANCE',
        );
      }

      // HABITUAL LATECOMERS — >= 5 late days in the trailing 30 days
      // (window ends today, which is itself a late day at this point).
      const windowStart = new Date(
        params.dayStart.getTime() - 29 * 24 * 60 * 60 * 1000,
      );
      const lateCount = await this.prisma.attendance.count({
        where: {
          employeeId: params.employeeId,
          date: { gte: windowStart, lte: params.dayEnd },
          OR: [{ status: 'LATE' }, { isLate: true }],
        },
      });
      if (lateCount < 5) return;

      // Warn the employee themself
      await this.notifications.sendInternalNotification(
        params.companyId,
        params.employeeId,
        'Punctuality alert',
        `You have been late ${lateCount} times in the last 30 days. Please ensure punctual check-in.`,
        'ATTENDANCE',
      );

      // HR habitual alert is deduped to once per (tenant) day per employee
      const existingHrAlert = await this.prisma.notification.findFirst({
        where: {
          companyId: params.companyId,
          title: 'Habitual latecomer alert',
          message: { contains: code },
          createdAt: { gte: params.dayStart },
        },
        select: { id: true },
      });
      if (existingHrAlert) return;

      // Fallback: when the company has no Main HR Head, alert management
      const hrRecipientIds =
        mainHrUsers.length > 0
          ? mainHrUsers.map((h) => h.id)
          : management.map((m) => m.id);

      for (const hrId of hrRecipientIds) {
        if (hrId === params.employeeId) continue;
        await this.notifications.sendInternalNotification(
          params.companyId,
          hrId,
          'Habitual latecomer alert',
          `Habitual latecomer alert: ${displayName} (${code}) has been late ${lateCount} times in the last 30 days (latest: ${checkInLabel} on ${dateLabel}).`,
          'ATTENDANCE',
        );
      }
    } catch (err: any) {
      // Notifications are best-effort; never fail the clock-in itself.
      console.error(
        '[Attendance] late-arrival notification error:',
        err?.message,
      );
    }
  }

  // ==========================================
  // FIELD / DEPUTATION ATTENDANCE APPROVALS
  // Field punches (field staff / outsource deputation placements) are
  // captured with GPS + deputation point but only count as present once an
  // HR Head (HR_HEAD / OWNER / SUPER_ADMIN) or the employee's Department
  // Head (MANAGER heading the employee's department) accepts them.
  // ==========================================

  /**
   * Alert HR Heads + the employee's Department Head that a field punch
   * awaits acceptance. Best-effort — never fails the clock-in.
   */
  private async notifyFieldClockInApprovers(params: {
    companyId: string;
    employeeId: string;
    employeeName: string;
    employeeCode: string | null;
    checkInAt: Date;
    timeZone: string;
    attendanceId: string;
    deputationPoint: string | null;
    distanceFromExpected: number | null;
    latitude: number | null;
    longitude: number | null;
  }) {
    try {
      const employee = await this.prisma.employee.findUnique({
        where: { id: params.employeeId },
        select: { department: { select: { headId: true } } },
      });

      const timeLabel = this.formatTenantTime(params.checkInAt, params.timeZone);
      const dateLabel = this.formatTenantDate(params.checkInAt, params.timeZone);
      const whereLabel = params.deputationPoint
        ? ` at ${params.deputationPoint}`
        : params.latitude != null && params.longitude != null
          ? ` at (${params.latitude.toFixed(5)}, ${params.longitude.toFixed(5)})`
          : '';
      const distanceLabel =
        params.distanceFromExpected != null
          ? `, ${params.distanceFromExpected}m from expected point`
          : '';
      const code = params.employeeCode ? ` (${params.employeeCode})` : '';
      const message = `${params.employeeName}${code} clocked in from the field at ${timeLabel} on ${dateLabel}${whereLabel}${distanceLabel}. Field attendance must be approved by HR / Dept Head to count as present.`;

      const recipients = new Set<string>();
      const hrHeads = await this.prisma.employee.findMany({
        where: { companyId: params.companyId, role: 'HR_HEAD' },
        select: { id: true },
      });
      for (const hr of hrHeads) {
        if (hr.id !== params.employeeId) recipients.add(hr.id);
      }
      const deptHeadId = employee?.department?.headId;
      if (deptHeadId && deptHeadId !== params.employeeId) {
        recipients.add(deptHeadId);
      }

      for (const recipientId of recipients) {
        await this.notifications.sendInternalNotification(
          params.companyId,
          recipientId,
          'Field attendance needs approval',
          message,
          'ATTENDANCE',
          '/workspace/attendance',
        );
      }
    } catch (err: any) {
      console.error(
        '[Attendance] field clock-in notification error:',
        err?.message,
      );
    }
  }

  /**
   * List field/deputation attendance punches by approval status.
   * Scope: HR_HEAD / OWNER / SUPER_ADMIN see the whole company; a MANAGER
   * sees only punches of employees whose department they head.
   */
  async getFieldApprovals(
    companyId: string,
    viewer: { id: string; role: string },
    status?: string,
  ) {
    const isFullAccess =
      FIELD_APPROVAL_FULL_ACCESS_ROLES.includes(viewer.role);

    let employeeScope: Record<string, unknown> | null = null;
    if (!isFullAccess) {
      if (viewer.role !== 'MANAGER') {
        throw new ForbiddenException(
          'Only an HR Head or a Department Head can view field attendance approvals.',
        );
      }
      // Department head of the employee — Department.headId
      employeeScope = { department: { headId: viewer.id } };
    }

    let fieldStatusFilter: any;
    if (!status || status === 'ALL') {
      fieldStatusFilter = { in: ['PENDING', 'APPROVED', 'REJECTED'] };
    } else if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
      fieldStatusFilter = status;
    } else {
      return [];
    }

    const records = await this.prisma.attendance.findMany({
      where: {
        companyId,
        fieldApprovalStatus: fieldStatusFilter,
        ...(employeeScope ? { employee: employeeScope } : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            profilePhoto: true,
            employeeCode: true,
            isFieldStaff: true,
            department: {
              select: {
                id: true,
                name: true,
                headId: true,
                branch: { select: { id: true, name: true } },
              },
            },
          },
        },
        branch: { select: { id: true, name: true } },
        shift: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    // Enrich with the approver display name (fieldApprovedById is a plain
    // reference, not a Prisma relation).
    const approverIds = Array.from(
      new Set(records.map((r) => r.fieldApprovedById).filter(Boolean)),
    ) as string[];
    const approvers = approverIds.length
      ? await this.prisma.employee.findMany({
          where: { id: { in: approverIds } },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const approverNames = new Map(
      approvers.map((a) => [a.id, `${a.firstName} ${a.lastName}`.trim()]),
    );

    return records.map((r) => ({
      ...r,
      fieldApprovedByName: r.fieldApprovedById
        ? approverNames.get(r.fieldApprovedById) || null
        : null,
    }));
  }

  /**
   * Accept (or reject) a field attendance punch. Only HR Heads
   * (HR_HEAD / OWNER / SUPER_ADMIN) or the employee's Department Head may
   * decide. On APPROVED the record counts as present exactly like a normal
   * clock-in; on REJECTED it never counts as present.
   */
  async reviewFieldApproval(
    reviewerId: string,
    companyId: string,
    dto: { attendanceId: string; decision: 'APPROVED' | 'REJECTED'; notes?: string },
  ) {
    const record = await this.prisma.attendance.findUnique({
      where: { id: dto.attendanceId },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: { select: { id: true, name: true, headId: true } },
          },
        },
        branch: { select: { id: true, name: true } },
      },
    });
    if (!record || record.companyId !== companyId) {
      throw new NotFoundException('Attendance record not found.');
    }
    if (record.fieldApprovalStatus === 'NOT_REQUIRED') {
      throw new BadRequestException(
        'This attendance record is a normal office clock-in and needs no field approval.',
      );
    }
    if (record.fieldApprovalStatus !== 'PENDING') {
      throw new BadRequestException(
        `This field attendance has already been ${record.fieldApprovalStatus.toLowerCase()}.`,
      );
    }

    // Authorization: HR head-level roles, or the department head of the
    // clocked-in employee.
    const reviewer = await this.prisma.employee.findUnique({
      where: { id: reviewerId },
      select: { id: true, role: true, companyId: true },
    });
    if (!reviewer || reviewer.companyId !== companyId) {
      throw new ForbiddenException(
        'You are not allowed to review field attendance for this organisation.',
      );
    }
    const isFullAccess = FIELD_APPROVAL_FULL_ACCESS_ROLES.includes(
      reviewer.role,
    );
    const isDeptHead = record.employee?.department?.headId === reviewerId;
    if (!isFullAccess && !(reviewer.role === 'MANAGER' && isDeptHead)) {
      throw new ForbiddenException(
        'Only an HR Head or the employee\'s Department Head can decide field attendance.',
      );
    }

    // Recompute the final status with the SAME rules as the normal pipeline:
    // half-day when closed below minimum hours, late when flagged late,
    // otherwise present. On REJECTED the status never counts as present
    // anywhere (payroll counts only PRESENT / HALF_DAY).
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const minFullDay = settings?.minimumHoursForFullDay ?? 8.0;

    let newStatus: string;
    if (dto.decision === 'APPROVED') {
      newStatus =
        record.workingHours != null &&
        record.workingHours > 0 &&
        record.workingHours < minFullDay
          ? 'HALF_DAY'
          : record.isLate
            ? 'LATE'
            : 'PRESENT';
    } else {
      newStatus = 'REJECTED';
    }

    const updated = await this.prisma.attendance.update({
      where: { id: record.id },
      data: {
        status: newStatus,
        isHalfDay: newStatus === 'HALF_DAY',
        fieldApprovalStatus: dto.decision,
        fieldApprovedById: reviewerId,
        fieldApprovedAt: new Date(),
        fieldApprovalNotes: dto.notes?.trim().slice(0, 500) || null,
      },
    });

    // Immutable audit trail via the shared audit service (best-effort).
    this.audit.logAction(
      companyId,
      reviewerId,
      dto.decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
      'Attendance',
      record.id,
      {
        status: record.status,
        fieldApprovalStatus: 'PENDING',
        deputationPoint: record.deputationPoint,
      },
      {
        status: newStatus,
        fieldApprovalStatus: dto.decision,
        notes: dto.notes?.trim() || null,
        deputationPoint: record.deputationPoint,
        distanceFromExpected: record.distanceFromExpected,
      },
    );

    // Tell the employee the decision (best-effort).
    await this.notifyEmployee({
      companyId,
      employeeId: record.employeeId,
      title:
        dto.decision === 'APPROVED'
          ? 'Field attendance approved'
          : 'Field attendance rejected',
      message:
        dto.decision === 'APPROVED'
          ? `Your field clock-in on ${record.date.toDateString()} was accepted by HR/Dept Head${dto.notes?.trim() ? `: ${dto.notes.trim()}` : ''}. It now counts as present.`
          : `Your field clock-in on ${record.date.toDateString()} was rejected by HR/Dept Head${dto.notes?.trim() ? `: ${dto.notes.trim()}` : ''}. It does not count as present.`,
    }).catch(() => undefined);

    return {
      message: `Field attendance ${dto.decision.toLowerCase()} for ${record.employee?.firstName ?? ''} ${record.employee?.lastName ?? ''} — status is now ${newStatus.replace('_', ' ')}.`,
      attendance: updated,
    };
  }

  private async assertCompanyEmployee(companyId: string, employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, companyId: true, firstName: true, lastName: true },
    });
    if (!employee || employee.companyId !== companyId) {
      throw new NotFoundException('Employee not found in your organisation.');
    }
    return employee;
  }

  /**
   * Admin/HR creates or fully replaces one day's attendance for an employee
   * (missed punch, device failure, admin misclick...).
   */
  async adminSetAttendance(
    adminId: string,
    companyId: string,
    dto: {
      employeeId: string;
      date: string;
      checkInTime?: string;
      checkOutTime?: string;
      status?: string;
      reason: string;
    },
  ) {
    const employee = await this.assertCompanyEmployee(
      companyId,
      dto.employeeId,
    );

    const checkIn = dto.checkInTime ? new Date(dto.checkInTime) : null;
    const checkOut = dto.checkOutTime ? new Date(dto.checkOutTime) : null;
    if (checkIn && checkOut && checkOut <= checkIn) {
      throw new BadRequestException(
        'Clock-out time must be after the clock-in time.',
      );
    }

    const refDate = new Date(dto.date);
    const derived = await this.deriveManualFields(
      companyId,
      dto.employeeId,
      refDate,
      checkIn,
      checkOut,
      dto.status,
    );

    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const { startOfDay: dayStart, endOfDay: dayEnd } = this.getTenantDayBounds(
      settings?.timeZone || 'Asia/Kolkata',
      refDate,
    );

    const existing = await this.prisma.attendance.findFirst({
      where: {
        employeeId: dto.employeeId,
        companyId,
        date: { gte: dayStart, lte: dayEnd },
      },
    });

    let record;
    if (existing) {
      // Replace sessions with a single admin-defined session
      await this.prisma.attendanceSession.deleteMany({
        where: { attendanceId: existing.id },
      });
      record = await this.prisma.attendance.update({
        where: { id: existing.id },
        data: {
          checkInTime: checkIn,
          checkOutTime: checkOut,
          workingHours: derived.workingHours,
          overtimeHours: derived.overtimeHours,
          isLate: derived.isLate,
          isHalfDay: derived.isHalfDay,
          lateMinutes: derived.lateMinutes,
          status: derived.status,
          verificationMethod: 'ADMIN_MANUAL',
          shiftId: derived.shiftId ?? existing.shiftId,
        },
      });
    } else {
      record = await this.prisma.attendance.create({
        data: {
          employeeId: dto.employeeId,
          companyId,
          date: dayStart,
          shiftDate: dayStart,
          checkInTime: checkIn,
          checkOutTime: checkOut,
          workingHours: derived.workingHours,
          overtimeHours: derived.overtimeHours,
          isLate: derived.isLate,
          isHalfDay: derived.isHalfDay,
          lateMinutes: derived.lateMinutes,
          status: derived.status,
          verificationMethod: 'ADMIN_MANUAL',
          shiftId: derived.shiftId,
        },
      });
    }

    if (checkIn) {
      await this.prisma.attendanceSession.create({
        data: {
          attendanceId: record.id,
          sessionIndex: 1,
          checkInTime: checkIn,
          checkOutTime: checkOut,
          workingHours: derived.workingHours,
          verificationMethod: 'ADMIN_MANUAL',
        },
      });
    }

    await this.writeAuditTrail({
      employeeId: dto.employeeId,
      date: dayStart,
      attendanceId: record.id,
      checkIn,
      checkOut,
      reason: dto.reason,
      adminId,
      note: existing ? 'Edited existing record' : 'Created new record',
    });

    await this.notifyEmployee({
      companyId,
      employeeId: dto.employeeId,
      title: 'Attendance updated by HR',
      message: `Your attendance for ${refDate.toDateString()} was set to ${derived.status} by an administrator. Reason: ${dto.reason}`,
    });

    return {
      message: existing
        ? `Attendance for ${employee.firstName} ${employee.lastName} on ${refDate.toDateString()} updated to ${derived.status}.`
        : `Attendance created (${derived.status}) for ${employee.firstName} ${employee.lastName} on ${refDate.toDateString()}.`,
      attendance: record,
      derived,
    };
  }

  /**
   * "Re-issue the clock": voids an employee's clock for one day so they can
   * clock in again (fixes admin misclicks, device failures, stuck sessions).
   */
  // v3.42.3 — bulk re-issue: same per-employee void as adminReissueClock,
  // applied to every active employee or a selected set. Per-employee results
  // are collected (voided / no-record / failed) so one bad row never aborts
  // the batch; every void still writes its own audit trail + notification.
  async adminReissueClockBulk(
    adminId: string,
    companyId: string,
    dto: { employeeIds?: string[]; all?: boolean; date?: string; reason: string },
  ) {
    let targets: Array<{ id: string; firstName: string; lastName: string }> = [];

    if (dto.all) {
      targets = await this.prisma.employee.findMany({
        where: { companyId, isActive: true },
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      });
    } else {
      const ids = Array.isArray(dto.employeeIds) ? dto.employeeIds.filter(Boolean) : [];
      if (ids.length === 0) {
        throw new BadRequestException(
          'Select employees or pass all: true to re-issue every active employee.',
        );
      }
      targets = await this.prisma.employee.findMany({
        where: { companyId, id: { in: ids } },
        select: { id: true, firstName: true, lastName: true },
      });
      const found = new Set(targets.map((t) => t.id));
      const missing = ids.filter((id) => !found.has(id));
      if (missing.length > 0) {
        throw new BadRequestException(
          `${missing.length} selected employee(s) not found in this company.`,
        );
      }
    }

    const results: Array<{
      employeeId: string;
      name: string;
      ok: boolean;
      voided: boolean;
      detail: string;
    }> = [];
    for (const t of targets) {
      const name = `${t.firstName} ${t.lastName}`.trim();
      try {
        const res = await this.adminReissueClock(adminId, companyId, {
          employeeId: t.id,
          date: dto.date,
          reason: dto.reason,
        });
        results.push({
          employeeId: t.id,
          name,
          ok: true,
          voided: Boolean((res as any)?.voided),
          detail: (res as any)?.message || 'Done',
        });
      } catch (err: any) {
        results.push({
          employeeId: t.id,
          name,
          ok: false,
          voided: false,
          detail: err?.response?.message || err?.message || 'Failed',
        });
      }
    }

    return {
      success: true,
      requestedCount: targets.length,
      voidedCount: results.filter((r) => r.ok && r.voided).length,
      noRecordCount: results.filter((r) => r.ok && !r.voided).length,
      failedCount: results.filter((r) => !r.ok).length,
      results,
      message:
        `Re-issued ${results.filter((r) => r.ok && r.voided).length} clock(s); ` +
        `${results.filter((r) => r.ok && !r.voided).length} had no record; ` +
        `${results.filter((r) => !r.ok).length} failed.`,
    };
  }

  async adminReissueClock(
    adminId: string,
    companyId: string,
    dto: { employeeId: string; date?: string; reason: string },
  ) {
    await this.assertCompanyEmployee(companyId, dto.employeeId);

    const refDate = dto.date ? new Date(dto.date) : new Date();
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });
    const { startOfDay: dayStart, endOfDay: dayEnd } = this.getTenantDayBounds(
      settings?.timeZone || 'Asia/Kolkata',
      refDate,
    );

    // v3.37.0 — when no explicit date is given, prefer the employee's stuck
    // OPEN session even if it started YESTERDAY (the classic "clocked out
    // yesterday, blocked today" case). Reissue then really means: void
    // whatever is holding the punch hostage and let them clock in again.
    let record: any = null;
    if (!dto.date) {
      record = await this.prisma.attendance.findFirst({
        where: { employeeId: dto.employeeId, companyId, checkOutTime: null },
        orderBy: { date: 'desc' },
        include: { sessions: true },
      });
    }
    if (!record) {
      record = await this.prisma.attendance.findFirst({
        where: {
          employeeId: dto.employeeId,
          companyId,
          date: { gte: dayStart, lte: dayEnd },
        },
        include: { sessions: true },
      });
    }

    if (!record) {
      return {
        message:
          'No attendance record exists for that date — the employee can clock in normally.',
        voided: false,
      };
    }

    await this.writeAuditTrail({
      employeeId: dto.employeeId,
      date: record.date,
      attendanceId: null,
      checkIn: record.checkInTime,
      checkOut: record.checkOutTime,
      reason: `Clock re-issued (record voided): ${dto.reason}`,
      adminId,
      note: 'Record deleted; employee can clock in again',
    });

    // Detach historical correction rows from the record so the audit trail
    // survives the delete (AttendanceCorrection.attendanceId is CASCADE).
    await this.prisma.attendanceCorrection.updateMany({
      where: { attendanceId: record.id },
      data: { attendanceId: null },
    });

    await this.prisma.attendance.delete({ where: { id: record.id } });

    await this.notifyEmployee({
      companyId,
      employeeId: dto.employeeId,
      title: 'Clock re-issued — please clock in again',
      message: `Your clock for ${record.date.toDateString()} was reset by an administrator (${dto.reason}). Please clock in again.`,
    });

    return {
      message: `Clock re-issued for ${record.date.toDateString()}. The previous record was voided and the employee can now clock in again.`,
      voided: true,
      voidedRecord: {
        id: record.id,
        status: record.status,
        checkInTime: record.checkInTime,
        checkOutTime: record.checkOutTime,
      },
    };
  }

  /** Admin/HR edits an existing attendance record by id (audit-logged). */
  async adminUpdateAttendance(
    adminId: string,
    companyId: string,
    recordId: string,
    dto: {
      checkInTime?: string;
      checkOutTime?: string;
      status?: string;
      reason: string;
    },
  ) {
    const record = await this.prisma.attendance.findUnique({
      where: { id: recordId },
    });
    if (!record || record.companyId !== companyId) {
      throw new NotFoundException('Attendance record not found.');
    }

    const checkIn = dto.checkInTime
      ? new Date(dto.checkInTime)
      : record.checkInTime;
    const checkOut = dto.checkOutTime
      ? new Date(dto.checkOutTime)
      : record.checkOutTime;
    if (checkIn && checkOut && checkOut <= checkIn) {
      throw new BadRequestException(
        'Clock-out time must be after the clock-in time.',
      );
    }

    const derived = await this.deriveManualFields(
      companyId,
      record.employeeId,
      record.date,
      checkIn,
      checkOut,
      dto.status,
    );

    await this.prisma.attendanceSession.deleteMany({
      where: { attendanceId: record.id },
    });
    if (checkIn) {
      await this.prisma.attendanceSession.create({
        data: {
          attendanceId: record.id,
          sessionIndex: 1,
          checkInTime: checkIn,
          checkOutTime: checkOut,
          workingHours: derived.workingHours,
          verificationMethod: 'ADMIN_MANUAL',
        },
      });
    }

    const updated = await this.prisma.attendance.update({
      where: { id: record.id },
      data: {
        checkInTime: checkIn,
        checkOutTime: checkOut,
        workingHours: derived.workingHours,
        overtimeHours: derived.overtimeHours,
        isLate: derived.isLate,
        isHalfDay: derived.isHalfDay,
        lateMinutes: derived.lateMinutes,
        status: derived.status,
        verificationMethod: 'ADMIN_MANUAL',
      },
    });

    await this.writeAuditTrail({
      employeeId: record.employeeId,
      date: record.date,
      attendanceId: record.id,
      checkIn,
      checkOut,
      reason: dto.reason,
      adminId,
      note: 'Record edited by id',
    });

    await this.notifyEmployee({
      companyId,
      employeeId: record.employeeId,
      title: 'Attendance corrected by HR',
      message: `Your attendance on ${record.date.toDateString()} was corrected to ${derived.status}. Reason: ${dto.reason}`,
    });

    return {
      message: `Record updated to ${derived.status}.`,
      attendance: updated,
      derived,
    };
  }

  /** Full audit history for one employee (admin view). */
  async adminAttendanceAuditTrail(companyId: string, employeeId: string) {
    await this.assertCompanyEmployee(companyId, employeeId);
    return this.prisma.attendanceCorrection.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  // ==========================================
  // COMPANY ATTENDANCE REGISTER & EXPORT
  // ==========================================
  // v3.26.0 — lightweight counters for the navbar clock-in badge:
  // presentToday = everyone who clocked in today; currentlyClockedIn = those
  // who are still in (no check-out yet).
  async getClockInCount(companyId: string) {
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
      select: { timeZone: true },
    });
    const { startOfDay, endOfDay } = this.getTenantDayBounds(
      settings?.timeZone || 'Asia/Kolkata',
    );
    const base = {
      companyId,
      date: { gte: startOfDay, lte: endOfDay },
    };
    const [presentToday, currentlyClockedIn] = await Promise.all([
      this.prisma.attendance.count({
        where: { ...base, checkInTime: { not: null } },
      }),
      this.prisma.attendance.count({
        where: { ...base, checkInTime: { not: null }, checkOutTime: null },
      }),
    ]);
    return { presentToday, currentlyClockedIn };
  }

  async getCompanyAttendanceRecords(
    companyId: string,
    query: {
      date?: string;
      departmentId?: string;
      branchId?: string;
      status?: string;
      search?: string;
    },
  ) {
    const timeZone = await this.getCompanyTimeZone(companyId);
    const targetRef = query.date ? new Date(query.date) : new Date();
    const { startOfDay: targetDate, endOfDay } = this.getTenantDayBounds(
      timeZone,
      targetRef,
    );

    // Fetch active employees. Branch scope matches employees assigned to the
    // branch directly OR via their department's branch (both layouts exist).
    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: { not: 'TERMINATED' },
        ...(query.departmentId ? { departmentId: query.departmentId } : {}),
        ...(query.branchId
          ? {
              OR: [
                { branchId: query.branchId },
                { department: { branchId: query.branchId } },
              ],
            }
          : {}),
      },
      include: {
        // v3.9.9: branch context for the branch column in the register
        branch: { select: { id: true, name: true } },
        department: {
          select: { id: true, name: true, branch: { select: { id: true, name: true } } },
        },
        designation: { select: { id: true, name: true } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    // Fetch all attendance records for targetDate
    const attendanceRecords = await this.prisma.attendance.findMany({
      where: {
        companyId,
        date: { gte: targetDate, lte: endOfDay },
      },
      include: {
        shift: true,
        sessions: { orderBy: { sessionIndex: 'asc' } },
      },
    });

    const attendanceMap = new Map<string, any>();
    attendanceRecords.forEach((att) => {
      attendanceMap.set(att.employeeId, att);
    });

    // Fetch approved leaves on targetDate
    const approvedLeaves = await this.prisma.leaveRequest.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        startDate: { lte: endOfDay },
        endDate: { gte: targetDate },
      },
    });
    const leaveMap = new Map<string, any>();
    approvedLeaves.forEach((lv) => {
      leaveMap.set(lv.employeeId, lv);
    });

    // ==========================================
    // SHIFT-AWARE REGISTER (CEO requirement, 08/12/26: "shift management and
    // their attendance is correlate"): join each employee's assigned shift for
    // the target date from the Schedule roster so the register can show the
    // shift name + time window next to attendance. One grouped query mapped by
    // employeeId; active swap/proxy overrides replace the scheduled shift
    // (overrideShiftId === null = shift given away — no shift expected).
    // ==========================================
    const registerEmployeeIds = employees.map((e) => e.id);
    const daySchedules = registerEmployeeIds.length
      ? await this.prisma.schedule.findMany({
          where: {
            companyId,
            employeeId: { in: registerEmployeeIds },
            date: { gte: targetDate, lte: endOfDay },
          },
          include: { shift: true },
        })
      : [];
    const dayScheduleMap = new Map<string, any>(
      daySchedules.map((s) => [s.employeeId, s]),
    );

    const dayOverrides = registerEmployeeIds.length
      ? await this.prisma.shiftAssignmentOverride.findMany({
          where: {
            companyId,
            employeeId: { in: registerEmployeeIds },
            date: { gte: targetDate, lte: endOfDay },
            status: 'ACTIVE',
          },
          select: { employeeId: true, overrideShiftId: true },
        })
      : [];
    const dayOverrideMap = new Map<string, string | null>(
      dayOverrides.map((o) => [o.employeeId, o.overrideShiftId]),
    );

    // Swap targets may point at a shift no roster row references — load those
    // templates once so override rows can resolve their shift names.
    const dayOverrideShiftIds = Array.from(
      new Set(
        dayOverrides
          .map((o) => o.overrideShiftId)
          .filter(
            (id): id is string =>
              !!id && !daySchedules.some((s) => s.shift?.id === id),
          ),
      ),
    );
    const dayOverrideShifts = dayOverrideShiftIds.length
      ? await this.prisma.shift.findMany({
          where: { id: { in: dayOverrideShiftIds }, companyId },
        })
      : [];
    const dayOverrideShiftMap = new Map(
      dayOverrideShifts.map((s) => [s.id, s]),
    );

    // Merge employee records
    let rows = employees.map((emp) => {
      const att = attendanceMap.get(emp.id);
      const leave = leaveMap.get(emp.id);

      let status = 'ABSENT';
      if (att) {
        status = att.status;
      } else if (leave) {
        status = 'ON_LEAVE';
      }

      // Effective assigned shift for the day: active swap/proxy override wins,
      // then the scheduled roster shift, then the shift stamped on the
      // attendance record (clock-in fallback), else null.
      const overrideShiftId = dayOverrideMap.get(emp.id);
      const daySchedule = dayScheduleMap.get(emp.id);
      const effectiveShift =
        overrideShiftId !== undefined
          ? overrideShiftId
            ? dayOverrideShiftMap.get(overrideShiftId) || null
            : null // shift given away via swap
          : daySchedule?.shift || att?.shift || null;

      return {
        id: att ? att.id : `virt-${emp.id}`,
        employeeId: emp.id,
        employeeCode: emp.employeeCode || emp.id.substring(0, 8),
        name: `${emp.firstName} ${emp.lastName}`.trim(),
        email: emp.email,
        avatar: emp.profilePhoto || null,
        role: emp.role,
        department: emp.department?.name || 'Unassigned',
        departmentId: emp.departmentId,
        // Employees carry their own branch assignment in the newer org model;
        // fall back to the department's branch for legacy setups.
        branch: emp.branch?.name || emp.department?.branch?.name || null,
        branchId: emp.branchId || emp.department?.branch?.id || null,
        designation: emp.designation?.name || emp.role,
        date: this.formatTenantDate(targetDate, timeZone),
        checkInTime: att?.checkInTime || null,
        checkOutTime: att?.checkOutTime || null,
        workingHours: att?.workingHours ?? 0,
        overtimeHours: att?.overtimeHours ?? 0,
        isLate: att?.isLate ?? false,
        isHalfDay: att?.isHalfDay ?? false,
        lateMinutes: att?.lateMinutes ?? null,
        verificationMethod: att?.verificationMethod || 'NONE',
        // v3.36.0 — exact punch coordinates for HR/Admin (field staff).
        // deputationPoint / distanceFromExpected / clockInAddress were
        // already returned below; the raw GPS pair + accuracy complete the
        // picture so the register & live views can show and map the spot.
        clockInLatitude: att?.clockInLatitude ?? null,
        clockInLongitude: att?.clockInLongitude ?? null,
        clockInAccuracy: att?.clockInAccuracy ?? null,
        // Shift-aware register fields (additive). shiftName now reflects the
        // day's roster assignment (swap override → schedule → attendance
        // punch), preserving the previous 'Standard' fallback when no shift
        // assignment exists anywhere.
        shiftId: effectiveShift?.id ?? null,
        shiftName: effectiveShift?.name || att?.shift?.name || 'Standard',
        shiftTime: effectiveShift
          ? `${effectiveShift.startTime} - ${effectiveShift.endTime}`
          : null,
        shiftStartTime: effectiveShift?.startTime ?? null,
        shiftEndTime: effectiveShift?.endTime ?? null,
        shiftIsNightShift: effectiveShift?.isNightShift ?? false,
        shiftSource:
          overrideShiftId !== undefined
            ? 'OVERRIDE'
            : daySchedule
              ? 'SCHEDULE'
              : att?.shift
                ? 'ATTENDANCE'
                : 'NONE',
        isDayOff:
          overrideShiftId === null || (daySchedule?.isDayOff ?? false),
        status,
        // Field / deputation context for the register UI
        fieldApprovalStatus: att?.fieldApprovalStatus || 'NOT_REQUIRED',
        deputationPoint: att?.deputationPoint || null,
        distanceFromExpected: att?.distanceFromExpected ?? null,
        clockInAddress: att?.clockInAddress || null,
        leaveType: leave?.type || null,
      };
    });

    // Filter by search
    if (query.search) {
      const q = query.search.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.email?.toLowerCase().includes(q) ||
          r.employeeCode.toLowerCase().includes(q) ||
          r.department.toLowerCase().includes(q),
      );
    }

    // Compute stats
    const stats = {
      total: rows.length,
      present: rows.filter(
        (r) =>
          r.status === 'PRESENT' ||
          r.status === 'LATE' ||
          r.status === 'PROXY_SHIFT_SWAP',
      ).length,
      late: rows.filter((r) => r.isLate || r.status === 'LATE').length,
      halfDay: rows.filter((r) => r.status === 'HALF_DAY' || r.isHalfDay)
        .length,
      absent: rows.filter((r) => r.status === 'ABSENT').length,
      onLeave: rows.filter((r) => r.status === 'ON_LEAVE').length,
      // Field / deputation punches awaiting HR / Dept-Head acceptance
      pendingFieldApproval: rows.filter(
        (r) => r.fieldApprovalStatus === 'PENDING',
      ).length,
    };

    // Filter by status if requested
    if (query.status && query.status !== 'ALL') {
      rows = rows.filter((r) => r.status === query.status);
    }

    return {
      date: this.formatTenantDate(targetDate, timeZone),
      stats,
      records: rows,
    };
  }

  async exportCompanyAttendanceCsv(
    companyId: string,
    query: {
      date?: string;
      departmentId?: string;
      branchId?: string;
      status?: string;
      search?: string;
    },
  ): Promise<string> {
    const { records } = await this.getCompanyAttendanceRecords(
      companyId,
      query,
    );

    const headers = [
      'Employee ID',
      'Employee Name',
      'Email',
      'Department',
      'Designation',
      'Date',
      'Status',
      'Check In',
      'Check Out',
      'Working Hours',
      'Overtime Hours',
      'Late',
      'Half Day',
      'Verification Method',
    ];

    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const csvRows = [headers.join(',')];

    for (const r of records) {
      const checkInStr = r.checkInTime
        ? new Date(r.checkInTime).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })
        : '--:--';
      const checkOutStr = r.checkOutTime
        ? new Date(r.checkOutTime).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })
        : '--:--';

      const row = [
        escapeCsv(r.employeeCode),
        escapeCsv(r.name),
        escapeCsv(r.email),
        escapeCsv(r.department),
        escapeCsv(r.designation),
        escapeCsv(r.date),
        escapeCsv(r.status),
        escapeCsv(checkInStr),
        escapeCsv(checkOutStr),
        escapeCsv(r.workingHours),
        escapeCsv(r.overtimeHours),
        escapeCsv(r.isLate ? 'YES' : 'NO'),
        escapeCsv(r.isHalfDay ? 'YES' : 'NO'),
        escapeCsv(r.verificationMethod),
      ];
      csvRows.push(row.join(','));
    }

    // UTF-8 BOM for Excel / external parsers
    return '\uFEFF' + csvRows.join('\r\n');
  }

  // ==========================================
  // LATE REPORT (per-month, per-employee late tracking)
  // ==========================================

  /**
   * Aggregated late-arrival report for one calendar month (interpreted in the
   * tenant timezone). A record counts as late when status = 'LATE' or the
   * isLate flag is set — both paths (live clock-in, daily cron, admin manual)
   * populate them. habitualLate is true when the employee was late >= 5 days
   * in that month.
   */
  async getLateReport(
    companyId: string,
    month?: number,
    year?: number,
    branchId?: string,
  ) {
    const timeZone = await this.getCompanyTimeZone(companyId);

    // Defaults: the current calendar month in the tenant timezone
    let defaultYear: number;
    let defaultMonth: number;
    try {
      const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
      });
      const [yStr, mStr] = fmt.format(new Date()).split('-');
      defaultYear = Number(yStr);
      defaultMonth = Number(mStr);
    } catch {
      defaultYear = new Date().getUTCFullYear();
      defaultMonth = new Date().getUTCMonth() + 1;
    }

    const targetMonth = month ?? defaultMonth;
    const targetYear = year ?? defaultYear;
    if (
      !Number.isInteger(targetMonth) ||
      targetMonth < 1 ||
      targetMonth > 12
    ) {
      throw new BadRequestException('month must be an integer between 1 and 12.');
    }
    if (
      !Number.isInteger(targetYear) ||
      targetYear < 2000 ||
      targetYear > 2100
    ) {
      throw new BadRequestException('year must be a sensible 4-digit year.');
    }

    // Tenant-timezone bounds of the requested month
    const { startOfDay: monthStart } = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(targetYear, targetMonth - 1, 1)),
    );
    const { startOfDay: nextMonthStart } = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(targetYear, targetMonth, 1)),
    );
    const monthEnd = new Date(nextMonthStart.getTime() - 1);

    const records = await this.prisma.attendance.findMany({
      where: {
        companyId,
        date: { gte: monthStart, lte: monthEnd },
        OR: [{ status: 'LATE' }, { isLate: true }],
        // v3.36.0 — match direct branch assignment too, not only the
        // department's branch.
        ...(branchId
          ? { employee: { OR: [{ branchId }, { department: { branchId } }] } }
          : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: { select: { name: true } },
            department: {
              select: { name: true, branch: { select: { name: true } } },
            },
          },
        },
      },
      orderBy: { date: 'asc' },
    });

    const rowsMap = new Map<
      string,
      {
        employeeId: string;
        employeeCode: string;
        name: string;
        designation: string;
        department: string;
        branch: string;
        lateCount: number;
        totalLateMinutes: number;
        lastLateDate: string | null;
        incidents: { date: string; checkInTime: string | null; lateMinutes: number | null }[];
      }
    >();

    for (const rec of records) {
      const emp = rec.employee;
      if (!emp) continue;
      let row = rowsMap.get(emp.id);
      if (!row) {
        row = {
          employeeId: emp.id,
          employeeCode: emp.employeeCode || emp.id.slice(0, 8),
          name: `${emp.firstName} ${emp.lastName}`.trim(),
          designation: emp.designation?.name || 'Unassigned',
          department: emp.department?.name || 'Unassigned',
          branch: emp.department?.branch?.name || 'Unassigned',
          lateCount: 0,
          totalLateMinutes: 0,
          lastLateDate: null,
          incidents: [],
        };
        rowsMap.set(emp.id, row);
      }

      const dateLabel = this.formatTenantDate(rec.date, timeZone);
      row.lateCount += 1;
      row.totalLateMinutes += rec.lateMinutes ?? 0;
      if (!row.lastLateDate || dateLabel > row.lastLateDate) {
        row.lastLateDate = dateLabel;
      }
      row.incidents.push({
        date: dateLabel,
        checkInTime: rec.checkInTime
          ? this.formatTenantTime(rec.checkInTime, timeZone)
          : null,
        lateMinutes: rec.lateMinutes ?? null,
      });
    }

    const rows = Array.from(rowsMap.values())
      .map((row) => ({
        ...row,
        habitualLate: row.lateCount >= 5,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      month: targetMonth,
      year: targetYear,
      rows,
      summary: {
        employeesWithLates: rows.length,
        totalLateIncidents: rows.reduce((sum, r) => sum + r.lateCount, 0),
        totalLateMinutes: rows.reduce((sum, r) => sum + r.totalLateMinutes, 0),
        habitualCount: rows.filter((r) => r.habitualLate).length,
      },
    };
  }

  /** CSV export of the late report (UTF-8 BOM, Excel-friendly). */
  async exportLateReportCsv(
    companyId: string,
    month?: number,
    year?: number,
    branchId?: string,
  ): Promise<string> {
    const report = await this.getLateReport(companyId, month, year, branchId);

    const headers = [
      'Employee Code',
      'Name',
      'Department',
      'Branch',
      'Late Days',
      'Total Late Minutes',
      'Habitual',
    ];

    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const csvRows = [headers.map(escapeCsv).join(',')];
    for (const r of report.rows) {
      csvRows.push(
        [
          escapeCsv(r.employeeCode),
          escapeCsv(r.name),
          escapeCsv(r.department),
          escapeCsv(r.branch),
          escapeCsv(r.lateCount),
          escapeCsv(r.totalLateMinutes),
          escapeCsv(r.habitualLate ? 'YES' : 'NO'),
        ].join(','),
      );
    }

    return '\uFEFF' + csvRows.join('\r\n');
  }

  // ==========================================
  // ATTENDANCE DETAIL REPORT (monthly, per-day punches — Reports page)
  // CEO req, Dec 2026: the reports-page attendance view must show clock-in /
  // clock-out and every punch detail, not just aggregates. One flat row per
  // attendance day in the tenant timezone, shift-aware, with multi-punch
  // sessions attached.
  // ==========================================

  async getCompanyAttendanceDetail(
    companyId: string,
    query: {
      month?: number;
      year?: number;
      branchId?: string;
      departmentId?: string;
      status?: string;
      search?: string;
    },
  ) {
    const timeZone = await this.getCompanyTimeZone(companyId);

    // Defaults: the current calendar month in the tenant timezone
    let defaultYear: number;
    let defaultMonth: number;
    try {
      const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
      });
      const [yStr, mStr] = fmt.format(new Date()).split('-');
      defaultYear = Number(yStr);
      defaultMonth = Number(mStr);
    } catch {
      defaultYear = new Date().getUTCFullYear();
      defaultMonth = new Date().getUTCMonth() + 1;
    }

    const targetMonth = query.month ?? defaultMonth;
    const targetYear = query.year ?? defaultYear;
    if (
      !Number.isInteger(targetMonth) ||
      targetMonth < 1 ||
      targetMonth > 12
    ) {
      throw new BadRequestException('month must be an integer between 1 and 12.');
    }
    if (
      !Number.isInteger(targetYear) ||
      targetYear < 2000 ||
      targetYear > 2100
    ) {
      throw new BadRequestException('year must be a sensible 4-digit year.');
    }

    // Tenant-timezone bounds of the requested month (same as getLateReport)
    const { startOfDay: monthStart } = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(targetYear, targetMonth - 1, 1)),
    );
    const { startOfDay: nextMonthStart } = this.getTenantDayBounds(
      timeZone,
      new Date(Date.UTC(targetYear, targetMonth, 1)),
    );
    const monthEnd = new Date(nextMonthStart.getTime() - 1);

    const records = await this.prisma.attendance.findMany({
      where: {
        companyId,
        date: { gte: monthStart, lte: monthEnd },
        ...(query.branchId
          ? {
              employee: {
                OR: [
                  { branchId: query.branchId },
                  { department: { branchId: query.branchId } },
                ],
              },
            }
          : {}),
        ...(query.departmentId ? { employee: { departmentId: query.departmentId } } : {}),
      },
      include: {
        shift: true,
        sessions: { orderBy: { sessionIndex: 'asc' } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            branch: { select: { id: true, name: true } },
            designation: { select: { name: true } },
            department: {
              select: { name: true, branch: { select: { name: true } } },
            },
          },
        },
      },
      orderBy: [{ date: 'asc' }, { employee: { firstName: 'asc' } }],
    });

    let rows = records.map((rec) => {
      const emp = rec.employee;
      return {
        id: rec.id,
        employeeId: emp?.id || rec.employeeId,
        employeeCode: emp?.employeeCode || rec.employeeId.slice(0, 8),
        name: emp ? `${emp.firstName} ${emp.lastName}`.trim() : 'Unknown',
        department: emp?.department?.name || 'Unassigned',
        branch: emp?.branch?.name || emp?.department?.branch?.name || 'Unassigned',
        designation: emp?.designation?.name || 'Unassigned',
        date: this.formatTenantDate(rec.date, timeZone),
        checkInTime: rec.checkInTime
          ? this.formatTenantTime(rec.checkInTime, timeZone)
          : null,
        checkOutTime: rec.checkOutTime
          ? this.formatTenantTime(rec.checkOutTime, timeZone)
          : null,
        shiftName: rec.shift?.name || 'Standard',
        status: rec.status,
        workingHours: rec.workingHours ?? 0,
        overtimeHours: rec.overtimeHours ?? 0,
        isLate: rec.isLate,
        lateMinutes: rec.lateMinutes ?? null,
        isHalfDay: rec.isHalfDay,
        verificationMethod: rec.verificationMethod || 'NONE',
        fieldApprovalStatus: rec.fieldApprovalStatus || 'NOT_REQUIRED',
        deputationPoint: rec.deputationPoint || null,
        clockInAddress: rec.clockInAddress || null,
        // Multi-punch detail (reissued / proxy punches live here)
        sessions: rec.sessions.map((s) => ({
          sessionIndex: s.sessionIndex,
          checkInTime: s.checkInTime
            ? this.formatTenantTime(s.checkInTime, timeZone)
            : null,
          checkOutTime: s.checkOutTime
            ? this.formatTenantTime(s.checkOutTime, timeZone)
            : null,
          workingHours: s.workingHours ?? 0,
          verificationMethod: s.verificationMethod || 'NONE',
        })),
      };
    });

    if (query.status && query.status !== 'ALL') {
      rows = rows.filter((r) => r.status === query.status);
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.employeeCode.toLowerCase().includes(q) ||
          r.department.toLowerCase().includes(q),
      );
    }

    return {
      month: targetMonth,
      year: targetYear,
      rows,
      summary: {
        employees: new Set(rows.map((r) => r.employeeId)).size,
        totalDays: rows.length,
        present: rows.filter(
          (r) =>
            r.status === 'PRESENT' ||
            r.status === 'LATE' ||
            r.status === 'PROXY_SHIFT_SWAP',
        ).length,
        late: rows.filter((r) => r.isLate || r.status === 'LATE').length,
        halfDay: rows.filter((r) => r.status === 'HALF_DAY' || r.isHalfDay)
          .length,
        absent: rows.filter((r) => r.status === 'ABSENT').length,
        onLeave: rows.filter((r) => r.status === 'ON_LEAVE').length,
        totalHours: Number(
          rows.reduce((sum, r) => sum + (r.workingHours || 0), 0).toFixed(1),
        ),
        totalOvertime: Number(
          rows.reduce((sum, r) => sum + (r.overtimeHours || 0), 0).toFixed(1),
        ),
      },
    };
  }

  /** CSV export of the monthly attendance detail report (UTF-8 BOM). */
  async exportCompanyAttendanceDetailCsv(
    companyId: string,
    query: {
      month?: number;
      year?: number;
      branchId?: string;
      departmentId?: string;
      status?: string;
      search?: string;
    },
  ): Promise<string> {
    const report = await this.getCompanyAttendanceDetail(companyId, query);

    const headers = [
      'Date',
      'Employee Code',
      'Employee Name',
      'Department',
      'Branch',
      'Designation',
      'Shift',
      'Status',
      'Clock In',
      'Clock Out',
      'Working Hours',
      'Overtime Hours',
      'Late Minutes',
      'Half Day',
      'Verification',
      'OD / Deputation Point',
    ];

    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const csvRows = [headers.map(escapeCsv).join(',')];
    for (const r of report.rows) {
      csvRows.push(
        [
          escapeCsv(r.date),
          escapeCsv(r.employeeCode),
          escapeCsv(r.name),
          escapeCsv(r.department),
          escapeCsv(r.branch),
          escapeCsv(r.designation),
          escapeCsv(r.shiftName),
          escapeCsv(r.status),
          escapeCsv(r.checkInTime || '--:--'),
          escapeCsv(r.checkOutTime || '--:--'),
          escapeCsv(r.workingHours),
          escapeCsv(r.overtimeHours),
          escapeCsv(r.lateMinutes ?? ''),
          escapeCsv(r.isHalfDay ? 'YES' : 'NO'),
          escapeCsv(r.verificationMethod),
          escapeCsv(r.deputationPoint || ''),
        ].join(','),
      );
    }

    return '\uFEFF' + csvRows.join('\r\n');
  }

  /**
   * Per-employee late-coming SUMMARY for one month (frontend surface for the
   * "No late coming information is shown" complaint): every active employee
   * with { lateDays, totalLateMinutes, worstLateMinutes } — zeros included so
   * the UI can render the full roster. Builds on getLateReport so the late
   * definition (status LATE / isLate flag, shift + grace aware) stays the same.
   */
  async getLateSummary(
    companyId: string,
    month?: number,
    year?: number,
    branchId?: string,
  ) {
    const report = await this.getLateReport(companyId, month, year, branchId);

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: { not: 'TERMINATED' },
        // v3.36.0 — direct branch assignment OR department-inherited branch.
        ...(branchId ? { OR: [{ branchId }, { department: { branchId } }] } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        designation: { select: { name: true } },
        department: { select: { name: true, branch: { select: { name: true } } } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    const lateByEmp = new Map(
      report.rows.map((row: any) => [row.employeeId, row]),
    );

    const rows = employees
      .map((emp) => {
        const late = lateByEmp.get(emp.id);
        const worstLateMinutes = late
          ? late.incidents.reduce(
              (worst: number, i: any) => Math.max(worst, i.lateMinutes ?? 0),
              0,
            )
          : 0;
        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode || emp.id.slice(0, 8),
          name: `${emp.firstName} ${emp.lastName}`.trim(),
          designation: emp.designation?.name || 'Unassigned',
          department: emp.department?.name || 'Unassigned',
          branch: emp.department?.branch?.name || 'Unassigned',
          lateDays: late?.lateCount ?? 0,
          totalLateMinutes: late?.totalLateMinutes ?? 0,
          worstLateMinutes,
          habitualLate: (late?.lateCount ?? 0) >= 5,
        };
      })
      .sort(
        (a, b) =>
          b.lateDays - a.lateDays ||
          b.totalLateMinutes - a.totalLateMinutes ||
          a.name.localeCompare(b.name),
      );

    return {
      month: report.month,
      year: report.year,
      rows,
      summary: {
        employeesTracked: rows.length,
        employeesWithLates: rows.filter((r) => r.lateDays > 0).length,
        totalLateIncidents: rows.reduce((s, r) => s + r.lateDays, 0),
        totalLateMinutes: rows.reduce((s, r) => s + r.totalLateMinutes, 0),
        worstLateMinutes: rows.reduce((s, r) => Math.max(s, r.worstLateMinutes), 0),
      },
    };
  }

  // ==========================================
  // SHIFT-START REMINDER PREFERENCE (self-service)
  // ==========================================

  async getShiftReminderPreference(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { shiftReminderMinutes: true },
    });
    return { reminderMinutes: employee?.shiftReminderMinutes ?? 15 };
  }

  async updateShiftReminderPreference(employeeId: string, minutes?: number) {
    const reminderMinutes = minutes ?? 15;
    if (
      !Number.isInteger(reminderMinutes) ||
      reminderMinutes < 5 ||
      reminderMinutes > 120
    ) {
      throw new BadRequestException(
        'reminderMinutes must be an integer between 5 and 120.',
      );
    }
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { shiftReminderMinutes: reminderMinutes },
    });
    return {
      reminderMinutes,
      message: `Shift reminder set to ${reminderMinutes} minutes before your shift starts.`,
    };
  }
}
