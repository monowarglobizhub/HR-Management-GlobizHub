import {
  IsArray,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class BulkImportEmployeeRowDto {
  /**
   * v3.32.1 — optional single-column name ("Employee Full Name").
   * Split server-side into first/last when those are missing.
   */
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  // v3.24.0 — optional: rows without an email import with a minted
  // @noemail.local placeholder and an auto-generated Employee ID.
  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsString()
  designation?: string;

  @IsOptional()
  @IsString()
  role?: string;

  // v3.22: optional enrichment columns for the bulk import template
  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsOptional()
  @IsString()
  branch?: string;

  @IsOptional()
  @IsString()
  joiningDate?: string;

  // PERMANENT / PROBATIONARY / CONTRACT / INTERN / FREELANCER — accepted for
  // round-tripping the template; the Employee model has no contract-type
  // field, so the value is echoed back as a per-row warning instead of stored.
  @IsOptional()
  @IsString()
  employmentType?: string;

  // MALE / FEMALE / OTHER (matched case-insensitively; unknown → warning)
  @IsOptional()
  @IsString()
  gender?: string;

  // ── v3.23.0 — salary + journey columns (advanced import) ──────────────────
  /** Quoted salary figure — meaning depends on salaryBasis (gross / basic /
   *  annual CTC). Accepts 25,000 / 25000 / ₹25,000 / 2,40,000. */
  @IsOptional()
  @IsString()
  salary?: string;

  /** Per-row basis override: GROSS | BASIC | CTC_ANNUAL | NONE. */
  @IsOptional()
  @IsString()
  salaryBasis?: string;

  /** Probation length in months (default 3 when absent). */
  @IsOptional()
  @IsString()
  probationMonths?: string;

  /** UAN / PF account number — marks the employee PF-enrolled. */
  @IsOptional()
  @IsString()
  uanNumber?: string;

  @IsOptional()
  @IsString()
  pfAccountNumber?: string;

  @IsOptional()
  @IsString()
  confirmationDate?: string;
}

export class BulkImportEmployeesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BulkImportEmployeeRowDto)
  employees: BulkImportEmployeeRowDto[];

  /** v3.23.0 — what the imported salary figure means for rows that don't
   *  carry their own Salary Basis column: GROSS (default) | BASIC |
   *  CTC_ANNUAL | NONE (skip salary entirely). */
  @IsOptional()
  @IsIn(['GROSS', 'BASIC', 'CTC_ANNUAL', 'NONE'])
  salaryBasis?: string;
}
