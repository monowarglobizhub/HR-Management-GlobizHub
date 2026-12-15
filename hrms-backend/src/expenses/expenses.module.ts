import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationModule } from '../notification/notification.module';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';

import { ApprovalWorkflowsModule } from '../approval-workflows/approval-workflows.module';

@Module({
  imports: [ ApprovalWorkflowsModule,PrismaModule, NotificationModule],
  controllers: [ExpensesController],
  providers: [ExpensesService],
})
export class ExpensesModule {}
