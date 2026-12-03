import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { PerformanceService } from './performance.service';
import { audit, effectiveDeadline, isAdminRole, ratingFor } from './performance.helpers';

/**
 * Officer review, scoring and the OPEN approval chain:
 * the chain template is matched per employee (role filter, else default),
 * approvers are resolved live (RM / dept head / branch head / company head /
 * specific employee), and steps sign off in order. A rejection sends the
 * record back to the Reporting Officer; a resubmit rebuilds the chain.
 */
@Injectable()
export class PerformanceReviewService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
    private core: PerformanceService,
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

  private async companyHeadId(companyId: string): Promise<string | null> {
    const owner = await this.prisma.employee.findFirst({
      where: { companyId, role: 'OWNER', employmentStatus: 'ACTIVE' },
      select: { id: true },
    });
    if (owner) return owner.id;
    const hr = await this.prisma.employee.findFirst({
      where: { companyId, role: 'HR_HEAD', employmentStatus: 'ACTIVE' },
      select: { id: true },
    });
    return hr?.id ?? null;
  }

  /** Resolve one template step to a concrete approver for this employee. */
  private async resolveApprover(
    companyId: string,
    step: { approverType: string; approverEmployeeId?: string | null },
    employee: {
      id: string;
      reportingManagerId?: string | null;
      department?: { headId?: string | null } | null;
      branch?: { headEmployeeId?: string | null } | null;
    },
  ): Promise<{ approverId: string | null; note?: string }> {
    switch (step.approverType) {
      case 'SPECIFIC_EMPLOYEE':
        return { approverId: step.approverEmployeeId ?? null };
      case 'REPORTING_MANAGER':
        return employee.reportingManagerId
          ? { approverId: employee.reportingManagerId }
          : { approverId: await this.companyHeadId(companyId), note: 'no reporting manager — escalated to company head' };
      case 'DEPARTMENT_HEAD':
        return employee.department?.headId
          ? { approverId: employee.department.headId }
          : { approverId: await this.companyHeadId(companyId), note: 'no department head — escalated to company head' };
      case 'BRANCH_HEAD':
        return employee.branch?.headEmployeeId
          ? { approverId: employee.branch.headEmployeeId }
          : { approverId: await this.companyHeadId(companyId), note: 'no branch head — escalated to company head' };
      case 'COMPANY_HEAD':
        return { approverId: await this.companyHeadId(companyId) };
      default:
        return { approverId: step.approverEmployeeId ?? (await this.companyHeadId(companyId)) };
    }
  }

  /** Build the concrete chain from the matching template. */
  private async buildChain(companyId: string, employeeId: string, employeeCycleId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    const templates = await this.prisma.performanceApprovalTemplate.findMany({
      where: { companyId },
      include: { steps: { orderBy: { level: 'asc' } } },
    });
    const template =
      templates.find((t) => t.appliesToRole && t.appliesToRole === employee.role) ??
      templates.find((t) => t.isDefault) ??
      null;

    let spec: Array<{ level: number; label: string; approverType: string; approverEmployeeId?: string | null; isFinal: boolean }>;
    if (template && template.steps.length) {
      spec = template.steps.map((s) => ({
        level: s.level, label: s.label, approverType: s.approverType,
        approverEmployeeId: s.approverEmployeeId, isFinal: s.isFinal,
      }));
    } else {
      // No template configured — single step: company head is the final authority
      spec = [{ level: 1, label: 'Company Head', approverType: 'COMPANY_HEAD', approverEmployeeId: null, isFinal: true }];
    }

    const rows: Array<{ level: number; label: string; approverId: string; isFinal: boolean }> = [];
    let lastApprover: string | null = null;
    for (const s of spec) {
      const resolved = await this.resolveApprover(companyId, s, employee);
      if (!resolved.approverId) continue;
      if (resolved.approverId === employeeId) continue; // nobody approves their own assessment
      if (resolved.approverId === lastApprover) continue; // collapse consecutive duplicates
      lastApprover = resolved.approverId;
      rows.push({ level: rows.length + 1, label: s.label, approverId: resolved.approverId, isFinal: s.isFinal });
    }
    if (!rows.length) {
      const head = await this.companyHeadId(companyId);
      if (head && head !== employeeId) {
        rows.push({ level: 1, label: 'Company Head', approverId: head, isFinal: true });
      }
    }
    if (rows.length) rows[rows.length - 1].isFinal = true; // last standing step is always final authority
    await this.prisma.performanceApprovalStep.createMany({
      data: rows.map((r) => ({
        employeeCycleId, companyId, level: r.level, label: r.label,
        approverId: r.approverId, isFinal: r.isFinal, status: 'PENDING',
      })),
    });
    return rows;
  }

  // ------------------------------------------------------------------
  // REPORTING OFFICER REVIEW
  // ------------------------------------------------------------------

  async submitReview(req: any, cycleId: string, employeeId: string, data: any) {
    const cycle = await this.core.getCycle(req.user.companyId, cycleId);
    if (cycle.status !== 'ACTIVE' || cycle.lockedAt) {
      throw new BadRequestException('Reviews can only be submitted while the cycle is active');
    }
    const ec = await this.prisma.performanceEmployeeCycle.findUnique({
      where: { cycleId_employeeId: { cycleId, employeeId } },
      include: { employee: { include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } } } },
    });
    if (!ec) throw new NotFoundException('No performance record for this employee in the cycle');
    const isOfficer = ec.reportingOfficerId === req.user.sub;
    const employee = ec.employee;
    const isTheirHead =
      employee.reportingManagerId === req.user.sub ||
      employee.department?.headId === req.user.sub ||
      employee.branch?.headEmployeeId === req.user.sub;
    if (!isOfficer && !isTheirHead && !isAdminRole(req.user.role)) {
      throw new ForbiddenException('Only the Reporting Officer or HR can submit this review');
    }
    if (!['SELF_ASSESSED', 'UNDER_REVIEW'].includes(ec.status)) {
      throw new BadRequestException('The employee must submit their self-assessment before review');
    }
    const deadline = effectiveDeadline(ec, cycle, 'REVIEW');
    if (new Date().getTime() > deadline.getTime() && !isAdminRole(req.user.role)) {
      throw new BadRequestException(`The review deadline passed on ${deadline.toDateString()} — ask HR for an extension`);
    }

    const targets = await this.prisma.performanceTarget.findMany({ where: { employeeCycleId: ec.id } });
    if (!targets.length) throw new BadRequestException('No targets to review');
    const reviews: any[] = data.targets;
    if (!Array.isArray(reviews)) throw new BadRequestException('targets[] with review scores is required');
    const byId = new Map(reviews.map((r) => [r.targetId, r]));
    const missing = targets.filter((t) => !byId.has(t.id));
    if (missing.length) {
      throw new BadRequestException(`Every target needs a score (missing: ${missing.map((m) => m.title).join(', ')})`);
    }

    const weightSum = targets.reduce((s, t) => s + t.weight, 0);
    if (weightSum !== 100) {
      throw new BadRequestException(`Target weights must total 100% before review (currently ${weightSum}%)`);
    }

    let finalScore = 0;
    for (const t of targets) {
      const r = byId.get(t.id)!;
      const score = Number(r.reviewScore);
      if (isNaN(score) || score < 0 || score > 100) {
        throw new BadRequestException(`reviewScore for "${t.title}" must be 0-100`);
      }
      const selfPct = t.selfAchievementPct;
      const adjusted = selfPct !== null && selfPct !== undefined && Math.abs(score - Number(selfPct)) > 0.5;
      if (adjusted && !r.adjustmentNote) {
        throw new BadRequestException(
          `An adjustment justification is required for "${t.title}" (self ${selfPct}% vs score ${score}%)`,
        );
      }
      finalScore += (score * t.weight) / 100;
      await this.prisma.performanceTarget.update({
        where: { id: t.id },
        data: {
          reviewScore: score,
          reviewComments: r.reviewComments ? String(r.reviewComments) : null,
          adjustmentNote: r.adjustmentNote ? String(r.adjustmentNote) : null,
          reviewedById: req.user.sub,
          reviewedAt: new Date(),
          status: 'REVIEWED',
        },
      });
    }
    finalScore = Math.round(finalScore * 100) / 100;

    // Rebuild the approval chain fresh (covers first review and post-rejection resubmits)
    await this.prisma.performanceApprovalStep.deleteMany({ where: { employeeCycleId: ec.id } });
    const chain = await this.buildChain(req.user.companyId, employeeId, ec.id);

    const updatedEc = await this.prisma.performanceEmployeeCycle.update({
      where: { id: ec.id },
      data: {
        status: 'REVIEWED',
        finalScore,
        finalRating: ratingFor(finalScore),
        officerRemarks: data.officerRemarks ? String(data.officerRemarks) : null,
        salaryInputs: data.salaryInputs ?? undefined,
        reviewedAt: new Date(),
      },
    });
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'OFFICER_REVIEW',
      entity: 'PerformanceEmployeeCycle', entityId: ec.id,
      oldValue: { status: ec.status }, newValue: { finalScore, finalRating: updatedEc.finalRating, chain: chain.length },
    });

    this.notify(req.user.companyId, employeeId, 'Assessment reviewed',
      `Your ${cycle.name} performance review is complete — score ${finalScore}/100 (${updatedEc.finalRating}). It now moves up the approval chain.`);
    const first = chain[0];
    if (first) {
      this.notify(req.user.companyId, first.approverId, 'Approval pending',
        `${employee.firstName} ${employee.lastName}'s ${cycle.name} assessment (score ${finalScore}) awaits your approval as ${first.label}.`);
    }
    return { ok: true, employeeCycle: updatedEc, chain };
  }

  // ------------------------------------------------------------------
  // APPROVAL CHAIN
  // ------------------------------------------------------------------

  async listMyApprovals(req: any) {
    const steps = await this.prisma.performanceApprovalStep.findMany({
      where: { approverId: req.user.sub, status: 'PENDING', company: { performanceCycles: { some: { status: 'ACTIVE' } } } },
      include: {
        employeeCycle: {
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true, employeeCode: true, designation: { select: { name: true } }, department: { select: { name: true } } },
            },
            cycle: { select: { id: true, name: true, month: true, year: true } },
            targets: { select: { title: true, weight: true, selfAchievementPct: true, reviewScore: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return steps;
  }

  async actOnApproval(req: any, stepId: string, data: any) {
    const action = String(data.action || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(action)) throw new BadRequestException('action must be APPROVED or REJECTED');
    const step = await this.prisma.performanceApprovalStep.findFirst({
      where: { id: stepId, companyId: req.user.companyId },
      include: {
        employeeCycle: {
          include: {
            employee: { select: { id: true, firstName: true, lastName: true, reportingManagerId: true } },
            cycle: { select: { id: true, name: true, status: true, lockedAt: true, approvalDeadline: true } },
          },
        },
      },
    });
    if (!step) throw new NotFoundException('Approval step not found');
    if (step.employeeCycle.cycle.lockedAt || step.employeeCycle.cycle.status !== 'ACTIVE') {
      throw new BadRequestException('This cycle is closed');
    }
    if (step.approverId !== req.user.sub && !isAdminRole(req.user.role)) {
      throw new ForbiddenException('This approval step is assigned to another authority');
    }
    if (step.status !== 'PENDING') throw new BadRequestException('This step was already acted on');

    const lower = await this.prisma.performanceApprovalStep.findMany({
      where: { employeeCycleId: step.employeeCycleId, level: { lt: step.level }, status: { not: 'APPROVED' } },
    });
    if (lower.length) {
      throw new BadRequestException('Earlier approval levels must be signed off first (the chain is sequential)');
    }

    const ec = step.employeeCycle;
    if (action === 'REJECTED') {
      await this.prisma.performanceApprovalStep.update({
        where: { id: stepId },
        data: { status: 'REJECTED', comments: data.comments ? String(data.comments) : null, actedAt: new Date() },
      });
      await this.prisma.performanceEmployeeCycle.update({
        where: { id: ec.id }, data: { status: 'UNDER_REVIEW' },
      });
      await audit(this.prisma, {
        companyId: req.user.companyId, actorId: req.user.sub, action: 'APPROVAL_REJECT',
        entity: 'PerformanceApprovalStep', entityId: stepId,
        newValue: { level: step.level, label: step.label, comments: data.comments ?? null },
      });
      this.notify(req.user.companyId, ec.reportingOfficerId, 'Assessment returned for re-review',
        `${step.label} rejected the ${ec.cycle.name} assessment for ${ec.employee.firstName} ${ec.employee.lastName}${data.comments ? ` — "${data.comments}"` : ''}. Revise and resubmit.`);
      return { ok: true, status: 'REJECTED' };
    }

    await this.prisma.performanceApprovalStep.update({
      where: { id: stepId },
      data: { status: 'APPROVED', comments: data.comments ? String(data.comments) : null, actedAt: new Date() },
    });

    const remaining = await this.prisma.performanceApprovalStep.count({
      where: { employeeCycleId: ec.id, status: { not: 'APPROVED' } },
    });
    if (remaining === 0) {
      await this.prisma.performanceEmployeeCycle.update({
        where: { id: ec.id }, data: { status: 'APPROVED', approvedAt: new Date() },
      });
      await audit(this.prisma, {
        companyId: req.user.companyId, actorId: req.user.sub, action: 'APPROVAL_FINAL',
        entity: 'PerformanceEmployeeCycle', entityId: ec.id,
        newValue: { approvedAt: new Date().toISOString(), finalScore: ec.finalScore },
      });
      this.notify(req.user.companyId, ec.employeeId, 'Assessment approved',
        `Your ${ec.cycle.name} assessment is fully approved — final score ${ec.finalScore ?? '-'}/100. Reports will be sent to Accounts after closure.`);
      this.notify(req.user.companyId, ec.reportingOfficerId, 'Assessment approved',
        `${ec.employee.firstName} ${ec.employee.lastName}'s ${ec.cycle.name} assessment completed the full approval chain.`);
    } else {
      const next = await this.prisma.performanceApprovalStep.findFirst({
        where: { employeeCycleId: ec.id, status: 'PENDING' },
        orderBy: { level: 'asc' },
      });
      if (next) {
        this.notify(req.user.companyId, next.approverId, 'Approval pending',
          `${ec.employee.firstName} ${ec.employee.lastName}'s ${ec.cycle.name} assessment awaits your approval as ${next.label} (before ${ec.cycle.approvalDeadline.toDateString()}).`);
      }
    }
    await audit(this.prisma, {
      companyId: req.user.companyId, actorId: req.user.sub, action: 'APPROVAL_OK',
      entity: 'PerformanceApprovalStep', entityId: stepId,
      oldValue: { status: 'PENDING' }, newValue: { level: step.level, label: step.label },
    });
    return { ok: true, status: 'APPROVED' };
  }
}
