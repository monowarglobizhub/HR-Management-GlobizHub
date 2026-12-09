import {
  EmployeeRole,
  Prisma,
} from '../../generated/prisma/client';

/**
 * Shared audience-selection matcher used by the Surveys module and the
 * Marquee (ticker) module.
 *
 * An audience is three optional string lists:
 *   { branchIds?, departmentIds?, roleNames? }
 * Semantics (null / undefined / empty array all mean "everyone"):
 *   - branchIds    empty -> any branch;  otherwise the employee's effective
 *                  branch must be one of them. Effective branch = the direct
 *                  Employee.branchId, falling back to the department's branch
 *                  when the employee has none (root-org-unit convention).
 *   - departmentIds empty -> any department; otherwise employee.departmentId
 *                  must be included.
 *   - roleNames    empty -> any role; otherwise the employee matches when ANY
 *                  of their role identities is selected:
 *                    * the fixed EmployeeRole enum value (EMPLOYEE, MANAGER,
 *                      HR_HEAD, OWNER, SUPER_ADMIN — compared case- and
 *                      separator-insensitively, so "Hr Head" matches HR_HEAD)
 *                    * the custom Role.name
 *                    * the Designation.name
 */

export interface AudienceSelection {
  branchIds?: string[] | null;
  departmentIds?: string[] | null;
  roleNames?: string[] | null;
}

/** Minimal employee shape the matcher needs (Prisma include / plain object). */
export interface AudienceEmployeeContext {
  branchId?: string | null;
  departmentId?: string | null;
  role: string; // EmployeeRole enum value
  department?: { branchId?: string | null } | null;
  customRole?: { name: string } | null;
  designation?: { name: string } | null;
}

/** "Hr Head" -> "HR_HEAD" so admins can type role labels loosely. */
export function normalizeRoleKey(value: string): string {
  return (value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function nonEmpty(list?: string[] | null): list is string[] {
  return Array.isArray(list) && list.length > 0;
}

/** An employee's effective branch (direct assignment, department fallback). */
export function effectiveBranchId(ctx: AudienceEmployeeContext): string | null {
  return ctx.branchId || ctx.department?.branchId || null;
}

/** All role identities the employee carries, normalized for comparison. */
export function employeeRoleKeys(ctx: AudienceEmployeeContext): string[] {
  const keys = [normalizeRoleKey(ctx.role)];
  if (ctx.customRole?.name) keys.push(ctx.customRole.name.trim().toLowerCase());
  if (ctx.designation?.name) {
    keys.push(ctx.designation.name.trim().toLowerCase());
  }
  return keys;
}

function matchRoleNames(roleNames: string[], ctx: AudienceEmployeeContext) {
  const wanted = roleNames.map((r) => r.trim()).filter(Boolean);
  const wantedNormalized = new Set(wanted.map(normalizeRoleKey));
  const wantedLower = new Set(wanted.map((r) => r.trim().toLowerCase()));
  const mine = employeeRoleKeys(ctx);
  return mine.some(
    (key) => wantedNormalized.has(key) || wantedLower.has(key),
  );
}

/**
 * In-memory audience match — used for per-employee reads (GET /marquee,
 * GET /surveys/mine) after candidate rows are fetched from the DB.
 */
export function audienceMatchesEmployee(
  audience: AudienceSelection | null | undefined,
  ctx: AudienceEmployeeContext,
): boolean {
  if (!audience) return true;

  if (nonEmpty(audience.branchIds)) {
    const myBranch = effectiveBranchId(ctx);
    if (!myBranch || !audience.branchIds.includes(myBranch)) return false;
  }

  if (nonEmpty(audience.departmentIds)) {
    if (!ctx.departmentId || !audience.departmentIds.includes(ctx.departmentId)) {
      return false;
    }
  }

  if (nonEmpty(audience.roleNames) && !matchRoleNames(audience.roleNames, ctx)) {
    return false;
  }

  return true;
}

/**
 * Prisma WHERE fragment for "employees matching this audience" — used for
 * tenant-wide counts (assigned employee count, admin listings).
 */
export function buildEmployeeAudienceWhere(
  audience: AudienceSelection | null | undefined,
): Prisma.EmployeeWhereInput {
  const where: Prisma.EmployeeWhereInput = {};
  const or: Prisma.EmployeeWhereInput[] = [];
  const andConditions: Prisma.EmployeeWhereInput[] = [];

  if (nonEmpty(audience?.branchIds)) {
    // Direct branch assignment, or the department's branch fallback
    or.push(
      { branchId: { in: audience!.branchIds! } },
      { department: { branchId: { in: audience!.branchIds! } } },
    );
  }

  if (nonEmpty(audience?.departmentIds)) {
    where.departmentId = { in: audience!.departmentIds! };
  }

  if (nonEmpty(audience?.roleNames)) {
    const wanted = audience!.roleNames!.map((r) => r.trim()).filter(Boolean);
    const fixedEnumValues = [
      'SUPER_ADMIN',
      'HR_HEAD',
      'OWNER',
      'MANAGER',
      'EMPLOYEE',
    ];
    const fixedRoles = wanted
      .map(normalizeRoleKey)
      .filter((key) => fixedEnumValues.includes(key)) as EmployeeRole[];
    const freeText = wanted.filter(
      (r) => !fixedEnumValues.includes(normalizeRoleKey(r)),
    );

    const roleOr: Prisma.EmployeeWhereInput[] = [];
    if (fixedRoles.length > 0) roleOr.push({ role: { in: fixedRoles } });
    if (freeText.length > 0) {
      roleOr.push(
        { customRole: { name: { in: freeText, mode: 'insensitive' } } },
        { designation: { name: { in: freeText, mode: 'insensitive' } } },
      );
    }
    if (roleOr.length === 1) {
      andConditions.push(roleOr[0]);
    } else if (roleOr.length > 1) {
      andConditions.push({ OR: roleOr });
    }
  }

  if (or.length === 1) {
    andConditions.push(or[0]);
  } else if (or.length > 1) {
    andConditions.push({ OR: or });
  }

  if (andConditions.length === 1) where.AND = andConditions[0];
  else if (andConditions.length > 1) where.AND = andConditions;

  return where;
}
