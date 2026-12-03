# Monthly Target Assignment & Performance Review — Module Guide

New module under the appraisal system: a structured monthly performance
assessment linking targets, self-assessment, management review, dispute
resolution and performance-linked salary calculation.

## Workflow (one cycle = one month)

| # | Operation | Who | Guarded by |
|---|-----------|-----|------------|
| 1 | Target assignment | Reporting Officer | `assignmentStart → assignmentDeadline` |
| 2 | Acknowledgement | Employee | up to `acknowledgementDeadline` (per-employee override supported) |
| 3 | Self-assessment | Employee | `selfAssessmentStart → selfAssessmentDeadline` |
| 4 | Officer review & scoring | Reporting Officer | up to `officerReviewDeadline` |
| 5 | Reports generated | HR/Admin/Accounts | Accounts report + Employee report |
| 6 | Query / dispute | Employee | `queryWindowStart → queryWindowEnd` |
| 7 | Sequential approvals | Approval chain | up to `approvalDeadline` |
| 8 | Lock + forward to Accounts | HR/Admin | at `closureDate` (manual) |

Every operation has its **own individual date** on the cycle; Reporting
Officers/HR can also set **per-employee overrides** for acknowledgement,
self-assessment and review deadlines. All ten dates are validated to stay in
workflow order. Transitions are audited to the global AuditLog and reminders
fire daily at 09:00 (deduped per person per day) for pending
acknowledgements, self-assessments, reviews and approvals — including
overdue notices to the responsible officer/approver.

## Open approval hierarchy

Chains are **templates** (`PerformanceApprovalTemplate` + steps), so any
factory/office hierarchy can be configured. Steps resolve approvers live:

- `REPORTING_MANAGER` — the employee's reporting manager
- `DEPARTMENT_HEAD` / `BRANCH_HEAD` — falls back to company head if unset
- `SPECIFIC_EMPLOYEE` — a fixed approver (e.g. the General Manager)
- `COMPANY_HEAD` — the OWNER (Director/MD)

Steps whose resolved approver is the employee themself, or duplicates the
previous level, are collapsed automatically; the last standing step is always
the final authority. Seed ships two templates for the demo company:

- **Factory Worker chain** (applies to role EMPLOYEE): Supervisor → Technical
  Manager → Production Manager → General Manager → Director/MD
- **Manager chain** (default): Department Head → General Manager → Director/MD

A rejection sends the record back to the Reporting Officer (`UNDER_REVIEW`);
resubmitting the review rebuilds the chain.

## Scoring

- Targets carry weight %; an employee's weights must total **exactly 100%**
  before review (enforced at assignment: never above 100).
- Officer scores each target 0-100; the weighted sum is the final score,
  banded A ≥ 85, B ≥ 70, C ≥ 50, D < 50.
- If the final score differs from the employee's self-assessed achievement %,
  an **adjustment justification is mandatory**.
- Optional salary inputs (increment %, bonus ₹, note) are captured at review
  and surface in the Accounts report.

## API (JWT + existing guards; manage ops require `appraisal.manage`)

```
GET/POST      /performance/cycles                 list / create
PUT           /performance/cycles/:id             edit name + dates
POST          /performance/cycles/:id/activate|cancel|lock|forward-accounts
GET           /performance/cycles/:id             scoped detail
POST          /performance/cycles/:id/targets     bulk assign (officer)
GET           /performance/cycles/:id/targets     ?employeeId= | ?mine=1
PUT/DELETE    /performance/targets/:id
GET           /performance/cycles/:id/my          employee self view
POST          /performance/cycles/:id/acknowledge
POST          /performance/cycles/:id/self-assessment
PUT           /performance/cycles/:id/employee-dates/:employeeId
POST          /performance/cycles/:id/review/:employeeId
GET           /performance/approvals/mine
POST          /performance/approvals/:stepId/act     {action: APPROVED|REJECTED}
POST/GET      /performance/cycles/:id/queries
POST          /performance/queries/:queryId/respond  {response, escalateToId?}
GET           /performance/cycles/:id/reports/accounts?format=csv|json
GET           /performance/cycles/:id/reports/employee/:employeeId
GET           /performance/cycles/:id/analytics
```

## UI

Sidebar → **Monthly Targets** (`/workspace/performance-monthly`), six tabs:
Cycle (create/edit the ten dates, lifecycle), Targets (assign / acknowledge /
self-assess / per-employee dates), Review (scores + salary inputs),
Approvals (my pending chain steps), Queries (raise/respond/escalate),
Reports & Analytics (Accounts CSV, printable Employee report, department +
branch aggregates). Gated by the `appraisal` plan module.

## Database

7 new tables + 5 enums (`PerformanceCycle`, `PerformanceEmployeeCycle`,
`PerformanceTarget`, `PerformanceApprovalTemplate`,
`PerformanceApprovalTemplateStep`, `PerformanceApprovalStep`,
`PerformanceQuery`). Migration:
`20261203090000_add_performance_review_module`.

Apply on deploy:

```bash
npx prisma migrate dev      # or: npx prisma migrate deploy
npm run seed                # seeds demo chains + current-month cycle + targets (idempotent)
```

## Verified

- Backend `tsc --noEmit`: 0 errors; Frontend `tsc --noEmit`: 0 errors.
- Seed dry-run (run twice against a mock DB): 30/30 assertions, no
  duplicates — cycle, chains, targets and demo progression are idempotent.
