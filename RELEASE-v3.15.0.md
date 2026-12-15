# GlobizHR v3.15.0 — Release Notes

Excel-grade payroll & attendance reporting, bulk payroll actions, payroll
console overhaul, shift-wise rosters, master demo seed, zero orphans.
Backend `nest build` exit 0 · frontend `next build` exit 0 · tsc zero
errors · payroll/attendance suites 60/60 · subscriptions 14/14.

## Detailed payroll Excel report (mirrors your PF sheet)
- **`GET /payroll/detailed-report-xlsx?month=&year=`** — one row per
  employee with EVERYTHING: UAN, ESIC IP, PAN, bank, days worked/unpaid
  leaves; earnings (Basic, DA, HRA, Conveyance, Medical, Special, OT,
  night-shift, arrears) → **GROSS**; statutory (Employee PF 12%, EPS 8.33%,
  employer EPF, ESI 0.75% / 3.25%, Prof. Tax, TDS, LWF); other deductions
  (loan EMI, advance, other) → **TOTAL Deductions → NET PAY**. Second
  sheet = challan-ready statutory summary (EPF A/c 1/10/2&22, ESI totals,
  PT, LWF) computed with the existing statutory engines (PF ceiling
  ₹25,000 / EPS cap ₹2,083 per current law in the codebase).

## Attendance Excel report in YOUR sheet format
- **`GET /attendance/report-xlsx?month=&year=&branchId=`** — exactly like
  your "ATTENDANCE - SHEET FOR MONTH OF DECEMBER" layout: company header,
  `SL NO | NAME`, per-day **Time In | Time Out** column pairs, values
  `9.58AM` / `NA` / `A` / `L` / `H` / `OD-9.43AM` (site/OD markers), and
  trailing P / A / L / OD totals — from real punch data in the tenant
  timezone, branch-scoped variant included. Sample outputs generated from
  seeded demo data are in `download/verify/` (xlsx + pdf previews).

## Attendance view shows clock times
- Register columns are now **Clock In / Clock Out** (h:mm AM/PM, "—" when
  absent/leave), late-vs-shift chip kept, plus an **Export Excel** button
  on the register (same workbook as above).

## Bulk approve / mark paid
- **`POST /payroll/bulk-status`** `{ ids, status }` — one transaction,
  maker-checker and transition rules preserved, invalid rows returned as
  `skipped` with reasons. Payroll Console has a new **Review & Approve**
  tab: select-all-filtered checkboxes, bulk bar with "Approve selected" /
  "Mark paid selected", confirm dialog, skipped-rows warning toast.

## Payroll Console: use case made explicit
- New **"How payroll runs" stepper**: Assign salary templates → Generate
  → Review & Approve → Mark paid → Payslips/ECR/bank advice, each with
  where-to-click text and the current stage auto-highlighted from the
  month's payroll statuses. Detailed Payroll and Attendance Excel
  downloads sit in the header.

## Gratuity has its own page
- `/workspace/payroll/gratuity` (sidebar item under Payroll India), the
  console card replaced by an "Open Gratuity" link.

## Statutory page matches your screenshot
- Two-column header (back link + big title left, Guided Setup card right,
  floating Month/Year pill bottom-right), rounded tab bar with real
  Establishment count, white-on-rounded active tab — verified at 1440px
  and 375px widths. All tabs/functionality untouched.

## Shift-wise attendance check
- Schedules admin: **Active now · Upcoming · Completed shifts** segmented
  control; each shift expands into groups — On shift now, Completed (with
  clock-in time + late chip), Missed/absent, On leave, Half day, Field
  pending — with counts and StatusChips per employee.

## Master demo seed — `prisma/master-seed.ts`
- **`cd hrms-backend && bun prisma/master-seed.ts`** — idempotent (re-run
  creates 0 duplicates, proven). Seeds ZN Synergies Pvt Ltd: MAA-Chennai /
  AMBUR / AIR-Airport branches, 6 departments, 12 designations, 3 shifts,
  **24 employees** (ZN-001…024, UAN/ESIC IP/PAN/bank, gross ₹16.5k–92k,
  9 ESIC-covered), **full previous-month attendance** (600 rows: on-time,
  late, absent, leave-matched, half-days, night shifts crossing midnight,
  OD site days), leave policies/balances/requests, 24 payroll records
  (PF+PT+TDS+EMI, 3 PAID / 8 APPROVED / 13 DRAFT), plus expenses, loans,
  assets, documents, training, tasks, appraisals, onboarding, recruitment
  and announcements — ends with a counts summary table.

## Fixed: "Unknown module key(s): analytics"
- Legacy `analytics` entitlement rows now map to `reports` — the plan
  matrix saves cleanly again.

## No orphan pages, no orphan APIs
- `/workspace` index was a 404 → now redirects to the dashboard.
- Every one of the 10 previously-UI-less endpoints now has UI: appraisal
  cycle lifecycle (activate/stage/complete/cancel/delete + goal delete +
  outcome edit), asset maintenance complete/cancel + category edit/delete,
  leave balance adjust / policy edit+delete / holiday edit, target edit
  (performance), attendance correction **History** dialog, report
  **presets** as clickable chips, attendance PATCH edit mode in the Fix
  dialog. Dead wrappers (9 recruitment methods + 5 misc) deleted after
  grep-proofing zero importers.

## Deploy
Both packages bumped to `3.15.0`. No schema changes, no new dependencies —
run `start.sh` as usual; optionally `bun prisma/master-seed.ts` for demo
data.
