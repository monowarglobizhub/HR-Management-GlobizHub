import { IsArray, IsString } from 'class-validator';

/**
 * v3.39.0 — bulk deactivation from the employees directory multi-select.
 * Deactivation disables the employee's login (Employee + unified User
 * isActive = false) while keeping employment history, salary structures and
 * payroll records — a reversible alternative to the exit flow.
 */
export class BulkDeactivateEmployeesDto {
  @IsArray()
  @IsString({ each: true })
  employeeIds: string[];
}
