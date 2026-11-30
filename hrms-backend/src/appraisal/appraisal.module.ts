import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';
import { EmailModule } from '../email/email.module';
import { AppraisalController } from './appraisal.controller';
import { AppraisalService } from './appraisal.service';

@Module({
  imports: [PrismaModule, NotificationModule, EmailModule],
  controllers: [AppraisalController],
  providers: [AppraisalService],
  exports: [AppraisalService],
})
export class AppraisalModule {}
