import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Roles that always see every branch, regardless of branchAccess. */
export const UNRESTRICTED_BRANCH_ROLES = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'];

export interface ViewerScope {
  id: string;
  role: string;
  branchId?: string | null;
  branchAccess: string[];
}

/** Load the requesting employee's branch scope. Returns null when unknown. */
export async function loadViewer(prisma: PrismaService, employeeId?: string): Promise<ViewerScope | null> {
  if (!employeeId) return null;
  const e = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, role: true, branchId: true, branchAccess: true },
  });
  if (!e) return null;
  return { ...e, branchAccess: e.branchAccess ?? [] };
}

export function isBranchUnrestricted(viewer: ViewerScope | null): boolean {
  if (!viewer) return true;
  if (UNRESTRICTED_BRANCH_ROLES.includes(viewer.role)) return true;
  return (viewer.branchAccess ?? []).length === 0;
}

/** 403 when the viewer explicitly requests a branch outside their allowed set. */
export function assertBranchAllowed(viewer: ViewerScope | null, branchId?: string | null) {
  if (!viewer || isBranchUnrestricted(viewer)) return;
  if (!branchId || branchId === 'all') return; // "all" narrows to the allowed set instead
  if (!viewer.branchAccess.includes(branchId)) {
    throw new ForbiddenException('Your access is limited to specific branches — this branch is not in your list');
  }
}

/**
 * AND-chunk restricting rows to the viewer's allowed branches (and the
 * requested one). null = no extra filter needed.
 * Matches employees with a direct branchId or via their department's branch.
 */
export function branchScopeChunk(
  viewer: ViewerScope | null,
  requestedBranchId?: string | null,
): Record<string, unknown> | null {
  const requested = requestedBranchId && requestedBranchId !== 'all' ? [requestedBranchId] : null;
  const allowed = viewer && !isBranchUnrestricted(viewer) ? viewer.branchAccess : null;
  const effective = allowed ? (requested ? requested.filter((b) => allowed.includes(b)) : allowed) : requested;
  if (allowed && (!effective || effective.length === 0)) return { id: '__none__' };
  if (effective && effective.length) {
    return { OR: [{ branchId: { in: effective } }, { department: { branchId: { in: effective } } }] };
  }
  return null;
}

/** AND-chunk for tables that carry a direct branchId column (e.g. Attendance). */
export function directBranchScopeChunk(
  viewer: ViewerScope | null,
  requestedBranchId?: string | null,
): Record<string, unknown> | null {
  const requested = requestedBranchId && requestedBranchId !== 'all' ? [requestedBranchId] : null;
  const allowed = viewer && !isBranchUnrestricted(viewer) ? viewer.branchAccess : null;
  const effective = allowed ? (requested ? requested.filter((b) => allowed.includes(b)) : allowed) : requested;
  if (allowed && (!effective || effective.length === 0)) return { id: '__none__' };
  if (effective && effective.length) return { branchId: { in: effective } };
  return null;
}
