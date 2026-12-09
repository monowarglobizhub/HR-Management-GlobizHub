/**
 * GlobizHR — MASTER-DATA SEED for REAL organizations (scripts/seed-master.ts)
 *
 * Applies REFERENCE data (designations, leave policies, the 2026 holiday
 * calendar, starter insurance schemes, and India-default company settings)
 * to every existing company — or to one company with `--company <id>`.
 *
 * This seeder is for REAL (non-demo) tenants:
 *   - NO demo employees, NO fake PII, NO fake attendance.
 *   - IDEMPOTENT: everything is a guarded find-first-then-create keyed on the
 *     same natural keys the app itself uses. Existing rows are left untouched
 *     (a real org's customisations survive re-runs); re-running prints
 *     "exists/skipped" lines and exits 0.
 *
 * What is seeded (matching the v3.19.0 Prisma schema exactly):
 *   - Designation          — only when the company has no designation with
 *                            that NAME (unique key companyId+name).
 *   - LeavePolicy          — starter set (Casual 12/y, Sick 12/y, Earned 15/y
 *                            with carry-forward), only when no policy with
 *                            that name exists for the company.
 *   - Holiday              — 2026 calendar (fixed national dates + Pongal TN
 *                            + clearly-marked EXAMPLE rows for Diwali/Eid);
 *                            org-wide (branchId = null), deduped on
 *                            (companyId, date, branchId) like the app's CSV
 *                            import does.
 *   - InsuranceScheme      — starter schemes ONLY when the company has none.
 *   - CompanySettings      — ensured for every company; India defaults
 *                            (12h clock, Asia/Kolkata, INR) are applied on
 *                            CREATE, and the timezone is only corrected on
 *                            UPDATE when it is still the schema default
 *                            ("UTC") — never over a deliberate choice.
 *
 * Run:   npm run seed:master [--company <companyId>]    (from hrms-backend/)
 * Env:   reads hrms-backend/.env (DATABASE_URL) — same convention as
 *        scripts/seed.js / prisma/master-seed.ts. Requires `prisma generate`.
 */

import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ override: true, path: resolve(__dirname, '../.env') });

import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

// ── Reference data ───────────────────────────────────────────────────────────

/** Default designations — created only when the name is absent for a company. */
const DEFAULT_DESIGNATIONS: Array<{
  name: string;
  baseRole: 'OWNER' | 'HR_HEAD' | 'MANAGER' | 'EMPLOYEE';
  color: string;
  isDefault: boolean;
  description: string;
}> = [
  {
    name: 'Owner/Director',
    baseRole: 'OWNER',
    color: '#F97316',
    isDefault: false,
    description: 'Business owner or director with full organisation control and billing access.',
  },
  {
    name: 'HR Head',
    baseRole: 'HR_HEAD',
    color: '#8B5CF6',
    isDefault: false,
    description: 'Heads the HR function: employees, leave, payroll runs and approvals.',
  },
  {
    name: 'Manager',
    baseRole: 'MANAGER',
    color: '#3B82F6',
    isDefault: false,
    description: 'Manages a department or branch; approves team attendance and leave.',
  },
  {
    name: 'Team Lead',
    baseRole: 'MANAGER',
    color: '#0EA5E9',
    isDefault: false,
    description: 'Leads a small team; same manager-level approvals for direct reports.',
  },
  {
    name: 'Executive',
    baseRole: 'EMPLOYEE',
    color: '#6366F1',
    isDefault: true,
    description: 'Standard full-time employee with self-service access.',
  },
  {
    name: 'Field Executive',
    baseRole: 'EMPLOYEE',
    color: '#F59E0B',
    isDefault: false,
    description: 'Field staff who clock in from client sites (works with the field-staff geofence exemption).',
  },
  {
    name: 'Accounts Executive',
    baseRole: 'EMPLOYEE',
    color: '#14B8A6',
    isDefault: false,
    description: 'Handles accounts, expense approvals and finance reports.',
  },
];

/** Starter leave policies — created only when the name is absent for a company. */
const DEFAULT_LEAVE_POLICIES: Array<{
  name: string;
  type: 'CASUAL' | 'MEDICAL' | 'EARNED';
  daysPerYear: number;
  isPaid: boolean;
  carryForward: boolean;
  description: string;
}> = [
  {
    name: 'Casual Leave',
    type: 'CASUAL',
    daysPerYear: 12,
    isPaid: true,
    carryForward: false,
    description: '12 paid days per year for short absences; unused days lapse at year end.',
  },
  {
    name: 'Sick Leave',
    type: 'MEDICAL',
    daysPerYear: 12,
    isPaid: true,
    carryForward: false,
    description: '12 paid days per year for illness; medical proof may be asked for longer absences.',
  },
  {
    name: 'Earned / Privilege Leave',
    type: 'EARNED',
    daysPerYear: 15,
    isPaid: true,
    carryForward: true,
    description: '15 earned days per year for planned vacations; balance carries forward (cap as per company policy).',
  },
];

/**
 * 2026 holiday calendar — org-wide rows (branchId = null).
 * FIXED dates only: national days with fixed dates and Pongal (Tamil Nadu,
 * fixed solar dates). Diwali / Eid are NOT hard-coded — lunar dates vary and
 * we will not invent them; instead each gets an EXAMPLE row the HR team edits
 * to the correct date for their region.
 */
const HOLIDAY_YEAR = 2026;
const DEFAULT_HOLIDAYS: Array<{ name: string; date: string; type: string }> = [
  { name: 'Republic Day', date: `${HOLIDAY_YEAR}-01-26`, type: 'NATIONAL' },
  { name: 'Pongal (Thai Pongal)', date: `${HOLIDAY_YEAR}-01-14`, type: 'REGIONAL' },
  { name: 'Pongal (Mattu Pongal)', date: `${HOLIDAY_YEAR}-01-15`, type: 'REGIONAL' },
  { name: 'Pongal (Kaanum Pongal)', date: `${HOLIDAY_YEAR}-01-16`, type: 'REGIONAL' },
  { name: 'Labour Day', date: `${HOLIDAY_YEAR}-05-01`, type: 'NATIONAL' },
  { name: 'Independence Day', date: `${HOLIDAY_YEAR}-08-15`, type: 'NATIONAL' },
  { name: 'Gandhi Jayanti', date: `${HOLIDAY_YEAR}-10-02`, type: 'NATIONAL' },
  { name: 'Christmas', date: `${HOLIDAY_YEAR}-12-25`, type: 'NATIONAL' },
  // EXAMPLE rows — the HR admin adjusts these to the real regional dates:
  { name: 'EXAMPLE — Diwali (adjust to your region)', date: `${HOLIDAY_YEAR}-11-08`, type: 'CUSTOM' },
  { name: 'EXAMPLE — Eid al-Fitr (adjust to your region)', date: `${HOLIDAY_YEAR}-03-20`, type: 'CUSTOM' },
  { name: 'EXAMPLE — Eid al-Adha (adjust to your region)', date: `${HOLIDAY_YEAR}-05-27`, type: 'CUSTOM' },
];

/**
 * Starter insurance schemes — created ONLY when the company has no schemes
 * at all (a real org's own scheme catalogue is never overwritten).
 */
const STARTER_INSURANCE_SCHEMES: Array<{
  name: string;
  schemeType: 'HEALTH' | 'LIC' | 'NPS';
  taxSection: string | null;
  defaultPremium: number;
  description: string;
}> = [
  {
    name: 'Group Health Insurance',
    schemeType: 'HEALTH',
    taxSection: '80D',
    defaultPremium: 1500,
    description:
      'Starter group health cover for employees (employee-paid premium deducted via payroll). Premium qualifies under Sec 80D. Default premium ₹1500/month — editable in Settings → Insurance.',
  },
  {
    name: 'LIC Life Cover',
    schemeType: 'LIC',
    taxSection: '80C',
    defaultPremium: 1800,
    description:
      'LIC life insurance contribution collected through payroll. Premium qualifies under Sec 80C. Default premium ₹1800/month — editable in Settings → Insurance.',
  },
  {
    name: 'NPS Contribution',
    schemeType: 'NPS',
    taxSection: null,
    defaultPremium: 2000,
    description:
      'National Pension System contribution collected through payroll. The 80CCD(1)/80CCD(1B) deduction is handled via the payroll NPS field, so no tax section is set on the scheme itself. Default premium ₹2000/month — editable in Settings → Insurance.',
  },
];

/** India defaults for CompanySettings — applied on create (mirrors seed.js demo settings). */
const INDIA_SETTINGS_DEFAULTS = {
  timeZone: 'Asia/Kolkata',
  currency: 'INR',
  timeFormat: '12h',
  workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
  fiscalYear: 'Apr - Mar',
};

// ── Seeding helpers (guarded find-first-then-create, app-convention keys) ────

// v3.20.0 — designation-based permissions (v3.17 system). Vocabulary mirrors
// hrms-frontend/src/lib/permissions.ts (PERMISSION_ACTIONS = view/create/edit/
// delete + "manage"; sidebarModules & dashboardWidgets keys).
const SELF_MODULES = [
  'dashboard', 'attendance', 'leave', 'payslips', 'expenses', 'tasks',
  'documents', 'messages', 'performance_monthly', 'surveys', 'org_chart',
  'shift_swaps', 'shift_swaps_request', 'loans', 'my_profile',
];
const MANAGER_MODULES = [
  ...SELF_MODULES, 'employees', 'leave_approvals', 'leave_policies', 'reports',
  'schedules', 'manage_schedules', 'appraisal', 'onboarding', 'assets',
  'payroll_console', 'documents_admin',
];
const HR_MODULES = [
  ...MANAGER_MODULES, 'recruitment', 'training', 'payroll', 'designations',
  'user_access', 'outsource', 'resignation', 'settings', 'ai_studio',
  'ocr_assistant',
];
const OWNER_MODULES = [...HR_MODULES, 'billing'];
const CRUD_FULL = ['view', 'create', 'edit', 'delete'];

function seedMasterPermissionProfile(name: string, baseRole: string): {
  sidebarModules: string[];
  modulePermissions: Record<string, string[]>;
  dashboardWidgets: string[];
} {
  const modulePermissions: Record<string, string[]> =
    baseRole === 'OWNER' || baseRole === 'HR_HEAD'
      ? {
          employees: CRUD_FULL, attendance: CRUD_FULL, leave: CRUD_FULL,
          payroll: CRUD_FULL, expenses: CRUD_FULL, documents: CRUD_FULL,
          schedules: CRUD_FULL, resignation: CRUD_FULL, settings: CRUD_FULL,
          reports: ['view', 'create', 'edit'], tasks: CRUD_FULL,
        }
      : baseRole === 'MANAGER'
        ? {
            attendance: CRUD_FULL, leave: CRUD_FULL, schedules: CRUD_FULL,
            tasks: CRUD_FULL, employees: ['view', 'edit'], expenses: ['view', 'edit'],
            reports: ['view'], documents: ['view', 'create', 'edit'],
          }
        : name === 'Accounts Executive'
          ? {
              payroll: ['view', 'edit'], expenses: CRUD_FULL, reports: ['view'],
              documents: ['view'], tasks: ['view', 'edit'],
            }
          : {
              attendance: ['view', 'create'], leave: ['view', 'create'],
              expenses: ['view', 'create'], documents: ['view'], tasks: ['view', 'edit'],
              payslips: ['view'],
            };
  const sidebarModules =
    baseRole === 'OWNER' ? OWNER_MODULES
      : baseRole === 'HR_HEAD' ? HR_MODULES
        : baseRole === 'MANAGER' ? MANAGER_MODULES
          : name === 'Accounts Executive' ? [...SELF_MODULES, 'payroll', 'reports']
            : SELF_MODULES;
  const dashboardWidgets =
    baseRole === 'EMPLOYEE'
      ? ['welcome_banner', 'clock_in_widget', 'attendance_stats', 'leave_balance', 'team_overview', 'quick_reports', 'announcements', 'quick_actions']
      : ['welcome_banner', 'clock_in_widget', 'attendance_stats', 'employee_stats', 'leave_balance', 'leave_balances_table', 'team_activity', 'announcements', 'quick_actions', 'team_overview', 'quick_reports', 'payroll_summary'];
  return { sidebarModules, modulePermissions, dashboardWidgets };
}

async function seedDesignations(companyId: string, companyName: string) {
  let created = 0;
  let skipped = 0;
  for (const d of DEFAULT_DESIGNATIONS) {
    const exists = await prisma.designation.findFirst({
      where: { companyId, name: d.name },
      select: { id: true },
    });
    if (exists) {
      skipped++;
      continue;
    }
    const permissions = seedMasterPermissionProfile(d.name, d.baseRole);
    await prisma.designation.create({
      data: {
        companyId,
        name: d.name,
        description: d.description,
        baseRole: d.baseRole,
        color: d.color,
        isDefault: d.isDefault,
        sidebarModules: permissions.sidebarModules,
        modulePermissions: permissions.modulePermissions as object,
        dashboardWidgets: permissions.dashboardWidgets,
      },
    });
    created++;
  }
  console.log(
    `  ✓ Designations ....... ${companyName}: ${created} created, ${skipped} already present (${DEFAULT_DESIGNATIONS.length} defaults, v3.17 permission sets included)`,
  );
}

async function seedLeavePolicies(companyId: string, companyName: string) {
  let created = 0;
  let skipped = 0;
  for (const p of DEFAULT_LEAVE_POLICIES) {
    const exists = await prisma.leavePolicy.findFirst({
      where: { companyId, name: p.name },
      select: { id: true },
    });
    if (exists) {
      skipped++;
      continue;
    }
    await prisma.leavePolicy.create({
      data: {
        companyId,
        name: p.name,
        type: p.type,
        daysPerYear: p.daysPerYear,
        periodType: 'YEARLY',
        isPaid: p.isPaid,
        carryForward: p.carryForward,
        requiresApproval: true,
      },
    });
    created++;
  }
  console.log(
    `  ✓ Leave policies ..... ${companyName}: ${created} created, ${skipped} already present (Casual 12/y, Sick 12/y, Earned 15/y)`,
  );
}

async function seedHolidays(companyId: string, companyName: string) {
  let created = 0;
  let skipped = 0;
  // Org-wide scope only (branchId = null) — branch copies are the HR team's
  // job via the existing "fetch-from-HQ" tooling in the app.
  for (const h of DEFAULT_HOLIDAYS) {
    const date = new Date(h.date); // UTC midnight — same convention as the app's addHoliday/importHolidays
    const exists = await prisma.holiday.findFirst({
      where: { companyId, date, branchId: null },
      select: { id: true },
    });
    if (exists) {
      skipped++;
      continue;
    }
    await prisma.holiday.create({
      data: { companyId, name: h.name, date, type: h.type, branchId: null },
    });
    created++;
  }
  console.log(
    `  ✓ Holidays 2026 ...... ${companyName}: ${created} created, ${skipped} already present (fixed national dates + Pongal TN + 3 EXAMPLE rows to edit)`,
  );
}

async function seedInsuranceSchemes(companyId: string, companyName: string) {
  const count = await prisma.insuranceScheme.count({ where: { companyId } });
  if (count > 0) {
    console.log(
      `  ✓ Insurance schemes .. ${companyName}: skipped (${count} scheme(s) already defined — starters only seed an empty catalogue)`,
    );
    return;
  }
  for (const s of STARTER_INSURANCE_SCHEMES) {
    await prisma.insuranceScheme.create({
      data: {
        companyId,
        name: s.name,
        schemeType: s.schemeType,
        taxSection: s.taxSection,
        defaultPremium: s.defaultPremium,
        description: s.description,
        active: true,
      },
    });
  }
  console.log(
    `  ✓ Insurance schemes .. ${companyName}: 3 starter schemes created (Health 80D ₹1500, LIC 80C ₹1800, NPS ₹2000 — editable)`,
  );
}

async function ensureCompanySettings(companyId: string, companyName: string) {
  const existing = await prisma.companySettings.findUnique({
    where: { companyId },
  });
  if (!existing) {
    await prisma.companySettings.create({
      data: { companyId, ...INDIA_SETTINGS_DEFAULTS },
    });
    console.log(
      `  ✓ CompanySettings .... ${companyName}: created with India defaults (12h clock, Asia/Kolkata, INR)`,
    );
    return;
  }
  // Only correct settings that are still at the schema default — a real
  // organisation's deliberate choices are never overwritten.
  if (existing.timeZone === 'UTC') {
    await prisma.companySettings.update({
      where: { companyId },
      data: { timeZone: INDIA_SETTINGS_DEFAULTS.timeZone },
    });
    console.log(
      `  ✓ CompanySettings .... ${companyName}: timezone corrected from schema default UTC to Asia/Kolkata`,
    );
  } else {
    console.log(
      `  ✓ CompanySettings .... ${companyName}: exists (timeZone ${existing.timeZone}, currency ${existing.currency}, timeFormat ${existing.timeFormat} — left as configured)`,
    );
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n=== GlobizHR master-data seed (real organizations) ===\n');
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL missing — copy .env.example to .env first.');
    process.exit(1);
  }

  // --company <id> targets one organisation; default = every existing company.
  const companyIdx = process.argv.indexOf('--company');
  const companyIdArg = companyIdx !== -1 ? process.argv[companyIdx + 1] : undefined;
  if (companyIdx !== -1 && !companyIdArg) {
    console.error('--company requires a company id: npm run seed:master -- --company <id>');
    process.exit(1);
  }

  const companies = companyIdArg
    ? await prisma.company.findMany({ where: { id: companyIdArg } })
    : await prisma.company.findMany({ orderBy: { createdAt: 'asc' } });

  if (companies.length === 0) {
    console.log(
      companyIdArg
        ? `✗ No company found with id "${companyIdArg}" — nothing to do.`
        : 'No companies exist yet — nothing to do (register an organization first).',
    );
    process.exit(0); // nothing to do is a success, not a failure
  }

  console.log(
    `Applying reference data to ${companies.length} organization(s)${companyIdArg ? ' (--company target)' : ''}.\n`,
  );

  for (const company of companies) {
    const companyName = `${company.name} (${company.email})`;
    console.log(`— ${company.name} —`);
    try {
      await ensureCompanySettings(company.id, companyName);
      await seedDesignations(company.id, companyName);
      await seedLeavePolicies(company.id, companyName);
      await seedHolidays(company.id, companyName);
      await seedInsuranceSchemes(company.id, companyName);
    } catch (e: any) {
      // One broken company must not abort the run over the others.
      console.error(`  ✗ ${company.name}: ${e?.message || e}`);
      process.exitCode = 1;
    }
  }

  console.log(
    '\n--- Master data done (idempotent: re-runs create nothing new) ---\n',
  );
}

main()
  .catch((e) => {
    console.error('Master seed failed:', e.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
