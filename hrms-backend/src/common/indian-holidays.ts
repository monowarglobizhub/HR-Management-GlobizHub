/**
 * v3.26.0 — Common Indian holiday source.
 *
 * Primary source: the public Nager.Date API (https://date.nager.at, no key
 * required) — pulls the full-year public-holiday list for India, including
 * the festivals whose dates move every year.
 *
 * Offline / fallback source: the fixed-date gazetted national holidays
 * (identical every calendar year) plus a couple of widely-observed
 * fixed-date days. Festival dates are intentionally NOT hardcoded — they
 * move with the lunar calendar and must come from the API.
 *
 * seedHolidaysForCompany() is idempotent: it skips dates that already exist
 * for the company's organisation-wide calendar (unique [companyId, date,
 * branchId]) and never touches existing rows — admins can edit anything
 * afterwards.
 */
import { PrismaService } from '../prisma/prisma.service';

export interface CommonHoliday {
  date: string; // YYYY-MM-DD
  name: string;
  type: 'NATIONAL' | 'REGIONAL' | 'COMPANY' | 'RESTRICTED' | 'CUSTOM';
}

/** Fixed-date Indian holidays — the same every year, safe offline. */
export function coreIndianHolidays(year: number): CommonHoliday[] {
  return [
    { date: `${year}-01-01`, name: "New Year's Day", type: 'REGIONAL' },
    { date: `${year}-01-26`, name: 'Republic Day', type: 'NATIONAL' },
    { date: `${year}-05-01`, name: 'Labour Day', type: 'REGIONAL' },
    { date: `${year}-08-15`, name: 'Independence Day', type: 'NATIONAL' },
    { date: `${year}-10-02`, name: 'Gandhi Jayanti', type: 'NATIONAL' },
    { date: `${year}-12-25`, name: 'Christmas', type: 'NATIONAL' },
  ];
}

/** Full-year list from the public Nager.Date API (India). */
export async function fetchNagerHolidays(
  year: number,
): Promise<CommonHoliday[] | null> {
  try {
    const res = await fetch(
      `https://date.nager.at/api/v3/PublicHolidays/${year}/IN`,
      { signal: AbortSignal.timeout(8000) } as any,
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    return data
      .filter((d) => typeof d?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
      .map((d) => ({
        date: d.date,
        name: d.name || d.localName || 'Public holiday',
        type: d.global === false ? ('REGIONAL' as const) : ('NATIONAL' as const),
      }));
  } catch {
    return null;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Merge a common-holiday list into the organisation-wide calendar without
 * ever overwriting existing (possibly edited) entries.
 */
export async function mergeHolidays(
  prisma: PrismaService,
  companyId: string,
  list: CommonHoliday[],
): Promise<{ added: number; skipped: number; requested: number }> {
  const existing = await prisma.holiday.findMany({
    where: { companyId, branchId: null },
    select: { date: true },
  });
  const have = new Set(existing.map((h) => dayKey(new Date(h.date))));

  let added = 0;
  let skipped = 0;
  for (const h of list) {
    if (have.has(h.date)) {
      skipped++;
      continue;
    }
    try {
      await prisma.holiday.create({
        data: { companyId, branchId: null, name: h.name, date: new Date(h.date), type: h.type },
      });
      added++;
    } catch {
      // unique-race or malformed date — skip this one, keep going
      skipped++;
    }
  }
  return { added, skipped, requested: list.length };
}

/**
 * Seed the common Indian holiday list for a company's organisation-wide
 * calendar. Tries the public API for the full year first; falls back to the
 * built-in core list when offline. Returns what happened (used by the
 * settings sync button); safe to fire-and-forget.
 */
export async function seedHolidaysForCompany(
  prisma: PrismaService,
  companyId: string,
  year: number = new Date().getFullYear(),
): Promise<{ source: 'NAGER_API' | 'CORE_FALLBACK'; added: number; skipped: number; requested: number; year: number }> {
  const api = await fetchNagerHolidays(year);
  const list = api?.length ? api : coreIndianHolidays(year);
  const result = await mergeHolidays(prisma, companyId, list);
  return { source: api?.length ? 'NAGER_API' : 'CORE_FALLBACK', year, ...result };
}
