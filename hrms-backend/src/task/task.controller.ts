import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
} from '@nestjs/common';
import { RequirePlanModule } from '../platform/subscriptions/guards/module-entitlement.guard';
import { TaskService } from './task.service';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';

@Controller('tasks')
@RequirePlanModule('tasks')
@UseGuards(AuthGuard, PermissionsGuard)
export class TaskController {
  constructor(private readonly taskService: TaskService) {}

  @Post()
  @RequirePermissions('task.manage') // Admins/Managers
  async create(
    @Request() req,
    @Body()
    body: {
      // v3.9.9: assign to a person, branch, department or designation
      assigneeType?: 'EMPLOYEE' | 'BRANCH' | 'DEPARTMENT' | 'DESIGNATION';
      employeeId?: string;
      branchId?: string;
      departmentId?: string;
      designationId?: string;
      title: string;
      description?: string;
      dueDate?: string;
    },
  ) {
    return this.taskService.createTask(req.user.companyId, body);
  }

  @Get('me')
  async findMyTasks(@Request() req) {
    return this.taskService.getMyTasks(req.user.sub);
  }

  @Patch(':id/status')
  async updateStatus(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { status: string },
  ) {
    return this.taskService.updateTaskStatus(req.user.sub, id, body.status);
  }

  @Get()
  @RequirePermissions('task.manage') // Admins/Managers
  async findAll(@Request() req) {
    return this.taskService.getCompanyTasks(req.user.companyId);
  }

  @Delete(':id')
  @RequirePermissions('task.manage') // Admins/Managers
  async remove(@Request() req, @Param('id') id: string) {
    return this.taskService.deleteTask(req.user.companyId, id);
  }
}
