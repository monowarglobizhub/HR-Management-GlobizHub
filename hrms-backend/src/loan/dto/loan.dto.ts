import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsArray,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum LoanType {
  SALARY_ADVANCE = 'SALARY_ADVANCE',
  PERSONAL_LOAN = 'PERSONAL_LOAN',
  EMERGENCY_LOAN = 'EMERGENCY_LOAN',
}

export class LoanRequestDto {
  /** Admins may file on behalf of an employee; employees always self */
  @IsOptional()
  @IsString()
  employeeId?: string;

  @IsEnum(LoanType)
  type: LoanType;

  @IsNumber()
  @IsPositive()
  principalAmount: number;

  @IsNumber()
  @Min(1)
  tenureMonths: number;

  /** Optional reason / purpose note */
  @IsOptional()
  @IsString()
  reason?: string;

  /** Month (1-12) the payroll deduction should start from */
  @IsOptional()
  @IsNumber()
  @Min(1)
  deductionStartMonth?: number;

  @IsOptional()
  @IsNumber()
  deductionStartYear?: number;
}

/** v3.7: admin edit of an existing loan (all fields optional). */
export class LoanUpdateDto {
  @IsOptional()
  @IsEnum(LoanType)
  type?: LoanType;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  principalAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  interestRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  tenureMonths?: number;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  deductionStartMonth?: number;

  @IsOptional()
  @IsNumber()
  deductionStartYear?: number;
}

export class LoanRejectionDto {
  @IsString()
  @MinLength(3)
  rejectionReason: string;
}

export class LoanRepaymentDto {
  @IsNumber()
  @IsPositive()
  amount: number;

  @IsOptional()
  @IsString()
  reference?: string;
}

export class LoanSettingsDto {
  @IsOptional()
  loanAllowSalaryAdvance?: boolean;

  @IsOptional()
  loanAllowPersonalLoan?: boolean;

  @IsOptional()
  loanAllowEmergencyLoan?: boolean;

  @IsOptional()
  @IsNumber()
  loanMaxAmount?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(1)
  loanMaxTenureMonths?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  loanDefaultInterestRate?: number;

  @IsOptional()
  loanAutoDeductFromPayroll?: boolean;
}

/** One row of the bulk loan import (frontend parses Excel, posts JSON). */
export class LoanImportRowDto {
  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsOptional()
  @IsString()
  employeeId?: string;

  /** Free text, normalized to UPPER_SNAKE (defaults to PERSONAL_LOAN) */
  @IsOptional()
  @IsString()
  loanType?: string;

  @IsNumber()
  @IsPositive()
  principal: number;

  @IsNumber()
  @IsPositive()
  emiAmount: number;

  @IsNumber()
  @Min(1)
  installmentsRemaining: number;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  description?: string;
}

export class ImportLoansDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoanImportRowDto)
  rows: LoanImportRowDto[];
}
