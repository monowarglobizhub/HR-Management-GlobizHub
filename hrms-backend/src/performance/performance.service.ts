import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import {
  ADMIN_ROLES,
  audit,
  effectiveDeadline,
  isAdminRole,
  monthLabel,
  parseCycleDates,
  toDate,
} from './performance.helpers';

const EMPLOYEE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  employeeCode: true,
  profilePhoto: true,
  reportingManagerId: true,
  departmentId: true,
  branchId: true,
  roleId: true,
  designation: { select: { name: true } },
  department: { select: { id: true, name: true, headId: true } },
  branch: { select: { id: true, name: true, headEmployeeId: true } },
} as const;

/**
 * Monthly Target Assignment & Performance Review:
 *  - monthly cycles with an individual date per operation (assignment,
 *    acknowledgement, self-assessment, review, query window, approval,
 *    closure) plus per-employee overrides
 *  - measurable targets/KPIs assigned by the Reporting Officer, acknowledged
 *    by the employee, self-assessed at month end, reviewed + scored by the
 *    officer
 *  - an OPEN approval chain from a template (worker -> supervisor ->
 *    technical manager -> production manager -> GM -> MD), sequential sign-off
 *  - employee queries/disputes routed to the Reporting Officer
 *  - closure locks the cycle and forwards results to Accounts
 */
@Injectable()
export class PerformanceService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
  ) {}

  private notify(companyId: string, employeeId: string | null | undefined, title: string, message: string) {
    if (!employeeId) return;
    try {
      this.notifications
        .sendInternalNotification(companyId, employeeId, title, message, 'PERFORMANCE')
        .catch(() => {});
    } catch {
      // best-effort
    }
  }

  /** True when the requester manages this employee (RM / dept head / branch head) or is admin. */
  private async isOfficerOf(req: any, employee: {
    id: string;
    reportingManagerId?: string | null;
    department?: { headId?: string | null } | null;
    branch?: { headEmployeeId?: string | null } | null;
  }) {
    if (isAdminRole(req.user.role)) return true;
    if (employee.reportingManagerId === req.user.sub) return true;
    if (employee.department?.headId === req.user.sub) return true;
    if (employee.branch?.headEmployeeId === req.user.sub) return true;
    return false;
  }

  async getCycle(companyId: string, cycleId: string) {
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id: cycleId, companyId },
    });
    if (!cycle) throw new NotFoundException('Performance cycle not found');
    return cycle;
  }

  private async getEmployeeCycle(companyId: string, cycleId: string, employeeId: string) {
    const ec = await this.prisma.performanceEmployeeCycle.findUnique({
      where: { cycleId_employeeId: { cycleId, employeeId } },
    });
    if (!ec) throw new NotFoundException('No performance record for this employee in the cycle');
    return ec;
  }

  private assertEditable(cycle: { status: string; lockedAt: Date | null }) {
    if (cycle.status === 'CLOSED' || cycle.lockedAt) {
      throw new BadRequestException('This cycle is locked and can no longer be modified');
    }
    if (cycle.status === 'CANCELLED') throw new BadRequestException('This cycle is cancelled');
  }

  private within(now: Date, start: Date, end: Date, what: string) {
    if (now.getTime() < start.getTime()) {
      throw new BadRequestException(`${what} opens on ${start.toDateString()}`);
    }
    if (now.getTime() > end.getTime()) {
      throw new BadRequestException(`${what} closed on ${end.toDateString()}`);
    }
  }

  // ------------------------------------------------------------------
  // CYCLES
  // ------------------------------------------------------------------

  async listCycles(req: any) {
    const admin = isAdminRole(req.user.role);
    return this.prisma.performanceCycle.findMany({
      where: admin ? { companyId: req.user.companyId } : { companyId: req.user.companyId, status: { not: 'DRAFT' } },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: { _count: { select: { employeeCycles: true, targets: true, queries: true } } },
    });
  }

  async createCycle(req: any, data: any) {
    if (!isAdminRole(req.user.role)) throw new ForbiddenException('Only HR/Admin can create performance cycles');
    const month = Number(data.month);
    const year = Number(data.year);
    if (!Number.isInteger(month) || month < 1 || month > 12) throw new BadRequestException('month must be 1-12');
    if (!Number.isInteger(year)) throw new BadRequestException('year is required');
    const dates = parseCycleDates(data);

    const clash = await this.prisma.performanceCycle.findFirst({
      where: { companyId: req.user.companyId, month, year },
    });
    if (clash) throw new BadRequestException(`A cycle for ${monthLabel(month, year)} already exists`);

    const cycle = await this.prisma.performanceCycle.create({
      data: {
        companyId: req.user.companyId,
        name: data.name?.trim() || monthLabel(month, year),
        month,
        year,
        status: 'DRAFT',
        ...dates,
        createdBy: req.user.sub,
      },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'CREATE',
      entity: 'PerformanceCycle', entityId: cycle.id, newValue: { name: cycle.name, month, year },
    });
    return cycle;
  }

  async updateCycle(req: any, id: string, data: any) {
    if (!isAdminRole(req.user.role)) throw new ForbiddenException('Only HR/Admin can edit performance cycles');
    const cycle = await this.getCycle(req.user.companyId, id);
    this.assertEditable(cycle);
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = String(data.name).trim();
    const dateKeys = [
      'assignmentStart', 'assignmentDeadline', 'acknowledgementDeadline',
      'selfAssessmentStart', 'selfAssessmentDeadline', 'officerReviewDeadline',
      'queryWindowStart', 'queryWindowEnd', 'approvalDeadline', 'closureDate',
    ] as const;
    for (const k of dateKeys) if (data[k] !== undefined) patch[k] = toDate(data[k], k);

    const merged = { ...cycle, ...patch } as Record<string, unknown>;
    parseCycleDates(merged); // re-validate the whole window chain after the edit

    const updated = await this.prisma.performanceCycle.update({ where: { id }, data: patch });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'UPDATE',
      entity: 'PerformanceCycle', entityId: id, oldValue: { dates: 'previous schedule' }, newValue: patch,
    });
    return updated;
  }

  async activateCycle(req: any, id: string) {
    if (!isAdminRole(req.user.role)) throw new ForbiddenException('Only HR/Admin can activate cycles');
    const cycle = await this.getCycle(req.user.companyId, id);
    if (cycle.status !== 'DRAFT') throw new BadRequestException('Only a DRAFT cycle can be activated');
    const updated = await this.prisma.performanceCycle.update({
      where: { id }, data: { status: 'ACTIVE' },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'ACTIVATE',
      entity: 'PerformanceCycle', entityId: id, newValue: { name: cycle.name },
    });
    // Heads-up for department heads so target assignment starts promptly
    const heads = await this.prisma.employee.findMany({
      where: { companyId: req.user.companyId, employmentStatus: 'ACTIVE', role: { in: ['MANAGER', 'HR_HEAD'] } },
      select: { id: true },
    });
    for (const h of heads) {
      this.notify(req.user.companyId, h.id, 'Performance cycle activated',
        `${cycle.name} is open — assign monthly targets to your team before ${cycle.assignmentDeadline.toDateString()}.`);
    }
    return updated;
  }

  async cancelCycle(req: any, id: string) {
    if (!isAdminRole(req.user.role)) throw new ForbiddenException('Only HR/Admin can cancel cycles');
    const cycle = await this.getCycle(req.user.companyId, id);
    this.assertEditable(cycle);
    const updated = await this.prisma.performanceCycle.update({
      where: { id }, data: { status: 'CANCELLED' },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'CANCEL',
      entity: 'PerformanceCycle', entityId: id, newValue: { name: cycle.name },
    });
    return updated;
  }

  /** Cycle detail scoped to what the requester may see. */
  async getCycleDetail(req: any, id: string) {
    const cycle = await this.getCycle(req.user.companyId, id);
    const admin = isAdminRole(req.user.role);
    const ecs = await this.prisma.performanceEmployeeCycle.findMany({
      where: { cycleId: id },
      include: {
        employee: { select: EMPLOYEE_SELECT },
        _count: { select: { targets: true, queries: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    let scope = ecs;
    if (!admin) {
      const allowed = new Set<string>([req.user.sub]);
      for (const ec of ecs) {
        if (await this.isOfficerOf(req, ec.employee)) allowed.add(ec.employeeId);
      }
      scope = ecs.filter((ec) => allowed.has(ec.employeeId));
    }
    return { cycle, employees: scope };
  }

  // ------------------------------------------------------------------
  // TARGET ASSIGNMENT (Reporting Officer)
  // ------------------------------------------------------------------

  async assignTargets(req: any, cycleId: string, data: any) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    this.assertEditable(cycle);
    this.within(new Date(), cycle.assignmentStart, cycle.assignmentDeadline, 'Target assignment');

    const assignments: Array<{ employeeId: string; reportingOfficerId?: string; targets: any[] }> = data.assignments;
    if (!Array.isArray(assignments) || assignments.length === 0) {
      throw new BadRequestException('assignments[] with at least one employee is required');
    }

    const results: any[] = [];
    for (const a of assignments) {
      if (!a.employeeId || !Array.isArray(a.targets) || a.targets.length === 0) {
        throw new BadRequestException('Each assignment needs employeeId and a non-empty targets[]');
      }
      const employee = await this.prisma.employee.findFirst({
        where: { id: a.employeeId, companyId: req.user.companyId },
        include: { department: { select: { headId: true } } },
      });
      if (!employee) throw new NotFoundException(`Employee ${a.employeeId} not found`);
      if (!(await this.isOfficerOf(req, employee))) {
        throw new ForbiddenException('You can only assign targets to your own team');
      }

      const existingCount = await this.prisma.performanceTarget.count({
        where: { cycleId, employeeId: employee.id },
      });
      const existingWeight = await this.prisma.performanceTarget.aggregate({
        where: { cycleId, employeeId: employee.id }, _sum: { weight: true },
      });
      const newWeight = a.targets.reduce((s: number, t: any) => s + Number(t.weight || 0), 0);
      if ((existingWeight._sum.weight ?? 0) + newWeight > 100) {
        throw new BadRequestException(
          `Total weight for ${employee.firstName} would exceed 100% (current ${existingWeight._sum.weight ?? 0}%, adding ${newWeight}%)`,
        );
      }

      const officerId = a.reportingOfficerId || employee.reportingManagerId || req.user.sub;
      const ec = await this.prisma.performanceEmployeeCycle.upsert({
        where: { cycleId_employeeId: { cycleId, employeeId: employee.id } },
        create: { cycleId, companyId: req.user.companyId, employeeId: employee.id, reportingOfficerId: officerId },
        update: { reportingOfficerId: officerId },
      });

      const created = await this.prisma.$transaction(
        a.targets.map((t: any) =>
          this.prisma.performanceTarget.create({
            data: {
              cycleId,
              companyId: req.user.companyId,
              employeeCycleId: ec.id,
              employeeId: employee.id,
              title: String(t.title || '').trim(),
              deliverable: t.deliverable || null,
              expectedOutcome: t.expectedOutcome || null,
              weight: Math.max(1, Math.min(100, Number(t.weight) || 20)),
              dueDate: t.dueDate ? toDate(t.dueDate, 'dueDate') : null,
              assignedById: req.user.sub,
              status: 'ASSIGNED',
            },
          }),
        ),
      );
      results.push({ employeeId: employee.id, created: created.length });

      this.notify(req.user.companyId, employee.id, 'Monthly targets assigned',
        `${created.length} target(s) for ${cycle.name} were assigned to you — review and acknowledge before ${effectiveDeadline(ec, cycle, 'ACK').toDateString()}.`);
      this.notify(req.user.companyId, officerId, 'Targets assigned',
        `${created.length} target(s) assigned to ${employee.firstName} ${employee.lastName} for ${cycle.name}.`);
      await audit(this.prisma, {
        companyId: req.user.companyId, actorId: req.user.sub, action: 'ASSIGN_TARGETS',
        entity: 'PerformanceTarget', entityId: ec.id,
        newValue: { cycleId, employeeId: employee.id, titles: a.targets.map((t: any) => t.title) },
      });
    }
    return { ok: true, results };
  }

  async listTargets(req: any, cycleId: string, q: { employeeId?: string; mine?: string }) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    const where: Record<string, unknown> = { cycleId, companyId: req.user.companyId };
    if (q.mine === '1') {
      where.employeeId = req.user.sub;
    } else if (q.employeeId) {
      const employee = await this.prisma.employee.findFirst({
        where: { id: q.employeeId, companyId: req.user.companyId },
        include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
      });
      if (!employee) throw new NotFoundException('Employee not found');
      if (q.employeeId !== req.user.sub && !(await this.isOfficerOf(req, employee))) {
        throw new ForbiddenException('Not your team member');
      }
      where.employeeId = q.employeeId;
    } else if (!isAdminRole(req.user.role)) {
      const teamIds = await this.myTeamIds(req.user.companyId, req.user.sub, isAdminRole(req.user.role));
      where.employeeId = { in: [req.user.sub, ...teamIds] };
    }
    return this.prisma.performanceTarget.findMany({
      where,
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true, department: { select: { name: true } } } },
        assignedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: [{ employeeId: 'asc' }, { createdAt: 'asc' }],
    });
  }

  private async myTeamIds(companyId: string, meId: string, admin: boolean) {
    if (admin) {
      const all = await this.prisma.employee.findMany({ where: { companyId }, select: { id: true } });
      return all.map((e) => e.id);
    }
    const reports = await this.prisma.employee.findMany({
      where: { companyId, reportingManagerId: meId, employmentStatus: 'ACTIVE' }, select: { id: true },
    });
    const dept = await this.prisma.department.findMany({
      where: { companyId, headId: meId }, select: { id: true },
    });
    const branch = await this.prisma.branch.findMany({
      where: { companyId, headEmployeeId: meId }, select: { id: true },
    });
    const ids = new Set(reports.map((r) => r.id));
    if (dept.length) {
      const deptEmps = await this.prisma.employee.findMany({
        where: { companyId, departmentId: { in: dept.map((d) => d.id) } }, select: { id: true },
      });
      deptEmps.forEach((e) => ids.add(e.id));
    }
    if (branch.length) {
      const brEmps = await this.prisma.employee.findMany({
        where: { companyId, branchId: { in: branch.map((b) => b.id) } }, select: { id: true },
      });
      brEmps.forEach((e) => ids.add(e.id));
    }
    ids.delete(meId);
    return [...ids];
  }

  async updateTarget(req: any, targetId: string, data: any) {
    const target = await this.prisma.performanceTarget.findFirst({
      where: { id: targetId, companyId: req.user.companyId },
      include: { cycle: true, employeeCycle: true },
    });
    if (!target) throw new NotFoundException('Target not found');
    this.assertEditable(target.cycle);
    if (target.status === 'REVIEWED') throw new BadRequestException('A reviewed target can no longer be edited');
    const employee = await this.prisma.employee.findFirst({
      where: { id: target.employeeId, companyId: req.user.companyId },
      include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
    });
    if (employee && !(await this.isOfficerOf(req, employee))) {
      throw new ForbiddenException('Only the Reporting Officer or HR can edit targets');
    }
    const patch: Record<string, unknown> = {};
    for (const k of ['title', 'deliverable', 'expectedOutcome']) {
      if (data[k] !== undefined) patch[k] = data[k] === null ? null : String(data[k]);
    }
    if (data.weight !== undefined) patch.weight = Math.max(1, Math.min(100, Number(data.weight)));
    if (data.dueDate !== undefined) patch.dueDate = data.dueDate ? toDate(data.dueDate, 'dueDate') : null;
    if (patch.weight) {
      const agg = await this.prisma.performanceTarget.aggregate({
        where: { cycleId: target.cycleId, employeeId: target.employeeId, id: { not: targetId } },
        _sum: { weight: true },
      });
      if ((agg._sum.weight ?? 0) + Number(patch.weight) > 100) {
        throw new BadRequestException('Total weight for this employee would exceed 100%');
      }
    }
    const updated = await this.prisma.performanceTarget.update({ where: { id: targetId }, data: patch });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'UPDATE',
      entity: 'PerformanceTarget', entityId: targetId, oldValue: { title: target.title }, newValue: patch,
    });
    return updated;
  }

  async deleteTarget(req: any, targetId: string) {
    const target = await this.prisma.performanceTarget.findFirst({
      where: { id: targetId, companyId: req.user.companyId },
      include: { cycle: true },
    });
    if (!target) throw new NotFoundException('Target not found');
    this.assertEditable(target.cycle);
    if (target.status !== 'ASSIGNED') throw new BadRequestException('Only unacknowledged targets can be removed');
    const employee = await this.prisma.employee.findFirst({
      where: { id: target.employeeId, companyId: req.user.companyId },
      include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
    });
    if (employee && !(await this.isOfficerOf(req, employee))) {
      throw new ForbiddenException('Only the Reporting Officer or HR can remove targets');
    }
    await this.prisma.performanceTarget.delete({ where: { id: targetId } });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'DELETE',
      entity: 'PerformanceTarget', entityId: targetId, oldValue: { title: target.title },
    });
    return { ok: true };
  }

  // ------------------------------------------------------------------
  // EMPLOYEE: ACKNOWLEDGE + SELF-ASSESSMENT
  // ------------------------------------------------------------------

  async acknowledge(req: any, cycleId: string, data: any) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    this.assertEditable(cycle);
    const ec = await this.getEmployeeCycle(req.user.companyId, cycleId, req.user.sub);
    if (ec.status !== 'PENDING_ACKNOWLEDGEMENT') {
      throw new BadRequestException('Targets already acknowledged');
    }
    const deadline = effectiveDeadline(ec, cycle, 'ACK');
    this.within(new Date(), cycle.assignmentDeadline, deadline, 'Target acknowledgement');

    const note = data?.note ? String(data.note) : null;
    const updated = await this.prisma.performanceTarget.updateMany({
      where: { employeeCycleId: ec.id, status: 'ASSIGNED' },
      data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgementNote: note },
    });
    await this.prisma.performanceEmployeeCycle.update({
      where: { id: ec.id }, data: { status: 'SELF_ASSESSMENT_PENDING' },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'ACKNOWLEDGE',
      entity: 'PerformanceEmployeeCycle', entityId: ec.id, newValue: { targets: updated.count, note },
    });
    this.notify(req.user.companyId, ec.reportingOfficerId, 'Targets acknowledged',
      `${req.user.name || 'The employee'} acknowledged ${updated.count} target(s) for ${cycle.name}. Self-assessment is due ${effectiveDeadline(ec, cycle, 'SELF').toDateString()}.`);
    return { ok: true, acknowledged: updated.count };
  }

  async submitSelfAssessment(req: any, cycleId: string, data: any) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    this.assertEditable(cycle);
    const ec = await this.getEmployeeCycle(req.user.companyId, cycleId, req.user.sub);
    if (!['PENDING_ACKNOWLEDGEMENT', 'SELF_ASSESSMENT_PENDING', 'SELF_ASSESSED'].includes(ec.status)) {
      throw new BadRequestException('Self-assessment is not open for this record');
    }
    if (ec.status === 'PENDING_ACKNOWLEDGEMENT') {
      throw new BadRequestException('Acknowledge your assigned targets first');
    }
    const deadline = effectiveDeadline(ec, cycle, 'SELF');
    this.within(new Date(), cycle.selfAssessmentStart, deadline, 'Self-assessment');

    const targets = await this.prisma.performanceTarget.findMany({ where: { employeeCycleId: ec.id } });
    if (!targets.length) throw new BadRequestException('No targets assigned');
    const assessments: any[] = data.assessments;
    if (!Array.isArray(assessments)) throw new BadRequestException('assessments[] is required');
    const byId = new Map(assessments.map((a) => [a.targetId, a]));
    const missing = targets.filter((t) => !byId.has(t.id));
    if (missing.length) {
      throw new BadRequestException(`Self-assessment must cover every target (missing: ${missing.map((m) => m.title).join(', ')})`);
    }
    const VALID = ['COMPLETED', 'IN_PROGRESS', 'NOT_STARTED', 'BLOCKED'];
    for (const a of assessments) {
      const t = targets.find((x) => x.id === a.targetId)!;
      if (t.status === 'REVIEWED') continue; // frozen after review
      const pct = a.selfAchievementPct === undefined || a.selfAchievementPct === null || a.selfAchievementPct === ''
        ? null : Math.max(0, Math.min(100, Number(a.selfAchievementPct)));
      await this.prisma.performanceTarget.update({
        where: { id: t.id },
        data: {
          selfStatus: VALID.includes(a.selfStatus) ? a.selfStatus : 'IN_PROGRESS',
          selfAchievementPct: pct,
          selfRemarks: a.selfRemarks ? String(a.selfRemarks) : null,
          selfEvidenceUrl: a.selfEvidenceUrl ? String(a.selfEvidenceUrl) : null,
          selfSubmittedAt: new Date(),
          status: 'SELF_ASSESSED',
        },
      });
    }
    const updatedEc = await this.prisma.performanceEmployeeCycle.update({
      where: { id: ec.id }, data: { status: 'SELF_ASSESSED', selfSubmittedAt: new Date() },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'SELF_ASSESS',
      entity: 'PerformanceEmployeeCycle', entityId: ec.id, newValue: { targets: assessments.length },
    });
    this.notify(req.user.companyId, ec.reportingOfficerId, 'Self-assessment submitted',
      `${req.user.name || 'The employee'} submitted their self-assessment for ${cycle.name} — it is ready for your review until ${effectiveDeadline(ec, cycle, 'REVIEW').toDateString()}.`);
    return { ok: true, employeeCycle: updatedEc };
  }

  /** Individual dates per employee — HR/Admin (or the officer) overrides a deadline. */
  async overrideEmployeeDates(req: any, cycleId: string, employeeId: string, data: any) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    this.assertEditable(cycle);
    const ec = await this.getEmployeeCycle(req.user.companyId, cycleId, employeeId);
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: req.user.companyId },
      include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    if (!isAdminRole(req.user.role) && ec.reportingOfficerId !== req.user.sub) {
      throw new ForbiddenException('Only HR/Admin or the Reporting Officer can adjust dates');
    }
    const patch: Record<string, unknown> = {};
    if (data.acknowledgementDeadline !== undefined) {
      patch.acknowledgementDeadlineOverride = data.acknowledgementDeadline ? toDate(data.acknowledgementDeadline, 'acknowledgementDeadline') : null;
    }
    if (data.selfAssessmentDeadline !== undefined) {
      patch.selfAssessmentDeadlineOverride = data.selfAssessmentDeadline ? toDate(data.selfAssessmentDeadline, 'selfAssessmentDeadline') : null;
    }
    if (data.officerReviewDeadline !== undefined) {
      patch.officerReviewDeadlineOverride = data.officerReviewDeadline ? toDate(data.officerReviewDeadline, 'officerReviewDeadline') : null;
    }
    if (!Object.keys(patch).length) throw new BadRequestException('Nothing to update');
    const updated = await this.prisma.performanceEmployeeCycle.update({ where: { id: ec.id }, data: patch });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'OVERRIDE_DATES',
      entity: 'PerformanceEmployeeCycle', entityId: ec.id, newValue: patch,
    });
    this.notify(req.user.companyId, employeeId, 'Performance dates updated',
      `Individual deadlines for ${cycle.name} were updated — acknowledgement due ${effectiveDeadline(updated, cycle, 'ACK').toDateString()}.`);
    return updated;
  }

  /** Per-employee view for the cycle owner. */
  async myCycle(req: any, cycleId: string) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    const ec = await this.prisma.performanceEmployeeCycle.findUnique({
      where: { cycleId_employeeId: { cycleId, employeeId: req.user.sub } },
      include: {
        targets: { orderBy: { createdAt: 'asc' } },
        approvals: { orderBy: { level: 'asc' }, include: { approver: { select: { id: true, firstName: true, lastName: true, designation: { select: { name: true } } } } } },
        queries: { orderBy: { createdAt: 'desc' } },
        reportingOfficer: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!ec) return { cycle, record: null };
    return {
      cycle,
      record: ec,
      deadlines: {
        acknowledgement: effectiveDeadline(ec, cycle, 'ACK'),
        selfAssessment: effectiveDeadline(ec, cycle, 'SELF'),
        review: effectiveDeadline(ec, cycle, 'REVIEW'),
      },
    };
  }

  // ------------------------------------------------------------------
  // QUERIES / DISPUTES
  // ------------------------------------------------------------------

  async raiseQuery(req: any, cycleId: string, data: any) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    this.assertEditable(cycle);
    const ec = await this.getEmployeeCycle(req.user.companyId, cycleId, req.user.sub);
    this.within(new Date(), cycle.queryWindowStart, cycle.queryWindowEnd, 'The query window');
    if (!data.text || !String(data.text).trim()) throw new BadRequestException('Query text is required');
    if (data.targetId) {
      const t = await this.prisma.performanceTarget.findFirst({
        where: { id: data.targetId, employeeCycleId: ec.id },
      });
      if (!t) throw new BadRequestException('targetId does not belong to your targets');
    }
    const query = await this.prisma.performanceQuery.create({
      data: {
        cycleId, companyId: req.user.companyId, employeeCycleId: ec.id,
        targetId: data.targetId || null, raisedById: req.user.sub, text: String(data.text).trim(),
        status: 'OPEN',
      },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'RAISE_QUERY',
      entity: 'PerformanceQuery', entityId: query.id, newValue: { text: query.text, targetId: query.targetId },
    });
    this.notify(req.user.companyId, ec.reportingOfficerId, 'Performance query raised',
      `${req.user.name || 'An employee'} raised a query on their ${cycle.name} assessment.`);
    return query;
  }

  async listQueries(req: any, cycleId: string) {
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    const where: Record<string, unknown> = { cycleId, companyId: req.user.companyId };
    if (!isAdminRole(req.user.role)) {
      const teamIds = await this.myTeamIds(req.user.companyId, req.user.sub, false);
      where.OR = [{ raisedById: req.user.sub }, { employeeCycle: { employeeId: { in: teamIds } } }];
    }
    return this.prisma.performanceQuery.findMany({
      where,
      include: {
        raisedBy: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
        target: { select: { id: true, title: true } },
        employeeCycle: { include: { employee: { select: { id: true, firstName: true, lastName: true } } } },
        respondedBy: { select: { firstName: true, lastName: true } },
        escalatedTo: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async respondQuery(req: any, queryId: string, data: any) {
    const query = await this.prisma.performanceQuery.findFirst({
      where: { id: queryId, companyId: req.user.companyId },
      include: { employeeCycle: { include: { employee: true } } },
    });
    if (!query) throw new NotFoundException('Query not found');
    if (query.status !== 'OPEN') throw new BadRequestException('Query already resolved or escalated');
    const ec = query.employeeCycle;
    const officerAllowed = ec.reportingOfficerId === req.user.sub;
    const escalatedAllowed = query.escalatedToId === req.user.sub;
    if (!officerAllowed && !escalatedAllowed && !isAdminRole(req.user.role)) {
      throw new ForbiddenException('Only the Reporting Officer or HR can respond');
    }
    const escalateToId = data.escalateToId || null;
    const updated = await this.prisma.performanceQuery.update({
      where: { id: queryId },
      data: {
        response: data.response ? String(data.response) : null,
        respondedById: req.user.sub,
        resolvedAt: escalateToId ? null : new Date(),
        status: escalateToId ? 'ESCALATED' : 'RESOLVED',
        escalatedToId: escalateToId,
      },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: escalateToId ? 'ESCALATE_QUERY' : 'RESOLVE_QUERY',
      entity: 'PerformanceQuery', entityId: queryId,
      oldValue: { status: query.status }, newValue: { status: updated.status },
    });
    if (escalateToId) {
      this.notify(req.user.companyId, escalateToId, 'Query escalated to you',
        `A performance query on ${ec.employee.firstName} ${ec.employee.lastName} was escalated to you for resolution.`);
    } else {
      this.notify(req.user.companyId, query.raisedById, 'Your query was resolved',
        `Your ${query.cycleId ? 'performance' : ''} query received a response from the Reporting Officer.`);
    }
    return updated;
  }

  // ------------------------------------------------------------------
  // CLOSURE (lock + forward to Accounts)
  // ------------------------------------------------------------------

  async lockCycle(req: any, cycleId: string) {
    if (!isAdminRole(req.user.role)) throw new ForbiddenException('Only HR/Admin can lock a cycle');
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    if (cycle.status === 'CLOSED') throw new BadRequestException('Cycle already locked');
    const openQueries = await this.prisma.performanceQuery.count({ where: { cycleId, status: 'OPEN' } });
    if (openQueries > 0) throw new BadRequestException(`${openQueries} open query(ies) must be resolved before locking`);
    const notApproved = await this.prisma.performanceEmployeeCycle.count({
      where: { cycleId, status: { notIn: ['APPROVED', 'LOCKED'] } },
    });
    if (notApproved > 0) throw new BadRequestException(`${notApproved} employee record(s) are still awaiting final approval`);

    const now = new Date();
    const updated = await this.prisma.performanceCycle.update({
      where: { id: cycleId }, data: { status: 'CLOSED', lockedAt: now },
    });
    await this.prisma.performanceEmployeeCycle.updateMany({
      where: { cycleId, status: 'APPROVED' }, data: { status: 'LOCKED', lockedAt: now },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'LOCK',
      entity: 'PerformanceCycle', entityId: cycleId, newValue: { lockedAt: now.toISOString() },
    });
    return updated;
  }

  async forwardToAccounts(req: any, cycleId: string) {
    if (!isAdminRole(req.user.role)) throw new ForbiddenException('Only HR/Admin can forward results to Accounts');
    const cycle = await this.getCycle(req.user.companyId, cycleId);
    if (cycle.status !== 'CLOSED') throw new BadRequestException('Lock the cycle before forwarding to Accounts');
    if (cycle.forwardedToAccountsAt) throw new BadRequestException('Already forwarded to Accounts');
    const updated = await this.prisma.performanceCycle.update({
      where: { id: cycleId }, data: { forwardedToAccountsAt: new Date() },
    });
    const rows = await this.prisma.performanceEmployeeCycle.findMany({
      where: { cycleId }, select: { salaryInputs: true },
    });
    const withInputs = rows.filter((r) => r.salaryInputs != null).length;
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'FORWARD_ACCOUNTS',
      entity: 'PerformanceCycle', entityId: cycleId,
      newValue: { forwardedAt: updated.forwardedToAccountsAt?.toISOString(), recordsWithSalaryInputs: withInputs },
    });
    // Notify finance-facing staff (Accounts custom role if present, else HR)
    const accounts = await this.prisma.employee.findMany({
      where: { companyId: req.user.companyId, employmentStatus: 'ACTIVE', customRole: { name: { equals: 'ACCOUNTS', mode: 'insensitive' } } },
      select: { id: true }, take: 5,
    });
    for (const a of accounts) {
      this.notify(req.user.companyId, a.id, 'Performance results ready for salary processing',
        `${cycle.name} reports were forwarded to Accounts — final scores and performance-linked salary inputs are available.`);
    }
    return updated;
  }
}
