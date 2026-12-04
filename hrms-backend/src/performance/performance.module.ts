import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';
import { PerformanceController } from './performance.controller';
import { PerformanceService } from './performance.service';
import { PerformanceReviewService } from './performance-review.service';
import { PerformanceReportsService } from './performance-reports.service';
import { PerformanceCronService } from './performance-cron.service';

@Module({
  imports: [PrismaModule, NotificationModule],
  controllers: [PerformanceController],
  providers: [PerformanceService, PerformanceReviewService, PerformanceReportsService, PerformanceCronService],
  exports: [PerformanceService],
})
export class PerformanceModule {}
