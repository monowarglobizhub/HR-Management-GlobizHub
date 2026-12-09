import { IsNumber, IsOptional, IsString } from 'class-validator';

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
}

export class ClockOutDto {
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;
}
