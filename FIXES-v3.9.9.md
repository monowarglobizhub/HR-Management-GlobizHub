# GlobizHR v3.9.9 — Release Notes (Branch Columns Everywhere, Per-Branch Attendance, Task Targets, Smarter Menus)

Companion to FIXES-v3.9.8.md. Frontend `next build` exit 0, backend
`tsc --noEmit` clean; 11 routes smoke-tested 200 (tasks, loans, attendance,
leave admin, documents admin, recruitment, appraisal, settings, billing).

## 1. Branch name shown on every list (tables & cards)

"Which branch does this data belong to" is now visible everywhere — even
when viewing All Branches:

| Page | Change |
| --- | --- |
| Loans & Advances | new **Branch** column (borrower's branch, from payload) |
| Leave Admin (approvals + company list) | new **Branch** column; backend leave includes now carry `department.branch` |
| Attendance register | new **Branch** column; backend records payload exposes `branch`/`branchId` per row |
| Attendance corrections (approval cards) | branch + department chip on each card |
| Documents (Admin) | new **Branch** column; backend `getAllDocuments` includes the employee's branch |
| Recruitment — applications | branch chip under Applied Position (requisition department → branch) |
| Job requisitions | all requisition payloads carry `department.branch` |
| Appraisal reviews | new **Branch** column; `REVIEW_INCLUDE` extended |
| Employees / Assets / Expenses / User Access | already branch-aware (v3.9.8) — unchanged |

Personal-only lists (my leaves, my documents) intentionally have no branch
column — they are scoped to the signed-in employee.

## 2. Plan & billing are org-level, with branch split on hover

`GET /organization/branches` now returns `_count.employees` per branch. On
the billing page, the **Seats** stat and **Employee Seats** bar show a hover
tooltip: "Seats by branch — Mumbai (HQ): 4 · Delhi: 3 · …" plus a visible
"hover for branch split" hint. Seat purchase/quotas remain org-level.

## 3. Navbar branch selector — double arrow fixed

The native `<select>` chevron rendered a second arrow next to the custom
`ChevronDown` icon. `appearance-none` now hides the native arrow; one clean
dropdown indicator remains.

## 4. Per-branch attendance settings (location, radius, Wi-Fi)

Branches were already geofence-aware for GPS (lat/lng/radius per branch).
Now the **network policy is per branch too**:

- Schema: `Branch.wifiSsids String[]`, `Branch.officeIpAddress String?`,
  `Branch.isIpRestrictionOn Boolean?` (nullable = "use company default").
- `clockIn` verification: a branch with its own Wi-Fi SSIDs / office IP /
  IP-restriction flag **overrides** the company-wide settings for punches at
  that branch; unset values fall back to company configuration exactly as
  before. (GPS branch override already existed; clockOut performs no network
  verification.)
- Settings → Organization → Branches: the create **and** edit forms now have
  an "Attendance network policy" panel (Wi-Fi SSIDs comma-separated, office
  IP, "Verify office Wi-Fi/IP at this branch" checkbox). Branch rows show a
  📶/IP summary. `POST|PATCH /organization/branches` accept the new fields.
- Punch records already store the branch of the punch.

## 5. Tasks: assign branch-wise / department-wise / designation-wise / per employee

- Schema: `Task.assigneeType` (EMPLOYEE | BRANCH | DEPARTMENT | DESIGNATION)
  with `branchId` / `departmentId` / `designationId` targets; `employeeId`
  is now optional (set for EMPLOYEE tasks).
- `POST /tasks` accepts the target type + id (validated against the
  company). `GET /tasks/me` returns tasks assigned to the employee **or
  targeted at their branch / department / designation**. `PATCH /:id/status`
  allows every member of the target group to update status.
- Tasks UI: the Assign dialog has an "Assign To" selector with four modes and
  the matching branch/department/designation picker; task cards (My Tasks +
  Company Task Roster) show an "Assigned to: …" chip with an icon per target
  type.

## 6. Smarter sidebar grouping + easy access to Salary Templates

- New **Payroll & Money** group: Payroll Management / My Payslips, Payroll
  Console, **Salary Templates** (previously only reachable through Settings →
  Payroll — now a first-class nav item), Expense Management, Loans & Advances.
- New **Performance** group: Performance Management, Monthly Targets.
- New **Operations** group: Tasks, Documents, Asset Management, Outsource.
- New **System & AI** group: Subscription & Billing, Settings, AI Studio,
  OCR Assistant (with their "New" badges).
- Attendance & Leave group unchanged; admin fallback visibility list updated
  so admins/HR see Salary Templates.

## 7. Backend changes summary

| Where | Change |
| --- | --- |
| `prisma/schema.prisma` | Branch wifi/ip fields; Task assignee targets + backlinks; client regenerated |
| `task.service.ts` / controller | target validation, group visibility (My Tasks), group status updates, target includes |
| `attendance.service.ts` | effective network policy (branch Wi-Fi/IP override) in `clockIn`; branch on record rows + correction approvals |
| `leave.service.ts` | approvals + company lists include employee branch |
| `document.service.ts` | admin document list includes employee branch |
| `candidate-application.service.ts`, `job-requisition.service.ts` | branch on requisition department payloads |
| `appraisal.service.ts` | review include carries branch |
| `organization.service.ts` / controller | branches `_count.employees`; create/update branch accept wifi/ip policy |

**Deploy note:** run `npx prisma db push` once before starting the backend —
new columns `Branch.wifiSsids/officeIpAddress/isIpRestrictionOn` and
`Task.assigneeType/branchId/departmentId/designationId` (all defaulted /
nullable, no data migration). Existing tasks default to `assigneeType =
"EMPLOYEE"` and keep working unchanged.

## 8. Version

Both packages bumped to `3.9.9`. Seed unchanged (new columns default
safely).
