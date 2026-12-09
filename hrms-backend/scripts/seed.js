#!/usr/bin/env node
/**
 * GlobizHR — one-command idempotent DEMO seed (branch-rooted org model).
 *
 *   node scripts/seed.js               # platform data + demo company (default)
 *   node scripts/seed.js --with-demo   # same (kept for backward compatibility)
 *   node scripts/seed.js --platform-only  # platform data only, skip demo tenant
 *
 * PLATFORM (SaaS) SIDE:
 *   - SUPER_ADMIN platform user = the SaaS OWNER ("SaaS Owner",
 *     superadmin@globizhr.com) — our company's owner-level console account.
 *   - One demo account for each other PlatformRoleType (PLATFORM_ADMIN,
 *     BILLING_ADMIN, SUPPORT_ADMIN, PLATFORM_ANALYST).
 *   - SystemConfig, plans + entitlement matrix, coupons, feature flags.
 *
 * DEMO COMPANY ("Globiz Demo Co" — the business owner / tenant):
 *   - 3 branches; BRANCH IS THE ROOT ORG UNIT. Every employee carries a
 *     DIRECT branchId (departments also belong to branches).
 *       • Head Office – Pune   (isHeadquarters, Maharashtra/Pune, geofence)
 *       • Mumbai Branch        (Maharashtra/Mumbai, geofence)
 *       • Bengaluru Branch     (Karnataka/Bengaluru, geofence)
 *   - Company state/city copied from the HQ; CompanySettings with
 *     timeFormat "12h", timeZone "Asia/Kolkata", currency INR.
 *   - Per-branch departments, one Branch Head (MANAGER) per branch
 *     (branch.headEmployeeId), one Main HR Head (HR_HEAD), branch-wise HR
 *     and Accounts staff via custom Role records named "HR" / "ACCOUNTS"
 *     (linked through Employee.roleId), regular employees with BOTH
 *     branchId and departmentId.
 *   - v3.9.7: designations with per-designation page access (User Access
 *     demo), salary templates per band, previous-month PAID payroll records
 *     (payslips + reports), assets & assignments, loans, documents, tasks,
 *     training programs, outsource clients & placements, and 12-weekday
 *     branch-geofenced attendance history (incl. late/absent days).
 *   - Hierarchy: Owner → Branch Heads → HR Head → department heads.
 *   - NO-EMAIL STAFF DEMO: security guard with email=null who logs in with
 *     loginUsername "guard001" (or employee code GZ-007) — see
 *     GUARD_DEMO_PASSWORD below.
 *   - Paid annual subscription, GST-style tax invoice (INV-2026-*),
 *     payment, branch-tagged expense claims, leave balances, attendance.
 *
 * Safe to re-run: everything is an upsert / find-or-create. Employee
 * passwords are only written on CREATE, so password changes made in the app
 * survive re-seeding. Prints the resulting credentials at the end.
 *
 * Environment: reads hrms-backend/.env (or env vars already exported).
 * Requires `prisma generate` (or dist/generated) to exist.
 */
require('dotenv').config({
  path: require('path').resolve(__dirname, '../.env'),
  // The sandbox exports a global DATABASE_URL (SQLite) that would otherwise
  // shadow the backend .env — force the backend's own value to win.
  override: true,
});

let PrismaClient;
let PrismaPg;
try {
  ({ PrismaClient } = require('../dist/generated/prisma/client'));
  ({ PrismaPg } = require('@prisma/adapter-pg'));
} catch {
  ({ PrismaClient } = require('../generated/prisma/client'));
  ({ PrismaPg } = require('@prisma/adapter-pg'));
}
const bcrypt = require('bcrypt');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

// ── Platform (SaaS) credentials ────────────────────────────────────────────
// SUPER_ADMIN is the SaaS OWNER account (our company owns the platform).
const SUPER_ADMIN_EMAIL = (process.env.PLATFORM_SUPER_ADMIN_EMAIL || 'superadmin@globizhr.com').toLowerCase();
const SUPER_ADMIN_PASSWORD = process.env.PLATFORM_SUPER_ADMIN_PASSWORD || 'SuperAdmin@GlobizHR2026!';
const PLATFORM_STAFF_PASSWORD = process.env.PLATFORM_STAFF_PASSWORD || 'PlatformStaff@GlobizHR2026!';

// ── Demo tenant credentials ────────────────────────────────────────────────
const DEMO_PASSWORD = 'Test@12345';
// NO-EMAIL GUARD DEMO (documented password): this employee has email=null
// and logs in with loginUsername "guard001" or employee code "GZ-007";
// the bcrypt hash lives on the Employee record itself.
const GUARD_DEMO_USERNAME = 'guard001';
const GUARD_DEMO_CODE = 'GZ-007';
const GUARD_DEMO_PASSWORD = 'Guard@123';

// Every plan-configurable module (must match src/platform/subscriptions/module-registry.ts)
const ALL_HRMS_MODULES = [
  'employees', 'attendance', 'leave', 'schedules', 'shift-swaps', 'documents',
  'tasks', 'announcements', 'onboarding', 'organization', 'resignation',
  'settings', 'support', 'reports', 'loans', 'audit',
  // Paid/advanced modules — disabled on PLAN_FREE by default
  'payroll', 'recruitment', 'training', 'credentials', 'india',
];

// Modules unlocked on the freemium (PLAN_FREE) tier by default
const FREEMIUM_CORE_MODULES = new Set([
  'employees', 'attendance', 'leave', 'schedules', 'shift-swaps', 'documents',
  'tasks', 'announcements', 'onboarding', 'organization', 'resignation',
  'settings', 'support', 'reports', 'loans', 'audit',
]);

function addMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0);
  return d;
}

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

/** The last n weekdays (Mon–Fri) as local midnights, oldest first. */
function lastWeekdays(n) {
  const days = [];
  const d = new Date();
  while (days.length < n) {
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) days.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setDate(d.getDate() - 1);
  }
  return days.reverse();
}

// ═══════════════════════════════════════════════════════════════════════════
// PLATFORM (SaaS) SIDE
// ═══════════════════════════════════════════════════════════════════════════

async function seedSystemConfig() {
  const existing = await prisma.systemConfig.findUnique({ where: { singletonKey: 'GLOBAL' } });
  if (existing) {
    console.log('  SystemConfig ......... exists (super admin can edit from the console)');
    return existing;
  }
  const created = await prisma.systemConfig.create({
    data: {
      singletonKey: 'GLOBAL',
      currency: 'INR',
      pricePerUserPerMonth: 49,
      invoiceDueDays: 7,
      gracePeriodDays: 3,
      minUsersPerInvoice: 1,
      gstPercent: 18,
      invoicePrefix: 'INV',
      paymentGateway: 'RAZORPAY',
      freemiumMaxUsers: 5,
      freemiumMonths: 3,
      contractMonths: 12,
      renewalLeadDays: 30,
      requireBusinessEmail: true,
    },
  });
  console.log('  SystemConfig ......... created (₹49/user/mo, annual ₹588, freemium 5 users / 3 months)');
  return created;
}

async function seedSuperAdmin() {
  const existing = await prisma.platformUser.findUnique({ where: { email: SUPER_ADMIN_EMAIL } });
  if (existing) {
    // ensure role + owner-grade display name + active state even if re-seeded
    await prisma.platformUser.update({
      where: { id: existing.id },
      data: {
        firstName: 'SaaS',
        lastName: 'Owner',
        role: 'SUPER_ADMIN',
        isActive: true,
      },
    });
    console.log(`  SaaS Owner (SUPER_ADMIN) . exists (${SUPER_ADMIN_EMAIL})`);
    return existing;
  }
  const hashed = await bcrypt.hash(SUPER_ADMIN_PASSWORD, 10);
  const created = await prisma.platformUser.create({
    data: {
      email: SUPER_ADMIN_EMAIL,
      firstName: 'SaaS',
      lastName: 'Owner',
      password: hashed,
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  });
  console.log(`  SaaS Owner (SUPER_ADMIN) . created (${SUPER_ADMIN_EMAIL} / ${SUPER_ADMIN_PASSWORD})`);
  return created;
}

/**
 * One demo account per remaining PlatformRoleType so the platform console
 * has staff to demonstrate role-based views. SUPER_ADMIN above stays the
 * single owner-level account.
 */
async function seedPlatformStaff() {
  const staff = [
    { email: 'platformadmin@globizhr.com', firstName: 'Platform', lastName: 'Admin', role: 'PLATFORM_ADMIN' },
    { email: 'billing@globizhr.com', firstName: 'Billing', lastName: 'Admin', role: 'BILLING_ADMIN' },
    { email: 'support@globizhr.com', firstName: 'Support', lastName: 'Admin', role: 'SUPPORT_ADMIN' },
    { email: 'analyst@globizhr.com', firstName: 'Platform', lastName: 'Analyst', role: 'PLATFORM_ANALYST' },
  ];
  const hashed = await bcrypt.hash(PLATFORM_STAFF_PASSWORD, 10);
  for (const s of staff) {
    const existing = await prisma.platformUser.findUnique({ where: { email: s.email } });
    if (existing) {
      await prisma.platformUser.update({
        where: { id: existing.id },
        data: { firstName: s.firstName, lastName: s.lastName, role: s.role, isActive: true },
      });
      console.log(`  Platform staff ....... exists (${s.role}: ${s.email})`);
      continue;
    }
    await prisma.platformUser.create({
      data: { ...s, password: hashed, isActive: true },
    });
    console.log(`  Platform staff ....... created (${s.role}: ${s.email})`);
  }
}

async function seedPlans() {
  const tiers = [
    {
      name: 'Freemium',
      code: 'PLAN_FREE',
      description: 'Free account: up to the platform-configured user cap (default 5) with verified business emails, for the platform-configured duration (default 3 months).',
      monthlyPrice: 0, annualPrice: 0, maxEmployees: 5, maxStorageGb: 2,
    },
    {
      name: 'Pay As You Grow',
      code: 'PLAN_STARTER',
      description: 'Per-user pricing (default ₹49/user/month) billed annually at ₹588/user/year. Seats added mid-term are invoiced prorated until contract end.',
      monthlyPrice: 49, annualPrice: 588, maxEmployees: 10000, maxStorageGb: 10,
    },
    {
      name: 'Professional Tier',
      code: 'PLAN_PRO',
      description: 'Legacy tiered plan (kept for enterprise feature gating).',
      monthlyPrice: 4999, annualPrice: 49990, maxEmployees: 200, maxStorageGb: 25,
    },
    {
      name: 'Enterprise Tier',
      code: 'PLAN_ENTERPRISE',
      description: 'High-scale multi-branch organization tier with dedicated limits and custom overrides.',
      monthlyPrice: 14999, annualPrice: 149990, maxEmployees: 1000, maxStorageGb: 100,
    },
  ];

  for (const tier of tiers) {
    const existing = await prisma.platformPlan.findUnique({ where: { code: tier.code } });
    if (existing) {
      await prisma.platformPlan.update({
        where: { id: existing.id },
        data: {
          monthlyPrice: tier.monthlyPrice,
          annualPrice: tier.annualPrice,
          maxEmployees: tier.maxEmployees,
          isActive: true,
        },
      });
      console.log(`  Plan ................ exists (${tier.code})`);
      continue;
    }
    const plan = await prisma.platformPlan.create({
      data: {
        name: tier.name,
        code: tier.code,
        description: tier.description,
        monthlyPrice: tier.monthlyPrice,
        annualPrice: tier.annualPrice,
        maxEmployees: tier.maxEmployees,
        maxStorageGb: tier.maxStorageGb,
        trialDays: 0,
        isPublic: true,
        isActive: true,
      },
    });
    for (const mod of ALL_HRMS_MODULES) {
      await prisma.planEntitlement.create({
        data: { planId: plan.id, moduleKey: mod, isEnabled: true },
      });
    }
    console.log(`  Plan ................ created (${tier.code}: ${tier.name})`);
  }
}

/**
 * Plan x module entitlement matrix. Freemium unlocks the core module set;
 * paid plans unlock everything. Existing rows are NEVER overwritten (the
 * super admin owns the matrix once it exists) — only missing rows are
 * created with the correct default.
 */
async function seedEntitlementMatrix() {
  const plans = await prisma.platformPlan.findMany();
  let created = 0;
  for (const plan of plans) {
    const existingRows = await prisma.planEntitlement.findMany({
      where: { planId: plan.id },
      select: { moduleKey: true },
    });
    const have = new Set(existingRows.map((r) => r.moduleKey));
    const isFree = plan.code === 'PLAN_FREE';
    for (const mod of ALL_HRMS_MODULES) {
      if (have.has(mod)) continue;
      await prisma.planEntitlement.create({
        data: {
          planId: plan.id,
          moduleKey: mod,
          isEnabled: isFree ? FREEMIUM_CORE_MODULES.has(mod) : true,
        },
      });
      created += 1;
    }
  }
  console.log(`  Entitlement matrix .. ensured (${created} row(s) added; free plan = core modules only)`);
}

async function seedCoupons() {
  const yearEnd = new Date(new Date().getFullYear() + 1, 0, 1);
  const coupons = [
    { code: 'LAUNCH50', name: 'Launch — 50% off first invoice', discountType: 'PERCENTAGE', discountValue: 50 },
    { code: 'ANNUAL20', name: 'Annual commitment — 20% off', discountType: 'PERCENTAGE', discountValue: 20 },
  ];
  for (const c of coupons) {
    const existing = await prisma.coupon.findUnique({ where: { code: c.code } });
    if (existing) {
      console.log(`  Coupon .............. exists (${c.code})`);
      continue;
    }
    await prisma.coupon.create({
      data: { ...c, validUntil: yearEnd, maxUsage: 1000, isActive: true },
    });
    console.log(`  Coupon .............. created (${c.code})`);
  }
}

async function seedFeatureFlags() {
  const flags = [
    { key: 'payroll_console', label: 'Payroll Console', isEnabled: true },
    { key: 'recruitment', label: 'Recruitment ATS', isEnabled: true },
    { key: 'training', label: 'Training & Competency', isEnabled: true },
  ];
  for (const f of flags) {
    const existing = await prisma.platformFeatureFlag.findUnique({ where: { key: f.key } }).catch(() => null);
    if (existing) continue;
    await prisma.platformFeatureFlag.create({ data: { ...f, description: `Seeded default: ${f.label}` } }).catch(() => {});
  }
  console.log('  Feature flags ....... ensured');
}

// ═══════════════════════════════════════════════════════════════════════════
// DEMO COMPANY (business owner / tenant) — branch-rooted org model
// ═══════════════════════════════════════════════════════════════════════════

const DEMO_COMPANY_EMAIL = 'office@globizdemo.test';
const DEMO_DOMAIN = 'globizdemo.test';

/** Branch definitions — BRANCH IS THE ROOT ORG UNIT. */
const DEMO_BRANCHES = [
  {
    key: 'hq',
    name: 'Head Office – Pune',
    address: 'Level 5, Tech Park One, Baner Road, Pune 411045',
    country: 'India', state: 'Maharashtra', city: 'Pune',
    latitude: 18.5204, longitude: 73.8567, allowedRadiusMeters: 150,
    isHeadquarters: true,
  },
  {
    key: 'mumbai',
    name: 'Mumbai Branch',
    address: '3rd Floor, Trade Centre, Nariman Point, Mumbai 400021',
    country: 'India', state: 'Maharashtra', city: 'Mumbai',
    latitude: 19.076, longitude: 72.8777, allowedRadiusMeters: 120,
    isHeadquarters: false,
  },
  {
    key: 'blr',
    name: 'Bengaluru Branch',
    address: 'ITPL Main Road, Whitefield, Bengaluru 560066',
    country: 'India', state: 'Karnataka', city: 'Bengaluru',
    latitude: 12.9698, longitude: 77.75, allowedRadiusMeters: 120,
    isHeadquarters: false,
  },
];

/** Per-branch departments (each created WITH branchId). */
const DEMO_DEPARTMENTS = [
  { key: 'hr', name: 'HR', branchKey: 'hq' },
  { key: 'fin', name: 'Finance', branchKey: 'hq' },
  { key: 'ops', name: 'Operations', branchKey: 'hq' },
  { key: 'sec', name: 'Security', branchKey: 'hq' },
  { key: 'sales', name: 'Sales', branchKey: 'mumbai' },
  { key: 'mumops', name: 'Operations', branchKey: 'mumbai' },
  { key: 'tech', name: 'Tech Support', branchKey: 'blr' },
  { key: 'blrops', name: 'Operations', branchKey: 'blr' },
];

/**
 * Demo roster. Every employee carries a DIRECT branchId (the new root org
 * unit) and, where applicable, a departmentId. employeeCode is the upsert
 * key. Passwords are documented demo credentials (only written on CREATE).
 */
const DEMO_EMPLOYEES = [
  // ── Owner (business owner) ──
  { code: 'GZ-001', firstName: 'Demo', lastName: 'Admin', email: `admin@${DEMO_DOMAIN}`, role: 'OWNER', branchKey: 'hq', deptKey: null, roleRecord: null, managerCode: null, joiningDate: '2025-01-02' },
  // ── Branch Heads (MANAGER) ──
  { code: 'GZ-002', firstName: 'Rahul', lastName: 'Kulkarni', email: 'rahul.kulkarni@globizdemo.test', role: 'MANAGER', branchKey: 'hq', deptKey: 'ops', roleRecord: null, managerCode: 'GZ-001', joiningDate: '2025-01-06' },
  { code: 'GZ-008', firstName: 'Sneha', lastName: 'Rao', email: 'sneha.rao@globizdemo.test', role: 'MANAGER', branchKey: 'mumbai', deptKey: 'sales', roleRecord: null, managerCode: 'GZ-001', joiningDate: '2025-02-10' },
  { code: 'GZ-012', firstName: 'Karthik', lastName: 'Reddy', email: 'karthik.reddy@globizdemo.test', role: 'MANAGER', branchKey: 'blr', deptKey: 'tech', roleRecord: null, managerCode: 'GZ-001', joiningDate: '2025-02-17' },
  // ── Main HR Head (reports to the owner) ──
  { code: 'GZ-003', firstName: 'Priya', lastName: 'Deshmukh', email: 'priya.deshmukh@globizdemo.test', role: 'HR_HEAD', branchKey: 'hq', deptKey: 'hr', roleRecord: null, managerCode: 'GZ-001', joiningDate: '2025-01-06' },
  // ── Branch-wise HR staff (custom Role record "HR") ──
  { code: 'GZ-004', firstName: 'Sunita', lastName: 'Joshi', email: 'sunita.joshi@globizdemo.test', role: 'EMPLOYEE', branchKey: 'hq', deptKey: 'hr', roleRecord: 'HR', managerCode: 'GZ-003', joiningDate: '2025-03-03' },
  { code: 'GZ-009', firstName: 'Farhan', lastName: 'Shaikh', email: 'farhan.shaikh@globizdemo.test', role: 'EMPLOYEE', branchKey: 'mumbai', deptKey: null, roleRecord: 'HR', managerCode: 'GZ-008', joiningDate: '2025-04-07' },
  { code: 'GZ-013', firstName: 'Lakshmi', lastName: 'Iyer', email: 'lakshmi.iyer@globizdemo.test', role: 'EMPLOYEE', branchKey: 'blr', deptKey: null, roleRecord: 'HR', managerCode: 'GZ-012', joiningDate: '2025-04-14' },
  // ── Branch-wise Accounts staff (custom Role record "ACCOUNTS") ──
  { code: 'GZ-005', firstName: 'Vikram', lastName: 'Mehta', email: 'vikram.mehta@globizdemo.test', role: 'EMPLOYEE', branchKey: 'hq', deptKey: 'fin', roleRecord: 'ACCOUNTS', managerCode: 'GZ-002', joiningDate: '2025-03-10' },
  { code: 'GZ-010', firstName: 'Arjun', lastName: 'Nair', email: 'arjun.nair@globizdemo.test', role: 'EMPLOYEE', branchKey: 'mumbai', deptKey: null, roleRecord: 'ACCOUNTS', managerCode: 'GZ-008', joiningDate: '2025-05-05' },
  // ── Department heads + regular employees ──
  { code: 'GZ-006', firstName: 'Amit', lastName: 'Patil', email: 'amit.patil@globizdemo.test', role: 'EMPLOYEE', branchKey: 'hq', deptKey: 'ops', roleRecord: null, managerCode: 'GZ-002', joiningDate: '2025-03-17' },
  { code: 'GZ-011', firstName: 'Kavita', lastName: 'Menon', email: 'kavita.menon@globizdemo.test', role: 'EMPLOYEE', branchKey: 'mumbai', deptKey: 'sales', roleRecord: null, managerCode: 'GZ-008', joiningDate: '2025-06-02' },
  { code: 'GZ-014', firstName: 'Ravi', lastName: 'Kumar', email: 'ravi.kumar@globizdemo.test', role: 'EMPLOYEE', branchKey: 'blr', deptKey: 'tech', roleRecord: null, managerCode: 'GZ-012', joiningDate: '2025-06-09' },
  { code: 'GZ-015', firstName: 'Neha', lastName: 'Gupta', email: 'neha.gupta@globizdemo.test', role: 'EMPLOYEE', branchKey: 'blr', deptKey: 'blrops', roleRecord: null, managerCode: 'GZ-012', joiningDate: '2025-07-01' },
  // ── NO-EMAIL STAFF DEMO: security guard (email=null, username login) ──
  { code: GUARD_DEMO_CODE, firstName: 'Deepak', lastName: 'Sharma', email: null, loginUsername: GUARD_DEMO_USERNAME, password: GUARD_DEMO_PASSWORD, role: 'EMPLOYEE', branchKey: 'hq', deptKey: 'sec', roleRecord: null, managerCode: 'GZ-002', joiningDate: '2025-08-11', isFieldStaff: true },
];

/** Department head assignments: deptKey (within its branch) → employee code. */
const DEMO_DEPT_HEADS = [
  { deptKey: 'hr', code: 'GZ-003' },        // HQ HR headed by the HR_HEAD
  { deptKey: 'fin', code: 'GZ-005' },       // HQ Finance headed by Accounts lead
  { deptKey: 'ops', code: 'GZ-006' },       // HQ Operations head
  { deptKey: 'sec', code: GUARD_DEMO_CODE },// HQ Security head (the only guard)
  { deptKey: 'sales', code: 'GZ-011' },     // Mumbai Sales head
  { deptKey: 'tech', code: 'GZ-014' },      // Bengaluru Tech Support head
  { deptKey: 'blrops', code: 'GZ-015' },    // Bengaluru Operations head
];

async function seedDemoCompany() {
  console.log('\n  ── Demo company (Globiz Demo Co — multi-branch) ──');

  const hashedDemo = await bcrypt.hash(DEMO_PASSWORD, 10);
  const hashedGuard = await bcrypt.hash(GUARD_DEMO_PASSWORD, 10);

  // ── 1. Company (business owner manages billing centrally) ──────────────
  const hq = DEMO_BRANCHES[0];
  let company = await prisma.company.findUnique({ where: { email: DEMO_COMPANY_EMAIL } });
  if (!company) {
    company = await prisma.company.create({
      data: {
        name: 'Globiz Demo Co',
        email: DEMO_COMPANY_EMAIL,
        industry: 'Facility Management Services',
        size: '51-200',
        phone: '+91-20-4000-1234',
        website: 'https://globizdemo.test',
        address: hq.address,
        country: hq.country,
        state: hq.state, // company location = HQ location
        city: hq.city,
        pincode: '411045',
        status: 'VERIFIED',
        subscription: 'PRO',
        onboardingCompleted: true,
      },
    });
    console.log('  Company .............. created (Globiz Demo Co — Maharashtra/Pune, India)');
  } else {
    await prisma.company.update({
      where: { id: company.id },
      data: {
        industry: company.industry || 'Facility Management Services',
        size: company.size || '51-200',
        address: company.address || hq.address,
        country: company.country || hq.country,
        state: company.state || hq.state,
        city: company.city || hq.city,
        pincode: company.pincode || '411045',
        status: company.status === 'PENDING_VERIFICATION' ? 'VERIFIED' : company.status,
        onboardingCompleted: true,
      },
    });
    console.log('  Company .............. exists (Globiz Demo Co)');
  }

  // ── 2. CompanySettings (India defaults + new timeFormat column) ────────
  const settingsData = {
    companyName: 'Globiz Demo Co',
    legalName: 'Globiz Demo Co (Private Limited)',
    industry: 'Facility Management Services',
    officeAddress: hq.address,
    officialEmail: DEMO_COMPANY_EMAIL,
    officialPhone: '+91-20-4000-1234',
    timeZone: 'Asia/Kolkata',
    currency: 'INR',
    timeFormat: '12h', // NEW: company-wide clock display ("12h" | "24h")
    workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
    fiscalYear: 'Apr - Mar',
    attendanceMethod: 'GPS_OR_WIFI',
    // Company-level geofence mirrors the HQ branch; branch geofences below
    // take precedence for branch-wise attendance.
    officeLatitude: hq.latitude,
    officeLongitude: hq.longitude,
    allowedRadiusMeters: hq.allowedRadiusMeters,
    fieldStaffUnrestricted: true,
    enableGps: true,
    enableWifi: false,
    officeStartTime: '09:00',
    officeEndTime: '18:00',
    gracePeriodMinutes: 15,
    city: hq.city,
    state: hq.state,
    country: hq.country,
    zipCode: '411045',
    employeeIdPrefix: 'GZ',
    employeeIdFormat: '{PREFIX}-{NUMBER}',
  };
  await prisma.companySettings.upsert({
    where: { companyId: company.id },
    create: { companyId: company.id, ...settingsData },
    update: settingsData,
  });
  console.log('  CompanySettings ...... ensured (timeFormat 12h, Asia/Kolkata, INR)');

  // ── 3. Branches (root org units; find-or-create by name, refresh fields) ─
  const branchIds = {}; // key → id
  for (const b of DEMO_BRANCHES) {
    const existing = await prisma.branch.findFirst({
      where: { companyId: company.id, name: b.name },
    });
    if (existing) {
      await prisma.branch.update({
        where: { id: existing.id },
        data: {
          address: b.address,
          country: b.country,
          state: b.state,
          city: b.city,
          latitude: b.latitude,
          longitude: b.longitude,
          allowedRadiusMeters: b.allowedRadiusMeters,
          isHeadquarters: b.isHeadquarters,
        },
      });
      branchIds[b.key] = existing.id;
    } else {
      const created = await prisma.branch.create({
        data: {
          companyId: company.id,
          name: b.name,
          address: b.address,
          country: b.country,
          state: b.state,
          city: b.city,
          latitude: b.latitude,
          longitude: b.longitude,
          allowedRadiusMeters: b.allowedRadiusMeters,
          isHeadquarters: b.isHeadquarters,
        },
      });
      branchIds[b.key] = created.id;
    }
    console.log(`  Branch ............... ${b.isHeadquarters ? 'HQ ' : ''}ensured (${b.name} — ${b.city}, ${b.state}, geofence r=${b.allowedRadiusMeters}m)`);
  }

  // ── 4. Departments (each belongs to a branch) ───────────────────────────
  const deptIds = {}; // key → id
  for (const d of DEMO_DEPARTMENTS) {
    const existing = await prisma.department.findFirst({
      where: { companyId: company.id, name: d.name, branchId: branchIds[d.branchKey] },
    });
    if (existing) {
      await prisma.department.update({
        where: { id: existing.id },
        data: { branchId: branchIds[d.branchKey] },
      });
      deptIds[d.key] = existing.id;
    } else {
      const created = await prisma.department.create({
        data: {
          companyId: company.id,
          name: d.name,
          branchId: branchIds[d.branchKey],
        },
      });
      deptIds[d.key] = created.id;
    }
  }
  console.log(`  Departments .......... ensured (${DEMO_DEPARTMENTS.length} across ${DEMO_BRANCHES.length} branches, all with branchId)`);

  // ── 5. Custom Role records "HR" and "ACCOUNTS" (branch-wise staff) ──────
  const customRoleIds = {}; // "HR" | "ACCOUNTS" → id
  const customRoles = [
    { name: 'HR', permissions: ['employee.read', 'leave.approve', 'attendance.read'] },
    { name: 'ACCOUNTS', permissions: ['expense.approve'] },
  ];
  for (const r of customRoles) {
    const existing = await prisma.role.findFirst({
      where: { companyId: company.id, name: r.name },
    });
    if (existing) {
      await prisma.role.update({
        where: { id: existing.id },
        data: { permissions: r.permissions },
      });
      customRoleIds[r.name] = existing.id;
    } else {
      const created = await prisma.role.create({
        data: { companyId: company.id, name: r.name, permissions: r.permissions },
      });
      customRoleIds[r.name] = created.id;
    }
  }
  console.log('  Custom roles ......... ensured ("HR", "ACCOUNTS" — linked via Employee.roleId)');

  // ── 6. Employees (direct branchId on every record) ──────────────────────
  const employeeIds = {}; // code → id
  let emailCount = 0;
  let noEmailCount = 0;
  for (const emp of DEMO_EMPLOYEES) {
    const passwordHash = emp.email ? hashedDemo : hashedGuard;
    const base = {
      companyId: company.id,
      firstName: emp.firstName,
      lastName: emp.lastName,
      // email stays null for the no-email guard demo
      email: emp.email,
      loginUsername: emp.loginUsername || null,
      role: emp.role,
      employmentStatus: 'ACTIVE',
      employeeCode: emp.code,
      branchId: branchIds[emp.branchKey], // DIRECT branch assignment (root org unit)
      departmentId: emp.deptKey ? deptIds[emp.deptKey] : null,
      roleId: emp.roleRecord ? customRoleIds[emp.roleRecord] || null : null,
      isFieldStaff: emp.isFieldStaff || false,
      joiningDate: emp.joiningDate ? new Date(emp.joiningDate) : new Date(),
      reportingManagerId: emp.managerCode ? employeeIds[emp.managerCode] || null : null,
    };
    const created = await prisma.employee.upsert({
      where: { employeeCode: emp.code },
      create: { ...base, password: passwordHash }, // password only on CREATE
      // Keep the org structure fresh, but never clobber a password that was
      // changed from the app after seeding.
      update: base,
    });
    employeeIds[emp.code] = created.id;
    if (emp.email) emailCount++;
    else noEmailCount++;
  }
  console.log(`  Employees ............ ensured (${DEMO_EMPLOYEES.length} total: ${emailCount} with email, ${noEmailCount} no-email staff)`);

  // ── 7. Branch heads + department heads ─────────────────────────────────
  const branchHeadCodes = { hq: 'GZ-002', mumbai: 'GZ-008', blr: 'GZ-012' };
  for (const [bKey, code] of Object.entries(branchHeadCodes)) {
    await prisma.branch.update({
      where: { id: branchIds[bKey] },
      data: { headEmployeeId: employeeIds[code] },
    });
  }
  for (const dh of DEMO_DEPT_HEADS) {
    await prisma.department.update({
      where: { id: deptIds[dh.deptKey] },
      data: { headId: employeeIds[dh.code] },
    });
  }
  console.log('  Org hierarchy ........ ensured (Owner → 3 Branch Heads → HR Head → 7 department heads)');

  // ── 8. Paid annual subscription (business owner bills centrally) ───────
  const starterPlan = await prisma.platformPlan.findUnique({ where: { code: 'PLAN_STARTER' } });
  const config = await prisma.systemConfig.findUnique({ where: { singletonKey: 'GLOBAL' } });
  const now = new Date();
  const periodEnd = addMonths(now, config?.contractMonths ?? 12);
  const subscription = await prisma.subscription.upsert({
    where: { companyId: company.id },
    create: {
      companyId: company.id,
      planId: starterPlan.id,
      billingCycle: 'ANNUAL',
      status: 'ACTIVE',
      startDate: now,
      contractStartsAt: now,
      contractEndsAt: periodEnd,
      currentPeriodEnd: periodEnd,
    },
    update: {
      planId: starterPlan.id,
      billingCycle: 'ANNUAL',
      status: 'ACTIVE',
      contractEndsAt: periodEnd,
      currentPeriodEnd: periodEnd,
    },
  });
  console.log('  Subscription ......... ensured (PLAN_STARTER, annual, ACTIVE)');

  // ── 9. Tax invoice (INV-2026-*) + settled payment ───────────────────────
  const existingInvoice = await prisma.invoice.findFirst({
    where: { subscriptionId: subscription.id },
    orderBy: { createdAt: 'desc' },
  });
  if (existingInvoice) {
    console.log(`  Invoice .............. exists (${existingInvoice.invoiceNumber} — PAID)`);
  } else {
    const userCount = DEMO_EMPLOYEES.length;
    const perUser = Number(config?.pricePerUserPerMonth ?? 49);
    const months = Number(config?.contractMonths ?? 12);
    const taxable = Number((perUser * userCount * months).toFixed(2));
    const taxRate = Number(config?.gstPercent ?? 18);
    const taxAmount = Number(((taxable * taxRate) / 100).toFixed(2));
    const total = Number((taxable + taxAmount).toFixed(2));
    const halfTax = Number((taxAmount / 2).toFixed(2)); // CGST+SGST (intra-state Maharashtra)

    // Deterministic INV-YYYY-##### number (bump past any collision)
    const prefix = config?.invoicePrefix || 'INV';
    let seq = (await prisma.invoice.count()) + 1;
    let invoiceNumber = `${prefix}-${now.getFullYear()}-${String(seq).padStart(5, '0')}`;
    while (await prisma.invoice.findUnique({ where: { invoiceNumber } })) {
      seq += 1;
      invoiceNumber = `${prefix}-${now.getFullYear()}-${String(seq).padStart(5, '0')}`;
    }

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber,
        companyId: company.id,
        subscriptionId: subscription.id,
        amountDue: total,
        amountPaid: total,
        currency: config?.currency || 'INR',
        status: 'PAID',
        paidAt: now,
        dueDate: now,
        periodStart: now,
        periodEnd,
        perUserPrice: perUser,
        userCount,
        taxableAmount: taxable,
        taxLabel: 'CGST+SGST',
        taxRate,
        taxAmount,
        cgstAmount: halfTax,
        sgstAmount: halfTax,
        placeOfSupply: 'Maharashtra',
        sellerName: 'GlobizHR (SaaS Platform)',
        sellerAddress: `${hq.name}, ${hq.address}`,
        notes: `Annual contract — ${userCount} users @ ₹${perUser}/user/month for ${months} months (demo seed).`,
        kind: 'CONTRACT',
      },
    });
    await prisma.payment.upsert({
      where: { idempotencyKey: `seed-demo-${invoiceNumber}` },
      create: {
        invoiceId: invoice.id,
        amount: total,
        currency: config?.currency || 'INR',
        gateway: config?.paymentGateway || 'RAZORPAY',
        gatewayPaymentId: `demo_pay_${invoiceNumber}`,
        idempotencyKey: `seed-demo-${invoiceNumber}`,
        status: 'SUCCEEDED',
      },
      update: { status: 'SUCCEEDED' },
    });
    console.log(`  Invoice .............. created (${invoiceNumber} — ₹${total} PAID incl. ${taxRate}% GST, ${userCount} users)`);
  }

  // ── 10. Branch-tagged expense claims ────────────────────────────────────
  // Status chain: PENDING → HR_APPROVED → ACCOUNTS_APPROVED → BRANCH_APPROVED
  //               → APPROVED → REIMBURSED | REJECTED
  const claims = [
    {
      employeeCode: 'GZ-011', title: 'Client visit — local travel (Nariman Point)',
      category: 'TRAVEL', amount: 1850, branchKey: 'mumbai', days: 7,
      status: 'PENDING', currentLevel: 1, approvals: [],
      description: 'Auto/rickshaw fares for the quarterly client review meeting.',
    },
    {
      employeeCode: 'GZ-006', title: 'Operations team lunch',
      category: 'FOOD', amount: 2400, branchKey: 'hq', days: 14,
      status: 'HR_APPROVED', currentLevel: 2,
      approvals: [{ level: 1, action: 'APPROVED', approver: 'Priya Deshmukh (HR Head)', at: daysAgo(12).toISOString() }],
      description: 'Monthly team lunch for the HQ Operations shift crew.',
    },
    {
      employeeCode: 'GZ-014', title: 'Mobile data recharge — field visits',
      category: 'TELEPHONE', amount: 999, branchKey: 'blr', days: 21,
      status: 'APPROVED', currentLevel: 4,
      approvals: [
        { level: 1, action: 'APPROVED', approver: 'Lakshmi Iyer (HR — Bengaluru)', at: daysAgo(19).toISOString() },
        { level: 2, action: 'APPROVED', approver: 'Arjun Nair (Accounts — Mumbai)', at: daysAgo(17).toISOString() },
        { level: 3, action: 'APPROVED', approver: 'Karthik Reddy (Branch Head — Bengaluru)', at: daysAgo(15).toISOString() },
      ],
      description: 'Data pack used for hotspot connectivity during client-site visits.',
    },
  ];
  let claimsCreated = 0;
  for (const c of claims) {
    const employeeId = employeeIds[c.employeeCode];
    const exists = await prisma.expenseClaim.findFirst({
      where: { employeeId, title: c.title },
    });
    if (exists) continue;
    await prisma.expenseClaim.create({
      data: {
        companyId: company.id,
        employeeId,
        branchId: branchIds[c.branchKey], // branch-wise expense claim
        title: c.title,
        category: c.category,
        amount: c.amount,
        currency: 'INR',
        expenseDate: daysAgo(c.days),
        description: c.description,
        status: c.status,
        currentLevel: c.currentLevel,
        approvals: c.approvals,
      },
    });
    claimsCreated++;
  }
  console.log(`  Expense claims ....... ensured (${claims.length} across branches, ${claimsCreated} newly created)`);

  // ── 11. Leave balances ──────────────────────────────────────────────────
  for (const emp of DEMO_EMPLOYEES) {
    await prisma.leaveBalance.upsert({
      where: { employeeId: employeeIds[emp.code] },
      create: {
        employeeId: employeeIds[emp.code],
        companyId: company.id,
        casual: 12, medical: 10, earned: 15,
      },
      update: {},
    });
  }
  console.log(`  Leave balances ....... ensured (${DEMO_EMPLOYEES.length}: casual 12 / medical 10 / earned 15)`);

  // ── 12. Branch-wise attendance (last 3 weekdays, geofenced) ─────────────
  const workdays = lastWeekdays(3);
  const empRows = await prisma.employee.findMany({
    where: { companyId: company.id, employeeCode: { in: DEMO_EMPLOYEES.map((e) => e.code) } },
    select: { id: true, employeeCode: true, branchId: true },
  });
  const branchByKey = {};
  for (const b of DEMO_BRANCHES) branchByKey[b.key] = b;
  const codeToBranchKey = {};
  for (const emp of DEMO_EMPLOYEES) codeToBranchKey[emp.code] = emp.branchKey;
  let attendanceCreated = 0;
  for (const row of empRows) {
    const b = branchByKey[codeToBranchKey[row.employeeCode]];
    const i = parseInt(row.employeeCode.slice(-2), 10) || 0;
    for (const day of workdays) {
      const exists = await prisma.attendance.findFirst({
        where: { employeeId: row.id, date: day },
      });
      if (exists) continue;
      // IST times on a UTC-midnight date: 09:0X check-in, 18:0X check-out
      const checkIn = new Date(day.getTime() + (3 * 60 + 5 + (i % 6) * 2) * 60000);
      const checkOut = new Date(day.getTime() + (12 * 60 + 35 + (i % 4) * 5) * 60000);
      await prisma.attendance.create({
        data: {
          date: day,
          employeeId: row.id,
          companyId: company.id,
          branchId: row.branchId, // attendance recorded against the branch
          checkInTime: checkIn,
          checkOutTime: checkOut,
          checkInLatitude: b.latitude,
          checkInLongitude: b.longitude,
          checkOutLatitude: b.latitude,
          checkOutLongitude: b.longitude,
          verificationMethod: 'GPS_OR_WIFI',
          status: 'PRESENT',
          workingHours: Number(((checkOut - checkIn) / 3600000).toFixed(2)),
          overtimeHours: 0,
          isLate: false,
        },
      });
      attendanceCreated++;
    }
  }
  console.log(`  Attendance ........... ensured (last 3 weekdays x ${empRows.length} employees, ${attendanceCreated} newly created, branch-geofenced)`);

  // ── 13. Monthly Target Assignment & Performance Review demo ────────────
  const perfEmps = await prisma.employee.findMany({
    where: { companyId: company.id, employeeCode: { in: DEMO_EMPLOYEES.map((e) => e.code) } },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, role: true, reportingManagerId: true, employmentStatus: true },
  });
  const activePerfEmps = perfEmps.filter((e) => e.employmentStatus === 'ACTIVE');
  const ownerEmp = perfEmps.find((e) => e.role === 'OWNER');
  const gmEmp = perfEmps.find((e) => e.employeeCode === 'GZ-012') || perfEmps.find((e) => e.role === 'MANAGER');

  // OPEN approval chains — factory-style hierarchy, template-driven:
  // worker: Supervisor → Technical Manager → Production Manager → GM → MD
  const CHAINS = [
    {
      name: 'Factory Worker chain', appliesToRole: 'EMPLOYEE', isDefault: false,
      steps: [
        { level: 1, label: 'Supervisor', approverType: 'REPORTING_MANAGER', approverEmployeeId: null, isFinal: false },
        { level: 2, label: 'Technical Manager', approverType: 'DEPARTMENT_HEAD', approverEmployeeId: null, isFinal: false },
        { level: 3, label: 'Production Manager', approverType: 'BRANCH_HEAD', approverEmployeeId: null, isFinal: false },
        { level: 4, label: 'General Manager', approverType: 'SPECIFIC_EMPLOYEE', approverEmployeeId: gmEmp ? gmEmp.id : null, isFinal: false },
        { level: 5, label: 'Director / MD', approverType: 'COMPANY_HEAD', approverEmployeeId: null, isFinal: true },
      ],
    },
    {
      name: 'Manager chain', appliesToRole: null, isDefault: true,
      steps: [
        { level: 1, label: 'Department Head', approverType: 'DEPARTMENT_HEAD', approverEmployeeId: null, isFinal: false },
        { level: 2, label: 'General Manager', approverType: 'SPECIFIC_EMPLOYEE', approverEmployeeId: gmEmp ? gmEmp.id : null, isFinal: false },
        { level: 3, label: 'Director / MD', approverType: 'COMPANY_HEAD', approverEmployeeId: null, isFinal: true },
      ],
    },
  ];
  let chainsCreated = 0;
  for (const c of CHAINS) {
    const chainExists = await prisma.performanceApprovalTemplate.findFirst({
      where: { companyId: company.id, name: c.name },
    });
    if (chainExists) continue;
    const tpl = await prisma.performanceApprovalTemplate.create({
      data: { companyId: company.id, name: c.name, appliesToRole: c.appliesToRole, isDefault: c.isDefault },
    });
    for (const s of c.steps) {
      await prisma.performanceApprovalTemplateStep.create({
        data: {
          templateId: tpl.id, level: s.level, label: s.label,
          approverType: s.approverType, approverEmployeeId: s.approverEmployeeId, isFinal: s.isFinal,
        },
      });
    }
    chainsCreated++;
  }
  console.log(`  Performance chains ... ensured (${CHAINS.length} open approval template(s), ${chainsCreated} newly created)`);

  // Current-month cycle — an individual date per operation
  const nowD = new Date();
  const pMonth = nowD.getMonth() + 1;
  const pYear = nowD.getFullYear();
  const lastDay = new Date(pYear, pMonth, 0).getDate();
  const d = (day, endOfDay = false) => new Date(pYear, pMonth - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, 0, 0);
  let cycle = await prisma.performanceCycle.findFirst({
    where: { companyId: company.id, month: pMonth, year: pYear },
  });
  if (!cycle) {
    cycle = await prisma.performanceCycle.create({
      data: {
        companyId: company.id,
        name: `Monthly Targets — ${pYear}-${String(pMonth).padStart(2, '0')}`,
        month: pMonth,
        year: pYear,
        status: 'ACTIVE',
        assignmentStart: d(1),
        assignmentDeadline: d(5, true),
        acknowledgementDeadline: d(7, true),
        selfAssessmentStart: d(Math.min(25, lastDay - 3)),
        selfAssessmentDeadline: d(lastDay - 3, true),
        officerReviewDeadline: d(lastDay - 2, true),
        queryWindowStart: d(lastDay - 2),
        queryWindowEnd: d(lastDay - 1, true),
        approvalDeadline: d(lastDay, true),
        closureDate: d(lastDay, true),
        createdBy: ownerEmp ? ownerEmp.id : null,
      },
    });
  }
  console.log(`  Performance cycle .... ensured (${cycle.name} ACTIVE — individual date per operation)`);

  // Sample weighted targets for the first five staff members
  const TARGET_SETS = [
    [{ title: 'Assembly line throughput', deliverable: 'Run line A to plan', expectedOutcome: '≥ 95% of daily plan', weight: 60 },
     { title: 'Quality reject rate', deliverable: 'Own first-pass quality on the line', expectedOutcome: 'rejects ≤ 2%', weight: 40 }],
    [{ title: 'Dispatch SLA', deliverable: 'Clear same-day dispatch queue', expectedOutcome: '100% orders dispatched same day', weight: 60 },
     { title: 'Safety compliance', deliverable: 'Zero PPE violations in shift', expectedOutcome: '0 recorded violations', weight: 40 }],
    [{ title: 'Lead response time', deliverable: 'First response to new leads', expectedOutcome: '≤ 4 working hours', weight: 50 },
     { title: 'Order conversion', deliverable: 'Convert qualified demos', expectedOutcome: '≥ 3 signed orders', weight: 50 }],
    [{ title: 'Ticket resolution', deliverable: 'Resolve priority-1 tickets', expectedOutcome: '≤ 8h resolution', weight: 60 },
     { title: 'Knowledge base upkeep', deliverable: 'Document recurring fixes', expectedOutcome: '≥ 4 articles', weight: 40 }],
    [{ title: 'Reconciliation accuracy', deliverable: 'Daily cash + ledger reconciliation', expectedOutcome: '0 mismatches', weight: 50 },
     { title: 'Invoice processing', deliverable: 'Clear vendor invoice backlog', expectedOutcome: '100% within SLA', weight: 50 }],
  ];
  const targetEmps = activePerfEmps.filter((e) => e.role !== 'OWNER').slice(0, 5);
  let perfCreated = 0;
  for (let i = 0; i < targetEmps.length; i++) {
    const emp = targetEmps[i];
    const ecExists = await prisma.performanceEmployeeCycle.findFirst({
      where: { cycleId: cycle.id, employeeId: emp.id },
    });
    if (ecExists) continue;
    const ec = await prisma.performanceEmployeeCycle.create({
      data: {
        cycleId: cycle.id, companyId: company.id, employeeId: emp.id,
        status: 'PENDING_ACKNOWLEDGEMENT',
        reportingOfficerId: emp.reportingManagerId || (ownerEmp ? ownerEmp.id : null),
      },
    });
    const set = TARGET_SETS[i % TARGET_SETS.length];
    for (const t of set) {
      await prisma.performanceTarget.create({
        data: {
          cycleId: cycle.id, companyId: company.id, employeeCycleId: ec.id, employeeId: emp.id,
          title: t.title, deliverable: t.deliverable, expectedOutcome: t.expectedOutcome, weight: t.weight,
          dueDate: d(lastDay - 4, true),
          assignedById: emp.reportingManagerId || (ownerEmp ? ownerEmp.id : null),
          status: 'ASSIGNED',
        },
      });
    }
    perfCreated++;
  }
  console.log(`  Performance targets .. ensured (${targetEmps.length} employee(s) × 2 weighted targets, ${perfCreated} newly created)`);

  // Demo progression: first employee has acknowledged + self-assessed already
  if (targetEmps[0]) {
    const ec0 = await prisma.performanceEmployeeCycle.findFirst({
      where: { cycleId: cycle.id, employeeId: targetEmps[0].id },
    });
    if (ec0 && ec0.status === 'PENDING_ACKNOWLEDGEMENT') {
      const targets0 = await prisma.performanceTarget.findMany({ where: { employeeCycleId: ec0.id } });
      const ackAt = new Date();
      for (const t of targets0) {
        await prisma.performanceTarget.update({
          where: { id: t.id },
          data: {
            status: 'SELF_ASSESSED',
            acknowledgedAt: ackAt,
            selfSubmittedAt: ackAt,
            selfStatus: 'COMPLETED',
            selfAchievementPct: 85,
            selfRemarks: 'Delivered as planned, minor spill-over to next week.',
          },
        });
      }
      await prisma.performanceEmployeeCycle.update({
        where: { id: ec0.id },
        data: { status: 'SELF_ASSESSED', selfSubmittedAt: ackAt },
      });
      console.log(`  Performance demo ..... progressed (${targetEmps[0].employeeCode} acknowledged + self-assessed — ready for officer review)`);
    }
  }

  // ── 14. Designations (job titles + per-designation page access) ─────────
  // v3.9.7: designations double as the permission sets edited in
  // Settings → User Access. Seeding them demonstrates "admin can grant
  // each page to each employee" and fills the designation field on payslips.
  const DESIG = [
    { name: 'Director & CEO', base: 'OWNER', color: '#F97316', employees: ['GZ-001'] },
    { name: 'Branch Head', base: 'MANAGER', color: '#3B82F6', employees: ['GZ-002', 'GZ-008', 'GZ-012'] },
    { name: 'HR Head', base: 'HR_HEAD', color: '#8B5CF6', employees: ['GZ-003'] },
    { name: 'HR Executive', base: 'EMPLOYEE', color: '#6366F1', employees: ['GZ-004', 'GZ-009', 'GZ-013'] },
    { name: 'Accounts Executive', base: 'EMPLOYEE', color: '#14B8A6', employees: ['GZ-005', 'GZ-010'] },
    { name: 'Operations Executive', base: 'EMPLOYEE', color: '#F59E0B', employees: ['GZ-006', 'GZ-015'] },
    { name: 'Sales Executive', base: 'EMPLOYEE', color: '#EC4899', employees: ['GZ-011'] },
    { name: 'Technical Support Engineer', base: 'EMPLOYEE', color: '#06B6D4', employees: ['GZ-014'] },
    { name: 'Security Officer', base: 'EMPLOYEE', color: '#64748B', employees: [GUARD_DEMO_CODE] },
  ];
  const viewFor = (base) => {
    const selfService = ['dashboard', 'attendance', 'leave', 'payslips', 'expenses', 'tasks', 'documents', 'messages', 'performance_monthly', 'surveys', 'org_chart', 'shift_swaps', 'shift_swaps_request', 'loans'];
    const admin = ['employees', 'leave_approvals', 'reports', 'schedules', 'onboarding', 'recruitment', 'training', 'payroll', 'payroll_console', 'ai_studio', 'ocr_assistant', 'designations', 'user_access', 'leave_policies', 'manage_schedules', 'documents_admin', 'appraisal', 'assets', 'outsource', 'resignation', 'settings'];
    const mods = [...selfService];
    if (base === 'MANAGER' || base === 'HR_HEAD' || base === 'OWNER' || base === 'SUPER_ADMIN') mods.push(...admin);
    if (base === 'OWNER' || base === 'SUPER_ADMIN') mods.push('billing');
    const perms = {};
    for (const k of mods) perms[k] = (base === 'HR_HEAD' || base === 'OWNER' || base === 'SUPER_ADMIN') ? ['view', 'create', 'edit', 'delete'] : ['view'];
    for (const k of ['leave', 'expenses', 'tasks', 'documents', 'messages', 'performance_monthly']) {
      perms[k] = ['view', 'create', 'edit'];
    }
    return perms;
  };
  const widgetsFor = (base) => base === 'EMPLOYEE'
    ? ['leave_balance', 'team_overview', 'quick_reports']
    : ['welcome_banner', 'clock_in_widget', 'attendance_stats', 'employee_stats', 'team_activity', 'announcements', 'quick_actions', 'payroll_summary'];
  const desigIds = {};
  for (const d1 of DESIG) {
    const rec = await prisma.designation.upsert({
      where: { companyId_name: { companyId: company.id, name: d1.name } },
      create: {
        companyId: company.id,
        name: d1.name,
        description: `${d1.name} — seeded demo designation`,
        baseRole: d1.base,
        color: d1.color,
        isDefault: d1.base === 'EMPLOYEE',
        sidebarModules: Object.keys(viewFor(d1.base)),
        modulePermissions: viewFor(d1.base),
        dashboardWidgets: widgetsFor(d1.base),
      },
      update: {
        baseRole: d1.base,
        sidebarModules: Object.keys(viewFor(d1.base)),
        modulePermissions: viewFor(d1.base),
        dashboardWidgets: widgetsFor(d1.base),
      },
    });
    desigIds[d1.name] = rec.id;
    for (const code of d1.employees) {
      await prisma.employee.updateMany({
        where: { id: employeeIds[code], companyId: company.id },
        data: { designationId: rec.id },
      });
    }
  }
  console.log(`  Designations ......... ensured (${DESIG.length} designation(s) with per-designation page access, linked to all employees)`);

  // ── 15. Salary templates per designation band (payroll template mgmt) ───
  const SALARY_TEMPLATES = [
    { name: 'Entry Level Band', basic: 40, hra: 20, conveyance: 1600, medical: 1250, special: 0 },
    { name: 'Mid-Senior Band', basic: 45, hra: 20, conveyance: 2400, medical: 1500, special: 2000 },
    { name: 'Leadership Band', basic: 35, hra: 25, conveyance: 4000, medical: 2000, special: 5000 },
  ];
  for (const t of SALARY_TEMPLATES) {
    // SalaryTemplate has no unique constraint on name — find-or-create
    const existingTemplate = await prisma.salaryTemplate.findFirst({
      where: { companyId: company.id, name: t.name },
    });
    const templateData = {
      description: `${t.name} salary structure (Basic ${t.basic}%, HRA ${t.hra}% of CTC)`,
      basicPercentOfCtc: t.basic,
      hraPercentOfCtc: t.hra,
      pfPercentOfBasic: 12,
      conveyanceFixed: t.conveyance,
      medicalFixed: t.medical,
      profTaxFixed: 200,
    };
    if (existingTemplate) {
      await prisma.salaryTemplate.update({ where: { id: existingTemplate.id }, data: templateData });
    } else {
      await prisma.salaryTemplate.create({
        data: {
          companyId: company.id,
          name: t.name,
          ...templateData,
          customComponents: t.special
            ? [{ id: `sp-${t.name.toLowerCase().replace(/[^a-z]/g, '')}`, name: 'Special Allowance', type: 'EARNING', calculationType: 'FIXED', value: t.special }]
            : [],
        },
      });
    }
  }
  console.log(`  Salary templates ..... ensured (${SALARY_TEMPLATES.length} reusable band(s) for Payroll → Templates)`);

  // ── 16. Payroll history (previous month, PAID) so payslips & reports work ─
  const today = new Date();
  const prevMonth = today.getMonth() === 0 ? 12 : today.getMonth();
  const prevYear = today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear();
  const paidEmpRows = await prisma.employee.findMany({
    where: { companyId: company.id, employmentStatus: 'ACTIVE', employeeCode: { in: DEMO_EMPLOYEES.map((e) => e.code) } },
    select: { id: true, employeeCode: true, designation: { select: { name: true } } },
    orderBy: { employeeCode: 'asc' },
  });
  const CTC_BY_INDEX = [85000, 62000, 54000, 50000, 46000, 42000, 38000, 35000, 32000, 30000, 28000, 26000, 24000, 22000];
  const processedBy = (ownerEmp && ownerEmp.id) || null;
  const monthCtc = (i) => CTC_BY_INDEX[i % CTC_BY_INDEX.length];
  let payrollCreated = 0;
  for (let idx = 0; idx < Math.min(paidEmpRows.length, 8); idx++) {
    const emp = paidEmpRows[idx];
    const exists = await prisma.payrollRecord.findFirst({
      where: { employeeId: emp.id, month: prevMonth, year: prevYear },
    });
    if (exists) continue;
    const ctc = monthCtc(idx);
    const band = ctc >= 70000 ? SALARY_TEMPLATES[2] : ctc >= 45000 ? SALARY_TEMPLATES[1] : SALARY_TEMPLATES[0];
    const basic = Math.round((ctc * band.basic) / 100);
    const hra = Math.round((ctc * band.hra) / 100);
    const special = band.special;
    const pf = Math.round((basic * 12) / 100);
    const profTax = 200;
    const totalDays = 22;
    const earnings = {
      basic,
      hra,
      conveyance: band.conveyance,
      medical: band.medical,
      ...(special ? { special } : {}),
      total: basic + hra + band.conveyance + band.medical + special,
    };
    const deductions = { pf, professionalTax: profTax, total: pf + profTax };
    await prisma.payrollRecord.create({
      data: {
        companyId: company.id,
        employeeId: emp.id,
        month: prevMonth,
        year: prevYear,
        totalWorkingDays: totalDays,
        presentDays: totalDays,
        unpaidLeaves: 0,
        overtimeHours: 0,
        basicPay: basic,
        allowances: earnings.total - basic,
        deductions: deductions.total,
        netSalary: earnings.total - deductions.total,
        arrearsPay: 0,
        status: 'PAID',
        processedById: processedBy,
        processedDate: new Date(prevYear, prevMonth - 1, 28),
        breakdown: {
          earnings,
          deductions,
          meta: {
            companyName: 'Globiz Demo Co',
            companyAddress: 'Office No. 402, Tech Park One, Pune, Maharashtra 411004',
            totalWorkingDays: totalDays,
            paidDays: totalDays,
          },
        },
      },
    });
    payrollCreated++;
  }
  console.log(`  Payroll history ...... ensured (previous month ${prevMonth}/${prevYear}, PAID — ${payrollCreated} newly created for payslips & reports)`);

  // Payroll console run history for the paid month (PayrollBatchRun)
  const existingRun = await prisma.payrollBatchRun.findFirst({
    where: { companyId: company.id, month: prevMonth, year: prevYear },
  });
  if (!existingRun) {
    await prisma.payrollBatchRun.create({
      data: {
        companyId: company.id,
        month: prevMonth,
        year: prevYear,
        status: 'COMPLETED',
        totalEmployees: paidEmpRows.length,
        processedCount: paidEmpRows.length,
        successCount: paidEmpRows.length,
        skippedCount: 0,
        startedAt: new Date(prevYear, prevMonth - 1, 28, 10, 0),
        completedAt: new Date(prevYear, prevMonth - 1, 28, 10, 30),
        createdById: processedBy,
      },
    });
    console.log('  Payroll batch run .... ensured (COMPLETED console run for the paid month)');
  }

  // ── 17. Assets + assignments ────────────────────────────────────────────
  const ASSETS = [
    { tag: 'GZ-AST-001', name: 'Dell XPS 15 Laptop', brand: 'Dell', model: 'XPS 15 9530', cost: 165000, status: 'ASSIGNED' },
    { tag: 'GZ-AST-002', name: 'MacBook Air M3', brand: 'Apple', model: 'MacBook Air 13"', cost: 114900, status: 'ASSIGNED' },
    { tag: 'GZ-AST-003', name: 'ThinkPad T14', brand: 'Lenovo', model: 'T14 Gen 4', cost: 92000, status: 'AVAILABLE' },
    { tag: 'GZ-AST-004', name: 'iPhone 14', brand: 'Apple', model: 'A2882', cost: 79900, status: 'ASSIGNED' },
    { tag: 'GZ-AST-005', name: 'Ergonomic Desk Chair', brand: 'Green Soul', model: 'Berlin', cost: 14500, status: 'AVAILABLE' },
    { tag: 'GZ-AST-006', name: 'Epson Projector', brand: 'Epson', model: 'EB-X06', cost: 52000, status: 'AVAILABLE' },
  ];
  const assignable = paidEmpRows.slice(0, 3);
  let assetIdx = 0;
  for (const a of ASSETS) {
    const existing = await prisma.asset.findUnique({
      where: { companyId_assetTag: { companyId: company.id, assetTag: a.tag } },
    });
    if (existing) { assetIdx++; continue; }
    const assignee = a.status === 'ASSIGNED' ? assignable[assetIdx % Math.max(assignable.length, 1)] : null;
    const asset = await prisma.asset.create({
      data: {
        companyId: company.id,
        assetTag: a.tag,
        name: a.name,
        brand: a.brand,
        model: a.model,
        serialNumber: `SN-${a.tag}`,
        purchaseDate: new Date(today.getFullYear(), 0, 15),
        purchaseCost: a.cost,
        status: a.status,
        condition: 'NEW',
        location: 'Head Office – Pune',
        currentAssigneeId: assignee ? assignee.id : null,
      },
    });
    if (assignee) {
      await prisma.assetAssignment.create({
        data: {
          companyId: company.id,
          assetId: asset.id,
          employeeId: assignee.id,
          assignedById: processedBy,
          dueReturnDate: new Date(today.getTime() + 180 * 24 * 60 * 60 * 1000),
          status: 'ASSIGNED',
        },
      });
    }
    assetIdx++;
  }
  console.log(`  Assets ............... ensured (${ASSETS.length} asset(s), 3 assigned to employees)`);

  // ── 18. Loans & advances ────────────────────────────────────────────────
  const loanCandidates = paidEmpRows.slice(3, 5);
  const LOANS = [
    { type: 'SALARY_ADVANCE', principal: 30000, emi: 10000, months: 3, status: 'ACTIVE', reason: 'Family medical expense' },
    { type: 'PERSONAL_LOAN', principal: 60000, emi: 5500, months: 12, status: 'PENDING', reason: 'Home renovation' },
  ];
  for (let li = 0; li < LOANS.length; li++) {
    const l = LOANS[li];
    const emp = loanCandidates[li % Math.max(loanCandidates.length, 1)];
    if (!emp) break;
    const exists = await prisma.employeeLoan.findFirst({
      where: { employeeId: emp.id, type: l.type, status: { in: ['PENDING', 'APPROVED', 'ACTIVE'] } },
    });
    if (exists) continue;
    await prisma.employeeLoan.create({
      data: {
        companyId: company.id,
        employeeId: emp.id,
        type: l.type,
        principalAmount: l.principal,
        interestRate: 0,
        tenureMonths: l.months,
        monthlyEmi: l.emi,
        disbursedDate: l.status === 'ACTIVE' ? new Date(today.getFullYear(), today.getMonth() - 1, 5) : null,
        deductionStartMonth: l.status === 'ACTIVE' ? today.getMonth() + 1 : null,
        deductionStartYear: l.status === 'ACTIVE' ? today.getFullYear() : null,
        status: l.status,
        remainingBalance: l.status === 'ACTIVE' ? l.principal - l.emi : l.principal,
        totalPaid: l.status === 'ACTIVE' ? l.emi : 0,
        reason: l.reason,
        approvedById: l.status === 'ACTIVE' ? processedBy : null,
      },
    });
  }
  console.log(`  Loans & advances ..... ensured (1 active salary advance EMI + 1 pending personal loan)`);

  // ── 19. Documents (company policies + personal doc) ─────────────────────
  const DOC_POLICY_HR = employeeIds['GZ-003'] || processedBy;
  const POLICIES = [
    { name: 'Employee Handbook 2026', cat: 'COMPANY' },
    { name: 'Leave & Attendance Policy', cat: 'COMPANY' },
    { name: 'Code of Conduct', cat: 'COMPANY' },
  ];
  for (const p of POLICIES) {
    const exists = await prisma.document.findFirst({
      where: { companyId: company.id, name: p.name },
    });
    if (exists) continue;
    await prisma.document.create({
      data: {
        name: p.name,
        category: p.cat,
        status: 'VERIFIED',
        fileUrl: null,
        requiresSign: true,
        isSigned: false,
        companyId: company.id,
        uploadedById: DOC_POLICY_HR,
      },
    });
  }
  const emp0 = paidEmpRows[0];
  if (emp0) {
    const existsPersonal = await prisma.document.findFirst({
      where: { employeeId: emp0.id, name: 'Degree Certificate' },
    });
    if (!existsPersonal) {
      await prisma.document.create({
        data: {
          name: 'Degree Certificate',
          category: 'PERSONAL',
          status: 'SUBMITTED',
          employeeId: emp0.id,
          companyId: company.id,
          uploadedById: emp0.id,
        },
      });
    }
  }
  console.log(`  Documents ............ ensured (3 company policies + 1 personal document)`);

  // ── 20. Tasks ───────────────────────────────────────────────────────────
  const TASKS = [
    { code: 'GZ-006', title: 'Prepare monthly ops report', status: 'IN_PROGRESS', due: 7 },
    { code: 'GZ-011', title: 'Follow up with Zenith Fintech renewal', status: 'PENDING', due: 4 },
    { code: 'GZ-014', title: 'Resolve ticket backlog (BR-2)', status: 'PENDING', due: 3 },
    { code: 'GZ-005', title: 'Reconcile branch expense claims', status: 'COMPLETED', due: -2 },
  ];
  for (const t of TASKS) {
    const emp = employeeIds[t.code];
    if (!emp) continue;
    const exists = await prisma.task.findFirst({
      where: { employeeId: emp, title: t.title, companyId: company.id },
    });
    if (exists) continue;
    await prisma.task.create({
      data: {
        companyId: company.id,
        employeeId: emp,
        title: t.title,
        description: 'Seeded demo task — visible in the Tasks module and dashboard.',
        status: t.status,
        dueDate: new Date(today.getTime() + t.due * 24 * 60 * 60 * 1000),
        source: 'MANUAL',
      },
    });
  }
  console.log(`  Tasks ................ ensured (4 demo tasks across branches)`);

  // ── 21. Training: categories, competencies, programs ────────────────────
  const TCATS = [
    { code: 'ONB', name: 'Onboarding & Compliance', color: '#6366F1' },
    { code: 'TECH', name: 'Technical Skills', color: '#06B6D4' },
  ];
  for (const c of TCATS) {
    await prisma.trainingCategory.upsert({
      where: { companyId_code: { companyId: company.id, code: c.code } },
      create: { companyId: company.id, name: c.name, code: c.code, description: `${c.name} training track`, color: c.color },
      update: {},
    });
  }
  const COMPS = [
    { code: 'C-COMPL', name: 'Statutory Compliance', cat: 'Compliance' },
    { code: 'C-SUPPORT', name: 'Customer Support Handling', cat: 'Operational' },
  ];
  for (const c of COMPS) {
    await prisma.competency.upsert({
      where: { companyId_code: { companyId: company.id, code: c.code } },
      create: { companyId: company.id, name: c.name, code: c.code, category: c.cat, description: `${c.name} competency` },
      update: {},
    });
  }
  const PROGS = [
    { code: 'TP-POSH', title: 'POSH Awareness & Prevention', cat: 'ONB', hours: 4, aud: 'All employees' },
    { code: 'TP-SUPPORT-L1', title: 'Support Desk Level 1 Certification', cat: 'TECH', hours: 16, aud: 'Technical Support team' },
  ];
  for (const p of PROGS) {
    const cat = await prisma.trainingCategory.findUnique({
      where: { companyId_code: { companyId: company.id, code: p.cat } },
    });
    await prisma.trainingProgram.upsert({
      where: { companyId_programCode: { companyId: company.id, programCode: p.code } },
      create: {
        companyId: company.id,
        programCode: p.code,
        title: p.title,
        categoryId: cat ? cat.id : null,
        description: `${p.title} — seeded demo program`,
        objectives: 'Complete the assessment with a passing score.',
        deliveryMethod: 'HYBRID',
        plannedHours: p.hours,
        passingScore: 70,
        targetAudience: p.aud,
        status: 'PUBLISHED',
      },
      update: { status: 'PUBLISHED', plannedHours: p.hours },
    });
  }
  console.log(`  Training ............. ensured (2 categories, 2 competencies, 2 published programs)`);

  // ── 22. Outsource clients + placements ──────────────────────────────────
  const OUT_CLIENTS = [
    { name: 'Acme Retail Pvt Ltd', person: 'Rohit Sharma', email: 'rohit@acmeretail.example', industry: 'Retail', gstin: '27AACCA1234A1Z5' },
    { name: 'Zenith Fintech LLP', person: 'Meera Joshi', email: 'meera@zenithfintech.example', industry: 'Fintech', gstin: '29AAGCZ9876B1Z2' },
  ];
  const outClientIds = {};
  for (const c of OUT_CLIENTS) {
    const exists = await prisma.outsourceClient.findFirst({
      where: { companyId: company.id, name: c.name },
    });
    const rec = exists
      ? await prisma.outsourceClient.update({ where: { id: exists.id }, data: { contactPerson: c.person, email: c.email, industry: c.industry, gstin: c.gstin } })
      : await prisma.outsourceClient.create({
          data: {
            companyId: company.id,
            name: c.name,
            contactPerson: c.person,
            email: c.email,
            phone: '+91 90000 00000',
            address: 'Business Bay, India',
            gstin: c.gstin,
            industry: c.industry,
            status: 'ACTIVE',
          },
        });
    outClientIds[c.name] = rec.id;
  }
  const placementEmps = paidEmpRows.slice(5, 7);
  const PLACE = [
    { client: 'Acme Retail Pvt Ltd', roleAtClient: 'Store Operations Lead', rate: 45000 },
    { client: 'Zenith Fintech LLP', roleAtClient: 'KYC Analyst', rate: 52000 },
  ];
  for (let pi = 0; pi < PLACE.length; pi++) {
    const emp = placementEmps[pi % Math.max(placementEmps.length, 1)];
    if (!emp) break;
    const exists = await prisma.outsourcePlacement.findFirst({
      where: { companyId: company.id, employeeId: emp.id, clientId: outClientIds[PLACE[pi].client], status: 'ACTIVE' },
    });
    if (exists) continue;
    await prisma.outsourcePlacement.create({
      data: {
        companyId: company.id,
        clientId: outClientIds[PLACE[pi].client],
        employeeId: emp.id,
        roleAtClient: PLACE[pi].roleAtClient,
        startDate: new Date(today.getFullYear(), Math.max(today.getMonth() - 2, 0), 1),
        billingRate: PLACE[pi].rate,
        billingType: 'MONTHLY',
        status: 'ACTIVE',
        notes: 'Seeded demo placement — visible in the Outsource module.',
      },
    });
  }
  console.log(`  Outsource ............ ensured (2 clients, 2 active placements)`);

  // ── 23. Richer attendance history for report generation ────────────────
  const workdaysLong = lastWeekdays(12);
  let longCreated = 0;
  for (const row of empRows) {
    const b = branchByKey[codeToBranchKey[row.employeeCode]];
    const i = parseInt(row.employeeCode.slice(-2), 10) || 0;
    for (const day of workdaysLong) {
      const exists = await prisma.attendance.findFirst({
        where: { employeeId: row.id, date: day },
      });
      if (exists) continue;
      const isLate = (day.getDate() + i) % 9 === 0;
      const checkInH = isLate ? 3 * 60 + 45 : 3 * 60 + 5 + (i % 6) * 2;
      const absent = (day.getDate() + i) % 29 === 0;
      const checkIn = new Date(day.getTime() + checkInH * 60000);
      const checkOut = absent ? null : new Date(day.getTime() + (12 * 60 + 35 + (i % 4) * 5) * 60000);
      await prisma.attendance.create({
        data: {
          date: day,
          employeeId: row.id,
          companyId: company.id,
          branchId: row.branchId,
          checkInTime: absent ? null : checkIn,
          checkOutTime: checkOut,
          checkInLatitude: b.latitude,
          checkInLongitude: b.longitude,
          checkOutLatitude: b.latitude,
          checkOutLongitude: b.longitude,
          verificationMethod: 'GPS_OR_WIFI',
          status: absent ? 'ABSENT' : isLate ? 'LATE' : 'PRESENT',
          workingHours: checkOut ? Number(((checkOut - checkIn) / 3600000).toFixed(2)) : 0,
          overtimeHours: 0,
          isLate,
        },
      });
      longCreated++;
    }
  }
  console.log(`  Attendance (extended)  ensured (last 12 weekdays incl. late/absent days — ${longCreated} newly created, feeds all attendance reports)`);
}

/**
 * Unified User hub backfill: one User row per PlatformUser + Employee.
 * Employees WITHOUT an email (no-email staff like the demo security guard)
 * have no User-hub row — they log in directly against the Employee record
 * via loginUsername / employeeCode (password hash on the Employee row).
 * Idempotent — safe to re-run.
 */
async function backfillUserHub() {
  const [platformUsers, employees] = await Promise.all([
    prisma.platformUser.findMany(),
    prisma.employee.findMany(),
  ]);
  let pCount = 0;
  for (const pu of platformUsers) {
    await prisma.user.upsert({
      where: { email: pu.email.toLowerCase() },
      create: {
        email: pu.email.toLowerCase(),
        password: pu.password,
        scope: 'PLATFORM',
        role: pu.role,
        displayName: `${pu.firstName} ${pu.lastName}`.trim(),
        platformUserId: pu.id,
        isActive: pu.isActive,
      },
      update: {
        password: pu.password,
        platformUserId: pu.id,
        role: pu.role,
        isActive: pu.isActive,
      },
    });
    pCount++;
  }
  let eCount = 0;
  let skippedNoEmail = 0;
  for (const emp of employees) {
    // No-email staff resolve through Employee.loginUsername/employeeCode at
    // login, not through the User hub (User.email is required + unique).
    if (!emp.email) {
      skippedNoEmail++;
      continue;
    }
    const email = emp.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.employeeId === emp.id) {
      await prisma.user.update({
        where: { email },
        data: {
          password: emp.password,
          role: emp.role,
          companyId: emp.companyId,
          isActive: !['TERMINATED', 'RESIGNED'].includes(emp.employmentStatus),
        },
      });
      eCount++;
      continue;
    }
    if (!existing) {
      await prisma.user.create({
        data: {
          email,
          password: emp.password,
          scope: 'COMPANY',
          role: emp.role,
          displayName: `${emp.firstName} ${emp.lastName}`.trim(),
          companyId: emp.companyId,
          employeeId: emp.id,
          isActive: !['TERMINATED', 'RESIGNED'].includes(emp.employmentStatus),
        },
      }).catch(async () => {
        // Legacy duplicate on the unique employeeId — refresh that row
        const dup = await prisma.user.findFirst({
          where: { employeeId: emp.id },
        });
        if (dup) {
          await prisma.user
            .update({ where: { id: dup.id }, data: { email } })
            .catch(() => {});
        }
      });
    } else if (existing.employeeId && existing.employeeId !== emp.id) {
      // Email belongs to ANOTHER employee profile — leave that row untouched
      console.log(
        `  User hub .............. skipped (${email} already linked to another profile)`,
      );
    } else {
      // Email exists as an unlinked row (e.g. a platform user with the same
      // address) — link the employee profile to it
      await prisma.user
        .update({
          where: { email },
          data: { employeeId: emp.id },
        })
        .catch(() => {});
    }
    eCount++;
  }
  // Back-link profiles to their hub rows
  await prisma.$executeRawUnsafe(
    `UPDATE "Employee" e SET "userId" = u.id FROM "User" u WHERE u."employeeId" = e.id AND e."userId" IS NULL`,
  ).catch(() => {});
  await prisma.$executeRawUnsafe(
    `UPDATE "PlatformUser" p SET "userId" = u.id FROM "User" u WHERE u."platformUserId" = p.id AND p."userId" IS NULL`,
  ).catch(() => {});
  console.log(`  User hub ............ synced (${eCount} employee(s), ${pCount} platform user(s)${skippedNoEmail ? `, ${skippedNoEmail} no-email employee(s) skipped` : ''})`);
}

async function main() {
  const platformOnly = process.argv.includes('--platform-only');
  const withDemo = !platformOnly; // demo company is the default; --with-demo kept for compatibility
  console.log('\n=== GlobizHR seed (branch-rooted demo) ===\n');
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL missing — copy .env.example to .env first.');
    process.exit(1);
  }

  await seedSystemConfig();
  await seedSuperAdmin();
  await seedPlatformStaff();
  await seedPlans();
  await seedEntitlementMatrix();
  await seedCoupons();
  await seedFeatureFlags();
  if (withDemo) await seedDemoCompany();
  await backfillUserHub();

  console.log('\n--- Login credentials ---');
  console.log(`PLATFORM — SaaS OWNER (SUPER_ADMIN)  ${SUPER_ADMIN_EMAIL}  /  ${SUPER_ADMIN_PASSWORD}`);
  console.log(`PLATFORM — staff (admin/billing/support/analyst @globizhr.com)  /  ${PLATFORM_STAFF_PASSWORD}`);
  if (withDemo) {
    console.log(`TENANT — OWNER (business owner)      admin@globizdemo.test  /  ${DEMO_PASSWORD}`);
    console.log(`TENANT — HR HEAD                     priya.deshmukh@globizdemo.test  /  ${DEMO_PASSWORD}`);
    console.log(`TENANT — BRANCH HEADS                rahul.kulkarni@ / sneha.rao@ / karthik.reddy@globizdemo.test  /  ${DEMO_PASSWORD}`);
    // NO-EMAIL STAFF DEMO: documented demo password (see GUARD_DEMO_PASSWORD
    // above) — logs in with loginUsername or employee code, no email needed.
    console.log(`TENANT — NO-EMAIL GUARD              username "${GUARD_DEMO_USERNAME}" or code "${GUARD_DEMO_CODE}"  /  ${GUARD_DEMO_PASSWORD}  (email: none)`);
  }
  console.log('\nManage more super admins:  node scripts/manage-superadmin.js create <email> <password>\n');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
