import { IsOptional, IsString, IsIn } from 'class-validator';

export class QueryEmployeesDto {
  @IsOptional()
  @IsString()
  status?: string; // 'ALL' | 'ACTIVE' | 'INVITED' | 'ONBOARDING' | 'NOTICE_PERIOD' | 'TERMINATED' | 'RESIGNED'

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  branchId?: string; // 'all' or Branch id — branch-wise employee filtering

  @IsOptional()
  @IsString()
  role?: string;

  // ── v3.23.0 — journey / statutory / type filters ──────────────────────────
  @IsOptional()
  @IsIn(['ALL', 'FULL_TIME', 'PART_TIME', 'INTERN', 'CONTRACT'])
  employmentType?: string; // work type filter

  @IsOptional()
  @IsIn(['ALL', 'PROBATION', 'CONFIRMED'])
  journeyPhase?: string; // probation pipeline vs confirmed staff

  @IsOptional()
  @IsIn(['ALL', 'PF', 'NO_PF', 'ESI', 'NO_ESI'])
  statutory?: string; // salary-type grouping: enrolled vs not in PF / ESI

  @IsOptional()
  @IsString()
  joinedFrom?: string; // ISO date — joined on/after

  @IsOptional()
  @IsString()
  joinedTo?: string; // ISO date — joined on/before
}
