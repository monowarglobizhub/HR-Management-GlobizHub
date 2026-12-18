import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const WORKFLOW_EVENT_TYPES = ['LEAVE', 'EXPENSE'] as const;
export type WorkflowEventType = (typeof WORKFLOW_EVENT_TYPES)[number];

export const APPROVER_TYPES = [
  'REPORTING_MANAGER',
  'DEPARTMENT_HEAD',
  'BRANCH_HEAD',
  // v3.42.0 — per-branch HR head (Branch.hrHead from v3.41.0)
  'BRANCH_HR_HEAD',
  'SPECIFIC_EMPLOYEE',
  'ROLE',
  'DESIGNATION',
  'POWER_RANK',
  // v3.42.0 — always resolves to the company OWNER(s): the end of every
  // fallback path ("connect to main owner").
  'COMPANY_OWNER',
  // v3.42.0 — link to ANOTHER workflow (e.g. a department chain's last step
  // hands off to the "HQ escalation chain"); resolved recursively with a
  // cycle guard.
  'CHAIN',
] as const;
export type ApproverType = (typeof APPROVER_TYPES)[number];

/** Scope specificity: DEPARTMENT > BRANCH > DESIGNATION > ROLE > COMPANY. */
const SCOPE_PRIORITY: Record<string, number> = {
  DEPARTMENT: 50,
  BRANCH: 40,
  DESIGNATION: 30,
  ROLE: 20,
  COMPANY: 10,
};

export interface ResolvedStep {
  level: number;
  label: string;
  approverType: string;
  approverValue: string | null;
  isFinal: boolean;
  /** Every ACTIVE employee eligible to act at this level. */
  approverIds: string[];
  approverNames: string[];
}

export interface ResolvedChain {
  workflowId: string;
  workflowName: string;
  scopeType: string;
  steps: ResolvedStep[];
  /** v3.42.0 — set when the scoped chain was dead and the COMPANY chain took over. */
  fallbackApplied?: string | null;
}

/**
 * v3.30.0 — configurable approval hierarchies. Leave and expenses consult
 * this engine: if an active workflow matches the applicant, its resolved
 * chain drives multi-level approvals; otherwise the legacy hardcoded flows
 * apply unchanged.
 */
@Injectable()
export class ApprovalWorkflowsService {
  private readonly logger = new Logger(ApprovalWorkflowsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private validEventType(t: string): WorkflowEventType {
    const up = String(t || '').toUpperCase();
    if (!WORKFLOW_EVENT_TYPES.includes(up as WorkflowEventType)) {
      throw new BadRequestException(`eventType must be one of ${WORKFLOW_EVENT_TYPES.join(', ')}`);
    }
    return up as WorkflowEventType;
  }

  private validApproverType(t: string): ApproverType {
    const up = String(t || '').toUpperCase();
    if (!APPROVER_TYPES.includes(up as ApproverType)) {
      throw new BadRequestException(`approverType must be one of ${APPROVER_TYPES.join(', ')}`);
    }
    return up as ApproverType;
  }

  private validScopeType(t: string | undefined): string {
    const up = String(t || 'COMPANY').toUpperCase();
    if (!['COMPANY', 'BRANCH', 'DEPARTMENT', 'ROLE', 'DESIGNATION'].includes(up)) {
      throw new BadRequestException('scopeType must be COMPANY, BRANCH, DEPARTMENT, ROLE or DESIGNATION');
    }
    return up;
  }

  // ── Power ranks ──────────────────────────────────────────────────────────

  async getPowerRanks(companyId: string) {
    const rows = await this.prisma.powerRank.findMany({
      where: { companyId },
      orderBy: { rank: 'asc' },
    });
    return rows;
  }

  async replacePowerRanks(companyId: string, ranks: Array<{ rank: number; label: string; roleKeys: string[] }>) {
    if (!Array.isArray(ranks)) throw new BadRequestException('ranks must be an array');
    const seen = new Set<number>();
    const clean = ranks
      .filter((r) => r && Number.isFinite(Number(r.rank)))
      .map((r) => ({
        rank: Number(r.rank),
        label: String(r.label || `Level ${r.rank}`).slice(0, 60),
        roleKeys: (r.roleKeys || []).map(String),
      }))
      .filter((r) => {
        if (seen.has(r.rank)) return false;
        seen.add(r.rank);
        return true;
      })
      .sort((a, b) => a.rank - b.rank);

    await this.prisma.$transaction(async (tx) => {
      await tx.powerRank.deleteMany({ where: { companyId } });
      if (clean.length) await tx.powerRank.createMany({ data: clean.map((r) => ({ ...r, companyId })) });
    });
    return this.getPowerRanks(companyId);
  }

  // ── Workflow CRUD ────────────────────────────────────────────────────────

  private validateSteps(steps: Array<{ level: number; label: string; approverType: string; approverValue?: string | null; isFinal?: boolean }>) {
    if (!Array.isArray(steps) || steps.length === 0) {
      throw new BadRequestException('At least one approval step is required');
    }
    const seen = new Set<number>();
    for (const s of steps) {
      this.validApproverType(s.approverType);
      const lvl = Number(s.level);
      if (!Number.isInteger(lvl) || lvl < 1) throw new BadRequestException('Step level must be >= 1');
      if (seen.has(lvl)) throw new BadRequestException(`Duplicate step level ${lvl}`);
      seen.add(lvl);
      if (['SPECIFIC_EMPLOYEE', 'ROLE', 'DESIGNATION', 'POWER_RANK', 'CHAIN'].includes(String(s.approverType).toUpperCase()) && !s.approverValue) {
        throw new BadRequestException(`${s.approverType} steps require approverValue`);
      }
    }
    // Levels must be contiguous 1..n
    const sorted = [...steps].sort((a, b) => a.level - b.level);
    sorted.forEach((s, i) => {
      if (Number(s.level) !== i + 1) throw new BadRequestException('Step levels must be contiguous starting at 1');
    });
    return steps;
  }

  async list(companyId: string) {
    return this.prisma.approvalWorkflow.findMany({
      where: { companyId },
      include: { steps: { orderBy: { level: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async get(companyId: string, id: string) {
    const wf = await this.prisma.approvalWorkflow.findFirst({
      where: { id, companyId },
      include: { steps: { orderBy: { level: 'asc' } } },
    });
    if (!wf) throw new BadRequestException('Workflow not found');
    return wf;
  }

  async create(
    companyId: string,
    body: {
      name: string;
      eventType: string;
      scopeType?: string;
      scopeId?: string | null;
      // v3.42.0 — fall back to the company-wide chain when this scoped chain is dead
      fallbackToCompany?: boolean;
      steps: Array<{ level: number; label: string; approverType: string; approverValue?: string | null; isFinal?: boolean }>,
    },
  ) {
    const eventType = this.validEventType(body.eventType);
    const scopeType = this.validScopeType(body.scopeType);
    if (!body.name?.trim()) throw new BadRequestException('Workflow name is required');
    if (scopeType !== 'COMPANY' && !body.scopeId) {
      throw new BadRequestException(`scopeId is required for scope ${scopeType}`);
    }
    const steps = this.validateSteps(body.steps || []);

    const wf = await this.prisma.approvalWorkflow.create({
      data: {
        companyId,
        name: body.name.trim().slice(0, 80),
        eventType,
        scopeType,
        scopeId: scopeType === 'COMPANY' ? null : body.scopeId ?? null,
        isActive: true,
        fallbackToCompany: body.fallbackToCompany !== false,
        steps: {
          create: steps.map((s) => ({
            level: Number(s.level),
            label: String(s.label || `Level ${s.level}`).slice(0, 60),
            approverType: String(s.approverType).toUpperCase(),
            approverValue: s.approverValue || null,
            isFinal: !!s.isFinal,
          })),
        },
      },
      include: { steps: { orderBy: { level: 'asc' } } },
    });
    return wf;
  }

  async update(
    companyId: string,
    id: string,
    body: {
      name?: string;
      scopeType?: string;
      scopeId?: string | null;
      isActive?: boolean;
      fallbackToCompany?: boolean;
      steps?: Array<{ level: number; label: string; approverType: string; approverValue?: string | null; isFinal?: boolean }>;
    },
  ) {
    const existing = await this.get(companyId, id);
    const data: any = {};
    if (body.name !== undefined) data.name = String(body.name).trim().slice(0, 80) || existing.name;
    if (body.scopeType !== undefined) {
      const scopeType = this.validScopeType(body.scopeType);
      data.scopeType = scopeType;
      data.scopeId = scopeType === 'COMPANY' ? null : body.scopeId ?? existing.scopeId;
      if (scopeType !== 'COMPANY' && !data.scopeId) throw new BadRequestException(`scopeId is required for scope ${scopeType}`);
    } else if (body.scopeId !== undefined) {
      data.scopeId = body.scopeId;
    }
    if (body.isActive !== undefined) data.isActive = !!body.isActive;
    if (body.fallbackToCompany !== undefined) data.fallbackToCompany = !!body.fallbackToCompany;

    return this.prisma.$transaction(async (tx) => {
      await tx.approvalWorkflow.update({ where: { id }, data });
      if (body.steps !== undefined) {
        const steps = this.validateSteps(body.steps);
        await tx.approvalWorkflowStep.deleteMany({ where: { workflowId: id } });
        await tx.approvalWorkflowStep.createMany({
          data: steps.map((s) => ({
            workflowId: id,
            level: Number(s.level),
            label: String(s.label || `Level ${s.level}`).slice(0, 60),
            approverType: String(s.approverType).toUpperCase(),
            approverValue: s.approverValue || null,
            isFinal: !!s.isFinal,
          })),
        });
      }
      return this.get(companyId, id);
    });
  }

  async remove(companyId: string, id: string) {
    await this.prisma.approvalWorkflow.deleteMany({ where: { id, companyId } });
    return { ok: true };
  }

  async getPickers(companyId: string) {
    const [branches, departments, roles, designations, users, powerRanks, workflows] = await Promise.all([
      this.prisma.branch.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.department.findMany({ where: { companyId }, select: { id: true, name: true, headId: true }, orderBy: { name: 'asc' } }),
      this.prisma.role.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.designation.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.employee.findMany({
        where: { companyId, employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] } },
        select: { id: true, firstName: true, lastName: true, employeeCode: true, role: true },
        orderBy: { firstName: 'asc' },
        take: 500,
      }),
      this.getPowerRanks(companyId),
      // v3.42.0 — chains linkable from a CHAIN step (any other workflow)
      this.prisma.approvalWorkflow.findMany({
        where: { companyId },
        select: { id: true, name: true, eventType: true, scopeType: true, isActive: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return { branches, departments, roles, designations, users, powerRanks, workflows };
  }

  // ── Chain resolution ─────────────────────────────────────────────────────

  /**
   * Pick the winning workflow for an employee + event: among ACTIVE
   * workflows of the event type, the most specific scope that matches wins
   * (DEPARTMENT > BRANCH > DESIGNATION > ROLE > COMPANY default).
   */
  async resolveWorkflow(
    companyId: string,
    eventType: WorkflowEventType,
    employee: { id: string; branchId?: string | null; departmentId?: string | null; roleId?: string | null; designationId?: string | null },
  ) {
    const workflows = await this.prisma.approvalWorkflow.findMany({
      where: { companyId, eventType, isActive: true },
      include: { steps: { orderBy: { level: 'asc' } } },
    });
    if (workflows.length === 0) return null;

    let best: { wf: any; priority: number } | null = null;
    for (const wf of workflows) {
      let matches = false;
      let priority = SCOPE_PRIORITY[wf.scopeType] ?? 0;
      switch (wf.scopeType) {
        case 'COMPANY':
          matches = true;
          break;
        case 'BRANCH':
          matches = !!employee.branchId && wf.scopeId === employee.branchId;
          break;
        case 'DEPARTMENT':
          matches = !!employee.departmentId && wf.scopeId === employee.departmentId;
          break;
        case 'ROLE':
          matches = !!employee.roleId && wf.scopeId === employee.roleId;
          break;
        case 'DESIGNATION':
          matches = !!employee.designationId && wf.scopeId === employee.designationId;
          break;
      }
      if (!matches) continue;
      if (!best || priority > best.priority) best = { wf, priority };
    }
    return best?.wf ?? null;
  }

  /**
   * Resolve a workflow into a concrete ordered chain for an applicant.
   *
   * v3.42.0 — chain linking + fallback:
   *  • a CHAIN step hands off to another workflow, resolved recursively
   *    against the same applicant (cycle-guarded, max depth 5)
   *  • if the winning scoped chain resolves to NO live approver and
   *    fallbackToCompany is on, the active COMPANY chain for the same event
   *    takes over ("connect a branch chain to the main company chain")
   *  • if everything is dead, a final COMPANY_OWNER step is appended so the
   *    request always reaches the owner ("connect to main owner")
   */
  async resolveChain(
    companyId: string,
    eventType: WorkflowEventType,
    employee: {
      id: string;
      branchId?: string | null;
      departmentId?: string | null;
      department?: { headId?: string | null } | null;
      branch?: { headEmployeeId?: string | null; hrHeadEmployeeId?: string | null } | null;
      roleId?: string | null;
      designationId?: string | null;
    },
  ): Promise<ResolvedChain | null> {
    const wf = await this.resolveWorkflow(companyId, eventType, employee);
    if (!wf) return null;

    const visited = new Set<string>([wf.id]);
    let steps = await this.resolveStepsFor(companyId, wf, employee, visited, 0);
    let fallbackApplied: string | null = null;

    // 1. Scoped chain dead → try the active COMPANY chain ("main company chain")
    if (!steps.some((s) => s.approverIds.length > 0) && wf.fallbackToCompany !== false && wf.scopeType !== 'COMPANY') {
      const companyWf = (await this.prisma.approvalWorkflow.findFirst({
        where: { companyId, eventType, isActive: true, scopeType: 'COMPANY' },
        include: { steps: { orderBy: { level: 'asc' } } },
      })) as any;
      if (companyWf && !visited.has(companyWf.id)) {
        visited.add(companyWf.id);
        const companySteps = await this.resolveStepsFor(companyId, companyWf, employee, visited, 0);
        if (companySteps.some((s) => s.approverIds.length > 0)) {
          steps = companySteps;
          fallbackApplied = companyWf.name;
        }
      }
    }

    // 2. Still dead → escalate straight to the OWNER(s) ("main owner")
    if (!steps.some((s) => s.approverIds.length > 0)) {
      const owners = await this.resolveCompanyOwners(companyId);
      if (owners.approverIds.length > 0) {
        steps = [
          ...steps,
          {
            level: (steps[steps.length - 1]?.level ?? 0) + 1,
            label: 'Owner (escalation)',
            approverType: 'COMPANY_OWNER',
            approverValue: null,
            isFinal: true,
            ...owners,
          },
        ];
        fallbackApplied = fallbackApplied ?? 'Owner escalation';
      }
    }

    return {
      workflowId: wf.id,
      workflowName: wf.name,
      scopeType: wf.scopeType,
      steps,
      fallbackApplied,
    };
  }

  /** All active OWNER-role employees — the last-resort approvers. */
  private async resolveCompanyOwners(companyId: string): Promise<{ approverIds: string[]; approverNames: string[] }> {
    const owners = await this.prisma.employee.findMany({
      where: { companyId, role: 'OWNER', employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] as any[] } },
      select: { id: true, firstName: true, lastName: true, employeeCode: true },
      take: 20,
    });
    // Some companies keep the owner under SUPER_ADMIN instead
    if (owners.length === 0) {
      const admins = await this.prisma.employee.findMany({
        where: { companyId, role: 'SUPER_ADMIN', employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] as any[] } },
        select: { id: true, firstName: true, lastName: true, employeeCode: true },
        take: 20,
      });
      return { approverIds: admins.map((e) => e.id), approverNames: admins.map((e) => this.nameOf(e)) };
    }
    return { approverIds: owners.map((e) => e.id), approverNames: owners.map((e) => this.nameOf(e)) };
  }

  /** Resolve every step of ONE workflow for the applicant (CHAIN steps recurse). */
  private async resolveStepsFor(
    companyId: string,
    wf: { id: string; steps: Array<{ id: string; level: number; label: string; approverType: string; approverValue: string | null; isFinal: boolean }> },
    employee: {
      id: string;
      branchId?: string | null;
      departmentId?: string | null;
      department?: { headId?: string | null } | null;
      branch?: { headEmployeeId?: string | null; hrHeadEmployeeId?: string | null } | null;
      roleId?: string | null;
      designationId?: string | null;
    },
    visited: Set<string>,
    depth: number,
  ): Promise<ResolvedStep[]> {
    const activeWhere = { companyId, employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] as any[] } };
    const steps: ResolvedStep[] = [];
    if (depth > 5) return steps; // chain-cycle / depth guard

    for (const s of wf.steps) {
      let approverIds: string[] = [];
      let approverNames: string[] = [];

      switch (s.approverType) {
        case 'REPORTING_MANAGER': {
          if (s.approverValue) {
            // Explicit reporting-manager chain: use the stored employee id
            const mgr = await this.prisma.employee.findFirst({ where: { id: s.approverValue, ...activeWhere } });
            if (mgr) { approverIds = [mgr.id]; approverNames = [this.nameOf(mgr)]; }
          } else {
            const mgr = employee.id
              ? await this.prisma.employee.findFirst({ where: { id: employee.id }, select: { reportingManagerId: true } })
              : null;
            if (mgr?.reportingManagerId) {
              const mgrFull = await this.prisma.employee.findFirst({ where: { id: mgr.reportingManagerId, ...activeWhere } });
              if (mgrFull) { approverIds = [mgrFull.id]; approverNames = [this.nameOf(mgrFull)]; }
            }
          }
          break;
        }
        case 'DEPARTMENT_HEAD': {
          if (s.approverValue) {
            const head = await this.prisma.employee.findFirst({ where: { id: s.approverValue, ...activeWhere } });
            if (head) { approverIds = [head.id]; approverNames = [this.nameOf(head)]; }
          } else if (employee.departmentId) {
            const dept = await this.prisma.department.findUnique({ where: { id: employee.departmentId } });
            if (dept?.headId) {
              const head = await this.prisma.employee.findFirst({ where: { id: dept.headId, ...activeWhere } });
              if (head) { approverIds = [head.id]; approverNames = [this.nameOf(head)]; }
            }
          }
          break;
        }
        case 'BRANCH_HEAD': {
          if (s.approverValue) {
            // Cross-branch: the value may point at ANY branch's head employee
            const head = await this.prisma.employee.findFirst({ where: { id: s.approverValue, ...activeWhere } });
            if (head) { approverIds = [head.id]; approverNames = [this.nameOf(head)]; }
          } else if (employee.branchId) {
            const branch = await this.prisma.branch.findUnique({ where: { id: employee.branchId } });
            if (branch?.headEmployeeId) {
              const head = await this.prisma.employee.findFirst({ where: { id: branch.headEmployeeId, ...activeWhere } });
              if (head) { approverIds = [head.id]; approverNames = [this.nameOf(head)]; }
            }
          }
          break;
        }
        case 'BRANCH_HR_HEAD': {
          // v3.42.0 — per-branch HR head (Branch.hrHeadEmployeeId, v3.41.0)
          if (s.approverValue) {
            const hr = await this.prisma.employee.findFirst({ where: { id: s.approverValue, ...activeWhere } });
            if (hr) { approverIds = [hr.id]; approverNames = [this.nameOf(hr)]; }
          } else if (employee.branchId) {
            const branch = await this.prisma.branch.findUnique({ where: { id: employee.branchId } });
            if (branch?.hrHeadEmployeeId) {
              const hr = await this.prisma.employee.findFirst({ where: { id: branch.hrHeadEmployeeId, ...activeWhere } });
              if (hr) { approverIds = [hr.id]; approverNames = [this.nameOf(hr)]; }
            }
          }
          break;
        }
        case 'SPECIFIC_EMPLOYEE': {
          const emp = s.approverValue
            ? await this.prisma.employee.findFirst({ where: { id: s.approverValue, ...activeWhere } })
            : null;
          if (emp) { approverIds = [emp.id]; approverNames = [this.nameOf(emp)]; }
          break;
        }
        case 'ROLE': {
          if (s.approverValue) {
            const emps = await this.prisma.employee.findMany({
              where: { ...activeWhere, roleId: s.approverValue },
              select: { id: true, firstName: true, lastName: true, employeeCode: true },
              take: 50,
            });
            approverIds = emps.map((e) => e.id);
            approverNames = emps.map((e) => this.nameOf(e));
          }
          break;
        }
        case 'DESIGNATION': {
          if (s.approverValue) {
            const emps = await this.prisma.employee.findMany({
              where: { ...activeWhere, designationId: s.approverValue },
              select: { id: true, firstName: true, lastName: true, employeeCode: true },
              take: 50,
            });
            approverIds = emps.map((e) => e.id);
            approverNames = emps.map((e) => this.nameOf(e));
          }
          break;
        }
        case 'POWER_RANK': {
          const rank = Number(s.approverValue);
          if (Number.isFinite(rank)) {
            const ranks = await this.prisma.powerRank.findMany({ where: { companyId } });
            const band = ranks.find((r) => r.rank === rank);
            const roleKeys = band?.roleKeys ?? [];
            const emps = roleKeys.length
              ? await this.prisma.employee.findMany({
                  where: { ...activeWhere, role: { in: roleKeys as any } },
                  select: { id: true, firstName: true, lastName: true, employeeCode: true },
                  take: 50,
                })
              : [];
            approverIds = emps.map((e) => e.id);
            approverNames = emps.map((e) => this.nameOf(e));
          }
          break;
        }
        case 'COMPANY_OWNER': {
          const owners = await this.resolveCompanyOwners(companyId);
          approverIds = owners.approverIds;
          approverNames = owners.approverNames;
          break;
        }
        case 'CHAIN': {
          // v3.42.0 — hand off to another workflow, resolved for the SAME
          // applicant. Cycle-guarded via `visited`; depth-limited to 5 hops.
          if (s.approverValue && !visited.has(s.approverValue) && depth < 5) {
            const linked = await this.prisma.approvalWorkflow.findFirst({
              where: { id: s.approverValue, companyId, isActive: true },
              include: { steps: { orderBy: { level: 'asc' } } },
            }) as any;
            if (linked) {
              visited.add(linked.id);
              const linkedSteps = await this.resolveStepsFor(companyId, linked, employee, visited, depth + 1);
              steps.push(...linkedSteps);
            }
          }
          continue; // the CHAIN marker itself is not an approver row
        }
      }

      steps.push({
        level: s.level,
        label: s.label,
        approverType: s.approverType,
        approverValue: s.approverValue,
        isFinal: s.isFinal,
        approverIds,
        approverNames,
      });
    }

    return steps;
  }

  private nameOf(e: { firstName?: string | null; lastName?: string | null; employeeCode?: string | null }): string {
    return `${e.firstName || ''} ${e.lastName || ''}`.trim() || e.employeeCode || 'Approver';
  }

  /** Preview endpoint support: resolve for an arbitrary employee, with
   * optional branch/department overrides so admins can test "what chain
   * applies if a request comes from THIS branch / THIS department". */
  async previewChain(
    companyId: string,
    eventType: string,
    employeeId?: string,
    overrides?: { branchId?: string | null; departmentId?: string | null },
  ) {
    const type = this.validEventType(eventType);
    const emp = employeeId
      ? await this.prisma.employee.findFirst({ where: { id: employeeId, companyId }, include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true, hrHeadEmployeeId: true } } } })
      : await this.prisma.employee.findFirst({ where: { companyId, role: { in: ['OWNER', 'SUPER_ADMIN'] } }, include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true, hrHeadEmployeeId: true } } } });
    if (!emp) throw new BadRequestException('No employee found to preview');
    const anyEmp: any = emp as any;
    if (overrides?.branchId !== undefined) anyEmp.branchId = overrides.branchId;
    if (overrides?.departmentId !== undefined) anyEmp.departmentId = overrides.departmentId;
    const chain = await this.resolveChain(companyId, type, anyEmp);
    return {
      employee: { id: anyEmp.id, name: this.nameOf(anyEmp) },
      // what the preview simulated, so the UI can label it
      simulated: {
        branchId: anyEmp.branchId ?? null,
        departmentId: anyEmp.departmentId ?? null,
      },
      workflow: chain,
    };
  }
}
