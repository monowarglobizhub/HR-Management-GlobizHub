import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportExportService } from './report-export.service';
import { ReportsEmailService } from './reports-email.service';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, ReportExportService, ReportsEmailService],
  exports: [ReportsService, ReportExportService, ReportsEmailService],
})
export class ReportsModule {}
