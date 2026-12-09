import { IsNotEmpty, IsString } from 'class-validator';

/** v3.9.7: super admin changes an organization's subscription plan. */
export class ChangeOrganizationPlanDto {
  @IsString()
  @IsNotEmpty()
  planId: string;

  @IsString()
  @IsNotEmpty()
  reason: string;
}
