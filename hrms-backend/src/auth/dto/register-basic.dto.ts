import { IsString, IsEmail, IsOptional, IsArray, IsIn, ValidateNested, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { RegisterWizardDto } from './register-wizard.dto';

/**
 * Phase 1 of the two-phase self-serve registration:
 * create the account (company + owner admin) with a verified email OTP and
 * basic details only. The organization onboarding wizard (phase 2) is opened
 * afterwards and must be completed before the HRMS is accessible.
 */
export class RegisterBasicDto {
  @IsString() companyName: string;

  @IsString() adminFirstName: string;
  @IsString() adminLastName: string;
  @IsEmail() adminEmail: string;
  @IsString() @IsOptional() adminPhone?: string;
  @IsString() @IsOptional() adminPassword?: string;

  // Optional company contact captured on the basic form (falls back to the
  // admin email when not provided — Company.email is a unique required field)
  @IsEmail() @IsOptional() email?: string;
  @IsString() @IsOptional() phone?: string;
  @IsString() @IsOptional() website?: string;

  // Company location — drives the auto-detected 12h/24h clock format
  @IsString() @IsOptional() country?: string;
  @IsString() @IsOptional() state?: string;
  @IsString() @IsOptional() city?: string;
  @IsOptional() @IsIn(['12h', '24h']) timeFormat?: string;

  // v3.24.0 — corporate identity + pincode captured at registration
  @IsString() @IsOptional() pincode?: string;
  @IsString() @IsOptional() cin?: string;
  @IsString() @IsOptional() gstin?: string;
  @IsString() @IsOptional() pan?: string;
}

/**
 * Phase 2: the organization onboarding wizard payload. The account already
 * exists (created by RegisterBasicDto), so identity fields are ignored and
 * everything else from the 10-step wizard is applied to the company.
 */
export class CompleteOnboardingDto extends RegisterWizardDto {
  @IsOptional() @Min(0) onboardingStep?: number;
}
