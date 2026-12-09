import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { RequirePlanModule } from '../platform/subscriptions/guards/module-entitlement.guard';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { AppraisalService } from './appraisal.service';

/**
 * Appraisal / Performance management.
 *
 * Plan-gated by the global ModuleEntitlementGuard (module key: "appraisal")
 * and subscription-gated by the global SubscriptionGuard.
 * Role checks live in the service:
 *  - console routes: OWNER / SUPER_ADMIN / HR_HEAD (+ designation perms)
 *  - manager routes: MANAGER over direct reports
 *  - employee routes: strictly self-scoped
 */
@Controller('appraisal')
@RequirePlanModule('appraisal')
@UseGuards(AuthGuard, PermissionsGuard)
export class AppraisalController {
  constructor(private readonly appraisal: AppraisalService) {}

  // ---------- cycles ----------
  @Get('cycles')
  listCycles(@Request() req) {
    return this.appraisal.listCycles(req);
  }

  @Post('cycles')
  @RequirePermissions('appraisal.manage')
  createCycle(@Request() req, @Body() body: any) {
    return this.appraisal.createCycle(req, body);
  }

  @Put('cycles/:id')
  @RequirePermissions('appraisal.manage')
  updateCycle(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.appraisal.updateCycle(req, id, body);
  }

  @Post('cycles/:id/activate')
  @RequirePermissions('appraisal.manage')
  activateCycle(@Request() req, @Param('id') id: string) {
    return this.appraisal.activateCycle(req, id);
  }

  @Post('cycles/:id/review-stage')
  @RequirePermissions('appraisal.manage')
  reviewStage(@Request() req, @Param('id') id: string) {
    return this.appraisal.transitionCycle(req, id, 'REVIEW');
  }

  @Post('cycles/:id/complete')
  @RequirePermissions('appraisal.manage')
  completeCycle(@Request() req, @Param('id') id: string) {
    return this.appraisal.transitionCycle(req, id, 'COMPLETED');
  }

  @Post('cycles/:id/cancel')
  @RequirePermissions('appraisal.manage')
  cancelCycle(@Request() req, @Param('id') id: string) {
    return this.appraisal.transitionCycle(req, id, 'CANCELLED');
  }

  @Delete('cycles/:id')
  @RequirePermissions('appraisal.manage')
  deleteCycle(@Request() req, @Param('id') id: string) {
    return this.appraisal.deleteCycle(req, id);
  }

  @Get('cycles/:id/stats')
  cycleStats(@Request() req, @Param('id') id: string) {
    return this.appraisal.cycleStats(req, id);
  }

  // ---------- goals ----------
  @Get('cycles/:id/goals')
  listGoals(@Request() req, @Param('id') id: string, @Query('employeeId') employeeId?: string) {
    return this.appraisal.listGoals(req, id, employeeId);
  }

  @Post('cycles/:id/goals')
  createGoal(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.appraisal.createGoal(req, id, body);
  }

  @Put('goals/:goalId')
  updateGoal(@Request() req, @Param('goalId') goalId: string, @Body() body: any) {
    return this.appraisal.updateGoal(req, goalId, body);
  }

  @Delete('goals/:goalId')
  deleteGoal(@Request() req, @Param('goalId') goalId: string) {
    return this.appraisal.deleteGoal(req, goalId);
  }

  // ---------- reviews ----------
  @Get('cycles/:id/reviews')
  listReviews(@Request() req, @Param('id') id: string, @Query('status') status?: string) {
    return this.appraisal.listReviews(req, id, status);
  }

  @Get('cycles/:id/my-review')
  myReview(@Request() req, @Param('id') id: string) {
    return this.appraisal.myReview(req, id);
  }

  @Post('reviews/:id/self-review')
  submitSelfReview(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { selfRating: number; selfComments?: string },
  ) {
    return this.appraisal.submitSelfReview(req, id, body);
  }

  @Post('reviews/:id/manager-review')
  submitManagerReview(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { managerRating: number; managerComments?: string },
  ) {
    return this.appraisal.submitManagerReview(req, id, body);
  }

  @Post('reviews/:id/finalize')
  @RequirePermissions('appraisal.manage')
  finalizeReview(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { finalRating: number; finalComments?: string },
  ) {
    return this.appraisal.finalizeReview(req, id, body);
  }

  @Post('reviews/:id/acknowledge')
  acknowledgeReview(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { comment?: string },
  ) {
    return this.appraisal.acknowledgeReview(req, id, body);
  }

  // ---------- 360 feedback ----------
  @Post('cycles/:id/feedback')
  submitFeedback(
    @Request() req,
    @Param('id') id: string,
    @Body() body: {
      aboutEmployeeId: string;
      rating: number;
      strengths?: string;
      improvements?: string;
      comment?: string;
      anonymous?: boolean;
    },
  ) {
    return this.appraisal.submitFeedback(req, id, body);
  }

  @Get('cycles/:id/feedback')
  listFeedback(
    @Request() req,
    @Param('id') id: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.appraisal.listFeedback(req, id, employeeId || req.user.sub);
  }

  @Get('cycles/:id/feedback/targets')
  feedbackTargets(@Request() req, @Param('id') id: string, @Query('q') q?: string) {
    return this.appraisal.feedbackTargets(req, id, q);
  }

  // ---------- outcomes ----------
  @Post('reviews/:id/outcomes')
  @RequirePermissions('appraisal.manage')
  addOutcome(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.appraisal.addOutcome(req, id, body);
  }

  @Put('outcomes/:outcomeId')
  @RequirePermissions('appraisal.manage')
  updateOutcome(
    @Request() req,
    @Param('outcomeId') outcomeId: string,
    @Body() body: { status?: string; description?: string },
  ) {
    return this.appraisal.updateOutcome(req, outcomeId, body);
  }

  @Get('cycles/:id/outcomes')
  @RequirePermissions('appraisal.manage')
  listOutcomes(@Request() req, @Param('id') id: string) {
    return this.appraisal.listOutcomes(req, id);
  }
}
