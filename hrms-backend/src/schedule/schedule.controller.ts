import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  Query,
  ForbiddenException,
} from '@nestjs/common';
import { ScheduleService } from './schedule.service';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import {
  BulkAssignScheduleDto,
  BulkAssignDepartmentDto,
  ApplyRotationPatternDto,
  QueryRosterMatrixDto,
} from './dto/schedule-operations.dto';

@Controller('schedules')
@UseGuards(AuthGuard, PermissionsGuard)
export class ScheduleController {
  constructor(private readonly scheduleService: ScheduleService) {}

  @Get('me')
  async getMySchedule(@Request() req) {
    return this.scheduleService.getMySchedule(req.user.sub, req.user.companyId);
  }

  // S-05: Ensure employees can only query their own schedule unless they hold manager/admin role
  @Get('employee/:employeeId')
  async getEmployeeSchedule(
    @Request() req,
    @Param('employeeId') employeeId: string,
    @Query('date') date: string,
  ) {
    if (
      req.user.sub !== employeeId &&
      !['SUPER_ADMIN', 'OWNER', 'HR_HEAD', 'MANAGER'].includes(req.user.role)
    ) {
      throw new ForbiddenException(
        "You do not have permission to view other employees' schedules.",
      );
    }
    return this.scheduleService.getEmployeeScheduleOnDate(
      employeeId,
      date,
      req.user.companyId,
    );
  }

  // ==========================================
  // ROSTER MATRIX GRID API (Visual SaaS Grid)
  // ==========================================
  @Get('matrix')
  @RequirePermissions('schedule.view')
  async getRosterMatrix(@Request() req, @Query() query: QueryRosterMatrixDto) {
    return this.scheduleService.getRosterMatrix(
      req.user.companyId,
      req.user.sub,
      req.user.role,
      query,
    );
  }

  // ==========================================
  // "ON SHIFT NOW" LIVE ROSTER (CEO requirement, 08/12/26)
  // ==========================================
  // Today's shift assignments grouped by shift template, with a live
  // "active now" window flag and per-employee clock-in state.
  @Get('on-shift-now')
  @RequirePermissions('schedule.view')
  async getOnShiftNow(@Request() req) {
    return this.scheduleService.getOnShiftNow(req.user.companyId);
  }

  // ==========================================
  // ATTENDANCE-BY-SHIFT SUMMARY (CEO requirement, 08/12/26)
  // ==========================================
  // Per-shift attendance summary for one calendar day (defaults to the
  // tenant's today): Present / Late / Absent / On-leave counts per scheduled
  // shift, joined with Attendance and approved Leave. Same tenant-timezone
  // day bounds as /schedules/on-shift-now, so the two views stay in sync.
  @Get('attendance-summary')
  @RequirePermissions('schedule.view')
  async getAttendanceByShiftSummary(
    @Request() req,
    @Query('date') date?: string,
  ) {
    return this.scheduleService.getAttendanceByShiftSummary(
      req.user.companyId,
      date || undefined,
    );
  }

  // ==========================================
  // BULK & RECURRING ROSTER GENERATION
  // ==========================================
  @Post('bulk-assign')
  @RequirePermissions('schedule.create')
  async bulkAssignSchedule(@Request() req, @Body() dto: BulkAssignScheduleDto) {
    return this.scheduleService.bulkAssignSchedule(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  // Department-wise shift management: one shift for every active employee of
  // a department across a date range (skips existing assignments unless
  // overwrite: true). CEO requirement — department-wise shift optimisation.
  @Post('bulk-assign-department')
  @RequirePermissions('schedule.create')
  async bulkAssignDepartment(
    @Request() req,
    @Body() dto: BulkAssignDepartmentDto,
  ) {
    return this.scheduleService.bulkAssignDepartment(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  @Post('apply-rotation')
  @RequirePermissions('schedule.create')
  async applyRotationPattern(
    @Request() req,
    @Body() dto: ApplyRotationPatternDto,
  ) {
    return this.scheduleService.applyRotationPattern(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  @Post('shifts')
  @RequirePermissions('schedule.create')
  async createShift(@Request() req, @Body() dto: any) {
    return this.scheduleService.createShift(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  @Get('shifts')
  async getShifts(@Request() req) {
    return this.scheduleService.getShifts(req.user.companyId);
  }

  @Patch('shifts/:id')
  @RequirePermissions('schedule.edit')
  async updateShift(@Request() req, @Param('id') id: string, @Body() dto: any) {
    return this.scheduleService.updateShift(
      id,
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  @Delete('shifts/:id')
  @RequirePermissions('schedule.delete')
  async deleteShift(@Request() req, @Param('id') id: string) {
    return this.scheduleService.deleteShift(
      id,
      req.user.companyId,
      req.user.role,
      req.user.sub,
    );
  }

  // ==========================================
  // v3.41.0 — SHIFT TEMPLATES (named weekly patterns) + copy-week
  // ==========================================
  @Get('templates')
  async getShiftTemplates(@Request() req) {
    return this.scheduleService.getShiftTemplates(req.user.companyId);
  }

  @Post('templates')
  @RequirePermissions('schedule.create')
  async createShiftTemplate(@Request() req, @Body() dto: any) {
    return this.scheduleService.createShiftTemplate(
      req.user.companyId,
      dto,
      req.user.role,
    );
  }

  @Patch('templates/:id')
  @RequirePermissions('schedule.edit')
  async updateShiftTemplate(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.scheduleService.updateShiftTemplate(
      id,
      req.user.companyId,
      dto,
      req.user.role,
    );
  }

  @Delete('templates/:id')
  @RequirePermissions('schedule.delete')
  async deleteShiftTemplate(@Request() req, @Param('id') id: string) {
    return this.scheduleService.deleteShiftTemplate(
      id,
      req.user.companyId,
      req.user.role,
    );
  }

  @Post('templates/:id/apply')
  @RequirePermissions('schedule.create')
  async applyShiftTemplate(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.scheduleService.applyShiftTemplate(
      id,
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  @Post('copy-week')
  @RequirePermissions('schedule.create')
  async copyRosterWeek(@Request() req, @Body() dto: any) {
    return this.scheduleService.copyRosterWeek(
      req.user.companyId,
      dto,
      req.user.role,
    );
  }

  @Post('assign')
  @RequirePermissions('schedule.create')
  async assignSchedule(@Request() req, @Body() dto: any) {
    return this.scheduleService.assignSchedule(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }
}
