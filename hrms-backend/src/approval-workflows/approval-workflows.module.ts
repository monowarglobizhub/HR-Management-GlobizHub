import { Module } from '@nestjs/common';
import { ApprovalWorkflowsController } from './approval-workflows.controller';
import { ApprovalWorkflowsService } from './approval-workflows.service';

/**
 * v3.30.0 — power hierarchy + tenant-configurable approval chains for
 * leave / expenses, scoped branch/department/role/designation-wise.
 */
@Module({
  providers: [ApprovalWorkflowsService],
  controllers: [ApprovalWorkflowsController],
  exports: [ApprovalWorkflowsService],
})
export class ApprovalWorkflowsModule {}
