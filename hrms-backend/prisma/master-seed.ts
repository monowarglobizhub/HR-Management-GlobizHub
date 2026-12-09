// ============================================================================
// GlobizHR — MASTER DEMO SEED (prisma/master-seed.ts)
// "Full in details master seed file with everything from payroll to attendance
//  and everything demo data" — CEO requirement, Dec 2026.
//
// Seeds ONE complete demo tenant modeled on the real customer:
//   Company      "ZN Synergies Pvt Ltd" (Tamil Nadu / Chennai)
//   Branches     "MAA — Chennai" (HQ), "AMBUR", "AIR — Airport"
//   Departments  Production, HR, Finance, Admin, Sales, Quality
//   Shifts       General 09:00-18:00 · Morning 06:00-14:00 · Night 22:00-06:00
//   24 employees across branches/departments/shifts with codes, joining
//     dates, bank (HDFC-style), PAN, UAN, ESIC IP (PII encrypted with the
//     same AES-256-GCM helper the app uses), SalaryStructures (some gross
//     ≤ ₹21,000 so ESIC applies, some above so it does not)
//   FULL attendance for the PREVIOUS calendar month for every employee ×
//     every day: on-time ~09:00 punches, late +12..40m days, ABSENT rows,
//     ON_LEAVE days matching LeaveRequests, HALF_DAYs, night-shift punches
//     crossing midnight (22:00 → 06:00), OD/outdoor days for field staff
//   Leave: 4 policies, allocations + balances, approved AND pending requests
//   Payroll: previous-month PayrollRecord for ALL employees (same computation
//     shape as PayrollService.generateMonthlyPayroll incl. the breakdown
//     snapshot) — 3 PAID / 8 APPROVED / 13 DRAFT
//   Plus: 5 expense claims, 2 loans w/ EMI + repayment, 6 assets (3
//     assigned), documents w/ verification states, 2 training programs +
//     plan + sessions + enrollments + assessments + competencies, 6 tasks
//     (open/overdue/done), 3 appraisal cycles with reviews, onboarding
//     cases, 2 job requisitions + 3 candidates + applications, announcements
//
// IDEMPOTENT: every write is an upsert or a guarded find-first-then-create.
// Employee passwords are only written on CREATE so app-level password
// changes survive re-seeding. Safe to re-run any number of times.
//
// Run:   bun prisma/master-seed.ts        (from hrms-backend/)
// Env:   reads hrms-backend/.env (DATABASE_URL), same convention as
//        scripts/seed.js / prisma.config.ts. Requires `prisma generate`.
// ============================================================================

import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ override: true, path: resolve(__dirname, '.env') });

// Seeded PII (PAN / bank / UAN) is encrypted with the SAME helper the app
// uses. If the deployment does not define ENCRYPTION_KEY we fall back to a
// documented demo key so `bun prisma/master-seed.ts` works out of the box —
// run the backend with the same key to decrypt these fields.
process.env.ENCRYPTION_KEY ||= '4f1c9a2b7e6d3c8f0a5b4c9d8e7f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f';

import { PrismaClient } from '../generated/prisma/client';
import type {
  ApplicationStatus,
  EmployeeRole,
  EmploymentStatus,
  ExpenseCategory,
  Gender,
  JobRequisitionStatus,
  RecruitmentEmploymentType,
  WorkplaceType,
} from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { encrypt } from '../src/common/utils/encryption.util';
import {
  calculateStateProfessionalTax,
} from '../src/payroll/statutory-compliance/common/state-statutory.util';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const DEMO_PASSWORD = 'Test@12345';
const COMPANY_EMAIL = 'znsynergies.demo@globizhr.test';
const COMPANY_NAME = 'ZN Synergies Pvt Ltd';

// Today: the seed fills the PREVIOUS calendar month (attendance + payroll).
const TODAY = new Date();
const PREV_MONTH = TODAY.getMonth() === 0 ? 12 : TODAY.getMonth();
const PREV_YEAR = TODAY.getMonth() === 0 ? TODAY.getFullYear() - 1 : TODAY.getFullYear();
const DAYS_IN_PREV_MONTH = new Date(Date.UTC(PREV_YEAR, PREV_MONTH, 0)).getUTCDate();

// ── Time helpers ────────────────────────────────────────────────────────────
// Attendance convention (must line up with attendance.service.ts's
// getTenantDayBounds in Asia/Kolkata): the Attendance.date is the UTC
// midnight of the calendar day, punches are real UTC instants whose IST
// wall-clock time equals the intended shift time.
const IST_OFFSET_MIN = 330; // UTC+5:30

/** UTC midnight of an Indian calendar day (the Attendance.date value). */
function istDayDate(day: number): Date {
  return new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, day, 0, 0, 0));
}

/** UTC instant whose IST wall clock reads hh:mm on the given day. */
function istPunch(day: number, hour: number, minute: number): Date {
  return new Date(
    Date.UTC(PREV_YEAR, PREV_MONTH - 1, day, 0, 0, 0) +
      (hour * 60 + minute - IST_OFFSET_MIN) * 60_000,
  );
}

/** Calendar day is a Sunday (IST)? */
function isSunday(day: number): boolean {
  return istDayDate(day).getUTCDay() === 0;
}

/** Deterministic pseudo-random 0..99 per (employee index, day). */
function h(empIdx: number, day: number, salt = 0): number {
  const x = Math.sin(empIdx * 97 + day * 13 + salt * 7) * 10000;
  return Math.floor((x - Math.floor(x)) * 100);
}

// ── Demo org data ───────────────────────────────────────────────────────────
const BRANCHES = [
  {
    key: 'MAA', name: 'MAA — Chennai', isHeadquarters: true,
    city: 'Chennai', state: 'Tamil Nadu', address: 'No. 12, Industrial Estate Road, Guindy, Chennai 600032',
    latitude: 13.0827, longitude: 80.2707, allowedRadiusMeters: 150,
  },
  {
    key: 'AMBUR', name: 'AMBUR', isHeadquarters: false,
    city: 'Ambur', state: 'Tamil Nadu', address: 'SF No. 88, Vaniyambadi Road, Ambur 635802',
    latitude: 12.7902, longitude: 78.7165, allowedRadiusMeters: 200,
  },
  {
    key: 'AIR', name: 'AIR — Airport', isHeadquarters: false,
    city: 'Chennai', state: 'Tamil Nadu', address: 'Cargo Complex, Chennai International Airport, Meenambakkam 600027',
    latitude: 12.9941, longitude: 80.1709, allowedRadiusMeters: 250,
  },
];

const DEPARTMENTS = ['Production', 'HR', 'Finance', 'Admin', 'Sales', 'Quality'];

const SHIFTS = [
  { name: 'General', startTime: '09:00', endTime: '18:00', isNightShift: false },
  { name: 'Morning', startTime: '06:00', endTime: '14:00', isNightShift: false },
  { name: 'Night', startTime: '22:00', endTime: '06:00', isNightShift: true },
];

const DESIGNATIONS = [
  { name: 'Director & CEO', baseRole: 'OWNER', color: '#F97316' },
  { name: 'Branch Manager', baseRole: 'MANAGER', color: '#3B82F6' },
  { name: 'HR Head', baseRole: 'HR_HEAD', color: '#8B5CF6' },
  { name: 'HR Executive', baseRole: 'EMPLOYEE', color: '#6366F1' },
  { name: 'Finance Executive', baseRole: 'EMPLOYEE', color: '#14B8A6' },
  { name: 'Accounts Executive', baseRole: 'EMPLOYEE', color: '#0EA5E9' },
  { name: 'Sales Executive', baseRole: 'EMPLOYEE', color: '#EC4899' },
  { name: 'Production Supervisor', baseRole: 'EMPLOYEE', color: '#F59E0B' },
  { name: 'Machine Operator', baseRole: 'EMPLOYEE', color: '#78716C' },
  { name: 'QA Inspector', baseRole: 'EMPLOYEE', color: '#22C55E' },
  { name: 'Field Officer', baseRole: 'EMPLOYEE', color: '#A855F7' },
  { name: 'Security Officer', baseRole: 'EMPLOYEE', color: '#64748B' },
];

interface EmpSeed {
  code: string;
  first: string;
  last: string;
  role: 'OWNER' | 'HR_HEAD' | 'MANAGER' | 'EMPLOYEE';
  designation: string;
  dept: string;
  branch: 'MAA' | 'AMBUR' | 'AIR';
  shift: 'General' | 'Morning' | 'Night';
  // Full monthly gross (basic + DA + HRA + allowances). ≤ 21,000 → ESIC on.
  gross: number;
  managerOf?: 'MAA' | 'AMBUR' | 'AIR';
  isFieldStaff?: boolean;
  field?: boolean; // OD days seeded
  joining: string;
  email?: string | null; // null → no-email staff login (security guard)
  loginUsername?: string;
}

const EMPLOYEES: EmpSeed[] = [
  { code: 'ZN-001', first: 'Ramesh', last: 'Kumar', role: 'OWNER', designation: 'Director & CEO', dept: 'Admin', branch: 'MAA', shift: 'General', gross: 92000, managerOf: 'MAA', joining: '2019-04-01' },
  { code: 'ZN-002', first: 'Suresh', last: 'Babu', role: 'MANAGER', designation: 'Branch Manager', dept: 'Production', branch: 'MAA', shift: 'General', gross: 52000, managerOf: 'MAA', joining: '2019-06-15' },
  { code: 'ZN-003', first: 'Priya', last: 'Darshini', role: 'HR_HEAD', designation: 'HR Head', dept: 'HR', branch: 'MAA', shift: 'General', gross: 46000, joining: '2020-01-06' },
  { code: 'ZN-004', first: 'Anand', last: 'Raj', role: 'MANAGER', designation: 'Branch Manager', dept: 'Production', branch: 'AMBUR', shift: 'Morning', gross: 41000, managerOf: 'AMBUR', joining: '2020-03-02' },
  { code: 'ZN-005', first: 'Karthik', last: 'Vel', role: 'MANAGER', designation: 'Branch Manager', dept: 'Production', branch: 'AIR', shift: 'General', gross: 38000, managerOf: 'AIR', joining: '2020-07-20' },
  { code: 'ZN-006', first: 'Lakshmi', last: 'Priya', role: 'EMPLOYEE', designation: 'HR Executive', dept: 'HR', branch: 'MAA', shift: 'General', gross: 26000, joining: '2021-02-01' },
  { code: 'ZN-007', first: 'Vishnu', last: 'Murthy', role: 'EMPLOYEE', designation: 'Finance Executive', dept: 'Finance', branch: 'MAA', shift: 'General', gross: 34000, joining: '2021-04-12' },
  { code: 'ZN-008', first: 'Deepa', last: 'Nair', role: 'EMPLOYEE', designation: 'Accounts Executive', dept: 'Finance', branch: 'MAA', shift: 'General', gross: 24000, joining: '2021-08-16' },
  { code: 'ZN-009', first: 'Manoj', last: 'Kumar', role: 'EMPLOYEE', designation: 'Sales Executive', dept: 'Sales', branch: 'MAA', shift: 'General', gross: 28000, isFieldStaff: true, field: true, joining: '2021-09-01' },
  { code: 'ZN-010', first: 'Sathish', last: 'Kannan', role: 'EMPLOYEE', designation: 'Production Supervisor', dept: 'Production', branch: 'AMBUR', shift: 'Morning', gross: 22000, joining: '2021-11-08' },
  { code: 'ZN-011', first: 'Murali', last: 'Selvam', role: 'EMPLOYEE', designation: 'Machine Operator', dept: 'Production', branch: 'AMBUR', shift: 'Morning', gross: 20000, joining: '2022-01-10' },
  { code: 'ZN-012', first: 'Ganesan', last: 'P', role: 'EMPLOYEE', designation: 'Machine Operator', dept: 'Production', branch: 'AMBUR', shift: 'Morning', gross: 18000, joining: '2022-03-21' },
  { code: 'ZN-013', first: 'Ravi', last: 'Shankar', role: 'EMPLOYEE', designation: 'QA Inspector', dept: 'Quality', branch: 'MAA', shift: 'General', gross: 25000, joining: '2022-05-02' },
  { code: 'ZN-014', first: 'Kumaran', last: 'S', role: 'EMPLOYEE', designation: 'Machine Operator', dept: 'Production', branch: 'AMBUR', shift: 'Night', gross: 19000, joining: '2022-06-13' },
  { code: 'ZN-015', first: 'Elumalai', last: 'V', role: 'EMPLOYEE', designation: 'Machine Operator', dept: 'Production', branch: 'AMBUR', shift: 'Night', gross: 17500, joining: '2022-08-01' },
  { code: 'ZN-016', first: 'Saravanan', last: 'M', role: 'EMPLOYEE', designation: 'Production Supervisor', dept: 'Production', branch: 'AIR', shift: 'Night', gross: 23000, joining: '2022-09-19' },
  { code: 'ZN-017', first: 'Jaya', last: 'Lakshmi', role: 'EMPLOYEE', designation: 'HR Executive', dept: 'Admin', branch: 'MAA', shift: 'General', gross: 21000, joining: '2022-10-10' },
  { code: 'ZN-018', first: 'Prakash', last: 'Chandra', role: 'EMPLOYEE', designation: 'Field Officer', dept: 'Production', branch: 'AIR', shift: 'General', gross: 19500, isFieldStaff: true, field: true, joining: '2023-01-09' },
  { code: 'ZN-019', first: 'Selvam', last: 'R', role: 'EMPLOYEE', designation: 'Field Officer', dept: 'Production', branch: 'AIR', shift: 'General', gross: 17000, isFieldStaff: true, field: true, joining: '2023-02-20' },
  { code: 'ZN-020', first: 'Meena', last: 'Sundari', role: 'EMPLOYEE', designation: 'QA Inspector', dept: 'Quality', branch: 'MAA', shift: 'General', gross: 24000, joining: '2023-04-03' },
  { code: 'ZN-021', first: 'Arun', last: 'Prasad', role: 'EMPLOYEE', designation: 'Sales Executive', dept: 'Sales', branch: 'AMBUR', shift: 'General', gross: 21000, isFieldStaff: true, field: true, joining: '2023-06-12' },
  { code: 'ZN-022', first: 'Divya', last: 'Bharathi', role: 'EMPLOYEE', designation: 'HR Executive', dept: 'HR', branch: 'MAA', shift: 'General', gross: 22500, joining: '2026-10-05' },
  { code: 'ZN-023', first: 'Naveen', last: 'Kumar', role: 'EMPLOYEE', designation: 'Accounts Executive', dept: 'Finance', branch: 'MAA', shift: 'General', gross: 23000, joining: '2024-02-01' },
  { code: 'ZN-024', first: 'Kali', last: 'Moorthi', role: 'EMPLOYEE', designation: 'Security Officer', dept: 'Admin', branch: 'MAA', shift: 'Night', gross: 16500, email: null, loginUsername: 'guard001', joining: '2023-11-01' },
];

// Deterministic PII per employee (demo-only data)
function panFor(i: number): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return `A${letters[i % 24]}CP${String(1000 + i * 37).slice(0, 4)}${letters[(i + 5) % 24]}`;
}
function uanFor(i: number): string {
  return String(1010_1010_1010 + i * 727).padEnd(12, '1').slice(0, 12);
}
function esicIpFor(i: number): string {
  return String(3100000000 + i * 173).padEnd(10, '7').slice(0, 10);
}
function accountFor(i: number): string {
  return String(50100_0000 + i * 13577).slice(0, 12);
}

// ============================================================================
// SEED
// ============================================================================
async function seedCompany() {
  console.log('\n── 1. Company & settings ──');
  const hq = BRANCHES[0];
  const company = await prisma.company.upsert({
    where: { email: COMPANY_EMAIL },
    create: {
      name: COMPANY_NAME,
      email: COMPANY_EMAIL,
      industry: 'Manufacturing & Facility Services',
      size: '51-200',
      phone: '+91-44-2250-1234',
      website: 'https://znsynergies.example',
      gstin: '33AABCZ1234A1Z5',
      pan: 'AABCZ1234A',
      cin: 'U29299TN2019PTC128764',
      address: hq.address,
      country: 'India',
      state: hq.state,
      city: hq.city,
      pincode: '600032',
      status: 'VERIFIED',
      subscription: 'PRO',
      onboardingCompleted: true,
    },
    update: {
      name: COMPANY_NAME,
      industry: 'Manufacturing & Facility Services',
      state: hq.state,
      city: hq.city,
      status: 'VERIFIED',
      onboardingCompleted: true,
    },
  });
  console.log(`  Company .............. ensured (${COMPANY_NAME} — Tamil Nadu/Chennai)`);

  const settingsData = {
    companyName: COMPANY_NAME,
    legalName: 'ZN Synergies Private Limited',
    industry: 'Manufacturing & Facility Services',
    officeAddress: hq.address,
    officialEmail: COMPANY_EMAIL,
    officialPhone: '+91-44-2250-1234',
    timeZone: 'Asia/Kolkata',
    currency: 'INR',
    timeFormat: '12h',
    workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
    fiscalYear: 'Apr - Mar',
    attendanceMethod: 'GPS_OR_WIFI',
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
    country: 'India',
    zipCode: '600032',
    employeeIdPrefix: 'ZN',
    employeeIdFormat: '{PREFIX}-{NUMBER}',
  };
  await prisma.companySettings.upsert({
    where: { companyId: company.id },
    create: { companyId: company.id, ...settingsData },
    update: settingsData,
  });
  console.log('  CompanySettings ...... ensured (Asia/Kolkata, INR, 12h, Mon-Sat, geofence)');

  return company;
}

async function seedOrgStructure(companyId: string) {
  console.log('\n── 2. Branches, departments, designations, shifts ──');
  const branchIds: Record<string, string> = {};
  for (const b of BRANCHES) {
    const existing = await prisma.branch.findFirst({
      where: { companyId, name: b.name },
    });
    const data = {
      companyId,
      name: b.name,
      address: b.address,
      country: 'India',
      state: b.state,
      city: b.city,
      latitude: b.latitude,
      longitude: b.longitude,
      allowedRadiusMeters: b.allowedRadiusMeters,
      isHeadquarters: b.isHeadquarters,
    };
    const branch = existing
      ? await prisma.branch.update({ where: { id: existing.id }, data })
      : await prisma.branch.create({ data });
    branchIds[b.key] = branch.id;
    console.log(`  Branch ............... ensured (${b.name}${b.isHeadquarters ? ' — HQ' : ''}, ${b.city})`);
  }

  const deptIds: Record<string, string> = {};
  for (const name of DEPARTMENTS) {
    const data = { companyId, name, branchId: branchIds.MAA };
    const existing = await prisma.department.findFirst({
      where: { companyId, name, branchId: branchIds.MAA },
    });
    const dept = existing
      ? await prisma.department.update({ where: { id: existing.id }, data: { branchId: branchIds.MAA } })
      : await prisma.department.create({ data });
    deptIds[name] = dept.id;
  }
  console.log(`  Departments .......... ensured (${DEPARTMENTS.join(', ')} — under MAA HQ)`);

  const designationIds: Record<string, string> = {};
  for (const d of DESIGNATIONS) {
    const rec = await prisma.designation.upsert({
      where: { companyId_name: { companyId, name: d.name } },
      create: {
        companyId,
        name: d.name,
        description: `${d.name} — ZN Synergies demo designation`,
        baseRole: d.baseRole as EmployeeRole,
        color: d.color,
        isDefault: d.baseRole === 'EMPLOYEE',
      },
      update: { baseRole: d.baseRole as EmployeeRole, color: d.color },
    });
    designationIds[d.name] = rec.id;
  }
  console.log(`  Designations ......... ensured (${DESIGNATIONS.length})`);

  const shiftIds: Record<string, string> = {};
  for (const s of SHIFTS) {
    const existing = await prisma.shift.findFirst({
      where: { companyId, name: s.name },
    });
    const shift = existing
      ? await prisma.shift.update({
          where: { id: existing.id },
          data: { startTime: s.startTime, endTime: s.endTime, isNightShift: s.isNightShift },
        })
      : await prisma.shift.create({
          data: { companyId, name: s.name, startTime: s.startTime, endTime: s.endTime, isNightShift: s.isNightShift },
        });
    shiftIds[s.name] = shift.id;
  }
  console.log(`  Shifts ............... ensured (${SHIFTS.map((s) => `${s.name} ${s.startTime}-${s.endTime}`).join(' · ')})`);

  return { branchIds, deptIds, designationIds, shiftIds };
}

async function seedEmployees(companyId: string, org: Awaited<ReturnType<typeof seedOrgStructure>>) {
  console.log(`\n── 3. Employees (${EMPLOYEES.length}) ──`);
  const hashed = await bcrypt.hash(DEMO_PASSWORD, 10);
  const { branchIds, deptIds, designationIds, shiftIds } = org;

  const employeeIds: Record<string, string> = {};
  const managerIdByBranch: Record<string, string> = {};

  // Manager codes per branch (branch heads) — ZN-001 manages MAA as owner
  const branchHeadCodes: Record<string, string> = { MAA: 'ZN-002', AMBUR: 'ZN-004', AIR: 'ZN-005' };

  for (let i = 0; i < EMPLOYEES.length; i++) {
    const e = EMPLOYEES[i];
    const base = {
      companyId,
      firstName: e.first,
      lastName: e.last,
      email: e.email === null ? null : e.email ?? `${e.code.toLowerCase()}.demo@znsynergies.test`,
      loginUsername: e.loginUsername ?? null,
      role: e.role as EmployeeRole,
      employmentStatus: 'ACTIVE' as EmploymentStatus,
      employeeCode: e.code,
      branchId: branchIds[e.branch],
      departmentId: deptIds[e.dept],
      designationId: designationIds[e.designation],
      isFieldStaff: e.isFieldStaff ?? false,
      joiningDate: new Date(`${e.joining}T00:00:00.000Z`),
      gender: (i % 3 === 1 ? 'FEMALE' : 'MALE') as Gender,
      bankName: 'HDFC Bank',
      shiftReminderMinutes: 15,
    };
    const existing = await prisma.employee.findUnique({ where: { employeeCode: e.code } });
    const emp = existing
      ? await prisma.employee.update({ where: { id: existing.id }, data: base })
      : await prisma.employee.create({ data: { ...base, password: hashed } }); // password only on CREATE
    employeeIds[e.code] = emp.id;
    if (e.managerOf) managerIdByBranch[e.managerOf] = emp.id;
  }

  // Reporting lines: everyone reports to their branch head, branch heads to the owner
  for (let i = 0; i < EMPLOYEES.length; i++) {
    const e = EMPLOYEES[i];
    const isHead = !!e.managerOf;
    const managerCode = isHead ? 'ZN-001' : branchHeadCodes[e.branch];
    await prisma.employee.update({
      where: { id: employeeIds[e.code] },
      data: { reportingManagerId: isHead ? null : employeeIds[managerCode] },
    });
  }

  // Branch heads (branch.headEmployeeId)
  await prisma.branch.update({ where: { id: branchIds.MAA }, data: { headEmployeeId: employeeIds[branchHeadCodes.MAA] } });
  await prisma.branch.update({ where: { id: branchIds.AMBUR }, data: { headEmployeeId: employeeIds[branchHeadCodes.AMBUR] } });
  await prisma.branch.update({ where: { id: branchIds.AIR }, data: { headEmployeeId: employeeIds[branchHeadCodes.AIR] } });
  // Department heads
  await prisma.department.update({ where: { id: deptIds.HR }, data: { headId: employeeIds['ZN-003'] } });
  await prisma.department.update({ where: { id: deptIds.Production }, data: { headId: employeeIds['ZN-002'] } });
  await prisma.department.update({ where: { id: deptIds.Finance }, data: { headId: employeeIds['ZN-007'] } });

  console.log(`  Employees ............ ensured (${EMPLOYEES.length} codes ZN-001..ZN-024, 3 branch heads, 1 no-email guard "guard001")`);
  void managerIdByBranch;
  return employeeIds;
}

async function seedStatutoryAndSalaries(
  companyId: string,
  employeeIds: Record<string, string>,
) {
  console.log('\n── 4. Statutory establishment, statutory profiles & salary structures ──');

  // EPFO + ESIC establishment (feeds StatutoryContribution runs)
  const establishmentData = {
    companyId,
    name: 'ZN Synergies — TN Establishment',
    epfoEstablishmentCode: 'TN/MAS/2512345/000',
    esicEmployerCode: '51000123450000109',
    registrationDate: new Date('2019-05-01T00:00:00.000Z'),
  };
  const existingEst = await prisma.statutoryEstablishment.findFirst({
    where: { companyId, name: establishmentData.name },
  });
  const establishment = existingEst
    ? await prisma.statutoryEstablishment.update({ where: { id: existingEst.id }, data: establishmentData })
    : await prisma.statutoryEstablishment.create({ data: establishmentData });
  console.log('  Establishment ........ ensured (EPFO TN/MAS/2512345/000 · ESIC 51000123450000109)');

  for (let i = 0; i < EMPLOYEES.length; i++) {
    const e = EMPLOYEES[i];
    const employeeId = employeeIds[e.code];
    const gross = e.gross;

    // SalaryStructure — basic 40% of gross, DA 10%, HRA 20%, rest allowances.
    // Gross ≤ ₹21,000 keeps ESIC applicable (EsicCalculator ceiling ₹21,000);
    // gross above it is ESI-exempt. PF wages = min(basic, ₹25,000 ceiling).
    const basic = Math.round(gross * 0.4);
    const da = Math.round(gross * 0.1);
    const hra = Math.round(gross * 0.2);
    const conveyance = 1600;
    const medical = 1250;
    const special = Math.max(0, gross - basic - da - hra - conveyance - medical);
    const pfContribution = Math.round(Math.min(basic, 25000) * 0.12);
    const professionalTax = calculateStateProfessionalTax({
      state: 'TAMIL NADU',
      grossSalary: gross,
      month: PREV_MONTH,
    });
    // TDS only for the higher earners (illustrative Sec. 192 deduction)
    const taxDeduction = gross >= 40000 ? Math.round((gross - 40000) * 0.05) + 1500 : 0;

    const structureData = {
      basicSalary: basic,
      dearnessAllowance: da,
      hra,
      conveyanceAllowance: conveyance,
      medicalAllowance: medical,
      specialAllowance: special,
      otherAllowances: 0,
      pfContribution,
      taxDeduction,
      professionalTax,
      companyId,
    };
    const existingStructure = await prisma.salaryStructure.findUnique({
      where: { employeeId },
    });
    if (existingStructure) {
      await prisma.salaryStructure.update({ where: { id: existingStructure.id }, data: structureData });
    } else {
      await prisma.salaryStructure.create({
        data: { employeeId, effectiveDate: new Date(`${e.joining}T00:00:00.000Z`), ...structureData },
      });
    }

    // Encrypted statutory identity (AES-256-GCM via the app's own helper)
    const esicApplies = gross <= 21000;
    await prisma.employee.update({
      where: { id: employeeId },
      data: {
        panNumber: encrypt(panFor(i)),
        uanNumber: encrypt(uanFor(i)),
        accountNumber: encrypt(accountFor(i)),
        ifscCode: encrypt('HDFC0001234'),
        pfAccountNumber: `TN/MAS/2512345/000/${String(i + 1).padStart(5, '0')}`,
      },
    });
    await prisma.employeeStatutoryProfile.upsert({
      where: {
        employeeId_establishmentId_effectiveFrom: {
          employeeId,
          establishmentId: establishment.id,
          effectiveFrom: new Date(`${e.joining}T00:00:00.000Z`),
        },
      },
      create: {
        employeeId,
        establishmentId: establishment.id,
        epfoUan: uanFor(i),
        esicIpNumber: esicApplies ? esicIpFor(i) : null,
        effectiveFrom: new Date(`${e.joining}T00:00:00.000Z`),
      },
      update: { epfoUan: uanFor(i), esicIpNumber: esicApplies ? esicIpFor(i) : null },
    });
  }
  const esicCount = EMPLOYEES.filter((e) => e.gross <= 21000).length;
  console.log(
    `  Salary structures .... ensured (${EMPLOYEES.length}; PF 12% of min(basic, ₹25k ceiling); TN PT slabs; ` +
      `${esicCount} employees ≤ ₹21,000 gross → ESIC covered, ${EMPLOYEES.length - esicCount} above → ESI-exempt)`,
  );
  console.log('  Statutory profiles ... ensured (UAN + ESIC IP per employee, PAN/bank/UAN encrypted)');
  return establishment;
}

async function seedLeave(companyId: string, employeeIds: Record<string, string>) {
  console.log('\n── 5. Leave policies, allocations, balances & requests ──');
  const year = PREV_YEAR;
  const POLICIES = [
    { type: 'CASUAL' as const, name: 'Casual Leave', daysPerYear: 12 },
    { type: 'MEDICAL' as const, name: 'Medical Leave', daysPerYear: 10 },
    { type: 'EARNED' as const, name: 'Earned Leave', daysPerYear: 15 },
    { type: 'UNPAID' as const, name: 'Unpaid Leave', daysPerYear: 0 },
  ];
  const policyIds: Record<string, string> = {};
  for (const p of POLICIES) {
    const data = {
      companyId,
      name: p.name,
      type: p.type,
      daysPerYear: p.daysPerYear,
      periodType: 'YEARLY' as const,
      isPaid: p.type !== 'UNPAID',
      carryForward: p.type === 'EARNED',
    };
    const existing = await prisma.leavePolicy.findFirst({
      where: { companyId, type: p.type },
    });
    const policy = existing
      ? await prisma.leavePolicy.update({ where: { id: existing.id }, data })
      : await prisma.leavePolicy.create({ data });
    policyIds[p.type] = policy.id;
  }

  const allocationIds: Record<string, string> = {}; // `${employeeId}:${type}`
  for (const e of EMPLOYEES) {
    const employeeId = employeeIds[e.code];
    for (const p of POLICIES) {
      const allocated = p.daysPerYear;
      const alloc = await prisma.leaveAllocation.upsert({
        where: {
          employeeId_leavePolicyId_year_periodNumber: {
            employeeId,
            leavePolicyId: policyIds[p.type],
            year,
            periodNumber: 1,
          },
        },
        create: {
          employeeId,
          companyId,
          leavePolicyId: policyIds[p.type],
          year,
          periodNumber: 1,
          allocatedDays: allocated,
          usedDays: 0,
          startDate: new Date(Date.UTC(year, 0, 1)),
          endDate: new Date(Date.UTC(year, 11, 31)),
        },
        update: {},
      });
      allocationIds[`${e.code}:${p.type}`] = alloc.id;
    }
    await prisma.leaveBalance.upsert({
      where: { employeeId },
      create: { employeeId, companyId, casual: 12, medical: 10, earned: 15 },
      update: {},
    });
  }
  console.log(`  Leave policies ....... ensured (${POLICIES.length}: CASUAL 12 / MEDICAL 10 / EARNED 15 / UNPAID 0) + allocations & balances`);

  // Requests — approved ones drive the "L" days in the attendance register,
  // pending ones fill the approvals queue.
  const REQUESTS = [
    { code: 'ZN-006', type: 'CASUAL' as const, start: 12, days: 2, status: 'APPROVED' as const, reason: 'Sister\'s wedding in Madurai' },
    { code: 'ZN-011', type: 'MEDICAL' as const, start: 20, days: 1, status: 'APPROVED' as const, reason: 'Fever and consultation at Vellore CMC' },
    { code: 'ZN-013', type: 'EARNED' as const, start: 24, days: 3, status: 'APPROVED' as const, reason: 'Family function — Kumbakonam' },
    { code: 'ZN-017', type: 'CASUAL' as const, start: 5, days: 1, status: 'APPROVED' as const, reason: 'Bank work — home loan documentation' },
    { code: 'ZN-002', type: 'EARNED' as const, start: 9, days: 2, status: 'APPROVED' as const, reason: 'Annual leave — Ooty trip' },
    { code: 'ZN-009', type: 'CASUAL' as const, start: Math.min(10, DAYS_IN_PREV_MONTH), days: 2, status: 'PENDING' as const, reason: 'Personal travel to Coimbatore' },
    { code: 'ZN-014', type: 'EARNED' as const, start: Math.min(15, DAYS_IN_PREV_MONTH), days: 3, status: 'PENDING' as const, reason: 'Village festival — family visit' },
  ];
  let createdRequests = 0;
  for (const r of REQUESTS) {
    const employeeId = employeeIds[r.code];
    const startDate = istDayDate(r.start);
    const endDate = istDayDate(Math.min(r.start + r.days - 1, DAYS_IN_PREV_MONTH));
    const existing = await prisma.leaveRequest.findFirst({
      where: { employeeId, type: r.type, startDate },
    });
    if (existing) continue;
    await prisma.leaveRequest.create({
      data: {
        employeeId,
        companyId,
        allocationId: allocationIds[`${r.code}:${r.type}`],
        type: r.type,
        startDate,
        endDate,
        totalDays: r.days,
        reason: r.reason,
        status: r.status,
        managerId: employeeIds[znHeadFor(r.code)],
      },
    });
    // consume the allocation bucket for APPROVED ones
    if (r.status === 'APPROVED') {
      await prisma.leaveAllocation.update({
        where: { id: allocationIds[`${r.code}:${r.type}`] },
        data: { usedDays: { increment: r.days } },
      });
    }
    createdRequests++;
  }
  console.log(`  Leave requests ....... ensured (5 APPROVED — drive "L" days in the register, 2 PENDING; ${createdRequests} newly created)`);
}

// ZN-002 approves AMBUR/AIR staff, ZN-003 approves MAA staff
function znHeadFor(code: string): string {
  return ['ZN-004', 'ZN-005', 'ZN-010', 'ZN-011', 'ZN-012', 'ZN-014', 'ZN-015', 'ZN-016', 'ZN-018', 'ZN-019', 'ZN-021'].includes(code)
    ? 'ZN-002'
    : 'ZN-003';
}

// ── Approved-leave days per employee (must match seedLeave REQUESTS) ───────
function approvedLeaveDays(): Record<string, number[]> {
  const map: Record<string, number[]> = {};
  for (const r of [
    { code: 'ZN-006', start: 12, days: 2 },
    { code: 'ZN-011', start: 20, days: 1 },
    { code: 'ZN-013', start: 24, days: 3 },
    { code: 'ZN-017', start: 5, days: 1 },
    { code: 'ZN-002', start: 9, days: 2 },
  ]) {
    const days: number[] = [];
    for (let d = r.start; d < r.start + r.days; d++) days.push(d);
    map[r.code] = days;
  }
  return map;
}

const OD_SITES = ['AMBUR', 'MAA', 'CUS', 'WPC', 'KATTUPALIPORT'];

async function seedAttendance(
  companyId: string,
  employeeIds: Record<string, string>,
  branchIds: Record<string, string>,
) {
  console.log(`\n── 6. Attendance — FULL previous month ${PREV_YEAR}-${String(PREV_MONTH).padStart(2, '0')} (${EMPLOYEES.length} × ${DAYS_IN_PREV_MONTH} days) ──`);
  const firstDayUTC = istDayDate(1);
  const lastDayUTC = istDayDate(DAYS_IN_PREV_MONTH);
  const existingRows = await prisma.attendance.findMany({
    where: { companyId, date: { gte: firstDayUTC, lte: lastDayUTC } },
    select: { employeeId: true, date: true },
  });
  const existingKeys = new Set(
    existingRows.map((r) => `${r.employeeId}:${r.date.toISOString().slice(0, 10)}`),
  );

  const leaveMap = approvedLeaveDays();
  const branchById = Object.fromEntries(Object.entries(branchIds).map(([k, v]) => [v, k]));
  const lopByCode: Record<string, number> = {};

  let created = 0;
  for (let i = 0; i < EMPLOYEES.length; i++) {
    const e = EMPLOYEES[i];
    const employeeId = employeeIds[e.code];
    const branchKey = branchById[branchIds[e.branch]] ?? 'MAA';
    const branch = BRANCHES.find((b) => b.key === branchKey) || BRANCHES[0];
    const shiftTimes =
      e.shift === 'Morning'
        ? { in: 6, out: 14, outMin: 30 }
        : e.shift === 'Night'
          ? { in: 22, out: 6, outMin: 5 } // next-day checkout
          : { in: 9, out: 18, outMin: 5 };

    let lop = 0;
    for (let d = 1; d <= DAYS_IN_PREV_MONTH; d++) {
      const key = `${employeeId}:${istDayDate(d).toISOString().slice(0, 10)}`;
      if (existingKeys.has(key)) continue;
      if (isSunday(d)) continue; // weekly off — no row (register shows NA)

      const onLeave = (leaveMap[e.code] || []).includes(d);
      const absent = !onLeave && h(i, d, 1) % 17 === 3;
      const halfDay = !onLeave && !absent && h(i, d, 2) % 23 === 5;
      const od = !!e.field && !onLeave && !absent && !halfDay && h(i, d, 3) % 5 === 2;
      const lateMinutes =
        !onLeave && !absent && !halfDay && h(i, d, 4) % 11 === 7
          ? 12 + ((h(i, d, 5) % 29) as number)
          : 0;

      const checkIn = istPunch(d, shiftTimes.in, shiftTimes.in === 22 ? 0 : 2 + (h(i, d, 6) % 6) + lateMinutes);
      const checkOut =
        e.shift === 'Night'
          ? istPunch(d + 1, shiftTimes.out, shiftTimes.outMin + (h(i, d, 7) % 10)) // crosses into the next calendar day
          : istPunch(d, shiftTimes.out, shiftTimes.outMin + (h(i, d, 7) % 15) + (od ? 25 : 0));

      const status = onLeave
        ? 'ON_LEAVE'
        : absent
          ? 'ABSENT'
          : halfDay
            ? 'HALF_DAY'
            : lateMinutes > 0
              ? 'LATE'
              : 'PRESENT';

      await prisma.attendance.create({
        data: {
          date: istDayDate(d),
          employeeId,
          companyId,
          branchId: branchIds[e.branch],
          checkInTime: onLeave || absent ? null : checkIn,
          checkOutTime: onLeave || absent ? null : checkOut,
          checkInLatitude: branch.latitude,
          checkInLongitude: branch.longitude,
          checkOutLatitude: branch.latitude,
          checkOutLongitude: branch.longitude,
          verificationMethod: 'GPS_OR_WIFI',
          status,
          workingHours: onLeave || absent ? 0 : Number(((checkOut.getTime() - checkIn.getTime()) / 3600000).toFixed(2)),
          overtimeHours: !onLeave && !absent && !halfDay && h(i, d, 8) % 13 === 0 ? 1 : 0,
          isLate: lateMinutes > 0,
          lateMinutes: lateMinutes > 0 ? lateMinutes : null,
          isHalfDay: halfDay,
          isCrossMidnight: e.shift === 'Night',
          shiftId: null,
          fieldApprovalStatus: od ? 'APPROVED' : 'NOT_REQUIRED',
          deputationPoint: od ? OD_SITES[h(i, d, 9) % OD_SITES.length] : null,
        },
      });
      created++;
      if (absent) lop += 1;
      if (halfDay) lop += 0.5;
    }
    lopByCode[e.code] = lop;
  }

  // For re-runs (rows already exist) still derive the LOP map consistently
  if (created === 0) {
    for (let i = 0; i < EMPLOYEES.length; i++) {
      const e = EMPLOYEES[i];
      let lop = 0;
      for (let d = 1; d <= DAYS_IN_PREV_MONTH; d++) {
        if (isSunday(d)) continue;
        if (h(i, d, 1) % 17 === 3) lop += 1;
        else if (h(i, d, 2) % 23 === 5) lop += 0.5;
      }
      lopByCode[e.code] = lop;
    }
  }

  console.log(
    `  Attendance ........... ensured (${created} newly created rows — on-time ~09:00, late +12..40m, ABSENT rows, ` +
      `ON_LEAVE matching requests, HALF_DAYs, night-shift 22:00→06:00 cross-midnight, OD site days for field staff; Sundays weekly-off)`,
  );
  return lopByCode;
}

async function seedPayrollAndLoans(
  companyId: string,
  employeeIds: Record<string, string>,
  lopByCode: Record<string, number>,
) {
  console.log(`\n── 7. Payroll ${PREV_YEAR}-${String(PREV_MONTH).padStart(2, '0')} (all employees) & loans ──`);
  const owner = await prisma.employee.findUnique({ where: { employeeCode: 'ZN-001' } });
  const structures = await prisma.salaryStructure.findMany({
    where: { employeeId: { in: Object.values(employeeIds) } },
  });
  const structureByEmp = new Map(structures.map((s) => [s.employeeId, s]));

  // Status mix: 3 PAID (ZN-001..003), 8 APPROVED (ZN-004..011), rest DRAFT
  const statusFor = (code: string): string => {
    const idx = Number(code.slice(-3));
    if (idx <= 3) return 'PAID';
    if (idx <= 11) return 'APPROVED';
    return 'DRAFT';
  };

  // ---- 2 loans with EMIs ----
  const activeLoanEmp = 'ZN-011';
  const pendingLoanEmp = 'ZN-012';
  const loanSpecs = [
    {
      code: activeLoanEmp, type: 'SALARY_ADVANCE', principal: 30000, emi: 10000, months: 3,
      status: 'ACTIVE', reason: 'Family medical expense — reimbursed via salary advance',
    },
    {
      code: pendingLoanEmp, type: 'PERSONAL_LOAN', principal: 60000, emi: 5500, months: 12,
      status: 'PENDING', reason: 'Home renovation — Thiruvallur',
    },
  ];
  const emiFor: Record<string, number> = {};
  for (const l of loanSpecs) {
    const employeeId = employeeIds[l.code];
    const existing = await prisma.employeeLoan.findFirst({
      where: { employeeId, type: l.type, status: { in: ['PENDING', 'APPROVED', 'ACTIVE'] } },
    });
    if (existing) {
      if (l.status === 'ACTIVE') emiFor[l.code] = existing.monthlyEmi;
      continue;
    }
    const disbursed = l.status === 'ACTIVE' ? new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 2, 5)) : null;
    const loan = await prisma.employeeLoan.create({
      data: {
        companyId,
        employeeId,
        type: l.type,
        principalAmount: l.principal,
        interestRate: 0,
        tenureMonths: l.months,
        monthlyEmi: l.emi,
        disbursedDate: disbursed,
        deductionStartMonth: l.status === 'ACTIVE' ? PREV_MONTH : null,
        deductionStartYear: l.status === 'ACTIVE' ? PREV_YEAR : null,
        status: l.status,
        remainingBalance: l.status === 'ACTIVE' ? l.principal : l.principal,
        totalPaid: 0,
        reason: l.reason,
        approvedById: l.status === 'ACTIVE' ? owner?.id ?? null : null,
      },
    });
    await prisma.loanActivity.create({
      data: {
        loanId: loan.id,
        actorId: owner?.id ?? null,
        actorName: 'Ramesh Kumar (Owner)',
        action: l.status === 'ACTIVE' ? 'DISBURSED' : 'CREATED',
        details: `${l.type} ₹${l.principal} @ ₹${l.emi}/month × ${l.months} (master demo seed)`,
      },
    });
    if (l.status === 'ACTIVE') emiFor[l.code] = l.emi;
  }
  console.log('  Loans ................ ensured (1 ACTIVE salary advance ₹30,000 @ ₹10,000 EMI · 1 PENDING personal loan ₹60,000 @ ₹5,500)');

  // ---- Payroll records (same shape as generateMonthlyPayroll) ----
  const grossTotalByEmp = new Map<string, { gross: number; lop: number }>();
  let payrollCreated = 0;
  for (let i = 0; i < EMPLOYEES.length; i++) {
    const e = EMPLOYEES[i];
    const employeeId = employeeIds[e.code];
    const structure = structureByEmp.get(employeeId);
    if (!structure) continue;

    const exists = await prisma.payrollRecord.findFirst({
      where: { employeeId, month: PREV_MONTH, year: PREV_YEAR },
    });
    if (exists) continue;

    // Mon–Sat working week (CompanySettings.workingDays): total working days =
    // calendar days minus Sundays, matching the attendance register
    let totalDays = 0;
    for (let d = 1; d <= DAYS_IN_PREV_MONTH; d++) {
      if (!isSunday(d)) totalDays++;
    }
    const lopDays = lopByCode[e.code] ?? 0;
    const unpaidLeaves = Math.round(lopDays);
    const presentDays = Math.max(0, totalDays - unpaidLeaves);
    const paidRatio = totalDays > 0 ? Math.max(0, Math.min(1, (totalDays - lopDays) / totalDays)) : 1;

    const basicPay = structure.basicSalary;
    const hra = structure.hra;
    const conveyance = structure.conveyanceAllowance;
    const medical = structure.medicalAllowance;
    const special = structure.specialAllowance;
    const otherAllowances = structure.otherAllowances;
    const overtimePay = 0;
    const arrearsPay = 0;
    const nightShiftAllowance = 0;
    const allowances = hra + conveyance + medical + special + otherAllowances + overtimePay + nightShiftAllowance;

    const grossEarnings = basicPay + allowances + arrearsPay;
    const lopDeduction = totalDays > 0 ? Number(((basicPay / totalDays) * lopDays).toFixed(2)) : 0;
    const pfDeduction = Math.round(structure.pfContribution * paidRatio);
    const professionalTax =
      structure.professionalTax > 0
        ? structure.professionalTax
        : calculateStateProfessionalTax({
            state: 'TAMIL NADU',
            grossSalary: Math.max(0, grossEarnings - lopDeduction),
            month: PREV_MONTH,
          });
    const tds = structure.taxDeduction || 0;
    const loanDeduction = emiFor[e.code] ? Math.min(emiFor[e.code], 30000) : 0;
    const customDeductions = 0;

    const totalDeductions = pfDeduction + tds + professionalTax + customDeductions + loanDeduction + lopDeduction;
    const netSalary = Number(Math.max(0, grossEarnings - totalDeductions).toFixed(2));

    const record = await prisma.payrollRecord.create({
      data: {
        companyId,
        employeeId,
        month: PREV_MONTH,
        year: PREV_YEAR,
        totalWorkingDays: totalDays,
        presentDays,
        unpaidLeaves,
        overtimeHours: 0,
        basicPay,
        allowances,
        arrearsPay,
        nightShiftAllowance,
        deductions: totalDeductions,
        netSalary,
        loanDeductions: loanDeduction,
        tdsDeduction: tds,
        workerType: 'SALARIED',
        tdsSection: '192',
        tdsRate: 10,
        formType: 'FORM_16',
        status: statusFor(e.code),
        processedById: owner?.id ?? null,
        processedDate: new Date(),
        breakdown: {
          meta: {
            companyName: COMPANY_NAME,
            generatedAt: new Date().toISOString(),
            source: 'master-seed',
          },
          attendanceSummary: {
            scheduledWorkingDays: totalDays,
            daysWorked: presentDays,
            paidLeaveDays: (approvedLeaveDays()[e.code] || []).length,
            unpaidLeaveDays: 0,
            totalLopDays: lopDays,
          },
          earnings: {
            basic: basicPay,
            da: structure.dearnessAllowance,
            hra,
            conveyance,
            medical,
            special,
            otherAllowances,
            overtimePay,
            arrearsPay,
            total: grossEarnings,
          },
          deductions: {
            pf: pfDeduction,
            tax: tds,
            profTax: professionalTax,
            loanDeduction,
            customDeductions,
            lop: lopDeduction,
            lopDays,
            total: totalDeductions,
          },
        },
      },
    });

    // Repayment row for the active loan's EMI (keeps the loan ledger consistent)
    if (loanDeduction > 0) {
      const loan = await prisma.employeeLoan.findFirst({
        where: { employeeId, type: 'SALARY_ADVANCE', status: 'ACTIVE' },
      });
      if (loan) {
        await prisma.loanRepayment.create({
          data: {
            loanId: loan.id,
            payrollRecordId: record.id,
            amount: loanDeduction,
            principalPaid: loanDeduction,
            interestPaid: 0,
            month: PREV_MONTH,
            year: PREV_YEAR,
            status: 'PAID',
            method: 'PAYROLL',
            paidAt: new Date(),
            reference: `payroll:${record.id}`,
          },
        });
        const updatedBalance = Math.max(0, loan.remainingBalance - loanDeduction);
        await prisma.employeeLoan.update({
          where: { id: loan.id },
          data: {
            totalPaid: loan.totalPaid + loanDeduction,
            remainingBalance: updatedBalance,
            status: updatedBalance <= 0 ? 'PAID_OFF' : 'ACTIVE',
          },
        });
      }
    }

    grossTotalByEmp.set(e.code, { gross: grossEarnings, lop: lopDays });
    payrollCreated++;
  }
  const counts = { PAID: 0, APPROVED: 0, DRAFT: 0 } as Record<string, number>;
  for (const e of EMPLOYEES) counts[statusFor(e.code)]++;
  console.log(
    `  Payroll .............. ensured (${payrollCreated} newly created for ${PREV_YEAR}-${String(PREV_MONTH).padStart(2, '0')}; mix: ` +
      `${counts.PAID} PAID / ${counts.APPROVED} APPROVED / ${counts.DRAFT} DRAFT — PF 12% w/ LOP proration, TN PT, TDS for ₹40k+ earners, loan EMI)`,
  );
  void grossTotalByEmp;
}

async function seedExpenseClaimsAndAssets(
  companyId: string,
  employeeIds: Record<string, string>,
  branchIds: Record<string, string>,
) {
  console.log('\n── 8. Expense claims, assets & assignments ──');
  const CLAIMS = [
    { code: 'ZN-009', title: 'Client visit — local travel (Guindy to Ambur)', category: 'TRAVEL', amount: 1850, branch: 'MAA', days: 7, status: 'PENDING', currentLevel: 1 },
    { code: 'ZN-007', title: 'GST filing courier charges', category: 'OTHER', amount: 450, branch: 'MAA', days: 14, status: 'HR_APPROVED', currentLevel: 2 },
    { code: 'ZN-021', title: 'Distributor meeting lunch — Ambur', category: 'FOOD', amount: 2400, branch: 'AMBUR', days: 21, status: 'APPROVED', currentLevel: 4 },
    { code: 'ZN-018', title: 'Airport cargo site data recharge', category: 'TELEPHONE', amount: 999, branch: 'AIR', days: 30, status: 'REIMBURSED', currentLevel: 5 },
    { code: 'ZN-006', title: 'Team tea/snacks — Diwali celebration', category: 'FOOD', amount: 3200, branch: 'MAA', days: 45, status: 'REJECTED', currentLevel: 1 },
  ];
  let claimsCreated = 0;
  for (const c of CLAIMS) {
    const employeeId = employeeIds[c.code];
    const exists = await prisma.expenseClaim.findFirst({
      where: { employeeId, title: c.title },
    });
    if (exists) continue;
    await prisma.expenseClaim.create({
      data: {
        companyId,
        employeeId,
        branchId: branchIds[c.branch],
        title: c.title,
        category: c.category as ExpenseCategory, // ExpenseCategory enum
        amount: c.amount,
        currency: 'INR',
        expenseDate: new Date(TODAY.getTime() - c.days * 86_400_000),
        description: `${c.title} — master demo seed claim.`,
        status: c.status,
        currentLevel: c.currentLevel,
        approvals:
          c.status === 'REJECTED'
            ? [{ level: 1, action: 'REJECTED', approver: 'Priya Darshini (HR Head)', at: new Date().toISOString() }]
            : c.currentLevel > 1
              ? [{ level: 1, action: 'APPROVED', approver: 'Priya Darshini (HR Head)', at: new Date().toISOString() }]
              : [],
      },
    });
    claimsCreated++;
  }
  console.log(`  Expense claims ....... ensured (5 — PENDING / HR_APPROVED / APPROVED / REIMBURSED / REJECTED; ${claimsCreated} newly created)`);

  const categories = [
    { name: 'IT Equipment', description: 'Laptops, phones and peripherals' },
    { name: 'Safety Equipment', description: 'PPE for production and field staff' },
  ];
  const categoryIds: Record<string, string> = {};
  for (const c of categories) {
    const cat = await prisma.assetCategory.upsert({
      where: { companyId_name: { companyId, name: c.name } },
      create: { companyId, name: c.name, description: c.description },
      update: {},
    });
    categoryIds[c.name] = cat.id;
  }

  const ASSETS = [
    { tag: 'ZN-AST-001', name: 'Dell Latitude 5440 Laptop', cat: 'IT Equipment', brand: 'Dell', model: 'Latitude 5440', cost: 78000, status: 'ASSIGNED' as const, assignee: 'ZN-001' },
    { tag: 'ZN-AST-002', name: 'HP ProBook 450', cat: 'IT Equipment', brand: 'HP', model: 'ProBook 450 G10', cost: 62000, status: 'ASSIGNED' as const, assignee: 'ZN-007' },
    { tag: 'ZN-AST-003', name: 'Samsung Galaxy A54', cat: 'IT Equipment', brand: 'Samsung', model: 'SM-A546E', cost: 28500, status: 'ASSIGNED' as const, assignee: 'ZN-009' },
    { tag: 'ZN-AST-004', name: 'Safety Helmet (White)', cat: 'Safety Equipment', brand: 'Karam', model: 'PN541', cost: 850, status: 'AVAILABLE' as const, assignee: null },
    { tag: 'ZN-AST-005', name: 'Bosch Cordless Drill', cat: 'Safety Equipment', brand: 'Bosch', model: 'GSR 120-LI', cost: 9800, status: 'MAINTENANCE' as const, assignee: null },
    { tag: 'ZN-AST-006', name: 'Epson L3250 Printer', cat: 'IT Equipment', brand: 'Epson', model: 'L3250', cost: 21500, status: 'AVAILABLE' as const, assignee: null },
  ];
  let assigned = 0;
  for (const a of ASSETS) {
    const assetData = {
      companyId,
      assetTag: a.tag,
      name: a.name,
      categoryId: categoryIds[a.cat],
      brand: a.brand,
      model: a.model,
      serialNumber: `SN-${a.tag}`,
      purchaseDate: new Date(Date.UTC(PREV_YEAR, Math.max(PREV_MONTH - 6, 0), 15)),
      purchaseCost: a.cost,
      status: a.status,
      condition: 'GOOD',
      location: 'MAA — Chennai',
      currentAssigneeId: a.assignee ? employeeIds[a.assignee] : null,
    };
    const asset = await prisma.asset.upsert({
      where: { companyId_assetTag: { companyId, assetTag: a.tag } },
      create: assetData,
      update: assetData,
    });
    if (a.assignee) {
      assigned++;
      const hasAssignment = await prisma.assetAssignment.findFirst({
        where: { assetId: asset.id, employeeId: employeeIds[a.assignee], status: 'ASSIGNED' },
      });
      if (!hasAssignment) {
        await prisma.assetAssignment.create({
          data: {
            companyId,
            assetId: asset.id,
            employeeId: employeeIds[a.assignee],
            assignedAt: new Date(Date.UTC(PREV_YEAR, Math.max(PREV_MONTH - 2, 0), 1)),
            dueReturnDate: new Date(TODAY.getTime() + 180 * 86_400_000),
            status: 'ASSIGNED',
          },
        });
      }
    }
  }
  console.log(`  Assets ............... ensured (6 — ${assigned} assigned to employees, 1 in maintenance)`);
}

async function seedDocumentsTasksAnnouncements(
  companyId: string,
  employeeIds: Record<string, string>,
) {
  console.log('\n── 9. Documents, tasks & announcements ──');
  const hrHeadId = employeeIds['ZN-003'];
  const POLICIES = [
    'Employee Handbook 2026',
    'Leave & Attendance Policy',
    'Factory Safety SOP',
  ];
  for (const name of POLICIES) {
    const exists = await prisma.document.findFirst({
      where: { companyId, name, employeeId: null },
    });
    if (exists) continue;
    await prisma.document.create({
      data: {
        name,
        category: 'COMPANY',
        status: 'VERIFIED',
        requiresSign: true,
        isSigned: false,
        companyId,
        uploadedById: hrHeadId,
      },
    });
  }
  // Personal documents with different verification states
  const PERSONAL = [
    { code: 'ZN-022', name: 'Degree Certificate', status: 'SUBMITTED' as const, category: 'PERSONAL' as const },
    { code: 'ZN-012', name: 'Aadhaar Card', status: 'VERIFIED' as const, category: 'COMPLIANCE' as const },
    { code: 'ZN-019', name: 'Police Verification Certificate', status: 'REJECTED' as const, category: 'COMPLIANCE' as const },
  ];
  for (const p of PERSONAL) {
    const employeeId = employeeIds[p.code];
    const exists = await prisma.document.findFirst({
      where: { employeeId, name: p.name },
    });
    if (exists) continue;
    await prisma.document.create({
      data: {
        name: p.name,
        category: p.category,
        status: p.status,
        rejectionReason: p.status === 'REJECTED' ? 'Blurry scan — please re-upload' : null,
        employeeId,
        companyId,
        uploadedById: employeeId,
      },
    });
  }
  console.log('  Documents ............ ensured (3 company policies VERIFIED + 3 personal: SUBMITTED/VERIFIED/REJECTED)');

  const TASKS = [
    { code: 'ZN-002', title: 'Compile November production report', status: 'IN_PROGRESS', due: 6 },
    { code: 'ZN-009', title: 'Follow up Ambur distributor renewal', status: 'PENDING', due: 3 },
    { code: 'ZN-005', title: 'Airport cargo SOP refresher schedule', status: 'PENDING', due: -2 }, // overdue
    { code: 'ZN-007', title: 'Reconcile November GST input credits', status: 'PENDING', due: -4 }, // overdue
    { code: 'ZN-003', title: 'Close December payroll input collection', status: 'IN_PROGRESS', due: 10 },
    { code: 'ZN-008', title: 'Reimburse approved travel claims', status: 'COMPLETED', due: -6 },
  ];
  for (const t of TASKS) {
    const employeeId = employeeIds[t.code];
    const exists = await prisma.task.findFirst({
      where: { employeeId, title: t.title, companyId },
    });
    if (exists) continue;
    await prisma.task.create({
      data: {
        companyId,
        employeeId,
        assigneeType: 'EMPLOYEE',
        title: t.title,
        description: 'Master demo seed task — visible in the Tasks module and dashboard.',
        status: t.status,
        dueDate: new Date(TODAY.getTime() + t.due * 86_400_000),
        source: 'MANUAL',
      },
    });
  }
  console.log('  Tasks ................ ensured (6 — 2 open, 2 overdue, 1 in progress, 1 done)');

  const ANNOUNCEMENTS = [
    { title: 'December payroll cut-off — 24th', content: 'Salary inputs (overtime, arrears, reimbursements) must reach HR before 24 December, 5 PM. Late inputs will be processed with next month\'s payroll.' },
    { title: 'Annual safety drill — all branches', content: 'A fire and evacuation safety drill will be conducted at MAA, AMBUR and AIR sites this month. Participation is mandatory for all staff.' },
    { title: 'New face-recognition clock-in at AMBUR', content: 'The AMBUR branch has moved to face-recognition clock-in. Attendance corrections still go through the regularization queue.' },
  ];
  for (const a of ANNOUNCEMENTS) {
    const exists = await prisma.announcement.findFirst({
      where: { companyId, title: a.title },
    });
    if (exists) continue;
    await prisma.announcement.create({
      data: { companyId, title: a.title, content: a.content },
    });
  }
  console.log('  Announcements ........ ensured (3)');
}

async function seedTraining(
  companyId: string,
  employeeIds: Record<string, string>,
) {
  console.log('\n── 10. Training programs, sessions, enrollments & competencies ──');
  const catCompliance = await prisma.trainingCategory.upsert({
    where: { companyId_code: { companyId, code: 'ONB' } },
    create: { companyId, name: 'Onboarding & Compliance', code: 'ONB', description: 'Statutory and onboarding training track', color: '#6366F1' },
    update: {},
  });
  const catTechnical = await prisma.trainingCategory.upsert({
    where: { companyId_code: { companyId, code: 'TECH' } },
    create: { companyId, name: 'Technical Skills', code: 'TECH', description: 'Production and QA technical training track', color: '#06B6D4' },
    update: {},
  });
  const compSafety = await prisma.competency.upsert({
    where: { companyId_code: { companyId, code: 'C-SAFETY' } },
    create: { companyId, name: 'Factory Safety Compliance', code: 'C-SAFETY', category: 'Safety', description: 'Safe machine operation and emergency handling' },
    update: {},
  });
  const compQA = await prisma.competency.upsert({
    where: { companyId_code: { companyId, code: 'C-QA' } },
    create: { companyId, name: 'Quality Inspection', code: 'C-QA', category: 'Technical', description: 'First-pass inspection and defect classification' },
    update: {},
  });
  void catTechnical;

  const PROGS = [
    { code: 'ZN-TP-POSH', title: 'POSH Awareness & Prevention', catId: catCompliance.id, hours: 4, aud: 'All employees' },
    { code: 'ZN-TP-QA-L1', title: 'QA Inspection Level 1 Certification', catId: catTechnical.id, hours: 16, aud: 'Production & QA team' },
  ];
  const programIds: Record<string, string> = {};
  for (const p of PROGS) {
    const prog = await prisma.trainingProgram.upsert({
      where: { companyId_programCode: { companyId, programCode: p.code } },
      create: {
        companyId,
        programCode: p.code,
        title: p.title,
        categoryId: p.catId,
        description: `${p.title} — master demo seed program`,
        objectives: 'Complete the assessment with a passing score of 70%.',
        deliveryMethod: 'HYBRID',
        plannedHours: p.hours,
        passingScore: 70,
        targetAudience: p.aud,
        status: 'PUBLISHED',
      },
      update: { status: 'PUBLISHED' },
    });
    programIds[p.code] = prog.id;
    await prisma.trainingProgramCompetency.upsert({
      where: { programId_competencyId: { programId: prog.id, competencyId: p.code === 'ZN-TP-QA-L1' ? compQA.id : compSafety.id } },
      create: { programId: prog.id, competencyId: p.code === 'ZN-TP-QA-L1' ? compQA.id : compSafety.id, targetLevel: 'INTERMEDIATE' },
      update: {},
    });
  }

  // Plans (sessions + enrollments hang off a plan)
  const trainerId = employeeIds['ZN-003'];
  const PLAN1 = 'ZN-PLAN-2026-SAFETY';
  const plan = await prisma.trainingPlan.upsert({
    where: { companyId_planNumber: { companyId, planNumber: PLAN1 } },
    create: {
      companyId,
      planNumber: PLAN1,
      title: 'December 2026 — Safety & QA Certification Drive',
      categoryId: catCompliance.id,
      programId: programIds['ZN-TP-POSH'],
      trainingType: 'COMPLIANCE',
      reason: 'COMPLIANCE_REQUIREMENT',
      priority: 'HIGH',
      status: 'COMPLETED',
      deliveryMethod: 'CLASSROOM',
      providerType: 'INTERNAL',
      trainerName: 'Priya Darshini (HR Head)',
      trainerEmployeeId: trainerId,
      venueOrLink: 'MAA — Chennai, Training Hall',
      startDate: new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, 8)),
      endDate: new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, 12)),
      plannedHours: 20,
      totalBudget: 25000,
    },
    update: { status: 'COMPLETED' },
  });

  const sessionDefs = [
    { num: 1, title: 'POSH Awareness — Session 1', day: 8 },
    { num: 2, title: 'QA Inspection Fundamentals — Session 2', day: 10 },
  ];
  const sessionIds: string[] = [];
  for (const s of sessionDefs) {
    const start = new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, s.day, 4, 30)); // 10:00 IST
    const end = new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, s.day, 8, 30)); // 14:00 IST
    const existing = await prisma.trainingSession.findFirst({
      where: { planId: plan.id, sessionNumber: s.num },
    });
    const session = existing
      ? await prisma.trainingSession.update({
          where: { id: existing.id },
          data: { title: s.title, startTime: start, endTime: end, timeZone: 'Asia/Kolkata', trainerName: 'Priya Darshini (HR Head)', trainerEmployeeId: trainerId, venueOrLink: 'MAA — Chennai, Training Hall', deliveryMethod: 'CLASSROOM', status: 'COMPLETED' },
        })
      : await prisma.trainingSession.create({
          data: {
            companyId,
            planId: plan.id,
            programId: programIds['ZN-TP-POSH'],
            sessionNumber: s.num,
            title: s.title,
            startTime: start,
            endTime: end,
            timeZone: 'Asia/Kolkata',
            trainerName: 'Priya Darshini (HR Head)',
            trainerEmployeeId: trainerId,
            venueOrLink: 'MAA — Chennai, Training Hall',
            deliveryMethod: 'CLASSROOM',
            capacity: 30,
            status: 'COMPLETED',
          },
        });
    sessionIds.push(session.id);
  }

  const ENROLLEES = ['ZN-010', 'ZN-011', 'ZN-012', 'ZN-013', 'ZN-020', 'ZN-016'];
  const enrollments: Record<string, string> = {};
  for (const code of ENROLLEES) {
    const employeeId = employeeIds[code];
    const enrollment = await prisma.trainingEnrollment.upsert({
      where: { planId_employeeId: { planId: plan.id, employeeId } },
      create: {
        companyId,
        planId: plan.id,
        employeeId,
        status: code === 'ZN-011' ? 'IN_PROGRESS' : 'COMPLETED',
        enrolledAt: new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, 1)),
        completionDate: code === 'ZN-011' ? null : new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, 12)),
        completionPercentage: code === 'ZN-011' ? 60 : 100,
        actualHoursSpent: code === 'ZN-011' ? 10 : 20,
      },
      update: {},
    });
    enrollments[code] = enrollment.id;
    for (const sessionId of sessionIds) {
      const hasAtt = await prisma.trainingAttendance.findFirst({
        where: { sessionId, employeeId },
      });
      if (!hasAtt) {
        await prisma.trainingAttendance.create({
          data: {
            companyId,
            sessionId,
            enrollmentId: enrollment.id,
            employeeId,
            status: 'PRESENT',
            attendedHours: 4,
          },
        });
      }
    }
  }

  // Assessments — one PASSED, one PENDING
  const assessorId = employeeIds['ZN-013'];
  const assessmentDefs = [
    { code: 'ZN-010', type: 'WRITTEN_EXAM', title: 'Safety Compliance Written Test', score: 86, result: 'PASSED' },
    { code: 'ZN-011', type: 'PRACTICAL', title: 'Machine Operation Practical Demo', score: null as number | null, result: 'PENDING' },
  ];
  for (const a of assessmentDefs) {
    const exists = await prisma.trainingAssessment.findFirst({
      where: { enrollmentId: enrollments[a.code], title: a.title },
    });
    if (exists) continue;
    await prisma.trainingAssessment.create({
      data: {
        companyId,
        planId: plan.id,
        enrollmentId: enrollments[a.code],
        employeeId: employeeIds[a.code],
        assessmentType: a.type,
        title: a.title,
        passingScore: 70,
        maxScore: 100,
        scoreAchieved: a.score,
        result: a.result,
        assessorId,
        assessorName: 'Ravi Shankar (QA Inspector)',
        assessedAt: a.result === 'PASSED' ? new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, 12)) : null,
        feedback: a.result === 'PASSED' ? 'Clear understanding of safety SOPs; recommended for Level 2.' : null,
      },
    });
  }

  // Employee competencies (skills)
  const SKILLS = [
    { code: 'ZN-013', competencyId: compQA.id, level: 'EXPERT' },
    { code: 'ZN-020', competencyId: compQA.id, level: 'ADVANCED' },
    { code: 'ZN-010', competencyId: compSafety.id, level: 'INTERMEDIATE' },
  ];
  for (const s of SKILLS) {
    await prisma.employeeCompetency.upsert({
      where: { employeeId_competencyId: { employeeId: employeeIds[s.code], competencyId: s.competencyId } },
      create: {
        companyId,
        employeeId: employeeIds[s.code],
        competencyId: s.competencyId,
        currentLevel: s.level,
        assessedById: assessorId,
        assessmentDate: new Date(Date.UTC(PREV_YEAR, PREV_MONTH - 1, 12)),
        verificationStatus: 'VERIFIED',
      },
      update: { currentLevel: s.level },
    });
  }
  console.log(`  Training ............. ensured (2 categories, 2 competencies, 2 programs, 1 plan, ${sessionIds.length} sessions, ${ENROLLEES.length} enrollments + attendance, 2 assessments (1 PASSED / 1 PENDING), 3 skill competencies)`);
}

async function seedAppraisalOnboardingRecruitment(
  companyId: string,
  employeeIds: Record<string, string>,
  deptIds: Record<string, string>,
  designationIds: Record<string, string>,
) {
  console.log('\n── 11. Appraisal cycles, onboarding cases & recruitment ──');
  const owner = await prisma.employee.findUnique({ where: { employeeCode: 'ZN-001' } });
  const ownerById = owner?.id ?? null;
  const headId = employeeIds['ZN-002'];

  // 3 appraisal cycles (2 completed/1 active) with reviews + goals
  const CYCLES = [
    {
      name: 'Annual Appraisal 2025',
      periodStart: new Date(Date.UTC(PREV_YEAR - 1, 3, 1)),
      periodEnd: new Date(Date.UTC(PREV_YEAR - 1, 8, 30)),
      status: 'COMPLETED' as const,
      reviews: [
        { code: 'ZN-006', self: 4.0, manager: 4.2, final: 4.1, status: 'ACKNOWLEDGED' as const },
        { code: 'ZN-007', self: 4.3, manager: 4.4, final: 4.4, status: 'ACKNOWLEDGED' as const },
      ],
    },
    {
      name: 'H1 Appraisal — Apr to Sep 2026',
      periodStart: new Date(Date.UTC(PREV_YEAR, 3, 1)),
      periodEnd: new Date(Date.UTC(PREV_YEAR, 8, 30)),
      status: 'COMPLETED' as const,
      reviews: [
        { code: 'ZN-010', self: 3.8, manager: 3.9, final: 3.9, status: 'ACKNOWLEDGED' as const },
        { code: 'ZN-013', self: 4.5, manager: 4.6, final: 4.6, status: 'ACKNOWLEDGED' as const },
      ],
    },
    {
      name: 'H2 Appraisal — Oct 2026 to Mar 2027',
      periodStart: new Date(Date.UTC(PREV_YEAR, 9, 1)),
      periodEnd: new Date(Date.UTC(PREV_YEAR + 1, 2, 31)),
      status: 'ACTIVE' as const,
      reviews: [
        { code: 'ZN-011', self: null, manager: null, final: null, status: 'PENDING' as const },
        { code: 'ZN-006', self: 4.1, manager: null, final: null, status: 'SELF_SUBMITTED' as const },
      ],
    },
  ];
  let reviewCount = 0;
  for (const c of CYCLES) {
    const cycle = await prisma.appraisalCycle.upsert({
      where: { companyId_name: { companyId, name: c.name } },
      create: {
        companyId,
        name: c.name,
        description: `${c.name} — master demo seed appraisal cycle`,
        periodStart: c.periodStart,
        periodEnd: c.periodEnd,
        status: c.status,
        selfReviewDue: new Date(c.periodEnd.getTime() + 7 * 86_400_000),
        managerReviewDue: new Date(c.periodEnd.getTime() + 21 * 86_400_000),
        createdBy: ownerById,
      },
      update: { status: c.status },
    });
    for (const r of c.reviews) {
      const reviewData = {
        cycleId: cycle.id,
        companyId,
        employeeId: employeeIds[r.code],
        managerId: headId,
        status: r.status,
        selfRating: r.self,
        selfComments: r.self ? 'Delivered against the agreed KRA set.' : null,
        selfSubmittedAt: r.self ? c.periodEnd : null,
        managerRating: r.manager,
        managerComments: r.manager ? 'Consistent performance; scope for quality ownership.' : null,
        managerReviewedAt: r.manager ? new Date(c.periodEnd.getTime() + 10 * 86_400_000) : null,
        finalRating: r.final,
        finalComments: r.final ? 'Rating approved by management.' : null,
        acknowledgedAt: r.status === 'ACKNOWLEDGED' ? new Date(c.periodEnd.getTime() + 14 * 86_400_000) : null,
      };
      await prisma.appraisalReview.upsert({
        where: { cycleId_employeeId: { cycleId: cycle.id, employeeId: employeeIds[r.code] } },
        create: reviewData,
        update: reviewData,
      });
      reviewCount++;
    }
  }
  console.log(`  Appraisals ........... ensured (3 cycles — 2 COMPLETED, 1 ACTIVE; ${reviewCount} reviews across PENDING/SELF_SUBMITTED/ACKNOWLEDGED)`);

  // Onboarding cases for the two newest joiners
  const ONBOARDING = [
    { code: 'ZN-022', status: 'IN_PROGRESS' as const, offerSigned: true, bgv: 'IN_PROGRESS' },
    { code: 'ZN-024', status: 'COMPLETED' as const, offerSigned: true, bgv: 'CLEARED' },
  ];
  for (const o of ONBOARDING) {
    const caseData = {
      companyId,
      employeeId: employeeIds[o.code],
      status: o.status,
      offerSigned: o.offerSigned,
      bgvStatus: o.bgv,
    };
    const existing = await prisma.onboardingCase.findUnique({
      where: { employeeId: employeeIds[o.code] },
    });
    if (existing) {
      await prisma.onboardingCase.update({ where: { id: existing.id }, data: caseData });
    } else {
      await prisma.onboardingCase.create({ data: caseData });
    }
  }
  console.log('  Onboarding ........... ensured (2 cases — 1 IN_PROGRESS with BGV running, 1 COMPLETED)');

  // Recruitment: 2 job requisitions, 3 candidates, applications
  const JOB_DEPT = deptIds.Production;
  const jobs = [
    {
      jobCode: 'ZN-JOB-001', title: 'Machine Operator — AMBUR', departmentId: JOB_DEPT,
      designationId: designationIds['Machine Operator'], location: 'AMBUR', openings: 2,
      status: 'PUBLISHED',
    },
    {
      jobCode: 'ZN-JOB-002', title: 'QA Inspector — Chennai HQ', departmentId: deptIds.Quality,
      designationId: designationIds['QA Inspector'], location: 'MAA — Chennai', openings: 1,
      status: 'PUBLISHED',
    },
  ];
  const jobIds: Record<string, string> = {};
  for (const j of jobs) {
    const jobData = {
      companyId,
      jobCode: j.jobCode,
      title: j.title,
      departmentId: j.departmentId,
      designationId: j.designationId,
      location: j.location,
      workplaceType: 'ON_SITE' as WorkplaceType,
      employmentType: 'FULL_TIME' as RecruitmentEmploymentType,
      openings: j.openings,
      description: `${j.title} — ZN Synergies Pvt Ltd, ${j.location}. Join a growing manufacturing team.`,
      responsibilities: 'Own daily production/quality tasks, maintain logs, follow safety SOPs.',
      requirements: 'ITI/Diploma, 1-3 years experience, willingness to work in shifts.',
      skills: ['Machine Operation', 'Safety Compliance', 'Quality Checks'],
      salaryMin: 15000,
      salaryMax: 24000,
      status: j.status as JobRequisitionStatus,
      createdById: ownerById!,
      publishedAt: new Date(),
    };
    const existing = await prisma.jobRequisition.findFirst({
      where: { companyId, jobCode: j.jobCode },
    });
    const job = existing
      ? await prisma.jobRequisition.update({ where: { id: existing.id }, data: jobData })
      : await prisma.jobRequisition.create({ data: jobData });
    jobIds[j.jobCode] = job.id;
  }

  const CANDIDATES = [
    { first: 'Vikram', last: 'Singh', email: 'vikram.singh.demo@example.test', company: 'TVS Rubber', title: 'Machine Operator', exp: 2.5, loc: 'Ambur' },
    { first: 'Sneha', last: 'Raj', email: 'sneha.raj.demo@example.test', company: 'Delta QA Labs', title: 'QA Trainee', exp: 1.2, loc: 'Chennai' },
    { first: 'Imran', last: 'Sheikh', email: 'imran.sheikh.demo@example.test', company: 'Ambur Leather Works', title: 'Supervisor', exp: 4.0, loc: 'Vaniyambadi' },
  ];
  const candidateIds: Record<string, string> = {};
  for (const c of CANDIDATES) {
    const candidate = await prisma.candidate.upsert({
      where: { companyId_email: { companyId, email: c.email } },
      create: {
        companyId,
        firstName: c.first,
        lastName: c.last,
        email: c.email,
        phone: '+91 96000 00000',
        currentCompany: c.company,
        currentTitle: c.title,
        totalExperienceYears: c.exp,
        currentLocation: c.loc,
      },
      update: {},
    });
    candidateIds[c.email] = candidate.id;
  }
  const APPS = [
    { job: 'ZN-JOB-001', email: 'vikram.singh.demo@example.test', number: 'ZN-APP-0001', status: 'SHORTLISTED' },
    { job: 'ZN-JOB-002', email: 'sneha.raj.demo@example.test', number: 'ZN-APP-0002', status: 'APPLIED' },
    { job: 'ZN-JOB-001', email: 'imran.sheikh.demo@example.test', number: 'ZN-APP-0003', status: 'INTERVIEW' },
  ];
  for (const a of APPS) {
    await prisma.application.upsert({
      where: { jobRequisitionId_candidateId: { jobRequisitionId: jobIds[a.job], candidateId: candidateIds[a.email] } },
      create: {
        companyId,
        jobRequisitionId: jobIds[a.job],
        candidateId: candidateIds[a.email],
        applicationNumber: a.number,
        status: a.status as ApplicationStatus,
      },
      update: { status: a.status as never },
    });
  }
  console.log(`  Recruitment .......... ensured (2 published job requisitions, ${CANDIDATES.length} candidates, ${APPS.length} applications — APPLIED/SHORTLISTED/INTERVIEW)`);
}

// ============================================================================
// MAIN
// ============================================================================
async function main() {
  console.log('════════════════════════════════════════════════════════════');
  console.log(`  GlobizHR MASTER DEMO SEED — ${COMPANY_NAME}`);
  console.log(`  Filling previous month: ${PREV_YEAR}-${String(PREV_MONTH).padStart(2, '0')} (attendance + payroll)`);
  console.log('════════════════════════════════════════════════════════════');

  const company = await seedCompany();
  const companyId = company.id;
  const org = await seedOrgStructure(companyId);
  const employeeIds = await seedEmployees(companyId, org);
  await seedStatutoryAndSalaries(companyId, employeeIds);
  await seedLeave(companyId, employeeIds);
  const lopByCode = await seedAttendance(companyId, employeeIds, org.branchIds);
  await seedPayrollAndLoans(companyId, employeeIds, lopByCode);
  await seedExpenseClaimsAndAssets(companyId, employeeIds, org.branchIds);
  await seedDocumentsTasksAnnouncements(companyId, employeeIds);
  await seedTraining(companyId, employeeIds);
  await seedAppraisalOnboardingRecruitment(companyId, employeeIds, org.deptIds, org.designationIds);

  // ---- Summary ----
  const counts = {
    Company: await prisma.company.count({ where: { id: companyId } }),
    CompanySettings: await prisma.companySettings.count({ where: { companyId } }),
    Branch: await prisma.branch.count({ where: { companyId } }),
    Department: await prisma.department.count({ where: { companyId } }),
    Designation: await prisma.designation.count({ where: { companyId } }),
    Shift: await prisma.shift.count({ where: { companyId } }),
    Employee: await prisma.employee.count({ where: { companyId } }),
    SalaryStructure: await prisma.salaryStructure.count({ where: { companyId } }),
    StatutoryEstablishment: await prisma.statutoryEstablishment.count({ where: { companyId } }),
    EmployeeStatutoryProfile: await prisma.employeeStatutoryProfile.count({
      where: { employeeId: { in: Object.values(employeeIds) } },
    }),
    LeavePolicy: await prisma.leavePolicy.count({ where: { companyId } }),
    LeaveAllocation: await prisma.leaveAllocation.count({ where: { companyId } }),
    LeaveRequest: await prisma.leaveRequest.count({ where: { companyId } }),
    Attendance: await prisma.attendance.count({ where: { companyId } }),
    PayrollRecord: await prisma.payrollRecord.count({ where: { companyId } }),
    EmployeeLoan: await prisma.employeeLoan.count({ where: { companyId } }),
    LoanRepayment: await prisma.loanRepayment.count({
      where: { loan: { companyId } },
    }),
    ExpenseClaim: await prisma.expenseClaim.count({ where: { companyId } }),
    Asset: await prisma.asset.count({ where: { companyId } }),
    AssetAssignment: await prisma.assetAssignment.count({ where: { companyId } }),
    Document: await prisma.document.count({ where: { companyId } }),
    Task: await prisma.task.count({ where: { companyId } }),
    Announcement: await prisma.announcement.count({ where: { companyId } }),
    TrainingProgram: await prisma.trainingProgram.count({ where: { companyId } }),
    TrainingSession: await prisma.trainingSession.count({ where: { companyId } }),
    TrainingEnrollment: await prisma.trainingEnrollment.count({ where: { companyId } }),
    TrainingAssessment: await prisma.trainingAssessment.count({ where: { companyId } }),
    EmployeeCompetency: await prisma.employeeCompetency.count({ where: { companyId } }),
    AppraisalCycle: await prisma.appraisalCycle.count({ where: { companyId } }),
    AppraisalReview: await prisma.appraisalReview.count({ where: { companyId } }),
    OnboardingCase: await prisma.onboardingCase.count({ where: { companyId } }),
    JobRequisition: await prisma.jobRequisition.count({ where: { companyId } }),
    Candidate: await prisma.candidate.count({ where: { companyId } }),
    Application: await prisma.application.count({ where: { companyId } }),
  };

  console.log('\n════════════════════════════════════════════════════════════');
  console.log('  SEEDED MODEL COUNTS (per company)');
  console.table(counts);
  console.log('  Demo logins: owner ZN-001 / HR head ZN-003 / branch heads ZN-002, ZN-004, ZN-005 —');
  console.log('  password Test@12345 (no-email guard: loginUsername "guard001" / ZN-024, same password).');
  console.log('  Re-running is safe: every step is an upsert or find-first-then-create.');
  console.log('════════════════════════════════════════════════════════════');
}

main()
  .catch((e) => {
    console.error('\n✗ Master seed failed:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
