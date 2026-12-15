/**
 * v3.23.0 — Employee journey helper: join → probation → confirmed.
 *
 * Phase rules:
 *  - CONFIRMED  : a confirmationDate exists, OR the probation window has fully
 *                 elapsed (joiningDate + probationMonths in the past) — the
 *                 statutory default is that employment continues as permanent.
 *  - PROBATION  : still inside the probation window and not yet confirmed.
 *  The status (NOTICE_PERIOD etc.) is reported alongside so callers can
 *  combine both.
 */
export interface JourneyInput {
  role?: string | null;
  employmentStatus?: string | null;
  joiningDate?: Date | null;
  probationMonths?: number | null;
  confirmationDate?: Date | null;
}

export interface JourneyInfo {
  phase: 'PROBATION' | 'CONFIRMED';
  isOnProbation: boolean;
  probationEndDate: Date | null;
  confirmationDate: Date | null;
  monthsSinceJoining: number;
}

export function journeyOf(e: JourneyInput, now: Date = new Date()): JourneyInfo {
  const joining = e.joiningDate ? new Date(e.joiningDate) : null;
  const months = e.probationMonths && e.probationMonths > 0 ? e.probationMonths : 3;
  const probationEndDate = joining
    ? new Date(joining.getFullYear(), joining.getMonth() + months, joining.getDate())
    : null;
  const confirmedExplicitly = !!e.confirmationDate;
  const windowElapsed = !!probationEndDate && probationEndDate.getTime() <= now.getTime();
  // v3.25.0 — owners/platform admins are confirmed from day one; probation
  // is an employment-stage concept for staff, not for the account owner.
  const isOwnerRole = e.role === 'OWNER' || e.role === 'SUPER_ADMIN';
  const confirmed = isOwnerRole || confirmedExplicitly || windowElapsed;
  const monthsSinceJoining = joining
    ? (now.getFullYear() - joining.getFullYear()) * 12 +
      (now.getMonth() - joining.getMonth())
    : 0;
  return {
    phase: confirmed ? 'CONFIRMED' : 'PROBATION',
    isOnProbation: !confirmed,
    probationEndDate,
    confirmationDate: e.confirmationDate ? new Date(e.confirmationDate) : null,
    monthsSinceJoining,
  };
}
