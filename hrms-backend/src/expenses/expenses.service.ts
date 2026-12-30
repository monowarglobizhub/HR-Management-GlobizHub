import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ApprovalWorkflowsService, ResolvedChain } from '../approval-workflows/approval-workflows.service';
import { assertNotSelfApproval, requireRejectionReason } from '../common/approval-guard';
import { S3Service } from '../s3/s3.service';
import { NotificationService } from '../notification/notification.service';
import { AuditService } from '../audit/audit.service';
import { CreateExpenseDto } from './dto/expense.dto';

/**
 * Expense claims with a 4-level approval chain:
 *
 *   Level 1 "HR"             -> HR_HEAD (+ custom Role/Designation named "HR")
 *   Level 2 "Accounts"       -> custom Role/Designation named "ACCOUNTS"
 *   Level 3 "Branch Manager" -> head of the claimant's department branch,
 *                               else company MANAGER users
 *   Level 4 "Management"     -> OWNER / SUPER_ADMIN (never auto-skipped)
 *
 * Status machine:
 *   PENDING -> HR_APPROVED -> ACCOUNTS_APPROVED -> BRANCH_APPROVED
 *           -> APPROVED -> REIMBURSED | REJECTED
 *
 * Empty approver groups are auto-skipped (recorded in `approvals` with
 * action "SKIPPED"), OWNER/SUPER_ADMIN are eligible at any level.
 */

const EXPENSE_LEVELS = [
  { level: 1, levelName: 'HR' },
  { level: 2, levelName: 'Accounts' },
  { level: 3, levelName: 'Branch Manager' },
  { level: 4, levelName: 'Management' },
] as const;

const STATUS_AFTER_LEVEL: Record<number, string> = {
  1: 'HR_APPROVED',
  2: 'ACCOUNTS_APPROVED',
  3: 'BRANCH_APPROVED',
  4: 'APPROVED',
};

const TERMINAL_STATUSES = ['APPROVED', 'REIMBURSED', 'REJECTED'];

// Prisma Json columns accept a plain JSON value — these helpers keep the
// typed ApprovalEntry[] ergonomics while satisfying the JsonValue contract.
const toPrismaJson = (value: unknown) => value as any;
const fromPrismaJson = <T>(value: unknown) => value as T;

const COMPANY_VIEW_ROLES = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD', 'MANAGER'];

/** v3.30.0 — parsed workflow chain snapshot (null = legacy fixed levels). */
interface WfStepSnapshot {
  level: number;
  label: string;
  approverType: string;
  approverValue: string | null;
  isFinal: boolean;
  approverIds: string[];
  approverNames: string[];
}

const parseWfSteps = (raw: unknown): WfStepSnapshot[] | null => {
  const steps = (raw as any)?.steps;
  if (!Array.isArray(steps) || steps.length === 0) return null;
  return steps as WfStepSnapshot[];
};

const wfStepAt = (steps: WfStepSnapshot[], level: number) =>
  steps.find((st) => st.level === level) || null;

const wfNextLevel = (steps: WfStepSnapshot[], fromLevel: number): number | null => {
  for (const st of steps) {
    if (st.level > fromLevel && st.approverIds.length > 0) return st.level;
  }
  return null;
};

/** Rows of the approvals Json column */
interface ApprovalEntry {
  level: number;
  levelName: string;
  approverId?: string;
  approverName?: string;
  action: 'APPROVED' | 'REJECTED' | 'REIMBURSED' | 'SKIPPED';
  comment?: string;
  reason?: string;
  at?: string;
}

@Injectable()
export class ExpensesService {
  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
    private notifications: NotificationService,
    private audit: AuditService,
    private workflows: ApprovalWorkflowsService,
  ) {}

  // ==========================================
  // HELPERS
  // ==========================================

  private levelDef(level: number) {
    return EXPENSE_LEVELS[Math.min(Math.max(level, 1), 4) - 1];
  }

  private normalizeName(name?: string | null): string {
    return String(name ?? '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '_');
  }

  private parseExpenseDate(value: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('expenseDate must be a valid ISO date');
    }
    return date;
  }

  private employeeName(
    emp?: {
      firstName: string;
      lastName: string;
    } | null,
  ): string {
    return emp ? `${emp.firstName} ${emp.lastName}`.trim() : '';
  }

  /**
   * Employees holding a custom Role or Designation whose normalized name is
   * one of `wanted` (e.g. "HR", "ACCOUNTS"). Roles/designations are small
   * per-company tables, so resolve ids there first, then match employees.
   */
  private async findEmployeesByNormalizedName(
    companyId: string,
    wanted: Set<string>,
  ): Promise<string[]> {
    const [roles, designations] = await Promise.all([
      this.prisma.role.findMany({
        where: { companyId },
        select: { id: true, name: true },
      }),
      this.prisma.designation.findMany({
        where: { companyId },
        select: { id: true, name: true },
      }),
    ]);
    const roleIds = roles
      .filter((r) => wanted.has(this.normalizeName(r.name)))
      .map((r) => r.id);
    const designationIds = designations
      .filter((d) => wanted.has(this.normalizeName(d.name)))
      .map((d) => d.id);
    if (roleIds.length === 0 && designationIds.length === 0) return [];

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: 'ACTIVE',
        OR: [
          ...(roleIds.length ? [{ roleId: { in: roleIds } }] : []),
          ...(designationIds.length
            ? [{ designationId: { in: designationIds } }]
            : []),
        ],
      },
      select: { id: true },
    });
    return employees.map((e) => e.id);
  }

  /** Level 1 — HR approver ids (HR_HEAD role + custom "HR" roles) */
  private async getHrApproverIds(companyId: string): Promise<string[]> {
    const [byRole, byName] = await Promise.all([
      this.prisma.employee.findMany({
        where: { companyId, role: 'HR_HEAD', employmentStatus: 'ACTIVE' },
        select: { id: true },
      }),
      this.findEmployeesByNormalizedName(companyId, new Set(['HR', 'HR_HEAD'])),
    ]);
    return [...new Set([...byRole.map((e) => e.id), ...byName])];
  }

  /**
   * Level 2 — Accounts approver ids. There is no ACCOUNTS value in the
   * EmployeeRole enum, so accounts staff is identified by a custom Role or
   * Designation named "ACCOUNTS" (companies without one auto-skip this level).
   */
  private async getAccountsApproverIds(companyId: string): Promise<string[]> {
    return this.findEmployeesByNormalizedName(companyId, new Set(['ACCOUNTS']));
  }

  /**
   * Level 3 — Branch Manager approver ids: the head of the claimant's
   * department branch; when the branch has no head, all company MANAGER users.
   */
  private async getLevel3ApproverIds(
    companyId: string,
    branchId: string | null,
  ): Promise<string[]> {
    if (branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: {
          headEmployee: { select: { id: true, employmentStatus: true } },
        },
      });
      if (
        branch?.headEmployee &&
        branch.headEmployee.employmentStatus === 'ACTIVE'
      ) {
        return [branch.headEmployee.id];
      }
    }
    const managers = await this.prisma.employee.findMany({
      where: { companyId, role: 'MANAGER', employmentStatus: 'ACTIVE' },
      select: { id: true },
    });
    return managers.map((m) => m.id);
  }

  /** Level 4 — Management approver ids (OWNER / SUPER_ADMIN) */
  private async getManagementApproverIds(companyId: string): Promise<string[]> {
    const mgmt = await this.prisma.employee.findMany({
      where: {
        companyId,
        role: { in: ['OWNER', 'SUPER_ADMIN'] },
        employmentStatus: 'ACTIVE',
      },
      select: { id: true },
    });
    return mgmt.map((m) => m.id);
  }

  /** True when the approver group of `level` is empty (level 4 never skips). */
  private async isLevelGroupEmpty(
    companyId: string,
    branchId: string | null,
    level: number,
  ): Promise<boolean> {
    switch (level) {
      case 1:
        return (await this.getHrApproverIds(companyId)).length === 0;
      case 2:
        return (await this.getAccountsApproverIds(companyId)).length === 0;
      case 3:
        return (
          (await this.getLevel3ApproverIds(companyId, branchId)).length === 0
        );
      default:
        return false; // Management is never auto-skipped
    }
  }

  /**
   * Auto-skip empty levels starting at `fromLevel`. Returns the updated
   * approvals array (with SKIPPED entries appended) and the level the claim
   * should wait at next.
   */
  private async appendAutoSkips(
    companyId: string,
    branchId: string | null,
    fromLevel: number,
    approvals: ApprovalEntry[],
  ): Promise<{ approvals: ApprovalEntry[]; currentLevel: number }> {
    const result = [...approvals];
    let level = fromLevel;
    while (level < 4) {
      const empty = await this.isLevelGroupEmpty(companyId, branchId, level);
      if (!empty) break;
      const def = this.levelDef(level);
      result.push({
        level: def.level,
        levelName: def.levelName,
        action: 'SKIPPED',
        reason: 'no approvers',
      });
      level += 1;
    }
    return { approvals: result, currentLevel: level };
  }

  /** Throws ForbiddenException when `actor` may not act at the claim's level. */
  private async assertEligibleAtLevel(
    claim: { companyId: string; branchId: string | null; currentLevel: number; workflowSteps?: unknown },
    actor: { id: string; role: string },
  ) {
    // Management can act at any level
    if (actor.role === 'OWNER' || actor.role === 'SUPER_ADMIN') return;

    // v3.30.0 — configurable chain: eligibility = actor is an approver of
    // the CURRENT step.
    const wfSteps = parseWfSteps(claim.workflowSteps);
    if (wfSteps) {
      const step = wfStepAt(wfSteps, claim.currentLevel);
      if (!step || !step.approverIds.includes(actor.id)) {
        throw new ForbiddenException(
          `You are not an eligible approver at the current level (${step?.label || 'Level ' + claim.currentLevel})`,
        );
      }
      return;
    }

    const companyId = claim.companyId;
    switch (claim.currentLevel) {
      case 1: {
        const hrIds = await this.getHrApproverIds(companyId);
        if (!hrIds.includes(actor.id)) {
          throw new ForbiddenException(
            'You are not an eligible approver at the current level (HR)',
          );
        }
        return;
      }
      case 2: {
        const accountsIds = await this.getAccountsApproverIds(companyId);
        if (!accountsIds.includes(actor.id)) {
          throw new ForbiddenException(
            'You are not an eligible approver at the current level (Accounts)',
          );
        }
        return;
      }
      case 3: {
        if (claim.branchId) {
          const branch = await this.prisma.branch.findUnique({
            where: { id: claim.branchId },
            select: {
              headEmployee: { select: { id: true, employmentStatus: true } },
            },
          });
          if (
            branch?.headEmployee &&
            branch.headEmployee.employmentStatus === 'ACTIVE'
          ) {
            if (branch.headEmployee.id !== actor.id) {
              throw new ForbiddenException(
                'Only the Branch Head can approve this claim at the current level',
              );
            }
            return;
          }
        }
        // No branch / headless branch: MANAGER users are the fallback approvers
        if (actor.role !== 'MANAGER') {
          throw new ForbiddenException(
            'You are not an eligible approver at the current level (Branch Manager)',
          );
        }
        return;
      }
      default: {
        throw new ForbiddenException(
          'You are not an eligible approver at the current level (Management)',
        );
      }
    }
  }

  /** Best-effort in-app notification to a list of employees.
   * Deep-links to the Expense Management page (v3.9.7). */
  private async notifyEmployees(
    companyId: string,
    userIds: string[],
    title: string,
    message: string,
    link: string | null = '/workspace/expenses',
  ) {
    for (const userId of [...new Set(userIds)]) {
      await this.notifications
        .sendInternalNotification(companyId, userId, title, message, 'EXPENSE', link)
        .catch(() => undefined);
    }
  }

  private async nextLevelApproverIds(
    companyId: string,
    branchId: string | null,
    level: number,
  ): Promise<string[]> {
    switch (level) {
      case 1:
        return this.getHrApproverIds(companyId);
      case 2:
        return this.getAccountsApproverIds(companyId);
      case 3:
        return this.getLevel3ApproverIds(companyId, branchId);
      default:
        return this.getManagementApproverIds(companyId);
    }
  }

  private parseMonthYear(filters: { month?: string; year?: string }): {
    month?: number;
    year?: number;
  } {
    let month: number | undefined;
    let year: number | undefined;
    if (filters.month !== undefined && filters.month !== '') {
      month = Number(filters.month);
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw new BadRequestException(
          'month must be an integer between 1 and 12',
        );
      }
    }
    if (filters.year !== undefined && filters.year !== '') {
      year = Number(filters.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new BadRequestException('year must be a valid year');
      }
    }
    return { month, year };
  }

  /** Date-window filter on expenseDate (server-local months, like the leave module). */
  private buildDateFilter(month?: number, year?: number) {
    if (month !== undefined && year !== undefined) {
      return {
        gte: new Date(year, month - 1, 1, 0, 0, 0, 0),
        lte: new Date(year, month, 0, 23, 59, 59, 999),
      };
    }
    if (year !== undefined) {
      return {
        gte: new Date(year, 0, 1, 0, 0, 0, 0),
        lte: new Date(year, 11, 31, 23, 59, 59, 999),
      };
    }
    return undefined;
  }

  /** Guard shared by the company-wide list and the reports. */
  private async assertCompanyViewer(
    companyId: string,
    user: { sub: string; role: string },
  ) {
    if (COMPANY_VIEW_ROLES.includes(user.role)) return;
    const hrIds = await this.getHrApproverIds(companyId);
    if (hrIds.includes(user.sub)) return;
    throw new ForbiddenException(
      'You are not allowed to view company-wide expense records',
    );
  }

  private claimInclude() {
    return {
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeCode: true,
          department: {
            select: { name: true, branch: { select: { name: true } } },
          },
        },
      },
    };
  }

  // ==========================================
  // BILL UPLOAD
  // ==========================================

  /** Uploads a bill to the shared storage ("expenses" folder) and returns its URL. */
  async uploadBill(file: Express.Multer.File): Promise<{ url: string }> {
    if (!file) throw new BadRequestException('No file provided');
    const url = await this.s3.uploadFile(file, 'expenses');
    return { url };
  }

  // ==========================================
  // CREATE + LISTS
  // ==========================================

  async createClaim(
    companyId: string,
    employeeId: string,
    dto: CreateExpenseDto,
  ) {
    // v3.38.0 FIX — the select was missing departmentId/roleId/designationId
    // (and the employee's own branchId), so every claimant resolved with
    // NULLs and DEPARTMENT/ROLE/DESIGNATION/BRANCH-scoped approval chains
    // NEVER matched — claims silently fell back to the legacy 4-level flow.
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        branchId: true,
        roleId: true,
        designationId: true,
        department: { select: { id: true, branchId: true } },
      },
    });
    if (!employee) throw new BadRequestException('Employee profile not found');

    const branchId = employee.branchId ?? employee.department?.branchId ?? null;
    const claimantName = this.employeeName(employee);
    const title = dto.title.trim();

    // v3.30.0 — configurable approval chain (branch/dept/role/designation
    // scoped) wins over the legacy fixed 4-level flow when one matches.
    const wfChain = await this.workflows.resolveChain(companyId, 'EXPENSE', {
      id: employee.id,
      branchId,
      departmentId: employee.department?.id ?? null,
      roleId: employee.roleId ?? null,
      designationId: employee.designationId ?? null,
    });
    let wfStepsJson: any = null;
    let startLevel = 1;
    if (wfChain && wfChain.steps.length > 0) {
      const firstLive = wfChain.steps.find((st) => st.approverIds.length > 0);
      if (firstLive) {
        wfStepsJson = toPrismaJson(wfChain);
        startLevel = firstLive.level;
      }
    }

    const created = await this.prisma.expenseClaim.create({
      data: {
        companyId,
        employeeId,
        branchId,
        title,
        category: dto.category,
        amount: dto.amount,
        expenseDate: this.parseExpenseDate(dto.expenseDate),
        description: dto.description ?? null,
        billUrl: dto.billUrl ?? null,
        status: 'PENDING',
        currentLevel: startLevel,
        approvals: [],
        workflowId: wfChain?.workflowId ?? null,
        workflowSteps: wfStepsJson,
      },
    });

    // Auto-skip levels whose approver group is empty (starting at level 1)
    const { approvals, currentLevel } = wfStepsJson
      ? { approvals: [] as ApprovalEntry[], currentLevel: startLevel }
      : await this.appendAutoSkips(
          companyId,
          branchId,
          1,
          [],
        );
    const claim = await this.prisma.expenseClaim.update({
      where: { id: created.id },
      data: { approvals: toPrismaJson(approvals), currentLevel },
      include: this.claimInclude(),
    });

    // Notify the next-level approvers + acknowledge the claimant
    const approverIds = await this.nextLevelApproverIds(
      companyId,
      branchId,
      currentLevel,
    );
    const amountLabel = `${claim.currency} ${claim.amount}`;
    await this.notifyEmployees(
      companyId,
      approverIds.filter((id) => id !== employeeId),
      'Expense claim approval needed',
      `${claimantName} submitted "${title}" (${amountLabel}) — awaiting ${this.levelDef(currentLevel).levelName} approval.`,
    );
    await this.notifyEmployees(
      companyId,
      [employeeId],
      'Expense claim submitted',
      `Your expense claim "${title}" (${amountLabel}) was submitted and is awaiting ${this.levelDef(currentLevel).levelName} approval.`,
    );

    await this.audit.logAction(
      companyId,
      employeeId,
      'CREATE',
      'ExpenseClaim',
      claim.id,
      null,
      { title, category: claim.category, amount: claim.amount },
    );

    return claim;
  }

  async listMine(employeeId: string) {
    return this.prisma.expenseClaim.findMany({
      where: { employeeId },
      include: this.claimInclude(),
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Claims awaiting the current user's level, non-terminal only. */
  async listPending(companyId: string, user: { sub: string; role: string }) {
    const levelSet = new Set<number>();

    if (user.role === 'OWNER' || user.role === 'SUPER_ADMIN') levelSet.add(4);
    if (user.role === 'HR_HEAD') levelSet.add(1);
    if (user.role === 'MANAGER') levelSet.add(3);
    // Custom "HR" / "ACCOUNTS" roles can sit outside the EmployeeRole enum
    const [hrIds, accountsIds] = await Promise.all([
      this.getHrApproverIds(companyId),
      this.getAccountsApproverIds(companyId),
    ]);
    if (hrIds.includes(user.sub)) levelSet.add(1);
    if (accountsIds.includes(user.sub)) levelSet.add(2);

    const levelConditions: any[] = [];
    const plainLevels = [...levelSet].filter((l) => l !== 3);
    if (plainLevels.length > 0) {
      levelConditions.push({ currentLevel: { in: plainLevels } });
    }
    if (levelSet.has(3)) {
      // Branch-scoped: claims of branches where the user is head, plus (for
      // MANAGER users) branchless claims and claims of headless branches.
      const headBranches = await this.prisma.branch.findMany({
        where: { companyId, headEmployeeId: user.sub },
        select: { id: true },
      });
      if (headBranches.length > 0) {
        levelConditions.push({
          currentLevel: 3,
          branchId: { in: headBranches.map((b) => b.id) },
        });
      }
      if (user.role === 'MANAGER') {
        levelConditions.push({ currentLevel: 3, branchId: null });
        const headless = await this.prisma.branch.findMany({
          where: { companyId, headEmployeeId: null },
          select: { id: true },
        });
        if (headless.length > 0) {
          levelConditions.push({
            currentLevel: 3,
            branchId: { in: headless.map((b) => b.id) },
          });
        }
      }
    }

    const legacyConditions = levelConditions.map((c) => ({
      ...c,
      workflowSteps: null,
    }));

    const legacy = levelConditions.length
      ? await this.prisma.expenseClaim.findMany({
          where: {
            companyId,
            status: { notIn: TERMINAL_STATUSES },
            OR: legacyConditions,
          },
          include: this.claimInclude(),
          orderBy: { createdAt: 'desc' },
        })
      : [];

    // v3.30.0 — configurable-chain claims: eligible if the actor is an
    // approver of the claim's CURRENT step (management sees all).
    const wfClaims =
      user.role === 'OWNER' || user.role === 'SUPER_ADMIN'
        ? []
        : await this.prisma.expenseClaim.findMany({
            where: {
              companyId,
              status: { notIn: TERMINAL_STATUSES },
              workflowSteps: { not: Prisma.DbNull },
            },
            include: this.claimInclude(),
            orderBy: { createdAt: 'desc' },
            take: 500,
          });
    const wfMine = wfClaims.filter((c) => {
      const steps = parseWfSteps((c as any).workflowSteps);
      if (!steps) return false;
      const step = wfStepAt(steps, c.currentLevel);
      return !!step && step.approverIds.includes(user.sub);
    });

    return [...legacy, ...wfMine];
  }

  async listCompany(
    companyId: string,
    user: { sub: string; role: string },
    query: {
      month?: string;
      year?: string;
      status?: string;
      branchId?: string;
      employeeId?: string;
    },
  ) {
    await this.assertCompanyViewer(companyId, user);
    const { month, year } = this.parseMonthYear(query);

    const where: any = { companyId };
    if (query.status) where.status = query.status;
    if (query.employeeId) where.employeeId = query.employeeId;
    if (query.branchId) {
      where.employee = { department: { branchId: query.branchId } };
    }
    const dateFilter = this.buildDateFilter(month, year);
    if (dateFilter) where.expenseDate = dateFilter;

    return this.prisma.expenseClaim.findMany({
      where,
      include: this.claimInclude(),
      orderBy: { createdAt: 'desc' },
    });
  }

  // ==========================================
  // ACTIONS: APPROVE / REJECT / REIMBURSE
  // ==========================================

  private async getClaim(companyId: string, claimId: string) {
    const claim = await this.prisma.expenseClaim.findFirst({
      where: { id: claimId, companyId },
    });
    if (!claim) throw new NotFoundException('Expense claim not found');
    return claim;
  }

  private async actorName(actorId: string, fallback: string): Promise<string> {
    const emp = await this.prisma.employee.findUnique({
      where: { id: actorId },
      select: { firstName: true, lastName: true },
    });
    return this.employeeName(emp) || fallback;
  }

  async approve(
    companyId: string,
    claimId: string,
    actor: { id: string; role: string; name: string },
    comment?: string,
  ) {
    const claim = await this.getClaim(companyId, claimId);
    if (TERMINAL_STATUSES.includes(claim.status)) {
      throw new BadRequestException(
        `Claim is already ${claim.status.toLowerCase()} and can no longer be approved`,
      );
    }
    await this.assertEligibleAtLevel(claim, actor);

    // CLAUSE: no self-approval — the claimant (even at manager level) cannot
    // release their own claim; it goes to the next approval level / admins.
    assertNotSelfApproval(actor.id, claim.employeeId, 'expense claim');

    // ── v3.30.0 — configurable-chain mode ─────────────────────────────────
    const wfSteps = parseWfSteps((claim as any).workflowSteps);
    if (wfSteps) {
      const step = wfStepAt(wfSteps, claim.currentLevel);
      const stepLabel = step?.label || `Level ${claim.currentLevel}`;
      const approverName = await this.actorName(actor.id, actor.name);
      const approvals: ApprovalEntry[] = [
        ...(Array.isArray(claim.approvals)
          ? (fromPrismaJson<ApprovalEntry[]>(claim.approvals))
          : []),
        {
          level: claim.currentLevel,
          levelName: stepLabel,
          approverId: actor.id,
          approverName,
          action: 'APPROVED',
          ...(comment ? { comment } : {}),
          at: new Date().toISOString(),
        },
      ];

      const nextLevel = wfNextLevel(wfSteps, claim.currentLevel);
      const isLast = nextLevel === null;
      const updated = await this.prisma.expenseClaim.update({
        where: { id: claim.id },
        data: {
          status: isLast ? 'APPROVED' : 'PENDING',
          currentLevel: isLast ? claim.currentLevel : nextLevel!,
          approvals: toPrismaJson(approvals),
          ...(comment ? { comment } : {}),
        },
        include: this.claimInclude(),
      });

      if (!isLast) {
        const nextStep = wfStepAt(wfSteps, nextLevel!);
        await this.notifyEmployees(
          companyId,
          (nextStep?.approverIds || []).filter((id) => id !== actor.id),
          'Expense claim approval needed',
          `${claim.title} (${updated.currency} ${updated.amount}) cleared ${stepLabel} — awaiting ${nextStep?.label || 'next level'} approval.`,
        );
      } else {
        await this.notifyEmployees(
          companyId,
          [claim.employeeId],
          'Expense claim approved',
          `Your claim "${claim.title}" (${updated.currency} ${updated.amount}) cleared all approval levels.`,
        );
      }

      await this.audit.logAction(
        companyId,
        actor.id,
        'APPROVE',
        'ExpenseClaim',
        claim.id,
        { status: claim.status, currentLevel: claim.currentLevel },
        { status: isLast ? 'APPROVED' : 'PENDING', level: stepLabel },
      );
      return updated;
    }

    const level = this.levelDef(claim.currentLevel);
    const approverName = await this.actorName(actor.id, actor.name);
    const approvals: ApprovalEntry[] = [
      ...(Array.isArray(claim.approvals)
        ? (fromPrismaJson<ApprovalEntry[]>(claim.approvals))
        : []),
      {
        level: level.level,
        levelName: level.levelName,
        approverId: actor.id,
        approverName,
        action: 'APPROVED',
        ...(comment ? { comment } : {}),
        at: new Date().toISOString(),
      },
    ];

    const status = STATUS_AFTER_LEVEL[level.level] ?? 'APPROVED';
    const { approvals: finalApprovals, currentLevel } =
      level.level < 4
        ? await this.appendAutoSkips(
            companyId,
            claim.branchId,
            level.level + 1,
            approvals,
          )
        : { approvals, currentLevel: level.level };

    const updated = await this.prisma.expenseClaim.update({
      where: { id: claim.id },
      data: {
        status,
        currentLevel,
        approvals: toPrismaJson(finalApprovals),
        ...(comment ? { comment } : {}),
      },
      include: this.claimInclude(),
    });

    const amountLabel = `${updated.currency} ${updated.amount}`;
    await this.notifyEmployees(
      companyId,
      [claim.employeeId],
      `Expense claim ${status === 'APPROVED' ? 'approved' : 'progressed'}`,
      `Your claim "${claim.title}" (${amountLabel}) was approved by ${approverName} (${level.levelName}).${
        status === 'APPROVED'
          ? ' It is now fully approved.'
          : ` Next: ${this.levelDef(currentLevel).levelName}.`
      }`,
    );
    if (status !== 'APPROVED') {
      const nextApprovers = await this.nextLevelApproverIds(
        companyId,
        claim.branchId,
        currentLevel,
      );
      await this.notifyEmployees(
        companyId,
        nextApprovers.filter((id) => id !== claim.employeeId),
        'Expense claim approval needed',
        `"${claim.title}" (${amountLabel}) by ${this.employeeName(
          (updated as any).employee,
        )} is awaiting ${this.levelDef(currentLevel).levelName} approval.`,
      );
    }

    await this.audit.logAction(
      companyId,
      actor.id,
      'APPROVE',
      'ExpenseClaim',
      claim.id,
      { status: claim.status, currentLevel: claim.currentLevel },
      { status, currentLevel, comment },
    );

    return updated;
  }

  async reject(
    companyId: string,
    claimId: string,
    actor: { id: string; role: string; name: string },
    comment: string,
  ) {
    const claim = await this.getClaim(companyId, claimId);
    if (TERMINAL_STATUSES.includes(claim.status)) {
      throw new BadRequestException(
        `Claim is already ${claim.status.toLowerCase()} and can no longer be rejected`,
      );
    }
    await this.assertEligibleAtLevel(claim, actor);

    // CLAUSE: no self-approval — and a rejection MUST carry a reason.
    assertNotSelfApproval(actor.id, claim.employeeId, 'expense claim');
    comment = requireRejectionReason(comment);

    const wfStepsR = parseWfSteps((claim as any).workflowSteps);
    const wfStepR = wfStepsR ? wfStepAt(wfStepsR, claim.currentLevel) : null;
    const level = wfStepR
      ? { level: claim.currentLevel, levelName: wfStepR.label || `Level ${claim.currentLevel}` }
      : this.levelDef(claim.currentLevel);
    const approverName = await this.actorName(actor.id, actor.name);
    const approvals: ApprovalEntry[] = [
      ...(Array.isArray(claim.approvals)
        ? (fromPrismaJson<ApprovalEntry[]>(claim.approvals))
        : []),
      {
        level: level.level,
        levelName: level.levelName,
        approverId: actor.id,
        approverName,
        action: 'REJECTED',
        comment,
        at: new Date().toISOString(),
      },
    ];

    const updated = await this.prisma.expenseClaim.update({
      where: { id: claim.id },
      data: { status: 'REJECTED', approvals: toPrismaJson(approvals), comment },
      include: this.claimInclude(),
    });

    await this.notifyEmployees(
      companyId,
      [claim.employeeId],
      'Expense claim rejected',
      `Your claim "${claim.title}" (${updated.currency} ${updated.amount}) was rejected at the ${level.levelName} level by ${approverName}. Reason: ${comment}`,
    );

    await this.audit.logAction(
      companyId,
      actor.id,
      'REJECT',
      'ExpenseClaim',
      claim.id,
      { status: claim.status, currentLevel: claim.currentLevel },
      { status: 'REJECTED', comment },
    );

    return updated;
  }

  async reimburse(
    companyId: string,
    claimId: string,
    actor: { id: string; role: string; name: string },
    comment?: string,
  ) {
    if (actor.role !== 'OWNER' && actor.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only OWNER / SUPER_ADMIN can mark expense claims as reimbursed',
      );
    }
    const claim = await this.getClaim(companyId, claimId);
    if (claim.status !== 'APPROVED') {
      throw new BadRequestException(
        'Only fully approved claims can be marked as reimbursed',
      );
    }

    const approverName = await this.actorName(actor.id, actor.name);
    const approvals: ApprovalEntry[] = [
      ...(Array.isArray(claim.approvals)
        ? (fromPrismaJson<ApprovalEntry[]>(claim.approvals))
        : []),
      {
        level: 4,
        levelName: 'Management',
        approverId: actor.id,
        approverName,
        action: 'REIMBURSED',
        ...(comment ? { comment } : {}),
        at: new Date().toISOString(),
      },
    ];

    const updated = await this.prisma.expenseClaim.update({
      where: { id: claim.id },
      data: {
        status: 'REIMBURSED',
        approvals: toPrismaJson(approvals),
        ...(comment ? { comment } : {}),
      },
      include: this.claimInclude(),
    });

    await this.notifyEmployees(
      companyId,
      [claim.employeeId],
      'Expense claim reimbursed',
      `Your claim "${claim.title}" (${updated.currency} ${updated.amount}) has been reimbursed by ${approverName}.`,
    );

    await this.audit.logAction(
      companyId,
      actor.id,
      'UPDATE',
      'ExpenseClaim',
      claim.id,
      { status: claim.status },
      { status: 'REIMBURSED', comment },
    );

    return updated;
  }

  // ==========================================
  // REPORT (JSON + CSV)
  // ==========================================

  private async loadReportClaims(
    companyId: string,
    user: { sub: string; role: string },
    query: {
      month?: string;
      year?: string;
      branchId?: string;
      status?: string;
    },
  ) {
    await this.assertCompanyViewer(companyId, user);
    const { month, year } = this.parseMonthYear(query);

    const where: any = { companyId };
    if (query.status) where.status = query.status;
    if (query.branchId) {
      where.employee = { department: { branchId: query.branchId } };
    }
    const dateFilter = this.buildDateFilter(month, year);
    if (dateFilter) where.expenseDate = dateFilter;

    return this.prisma.expenseClaim.findMany({
      where,
      include: this.claimInclude(),
      orderBy: [{ expenseDate: 'asc' }, { createdAt: 'desc' }],
    });
  }

  private buildReportRows(claims: any[]) {
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const rows = claims.map((c) => ({
      id: c.id,
      employeeName: this.employeeName(c.employee),
      employeeCode: c.employee?.employeeCode ?? null,
      department: c.employee?.department?.name ?? null,
      branch: c.employee?.department?.branch?.name ?? null,
      category: c.category,
      title: c.title,
      amount: c.amount,
      currency: c.currency,
      expenseDate: c.expenseDate,
      status: c.status,
      currentLevelName: this.levelDef(c.currentLevel).levelName,
      approvals: c.approvals,
    }));

    const byCategoryMap = new Map<
      string,
      { category: string; count: number; amount: number }
    >();
    const byStatusMap = new Map<
      string,
      { status: string; count: number; amount: number }
    >();
    let totalClaimed = 0;
    let totalApprovedPlus = 0;
    let totalReimbursed = 0;
    let pendingCount = 0;

    for (const row of rows) {
      totalClaimed += row.amount;
      if (
        [
          'HR_APPROVED',
          'ACCOUNTS_APPROVED',
          'BRANCH_APPROVED',
          'APPROVED',
        ].includes(row.status)
      ) {
        totalApprovedPlus += row.amount;
      }
      if (row.status === 'REIMBURSED') totalReimbursed += row.amount;
      if (row.status === 'PENDING') pendingCount += 1;

      const cat = byCategoryMap.get(row.category) ?? {
        category: row.category,
        count: 0,
        amount: 0,
      };
      cat.count += 1;
      cat.amount += row.amount;
      byCategoryMap.set(row.category, cat);

      const st = byStatusMap.get(row.status) ?? {
        status: row.status,
        count: 0,
        amount: 0,
      };
      st.count += 1;
      st.amount += row.amount;
      byStatusMap.set(row.status, st);
    }

    const summary = {
      totalClaimed: round2(totalClaimed),
      totalApprovedPlus: round2(totalApprovedPlus),
      totalReimbursed: round2(totalReimbursed),
      pendingCount,
      byCategory: [...byCategoryMap.values()].map((c) => ({
        ...c,
        amount: round2(c.amount),
      })),
      byStatus: [...byStatusMap.values()].map((s) => ({
        ...s,
        amount: round2(s.amount),
      })),
    };

    return { rows, summary };
  }

  async getReport(
    companyId: string,
    user: { sub: string; role: string },
    query: {
      month?: string;
      year?: string;
      branchId?: string;
      status?: string;
    },
  ) {
    const claims = await this.loadReportClaims(companyId, user, query);
    const { month, year } = this.parseMonthYear(query);
    const { rows, summary } = this.buildReportRows(claims);
    return {
      month: month ?? null,
      year: year ?? null,
      rows,
      summary,
    };
  }

  async getReportCsv(
    companyId: string,
    user: { sub: string; role: string },
    query: {
      month?: string;
      year?: string;
      branchId?: string;
      status?: string;
    },
  ): Promise<string> {
    const claims = await this.loadReportClaims(companyId, user, query);
    const { rows } = this.buildReportRows(claims);

    const headers = [
      'Employee Code',
      'Name',
      'Category',
      'Title',
      'Amount',
      'Currency',
      'Expense Date',
      'Status',
      'Current Level',
    ];
    const escapeCsv = (val: unknown): string => {
      if (val === null || val === undefined) return '""';
      if (typeof val === 'number' && Number.isFinite(val)) return String(val);
      let str =
        val instanceof Date
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(val)
          : String(val);
      if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
      return `"${str.replace(/"/g, '""')}"`;
    };
    const lines = [headers.map(escapeCsv).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.employeeCode ?? '',
          r.employeeName,
          r.category,
          r.title,
          r.amount,
          r.currency,
          r.expenseDate,
          r.status,
          r.currentLevelName,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
    return '\uFEFF' + lines.join('\r\n');
  }
}
