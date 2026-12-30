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

  // ── v3.43.0 — bank details columns (round-trip with the export template's
  // "PAN / Bank A/C / IFSC" columns). Encrypted at rest by the service layer.
  @IsOptional()
  @IsString()
  bankName?: string;

  @IsOptional()
  @IsString()
  accountNumber?: string;

  @IsOptional()
  @IsString()
  ifscCode?: string;

  @IsOptional()
  @IsString()
  panNumber?: string;

  @IsOptional()
  @IsString()
  confirmationDate?: string;

  // ── v3.39.0 — salary-template component columns (advanced import) ─────────
  // When a salaryTemplateId is sent at the request level, these explicit
  // monthly values (parsed from mapped file columns) override the template's
  // computed percentages component-by-component; unmapped components keep
  // the template math. Without a template they still enrich the default
  // Register-of-Wages split. All values are monthly INR amounts except
  // ctcAnnual, which is the yearly CTC figure.
  /** Annual CTC — full template mapping source (yearly amount). */
  @IsOptional()
  @IsString()
  ctcAnnual?: string;

  @IsOptional()
  @IsString()
  monthlyBasic?: string;

  @IsOptional()
  @IsString()
  monthlyHra?: string;

  /** Monthly dearness allowance (DA). */
  @IsOptional()
  @IsString()
  monthlyDa?: string;

  @IsOptional()
  @IsString()
  monthlyConveyance?: string;

  @IsOptional()
  @IsString()
  monthlyMedical?: string;

  @IsOptional()
  @IsString()
  monthlySpecial?: string;

  /** Employer PF contribution (monthly) — pfContribution on the structure. */
  @IsOptional()
  @IsString()
  pfEmployerMonthly?: string;

  /** Professional tax (monthly) — usually fixed per state slab. */
  @IsOptional()
  @IsString()
  professionalTaxMonthly?: string;

  /** TDS / income-tax deduction (monthly). */
  @IsOptional()
  @IsString()
  tdsMonthly?: string;

  // v3.40.1 — statutory + deduction lines from the branch-wise payroll
  // workbook (Employee PF / Employee & Employer ESIC / Loan instalment).
  /** Employee PF share deducted from net (monthly). */
  @IsOptional()
  @IsString()
  pfEmployeeMonthly?: string;

  /** Employee ESIC share (monthly). */
  @IsOptional()
  @IsString()
  esicEmployeeMonthly?: string;

  /** Employer ESIC share (monthly, CTC component). */
  @IsOptional()
  @IsString()
  esicEmployerMonthly?: string;

  /** Loan instalment deduction (monthly). */
  @IsOptional()
  @IsString()
  loanDeductionMonthly?: string;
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

  /** v3.39.0 — optional SalaryTemplate of this company. When set, every
   *  imported salary is mapped through the template (Basic/HRA/DA % of CTC,
   *  employer PF % of Basic, fixed allowances); explicit component columns
   *  in the file override the computed values per component. */
  @IsOptional()
  @IsString()
  salaryTemplateId?: string;
}
