import { IsOptional, IsString } from 'class-validator';

export class QueryAttendanceRecordsDto {
  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  /** Optional branch scope — filters employees by their branch or their department's branch. */
  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  search?: string;
}
