// v3.42.2 — Central IST (Asia/Kolkata) time helpers.
//
// The company operates in India Standard Time. Before this helper existed,
// every `toLocaleTimeString()` call rendered in the DEVICE's timezone, and
// the backend fell back to UTC whenever company settings were missing —
// together those produced the "I set 10:00 but it shows 3:30" bug and the
// daily clock-in/out errors (day boundaries flipped at 05:30 IST).
//
// Use these helpers for every user-facing date/time render and every
// offset-less wall-clock → ISO conversion. Never call toLocale* without an
// explicit timeZone.

export const TENANT_TZ = "Asia/Kolkata";

/** h:mm AM/PM in IST, e.g. "10:00 AM" — "—" for null/invalid. */
export function formatISTTime(value?: string | Date | null): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", {
    timeZone: TENANT_TZ,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

/** Full timestamp in IST, e.g. "Dec 18, 2026, 10:00 AM". */
export function formatISTDateTime(value?: string | Date | null): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    timeZone: TENANT_TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

/** YYYY-MM-DD of an instant in IST (never UTC-split, which flips at 05:30). */
export function istDayKey(value: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TENANT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

/**
 * Build an ISO string for a wall-clock time ON a given IST day, WITH an
 * explicit +05:30 offset. Without the offset, servers running UTC read
 * "10:00" as 10:00 UTC and every IST render shifts by 5:30 hours.
 * `time` comes from an <input type="time">: "HH:MM" (seconds optional).
 */
export function buildISTIso(date: string, time: string): string {
  const t = (time || "00:00").trim();
  const withSeconds = /^\d{1,2}:\d{2}$/.test(t) ? `${t}:00` : t;
  return `${date}T${withSeconds}+05:30`;
}

/** "YYYY-MM-DDTHH:MM" value for <input type="datetime-local"> rendered in IST. */
export function istLocalInput(value?: string | Date | null): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TENANT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  const ymd = `${get("year")}-${get("month")}-${get("day")}`;
  const hm = `${get("hour")}:${get("minute")}`;
  return `${ymd}T${hm}`;
}

/**
 * Parse a datetime-local input value as IST wall-clock (explicit +05:30).
 * Without this, servers running UTC read the naive value as UTC and every
 * IST render shifts by 5:30 hours.
 */
export function parseISTLocalInput(value: string): Date | null {
  const trimmed = String(value || "").trim();
  if (!trimmed) return null;
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (hasOffset) {
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  }
  const withOffset = /:\d{2}$/.test(trimmed) ? `${trimmed}+05:30` : `${trimmed}:00+05:30`;
  const d = new Date(withOffset);
  return isNaN(d.getTime()) ? null : d;
}

/** Current month (1-12) and year in IST (never device-local timezone). */
export function istMonthYear(date: Date = new Date()): { month: number; year: number } {
  const key = istDayKey(date);
  const [y, m] = key.split("-").map(Number);
  return { year: y, month: m };
}
