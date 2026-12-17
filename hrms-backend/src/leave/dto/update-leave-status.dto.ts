import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { LeaveStatus } from '../../../generated/prisma/client';

export class UpdateLeaveStatusDto {
  // v3.38.0 — the status endpoint only implements APPROVED/REJECTED; a raw
  // WITHDRAWN previously fell through both branches as a silent no-op that
  // skipped the withdraw endpoint's balance-restoration logic.
  @IsIn([LeaveStatus.APPROVED, LeaveStatus.REJECTED])
  @IsNotEmpty()
  status: LeaveStatus;

  @IsString()
  @IsOptional()
  rejectionReason?: string;
}
