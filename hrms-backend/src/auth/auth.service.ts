// src/auth/auth.service.ts
import {
  Injectable,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccessGrantsService } from '../access-grants/access-grants.service';
import { seedHolidaysForCompany } from '../common/indian-holidays';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { RegisterWizardDto } from './dto/register-wizard.dto';
import { RegisterBasicDto, CompleteOnboardingDto } from './dto/register-basic.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { detectTimeFormat } from '../common/utils/time-format.util';
import { ChangePasswordDto } from './dto/change-password.dto';
import * as crypto from 'crypto';
import { EmailService } from '../email/email.service';
import { decrypt } from '../common/utils/encryption.util';
import { PlatformSettingsService } from '../platform/settings/platform-settings.service';
import { SubscriptionLimitsService } from '../platform/subscriptions/subscription-limits.service';
import { addMonths } from '../common/time';
import { UserService } from '../user/user.service';

import { AuditService } from '../audit/audit.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private emailService: EmailService,
    private auditService: AuditService,
    private settings: PlatformSettingsService,
    private limits: SubscriptionLimitsService,
    private userHub: UserService,
    private accessGrants: AccessGrantsService,
  ) {}

  async checkRegistrationEmail(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await this.prisma.employee.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    return { available: !existingUser };
  }

  async sendRegistrationOtp(email: string) {
    if (!email || typeof email !== 'string') {
      throw new BadRequestException('A valid email address is required');
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Freemium requirement: registrations must use a verified BUSINESS email
    // domain (e.g. name@company.com). The allow/block lists are super-admin
    // controlled via SystemConfig — never hardcoded.
    const config = await this.settings.getConfig();
    if (config.requireBusinessEmail && config.selfSignupEnabled) {
      const domain = normalizedEmail.split('@')[1] || '';
      const blocked = config.freeEmailDomains
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      if (blocked.includes(domain)) {
        throw new BadRequestException(
          'Registration requires a verified business email (for example name@yourcompany.com). Personal email providers such as Gmail, Yahoo or Outlook cannot be used to create an organization.',
        );
      }
    }

    // 1. Check if email is already in use by an existing employee
    const existingUser = await this.prisma.employee.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existingUser) {
      throw new ConflictException(
        'An account already exists with this email address',
      );
    }

    // 2. Cooldown check: prevent requesting resend within 45 seconds
    const recentOtp = await this.prisma.emailOtp.findFirst({
      where: {
        email: normalizedEmail,
        createdAt: { gte: new Date(Date.now() - 45 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recentOtp) {
      const waitSeconds = Math.max(
        1,
        Math.ceil(
          (recentOtp.createdAt.getTime() + 45 * 1000 - Date.now()) / 1000,
        ),
      );
      throw new HttpException(
        `Please wait ${waitSeconds}s before requesting a new verification code`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 3. Generate secure 6-digit OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // 4. Invalidate old unverified OTPs for this email and save new one
    await this.prisma.emailOtp.deleteMany({
      where: { email: normalizedEmail, verified: false },
    });

    await this.prisma.emailOtp.create({
      data: {
        email: normalizedEmail,
        otpHash,
        expiresAt,
        verified: false,
        attempts: 0,
      },
    });

    // 5. Send Email via Resend
    await this.emailService.sendRegistrationOtpEmail(normalizedEmail, otp);
    // Never print the OTP in production logs — dev environments only.
    if (process.env.NODE_ENV === 'development') {
      this.logger.log(
        `[Registration OTP] Generated verification code for ${normalizedEmail}: ${otp}`,
      );
    } else {
      this.logger.log(
        `[Registration OTP] Verification code generated and emailed to ${normalizedEmail}`,
      );
    }

    return {
      success: true,
      message: 'Verification code sent to your email address',
      expiresInSeconds: 600,
      // SECURITY: the OTP is NEVER exposed through the API in production.
      // It is only returned when the backend is explicitly running in
      // development mode (NODE_ENV=development). Deployments that do not set
      // NODE_ENV (bare `node dist/main`) are treated as production here.
      ...(process.env.NODE_ENV === 'development' &&
      process.env.EXPOSE_DEBUG_OTP !== 'false'
        ? { debugOtp: otp }
        : {}),
    };
  }

  async verifyRegistrationOtp(email: string, otp: string) {
    if (!email || !otp) {
      throw new BadRequestException('Email and 6-digit OTP code are required');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();

    const record = await this.prisma.emailOtp.findFirst({
      where: {
        email: normalizedEmail,
        verified: false,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new BadRequestException(
        'No pending verification code found. Please request a new code.',
      );
    }

    if (new Date() > record.expiresAt) {
      throw new BadRequestException(
        'Verification code has expired. Please request a new code.',
      );
    }

    if (record.attempts >= 5) {
      throw new BadRequestException(
        'Too many incorrect attempts. Please request a new verification code.',
      );
    }

    // Check hash (constant-time compare to avoid timing side-channel)
    const inputHash = crypto
      .createHash('sha256')
      .update(cleanOtp)
      .digest('hex');
    const expectedBuf = Buffer.from(record.otpHash, 'utf8');
    const inputBuf = Buffer.from(inputHash, 'utf8');
    const otpMatches =
      expectedBuf.length === inputBuf.length &&
      crypto.timingSafeEqual(expectedBuf, inputBuf);
    if (!otpMatches) {
      await this.prisma.emailOtp.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      const remaining = 5 - (record.attempts + 1);
      throw new BadRequestException(
        `Incorrect verification code. ${remaining > 0 ? `${remaining} attempts remaining.` : 'Code locked.'}`,
      );
    }

    // Mark as verified
    await this.prisma.emailOtp.update({
      where: { id: record.id },
      data: { verified: true },
    });

    return {
      success: true,
      verified: true,
      message: 'Email verified successfully!',
    };
  }

  async registerWizard(dto: RegisterWizardDto) {
    dto.adminEmail = dto.adminEmail.trim().toLowerCase();
    dto.email = dto.email.trim().toLowerCase();

    // 1. Check if the admin email is already registered
    const existingUser = await this.prisma.employee.findUnique({
      where: { email: dto.adminEmail },
    });
    if (existingUser) {
      throw new ConflictException('Admin email already exists');
    }

    // 1b. Verify that the admin email was verified via OTP
    const verifiedOtp = await this.prisma.emailOtp.findFirst({
      where: {
        email: dto.adminEmail,
        verified: true,
      },
    });

    // OTP verification is ALWAYS required except in an explicit local
    // development environment. Previously the gate was `NODE_ENV ===
    // 'production'`, so deployments that never set NODE_ENV silently
    // allowed unverified registrations.
    if (!verifiedOtp && process.env.NODE_ENV !== 'development') {
      throw new BadRequestException(
        'Admin email must be verified with OTP before completing registration.',
      );
    }

    // 2. Hash the user's custom password. No silent default password is
    // ever used — when unset we generate a strong random one (admin can
    // reset it via the normal forgot-password flow).
    const passwordToHash =
      dto.adminPassword || crypto.randomBytes(24).toString('base64url');
    const hashedPassword = await bcrypt.hash(passwordToHash, 10);

    // 3. Split the full name into first and last

    // 4. THE MASSIVE TRANSACTION
    // We create the Company, the Settings, the Departments, the Roles, and the Admin Employee all at once!
    // Inside registerWizard function:
    const compPrefix =
      dto.employeeIdPrefix ||
      dto.companyName
        .replace(/[^a-zA-Z0-9]/g, '')
        .substring(0, 3)
        .toUpperCase() ||
      'EMP';
    const digits = dto.employeeIdDigits ? Number(dto.employeeIdDigits) : 3;
    const format = dto.employeeIdFormat || '{PREFIX}-{DEPT}-{NUMBER}';
    const currentYear = new Date().getFullYear().toString();
    const shortYear = currentYear.slice(-2);
    const seq = String(1).padStart(digits, '0');

    let generatedEmployeeCode = format
      .replace(/\{PREFIX\}|\[PREFIX\]/gi, compPrefix)
      .replace(/\{DEPT\}|\[DEPT\]/gi, 'GEN')
      .replace(/\{YEAR\}|\[YEAR\]/gi, currentYear)
      .replace(/\{YY\}|\[YY\]/gi, shortYear);

    if (/\{NUMBER\}|\[NUMBER\]/gi.test(generatedEmployeeCode)) {
      generatedEmployeeCode = generatedEmployeeCode.replace(
        /\{NUMBER\}|\[NUMBER\]/gi,
        seq,
      );
    } else {
      generatedEmployeeCode = `${generatedEmployeeCode}-${seq}`;
    }

    // BRANCH IS THE ROOT: resolve the HQ branch, the company location and the
    // 12h/24h clock format it implies (state-city auto-detection)
    const branchDetails =
      dto.branchDetails && dto.branchDetails.length > 0
        ? dto.branchDetails
        : null;
    const hasExplicitHq = branchDetails?.some((b) => b.isHeadquarters) ?? false;
    const hqDetail =
      branchDetails?.find((b) => b.isHeadquarters) ?? branchDetails?.[0] ?? null;
    const companyLocation = {
      country: dto.country || hqDetail?.country || null,
      state: dto.state || hqDetail?.state || null,
      city: dto.city || hqDetail?.city || null,
    };
    const timeFormat =
      dto.timeFormat ||
      detectTimeFormat(companyLocation.country, companyLocation.state);
    const branchCreateInput = branchDetails
      ? branchDetails.map((b, i) => ({
          name:
            b.name?.trim() || (b.isHeadquarters ? 'Headquarters' : 'Branch'),
          address:
            [b.address, b.city, b.state, b.country]
              .filter(Boolean)
              .map((s) => String(s).trim())
              .filter((s) => s.length > 0)
              .join(', ') || null,
          country: b.country || null,
          state: b.state || null,
          city: b.city || null,
          latitude: b.latitude ?? null,
          longitude: b.longitude ?? null,
          allowedRadiusMeters: b.allowedRadiusMeters ?? null,
          isHeadquarters: !!b.isHeadquarters || (!hasExplicitHq && i === 0),
        }))
      : dto.branches && dto.branches.length > 0
        ? dto.branches.map((name) => ({ name }))
        : [
            {
              name: 'Headquarters',
              isHeadquarters: true,
              country: companyLocation.country,
              state: companyLocation.state,
              city: companyLocation.city,
            },
          ];

    const company = await this.prisma.company.create({
      data: {
        name: dto.companyName,
        industry: dto.industry,
        size: dto.companySize,
        email: dto.email,
        phone: dto.phone,
        website: dto.website,
        gstin: dto.gstin,
        pan: dto.pan,
        cin: dto.cin,
        country: companyLocation.country,
        state: companyLocation.state,
        city: companyLocation.city,
        subscription: 'FREE_TRIAL',
        // Self-serve signup with OTP-verified admin email is auto-approved;
        // PENDING_VERIFICATION is reserved for manual platform onboarding.
        status: 'VERIFIED',
        // The legacy single-shot wizard completes onboarding in the same call.
        onboardingCompleted: true,
        onboardingStep: 10,

        employees: {
          create: {
            firstName: dto.adminFirstName,
            lastName: dto.adminLastName,
            email: dto.adminEmail,
            phone: dto.adminPhone,
            password: hashedPassword, // <-- Changed from passwordHash to password
            role: 'OWNER',
            // v3.25.0 — the registering owner is ACTIVE from day one: never
            // "Invited", never in probation (owner confirms themselves).
            employmentStatus: 'ACTIVE',
            joiningDate: new Date(),
            confirmationDate: new Date(),
            probationMonths: 0,
            employeeCode: await this.nextUniqueEmployeeCode(
              generatedEmployeeCode,
            ),
          },
        },
        settings: {
          create: {
            companyName: dto.companyName,
            industry: dto.industry,
            website: dto.website,
            officialEmail: dto.email,
            officialPhone: dto.phone,
            timeZone: dto.timeZone || 'Asia/Kolkata',
            timeFormat,
            themeColor: dto.themeColor || '#10b981',
            attendanceMethod: dto.attendanceMethod || 'GPS_OR_WIFI',
            employeeIdFormat: format,
            employeeIdPrefix: compPrefix,
            employeeIdDigits: digits,
            workingDays: dto.workDays || [
              'Monday',
              'Tuesday',
              'Wednesday',
              'Thursday',
              'Friday',
            ],
            officeStartTime: dto.shiftStartTime || '09:00',
            officeEndTime: dto.shiftEndTime || '18:00',
            enableGps: dto.attendanceMethod
              ? dto.attendanceMethod === 'GPS' ||
                dto.attendanceMethod === 'GPS_OR_WIFI'
              : true,
          },
        },

        // 2. Auto-create Organizational Lists
        departments: {
          create: dto.departments?.map((name) => ({ name })) || [],
        },
        roles: {
          create: dto.roles?.map((name) => ({ name })) || [],
        },
        // The setup wizard calls these job titles "roles", but recruitment
        // requires Designation records (with IDs) when creating requisitions.
        designations: {
          create:
            dto.roles?.map((name) => ({
              name,
              baseRole: 'EMPLOYEE',
            })) || [],
        },
        branches: {
          create: branchCreateInput,
        },
        leavePolicies: {
          create:
            dto.leavePolicies && dto.leavePolicies.length > 0
              ? dto.leavePolicies.map((name) => {
                  let type = 'UNPAID';
                  let days = 0;
                  const upperName = name.toUpperCase();
                  if (upperName.includes('CASUAL')) {
                    type = 'CASUAL';
                    days = 12;
                  } else if (
                    upperName.includes('MEDICAL') ||
                    upperName.includes('SICK')
                  ) {
                    type = 'MEDICAL';
                    days = 10;
                  } else if (
                    upperName.includes('EARNED') ||
                    upperName.includes('ANNUAL')
                  ) {
                    type = 'EARNED';
                    days = 15;
                  } else if (upperName.includes('MATERNITY')) {
                    type = 'MATERNITY';
                    days = 84;
                  } else if (upperName.includes('PATERNITY')) {
                    type = 'PATERNITY';
                    days = 14;
                  } else if (upperName.includes('COMP')) {
                    type = 'COMP_OFF';
                    days = 0;
                  } else if (upperName.includes('UNPAID')) {
                    type = 'UNPAID';
                    days = 365;
                  }

                  return {
                    name:
                      name.endsWith('Leave') || name.endsWith('Off')
                        ? name
                        : `${name} Leave`,
                    type: type as any,
                    daysPerYear: days,
                  };
                })
              : [
                  { name: 'Casual Leave', type: 'CASUAL', daysPerYear: 12 },
                  { name: 'Medical Leave', type: 'MEDICAL', daysPerYear: 10 },
                  { name: 'Earned Leave', type: 'EARNED', daysPerYear: 15 },
                ],
        },
        shifts: {
          create:
            dto.shifts?.map((name) => ({
              name,
              startTime: dto.shiftStartTime || '09:00',
              endTime: dto.shiftEndTime || '18:00',
            })) || [],
        },
      },

      // MUST BE OUTSIDE THE 'data' BLOCK!
      include: {
        employees: true,
      },
    });

    const newAdmin = company.employees[0];

    // v3.26.0 — seed the common Indian holiday list for the new workspace
    // (full year from the public API; core national days offline)
    seedHolidaysForCompany(this.prisma, company.id).catch(() => {});

    // BRANCH IS THE ROOT — link every wizard-created department to the HQ
    // branch so the org tree hangs off branches everywhere
    const hqBranch = await this.prisma.branch.findFirst({
      where: { companyId: company.id, isHeadquarters: true },
      select: { id: true },
    });
    if (hqBranch) {
      await this.prisma.department
        .updateMany({
          where: { companyId: company.id, branchId: null },
          data: { branchId: hqBranch.id },
        })
        .catch(() => {});
    }

    // 4b. Auto-provision the Freemium subscription (shared with registerBasic)
    await this.provisionFreemiumSubscription(company.id);

    // 5. Process and Invite Additional Employees (from Bulk Excel/CSV upload or comma-separated emails)
    const employeesToInvite: Array<{
      fullName?: string;
      firstName?: string;
      lastName?: string;
      email: string;
      phone?: string;
      department?: string;
      designation?: string;
      role?: string;
    }> = [];

    // Add structured employees from bulk upload
    if (dto.invitedEmployees && Array.isArray(dto.invitedEmployees)) {
      for (const emp of dto.invitedEmployees) {
        if (emp.email && emp.email.trim()) {
          employeesToInvite.push({
            firstName: emp.firstName?.trim() || '',
            lastName: emp.lastName?.trim() || '',
            email: emp.email.trim().toLowerCase(),
            phone: emp.phone?.trim(),
            department: emp.department?.trim(),
            designation: emp.designation?.trim(),
            role: emp.role?.trim(),
          });
        }
      }
    }

    // Add comma-separated emails from textarea
    if (dto.inviteEmails && typeof dto.inviteEmails === 'string') {
      const parsedEmails = dto.inviteEmails
        .split(/[,;\n]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && e.includes('@'));

      for (const email of parsedEmails) {
        if (!employeesToInvite.some((e) => e.email === email)) {
          employeesToInvite.push({
            firstName: 'Team',
            lastName: 'Member',
            email,
          });
        }
      }
    }

    // Deduplicate and exclude the Admin email
    const adminEmailNorm = dto.adminEmail.trim().toLowerCase();
    const uniqueInvites = employeesToInvite.filter(
      (item, index, self) =>
        item.email !== adminEmailNorm &&
        index === self.findIndex((t) => t.email === item.email),
    );

    if (uniqueInvites.length > 0) {
      // Enforce seat limits BEFORE accepting the invites (freemium cap,
      // plan seats and platform hard cap — all super-admin controlled).
      // The admin user already occupies one seat.
      await this.limits.assertCanAddUsers(company.id, uniqueInvites.length);

      // S-04 / P0: Asynchronously dispatch bulk onboarding and email invitations so HTTP registration returns instantly
      setImmediate(() => {
        this.processBulkInvitesBackground(
          company.id,
          newAdmin.id,
          uniqueInvites,
        ).catch((err) => {
          this.logger.error(
            `Failed background bulk invites for company ${company.id}: ${err?.message}`,
            err?.stack,
          );
        });
      });
    }

    // 6. Generate their JWT token to log them in automatically
    const payload = {
      sub: newAdmin.id,
      email: newAdmin.email,
      companyId: company.id,
      role: newAdmin.role,
    };

    // Clean up verified OTP records for this registered admin email
    if (verifiedOtp) {
      await this.prisma.emailOtp.deleteMany({
        where: { email: dto.adminEmail },
      });
    }

    // Register the workspace owner in the unified User hub
    await this.userHub.syncForEmployee(dto.adminEmail).catch(() => {});

    return {
      access_token: await this.jwtService.signAsync(payload),
      message: 'Workspace successfully configured!',
      invitedCount: uniqueInvites.length,
    };
  }

  /**
   * Auto-provision the Freemium subscription (5 users, N months — all from
   * SystemConfig; there is no separate trial). New companies start on the
   * FREE plan immediately and upgrade when ready. Idempotent.
   */
  /**
   * v3.32.0 — employee codes are GLOBALLY unique (Company.employeeCode
   * unique constraint via the nested owner write). The generator above
   * always starts at 001, so the SECOND org with the same prefix crashed
   * the whole registration with P2002 (reproduced: ACM-GEN-001). Bump the
   * sequence until free; hard fallback appends a random tag.
   */
  private async nextUniqueEmployeeCode(base: string): Promise<string> {
    const m = base.match(/(.*?)(\d+)$/);
    if (!m) {
      const exists = await this.prisma.employee.findFirst({
        where: { employeeCode: { equals: base, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!exists) return base;
      return `${base}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    }
    const head = m[1];
    let num = parseInt(m[2], 10);
    const width = m[2].length;
    for (let i = 0; i < 900; i++) {
      const candidate = `${head}${String(num).padStart(width, '0')}`;
      const exists = await this.prisma.employee.findFirst({
        where: { employeeCode: { equals: candidate, mode: 'insensitive' } },
        select: { id: true },
      });
      if (!exists) return candidate;
      num++;
    }
    return `${base}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  private async provisionFreemiumSubscription(companyId: string) {
    try {
      const config = await this.settings.getConfig();
      let freePlan = await this.prisma.platformPlan.findFirst({
        where: { code: 'PLAN_FREE', isActive: true },
      });
      if (!freePlan) {
        freePlan = await this.prisma.platformPlan.findFirst({
          where: { isActive: true },
          orderBy: { monthlyPrice: 'asc' },
        });
      }
      if (!freePlan) return;
      const existing = await this.prisma.subscription.findFirst({
        where: { companyId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (existing) return;
      const freemiumMonths = config.freemiumMonths || 3;
      const now = new Date();
      const freemiumEndsAt = addMonths(now, freemiumMonths);
      await this.prisma.subscription.create({
        data: {
          companyId,
          planId: freePlan.id,
          billingCycle: 'ANNUAL',
          status: 'ACTIVE',
          startDate: now,
          freemiumEndsAt,
          currentPeriodEnd: freemiumEndsAt,
        },
      });
      this.logger.log(
        `Auto-provisioned freemium subscription (${config.freemiumMaxUsers} users, ${freemiumMonths} months) for company: ${companyId}`,
      );
    } catch (subErr: any) {
      this.logger.error(
        `Failed to auto-provision freemium subscription for company ${companyId}: ${subErr?.message}`,
      );
    }
  }

  /**
   * PHASE 1 — Basic self-serve registration.
   * Creates the Company + OWNER admin with a verified email OTP and basic
   * details only. The company is created with onboardingCompleted=false so
   * every login redirects to the org onboarding wizard until phase 2
   * (completeOrganizationOnboarding) is finished.
   */
  async registerBasic(dto: RegisterBasicDto) {
    const adminEmail = dto.adminEmail.trim().toLowerCase();
    const companyEmail = (dto.email || adminEmail).trim().toLowerCase();

    // 1. Check if the admin email is already registered
    const existingUser = await this.prisma.employee.findUnique({
      where: { email: adminEmail },
      select: { id: true },
    });
    if (existingUser) {
      throw new ConflictException('Admin email already exists');
    }

    // 2. Company email (unique) — defaults to the admin email
    const existingCompany = await this.prisma.company.findUnique({
      where: { email: companyEmail },
      select: { id: true },
    });
    if (existingCompany) {
      throw new ConflictException(
        'A company is already registered with this email address',
      );
    }

    // 3. The admin email MUST have been verified via OTP (strict in every
    // environment except explicit local development).
    const verifiedOtp = await this.prisma.emailOtp.findFirst({
      where: { email: adminEmail, verified: true },
    });
    if (!verifiedOtp && process.env.NODE_ENV !== 'development') {
      throw new BadRequestException(
        'Your email must be verified with OTP before creating an account.',
      );
    }

    // 4. Hash password (no silent defaults — random when unset)
    const passwordToHash =
      dto.adminPassword || crypto.randomBytes(24).toString('base64url');
    const hashedPassword = await bcrypt.hash(passwordToHash, 10);

    // 5. Default employee code pieces (onboarding wizard may refine later)
    const compPrefix =
      dto.companyName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase() ||
      'EMP';
    const generatedEmployeeCode = `${compPrefix}-GEN-001`;

    const company = await this.prisma.company.create({
      data: {
        name: dto.companyName,
        email: companyEmail,
        phone: dto.phone || dto.adminPhone || null,
        website: dto.website || null,
        country: dto.country || null,
        state: dto.state || null,
        city: dto.city || null,
        // v3.24.0 — registration captures pincode + statutory identity
        pincode: dto.pincode || null,
        cin: dto.cin || null,
        gstin: dto.gstin || null,
        pan: dto.pan || null,
        subscription: 'FREE_TRIAL',
        status: 'VERIFIED',
        // Two-phase registration: onboarding NOT yet complete.
        onboardingCompleted: false,
        onboardingStep: 1,
        employees: {
          create: {
            firstName: dto.adminFirstName,
            lastName: dto.adminLastName,
            email: adminEmail,
            phone: dto.adminPhone || null,
            password: hashedPassword,
            role: 'OWNER',
            // v3.25.0 — the registering owner is ACTIVE from day one: never
            // "Invited", never in probation (owner confirms themselves).
            employmentStatus: 'ACTIVE',
            joiningDate: new Date(),
            confirmationDate: new Date(),
            probationMonths: 0,
            employeeCode: await this.nextUniqueEmployeeCode(
              generatedEmployeeCode,
            ),
          },
        },
        settings: {
          create: {
            companyName: dto.companyName,
            officialEmail: companyEmail,
            officialPhone: dto.phone || dto.adminPhone || null,
            website: dto.website || null,
            timeZone: 'Asia/Kolkata',
            timeFormat: dto.timeFormat || detectTimeFormat(dto.country, dto.state),
            themeColor: '#10b981',
            attendanceMethod: 'GPS_OR_WIFI',
            employeeIdFormat: '{PREFIX}-{DEPT}-{NUMBER}',
            employeeIdPrefix: compPrefix,
            employeeIdDigits: 3,
            workingDays: [
              'Monday',
              'Tuesday',
              'Wednesday',
              'Thursday',
              'Friday',
            ],
            officeStartTime: '09:00',
            officeEndTime: '18:00',
            enableGps: true,
          },
        },
      },
      include: { employees: true },
    });

    const newAdmin = company.employees[0];
    await this.provisionFreemiumSubscription(company.id);

    // Register the workspace owner in the unified User hub
    await this.userHub.syncForEmployee(adminEmail).catch(() => {});

    // Consume the verified OTP
    await this.prisma.emailOtp
      .deleteMany({ where: { email: adminEmail } })
      .catch(() => {});

    const payload = {
      sub: newAdmin.id,
      email: newAdmin.email,
      companyId: company.id,
      role: newAdmin.role,
    };

    return {
      access_token: await this.jwtService.signAsync(payload),
      onboardingRequired: true,
      targetUrl: '/register/wizard?phase=onboarding',
      company: { id: company.id, name: company.name },
      message: 'Account created successfully. Continue with organization onboarding.',
    };
  }

  /**
   * PHASE 2 — Organization onboarding completion.
   * Applies the wizard payload (departments, branches, leave policies,
   * shifts, settings, invites…) to the already-created company and unlocks
   * the HRMS by flipping onboardingCompleted=true.
   */
  async completeOrganizationOnboarding(
    employeeId: string,
    companyId: string,
    dto: CompleteOnboardingDto,
  ) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      include: { employees: { where: { id: employeeId }, select: { id: true, role: true } } },
    });
    if (!company) throw new NotFoundException('Company not found');
    // v3.25.0 — activate the registering owner: ACTIVE + confirmed (never
    // Invited / probation), also repairing owners created before v3.25.0.
    await this.prisma.employee.updateMany({
      where: {
        companyId,
        role: 'OWNER',
        employmentStatus: { in: ['INVITED', 'ONBOARDING'] },
      },
      data: { employmentStatus: 'ACTIVE' },
    });
    await this.prisma.employee.updateMany({
      where: { companyId, role: 'OWNER', confirmationDate: null },
      data: { confirmationDate: new Date(), probationMonths: 0 },
    });
    if (!company.employees.length) {
      throw new ForbiddenException('You are not part of this organization');
    }
    if (company.onboardingCompleted) {
      throw new BadRequestException(
        'Organization onboarding is already completed.',
      );
    }
    const actorRole = company.employees[0].role;
    if (!['OWNER', 'SUPER_ADMIN', 'HR_HEAD'].includes(actorRole)) {
      throw new ForbiddenException(
        'Only the organization owner/admin can complete onboarding.',
      );
    }

    // BRANCH IS THE ROOT — company location falls back to the HQ branch
    const onboardingBranchDetails =
      dto.branchDetails && dto.branchDetails.length > 0
        ? dto.branchDetails
        : null;
    const hasExplicitHq =
      onboardingBranchDetails?.some((b) => b.isHeadquarters) ?? false;
    const hqDetail =
      onboardingBranchDetails?.find((b) => b.isHeadquarters) ??
      onboardingBranchDetails?.[0] ??
      null;

    // 1. Company profile fields captured across the wizard steps
    await this.prisma.company.update({
      where: { id: companyId },
      data: {
        industry: dto.industry || undefined,
        size: dto.companySize || undefined,
        phone: dto.phone || undefined,
        website: dto.website || undefined,
        gstin: dto.gstin || undefined,
        pan: dto.pan || undefined,
        cin: dto.cin || undefined,
        country: dto.country || hqDetail?.country || undefined,
        state: dto.state || hqDetail?.state || undefined,
        city: dto.city || hqDetail?.city || undefined,
        onboardingCompleted: true,
        onboardingStep: 10,
      },
    });

    // 2. Settings refinement (employee-ID format, work days, shift, theme…)
    const compPrefix =
      dto.employeeIdPrefix ||
      dto.companyName?.replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase() ||
      'EMP';
    const digits = dto.employeeIdDigits ? Number(dto.employeeIdDigits) : 3;
    const format = dto.employeeIdFormat || '{PREFIX}-{DEPT}-{NUMBER}';
    await this.prisma.companySettings.update({
      where: { companyId },
      data: {
        industry: dto.industry || undefined,
        timeZone: dto.timeZone || undefined,
        timeFormat:
          dto.timeFormat ||
          (dto.country || dto.state || hqDetail
            ? detectTimeFormat(
                dto.country || hqDetail?.country,
                dto.state || hqDetail?.state,
              )
            : undefined),
        themeColor: dto.themeColor || undefined,
        attendanceMethod: dto.attendanceMethod || undefined,
        employeeIdFormat: format,
        employeeIdPrefix: compPrefix,
        employeeIdDigits: digits,
        workingDays:
          dto.workDays && dto.workDays.length > 0
            ? dto.workDays
            : undefined,
        officeStartTime: dto.shiftStartTime || undefined,
        officeEndTime: dto.shiftEndTime || undefined,
        enableGps: dto.attendanceMethod
          ? dto.attendanceMethod === 'GPS' ||
            dto.attendanceMethod === 'GPS_OR_WIFI'
          : undefined,
      },
    });

    // 3. Departments / Roles / Designations / Branches / Leave policies / Shifts
    await this.prisma.department.createMany({
      data:
        dto.departments?.map((name) => ({ companyId, name: name.trim() })) || [],
      skipDuplicates: true,
    }).catch(() => {});
    await this.prisma.role.createMany({
      data: dto.roles?.map((name) => ({ companyId, name: name.trim() })) || [],
      skipDuplicates: true,
    }).catch(() => {});
    await this.prisma.designation.createMany({
      data:
        dto.roles?.map((name) => ({
          companyId,
          name: name.trim(),
          baseRole: 'EMPLOYEE',
        })) || [],
      skipDuplicates: true,
    }).catch(() => {});
    await this.prisma.branch.createMany({
      data:
        dto.branchDetails && dto.branchDetails.length > 0
          ? dto.branchDetails.map((b, i) => ({
              companyId,
              name:
                b.name?.trim() ||
                (b.isHeadquarters ? 'Headquarters' : 'Branch'),
              address:
                [b.address, b.city, b.state, b.country]
                  .filter(Boolean)
                  .map((s) => String(s).trim())
                  .filter((s) => s.length > 0)
                  .join(', ') || null,
              country: b.country || null,
              state: b.state || null,
              city: b.city || null,
              latitude: b.latitude ?? null,
              longitude: b.longitude ?? null,
              allowedRadiusMeters: b.allowedRadiusMeters ?? null,
              isHeadquarters: !!b.isHeadquarters || (!hasExplicitHq && i === 0),
            }))
          : dto.branches && dto.branches.length > 0
            ? dto.branches.map((name) => ({ companyId, name }))
            : [
                {
                  companyId,
                  name: 'Headquarters',
                  isHeadquarters: true,
                  country: dto.country || hqDetail?.country || null,
                  state: dto.state || hqDetail?.state || null,
                  city: dto.city || hqDetail?.city || null,
                },
              ],
    }).catch(() => {});

    // Link the wizard-created departments to the HQ branch (branch is root)
    const hqBranch = await this.prisma.branch.findFirst({
      where: { companyId, isHeadquarters: true },
      select: { id: true },
    });
    if (hqBranch) {
      await this.prisma.department
        .updateMany({
          where: { companyId, branchId: null },
          data: { branchId: hqBranch.id },
        })
        .catch(() => {});
    }
    await this.prisma.leavePolicy.createMany({
      data:
        dto.leavePolicies && dto.leavePolicies.length > 0
          ? dto.leavePolicies.map((name) =>
              this.mapLeavePolicyName(companyId, name),
            )
          : [
              { companyId, name: 'Casual Leave', type: 'CASUAL', daysPerYear: 12 },
              { companyId, name: 'Medical Leave', type: 'MEDICAL', daysPerYear: 10 },
              { companyId, name: 'Earned Leave', type: 'EARNED', daysPerYear: 15 },
            ],
    }).catch(() => {});
    await this.prisma.shift.createMany({
      data:
        dto.shifts?.map((name) => ({
          companyId,
          name,
          startTime: dto.shiftStartTime || '09:00',
          endTime: dto.shiftEndTime || '18:00',
        })) || [],
    }).catch(() => {});

    // 4. Freemium subscription (idempotent — covers failures in phase 1)
    await this.provisionFreemiumSubscription(companyId);

    // 5. Process employee invites (same as the legacy wizard)
    const employeesToInvite: Array<{
      fullName?: string;
      firstName?: string;
      lastName?: string;
      email: string;
      phone?: string;
      department?: string;
      designation?: string;
      role?: string;
    }> = [];

    if (dto.invitedEmployees && Array.isArray(dto.invitedEmployees)) {
      for (const emp of dto.invitedEmployees) {
        if (emp.email && emp.email.trim()) {
          employeesToInvite.push({
            firstName: emp.firstName?.trim() || '',
            lastName: emp.lastName?.trim() || '',
            email: emp.email.trim().toLowerCase(),
            phone: emp.phone?.trim(),
            department: emp.department?.trim(),
            designation: emp.designation?.trim(),
            role: emp.role?.trim(),
          });
        }
      }
    }
    if (dto.inviteEmails && typeof dto.inviteEmails === 'string') {
      const parsedEmails = dto.inviteEmails
        .split(/[,;\n]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && e.includes('@'));
      for (const email of parsedEmails) {
        if (!employeesToInvite.some((e) => e.email === email)) {
          employeesToInvite.push({ firstName: 'Team', lastName: 'Member', email });
        }
      }
    }

    const adminEmployee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { email: true },
    });
    const adminEmailNorm = (adminEmployee?.email || '').toLowerCase();
    const uniqueInvites = employeesToInvite.filter(
      (item, index, self) =>
        item.email !== adminEmailNorm &&
        index === self.findIndex((t) => t.email === item.email),
    );

    if (uniqueInvites.length > 0) {
      await this.limits.assertCanAddUsers(companyId, uniqueInvites.length);
      setImmediate(() => {
        this.processBulkInvitesBackground(
          companyId,
          employeeId,
          uniqueInvites,
        ).catch((err) => {
          this.logger.error(
            `Failed background bulk invites for company ${companyId}: ${err?.message}`,
            err?.stack,
          );
        });
      });
    }

    // 6. Refresh the token (role/company unchanged, but keeps UX consistent)
    const payload = {
      sub: employeeId,
      email: adminEmailNorm,
      companyId,
      role: actorRole,
    };

    // v3.26.0 — seed the common Indian holiday list when the workspace
    // finishes organization onboarding (idempotent — skips existing dates)
    seedHolidaysForCompany(this.prisma, companyId).catch(() => {});

    return {
      access_token: await this.jwtService.signAsync(payload),
      onboardingCompleted: true,
      targetUrl: '/workspace/dashboard',
      message: 'Organization onboarding completed successfully!',
      invitedCount: uniqueInvites.length,
    };
  }

  /** Map a wizard leave-policy name to a LeavePolicy row payload. */
  private mapLeavePolicyName(companyId: string, name: string) {
    let type = 'UNPAID';
    let days = 0;
    const upperName = name.toUpperCase();
    if (upperName.includes('CASUAL')) {
      type = 'CASUAL';
      days = 12;
    } else if (upperName.includes('MEDICAL') || upperName.includes('SICK')) {
      type = 'MEDICAL';
      days = 10;
    } else if (upperName.includes('EARNED') || upperName.includes('ANNUAL')) {
      type = 'EARNED';
      days = 15;
    } else if (upperName.includes('MATERNITY')) {
      type = 'MATERNITY';
      days = 84;
    } else if (upperName.includes('PATERNITY')) {
      type = 'PATERNITY';
      days = 14;
    } else if (upperName.includes('COMP')) {
      type = 'COMP_OFF';
      days = 0;
    } else if (upperName.includes('UNPAID')) {
      type = 'UNPAID';
      days = 365;
    }
    return {
      companyId,
      name:
        name.endsWith('Leave') || name.endsWith('Off') ? name : `${name} Leave`,
      type: type as any,
      daysPerYear: days,
    };
  }

  /**
   * Background processor for bulk employee creation, onboarding case initialization, and invitation emails
   */
  private async processBulkInvitesBackground(
    companyId: string,
    adminId: string,
    uniqueInvites: Array<{
      fullName?: string;
      firstName?: string;
      lastName?: string;
      email: string;
      phone?: string;
      department?: string;
      designation?: string;
      role?: string;
    }>,
  ) {
    this.logger.log(
      `Starting background bulk invite processing for company ${companyId} (${uniqueInvites.length} employees)`,
    );
    try {
      const companyDepts = await this.prisma.department.findMany({
        where: { companyId },
      });
      const deptMap = new Map<string, { id: string; name: string }>();
      companyDepts.forEach((d) => {
        deptMap.set(d.name.trim().toLowerCase(), d);
      });

      // S-03: Hash temporary password once for the entire batch
      const tempPasswordHash = await bcrypt.hash(
        crypto.randomBytes(32).toString('hex'),
        10,
      );

      let createdCount = 0;

      for (let i = 0; i < uniqueInvites.length; i++) {
        const inv = uniqueInvites[i];
        try {
          const alreadyExists = await this.prisma.employee.findUnique({
            where: { email: inv.email },
          });
          if (alreadyExists) continue;

          let deptId: string | null = null;
          if (inv.department) {
            const matchedDept = deptMap.get(inv.department.toLowerCase());
            if (matchedDept) {
              deptId = matchedDept.id;
            }
          }

          const rawInviteToken = crypto.randomBytes(32).toString('hex');
          const inviteToken = crypto
            .createHash('sha256')
            .update(rawInviteToken)
            .digest('hex');

          let assignedRole: any = 'EMPLOYEE';
          if (inv.role) {
            const upperRole = inv.role.toUpperCase().replace(/\s+/g, '_');
            // v3.35.0 — ACCOUNTANT added as a first-class workspace system
            // role (finance staff) alongside HR_HEAD / MANAGER / EMPLOYEE.
            if (
              ['HR_HEAD', 'MANAGER', 'EMPLOYEE', 'ACCOUNTANT'].includes(
                upperRole,
              )
            ) {
              assignedRole = upperRole;
            }
          }

          // v3.32.1 — fullName single-column support (auto-split)
          let invFirst = inv.firstName || '';
          let invLast = inv.lastName || '';
          if ((!invFirst || !invLast) && inv.fullName?.trim()) {
            const tokens = inv.fullName
              .trim()
              .replace(/\s+/g, ' ')
              .replace(/^(mr|mrs|ms|miss|dr|er|prof|rev|shri|smt)\.?\s+/i, '')
              .replace(/\s+(jr|sr|ii|iii|iv|phd)\.?$/i, '')
              .split(' ')
              .filter(Boolean);
            if (tokens.length === 1 && !invFirst) invFirst = tokens[0];
            if (tokens.length > 1) {
              if (!invFirst) invFirst = tokens[0];
              if (!invLast) invLast = tokens.slice(1).join(' ');
            }
          }
          const fName = invFirst || inv.email.split('@')[0] || 'Team';
          const lName = invLast || 'Member';

          const createdEmp = await this.prisma.employee.create({
            data: {
              companyId,
              firstName: fName,
              lastName: lName,
              email: inv.email,
              phone: inv.phone || null,
              password: tempPasswordHash,
              role: assignedRole,
              employeeCode: null,
              employmentStatus: 'INVITED',
              departmentId: deptId,
              inviteToken: inviteToken,
              resetPasswordExpires: new Date(
                Date.now() + 7 * 24 * 60 * 60 * 1000,
              ),
            },
          });
          createdCount += 1;
          // Mirror every invited employee into the unified User hub
          await this.userHub.syncForEmployee(inv.email).catch(() => {});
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

            await this.prisma.task.createMany({
              data: defaultTasks.map((t) => ({
                companyId,
                employeeId: createdEmp.id,
                onboardingCaseId: newCase.id,
                title: t.title,
                description: t.description,
                source: 'TEMPLATE' as any,
                requiredForActivation: t.requiredForActivation,
                status: 'PENDING',
              })),
            });
          } catch (caseErr: any) {
            this.logger.error(
              `Failed to initialize onboarding case for wizard invite: ${inv.email}`,
              caseErr?.message,
            );
          }

          // Send onboarding invitation email
          await this.emailService.sendEmployeeInvitationEmail(
            inv.email,
            fName,
            null,
            rawInviteToken,
          );

          await this.auditService.logAction(
            companyId,
            adminId,
            'CREATE',
            'Employee',
            createdEmp.id,
            null,
            {
              email: createdEmp.email,
              role: createdEmp.role,
              employeeCode: createdEmp.employeeCode,
            },
          );
        } catch (inviteErr: any) {
          this.logger.error(
            `Failed to onboard invited employee (${inv.email}): ${inviteErr?.message}`,
          );
        }
      }
      this.logger.log(
        `Completed background bulk invite processing for company ${companyId}`,
      );

      // Annual seat billing: bill the seats actually created (prorated until
      // contract end; no-op for freemium/expired orgs)
      if (createdCount > 0) {
        await this.limits.chargeNewSeats(companyId, createdCount);
      }
    } catch (err: any) {
      this.logger.error(
        `Background bulk invite worker error for company ${companyId}: ${err?.message}`,
        err?.stack,
      );
    }
  }

  // ... KEEP YOUR EXISTING login() FUNCTION EXACTLY AS IT IS BELOW ...
  async login(email: string, pass: string) {
    const normalizedEmail = email.trim().toLowerCase();

    // 1. Unified Authentication: Check if credentials belong to Platform SaaS Staff
    if (this.prisma.platformUser) {
      try {
        const platformUser = await this.prisma.platformUser.findUnique({
          where: { email: normalizedEmail },
        });

        if (platformUser && platformUser.isActive) {
          const isPlatformMatch = await bcrypt.compare(
            pass,
            platformUser.password,
          );
          if (isPlatformMatch) {
            // Update login metrics
            await this.prisma.platformUser.update({
              where: { id: platformUser.id },
              data: { lastLoginAt: new Date() },
            });

            // Keep the unified User hub (credentials + last login) in sync
            await this.userHub.syncForPlatformUser(normalizedEmail).catch(() => {});
            await this.prisma.user
              .updateMany({ where: { email: normalizedEmail }, data: { lastLoginAt: new Date() } })
              .catch(() => {});

            // Record audit event asynchronously
            if (this.prisma.platformAuditLog) {
              this.prisma.platformAuditLog
                .create({
                  data: {
                    actorId: platformUser.id,
                    actorEmail: platformUser.email,
                    actorRole: platformUser.role,
                    action: 'LOGIN',
                    targetEntity: 'PlatformUser',
                    targetId: platformUser.id,
                  },
                })
                .catch(() => {});
            }

            const platformPayload = {
              sub: platformUser.id,
              email: platformUser.email,
              role: platformUser.role,
              isPlatform: true,
            };

            return {
              access_token: await this.jwtService.signAsync(platformPayload, {
                expiresIn: '8h',
              }),
              portal: 'PLATFORM_ADMIN',
              targetUrl: '/platform-admin/dashboard',
              user: {
                id: platformUser.id,
                email: platformUser.email,
                firstName: platformUser.firstName,
                lastName: platformUser.lastName,
                role: platformUser.role,
                isPlatform: true,
              },
            };
          }
        }
      } catch {
        // Fall through to Employee lookup
      }
    }

    // 2. Check if credentials belong to Tenant / Company Employee.
    //    The identifier may be an email, an admin-issued login username, or
    //    an employee code — this is what lets staff WITHOUT an email
    //    (security guards, field workers) log in with credentials issued by
    //    the admin (#11).
    const identifier = email.trim();
    let user = await this.prisma.employee.findFirst({
      where: {
        OR: [
          { email: { equals: normalizedEmail, mode: 'insensitive' } },
          { loginUsername: { equals: identifier, mode: 'insensitive' } },
          { employeeCode: { equals: identifier, mode: 'insensitive' } },
        ],
      },
      include: {
        company: {
          select: {
            id: true,
            name: true,
            status: true,
            subscription: true,
            onboardingCompleted: true,
          },
        },
      },
    });

    // Registered MOBILE NUMBER as a login identifier — the number on record
    // is kept and matched digit-normalised: +91 prefixes, spaces and dashes
    // are tolerated on either side (suffix match in both directions). An
    // ambiguous match asks the user for a more specific identifier.
    if (!user) {
      const digits = identifier.replace(/\D/g, '');
      if (digits.length >= 10) {
        const rows = await this.prisma
          .$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Employee"
            WHERE "phone" IS NOT NULL
              AND LENGTH(regexp_replace("phone", '[^0-9]', '', 'g')) >= 10
              AND (
                regexp_replace("phone", '[^0-9]', '', 'g') LIKE ${'%' + digits}
                OR RIGHT(${digits}, LENGTH(regexp_replace("phone", '[^0-9]', '', 'g'))) =
                   regexp_replace("phone", '[^0-9]', '', 'g')
              )
            LIMIT 2`
          .catch(() => [] as { id: string }[]);
        if (rows.length > 1) {
          throw new UnauthorizedException(
            'Multiple accounts share this mobile number — please log in with your email or employee ID',
          );
        }
        if (rows.length === 1) {
          user = await this.prisma.employee.findUnique({
            where: { id: rows[0].id },
            include: {
              company: {
                select: {
                  id: true,
                  name: true,
                  status: true,
                  subscription: true,
                  onboardingCompleted: true,
                },
              },
            },
          });
        }
      }
    }
    if (!user) throw new UnauthorizedException('Invalid credentials');
    let isMatch = await bcrypt.compare(pass, user.password);
    if (!isMatch && user.email) {
      // Unified-User-hub drift self-heal: a password write path outside the
      // instrumented ones may have changed Employee.password only. Re-sync
      // the hub and retry once before rejecting. (Email-backed accounts only —
      // no-email staff have no hub entry.)
      const hubUser = await this.prisma.user
        .findUnique({ where: { email: user.email }, select: { id: true, password: true } })
        .catch(() => null);
      if (hubUser && hubUser.password && hubUser.password !== user.password) {
        isMatch = await bcrypt.compare(pass, hubUser.password);
        if (isMatch) {
          await this.userHub.healPasswordDrift(user.email);
          await this.prisma.employee
            .update({ where: { id: user.id }, data: { password: hubUser.password } })
            .catch(() => {});
        }
      }
    }
    if (user.isActive === false) {
      throw new UnauthorizedException(
        // v3.42.1 — point the admin at the exact fix: bulk-activate in the
        // employees directory restores the login immediately.
        'This account has been deactivated by your administrator. Ask your HR admin to re-activate you (Employees directory → select → Activate Selected, or your profile row → Activate login).',
      );
    }
    if (!isMatch) throw new UnauthorizedException('Invalid credentials');

    // Record hub login timestamp (fire-and-forget; email-backed accounts only)
    if (user.email) {
      await this.prisma.user
        .updateMany({ where: { email: user.email }, data: { lastLoginAt: new Date() } })
        .catch(() => {});
    }

    // SaaS Multi-tenancy Isolation: Enforce company operational status
    if (user.company) {
      if (user.company.status === 'SUSPENDED') {
        throw new ForbiddenException(
          'Your organization account has been suspended by the platform administrator. Please contact support.',
        );
      }
      if (user.company.status === 'PENDING_VERIFICATION') {
        throw new ForbiddenException(
          'Your organization is currently awaiting platform verification and approval.',
        );
      }
      // Two-phase registration gate: until the org onboarding wizard is
      // completed, logins go to the onboarding steps — HRMS stays locked.
      if (user.company.onboardingCompleted === false) {
        if (!['OWNER', 'SUPER_ADMIN', 'HR_HEAD'].includes(user.role)) {
          throw new ForbiddenException(
            'Your organization is still completing setup. Please wait until the administrator finishes onboarding.',
          );
        }
        const onboardingPayload = {
          sub: user.id,
          email: user.email,
          companyId: user.companyId,
          role: user.role,
        };
        return {
          access_token: await this.jwtService.signAsync(onboardingPayload),
          portal: 'WORKSPACE',
          onboardingRequired: true,
          targetUrl: '/register/wizard?phase=onboarding',
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
            companyId: user.companyId,
            companyName: user.company?.name,
          },
        };
      }
    }

    // S-03: Block logins if the invitation has not been accepted yet
    if (user.inviteToken) {
      // v3.25.1 — STALE-INVITE SELF-HEAL: bulk import stamps an inviteToken
      // on EVERY imported row (even no-email staff), and accounts created
      // before a flow fix could keep a dead token forever — the employee
      // then could not log in on some branches while others worked fine.
      //   • expired invite + admin-issued credentials (loginUsername) →
      //     clear the dead token and let the person in;
      //   • expired invite without credentials → clear message to resend;
      //   • still-valid invite → original guidance.
      const inviteExpired =
        !user.resetPasswordExpires ||
        user.resetPasswordExpires.getTime() < Date.now();
      if (inviteExpired && user.loginUsername) {
        await this.prisma.employee
          .update({
            where: { id: user.id },
            data: { inviteToken: null, resetPasswordExpires: null },
          })
          .catch(() => {});
        user.inviteToken = null;
        if (user.employmentStatus === 'INVITED') {
          await this.prisma.employee
            .update({
              where: { id: user.id },
              data: { employmentStatus: 'ACTIVE' },
            })
            .catch(() => {});
          user.employmentStatus = 'ACTIVE';
        }
      } else if (inviteExpired) {
        throw new UnauthorizedException(
          'Your invitation link has expired. Ask your HR admin to resend the invite (Employees directory → Resend invite).',
        );
      } else {
        throw new UnauthorizedException(
          'Your account is pending activation. Please set your password using the invitation link sent to your email.',
        );
      }
    }

    // Block deactivated or terminated accounts
    if (
      user.employmentStatus === 'TERMINATED' ||
      user.employmentStatus === 'RESIGNED'
    ) {
      throw new ForbiddenException(
        'Your employee account is no longer active.',
      );
    }

    // If the employee already accepted their invite, ensure status is ACTIVE
    if (user.employmentStatus === 'INVITED') {
      await this.prisma.employee.update({
        where: { id: user.id },
        data: { employmentStatus: 'ACTIVE' },
      });
      user.employmentStatus = 'ACTIVE';
    }

    // Log user login activity
    await this.auditService.logAction(
      user.companyId,
      user.id,
      'LOGIN',
      'Employee',
      user.id,
    );

    const payload = {
      sub: user.id,
      email: user.email,
      companyId: user.companyId,
      role: user.role,
      sv: (user as any).sessionVersion ?? 0,
    };
    return {
      access_token: await this.jwtService.signAsync(payload),
      portal: 'WORKSPACE',
      targetUrl: '/workspace/dashboard',
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        extraRoles: Array.isArray((user as any).extraRoles)
          ? (user as any).extraRoles
          : [],
        effectiveRoles: Array.from(
          new Set([
            user.role,
            ...(Array.isArray((user as any).extraRoles)
              ? (user as any).extraRoles
              : []),
          ]),
        ),
        companyId: user.companyId,
        companyName: user.company?.name,
      },
    };
  }

  async logout(employeeId: string, companyId: string) {
    // Increment sessionVersion so all previously issued JWTs are immediately revoked
    await this.prisma.employee
      .update({
        where: { id: employeeId },
        data: { sessionVersion: { increment: 1 } },
      })
      .catch(() => {});
    await this.auditService.logAction(
      companyId,
      employeeId,
      'LOGOUT',
      'Employee',
      employeeId,
    );
    return { success: true };
  }

  async getProfile(employeeId: string) {
    const profile = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        companyId: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        extraRoles: true,
        phone: true,
        bloodGroup: true,
        profilePhoto: true,
        employeeCode: true,
        loginUsername: true,
        joiningDate: true,
        themePreference: true,
        timeFormat: true,
        // Field-staff flag (drives the clock-in geofence exemption in the UI)
        isFieldStaff: true,
        // BRANCH IS THE ROOT — direct branch assignment on the profile
        branch: { select: { id: true, name: true, isHeadquarters: true } },
        // Branch-first permissions: the branch selector in the UI is built
        // from this list (empty = unrestricted, admins see every branch)
        branchAccess: true,
        department: {
          select: {
            id: true,
            name: true,
            // Branch of the employee (navbar shows the branch name)
            branch: { select: { id: true, name: true, isHeadquarters: true } },
          },
        },
        designation: true,
        uanNumber: true,
        // ---- Employment profile fields (CEO requirement, Dec 2026) ----
        // The employee-portal "My Profile" page renders these straight from
        // this self endpoint, alongside skills & credential history.
        gender: true,
        dateOfBirth: true,
        qualification: true,
        technicalQualifications: true,
        pastExperience: true,
        areaOfExpertise: true,
        pfAccountNumber: true,
        reportingManager: {
          select: { id: true, firstName: true, lastName: true },
        },
        skills: {
          orderBy: { createdAt: 'asc' },
        },
        credentials: {
          orderBy: [{ createdAt: 'desc' }],
        },
        statutoryProfiles: {
          include: {
            establishment: true,
          },
        },
        notificationSettings: true,
        devices: true,
        company: {
          include: {
            settings: true,
            departments: true,
            roles: true,
          },
        },
      },
    });

    if (!profile) {
      if (this.prisma.platformUser) {
        const platformUser = await this.prisma.platformUser.findUnique({
          where: { id: employeeId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            isActive: true,
          },
        });
        if (platformUser && platformUser.isActive) {
          return {
            ...platformUser,
            isPlatform: true,
          };
        }
      }
      throw new UnauthorizedException('User not found');
    }

    // v3.32.0 — return the RELATIVE /uploads/... path. Prefixing with
    // BACKEND_URL (default http://localhost:5000) broke avatars in any
    // deployment where the browser doesn't reach the backend on that host;
    // the frontend resolveAssetUrl() owns origin resolution now (and even
    // re-anchors legacy localhost rows).
    const profileImage = profile.profilePhoto || null;

    const decryptedUan = profile.uanNumber ? decrypt(profile.uanNumber) : null;
    const esicNumber = profile.statutoryProfiles?.[0]?.esicIpNumber || null;

    // Return authoritative effectiveRoles + isBranchHead so frontend tabs &
    // sidebar match PermissionsGuard cleanly (fixes multi-role HR_HEAD & Branch Head).
    const extraRoles = Array.isArray((profile as any).extraRoles)
      ? ((profile as any).extraRoles as string[])
      : [];
    const effectiveRoles = Array.from(
      new Set([profile.role, ...extraRoles].filter(Boolean)),
    );
    const branchHeadCount = await this.prisma.branch.count({
      where: { companyId: profile.companyId, headEmployeeId: profile.id },
    });

    return {
      ...profile,
      extraRoles,
      effectiveRoles,
      isBranchHead: branchHeadCount > 0,
      uanNumber: decryptedUan,
      esicIpNumber: esicNumber,
      profileImage,
    };
  }

  async setPassword(dto: SetPasswordDto) {
    // S-14: Hash the incoming raw token before comparing with the stored hash
    const hashedToken = crypto
      .createHash('sha256')
      .update(dto.token)
      .digest('hex');
    // 1. Find the employee by their hashed invite token
    const employee = await this.prisma.employee.findUnique({
      where: { inviteToken: hashedToken },
    });

    if (!employee) {
      throw new UnauthorizedException('Invalid or expired invitation token');
    }

    if (
      employee.resetPasswordExpires &&
      new Date() > new Date(employee.resetPasswordExpires)
    ) {
      throw new UnauthorizedException(
        'Invitation token has expired. Please request a new invitation link.',
      );
    }

    // 2. Hash the new password
    const hashedPassword = await bcrypt.hash(dto.password, 10);

    // 3. Update the password and clear the token so it can't be used again
    const updatedEmployee = await this.prisma.employee.update({
      where: { id: employee.id },
      data: {
        password: hashedPassword,
        inviteToken: null,
        resetPasswordExpires: null,
        employmentStatus:
          employee.employmentStatus === 'INVITED'
            ? 'ACTIVE'
            : employee.employmentStatus,
      },
    });

    // 4. Generate a JWT token so they are logged in instantly
    const payload = {
      sub: updatedEmployee.id,
      email: updatedEmployee.email,
      companyId: updatedEmployee.companyId,
      role: updatedEmployee.role,
    };
    // Sync the unified User hub with the new credential
    await this.userHub.syncForEmployee(updatedEmployee.email).catch(() => {});
    return {
      access_token: await this.jwtService.signAsync(payload),
      message: 'Password set successfully!',
    };
  }

  async changePassword(employeeId: string, dto: ChangePasswordDto) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee) {
      throw new UnauthorizedException('Employee not found');
    }

    const isMatch = await bcrypt.compare(
      dto.currentPassword,
      employee.password,
    );
    if (!isMatch) {
      throw new BadRequestException('Incorrect current password');
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { password: hashedPassword },
    });
    // Sync the unified User hub with the new credential
    await this.userHub.syncForEmployee(employee.email).catch(() => {});

    return { message: 'Password updated successfully' };
  }

  async forgotPassword(email: string) {
    if (!email || typeof email !== 'string') {
      throw new BadRequestException('A valid email address is required');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const employee = await this.prisma.employee.findUnique({
      where: { email: normalizedEmail },
    });

    // Security best practice: Don't reveal if the email exists or not to prevent user enumeration
    if (!employee) {
      return { message: 'If that email exists, a reset link has been sent.' };
    }

    // 1. Generate a secure random token
    const resetToken = crypto.randomBytes(32).toString('hex');

    // 2. Hash it before saving to the DB (Security best practice)
    const passwordResetToken = crypto
      .createHash('sha256')
      .update(resetToken)
      .digest('hex');

    // 3. Set expiration (e.g., 15 minutes from now)
    const passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);

    await this.prisma.employee.update({
      where: { id: employee.id },
      data: {
        resetPasswordToken: passwordResetToken,
        resetPasswordExpires: passwordResetExpires,
      },
    });

    // 4. Send Email
    const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${resetToken}`;

    await this.emailService.sendPasswordResetEmail(normalizedEmail, resetUrl);

    return { message: 'If that email exists, a reset link has been sent.' };
  }

  async resetPassword(token: string, newPassword: string) {
    if (!token || typeof token !== 'string') {
      throw new BadRequestException('Invalid or missing reset token');
    }

    if (
      !newPassword ||
      typeof newPassword !== 'string' ||
      newPassword.length < 8
    ) {
      throw new BadRequestException(
        'Password must be at least 8 characters long',
      );
    }

    // 1. Hash the incoming token so we can compare it to the DB
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    // 2. Find the user with this token, ensuring it hasn't expired
    const employee = await this.prisma.employee.findFirst({
      where: {
        resetPasswordToken: hashedToken,
        resetPasswordExpires: { gt: new Date() }, // Check if expiration is greater than right now
      },
    });

    if (!employee) {
      throw new BadRequestException('Token is invalid or has expired');
    }

    // 3. Hash the new password and clear the tokens
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await this.prisma.employee.update({
      where: { id: employee.id },
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpires: null,
        // v3.45.0 — Clearing inviteToken prevents bulk-imported / invited users
        // who reset their password (email or WhatsApp) from being permanently
        // locked out with "Your invitation link has expired" on login.
        inviteToken: null,
        employmentStatus:
          employee.employmentStatus === 'INVITED'
            ? 'ACTIVE'
            : employee.employmentStatus,
      },
    });
    // Sync the unified User hub with the new credential
    await this.userHub.syncForEmployee(employee.email).catch(() => {});

    // 4. Record audit log
    await this.auditService.logAction(
      employee.companyId,
      employee.id,
      'UPDATE',
      'Employee',
      employee.id,
      null,
      { field: 'password', reason: 'PASSWORD_RESET' },
    );

    return { message: 'Password has been reset successfully' };
  }

  async getPermissions(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        companyId: true,
        departmentId: true,
        roleId: true,
        designationId: true,
        designation: true,
        role: true,
        extraRoles: true,
        branchId: true,
        branchAccess: true,
      },
    });

    // v3.30.0 — merge flexible access grants (user/department/role/designation
    // scoped) into the designation defaults. Grants are additive: they widen
    // access, never narrow it.
    const grants = employee
      ? await this.accessGrants.getGrantMapForEmployee(employee.companyId, employee)
      : new Map();

    const extraRoles = Array.isArray((employee as any)?.extraRoles)
      ? ((employee as any).extraRoles as string[])
      : [];
    const effectiveRoles = Array.from(
      new Set([employee?.role, ...extraRoles].filter(Boolean) as string[]),
    );

    return {
      designation: employee?.designation || null,
      role: employee?.role || null,
      extraRoles,
      effectiveRoles,
      ownBranchId: employee?.branchId || null,
      branchAccess: employee?.branchAccess ?? [],
      // v3.30.0 payload
      grants: Object.fromEntries(
        Array.from(grants.entries()).map(([k, v]) => [k, { sidebar: v.sidebar, actions: Array.from(v.actions) }]),
      ),
    };
  }
}
