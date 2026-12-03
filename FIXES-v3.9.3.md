# GlobizHR v3.9.3 — Late Hierarchy, Shift Reminders, Expenses, Bulk Import & Reports Release

Implements the 10-point requirement list (CEO, 01/12/26). All code type-checks: backend `tsc --noEmit` 0 errors, frontend `tsc --noEmit` 0 errors.

## 1. Attendance late reports to HR / Branch Head / Management (hierarchy kept)
- On every LATE clock-in, notifications are created for all three levels: **Level 1 · HR** (HR_HEAD + custom "HR" roles), **Level 2 · Branch Head** (head of the employee's department branch; MANAGERs when no branch/head), **Level 3 · Management** (OWNER/SUPER_ADMIN). Message includes employee, code, check-in time and late minutes. A person in two levels is notified once (highest level). Clock-in now flags LATE + lateMinutes immediately (tenant-timezone wall clock vs shift start → office start → 09:00, with grace period), not only in the nightly cron.

## 2. Habitual latecomers auto-notified
- Trailing-30-day late counter: at 5+ lates, the employee gets a punctuality alert and HR gets a "Habitual latecomer alert" (deduped to once per day). The late report flags `habitualLate`.

## 3. Attendance report with late marking
- **GET /attendance/late-report** (month/year/branch filters) → per-employee late days, total late minutes, habitual flag, incident list; **GET /attendance/late-report/csv** for the compliance copy. Frontend: Reports → "Late Arrival" dataset with expandable incident rows, summary chips, CSV + jsPDF export.

## 4. Shift-start notifications
- Cron every 10 minutes: workers whose assigned shift (Schedule + ShiftAssignmentOverride aware, tenant timezone) starts within their reminder window get "⏰ Your shift {name} starts in X min (starts at HH:MM)" — deduped per employee/day.

## 5. Worker-chosen reminders + AI HR Assistant
- Each employee sets their own reminder window (5–120 min, default 15) — Profile → Attendance tab → "Shift Start Reminder" card (GET/PUT /attendance/shift-reminder). AI assistant tool registry added (get_late_report for HR/Management/Managers with denial message otherwise; set_shift_reminder; get_shift_reminder) ready for the LLM function-calling loop.

## 6. Field workers / Field Managers can log in from any location
- Company toggle **Settings → Attendance → "Field staff can clock in / log in from any location"** (`fieldStaffUnrestricted`, default on) + per-employee **"Field staff"** checkbox in the employee edit page (`isFieldStaff`). Field staff bypass the geofence radius check entirely (coordinates still recorded). Exposed via /auth/me and the employee update API.

## 7. Old data (leave availed / loans) via Excel bulk upload
- Settings → **Data Import** tab (OWNER/HR_HEAD): upload .xlsx/.csv for **Leave Opening Balances** (EmployeeCode, LeaveType, AvailedDays, EntitledDays + Year) and **Loans & Advances** (EmployeeCode, LoanType, Principal, EmiAmount, InstallmentsRemaining, StartDate, Description). Parsed client-side with `xlsx`, posted to `POST /leaves/import-opening` (writes LeaveAllocation entitled/used + ADJUSTMENT LeaveTransaction; balance math mirrors the live engine) and `POST /loans/import` (creates ACTIVE loans). Per-row error lists are shown; balances/loans then flow into the existing dashboards and payroll.

## 8. Expense reimbursement module (travel/tea-coffee/telephone/other + bills)
- New Expenses page (sidebar "Expenses", employee + admin): **My Expenses** (submit claim with bill upload → S3 same as other uploads, status timeline), **Pending Approvals** inbox, **All Claims** console with filters + Mark Reimbursed (OWNER/SUPER_ADMIN).
- Approval chain exactly as specified: **HR → Accounts → Branch Manager → Management** (levels 1-4), with empty-level auto-skip (e.g. no ACCOUNTS role → auto-skipped and recorded), full audit trail in `approvals[]`, notifications at every step, and reimburse marking.
- Amounts use the company currency (INR default).

## 9. Leave report
- **GET /leaves/report** (month/year/branch): per-employee per-leave-type Entitled/Availed/Pending/Balance columns + totals; CSV endpoint; Reports → "Leave Balances" dataset with CSV + jsPDF export.

## 10. Expenses claimed & processed report
- **GET /expenses/report** (month/year/status/branch): rows + summary (total claimed / approved pipeline / reimbursed / pending, by-category and by-status breakdowns); CSV endpoint; Reports → "Expenses" dataset with CSV + jsPDF export.

## New backend endpoints (summary)
- attendance: late-report (+csv), shift-reminder GET/PUT; expense claims: upload/create/my/pending/list/approve/reject/reimburse/report(+csv); leaves: report(+csv), import-opening; loans: import. Schema additions: Attendance.lateMinutes, Employee.shiftReminderMinutes, Employee.isFieldStaff, CompanySettings.fieldStaffUnrestricted, ExpenseClaim + ExpenseCategory.

## Notes / follow-ups
- In-app notifications only (no SMS/push gateway in the platform) — late/shift alerts appear in the bell dropdown.
- "Accounts" approvers are recognized via a custom Role/Designation named "ACCOUNTS"; absent → level auto-skips (logged), keeping small companies unblocked.
- The AI tool registry lives in src/attendance/ai-assistant-tools.service.ts — plug it into the chat LLM's function-calling loop when the assistant backend lands.
- Run `bash start.sh` (db push applies the new columns/tables) before deploying; full `next build`/runtime E2E not exercised in this sandbox.
