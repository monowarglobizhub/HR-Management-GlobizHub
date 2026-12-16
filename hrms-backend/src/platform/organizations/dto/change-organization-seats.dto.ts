import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

/**
 * v3.33.0 — super-admin seat adjustment for any organization.
 * Provide either an absolute `seats` value or a relative `addSeats` delta.
 */
export class ChangeOrganizationSeatsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  seats?: number;

  @IsOptional()
  @IsInt()
  @Min(-100000)
  @Max(100000)
  addSeats?: number;

  @IsOptional()
  @IsString()
  reason?: string;
}
