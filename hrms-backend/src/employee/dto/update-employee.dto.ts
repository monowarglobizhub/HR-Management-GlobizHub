import { IsString, IsEmail, IsOptional, IsEnum, IsBoolean } from 'class-validator';
import { EmployeeRole } from '../../../generated/prisma/client'; // Import the strict enum from Prisma!

export class UpdateEmployeeDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsEnum(EmployeeRole)
  role?: EmployeeRole;

  @IsOptional()
  @IsString()
  designationId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  // BRANCH IS THE ROOT — ''/null clears the assignment
  @IsOptional()
  @IsString()
  branchId?: string | null;

  @IsOptional()
  @IsString()
  reportingManagerId?: string;

  @IsOptional()
  @IsString()
  employeeCode?: string | null;

  @IsOptional()
  @IsString()
  uanNumber?: string;

  @IsOptional()
  @IsString()
  esicIpNumber?: string;

  @IsOptional()
  @IsString()
  establishmentId?: string;

  /**
   * Field-staff flag: when the company's settings.fieldStaffUnrestricted is
   * enabled, field staff may clock in from anywhere (geofence bypass).
   */
  @IsOptional()
  @IsBoolean()
  isFieldStaff?: boolean;
}
