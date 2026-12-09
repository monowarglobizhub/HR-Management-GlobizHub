import { Controller, Get, Query, UseGuards, Request } from '@nestjs/common';
import { RequirePlanModule } from '../../platform/subscriptions/guards/module-entitlement.guard';
import { AuthGuard } from '../../auth/auth.guard';
import { TrainingAdminGuard } from '../guards/training-admin.guard';
import { TrainingDashboardService } from '../services/training-dashboard.service';

@Controller('training')
@RequirePlanModule('training')
@UseGuards(AuthGuard, TrainingAdminGuard)
export class TrainingDashboardController {
  constructor(private readonly service: TrainingDashboardService) {}

  @Get('dashboard')
  async getDashboard(@Request() req) {
    return this.service.getDashboardStats(req.user.companyId, req.user);
  }

  @Get('analytics')
  async getAnalytics(@Request() req) {
    return this.service.getAnalytics(req.user.companyId);
  }

  @Get('reports')
  async getReports(
    @Request() req,
    @Query('type') type: any,
    @Query('departmentId') departmentId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.service.getReports(req.user.companyId, {
      type: type || 'PARTICIPATION_BY_DEPARTMENT',
      departmentId,
      startDate,
      endDate,
    });
  }
}
