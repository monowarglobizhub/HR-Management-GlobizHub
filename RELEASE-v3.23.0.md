# GlobizHR v3.23.0 — Wages Register, Employee Journey, Loan & Gratuity Detail, Bulk Actions Everywhere

Feature release built on v3.22.0. Every backend change is covered by a 32-check E2E suite (all green); frontend verified by typecheck, production build and a live browser pass.

## 1. Register of Wages — Form No. XXVII, reproduced from your workbook
- **Payroll → Exports → "Register of Wages (Form XXVII)"** generates the exact Tamil Nadu Rule 78(1)(a) register from your uploaded "Orginal ZNS LABS PAYROLL - PF" workbook — same 38 columns, same two-row grouped header, same **live Excel formulas**: Basic 50% · DA 20% · HRA 10% · other cash = remainder; earned wages prorated by paid days (K = days worked − LOP); EPF wages = min(70% × earned gross, ₹15,000); EE/ER PF = min(12%, ₹1,800); ESI = 0 above ₹21,000 gross, else ceiling 0.75% / 3.25%; Prof. Tax slabs 25/53/115/171/208.
- Fed from real data: UAN (decrypted) with statutory-profile fallback, ESIC IP, employee ID, sex, designation, branch as Location, days worked & LOP from the month's payroll run (falls back to the full period when payroll hasn't run), loan/insurance/TDS in "Other deductions", overtime rate when OT hours were approved. TOTAL row added at the bottom.
- `GET /payroll/wage-register-xlsx?month&year&branchId` — scoped by branch like everything else.

## 2. Employee journey: join → probation → confirmed
- Employee now carries **Employment Type (Full-time / Part-time / Intern / Contract)**, **probation months** and a **confirmation date**. Every directory row reports its journey phase live: "On probation · ends 2027-06-15" (amber) or "Confirmed" (emerald).
- **Confirm Employee** action (detail view, or `PATCH /employees/:id/confirm-probation`) ends probation with one click and writes an audit entry; double-confirmation is rejected.
- Journey phase is date-aware: an employee mid-probation in March counts as PROBATION for March in payroll analytics even if confirmed in April.

## 3. See employees by salary type — with & without PF/ESIC — and export to Excel, CSV or PDF
- Directory filters: **Employment type**, **Journey (All / On probation / Confirmed)**, **Statutory (With PF / Without PF / With ESI / Without ESI)** and **Date-of-joining range**.
- `GET /employees/export` honours all of them, now in **three formats** — Excel (24 columns incl. Employment Type, Journey Phase, Probation Until, Confirmed On, PF/ESI enrolled, gross/basic), CSV, and a new **landscape PDF** with a filter summary line.
- Salary figures stay hidden from managers (admin/HR only), as before.

## 4. Employee import: basic, advanced, and all salary options
- Import wizard now offers the **salary basis**: **Monthly Gross** (default) / **Monthly Basic** / **Annual CTC** / **Skip salary** — the quoted figure becomes a full SalaryStructure using the Register-of-Wages split (Basic 50% · DA 20% · HRA 10% · other) plus statutory PF and TN professional tax. A 40,000 gross import lands as Basic 20,000 · DA 8,000 · HRA 4,000 · Other 8,000 with PF ₹1,800.
- Advanced columns in the template + column mapping: **Monthly Salary, Salary Basis, Probation Months, UAN, PF Number** — UAN/PF mark the employee PF-enrolled, probation months drive the journey, and Employment Type is now actually stored (FULL_TIME/PART_TIME/INTERN/CONTRACT, with PERMANENT/PROBATIONARY/FREELANCER mapped).
- Template instructions updated to document every column.

## 5. Gratuity in detail — liability, provision and settlements
- New per-employee **gratuity detail**: service history (completed years with the 6-month round-up convention), Act estimate (15/26 × last drawn Basic+DA, ₹20L cap), provision accrued @4.81%/month since joining, payouts settled and **net liability**.
- **Record payouts** (amount, date, NEFT/CHEQUE/CASH, reference, notes) with a payouts register (`GET /payroll/gratuity/payouts?from&to`) and date filtering — gratuity is now managed, not just estimated.

## 6. Loans: branch/department scoping + loan-book report
- `GET /loans/company` accepts **branchId / departmentId** so the console matches the branch & department views used across the platform; the Loans page gets Branch and Department selectors.
- New **Loan Book Excel report** (`GET /loans/export`): employee, branch, department, type, status, principal, EMI, tenure, paid-to-date, outstanding, repayment count and start month, with formula totals. Payroll recovery (EMI deduction) was already live and is unchanged.

## 7. Finance: payroll by journey phase and employment type
- Finance summary adds **byEmploymentType** and **byPhase** breakouts (headcount, gross, deductions, net, employer cost each) and the employee-cost table now shows Type + Phase per row — so you can see, for any period, what probation vs confirmed, or part-time vs full-time staff, actually cost.

## 8. Mark-all + bulk actions on the tables
- New shared **bulk-selection kit** (`useBulkSelection`, SelectAllCheckbox, BulkActionBar) — the floating dark action bar pattern with "N selected", applied to **leave approvals** (approve/reject selected), **attendance register** (export selected) and **designations** (delete selected); employees and payroll console already had their own bars and are unchanged.

## 9. Clock widget: breaks properly, plus employee sidebar scoping
- The clock widget has a dedicated **Breaks section**: break-type quick picker (Tea / Lunch / Personal), allowance usage line, and today's recent breaks; Clock In (emerald) / Clock Out (outlined) are visually distinct with loading states.
- **Employees see only their own sidebar items now** — previously Loans, Expenses, Assets, Appraisal, Peer Talk, Surveys and OCR were visible to every employee regardless of role permissions; the sidebar now honours the role's module set (Dashboard, My Profile, My Payslips, Leave, My Schedules, Attendance, Documents, Helpdesk…).

## 10. Everything scoped by branch / department, as before
- The new endpoints inherit the platform's branch-scoping: the employee directory and its exports respect per-user branch access; wage register, loan report and finance summary accept branchId; managers only ever see their own scope.

## Verification
- Backend: 32/32 E2E (journey/statutory/DOJ filters, confirm flow, Excel/CSV/PDF exports, salary-basis import with component derivation, wage-register download, gratuity detail + payout lifecycle, loan scoping + book export, finance phase/type breakdowns).
- Frontend: typecheck clean, production build exit 0, live browser pass of the employees filters/exports, finance cards, wage-register download, gratuity dialog, loans scoping, clock widget and the sidebar change.
- Schema: `prisma db push` applied (EmploymentType enum, journey fields, GratuityPayout table) — no breaking changes; existing data defaults to FULL_TIME / 3-month probation.

## Upgrade notes
- `POST /employees/bulk-import` accepts the optional `salaryBasis`; rows may carry `salary`, `salaryBasis`, `probationMonths`, `uanNumber`, `pfAccountNumber`.
- `PATCH /employees/:id` accepts `employmentType`, `probationMonths`, `confirmationDate` (`''`/`null` clears the date).
- `GET /employees/export` adds `format=pdf` and the journey/statutory/DOJ params; `GET /loans/company` adds `branchId`/`departmentId`; `GET /payroll/finance-summary` response gains `byEmploymentType`/`byPhase` (additive only).

---

# v3.23.1 — gap completion (same session)

1. **Register of Wages now works before payroll runs.** When a wage period has no payroll run, LOP days come from raw attendance (ABSENT = 1 unpaid day, HALF_DAY = 0.5) instead of rendering a flat full-period register; with a payroll run its unpaid-leaves figure stays authoritative. Verified: 2 ABSENT + 1 HALF_DAY renders LOP 3 with all Form-XXVII formulas still live.
2. **Break type flows through the whole clock stack.** `POST /attendance/break-start` accepts a note; the widget's Tea/Lunch/Personal chips now persist ("Tea break", "Lunch break", …) onto the AttendanceBreak record for history and reports.
3. **Attendance "Export selected" is a true per-employee export.** `GET /attendance/report-xlsx` accepts `employeeIds`; the register's bulk bar downloads a workbook containing only the marked employees (verified by parsing the workbook back).

Verification: 9/9 gap E2E + 32/32 full backend regression + both apps typecheck/build clean + live browser pass (employees journey/statutory filters, finance Register-of-Wages & phase/type breakouts, loans branch/department + export).

---

# v3.24.0 — clock-state fix, per-branch settings & templates, multi-sheet import, prod seed

1. **Clock in / clock out works smoothly (bug fix).** The widget now drives off a single backend-computed `openSession` (any unclosed punch in the last 28h — cross-midnight shifts and forgotten yesterday sessions included). Clock Out is enabled exactly when a session is open, so "already clocked in — please clock out" can never meet a disabled Clock Out button again; a stale session shows "Clock Out will close it now". Verified in browser: Clock In → Clock Out → Clock In round-trip, plus a stale-session close.
2. **Wi-Fi detection per branch (and company).** `POST /attendance/clock-in` accepts `wifiSsid`; the widget shows an "Office Wi-Fi" picker fed by the branch's SSIDs (HQ-inherited when unset). A matching SSID (case-insensitive) verifies the punch as WIFI; a claimed-but-wrong SSID is rejected with a clear message; punches without an SSID stay permissive (browsers can't always detect networks).
3. **HQ inheritance.** `GET /organization/branches` now returns `effective` per branch: geofence, Wi-Fi SSIDs, office IP, IP restriction and employee-ID template fall back branch → headquarters → company settings, so a new branch is operational before anyone configures it (shown as "Wi-Fi (inherited)" in the list).
4. **Company CIN + per-branch statutory details.** Registration (Step 1) captures CIN, GSTIN, PAN and pincode onto the company; the settings page already edits CIN/GSTIN. Branch add/edit forms gain GST No., PAN, contact phone/email and a per-branch **Employee ID template** (prefix + digits, empty = inherit) — IDs come out branch-scoped (e.g. AMB-SAL-001), applied on direct create, department change, onboarding completion, position change and import.
5. **Import without email/mobile auto-generates IDs.** Email is optional everywhere: rows without one import with a minted unique `@noemail.local` placeholder, no invite email is sent, and the Employee ID is generated **at import time** (branch template honoured). The payroll-style header "GROSS AMOUNT" now maps to Salary.
6. **Multi-sheet branch-wise import (upload once).** The parser reads EVERY sheet of the workbook and the modal shows a "Sheets detected — assign each to a branch" card with per-sheet branch selects (auto-suggested from the sheet name, e.g. AMBUR-L → Ambur) and per-sheet skip. Verified against the real 6-sheet staff file: 171 rows, all valid.
7. **"Other" everywhere + pincode in onboarding.** State/City selects (registration, company settings, branch forms via StateCitySelect) offer "Other (not listed)" and swap to a free-text input with a "choose from list" link back.
8. **Probation chip fixed.** The employees page rendered the raw ISO timestamp (`2027-03-14T00:00:00.000Z`) and overflowed the card; it now shows "Probation · ends 14 Mar 2027", clamped with ellipsis and a tooltip.
9. **Production seed.** `npm run seed:prod` (= `node scripts/seed.js --platform-only`) seeds ONLY the super admin + platform staff (admin/billing/support/analyst), plans/entitlements/coupons and system config — zero demo companies or employees. Verified on a throwaway database: 5 platform users, 0 companies, 0 employees.

Verification: 23/23 new-feature E2E + 32/32 full backend regression + both apps typecheck/build clean + live browser pass (clock round-trip, probation chips, employees/finance/loans pages).
