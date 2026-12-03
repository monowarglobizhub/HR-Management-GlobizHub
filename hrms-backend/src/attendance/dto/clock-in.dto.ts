import { IsNumber, IsOptional, IsString } from 'class-validator';

export class ClockInDto {
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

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
