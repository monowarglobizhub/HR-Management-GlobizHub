import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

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

// v3.49.0 — Bulk historical attendance import with column/row mapping
export class ImportAttendanceRowDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employeeCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  email?: string;

  /** Date string (YYYY-MM-DD, DD-MM-YYYY, or ISO datetime) */
  @IsNotEmpty()
  @IsString()
  @MaxLength(40)
  date: string;

  /** HH:MM, HH:MM:SS, 09:30 AM, or full ISO datetime */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  checkInTime?: string;

  /** HH:MM, HH:MM:SS, 06:30 PM, or full ISO datetime */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  checkOutTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ImportAttendanceDto {
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => ImportAttendanceRowDto)
  rows: ImportAttendanceRowDto[];
}
