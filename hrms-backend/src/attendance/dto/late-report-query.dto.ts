import { IsOptional, IsString } from 'class-validator';

export class LateReportQueryDto {
  /** Calendar month 1-12 (defaults to the current tenant-timezone month) */
  @IsOptional()
  @IsString()
  month?: string;

  /** 4-digit year (defaults to the current tenant-timezone year) */
  @IsOptional()
  @IsString()
  year?: string;

  /** Optional branch scope — filters by employee.department.branchId */
  @IsOptional()
  @IsString()
  branchId?: string;
}
