import { IsIn, IsNotEmpty, IsString } from 'class-validator';

/**
 * v3.51.0 — Revert an APPROVED leave back to PENDING (re-approval needed) or
 * straight to REJECTED. Restricted to management roles; a mandatory reason is
 * recorded on the request, the audit log and the employee notification.
 */
export class RevertLeaveDto {
  @IsIn(['PENDING', 'REJECTED'])
  @IsNotEmpty()
  targetStatus: 'PENDING' | 'REJECTED';

  @IsString()
  @IsNotEmpty()
  reason: string;
}
