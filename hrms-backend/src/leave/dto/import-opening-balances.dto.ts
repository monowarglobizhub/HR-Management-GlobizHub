import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * One row of the opening-balance import. The frontend parses the Excel file
 * and posts plain JSON — leaveType is a free string that the service
 * normalizes to a LeaveType enum value (e.g. "Casual Leave" -> CASUAL).
 */
export class OpeningBalanceRowDto {
  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsOptional()
  @IsString()
  employeeId?: string;

  @IsString()
  leaveType: string;

  /** Authoritative used-days value for the year (overwrites, not additive) */
  @IsNumber()
  @Min(0)
  availedDays: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  entitledDays?: number;
}

export class ImportOpeningBalancesDto {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  year: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OpeningBalanceRowDto)
  rows: OpeningBalanceRowDto[];
}
