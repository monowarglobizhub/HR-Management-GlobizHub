import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { QueryEmployeesDto } from './dto/query-employees.dto';
import { BulkImportEmployeeRowDto } from './dto/bulk-import-employee.dto';
import {
  CreateDirectEmployeeDto,
  LoginAccessDto,
} from './dto/login-access.dto';
import * as bcrypt from 'bcrypt';
import { Resend } from 'resend';
import { randomBytes, createHash } from 'crypto';
import { S3Service } from '../s3/s3.service';
import { encrypt, decrypt } from '../common/utils/encryption.util';
import { AuditService } from '../audit/audit.service';
import { generateDepartmentScopedEmployeeCode } from './utils/employee-code.util';
import { SubscriptionLimitsService } from '../platform/subscriptions/subscription-limits.service';
import { PlatformSettingsService } from '../platform/settings/platform-settings.service';
import { branchScopeChunk, loadViewer } from '../common/branch-access.util';
import { journeyOf } from '../common/employee-journey.util';
import { deriveSalaryComponents } from '../common/salary-components.util';
import { profilePhotoPublicUrl } from './profile-photo.util';

const SENSITIVE_FIELDS = [
  'bankName',
  'accountNumber',
  'ifscCode',
  'panNumber',
  'nationalId',
  'pfAccountNumber',
  'uanNumber',
];

function encryptPayload(payload: any) {
  if (!payload) return payload;
  const clone = { ...payload };
  for (const field of SENSITIVE_FIELDS) {
    if (clone[field] !== undefined && clone[field] !== null) {
      clone[field] = encrypt(clone[field]);
    }
  }
  return clone;
}

function decryptEmployee(employee: any) {
  if (!employee) return employee;
  for (const field of SENSITIVE_FIELDS) {
    if (employee[field] !== undefined && employee[field] !== null) {
      employee[field] = decrypt(employee[field]);
    }
  }
  return employee;
}

@Injectable()
export class EmployeeService {
  private resend: Resend;

  constructor(
    private prisma: PrismaService,
    private s3Service: S3Service,
    private auditService: AuditService,
    private limits: SubscriptionLimitsService,
    private settings: PlatformSettingsService,
  ) {
    this.resend = new Resend(
      process.env.RESEND_API_KEY || 're_placeholder_key',
    );
  }

  async findAllByCompany(companyId: string, query?: QueryEmployeesDto, viewerId?: string) {
    const where: any = { companyId };
    // Per-user branch access is checked BEFORE module permissions: restricted
    // viewers only ever see rows inside their allowed branch set.
    const viewer = await loadViewer(this.prisma, viewerId);
    const scopeChunk = branchScopeChunk(viewer, query?.branchId);
    if (scopeChunk) where.AND = [...(where.AND ?? []), scopeChunk];

    // 1. Employment Status Filter (defaults to all if 'ALL' or empty, else filters by status)
    if (query?.status && query.status.toUpperCase() !== 'ALL') {
      where.employmentStatus = query.status.toUpperCase();
    } else {
      // Offboarded employees are soft-deleted from the admin's default list —
      // they remain visible to the super admin in the platform console.
      where.employmentStatus = { notIn: ['RESIGNED', 'TERMINATED'] };
    }

    // 2. Department Filter
    if (query?.departmentId && query.departmentId !== 'all') {
      where.departmentId = query.departmentId;
    }

    // 3. Role Filter
    if (query?.role && query.role !== 'all') {
      where.role = query.role;
    }

    // 3b. Work type filter (FULL_TIME / PART_TIME / INTERN / CONTRACT)
    if (query?.employmentType && query.employmentType !== 'ALL') {
      where.employmentType = query.employmentType;
    }

    // 3c. Date-of-joining range filter (export with time/date filter)
    if (query?.joinedFrom || query?.joinedTo) {
      where.joiningDate = {
        ...(query.joinedFrom ? { gte: new Date(query.joinedFrom) } : {}),
        ...(query.joinedTo
          ? { lte: new Date(`${query.joinedTo}T23:59:59.999Z`) }
          : {}),
      };
    }

    // 3d. Statutory / salary-type filter — enrolled vs not in PF / ESI
    if (query?.statutory && query.statutory !== 'ALL') {
      const pfEnrolled = {
        OR: [
          { pfAccountNumber: { not: null } },
          { uanNumber: { not: null } },
          { statutoryProfiles: { some: { epfoUan: { not: null } } } },
        ],
      };
      const esiEnrolled = {
        statutoryProfiles: { some: { esicIpNumber: { not: null } } },
      };
      if (query.statutory === 'PF') where.AND = [...(where.AND ?? []), pfEnrolled];
      if (query.statutory === 'NO_PF')
        where.AND = [
          ...(where.AND ?? []),
          { pfAccountNumber: null, uanNumber: null },
          { statutoryProfiles: { none: { epfoUan: { not: null } } } },
        ];
      if (query.statutory === 'ESI') where.AND = [...(where.AND ?? []), esiEnrolled];
      if (query.statutory === 'NO_ESI')
        where.AND = [...(where.AND ?? []), { statutoryProfiles: { none: { esicIpNumber: { not: null } } } }];
    }

    // 4. Search Filter — AND-chunk so it never clobbers the branch scope
    if (query?.search && query.search.trim()) {
      const term = query.search.trim();
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { firstName: { contains: term, mode: 'insensitive' } },
            { lastName: { contains: term, mode: 'insensitive' } },
            { email: { contains: term, mode: 'insensitive' } },
            { employeeCode: { contains: term, mode: 'insensitive' } },
          ],
        },
      ];
    }

    // Salary breakdown + statutory enrollment are sensitive: only platform /
    // business admins and HR see the figures (managers get the rows without).
    const showSalary = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(
      (viewer as any)?.role,
    );

    const rows = await this.prisma.employee.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        employmentStatus: true, // ✅ Fetch status for card/list view badges
        profilePhoto: true, // ✅ Fetch profile photo for card/list view
        employeeCode: true, // ✅ Ensure the code is fetched for the frontend list
        gender: true, // ✅ Fetch gender for stats
        createdAt: true, // ✅ Fetch createdAt for stats
        joiningDate: true, // ✅ DOJ for the directory list / CSV export
        // v3.23.0 — journey + statutory columns
        employmentType: true,
        probationMonths: true,
        confirmationDate: true,
        pfAccountNumber: true,
        uanNumber: true,
        ...(showSalary
          ? {
              salaryStructure: {
                select: {
                  basicSalary: true,
                  dearnessAllowance: true,
                  hra: true,
                  otherAllowances: true,
                  conveyanceAllowance: true,
                  medicalAllowance: true,
                  specialAllowance: true,
                  pfContribution: true,
                  professionalTax: true,
                },
              },
            }
          : {}),
        statutoryProfiles: {
          select: { esicIpNumber: true, epfoUan: true },
        },
        reportingManagerId: true,
        reportingManager: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
        branchId: true,
        branch: { select: { id: true, name: true, isHeadquarters: true } },
        departmentId: true,
        department: {
          select: {
            id: true,
            name: true,
            branch: { select: { id: true, name: true, isHeadquarters: true } },
          },
        },
        designationId: true,
        designation: { select: { id: true, name: true, color: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // v3.23.0 — decorate every row with the journey phase (probation vs
    // confirmed), probation end date and statutory enrollment summary, then
    // apply the journeyPhase filter in memory (it is date-derived).
    const now = new Date();
    let decorated = rows.map((row: any) => {
      const journey = journeyOf(row, now);
      const pfEnrolled = !!(
        row.pfAccountNumber ||
        row.uanNumber ||
        row.statutoryProfiles?.some((sp: any) => sp.epfoUan)
      );
      const esiEnrolled = !!row.statutoryProfiles?.some(
        (sp: any) => sp.esicIpNumber,
      );
      const monthlyGross = row.salaryStructure
        ? Math.round(
            Number(row.salaryStructure.basicSalary) +
              Number(row.salaryStructure.dearnessAllowance) +
              Number(row.salaryStructure.hra) +
              Number(row.salaryStructure.otherAllowances) +
              Number(row.salaryStructure.conveyanceAllowance) +
              Number(row.salaryStructure.medicalAllowance) +
              Number(row.salaryStructure.specialAllowance),
          )
        : null;
      const { statutoryProfiles: _sp, ...clean } = row;
      return {
        ...clean,
        journey,
        pfEnrolled,
        esiEnrolled,
        monthlyGross: showSalary ? monthlyGross : null,
        salaryStructure: showSalary ? clean.salaryStructure : undefined,
      };
    });

    if (query?.journeyPhase && query.journeyPhase !== 'ALL') {
      decorated = decorated.filter((r) => r.journey.phase === query.journeyPhase);
    }
    return decorated;
  }

  // ==========================================================================
  // #11: ADMIN-ISSUED LOGINS for staff without an email (security guards,
  // field workers). The admin creates the employee directly (no invite email)
  // and issues a username + password — the employee logs in with either.
  // ==========================================================================

  /** Creates an employee WITHOUT an email — no invite cycle, ACTIVE at once. */
  async createDirectEmployee(
    companyId: string,
    dto: CreateDirectEmployeeDto,
    actorId?: string,
  ) {
    // Subscription enforcement: seat caps (freemium / plan / platform hard cap)
    await this.limits.assertCanAddUsers(companyId, 1);
    const safeRole = (this.limits.sanitizeAssignableRole(
      dto.role ?? 'EMPLOYEE',
    ) ?? 'EMPLOYEE') as any;

    // Employee code: explicit value, else generated per Company Settings
    const employeeCode = dto.employeeCode?.trim()
      ? dto.employeeCode.trim()
      : await generateDepartmentScopedEmployeeCode({
          companyId,
          departmentId: dto.departmentId ?? null,
          prisma: this.prisma,
        });

    // Login username: explicit value, else the employee code itself
    // Branch: explicit, else inherited from the department's branch
    const branchId = await this.resolveBranchAssignment(
      companyId,
      dto.branchId,
      dto.departmentId,
    );
    const loginUsername = dto.loginUsername?.trim() || employeeCode;
    const usernameClash = await this.prisma.employee.findFirst({
      where: {
        loginUsername: { equals: loginUsername, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (usernameClash) {
      throw new ConflictException(
        `Login username "${loginUsername}" is already in use.`,
      );
    }

    // Password: admin-provided, else generated and returned exactly once
    const generatedPassword =
      dto.password && dto.password.length >= 6
        ? undefined
        : randomBytes(6).toString('hex');
    const hashedPassword = await bcrypt.hash(
      generatedPassword ?? dto.password!,
      10,
    );

    const newEmployee: any = await this.prisma.employee.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: null, // no email — logs in with username / employee code
        phone: dto.phone || null,
        role: safeRole,
        password: hashedPassword,
        companyId,
        employeeCode,
        loginUsername,
        employmentStatus: 'ACTIVE',
        ...(branchId && { branchId }),
        ...(dto.departmentId && { departmentId: dto.departmentId }),
        ...(dto.designationId && { designationId: dto.designationId }),
        ...(dto.reportingManagerId && {
          reportingManagerId: dto.reportingManagerId,
        }),
      },
    });

    // Annual seat billing: charge the new seat prorated until contract end
    await this.limits.chargeNewSeats(companyId, 1);

    await this.auditService.logAction(
      companyId,
      actorId ?? newEmployee.id,
      'CREATE',
      'Employee',
      newEmployee.id,
      null,
      {
        method: 'DIRECT_NO_EMAIL',
        employeeCode: newEmployee.employeeCode,
        loginUsername: newEmployee.loginUsername,
      },
    );

    delete newEmployee.password;
    return { ...newEmployee, generatedPassword };
  }

  /** Current login access snapshot for the admin UI. */
  async getLoginAccess(companyId: string, employeeId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        employeeCode: true,
        loginUsername: true,
        employmentStatus: true,
        inviteToken: true,
      },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your organisation.');
    }
    return {
      employeeId: employee.id,
      name: `${employee.firstName} ${employee.lastName}`.trim(),
      email: employee.email,
      // v3.37.0 — mobile number for WhatsApp credential sharing
      phone: employee.phone,
      employeeCode: employee.employeeCode,
      loginUsername: employee.loginUsername,
      employmentStatus: employee.employmentStatus,
      hasEmail: !!employee.email,
      pendingInvite: !!employee.inviteToken,
      suggestedUsername:
        employee.loginUsername ||
        employee.employeeCode ||
        `${employee.firstName}.${employee.lastName}`
          .toLowerCase()
          .replace(/[^a-z0-9.]/g, ''),
    };
  }

  /** Sets / resets the username + password the employee logs in with. */
  async setLoginAccess(
    companyId: string,
    employeeId: string,
    dto: LoginAccessDto,
    actorId?: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: {
        id: true,
        loginUsername: true,
        employmentStatus: true,
      },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your organisation.');
    }

    const newUsername = dto.loginUsername?.trim();
    if (newUsername && newUsername !== employee.loginUsername) {
      const clash = await this.prisma.employee.findFirst({
        where: {
          loginUsername: { equals: newUsername, mode: 'insensitive' },
          id: { not: employee.id },
        },
        select: { id: true },
      });
      if (clash) {
        throw new ConflictException(
          `Login username "${newUsername}" is already in use.`,
        );
      }
    }

    if (!dto.autoGenerate && dto.password && dto.password.length < 6) {
      throw new BadRequestException(
        'Password must be at least 6 characters long.',
      );
    }

    // Password: admin-provided, else generated and returned exactly once
    const generatedPassword =
      dto.autoGenerate || !dto.password
        ? randomBytes(6).toString('hex')
        : undefined;
    const hashedPassword = await bcrypt.hash(
      generatedPassword ?? dto.password!,
      10,
    );

    const updated = await this.prisma.employee.update({
      where: { id: employee.id },
      data: {
        password: hashedPassword,
        ...(newUsername ? { loginUsername: newUsername } : {}),
        // Admin-issued credentials put the account straight into service —
        // clear any pending invite so the employee can log in immediately.
        employmentStatus:
          employee.employmentStatus === 'INVITED' ? 'ACTIVE' : undefined,
        inviteToken: null,
        resetPasswordExpires: null,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId ?? employee.id,
      'UPDATE',
      'Employee',
      employee.id,
      null,
      {
        action: 'LOGIN_ACCESS_SET',
        loginUsername: updated.loginUsername,
      },
    );

    return {
      loginUsername: updated.loginUsername,
      employeeCode: updated.employeeCode,
      employmentStatus: updated.employmentStatus,
      ...(generatedPassword ? { generatedPassword } : {}),
    };
  }

  /**
   * v3.37.0 — WHATSAPP RESET LINK: HR/Admin generate a one-time password
   * reset link (with expiry) for staff who have no email — security guards,
   * field workers. The link opens the SAME /reset-password page the email
   * flow uses; the frontend composes the ready-made WhatsApp message around
   * it. The generation is audit-logged.
   */
  async generateWhatsAppResetLink(
    companyId: string,
    employeeId: string,
    dto: { expiresInMinutes?: number },
    actorId?: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        employeeCode: true,
        loginUsername: true,
        employmentStatus: true,
      },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your organisation.');
    }

    const minutes = Math.min(1440, Math.max(5, dto.expiresInMinutes ?? 60));
    const resetToken = randomBytes(32).toString('hex');
    const hashedToken = createHash('sha256').update(resetToken).digest('hex');
    const expiresAt = new Date(Date.now() + minutes * 60 * 1000);

    await this.prisma.employee.update({
      where: { id: employee.id },
      data: {
        resetPasswordToken: hashedToken,
        resetPasswordExpires: expiresAt,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId ?? employee.id,
      'UPDATE',
      'Employee',
      employee.id,
      null,
      {
        action: 'WHATSAPP_RESET_LINK_GENERATED',
        expiresInMinutes: minutes,
        hasPhone: !!employee.phone,
      },
    );

    return {
      resetUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${resetToken}`,
      expiresAt: expiresAt.toISOString(),
      expiresInMinutes: minutes,
      name: `${employee.firstName} ${employee.lastName}`.trim(),
      phone: employee.phone || null,
      loginId:
        employee.loginUsername || employee.employeeCode || employee.email || null,
      employmentStatus: employee.employmentStatus,
    };
  }

  /**
   * BRANCH IS THE ROOT — resolves the employee's branch: an explicitly
   * provided branchId (validated against the company) or, when omitted, the
   * branch of the assigned department.
   */
  private async resolveBranchAssignment(
    companyId: string,
    branchId?: string | null,
    departmentId?: string | null,
  ): Promise<string | null> {
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, companyId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in your organisation.');
      }
      return branch.id;
    }
    if (departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: departmentId, companyId },
        select: { branchId: true },
      });
      return dept?.branchId ?? null;
    }
    return null;
  }

  async inviteEmployee(
    companyId: string,
    dto: CreateEmployeeDto,
    actorId?: string,
  ) {
    // Subscription enforcement: seat caps (freemium / plan / platform hard cap)
    await this.limits.assertCanAddUsers(companyId, 1);
    // Freemium business-email policy + role sanitization (no privilege escalation)
    await this.limits.assertEmailAllowedForOrg(companyId, dto.email);
    const safeRole = this.limits.sanitizeAssignableRole(dto.role) as any;

    // BRANCH IS THE ROOT — explicit branch, else inherited from the department
    const branchId = await this.resolveBranchAssignment(
      companyId,
      dto.branchId,
      dto.departmentId,
    );

    const existingEmployee = await this.prisma.employee.findUnique({
      where: { email: dto.email },
    });

    if (existingEmployee) {
      throw new ConflictException(
        'An employee with this email already exists.',
      );
    }

    // S-03: Unusable temporary password — employee MUST set via invite link
    const tempPassword = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
    // S-14: Store a SHA-256 hash of the invite token; the raw token goes in the email
    const rawInviteToken = randomBytes(32).toString('hex');
    const inviteToken = createHash('sha256')
      .update(rawInviteToken)
      .digest('hex');

    // Create employee in INVITED status without an Employee ID yet (assigned upon onboarding completion)
    const newEmployee = await this.prisma.employee.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
        role: safeRole,
        password: tempPassword,
        companyId: companyId,
        inviteToken: inviteToken,
        resetPasswordExpires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        employeeCode: null, // Defer ID generation until onboarding completion
        employmentStatus: 'INVITED',
        ...(branchId && { branchId }),
        ...(dto.departmentId && { departmentId: dto.departmentId }),
        ...(dto.designationId && { designationId: dto.designationId }),
        ...(dto.reportingManagerId && {
          reportingManagerId: dto.reportingManagerId,
        }),
        ...(dto.uanNumber && { uanNumber: encrypt(dto.uanNumber) }),
      },
    });

    // Annual seat billing: charge the new seat prorated until contract end
    await this.limits.chargeNewSeats(companyId, 1);

    // Automatically create statutory profile if UAN / ESIC IP number is provided
    if (dto.establishmentId || dto.esicIpNumber || dto.uanNumber) {
      try {
        let targetEstId = dto.establishmentId;
        if (!targetEstId) {
          let firstEst = await this.prisma.statutoryEstablishment.findFirst({
            where: { companyId },
          });
          if (!firstEst) {
            firstEst = await this.prisma.statutoryEstablishment.create({
              data: {
                companyId,
                name: 'Default Establishment',
                epfoEstablishmentCode: 'DEFAULT',
                esicEmployerCode: 'DEFAULT',
              },
            });
          }
          targetEstId = firstEst?.id;
        }

        if (targetEstId) {
          await this.prisma.employeeStatutoryProfile.create({
            data: {
              employeeId: newEmployee.id,
              establishmentId: targetEstId,
              epfoUan: dto.uanNumber || null,
              esicIpNumber: dto.esicIpNumber || null,
            },
          });
        }
      } catch (statutoryError) {
        console.error(
          'Failed to auto-create statutory profile:',
          statutoryError,
        );
      }
    }

    const magicLink = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/set-password?token=${rawInviteToken}`;

    try {
      const fromEmail =
        process.env.RESEND_FROM_EMAIL ||
        process.env.SENDER_EMAIL ||
        'GlobizHR <onboarding@resend.dev>';
      const { data, error } = await this.resend.emails.send({
        from: fromEmail,
        to: dto.email,
        subject: 'Welcome to the Team! Set your password',
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #10b981;">Welcome to GlobizHR, ${dto.firstName}!</h2>
            <p>You have been invited to join your company's HRMS workspace.</p>
            <p>Your official Employee ID will be generated upon completion and verification of your onboarding checklist.</p>
            <p>Please click the secure link below to set your permanent password and complete your onboarding.</p>
            <a href="${magicLink}" style="display: inline-block; padding: 12px 24px; margin-top: 15px; background-color: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: bold;">Set Password & Start Onboarding</a>
            <p style="margin-top: 30px; font-size: 12px; color: #888;">If you didn't expect this invitation, you can safely ignore this email.</p>
          </div>
        `,
      });
      if (error) {
        console.error(
          '❌ Resend API returned error for employee invitation:',
          error,
        );
      } else {
        console.log(
          `✅ Onboarding invitation email sent to ${dto.email} (Message ID: ${data?.id})`,
        );
      }
    } catch (emailError) {
      console.error(
        '❌ Failed to send onboarding invitation email via Resend:',
        emailError,
      );
      // We log the error but do not throw, so the creation process completes successfully.
    }

    // Initialize Onboarding Case & standard checklist tasks
    try {
      const newCase = await this.prisma.onboardingCase.create({
        data: {
          companyId,
          employeeId: newEmployee.id,
          status: 'INVITED',
          offerSigned: false,
          bgvStatus: 'PENDING',
        },
      });

      const defaultTasks = [
        {
          title: 'Complete Profile & Contact Details',
          description:
            'Provide your personal phone number, blood group, emergency contacts and address.',
          requiredForActivation: true,
        },
        {
          title: 'Digital Offer Letter Acceptance',
          description:
            'Read, acknowledge, and digitally accept the employment offer terms.',
          requiredForActivation: true,
        },
        {
          title: 'Upload KYC & Identity Documents',
          description:
            'Submit government-issued ID (Aadhaar / National ID / Passport) and PAN card.',
          requiredForActivation: true,
        },
        {
          title: 'Bank & Statutory Details Submission',
          description:
            'Provide bank account, IFSC, and PF/UAN details for automated payroll processing.',
          requiredForActivation: true,
        },
        {
          title: 'Company Policy & Security Orientation',
          description:
            'Review the Employee Handbook, code of conduct, and workplace guidelines.',
          requiredForActivation: false,
        },
      ];

      for (const t of defaultTasks) {
        await this.prisma.task.create({
          data: {
            companyId,
            employeeId: newEmployee.id,
            onboardingCaseId: newCase.id,
            title: t.title,
            description: t.description,
            source: 'TEMPLATE',
            requiredForActivation: t.requiredForActivation,
            status: 'PENDING',
          },
        });
      }
    } catch (caseErr) {
      console.error(
        'Failed to initialize onboarding case for invited employee:',
        caseErr,
      );
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'Employee',
      newEmployee.id,
      null,
      {
        email: newEmployee.email,
        role: newEmployee.role,
        employeeCode: newEmployee.employeeCode,
      },
    );

    const {
      password: _password,
      inviteToken: _hiddenToken,
      ...result
    } = newEmployee;
    return result;
  }

  // v3.26.0 — true when `employeeId` sits strictly below `managerId` in the
  // reporting hierarchy (any depth). Walks UP the manager chain from the
  // target until it reaches the manager (→ true), the root (→ false) or a
  // cross-company/cyclic link (→ false). Bounded to 30 hops as a safety net.
  private async isInReportingSubtree(
    companyId: string,
    managerId: string,
    employeeId: string,
  ): Promise<boolean> {
    let cursor: string = employeeId;
    for (let depth = 0; depth < 30; depth++) {
      const row = await this.prisma.employee.findUnique({
        where: { id: cursor },
        select: { reportingManagerId: true, companyId: true },
      });
      if (!row || row.companyId !== companyId) return false;
      const mgr = row.reportingManagerId;
      if (!mgr) return false;
      if (mgr === managerId) return true;
      cursor = mgr;
    }
    return false;
  }

  async updateEmployee(
    companyId: string,
    employeeId: string,
    dto: UpdateEmployeeDto,
    actorId?: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: companyId },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found in your workspace');
    }

    // v3.25.0 — Date-of-Joining permission matrix: the workspace owner (and
    // platform admins) may set the DOJ of anyone, including their own record;
    // HR may set it for everyone EXCEPT themselves; any other role cannot
    // change this statutory date.
    if (dto.joiningDate !== undefined && dto.joiningDate !== null && dto.joiningDate !== '' && actorId) {
      const actor = await this.prisma.employee.findUnique({
        where: { id: actorId },
        select: { role: true },
      });
      const isOwner =
        actor?.role === 'OWNER' || actor?.role === 'SUPER_ADMIN';
      // v3.26.0 — HR may only set the DOJ of employees BELOW them in the
      // reporting hierarchy (any depth), never their own record.
      const isHrEditingSubordinate =
        actor?.role === 'HR_HEAD' &&
        actorId !== employeeId &&
        (await this.isInReportingSubtree(companyId, actorId, employeeId));
      if (!isOwner && !isHrEditingSubordinate) {
        throw new ForbiddenException(
          'Date of Joining is managed by the owner and by HR only for employees below them in the reporting hierarchy — and never for their own record.',
        );
      }
    }

    const isDepartmentChanging =
      dto.departmentId !== undefined &&
      dto.departmentId !== employee.departmentId;

    let targetEmployeeCode = dto.employeeCode;

    if (
      dto.employeeCode !== undefined &&
      dto.employeeCode !== employee.employeeCode
    ) {
      if (dto.employeeCode && dto.employeeCode.trim()) {
        const trimmedCode = dto.employeeCode.trim();
        const existingWithCode = await this.prisma.employee.findFirst({
          where: {
            companyId,
            employeeCode: trimmedCode,
            id: { not: employeeId },
          },
        });
        if (existingWithCode) {
          throw new ConflictException(
            `Employee ID '${trimmedCode}' is already assigned to another employee.`,
          );
        }
        targetEmployeeCode = trimmedCode;
      } else {
        targetEmployeeCode = null;
      }
    } else if (isDepartmentChanging) {
      // Automatically generate a new department-scoped ID when department changes
      targetEmployeeCode = await generateDepartmentScopedEmployeeCode({
        prisma: this.prisma,
        companyId,
        departmentId: dto.departmentId,
        excludeEmployeeId: employeeId,
      });
    }

    const { esicIpNumber, establishmentId, ...restDto } = dto;
    if (targetEmployeeCode !== undefined) {
      (restDto as any).employeeCode = targetEmployeeCode;
    }
    // v3.38.0 SECURITY — role changes: only the workspace owner (or platform
    // admin) may change someone's role, never on their own record. The DTO
    // previously accepted `role` from ANY employee.edit holder, letting an
    // HR user promote themselves to OWNER.
    if (dto.role !== undefined && dto.role !== employee.role) {
      const actor = actorId
        ? await this.prisma.employee.findUnique({
            where: { id: actorId },
            select: { role: true },
          })
        : null;
      const canAssignRole =
        actor?.role === 'SUPER_ADMIN' || actor?.role === 'OWNER';
      if (!canAssignRole || actorId === employeeId) {
        throw new ForbiddenException(
          'Only the workspace owner can change employee roles.',
        );
      }
    }
    // v3.38.0 SECURITY — relation references must belong to this company:
    // a crafted departmentId/manager/designation previously pointed at
    // another tenant's rows (cross-tenant FK assignment).
    if (dto.departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, companyId },
        select: { id: true },
      });
      if (!dept) {
        throw new BadRequestException('Selected department does not exist in your organisation.');
      }
    }
    if (dto.reportingManagerId) {
      const mgr = await this.prisma.employee.findFirst({
        where: { id: dto.reportingManagerId, companyId },
        select: { id: true },
      });
      if (!mgr) {
        throw new BadRequestException('Selected reporting manager does not exist in your organisation.');
      }
    }
    if ((dto as any).designationId) {
      const desig = await this.prisma.designation.findFirst({
        where: { id: (dto as any).designationId, companyId },
        select: { id: true },
      });
      if (!desig) {
        throw new BadRequestException('Selected designation does not exist in your organisation.');
      }
    }
    // BRANCH IS THE ROOT — ''/null clears, otherwise a validated company branch
    if (dto.branchAccess !== undefined) {
      (restDto as any).branchAccess = Array.isArray(dto.branchAccess)
        ? dto.branchAccess.filter((b) => typeof b === 'string')
        : [];
    }
    if (dto.branchId !== undefined) {
      (restDto as any).branchId =
        dto.branchId === null || dto.branchId === ''
          ? null
          : await this.resolveBranchAssignment(companyId, dto.branchId);
    }
    // v3.10.0 employment-profile dates: ''/null clears the value, an ISO
    // string becomes a Date so Prisma stores a proper timestamp.
    for (const f of [
      'dateOfBirth',
      'dateOfMarriage',
      'promotionDate',
      'lastAppraisalDate',
      'lastIncrementDate',
      'skillUpgradeRequestDate',
      // v3.23.0 — journey: confirmation clears on '' / null
      'confirmationDate',
      // v3.25.0 — DOJ handled separately below: '' / null must NOT clear the
      // date (empty means "no change").
    ]) {
      if ((restDto as any)[f] !== undefined) {
        (restDto as any)[f] = (restDto as any)[f]
          ? new Date((restDto as any)[f])
          : null;
      }
    }
    // v3.25.0 — DOJ: an empty string means "no change" (never null it out);
    // a real value becomes a proper Date for Prisma.
    if ((restDto as any).joiningDate !== undefined) {
      const rawJoining = (restDto as any).joiningDate;
      if (!rawJoining) {
        delete (restDto as any).joiningDate;
      } else {
        (restDto as any).joiningDate = new Date(rawJoining);
      }
    }
    const encryptedData = encryptPayload(restDto);

    const updated = await this.prisma.employee.update({
      where: { id: employeeId },
      data: encryptedData,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        employeeCode: true,
        uanNumber: true,
        departmentId: true,
        isFieldStaff: true,
      },
    });

    // v3.25.0 — audit trail for DOJ changes (statutory field)
    if (
      (dto as any).joiningDate !== undefined &&
      (restDto as any).joiningDate instanceof Date &&
      String((restDto as any).joiningDate) !== String(employee.joiningDate || '')
    ) {
      await this.auditService.logAction(
        companyId,
        actorId || null,
        'UPDATE',
        'Employee',
        employeeId,
        { joiningDate: employee.joiningDate },
        { joiningDate: (restDto as any).joiningDate },
      );
    }

    if (isDepartmentChanging) {
      await this.auditService.logAction(
        companyId,
        actorId || null,
        'UPDATE',
        'Employee',
        employeeId,
        {
          departmentId: employee.departmentId,
          employeeCode: employee.employeeCode,
        },
        {
          departmentId: dto.departmentId,
          employeeCode: updated.employeeCode,
        },
      );
    }

    if (
      establishmentId !== undefined ||
      esicIpNumber !== undefined ||
      dto.uanNumber !== undefined
    ) {
      try {
        let targetEstId = establishmentId;
        if (!targetEstId) {
          let firstEst = await this.prisma.statutoryEstablishment.findFirst({
            where: { companyId },
          });
          if (!firstEst) {
            firstEst = await this.prisma.statutoryEstablishment.create({
              data: {
                companyId,
                name: 'Default Establishment',
                epfoEstablishmentCode: 'DEFAULT',
                esicEmployerCode: 'DEFAULT',
              },
            });
          }
          targetEstId = firstEst.id;
        }

        if (targetEstId) {
          const existingProfile =
            await this.prisma.employeeStatutoryProfile.findFirst({
              where: { employeeId },
            });

          if (existingProfile) {
            await this.prisma.employeeStatutoryProfile.update({
              where: { id: existingProfile.id },
              data: {
                ...(establishmentId ? { establishmentId: targetEstId } : {}),
                epfoUan:
                  dto.uanNumber !== undefined
                    ? dto.uanNumber
                    : existingProfile.epfoUan,
                esicIpNumber:
                  esicIpNumber !== undefined
                    ? esicIpNumber
                    : existingProfile.esicIpNumber,
              },
            });
          } else {
            await this.prisma.employeeStatutoryProfile.create({
              data: {
                employeeId,
                establishmentId: targetEstId,
                epfoUan: dto.uanNumber || null,
                esicIpNumber: esicIpNumber || null,
              },
            });
          }
        }
      } catch (err) {
        console.error('Failed to update employee statutory profile:', err);
      }
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'Employee',
      employeeId,
      {
        firstName: employee.firstName,
        lastName: employee.lastName,
        role: employee.role,
      },
      {
        firstName: updated.firstName,
        lastName: updated.lastName,
        role: updated.role,
      },
    );

    return updated;
  }

  async removeEmployee(
    companyId: string,
    employeeId: string,
    actorId?: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: companyId },
    });

    if (!employee) {
      throw new ConflictException('Employee not found in your workspace');
    }

    const deleted = await this.prisma.employee.delete({
      where: { id: employeeId },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'DELETE',
      'Employee',
      employeeId,
      {
        email: employee.email,
        name: `${employee.firstName} ${employee.lastName}`,
      },
      null,
    );

    return deleted;
  }

  // ==========================================
  // EMPLOYEE SELF-SERVICE
  // ==========================================

  // ==========================================================================
  // v3.23.0 — EMPLOYEE JOURNEY: confirm an employee out of probation.
  // ==========================================================================
  async confirmProbation(
    companyId: string,
    employeeId: string,
    actorId?: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your workspace');
    }
    if (employee.confirmationDate) {
      throw new BadRequestException(
        `Already confirmed on ${employee.confirmationDate.toISOString().slice(0, 10)}.`,
      );
    }
    const journey = journeyOf(employee);
    const confirmationDate = new Date();
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { confirmationDate },
    });
    await this.auditService.logAction(
      companyId,
      actorId ?? employeeId,
      'UPDATE',
      'Employee',
      employeeId,
      null,
      {
        action: 'PROBATION_CONFIRMED',
        joiningDate: employee.joiningDate,
        probationMonths: employee.probationMonths,
        statutoryProbationEnd: journey.probationEndDate,
      },
    );
    return {
      success: true,
      phase: 'CONFIRMED',
      confirmationDate,
      message: `${employee.firstName} ${employee.lastName} is confirmed${journey.probationEndDate ? ` (probation window ended ${journey.probationEndDate.toISOString().slice(0, 10)})` : ''}.`,
    };
  }

  async updateMyProfile(
    employeeId: string,
    // S-01: strongly-typed DTO; ValidationPipe(whitelist:true) already stripped unknown fields
    rawData: object,
    file?: Express.Multer.File,
  ) {
    // Defense-in-depth: explicitly remove any privilege-escalation fields
    // even though the DTO should have already prevented them.

    const data: any = { ...rawData };
    const FORBIDDEN = [
      'id',
      'companyId',
      'departmentId',
      'roleId',
      'role',
      'email',
      'employeeId',
      'joiningDate',
      'employmentStatus',
      'designationId',
      'reportingManagerId',
      'password',
      'inviteToken',
      'resetPasswordToken',
      'resetPasswordExpires',
    ] as const;
    for (const field of FORBIDDEN) delete data[field as string];

    if (file) {
      // v3.16 photo fix: store locally (served from /uploads/profile-photos)
      // instead of the S3 mock URL, which produced a permanently dead image
      // link. Multer (ProfilePhotoFile interceptor) has already written the
      // file to disk when storage=diskStorage is used.
      data.profilePhoto = profilePhotoPublicUrl(file.filename);
    }

    if (data.bloodGroup === '') {
      data.bloodGroup = null;
    } else if (data.bloodGroup) {
      const mapping: Record<string, string> = {
        'O+': 'O_POS',
        'O-': 'O_NEG',
        'A+': 'A_POS',
        'A-': 'A_NEG',
        'B+': 'B_POS',
        'B-': 'B_NEG',
        'AB+': 'AB_POS',
        'AB-': 'AB_NEG',
      };
      if (mapping[data.bloodGroup]) {
        data.bloodGroup = mapping[data.bloodGroup];
      }
    }

    if (data.gender === '') {
      data.gender = null;
    }

    const { esicIpNumber, ...restData } = data;
    const encryptedData = encryptPayload(restData);

    const updated = await this.prisma.employee.update({
      where: { id: employeeId },
      data: encryptedData,
    });

    if (data.uanNumber !== undefined || esicIpNumber !== undefined) {
      try {
        let firstEst = await this.prisma.statutoryEstablishment.findFirst({
          where: { companyId: updated.companyId },
        });
        if (!firstEst) {
          firstEst = await this.prisma.statutoryEstablishment.create({
            data: {
              companyId: updated.companyId,
              name: 'Default Establishment',
              epfoEstablishmentCode: 'DEFAULT',
              esicEmployerCode: 'DEFAULT',
            },
          });
        }
        if (firstEst) {
          const existingProfile =
            await this.prisma.employeeStatutoryProfile.findFirst({
              where: { employeeId },
            });

          if (existingProfile) {
            await this.prisma.employeeStatutoryProfile.update({
              where: { id: existingProfile.id },
              data: {
                epfoUan:
                  data.uanNumber !== undefined
                    ? data.uanNumber
                    : existingProfile.epfoUan,
                esicIpNumber:
                  esicIpNumber !== undefined
                    ? esicIpNumber
                    : existingProfile.esicIpNumber,
              },
            });
          } else {
            await this.prisma.employeeStatutoryProfile.create({
              data: {
                employeeId,
                establishmentId: firstEst.id,
                epfoUan: data.uanNumber || null,
                esicIpNumber: esicIpNumber || null,
              },
            });
          }
        }
      } catch (err) {
        console.error('Failed to sync self statutory profile:', err);
      }
    }

    await this.auditService.logAction(
      updated.companyId,
      employeeId,
      'UPDATE',
      'Employee',
      employeeId,
      { info: 'Self Profile Update (fields modified)' },
      { info: 'Self Profile Update Complete' },
    );

    return decryptEmployee(updated);
  }

  /**
   * v3.16: dedicated profile-photo upload. Multer (ProfilePhotoFile
   * interceptor) has already validated image/* + 5MB and written the file
   * to uploads/profile-photos; persist the public /uploads URL on the
   * Employee and return it as { photoUrl }.
   */
  async updateMyPhoto(employeeId: string, file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No photo file uploaded');
    }
    const photoUrl = profilePhotoPublicUrl(file.filename);
    const updated = await this.prisma.employee.update({
      where: { id: employeeId },
      data: { profilePhoto: photoUrl },
      select: { id: true, companyId: true, profilePhoto: true },
    });

    await this.auditService
      .logAction(
        updated.companyId,
        employeeId,
        'UPDATE',
        'Employee',
        employeeId,
        { info: 'Profile photo updated' },
      )
      .catch(() => {});

    return { photoUrl };
  }

  /**
   * v3.32.1 — photo upload for ANY employee of the caller's company
   * (admin/HR flow; permission `employee.edit` enforced at the controller).
   */
  async updateEmployeePhotoById(
    companyId: string,
    employeeId: string,
    file: Express.Multer.File | undefined,
    actorId: string,
  ) {
    if (!file) {
      throw new BadRequestException('No photo file uploaded');
    }
    const target = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { id: true, companyId: true },
    });
    if (!target) {
      throw new NotFoundException('Employee not found in your organization');
    }
    const photoUrl = profilePhotoPublicUrl(file.filename);
    const updated = await this.prisma.employee.update({
      where: { id: employeeId },
      data: { profilePhoto: photoUrl },
      select: { id: true, companyId: true, profilePhoto: true },
    });

    await this.auditService
      .logAction(
        companyId,
        actorId,
        'UPDATE',
        'Employee',
        employeeId,
        { info: 'Profile photo updated by admin' },
      )
      .catch(() => {});

    return { photoUrl };
  }

  async getMyDevices(employeeId: string) {
    return this.prisma.employeeDevice.findMany({
      where: { employeeId },
      orderBy: { lastUsedAt: 'desc' },
    });
  }

  async registerMyDevice(
    employeeId: string,
    deviceName: string,
    deviceIdentifier: string,
  ) {
    // v3.38.0 FIX — the upsert was keyed on deviceIdentifier GLOBALLY, so
    // registering an identifier already owned by another employee (even in
    // another company) returned and updated THEIR device record. Scope the
    // lookup to this employee first.
    const existing = await this.prisma.employeeDevice.findFirst({
      where: { deviceIdentifier, employeeId },
    });
    if (existing) {
      return this.prisma.employeeDevice.update({
        where: { id: existing.id },
        data: { lastUsedAt: new Date(), deviceName },
      });
    }
    try {
      return await this.prisma.employeeDevice.create({
        data: {
          employeeId,
          deviceName,
          deviceIdentifier,
          status: 'APPROVED',
        },
      });
    } catch (err: any) {
      // deviceIdentifier is globally unique — owned by someone else
      if (err?.code === 'P2002') {
        throw new BadRequestException(
          'This device identifier is already registered.',
        );
      }
      throw err;
    }
  }

  async revokeMyDevice(employeeId: string, deviceId: string) {
    return this.prisma.employeeDevice.deleteMany({
      where: { id: deviceId, employeeId },
    });
  }

  async updateMyNotifications(employeeId: string, data: any) {
    delete data.id;
    delete data.employeeId;

    return this.prisma.notificationSettings.upsert({
      where: { employeeId },
      update: data,
      create: {
        employeeId,
        ...data,
      },
    });
  }

  // v3.18: self-service income-tax regime selection ("OLD" | "NEW") — the
  // payroll service reads Employee.taxRegime and passes it to
  // MonthlyTdsService.computeMonthlyTds() for the per-month payslip TDS.
  async updateMyTaxRegime(
    employeeId: string,
    data: { taxRegime: 'OLD' | 'NEW'; taxAge?: number | null },
  ) {
    const update: Record<string, unknown> = { taxRegime: data.taxRegime };
    if (data.taxAge !== undefined) update.taxAge = data.taxAge;

    return this.prisma.employee.update({
      where: { id: employeeId },
      data: update,
      select: {
        id: true,
        taxRegime: true,
        taxAge: true,
      },
    });
  }

  // ==========================================
  // EMPLOYEE LIFECYCLE & DETAILS
  // ==========================================

  // ==========================================
  // v3.38.0 — TENANT GUARD for employee-lifecycle subresources (contacts,
  // skills, history, exit, devices). These endpoints previously resolved
  // rows by employeeId ALONE: any authenticated user of ANY tenant could
  // read, write and delete another company's employee data, and /exit
  // could terminate a foreign employee. Self-service is allowed; touching
  // someone else requires an HR/Admin role.
  // ==========================================
  private async assertEmployeeInCompany(employeeId: string, companyId: string) {
    if (!employeeId) {
      throw new NotFoundException('Employee not found.');
    }
    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { id: true },
    });
    if (!emp) {
      throw new NotFoundException('Employee not found in your organisation.');
    }
    return emp;
  }

  private assertCanManageEmployee(
    employeeId: string,
    actorId?: string,
    actorRole?: string,
  ) {
    if (actorId === employeeId) return; // self-service
    const privileged =
      actorRole === 'SUPER_ADMIN' ||
      actorRole === 'OWNER' ||
      actorRole === 'HR_HEAD' ||
      actorRole === 'MANAGER';
    if (!privileged) {
      throw new ForbiddenException(
        'You can only manage your own profile sections.',
      );
    }
  }

  async getEmergencyContacts(employeeId: string, companyId: string) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    return this.prisma.emergencyContact.findMany({
      where: { employeeId },
      orderBy: { isPrimary: 'desc' },
    });
  }

  async addEmergencyContact(
    employeeId: string,
    companyId: string,
    data: {
      name: string;
      relationship: string;
      phone: string;
      email?: string;
      isPrimary?: boolean;
    },
    actorId?: string,
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    this.assertCanManageEmployee(employeeId, actorId, actorRole);
    return this.prisma.emergencyContact.create({
      data: { ...data, employeeId },
    });
  }

  async getSkills(employeeId: string, companyId: string) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    return this.prisma.employeeSkill.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addSkill(
    employeeId: string,
    companyId: string,
    data: { name: string; proficiencyLevel: string },
    actorId?: string,
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    this.assertCanManageEmployee(employeeId, actorId, actorRole);
    return this.prisma.employeeSkill.create({
      data: { ...data, employeeId },
    });
  }

  async getEmploymentHistory(employeeId: string, companyId: string) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    return this.prisma.employmentHistory.findMany({
      where: { employeeId },
      orderBy: { startDate: 'desc' },
    });
  }

  async addEmploymentHistory(
    employeeId: string,
    companyId: string,
    data: {
      companyName: string;
      jobTitle: string;
      startDate: Date;
      endDate?: Date;
      reasonForLeaving?: string;
    },
    actorId?: string,
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    this.assertCanManageEmployee(employeeId, actorId, actorRole);
    return this.prisma.employmentHistory.create({
      data: { ...data, employeeId },
    });
  }

  async processEmployeeExit(
    employeeId: string,
    companyId: string,
    data: { exitDate: Date; reason: string; notes?: string },
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    // v3.38.0 — terminating an employee is HR/Admin-only and never
    // self-service; previously ANY authenticated user of ANY tenant could
    // force-mark a foreign employee RESIGNED and disable their login.
    if (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(actorRole || '')) {
      throw new ForbiddenException(
        'Only HR/Admins can process an employee exit.',
      );
    }
    const [exit] = await this.prisma.$transaction([
      this.prisma.employeeExit.upsert({
        where: { employeeId },
        update: {
          exitDate: new Date(data.exitDate),
          reason: data.reason,
          exitInterviewNotes: data.notes,
        },
        create: {
          employeeId,
          exitDate: new Date(data.exitDate),
          reason: data.reason,
          exitInterviewNotes: data.notes,
        },
      }),
      // SOFT-DELETE: also mark the employment record offboarded and
      // deactivate the unified login user (kept for super-admin visibility).
      this.prisma.employee.update({
        where: { id: employeeId },
        data: { employmentStatus: 'RESIGNED' },
      }),
      this.prisma.user.updateMany({
        where: { employeeId },
        data: { isActive: false },
      }),
    ]);
    return exit;
  }

  async findEmployeeById(companyId: string, employeeId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      include: {
        skills: true,
        emergencyContacts: true,
        employmentHistory: { orderBy: { startDate: 'desc' } },
        exitRecord: true,
        credentials: true,
        designation: true,
        department: true,
        reportingManager: true,
        statutoryProfiles: {
          include: {
            establishment: true,
          },
        },
        // v3.10.0: employment-profile summary inputs (gross/net salary,
        // loans, expenses) — the CEO's 20-point employee profile card.
        salaryStructure: true,
        payrollRecords: {
          orderBy: [{ year: 'desc' }, { month: 'desc' }],
          take: 1,
          select: {
            month: true,
            year: true,
            basicPay: true,
            allowances: true,
            deductions: true,
            presentDays: true,
            unpaidLeaves: true,
          },
        },
        employeeLoans: {
          select: {
            id: true,
            type: true,
            principalAmount: true,
            monthlyEmi: true,
            remainingBalance: true,
            status: true,
            disbursedDate: true,
          },
        },
        expenseClaims: {
          select: { id: true, title: true, amount: true, status: true, expenseDate: true },
        },
      },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your workspace');
    }
    const decrypted = decryptEmployee(employee);
    const activeStat = employee.statutoryProfiles?.[0];

    // Employment profile summary — gross/net from the latest payroll run (the
    // numbers actually paid), falling back to the configured salary structure
    // when payroll hasn't run yet.
    const latestPayroll: any = decrypted.payrollRecords?.[0] || null;
    const activeLoans = (decrypted.employeeLoans || []).filter(
      (l: any) => l.status === 'ACTIVE',
    );
    const structureGross = decrypted.salaryStructure
      ? (decrypted.salaryStructure.basicSalary || 0) +
        (decrypted.salaryStructure.hra || 0) +
        (decrypted.salaryStructure.otherAllowances || 0) +
        (decrypted.salaryStructure.conveyanceAllowance || 0) +
        (decrypted.salaryStructure.medicalAllowance || 0) +
        (decrypted.salaryStructure.specialAllowance || 0)
      : null;
    const employmentProfile = {
      grossSalary: latestPayroll
        ? latestPayroll.basicPay + latestPayroll.allowances
        : structureGross,
      netSalary: latestPayroll
        ? latestPayroll.basicPay +
          latestPayroll.allowances -
          latestPayroll.deductions
        : null,
      salaryPeriod: latestPayroll
        ? `${String(latestPayroll.month).padStart(2, '0')}/${latestPayroll.year}`
        : null,
      loansAvailed: (decrypted.employeeLoans || []).length,
      activeLoans: activeLoans.length,
      loanOutstanding: activeLoans.reduce(
        (s: number, l: any) => s + (l.remainingBalance || 0),
        0,
      ),
      loanMonthlyDeduction: activeLoans.reduce(
        (s: number, l: any) => s + (l.monthlyEmi || 0),
        0,
      ),
      expensesRaised: (decrypted.expenseClaims || []).length,
      expensesTotal: (decrypted.expenseClaims || []).reduce(
        (s: number, e: any) => s + (e.amount || 0),
        0,
      ),
    };

    return {
      ...decrypted,
      employmentProfile,
      uanNumber: decrypted.uanNumber || activeStat?.epfoUan || null,
      esicIpNumber: activeStat?.esicIpNumber || null,
      establishmentId: activeStat?.establishmentId || null,
    };
  }

  async resendInvite(companyId: string, employeeId: string, actorId?: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your workspace.');
    }
    if (employee.employmentStatus !== 'INVITED') {
      throw new ConflictException(
        'Invitation can only be resent to employees with INVITED status.',
      );
    }
    if (!employee.email) {
      throw new ConflictException(
        'This employee has no email on file — issue login credentials via Login Access instead.',
      );
    }

    const rawInviteToken = randomBytes(32).toString('hex');
    const inviteToken = createHash('sha256')
      .update(rawInviteToken)
      .digest('hex');

    await this.prisma.employee.update({
      where: { id: employeeId },
      data: {
        inviteToken,
        resetPasswordExpires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    const magicLink = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/set-password?token=${rawInviteToken}`;
    const fromEmail =
      process.env.RESEND_FROM_EMAIL ||
      process.env.SENDER_EMAIL ||
      'GlobizHR <onboarding@resend.dev>';

    try {
      await this.resend.emails.send({
        from: fromEmail,
        to: employee.email,
        subject: 'Reminder: Welcome to the Team! Set your password',
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #10b981;">Invitation Reminder for ${employee.firstName}!</h2>
            <p>You have been invited to join your company's HRMS workspace.</p>
            <p>Please click the link below to set your permanent password and start onboarding:</p>
            <a href="${magicLink}" style="display: inline-block; padding: 12px 24px; margin-top: 15px; background-color: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: bold;">Set Password & Start Onboarding</a>
            <p style="margin-top: 30px; font-size: 12px; color: #888;">This invite link is valid for 7 days.</p>
          </div>
        `,
      });
    } catch (err) {
      console.error('Failed to resend invite email:', err);
    }

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'Employee',
      employeeId,
      null,
      { action: 'RESEND_INVITATION', email: employee.email },
    );

    return {
      success: true,
      message: `Invitation email resent successfully to ${employee.email}`,
    };
  }

  async removeSkill(
    employeeId: string,
    companyId: string,
    skillId: string,
    actorId?: string,
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    this.assertCanManageEmployee(employeeId, actorId, actorRole);
    const skill = await this.prisma.employeeSkill.findFirst({
      where: { id: skillId, employeeId },
    });
    if (!skill)
      throw new NotFoundException('Skill not found for this employee');

    return this.prisma.employeeSkill.delete({ where: { id: skillId } });
  }

  async removeEmergencyContact(
    employeeId: string,
    companyId: string,
    contactId: string,
    actorId?: string,
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    this.assertCanManageEmployee(employeeId, actorId, actorRole);
    const contact = await this.prisma.emergencyContact.findFirst({
      where: { id: contactId, employeeId },
    });
    if (!contact) throw new NotFoundException('Emergency contact not found');

    return this.prisma.emergencyContact.delete({ where: { id: contactId } });
  }

  async removeEmploymentHistory(
    employeeId: string,
    companyId: string,
    historyId: string,
    actorId?: string,
    actorRole?: string,
  ) {
    await this.assertEmployeeInCompany(employeeId, companyId);
    this.assertCanManageEmployee(employeeId, actorId, actorRole);
    const history = await this.prisma.employmentHistory.findFirst({
      where: { id: historyId, employeeId },
    });
    if (!history)
      throw new NotFoundException('Employment history record not found');

    return this.prisma.employmentHistory.delete({ where: { id: historyId } });
  }

  // ==========================================
  // ORG CHART & REPORTING HIERARCHY
  // ==========================================
  async getOrgChart(companyId: string, branchId?: string) {
    // v3.9.8: optional branch scoping — when a branch is selected in the
    // navbar, the chart shows ONLY that branch's people (roots become the
    // members whose reporting manager is outside the branch).
    // v3.35.2 fix — match on the branch DIRECTLY assigned to the employee
    // OR inherited via the department (same OR-pattern as reports.service
    // and branchScopeChunk). The old one-sided `department: { branchId }`
    // dropped employees without a department and emptied the chart
    // ("zero departments") for branches where departments were assigned
    // directly instead of via department.
    const where: any = { companyId, employmentStatus: 'ACTIVE' };
    if (branchId) {
      where.OR = [{ branchId }, { department: { branchId } }];
    }
    const employees = await this.prisma.employee.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        profilePhoto: true,
        employeeCode: true,
        reportingManagerId: true,
        department: { select: { id: true, name: true } },
        designation: { select: { id: true, name: true, color: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const empMap = new Map<string, any>();
    const childrenMap = new Map<string, string[]>();

    employees.forEach((emp) => {
      empMap.set(emp.id, emp);
      childrenMap.set(emp.id, []);
    });

    const rootIds: string[] = [];

    employees.forEach((emp) => {
      if (emp.reportingManagerId && empMap.has(emp.reportingManagerId)) {
        childrenMap.get(emp.reportingManagerId)!.push(emp.id);
      } else {
        rootIds.push(emp.id);
      }
    });

    const buildNode = (id: string, depth = 1): any => {
      const emp = empMap.get(id);
      const childIds = childrenMap.get(id) || [];
      const children = childIds.map((cid) => buildNode(cid, depth + 1));
      const totalSubordinates = children.reduce(
        (sum: number, c: any) => sum + 1 + c.totalSubordinatesCount,
        0,
      );

      return {
        id: emp.id,
        employeeCode: emp.employeeCode,
        name: (emp.firstName + ' ' + emp.lastName).trim(),
        email: emp.email,
        role: emp.role,
        profilePhoto: emp.profilePhoto,
        department: emp.department?.name || null,
        designation: emp.designation?.name || null,
        designationColor: emp.designation?.color || null,
        depth,
        directReportsCount: childIds.length,
        totalSubordinatesCount: totalSubordinates,
        children,
      };
    };

    const tree = rootIds.map((rid) => buildNode(rid, 1));
    return {
      roots: tree,
      totalEmployees: employees.length,
    };
  }

  // ==========================================
  // COMPLIANCE: GDPR / DPDP DATA PORTABILITY
  // ==========================================
  async exportEmployeeData(companyId: string, employeeId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      include: {
        department: true,
        designation: true,
        emergencyContacts: true,
        skills: true,
        employmentHistory: true,
        devices: true,
        notificationSettings: true,
        leaveRequests: { take: 50, orderBy: { createdAt: 'desc' } },
        attendances: { take: 60, orderBy: { date: 'desc' } },
        payrollRecords: { take: 24, orderBy: { createdAt: 'desc' } },
        documents: true,
        exitRecord: true,
      },
    });

    if (!employee)
      throw new NotFoundException('Employee not found in your workspace');

    const decrypted = decryptEmployee(employee);
    delete (decrypted as any).password;
    delete (decrypted as any).inviteToken;
    delete (decrypted as any).resetPasswordToken;

    return {
      exportedAt: new Date().toISOString(),
      complianceStandard: 'GDPR_Article_15 / DPDP_Right_to_Access',
      subject: decrypted,
    };
  }

  // ==========================================
  // COMPLIANCE: RIGHT TO ERASURE (ANONYMIZATION)
  // ==========================================
  async anonymizeEmployee(
    companyId: string,
    employeeId: string,
    actorId: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
    });
    if (!employee)
      throw new NotFoundException('Employee not found in your workspace');

    const anonHash = createHash('sha256')
      .update(employee.id + Date.now().toString())
      .digest('hex')
      .substring(0, 10);
    const anonymizedEmail = 'erased.' + anonHash + '@anonymized.internal';

    await this.prisma.employee.update({
      where: { id: employeeId },
      data: {
        firstName: 'Anonymized',
        lastName: 'Individual',
        email: anonymizedEmail,
        phone: null,
        profilePhoto: null,
        employmentStatus: 'TERMINATED',
        bankName: null,
        accountNumber: null,
        ifscCode: null,
        panNumber: null,
        nationalId: null,
        pfAccountNumber: null,
        uanNumber: null,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'Employee',
      employeeId,
      null,
      { action: 'DPDP_GDPR_RIGHT_TO_ERASURE', originalEmailHash: anonHash },
    );

    return {
      success: true,
      message:
        'Employee personal data permanently anonymized in compliance with DPDP/GDPR.',
    };
  }

  // ==========================================
  // BULK EMPLOYEE CSV / EXCEL IMPORT
  // ==========================================

  // Parses the flexible joining-date formats accepted by the import template:
  // YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY (ambiguous slash/dash dates read
  // day-first) and Excel serial day numbers. Returns null when the value is
  // not a real calendar date (e.g. 31-02-2026).
  private parseFlexibleDate(value: string): Date | null {
    const raw = value?.trim();
    if (!raw) return null;

    // Excel serial day number (raw:false usually yields strings, but numeric
    // cells in .csv files still arrive as bare digits). An 8-digit run is read
    // as YYYYMMDD first.
    if (/^\d+$/.test(raw)) {
      if (raw.length === 8) {
        return this.buildUtcDate(
          Number(raw.slice(0, 4)),
          Number(raw.slice(4, 6)),
          Number(raw.slice(6, 8)),
        );
      }
      const serial = Number(raw);
      if (serial >= 1000 && serial <= 2958465) {
        return new Date(Math.round((serial - 25569) * 86400 * 1000));
      }
      return null;
    }

    // ISO first: YYYY-MM-DD
    let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) {
      return this.buildUtcDate(Number(m[1]), Number(m[2]), Number(m[3]));
    }

    // DD-MM-YYYY / DD/MM/YYYY — ambiguous cases prefer DD/MM per the template
    m = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) {
      return this.buildUtcDate(Number(m[3]), Number(m[2]), Number(m[1]));
    }

    return null;
  }

  private buildUtcDate(
    year: number,
    month: number,
    day: number,
  ): Date | null {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return date;
  }

  async bulkImportEmployees(
    companyId: string,
    employees: BulkImportEmployeeRowDto[],
    actorId?: string,
    options?: { salaryBasis?: string },
  ) {
    if (!employees || employees.length === 0) {
      return {
        success: true,
        totalProcessed: 0,
        importedCount: 0,
        skippedCount: 0,
        imported: [],
        skipped: [],
      };
    }

    // Subscription enforcement: total seats (freemium cap / plan / hard cap)
    await this.limits.assertCanAddUsers(companyId, employees.length);

    // Freemium business-email policy per row
    for (const row of employees) {
      if (row.email?.trim()) {
        await this.limits.assertEmailAllowedForOrg(companyId, row.email.trim());
      }
    }

    // 1. Fetch tenant departments and designations for auto-matching
    const companyDepts = await this.prisma.department.findMany({
      where: { companyId },
    });
    const deptMap = new Map<string, { id: string; branchId: string | null }>();
    companyDepts.forEach((d) => {
      deptMap.set(d.name.trim().toLowerCase(), {
        id: d.id,
        branchId: d.branchId,
      });
    });

    // v3.22: branch resolution — each row's branch is matched by name first,
    // then falls back to the matched department's branch.
    const companyBranches = await this.prisma.branch.findMany({
      where: { companyId },
    });
    const branchMap = new Map<string, string>();
    companyBranches.forEach((b) => {
      branchMap.set(b.name.trim().toLowerCase(), b.id);
    });

    const companyDesignations = await this.prisma.designation.findMany({
      where: { companyId },
    });
    const desigMap = new Map<string, string>();
    companyDesignations.forEach((d) => {
      desigMap.set(d.name.trim().toLowerCase(), d.id);
    });

    // 2. Filter & normalize incoming rows
    const seenEmailsInBatch = new Set<string>();
    const seenCodesInBatch = new Set<string>();
    const candidates: BulkImportEmployeeRowDto[] = [];
    const skipped: Array<{ email: string; reason: string }> = [];
    let placeholderSeq = 1;

    for (const row of employees) {
      // v3.24.0 — rows without a valid email are NO LONGER skipped: a unique
      // @noemail.local placeholder is minted so the row still imports with an
      // auto-generated Employee ID. Placeholder rows skip the invite email.
      const slugBase = (row.firstName || 'employee').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'employee';
      let email = row.email?.trim().toLowerCase();
      if (!email || !email.includes('@')) {
        email = `noemail.${slugBase}.${placeholderSeq++}@noemail.local`;
        while (seenEmailsInBatch.has(email)) {
          email = `noemail.${slugBase}.${placeholderSeq++}@noemail.local`;
        }
        row.email = email;
      }
      if (seenEmailsInBatch.has(email)) {
        skipped.push({
          email,
          reason: 'Duplicate email within the same import file',
        });
        continue;
      }
      seenEmailsInBatch.add(email);
      candidates.push({
        ...row,
        email,
      });
    }

    // 3. Batch check for already existing employees in DB
    const candidateEmails = candidates.map((c) => c.email as string);
    const existingEmployees = await this.prisma.employee.findMany({
      where: {
        email: { in: candidateEmails },
      },
      select: { email: true },
    });
    const existingEmailSet = new Set(
      existingEmployees.map((e) => (e.email ?? '').toLowerCase()),
    );

    // 4. Process each non-duplicate employee
    const imported: Array<{
      id: string;
      email: string;
      name: string;
      warnings: string[];
    }> = [];
    const tempPasswordHash = await bcrypt.hash(
      randomBytes(32).toString('hex'),
      10,
    );

    const defaultTasks = [
      {
        title: 'Complete Profile & Contact Details',
        description:
          'Provide your personal phone number, blood group, emergency contacts and address.',
        requiredForActivation: true,
      },
      {
        title: 'Digital Offer Letter Acceptance',
        description:
          'Read, acknowledge, and digitally accept the employment offer terms.',
        requiredForActivation: true,
      },
      {
        title: 'Upload KYC & Identity Documents',
        description:
          'Submit government-issued ID (Aadhaar / National ID / Passport) and PAN card.',
        requiredForActivation: true,
      },
      {
        title: 'Bank & Statutory Details Submission',
        description:
          'Provide bank account, IFSC, and PF/UAN details for automated payroll processing.',
        requiredForActivation: true,
      },
      {
        title: 'Company Policy & Security Orientation',
        description:
          'Review the Employee Handbook, code of conduct, and workplace guidelines.',
        requiredForActivation: false,
      },
    ];

    const fromEmail =
      process.env.RESEND_FROM_EMAIL ||
      process.env.SENDER_EMAIL ||
      'GlobizHR <onboarding@resend.dev>';
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

    for (const row of candidates) {
      if (existingEmailSet.has(row.email as string)) {
        skipped.push({
          email: row.email as string,
          reason: 'An employee with this email already exists in the system',
        });
        continue;
      }

      // Department & Designation matching
      let departmentId: string | null = null;
      let departmentBranchId: string | null = null;
      if (row.department) {
        const dept =
          deptMap.get(row.department.trim().toLowerCase()) || null;
        departmentId = dept?.id || null;
        departmentBranchId = dept?.branchId || null;
      }

      let designationId: string | null = null;
      if (row.designation) {
        designationId =
          desigMap.get(row.designation.trim().toLowerCase()) || null;
      }

      // v3.22: per-row warnings returned alongside the import result
      const rowWarnings: string[] = [];
      if (row.email?.endsWith('@noemail.local')) {
        rowWarnings.push(
          'No email in file — placeholder email assigned and invite email not sent; Employee ID auto-generated',
        );
      }

      // Branch resolution: file value (case-insensitive trimmed name) →
      // matched department's branch → null. Unknown names produce a warning.
      let branchId: string | null = null;
      const requestedBranch = row.branch?.trim();
      if (requestedBranch) {
        branchId = branchMap.get(requestedBranch.toLowerCase()) || null;
        if (!branchId) {
          rowWarnings.push(`Branch '${requestedBranch}' not found`);
        }
      }
      if (!branchId && departmentBranchId) {
        branchId = departmentBranchId;
      }

      // Employee ID: honoured when unique (within the file and across the
      // whole table — employeeCode has a global @unique); duplicates fall
      // back to blank so onboarding keeps generating one.
      let employeeCode: string | null = null;
      const requestedCode = row.employeeCode?.trim();
      if (requestedCode) {
        if (seenCodesInBatch.has(requestedCode.toLowerCase())) {
          rowWarnings.push(
            `Employee ID '${requestedCode}' is duplicated in the import file — left blank`,
          );
        } else {
          const codeOwner = await this.prisma.employee.findFirst({
            where: { employeeCode: requestedCode },
            select: { id: true },
          });
          if (codeOwner) {
            rowWarnings.push(
              `Employee ID '${requestedCode}' is already in use — left blank`,
            );
          } else {
            employeeCode = requestedCode;
            seenCodesInBatch.add(requestedCode.toLowerCase());
          }
        }
      }

      // Joining date: YYYY-MM-DD / DD-MM-YYYY / DD/MM/YYYY (day first) /
      // Excel serial numbers. Invalid → today with a warning; absent → the
      // DB default (now()).
      let joiningDate: Date | undefined;
      const rawJoining = row.joiningDate?.trim();
      if (rawJoining) {
        const parsed = this.parseFlexibleDate(rawJoining);
        if (parsed) {
          joiningDate = parsed;
        } else {
          rowWarnings.push(
            `Could not parse joining date '${rawJoining}' — used today's date instead`,
          );
          joiningDate = new Date();
        }
      }

      // Gender: MALE / FEMALE / OTHER (case-insensitive, M/F/O shorthand)
      let gender: any = null;
      const rawGender = row.gender?.trim();
      if (rawGender) {
        const g = rawGender.toUpperCase().replace(/\s+/g, '_');
        if (['MALE', 'M'].includes(g)) {
          gender = 'MALE';
        } else if (['FEMALE', 'F'].includes(g)) {
          gender = 'FEMALE';
        } else if (
          ['OTHER', 'OTHERS', 'O', 'NON_BINARY', 'NONBINARY'].includes(g)
        ) {
          gender = 'OTHER';
        } else {
          rowWarnings.push(
            `Gender '${rawGender}' not recognised — left blank`,
          );
        }
      }

      // v3.23.0 — employment type is now a real field on Employee
      // (FULL_TIME / PART_TIME / INTERN / CONTRACT). Template vocabulary
      // (PERMANENT / PROBATIONARY / FREELANCER…) maps onto it; unknown values
      // still only produce a warning instead of blocking the row.
      let employmentTypeValue: any = null;
      const rawEmploymentType = row.employmentType?.trim();
      if (rawEmploymentType) {
        const t = rawEmploymentType.toUpperCase().replace(/[\s-]+/g, '_');
        if (['FULL_TIME', 'FULL TIME', 'PERMANENT', 'REGULAR'].includes(t) || rawEmploymentType.toUpperCase() === 'FULL_TIME') {
          employmentTypeValue = 'FULL_TIME';
        } else if (['PART_TIME', 'PART TIME'].includes(t)) {
          employmentTypeValue = 'PART_TIME';
        } else if (['INTERN', 'TRAINEE', 'APPRENTICE'].includes(t)) {
          employmentTypeValue = 'INTERN';
        } else if (['CONTRACT', 'CONTRACTUAL', 'FREELANCER', 'CONSULTANT'].includes(t)) {
          employmentTypeValue = 'CONTRACT';
        } else {
          rowWarnings.push(
            `Employment type '${rawEmploymentType}' not recognised — stored as FULL_TIME`,
          );
        }
      }

      // v3.23.0 — probation length (months) from the advanced columns
      let probationMonths: number | undefined;
      const rawProbation = row.probationMonths?.trim();
      if (rawProbation) {
        const n = parseInt(rawProbation, 10);
        if (!isNaN(n) && n >= 0 && n <= 36) {
          probationMonths = n;
        } else {
          rowWarnings.push(
            `Probation months '${rawProbation}' not valid (0-36) — default 3 used`,
          );
        }
      }

      // Role sanitization (super admins cannot be assigned via bulk import)
      let assignedRole: any = 'EMPLOYEE';
      if (row.role) {
        const upper = row.role.toUpperCase().replace(/\s+/g, '_');
        // v3.35.0 — ACCOUNTANT is assignable (finance staff system role)
        if (['HR_HEAD', 'MANAGER', 'EMPLOYEE', 'ACCOUNTANT'].includes(upper)) {
          assignedRole = upper;
        }
      }

      const rawInviteToken = randomBytes(32).toString('hex');
      const inviteToken = createHash('sha256')
        .update(rawInviteToken)
        .digest('hex');

      // v3.32.1 — accept a single "Full Name" column: split into first/last
      // (first token → first name, remainder → last name) when the explicit
      // columns are missing. Honorifics/suffixes stripped.
      let rowFirstName = row.firstName?.trim() || '';
      let rowLastName = row.lastName?.trim() || '';
      if ((!rowFirstName || !rowLastName) && row.fullName?.trim()) {
        const tokens = row.fullName
          .trim()
          .replace(/\s+/g, ' ')
          .replace(/^(mr|mrs|ms|miss|dr|er|prof|rev|shri|smt)\.?\s+/i, '')
          .replace(/\s+(jr|sr|ii|iii|iv|phd)\.?$/i, '')
          .split(' ')
          .filter(Boolean);
        if (tokens.length === 1) {
          if (!rowFirstName) rowFirstName = tokens[0];
        } else if (tokens.length > 1) {
          if (!rowFirstName) rowFirstName = tokens[0];
          if (!rowLastName) rowLastName = tokens.slice(1).join(' ');
        }
      }
      const firstName =
        rowFirstName ||
        (row.email && !row.email.endsWith('@noemail.local')
          ? row.email.split('@')[0]
          : '') ||
        'Team';
      const lastName = rowLastName || 'Member';

      try {
        const createdEmp = await this.prisma.employee.create({
          data: {
            companyId,
            firstName,
            lastName,
            email: row.email,
            phone: row.phone?.trim() || null,
            password: tempPasswordHash,
            role: assignedRole,
            employeeCode,
            employmentStatus: 'INVITED',
            departmentId,
            designationId,
            branchId,
            ...(joiningDate ? { joiningDate } : {}),
            ...(gender ? { gender } : {}),
            // v3.23.0 — journey + statutory columns from the advanced import
            ...(employmentTypeValue ? { employmentType: employmentTypeValue } : {}),
            ...(probationMonths !== undefined ? { probationMonths } : {}),
            ...(row.uanNumber?.trim() ? { uanNumber: row.uanNumber.trim() } : {}),
            ...(row.pfAccountNumber?.trim()
              ? { pfAccountNumber: row.pfAccountNumber.trim() }
              : {}),
            inviteToken,
            resetPasswordExpires: new Date(
              Date.now() + 7 * 24 * 60 * 60 * 1000,
            ),
          },
        });

        // v3.24.0 — Employee ID is generated AT IMPORT (not deferred to
        // onboarding completion) so every imported employee is immediately
        // identifiable; per-branch templates apply via branchId.
        if (!employeeCode) {
          try {
            const generatedCode = await generateDepartmentScopedEmployeeCode({
              prisma: this.prisma,
              companyId,
              departmentId,
              branchId,
              excludeEmployeeId: createdEmp.id,
            });
            await this.prisma.employee.update({
              where: { id: createdEmp.id },
              data: { employeeCode: generatedCode },
            });
            createdEmp.employeeCode = generatedCode;
          } catch (codeErr) {
            console.error('Employee ID generation failed on import:', codeErr);
          }
        }

        // v3.23.0 — salary import: the quoted figure becomes a full
        // SalaryStructure using the Register-of-Wages component split
        // (Basic 50% · DA 20% · HRA 10% · Other remainder · PF/PT statutory).
        const importBasis = (
          row.salaryBasis?.trim()?.toUpperCase() ||
          options?.salaryBasis?.toUpperCase() ||
          'GROSS'
        ) as 'GROSS' | 'BASIC' | 'CTC_ANNUAL' | 'NONE';
        const rawSalary = row.salary?.trim();
        if (rawSalary && importBasis !== 'NONE') {
          const amount = Number(rawSalary.replace(/[₹,\s]/g, ''));
          if (!isNaN(amount) && amount > 0) {
            try {
              const components = deriveSalaryComponents(amount, importBasis);
              await this.prisma.salaryStructure.create({
                data: {
                  employeeId: createdEmp.id,
                  effectiveDate: joiningDate ?? new Date(),
                  ...components,
                },
              });
              rowWarnings.push(
                `Salary ₹${amount.toLocaleString('en-IN')} imported as ${importBasis} → Basic ₹${components.basicSalary.toLocaleString('en-IN')} · DA ₹${components.dearnessAllowance.toLocaleString('en-IN')} · HRA ₹${components.hra.toLocaleString('en-IN')} · PF ₹${components.pfContribution.toLocaleString('en-IN')}/mo`,
              );
            } catch (salErr: any) {
              console.error('Salary structure creation failed on import:', salErr);
              rowWarnings.push(
                'Salary could not be saved as a structure — assign one from the employees page',
              );
            }
          } else {
            rowWarnings.push(`Salary '${rawSalary}' not recognised — skipped`);
          }
        }

        // Initialize Onboarding Case & standard checklist tasks
        try {
          const newCase = await this.prisma.onboardingCase.create({
            data: {
              companyId,
              employeeId: createdEmp.id,
              status: 'INVITED',
              offerSigned: false,
              bgvStatus: 'PENDING',
            },
          });

          for (const t of defaultTasks) {
            await this.prisma.task.create({
              data: {
                companyId,
                employeeId: createdEmp.id,
                onboardingCaseId: newCase.id,
                title: t.title,
                description: t.description,
                source: 'TEMPLATE',
                requiredForActivation: t.requiredForActivation,
                status: 'PENDING',
              },
            });
          }
        } catch (caseErr) {
          console.error(
            'Failed to initialize onboarding case for bulk import:',
            caseErr,
          );
        }

        // Send invite email asynchronously via Resend — skipped for
        // placeholder-email rows (v3.24.0): there is nowhere to deliver it.
        const sendInviteEmail = !(row.email ?? '').endsWith('@noemail.local');
        const magicLink = `${frontendUrl}/set-password?token=${rawInviteToken}`;
        if (sendInviteEmail) try {
          await this.resend.emails.send({
            from: fromEmail,
            to: row.email as string,
            subject: 'Welcome to the Team! Set your password',
            html: `
              <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #10b981;">Welcome to GlobizHR, ${firstName}!</h2>
                <p>You have been invited to join your company's HRMS workspace.</p>
                <p>Your official Employee ID will be generated upon completion and verification of your onboarding checklist.</p>
                <p>Please click the secure link below to set your permanent password and complete your onboarding.</p>
                <a href="${magicLink}" style="display: inline-block; padding: 12px 24px; margin-top: 15px; background-color: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: bold;">Set Password & Start Onboarding</a>
                <p style="margin-top: 30px; font-size: 12px; color: #888;">If you didn't expect this invitation, you can safely ignore this email.</p>
              </div>
            `,
          });
        } catch (emailErr) {
          console.error(
            `Failed to send bulk invite email to ${row.email}:`,
            emailErr,
          );
        }

        // Audit log
        await this.auditService.logAction(
          companyId,
          actorId || null,
          'CREATE',
          'Employee',
          createdEmp.id,
          null,
          { action: 'BULK_IMPORT_INVITE', email: createdEmp.email },
        );

        imported.push({
          id: createdEmp.id,
          email: createdEmp.email ?? '',
          name: `${firstName} ${lastName}`,
          warnings: rowWarnings,
        });
      } catch (err: any) {
        console.error(`Error importing employee ${row.email}:`, err);
        skipped.push({
          email: (row.email ?? '') as string,
          reason: err.message || 'Database error during employee creation',
        });
      }
    }

    // Bill the seats actually created on an annual prorated basis
    if (imported.length > 0) {
      await this.limits.chargeNewSeats(companyId, imported.length);
    }

    return {
      success: true,
      totalProcessed: employees.length,
      importedCount: imported.length,
      skippedCount: skipped.length,
      imported,
      skipped,
    };
  }
}
