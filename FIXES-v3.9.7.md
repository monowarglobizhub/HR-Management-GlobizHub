# GlobizHR v3.9.7 — Release Notes (Bug Fixes & Access Control)

Companion to FIXES-v3.9.6.md. Every item below is verified: frontend `next build`
exit 0, backend `tsc --noEmit` clean, key pages smoke-tested on the production
build.

## 1. Payslip PDF rebuilt (structured, overflow-proof, single page)

`hrms-frontend/src/lib/pdf.ts`:

- **Measured text fitting** (`fitText`) replaces char-count guesses — long
  names/designations/labels now get an ellipsis instead of overflowing cell
  borders. Applies to payslip, tax invoice and every generic table PDF.
- **Payslip layout restructured**: header band → company address + payslip
  number → divider → employee info grid (measured single-line values, no more
  silent 2-line truncation) → side-by-side Earnings/Deductions with drawn row
  borders → Gross/Deduction totals → NET SALARY band → footer note anchored to
  the page bottom (can no longer overlap the tables).
- **Adaptive row height**: with many salary components the rows shrink (min
  4.2 mm) so a normal payslip always stays ONE page; extreme templates
  paginate with repeated column headers instead of drawing off the page.
- **Tax invoice**: seller/buyer address + GSTIN lines are now placed from
  tracked line counts (no overlap at any address length).

Payslip template management (Settings → Payroll → Manage templates): templates
now render consistently per designation/band, and the seeded demo ships three
reusable bands (Entry / Mid-Senior / Leadership) — see §6.

## 2. Sidebar reorganised (Peer Talk on top, new modules at the bottom)

- **Peer Talk is now the first item of the sidebar** (its own "Communicate"
  section at the top).
- New bottom section **"New & Add-ons"**: AI Studio, OCR Assistant, Outsource,
  Asset Management, Loans & Advances.
- "Intelligence" section is now "Feedback" (Employee Survey only).

## 3. Duplicate icons fixed (every menu item now has a distinct icon)

| Menu item | Old icon | New icon |
| --- | --- | --- |
| Exit Management | LogOut (shared with Outsource) | DoorOpen |
| Outsource | LogOut | Building2 |
| Designations | Shield (shared with User Access) | BadgeCheck |
| User Access | Shield | KeyRound |
| Monthly Targets | Target (shared with Performance) | Goal |
| Documents (Admin) | FolderOpen (shared with Documents) | FileStack |
| Leave Policies | CalendarClock (shared with Leave) | ScrollText |

Same fixes applied inside the Designations permission editor
(`src/lib/permissions.ts`).

## 4. Access control: every page is now designation-restrictable

Root cause of "resume screens show to employees": AI Studio / OCR Assistant /
Surveys / Org Chart / Designations / User Access / Reports / Billing had **no
entry in `SIDEBAR_MODULES`**, so designation checks passed them straight
through (`canAccessModule` returned false → but the sidebar bypass list only
covered admins; pages rendered for everyone else via their own gates).

- Added all missing pages to `src/lib/permissions.ts` so each one is
  toggleable per designation in **Settings → User Access**:
  `ai_studio`, `ocr_assistant`, `surveys`, `org_chart`, `designations`,
  `user_access`, `reports`, `billing`, `shift_swaps`, `shift_swaps_request`.
- **Resume/AI/OCR screens are HR-and-above only by default**
  (`defaultRoles: HR_HEAD/SUPER_ADMIN/OWNER`) — regular employees no longer
  see them; admins can grant them to any designation/user.
- Employee defaults now also include `shift_swaps` (My Shifts) and
  `shift_swaps_request` (Shift Swaps), which were previously unreachable for
  designation-based users.
- Admin bypass list extended (`ai_studio`, `ocr_assistant`, `surveys`) so
  owners always see every module.

## 5. Monthly Targets: employees can submit without the Performance module

`/workspace/performance-monthly` was gated on the **appraisal** module, so an
employee without "Performance Management" could not even open the page to
submit their own targets/self-assessment. Now gated on
`performance_monthly`, which includes EMPLOYEE by default — self-service
target submission works out of the box, while the admin console stays
role-gated inside the page.

## 6. Notifications: View Details deep links (all types)

- **Schema**: `Notification.link String?` added (run `npx prisma db push`
  before starting the backend — column is nullable, no data migration needed).
- **Backend**: `sendInternalNotification(..., link?)` extended; every creator
  now sends a deep link:
  - Expense events → `/workspace/expenses`
  - Leave (approver / management) → `/workspace/leave/admin`
  - Leave (requester) → `/workspace/leave`
  - Peer Talk message → `/workspace/messages?c=<conversationId>` (the
    messages page opens that conversation directly via the new `?c=` param)
  - Performance/appraisal events → `/workspace/performance-monthly`
- **Frontend (Header bell)**: every notification row has a **"View details →"**
  action and the detail dialog has a **View details** button — clicking
  navigates to the respective module page (and Peer Talk opens the exact
  conversation). Older notifications without a `link` fall back by type
  (EXPENSE/LEAVE/PAYROLL/MESSAGE/ATTENDANCE/APPRAISAL…).

## 7. Super admin: change an organization's plan

- Backend: `PATCH /platform/organizations/:id/plan` (SUPER_ADMIN,
  PLATFORM_ADMIN) — swaps the tenant `Subscription` to the chosen
  `PlatformPlan`, keeps/extends the period, mirrors the tier on
  `Company.subscription`, and writes an audited `ORG_PLAN_CHANGE`
  PlatformAuditLog entry (before/after + reason).
- Frontend: Platform Admin → Organizations has a **credit-card action** per
  organization opening a *Change plan* dialog (plan picker with price/seat
  info + mandatory audited reason).
- User details editing already existed on Platform Admin → Users (profile,
  role, status, password endpoints + dialogs) — unchanged.

## 8. Seed: complete multi-branch org test data (`scripts/seed.js`)

Existing 3-branch demo (Pune HQ + Mumbai + Bengaluru, Owner → Branch Heads →
HR Head → HR/Accounts staff → employees, no-email guard, subscription +
invoice, expenses, leave balances, geofenced attendance, performance cycle) is
extended, still fully idempotent (safe to re-run):

| # | Section | What it gives you |
| --- | --- | --- |
| 14 | Designations | 9 job titles (Director & CEO → Security Officer) **with per-designation sidebar/module permissions** — demonstrates User Access; fills the designation field on payslips |
| 15 | Salary templates | Entry / Mid-Senior / Leadership bands (Basic %, HRA %, PF %, conveyance, medical, prof. tax, special allowance) for Payroll template management |
| 16 | Payroll history | Previous-month **PAID** `PayrollRecord`s for 8 employees with full `breakdown` JSON (matches the payslip PDF) → My Payslips + payroll/expense reports work immediately |
| 17 | Assets | 6 assets (laptops, iPhone, chair, projector), 3 assigned via `AssetAssignment` |
| 18 | Loans | 1 ACTIVE salary advance with EMI tracking + 1 PENDING personal loan |
| 19 | Documents | 3 company policies (VERIFIED, sign-required) + 1 personal document (SUBMITTED) |
| 20 | Tasks | 4 tasks across branches in PENDING/IN_PROGRESS/COMPLETED |
| 21 | Training | 2 categories, 2 competencies, 2 published programs |
| 22 | Outsource | 2 clients + 2 active placements with monthly billing rates |
| 23 | Attendance | Extended to the **last 12 weekdays** including LATE and ABSENT days — feeds attendance reports, late-mark reports and payroll day counts |

Run: `node scripts/seed.js` (requires `DATABASE_URL`; on first deploy also run
`npx prisma db push` for the `Notification.link` column).

## 9. Version + landing copy

- Both packages bumped to `3.9.7`.
- Landing "Intelligence suite" copy no longer claims AI/OCR is "available to
  every signed-in role" — it now states access is role-aware.
