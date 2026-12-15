# GlobizHR v3.21.0 — Break System, Finance Module, 4-Sheet Register, PDF Fonts, Labour-Code Update

Feature release built on v3.20.2.

## 1. PDFs fixed — professional font everywhere
- Every client-side PDF (salary slip/payslip, salary sheet, invoices, report PDFs) embedded **DejaVu Sans** (regular + bold) instead of jsPDF's base Helvetica. The ₹ sign previously rendered as garbage on every payslip — now correct, and typography matches the server-side PDFs.
- Payslip layout tightened (single page, bonus row added, employer-contribution block can no longer overflow).

## 2. Clock in / clock out fixed
- Worked hours are now **net of break time** (session hours minus breaks) at clock-out, in the nightly cron, and in the dashboard widget's live timer — the widget no longer counts breaks/multi-punch gaps as work.
- Multi-punch companies: Clock-In button re-enables after clock-out (the widget previously stayed disabled forever because `allowMultiPunch` was never returned).
- Nightly cron auto-checkout now computes shift end in the **tenant timezone** (was server-local — wrong instants for IST on UTC servers).

## 3. Break system (full)
- Employees tap **Start Break / End Break** on the attendance widget; one open break at a time; open breaks auto-close at clock-out.
- Admin sets break allowance **per day / week / month** (Settings → Attendance → Break Policy) with **Warn** or **Block** enforcement; per-employee overrides available in the data model.
- Usage (day/week/month vs allowance) shown live on the widget; break minutes appear in the attendance register, personal history, and the Excel attendance report (`Break (m)` column).
- New `AttendanceBreak` table + `POST /attendance/break-start`, `POST /attendance/break-end`; `GET /attendance/my-stats` now returns `allowMultiPunch` + full break state + live effective worked seconds.

## 4. Reports page locked to Admin/HR
- Route guard hole closed: `adminOnly` routes (Reports, Payroll console, Finance) now require SUPER_ADMIN / OWNER / HR_HEAD strictly — the old designation-based override let employees whose designation listed "reports" open the page by URL. Employees can no longer reach it; the backend was already permission-gated.

## 5. Finance module (new, Admin/HR only)
- New **Finance** page (`/workspace/finance`, sidebar entry): from/to date filter + presets + branch select; KPI cards (Gross, Net, Deductions, Employer PF/ESI, Gratuity provision, Bonuses, Total Employer Cost, Headcount); Department / Branch / Designation cost breakdowns; per-employee employer-cost table with search.
- Backed by `GET /payroll/finance-summary?from&to&branchId` (month-window aggregation over PayrollRecords incl. employer cost = gross + ER PF + ER ESI + gratuity provision).

## 6. Payroll Register (4-Sheet) Excel — matches your uploaded template
- New download **Register (4-Sheet)** (Payroll console + Finance page): workbook `1_Earnings`, `2_Deductions`, `3_Employer_Contributions`, `4_Final_Calculation`, `Dep_wise_Summary`, `Statutory_Config` — same grouped colour headers, same live formulas (payable days, OT payment, PF/ESI/LOP, employer cost), TOTAL rows, and the statutory config sheet.
- The Detailed Payroll workbook also gained a **Bonus** column.

## 7. Periodic bonus system
- New `BonusAward` records: **Festival / Performance / Promotion / Attendance / Referral / Ex-gratia / Other** per employee per month.
- Manage them on the Finance page (add/delete with history protection); approved awards flow into the month's payroll run automatically (`bonusAmount` on the payslip, register, detailed report), and mark **PAID** when payroll is paid. Bonus is excluded from EPF wages but included in ESI gross and TDS, per statute.

## 8. Employee import/export (enhanced)
- Import template now carries **Employee ID, Branch, Date of Joining, Employment Type** columns with an Instructions sheet; a **column-mapping step** lets you map any Excel header to any system field; mandatory fields are marked; per-row warnings everywhere.
- **All-Branch imports**: when "All Branches" is selected, each row takes its branch from the Branch column (case-insensitive match; falls back to the department's branch; unknown → warning).
- Dates: YYYY-MM-DD / DD-MM-YYYY / DD/MM/YYYY (+ Excel serials) with fallback to today + warning.
- New backend endpoints: `GET /employees/import-template` (styled xlsx), `GET /employees/export?branchId=all|<id>&format=xlsx|csv` — workbook contains an **All Employees** sheet **plus one sheet per branch**; buttons added on the Employees page (Export Excel All / Branch-wise).

## 9. New labour codes (India) — statutory engine updated
- Four Labour Codes effective **21 Nov 2025**; the EPF wage ceiling changed **₹15,000 → ₹25,000 on 17 Sep 2026** (EPF/EPS Schemes 2026). The PF engine is now **effective-date aware** (historical runs stay on ₹15,000; runs on/after 17 Sep 2026 use ₹25,000); the 4-sheet register's Statutory_Config documents this.
- New **50% wage-split validator** (Code on Wages §7): the CTC calculator and payroll breakdown flag salary splits where exclusions (HRA + allowances) exceed 50% of total remuneration.
- Verified against ET/TOI coverage: ESI ceiling stays ₹21,000 (nationwide coverage), bonus min 8.33%/max 20%, gratuity remains 15/26 formula (fixed-term staff eligible after 1 year), OT ≥ 2×. State-rule variance noted in release docs.

## Verified
- Backend + frontend typechecks clean on the changed files; Prisma client regenerated for the new models.

Both packages bumped to `3.21.0`.

## QA round — full stack verification (2026-12-12)

End-to-end test: register → OTP (hash-only by design) → org wizard → freemium cap → super-admin plan assignment → 8-employee bulk import → login-access activation → break-policy settings → clock in/out + 3 breaks → salary structure → bonus awards (CRUD + validation) → payroll run → APPROVED→PAID flow → finance summary → 4-sheet register → all Excel exports → employee self-service. **Result: 90/90 checks pass.** Verified live in the browser (production build): login, dashboard, finance page with correct KPIs (gross ₹60,350 / bonuses ₹7,500 / employer cost ₹64,793).

Bugs found by testing and fixed:
1. **Payroll treated LATE attendance as a full-day absence** — the monthly run counted only PRESENT/HALF_DAY as worked days, so any employee who clocked in late lost their entire month to LOP. LATE now counts as a worked day (`payroll.service.ts`).
2. **Finance page plan-gated on the wrong module** — its API surface is `/payroll/*` (enforced by the backend module entitlement guard as `payroll`), but the nav/route gate used `reports`, so free-plan tenants saw Finance and then got 403s. Gating corrected to `payroll` (layout, routes, sidebar).
3. **Employees bulk-action bar had no permission gating** — row checkboxes, bulk assignment (needs `payroll.manage`) and Excel exports (need `employee.manage`) are now gated by the same `useModulePermission` semantics as the backend guards.

Notes for operators: bulk-imported employees start as INVITED and must be activated via *Employee → Login access* before payroll can run for them (by design); PF/ESI challan endpoints return 404 until a PF establishment is configured (config prerequisite); the freemium plan caps orgs at 5 users — assign a paid plan from the super-admin console to unlock larger imports.
