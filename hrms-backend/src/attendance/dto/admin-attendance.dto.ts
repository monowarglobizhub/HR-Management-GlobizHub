import {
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
