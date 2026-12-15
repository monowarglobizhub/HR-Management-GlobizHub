import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PermissionGrantScope } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const VALID_SCOPES: PermissionGrantScope[] = ['USER', 'DEPARTMENT', 'ROLE', 'DESIGNATION'];
const VALID_ACTIONS = new Set(['view', 'create', 'edit', 'delete', 'manage']);

export interface GrantMapEntry {
  sidebar: boolean;
  actions: Set<string>;
}

export type GrantMap = Map<string, GrantMapEntry>;

/**
 * v3.30.0 — module grants scoped beyond designations (USER / DEPARTMENT /
 * ROLE / DESIGNATION). Evaluation is a union: whatever the employee's own
 * designation grants PLUS every grant whose scope matches them.
 */
@Injectable()
export class AccessGrantsService {
  private readonly logger = new Logger(AccessGrantsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private normalizeScope(scopeType: string): PermissionGrantScope {
    const up = String(scopeType || '').toUpperCase();
    if (!VALID_SCOPES.includes(up as PermissionGrantScope)) {
      throw new BadRequestException('scopeType must be USER, DEPARTMENT, ROLE or DESIGNATION');
    }
    return up as PermissionGrantScope;
  }

  private sanitizeActions(actions?: string[]): string[] {
    return (actions || []).filter((a) => VALID_ACTIONS.has(a));
  }

  async list(companyId: string) {
    const grants = await this.prisma.permissionGrant.findMany({
      where: { companyId },
      orderBy: [{ scopeType: 'asc' }, { moduleKey: 'asc' }],
    });
    if (grants.length === 0) return [];

    // Resolve human-readable scope names in a single pass per scope type.
    const employeeIds = grants.filter((g) => g.scopeType === 'USER').map((g) => g.scopeId);
    const deptIds = grants.filter((g) => g.scopeType === 'DEPARTMENT').map((g) => g.scopeId);
    const roleIds = grants.filter((g) => g.scopeType === 'ROLE').map((g) => g.scopeId);
    const designationIds = grants.filter((g) => g.scopeType === 'DESIGNATION').map((g) => g.scopeId);

    const [employees, departments, roles, designations] = await Promise.all([
      employeeIds.length
        ? this.prisma.employee.findMany({
            where: { id: { in: employeeIds } },
            select: { id: true, firstName: true, lastName: true, employeeCode: true },
          })
        : Promise.resolve([] as any[]),
      deptIds.length
        ? this.prisma.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as any[]),
      roleIds.length
        ? this.prisma.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as any[]),
      designationIds.length
        ? this.prisma.designation.findMany({ where: { id: { in: designationIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as any[]),
    ]);

    const nameFor = (type: string, id: string): string => {
      if (type === 'USER') {
        const e = employees.find((x) => x.id === id) as any;
        return e ? `${e.firstName || ''} ${e.lastName || ''}`.trim() || e.employeeCode || id : '(removed user)';
      }
      if (type === 'DEPARTMENT') return departments.find((x) => x.id === id)?.name || '(removed department)';
      if (type === 'ROLE') return roles.find((x) => x.id === id)?.name || '(removed role)';
      return designations.find((x) => x.id === id)?.name || '(removed designation)';
    };

    return grants.map((g) => ({ ...g, scopeName: nameFor(g.scopeType, g.scopeId) }));
  }

  async getScopes(companyId: string) {
    const [users, departments, roles, designations] = await Promise.all([
      this.prisma.employee.findMany({
        where: { companyId, employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] } },
        select: { id: true, firstName: true, lastName: true, employeeCode: true, role: true },
        orderBy: { firstName: 'asc' },
        take: 500,
      }),
      this.prisma.department.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.role.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.designation.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    return { users, departments, roles, designations };
  }

  async upsert(
    companyId: string,
    grantedBy: string,
    body: { scopeType: string; scopeId: string; moduleKey: string; sidebar?: boolean; actions?: string[] },
  ) {
    const scopeType = this.normalizeScope(body.scopeType);
    if (!body.scopeId || !body.moduleKey) {
      throw new BadRequestException('scopeId and moduleKey are required');
    }
    const actions = this.sanitizeActions(body.actions);
    return this.prisma.permissionGrant.upsert({
      where: {
        scopeType_scopeId_moduleKey: {
          scopeType,
          scopeId: body.scopeId,
          moduleKey: body.moduleKey,
        },
      },
      update: { sidebar: body.sidebar !== false, actions },
      create: {
        companyId,
        scopeType,
        scopeId: body.scopeId,
        moduleKey: body.moduleKey,
        sidebar: body.sidebar !== false,
        actions,
        grantedBy,
      },
    });
  }

  /** Replace all grants for one scope with the submitted set. */
  async replaceScopeGrants(
    companyId: string,
    grantedBy: string,
    body: { scopeType: string; scopeId: string; grants: Array<{ moduleKey: string; sidebar: boolean; actions: string[] }> },
  ) {
    const scopeType = this.normalizeScope(body.scopeType);
    if (!body.scopeId) throw new BadRequestException('scopeId is required');
    const rows = (body.grants || [])
      .filter((g) => g && g.moduleKey)
      .map((g) => ({
        companyId,
        scopeType,
        scopeId: body.scopeId,
        moduleKey: g.moduleKey,
        sidebar: g.sidebar !== false,
        actions: this.sanitizeActions(g.actions),
        grantedBy,
      }));

    await this.prisma.$transaction(async (tx) => {
      await tx.permissionGrant.deleteMany({ where: { companyId, scopeType, scopeId: body.scopeId } });
      if (rows.length) await tx.permissionGrant.createMany({ data: rows });
    });
    return this.list(companyId);
  }

  async remove(companyId: string, id: string) {
    await this.prisma.permissionGrant.deleteMany({ where: { id, companyId } });
    return { ok: true };
  }

  async removeModule(scopeType: PermissionGrantScope, scopeId: string, moduleKey: string, companyId: string) {
    await this.prisma.permissionGrant.deleteMany({ where: { companyId, scopeType, scopeId, moduleKey } });
    return { ok: true };
  }

  /**
   * Union of every grant matching the employee (their user id, department,
   * custom role and designation). Returns moduleKey → { sidebar, actions }.
   */
  async getGrantMapForEmployee(
    companyId: string,
    employee: { id: string; departmentId?: string | null; roleId?: string | null; designationId?: string | null },
  ): Promise<GrantMap> {
    const scopeIds = [
      { type: 'USER' as const, id: employee.id },
      ...(employee.departmentId ? [{ type: 'DEPARTMENT' as const, id: employee.departmentId }] : []),
      ...(employee.roleId ? [{ type: 'ROLE' as const, id: employee.roleId }] : []),
      ...(employee.designationId ? [{ type: 'DESIGNATION' as const, id: employee.designationId }] : []),
    ];
    if (scopeIds.length === 0) return new Map();

    const grants = await this.prisma.permissionGrant.findMany({
      where: {
        companyId,
        OR: scopeIds.map((s) => ({ scopeType: s.type, scopeId: s.id })),
      },
    });

    const map: GrantMap = new Map();
    for (const g of grants) {
      const entry = map.get(g.moduleKey) || { sidebar: false, actions: new Set<string>() };
      if (g.sidebar) entry.sidebar = true;
      for (const a of g.actions) entry.actions.add(a);
      map.set(g.moduleKey, entry);
    }
    return map;
  }
}
