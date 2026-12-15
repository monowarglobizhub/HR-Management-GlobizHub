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

---

# v3.24.1 — session-hardening + settings "Other"

1. **No more surprise logouts on Clock In (admin/HR).** The 401 handler now REVALIDATES the session before logging out: infrastructure 401s (edge/gateway proxies answering 401 while the backend is restarting or briefly unreachable) no longer wipe a valid login — the user just sees the normal error message. Only a confirmed-invalid token (revalidation also returns 401) ends the session. Verified: valid session survives a clock-in round-trip; a genuinely dead token still redirects to /login.
2. **"Other (not listed)" on the settings page city/state lists.** The company location section used inline selects that didn't get the shared Other treatment — now State and City both offer "Other (not listed)" and swap to a free-text field with a "choose from list" link back. Verified live in the browser.
3. Build hygiene: v3.24.1, both apps typecheck/build clean; live browser pass for clock round-trip and settings Other.

---

# v3.25.0 — registration identity, DOJ rules & getting-started guide

1. **New owners are no longer "Invited" / in probation.** The owner created at registration now gets `employmentStatus: ACTIVE`, `joiningDate = today`, `confirmationDate = today`, `probationMonths: 0` — both registration paths (two-phase wizard and legacy single-shot). A boot-time repair also activates owners created before this version (verified live: pre-fix owner now ACTIVE + confirmed).
2. **Owners are never shown in probation.** The employee-journey engine treats OWNER / SUPER_ADMIN as confirmed from day one — probation is an employment stage for staff, not for the account owner.
3. **Date of Joining permission rules (as requested).** The workspace owner can set DOJ for anyone *including their own record*; HR can set it for every other employee but *not* their own; all other roles are blocked (server-enforced with a clear error, plus an audit trail entry). The employee profile page now has an editable Date of Joining field that only appears for permitted viewers ("(others only)" hint for HR). Verified live: owner→self 200, owner→other 200, HR→other 200, HR→self 403 + field hidden.
4. **Full getting-started guide after registration.** Completing registration opens an 8-step welcome guide (company profile → attendance rules → departments/designations → branches → shifts/holidays → leave policies → invite team → clock-in & payroll), each step linking to the right page. The admin dashboard also gains a live checklist card (driven by `/organization/setup-progress`) that ticks off each step as it is completed and can be dismissed or re-opened. Verified live with a freshly registered company: modal auto-opens once, card shows 6/7 with live counts.
5. v3.25.0; both apps typecheck/build clean; DOJ permission matrix and registration identity verified end-to-end in the browser and via API.

---

# v3.26.0 — tighter DOJ rules, Indian holiday sync, live clock-in board, global search

1. **Date of Joining — HR further restricted to their reporting tree.** HR can now set the DOJ only for employees *below them in the reporting hierarchy* (any depth, walked up the manager chain), never for their own record; the owner and platform admins keep full access. Server-enforced with a clear message and audited. Verified live: owner→any 200, HR→direct report 200, HR→outside subtree 403, HR→self 403. The profile field hint now reads "(your reports only)".
2. **Common Indian holiday list — one-click, full year, always editable.** New endpoint `POST /leaves/holidays/sync-public` pulls the full-year public-holiday list for India from the public Nager.Date API (no key) and merges it into the organisation-wide calendar without ever overwriting edited entries (idempotent, skips existing dates). When the API is unreachable it falls back to the built-in core national days (Republic Day, Independence Day, Gandhi Jayanti, Christmas + New Year/Labour Day). Settings → Holidays gains a year picker + "Sync India holidays" button with a result toast. New workspaces are auto-seeded at registration, and any company with an empty holiday calendar is seeded at backend boot. Note: this sandbox blocks the public API, so live tests used the core fallback (6/6 days, idempotent re-sync verified); on an internet-connected server the API returns the full year (~30+ days incl. festivals).
3. **Clock-in count on the navbar + dedicated live board.** The navbar now shows a live counter of who is clocked in right now (60s refresh, tooltip with today's present count); clicking it opens `/workspace/attendance/live` — a dedicated board with Present / Clocked-in-now / Late / On-leave / Absent chips and the full attendance register (employee, department, branch, check-in/out, hours, status), refreshing every 30s with a date picker. Verified live with 12 employees of real data.
4. **Global search in the navbar — everything, one box.** New `GET /search` endpoint + a debounced dropdown in the navbar that searches people (name/email/code), departments, designations, branches, shifts, leave policies, and 33 platform pages — plus the getting-started guide for "how to / setup / guide" queries. Empty focus shows a launcher list; Enter opens the top hit. Selecting the guide opens the 8-step walkthrough even on an already-mounted dashboard (verified live).
5. `search` added to the same-origin proxy allowlist; v3.26.0; both apps typecheck and build clean; all four features verified end-to-end via API and browser.

---

# v3.27.0 — white-labeling, working uploads, super-admin storage console

1. **Your logo, your name — true white-labeling.** Paid (premium: NORMAL / PRO / ENTERPRISE) workspaces now see **their own logo in the sidebar** (uploaded in Settings → Branding) alongside their company name, which was already used across the dashboard, PDFs and payslips. Freemium workspaces keep the GlobizHR brand. Verified live both ways: FREE_TRIAL → GlobizHR emblem; subscription flipped to NORMAL → sidebar immediately renders the company logo from `/uploads/company-logos/…`.
2. **"Powered by GlobizHR"** — small seller attribution under the sidebar footer (Helpdesk link), on every role's sidebar, in collapsed and expanded modes.
3. **Logo upload now actually works.** Root cause: uploads were routed through the S3 service, which without AWS credentials stored a **fake, unreachable `s3.amazonaws.com` URL** — so logos were "uploaded" but never saved or shown. Now files go through the new storage service: stored on disk, saved as a working relative URL, served by the backend. Verified end-to-end: upload → URL in DB → image fetch 200 → replace → delete (clears the field).
4. **Profile photos (and all images) shown after upload — fixed.** Second root cause: the static file server resolved `uploads/` against the build directory (`dist/uploads`) in production while files were written to `hrms-backend/uploads` — so **every locally-stored image 404'd**. Both now resolve to the same physical folder in dev and production. Verified end-to-end: photo upload → `/uploads/profile-photos/…` → appears in `/auth/me` → fetch 200 image/png.
5. **Super-admin storage console** (Platform Admin → Settings → **File Storage**): choose **On-server storage (default)** or **External S3-compatible storage** (AWS S3, MinIO, R2, Spaces — endpoint, region, bucket, keys, optional public base URL, path-style toggle), with **Test connection** (real round-trip write+delete probe) and safe validation. Upload URLs are generated according to the active mode: relative `/uploads/…` for on-server, public-base/endpoint-based for external. New `StorageSettings` singleton model; switching only affects new uploads (existing files keep working). Verified: LOCAL default, incomplete EXTERNAL save rejected, bogus-endpoint test fails gracefully.
6. **Full logo size guide** in Settings → Branding: horizontal logo ≥512×128 px for the sidebar (renders up to 150×32 px; collapsed rail 60×28 px), square 512×512 transparent PNG for PDF headers, formats and the 2 MB limit, plus the freemium/premium branding rule.

---

# v3.28.0 — smart import wizard, working plan restrictions, full platform user control

1. **Employee import, rebuilt to be actually smart** (verified end-to-end):
   - **Header row picker** — you choose which row holds the column names (Row 1 by default, up to Row 6); title/meta rows above the header are skipped and the wizard re-parses instantly.
   - **Full Name (auto-split)** — map a single name column and the wizard splits it smartly: "Amit Kumar Sharma" → Amit / Kumar Sharma, "Sharma, Priya" → Priya / Sharma (surname-first comma format), "Dr. Rajesh Verma" → Rajesh / Verma (honorifics Mr./Mrs./Dr./Er./Prof. and suffixes stripped). A mapped Full Name also satisfies the required First/Last fields, so single-name-column files import without warnings.
   - **Default branch selector** in the mapping step — rows whose Branch cell is empty go to the branch you pick (a branch written in the file always wins); pre-fills from the page's branch filter.
   - **Import scope: All or Custom** — final step shows every row with checkboxes (invalid rows locked out), quick "Select shown"/"Clear selection", and the import button reports exactly what will go in ("Import & Invite selected (3)"). Verified live: 4 valid rows, 3 selected, "Successfully invited 3 employee(s) out of 3 processed" — the unticked row was excluded.
   - Column mapping/auto-detect and per-row remove (already shipped) now work with all of the above.
2. **Plan module restrictions actually enforced — root cause fixed.** The API guard was fine (verified: freemium + messaging off → `403 MODULE_NOT_INCLUDED`); the leak was the super-admin matrix editor: old rows were stored as legacy keys (`messaging`) while the console read/wrote canonical keys (`messages`), so Peer Talk displayed "off" while it was really on. Now the backend canonicalizes every key on save, deletes stale legacy duplicates, and flushes the guard cache — the restriction applies **instantly at both UI and API level** (verified: toggle off in the console → row cleaned up in DB → API 403 immediately → sidebar hides Peer Talk).
3. **Full platform user management** (Platform Admin → Users → **Organization Users**): browse every employee across all organizations with filters for search, **organization, role, state (from the org's address), and joined-timeframe**; per-user **Reset password** (hashes + syncs the unified login hub + audit trail), **Activity view** (recent audit-log actions + known devices), **Edit profile** (name/email/phone/role/active) and **Deactivate/Activate** — deactivated accounts are refused at login with a clear message ("This account has been deactivated by your administrator"). All 12 API checks passed live (filters, states list, activity, edit, deactivate → login blocked → reactivate, password reset → login with new password).
   - New `Employee.isActive` flag with login enforcement.
