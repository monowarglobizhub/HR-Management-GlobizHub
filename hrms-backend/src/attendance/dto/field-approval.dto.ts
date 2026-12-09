import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * FIELD / DEPUTATION ATTENDANCE APPROVAL — decision payload used by HR Heads
 * and Department Heads to accept (or reject) a field clock-in so that it
 * counts as present.
 */
export class FieldApprovalDecisionDto {
  @IsNotEmpty()
  @IsString()
  attendanceId!: string;

  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  notes?: string;
}
