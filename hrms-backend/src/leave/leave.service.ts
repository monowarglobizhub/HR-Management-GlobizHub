import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ApprovalWorkflowsService } from '../approval-workflows/approval-workflows.service';
import {
  coreIndianHolidays,
  fetchNagerHolidays,
  mergeHolidays,
} from '../common/indian-holidays';
import {
  LeaveStatus,
  LeaveType,
  TransactionType,
  Prisma,
} from '../../generated/prisma/client';
import { CreateLeaveDto } from './dto/create-leave.dto';
import { CreateLeavePolicyDto } from './dto/create-leave-policy.dto';
import { UpdateLeavePolicyDto } from './dto/update-leave-policy.dto';
import { AdjustLeaveBalanceDto } from './dto/adjust-leave-balance.dto';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { NotificationService } from '../notification/notification.service';
import { assertBranchAllowed, isBranchUnrestricted, loadViewer } from '../common/branch-access.util';
import { assertNotSelfApproval, requireRejectionReason } from '../common/approval-guard';

@Injectable()
export class LeaveService {

  // v3.40.1 — hierarchy-aware manager scope. An employee sits "in this
  // manager's line" when ANY of these hold:
  //   a) the manager is their explicit reporting manager (primary or one of
  //      the additional managers in EmployeeReportingManager),
  //   b) the manager heads their department (default reporting manager for
  //      members without an explicit one),
  //   c) the manager heads their branch (top of the branch hierarchy).
  // Every day-to-day manager-scoped leave view/approval uses this set.
  private async managerScopeIds(
    companyId: string,
    managerId: string,
  ): Promise<string[]> {
    // Resolve per-branch department head assignments first so a Dept Head
    // for Branch A never gains cross-branch access to Branch B staff.
    const branchHeadRows = await this.prisma.departmentBranchHead.findMany({
      where: { headId: managerId },
      select: { departmentId: true, branchId: true },
    });
    const branchDeptPairs = branchHeadRows.map((bh) => ({
      departmentId: bh.departmentId,
      OR: [
        { branchId: bh.branchId },
        { AND: [{ branchId: null }, { department: { branchId: bh.branchId } }] },
      ],
    }));

    // Departments where this manager is the company-wide head (excluding
    // branches that explicitly override head via DepartmentBranchHead).
    const globalDepts = await this.prisma.department.findMany({
      where: { companyId, headId: managerId },
      select: {
        id: true,
        branchHeads: { select: { branchId: true } },
      },
    });
    const globalDeptClauses = globalDepts.map((d) => {
      const overriddenBranches = d.branchHeads.map((bh) => bh.branchId);
      if (overriddenBranches.length === 0) {
        return { departmentId: d.id };
      }
      return {
        departmentId: d.id,
        NOT: { branchId: { in: overriddenBranches } },
      };
    });

    const members = await this.prisma.employee.findMany({
      where: {
        companyId,
        OR: [
          { reportingManagerId: managerId },
          { reportingManagerLinks: { some: { managerId } } },
          { branch: { headEmployeeId: managerId } },
          ...branchDeptPairs,
          ...globalDeptClauses,
        ],
      },
      select: { id: true },
    });
    return members.map((e) => e.id);
  }

  // v3.40.1 — approver resolution: explicit (primary) manager → additional
  // managers → department head → branch head. Keeps leave requests flowing
  // to a real human even when no explicit manager is assigned.
  private async resolveLeaveApprover(applicant: {
    id: string;
    reportingManagerId?: string | null;
    departmentId?: string | null;
    branchId?: string | null;
    department?: { branchId?: string | null } | null;
  }): Promise<string | null> {
    if (applicant.reportingManagerId) return applicant.reportingManagerId;
    const additional = await this.prisma.employeeReportingManager.findFirst({
      where: { employeeId: applicant.id },
      orderBy: { createdAt: 'asc' },
      select: { managerId: true },
    });
    if (additional?.managerId) return additional.managerId;
    if (applicant.departmentId) {
      // v3.40.2 — branch-specific department head first, then the
      // department-wide head
      const applicantBranch =
        applicant.branchId || applicant.department?.branchId || null;
      if (applicantBranch) {
        const perBranch = await this.prisma.departmentBranchHead.findUnique({
          where: {
            departmentId_branchId: {
              departmentId: applicant.departmentId,
              branchId: applicantBranch,
            },
          },
          select: { headId: true },
        });
        if (perBranch?.headId && perBranch.headId !== applicant.id) {
          return perBranch.headId;
        }
      }
      const dept = await this.prisma.department.findUnique({
        where: { id: applicant.departmentId },
        select: { headId: true },
      });
      if (dept?.headId && dept.headId !== applicant.id) return dept.headId;
    }
    const branchId = applicant.branchId || applicant.department?.branchId;
    if (branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { headEmployeeId: true },
      });
      if (branch?.headEmployeeId && branch.headEmployeeId !== applicant.id) {
        return branch.headEmployeeId;
      }
    }
    return null;
  }
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly email: EmailService,
    private readonly notifications: NotificationService,
    private readonly workflows: ApprovalWorkflowsService,
  ) {}

  /**
   * Shared email + in-app notification helper for leave workflow events.
   * Best-effort: never blocks or breaks the leave action itself.
   */
  private async notifyLeaveEvent(params: {
    companyId: string;
    employeeId: string;
    key: 'LEAVE_REQUEST_SUBMITTED' | 'LEAVE_REQUEST_APPROVER' | 'LEAVE_REQUEST_APPROVED' | 'LEAVE_REQUEST_REJECTED';
    request: any;
    approverName?: string;
    rejectionReason?: string;
  }) {
    const { companyId, employeeId, key, request } = params;
    try {
      const [employee, company] = await Promise.all([
        this.prisma.employee.findUnique({ where: { id: employeeId } }),
        this.prisma.company.findUnique({ where: { id: companyId } }),
      ]);
      if (!employee) return;
      const employeeName = `${employee.firstName} ${employee.lastName}`.trim();
      const fmt = (d: any) =>
        new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const statusUrl = `${baseUrl}/workspace/leave`;
      const commonVars = {
        employeeName,
        companyName: company?.name || '',
        leaveType: String(request.type).replace(/_/g, ' '),
        startDate: fmt(request.startDate),
        endDate: fmt(request.endDate),
        totalDays: String(request.totalDays),
        reason: request.reason || '',
        approverName: params.approverName || '',
        rejectionReason: params.rejectionReason || '',
        statusUrl,
        approvalUrl: `${baseUrl}/workspace/leave`,
      };

      // in-app notification
      const titleBy: Record<string, string> = {
        LEAVE_REQUEST_SUBMITTED: 'Leave request submitted',
        LEAVE_REQUEST_APPROVER: `Leave approval needed: ${employeeName}`,
        LEAVE_REQUEST_APPROVED: `Leave approved (${commonVars.leaveType})`,
        LEAVE_REQUEST_REJECTED: `Leave request not approved (${commonVars.leaveType})`,
      };
      const msg = `${commonVars.leaveType} · ${commonVars.startDate} to ${commonVars.endDate} (${commonVars.totalDays} days)`;

      if (key === 'LEAVE_REQUEST_APPROVER') {
        // v3.25.1 — ROUTING FIX: the old code notified EVERY admin/HR/manager
        // of the whole company, so heads of OTHER branches (who are not the
        // applicant's reporting manager at all) received leave alerts. The
        // notification now goes ONLY to the applicant's real approver chain:
        //   1. explicit reporting manager (+ additional reporting managers)
        //   2. department head (branch-specific first)
        //   3. branch head
        //   4. workflow-chain approvers (when a configured chain matched)
        //   5. fallback — company HR/Owner ONLY when no line approver exists,
        //      so requests never die silently.
        const applicantFull = await this.prisma.employee.findUnique({
          where: { id: employeeId },
          select: {
            id: true,
            reportingManagerId: true,
            branchId: true,
            departmentId: true,
            department: { select: { branchId: true } },
            reportingManagerLinks: { select: { managerId: true } },
          },
        });

        const chain: Array<{
          id: string;
          email: string | null;
          firstName: string;
          lastName: string;
        }> = [];
        const seenApprover = new Set<string>();
        const pushApprover = (a: any) => {
          if (!a || !a.id || a.id === employeeId) return;
          if (seenApprover.has(a.id)) return;
          seenApprover.add(a.id);
          chain.push(a);
        };

        if (applicantFull) {
          const applicantBranchId =
            applicantFull.branchId || applicantFull.department?.branchId || null;

          // TIER 1 — Explicit + additional reporting managers ONLY.
          // If the applicant (including an HR user!) has assigned reporting
          // manager(s), do NOT also fan out to department/branch heads from
          // other branches — ONLY their real reporting manager(s) receive
          // the notification and email.
          const managerIds = [
            applicantFull.reportingManagerId,
            ...(applicantFull.reportingManagerLinks || []).map(
              (m) => m.managerId,
            ),
          ].filter((x): x is string => !!x && x !== employeeId);
          if (managerIds.length > 0) {
            const managers = await this.prisma.employee.findMany({
              where: {
                id: { in: Array.from(new Set(managerIds)) },
                companyId,
                employmentStatus: 'ACTIVE',
              },
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            });
            managers.forEach(pushApprover);
          }

          // TIER 2 — Configured workflow chain (ONLY when no explicit manager
          // was matched, so a company-wide workflow step cannot spam another
          // branch's manager when the user already has a direct manager).
          const wfSteps = Array.isArray((request as any)?.workflowSteps?.steps)
            ? (request as any).workflowSteps.steps
            : [];
          const wfLevel = wfSteps.find(
            (st: any) => Array.isArray(st.approverIds) && st.approverIds.length,
          );
          if (chain.length === 0 && wfLevel) {
            const wfApprovers = await this.prisma.employee.findMany({
              where: {
                id: { in: wfLevel.approverIds },
                companyId,
                employmentStatus: 'ACTIVE',
              },
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            });
            wfApprovers.forEach(pushApprover);
          }

          // TIER 3 — Branch-specific Department Head → same-branch Dept Head → Branch Head.
          // Strictly stops at the FIRST tier that finds an approver so heads of
          // OTHER branches never receive leave notifications or emails!
          if (chain.length === 0 && applicantFull.departmentId) {
            const perBranch = applicantBranchId
              ? await this.prisma.departmentBranchHead.findUnique({
                  where: {
                    departmentId_branchId: {
                      departmentId: applicantFull.departmentId,
                      branchId: applicantBranchId,
                    },
                  },
                  select: {
                    head: {
                      select: {
                        id: true,
                        email: true,
                        firstName: true,
                        lastName: true,
                        employmentStatus: true,
                      },
                    },
                  },
                })
              : null;
            if (perBranch?.head && perBranch.head.employmentStatus === 'ACTIVE') {
              pushApprover(perBranch.head);
            } else {
              // Company-wide dept head ONLY if they belong to the same branch
              // (or have no branch set, or explicitly have access to this branch).
              const dept = await this.prisma.department.findUnique({
                where: { id: applicantFull.departmentId },
                select: {
                  head: {
                    select: {
                      id: true,
                      email: true,
                      firstName: true,
                      lastName: true,
                      branchId: true,
                      branchAccess: true,
                      employmentStatus: true,
                      department: { select: { branchId: true } },
                    },
                  },
                },
              });
              const dHead = dept?.head;
              const dHeadBranch = dHead?.branchId || dHead?.department?.branchId || null;
              const sameBranchOrGlobal =
                !applicantBranchId ||
                !dHeadBranch ||
                dHeadBranch === applicantBranchId ||
                (Array.isArray(dHead?.branchAccess) &&
                  dHead.branchAccess.includes(applicantBranchId));
              if (
                dHead &&
                dHead.employmentStatus === 'ACTIVE' &&
                sameBranchOrGlobal
              ) {
                pushApprover(dHead);
              }
            }
          }

          // TIER 3b — Branch Head of the applicant's OWN branch only
          if (chain.length === 0 && applicantBranchId) {
            const branch = await this.prisma.branch.findUnique({
              where: { id: applicantBranchId },
              select: {
                headEmployee: {
                  select: {
                    id: true,
                    email: true,
                    firstName: true,
                    lastName: true,
                    employmentStatus: true,
                  },
                },
              },
            });
            if (
              branch?.headEmployee &&
              branch.headEmployee.employmentStatus === 'ACTIVE'
            ) {
              pushApprover(branch.headEmployee);
            }
          }
        }

        // 5. fallback: NO line approver anywhere → Owner / Super Admin / HR Head
        // (excluding the applicant themself, and branch-aware when possible).
        if (chain.length === 0) {
          const applicantBranchFallback =
            applicantFull?.branchId ||
            applicantFull?.department?.branchId ||
            null;
          const fallback = await this.prisma.employee.findMany({
            where: {
              companyId,
              role: { in: ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'] },
              employmentStatus: 'ACTIVE',
              id: { not: employeeId },
              ...(applicantBranchFallback
                ? {
                    OR: [
                      { role: { in: ['SUPER_ADMIN', 'OWNER'] } },
                      { branchId: applicantBranchFallback },
                      { branchAccess: { has: applicantBranchFallback } },
                      { branchId: null },
                    ],
                  }
                : {}),
            },
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          });
          fallback.forEach(pushApprover);
        }

        for (const a of chain) {
          await this.notifications
            .sendInternalNotification(companyId, a.id, titleBy[key], msg, 'LEAVE', '/workspace/leave/admin')
            .catch(() => undefined);
          if (a.email) {
            await this.email
              .sendCompanyTemplate({
                companyId,
                key,
                to: a.email,
                vars: { ...commonVars, approverName: `${a.firstName} ${a.lastName}`.trim() },
              })
              .catch(() => undefined);
          }
        }
        return;
      }

      await this.notifications
        .sendInternalNotification(companyId, employeeId, titleBy[key], msg, 'LEAVE', '/workspace/leave')
        .catch(() => undefined);
      if (employee.email) {
        await this.email
          .sendCompanyTemplate({ companyId, key, to: employee.email, vars: commonVars })
          .catch(() => undefined);
      }
    } catch {
      // notification/email is best-effort
    }
  }

  // ==========================================
  // HELPERS: SMART DATE CALCULATION
  // ==========================================

  private parseValidDate(
    dateValue: string | Date,
    label: 'start' | 'end',
  ): Date {
    if (!dateValue) {
      throw new BadRequestException(
        `Invalid leave date: ${label} date is invalid.`,
      );
    }

    if (dateValue instanceof Date) {
      return dateValue;
    }

    const dateStr =
      typeof dateValue === 'string' ? dateValue.trim() : String(dateValue);

    // TIMEZONE SAFETY: `new Date("YYYY-MM-DD")` parses as UTC midnight, which
    // on servers east of UTC lands on the PREVIOUS local calendar day — this
    // made same-day leave requests fail with "start date cannot be in the
    // past". Parse the calendar parts and build LOCAL midnight instead so
    // every date in the leave engine is a consistent local midnight.
    const isoMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      const localDate = new Date(
        Number(isoMatch[1]),
        Number(isoMatch[2]) - 1,
        Number(isoMatch[3]),
      );
      if (!Number.isNaN(localDate.getTime())) return localDate;
    }

    let parsed = new Date(dateStr);

    // If standard parsing fails (returns NaN) or is incorrect, check for DD-MM-YYYY, DD/MM/YYYY, or DD.MM.YYYY
    if (Number.isNaN(parsed.getTime())) {
      const parts = dateStr.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
      if (parts) {
        const day = parseInt(parts[1], 10);
        const month = parseInt(parts[2], 10) - 1; // 0-indexed month
        const year = parseInt(parts[3], 10);
        parsed = new Date(year, month, day);
      }
    }

    if (Number.isNaN(parsed.getTime())) {
      console.error(
        `Invalid leave date parsing error. Label: ${label}, Received Value: ${JSON.stringify(dateValue)}`,
      );
      throw new BadRequestException(
        `Invalid leave date: ${label} date is invalid.`,
      );
    }

    return parsed;
  }

  private async calculateWorkingDays(
    startDate: Date,
    endDate: Date,
    companyId: string,
  ): Promise<number> {
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid leave date range.');
    }

    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    const holidays = await this.prisma.holiday.findMany({
      where: {
        companyId,
        date: { gte: start, lte: end },
      },
      select: { date: true },
    });

    const holidayDates = holidays.map((h) => {
      // Normalize holiday rows to LOCAL midnight — holiday.date is commonly
      // stored as UTC midnight (ISO string), which never equals a local
      // midnight timestamp on non-UTC servers.
      const hd = new Date(h.date);
      hd.setHours(0, 0, 0, 0);
      return hd.getTime();
    });

    // Fetch company working days setting (default: Mon-Fri if not configured)
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
      select: { workingDays: true },
    });
    const dayNames = [
      'SUNDAY',
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY',
      'SATURDAY',
    ];
    // Accept any stored variant ("Monday", "MON", "mon", "Monday,") and map
    // it to the canonical UPPERCASE day name.
    const canonicalDay = (raw: string): string | null => {
      const v = String(raw).trim().toUpperCase().replace(/[^A-Z]/g, '');
      if (!v) return null;
      const full = dayNames.find((d) => d === v);
      if (full) return full;
      const short = dayNames.find((d) => d.startsWith(v) && v.length >= 3);
      return short || null;
    };
    const workingDaysList = settings?.workingDays;
    const normalizedWorkingDays = Array.isArray(workingDaysList)
      ? workingDaysList
          .map((d) => canonicalDay(String(d)))
          .filter((d): d is string => Boolean(d))
      : [];
    const hasConfiguredWorkingDays = normalizedWorkingDays.length > 0;

    let workingDays = 0;
    const currentDate = new Date(start);

    while (currentDate <= end) {
      const dayOfWeek = currentDate.getDay();
      const dayName = dayNames[dayOfWeek];
      const isWorkingDay = hasConfiguredWorkingDays
        ? normalizedWorkingDays.includes(dayName)
        : dayOfWeek !== 0 && dayOfWeek !== 6; // Fallback: 0 = Sun, 6 = Sat
      const isHoliday = holidayDates.includes(currentDate.getTime());

      if (isWorkingDay && !isHoliday) {
        workingDays++;
      }
      currentDate.setDate(currentDate.getDate() + 1);
    }

    return workingDays;
  }

  // ==========================================
  // HR/ADMIN: Create Company Leave Policies
  // ==========================================

  async createLeavePolicy(companyId: string, dto: CreateLeavePolicyDto) {
    return this.prisma.leavePolicy.create({
      data: {
        ...dto,
        companyId,
      },
    });
  }

  async getCompanyPolicies(companyId: string) {
    return this.prisma.leavePolicy.findMany({
      where: { companyId },
    });
  }

  async updateLeavePolicy(
    companyId: string,
    policyId: string,
    dto: UpdateLeavePolicyDto,
  ) {
    const policy = await this.prisma.leavePolicy.findFirst({
      where: { id: policyId, companyId },
    });
    if (!policy) {
      throw new NotFoundException('Leave policy not found');
    }

    return this.prisma.leavePolicy.update({
      where: { id: policyId },
      data: dto,
    });
  }

  async deleteLeavePolicy(companyId: string, policyId: string) {
    const policy = await this.prisma.leavePolicy.findFirst({
      where: { id: policyId, companyId },
      include: { allocations: { where: { usedDays: { gt: 0 } } } },
    });

    if (!policy) {
      throw new NotFoundException('Leave policy not found');
    }

    if (policy.allocations.length > 0) {
      throw new BadRequestException(
        'Cannot delete a policy that has already been utilized by employees.',
      );
    }

    await this.prisma.leaveAllocation.deleteMany({
      where: { leavePolicyId: policyId },
    });

    await this.prisma.leavePolicy.delete({
      where: { id: policyId },
    });

    return { success: true };
  }

  // ==========================================
  // EMPLOYEE: Get Available Allocations
  // ==========================================

  async ensureAllocations(employeeId: string, companyId: string) {
    const currentYear = new Date().getFullYear();
    // FULL-DAY bounds in LOCAL time: endDate used to be Dec 31 00:00, so a
    // leave ending Dec 31 (local midnight) failed the `endDate >= end` match
    // on any timezone. End-of-day 23:59:59.999 fixes the boundary.
    const startDate = new Date(currentYear, 0, 1, 0, 0, 0, 0);
    const endDate = new Date(currentYear, 11, 31, 23, 59, 59, 999);

    // 1. Get all leave policies of the company. Companies created without
    // configured policies used to make EVERY paid leave application fail with
    // "No active allocation found" — seed sensible defaults once instead.
    let policies = await this.prisma.leavePolicy.findMany({
      where: { companyId },
    });

    if (policies.length === 0) {
      await this.prisma.leavePolicy.createMany({
        data: [
          { companyId, name: 'Casual Leave', type: 'CASUAL', daysPerYear: 12 },
          { companyId, name: 'Medical Leave', type: 'MEDICAL', daysPerYear: 10 },
          { companyId, name: 'Earned Leave', type: 'EARNED', daysPerYear: 15 },
        ],
      }).catch(() => {});
      policies = await this.prisma.leavePolicy.findMany({
        where: { companyId },
      });
    }

    // 2. For each policy, ensure there is an allocation for the current year
    for (const policy of policies) {
      const existing = await this.prisma.leaveAllocation.findFirst({
        where: {
          employeeId,
          leavePolicyId: policy.id,
          year: currentYear,
          periodNumber: 1,
        },
      });

      if (!existing) {
        // Create allocation
        await this.prisma.leaveAllocation.create({
          data: {
            employeeId,
            companyId,
            leavePolicyId: policy.id,
            year: currentYear,
            periodNumber: 1,
            allocatedDays: policy.daysPerYear,
            usedDays: 0,
            expiredDays: 0,
            startDate,
            endDate,
            isExpired: false,
          },
        });
      }
    }
  }

  async getLeaveBalance(employeeId: string, companyId: string) {
    // 1. Ensure allocations exist
    await this.ensureAllocations(employeeId, companyId);

    // 2. Fetch all allocations for the current year
    const today = new Date();
    const allocations = await this.prisma.leaveAllocation.findMany({
      where: {
        employeeId,
        isExpired: false,
        startDate: { lte: today },
        endDate: { gte: today },
      },
      include: { leavePolicy: true },
    });

    const balance: Record<string, number> = {
      casual: 0,
      medical: 0,
      earned: 0,
    };

    for (const alloc of allocations) {
      // Find pending requests for this allocation
      const pendingRequests = await this.prisma.leaveRequest.aggregate({
        where: {
          allocationId: alloc.id,
          status: LeaveStatus.PENDING,
        },
        _sum: { totalDays: true },
      });

      const pendingDays = pendingRequests._sum.totalDays || 0;
      const available =
        alloc.allocatedDays - alloc.usedDays - alloc.expiredDays - pendingDays;

      const typeKey = alloc.leavePolicy.type.toLowerCase();
      balance[typeKey] = Math.max(0, available);
    }

    return balance;
  }

  async getMyAllocations(employeeId: string) {
    const today = new Date();
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { companyId: true },
    });
    if (employee) {
      await this.ensureAllocations(employeeId, employee.companyId);
    }

    return this.prisma.leaveAllocation.findMany({
      where: {
        employeeId,
        isExpired: false,
        startDate: { lte: today },
        endDate: { gte: today },
      },
      include: { leavePolicy: true },
    });
  }

  // ==========================================
  // EMPLOYEE: Apply for Leave
  // ==========================================

  async createLeaveRequest(
    employeeId: string,
    companyId: string,
    dto: CreateLeaveDto,
  ) {
    const start = this.parseValidDate(dto.startDate, 'start');
    const end = this.parseValidDate(dto.endDate, 'end');

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Date Validation
    if (start < today) {
      throw new BadRequestException('Leave start date cannot be in the past.');
    }
    if (end < start) {
      throw new BadRequestException('End date cannot be before start date.');
    }

    let totalDays = 0;
    let formattedReason = dto.reason;

    // v3.38.0 FIX — a half-day request spanning multiple dates deducted only
    // 0.5 days for a whole week. A half-day is one day: enforce it.
    if (dto.isHalfDay) {
      start.setHours(0, 0, 0, 0);
      end.setHours(0, 0, 0, 0);
      if (start.getTime() !== end.getTime()) {
        throw new BadRequestException(
          'A half-day leave must start and end on the same day.',
        );
      }
      const isWorkDay = await this.calculateWorkingDays(
        start,
        start,
        companyId,
      );
      if (isWorkDay === 0) {
        throw new BadRequestException(
          'Selected date is a non-working day or holiday.',
        );
      }
      totalDays = 0.5;
      const sessionLabel =
        dto.halfDaySession === 'SECOND_HALF' ? 'Second Half' : 'First Half';
      formattedReason = `[Half Day: ${sessionLabel}] ${dto.reason}`;
    } else {
      totalDays = await this.calculateWorkingDays(start, end, companyId);

      if (totalDays === 0) {
        throw new BadRequestException(
          'The selected date range contains only weekends or holidays.',
        );
      }
    }

    // Ensure allocations exist
    await this.ensureAllocations(employeeId, companyId);

    // Resolve the designated approver: Reporting Manager → Branch Head →
    // (fallback: broad admin/HR/manager routing in notifyLeaveEvent).
    // Every branch has a Branch Head who approves leaves & administrative
    // requests for its members.
    let approverId: string | null = null;
    const applicant = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        reportingManagerId: true,
        companyId: true,
        branchId: true,
        departmentId: true,
        roleId: true,
        designationId: true,
        department: { select: { branchId: true } },
      },
    });
    if (applicant) {
      // v3.40.1 — full fallback chain (manager → additional managers →
      // department head → branch head) instead of manager-or-branch only.
      approverId = await this.resolveLeaveApprover(applicant);
    }

    // v3.30.0 — resolve the configurable approval chain (scoped branch /
    // department / role / designation-wise). When a workflow matches the
    // applicant, its resolved steps drive multi-level approvals instead of
    // the legacy single approver.
    const wfChain = applicant
      ? await this.workflows.resolveChain(companyId, 'LEAVE', {
          id: applicant.id,
          // v3.38.0 — the applicant's OWN branch assignment wins; employees
          // on a direct branch (with a department-less branch) previously
          // never matched BRANCH-scoped approval chains.
          branchId: applicant.branchId ?? applicant.department?.branchId ?? null,
          departmentId: applicant.departmentId ?? null,
          roleId: applicant.roleId ?? null,
          designationId: applicant.designationId ?? null,
        })
      : null;
    const wfSteps = wfChain && wfChain.steps.length > 0 ? wfChain.steps : [];
    const firstLive = wfSteps.find((st) => st.approverIds.length > 0);
    const chainJson = firstLive ? ({ workflowId: wfChain!.workflowId, workflowName: wfChain!.workflowName, steps: wfSteps } as any) : null;
    const chainStartLevel = firstLive ? firstLive.level : 0;

    // Transaction to prevent creation race-conditions (Double spending via rapid pending requests)
    // v3.38.0 — SERIALIZABLE isolation: two concurrent applications both read
    // the same pending-days sum and both passed the balance check under the
    // default isolation level. P2034 (serialization conflict) surfaces as a
    // friendly retry message. An overlap check also rejects requests that
    // collide with an existing PENDING/APPROVED leave — the old flow allowed
    // both, double-deducting on approval.
    let request;
    try {
      request = await this.prisma.$transaction(
        async (tx) => {
          const overlap = await tx.leaveRequest.findFirst({
            where: {
              employeeId,
              status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] },
              startDate: { lte: end },
              endDate: { gte: start },
            },
            select: { id: true, status: true, startDate: true, endDate: true },
          });
          if (overlap) {
            throw new ConflictException(
              `You already have a ${overlap.status === LeaveStatus.PENDING ? 'pending' : 'approved'} leave request covering ${overlap.startDate.toDateString()} – ${overlap.endDate.toDateString()}.`,
            );
          }
          const activeAllocation = await tx.leaveAllocation.findFirst({
        where: {
          employeeId,
          isExpired: false,
          startDate: { lte: start },
          endDate: { gte: end },
          leavePolicy: { type: dto.type },
        },
      });

      if (activeAllocation) {
        // Find existing PENDING requests to subtract from true availability
        const pendingRequests = await tx.leaveRequest.aggregate({
          where: {
            allocationId: activeAllocation.id,
            status: LeaveStatus.PENDING,
          },
          _sum: { totalDays: true },
        });

        const pendingDays = pendingRequests._sum.totalDays || 0;
        const available =
          activeAllocation.allocatedDays -
          activeAllocation.usedDays -
          activeAllocation.expiredDays -
          pendingDays;

        if (available < totalDays) {
          throw new BadRequestException(
            `Insufficient leave. Available: ${available} days, Requested: ${totalDays} working days.`,
          );
        }
      } else if (dto.type !== 'UNPAID') {
        throw new BadRequestException(
          `No active allocation found for ${dto.type} in this period.`,
        );
      }

      return tx.leaveRequest.create({
        data: {
          employeeId,
          companyId,
          allocationId: activeAllocation?.id || null,
          type: dto.type,
          startDate: start,
          endDate: end,
          totalDays,
          reason: formattedReason,
          status: LeaveStatus.PENDING,
          managerId: approverId || undefined,
          // v3.30.0 — configurable approval chain snapshot (null = legacy
          // single-step flow). The first level WITH approvers wins.
          workflowSteps: chainJson,
          currentApprovalLevel: chainStartLevel,
        },
      });
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (err: any) {
      if (err?.code === 'P2034') {
        throw new ConflictException(
          'Your leave could not be saved due to concurrent activity on this allocation — please try again.',
        );
      }
      throw err;
    }

    // emails + notifications (submitted ack + approvers)
    await this.notifyLeaveEvent({
      companyId,
      employeeId,
      key: 'LEAVE_REQUEST_SUBMITTED',
      request,
    });
    await this.notifyLeaveEvent({
      companyId,
      employeeId,
      key: 'LEAVE_REQUEST_APPROVER',
      request,
    });

    await this.auditService.logAction(
      companyId,
      employeeId,
      'CREATE',
      'LeaveRequest',
      request.id,
      null,
      {
        type: request.type,
        startDate: request.startDate,
        endDate: request.endDate,
        totalDays: request.totalDays,
      },
    );

    return request;
  }

  // ==========================================
  // HR/MANAGER: Process Request (The Ledger Transaction)
  // ==========================================

  /**
   * Branch Head / Reporting Manager decisions are automatically brought to
   * the notice of Management (OWNER / SUPER_ADMIN / HR_HEAD — the Management
   * cadre listed among the employees). Best-effort: never blocks the action.
   */
  private async notifyManagementOfLeaveDecision(
    companyId: string,
    approverId: string,
    request: any,
    status: LeaveStatus,
    rejectionReason?: string,
  ) {
    try {
      const approver = await this.prisma.employee.findUnique({
        where: { id: approverId },
        select: { firstName: true, lastName: true, role: true },
      });
      if (!approver) return;

      // If the approver is themselves Management, the decision is already at
      // the management level — nothing to escalate.
      if (['OWNER', 'SUPER_ADMIN', 'HR_HEAD'].includes(approver.role)) return;

      const applicant = await this.prisma.employee.findUnique({
        where: { id: request.employeeId },
        select: {
          firstName: true,
          lastName: true,
          branchId: true,
          department: { select: { branchId: true } },
        },
      });
      const applicantBranchId =
        applicant?.branchId || applicant?.department?.branchId || null;
      const management = await this.prisma.employee.findMany({
        where: {
          companyId,
          role: { in: ['OWNER', 'SUPER_ADMIN', 'HR_HEAD'] },
          employmentStatus: 'ACTIVE',
          id: { not: request.employeeId },
          ...(applicantBranchId
            ? {
                OR: [
                  { role: { in: ['OWNER', 'SUPER_ADMIN'] } },
                  { branchId: applicantBranchId },
                  { branchAccess: { has: applicantBranchId } },
                  { branchId: null },
                ],
              }
            : {}),
        },
        select: { id: true, email: true, firstName: true, lastName: true },
      });
      if (management.length === 0) return;

      const approverName = `${approver.firstName} ${approver.lastName}`.trim();
      const applicantName = applicant
        ? `${applicant.firstName} ${applicant.lastName}`.trim()
        : 'An employee';
      const action =
        status === LeaveStatus.APPROVED ? 'approved' : 'rejected';
      const title = `Leave ${action} by ${approverName}`;
      const msg = `${applicantName}'s ${String(request.type).replace(/_/g, ' ')} leave (${new Date(
        request.startDate,
      ).toLocaleDateString('en-IN')} → ${new Date(request.endDate).toLocaleDateString(
        'en-IN',
      )}, ${request.totalDays} day(s)) was ${action}${
        rejectionReason ? ` — reason: ${rejectionReason}` : ''
      }. Brought to Management notice automatically.`;

      for (const m of management) {
        await this.notifications
          .sendInternalNotification(companyId, m.id, title, msg, 'LEAVE', '/workspace/leave/admin')
          .catch(() => undefined);
      }
    } catch {
      // best-effort — never break the approval action
    }
  }

  async updateLeaveStatus(
    companyId: string,
    requestId: string,
    status: LeaveStatus,
    role: string,
    managerId: string,
    rejectionReason?: string,
  ) {
    const request = await this.prisma.leaveRequest.findUnique({
      where: { id: requestId },
    });

    if (!request || request.companyId !== companyId)
      throw new NotFoundException('Request not found');
    if (request.status !== LeaveStatus.PENDING)
      throw new BadRequestException('Already processed');

    // ── v3.30.0 — configurable chain mode ─────────────────────────────────
    const wfStepsRaw = (request as any).workflowSteps?.steps;
    const wfSteps: Array<{ level: number; label: string; approverIds: string[]; isFinal: boolean }> =
      Array.isArray(wfStepsRaw) ? wfStepsRaw : [];
    const wfStep = wfSteps.length
      ? wfSteps.find((st) => st.level === (request as any).currentApprovalLevel) || null
      : null;

    if (wfStep) {
      // Eligibility: management always; otherwise the CURRENT step's approvers
      if (!['SUPER_ADMIN', 'OWNER'].includes(role) && !wfStep.approverIds.includes(managerId)) {
        throw new ForbiddenException(
          `Only the current approver level (${wfStep.label}) can action this request`,
        );
      }
    } else if (role === 'MANAGER') {
      // Managers may only approve/reject leave requests within their own
      // reporting scope (direct/additional reports, dept head, branch head)
      // or requests explicitly routed to them — never unrelated branches.
      const scopeIds = await this.managerScopeIds(companyId, managerId);
      if (
        request.managerId !== managerId &&
        !scopeIds.includes(request.employeeId)
      ) {
        throw new ForbiddenException(
          'You can only approve or reject leave requests for your own team or department.',
        );
      }
    } else if (!['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(role)) {
      // Legacy: Branch Heads and explicitly designated approvers may also act.
      const [isBranchHead, isDesignated] = await Promise.all([
        this.prisma.branch.count({
          where: { companyId, headEmployeeId: managerId },
        }),
        this.prisma.leaveRequest.count({
          where: { id: requestId, managerId },
        }),
      ]);
      if (isBranchHead === 0 && isDesignated === 0) {
        throw new ForbiddenException('Access denied');
      }
    }

    // CLAUSE: no self-approval — even a manager/branch head cannot action
    // their own leave; it escalates to their higher authority.
    assertNotSelfApproval(managerId, request.employeeId, 'leave request');

    // v3.30.0 — multi-level advance: approving a non-final step keeps the
    // request PENDING and moves it to the next level with approvers; the
    // final step runs the legacy approval path (allocation deduction etc.).
    if (wfStep && status === LeaveStatus.APPROVED) {
      const nextLevel = wfSteps
        .filter((st) => st.level > wfStep.level && st.approverIds.length > 0)
        .sort((a, b) => a.level - b.level)[0];
      if (nextLevel) {
        const bumped = await this.prisma.leaveRequest.update({
          where: { id: requestId },
          data: { currentApprovalLevel: nextLevel.level },
        });
        // notify the next level's approvers (in-app, best-effort)
        for (const approverId of nextLevel.approverIds) {
          if (approverId === request.employeeId) continue;
          await this.notifications
            .sendInternalNotification(
              request.companyId,
              approverId,
              'Leave approval needed',
              `A leave request advanced to your approval level (${nextLevel.label}).`,
              'LEAVE_REQUEST_APPROVER',
              '/workspace/leave/admin',
            )
            .catch(() => {});
        }
        return bumped;
      }
      // final step → fall through to the normal APPROVED path
    }

    let result;
    if (status === LeaveStatus.REJECTED) {
      const reason = requireRejectionReason(rejectionReason);
      result = await this.prisma.leaveRequest.update({
        where: { id: requestId },
        data: {
          status,
          managerId,
          rejectionReason: reason,
        },
      });
    } else if (status === LeaveStatus.APPROVED) {
      result = await this.prisma.$transaction(async (tx) => {
        const approved = await tx.leaveRequest.update({
          where: { id: requestId },
          data: { status, managerId },
        });

        if (request.allocationId) {
          const allocation = await tx.leaveAllocation.findUnique({
            where: { id: request.allocationId },
          });

          if (!allocation) throw new NotFoundException('Allocation missing');

          const available =
            allocation.allocatedDays -
            allocation.usedDays -
            allocation.expiredDays;

          // Failsafe concurrency check at the exact moment of approval
          if (available < request.totalDays) {
            throw new BadRequestException(
              `Concurrency error: Employee only has ${available} days left.`,
            );
          }

          await tx.leaveAllocation.update({
            where: { id: request.allocationId },
            data: { usedDays: { increment: request.totalDays } },
          });

          await tx.leaveTransaction.create({
            data: {
              employeeId: request.employeeId,
              companyId: request.companyId,
              allocationId: request.allocationId,
              type: TransactionType.LEAVE_USED,
              amount: -Math.abs(request.totalDays),
              description: `Leave Approved: ${request.reason.substring(0, 30)}...`,
            },
          });
        }
        return approved;
      });
    }

    if (result) {
      await this.auditService.logAction(
        companyId,
        managerId,
        status === LeaveStatus.APPROVED ? 'APPROVE' : 'REJECT',
        'LeaveRequest',
        requestId,
        { status: request.status },
        { status: result.status, rejectionReason },
      );

      const approver = await this.prisma.employee.findUnique({
        where: { id: managerId },
        select: { firstName: true, lastName: true },
      });
      await this.notifyLeaveEvent({
        companyId,
        employeeId: request.employeeId,
        key:
          status === LeaveStatus.APPROVED
            ? 'LEAVE_REQUEST_APPROVED'
            : 'LEAVE_REQUEST_REJECTED',
        request: result,
        approverName: approver ? `${approver.firstName} ${approver.lastName}`.trim() : undefined,
        rejectionReason,
      });

      // Branch Head / Reporting Manager approvals & rejections are
      // automatically brought to the notice of Management (employee cadre).
      await this.notifyManagementOfLeaveDecision(
        companyId,
        managerId,
        result,
        status,
        rejectionReason,
      );
    }

    return result;
  }

  // ==========================================
  // EMPLOYEE: Withdraw / Cancel Leave Request
  // ==========================================
  async withdrawLeaveRequest(
    companyId: string,
    requestId: string,
    employeeId: string,
    userRole: string,
  ) {
    const request = await this.prisma.leaveRequest.findUnique({
      where: { id: requestId },
    });

    if (!request || request.companyId !== companyId) {
      throw new NotFoundException('Leave request not found');
    }

    const isPrivileged = ['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(userRole);
    if (request.employeeId !== employeeId && !isPrivileged) {
      throw new ForbiddenException(
        'You are not authorized to withdraw this leave request.',
      );
    }

    if (
      request.status === LeaveStatus.WITHDRAWN ||
      request.status === LeaveStatus.REJECTED
    ) {
      throw new BadRequestException(
        `Leave request is already ${request.status.toLowerCase()}.`,
      );
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // If approved, ensure leave is not entirely in the past
    if (request.status === LeaveStatus.APPROVED) {
      if (new Date(request.endDate) < today) {
        throw new BadRequestException(
          'Cannot withdraw a past completed leave.',
        );
      }

      return this.prisma.$transaction(async (tx) => {
        const updated = await tx.leaveRequest.update({
          where: { id: requestId },
          data: { status: LeaveStatus.WITHDRAWN },
        });

        if (request.allocationId) {
          // v3.38.0 FIX — withdrawing an APPROVED leave that has PARTIALLY
          // elapsed (started Mon, withdrawn Wed) refunded the FULL totalDays,
          // handing back days the employee had already consumed. Refund only
          // the remaining future working days.
          const refundStart =
            new Date(request.startDate) < today
              ? new Date(today)
              : new Date(request.startDate);
          refundStart.setHours(0, 0, 0, 0);
          const refundEnd = new Date(request.endDate);
          refundEnd.setHours(0, 0, 0, 0);
          // Half-day requests are the only ones with a fractional 0.5
          // totalDays (full-day ranges always compute to whole days), so
          // that identifies them without needing an isHalfDay column.
          const refundDays =
            request.totalDays === 0.5 &&
            refundStart.getTime() === refundEnd.getTime()
              ? 0.5
              : await this.calculateWorkingDays(refundStart, refundEnd, companyId);

          await tx.leaveAllocation.update({
            where: { id: request.allocationId },
            data: { usedDays: { decrement: refundDays } },
          });

          await tx.leaveTransaction.create({
            data: {
              employeeId: request.employeeId,
              companyId,
              allocationId: request.allocationId,
              type: TransactionType.LEAVE_REVERSED,
              amount: refundDays,
              description: `Leave Withdrawn: Reversal of ${refundDays} remaining day(s) of ${request.totalDays} total`,
            },
          });
        }

        await this.auditService.logAction(
          companyId,
          employeeId,
          'UPDATE',
          'LeaveRequest',
          requestId,
          { status: request.status },
          { status: LeaveStatus.WITHDRAWN },
        );

        return updated;
      });
    }

    // PENDING status: straightforward withdrawal
    const updated = await this.prisma.leaveRequest.update({
      where: { id: requestId },
      data: { status: LeaveStatus.WITHDRAWN },
    });

    await this.auditService.logAction(
      companyId,
      employeeId,
      'UPDATE',
      'LeaveRequest',
      requestId,
      { status: request.status },
      { status: LeaveStatus.WITHDRAWN },
    );

    return updated;
  }

  // ==========================================
  // MANAGEMENT: Revert an APPROVED leave back to PENDING / REJECTED (v3.51.0)
  // ==========================================
  // HR/Owner discovered an approved leave that should not have been approved
  // (wrong dates, duplicate, employee actually worked, payroll error…).
  // This endpoint:
  //   · only accepts APPROVED requests (pending ones use normal actions),
  //   · blocks the revert when the leave's month already has an APPROVED/PAID
  //     payroll snapshot (money already settled — HR must fix it via payroll),
  //   · reverses the FULL totalDays inside a DB transaction:
  //       usedDays decrement + LEAVE_REVERSED ledger entry, so re-approving
  //       later never double-deducts the allocation,
  //   · records the mandatory reason (rejectionReason for REJECTED target),
  //   · writes an audit entry and notifies the employee in-app.
  async revertApprovedLeave(
    companyId: string,
    requestId: string,
    actorId: string,
    userRole: string,
    targetStatus: 'PENDING' | 'REJECTED',
    reason: string,
  ) {
    if (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(userRole)) {
      throw new ForbiddenException(
        'Only management (Owner / HR Head / Super Admin) can revert an approved leave.',
      );
    }

    const request = await this.prisma.leaveRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || request.companyId !== companyId) {
      throw new NotFoundException('Leave request not found');
    }
    if (request.status !== LeaveStatus.APPROVED) {
      throw new BadRequestException(
        'Only APPROVED leave requests can be reverted. Use the normal approve/reject flow for pending requests.',
      );
    }

    // ── Payroll guard ────────────────────────────────────────────────────
    // If the payroll covering the leave's month is already APPROVED/PAID the
    // salary snapshot is settled; reverting the leave would silently change
    // attendance history that money was already paid against.
    const leaveEnd = new Date(request.endDate);
    const month = leaveEnd.getMonth() + 1;
    const year = leaveEnd.getFullYear();
    const settledPayroll = await this.prisma.payrollRecord.findFirst({
      where: {
        companyId,
        employeeId: request.employeeId,
        month,
        year,
        status: { in: ['APPROVED', 'PAID'] },
      },
      select: { id: true, status: true },
    });
    if (settledPayroll) {
      throw new ConflictException(
        `Cannot revert: the ${year}-${String(month).padStart(2, '0')} payroll for this employee is already ${settledPayroll.status}. Process the correction through payroll adjustments instead.`,
      );
    }

    const wasApprovedBy = request.managerId;

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: requestId },
        data: {
          status: targetStatus === 'REJECTED' ? LeaveStatus.REJECTED : LeaveStatus.PENDING,
          rejectionReason:
            targetStatus === 'REJECTED'
              ? `Reverted by management: ${reason}`
              : null,
        },
      });

      if (request.allocationId) {
        await tx.leaveAllocation.update({
          where: { id: request.allocationId },
          data: { usedDays: { decrement: request.totalDays } },
        });

        await tx.leaveTransaction.create({
          data: {
            employeeId: request.employeeId,
            companyId,
            allocationId: request.allocationId,
            type: TransactionType.LEAVE_REVERSED,
            amount: Math.abs(request.totalDays),
            description: `Leave reverted to ${targetStatus}: ${reason.substring(0, 120)}`,
          },
        });
      }

      return updated;
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'REVERT',
      'LeaveRequest',
      requestId,
      { status: LeaveStatus.APPROVED, approverId: wasApprovedBy },
      { status: targetStatus, reason },
    );

    // Notify the employee (in-app) so they know the approval was undone.
    const actor = await this.prisma.employee.findUnique({
      where: { id: actorId },
      select: { firstName: true, lastName: true },
    });
    const actorName = actor
      ? `${actor.firstName} ${actor.lastName}`.trim()
      : 'Management';
    const fmt = (d: any) =>
      new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    await this.notifications
      .sendInternalNotification(
        companyId,
        request.employeeId,
        targetStatus === 'REJECTED'
          ? 'Approved leave reverted & rejected'
          : 'Approved leave reverted to pending',
        `${actorName} reverted your approved leave (${fmt(request.startDate)} – ${fmt(request.endDate)}). Reason: ${reason}`,
        'LEAVE_REQUEST_REJECTED',
        '/workspace/leave',
      )
      .catch(() => {});

    // Keep the original approver in the loop too.
    if (wasApprovedBy && wasApprovedBy !== actorId) {
      await this.notifications
        .sendInternalNotification(
          companyId,
          wasApprovedBy,
          'Your leave approval was reverted',
          `${actorName} reverted the approved leave request you approved. Reason: ${reason}`,
          'LEAVE_REQUEST_REJECTED',
          '/workspace/leave/admin',
        )
        .catch(() => {});
    }

    return result;
  }

  // ==========================================
  // EMPLOYEE/HR: GET HISTORY & APPROVALS
  // ==========================================

  async getMyLeaves(employeeId: string) {
    return this.prisma.leaveRequest.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * v3.30.0 — PENDING requests on configurable chains where the user is an
   * approver of the CURRENT level (or management).
   */
  private async wfPendingForUser(companyId: string, userId: string) {
    const wfClaims = await this.prisma.leaveRequest.findMany({
      where: {
        companyId,
        status: LeaveStatus.PENDING,
        workflowSteps: { not: Prisma.DbNull },
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            employeeCode: true,
            profilePhoto: true,
            department: { select: { name: true, branch: { select: { name: true } } } },
            branch: { select: { name: true } },
            designation: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return wfClaims.filter((r: any) => {
      const steps = r.workflowSteps?.steps;
      if (!Array.isArray(steps)) return false;
      const step = steps.find((st: any) => st.level === r.currentApprovalLevel);
      return !!step && Array.isArray(step.approverIds) && step.approverIds.includes(userId);
    });
  }

  async getApprovals(companyId: string, user: { sub: string; role: string }) {
    const isAdminOrHR = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(user.role);
    const isManager = user.role === 'MANAGER';

    // Branch Head: any branch whose headEmployeeId is this user. A branch
    // head may hold the plain EMPLOYEE role but still approves leaves for
    // the branch.
    const headBranches = await this.prisma.branch.findMany({
      where: { companyId, headEmployeeId: user.sub },
      select: { id: true },
    });
    const headBranchIds = headBranches.map((b) => b.id);
    let branchEmployeeIds: string[] = [];
    if (headBranchIds.length > 0) {
      const branchMembers = await this.prisma.employee.findMany({
        // v3.35.2 — include members assigned to the branch directly, not
        // only via their department (same OR-pattern as branchScopeChunk).
        where: {
          companyId,
          OR: [
            { branchId: { in: headBranchIds } },
            { department: { branchId: { in: headBranchIds } } },
          ],
        },
        select: { id: true },
      });
      branchEmployeeIds = branchMembers.map((e) => e.id);
    }

    // SECURITY: plain employees have no approvals desk — never expose
    // colleagues' pending requests (they contain private reasons)
    if (!isAdminOrHR && !isManager && branchEmployeeIds.length === 0) {
      // Still allow requests explicitly routed to this user as approver
      // (legacy managerId routing OR current workflow step, v3.30.0).
      const [routed, wfMine] = await Promise.all([
        this.prisma.leaveRequest.count({
          where: { companyId, status: LeaveStatus.PENDING, managerId: user.sub },
        }),
        this.wfPendingForUser(companyId, user.sub),
      ]);
      if (routed === 0 && wfMine.length === 0) return [];
    }

    let filter: any = { companyId, status: LeaveStatus.PENDING };

    if (!isAdminOrHR) {
      // v3.40.1 — hierarchy-aware: explicit + additional managers, dept
      // head and branch head all see their line's requests.
      const reportIds = await this.managerScopeIds(companyId, user.sub);

      const scopedIds = Array.from(
        new Set([...reportIds, ...branchEmployeeIds]),
      );
      if (scopedIds.length > 0) {
        filter = {
          companyId,
          status: LeaveStatus.PENDING,
          OR: [
            { employeeId: { in: scopedIds } },
            { managerId: user.sub }, // requests routed to this approver
          ],
        };
      } else {
        filter = {
          companyId,
          status: LeaveStatus.PENDING,
          managerId: user.sub,
        };
      }
    }

    const legacy = await this.prisma.leaveRequest.findMany({
      where: filter,
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            email: true,
            // v3.9.9: branch context for the branch column in leave lists
            department: {
              select: { id: true, name: true, branch: { select: { id: true, name: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // v3.30.0 — merge workflow-mode claims for non-admin approvers (admins
    // already see every PENDING request via the unrestricted filter).
    const wfMine = isAdminOrHR ? [] : await this.wfPendingForUser(companyId, user.sub);
    const seen = new Set(legacy.map((r) => r.id));
    const merged = [...legacy, ...wfMine.filter((r) => !seen.has(r.id))];
    merged.sort((a: any, b: any) => (b.createdAt?.getTime?.() || 0) - (a.createdAt?.getTime?.() || 0));
    return merged;
  }

  async getAllCompanyLeaves(
    companyId: string,
    query: { status?: LeaveStatus } | undefined,
    user: { sub: string; role: string },
  ) {
    const isAdminOrHR = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(user.role);
    const isManager = user.role === 'MANAGER';

    // SECURITY: employees use /leaves/my — company-wide records stay
    // restricted to admins and managers (managers see only their reports)
    if (!isAdminOrHR && !isManager) {
      throw new ForbiddenException(
        'You are not allowed to view company-wide leave records',
      );
    }

    let employeeScope: any = {};
    if (isManager && !isAdminOrHR) {
      // v3.40.1 — hierarchy-aware manager scope (see managerScopeIds).
      employeeScope = {
        employeeId: {
          in: await this.managerScopeIds(companyId, user.sub),
        },
      };
    }

    return this.prisma.leaveRequest.findMany({
      where: {
        companyId,
        ...(query?.status ? { status: query.status } : {}),
        ...employeeScope,
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            email: true,
            // v3.9.9: branch context for the branch column in leave lists
            department: {
              select: { id: true, name: true, branch: { select: { id: true, name: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ==========================================
  // HR: MANUAL BALANCE ADJUSTMENT / COMP-OFF
  // ==========================================
  async adjustLeaveBalance(
    companyId: string,
    dto: AdjustLeaveBalanceDto,
    actorId?: string,
  ) {
    await this.ensureAllocations(dto.employeeId, companyId);

    const targetYear = dto.year || new Date().getFullYear();
    const allocation = await this.prisma.leaveAllocation.findFirst({
      where: {
        employeeId: dto.employeeId,
        companyId,
        year: targetYear,
        leavePolicy: { type: dto.type },
      },
    });

    if (!allocation) {
      throw new NotFoundException(
        `No allocation found for employee for ${dto.type} in year ${targetYear}.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedAlloc = await tx.leaveAllocation.update({
        where: { id: allocation.id },
        data: {
          allocatedDays: { increment: dto.amount },
        },
      });

      await tx.leaveTransaction.create({
        data: {
          employeeId: dto.employeeId,
          companyId,
          allocationId: allocation.id,
          type: TransactionType.ADJUSTMENT,
          amount: dto.amount,
          description: dto.reason,
        },
      });

      return updatedAlloc;
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'LeaveAllocation',
      allocation.id,
      { allocatedDays: allocation.allocatedDays },
      {
        allocatedDays: updated.allocatedDays,
        adjustment: dto.amount,
        reason: dto.reason,
      },
    );

    return updated;
  }

  // ==========================================
  // HR: HOLIDAY MANAGEMENT
  // ==========================================

  async getHolidays(companyId: string, branchId?: string, viewerId?: string) {
    const viewer = await loadViewer(this.prisma, viewerId);
    assertBranchAllowed(viewer, branchId ?? undefined);
    // Org-wide holidays (branchId null) always apply; branch-specific ones are
    // added for the requested branch, or for all allowed branches when the
    // viewer is branch-restricted and no branch is selected.
    const or: any[] = [{ branchId: null }];
    if (branchId && branchId !== 'all') or.push({ branchId });
    else if (viewer && !isBranchUnrestricted(viewer)) or.push({ branchId: { in: viewer.branchAccess } });
    return this.prisma.holiday.findMany({
      where: { companyId, OR: or },
      include: { branch: { select: { id: true, name: true, isHeadquarters: true } } },
      orderBy: [{ date: 'asc' }, { branchId: 'asc' }],
    });
  }

  // v3.26.0 — sync the common Indian holiday list for a full year into the
  // organisation-wide calendar. Pulls the full list (national + regional
  // festivals) from the public Nager.Date API; when the API is unreachable
  // it falls back to the built-in core fixed-date national holidays. Existing
  // entries are never overwritten — admins can edit everything afterwards.
  async syncPublicHolidays(
    companyId: string,
    year?: number,
    branchId?: string | null,
  ) {
    const targetYear = year || new Date().getFullYear();
    if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
      throw new BadRequestException('Invalid year');
    }
    // Branch scope is optional; null = organisation-wide (HQ default)
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, companyId },
      });
      if (!branch) throw new BadRequestException('branchId does not belong to this company');
    }
    const api = await fetchNagerHolidays(targetYear);
    const list = api?.length ? api : coreIndianHolidays(targetYear);
    const result = await mergeHolidays(this.prisma, companyId, list);
    return {
      year: targetYear,
      source: api?.length ? 'NAGER_API' : 'CORE_FALLBACK',
      ...result,
    };
  }

  async addHoliday(
    companyId: string,
    data: { name: string; date: string; type?: string; branchId?: string | null },
    actorId?: string,
  ) {
    let branchId: string | null = data.branchId || null;
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({ where: { id: branchId, companyId } });
      if (!branch) throw new BadRequestException('branchId does not belong to this company');
    }
    const holiday = await this.prisma.holiday.create({
      data: {
        name: data.name,
        date: new Date(data.date),
        type: data.type || 'NATIONAL',
        companyId,
        branchId,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Holiday',
      holiday.id,
      null,
      { name: holiday.name, date: holiday.date, type: holiday.type, branchId: holiday.branchId },
    );

    return holiday;
  }

  /** Branch-wise edit of an existing holiday. */
  async updateHoliday(
    companyId: string,
    id: string,
    data: { name?: string; date?: string; type?: string; branchId?: string | null },
    actorId?: string,
  ) {
    const existing = await this.prisma.holiday.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException('Holiday not found');
    const patch: any = {};
    if (data.name !== undefined) patch.name = String(data.name).trim();
    if (data.date !== undefined) patch.date = new Date(data.date);
    if (data.type !== undefined) patch.type = String(data.type);
    if (data.branchId !== undefined) {
      if (data.branchId) {
        const branch = await this.prisma.branch.findFirst({ where: { id: data.branchId, companyId } });
        if (!branch) throw new BadRequestException('branchId does not belong to this company');
      }
      patch.branchId = data.branchId || null;
    }
    const updated = await this.prisma.holiday.update({ where: { id }, data: patch });
    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'Holiday',
      id,
      { name: existing.name, date: existing.date, type: existing.type },
      { name: updated.name, date: updated.date, type: updated.type, branchId: updated.branchId },
    );
    return updated;
  }

  /**
   * Bulk upload (CSV parsed on the client): rows of {name, date, type?,
   * branchId?}. Existing rows for the same (date, scope) are skipped.
   */
  async importHolidays(
    companyId: string,
    rows: Array<{ name: string; date: string; type?: string; branchId?: string | null }>,
    actorId?: string,
  ) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('rows[] with at least one holiday is required');
    }
    let created = 0;
    let skipped = 0;
    for (const r of rows) {
      if (!r?.name || !r?.date) { skipped += 1; continue; }
      const date = new Date(r.date);
      if (isNaN(date.getTime())) { skipped += 1; continue; }
      const branchId: string | null = r.branchId || null;
      if (branchId) {
        const branch = await this.prisma.branch.findFirst({ where: { id: branchId, companyId } });
        if (!branch) { skipped += 1; continue; }
      }
      const exists = await this.prisma.holiday.findFirst({ where: { companyId, date, branchId } });
      if (exists) { skipped += 1; continue; }
      await this.prisma.holiday.create({
        data: { companyId, name: String(r.name).trim(), date, branchId, type: r.type || 'NATIONAL' },
      });
      created += 1;
    }
    await this.auditService.logAction(companyId, actorId || null, 'CREATE', 'Holiday', undefined, null, { importCreated: created, importSkipped: skipped });
    return { created, skipped };
  }

  /**
   * Fetch-from-HQ: copy holidays from one scope (org-wide by default) into the
   * target branches so each locality can then customise its own calendar.
   */
  async copyHolidays(
    companyId: string,
    data: { fromBranchId?: string | null; toBranchIds: string[]; fromDate?: string },
    actorId?: string,
  ) {
    const toBranchIds: string[] = Array.isArray(data.toBranchIds) ? data.toBranchIds : [];
    if (!toBranchIds.length) throw new BadRequestException('toBranchIds[] is required');
    for (const b of toBranchIds) {
      const branch = await this.prisma.branch.findFirst({ where: { id: b, companyId } });
      if (!branch) throw new BadRequestException('toBranchIds contains an unknown branch');
    }
    const where: any = { companyId };
    if (data.fromBranchId) where.branchId = data.fromBranchId;
    else where.branchId = null;
    if (data.fromDate) where.date = { gte: new Date(data.fromDate) };
    const source = await this.prisma.holiday.findMany({ where, orderBy: { date: 'asc' } });
    let created = 0;
    for (const target of toBranchIds) {
      for (const h of source) {
        const exists = await this.prisma.holiday.findFirst({
          where: { companyId, date: h.date, branchId: target },
        });
        if (exists) continue;
        await this.prisma.holiday.create({
          data: { companyId, name: h.name, date: h.date, type: h.type, branchId: target },
        });
        created += 1;
      }
    }
    await this.auditService.logAction(companyId, actorId || null, 'CREATE', 'Holiday', undefined, null, {
      copyFrom: data.fromBranchId ?? 'ORG_WIDE',
      copyTo: toBranchIds,
      copied: created,
    });
    return { copied: created, sourceCount: source.length };
  }

  async removeHoliday(companyId: string, id: string, actorId?: string) {
    const holiday = await this.prisma.holiday.findFirst({
      where: { id, companyId },
    });

    // Safest way to delete by composite matching when not explicitly defined as a unique compound index
    const result = await this.prisma.holiday.deleteMany({
      where: {
        id: id,
        companyId: companyId,
      },
    });

    if (result.count === 0) {
      throw new NotFoundException(
        'Holiday not found or you are not authorized to delete it.',
      );
    }

    if (holiday) {
      await this.auditService.logAction(
        companyId,
        actorId || null,
        'DELETE',
        'Holiday',
        id,
        { name: holiday.name, date: holiday.date, type: holiday.type },
        null,
      );
    }

    return { success: true };
  }

  async getAllCompanyLeaveBalances(
    companyId: string,
    user: { sub: string; role: string },
  ) {
    const isAdminOrHR = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(user.role);
    const isManager = user.role === 'MANAGER';

    // SECURITY: company-wide balances are an admin/HR console view;
    // managers see their direct reports only, employees are excluded
    if (!isAdminOrHR && !isManager) {
      throw new ForbiddenException(
        'You are not allowed to view company-wide leave balances',
      );
    }

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        ...(isManager && !isAdminOrHR
          ? { id: { in: await this.managerScopeIds(companyId, user.sub) } }
          : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        email: true,
      },
    });

    const results: any[] = [];
    for (const emp of employees) {
      const balance = await this.getLeaveBalance(emp.id, companyId);
      results.push({
        id: emp.id,
        firstName: emp.firstName,
        lastName: emp.lastName,
        employeeCode: emp.employeeCode,
        email: emp.email,
        balance,
      });
    }
    return results;
  }

  // ==========================================
  // YEAR-END CARRY-FORWARD & LAPSE ENGINE
  // ==========================================
  async processYearEndCarryForward(
    companyId: string,
    fromYear: number,
    toYear: number,
    actorId?: string,
  ) {
    const allocations = await this.prisma.leaveAllocation.findMany({
      where: { companyId, year: fromYear, isExpired: false },
      include: { leavePolicy: true },
    });

    let carriedForwardCount = 0;
    let lapsedCount = 0;

    for (const alloc of allocations) {
      const remaining = Math.max(0, alloc.allocatedDays - alloc.usedDays);
      if (remaining <= 0) {
        await this.prisma.leaveAllocation.update({
          where: { id: alloc.id },
          data: { isExpired: true },
        });
        continue;
      }

      if (alloc.leavePolicy.carryForward) {
        const maxCarry = alloc.leavePolicy.daysPerYear;
        const carryDays = Math.min(remaining, maxCarry);
        const expiredDays = Math.max(0, remaining - carryDays);

        let nextAlloc = await this.prisma.leaveAllocation.findFirst({
          where: {
            employeeId: alloc.employeeId,
            companyId,
            leavePolicyId: alloc.leavePolicyId,
            year: toYear,
          },
        });

        if (!nextAlloc) {
          nextAlloc = await this.prisma.leaveAllocation.create({
            data: {
              employeeId: alloc.employeeId,
              companyId,
              leavePolicyId: alloc.leavePolicyId,
              year: toYear,
              periodNumber: 1,
              allocatedDays: alloc.leavePolicy.daysPerYear + carryDays,
              startDate: new Date(toYear, 0, 1),
              endDate: new Date(toYear, 11, 31),
            },
          });
        } else {
          await this.prisma.leaveAllocation.update({
            where: { id: nextAlloc.id },
            data: { allocatedDays: { increment: carryDays } },
          });
        }

        await this.prisma.leaveTransaction.create({
          data: {
            employeeId: alloc.employeeId,
            companyId,
            allocationId: nextAlloc.id,
            type: TransactionType.ADJUSTMENT,
            amount: carryDays,
            description:
              'Carried forward from ' + fromYear + ' (' + carryDays + ' days)',
          },
        });

        if (expiredDays > 0) {
          await this.prisma.leaveTransaction.create({
            data: {
              employeeId: alloc.employeeId,
              companyId,
              allocationId: alloc.id,
              type: TransactionType.EXPIRY,
              amount: -expiredDays,
              description:
                'Expired beyond carry-forward limit from ' + fromYear,
            },
          });
        }

        await this.prisma.leaveAllocation.update({
          where: { id: alloc.id },
          data: { isExpired: true, expiredDays },
        });

        carriedForwardCount++;
      } else {
        await this.prisma.leaveTransaction.create({
          data: {
            employeeId: alloc.employeeId,
            companyId,
            allocationId: alloc.id,
            type: TransactionType.EXPIRY,
            amount: -remaining,
            description: 'Year-end lapse for ' + fromYear,
          },
        });

        await this.prisma.leaveAllocation.update({
          where: { id: alloc.id },
          data: { isExpired: true, expiredDays: remaining },
        });

        lapsedCount++;
      }
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'LeaveAllocation',
      fromYear + '->' + toYear,
      null,
      { carriedForwardCount, lapsedCount },
    );

    return {
      success: true,
      fromYear,
      toYear,
      processedAllocations: allocations.length,
      carriedForwardCount,
      lapsedCount,
    };
  }

  // ==========================================
  // LEAVE REPORT (monthly / yearly, JSON + CSV)
  // ==========================================

  /** Canonical LeaveType values, used to validate bulk-import rows. */
  private static readonly LEAVE_TYPES: LeaveType[] = [
    'CASUAL',
    'MEDICAL',
    'EARNED',
    'MATERNITY',
    'PATERNITY',
    'COMP_OFF',
    'UNPAID',
  ];

  /**
   * Normalize a free-text leave type from an Excel import ("Casual Leave",
   * "comp off", "CASUAL-LEAVE") to a LeaveType enum value. Throws when it
   * cannot be mapped.
   */
  private normalizeLeaveType(raw: string): LeaveType {
    const normalized = String(raw ?? '')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const candidates = [
      normalized,
      normalized.replace(/_LEAVE$/, ''),
      normalized === 'COMP_OFF' || normalized === 'COMP'
        ? 'COMP_OFF'
        : normalized,
    ];
    for (const candidate of candidates) {
      const match = LeaveService.LEAVE_TYPES.find((t) => t === candidate);
      if (match) return match;
    }
    throw new BadRequestException(
      `Unknown leaveType "${raw}". Valid types: ${LeaveService.LEAVE_TYPES.join(', ')}`,
    );
  }

  /** Resolve an employee for bulk imports: employeeCode first, then employeeId. */
  private async resolveImportEmployee(
    companyId: string,
    row: { employeeCode?: string; employeeId?: string },
  ) {
    const code = row.employeeCode?.trim();
    const id = row.employeeId?.trim();
    if (!code && !id) {
      throw new BadRequestException(
        'Row is missing both employeeCode and employeeId',
      );
    }
    if (code) {
      const byCode = await this.prisma.employee.findFirst({
        where: { employeeCode: code, companyId },
      });
      if (byCode) return byCode;
    }
    if (id) {
      const byId = await this.prisma.employee.findFirst({
        where: { id, companyId },
      });
      if (byId) return byId;
    }
    throw new BadRequestException(
      `Employee not found in your company (employeeCode: ${code || '—'}, employeeId: ${id || '—'})`,
    );
  }

  /** Guard shared with the other company-wide leave endpoints. */
  private assertCompanyLeaveViewer(user: { sub: string; role: string }) {
    const isAdminOrHR = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(user.role);
    const isManager = user.role === 'MANAGER';
    if (!isAdminOrHR && !isManager) {
      throw new ForbiddenException(
        'You are not allowed to view company-wide leave reports',
      );
    }
    return { isAdminOrHR, isManager };
  }

  /**
   * Company-wide leave report.
   *
   * - entitled: sum of the employee's LeaveAllocation.allocatedDays for the
   *   year (per leave type) — the module's entitlement store.
   * - availed / pending: APPROVED / PENDING LeaveRequest totalDays scoped by
   *   the date range (month of `startDate`; local-time months, same pattern
   *   as the rest of the module). Without a month the whole year is used.
   * - balance: the module's balance formula
   *   (entitled - usedDays - expiredDays - pendingDays of the year, floored
   *   at 0) — i.e. the live balance, not month arithmetic.
   */
  async getCompanyLeaveReport(
    companyId: string,
    user: { sub: string; role: string },
    query: { month?: number; year?: number; branchId?: string },
  ) {
    const { isAdminOrHR, isManager } = this.assertCompanyLeaveViewer(user);

    const year = query.year ?? new Date().getFullYear();
    const month = query.month;
    const yearStart = new Date(year, 0, 1, 0, 0, 0, 0);
    const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);
    const rangeStart = month
      ? new Date(year, month - 1, 1, 0, 0, 0, 0)
      : yearStart;
    const rangeEnd = month
      ? new Date(year, month, 0, 23, 59, 59, 999)
      : yearEnd;

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        ...(isManager && !isAdminOrHR
          ? { id: { in: await this.managerScopeIds(companyId, user.sub) } }
          : {}),
        // v3.35.2 — direct branch assignment OR department-inherited branch
        // (one-sided `department: { branchId }` dropped employees whose
        // branch is set directly and emptied branch-scoped lists).
        ...(query.branchId
          ? { OR: [{ branchId: query.branchId }, { department: { branchId: query.branchId } }] }
          : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        department: {
          select: { name: true, branch: { select: { name: true } } },
        },
      },
    });

    const employeeIds = employees.map((e) => e.id);
    if (employeeIds.length === 0) {
      return {
        month: month ?? null,
        year,
        rows: [],
        summary: { totalEmployees: 0, totalAvailed: 0, totalPending: 0 },
      };
    }

    const [allocations, requests] = await Promise.all([
      this.prisma.leaveAllocation.findMany({
        where: {
          companyId,
          year,
          employeeId: { in: employeeIds },
          isExpired: false,
        },
        select: {
          employeeId: true,
          allocatedDays: true,
          usedDays: true,
          expiredDays: true,
          leavePolicy: { select: { type: true } },
        },
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          companyId,
          employeeId: { in: employeeIds },
          status: { in: [LeaveStatus.APPROVED, LeaveStatus.PENDING] },
          startDate: { gte: rangeStart, lte: rangeEnd },
        },
        select: {
          employeeId: true,
          type: true,
          totalDays: true,
          status: true,
          startDate: true,
        },
      }),
    ]);

    // Per employee|type accumulators
    const allocAgg = new Map<
      string,
      { entitled: number; used: number; expired: number }
    >();
    for (const a of allocations) {
      const key = `${a.employeeId}|${a.leavePolicy.type}`;
      const agg = allocAgg.get(key) ?? { entitled: 0, used: 0, expired: 0 };
      agg.entitled += a.allocatedDays;
      agg.used += a.usedDays;
      agg.expired += a.expiredDays;
      allocAgg.set(key, agg);
    }

    const rangeAgg = new Map<string, { availed: number; pending: number }>();
    const yearAgg = new Map<string, { availed: number; pending: number }>();
    for (const r of requests) {
      const rangeKey = `${r.employeeId}|${r.type}`;
      const inRange = rangeAgg.get(rangeKey) ?? { availed: 0, pending: 0 };
      if (r.status === LeaveStatus.APPROVED) inRange.availed += r.totalDays;
      else inRange.pending += r.totalDays;
      rangeAgg.set(rangeKey, inRange);

      const inYear = yearAgg.get(rangeKey) ?? { availed: 0, pending: 0 };
      if (r.status === LeaveStatus.APPROVED) inYear.availed += r.totalDays;
      else inYear.pending += r.totalDays;
      yearAgg.set(rangeKey, inYear);
    }

    const round1 = (n: number) => Math.round(n * 100) / 100;

    const rows = employees
      .map((emp) => {
        const empTypes = new Set<LeaveType>();
        for (const key of allocAgg.keys()) {
          if (key.startsWith(`${emp.id}|`)) {
            empTypes.add(key.split('|')[1] as LeaveType);
          }
        }
        for (const key of yearAgg.keys()) {
          if (key.startsWith(`${emp.id}|`)) {
            empTypes.add(key.split('|')[1] as LeaveType);
          }
        }
        if (empTypes.size === 0) return null;

        const byType = [...empTypes].map((type) => {
          const alloc = allocAgg.get(`${emp.id}|${type}`) ?? {
            entitled: 0,
            used: 0,
            expired: 0,
          };
          const range = rangeAgg.get(`${emp.id}|${type}`) ?? {
            availed: 0,
            pending: 0,
          };
          const yearlyPending = yearAgg.get(`${emp.id}|${type}`)?.pending ?? 0;
          const balance = Math.max(
            0,
            alloc.entitled - alloc.used - alloc.expired - yearlyPending,
          );
          return {
            leaveType: type,
            entitled: round1(alloc.entitled),
            availed: round1(range.availed),
            pending: round1(range.pending),
            balance: round1(balance),
          };
        });

        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          name: `${emp.firstName} ${emp.lastName}`.trim(),
          department: emp.department?.name ?? null,
          branch: emp.department?.branch?.name ?? null,
          byType,
          totalAvailed: round1(byType.reduce((s, t) => s + t.availed, 0)),
          totalBalance: round1(byType.reduce((s, t) => s + t.balance, 0)),
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const summary = {
      totalEmployees: rows.length,
      totalAvailed: round1(rows.reduce((s, r) => s + r.totalAvailed, 0)),
      totalPending: round1(
        rows.reduce(
          (s, r) => s + r.byType.reduce((ps, t) => ps + t.pending, 0),
          0,
        ),
      ),
    };

    return { month: month ?? null, year, rows, summary };
  }

  /** CSV columns for every type that appears in company policies or data. */
  private async reportLeaveTypes(companyId: string): Promise<LeaveType[]> {
    const policies = await this.prisma.leavePolicy.findMany({
      where: { companyId },
      select: { type: true },
    });
    return LeaveService.LEAVE_TYPES.filter((t) =>
      policies.some((p) => p.type === t),
    );
  }

  async getCompanyLeaveReportCsv(
    companyId: string,
    user: { sub: string; role: string },
    query: { month?: number; year?: number; branchId?: string },
  ): Promise<string> {
    const { rows } = await this.getCompanyLeaveReport(companyId, user, query);
    const types = await this.reportLeaveTypes(companyId);

    const escapeCsv = (val: unknown): string => {
      if (val === null || val === undefined) return '""';
      if (typeof val === 'number' && Number.isFinite(val)) return String(val);
      let s = String(val);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Employee Code',
      'Name',
      'Department',
      'Branch',
      ...types.flatMap((t) => [
        `${t} Entitled`,
        `${t} Availed`,
        `${t} Balance`,
      ]),
      'Total Availed',
      'Total Balance',
    ];
    const lines = [headers.map(escapeCsv).join(',')];
    for (const row of rows) {
      const typeCells = types.flatMap((t) => {
        const entry = row.byType.find((x) => x.leaveType === t);
        return [entry?.entitled ?? 0, entry?.availed ?? 0, entry?.balance ?? 0];
      });
      lines.push(
        [
          row.employeeCode ?? '',
          row.name,
          row.department ?? '',
          row.branch ?? '',
          ...typeCells,
          row.totalAvailed,
          row.totalBalance,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
    // UTF-8 BOM + CRLF so Excel opens Indian names / symbols cleanly
    return '\uFEFF' + lines.join('\r\n');
  }

  // ==========================================
  // BULK IMPORT: OPENING LEAVE BALANCES
  // ==========================================

  /**
   * Import opening leave balances (Excel parsed by the frontend, posted as
   * JSON). Storage mapping:
   *   - {year, leaveType} row -> the employee's LeaveAllocation for the
   *     company's LeavePolicy of that type, `periodNumber` 1 (yearly bucket).
   *   - entitledDays -> LeaveAllocation.allocatedDays (when provided; missing
   *     values keep the existing allocation, or fall back to the policy's
   *     daysPerYear on create).
   *   - availedDays -> LeaveAllocation.usedDays — the uploaded value is
   *     authoritative (overwrites, not additive).
   *   - A LeaveTransaction (ADJUSTMENT) row records the used-days delta for
   *     the ledger/audit trail.
   */
  async importOpeningBalances(
    companyId: string,
    dto: {
      year: number;
      rows: Array<{
        employeeCode?: string;
        employeeId?: string;
        leaveType: string;
        availedDays: number;
        entitledDays?: number;
      }>;
    },
    actor: { id: string; role: string },
  ) {
    if (!['OWNER', 'HR_HEAD'].includes(actor.role)) {
      throw new ForbiddenException(
        'Only OWNER / HR_HEAD can import opening leave balances',
      );
    }
    if (!Number.isInteger(dto.year) || dto.year < 2000 || dto.year > 2100) {
      throw new BadRequestException('year must be a valid year');
    }
    if (!Array.isArray(dto.rows) || dto.rows.length === 0) {
      throw new BadRequestException('rows must be a non-empty array');
    }

    const year = dto.year;
    const startDate = new Date(year, 0, 1, 0, 0, 0, 0);
    const endDate = new Date(year, 11, 31, 23, 59, 59, 999);
    const errors: Array<{ row: number; message: string }> = [];
    let updated = 0;

    for (let i = 0; i < dto.rows.length; i++) {
      const row = dto.rows[i];
      try {
        const employee = await this.resolveImportEmployee(companyId, row);
        const leaveType = this.normalizeLeaveType(row.leaveType);
        if (!Number.isFinite(row.availedDays) || row.availedDays < 0) {
          throw new BadRequestException('availedDays must be a number >= 0');
        }
        if (
          row.entitledDays !== undefined &&
          (!Number.isFinite(row.entitledDays) || row.entitledDays < 0)
        ) {
          throw new BadRequestException('entitledDays must be a number >= 0');
        }

        // Company policy for this type (seeded on demand, like ensureAllocations)
        let policy = await this.prisma.leavePolicy.findFirst({
          where: { companyId, type: leaveType },
        });
        if (!policy) {
          const titleCase = leaveType
            .toLowerCase()
            .split('_')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          policy = await this.prisma.leavePolicy.create({
            data: {
              companyId,
              name: `${titleCase} Leave`,
              type: leaveType,
              daysPerYear: row.entitledDays ?? 0,
            },
          });
        }

        const allocation = await this.prisma.leaveAllocation.findFirst({
          where: {
            employeeId: employee.id,
            companyId,
            leavePolicyId: policy.id,
            year,
          },
        });

        const entitled =
          row.entitledDays ?? allocation?.allocatedDays ?? policy.daysPerYear;
        const previousUsed = allocation?.usedDays ?? 0;
        let allocationId = allocation?.id;

        if (allocation) {
          await this.prisma.leaveAllocation.update({
            where: { id: allocation.id },
            data: {
              allocatedDays: entitled,
              usedDays: row.availedDays,
            },
          });
        } else {
          const created = await this.prisma.leaveAllocation.create({
            data: {
              employeeId: employee.id,
              companyId,
              leavePolicyId: policy.id,
              year,
              periodNumber: 1,
              allocatedDays: entitled,
              usedDays: row.availedDays,
              expiredDays: 0,
              startDate,
              endDate,
              isExpired: false,
            },
          });
          allocationId = created.id;
        }

        await this.prisma.leaveTransaction.create({
          data: {
            employeeId: employee.id,
            companyId,
            allocationId: allocationId!,
            type: TransactionType.ADJUSTMENT,
            amount: Math.round((row.availedDays - previousUsed) * 100) / 100,
            description: `Opening balance import (${year}): availed ${row.availedDays} day(s), entitled ${entitled} day(s)`,
          },
        });

        updated += 1;
      } catch (err: any) {
        errors.push({
          row: i,
          message: err?.message ?? 'Failed to import row',
        });
      }
    }

    await this.auditService.logAction(
      companyId,
      actor.id,
      'UPDATE',
      'LeaveAllocation',
      `opening-balance-import-${year}`,
      null,
      { total: dto.rows.length, updated, errors: errors.length },
    );

    return { total: dto.rows.length, updated, errors };
  }
}
