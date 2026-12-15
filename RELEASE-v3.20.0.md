# GlobizHR v3.20.0 — Full-System Seed Suite

"Update all seeds for the new modules and processes, every type of data to
test the full system and every report, with much more data — and give all
credentials."

## What changed

### 1. The flagship demo tenant: ZN Synergies Pvt Ltd (60 employees)
`prisma/master-seed.ts` + new `prisma/master-seed-extras.ts` seed every
module end-to-end:

- **People** — 60 employees (was 24) across 3 branches / 6 departments /
  3 shifts; encrypted PAN/UAN/bank; reporting lines; emergency contacts,
  skills, employment history, devices; **User-hub login rows** so every
  employee can log in by email or employee code.
- **Designation-based permissions (v3.17)** — all 12 designations now carry
  `sidebarModules` + `modulePermissions` + `dashboardWidgets` using the exact
  frontend vocabulary (OWNER → everything incl. billing, HR_HEAD, MANAGER,
  Finance/Accounts variants, self-service EMPLOYEE).
- **Attendance** — 2 full months + current month-to-date (~3,000 rows):
  PRESENT/LATE/ABSENT/HALF_DAY/ON_LEAVE, night-shift cross-midnight punches,
  OD field days, pre-joining days skipped; forward 14-day Schedules; shift
  swaps (1 approved / 1 pending); 3 regularization corrections.
- **Payroll** — **3 months** (~180 payslips): history all-PAID → completed
  PAID/APPROVED → current open DRAFT console run, with 3 `PayrollBatchRun`
  rows, full breakdown JSON, statutory snapshot columns
  (pfWages/employeePf/employerPf/employeeEsi/employerEsi), 2 loans with
  repayments, 3 salary-revision records.
- **Statutory Compliance chain (new)** — configuration, **6 rate rules**
  (PF 12 / EPS 8.33 / EDLI 0.5 / Admin 0.5 / ESI 0.75+3.25), per-employee
  monthly **contributions**, 6 ECR **returns** (history `portal_accepted` →
  `uploaded` → `draft`), submissions with ack numbers, **challans** (paid +
  awaiting payment), payments, **reconciliation** (MATCHED + PENDING).
- **Recruitment deep pipeline (new)** — manpower requisitions with approval
  trails, 4 jobs, 15 candidates, applications in every stage, 3 interview
  rounds + scorecard criteria, completed interviews with scorecards and
  evaluations, offers with salary versions, activity trail, and one candidate
  **converted into employee ZN-025**.
- **Appraisal depth (new)** — 48 goals in the active cycle, 360° feedback,
  approved SALARY_REVISION (8%) and BONUS (₹15,000) outcomes.
- **Engagement (new/expanded)** — 18 assets (1 overdue return) with
  maintenance logs, training materials/certificates/evaluation/expense/
  approval, insurance schemes + 10 enrollments, 6 helpdesk tickets with
  threads, engagement survey with 25 anonymous responses, 2 chat
  conversations, 15 tax declarations (FY 2026-27) with proofs, resignation
  case UNDER_REVIEW, onboarding template, 3 email templates, 6
  notifications, 8 audit-log entries, 2 tickers, monthly performance cycle
  with targets and an approval chain.

### 2. Real organizations: `scripts/seed-master.ts`
Default designations for every REAL company now ship with the same
permission sets, so new tenants get a working v3.17 permission model from
day one.

### 3. SaaS demo: `scripts/seed.js`
Adds a COMPLETED `PayrollBatchRun` so the Payroll Console shows run history.

### 4. Credentials — everywhere
- **`CREDENTIALS.md`** (repository root): every account, password, portal and
  a module-by-module "test with this account" table.
- `DEMO-CREDENTIALS.txt` rewritten to match.
- The master seed prints the login table when it finishes.
- Guard username collision fixed: ZN-024 is now `zn-guard001`
  (Globiz Demo Co keeps `guard001`).
- `hrms-backend/.env.example` added (seed error messages referenced a file
  that did not exist).

## Verified
- `node --check scripts/seed.js` ✓
- `tsc --noEmit` on all four TS seeds ✓ (field names checked against the
  generated Prisma client)
- Dry-runs: `seed:legal` / `seed:master` reach the clean "DATABASE_URL
  missing" guard; `master-seed` boots fully and fails only at the first DB
  call (no PostgreSQL in the build sandbox — the live run happens on the
  server via `npm run seed:all -- --with-demo`).

Both packages bumped to `3.20.0`. No backend/frontend app code changed.
