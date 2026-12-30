import { Module } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
import { AttendanceCronService } from './attendance-cron.service';
import { AttendanceAiToolsService } from './ai-assistant-tools.service';
import { AttendanceReportXlsxService } from './attendance-report-xlsx.service';
import { FaceAttendanceService } from './face-attendance.service';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [PrismaModule, NotificationModule],
  providers: [
    AttendanceService,
    AttendanceCronService,
    AttendanceAiToolsService,
    AttendanceReportXlsxService,
    FaceAttendanceService,
  ],
  controllers: [AttendanceController],
})
export class AttendanceModule {}
