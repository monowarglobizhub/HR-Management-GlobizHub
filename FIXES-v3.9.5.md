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

## Deploy hotfix (v3.9.5, same day)
- **Build errors fixed (5)**: `updateBranch` in `organization.service.ts` now accepts `country/state/city` (the controller did already); `settings.service.ts` reads the company's `pincode` column and exposes it as `zipCode` to the UI (the Company model has no `zipCode` column). Verified with a real `tsc --noEmit` — 0 errors.
- **Seed crash fixed**: re-running `npm run seed` failed with `Unique constraint failed on User.employeeId` when a hub row already existed for an employee under a different email string. The user-hub sync now refreshes/re-links by `employeeId` (create falls back to update on a duplicate), skips rows already bound to another profile, and only links unlinked rows. Validated by running the seed twice against a mock DB — 25/25 assertions, no duplicates. Your existing data is safe; just re-run the seed.

## NEW MODULE — Monthly Target Assignment & Performance Review (this release)
- Full workflow implemented in the appraisal system: monthly cycles with an **individual date per operation** (assignment, acknowledgement, self-assessment, officer review, query window, approval, closure) plus per-employee date overrides; targets/KPIs with deliverables, expected outcomes, weightage and deadlines; employee acknowledgement and self-assessment (status, achievement %, remarks, evidence); officer review with final scoring, mandatory adjustment justifications and salary inputs; **open, template-driven approval chains** (worker → Supervisor → Technical Manager → Production Manager → GM → Director/MD, configurable); employee queries/disputes with escalation; lock + forward-to-Accounts closure; two reports (Accounts CSV/JSON with salary inputs, printable Employee report); department/branch analytics; audit logs on every transition; daily automated reminders.
- Backend: 7 tables + 5 enums + migration `20261203090000_add_performance_review_module`, module at `src/performance/` (23 endpoints). Frontend: new page `/workspace/performance-monthly` (6 tabs) + Sidebar entry + route rule.
- Seed now ships demo approval chains + the current-month cycle with weighted targets for 5 demo employees (idempotent — re-run safe).
- Verified: backend tsc 0 errors, frontend tsc 0 errors, seed dry-run 30/30. See PERFORMANCE-MODULE.md for the full guide. Deploy: `npx prisma migrate dev` (or `migrate deploy`) then `npm run seed`.

## BRANCH AWARENESS + HOLIDAYS + REPORTS/EMAIL + UI FIXES (this release)
- **Branch-aware everywhere**: navbar branch selector now drives the employees directory (store-reactive), reports (period + month datasets, date filter first then branch), holidays, attendance admin-stats and export — server-enforced via `branchAccess` (per-user allowed branches, checked BEFORE module permissions on employees/attendance/reports/holidays APIs). Employee list backend also fixed: search no longer clobbers the branch filter.
- **Admin full permission control per user**: new Settings → User Access page (branch checkboxes first, copy-from-user option, empty = unrestricted). `/auth/me` + `/auth/me/permissions` expose `branchAccess`; the navbar selector only shows a user's allowed branches (visible from `lg` now).
- **Holiday system (full)**: branch-wise holidays (org-wide + per branch), CSV bulk upload with template, "Copy from organisation" to a branch (fetch-from-HQ and customise per locality), update endpoint, types NATIONAL/PUBLIC/REGIONAL/RESTRICTED/COMPANY/CUSTOM. Rebuilt settings/holidays page with a **full month calendar view, hover details (name · type · scope)** and type-coloured chips; dashboard MiniCalendar shows the same hover details + a "Full calendar" link.
- **Reports**: PDF exports carry org name + branch + generation timestamp in the header/footer, "Powered by GlobizHR" with Page X of Y on every page (both backend PDFKit and client jsPDF paths). Attendance Summary chips (employees/present/absent/late/avg %) on the reports page.
- **Auto-email via SMTP**: attendance summary report (PDF+CSV) emailed on schedule (DAILY/WEEKLY/MONTHLY, daily 08:00 sweep) and manually (Email now button on the reports page; Send-now in Settings → Email). Recipients + frequency + branch scope configurable in the new Reports auto-email card; attachments supported through tenant SMTP with platform fallback.
- **Super admin / org admins**: "All Branches" remains available and every branch-scoped API now respects it; restricted users simply cannot pick branches outside their list.
- **UI/UX fixes**: dashboard clock no longer overflows its ring (scale-safe viewBox + clamped time text, exact issue in your screenshot); toolbar/button rows wrap cleanly (attendance header + export bars); buttons never break mid-text.
- Migration `20261204090000_branch_awareness_holidays_report_email`. Verified: backend tsc 0, frontend tsc 0, seed dry-run 30/30.
