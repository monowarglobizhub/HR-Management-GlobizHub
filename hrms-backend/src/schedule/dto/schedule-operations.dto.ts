import {
  IsString,
  IsOptional,
  IsBoolean,
  IsArray,
  IsDateString,
  IsInt,
  IsIn,
  Min,
  Max,
} from 'class-validator';
/** Role values accepted for criteria-based bulk shift assignment. */
export const ASSIGNABLE_EMPLOYEE_ROLES = [
  'SUPER_ADMIN',
  'OWNER',
  'HR_HEAD',
  'MANAGER',
  'EMPLOYEE',
] as const;

export class BulkAssignScheduleDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  employeeIds?: string[];

  @IsOptional()
  @IsString()
  departmentId?: string;

  /**
   * Target every ACTIVE employee of a branch (optionally combined with the
   * other criteria — all provided criteria are AND-ed together).
   */
  @IsOptional()
  @IsString()
  branchId?: string;

  /** Target every ACTIVE employee with this org role. */
  @IsOptional()
  @IsIn(ASSIGNABLE_EMPLOYEE_ROLES as unknown as string[])
  role?: string;

  @IsOptional()
  @IsString()
  shiftId?: string;

  @IsOptional()
  @IsBoolean()
  isDayOff?: boolean;

  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  daysOfWeek?: number[]; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

  @IsOptional()
  @IsBoolean()
  overrideConflict?: boolean;

  @IsOptional()
  @IsString()
  overrideReason?: string;

  /**
   * true (default): existing assignments on the target dates are overwritten
   * (historical bulk-assign behaviour). false: employees who already have ANY
   * schedule on a target date are SKIPPED so existing rosters are preserved.
   */
  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;
}

export class BulkAssignDepartmentDto {
  @IsString()
  departmentId: string;

  @IsOptional()
  @IsString()
  shiftId?: string;

  @IsOptional()
  @IsBoolean()
  isDayOff?: boolean;

  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  daysOfWeek?: number[]; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

  /**
   * false (default): employees who already have any schedule assignment on a
   * target date are SKIPPED so existing rosters are never clobbered.
   * true: existing assignments on the target dates are overwritten.
   */
  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;
}

export class RotationPatternStepDto {
  @IsOptional()
  @IsString()
  shiftId?: string | null;

  @IsOptional()
  @IsBoolean()
  isDayOff?: boolean;
}

export class ApplyRotationPatternDto {
  @IsArray()
  @IsString({ each: true })
  employeeIds: string[];

  @IsDateString()
  startDate: string;

  @IsInt()
  @Min(1)
  @Max(52)
  cycles: number; // Number of times the pattern repeats

  @IsArray()
  pattern: RotationPatternStepDto[];

  @IsOptional()
  @IsBoolean()
  overrideConflict?: boolean;

  @IsOptional()
  @IsString()
  overrideReason?: string;
}

export class QueryRosterMatrixDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;
}
