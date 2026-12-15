# GlobizHR v3.20.1 — Settings, Attendance & Reports Fixes

CEO bug report (with 2 screenshots), Dec 9 2026:

1. "On settings page everything got mixed up — fixed that"
2. "On attendance page if I select a department then it got crashed, no other
   branch can switch"
3. "On report page attendance view not show clocking/clock out all details and
   export PDF and Excel should be like detailed excel ahead of payroll — like
   also payroll details export and view on reports page"

## 1. Settings page overlap — FIXED

Root cause: the shared Tabs primitive (`src/components/ui/tabs.tsx`) hard-caps
every horizontal `TabsList` at `h-10` (40px). The v3.16 settings tile grid is
~380px tall, so the tiles overflowed their 40px box and painted over the
section form below it (the screenshot shows "Earned Leaves" and the Holiday
Calendar button bleeding through the card grid).

Fix: `group-data-horizontal/tabs:h-10` → `min-h-10`. Pill-style tab bars on
every other page are ≤40px and render pixel-identical; the settings grid now
gets its natural height and the section panel flows below it.

## 2. Attendance page — FIXED

- **Department filter wiped the register**: the dropdown sent the department
  NAME as the `departmentId` UUID param → zero rows → the page looked
  crashed. The dropdown now loads the real department list
  (`/organization/departments`) and sends the id. The options no longer
  collapse when filtered (they were derived from the current rows before).
- **Branch switcher had no effect**: the page never consumed the navbar
  branch store and the register API had no branch param. Now:
  - frontend: `useBranchStore.selectedBranchId` joins the query key and the
    params (page + CSV export);
  - backend: `branchId` on `GET /attendance/records` + `/attendance/export`
    (DTO field, `assertBranchAllowed` permission check, and a filter matching
    employees by their branch OR their department's branch);
  - the Branch column now reads the employee's own branch first (AMBUR/AIR
    staff previously displayed as "MAA — Chennai").

## 3. Reports page — Attendance Detail + Payroll Details — NEW

Two new month/year/branch report tabs (same pattern as Late Arrival):

- **Attendance Detail** — one row per punch day: date, employee, department,
  branch, shift, **clock-in / clock-out** times (tenant timezone), hours,
  overtime, late minutes, status, verification method, OD/deputation point;
  summary chips (employees, punch days, present, late, hours, OT, absent,
  leave, half days).
  - CSV: `GET /attendance/detail-report/csv`
  - Excel: the detailed monthly register workbook (Time In / Out pairs per
    day — `GET /attendance/report-xlsx`)
  - PDF: letterhead table with totals
- **Payroll Details** — component-level payroll (same computation engine as
  the Detailed Payroll Excel workbook, now exposed as JSON
  `GET /payroll/detailed-report`): days/LOP, Basic/DA/HRA…, gross, PF
  (employee/EPS/employer), ESI, PT, TDS, loans, deductions, net pay; summary
  chips with statutory totals.
  - Excel: the full Detailed Payroll workbook (all 40 columns + statutory
    summary sheet)
  - CSV: 33-column detailed sheet built client-side
  - PDF: letterhead table with money columns + totals row

## Verified

- Backend `tsc --noEmit` clean; frontend `tsc --noEmit` clean; `bun run
  build` passes (all routes compile).

Both packages bumped to `3.20.1`. Seed suite unchanged (v3.20.0 content
carried over).
