# GlobizHR v3.9.4 — Corrected Hierarchy + No-Email Staff Logins

Follow-up to v3.9.3: fixes the notification hierarchy order (CEO review) and adds requirement #11 (logins for employees without email). Backend `tsc --noEmit` 0 errors, frontend `tsc --noEmit` 0 errors.

## 1. Late-report hierarchy corrected to the confirmed org order
Was: L1 HR → L2 Branch Head → L3 Management. Now, on every late clock-in:
- **Level 1 · Management** — OWNER / SUPER_ADMIN (Business Admin / Owner)
- **Level 2 · Branch Head** — head of the employee's department branch (MANAGER fallback when no branch/head)
- **Level 3 · Main HR Head** — all HR_HEAD users
- **Level 4 · Dept & Branch-wise HR/Accounts** — head of the employee's department, plus custom roles named "HR" / "ACCOUNTS" (branch-wise HR and accounts staff)
A person in two levels is notified once (highest level wins). Habitual-latecomer alerts now go to the **Main HR Head** (fallback: Management). The expense approval chain is intentionally unchanged (it follows the CEO's point-8 order: HR → Accounts → Branch Manager → Management).

## 2. #11 — Admin-issued logins for staff without an email
Guards, field workers and other staff without email can now be onboarded and can log in, mark attendance and check their status:
- **Direct employee creation without email** — Add Employee → "Employee has no email (issue login credentials instead)": creates the employee ACTIVE with no invite email; employee ID auto-generated from Company Settings when left blank; login username defaults to the Employee ID; password typed or auto-generated (shown once with copy buttons).
- **Login Access card** — Employee detail page → "Login Access": shows email/Employee ID, lets admins change the login username and set/reset the password anytime (also clears a pending invite and activates the account). Employees log in with their username **or** their Employee ID.
- **Login page** — identifier field is now "Email or Employee ID"; backend /auth/login resolves email OR loginUsername OR employeeCode (case-insensitive).
- **Schema** — Employee.email is now optional (`String? @unique`), new `Employee.loginUsername` (`String? @unique`).
- **No-email safety across the app** — all email sends skip no-email staff gracefully: leave approvals (in-app notifications still go out), appraisal reviewer mails, asset mails; payslip email shows a clear "no email on file — download and share directly" error; resend-invite is blocked for no-email staff with a pointer to Login Access.

## New backend endpoints
- POST /employees/direct — create employee without email (ACTIVE, no invite, seat billing enforced)
- GET /employees/:id/login-access — login snapshot (username, code, email, invite status)
- PUT /employees/:id/login-access — set/reset username + password (auto-generate option; clears pending invite)

## Deploy notes
- `bash start.sh` (db push makes email nullable and adds loginUsername; existing data unaffected)
- No-email employees see "No email" hints in the directory, profile and org chart; in-app notifications and self-service remain fully available.
