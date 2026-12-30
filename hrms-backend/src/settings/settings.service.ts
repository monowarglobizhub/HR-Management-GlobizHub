import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { S3Service } from '../s3/s3.service';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';
import { detectTimeFormat } from '../common/utils/time-format.util';

const ALLOWED_SETTINGS_FIELDS = new Set([
  'companyName',
  'companyLogo',
  'showPoweredBy',
  'showVersionNo',
  'officeAddress',
  'timeZone',
  'timeFormat',
  'workingDays',
  'fiscalYear',
  'payrollCountry', // v3.12.0: payroll legislation country ("IN" today)
  'attendanceMethod',
  'officeLatitude',
  'officeLongitude',
  'allowedRadiusMeters',
  'officeWifiSsids',
  'enableGps',
  'enableWifi',
  'enableMockLocation',
  'oneDevicePerEmployee',
  'allowMultiPunch',
  'autoClockOutEnabled',
  'autoClockOutGraceMinutes',
  'enableSplitShifts',
  'breakAllowanceDailyMinutes',
  'breakAllowanceWeeklyMinutes',
  'breakAllowanceMonthlyMinutes',
  'breakEnforcement',
  'breakMovementEnabled', // v3.44.0 — break movement geofence
  'breakMovementRadiusMeters',
  'faceIdEnabled', // v3.44.0 — Face ID attendance
  'faceIdMaxDistance',
  'officeStartTime',
  'officeEndTime',
  'gracePeriodMinutes',
  'minimumHoursForFullDay',
  'halfDayMinHours',
  'defaultCasualLeaves',
  'defaultSickLeaves',
  'defaultEarnedLeaves',
  'allowMultipleDevices',
  'sessionTimeoutHours',
  'auditLogsEnabled',
  'noticePeriodDays',
  'isIpRestrictionOn',
  'officeIpAddress',
  'legalName',
  'industry',
  'registrationNumber',
  'taxId',
  'website',
  'incorporationDate',
  'officialEmail',
  'officialPhone',
  'city',
  'state',
  'country',
  'pincode',
  'themeColor',
  // Report auto-email (uses the tenant SMTP config)
  'reportEmailEnabled',
  'reportEmailFrequency',
  'reportEmailRecipients',
  'reportEmailBranchId',
  'payslipHeaderUrl',
  'payslipTemplate',
  'payslipAddressMode',
  'payslipShowBankDetails',
  'payslipShowSignature',
  'payslipSignatoryName',
  'payslipSignatoryDesignation',
  'payslipSignatureUrl',
  'payslipSecondarySignatoryName',
  'payslipSecondarySignatoryDesignation',
  'payslipSecondarySignatureUrl',
  'payslipCustomTemplates',
  'latePenaltyEnabled',
  'latePenaltyMode',
  'latePenaltyThreshold',
  'latePenaltyRate',
  'overtimeIncludesShiftSwaps',
  'employeeIdFormat',
  'employeeIdPrefix',
  'employeeIdDigits',
  'employeeIdCounter',
  'payCycleType',
  'payCycleStartDay',
  'payCycleEndDay',
  'nightShiftAllowanceRate',
]);

const NUMERIC_FIELDS = new Set([
  'officeLatitude',
  'officeLongitude',
  'allowedRadiusMeters',
  'gracePeriodMinutes',
  'minimumHoursForFullDay',
  'halfDayMinHours',
  'breakAllowanceDailyMinutes',
  'breakAllowanceWeeklyMinutes',
  'breakAllowanceMonthlyMinutes',
  'defaultCasualLeaves',
  'defaultSickLeaves',
  'defaultEarnedLeaves',
  'sessionTimeoutHours',
  'noticePeriodDays',
  'employeeIdDigits',
  'employeeIdCounter',
  'payCycleStartDay',
  'payCycleEndDay',
  'nightShiftAllowanceRate',
]);

@Injectable()
export class SettingsService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
    private s3Service: S3Service,
  ) {}

  // Get company settings (auto-creates default if missing)
  async getSettings(companyId: string) {
    let settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });

    if (!settings) {
      settings = await this.prisma.companySettings.create({
        data: {
          companyId,
          workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
        },
      });
    }

    // Include the Company location (BRANCH IS THE ROOT — state/city live on
    // the company record) so the settings UI can display and save them.
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { country: true, state: true, city: true, pincode: true },
    });

    return {
      ...settings,
      country: company?.country ?? null,
      state: company?.state ?? null,
      city: company?.city ?? null,
      zipCode: company?.pincode ?? null,
    };
  }

  // Update company settings (restricted to Admin/HR/Owner)
  async updateSettings(
    companyId: string,
    dto: UpdateCompanySettingsDto | any,
    userRole: string,
    actorId?: string,
  ) {
    if (
      userRole !== 'SUPER_ADMIN' &&
      userRole !== 'OWNER' &&
      userRole !== 'HR_HEAD' &&
      userRole !== 'MANAGER'
    ) {
      throw new ForbiddenException(
        'Only Admins or Managers can modify system settings.',
      );
    }

    const oldSettings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });

    // Sanitize and whitelist fields to prevent Prisma unknown argument crashes
    const sanitizedData: Record<string, any> = {};

    for (const [key, value] of Object.entries(dto)) {
      if (!ALLOWED_SETTINGS_FIELDS.has(key) || value === undefined) {
        continue;
      }

      // Convert numeric fields if passed as strings from form inputs
      if (NUMERIC_FIELDS.has(key)) {
        if (value === null || value === '') {
          sanitizedData[key] = null;
        } else {
          const num = Number(value);
          sanitizedData[key] = isNaN(num) ? value : num;
        }
        continue;
      }

      // Normalize working days to uppercase for consistent engine calculations
      if (key === 'workingDays' && Array.isArray(value)) {
        sanitizedData.workingDays = value
          .filter((d) => typeof d === 'string' && d.trim().length > 0)
          .map((d: string) => d.toUpperCase());
        continue;
      }

      sanitizedData[key] = value;
    }

    // Location fields live on the Company record (BRANCH IS THE ROOT — the
    // company HQ location drives branch-wise org + billing), not on settings
    const companyLocation: Record<string, any> = {};
    for (const key of ['city', 'state', 'country', 'zipCode']) {
      if (sanitizedData[key] !== undefined) {
        companyLocation[key] = sanitizedData[key];
        delete sanitizedData[key];
      }
    }
    if (Object.keys(companyLocation).length > 0) {
      await this.prisma.company
        .update({ where: { id: companyId }, data: companyLocation })
        .catch(() => {});
    }

    // Auto-detect the company-wide 12h/24h clock format from the location
    // when the admin did not explicitly choose one
    if (
      sanitizedData.timeFormat === undefined &&
      (companyLocation.state || companyLocation.city || companyLocation.country)
    ) {
      const company = await this.prisma.company
        .findUnique({
          where: { id: companyId },
          select: { country: true, state: true },
        })
        .catch(() => null);
      sanitizedData.timeFormat = detectTimeFormat(
        companyLocation.country ?? company?.country ?? undefined,
        companyLocation.state ?? company?.state ?? undefined,
      );
    }

    // Use UPSERT for safety: Update if it exists, create if missing
    const newSettings = await this.prisma.companySettings.upsert({
      where: { companyId },
      update: sanitizedData,
      create: {
        companyId,
        workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
        ...sanitizedData,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'CompanySettings',
      newSettings.id,
      oldSettings,
      newSettings,
    );

    return newSettings;
  }

  // ── v3.9.8: Company logo (branding) ─────────────────────────────────────
  // file=null clears the logo ("no logo — org name only" mode). Admins only.
  async updateCompanyLogo(
    companyId: string,
    file: any | null,
    userRole: string,
    actorId?: string, kind?: string,
    ) {
    if (
      userRole !== 'SUPER_ADMIN' &&
      userRole !== 'OWNER' &&
      userRole !== 'HR_HEAD' &&
      userRole !== 'MANAGER'
    ) {
      throw new ForbiddenException(
        'Only Admins or Managers can change company branding.',
      );
    }

    const oldSettings = await this.prisma.companySettings.findUnique({
      where: { companyId },
    });

    let logoUrl: string | null = null;
    if (file) {
      // SVG removed to prevent stored XSS when uploaded to public buckets / S3.
      const okTypes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!okTypes.includes(file.mimetype)) {
        throw new BadRequestException(
          'Logo must be a PNG, JPG or WEBP image.',
        );
      }
      if (file.size > 2 * 1024 * 1024) {
        throw new BadRequestException('Logo must be 2 MB or smaller.');
      }
      logoUrl = await this.s3Service.uploadFile(file, 'company-logos');
    }

    // v3.29.0 — separate branding surfaces: the sidebar mark, the payslip
    // header mark and the general/report logo are uploaded independently.
    const LOGO_COLUMN: Record<string, string> = {
      general: 'companyLogo',
      sidebar: 'sidebarLogo',
      payslip: 'payslipLogo',
      signature: 'payslipSignatureUrl',
      secondarySignature: 'payslipSecondarySignatureUrl',
    };
    const column = LOGO_COLUMN[(kind || 'general').toLowerCase()] || 'companyLogo';

    const settings = await this.prisma.companySettings.upsert({
      where: { companyId },
      update: { [column]: logoUrl },
      create: {
        companyId,
        workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
        [column]: logoUrl,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'CompanySettings',
      settings.id,
      { [column]: oldSettings?.[column] ?? null },
      { [column]: logoUrl },
    );

    return settings;
  }


  /**
   * v3.29.0 — effective sidebar branding for the tenant sidebar footer:
   * platform-wide defaults (SystemConfig.platformBranding, super-admin
   * editable) AND-ed with the organization's own toggles.
   */
  async getSidebarBranding(companyId: string) {
    const [settings, sys] = await Promise.all([
      this.prisma.companySettings.findUnique({
        where: { companyId },
        select: {
          showPoweredBy: true,
          showVersionNo: true,
          companyLogo: true,
          sidebarLogo: true,
          payslipLogo: true,
        },
      }),
      this.prisma.systemConfig.findUnique({ where: { singletonKey: 'GLOBAL' } }),
    ]);
    const platform = (sys?.platformBranding as any) || {};
    const platformPowered = platform.showPoweredBy !== false;
    const platformVersion = platform.showVersionNo !== false;
    return {
      showPoweredBy: platformPowered && settings?.showPoweredBy !== false,
      showVersionNo: platformVersion && settings?.showVersionNo !== false,
      companyLogo: settings?.companyLogo ?? null,
      sidebarLogo: settings?.sidebarLogo ?? null,
      payslipLogo: settings?.payslipLogo ?? null,
    };
  }
}