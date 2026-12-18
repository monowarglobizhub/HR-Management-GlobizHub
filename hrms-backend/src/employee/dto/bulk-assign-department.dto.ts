import { IsArray, IsOptional, IsString } from 'class-validator';

// v3.40.1 — bulk "assign a department" from the employees directory
// multi-select. An empty / omitted departmentId CLEARS the assignment.
export class BulkAssignDepartmentDto {
  @IsArray()
  // v3.40.4 FIX — plain @IsString() on an array property can NEVER pass
  // alongside @IsArray() (a value cannot be both), so every request was
  // rejected with 400 before reaching the service. Per-item validation
  // needs the { each: true } form.
  @IsString({ each: true })
  employeeIds: string[];

  @IsOptional()
  @IsString()
  departmentId?: string | null;
}
