import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * indian-holidays — India public-holiday helpers used by the leave module
 * (syncPublicHolidays) and the auth/onboarding flow (seedHolidaysForCompany).
 *
 * Sources:
 *  1. Nager.Date public API (https://date.nager.at) — live yearly list for IN.
 *  2. `coreIndianHolidays` — the fixed-date national days that always apply,
 *     used as the offline fallback when the API is unreachable.
 *
 * Existing holiday rows are NEVER overwritten: admins can edit names/types
 * afterwards and a re-sync must not destroy their changes.
 */

export interface IndianHoliday {
  name: string;
  date: Date;
  type: string; // NATIONAL / REGIONAL / COMPANY / RESTRICTED / CUSTOM
}

const logger = new Logger('IndianHolidays');

/** Fixed-date Indian national holidays (day-of-month + month, 1-indexed). */
const CORE_FIXED: Array<{
  name: string;
  month: number;
  day: number;
  type: string;
}> = [
  { name: "New Year's Day", month: 1, day: 1, type: 'NATIONAL' },
  { name: 'Republic Day', month: 1, day: 26, type: 'NATIONAL' },
  { name: 'Independence Day', month: 8, day: 15, type: 'NATIONAL' },
  { name: 'Gandhi Jayanti', month: 10, day: 2, type: 'NATIONAL' },
  { name: 'Christmas', month: 12, day: 25, type: 'NATIONAL' },
];

/** Built-in core fixed-date national holidays for a year (offline fallback). */
export function coreIndianHolidays(year: number): IndianHoliday[] {
  return CORE_FIXED.map((h) => ({
    name: h.name,
    date: new Date(Date.UTC(year, h.month - 1, h.day, 0, 0, 0, 0)),
    type: h.type,
  }));
}

/**
 * Fetch the public-holiday list for India from the Nager.Date API.
 * Returns null when the network call fails (caller falls back to core).
 */
export async function fetchNagerHolidays(
  year: number,
): Promise<IndianHoliday[] | null> {
  try {
    const res = await fetch(
      `https://date.nager.at/api/v3/publicholidays/${year}/IN`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      date: string;
      name: string;
      localName?: string;
      types?: string[];
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows.map((r) => {
      const [y, m, d] = String(r.date).split('-').map(Number);
      return {
        // Prefer the local name when present — Indian employees recognise it.
        name: r.localName || r.name,
        date: new Date(Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0)),
        type: (r.types || []).includes('public') ? 'NATIONAL' : 'REGIONAL',
      };
    });
  } catch (err: any) {
    logger.warn(
      `Nager.Date holiday fetch failed (${err?.message}) — using core Indian holidays.`,
    );
    return null;
  }
}

/**
 * Merge a holiday list into a company's calendar WITHOUT overwriting
 * existing rows (admins may have edited them). Returns created/skipped
 * counts for the API response.
 */
export async function mergeHolidays(
  prisma: PrismaService,
  companyId: string,
  list: IndianHoliday[],
  branchId: string | null = null,
): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;
  for (const h of list) {
    try {
      const existing = await prisma.holiday.findFirst({
        where: {
          companyId,
          date: h.date,
          branchId: branchId ?? null,
        },
        select: { id: true },
      });
      if (existing) {
        skipped++;
        continue;
      }
      await prisma.holiday.create({
        data: {
          companyId,
          name: h.name,
          date: h.date,
          type: h.type || 'NATIONAL',
          branchId: branchId ?? null,
        },
      });
      created++;
    } catch {
      // Unique-race or transient failure — count as skipped, keep going.
      skipped++;
    }
  }
  return { created, skipped };
}

/**
 * Seed the standard Indian holiday calendar for a company (used right after
 * signup / company creation). Fire-and-forget friendly.
 */
export async function seedHolidaysForCompany(
  prisma: PrismaService,
  companyId: string,
): Promise<void> {
  try {
    const years = [new Date().getFullYear(), new Date().getFullYear() + 1];
    for (const year of years) {
      const list =
        (await fetchNagerHolidays(year)) || coreIndianHolidays(year);
      await mergeHolidays(prisma, companyId, list);
    }
  } catch (err: any) {
    logger.warn(
      `Holiday seeding failed for company ${companyId}: ${err?.message}`,
    );
  }
}
