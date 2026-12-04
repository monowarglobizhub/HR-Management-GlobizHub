import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const ADMIN_ROLES = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'];
export const MANAGER_ROLES = [...ADMIN_ROLES, 'MANAGER'];

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Deadline for one operation: per-employee override wins over cycle default. */
export function effectiveDeadline(
  ec: {
    acknowledgementDeadlineOverride?: Date | null;
    selfAssessmentDeadlineOverride?: Date | null;
    officerReviewDeadlineOverride?: Date | null;
  },
  cycle: {
    acknowledgementDeadline: Date;
    selfAssessmentDeadline: Date;
    officerReviewDeadline: Date;
  },
  kind: 'ACK' | 'SELF' | 'REVIEW',
): Date {
  if (kind === 'ACK') return ec.acknowledgementDeadlineOverride ?? cycle.acknowledgementDeadline;
  if (kind === 'SELF') return ec.selfAssessmentDeadlineOverride ?? cycle.selfAssessmentDeadline;
  return ec.officerReviewDeadlineOverride ?? cycle.officerReviewDeadline;
}

/** Performance band for a weighted 0-100 score. */
export function ratingFor(score: number): string {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 50) return 'C';
  return 'D';
}

export function toDate(value: unknown, field: string): Date {
  const d = new Date(value as string);
  if (isNaN(d.getTime())) throw new BadRequestException(`Invalid date for ${field}`);
  return d;
}

function badReq(field: string): never {
  throw new BadRequestException(`${field} is required`);
}

/** Parse + validate the ten per-operation dates of a cycle. */
export function parseCycleDates(data: Record<string, unknown>) {
  const keys = [
    'assignmentStart', 'assignmentDeadline', 'acknowledgementDeadline',
    'selfAssessmentStart', 'selfAssessmentDeadline', 'officerReviewDeadline',
    'queryWindowStart', 'queryWindowEnd', 'approvalDeadline', 'closureDate',
  ] as const;
  const dates = {} as Record<(typeof keys)[number], Date>;
  for (const k of keys) {
    if (!data[k]) badReq(k);
    dates[k] = toDate(data[k], k);
  }
  for (let i = 1; i < keys.length; i++) {
    if (dates[keys[i]].getTime() < dates[keys[i - 1]].getTime()) {
      throw new BadRequestException(
        `${keys[i]} must be on or after ${keys[i - 1]} — every operation keeps its own date, in workflow order`,
      );
    }
  }
  return dates;
}

export async function audit(prisma: PrismaService, entry: {
  companyId: string;
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  newValue?: unknown;
  oldValue?: unknown;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        companyId: entry.companyId,
        actorId: entry.actorId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        newValue: (entry.newValue as object) ?? undefined,
        oldValue: (entry.oldValue as object) ?? undefined,
      },
    });
  } catch {
    // best-effort — never block the workflow on audit failures
  }
}

export function isAdminRole(role: string) {
  return ADMIN_ROLES.includes(role);
}

export function monthLabel(month: number, year: number) {
  return `${MONTH_NAMES[month - 1] ?? month} ${year}`;
}
