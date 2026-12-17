import { IsArray, IsOptional, IsString } from 'class-validator';

// v3.40.1 — bulk "assign a department" from the employees directory
// multi-select. An empty / omitted departmentId CLEARS the assignment.
export class BulkAssignDepartmentDto {
  @IsArray()
  @IsString()
  employeeIds: string[];

  @IsOptional()
  @IsString()
  departmentId?: string | null;
}
