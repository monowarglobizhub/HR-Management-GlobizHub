import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { effectiveDeadline, isAdminRole, monthLabel } from './performance.helpers';

/**
 * Report generation & distribution:
 *  - Accounts Report: final scores + performance-linked salary inputs
 *    (JSON or CSV) for salary processing after closure
 *  - Employee Report: individual summary (targets, self vs review, chain,
 *    queries, feedback) for print/share
 *  - Department-wise analytics for the cycle
 */
@Injectable()
export class PerformanceReportsService {
  constructor(private prisma: PrismaService) {}

  private csvEscape(v: unknown): string {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  /** Accounts staff = admin roles, or an employee whose custom role is ACCOUNTS. */
  private async canSeeAccounts(req: any): Promise<boolean> {
    if (isAdminRole(req.user.role)) return true;
    const me = await this.prisma.employee.findUnique({
      where: { id: req.user.sub },
      include: { customRole: { select: { name: true } } },
    });
    return !!me?.customRole?.name && me.customRole.name.toUpperCase() === 'ACCOUNTS';
  }

  async accountsReport(req: any, cycleId: string, format?: string) {
    if (!(await this.canSeeAccounts(req))) {
      throw new ForbiddenException('Accounts report is restricted to HR/Admin/Accounts');
    }
    const cycle = await this.prisma.performanceCycle.findFirst({ where: { id: cycleId, companyId: req.user.companyId } });
    if (!cycle) throw new NotFoundException('Performance cycle not found');

    const ecs = await this.prisma.performanceEmployeeCycle.findMany({
      where: { cycleId, status: { in: ['APPROVED', 'LOCKED'] } },
      include: {
        employee: {
          select: {
            employeeCode: true, firstName: true, lastName: true, email: true,
            designation: { select: { name: true } },
            department: { select: { name: true } },
            branch: { select: { name: true } },
          },
        },
      },
      orderBy: { finalScore: 'desc' },
    });

    const rows = ecs.map((ec) => ({
      employeeCode: ec.employee.employeeCode,
      name: `${ec.employee.firstName} ${ec.employee.lastName}`,
      designation: ec.employee.designation?.name ?? '',
      department: ec.employee.department?.name ?? '',
      branch: ec.employee.branch?.name ?? '',
      month: monthLabel(cycle.month, cycle.year),
      finalScore: ec.finalScore ?? null,
      finalRating: ec.finalRating ?? '',
      status: ec.status,
      approvedAt: ec.approvedAt?.toISOString().slice(0, 10) ?? '',
      lockedAt: ec.lockedAt?.toISOString().slice(0, 10) ?? '',
      salaryInputs: (ec.salaryInputs as Record<string, unknown>) ?? {},
      officerRemarks: ec.officerRemarks ?? '',
    }));

    if (format === 'csv') {
      const header = [
        'Employee Code', 'Name', 'Designation', 'Department', 'Branch', 'Cycle',
        'Final Score', 'Rating', 'Status', 'Approved On', 'Locked On',
        'Salary Inputs (JSON)', 'Officer Remarks',
      ];
      const lines = [header.join(',')];
      for (const r of rows) {
        lines.push([
          r.employeeCode, r.name, r.designation, r.department, r.branch, r.month,
          r.finalScore ?? '', r.finalRating, r.status, r.approvedAt, r.lockedAt,
          JSON.stringify(r.salaryInputs), r.officerRemarks,
        ].map((c) => this.csvEscape(c)).join(','));
      }
      return { format: 'csv', content: lines.join('\n'), filename: `accounts-report-${cycle.year}-${String(cycle.month).padStart(2, '0')}.csv` };
    }
    return { format: 'json', cycle: { id: cycle.id, name: cycle.name, forwardedToAccountsAt: cycle.forwardedToAccountsAt, lockedAt: cycle.lockedAt }, rows };
  }

  private async canSeeEmployeeReport(req: any, employeeId: string, reportingOfficerId?: string | null): Promise<boolean> {
    if (isAdminRole(req.user.role)) return true;
    if (req.user.sub === employeeId) return true;
    if (reportingOfficerId === req.user.sub) return true;
    const me = await this.prisma.employee.findUnique({
      where: { id: req.user.sub },
      include: { department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
    });
    if (!me) return false;
    const subject = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { reportingManagerId: true, departmentId: true, branchId: true, department: { select: { headId: true } }, branch: { select: { headEmployeeId: true } } },
    });
    if (!subject) return false;
    return (
      subject.reportingManagerId === req.user.sub ||
      subject.department?.headId === req.user.sub ||
      subject.branch?.headEmployeeId === req.user.sub
    );
  }

  async employeeReport(req: any, cycleId: string, employeeId: string) {
    const cycle = await this.prisma.performanceCycle.findFirst({ where: { id: cycleId, companyId: req.user.companyId } });
    if (!cycle) throw new NotFoundException('Performance cycle not found');
    const ec = await this.prisma.performanceEmployeeCycle.findUnique({
      where: { cycleId_employeeId: { cycleId, employeeId } },
      include: {
        employee: {
          select: {
            employeeCode: true, firstName: true, lastName: true, email: true, joiningDate: true,
            designation: { select: { name: true } },
            department: { select: { name: true } },
            branch: { select: { name: true } },
          },
        },
        reportingOfficer: { select: { firstName: true, lastName: true, designation: { select: { name: true } } } },
        targets: {
          orderBy: { createdAt: 'asc' },
          include: { reviewedBy: { select: { firstName: true, lastName: true } } },
        },
        approvals: { orderBy: { level: 'asc' }, include: { approver: { select: { firstName: true, lastName: true, designation: { select: { name: true } } } } } },
        queries: {
          include: { raisedBy: { select: { firstName: true, lastName: true } }, respondedBy: { select: { firstName: true, lastName: true } }, target: { select: { title: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ec) throw new NotFoundException('No performance record for this employee in the cycle');
    if (!(await this.canSeeEmployeeReport(req, employeeId, ec.reportingOfficerId))) {
      throw new ForbiddenException('You cannot view this employee report');
    }
    const ackDeadline = effectiveDeadline(ec, cycle, 'ACK');
    const selfDeadline = effectiveDeadline(ec, cycle, 'SELF');
    const reviewDeadline = effectiveDeadline(ec, cycle, 'REVIEW');
    return {
      cycle: {
        id: cycle.id, name: cycle.name, month: cycle.month, year: cycle.year, status: cycle.status,
        dates: {
          assignment: { start: cycle.assignmentStart, deadline: cycle.assignmentDeadline },
          acknowledgement: { deadline: ackDeadline },
          selfAssessment: { start: cycle.selfAssessmentStart, deadline: selfDeadline },
          review: { deadline: reviewDeadline },
          queries: { start: cycle.queryWindowStart, end: cycle.queryWindowEnd },
          approval: { deadline: cycle.approvalDeadline },
          closure: cycle.closureDate,
        },
      },
      employee: ec.employee,
      record: {
        status: ec.status, finalScore: ec.finalScore, finalRating: ec.finalRating,
        officerRemarks: ec.officerRemarks, salaryInputs: ec.salaryInputs,
        selfSubmittedAt: ec.selfSubmittedAt, reviewedAt: ec.reviewedAt,
        approvedAt: ec.approvedAt, lockedAt: ec.lockedAt,
        reportingOfficer: ec.reportingOfficer,
      },
      targets: ec.targets,
      approvals: ec.approvals,
      queries: ec.queries,
    };
  }

  async analytics(req: any, cycleId: string) {
    // v3.38.0 — company-wide scores are management data; any EMPLOYEE could
    // previously pull dept/branch analytics by id.
    if (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD', 'MANAGER'].includes(req.user?.role)) {
      throw new ForbiddenException('Analytics are restricted to managers and admins.');
    }

    const cycle = await this.prisma.performanceCycle.findFirst({ where: { id: cycleId, companyId: req.user.companyId } });
    if (!cycle) throw new NotFoundException('Performance cycle not found');
    const ecs = await this.prisma.performanceEmployeeCycle.findMany({
      where: { cycleId },
      include: {
        employee: { select: { department: { select: { name: true } }, branch: { select: { name: true } } } },
        targets: { select: { selfSubmittedAt: true, selfAchievementPct: true, reviewScore: true } },
      },
    });

    const group = (keyFn: (ec: (typeof ecs)[number]) => string | null) => {
      const map = new Map<string, { employees: number; assessed: number; approved: number; pending: number; scoreSum: number; scoreCount: number; selfPctSum: number; selfPctCount: number; onTime: number; submitted: number }>();
      for (const ec of ecs) {
        const key = keyFn(ec) ?? 'Unassigned';
        const g = map.get(key) ?? { employees: 0, assessed: 0, approved: 0, pending: 0, scoreSum: 0, scoreCount: 0, selfPctSum: 0, selfPctCount: 0, onTime: 0, submitted: 0 };
        g.employees += 1;
        if (['SELF_ASSESSED', 'UNDER_REVIEW', 'REVIEWED', 'APPROVED', 'LOCKED'].includes(ec.status)) g.assessed += 1;
        if (['APPROVED', 'LOCKED'].includes(ec.status)) g.approved += 1;
        else g.pending += 1;
        if (ec.finalScore !== null && ec.finalScore !== undefined) {
          g.scoreSum += ec.finalScore; g.scoreCount += 1;
        }
        for (const t of ec.targets) {
          if (t.selfAchievementPct !== null && t.selfAchievementPct !== undefined) {
            g.selfPctSum += t.selfAchievementPct; g.selfPctCount += 1;
          }
          if (t.selfSubmittedAt) {
            g.submitted += 1;
            if (t.selfSubmittedAt.getTime() <= effectiveDeadline(ec, cycle, 'SELF').getTime()) g.onTime += 1;
          }
        }
        map.set(key, g);
      }
      return [...map.entries()].map(([name, g]) => ({
        name,
        employees: g.employees,
        assessed: g.assessed,
        approved: g.approved,
        pending: g.pending,
        avgScore: g.scoreCount ? Math.round((g.scoreSum / g.scoreCount) * 100) / 100 : null,
        avgSelfAchievement: g.selfPctCount ? Math.round((g.selfPctSum / g.selfPctCount) * 100) / 100 : null,
        onTimeRate: g.submitted ? Math.round((g.onTime / g.submitted) * 1000) / 10 : null,
      }));
    };

    return {
      cycle: { id: cycle.id, name: cycle.name, status: cycle.status },
      totals: {
        employees: ecs.length,
        assessed: ecs.filter((e) => ['SELF_ASSESSED', 'UNDER_REVIEW', 'REVIEWED', 'APPROVED', 'LOCKED'].includes(e.status)).length,
        approved: ecs.filter((e) => ['APPROVED', 'LOCKED'].includes(e.status)).length,
        awaitingApproval: ecs.filter((e) => e.status === 'REVIEWED').length,
        avgScore: (() => {
          const scored = ecs.filter((e) => e.finalScore !== null && e.finalScore !== undefined);
          return scored.length ? Math.round((scored.reduce((s, e) => s + (e.finalScore ?? 0), 0) / scored.length) * 100) / 100 : null;
        })(),
      },
      byDepartment: group((ec) => ec.employee.department?.name ?? null),
      byBranch: group((ec) => ec.employee.branch?.name ?? null),
    };
  }
}
