# GlobizHR — RELEASE v3.36.0 (2026-12-16)

## v3.36.0 — settings second sidebar · field-punch locations · Maps-link branches · dashboard branch fix

### 1. Settings: proper second sidebar
The settings area now has a persistent **second navigation sidebar**
(`settings/layout.tsx` + `settingsNav.ts`) replacing the in-page tile grid
that was hard to use. Grouped into **Company / Organization / Payroll &
Security / Plan**, it covers every in-page section (General, Branding,
Email, Ticker, Insurance, Data Import, Org Structure, Attendance Rules,
Shifts, Leaves, Payroll, Security) AND the dedicated pages (Branches,
Departments, Designations, Holidays, User Access, Access Grants, Approval
Hierarchy, Audit Logs, Billing) in one place. In-page sections switch via a
`?tab=` query param so every section is linkable and back/forward work;
the active item stays highlighted; sub-pages show a "← All settings" link.
Role-gated items (Email / Ticker / Insurance / Data Import) keep their
gating. On small screens the rail collapses to a horizontally scrollable
chip bar.

### 2. Field staff: HR/Admin see the exact punch location
Field punches already capture GPS; the HR/Admin views now show it. The
attendance **register** and the **live clock-in board** gained a Location
column (`PunchLocation.tsx`) rendering the deputation point label (or
distance from base), the exact coordinates, the captured address and a
one-click **Google Maps** link. The register API response now carries
`clockInLatitude / clockInLongitude / clockInAccuracy` alongside the
existing address/deputation/distance fields. Wi-Fi/IP punches show "—".

### 3. Branches: Google Maps link auto-fill
Both branch forms (add + edit, Organization tab) gained a **"Google Maps
link"** field (`MapsLinkField.tsx` + `lib/geo.ts`): paste any Google Maps
link — share link, pin link (`@lat,lng`), place link (`!3d..!4d`), place
name, or a raw `lat,lng` pair — hit **Fetch**, and Latitude/Longitude fill
in and the address is reverse-geocoded via OpenStreetMap Nominatim (free,
no key). Place-name-only links are forward-geocoded. Lookups are
best-effort: on failure the manual fields stay untouched with a clear
message.

### 4. Dashboard: branch-scoped stats fixed
The same one-sided `department: { branchId }` filter that emptied the org
chart (v3.35.2) also affected the dashboard: 5 more occurrences in
`attendance.service.ts` — admin today-stats (Total Employees etc.), the
working-intensity/register query, the late-coming summary and late report.
All now match employees assigned to the branch **directly OR via their
department**. Verified: Total Employees — All 16, Bengaluru 10, Mumbai
**3 (was 0)**.

### Verification
Backend rebuilt + restarted; frontend rebuilt. API: branch-scoped admin
stats correct per branch; a GPS field clock-in round-trips into the
register. Browser: dashboard with Mumbai selected shows the branch's
people; attendance register + live board show the exact punch location
(coords, address, Maps link); settings sidebar navigates all sections and
sub-pages with correct active states; pasting
`https://www.google.com/maps/@12.9716,77.5946,17z` into a branch form
auto-filled lat 12.9716 / lng 77.5946 / reverse-geocoded address.

**Patch:** `GLOBIZHR-v3.36.0-CHANGES.patch` (download bundle) —
`patch -p1` from the project root, then rebuild both apps.

---

# GlobizHR — RELEASE v3.35.3 (2026-12-16)

## v3.35.3 — user badges show the designation instead of the EMPLOYEE role tag

**Problem (user screenshots):** wherever a badge showed the system role for a
standard-employee user, it read "EMPLOYEE" even when the person already had a
designation (e.g. Monowar Hussain Safi — "Advisor to CTO" — still carried an
"EMPLOYEE" tag). Requested behavior: show the designation once one is set;
"Employee" is only the fallback until then.

**Fix (frontend, 4 surfaces):**

1. **Navbar identity pill** (`Header.tsx`) — the pill under the user's name
   now shows the designation for EMPLOYEE-role users when one is set
   (via `usePermissions().designation`); "CEO / Admin" and "HR Manager"
   labels for OWNER/SUPER_ADMIN/HR_HEAD are unchanged.
2. **Sidebar brand-row pill** (`Sidebar.tsx`) — the pill next to the
   collapse toggle shows the designation when set ("Employee" fallback);
   the separate colored designation badge below no longer duplicates it
   (it now only renders for Admin/HR/Manager users whose pill shows a
   role label instead).
3. **Org chart card badge** (`org-chart/page.tsx`) — the top-left pill
   shows the node's designation for EMPLOYEE-role nodes; role styling is
   kept and a truncate + title guard handles long titles.
4. **Employees list table Role pill** (`employees/page.tsx`) —
   designation-first for standard employees (the card grid already
   preferred designation).

**Verified end-to-end (test tenant):** created "QA Engineer" designation,
assigned it to two employees. `GET /auth/me/permissions` returns
`designation.name = "QA Engineer"`; logged in as the designated employee —
navbar pill and sidebar pill both render "QA Engineer" (no stray
"EMPLOYEE" tag, no duplicate badge); org-chart API nodes carry
`designation: "QA Engineer"` so card badges render it. Employees WITHOUT a
designation keep showing "Employee".

**Simple fix file:** `USER-BADGE-FIX.patch` (download bundle, `patch -p1`
from the project root, then rebuild the frontend).

---

# GlobizHR — RELEASE v3.35.2 (2026-12-16)

## v3.35.2 hotfix — org hierarchy showed ZERO people/departments for a selected branch

**Problem:** selecting a branch in the navbar emptied the org chart ("org
hierarchy not working — zero departments"). The backend org-chart query
scoped employees with a one-sided filter `where.department = { branchId }`,
which only matches the department's branch. Employees whose branch is
assigned DIRECTLY (e.g. branch = Mumbai Office, department = Engineering in
Bengaluru HQ) were excluded — for Mumbai the chart returned no one at all,
so the page showed 0 people and 0 departments. The same one-sided filter
also scoped branch-filtered leave lists and the department-head member
lookup in `leave.service.ts`.

**Fix (backend, `employee.service.ts` + `leave.service.ts`):** all three
queries now match **direct branch OR department branch** — the same
OR-pattern already used by `reports.service.ts` and the canonical
`branchScopeChunk` util:

```ts
where.OR = [{ branchId }, { department: { branchId } }];
```

**Verified (API):** org chart people/departments — All: 10/3,
Bengaluru HQ: 8/3, Mumbai Office: **3/2 (was 0/0)**. The frontend org-chart
page consumes this API as-is, so its Departments stat and department filter
now populate for every branch. (Browser walkthrough on the test tenant is
blocked by that tenant's plan gate for the Org Chart module — unrelated to
this fix; the API response is the exact payload the page renders.)

**Simple fix file:** `DEPARTMENT-FIX.patch` (download bundle) combines this
backend fix with the v3.35.1 frontend dropdown fix in one `patch -p1`
application from the project root.

---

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
