/**
 * Calendar-accurate month arithmetic (Jan 31 + 1 month = Feb 28/29, not Mar 3).
 */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  // Clamp when the target month has fewer days (e.g. Jan 31 -> Feb 31 -> Feb 28)
  if (d.getDate() < day) d.setDate(0);
  return d;
}

/**
 * Fraction of `termDays` remaining between now and `endsAt` (0..1).
 */
export function remainingFraction(now: Date, endsAt: Date, termDays: number): number {
  const ms = endsAt.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.min(1, ms / (termDays * 86400000));
}

/**
 * v3.42.5 — deterministic parse of client-supplied wall-clock datetimes.
 *
 * Strings WITH an explicit offset ("...Z" / "...+05:30") parse as-is.
 * Offset-less strings ("2026-12-18T21:20:00") are treated as IST (+05:30)
 * instead of the SERVER's local timezone — on a UTC server `new Date()`
 * silently shifted every such value by -5:30, which is exactly the
 * "regularization shows 3:35 PM instead of 9:05 PM" bug family.
 */
export function parseWallClockIso(value: string): Date {
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim());
  if (hasOffset) return new Date(value);
  return new Date(`${value}${/:\d{2}$/.test(value.trim()) ? "+05:30" : ":00+05:30"}`);
}
