import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// v3.9.9: tasks can be assigned to a specific employee, an entire branch,
// a department or a designation (assigneeType). Everyone in the targeted
// group sees the task on their "My Tasks" list and can update its status.
export type TaskAssigneeType = 'EMPLOYEE' | 'BRANCH' | 'DEPARTMENT' | 'DESIGNATION';

const TARGET_INCLUDE = {
  employee: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      employeeCode: true,
      department: {
        select: { id: true, name: true, branch: { select: { id: true, name: true } } },
      },
    },
  },
  branch: { select: { id: true, name: true, isHeadquarters: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true, color: true } },
};

@Injectable()
export class TaskService {
  constructor(private prisma: PrismaService) {}

  private validateTarget(
    assigneeType: TaskAssigneeType,
    targetId?: string | null,
    label = 'Target',
  ) {
    if (!targetId) {
      throw new BadRequestException(
        `${label} is required when assigning a task by ${assigneeType.toLowerCase()}`,
      );
    }
    return targetId;
  }

  async createTask(
    companyId: string,
    dto: {
      title: string;
      description?: string;
      dueDate?: string;
      assigneeType?: TaskAssigneeType;
      employeeId?: string;
      branchId?: string;
      departmentId?: string;
      designationId?: string;
    },
  ) {
    const assigneeType: TaskAssigneeType =
      (dto.assigneeType as TaskAssigneeType) || 'EMPLOYEE';
    const data: any = {
      companyId,
      title: dto.title,
      description: dto.description,
      status: 'PENDING',
      dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      assigneeType,
    };

    switch (assigneeType) {
      case 'EMPLOYEE': {
        const employeeId = this.validateTarget(assigneeType, dto.employeeId, 'Employee');
        const employee = await this.prisma.employee.findFirst({
          where: { id: employeeId, companyId },
        });
        if (!employee) {
          throw new NotFoundException('Employee not found in this company');
        }
        data.employeeId = employeeId;
        break;
      }
      case 'BRANCH': {
        const branchId = this.validateTarget(assigneeType, dto.branchId, 'Branch');
        const branch = await this.prisma.branch.findFirst({ where: { id: branchId, companyId } });
        if (!branch) throw new NotFoundException('Branch not found in this company');
        data.branchId = branchId;
        break;
      }
      case 'DEPARTMENT': {
        const departmentId = this.validateTarget(assigneeType, dto.departmentId, 'Department');
        const department = await this.prisma.department.findFirst({
          where: { id: departmentId, companyId },
        });
        if (!department) throw new NotFoundException('Department not found in this company');
        data.departmentId = departmentId;
        break;
      }
      case 'DESIGNATION': {
        const designationId = this.validateTarget(assigneeType, dto.designationId, 'Designation');
        const designation = await this.prisma.designation.findFirst({
          where: { id: designationId, companyId },
        });
        if (!designation) throw new NotFoundException('Designation not found in this company');
        data.designationId = designationId;
        break;
      }
      default:
        throw new BadRequestException(
          'assigneeType must be EMPLOYEE, BRANCH, DEPARTMENT or DESIGNATION',
        );
    }

    return this.prisma.task.create({ data, include: TARGET_INCLUDE });
  }

  /** Tasks visible to an employee: assigned to them directly OR targeted at
   * their branch / department / designation. */
  async getMyTasks(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        departmentId: true,
        designationId: true,
        department: { select: { branchId: true } },
      },
    });

    if (!employee) return [];

    const visibility: any[] = [{ employeeId }];
    const branchId = employee.department?.branchId;
    if (branchId) visibility.push({ assigneeType: 'BRANCH', branchId });
    if (employee.departmentId) {
      visibility.push({ assigneeType: 'DEPARTMENT', departmentId: employee.departmentId });
    }
    if (employee.designationId) {
      visibility.push({ assigneeType: 'DESIGNATION', designationId: employee.designationId });
    }

    return this.prisma.task.findMany({
      where: { OR: visibility },
      include: TARGET_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Members of the target group (or the direct assignee) may update status. */
  async updateTaskStatus(employeeId: string, taskId: string, status: string) {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      include: TARGET_INCLUDE,
    });

    if (!task) {
      throw new NotFoundException('Task not found');
    }

    let allowed = task.employeeId === employeeId;
    if (!allowed && task.assigneeType !== 'EMPLOYEE') {
      const employee = await this.prisma.employee.findUnique({
        where: { id: employeeId },
        select: {
          departmentId: true,
          designationId: true,
          department: { select: { branchId: true } },
        },
      });
      allowed =
        (task.assigneeType === 'BRANCH' &&
          !!task.branchId &&
          employee?.department?.branchId === task.branchId) ||
        (task.assigneeType === 'DEPARTMENT' &&
          !!task.departmentId &&
          employee?.departmentId === task.departmentId) ||
        (task.assigneeType === 'DESIGNATION' &&
          !!task.designationId &&
          employee?.designationId === task.designationId);
    }

    if (!allowed) {
      throw new ForbiddenException(
        'You cannot update status of a task not assigned to you',
      );
    }

    return this.prisma.task.update({
      where: { id: taskId },
      data: { status },
      include: TARGET_INCLUDE,
    });
  }

  async getCompanyTasks(companyId: string) {
    return this.prisma.task.findMany({
      where: { companyId },
      include: TARGET_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async deleteTask(companyId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, companyId },
    });

    if (!task) {
      throw new NotFoundException('Task not found in this company');
    }

    return this.prisma.task.delete({
      where: { id: taskId },
    });
  }
}
