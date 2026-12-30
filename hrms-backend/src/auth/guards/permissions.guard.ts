import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessGrantsService } from '../../access-grants/access-grants.service';
import { PERMISSIONS_KEY } from '../decorators/require-permissions.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
    private accessGrants: AccessGrantsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 1. Get the required permissions for this specific route
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    // If the route doesn't require any specific permissions, allow access
    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user; // Attached by AuthGuard

    if (!user) throw new ForbiddenException('User not authenticated');

    // 2. Fetch authoritative employee record scoped to companyId (never trust
    // stale JWT role claims after a demotion or removal).
    const employee = await this.prisma.employee.findFirst({
      where: { id: user.sub, companyId: user.companyId },
      include: { customRole: true, designation: true },
    });
    if (
      !employee ||
      employee.isActive === false ||
      ['RESIGNED', 'TERMINATED'].includes(employee.employmentStatus)
    ) {
      throw new ForbiddenException(
        'Your account is inactive or no longer belongs to this organization. Please sign in again or contact your HR admin.',
      );
    }

    const dbEffectiveRoles = Array.from(
      new Set([
        ...(employee.role ? [employee.role] : []),
        ...(Array.isArray((employee as any).extraRoles)
          ? (employee as any).extraRoles
          : []),
      ]),
    );

    // System Admins & Owners bypass all granular permission checks
    if (
      dbEffectiveRoles.includes('SUPER_ADMIN') ||
      dbEffectiveRoles.includes('OWNER')
    ) {
      return true;
    }

    const userPermissions = employee?.customRole?.permissions || [];
    const designation = employee?.designation;

    // v3.30.0 — flexible access grants (user/department/role/designation
    // scoped) widen the employee's action set per module.
    const grantMap = employee
      ? await this.accessGrants.getGrantMapForEmployee(employee.companyId, employee)
      : new Map();

    // 4. Check if the user has ALL the required permissions for this route
    const hasPermission = requiredPermissions.every((perm) => {
      // Check legacy custom role permissions
      if (userPermissions.includes(perm)) return true;

      const [rawModule, action] = perm.split('.');
      if (!rawModule || !action) return false;

      let moduleKey = rawModule.toLowerCase();
      // Normalise module names to match designations config keys
      if (moduleKey === 'employee') moduleKey = 'employees';
      if (moduleKey === 'task') moduleKey = 'tasks';
      if (moduleKey === 'document') moduleKey = 'documents';
      if (moduleKey === 'schedule') moduleKey = 'schedules';
      if (moduleKey === 'announcement') moduleKey = 'employees';
      if (moduleKey === 'system') moduleKey = 'settings';
      if (moduleKey === 'leaves') moduleKey = 'leave';
      if (moduleKey === 'shift') moduleKey = 'shifts';

      // v3.45.0 — SYSTEM-ROLE FLOOR checks BOTH primary role and extraRoles
      // (effectiveRoles), so multi-role HR_HEADs and MANAGERs never get 403
      // on the Company Register or day-to-day modules.
      if (dbEffectiveRoles.includes('HR_HEAD')) return true;
      if (dbEffectiveRoles.includes('MANAGER')) {
        // Managers keep view/edit/manage on the day-to-day modules.
        if (
          ['employees', 'attendance', 'leave', 'tasks', 'schedules'].includes(
            moduleKey,
          ) &&
          ['view', 'edit', 'manage'].includes(action)
        ) {
          return true;
        }
      }

      const grantEntry = grantMap.get(moduleKey);
      const modulePerms = [
        ...(((designation?.modulePermissions as any)?.[moduleKey] || []) as string[]),
        ...(grantEntry ? Array.from(grantEntry.actions) : []),
      ] as string[];

      // 'manage' requires any mutation permission (create/edit/delete)
      if (action === 'manage') {
        return (
          modulePerms.includes('create') ||
          modulePerms.includes('edit') ||
          modulePerms.includes('delete')
        );
      }

      return modulePerms.includes(action);
    });

    if (!hasPermission) {
      throw new ForbiddenException(
        `Action denied. You need the following permissions: ${requiredPermissions.join(', ')}`,
      );
    }

    return true;
  }
}
