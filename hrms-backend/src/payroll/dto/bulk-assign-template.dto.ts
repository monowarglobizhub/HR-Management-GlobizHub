import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Bulk salary-template assignment (CEO req, Dec 2026): assign ONE salary
 * template to MANY employees in a single request, with either a COMMON CTC
 * (single annual value applied to everyone) or INDIVIDUAL CTCs
 * (per-employee annual values).
 *
 * CTC values are ANNUAL, matching the existing single-assign flow on the
 * Payroll Admin screen ("Annual CTC (₹)").
 */
export enum BulkCtcMode {
  COMMON = 'COMMON',
  INDIVIDUAL = 'INDIVIDUAL',
}

export class IndividualCtcEntryDto {
  @IsString()
  employeeId: string;

  /** Annual CTC for this employee. Must be > 0. */
  @IsNumber()
  @Type(() => Number)
  @IsPositive()
  ctc: number;
}

export class BulkAssignTemplateDto {
  @IsString()
  templateId: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  employeeIds: string[];

  @IsEnum(BulkCtcMode)
  ctcMode: BulkCtcMode;

  /** Required when ctcMode = COMMON. Annual CTC applied to every employee. */
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @IsPositive()
  commonCtc?: number;

  /** Required when ctcMode = INDIVIDUAL — every selected employee needs an entry. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IndividualCtcEntryDto)
  individualCtcs?: IndividualCtcEntryDto[];
}
