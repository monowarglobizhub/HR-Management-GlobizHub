import { IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';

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

/** v3.23.1 — optional label for a break ("Tea break", "Lunch break", …);
 * shown in the employee's break history and on the clock widget. */
export class StartBreakDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  note?: string;
}

