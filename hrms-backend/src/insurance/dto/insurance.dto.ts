import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const INSURANCE_SCHEME_TYPES = ['LIC', 'HEALTH', 'NPS', 'OTHER'] as const;
export type InsuranceSchemeTypeValue = (typeof INSURANCE_SCHEME_TYPES)[number];

export const INSURANCE_TAX_SECTIONS = ['80C', '80D'] as const;
export type InsuranceTaxSectionValue = (typeof INSURANCE_TAX_SECTIONS)[number];

export const INSURANCE_ENROLLMENT_STATUSES = [
  'REQUESTED',
  'ACTIVE',
  'CANCELLED',
] as const;
export type InsuranceEnrollmentStatusValue =
  (typeof INSURANCE_ENROLLMENT_STATUSES)[number];

// ─────────────────────────────────────────────
// Admin: scheme catalog
// ─────────────────────────────────────────────

export class CreateInsuranceSchemeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsIn(INSURANCE_SCHEME_TYPES as unknown as string[])
  schemeType?: InsuranceSchemeTypeValue;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  provider?: string | null;

  // OLD-regime tax section the premium qualifies under: "80C" | "80D" | null
  @IsOptional()
  @IsIn(INSURANCE_TAX_SECTIONS as unknown as string[])
  taxSection?: InsuranceTaxSectionValue | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultPremium?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}

export class UpdateInsuranceSchemeDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsIn(INSURANCE_SCHEME_TYPES as unknown as string[])
  schemeType?: InsuranceSchemeTypeValue;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  provider?: string | null;

  @IsOptional()
  @IsIn(INSURANCE_TAX_SECTIONS as unknown as string[])
  taxSection?: InsuranceTaxSectionValue | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultPremium?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @Type(() => Boolean)
  active?: boolean;
}

// ─────────────────────────────────────────────
// Admin: enrollments
// ─────────────────────────────────────────────

export class AdminCreateEnrollmentDto {
  @IsString()
  employeeId: string;

  @IsString()
  schemeId: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  policyNumber?: string | null;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  monthlyPremium: number;

  @IsDateString()
  startDate: string;

  @IsOptional()
  @IsDateString()
  endDate?: string | null;
}

export class UpdateEnrollmentDto {
  // approve: REQUESTED -> ACTIVE; cancel: -> CANCELLED
  @IsOptional()
  @IsIn(INSURANCE_ENROLLMENT_STATUSES as unknown as string[])
  status?: InsuranceEnrollmentStatusValue;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  monthlyPremium?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  policyNumber?: string | null;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string | null;
}

export class ListEnrollmentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1970)
  @Max(2200)
  year?: number;

  @IsOptional()
  @IsIn(INSURANCE_ENROLLMENT_STATUSES as unknown as string[])
  status?: InsuranceEnrollmentStatusValue;
}

// ─────────────────────────────────────────────
// Employee self-service
// ─────────────────────────────────────────────

export class SelfRequestEnrollmentDto {
  @IsString()
  schemeId: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  policyNumber?: string | null;

  // Defaults to the scheme's defaultPremium when omitted
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  monthlyPremium?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;
}

// ─────────────────────────────────────────────
// Employee self-service tax regime choice
// (PATCH /employees/me/tax-regime — drives MonthlyTdsService)
// ─────────────────────────────────────────────

export const TAX_REGIMES = ['OLD', 'NEW'] as const;
export type TaxRegimeValue = (typeof TAX_REGIMES)[number];

export class UpdateTaxRegimeDto {
  @IsIn(TAX_REGIMES as unknown as string[])
  taxRegime: TaxRegimeValue;

  // Optional age so senior-citizen deduction limits (80D ₹50k) apply
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120)
  taxAge?: number;
}
