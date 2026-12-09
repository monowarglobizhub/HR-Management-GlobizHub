import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Put,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { RequirePlanModule } from '../platform/subscriptions/guards/module-entitlement.guard';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { PerformanceService } from './performance.service';
import { PerformanceReviewService } from './performance-review.service';
import { PerformanceReportsService } from './performance-reports.service';

@Controller('performance')
@RequirePlanModule('performance_monthly')
@UseGuards(AuthGuard, PermissionsGuard)
export class PerformanceController {
  constructor(
    private readonly core: PerformanceService,
    private readonly review: PerformanceReviewService,
    private readonly reports: PerformanceReportsService,
  ) {}

  // ---------------- cycles ----------------
  @Get('cycles')
  listCycles(@Request() req) {
    return this.core.listCycles(req);
  }

  @Post('cycles')
  @RequirePermissions('appraisal.manage')
  createCycle(@Request() req, @Body() body: any) {
    return this.core.createCycle(req, body);
  }

  @Put('cycles/:id')
  @RequirePermissions('appraisal.manage')
  updateCycle(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.core.updateCycle(req, id, body);
  }

  @Post('cycles/:id/activate')
  @RequirePermissions('appraisal.manage')
  activateCycle(@Request() req, @Param('id') id: string) {
    return this.core.activateCycle(req, id);
  }

  @Post('cycles/:id/cancel')
  @RequirePermissions('appraisal.manage')
  cancelCycle(@Request() req, @Param('id') id: string) {
    return this.core.cancelCycle(req, id);
  }

  @Get('cycles/:id')
  getCycle(@Request() req, @Param('id') id: string) {
    return this.core.getCycleDetail(req, id);
  }

  // ---------------- targets (Reporting Officer) ----------------
  @Post('cycles/:id/targets')
  assignTargets(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.core.assignTargets(req, id, body);
  }

  @Get('cycles/:id/targets')
  listTargets(@Request() req, @Param('id') id: string, @Query() q: { employeeId?: string; mine?: string }) {
    return this.core.listTargets(req, id, q);
  }

  @Put('targets/:targetId')
  updateTarget(@Request() req, @Param('targetId') targetId: string, @Body() body: any) {
    return this.core.updateTarget(req, targetId, body);
  }

  @Delete('targets/:targetId')
  deleteTarget(@Request() req, @Param('targetId') targetId: string) {
    return this.core.deleteTarget(req, targetId);
  }

  // ---------------- employee flow ----------------
  @Get('cycles/:id/my')
  myCycle(@Request() req, @Param('id') id: string) {
    return this.core.myCycle(req, id);
  }

  @Post('cycles/:id/acknowledge')
  acknowledge(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.core.acknowledge(req, id, body);
  }

  @Post('cycles/:id/self-assessment')
  submitSelfAssessment(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.core.submitSelfAssessment(req, id, body);
  }

  // ---------------- individual dates per employee ----------------
  @Put('cycles/:id/employee-dates/:employeeId')
  @RequirePermissions('appraisal.manage')
  overrideEmployeeDates(@Request() req, @Param('id') id: string, @Param('employeeId') employeeId: string, @Body() body: any) {
    return this.core.overrideEmployeeDates(req, id, employeeId, body);
  }

  // ---------------- Reporting Officer review ----------------
  @Post('cycles/:id/review/:employeeId')
  submitReview(@Request() req, @Param('id') id: string, @Param('employeeId') employeeId: string, @Body() body: any) {
    return this.review.submitReview(req, id, employeeId, body);
  }

  // ---------------- approval chain ----------------
  @Get('approvals/mine')
  listMyApprovals(@Request() req) {
    return this.review.listMyApprovals(req);
  }

  @Post('approvals/:stepId/act')
  actOnApproval(@Request() req, @Param('stepId') stepId: string, @Body() body: any) {
    return this.review.actOnApproval(req, stepId, body);
  }

  // ---------------- queries / disputes ----------------
  @Post('cycles/:id/queries')
  raiseQuery(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.core.raiseQuery(req, id, body);
  }

  @Get('cycles/:id/queries')
  listQueries(@Request() req, @Param('id') id: string) {
    return this.core.listQueries(req, id);
  }

  @Post('queries/:queryId/respond')
  respondQuery(@Request() req, @Param('queryId') queryId: string, @Body() body: any) {
    return this.core.respondQuery(req, queryId, body);
  }

  // ---------------- reports ----------------
  @Get('cycles/:id/reports/accounts')
  accountsReport(@Request() req, @Param('id') id: string, @Query('format') format?: string) {
    return this.reports.accountsReport(req, id, format);
  }

  @Get('cycles/:id/reports/employee/:employeeId')
  employeeReport(@Request() req, @Param('id') id: string, @Param('employeeId') employeeId: string) {
    return this.reports.employeeReport(req, id, employeeId);
  }

  @Get('cycles/:id/analytics')
  analytics(@Request() req, @Param('id') id: string) {
    return this.reports.analytics(req, id);
  }

  // ---------------- closure ----------------
  @Post('cycles/:id/lock')
  @RequirePermissions('appraisal.manage')
  lockCycle(@Request() req, @Param('id') id: string) {
    return this.core.lockCycle(req, id);
  }

  @Post('cycles/:id/forward-accounts')
  @RequirePermissions('appraisal.manage')
  forwardToAccounts(@Request() req, @Param('id') id: string) {
    return this.core.forwardToAccounts(req, id);
  }
}
