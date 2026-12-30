import {
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ArrayMinSize,
  ArrayMaxSize,
} from 'class-validator';

export class ClockInDto {
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  // FIELD / DEPUTATION ATTENDANCE: GPS accuracy in meters as reported by the
  // device; stored on the attendance record for field punches.
  @IsOptional()
  @IsNumber()
  accuracy?: number;

  // Optional raw / reverse-geocoded address text sent by the client.
  @IsOptional()
  @IsString()
  address?: string;

  // Optional label of the deputation point / outsource client location the
  // employee is marking attendance at. When omitted, the active
  // OutsourcePlacement's client name is used automatically.
  @IsOptional()
  @IsString()
  deputationPoint?: string;

  // Branch-wise attendance: the branch/location the employee is marking
  // attendance at. When omitted, the employee's department branch is used.
  @IsOptional()
  @IsString()
  branchId?: string;

  // v3.24.0 — SSID the device reports for branch Wi-Fi verification
  // (Verification Method B2). Optional; validated only when the effective
  // branch/company configures office Wi-Fi SSIDs.
  @IsOptional()
  @IsString()
  @MaxLength(64)
  wifiSsid?: string;
}

export class ClockOutDto {
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  // v3.40.6 — device-reported Wi-Fi SSID / accuracy so clock-out runs the
  // same GPS-or-WiFi verification chain as clock-in.
  @IsOptional()
  @IsString()
  wifiSsid?: string;

  @IsOptional()
  @IsNumber()
  accuracy?: number;
}

/** v3.44.0 — break movement geofence: break-start carries the device GPS +
 * the break type so the movement report can show WHERE each break began.
 * The note stays the human label ("Tea break", …) shown in history. */
export class StartBreakDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  note?: string;

  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  // TEA | LUNCH | PERSONAL | OTHER (free text is clamped server-side)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  breakType?: string;
}

/** v3.44.0 — break-end carries the device GPS so the movement report can
 * show the full out → in path of every break. */
export class EndBreakDto {
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;
}

// ==========================================
// v3.44.0 — FACE ID / BIOMETRIC ATTENDANCE
// The browser computes a 128-d face descriptor from the camera at punch
// time; the server matches it against enrolled descriptors and clocks the
// matched employee in/out (all the normal geofence rules still apply).
// ==========================================
export class FaceClockDto {
  /** Live 128-d face descriptor captured from the camera. */
  @IsArray()
  @ArrayMinSize(64)
  @ArrayMaxSize(512)
  @IsNumber({}, { each: true })
  descriptor!: number[];

  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  wifiSsid?: string;

  @IsOptional()
  @IsString()
  branchId?: string;
}

export class FaceEnrollDto {
  /** 1–5 descriptor samples captured at enrollment time (averaged on the
   * server into multiple stored vectors for robust matching). */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  descriptors!: number[][];

  @IsOptional()
  @IsString()
  photoUrl?: string;

  // HR / kiosk enrollment for another employee (self when omitted)
  @IsOptional()
  @IsString()
  employeeId?: string;
}
