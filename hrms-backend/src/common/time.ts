/**
 * v3.46.0 — Central India Standard Time (Asia/Kolkata) helpers.
 * All date/day/month math MUST use Asia/Kolkata regardless of server TZ.
 */
export const IST_TZ = 'Asia/Kolkata';

/** Extract { year, month (1-12), day, hour (0-23), minute, weekday } in IST. */
export function getISTParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'long',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const hourRaw = Number(get('hour') || 0);
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(get('minute') || 0),
    weekday: get('weekday').toUpperCase(),
  };
}

/** YYYY-MM-DD key in IST (never UTC-split, which flips at 05:30 IST). */
export function getISTDateKey(date: Date = new Date()): string {
  const { year, month, day } = getISTParts(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Start (00:00:00.000+05:30) and end (23:59:59.999+05:30) UTC instants for an IST day. */
export function getISTDayBounds(date: Date = new Date()): {
  start: Date;
  end: Date;
  dateKey: string;
  weekday: string;
} {
  const parts = getISTParts(date);
  const dateKey = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  return {
    start: new Date(`${dateKey}T00:00:00.000+05:30`),
    end: new Date(`${dateKey}T23:59:59.999+05:30`),
    dateKey,
    weekday: parts.weekday,
  };
}

/**
 * Calendar-accurate month arithmetic using UTC getters/setters
 * (Jan 31 + 1 month = Feb 28/29, immune to server local TZ drift).
 */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // Clamp when the target month has fewer days (e.g. Jan 31 -> Feb 31 -> Feb 28)
  if (d.getUTCDate() < day) d.setUTCDate(0);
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
 * Deterministic parse of client-supplied wall-clock datetimes.
 * Strings WITH an explicit offset ("...Z" / "...+05:30") parse as-is.
 * Offset-less strings ("2026-12-18T21:20:00") are treated as IST (+05:30).
 */
export function parseWallClockIso(value: string): Date {
  const trimmed = String(value || '').trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (hasOffset) return new Date(trimmed);
  return new Date(`${trimmed}${/:\d{2}$/.test(trimmed) ? '+05:30' : ':00+05:30'}`);
}
