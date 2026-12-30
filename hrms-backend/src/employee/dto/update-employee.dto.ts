import { IsString, IsEmail, IsOptional, IsEnum, IsBoolean, IsArray, IsIn, IsInt, Min, Max, MaxLength } from 'class-validator';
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

  // v3.40.0 — additional system roles granted on top of the primary role.
  // Only EMPLOYEE / MANAGER / HR_HEAD are accepted (OWNER / SUPER_ADMIN can
  // never be extras); owner-only assignment, same as the primary role.
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  extraRoles?: string[];

  // v3.40.0 — the FULL reporting-manager set. The FIRST id is the primary
  // manager and is mirrored into reportingManagerId; an empty array clears
  // every manager. Legacy single reportingManagerId still works and syncs
  // the join table.
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reportingManagerIds?: string[];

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

  // ── v3.43.0 — BANK DETAILS (salary disbursement) — admin/HR entry point ────
  // Encrypted at rest by the service layer (SENSITIVE_FIELDS, AES-256-GCM).
  // The service gates writes to OWNER / HR_HEAD / SUPER_ADMIN / ACCOUNTANT
  // actors; '' from the client is normalized to null (clears the value).
  @IsOptional()
  @IsString()
  @MaxLength(100)
  bankName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  accountNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  ifscCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  panNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  nationalId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  pfAccountNumber?: string | null;

  // ---- Employment profile fields (v3.10.0) — dates arrive as ISO strings ----
  @IsOptional()
  @IsString()
  dateOfBirth?: string | null;

  @IsOptional()
  @IsString()
  pastExperience?: string | null;

  @IsOptional()
  @IsString()
  qualification?: string | null;

  @IsOptional()
  @IsString()
  technicalQualifications?: string | null;

  @IsOptional()
  @IsString()
  areaOfExpertise?: string | null;

  @IsOptional()
  @IsString()
  dateOfMarriage?: string | null;

  @IsOptional()
  @IsString()
  promotionDate?: string | null;

  @IsOptional()
  @IsString()
  lastAppraisalDate?: string | null;

  @IsOptional()
  @IsString()
  lastIncrementDate?: string | null;

  @IsOptional()
  @IsString()
  skillUpgradeRequestDate?: string | null;

  /** Field-staff flag: when the company's settings.fieldStaffUnrestricted is
   * enabled, field staff may clock in from anywhere (geofence bypass).
   */
  @IsOptional()
  @IsBoolean()
  isFieldStaff?: boolean;

  // ── v3.23.0 — employee journey (join → probation → confirmed) ─────────────
  @IsOptional()
  @IsIn(['FULL_TIME', 'PART_TIME', 'INTERN', 'CONTRACT'])
  employmentType?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(36)
  probationMonths?: number;

  /** ISO date — set when the employee is confirmed; '' / null clears. */
  @IsOptional()
  @IsString()
  confirmationDate?: string | null;

  // v3.25.0 — Date of Joining. Permission-gated in the service: the owner
  // can set it for anyone (incl. themselves), HR for everyone except self.
  @IsOptional()
  @IsString()
  joiningDate?: string | null;

  // Branch-first permissions: [] = unrestricted; otherwise only these branches
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  branchAccess?: string[];
}
