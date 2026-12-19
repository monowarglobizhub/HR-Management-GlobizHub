import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';
import { effectiveDeadline } from './performance.helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Automated reminders for the monthly performance workflow — runs daily at
 * 09:00. Reminders are deduped per recipient per day (title = dedupe key).
 */
@Injectable()
export class PerformanceCronService {
  private readonly logger = new Logger(PerformanceCronService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
  ) {}

  private daysUntil(date: Date, now: Date) {
    return Math.ceil((date.getTime() - now.getTime()) / DAY_MS);
  }

  private async remindOnce(companyId: string, employeeId: string | null | undefined, title: string, message: string, todayStart: Date) {
    if (!employeeId) return;
    try {
      const exists = await this.prisma.notification.findFirst({
        where: { userId: employeeId, title, createdAt: { gte: todayStart } },
        select: { id: true },
      });
      if (exists) return;
      await this.notifications.sendInternalNotification(companyId, employeeId, title, message, 'PERFORMANCE');
    } catch {
      // best-effort
    }
  }

  @Cron('0 9 * * *', { timeZone: 'Asia/Kolkata' })
  async sendPerformanceReminders() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    try {
      const cycles = await this.prisma.performanceCycle.findMany({ where: { status: 'ACTIVE' } });
      for (const cycle of cycles) {
        const ecs = await this.prisma.performanceEmployeeCycle.findMany({
          where: { cycleId: cycle.id, employee: { employmentStatus: 'ACTIVE' } },
          include: { employee: { select: { id: true, firstName: true, lastName: true } } },
        });
        for (const ec of ecs) {
          const who = `${ec.employee.firstName} ${ec.employee.lastName}`;
          const ackDue = effectiveDeadline(ec, cycle, 'ACK');
          const selfDue = effectiveDeadline(ec, cycle, 'SELF');
          const reviewDue = effectiveDeadline(ec, cycle, 'REVIEW');

          if (ec.status === 'PENDING_ACKNOWLEDGEMENT') {
            const d = this.daysUntil(ackDue, now);
            if (d >= 0 && d <= 3) {
              await this.remindOnce(cycle.companyId, ec.employeeId, 'Targets awaiting acknowledgement',
                `${cycle.name}: acknowledge your ${await this.targetCount(ec.id)} assigned target(s) — due ${ackDue.toDateString()}${d === 0 ? ' (today!)' : ` (in ${d} day(s))`}.`,
                todayStart);
            } else if (d < 0) {
              await this.remindOnce(cycle.companyId, ec.reportingOfficerId, 'Acknowledgement overdue',
                `${who} has not acknowledged their ${cycle.name} targets (deadline ${ackDue.toDateString()} was missed).`,
                todayStart);
            }
          }

          if (ec.status === 'SELF_ASSESSMENT_PENDING') {
            const d = this.daysUntil(selfDue, now);
            if (d >= 0 && d <= 3) {
              await this.remindOnce(cycle.companyId, ec.employeeId, 'Self-assessment due soon',
                `${cycle.name}: submit your self-assessment against every target — due ${selfDue.toDateString()}${d === 0 ? ' (today!)' : ` (in ${d} day(s))`}.`,
                todayStart);
            }
          }

          if (ec.status === 'SELF_ASSESSED') {
            const d = this.daysUntil(reviewDue, now);
            if (d >= 0 && d <= 3) {
              await this.remindOnce(cycle.companyId, ec.reportingOfficerId, 'Review pending',
                `${who}'s ${cycle.name} self-assessment is waiting for your review — due ${reviewDue.toDateString()}${d === 0 ? ' (today!)' : ` (in ${d} day(s))`}.`,
                todayStart);
            } else if (d < 0) {
              await this.remindOnce(cycle.companyId, ec.reportingOfficerId, 'Review overdue',
                `${who}'s ${cycle.name} review passed its deadline (${reviewDue.toDateString()}) — please complete it or ask HR for an extension.`,
                todayStart);
            }
          }

          if (ec.status === 'REVIEWED') {
            const pendingSteps = await this.prisma.performanceApprovalStep.findMany({
              where: { employeeCycleId: ec.id, status: 'PENDING' },
              orderBy: { level: 'asc' },
            });
            const first = pendingSteps[0];
            const d = this.daysUntil(cycle.approvalDeadline, now);
            for (const s of pendingSteps) {
              const target = d < 0 || (first && s.level === first.level) ? s.approverId : null;
              if (!target) continue;
              const label = d < 0
                ? `OVERDUE: approval pending as ${s.label} (${who}, ${cycle.name})`
                : `Approval pending as ${s.label}`;
              await this.remindOnce(cycle.companyId, target, label,
                d < 0
                  ? `${who}'s ${cycle.name} assessment awaits your approval as ${s.label} — the cycle approval deadline (${cycle.approvalDeadline.toDateString()}) has passed.`
                  : `${who}'s ${cycle.name} assessment awaits your approval as ${s.label} — due by ${cycle.approvalDeadline.toDateString()}${d <= 3 ? ` (in ${d} day(s))` : ''}.`,
                todayStart);
            }
          }
        }
      }
    } catch (err) {
      this.logger.warn(`performance reminders failed: ${err?.message ?? err}`);
    }
  }

  private async targetCount(employeeCycleId: string): Promise<number> {
    return this.prisma.performanceTarget.count({ where: { employeeCycleId } });
  }
}
