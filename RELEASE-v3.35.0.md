# GlobizHR — RELEASE v3.35.1 (2026-12-16)

## v3.35.1 hotfix — department list empty in employee edit

**Problem:** on employee edit (profile page form, Edit Employee modal and
Add Employee modal) the Department dropdown went empty / "not showing"
whenever a branch was selected — the option list was hard-filtered to
`department.branchId === selectedBranchId`, so departments of other branches
AND company-wide departments (no branch) vanished. With the seeded data all
3 departments belong to Bengaluru HQ, so any employee assigned to Mumbai
Office (or anyone picking that branch) saw an empty dropdown.

**Fix (all three surfaces — `EditEmployeeModal`, `AddEmployeeModal`,
`employees/[id]/page.tsx`):**

- ALL departments stay visible; branch-matching ones sort first, the rest
  carry a "— Branch" suffix on the option so the mapping is obvious.
- Cross-branch consistency: picking a department from another branch now
  resolves the mismatch (branch switches back to "inherit from department"
  in the edit/detail forms; moves to the department's branch in the add
  modal) instead of saving an inconsistent branch+department pair.
- Verified in-browser: Branch = Mumbai Office → dropdown still lists
  Engineering/Finance/HR (labeled); selecting Engineering flips Branch back
  to Auto; Add Employee modal with Bengaluru HQ lists all three.

---

# GlobizHR — RELEASE v3.35.0 (2026-12-16)

## PF/ESI statutory now managed from the super-admin plan matrix (the big one)

**Problem (asked multiple times):** statutory establishment access was
hardcoded to the ENTERPRISE plan code in `PayrollTierGuard`
(`PLAN_STARTER=1 < PRO=2 < ENTERPRISE=3` weights), so even though the plan
matrix existed, it had NO say over PF/ESI establishments. Tenants got 403
`/api/payroll/statutory/establishments` no matter what the super admin
configured, and the workspace statutory page itself was hidden behind the
`payroll_console` module gate.

**Fix:**

- `payroll-tier.guard.ts` rewritten: feature tiers now map to plan-matrix
  module keys and check the company's EFFECTIVE module set through the same
  shared resolver/cache as the global entitlement guard:
  - `GROWTH` features → matrix key **`india`** (Statutory Compliance PF·ESI·PT·TDS)
  - `ENTERPRISE` features → matrix key **`payroll_advanced`** (Form 24Q/16 · JV · Arrears)
- `module-registry.ts`: `india` and `payroll_advanced` are now first-class
  matrix columns (previously `india` had no registry entry, so the matrix UI
  couldn't control it at all). `PLAN_STARTER` tier defaults exclude both;
  `PLAN_PRO`/`PLAN_ENTERPRISE` include them.
- 403 messages now point to the matrix ("The platform administrator can
  enable it from the plan entitlement matrix — no plan upgrade needed").
- Verified E2E: super admin enabled `payroll_advanced` + `payroll_console`
  for PLAN_STARTER from the matrix API → tenant establishments endpoint
  flipped 403 → **200 immediately**, and the workspace statutory page
  un-hid without a logout (PlanModulesContext re-pulls on focus).

## Console errors from the production report — all three resolved

| Error | Root cause | Fix | Verified |
|---|---|---|---|
| `/organization/subscription/modules` 404 | `PlanModulesContext` used a raw `fetch("/organization/…")` that bypassed the axios base URL — in `/api`-prefixed deployments the Next server got the request | routed through the shared `api` axios instance | **200** |
| `/api/copilot` 404 | copilot existed only as a Next.js route; deployments proxying `/api/*` to the NestJS backend hit 404 | backend now serves `POST /copilot` (`src/copilot/`, same knowledge-base contract); widget tries the Next route first and falls back | **200** |
| `/api/payroll/statutory/establishments` 403 | hardcoded ENTERPRISE tier guard (above) | matrix-driven (above) | **200** |

(`net::ERR_BLOCKED_BY_CLIENT` is a browser extension blocking a resource on
the client machine — not an app bug.)

## PF/ESI establishment edit/delete

- Backend `DELETE /payroll/statutory/establishments/:id` (blocks deletion
  while employee statutory profiles reference the establishment).
- Frontend: **Actions** column on the Registered Establishments table with
  Edit (prefilled modal, PATCH) and Delete (confirm + guard-aware error).
  Verified full create → edit → delete round trip in the browser.

## "Super Admin" role confusion — fixed

The employee Add/Edit modals, employee profile editor and the employees role
filter all offered **SUPER_ADMIN** as a selectable system role for business
users. Removed everywhere — SUPER_ADMIN is a platform-side role only.
Tenant system roles are now: Owner, HR Admin (HR_HEAD), Manager,
**Accountant (new)**, Standard Employee.

**Accountant is now a first-class workspace system role**: assignable in the
invite wizard, bulk import and role sanitation (`auth.service`,
`employee.service`, `subscription-limits.sanitizeAssignableRole`).
Accountants are finance staff — they do not get leave/attendance approval
powers (those remain HR_HEAD/MANAGER/OWNER).

## Departments & Branches — direct Core HR menu items + dedicated pages

- Sidebar → Employee Management → **Departments** and **Branches** (visible
  to Admin/HR or anyone whose designation grants the organization module).
- New dedicated pages `/workspace/settings/departments` and
  `/workspace/settings/branches`: search, inline create, delete, branch
  metadata (HQ badge, city, geofence radius). Verified create/delete in the
  browser; the departments list now reliably renders (previously buried in a
  settings tab and reported as not showing).
- Visibility rule added in `Sidebar.tsx` (`isItemVisible`) — items with new
  keys previously fell through the permission checks and never rendered.

## Files touched

Backend: `payroll/guards/payroll-tier.guard.ts`, `platform/subscriptions/module-registry.ts`,
`platform/subscriptions/guards/module-entitlement.guard.ts`,
`payroll/statutory-compliance/statutory-compliance.controller.ts`,
`payroll/statutory-compliance/common/statutory-establishment.service.ts`,
`copilot/copilot.controller.ts` + `copilot/copilot.module.ts` + `copilot/copilot-knowledge.ts` (new),
`auth/auth.service.ts`, `employee/employee.service.ts`,
`platform/subscriptions/subscription-limits.service.ts`, `app.module.ts`

Frontend: `context/PlanModulesContext.tsx`, `components/copilot/CopilotWidget.tsx`,
`app/(dashboard)/workspace/payroll/statutory/page.tsx`, `lib/api/payroll.ts`,
`components/employees/AddEmployeeModal.tsx`, `components/employees/EditEmployeeModal.tsx`,
`app/(dashboard)/workspace/employees/page.tsx`, `app/(dashboard)/workspace/employees/[id]/page.tsx`,
`components/Sidebar.tsx`, `app/(dashboard)/workspace/settings/departments/page.tsx` (new),
`app/(dashboard)/workspace/settings/branches/page.tsx` (new)

## Credentials (sandbox, unchanged)

- Platform: `superadmin@globizhr.com` / `SuperAdmin@GlobizHR2026!`
- Tenant owner (Globix Corp Test): `admin@globixcorp.test` / `Test@12345`
- PLAN_STARTER matrix was left with `payroll_advanced` + `payroll_console`
  ENABLED (that is the point of the fix — toggle off from
  `/platform-admin/subscriptions/plans` if you want the stricter default).
