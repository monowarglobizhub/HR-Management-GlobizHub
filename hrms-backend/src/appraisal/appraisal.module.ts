import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';
import { AppraisalController } from './appraisal.controller';
import { AppraisalService } from './appraisal.service';

@Module({
  imports: [PrismaModule, NotificationModule],
  controllers: [AppraisalController],
  providers: [AppraisalService],
  exports: [AppraisalService],
})
export class AppraisalModule {}
