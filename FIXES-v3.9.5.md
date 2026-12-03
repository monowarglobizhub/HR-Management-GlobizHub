# GlobizHR v3.9.5 — Branch as the Root of Everything + State-City Auto Time Format + New Seed

Implements the CEO's org model: **Branch is the main root connection** — every employee, department and report hangs off a branch. The business owner (one company) runs many branches; billing & invoices stay at company level with branch-wise observability. The platform SUPER_ADMIN is the **SaaS Owner**. Backend tsc 0 errors, frontend tsc 0 errors.

## 1. Branch is the root — schema & data model
- **Employee.branchId (new)** — direct branch assignment on every employee (falls back to the department's branch when unset). Set via invite, direct-create (no-email staff) and edit; the API accepts `branchId` and inherits from the department automatically when omitted.
- **Branch.country / state / city (new)** — branches are real locations; the wizard and the Organization API persist them.
- Registration & onboarding now **always create a Headquarters branch** (from the captured location), and **every wizard-created department is auto-linked to the HQ branch** — the org tree hangs off branches from day one.
- Employee directory: Branch column (card + table), branch filter (`?branchId=`), direct `branch` in API responses; profile shows the branch chip.
- Add/Edit Employee: **Branch select first** (defaults to HQ), Department options filter by the chosen branch; edit supports "Auto (from department)".

## 2. State-City package + auto-detected 12h/24h clock
- **Registration Step 1** now captures Country → State → City (all Indian states & UTs with major cities; free-text fallback for other countries) and **auto-detects the clock format**: 12h for India/US/Gulf & friends, 24h for most of Europe & East Asia — with an Auto/12h/24h override.
- **Company Settings → General** has the same cascading Country/State/City + a Time Format field with the "auto-detected from your location" hint. When location changes without an explicit override, the backend re-derives the format automatically.
- Backend: `CompanySettings.timeFormat` (new), location fields validated & stored on the Company, detection util shared by registration and settings. The wizard's branch step already had state-city cascades — now fully persisted.

## 3. Registration flow (the "new registration page")
`/register` opens the 10-step wizard (phase 1: account + location + clock format → phase 2: org onboarding with branches/departments/policies). Updated with the location package above; branch details (name, type, HQ flag, state/city, geofence) are persisted as real columns.

## 4. New seed — the full model, ready to demo (`npm run seed`)
- **SaaS Owner** platform SUPER_ADMIN (`superadmin@globizhr.com` / `SuperAdmin@GlobizHR2026!`) + one demo account per platform role (billing/support/analyst).
- Demo company with **3 branches** — Head Office Pune (HQ, geofence), Mumbai, Bengaluru — 8 branch-linked departments, **15 employees** wired to the hierarchy: Owner → 3 Branch Heads → Main HR Head → dept heads + branch-wise **HR / ACCOUNTS** custom roles.
- **No-email guard demo**: GZ-007 Deepak Sharma — email null, login `guard001` (or code `GZ-007`), password `Guard@123`, ACTIVE, field-staff flag, HQ Security dept.
- Settings timeFormat 12h, INR, Asia/Kolkata; branch-tagged expense claims, 45 geofenced attendance rows, leave balances, and a GST tax invoice (₹10,407.60 incl. 18% GST, PAID). Idempotent — safe to re-run (`--platform-only` skips the tenant).

## 5. Platform console = SaaS Owner
Role labels now read **SaaS Owner** (SUPER_ADMIN), Platform/Billing/Support Admin, Platform Analyst in the platform user management console. The SaaS owner manages organizations, plans and billing centrally; each business owner manages their own branches, while invoices/subscription remain per company (owner observes across all branches via branch-wise reporting).

## Deploy notes
- `bash start.sh` (db push adds Employee.branchId, Branch.country/state/city, CompanySettings.timeFormat — existing data unaffected).
- Run `npm run seed` (backend) to load the new demo model. Employees created before this version work unchanged: their branch resolves via their department until you set it explicitly.
