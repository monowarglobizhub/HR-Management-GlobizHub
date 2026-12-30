import { IsArray, IsString } from 'class-validator';

/**
 * v3.40.5 — replace the branch list an HR Head manages. An EMPTY array
 * clears all assignments = company-wide jurisdiction (the "HR head
 * without a branch manages all branches" rule).
 */
export class SetHrBranchAccessDto {
  // { each: true } — a value cannot be both an array and a string; per-item
  // validation is required (same fix pattern as v3.40.4's bulk DTO).
  @IsArray()
  @IsString({ each: true })
  branchIds: string[];
}
