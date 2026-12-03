import {
  IsOptional,
  IsString,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { EmployeeRole } from '../../../generated/prisma/client';

/**
 * #11: Admin-issued login for staff WITHOUT an email (security guards,
 * field workers). The admin sets a username + password from this side;
 * /auth/login resolves the username (or the employee code) as the identifier.
 */

const USERNAME_RULES = /^[a-zA-Z0-9._-]{3,40}$/;

export class LoginAccessDto {
  @IsOptional()
  @IsString()
  @Matches(USERNAME_RULES, {
    message:
      'Username may contain letters, numbers, dot, underscore and hyphen (3-40 characters).',
  })
  loginUsername?: string;

  @IsOptional()
  @IsString()
  @MinLength(6, { message: 'Password must be at least 6 characters long.' })
  @MaxLength(72)
  password?: string;

  // When true the backend generates a strong password and returns it ONCE
  @IsOptional()
  @IsBoolean()
  autoGenerate?: boolean;
}

export class CreateDirectEmployeeDto {
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEnum(EmployeeRole)
  role?: EmployeeRole;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  designationId?: string;

  @IsOptional()
  @IsString()
  reportingManagerId?: string;

  // BRANCH IS THE ROOT — explicit branch, else inherited from the department
  @IsOptional()
  @IsString()
  branchId?: string;

  // Optional — auto-generated from Company Settings when omitted
  @IsOptional()
  @IsString()
  employeeCode?: string;

  // Optional — defaults to the employee code when omitted
  @IsOptional()
  @Matches(USERNAME_RULES, {
    message:
      'Username may contain letters, numbers, dot, underscore and hyphen (3-40 characters).',
  })
  loginUsername?: string;

  // Optional — auto-generated (and returned once) when omitted
  @IsOptional()
  @IsString()
  @MinLength(6, { message: 'Password must be at least 6 characters long.' })
  @MaxLength(72)
  password?: string;
}
