import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export const CORRECTION_TYPES = [
  'CHECK_IN_OUT',
  'LATE_ARRIVAL',
  'EARLY_LEAVE',
  'OUT_PERMISSION',
  // v3.25.1 — "I want to work on the holiday": employee asks management/HR
  // for permission to work on a holiday / weekly-off; on approval the day
  // is treated as a working day and the punch counts as work.
  'HOLIDAY_WORK',
] as const;

export class TypedCorrectionFields {
  /**
   * v3.40.5 — request flavour. CHECK_IN_OUT is the legacy full correction
   * (both times). LATE_ARRIVAL patches only the check-in; EARLY_LEAVE only
   * the check-out; OUT_PERMISSION authorises a short away-window (from/to)
   * without touching the attendance clock.
   */
  @IsOptional()
  @IsIn(CORRECTION_TYPES)
  type?: (typeof CORRECTION_TYPES)[number];

  @IsOptional()
  @IsDateString()
  fromTime?: string;

  @IsOptional()
  @IsDateString()
  toTime?: string;
}

export class RequestCorrectionDto extends TypedCorrectionFields {
  @IsNotEmpty()
  @IsDateString()
  date: string;

  @IsOptional()
  @IsDateString()
  requestedCheckIn?: string;

  @IsOptional()
  @IsDateString()
  requestedCheckOut?: string;

  @IsNotEmpty()
  @IsString()
  reason: string;
}

