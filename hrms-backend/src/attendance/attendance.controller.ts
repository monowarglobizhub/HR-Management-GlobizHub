import {
  Controller,
  Post,
  Body,
  UseGuards,
  Request,
  Ip,
  Get,
  Patch,
  Put,
  Delete,
  Param,
  Query,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { AttendanceService } from './attendance.service';
import { AttendanceReportXlsxService } from './attendance-report-xlsx.service';
import { FaceAttendanceService } from './face-attendance.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { ClockInDto, ClockOutDto, StartBreakDto, EndBreakDto, FaceClockDto, FaceEnrollDto } from './dto/clock-in.dto';
import { RequestCorrectionDto } from './dto/request-correction.dto';
import { ReviewCorrectionDto } from './dto/review-correction.dto';
import { QueryAttendanceRecordsDto } from './dto/query-attendance-records.dto';
import { assertBranchAllowed, loadViewer } from '../common/branch-access.util';
import { LateReportQueryDto } from './dto/late-report-query.dto';
import { ShiftReminderDto } from './dto/shift-reminder.dto';
import {
  AdminSetAttendanceDto,
  AdminReissueClockDto,
  AdminReissueClockBulkDto,
  ImportAttendanceDto,
} from './dto/admin-attendance.dto';
import { parseWallClockIso } from '../common/time';
import { FieldApprovalDecisionDto } from './dto/field-approval.dto';

@Controller('attendance')
@UseGuards(AuthGuard, PermissionsGuard)
export class AttendanceController {
  constructor(
    private readonly attendanceService: AttendanceService,
    private readonly attendanceReportXlsxService: AttendanceReportXlsxService,
    private readonly faceAttendanceService: FaceAttendanceService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('clock-in')
  async clockIn(@Request() req, @Ip() ip: string, @Body() dto: ClockInDto) {
    return this.attendanceService.clockIn(
      req.user.sub,
      req.user.companyId,
      dto,
      ip,
    );
  }

  @Post('clock-out')
  async clockOut(@Request() req, @Ip() ip: string, @Body() dto: ClockOutDto) {
    return this.attendanceService.clockOut(
      req.user.sub,
      req.user.companyId,
      dto,
      ip,
    );
  }

  // v3.40.6 — the employee answered the shift-end overtime prompt with
  // "continue working": record the acknowledgement so the 10-minute auto
  // shift-end does not fire while they keep working.
  @Post('overtime/acknowledge')
  async acknowledgeOvertime(@Request() req) {
    return this.attendanceService.acknowledgeOvertime(
      req.user.sub,
      req.user.companyId,
    );
  }

  // v3.21.0 Break system — tap to start/end a break inside the clock-in
  // window. Break minutes are deducted from worked hours and checked against
  // the daily/weekly/monthly allowance (employee override ?? company policy).
  @Post('break-start')
  async startBreak(@Request() req, @Body() dto: StartBreakDto) {
    return this.attendanceService.startBreak(
      req.user.sub,
      req.user.companyId,
      dto?.note,
      // v3.44.0 — device GPS at break start (movement geofence recording)
      { latitude: dto?.latitude, longitude: dto?.longitude },
      dto?.breakType,
    );
  }

  @Post('break-end')
  async endBreak(@Request() req, @Body() dto: EndBreakDto) {
    return this.attendanceService.endBreak(
      req.user.sub,
      req.user.companyId,
      // v3.44.0 — device GPS at break end (return-to-work point)
      { latitude: dto?.latitude, longitude: dto?.longitude },
    );
  }

  @Get('my-history')
  async getMyHistory(@Request() req) {
    return this.attendanceService.getMyHistory(
      req.user.sub,
      req.user.companyId,
    );
  }

  // v3.26.0 — navbar clock-in badge (any signed-in member can read counts)
  @Get('clockin-count')
  async getClockInCount(@Request() req) {
    return this.attendanceService.getClockInCount(req.user.companyId);
  }

  // S-05: Attendance admin-stats guarded — only Admins / HR / Managers with attendance.manage
  @Get('admin-stats')
  @RequirePermissions('attendance.manage')
  async getAdminTodayStats(@Request() req, @Query('branchId') branchId?: string) {
    const viewer = await loadViewer(this.prisma, req.user.sub);
    assertBranchAllowed(viewer, branchId);
    return this.attendanceService.getAdminTodayStats(
      req.user.companyId,
      branchId || undefined,
    );
  }

  // Working-intensity series for dashboard heatmaps (self or company/branch)
  @Get('intensity')
  async getIntensity(
    @Request() req,
    @Query('scope') scope?: string,
    @Query('branchId') branchId?: string,
    @Query('days') days?: string,
  ) {
    const isSelf = scope !== 'company';
    if (!isSelf) {
      // company/branch scope requires an admin-ish role
      const role = req.user.role as string;
      const isBranchHead = await this.attendanceService[
        'prisma'
      ].branch.count({ where: { companyId: req.user.companyId, headEmployeeId: req.user.sub } });
      if (
        !['SUPER_ADMIN', 'OWNER', 'HR_HEAD', 'MANAGER'].includes(role) &&
        isBranchHead === 0
      ) {
        return this.attendanceService.getWorkingIntensity(
          req.user.companyId,
          req.user.sub,
          null,
          Number(days) || 30,
        );
      }
      return this.attendanceService.getWorkingIntensity(
        req.user.companyId,
        null,
        branchId || null,
        Number(days) || 30,
      );
    }
    return this.attendanceService.getWorkingIntensity(
      req.user.companyId,
      req.user.sub,
      null,
      Number(days) || 30,
    );
  }

  // Personal Employee Dashboard Stats (own stats)
  @Get('my-stats')
  async getMyStats(@Request() req) {
    return this.attendanceService.getMyDashboardStats(
      req.user.sub,
      req.user.companyId,
    );
  }

  // ==========================================
  // ATTENDANCE CORRECTIONS / REGULARIZATION
  // ==========================================
  @Post('corrections')
  async requestCorrection(@Request() req, @Body() dto: RequestCorrectionDto) {
    // v3.42.5 — parseWallClockIso: offset-less strings are IST, never the
    // server's local timezone (UTC servers shifted every request by -5:30).
    return this.attendanceService.requestCorrection(req.user.sub, {
      date: new Date(dto.date),
      requestedCheckIn: dto.requestedCheckIn
        ? parseWallClockIso(dto.requestedCheckIn)
        : undefined,
      requestedCheckOut: dto.requestedCheckOut
        ? parseWallClockIso(dto.requestedCheckOut)
        : undefined,
      // v3.40.5 — typed timing requests (late arrival / early leave /
      // permission to step out for a few hours)
      type: dto.type,
      fromTime: dto.fromTime ? parseWallClockIso(dto.fromTime) : undefined,
      toTime: dto.toTime ? parseWallClockIso(dto.toTime) : undefined,
      reason: dto.reason,
    });
  }

  @Get('corrections/pending')
  @RequirePermissions('attendance.manage')
  async getPendingCorrections(@Request() req) {
    return this.attendanceService.getPendingCorrections(req.user.companyId);
  }

  @Get('approvals')
  @RequirePermissions('attendance.manage')
  async getApprovals(@Request() req) {
    return this.attendanceService.getPendingCorrections(req.user.companyId);
  }

  @Patch('corrections/:id/review')
  @RequirePermissions('attendance.manage')
  async reviewCorrection(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: ReviewCorrectionDto,
  ) {
    return this.attendanceService.reviewCorrection(
      id,
      req.user.sub,
      req.user.companyId,
      dto.status,
      dto.note || dto.reviewerNote || dto.reviewNote,
      // v3.42.5 — admin may fix shifted legacy times at approval time
      dto.approvedCheckIn ? parseWallClockIso(dto.approvedCheckIn) : undefined,
      dto.approvedCheckOut
        ? parseWallClockIso(dto.approvedCheckOut)
        : undefined,
    );
  }

  @Patch('approvals/:id')
  @RequirePermissions('attendance.manage')
  async reviewApproval(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: ReviewCorrectionDto,
  ) {
    return this.attendanceService.reviewCorrection(
      id,
      req.user.sub,
      req.user.companyId,
      dto.status,
      dto.note || dto.reviewerNote || dto.reviewNote,
    );
  }

  // ==========================================
  // FIELD / DEPUTATION ATTENDANCE APPROVALS
  // Field punches (field staff / outsource deputation) only count as present
  // after acceptance by an HR Head (HR_HEAD / OWNER / SUPER_ADMIN) or the
  // Department Head of the clocked-in employee (MANAGER whose
  // Department.headId is them).
  //   GET  /attendance/field-approvals?status=PENDING|APPROVED|REJECTED|ALL
  //   POST /attendance/field-approvals/approve { attendanceId, decision, notes? }
  // ==========================================
  @Get('field-approvals')
  async getFieldApprovals(
    @Request() req,
    @Query('status') status?: string,
  ) {
    // Authorization: role checked against the live employee record.
    const viewer = await loadViewer(this.prisma, req.user.sub);
    return this.attendanceService.getFieldApprovals(
      req.user.companyId,
      { id: req.user.sub, role: viewer?.role || (req.user.role as string) },
      status,
    );
  }

  @Post('field-approvals/approve')
  async reviewFieldApproval(
    @Request() req,
    @Body() dto: FieldApprovalDecisionDto,
  ) {
    return this.attendanceService.reviewFieldApproval(
      req.user.sub,
      req.user.companyId,
      dto,
    );
  }

  // ==========================================
  // ADMIN MANUAL ATTENDANCE / RE-ISSUE CLOCK
  // Fixes missed punches & admin misclicks for any organisation:
  //  - POST /attendance/admin/manual        → set one day's attendance
  //  - PATCH /attendance/admin/records/:id  → edit an existing record
  //  - POST /attendance/admin/reissue-clock → void a day's clock (employee can punch again)
  //  - GET  /attendance/admin/audit/:employeeId → correction audit trail
  // ==========================================
  @Post('admin/manual')
  @RequirePermissions('attendance.manage')
  async adminSetAttendance(@Request() req, @Body() dto: AdminSetAttendanceDto) {
    return this.attendanceService.adminSetAttendance(
      req.user.sub,
      req.user.companyId,
      dto,
    );
  }

  // v3.49.0 — Bulk import historical attendance rows (mapped via Excel/CSV UI)
  @Post('import')
  @RequirePermissions('attendance.manage')
  async importAttendance(@Request() req, @Body() dto: ImportAttendanceDto) {
    return this.attendanceService.importAttendanceRows(
      req.user.sub,
      req.user.companyId,
      dto.rows || [],
    );
  }

  @Patch('admin/records/:id')
  @RequirePermissions('attendance.manage')
  async adminUpdateAttendance(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: AdminSetAttendanceDto,
  ) {
    return this.attendanceService.adminUpdateAttendance(
      req.user.sub,
      req.user.companyId,
      id,
      {
        checkInTime: dto.checkInTime,
        checkOutTime: dto.checkOutTime,
        status: dto.status,
        reason: dto.reason,
      },
    );
  }

  @Post('admin/reissue-clock')
  @RequirePermissions('attendance.manage')
  async adminReissueClock(
    @Request() req,
    @Body() dto: AdminReissueClockDto,
  ) {
    return this.attendanceService.adminReissueClock(
      req.user.sub,
      req.user.companyId,
      dto,
    );
  }

  // v3.42.3 — bulk re-issue: every active employee or a selected set.
  @Post('admin/reissue-clock-bulk')
  @RequirePermissions('attendance.manage')
  async adminReissueClockBulk(
    @Request() req,
    @Body() dto: AdminReissueClockBulkDto,
  ) {
    return this.attendanceService.adminReissueClockBulk(
      req.user.sub,
      req.user.companyId,
      dto,
    );
  }

  @Get('admin/audit/:employeeId')
  @RequirePermissions('attendance.manage')
  async adminAuditTrail(@Request() req, @Param('employeeId') employeeId: string) {
    return this.attendanceService.adminAttendanceAuditTrail(
      req.user.companyId,
      employeeId,
    );
  }

  // ==========================================
  // COMPANY DAILY ATTENDANCE REGISTER & EXPORT
  // ==========================================
  @Get('records')
  @RequirePermissions('attendance.manage')
  async getCompanyRecords(
    @Request() req,
    @Query() query: QueryAttendanceRecordsDto,
  ) {
    if (query.branchId) {
      const viewer = await loadViewer(this.prisma, req.user.sub);
      assertBranchAllowed(viewer, query.branchId);
    }
    return this.attendanceService.getCompanyAttendanceRecords(
      req.user.companyId,
      query,
    );
  }

  @Get('export')
  @RequirePermissions('attendance.manage')
  async exportCompanyRecords(
    @Request() req,
    @Res() res: Response,
    @Query() query: QueryAttendanceRecordsDto,
  ) {
    if (query.branchId) {
      const viewer = await loadViewer(this.prisma, req.user.sub);
      assertBranchAllowed(viewer, query.branchId);
    }
    const csv = await this.attendanceService.exportCompanyAttendanceCsv(
      req.user.companyId,
      query,
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance_report_${query.date || 'today'}.csv"`,
    );
    res.send(csv);
  }

  // ==========================================
  // MONTHLY ATTENDANCE REGISTER (Excel) — CEO req, Dec 2026.
  // Reproduces the customer's own per-month sheet: SL NO | NAME, then a
  // Time In / Time Out column PAIR per day of the month with punch times
  // ("9.58AM"), A / L / H / NA / OD- markers and trailing P / A / L / OD
  // day-count columns. Day bounds follow the tenant timezone like the
  // live register.
  // ==========================================
  @Get('report-xlsx')
  @RequirePermissions('attendance.manage')
  async exportMonthlyReportXlsx(
    @Request() req,
    @Res() res: Response,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('branchId') branchId?: string,
    @Query('employeeIds') employeeIds?: string,
  ) {
    // Defaults: the previous calendar month in the tenant timezone
    const now = new Date();
    const m = month ? Number(month) : now.getMonth() === 0 ? 12 : now.getMonth();
    const y = year
      ? Number(year)
      : now.getMonth() === 0
        ? now.getFullYear() - 1
        : now.getFullYear();

    const viewer = await loadViewer(this.prisma, req.user.sub);
    if (branchId) assertBranchAllowed(viewer, branchId);
    const scopedBranchId =
      branchId ||
      (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(viewer?.role || '') &&
      viewer?.branchAccess?.length === 1
        ? viewer.branchAccess[0]
        : undefined);
    const workbookBuffer =
      await this.attendanceReportXlsxService.generateAttendanceReportWorkbook(
        req.user.companyId,
        m,
        y,
        scopedBranchId,
        // v3.23.1 — per-employee selection from the register's bulk bar
        employeeIds
          ? employeeIds.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
      );

    const MONTHS = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const monthName = MONTHS[m - 1] || String(m);
    const filename = `Attendance_Register_${monthName}_${y}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(workbookBuffer);
  }

  // ==========================================
  // LATE REPORT (monthly, per-employee late tracking)
  // ==========================================
  @Get('late-report')
  @RequirePermissions('attendance.manage')
  async getLateReport(
    @Request() req,
    @Query() query: LateReportQueryDto,
  ) {
    const viewer = await loadViewer(this.prisma, req.user.sub);
    if (query.branchId) assertBranchAllowed(viewer, query.branchId);
    return this.attendanceService.getLateReport(
      req.user.companyId,
      query.month ? Number(query.month) : undefined,
      query.year ? Number(query.year) : undefined,
      query.branchId || undefined,
    );
  }

  @Get('late-report/csv')
  @RequirePermissions('attendance.manage')
  async exportLateReportCsv(
    @Request() req,
    @Res() res: Response,
    @Query() query: LateReportQueryDto,
  ) {
    const viewer = await loadViewer(this.prisma, req.user.sub);
    if (query.branchId) assertBranchAllowed(viewer, query.branchId);
    const csv = await this.attendanceService.exportLateReportCsv(
      req.user.companyId,
      query.month ? Number(query.month) : undefined,
      query.year ? Number(query.year) : undefined,
      query.branchId || undefined,
    );
    const stamp = query.year
      ? `${query.year}${query.month ? `-${String(query.month).padStart(2, '0')}` : ''}`
      : 'current-month';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="late_report_${stamp}.csv"`,
    );
    res.send(csv);
  }

  // Per-employee late-coming summary (lateDays / totalLateMinutes /
  // worstLateMinutes) — frontend surface for monthly late tracking.
  @Get('late-summary')
  @RequirePermissions('attendance.manage')
  async getLateSummary(
    @Request() req,
    @Query() query: LateReportQueryDto,
  ) {
    const viewer = await loadViewer(this.prisma, req.user.sub);
    if (query.branchId) assertBranchAllowed(viewer, query.branchId);
    return this.attendanceService.getLateSummary(
      req.user.companyId,
      query.month ? Number(query.month) : undefined,
      query.year ? Number(query.year) : undefined,
      query.branchId || undefined,
    );
  }

  // ==========================================
  // ATTENDANCE DETAIL REPORT (monthly, per-day punches with clock-in/out —
  // CEO req, Dec 2026: "report page attendance view not showing clock in
  // clock out all details"). One row per attendance day: employee, shift,
  // punch times in tenant timezone, hours, late/OT, OD/deputation context.
  // ==========================================
  @Get('detail-report')
  @RequirePermissions('attendance.manage')
  async getAttendanceDetailReport(
    @Request() req,
    @Query() query: LateReportQueryDto & QueryAttendanceRecordsDto,
  ) {
    if (query.branchId) {
      const viewer = await loadViewer(this.prisma, req.user.sub);
      assertBranchAllowed(viewer, query.branchId);
    }
    return this.attendanceService.getCompanyAttendanceDetail(
      req.user.companyId,
      {
        month: query.month ? Number(query.month) : undefined,
        year: query.year ? Number(query.year) : undefined,
        branchId: query.branchId || undefined,
        departmentId: query.departmentId || undefined,
        status: query.status || undefined,
        search: query.search || undefined,
      },
    );
  }

  @Get('detail-report/csv')
  @RequirePermissions('attendance.manage')
  async exportAttendanceDetailReportCsv(
    @Request() req,
    @Res() res: Response,
    @Query() query: LateReportQueryDto & QueryAttendanceRecordsDto,
  ) {
    if (query.branchId) {
      const viewer = await loadViewer(this.prisma, req.user.sub);
      assertBranchAllowed(viewer, query.branchId);
    }
    const csv = await this.attendanceService.exportCompanyAttendanceDetailCsv(
      req.user.companyId,
      {
        month: query.month ? Number(query.month) : undefined,
        year: query.year ? Number(query.year) : undefined,
        branchId: query.branchId || undefined,
        departmentId: query.departmentId || undefined,
        status: query.status || undefined,
        search: query.search || undefined,
      },
    );
    const stamp = `${query.year || ''}${query.month ? `-${String(query.month).padStart(2, '0')}` : ''}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance_detail_report_${stamp || 'latest'}.csv"`,
    );
    res.send(csv);
  }

  // ==========================================
  // SHIFT-START REMINDER PREFERENCE (self-service)
  // ==========================================
  @Get('shift-reminder')
  async getShiftReminder(@Request() req) {
    return this.attendanceService.getShiftReminderPreference(req.user.sub);
  }

  @Put('shift-reminder')
  async updateShiftReminder(
    @Request() req,
    @Body() dto: ShiftReminderDto,
  ) {
    return this.attendanceService.updateShiftReminderPreference(
      req.user.sub,
      dto.reminderMinutes,
    );
  }

  // ==========================================
  // v3.44.0 — BREAK & MOVEMENT REPORT (management)
  // Every break with its recorded GPS: where it started, where the
  // employee returned, duration and out-of-fence flags.
  // ==========================================
  @Get('breaks/report')
  @RequirePermissions('attendance.manage')
  async getBreakReport(
    @Request() req,
    @Query() query: LateReportQueryDto & { departmentId?: string; employeeId?: string },
  ) {
    return this.attendanceService.getBreakReport(req.user.companyId, {
      month: query.month ? Number(query.month) : undefined,
      year: query.year ? Number(query.year) : undefined,
      branchId: query.branchId || undefined,
      departmentId: query.departmentId || undefined,
      employeeId: query.employeeId || undefined,
    });
  }

  @Get('breaks/report/csv')
  @RequirePermissions('attendance.manage')
  async exportBreakReportCsv(
    @Request() req,
    @Res() res: Response,
    @Query() query: LateReportQueryDto & { departmentId?: string; employeeId?: string },
  ) {
    const csv = await this.attendanceService.exportBreakReportCsv(
      req.user.companyId,
      {
        month: query.month ? Number(query.month) : undefined,
        year: query.year ? Number(query.year) : undefined,
        branchId: query.branchId || undefined,
        departmentId: query.departmentId || undefined,
        employeeId: query.employeeId || undefined,
      },
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="break_movement_report_${query.year || ''}${query.month ? `-${String(query.month).padStart(2, '0')}` : ''}.csv"`,
    );
    res.send(csv);
  }

  // ==========================================
  // v3.44.0 — FACE ID / BIOMETRIC ATTENDANCE
  // Enrollment (self or HR-assisted), status, admin roster and the kiosk
  // face-clock endpoint. Geofence rules are unchanged — Face ID only
  // replaces the "who" of the punch.
  // ==========================================
  // ==========================================
  // v3.45.0 — Face ID is currently in COMING SOON mode while under active
  // development. Set FACE_ID_ENABLED=true on the server when ready to launch.
  // ==========================================
  private assertFaceIdAvailable() {
    if (process.env.FACE_ID_ENABLED !== 'true') {
      throw new ServiceUnavailableException(
        'Face ID attendance is coming soon. We are currently developing and testing this feature.',
      );
    }
  }

  @Post('face/enroll')
  async faceEnroll(@Request() req, @Body() dto: FaceEnrollDto) {
    this.assertFaceIdAvailable();
    return this.faceAttendanceService.enroll(
      req.user.companyId,
      req.user.sub,
      dto,
    );
  }

  @Get('face/status')
  async faceStatus(@Request() req) {
    if (process.env.FACE_ID_ENABLED !== 'true') {
      return { enabled: false, comingSoon: true, enrolled: false, samples: 0 };
    }
    return this.faceAttendanceService.status(
      req.user.companyId,
      req.user.sub,
    );
  }

  @Delete('face/enroll')
  async faceRemove(@Request() req) {
    this.assertFaceIdAvailable();
    return this.faceAttendanceService.remove(
      req.user.companyId,
      req.user.sub,
    );
  }

  @Get('face/enrollments')
  @RequirePermissions('attendance.manage')
  async faceEnrollments(@Request() req) {
    this.assertFaceIdAvailable();
    return this.faceAttendanceService.listEnrollments(req.user.companyId);
  }

  @Post('face/clock')
  async faceClock(@Request() req, @Ip() ip: string, @Body() dto: FaceClockDto) {
    this.assertFaceIdAvailable();
    return this.faceAttendanceService.clock(
      req.user.companyId,
      dto,
      ip,
    );
  }
}
