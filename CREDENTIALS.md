# GlobizHR — Complete Demo Credentials & Test Guide (v3.20.0)

> Every password below is seeded deterministically. **All demo-tenant accounts
> share `Test@12345`**; platform staff have their own constants (listed in
> each row). Passwords are written only on CREATE, so app-level password
> changes survive re-seeding. Log in at **`/login`** (unified form — accepts
> email **or** employee code **or** username). Re-seed anytime:
> `cd hrms-backend && npm run seed:all -- --with-demo`.

---

## 1. Platform / SaaS console (scope: PLATFORM → `/platform-admin`)

| Role | Email | Password | What it demonstrates |
|---|---|---|---|
| **SUPER_ADMIN** (SaaS Owner) | `superadmin@globizhr.com` | `SuperAdmin@GlobizHR2026!` | Everything: Platform Settings (₹49/user/mo, freemium 5 users/3 months), Feature Flags, Coupons, Plans, Website CMS editor, Email Delivery Log, Support tickets |
| PLATFORM_ADMIN | `platformadmin@globizhr.com` | `PlatformStaff@GlobizHR2026!` | Company management, verifications |
| BILLING_ADMIN | `billing@globizhr.com` | `PlatformStaff@GlobizHR2026!` | Invoices, payments, subscriptions |
| SUPPORT_ADMIN | `support@globizhr.com` | `PlatformStaff@GlobizHR2026!` | Helpdesk tickets (TCK-1001..1006 from ZN Synergies are assigned to the queue) |
| PLATFORM_ANALYST | `analyst@globizhr.com` | `PlatformStaff@GlobizHR2026!` | Daily platform snapshots, reports |

## 2. "ZN Synergies Pvt Ltd" — the full-system demo tenant (60 employees)

Login: `/login` → redirects to `/workspace/dashboard`. Email pattern:
`zn-0XX.demo@znsynergies.test` (e.g. `zn-007.demo@znsynergies.test`), or just
type the employee code (`ZN-007`) in the identifier field. Password
**`Test@12345`** for all.

| Code | Name / Role | Email | Designation permission set | Best for testing |
|---|---|---|---|---|
| ZN-001 | Ramesh Kumar — **Owner/Director** | `zn-001.demo@znsynergies.test` | OWNER (all modules + billing) | Full admin: Payroll approval, Statutory Compliance, Salary Templates, Designations & permissions editor, Billing, Audit Logs (`/workspace/settings/audit-logs`) |
| ZN-002 | Suresh Babu — **Branch Manager (MAA)** | `zn-002.demo@znsynergies.test` | MANAGER | Team attendance/leave approvals, Schedules + shift-swap approval, Appraisal manager reviews, Monthly performance review, Assets |
| ZN-003 | Priya Darshini — **HR Head** | `zn-003.demo@znsynergies.test` | HR_HEAD | Recruitment pipeline (jobs → scorecards → offers → conversion), Onboarding, Training plans, Leave policies, Tax-declaration verification, Documents admin |
| ZN-004 | Anand Raj — **Branch Manager (AMBUR)** | `zn-004.demo@znsynergies.test` | MANAGER | Multi-branch view, AMBUR schedules & attendance |
| ZN-005 | Karthik Vel — **Branch Manager (AIR)** | `zn-005.demo@znsynergies.test` | MANAGER | Airport branch, field-staff OD approvals |
| ZN-006 | Lakshmi Priya — HR Executive | `zn-006.demo@znsynergies.test` | EMPLOYEE (self-service) | Employee portal: clock-in widget, leave requests, expenses, payslips, surveys; messaging with HR |
| ZN-007 | Vishnu Murthy — Finance Executive | `zn-007.demo@znsynergies.test` | Finance (payroll view + expenses) | Expense approval chain (HR→Accounts→Branch), Reports, Salary revisions, Gratuity |
| ZN-008 | Deepa Nair — Accounts Executive | `zn-008.demo@znsynergies.test` | Accounts (payroll + expenses CRUD) | Reimbursement queue, payroll verification |
| ZN-009 | Manoj Kumar — Field Sales | `zn-009.demo@znsynergies.test` | EMPLOYEE + field staff | Field GPS clock-in, OD site days, monthly performance targets, assets with me (bike + phone) |
| ZN-013 | Ravi Shankar — QA Inspector | `zn-013.demo@znsynergies.test` | EMPLOYEE | Appraisal cycle with goals/feedback + APPROVED 8% outcome; training certificate |
| ZN-025 | Muthu Karthik | `zn-025.demo@znsynergies.test` | EMPLOYEE | The candidate **converted from recruitment** (ZN-JOB-001) — EmployeeConversion link |
| ZN-022 | Divya Bharathi | `zn-022.demo@znsynergies.test` | EMPLOYEE | Onboarding case IN_PROGRESS (BGV running) |
| ZN-024 | Kali Moorthi — Security (no email) | loginUsername **`zn-guard001`** | EMPLOYEE | Username-only login (no email account) |

Every other employee: `zn-0XX.demo@znsynergies.test` / `Test@12345`
(ZN-010..060 — machine operators, QA, sales, HR, finance, accounts, security;
~20 of them ≤ ₹21,000 gross → **ESIC covered**, rest ESI-exempt).

## 3. "Globiz Demo Co" — SaaS/billing demo tenant (15 employees)

Login: `/login` → `/workspace/dashboard`. Password **`Test@12345`** for all.

| Account | Email | Role | Best for testing |
|---|---|---|---|
| Tenant admin | `admin@globizdemo.test` | OWNER | Settings → Subscription & Billing (annual contract, settled invoices, Razorpay-style sandbox checkout), designations with permissions |
| Employee (chat demo) | `emp1@globizdemo.test` | EMPLOYEE | Open a second browser and chat live with admin via Messages |
| Manager | `mgr1@globizdemo.test` (pattern) | MANAGER | Approvals |
| Guard (no email) | loginUsername `guard001` | EMPLOYEE | Username-only login in this tenant |

All 15 employees follow `firstname.lastname@globizdemo.test`
(GZ-001..GZ-015, codes in `scripts/seed.js` → `DEMO_EMPLOYEES`).

## 4. What is seeded per module (ZN Synergies volumes)

| Module | Seeded data |
|---|---|
| Org | 3 branches (MAA HQ / AMBUR / AIR with geofences), 6 departments, 12 designations **with permission sets**, 3 shifts |
| People | 60 employees: encrypted PAN/UAN/bank, reporting lines, 6 emergency contacts, 8 skills, 5 employment histories, 3 devices (2 approved / 1 pending), User-hub login rows |
| Attendance | **2 full months + current MTD** (~3,000 rows): PRESENT / LATE / ABSENT / HALF_DAY / ON_LEAVE / night-shift cross-midnight / OD field days; 3 regularization corrections (PENDING/APPROVED/REJECTED); 14-day forward Schedules |
| Leave | 4 policies, allocations + ledger transactions, 5 APPROVED + 2 PENDING requests |
| Payroll | **3 months** (~180 payslips): history all-PAID → completed PAID/APPROVED → current DRAFT console run; 3 PayrollBatchRun rows; breakdown JSON; 2 loans (ACTIVE ₹30k @ ₹10k EMI + PENDING ₹60k) with repayments; 3 salary revisions |
| **Statutory Compliance** | Establishment (EPFO `TN/MAS/2512345/000`, ESIC `51000123450000109`), configuration, **6 rate rules**, per-employee monthly **contributions** (PF/EPS/ESI), 6 ECR **returns** (history portal_accepted → uploaded → draft), submissions with ack numbers, **challans** (paid + awaiting), payments, **reconciliation** (MATCHED + PENDING) |
| Recruitment | 2 manpower requisitions with approval trail, **4 jobs**, **15 candidates**, 15 applications across every stage, 3 interview rounds × scorecard criteria, 4 interviews (2 completed with scorecards/evaluations), 2 offers with salary versions, activity trail, 1 **conversion → ZN-025** |
| Appraisal | 3 cycles (2 COMPLETED, 1 ACTIVE), reviews, **48 goals**, 360° feedback, SALARY_REVISION + BONUS outcomes |
| Monthly Performance | Current-month ACTIVE cycle — 6 employees, 12 targets, officer review + accounts approval chain |
| Assets | 4 categories, **18 assets** (14 assigned incl. 1 OVERDUE return), 3 maintenance logs |
| Training | 2 categories, 2 competencies, 2 programs, plan + 2 sessions + 6 enrollments + attendance, 2 assessments, 3 materials, 2 certificates, 1 evaluation, 1 expense, 1 approval |
| Expenses | 5 claims across the whole flow (PENDING → HR_APPROVED → APPROVED → REIMBURSED → REJECTED) |
| Engagement | 6 helpdesk tickets TCK-1001..1006 with threads (visible to SUPPORT_ADMIN), engagement survey PUBLISHED with 25 anonymous responses, 1 DIRECT + 1 GROUP conversation (10 messages), 2 tickers, 6 notifications, 8 audit-log entries |
| India compliance | 11 holidays (2026), TN professional tax slabs, ESI/PF ceilings, 15 tax declarations FY 2026-27 (5 APPROVED / 7 SUBMITTED / 3 DRAFT with proofs) |
| Misc | 3 company policies + personal documents (verified/rejected states), 6 tasks (overdue included), 3 announcements, onboarding template, 3 email templates, insurance (2 schemes, 10 enrollments), 1 resignation UNDER_REVIEW |

## 5. Seeding commands (node/npm — no bun)

```bash
cd hrms-backend
cp .env.example .env            # then edit DATABASE_URL / JWT_SECRET / ENCRYPTION_KEY
npx prisma generate             # deploy.sh does this automatically
npm run seed                    # platform + plans + Globiz Demo Co (quick)
npm run seed:legal              # legal/policy pages
npm run seed:master             # reference data for every real organization
npm run seed:all -- --with-demo # EVERYTHING incl. the ZN Synergies full demo (recommended)
```

`deploy.sh` runs the full chain (without `--with-demo` unless
`DEPLOY_WITH_DEMO=1`). Passwords live in `scripts/seed.js`
(`PLATFORM_SUPER_ADMIN_PASSWORD` env-overridable) and `prisma/master-seed.ts`
(`DEMO_PASSWORD`).
