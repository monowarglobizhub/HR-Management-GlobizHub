import {
  IsString,
  IsOptional,
  IsNumber,
  IsBoolean,
  IsArray,
  IsIn,
  Min,
  Max,
} from 'class-validator';

export class UpdateCompanySettingsDto {
  // General
  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  companyLogo?: string;

  // v3.9.8: "Powered by GlobizHR" footer on generated PDFs (paid plans hide it)
  @IsBoolean()
  @IsOptional()
  showPoweredBy?: boolean;

  @IsString()
  @IsOptional()
  officeAddress?: string;

  @IsString()
  @IsOptional()
  timeZone?: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  workingDays?: string[];

  @IsString()
  @IsOptional()
  fiscalYear?: string;

  // Attendance Configuration
  @IsString()
  @IsOptional()
  attendanceMethod?: string;

  @IsNumber()
  @IsOptional()
  officeLatitude?: number;

  @IsNumber()
  @IsOptional()
  officeLongitude?: number;

  @IsNumber()
  @IsOptional()
  allowedRadiusMeters?: number;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  officeWifiSsids?: string[];

  @IsBoolean()
  @IsOptional()
  enableGps?: boolean;

  @IsBoolean()
  @IsOptional()
  enableWifi?: boolean;

  @IsBoolean()
  @IsOptional()
  enableMockLocation?: boolean;

  @IsBoolean()
  @IsOptional()
  oneDevicePerEmployee?: boolean;

  @IsBoolean()
  @IsOptional()
  allowMultiPunch?: boolean;
  // v3.42.6 — auto clock-out at shift end
  autoClockOutEnabled?: boolean;
  autoClockOutGraceMinutes?: number;

  @IsBoolean()
  @IsOptional()
  enableSplitShifts?: boolean;

  // Shift Settings
  @IsString()
  @IsOptional()
  officeStartTime?: string;

  @IsString()
  @IsOptional()
  officeEndTime?: string;

  @IsNumber()
  @IsOptional()
  gracePeriodMinutes?: number;

  @IsNumber()
  @Min(1)
  @Max(24)
  @IsOptional()
  minimumHoursForFullDay?: number;

  @IsNumber()
  @Min(0.5)
  @Max(12)
  @IsOptional()
  halfDayMinHours?: number;

  // v3.21.0 Break policy — company-wide defaults (employees may override).
  @IsNumber()
  @Min(0)
  @IsOptional()
  breakAllowanceDailyMinutes?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  breakAllowanceWeeklyMinutes?: number | null;

  @IsNumber()
  @Min(0)
  @IsOptional()
  breakAllowanceMonthlyMinutes?: number | null;

  @IsIn(['WARN', 'BLOCK'])
  @IsOptional()
  breakEnforcement?: string;

  // ── v3.44.0 — Break movement geofence + Face ID attendance ──────────────
  @IsBoolean()
  @IsOptional()
  breakMovementEnabled?: boolean;

  @IsNumber()
  @Min(0)
  @IsOptional()
  breakMovementRadiusMeters?: number;

  @IsBoolean()
  @IsOptional()
  faceIdEnabled?: boolean;

  @IsNumber()
  @Min(0)
  @Max(2)
  @IsOptional()
  faceIdMaxDistance?: number;

  // Leave Defaults
  @IsNumber()
  @Min(0)
  @IsOptional()
  defaultCasualLeaves?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  defaultSickLeaves?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  defaultEarnedLeaves?: number;

  // Security & Notifications
  @IsBoolean()
  @IsOptional()
  allowMultipleDevices?: boolean;

  @IsNumber()
  @Min(1)
  @IsOptional()
  sessionTimeoutHours?: number;

  @IsBoolean()
  @IsOptional()
  auditLogsEnabled?: boolean;

  // Resignation & Notice Period Policy
  @IsNumber()
  @Min(0)
  @IsOptional()
  noticePeriodDays?: number;

  @IsBoolean()
  @IsOptional()
  isIpRestrictionOn?: boolean;

  @IsString()
  @IsOptional()
  officeIpAddress?: string;

  // Corporate Identity
  @IsString()
  @IsOptional()
  legalName?: string;

  @IsString()
  @IsOptional()
  industry?: string;

  @IsString()
  @IsOptional()
  registrationNumber?: string;

  @IsString()
  @IsOptional()
  taxId?: string;

  @IsString()
  @IsOptional()
  website?: string;

  @IsString()
  @IsOptional()
  incorporationDate?: string;

  // Contact & Location
  @IsString()
  @IsOptional()
  officialEmail?: string;

  @IsString()
  @IsOptional()
  officialPhone?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  state?: string;

  @IsString()
  @IsOptional()
  country?: string;

  @IsString()
  @IsOptional()
  zipCode?: string;

  // Theme & Appearance
  @IsString()
  @IsOptional()
  themeColor?: string;

  @IsString()
  @IsOptional()
  payslipHeaderUrl?: string;

  // v3.47.0 — Global Salary Slip PDF Template, Dual Address, Signature & Late Penalty
  @IsString()
  @IsOptional()
  payslipTemplate?: string;

  // v3.49.0 — Custom/cloned/drag-and-drop payslip templates (JSON array)
  @IsOptional()
  payslipCustomTemplates?: any;

  @IsString()
  @IsOptional()
  payslipAddressMode?: string;

  @IsBoolean()
  @IsOptional()
  payslipShowBankDetails?: boolean;

  @IsBoolean()
  @IsOptional()
  payslipShowSignature?: boolean;

  @IsString()
  @IsOptional()
  payslipSignatoryName?: string;

  @IsString()
  @IsOptional()
  payslipSignatoryDesignation?: string;

  @IsString()
  @IsOptional()
  payslipSignatureUrl?: string;

  @IsString()
  @IsOptional()
  payslipSecondarySignatoryName?: string;

  @IsString()
  @IsOptional()
  payslipSecondarySignatoryDesignation?: string;

  @IsString()
  @IsOptional()
  payslipSecondarySignatureUrl?: string;

  @IsBoolean()
  @IsOptional()
  latePenaltyEnabled?: boolean;

  @IsString()
  @IsOptional()
  latePenaltyMode?: string;

  @IsNumber()
  @IsOptional()
  latePenaltyThreshold?: number;

  @IsNumber()
  @IsOptional()
  latePenaltyRate?: number;

  @IsBoolean()
  @IsOptional()
  overtimeIncludesShiftSwaps?: boolean;

  // Employee ID Format Configuration
  @IsString()
  @IsOptional()
  employeeIdFormat?: string;

  @IsString()
  @IsOptional()
  employeeIdPrefix?: string;

  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  employeeIdDigits?: number;

  @IsNumber()
  @Min(1)
  @IsOptional()
  employeeIdCounter?: number;

  // Pay Cycle Configuration
  @IsString()
  @IsOptional()
  payCycleType?: string;

  @IsNumber()
  @Min(1)
  @Max(31)
  @IsOptional()
  payCycleStartDay?: number;

  @IsNumber()
  @Min(0)
  @Max(31)
  @IsOptional()
  payCycleEndDay?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  nightShiftAllowanceRate?: number;

  // v3.12.0: payroll legislation country — India today, more countries planned
  @IsString()
  @IsIn(['IN'])
  @IsOptional()
  payrollCountry?: string;

  // ── v3.29.0 fix: scheduled report auto-email ──────────────────────────────
  // These were whitelisted in the service but missing from the DTO, so the
  // global ValidationPipe (whitelist: true) stripped them from every request —
  // the "Schedule" toggle in Settings → Email never saved.
  @IsBoolean()
  @IsOptional()
  reportEmailEnabled?: boolean;

  @IsString()
  @IsOptional()
  reportEmailFrequency?: string;

  @IsString()
  @IsOptional()
  reportEmailRecipients?: string;

  @IsString()
  @IsOptional()
  reportEmailBranchId?: string;
}