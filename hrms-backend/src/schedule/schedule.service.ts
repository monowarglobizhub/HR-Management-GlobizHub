import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  BulkAssignScheduleDto,
  BulkAssignDepartmentDto,
  ApplyRotationPatternDto,
  QueryRosterMatrixDto,
} from './dto/schedule-operations.dto';

export interface ShiftComplianceConflict {
  employeeId: string;
  employeeName?: string;
  date: string;
  type: 'REST_PERIOD_VIOLATION' | 'MAX_CONSECUTIVE_DAYS_VIOLATION';
  message: string;
  severity: 'WARNING' | 'ERROR';
}

// "On Shift Now" payload types (CEO requirement, 08/12/26)
export interface OnShiftEmployee {
  id: string;
  firstName: string;
  lastName: string;
  employeeCode: string | null;
  department: string;
  designation: string;
  profilePhoto: string | null;
  clockedInToday: boolean;
  attendanceStatus: string | null;
  clockInTime: Date | null;
  clockOutTime: Date | null;
  isPresent: boolean;
}

export interface OnShiftGroup {
  shiftId: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  isNightShift: boolean;
  isOvernight: boolean;
  isNow: boolean;
  status: 'ACTIVE' | 'UPCOMING' | 'ENDED';
  employees: OnShiftEmployee[];
}

@Injectable()
export class ScheduleService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
  ) {}

  // 1. Get schedule for the logged-in employee (Upcoming 7 days)
  async getMySchedule(employeeId: string, companyId: string) {
    // v3.38.0 FIX — schedule rows are stored at UTC midnight (setUTCHours
    // everywhere else); this window used LOCAL midnight, so on servers west
    // of UTC today's row fell before the window start and vanished, and the
    // range spanned 8 days instead of 7. Use UTC midnight consistently.
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const nextWeek = new Date(today);
    nextWeek.setUTCDate(today.getUTCDate() + 7);

    const schedules = await this.prisma.schedule.findMany({
      where: {
        employeeId,
        companyId,
        date: { gte: today, lte: nextWeek },
      },
      include: {
        shift: true,
      },
      orderBy: { date: 'asc' },
    });

    const overrides = await this.prisma.shiftAssignmentOverride.findMany({
      where: {
        employeeId,
        companyId,
        date: { gte: today, lte: nextWeek },
        status: 'ACTIVE',
      },
      include: {
        overrideShift: true,
        relatedSwapRequest: {
          include: {
            requester: {
              select: { id: true, firstName: true, lastName: true },
            },
            target: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
    });

    return schedules.map((schedule) => {
      const override = overrides.find(
        (o) => o.date.toDateString() === schedule.date.toDateString(),
      );
      if (override) {
        return {
          ...schedule,
          isOverride: true,
          originalShift: schedule.shift,
          isDayOff:
            override.overrideShiftId === null ? true : schedule.isDayOff,
          shift: override.overrideShift,
          overrideSource: override.source,
          relatedSwapRequest: override.relatedSwapRequest,
        };
      }
      return schedule;
    });
  }

  // 2. Admin/Manager: Create a new Shift Template
  async createShift(
    companyId: string,
    dto: any,
    userRole: string,
    actorId?: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins and HR Heads can create shift templates.',
      );
    }
    const shift = await this.prisma.shift.create({
      data: { ...dto, companyId },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Shift',
      shift.id,
      null,
      { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
    );

    return shift;
  }

  // 3. Get all Shift Templates for the Company
  async getShifts(companyId: string) {
    return this.prisma.shift.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      // v3.41.0 — shift-wise supervisor + responsibilities for the roster
      include: {
        supervisor: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            designation: { select: { name: true } },
          },
        },
      },
    });
  }

  // 4. Admin/Manager: Update a Shift Template
  async updateShift(
    shiftId: string,
    companyId: string,
    dto: any,
    userRole: string,
    actorId?: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins and HR Heads can edit shift templates.',
      );
    }

    const shift = await this.prisma.shift.findFirst({
      where: { id: shiftId, companyId },
    });
    if (!shift)
      throw new NotFoundException('Shift not found in your organization.');

    const updated = await this.prisma.shift.update({
      where: { id: shiftId },
      data: dto,
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'Shift',
      shiftId,
      { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
      {
        name: updated.name,
        startTime: updated.startTime,
        endTime: updated.endTime,
      },
    );

    return updated;
  }

  // 5. Admin: Delete a Shift Template
  async deleteShift(
    shiftId: string,
    companyId: string,
    userRole: string,
    actorId?: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      throw new ForbiddenException('Only Admins can delete shifts.');
    }

    const shift = await this.prisma.shift.findFirst({
      where: { id: shiftId, companyId },
    });
    if (!shift)
      throw new NotFoundException('Shift not found in your organization.');

    const deleted = await this.prisma.shift.delete({
      where: { id: shiftId },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'DELETE',
      'Shift',
      shiftId,
      { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
      null,
    );

    return deleted;
  }

  // ========================================================
  // ENTERPRISE SAAS: RBAC MANAGER SCOPING HELPER
  // ========================================================
  private async assertManagerScope(
    companyId: string,
    actorId: string,
    userRole: string,
    targetEmployeeIds: string[],
  ): Promise<void> {
    if (['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      return; // Full organization access
    }

    if (userRole === 'MANAGER') {
      const manager = await this.prisma.employee.findUnique({
        where: { id: actorId },
        select: {
          id: true,
          departmentId: true,
          directReports: { select: { id: true } },
        },
      });

      if (!manager) {
        throw new ForbiddenException(
          'Manager profile not found in organization.',
        );
      }

      const directReportSet = new Set(manager.directReports.map((d) => d.id));

      const employees = await this.prisma.employee.findMany({
        where: { id: { in: targetEmployeeIds }, companyId },
        select: {
          id: true,
          departmentId: true,
          firstName: true,
          lastName: true,
        },
      });

      // v3.38.0 — a foreign-company employeeId resolved to NO row here and
      // was silently accepted (schedules created for it). Every requested
      // employee must exist in this company.
      if (employees.length !== targetEmployeeIds.length) {
        throw new ForbiddenException(
          'One or more selected employees do not exist in your organisation.',
        );
      }

      for (const emp of employees) {
        const isDirect = directReportSet.has(emp.id);
        const isSameDept =
          manager.departmentId && emp.departmentId === manager.departmentId;
        if (!isDirect && !isSameDept) {
          throw new ForbiddenException(
            `You only have permission to manage shifts for employees in your department or direct reports. Access denied for ${emp.firstName} ${emp.lastName}.`,
          );
        }
      }
      return;
    }

    throw new ForbiddenException(
      'You do not have permission to schedule or assign shifts.',
    );
  }

  // ========================================================
  // ENTERPRISE SAAS: LABOR COMPLIANCE & REST-PERIOD AUDIT
  // ========================================================
  /**
   * Validates statutory rest rules:
   * 1. 11-Hour Minimum Rest Period between shifts (Factories Act / EU Directive).
   * 2. Max 6 Consecutive Working Days without a statutory weekly rest day.
   */
  async validateShiftCompliance(
    companyId: string,
    employeeId: string,
    date: Date,
    targetShift: any | null,
    isDayOff: boolean,
  ): Promise<ShiftComplianceConflict[]> {
    const conflicts: ShiftComplianceConflict[] = [];
    const dateStr = date.toISOString().split('T')[0];

    // If day off, rest period violation won't occur on this day
    if (isDayOff || !targetShift) {
      return conflicts;
    }

    const [tHours, tMinutes] = (targetShift.startTime || '09:00')
      .split(':')
      .map(Number);
    const targetStart = new Date(date);
    targetStart.setUTCHours(tHours, tMinutes, 0, 0);

    // 1. Check Previous Day Shift (Did it end less than 11 hours before targetStart?)
    const prevDate = new Date(date);
    prevDate.setUTCDate(prevDate.getUTCDate() - 1);
    prevDate.setUTCHours(0, 0, 0, 0);

    const prevSchedule = await this.prisma.schedule.findFirst({
      where: { employeeId, companyId, date: prevDate },
      include: { shift: true },
    });

    if (prevSchedule && !prevSchedule.isDayOff && prevSchedule.shift) {
      const [pEndH, pEndM] = (prevSchedule.shift.endTime || '17:00')
        .split(':')
        .map(Number);
      const prevEnd = new Date(prevDate);

      // If previous shift was a night shift or cross-midnight
      if (
        prevSchedule.shift.isNightShift ||
        pEndH < Number(prevSchedule.shift.startTime.split(':')[0])
      ) {
        // Ends on current date morning
        prevEnd.setUTCDate(prevEnd.getUTCDate() + 1);
      }
      prevEnd.setUTCHours(pEndH, pEndM, 0, 0);

      const restHours =
        (targetStart.getTime() - prevEnd.getTime()) / (1000 * 60 * 60);

      if (restHours < 11 && restHours >= 0) {
        conflicts.push({
          employeeId,
          date: dateStr,
          type: 'REST_PERIOD_VIOLATION',
          message: `Rest period after ${prevSchedule.shift.name} (${prevSchedule.shift.endTime}) is only ${restHours.toFixed(1)} hours (minimum 11h required by statutory standards).`,
          severity: 'WARNING',
        });
      }
    }

    // 2. Check Consecutive Working Days (Max 6 consecutive working days without a Day Off)
    const weekStart = new Date(date);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);
    weekStart.setUTCHours(0, 0, 0, 0);

    const pastSchedules = await this.prisma.schedule.findMany({
      where: {
        employeeId,
        companyId,
        date: { gte: weekStart, lt: date },
      },
      orderBy: { date: 'desc' },
    });

    let consecutiveDays = 1; // including today
    for (const s of pastSchedules) {
      if (s.isDayOff || !s.shiftId) {
        break;
      }
      consecutiveDays++;
    }

    if (consecutiveDays > 6) {
      conflicts.push({
        employeeId,
        date: dateStr,
        type: 'MAX_CONSECUTIVE_DAYS_VIOLATION',
        message: `Employee is scheduled for ${consecutiveDays} consecutive working days without a statutory weekly rest day.`,
        severity: 'WARNING',
      });
    }

    return conflicts;
  }

  // 6. Assign Schedule to an Employee (Enhanced with Manager Scope & Compliance)
  async assignSchedule(
    companyId: string,
    dto: any,
    userRole: string,
    actorId?: string,
  ) {
    await this.assertManagerScope(companyId, actorId || '', userRole, [
      dto.employeeId,
    ]);

    const targetDate = new Date(dto.date);
    targetDate.setUTCHours(0, 0, 0, 0);

    let targetShift: any = null;
    if (dto.shiftId && !dto.isDayOff) {
      // v3.38.0 — shift templates are tenant-scoped; the global findUnique
      // accepted another company's shift id.
      targetShift = await this.prisma.shift.findFirst({
        where: { id: dto.shiftId, companyId },
      });
    }

    // Compliance Check
    const conflicts = await this.validateShiftCompliance(
      companyId,
      dto.employeeId,
      targetDate,
      targetShift,
      dto.isDayOff || false,
    );

    if (conflicts.length > 0 && !dto.overrideConflict) {
      return {
        success: false,
        requiresOverride: true,
        conflicts,
        message:
          'Statutory compliance conflicts detected. Pass overrideConflict: true with justification to proceed.',
      };
    }

    const schedule = await this.prisma.schedule.upsert({
      where: {
        employeeId_date: {
          employeeId: dto.employeeId,
          date: targetDate,
        },
      },
      update: {
        shiftId: dto.shiftId || null,
        isDayOff: dto.isDayOff || false,
      },
      create: {
        employeeId: dto.employeeId,
        companyId,
        shiftId: dto.shiftId || null,
        date: targetDate,
        isDayOff: dto.isDayOff || false,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'Schedule',
      schedule.id,
      null,
      {
        employeeId: dto.employeeId,
        date: dto.date,
        shiftId: dto.shiftId,
        isDayOff: dto.isDayOff,
        conflictsOverridden: conflicts.length > 0 ? conflicts : undefined,
      },
    );

    return {
      success: true,
      schedule,
      conflicts,
    };
  }

  // ========================================================
  // ENTERPRISE SAAS: BULK ROSTER ASSIGNMENT
  // ========================================================
  async bulkAssignSchedule(
    companyId: string,
    dto: BulkAssignScheduleDto,
    userRole: string,
    actorId?: string,
  ) {
    // 1. Resolve Target Employee IDs
    let targetEmployeeIds = dto.employeeIds || [];
    const hasCriteria = !!(dto.departmentId || dto.branchId || dto.role);
    if (hasCriteria) {
      if (dto.branchId) {
        const branch = await this.prisma.branch.findFirst({
          where: { id: dto.branchId, companyId },
          select: { id: true },
        });
        if (!branch) {
          throw new BadRequestException('Branch not found in this company.');
        }
      }
      // All provided criteria are AND-ed together and resolved against ACTIVE
      // employees only — by department, by branch, by role, or any combination.
      const matched = await this.prisma.employee.findMany({
        where: {
          companyId,
          employmentStatus: 'ACTIVE',
          ...(dto.departmentId ? { departmentId: dto.departmentId } : {}),
          ...(dto.branchId ? { branchId: dto.branchId } : {}),
          ...(dto.role ? { role: dto.role as any } : {}),
        },
        select: { id: true },
      });
      targetEmployeeIds = Array.from(
        new Set([...targetEmployeeIds, ...matched.map((e) => e.id)]),
      );
    }

    if (targetEmployeeIds.length === 0) {
      throw new BadRequestException(
        'No active employees match the selected department, branch or role. Add employees or pick them individually.',
      );
    }

    // 2. Assert Manager Scope
    await this.assertManagerScope(
      companyId,
      actorId || '',
      userRole,
      targetEmployeeIds,
    );

    const start = new Date(dto.startDate);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(dto.endDate);
    end.setUTCHours(0, 0, 0, 0);

    if (start > end) {
      throw new BadRequestException('Start date cannot be after end date.');
    }

    // v3.38.0 — tenant-scoped shift lookup (was global findUnique)
    const shift = dto.shiftId
      ? await this.prisma.shift.findFirst({ where: { id: dto.shiftId, companyId } })
      : null;

    const allConflicts: ShiftComplianceConflict[] = [];
    let schedulesToUpsert: Array<{
      employeeId: string;
      date: Date;
      shiftId: string | null;
      isDayOff: boolean;
    }> = [];

    // 3. Generate candidate records across date range
    const current = new Date(start);
    while (current <= end) {
      const dayOfWeek = current.getUTCDay();

      // Check daysOfWeek filter (e.g. only Mon-Fri or weekends)
      if (!dto.daysOfWeek || dto.daysOfWeek.includes(dayOfWeek)) {
        for (const empId of targetEmployeeIds) {
          const shiftDate = new Date(current);

          const conflicts = await this.validateShiftCompliance(
            companyId,
            empId,
            shiftDate,
            shift,
            dto.isDayOff || false,
          );

          if (conflicts.length > 0) {
            allConflicts.push(...conflicts);
          }

          schedulesToUpsert.push({
            employeeId: empId,
            date: shiftDate,
            shiftId: dto.isDayOff ? null : dto.shiftId || null,
            isDayOff: dto.isDayOff || false,
          });
        }
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    // 4. Return conflicts for manager review if not overridden
    if (allConflicts.length > 0 && !dto.overrideConflict) {
      return {
        success: false,
        requiresOverride: true,
        totalConflicts: allConflicts.length,
        conflicts: allConflicts.slice(0, 50),
        message: `${allConflicts.length} rest-period or consecutive-day conflicts detected. Pass overrideConflict: true to enforce schedule.`,
      };
    }

    // 5. Respect overwrite=false: employees who already have ANY schedule on
    // a target date are skipped so existing rosters are never clobbered.
    let skippedExisting = 0;
    if (dto.overwrite === false) {
      const existing = await this.prisma.schedule.findMany({
        where: {
          companyId,
          employeeId: { in: targetEmployeeIds },
          date: { gte: start, lte: end },
        },
        select: { employeeId: true, date: true },
      });
      const existingKeys = new Set(
        existing.map(
          (r) => `${r.employeeId}|${r.date.toISOString().slice(0, 10)}`,
        ),
      );
      const before = schedulesToUpsert.length;
      schedulesToUpsert = schedulesToUpsert.filter(
        (item) => !existingKeys.has(`${item.employeeId}|${item.date.toISOString().slice(0, 10)}`),
      );
      skippedExisting = before - schedulesToUpsert.length;
    }

    // 6. Execute Upserts
    let upsertedCount = 0;
    for (const item of schedulesToUpsert) {
      await this.prisma.schedule.upsert({
        where: {
          employeeId_date: {
            employeeId: item.employeeId,
            date: item.date,
          },
        },
        update: {
          shiftId: item.shiftId,
          isDayOff: item.isDayOff,
        },
        create: {
          companyId,
          employeeId: item.employeeId,
          date: item.date,
          shiftId: item.shiftId,
          isDayOff: item.isDayOff,
        },
      });
      upsertedCount++;
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Schedule',
      'BULK_ROSTER',
      null,
      {
        totalAssigned: upsertedCount,
        skippedExisting,
        employees: targetEmployeeIds.length,
        criteria: {
          departmentId: dto.departmentId || null,
          branchId: dto.branchId || null,
          role: dto.role || null,
          individualIds: dto.employeeIds?.length || 0,
        },
        startDate: dto.startDate,
        endDate: dto.endDate,
        conflictsOverridden: allConflicts.length,
      },
    );

    return {
      success: true,
      totalAssigned: upsertedCount,
      skippedExisting,
      employeeCount: targetEmployeeIds.length,
      startDate: dto.startDate,
      endDate: dto.endDate,
      conflictsOverridden: allConflicts.length,
      message:
        upsertedCount > 0
          ? `Assigned ${upsertedCount} schedule entri${upsertedCount === 1 ? 'y' : 'es'} for ${targetEmployeeIds.length} employee${targetEmployeeIds.length === 1 ? '' : 's'}${skippedExisting > 0 ? ` (${skippedExisting} existing entr${skippedExisting === 1 ? 'y' : 'ies'} preserved)` : ''}.`
          : 'Nothing to assign — all target days already had schedules and overwrite was off.',
    };
  }

  // ========================================================
  // DEPARTMENT-WISE SHIFT MANAGEMENT (CEO requirement, Dec 2026)
  // ========================================================
  /**
   * Assign one shift to EVERY active employee of a department across a date
   * range. Reuses the single-assignment upsert logic (same shape as
   * assignSchedule) but batches it inside a single transaction.
   *
   * Skip semantics: when an employee already has an assignment on a target
   * date, that date is SKIPPED unless `overwrite: true` is passed — so an
   * existing roster is never silently clobbered.
   */
  async bulkAssignDepartment(
    companyId: string,
    dto: BulkAssignDepartmentDto,
    userRole: string,
    actorId?: string,
  ) {
    // 1. Resolve the department and its active employees
    const department = await this.prisma.department.findFirst({
      where: { id: dto.departmentId, companyId },
      select: { id: true, name: true },
    });
    if (!department) {
      throw new NotFoundException('Department not found in your organization.');
    }

    const departmentEmployees = await this.prisma.employee.findMany({
      where: {
        companyId,
        departmentId: dto.departmentId,
        employmentStatus: 'ACTIVE',
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    if (departmentEmployees.length === 0) {
      throw new BadRequestException(
        `No active employees found in the "${department.name}" department.`,
      );
    }

    // 2. Assert Manager Scope (managers may only roster their own department)
    await this.assertManagerScope(
      companyId,
      actorId || '',
      userRole,
      departmentEmployees.map((e) => e.id),
    );

    const start = new Date(dto.startDate);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(dto.endDate);
    end.setUTCHours(0, 0, 0, 0);

    if (start > end) {
      throw new BadRequestException('Start date cannot be after end date.');
    }

    const shift =
      dto.shiftId && !dto.isDayOff
        ? await this.prisma.shift.findFirst({
            where: { id: dto.shiftId, companyId },
          })
        : null;

    if (dto.shiftId && !dto.isDayOff && !shift) {
      throw new NotFoundException('Shift template not found in your organization.');
    }

    // 3. Load every existing assignment in the window for these employees —
    //    this drives the "skip conflicting assignment" behaviour.
    const targetIds = departmentEmployees.map((e) => e.id);
    const existingSchedules = await this.prisma.schedule.findMany({
      where: {
        companyId,
        employeeId: { in: targetIds },
        date: { gte: start, lte: end },
      },
      select: { employeeId: true, date: true, shiftId: true, isDayOff: true },
    });
    const existingKey = (employeeId: string, date: Date) =>
      `${employeeId}::${date.toISOString().split('T')[0]}`;
    const existingMap = new Map(
      existingSchedules.map((s) => [existingKey(s.employeeId, s.date), s]),
    );

    // 4. Build the upsert batch (same record shape as assignSchedule)
    // PrismaPromise (not plain Promise) is required by prisma.$transaction.
    const upserts: Array<ReturnType<PrismaService['schedule']['upsert']>> = [];
    let assignedCount = 0;
    let skippedCount = 0;
    const skippedByEmployee = new Map<string, Set<string>>();

    const current = new Date(start);
    while (current <= end) {
      const dayOfWeek = current.getUTCDay();
      if (!dto.daysOfWeek || dto.daysOfWeek.includes(dayOfWeek)) {
        for (const emp of departmentEmployees) {
          const shiftDate = new Date(current);
          const key = existingKey(emp.id, shiftDate);
          const existing = existingMap.get(key);

          if (existing && !dto.overwrite) {
            skippedCount++;
            if (!skippedByEmployee.has(emp.id)) {
              skippedByEmployee.set(emp.id, new Set());
            }
            skippedByEmployee.get(emp.id)!.add(key.split('::')[1]);
            continue;
          }

          const targetShiftId = dto.isDayOff ? null : (shift?.id ?? null);
          const targetIsDayOff = dto.isDayOff || false;

          upserts.push(
            this.prisma.schedule.upsert({
              where: {
                employeeId_date: { employeeId: emp.id, date: shiftDate },
              },
              update: { shiftId: targetShiftId, isDayOff: targetIsDayOff },
              create: {
                companyId,
                employeeId: emp.id,
                date: shiftDate,
                shiftId: targetShiftId,
                isDayOff: targetIsDayOff,
              },
            }),
          );
          assignedCount++;
        }
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    // 5. Single-transaction write
    if (upserts.length > 0) {
      await this.prisma.$transaction(upserts);
    }

    const skippedSummary = Array.from(skippedByEmployee.entries()).map(
      ([employeeId, dates]) => {
        const emp = departmentEmployees.find((e) => e.id === employeeId);
        return {
          employeeId,
          employeeName: emp ? `${emp.firstName} ${emp.lastName}`.trim() : employeeId,
          dates: Array.from(dates).sort(),
        };
      },
    );

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Schedule',
      'BULK_DEPARTMENT_ROSTER',
      null,
      {
        departmentId: department.id,
        departmentName: department.name,
        shiftId: shift?.id ?? null,
        startDate: dto.startDate,
        endDate: dto.endDate,
        totalEmployees: departmentEmployees.length,
        assigned: assignedCount,
        skipped: skippedCount,
        overwritten: dto.overwrite || false,
      },
    );

    return {
      success: true,
      department: { id: department.id, name: department.name },
      shift: shift ? { id: shift.id, name: shift.name } : null,
      isDayOff: dto.isDayOff || false,
      totalEmployees: departmentEmployees.length,
      employeeNames: departmentEmployees.map(
        (e) => `${e.firstName} ${e.lastName}`.trim(),
      ),
      assignedCount,
      skippedCount,
      skipped: skippedSummary,
      overwritten: dto.overwrite || false,
    };
  }

  // ========================================================
  // ENTERPRISE SAAS: RECURRING ROTATIONAL SHIFT PATTERNS
  // ========================================================
  async applyRotationPattern(
    companyId: string,
    dto: ApplyRotationPatternDto,
    userRole: string,
    actorId?: string,
  ) {
    if (!dto.pattern || dto.pattern.length === 0) {
      throw new BadRequestException(
        'A rotation pattern array must contain at least one step.',
      );
    }
    if (!dto.employeeIds || dto.employeeIds.length === 0) {
      throw new BadRequestException(
        'Select at least one employee for the rotational pattern.',
      );
    }

    await this.assertManagerScope(
      companyId,
      actorId || '',
      userRole,
      dto.employeeIds,
    );

    const startDate = new Date(dto.startDate);
    startDate.setUTCHours(0, 0, 0, 0);

    const patternLength = dto.pattern.length;
    const totalDays = patternLength * dto.cycles;

    const allConflicts: ShiftComplianceConflict[] = [];
    const assignments: Array<{
      employeeId: string;
      date: Date;
      shiftId: string | null;
      isDayOff: boolean;
    }> = [];

    // Preload shifts for quick compliance checking
    const shiftsMap = new Map<string, any>();
    const shiftIds = dto.pattern
      .map((p) => p.shiftId)
      .filter(Boolean) as string[];
    if (shiftIds.length > 0) {
      const shifts = await this.prisma.shift.findMany({
        where: { id: { in: shiftIds }, companyId },
      });
      for (const s of shifts) {
        shiftsMap.set(s.id, s);
      }
    }

    for (let dayOffset = 0; dayOffset < totalDays; dayOffset++) {
      const shiftDate = new Date(startDate);
      shiftDate.setUTCDate(shiftDate.getUTCDate() + dayOffset);

      const step = dto.pattern[dayOffset % patternLength];
      const targetShift = step.shiftId
        ? shiftsMap.get(step.shiftId) || null
        : null;
      const isDayOff = step.isDayOff || !step.shiftId;

      for (const empId of dto.employeeIds) {
        const conflicts = await this.validateShiftCompliance(
          companyId,
          empId,
          shiftDate,
          targetShift,
          isDayOff,
        );
        if (conflicts.length > 0) {
          allConflicts.push(...conflicts);
        }

        assignments.push({
          employeeId: empId,
          date: shiftDate,
          shiftId: isDayOff ? null : step.shiftId || null,
          isDayOff,
        });
      }
    }

    if (allConflicts.length > 0 && !dto.overrideConflict) {
      return {
        success: false,
        requiresOverride: true,
        totalConflicts: allConflicts.length,
        conflicts: allConflicts.slice(0, 50),
        message: `${allConflicts.length} rest-period or consecutive-day conflicts detected in the rotation pattern. Review conflicts or pass overrideConflict: true to proceed.`,
      };
    }

    let assignedCount = 0;
    for (const a of assignments) {
      await this.prisma.schedule.upsert({
        where: {
          employeeId_date: {
            employeeId: a.employeeId,
            date: a.date,
          },
        },
        update: {
          shiftId: a.shiftId,
          isDayOff: a.isDayOff,
        },
        create: {
          companyId,
          employeeId: a.employeeId,
          date: a.date,
          shiftId: a.shiftId,
          isDayOff: a.isDayOff,
        },
      });
      assignedCount++;
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Schedule',
      'ROTATIONAL_ROSTER',
      null,
      {
        cycles: dto.cycles,
        patternLength,
        totalAssigned: assignedCount,
        employees: dto.employeeIds.length,
        startDate: dto.startDate,
      },
    );

    return {
      success: true,
      totalAssigned: assignedCount,
      cycles: dto.cycles,
      patternLength,
      employeesCount: dto.employeeIds.length,
      conflictsOverridden: allConflicts.length,
    };
  }

  // ========================================================
  // ENTERPRISE SAAS: ROSTER MATRIX GRID API
  // ========================================================
  async getRosterMatrix(
    companyId: string,
    actorId: string,
    userRole: string,
    query: QueryRosterMatrixDto,
  ) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const start = query.startDate ? new Date(query.startDate) : new Date(today);
    start.setUTCHours(0, 0, 0, 0);

    const end = query.endDate ? new Date(query.endDate) : new Date(start);
    if (!query.endDate) {
      end.setUTCDate(start.getUTCDate() + 6); // 7-day default
    }
    end.setUTCHours(0, 0, 0, 0);

    // Manager Scoping: if manager, restrict to their department/direct reports
    let deptFilter: any = query.departmentId
      ? { departmentId: query.departmentId }
      : {};
    if (userRole === 'MANAGER') {
      const manager = await this.prisma.employee.findUnique({
        where: { id: actorId },
        select: { departmentId: true, directReports: { select: { id: true } } },
      });
      const directReportIds = manager?.directReports.map((d) => d.id) || [];
      deptFilter = {
        OR: [
          ...(manager?.departmentId
            ? [{ departmentId: manager.departmentId }]
            : []),
          { id: { in: directReportIds } },
        ],
      };
    }

    // 1. Fetch Employees
    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: 'ACTIVE',
        ...deptFilter,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        department: { select: { id: true, name: true } },
        designation: { select: { id: true, name: true } },
      },
      orderBy: [{ department: { name: 'asc' } }, { employeeCode: 'asc' }],
    });

    // 2. Fetch All Shift Templates
    const shifts = await this.prisma.shift.findMany({
      where: { companyId },
      orderBy: { startTime: 'asc' },
    });

    // 3. Fetch Schedules in window
    const schedules = await this.prisma.schedule.findMany({
      where: {
        companyId,
        employeeId: { in: employees.map((e) => e.id) },
        date: { gte: start, lte: end },
      },
      include: { shift: true },
    });

    // 4. Fetch Overrides (Swaps/Proxies) in window
    const overrides = await this.prisma.shiftAssignmentOverride.findMany({
      where: {
        companyId,
        employeeId: { in: employees.map((e) => e.id) },
        date: { gte: start, lte: end },
        status: 'ACTIVE',
      },
      include: { overrideShift: true },
    });

    // Build Day Column list
    const days: string[] = [];
    const cur = new Date(start);
    while (cur <= end) {
      days.push(cur.toISOString().split('T')[0]);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    // Build Map for fast matrix lookups
    const scheduleMap = new Map<string, any>();
    for (const s of schedules) {
      const dateKey = s.date.toISOString().split('T')[0];
      scheduleMap.set(`${s.employeeId}_${dateKey}`, s);
    }

    const overrideMap = new Map<string, any>();
    for (const o of overrides) {
      const dateKey = o.date.toISOString().split('T')[0];
      overrideMap.set(`${o.employeeId}_${dateKey}`, o);
    }

    // Compose Matrix Rows
    const matrix = employees.map((emp) => {
      const rowDays: Record<string, any> = {};

      for (const d of days) {
        const key = `${emp.id}_${d}`;
        const override = overrideMap.get(key);
        const sched = scheduleMap.get(key);

        if (override) {
          rowDays[d] = {
            isOverride: true,
            isDayOff: override.overrideShiftId === null,
            shiftId: override.overrideShiftId,
            shiftName: override.overrideShift?.name || 'Day Off (Given Away)',
            startTime: override.overrideShift?.startTime || null,
            endTime: override.overrideShift?.endTime || null,
            isNightShift: override.overrideShift?.isNightShift || false,
            source: override.source,
          };
        } else if (sched) {
          rowDays[d] = {
            isOverride: false,
            isDayOff: sched.isDayOff || !sched.shiftId,
            shiftId: sched.shiftId,
            shiftName: sched.isDayOff
              ? 'Day Off'
              : sched.shift?.name || 'Unassigned',
            startTime: sched.shift?.startTime || null,
            endTime: sched.shift?.endTime || null,
            isNightShift: sched.shift?.isNightShift || false,
          };
        } else {
          rowDays[d] = {
            isOverride: false,
            isDayOff: false,
            shiftId: null,
            shiftName: 'Unassigned',
            startTime: null,
            endTime: null,
            isNightShift: false,
          };
        }
      }

      return {
        employeeId: emp.id,
        employeeName: `${emp.firstName} ${emp.lastName}`.trim(),
        employeeCode: emp.employeeCode,
        department: emp.department?.name || 'General',
        designation: emp.designation?.name || 'Staff',
        days: rowDays,
      };
    });

    return {
      startDate: start.toISOString().split('T')[0],
      endDate: end.toISOString().split('T')[0],
      days,
      shifts,
      matrix,
      totalEmployees: employees.length,
    };
  }

  // ========================================================
  // "ON SHIFT NOW" LIVE ROSTER (CEO requirement, 08/12/26)
  // ========================================================
  /**
   * Groups TODAY's shift assignments by shift template and flags whether the
   * current time is inside each shift's window, so admins can see at a glance
   * which employees are on duty right now (name, code, department,
   * designation, photo and today's clock-in state).
   *
   * Day/window resolution mirrors the attendance cron: schedules and
   * attendance records are keyed to the tenant's configured timezone
   * (company.settings.timeZone, default UTC), and shift "HH:MM" strings are
   * compared against the tenant wall-clock. Overnight shifts (end < start or
   * flagged isNightShift) wrap past midnight.
   */
  async getOnShiftNow(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      include: { settings: true },
    });
    const timeZone = company?.settings?.timeZone || 'Asia/Kolkata';

    // Tenant "today" — same day-bounds convention the attendance cron uses,
    // so schedule rows and today's attendance records line up.
    const { startOfDay: today, endOfDay } = this.getTenantDayBounds(timeZone);
    const nowMinutes = this.getWallClockMinutes(new Date(), timeZone);

    // 1. Today's shift assignments for ACTIVE employees (day offs excluded).
    const schedules = await this.prisma.schedule.findMany({
      where: {
        companyId,
        date: { gte: today, lte: endOfDay },
        isDayOff: false,
        shiftId: { not: null },
        employee: { employmentStatus: 'ACTIVE' },
      },
      include: {
        shift: true,
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            profilePhoto: true,
            department: { select: { id: true, name: true } },
            designation: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (schedules.length === 0) {
      return {
        date: today.toISOString().split('T')[0],
        timeZone,
        shifts: [],
        totalShifts: 0,
        totalScheduledEmployees: 0,
        totalOnDutyEmployees: 0,
      };
    }

    // 2. Active swap/proxy overrides can replace (or remove) the scheduled
    //    shift: overrideShiftId === null means the employee gave it away.
    const overrides = await this.prisma.shiftAssignmentOverride.findMany({
      where: {
        companyId,
        employeeId: { in: schedules.map((s) => s.employeeId) },
        date: { gte: today, lte: endOfDay },
        status: 'ACTIVE',
      },
      select: { employeeId: true, overrideShiftId: true },
    });
    const overrideMap = new Map(
      overrides.map((o) => [o.employeeId, o.overrideShiftId]),
    );

    const overrideShiftIds = Array.from(
      new Set(
        overrides
          .map((o) => o.overrideShiftId)
          .filter((id): id is string => !!id && !schedules.some((s) => s.shift?.id === id)),
      ),
    );
    const overrideShifts = overrideShiftIds.length
      ? await this.prisma.shift.findMany({
          where: { id: { in: overrideShiftIds }, companyId },
        })
      : [];
    const overrideShiftMap = new Map(overrideShifts.map((s) => [s.id, s]));

    // 3. Today's attendance for the scheduled employees (clock-in state).
    const attendances = await this.prisma.attendance.findMany({
      where: {
        companyId,
        employeeId: { in: schedules.map((s) => s.employeeId) },
        date: { gte: today, lte: endOfDay },
      },
      select: {
        employeeId: true,
        status: true,
        checkInTime: true,
        checkOutTime: true,
        fieldApprovalStatus: true,
      },
    });
    const attendanceMap = new Map(attendances.map((a) => [a.employeeId, a]));

    // 4. Group assignments by shift and evaluate each shift's window.
    const shiftGroups = new Map<string, OnShiftGroup>();
    for (const schedule of schedules) {
      const overrideShiftId = overrideMap.get(schedule.employeeId);
      if (overrideShiftId === null) continue; // shift given away via swap

      const shift =
        overrideShiftId && overrideShiftId !== schedule.shift?.id
          ? overrideShiftMap.get(overrideShiftId)
          : schedule.shift;
      if (!shift) continue;

      const attendance = attendanceMap.get(schedule.employeeId);
      const clockedInToday = !!attendance?.checkInTime;
      const fieldApprovalGated =
        attendance?.fieldApprovalStatus === 'PENDING' ||
        attendance?.fieldApprovalStatus === 'REJECTED';

      if (!shiftGroups.has(shift.id)) {
        const [startH, startM] = (shift.startTime || '09:00')
          .split(':')
          .map(Number);
        const [endH, endM] = (shift.endTime || '17:00')
          .split(':')
          .map(Number);
        const startMinutes = startH * 60 + startM;
        const endMinutes = endH * 60 + endM;
        // Overnight convention matches attendance: end before start (or the
        // explicit night flag) means the window crosses midnight.
        const isOvernight =
          shift.isNightShift || endMinutes < startMinutes;
        const isNow = isOvernight
          ? nowMinutes >= startMinutes || nowMinutes < endMinutes
          : nowMinutes >= startMinutes && nowMinutes < endMinutes;
        const status: OnShiftGroup['status'] = isNow
          ? 'ACTIVE'
          : isOvernight
            ? nowMinutes < startMinutes && nowMinutes >= endMinutes
              ? 'UPCOMING'
              : 'ENDED'
            : nowMinutes < startMinutes
              ? 'UPCOMING'
              : 'ENDED';

        shiftGroups.set(shift.id, {
          shiftId: shift.id,
          shiftName: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          isNightShift: shift.isNightShift,
          isOvernight,
          isNow,
          status,
          employees: [],
        });
      }

      const group = shiftGroups.get(shift.id)!;
      group.employees.push({
        id: schedule.employee.id,
        firstName: schedule.employee.firstName,
        lastName: schedule.employee.lastName,
        employeeCode: schedule.employee.employeeCode,
        department: schedule.employee.department?.name || 'General',
        designation: schedule.employee.designation?.name || 'Staff',
        profilePhoto: schedule.employee.profilePhoto,
        clockedInToday,
        attendanceStatus: attendance?.status ?? null,
        clockInTime: attendance?.checkInTime ?? null,
        clockOutTime: attendance?.checkOutTime ?? null,
        isPresent:
          !!attendance &&
          attendance.status === 'PRESENT' &&
          !fieldApprovalGated,
      });
    }

    const shifts = Array.from(shiftGroups.values()).sort((a, b) =>
      a.startTime.localeCompare(b.startTime),
    );
    for (const group of shifts) {
      group.employees.sort((a, b) =>
        `${a.firstName} ${a.lastName}`
          .trim()
          .localeCompare(`${b.firstName} ${b.lastName}`.trim()),
      );
    }

    return {
      date: today.toISOString().split('T')[0],
      timeZone,
      shifts,
      totalShifts: shifts.length,
      totalScheduledEmployees: shifts.reduce(
        (sum, s) => sum + s.employees.length,
        0,
      ),
      totalOnDutyEmployees: shifts
        .filter((s) => s.isNow)
        .reduce((sum, s) => sum + s.employees.length, 0),
    };
  }

  // ========================================================
  // ATTENDANCE-BY-SHIFT SUMMARY (CEO requirement, 08/12/26)
  // ========================================================
  /**
   * Per-shift attendance summary for one calendar day: every shift scheduled
   * that day is joined with Attendance / approved Leave so the schedules
   * console can show Present / Late / Absent / On-leave counts next to each
   * shift (shift management and their attendance correlate).
   *
   * Day/window resolution mirrors getOnShiftNow and the attendance cron:
   * records are keyed to the tenant's configured timezone
   * (company.settings.timeZone, default UTC), and shift "HH:MM" strings are
   * compared against the tenant wall-clock. Overnight shifts (end < start or
   * flagged isNightShift) wrap past midnight. When no date is passed the
   * tenant's "today" is used, matching GET /schedules/on-shift-now and the
   * attendance register exactly.
   */
  async getAttendanceByShiftSummary(companyId: string, dateStr?: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      include: { settings: true },
    });
    const timeZone = company?.settings?.timeZone || 'Asia/Kolkata';

    // Tenant day bounds for the requested date (defaults to tenant "today").
    // Same resolution convention as the attendance register: the date string
    // is interpreted the same way getCompanyAttendanceRecords interprets it,
    // so the two views always line up for the same ?date=.
    const refDate = dateStr ? new Date(dateStr) : new Date();
    const { startOfDay, endOfDay } = this.getTenantDayBounds(timeZone, refDate);

    // Only flag "active now" windows when summarizing the tenant's today —
    // a past or future day never has a live shift window (-1 sentinel).
    const todayBounds = this.getTenantDayBounds(timeZone, new Date());
    const isTenantToday =
      todayBounds.startOfDay.getTime() === startOfDay.getTime();
    const nowMinutes = isTenantToday
      ? this.getWallClockMinutes(new Date(), timeZone)
      : -1;

    // 1. Shift assignments for the day (day offs excluded, ACTIVE employees).
    const schedules = await this.prisma.schedule.findMany({
      where: {
        companyId,
        date: { gte: startOfDay, lte: endOfDay },
        isDayOff: false,
        shiftId: { not: null },
        employee: { employmentStatus: 'ACTIVE' },
      },
      include: {
        shift: true,
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    const dateKey = startOfDay.toISOString().split('T')[0];
    if (schedules.length === 0) {
      return {
        date: dateKey,
        timeZone,
        shifts: [],
        totals: {
          shifts: 0,
          scheduled: 0,
          present: 0,
          late: 0,
          absent: 0,
          onLeave: 0,
          halfDay: 0,
          pendingFieldApproval: 0,
          clockedIn: 0,
          givenAway: 0,
        },
      };
    }

    const scheduledIds = schedules.map((s) => s.employeeId);

    // 2. Active swap/proxy overrides can replace (or remove) the scheduled
    //    shift: overrideShiftId === null means the employee gave it away.
    const overrides = await this.prisma.shiftAssignmentOverride.findMany({
      where: {
        companyId,
        employeeId: { in: scheduledIds },
        date: { gte: startOfDay, lte: endOfDay },
        status: 'ACTIVE',
      },
      select: { employeeId: true, overrideShiftId: true },
    });
    const overrideMap = new Map(
      overrides.map((o) => [o.employeeId, o.overrideShiftId]),
    );

    const overrideShiftIds = Array.from(
      new Set(
        overrides
          .map((o) => o.overrideShiftId)
          .filter(
            (id): id is string =>
              !!id && !schedules.some((s) => s.shift?.id === id),
          ),
      ),
    );
    const overrideShifts = overrideShiftIds.length
      ? await this.prisma.shift.findMany({
          where: { id: { in: overrideShiftIds }, companyId },
        })
      : [];
    const overrideShiftMap = new Map(overrideShifts.map((s) => [s.id, s]));

    // 3. Attendance records for the day (clock-in state, late flags, gating).
    const attendances = await this.prisma.attendance.findMany({
      where: {
        companyId,
        employeeId: { in: scheduledIds },
        date: { gte: startOfDay, lte: endOfDay },
      },
      select: {
        employeeId: true,
        status: true,
        isLate: true,
        lateMinutes: true,
        isHalfDay: true,
        checkInTime: true,
        checkOutTime: true,
        workingHours: true,
        fieldApprovalStatus: true,
      },
    });
    const attendanceMap = new Map(attendances.map((a) => [a.employeeId, a]));

    // 4. Approved leaves overlapping the day (same convention as the register).
    const approvedLeaves = await this.prisma.leaveRequest.findMany({
      where: {
        companyId,
        status: 'APPROVED',
        startDate: { lte: endOfDay },
        endDate: { gte: startOfDay },
      },
      select: { employeeId: true, type: true },
    });
    const leaveMap = new Map(approvedLeaves.map((l) => [l.employeeId, l]));

    interface ShiftAttendanceRow {
      shiftId: string;
      shiftName: string;
      startTime: string;
      endTime: string;
      isNightShift: boolean;
      isOvernight: boolean;
      isNow: boolean;
      status: 'ACTIVE' | 'UPCOMING' | 'ENDED' | null;
      scheduled: number;
      present: number;
      late: number;
      absent: number;
      onLeave: number;
      halfDay: number;
      pendingFieldApproval: number;
      clockedIn: number;
      attendanceRate: number;
      employees: Array<{
        employeeId: string;
        employeeName: string;
        employeeCode: string | null;
        department: string;
        status: string;
        checkInTime: Date | null;
        lateMinutes: number | null;
      }>;
    }

    const shiftGroups = new Map<string, ShiftAttendanceRow>();
    const totals = {
      shifts: 0,
      scheduled: 0,
      present: 0,
      late: 0,
      absent: 0,
      onLeave: 0,
      halfDay: 0,
      pendingFieldApproval: 0,
      clockedIn: 0,
      givenAway: 0,
    };

    for (const schedule of schedules) {
      const overrideShiftId = overrideMap.get(schedule.employeeId);
      if (overrideShiftId === null) {
        totals.givenAway += 1; // shift given away via swap — no attendance expected
        continue;
      }

      const shift =
        overrideShiftId && overrideShiftId !== schedule.shift?.id
          ? overrideShiftMap.get(overrideShiftId)
          : schedule.shift;
      if (!shift) continue;

      if (!shiftGroups.has(shift.id)) {
        const [startH, startM] = (shift.startTime || '09:00')
          .split(':')
          .map(Number);
        const [endH, endM] = (shift.endTime || '17:00')
          .split(':')
          .map(Number);
        const startMinutes = startH * 60 + startM;
        const endMinutes = endH * 60 + endM;
        const isOvernight = shift.isNightShift || endMinutes < startMinutes;
        // Window flag identical to getOnShiftNow; only meaningful for today.
        const isNow =
          nowMinutes >= 0 &&
          (isOvernight
            ? nowMinutes >= startMinutes || nowMinutes < endMinutes
            : nowMinutes >= startMinutes && nowMinutes < endMinutes);
        const status: ShiftAttendanceRow['status'] = !isTenantToday
          ? null
          : isNow
            ? 'ACTIVE'
            : isOvernight
              ? nowMinutes < startMinutes && nowMinutes >= endMinutes
                ? 'UPCOMING'
                : 'ENDED'
              : nowMinutes < startMinutes
                ? 'UPCOMING'
                : 'ENDED';

        shiftGroups.set(shift.id, {
          shiftId: shift.id,
          shiftName: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          isNightShift: shift.isNightShift,
          isOvernight,
          isNow,
          status,
          scheduled: 0,
          present: 0,
          late: 0,
          absent: 0,
          onLeave: 0,
          halfDay: 0,
          pendingFieldApproval: 0,
          clockedIn: 0,
          attendanceRate: 0,
          employees: [],
        });
      }

      const group = shiftGroups.get(shift.id)!;
      const attendance = attendanceMap.get(schedule.employeeId);
      const leave = leaveMap.get(schedule.employeeId);
      const fieldApprovalGated =
        attendance?.fieldApprovalStatus === 'PENDING' ||
        attendance?.fieldApprovalStatus === 'REJECTED';

      const employeeStatus = attendance?.status ?? (leave ? 'ON_LEAVE' : 'ABSENT');
      const isLate = !!attendance && (attendance.isLate || attendance.status === 'LATE');
      const isHalfDay =
        !!attendance && (attendance.isHalfDay || attendance.status === 'HALF_DAY');

      group.scheduled += 1;
      totals.scheduled += 1;
      totals.clockedIn += attendance?.checkInTime ? 1 : 0;

      if (fieldApprovalGated) {
        group.pendingFieldApproval += 1;
        totals.pendingFieldApproval += 1;
      } else if (attendance) {
        if (isLate) {
          group.late += 1;
          totals.late += 1;
        } else if (isHalfDay || attendance.status === 'HALF_DAY') {
          group.halfDay += 1;
          totals.halfDay += 1;
        } else if (attendance.status === 'ON_LEAVE') {
          group.onLeave += 1;
          totals.onLeave += 1;
        } else if (
          attendance.status === 'PRESENT' ||
          attendance.status === 'PROXY_SHIFT_SWAP'
        ) {
          group.present += 1;
          totals.present += 1;
        } else {
          group.absent += 1;
          totals.absent += 1;
        }
      } else if (leave) {
        group.onLeave += 1;
        totals.onLeave += 1;
      } else {
        group.absent += 1;
        totals.absent += 1;
      }

      group.employees.push({
        employeeId: schedule.employee.id,
        employeeName:
          `${schedule.employee.firstName} ${schedule.employee.lastName}`.trim(),
        employeeCode: schedule.employee.employeeCode,
        department: schedule.employee.department?.name || 'General',
        status: employeeStatus,
        checkInTime: attendance?.checkInTime ?? null,
        lateMinutes: attendance?.lateMinutes ?? null,
      });
    }

    const shifts = Array.from(shiftGroups.values())
      .map((g) => ({
        ...g,
        attendanceRate:
          g.scheduled > 0
            ? Math.round(((g.present + g.late) / g.scheduled) * 100)
            : 0,
      }))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (const group of shifts) {
      group.employees.sort((a, b) =>
        a.employeeName.localeCompare(b.employeeName),
      );
    }
    totals.shifts = shifts.length;

    return {
      date: dateKey,
      timeZone,
      shifts,
      totals,
    };
  }

  // Tenant day bounds — same convention as the attendance services: resolve
  // the calendar day in the tenant timezone, then map back to UTC instants.
  private getTenantDayBounds(timeZone: string, refDate: Date = new Date()) {    try {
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

  // Wall-clock minutes-of-day in the tenant timezone (00:00 = 0).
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

  // 7. Get an employee's schedule on a specific date (for Shift Swap helper)
  async getEmployeeScheduleOnDate(
    employeeId: string,
    dateStr: string,
    companyId: string,
  ) {
    const queryDate = new Date(dateStr);
    queryDate.setUTCHours(0, 0, 0, 0);
    return this.prisma.schedule.findFirst({
      where: {
        employeeId,
        companyId,
        date: queryDate,
      },
      include: {
        shift: true,
      },
    });
  }

  // ==========================================
  // v3.41.0 — SHIFT TEMPLATES (named weekly patterns)
  // A template is Mon→Sun: each weekday maps to a shift or a day off.
  // HR saves it once and applies it to any set of employees over a date
  // range — the roster grid then shows the whole plan at a glance.
  // ==========================================

  async getShiftTemplates(companyId: string) {
    return this.prisma.shiftTemplate.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      include: {
        slots: {
          orderBy: { weekday: 'asc' },
          include: {
            shift: {
              select: {
                id: true,
                name: true,
                startTime: true,
                endTime: true,
                colorCode: true,
                isNightShift: true,
              },
            },
          },
        },
      },
    });
  }

  async createShiftTemplate(
    companyId: string,
    dto: {
      name: string;
      description?: string;
      slots: { weekday: number; shiftId?: string | null; isDayOff?: boolean }[];
    },
    userRole: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins and HR Heads can create shift templates.',
      );
    }
    if (!dto.name?.trim()) {
      throw new BadRequestException('Template name is required.');
    }
    if (!dto.slots || dto.slots.length === 0) {
      throw new BadRequestException(
        'A template needs at least one weekday slot (Mon=0 … Sun=6).',
      );
    }
    const badSlot = dto.slots.find((s) => s.weekday < 0 || s.weekday > 6);
    if (badSlot) {
      throw new BadRequestException('Weekday must be 0 (Mon) … 6 (Sun).');
    }
    // every non-day-off slot must reference a shift of this company
    const shiftIds = [
      ...new Set(
        dto.slots
          .filter((s) => !s.isDayOff && s.shiftId)
          .map((s) => s.shiftId as string),
      ),
    ];
    if (shiftIds.length > 0) {
      const found = await this.prisma.shift.count({
        where: { id: { in: shiftIds }, companyId },
      });
      if (found !== shiftIds.length) {
        throw new BadRequestException(
          'One or more shifts in the pattern do not exist in this company.',
        );
      }
    }
    return this.prisma.shiftTemplate.create({
      data: {
        companyId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        slots: {
          create: dto.slots.map((s) => ({
            weekday: s.weekday,
            shiftId: s.isDayOff ? null : (s.shiftId ?? null),
            isDayOff: !!s.isDayOff || !s.shiftId,
          })),
        },
      },
      include: {
        slots: {
          orderBy: { weekday: 'asc' },
          include: {
            shift: { select: { name: true, startTime: true, endTime: true } },
          },
        },
      },
    });
  }

  async updateShiftTemplate(
    templateId: string,
    companyId: string,
    dto: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
      slots?: { weekday: number; shiftId?: string | null; isDayOff?: boolean }[];
    },
    userRole: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins and HR Heads can edit shift templates.',
      );
    }
    const template = await this.prisma.shiftTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) throw new NotFoundException('Shift template not found.');

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    await this.prisma.shiftTemplate.update({ where: { id: templateId }, data });

    if (dto.slots) {
      const badSlot = dto.slots.find((s) => s.weekday < 0 || s.weekday > 6);
      if (badSlot) {
        throw new BadRequestException('Weekday must be 0 (Mon) … 6 (Sun).');
      }
      const shiftIds = [
        ...new Set(
          dto.slots
            .filter((s) => !s.isDayOff && s.shiftId)
            .map((s) => s.shiftId as string),
        ),
      ];
      if (shiftIds.length > 0) {
        const found = await this.prisma.shift.count({
          where: { id: { in: shiftIds }, companyId },
        });
        if (found !== shiftIds.length) {
          throw new BadRequestException(
            'One or more shifts in the pattern do not exist in this company.',
          );
        }
      }
      await this.prisma.shiftTemplateSlot.deleteMany({ where: { templateId } });
      await this.prisma.shiftTemplateSlot.createMany({
        data: dto.slots.map((s) => ({
          templateId,
          weekday: s.weekday,
          shiftId: s.isDayOff ? null : (s.shiftId ?? null),
          isDayOff: !!s.isDayOff || !s.shiftId,
        })),
      });
    }

    return this.prisma.shiftTemplate.findUnique({
      where: { id: templateId },
      include: {
        slots: {
          orderBy: { weekday: 'asc' },
          include: {
            shift: { select: { name: true, startTime: true, endTime: true } },
          },
        },
      },
    });
  }

  async deleteShiftTemplate(
    templateId: string,
    companyId: string,
    userRole: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins and HR Heads can delete shift templates.',
      );
    }
    const template = await this.prisma.shiftTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) throw new NotFoundException('Shift template not found.');
    await this.prisma.shiftTemplate.delete({ where: { id: templateId } });
    return { message: `Template "${template.name}" deleted.` };
  }

  /**
   * Apply a template to a set of employees over a date range: each date's
   * ISO weekday picks the matching slot (shift or day off). Existing
   * schedules are kept unless overwriteExisting is set.
   */
  async applyShiftTemplate(
    templateId: string,
    companyId: string,
    dto: {
      employeeIds: string[];
      startDate: string;
      weeks: number;
      overwriteExisting?: boolean;
    },
    userRole: string,
    actorId?: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER', 'MANAGER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins, HR Heads and Managers can apply shift templates.',
      );
    }
    const template = await this.prisma.shiftTemplate.findFirst({
      where: { id: templateId, companyId },
      include: { slots: true },
    });
    if (!template) throw new NotFoundException('Shift template not found.');
    if (template.slots.length === 0) {
      throw new BadRequestException('This template has no weekday slots.');
    }
    if (!dto.employeeIds?.length) {
      throw new BadRequestException('Select at least one employee.');
    }
    const weeks = Math.max(1, Math.min(52, Math.round(dto.weeks || 1)));
    const employees = await this.prisma.employee.findMany({
      where: { id: { in: dto.employeeIds }, companyId },
      select: { id: true },
    });
    if (employees.length === 0) {
      throw new BadRequestException('No valid employees selected.');
    }

    const start = new Date(`${dto.startDate}T00:00:00.000Z`);
    if (isNaN(start.getTime())) {
      throw new BadRequestException('Invalid start date.');
    }
    const slotByWeekday = new Map(template.slots.map((s) => [s.weekday, s]));

    let created = 0;
    let skipped = 0;
    const totalDays = weeks * 7;
    for (let i = 0; i < totalDays; i++) {
      const day = new Date(start.getTime() + i * 24 * 3600000);
      // ISO weekday: Mon=0 … Sun=6
      const isoWeekday = (day.getUTCDay() + 6) % 7;
      const slot = slotByWeekday.get(isoWeekday);
      if (!slot) continue;
      for (const emp of employees) {
        const existing = await this.prisma.schedule.findUnique({
          where: { employeeId_date: { employeeId: emp.id, date: day } },
          select: { id: true },
        });
        if (existing && !dto.overwriteExisting) {
          skipped++;
          continue;
        }
        await this.prisma.schedule.upsert({
          where: { employeeId_date: { employeeId: emp.id, date: day } },
          create: {
            employeeId: emp.id,
            companyId,
            date: day,
            shiftId: slot.isDayOff ? null : slot.shiftId,
            isDayOff: slot.isDayOff,
          },
          update: {
            shiftId: slot.isDayOff ? null : slot.shiftId,
            isDayOff: slot.isDayOff,
          },
        });
        created++;
      }
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Schedule',
      templateId,
      null,
      {
        action: 'APPLY_SHIFT_TEMPLATE',
        template: template.name,
        employees: employees.length,
        days: totalDays,
        created,
        skipped,
      },
    );

    return {
      message: `Template "${template.name}" applied to ${employees.length} employee(s) for ${weeks} week(s): ${created} schedule day(s) written, ${skipped} existing kept.`,
      created,
      skipped,
    };
  }

  /**
   * v3.41.0 — copy a week of the roster to another week (same ISO weekday
   * alignment): shift + day-off flags are cloned per employee. Existing
   * schedules in the target week are kept unless overwriteExisting.
   */
  async copyRosterWeek(
    companyId: string,
    dto: {
      fromWeekStart: string;
      toWeekStart: string;
      employeeIds?: string[];
      overwriteExisting?: boolean;
    },
    userRole: string,
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER', 'MANAGER'].includes(userRole)) {
      throw new ForbiddenException(
        'Only Admins, HR Heads and Managers can copy roster weeks.',
      );
    }
    const from = new Date(`${dto.fromWeekStart}T00:00:00.000Z`);
    const to = new Date(`${dto.toWeekStart}T00:00:00.000Z`);
    if (isNaN(from.getTime()) || isNaN(to.getTime())) {
      throw new BadRequestException('Invalid week dates.');
    }
    const where: any = {
      companyId,
      date: { gte: from, lt: new Date(from.getTime() + 7 * 24 * 3600000) },
    };
    if (dto.employeeIds?.length) {
      where.employeeId = { in: dto.employeeIds };
    }
    const source = await this.prisma.schedule.findMany({ where });
    if (source.length === 0) {
      throw new BadRequestException('No schedules found in the source week.');
    }

    let created = 0;
    let skipped = 0;
    const offset = to.getTime() - from.getTime();
    for (const s of source) {
      const targetDate = new Date(s.date.getTime() + offset);
      const existing = await this.prisma.schedule.findUnique({
        where: {
          employeeId_date: { employeeId: s.employeeId, date: targetDate },
        },
        select: { id: true },
      });
      if (existing && !dto.overwriteExisting) {
        skipped++;
        continue;
      }
      await this.prisma.schedule.upsert({
        where: {
          employeeId_date: { employeeId: s.employeeId, date: targetDate },
        },
        create: {
          employeeId: s.employeeId,
          companyId,
          date: targetDate,
          shiftId: s.shiftId,
          isDayOff: s.isDayOff,
        },
        update: { shiftId: s.shiftId, isDayOff: s.isDayOff },
      });
      created++;
    }
    return {
      message: `Copied ${created} schedule day(s) to the target week (${skipped} existing kept).`,
      created,
      skipped,
    };
  }
}
