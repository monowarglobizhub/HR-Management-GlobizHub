import {
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class AdminSetAttendanceDto {
  /** Employee to fix attendance for (uuid) */
  @IsNotEmpty()
  @IsString()
  employeeId: string;

  /** Attendance date (YYYY-MM-DD, interpreted in the tenant timezone) */
  @IsNotEmpty()
  @IsDateString()
  date: string;

  /** Clock-in time (ISO datetime). Omit for an ABSENT / ON_LEAVE entry. */
  @IsOptional()
  @IsDateString()
  checkInTime?: string;

  /** Clock-out time (ISO datetime). Omit to leave the session open. */
  @IsOptional()
  @IsDateString()
  checkOutTime?: string;

  /** Force a status — otherwise derived from times + shift + settings */
  @IsOptional()
  @IsIn(['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE', 'LEAVE'])
  status?: string;

  /** Why the admin made this change (stored on the audit trail) */
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string;
}

// v3.42.3 — bulk re-issue: void the stuck clock for EVERY active employee
// ("all": true) or a selected set, so nobody is held hostage by a stale
// session (e.g. after a timezone fix or a forgotten mass clock-out).
export class AdminReissueClockBulkDto {
  /** Explicit employee list. Required when all !== true. */
  @IsOptional()
  @IsArray()
  employeeIds?: string[];

  /** true = every ACTIVE employee of the company. */
  @IsOptional()
  all?: boolean;

  /** Defaults to each employee's open session / tenant "today". */
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string;
}

export class AdminReissueClockDto {
  @IsNotEmpty()
  @IsString()
  employeeId: string;

  /** Defaults to the employee's "today" in the tenant timezone */
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string;
}
