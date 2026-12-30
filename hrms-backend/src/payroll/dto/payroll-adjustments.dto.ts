import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class PayrollAdjustmentEntryDto {
  @IsString()
  employeeId: string;

  // null / undefined = use the attendance-derived LOP
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(62)
  lopDaysOverride?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  extraEarnings?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  extraDeductions?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class UpsertPayrollAdjustmentsDto {
  @IsInt()
  @Min(1)
  @Max(12)
  @Type(() => Number)
  month: number;

  @IsInt()
  @Min(2020)
  @Max(2100)
  @Type(() => Number)
  year: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PayrollAdjustmentEntryDto)
  adjustments: PayrollAdjustmentEntryDto[];
}
