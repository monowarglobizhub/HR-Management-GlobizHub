import {
  Injectable,
  ConflictException,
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

    return this.prisma.employee.findMany({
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
    ]) {
      if ((restDto as any)[f] !== undefined) {
        (restDto as any)[f] = (restDto as any)[f]
          ? new Date((restDto as any)[f])
          : null;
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
    return this.prisma.employeeDevice.upsert({
      where: { deviceIdentifier },
      update: { lastUsedAt: new Date(), deviceName },
      create: {
        employeeId,
        deviceName,
        deviceIdentifier,
        status: 'APPROVED',
      },
    });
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

  async getEmergencyContacts(employeeId: string) {
    return this.prisma.emergencyContact.findMany({
      where: { employeeId },
      orderBy: { isPrimary: 'desc' },
    });
  }

  async addEmergencyContact(
    employeeId: string,
    data: {
      name: string;
      relationship: string;
      phone: string;
      email?: string;
      isPrimary?: boolean;
    },
  ) {
    return this.prisma.emergencyContact.create({
      data: { ...data, employeeId },
    });
  }

  async getSkills(employeeId: string) {
    return this.prisma.employeeSkill.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addSkill(
    employeeId: string,
    data: { name: string; proficiencyLevel: string },
  ) {
    return this.prisma.employeeSkill.create({
      data: { ...data, employeeId },
    });
  }

  async getEmploymentHistory(employeeId: string) {
    return this.prisma.employmentHistory.findMany({
      where: { employeeId },
      orderBy: { startDate: 'desc' },
    });
  }

  async addEmploymentHistory(
    employeeId: string,
    data: {
      companyName: string;
      jobTitle: string;
      startDate: Date;
      endDate?: Date;
      reasonForLeaving?: string;
    },
  ) {
    return this.prisma.employmentHistory.create({
      data: { ...data, employeeId },
    });
  }

  async processEmployeeExit(
    employeeId: string,
    data: { exitDate: Date; reason: string; notes?: string },
  ) {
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

  async removeSkill(employeeId: string, skillId: string) {
    const skill = await this.prisma.employeeSkill.findFirst({
      where: { id: skillId, employeeId },
    });
    if (!skill)
      throw new NotFoundException('Skill not found for this employee');

    return this.prisma.employeeSkill.delete({ where: { id: skillId } });
  }

  async removeEmergencyContact(employeeId: string, contactId: string) {
    const contact = await this.prisma.emergencyContact.findFirst({
      where: { id: contactId, employeeId },
    });
    if (!contact) throw new NotFoundException('Emergency contact not found');

    return this.prisma.emergencyContact.delete({ where: { id: contactId } });
  }

  async removeEmploymentHistory(employeeId: string, historyId: string) {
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
    const where: any = { companyId, employmentStatus: 'ACTIVE' };
    if (branchId) {
      where.department = { branchId };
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
  async bulkImportEmployees(
    companyId: string,
    employees: BulkImportEmployeeRowDto[],
    actorId?: string,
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
    const deptMap = new Map<string, string>();
    companyDepts.forEach((d) => {
      deptMap.set(d.name.trim().toLowerCase(), d.id);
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
    const candidates: BulkImportEmployeeRowDto[] = [];
    const skipped: Array<{ email: string; reason: string }> = [];

    for (const row of employees) {
      const email = row.email?.trim().toLowerCase();
      if (!email || !email.includes('@')) {
        skipped.push({
          email: row.email || 'N/A',
          reason: 'Invalid or missing email address',
        });
        continue;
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
    const candidateEmails = candidates.map((c) => c.email);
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
    const imported: Array<{ id: string; email: string; name: string }> = [];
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
      if (existingEmailSet.has(row.email)) {
        skipped.push({
          email: row.email,
          reason: 'An employee with this email already exists in the system',
        });
        continue;
      }

      // Department & Designation matching
      let departmentId: string | null = null;
      if (row.department) {
        departmentId = deptMap.get(row.department.trim().toLowerCase()) || null;
      }

      let designationId: string | null = null;
      if (row.designation) {
        designationId =
          desigMap.get(row.designation.trim().toLowerCase()) || null;
      }

      // Role sanitization (super admins cannot be assigned via bulk import)
      let assignedRole: any = 'EMPLOYEE';
      if (row.role) {
        const upper = row.role.toUpperCase().replace(/\s+/g, '_');
        if (['HR_HEAD', 'MANAGER', 'EMPLOYEE'].includes(upper)) {
          assignedRole = upper;
        }
      }

      const rawInviteToken = randomBytes(32).toString('hex');
      const inviteToken = createHash('sha256')
        .update(rawInviteToken)
        .digest('hex');

      const firstName =
        row.firstName?.trim() || row.email.split('@')[0] || 'Team';
      const lastName = row.lastName?.trim() || 'Member';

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
            employeeCode: null,
            employmentStatus: 'INVITED',
            departmentId,
            designationId,
            inviteToken,
            resetPasswordExpires: new Date(
              Date.now() + 7 * 24 * 60 * 60 * 1000,
            ),
          },
        });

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

        // Send invite email asynchronously via Resend
        const magicLink = `${frontendUrl}/set-password?token=${rawInviteToken}`;
        try {
          await this.resend.emails.send({
            from: fromEmail,
            to: row.email,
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
        });
      } catch (err: any) {
        console.error(`Error importing employee ${row.email}:`, err);
        skipped.push({
          email: row.email,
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
