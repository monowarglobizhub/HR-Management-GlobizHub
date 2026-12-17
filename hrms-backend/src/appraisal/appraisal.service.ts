import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { EmailService } from '../email/email.service';

const ADMIN_ROLES = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'];
const MANAGER_ROLES = [...ADMIN_ROLES, 'MANAGER'];

const REVIEW_INCLUDE = {
  employee: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      employeeCode: true,
      profilePhoto: true,
      designation: { select: { name: true } },
      // v3.9.9: branch context for review lists
      department: { select: { name: true, branch: { select: { id: true, name: true } } } },
    },
  },
  manager: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
    },
  },
  outcomes: true,
};

/**
 * Appraisal / Performance management:
 *  - cycles (draft -> active -> review -> completed)
 *  - goals/KRAs with weights and progress
 *  - self review -> manager review -> HR finalize -> employee acknowledge
 *  - 360 peer feedback (optional anonymity)
 *  - outcomes: salary revision, promotion, training, bonus, PIP
 */
@Injectable()
export class AppraisalService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
    private email: EmailService,
  ) {}

  private isAdmin(req: any) {
    return ADMIN_ROLES.includes(req.user.role);
  }

  private isManagerOrAbove(req: any) {
    return MANAGER_ROLES.includes(req.user.role);
  }

  private nameOf(e: { firstName: string; lastName: string }) {
    return `${e.firstName} ${e.lastName}`.trim();
  }

  private async notify(companyId: string, employeeId: string, title: string, message: string) {
    try {
      // Deep-link to the monthly targets self-service page (v3.9.7)
      await this.notifications.sendInternalNotification(
        companyId, employeeId, title, message, 'SYSTEM', '/workspace/performance-monthly',
      );
    } catch {
      // best-effort
    }
  }

  /** Send the APPRAISAL_REVIEW_REQUESTED email to a reviewer (best-effort). */
  private async emailReviewer(params: {
    companyId: string;
    to: string;
    employeeName: string;
    cycleName: string;
    reviewerName: string;
    role: string;
    dueDate?: string;
  }) {
    try {
      await this.email.sendCompanyTemplate({
        companyId: params.companyId,
        key: 'APPRAISAL_REVIEW_REQUESTED',
        to: params.to,
        vars: {
          employeeName: params.employeeName,
          cycleName: params.cycleName,
          reviewerName: params.reviewerName,
          role: params.role,
          dueDate: params.dueDate || 'At your earliest convenience',
          reviewUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/workspace/appraisal`,
        },
      });
    } catch {
      // best-effort
    }
  }

  // ============ cycles ============

  listCycles(req: any) {
    return this.prisma.appraisalCycle.findMany({
      where: { companyId: req.user.companyId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { reviews: true, goals: true, feedbacks: true } },
      },
    });
  }

  async createCycle(
    req: any,
    data: {
      name: string;
      description?: string;
      periodStart: string;
      periodEnd: string;
      selfReviewDue?: string;
      managerReviewDue?: string;
    },
  ) {
    if (!data.name?.trim()) throw new BadRequestException('Cycle name is required');
    const start = new Date(data.periodStart);
    const end = new Date(data.periodEnd);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
      throw new BadRequestException('Period end must be after period start');
    }
    const dup = await this.prisma.appraisalCycle.findFirst({
      where: { companyId: req.user.companyId, name: { equals: data.name.trim(), mode: 'insensitive' } },
    });
    if (dup) throw new BadRequestException('A cycle with this name already exists');
    return this.prisma.appraisalCycle.create({
      data: {
        companyId: req.user.companyId,
        name: data.name.trim(),
        description: data.description?.trim() || null,
        periodStart: start,
        periodEnd: end,
        selfReviewDue: data.selfReviewDue ? new Date(data.selfReviewDue) : null,
        managerReviewDue: data.managerReviewDue ? new Date(data.managerReviewDue) : null,
        createdBy: req.user.sub,
      },
    });
  }

  async updateCycle(req: any, id: string, data: any) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    const patch: any = {};
    for (const key of ['name', 'description']) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    for (const key of ['periodStart', 'periodEnd', 'selfReviewDue', 'managerReviewDue']) {
      if (data[key] !== undefined && data[key] !== null) {
        const d = new Date(data[key]);
        if (isNaN(d.getTime())) throw new BadRequestException(`Invalid ${key}`);
        patch[key] = d;
      }
    }
    return this.prisma.appraisalCycle.update({ where: { id }, data: patch });
  }

  async activateCycle(req: any, id: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    if (cycle.status !== 'DRAFT') {
      throw new BadRequestException(`Cycle is already ${cycle.status}`);
    }
    const employees = await this.prisma.employee.findMany({
      where: { companyId: req.user.companyId, employmentStatus: 'ACTIVE' },
      select: { id: true, reportingManagerId: true, firstName: true, lastName: true },
    });
    await this.prisma.$transaction([
      this.prisma.appraisalReview.createMany({
        data: employees.map((e) => ({
          companyId: req.user.companyId,
          cycleId: id,
          employeeId: e.id,
          managerId: e.reportingManagerId || null,
          status: 'PENDING',
        })),
        skipDuplicates: true,
      }),
      this.prisma.appraisalCycle.update({ where: { id }, data: { status: 'ACTIVE' } }),
    ]);
    // Notify everyone (best-effort, fire-and-forget)
    for (const e of employees) {
      this.notify(req.user.companyId, e.id, 'Performance review open', `The appraisal cycle "${cycle.name}" is now open. Add your goals and submit your self review.`);
    }
    return { ok: true, reviewsCreated: employees.length };
  }

  async transitionCycle(req: any, id: string, action: 'REVIEW' | 'COMPLETED' | 'CANCELLED') {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    const allowed: Record<string, string[]> = {
      REVIEW: ['ACTIVE'],
      COMPLETED: ['ACTIVE', 'REVIEW'],
      CANCELLED: ['DRAFT', 'ACTIVE', 'REVIEW'],
    };
    if (!allowed[action]?.includes(cycle.status)) {
      throw new BadRequestException(`Cannot move cycle from ${cycle.status} to ${action}`);
    }
    await this.prisma.appraisalCycle.update({ where: { id }, data: { status: action } });
    return { ok: true };
  }

  async deleteCycle(req: any, id: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    if (cycle.status !== 'DRAFT' && cycle.status !== 'CANCELLED') {
      throw new BadRequestException('Only draft or cancelled cycles can be deleted');
    }
    await this.prisma.appraisalCycle.delete({ where: { id } });
    return { ok: true };
  }

  // ============ goals ============

  async listGoals(req: any, cycleId: string, employeeId?: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');

    const targetId = employeeId || req.user.sub;
    if (targetId !== req.user.sub && !this.isManagerOrAbove(req)) {
      // allow a manager to view goals of direct reports; HR sees all
      const isReport = await this.prisma.employee.findFirst({
        where: {
          id: targetId,
          companyId: req.user.companyId,
          reportingManagerId: req.user.sub,
        },
      });
      if (!isReport) throw new ForbiddenException('Not allowed to view these goals');
    }

    const goals = await this.prisma.appraisalGoal.findMany({
      where: { cycleId, employeeId: targetId },
      orderBy: { createdAt: 'asc' },
    });
    const totalWeight = goals.reduce((sum, g) => sum + (g.weight || 0), 0);
    return { goals, totalWeight };
  }

  async createGoal(
    req: any,
    cycleId: string,
    data: {
      employeeId?: string;
      title: string;
      kra?: string;
      description?: string;
      weight?: number;
      target?: string;
      dueDate?: string;
    },
  ) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    if (!['DRAFT', 'ACTIVE'].includes(cycle.status)) {
      throw new BadRequestException('Goals can only be added while the cycle is draft or active');
    }
    const targetId = data.employeeId || req.user.sub;
    if (targetId !== req.user.sub && !this.isManagerOrAbove(req)) {
      throw new ForbiddenException('Only managers and HR can set goals for others');
    }
    const employee = await this.prisma.employee.findFirst({
      where: { id: targetId, companyId: req.user.companyId },
      select: { id: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    const goal = await this.prisma.appraisalGoal.create({
      data: {
        companyId: req.user.companyId,
        cycleId,
        employeeId: targetId,
        title: data.title.trim(),
        kra: data.kra?.trim() || null,
        description: data.description?.trim() || null,
        weight: Math.min(Math.max(Number.isFinite(Number(data.weight)) ? Math.max(0, Math.min(100, Number(data.weight))) : 20, 0), 100),
        target: data.target?.trim() || null,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        status: 'DRAFT',
      },
    });

    if (targetId !== req.user.sub) {
      this.notify(req.user.companyId, targetId, 'New goal assigned', `A new goal "${goal.title}" was added for cycle "${cycle.name}".`);
    }
    return goal;
  }

  // v3.38.0 — helper
  private async assertCycleOpenForGoals(cycleId: string) {
    const cycle = await this.prisma.appraisalCycle.findUnique({
      where: { id: cycleId },
      select: { status: true },
    });
    if (cycle && !['DRAFT', 'ACTIVE'].includes(cycle.status)) {
      throw new ForbiddenException(
        'This appraisal cycle is closed — goals can no longer be edited.',
      );
    }
  }

  async updateGoal(req: any, goalId: string, data: any) {
    const goal = await this.prisma.appraisalGoal.findFirst({
      where: { id: goalId, companyId: req.user.companyId },
      include: {
        cycle: true,
        employee: { select: { id: true, reportingManagerId: true } },
      },
    });
    if (!goal) throw new NotFoundException('Goal not found');

    const isOwner = goal.employeeId === req.user.sub;
    const isManagerOf = goal.employee?.reportingManagerId === req.user.sub;
    const admin = this.isManagerOrAbove(req);
    if (!isOwner && !admin && !isManagerOf) {
      throw new ForbiddenException('Not allowed to update this goal');
    }

    const patch: any = {};
    // owner-editable fields (while cycle active)
    if (isOwner || admin) {
      for (const key of ['title', 'kra', 'description', 'target']) {
        if (data[key] !== undefined) patch[key] = data[key];
      }
      if (data.weight !== undefined) {
        patch.weight = Math.min(Math.max(Number(data.weight) || 20, 0), 100);
      }
      if (data.progress !== undefined) {
        patch.progress = Math.min(Math.max(Number(data.progress) || 0, 0), 100);
      }
      if (data.achieved !== undefined) patch.achieved = data.achieved;
      if (data.dueDate !== undefined)
        patch.dueDate = data.dueDate ? new Date(data.dueDate) : null;
      if (data.status !== undefined) {
        if (!['DRAFT', 'ACTIVE', 'COMPLETED', 'DEFERRED'].includes(data.status)) {
          throw new BadRequestException('Invalid goal status');
        }
        patch.status = data.status;
        if (data.status === 'ACTIVE' && goal.status === 'DRAFT') patch.approvedAt = null;
      }
    }
    // manager commentary
    if ((admin || isManagerOf) && data.managerComments !== undefined) {
      patch.managerComments = data.managerComments;
    }
    if ((admin || isManagerOf) && data.approve === true) {
      patch.status = 'ACTIVE';
      patch.approvedAt = new Date();
    }
    return this.prisma.appraisalGoal.update({ where: { id: goalId }, data: patch });
  }

  async deleteGoal(req: any, goalId: string) {
    const goal = await this.prisma.appraisalGoal.findFirst({
      where: { id: goalId, companyId: req.user.companyId },
      include: { cycle: true },
    });
    if (!goal) throw new NotFoundException('Goal not found');
    const canDelete =
      goal.employeeId === req.user.sub || this.isManagerOrAbove(req);
    if (!canDelete) throw new ForbiddenException('Not allowed');
    await this.prisma.appraisalGoal.delete({ where: { id: goalId } });
    return { ok: true };
  }

  // ============ reviews ============

  async listReviews(req: any, cycleId: string, status?: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');

    const where: any = { cycleId };
    if (status) where.status = status;

    if (this.isAdmin(req)) {
      // all reviews
    } else if (req.user.role === 'MANAGER') {
      const reports = await this.prisma.employee.findMany({
        where: { companyId: req.user.companyId, reportingManagerId: req.user.sub },
        select: { id: true },
      });
      where.employeeId = { in: reports.map((r) => r.id) };
    } else {
      throw new ForbiddenException('Not allowed to view the review console');
    }

    const reviews = await this.prisma.appraisalReview.findMany({
      where,
      include: REVIEW_INCLUDE,
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
    return reviews;
  }

  async myReview(req: any, cycleId: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    const review = await this.prisma.appraisalReview.findUnique({
      where: { cycleId_employeeId: { cycleId, employeeId: req.user.sub } },
      include: REVIEW_INCLUDE,
    });
    const goals = await this.prisma.appraisalGoal.findMany({
      where: { cycleId, employeeId: req.user.sub },
      orderBy: { createdAt: 'asc' },
    });
    // feedback about me (aggregate; anonymous entries are not identified)
    const feedbacks = await this.prisma.appraisalFeedback.findMany({
      where: { cycleId, aboutEmployeeId: req.user.sub },
      orderBy: { createdAt: 'desc' },
    });
    const feedbackSummary = {
      count: feedbacks.length,
      averageRating: feedbacks.length
        ? Math.round((feedbacks.reduce((s, f) => s + f.rating, 0) / feedbacks.length) * 10) / 10
        : null,
      items: feedbacks.map((f) => ({
        id: f.id,
        rating: f.rating,
        strengths: f.strengths,
        improvements: f.improvements,
        comment: f.comment,
        anonymous: f.anonymous,
        fromName: f.anonymous ? 'Anonymous peer' : undefined,
        createdAt: f.createdAt,
      })),
    };
    return { cycle, review, goals, feedback: feedbackSummary };
  }

  async submitSelfReview(
    req: any,
    reviewId: string,
    data: { selfRating: number; selfComments?: string },
  ) {
    const review = await this.prisma.appraisalReview.findFirst({
      where: { id: reviewId, companyId: req.user.companyId },
      include: {
        cycle: true,
        employee: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!review) throw new NotFoundException('Review not found');
    if (review.employeeId !== req.user.sub) {
      throw new ForbiddenException('You can only submit your own self review');
    }
    if (!['ACTIVE', 'REVIEW'].includes(review.cycle.status)) {
      throw new BadRequestException('Cycle is not open for self reviews');
    }
    if (['MANAGER_REVIEWED', 'ACKNOWLEDGED'].includes(review.status)) {
      throw new BadRequestException('Self review already submitted and processed');
    }
    const rating = Number(data.selfRating);
    if (!(rating >= 1 && rating <= 5)) {
      throw new BadRequestException('Self rating must be between 1 and 5');
    }
    const updated = await this.prisma.appraisalReview.update({
      where: { id: reviewId },
      data: {
        selfRating: rating,
        selfComments: data.selfComments?.trim() || null,
        selfSubmittedAt: new Date(),
        status: 'SELF_SUBMITTED',
      },
      include: REVIEW_INCLUDE,
    });
    if (review.managerId) {
      this.notify(req.user.companyId, review.managerId, 'Self review submitted', `${this.nameOf(review.employee as any)} submitted their self review for "${review.cycle.name}".`);
      const manager = await this.prisma.employee.findUnique({
        where: { id: review.managerId },
        select: { email: true, firstName: true, lastName: true },
      });
      if (manager && manager.email) {
        await this.emailReviewer({
          companyId: req.user.companyId,
          to: manager.email,
          employeeName: this.nameOf(review.employee as any),
          cycleName: review.cycle.name,
          reviewerName: `${manager.firstName} ${manager.lastName}`.trim(),
          role: 'Manager review',
        });
      }
    }
    return updated;
  }

  async submitManagerReview(
    req: any,
    reviewId: string,
    data: { managerRating: number; managerComments?: string },
  ) {
    const review = await this.prisma.appraisalReview.findFirst({
      where: { id: reviewId, companyId: req.user.companyId },
      include: { cycle: true },
    });
    if (!review) throw new NotFoundException('Review not found');
    const allowed =
      this.isAdmin(req) ||
      (req.user.role === 'MANAGER' && review.managerId === req.user.sub);
    if (!allowed) throw new ForbiddenException('Not allowed to review this employee');
    if (!['ACTIVE', 'REVIEW'].includes(review.cycle.status)) {
      throw new BadRequestException('Cycle is not open for manager reviews');
    }
    if (review.status === 'PENDING') {
      throw new BadRequestException('Employee has not submitted their self review yet');
    }
    if (['MANAGER_REVIEWED', 'ACKNOWLEDGED'].includes(review.status)) {
      throw new BadRequestException('Manager review already submitted');
    }
    const rating = Number(data.managerRating);
    if (!(rating >= 1 && rating <= 5)) {
      throw new BadRequestException('Manager rating must be between 1 and 5');
    }
    const updated = await this.prisma.appraisalReview.update({
      where: { id: reviewId },
      data: {
        managerRating: rating,
        managerComments: data.managerComments?.trim() || null,
        managerReviewedAt: new Date(),
        status: 'MANAGER_REVIEWED',
      },
      include: REVIEW_INCLUDE,
    });
    this.notify(req.user.companyId, review.employeeId, 'Manager review completed', `Your manager review for "${review.cycle.name}" is ready. Please acknowledge it.`);
    const reviewedEmployee = await this.prisma.employee.findUnique({
      where: { id: review.employeeId },
      select: { email: true, firstName: true, lastName: true },
    });
    if (reviewedEmployee && reviewedEmployee.email) {
      await this.emailReviewer({
        companyId: req.user.companyId,
        to: reviewedEmployee.email,
        employeeName: `${reviewedEmployee.firstName} ${reviewedEmployee.lastName}`.trim(),
        cycleName: review.cycle.name,
        reviewerName: `${reviewedEmployee.firstName} ${reviewedEmployee.lastName}`.trim(),
        role: 'Acknowledgement needed',
      });
    }
    return updated;
  }

  async finalizeReview(
    req: any,
    reviewId: string,
    data: { finalRating: number; finalComments?: string },
  ) {
    if (!this.isAdmin(req)) throw new ForbiddenException('Only HR and admins can finalize reviews');
    const review = await this.prisma.appraisalReview.findFirst({
      where: { id: reviewId, companyId: req.user.companyId },
      include: { cycle: true },
    });
    if (!review) throw new NotFoundException('Review not found');
    const rating = Number(data.finalRating);
    if (!(rating >= 1 && rating <= 5)) {
      throw new BadRequestException('Final rating must be between 1 and 5');
    }
    const finalized = await this.prisma.appraisalReview.update({
      where: { id: reviewId },
      data: { finalRating: rating, finalComments: data.finalComments?.trim() || null },
      include: REVIEW_INCLUDE,
    });
    // release email to the employee (best-effort)
    try {
      const emp = await this.prisma.employee.findUnique({
        where: { id: review.employeeId },
        select: { email: true, firstName: true, lastName: true },
      });
      if (emp && emp.email) {
        await this.email.sendCompanyTemplate({
          companyId: req.user.companyId,
          key: 'APPRAISAL_COMPLETED',
          to: emp.email,
          vars: {
            employeeName: `${emp.firstName} ${emp.lastName}`.trim(),
            cycleName: review.cycle.name,
            overallRating: `${rating.toFixed(1)} / 5`,
            outcomeSummary: data.finalComments?.trim() || 'See your full appraisal report for details.',
            resultUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/workspace/appraisal`,
          },
        });
      }
    } catch {
      // best-effort
    }
    return finalized;
  }

  async acknowledgeReview(req: any, reviewId: string, data: { comment?: string }) {
    const review = await this.prisma.appraisalReview.findFirst({
      where: { id: reviewId, companyId: req.user.companyId },
    });
    if (!review) throw new NotFoundException('Review not found');
    if (review.employeeId !== req.user.sub) {
      throw new ForbiddenException('Only the reviewed employee can acknowledge');
    }
    if (review.status !== 'MANAGER_REVIEWED') {
      throw new BadRequestException('Review is not awaiting acknowledgement');
    }
    return this.prisma.appraisalReview.update({
      where: { id: reviewId },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedAt: new Date(),
        acknowledgementComment: data.comment?.trim() || null,
      },
      include: REVIEW_INCLUDE,
    });
  }

  // ============ 360 feedback ============

  async submitFeedback(
    req: any,
    cycleId: string,
    data: {
      aboutEmployeeId: string;
      rating: number;
      strengths?: string;
      improvements?: string;
      comment?: string;
      anonymous?: boolean;
    },
  ) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    if (!['ACTIVE', 'REVIEW'].includes(cycle.status)) {
      throw new BadRequestException('Feedback can only be given while the cycle is open');
    }
    if (data.aboutEmployeeId === req.user.sub) {
      throw new BadRequestException('You cannot submit feedback about yourself');
    }
    const about = await this.prisma.employee.findFirst({
      where: { id: data.aboutEmployeeId, companyId: req.user.companyId },
    });
    if (!about) throw new NotFoundException('Employee not found');
    const rating = Number(data.rating);
    if (!(rating >= 1 && rating <= 5)) {
      throw new BadRequestException('Feedback rating must be between 1 and 5');
    }
    const dup = await this.prisma.appraisalFeedback.findUnique({
      where: {
        cycleId_aboutEmployeeId_fromEmployeeId: {
          cycleId,
          aboutEmployeeId: data.aboutEmployeeId,
          fromEmployeeId: req.user.sub,
        },
      },
    });
    if (dup) throw new BadRequestException('You have already submitted feedback for this employee in this cycle');

    const feedback = await this.prisma.appraisalFeedback.create({
      data: {
        companyId: req.user.companyId,
        cycleId,
        aboutEmployeeId: data.aboutEmployeeId,
        fromEmployeeId: req.user.sub,
        rating,
        strengths: data.strengths?.trim() || null,
        improvements: data.improvements?.trim() || null,
        comment: data.comment?.trim() || null,
        anonymous: data.anonymous === true,
      },
    });
    this.notify(req.user.companyId, data.aboutEmployeeId, 'New peer feedback', `You received peer feedback in cycle "${cycle.name}".`);
    return { id: feedback.id, rating: feedback.rating };
  }

  async listFeedback(req: any, cycleId: string, employeeId: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');

    const feedbacks = await this.prisma.appraisalFeedback.findMany({
      where: { cycleId, aboutEmployeeId: employeeId },
      include: {
        fromEmployee: {
          select: { id: true, firstName: true, lastName: true, designation: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const canIdentify = this.isAdmin(req);
    const items = feedbacks.map((f) => ({
      id: f.id,
      rating: f.rating,
      strengths: f.strengths,
      improvements: f.improvements,
      comment: f.comment,
      anonymous: f.anonymous,
      from: f.anonymous && !canIdentify
        ? { name: 'Anonymous peer' }
        : {
            name: this.nameOf(f.fromEmployee),
            designation: f.fromEmployee.designation?.name || null,
          },
      createdAt: f.createdAt,
    }));
    const average = feedbacks.length
      ? Math.round((feedbacks.reduce((s, f) => s + f.rating, 0) / feedbacks.length) * 10) / 10
      : null;
    return { count: feedbacks.length, averageRating: average, items };
  }

  async feedbackTargets(req: any, cycleId: string, q?: string) {
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    const where: any = {
      companyId: req.user.companyId,
      id: { not: req.user.sub },
      employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] },
    };
    if (q?.trim()) {
      const term = q.trim();
      where.OR = [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
      ];
    }
    const employees = await this.prisma.employee.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        designation: { select: { name: true } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 300,
    });
    const given = await this.prisma.appraisalFeedback.findMany({
      where: { cycleId, fromEmployeeId: req.user.sub },
      select: { aboutEmployeeId: true },
    });
    const givenSet = new Set(given.map((g) => g.aboutEmployeeId));
    return employees.map((e) => ({
      ...e,
      name: this.nameOf(e),
      feedbackGiven: givenSet.has(e.id),
    }));
  }

  // ============ outcomes ============

  async addOutcome(
    req: any,
    reviewId: string,
    data: {
      type: string;
      description?: string;
      revisionPercent?: number;
      newDesignation?: string;
      effectiveDate?: string;
      trainingProgramId?: string;
      bonusAmount?: number;
    },
  ) {
    if (!this.isAdmin(req)) throw new ForbiddenException('Only HR and admins can record outcomes');
    const review = await this.prisma.appraisalReview.findFirst({
      where: { id: reviewId, companyId: req.user.companyId },
    });
    if (!review) throw new NotFoundException('Review not found');
    const types = ['SALARY_REVISION', 'PROMOTION', 'TRAINING', 'BONUS', 'PIP'];
    if (!types.includes(data.type)) throw new BadRequestException('Invalid outcome type');
    const outcome = await this.prisma.appraisalOutcome.create({
      data: {
        companyId: req.user.companyId,
        reviewId,
        type: data.type as any,
        description: data.description?.trim() || null,
        revisionPercent: data.revisionPercent != null ? Number(data.revisionPercent) : null,
        newDesignation: data.newDesignation?.trim() || null,
        effectiveDate: data.effectiveDate ? new Date(data.effectiveDate) : null,
        trainingProgramId: data.trainingProgramId || null,
        bonusAmount: data.bonusAmount != null ? Number(data.bonusAmount) : null,
        recordedBy: req.user.sub,
      },
    });
    this.notify(req.user.companyId, review.employeeId, 'Appraisal outcome recorded', `An outcome (${data.type.replace('_', ' ').toLowerCase()}) was recorded for your review. HR will share the details.`);
    return outcome;
  }

  async updateOutcome(req: any, outcomeId: string, data: { status?: string; description?: string }) {
    if (!this.isAdmin(req)) throw new ForbiddenException('Only HR and admins can update outcomes');
    const outcome = await this.prisma.appraisalOutcome.findFirst({
      where: { id: outcomeId, companyId: req.user.companyId },
    });
    if (!outcome) throw new NotFoundException('Outcome not found');
    if (data.status && !['PROPOSED', 'APPROVED', 'IMPLEMENTED', 'REJECTED'].includes(data.status)) {
      throw new BadRequestException('Invalid outcome status');
    }
    return this.prisma.appraisalOutcome.update({
      where: { id: outcomeId },
      data: {
        status: (data.status || outcome.status) as any,
        description: data.description !== undefined ? data.description : outcome.description,
      },
    });
  }

  async listOutcomes(req: any, cycleId: string) {
    if (!this.isAdmin(req)) throw new ForbiddenException('Only HR and admins can view all outcomes');
    return this.prisma.appraisalOutcome.findMany({
      where: { companyId: req.user.companyId, review: { cycleId } },
      include: {
        review: {
          select: {
            id: true,
            finalRating: true,
            employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ============ stats ============

  async cycleStats(req: any, cycleId: string) {
    if (!this.isManagerOrAbove(req)) throw new ForbiddenException('Not allowed');
    const cycle = await this.prisma.appraisalCycle.findFirst({
      where: { id: cycleId, companyId: req.user.companyId },
    });
    if (!cycle) throw new NotFoundException('Cycle not found');
    const reviews = await this.prisma.appraisalReview.findMany({
      where: { cycleId },
      select: { status: true, managerRating: true, finalRating: true },
    });
    const byStatus = reviews.reduce((acc: any, r) => {
      acc[r.status] = (acc[r.status] || 0) + 1;
      return acc;
    }, {});
    const rated = reviews.filter((r) => r.managerRating != null);
    const final = reviews.filter((r) => r.finalRating != null);
    const avg = (arr: number[]) =>
      arr.length ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10 : null;
    const distribution = [1, 2, 3, 4, 5].map((star) => ({
      rating: star,
      count: rated.filter((r) => Math.round(r.managerRating!) === star).length,
    }));
    return {
      totalReviews: reviews.length,
      byStatus,
      completionRate: reviews.length
        ? Math.round(
            ((byStatus.MANAGER_REVIEWED || 0) + (byStatus.ACKNOWLEDGED || 0)) * 100 / reviews.length,
          )
        : 0,
      averageManagerRating: avg(rated.map((r) => r.managerRating!) as number[]),
      averageFinalRating: avg(final.map((r) => r.finalRating!) as number[]),
      distribution,
    };
  }
}
