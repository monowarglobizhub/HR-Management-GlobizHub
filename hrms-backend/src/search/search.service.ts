import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface SearchResultItem {
  kind: 'PAGE' | 'EMPLOYEE' | 'DEPARTMENT' | 'DESIGNATION' | 'BRANCH' | 'SHIFT' | 'LEAVE_POLICY' | 'GUIDE';
  label: string;
  sub?: string;
  href: string;
}

const KIND_LABEL: Record<string, string> = {
  PAGE: 'Pages',
  EMPLOYEE: 'People',
  DEPARTMENT: 'Departments',
  DESIGNATION: 'Designations',
  BRANCH: 'Branches',
  SHIFT: 'Shifts',
  LEAVE_POLICY: 'Leave policies',
  GUIDE: 'Guide',
};

export function kindLabel(kind: string): string {
  return KIND_LABEL[kind] || kind;
}

/**
 * v3.26.0 — global platform search: everything the workspace has, one box.
 * Searches people, org structure, shifts and leave policies in the database,
 * matches against a curated page index, and always offers the
 * getting-started guide for "how do I…" style queries.
 */
@Injectable()
export class SearchService {
  constructor(private prisma: PrismaService) {}

  private pages(): SearchResultItem[] {
    return [
      { kind: 'PAGE', label: 'Dashboard', href: '/workspace/dashboard' },
      { kind: 'PAGE', label: 'My Profile', sub: 'Personal details, documents, payslips', href: '/workspace/my-profile' },
      { kind: 'PAGE', label: 'Employees', sub: 'Directory, profiles, invites, bulk import', href: '/workspace/employees', },
      { kind: 'PAGE', label: 'Organization chart', sub: 'Reporting tree', href: '/workspace/employees/org-chart' },
      { kind: 'PAGE', label: 'Attendance', sub: 'Records, reports, corrections', href: '/workspace/attendance' },
      { kind: 'PAGE', label: 'Clock-ins today', sub: 'Who is in right now', href: '/workspace/attendance/live' },
      { kind: 'PAGE', label: 'Leave', sub: 'My leave requests and balance', href: '/workspace/leave' },
      { kind: 'PAGE', label: 'Leave administration', sub: 'Approvals, balances, holidays', href: '/workspace/leave/admin' },
      { kind: 'PAGE', label: 'Holiday calendar', sub: 'Company holidays per branch', href: '/workspace/settings/holidays' },
      { kind: 'PAGE', label: 'Shifts', sub: 'Shift timings and weekly offs', href: '/workspace/shifts' },
      { kind: 'PAGE', label: 'Schedules', sub: 'Rosters and shift swaps', href: '/workspace/schedules' },
      { kind: 'PAGE', label: 'Payroll', sub: 'Salary structures, runs, payslips', href: '/workspace/payroll/admin' },
      { kind: 'PAGE', label: 'My payslips', href: '/workspace/my-payslips' },
      { kind: 'PAGE', label: 'Payroll settings', sub: 'Salary components, statutory', href: '/workspace/settings/payroll' },
      { kind: 'PAGE', label: 'Expenses', sub: 'Claims and approvals', href: '/workspace/expenses' },
      { kind: 'PAGE', label: 'Loans', sub: 'Employee loans and EMIs', href: '/workspace/loans' },
      { kind: 'PAGE', label: 'Recruitment', sub: 'Jobs, candidates, offers', href: '/workspace/recruitment' },
      { kind: 'PAGE', label: 'Onboarding', sub: 'Employee onboarding tracker', href: '/workspace/onboarding' },
      { kind: 'PAGE', label: 'Training', href: '/workspace/training' },
      { kind: 'PAGE', label: 'Performance & appraisals', href: '/workspace/appraisal' },
      { kind: 'PAGE', label: 'Tasks', href: '/workspace/tasks' },
      { kind: 'PAGE', label: 'Documents', sub: 'Company document library', href: '/workspace/documents/admin' },
      { kind: 'PAGE', label: 'Assets', href: '/workspace/assets' },
      { kind: 'PAGE', label: 'Reports', href: '/workspace/reports' },
      { kind: 'PAGE', label: 'Finance', href: '/workspace/finance' },
      { kind: 'PAGE', label: 'Messages', sub: 'Announcements and broadcasts', href: '/workspace/messages' },
      { kind: 'PAGE', label: 'Surveys', href: '/workspace/surveys' },
      { kind: 'PAGE', label: 'Company settings', sub: 'Profile, attendance rules, branches, departments', href: '/workspace/settings' },
      { kind: 'PAGE', label: 'Designations settings', href: '/workspace/settings/designations' },
      { kind: 'PAGE', label: 'User access & permissions', href: '/workspace/settings/user-access' },
      { kind: 'PAGE', label: 'Billing & subscription', href: '/workspace/settings/billing' },
      { kind: 'PAGE', label: 'Audit logs', href: '/workspace/settings/audit-logs' },
      { kind: 'PAGE', label: 'AI assistant', href: '/workspace/ai' },
    ];
  }

  private match(label: string, sub: string | undefined, q: string): boolean {
    const hay = `${label} ${sub || ''}`.toLowerCase();
    // every whitespace-separated token must appear somewhere
    return q
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((t) => hay.includes(t));
  }

  async search(companyId: string, q: string) {
    const guideWanted =
      !!q &&
      ['guide', 'guid', 'setup', 'start', 'how', 'help', 'next', 'onboarding', 'tutorial'].some(
        (k) => q.toLowerCase().includes(k),
      );

    // Empty query → just pages + the guide (acts as a launcher)
    if (!q) {
      const pages = this.pages().slice(0, 10);
      return {
        q,
        results: guideWanted ? pages : pages,
        guide: { kind: 'GUIDE' as const, label: 'Getting-started guide — what to do next', sub: 'Full platform walkthrough', href: '/workspace/dashboard?openGuide=1' },
        total: pages.length,
      };
    }

    const like = q.toLowerCase();
    const [
      employees,
      departments,
      designations,
      branches,
      shifts,
      leavePolicies,
    ] = await Promise.all([
      this.prisma.employee.findMany({
        where: {
          companyId,
          OR: [
            { firstName: { contains: like, mode: 'insensitive' } },
            { lastName: { contains: like, mode: 'insensitive' } },
            { email: { contains: like, mode: 'insensitive' } },
            { employeeCode: { contains: like, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          employeeCode: true,
          profilePhoto: true,
          department: { select: { name: true } },
        },
        take: 6,
        orderBy: { firstName: 'asc' },
      }),
      this.prisma.department.findMany({
        where: { companyId, name: { contains: like, mode: 'insensitive' } },
        select: { id: true, name: true },
        take: 3,
      }),
      this.prisma.designation.findMany({
        where: { companyId, name: { contains: like, mode: 'insensitive' } },
        select: { id: true, name: true, color: true },
        take: 3,
      }),
      this.prisma.branch.findMany({
        where: { companyId, name: { contains: like, mode: 'insensitive' } },
        select: { id: true, name: true, city: true },
        take: 3,
      }),
      this.prisma.shift.findMany({
        where: { companyId, name: { contains: like, mode: 'insensitive' } },
        select: { id: true, name: true, startTime: true, endTime: true },
        take: 3,
      }),
      this.prisma.leavePolicy.findMany({
        where: { companyId, name: { contains: like, mode: 'insensitive' } },
        select: { id: true, name: true },
        take: 3,
      }),
    ]);

    const results: SearchResultItem[] = [];

    for (const e of employees) {
      results.push({
        kind: 'EMPLOYEE',
        label: `${e.firstName} ${e.lastName}`,
        sub: [e.employeeCode, e.department?.name, e.email].filter(Boolean).join(' · '),
        href: `/workspace/employees/${e.id}`,
      });
    }
    for (const d of departments) {
      results.push({ kind: 'DEPARTMENT', label: d.name, sub: 'Department', href: '/workspace/settings' });
    }
    for (const d of designations) {
      results.push({ kind: 'DESIGNATION', label: d.name, sub: 'Designation', href: '/workspace/settings/designations' });
    }
    for (const b of branches) {
      results.push({ kind: 'BRANCH', label: b.name, sub: b.city ? `Branch · ${b.city}` : 'Branch', href: '/workspace/settings' });
    }
    for (const s of shifts) {
      results.push({ kind: 'SHIFT', label: s.name, sub: `Shift · ${s.startTime}-${s.endTime}`, href: '/workspace/shifts' });
    }
    for (const l of leavePolicies) {
      results.push({ kind: 'LEAVE_POLICY', label: l.name, sub: 'Leave policy', href: '/workspace/leave/admin/settings' });
    }

    const pages = this.pages().filter((p) => this.match(p.label, p.sub, q));
    results.push(...pages);

    if (guideWanted) {
      results.unshift({
        kind: 'GUIDE',
        label: 'Getting-started guide — what to do next',
        sub: 'Full platform walkthrough',
        href: '/workspace/dashboard?openGuide=1',
      });
    }

    return { q, results, total: results.length };
  }
}
