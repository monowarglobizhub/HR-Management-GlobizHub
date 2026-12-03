import { BadRequestException, ForbiddenException } from '@nestjs/common';

/**
 * No one may approve (or reject) their own request — managerial-level
 * approvers included. A branch/finance manager who raised a request cannot
 * release the funds themselves: the request stays pending and is actioned by
 * their higher authority (their reporting manager, the next approval level,
 * or the company admins/HR).
 */
export function assertNotSelfApproval(
  approverId: string | undefined | null,
  beneficiaryId: string,
  what = 'request',
) {
  if (approverId && approverId === beneficiaryId) {
    throw new ForbiddenException(
      `Self-approval is not allowed: you raised this ${what} yourself. It has been routed to your higher authority for approval/rejection.`,
    );
  }
}

/** A rejection MUST carry a reason — it is stored and shown to the requester. */
export function requireRejectionReason(reason?: string | null): string {
  const trimmed = (reason ?? '').trim();
  if (!trimmed) {
    throw new BadRequestException('A rejection reason is required — tell the requester why it was rejected');
  }
  return trimmed;
}
