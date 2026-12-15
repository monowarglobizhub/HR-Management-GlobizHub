# GlobizHR v3.11.0 — Release Notes

Implementing the CEO's requirements from 07/12/26 (payroll optimisation batch).
Backend `nest build` exit 0 · frontend `next build` exit 0 · backend jest
attendance suites pass (4 suites / 14 tests).

## Statutory payroll compliance

1. **Register of Wages Excel export (matches the ZNS LABS business template)**
   - `GET /payroll/salary-register-xlsx?month=&year=` produces a workbook that
     mirrors the uploaded template 1:1: two-row merged header, "Amount of wages
     Actual" (Basic/DA/HRA/Other/OT/Leave/Gross), "Amount of wages Earned"
     (pro-rated by payable days incl. LOP wages), EPF wages, **Employes PF (EE)
     and Employer PF (ER) in separate columns**, Employes/ Employer ESI in
     separate columns, Prof. Tax, Total Deductions, Net Wages, totals row, and
     a second NON-PF block for employees without UAN.
   - Uses current statutory constants (EPF ceiling ₹25,000, ESI ₹21,000
     threshold, 0.75%/3.25% CEILING rounding). Buttons: Payroll Admin and
     Statutory pages ("Register (Excel)").
2. **EE vs ER distinguished everywhere** — register columns, statutory
   challan cards, per-employee tables, and now the **payslip PDF**: new
   "Employer Contributions (paid by the company — NOT deducted from salary)"
   block showing EPF ER (EPS 8.33% + EPF split), EDLI, ESIC ER.
3. **Payslip PDF rework** — Date of Joining on the payslip (already present),
   UAN/bank/paid-days grid, employer-contribution transparency block,
   professional helvetica layout with brand header/footer.

## Employee & portal

4. **Date of Joining visible in**: payslip PDF, employees list (new column),
   employee detail card, and the new **My Profile** portal page.
5. **DA first-class** — Salary templates get a "Dearness Allowance (DA) % of
   CTC" input alongside Basic/HRA (`SalaryStructure.dearnessAllowance`);
   custom components render in the same components flow as the main panel.
6. **Professional tax verified** — the CEO's ₹208/month is **not** the
   standard: verified state slabs are **₹200/month (₹300 in February,
   annual ₹2,500)** in Karnataka and Maharashtra; thresholds/slabs differ by
   state. The salary-template editor now shows this guidance and PT remains
   configurable per template (default ₹200).
7. **My Profile portal page** (all roles): personal + employment details,
   statutory IDs, latest salary, **skills** and **Courses & Certifications**.
8. **Peer Talk opened to ALL employees** (route gate fixed — was blocked for
   EMPLOYEE role users).

## Shifts & field attendance

9. **Department-wise shift management** — "Group by Department" roster view +
   "Assign Shift to Department" bulk action (`POST /schedules/bulk-assign-department`).
10. **Field staff / deputation attendance**: clock-ins capture GPS + address +
    deputation point, stored as **PENDING** and NOT counted present until the
    **HR Head / Dept Head approves** (`GET /attendance/field-approvals`,
    `POST /attendance/field-approvals/approve`). Approvals panel in the
    attendance page; employee sees "Pending approval"; rejected punches never
    count as present (payroll automatically excludes them).

## Reports

11. **Statutory Reports tab** (Payroll → Statutory → Reports), grouped by
    audience: **Management** — PF/ESIC employee coverage per month;
    **Finance** — monthly EE/ER/EDLI contribution financials + year totals;
    **Operations** — links to challans/returns filing. Backend:
    `POST /payroll/statutory/reports/summary`.

## Leave ↔ payroll

12. Verified: approved unpaid/LOP days flow into payroll via `unpaidLeaves`
    (paid-day ratio pro-rates every earning, PF/ESIC, and LOP wages appear in
    the register's AA column). Field-approval holds additionally block the day
    from present-day counting until approved.

## Not done in this release (follow-up)

- Automatic notifications to Finance Head/Management on PF/ESIC/employee
  changes (item 6) — backend notification plumbing exists; the trigger hooks
  were not wired in this cut.
- PF/ESIC benefit marquee in the employee portal (item 3).
- Enterprise offer card on the marketing pricing section (item 11).
All three are queued for the next release; send a follow-up message to continue
from the saved workspace files.

## Deploy

Both packages bumped to `3.11.0`. Run `start.sh` as usual — `prisma db push`
applies the new additive columns (`Attendance` geotag/approval fields,
`SalaryStructure.dearnessAllowance`) automatically. exceljs was already a
backend dependency.
