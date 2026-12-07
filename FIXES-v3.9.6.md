# v3.9.6 — Website rework, module naming, Peer Chat, entitlements & employee logins

Second half of the v3.9.6 release (see `INTELLIGENCE-SUITE.md` for the AI/OCR/Surveys
engines). Everything below is implemented and verified (frontend `next build` exit 0,
backend `tsc --noEmit` clean).

## 1. Landing page — all modules in one place

New `src/components/landing-v1/LandingModules.tsx`, rendered unconditionally on `/`
right after the hero (works on every instance regardless of CMS state):

- **12-module grid** (vertical → 2-col → 4-col) with amber icon tiles, matching the
  FlexiEle-style naming the screenshots asked for: Recruitment Management, Employee
  Onboarding, Core HR, Payroll Management, Leave & Attendance, Performance Management,
  Learning Management, Expense Management, Asset Management, Peer Chat, Exit
  Management, Employee Helpdesk — each with a real capability description.
- **Intelligence Suite banner** (dark band): AI Studio · OCR Assistant · Employee Survey
  with "New · Live" badges, so the AI/OCR/Survey work is mentioned on the website.
- CMS-safe: accepts optional `data` overrides but ships with built-in content; not
  dependent on the DB section list (the CMS deep-merge never inserts new sections into
  existing stored configs, so a CMS-registered section would have been invisible).

## 2. Internal module names aligned with the screenshots

Sidebar (`Sidebar.tsx`) and in-page H1s now use full module names:

| Old | New (sidebar + page title) |
|---|---|
| Employees | Core HR |
| Onboarding | Employee Onboarding |
| Recruitment | Recruitment Management |
| Training & Development | Learning Management |
| Resignations | Exit Management |
| Clock ins/outs | Attendance |
| Performance | Performance Management |
| Assets | Asset Management |
| Expenses | Expense Management |
| Payroll Processing | Payroll Management |
| Messages | **Peer Talk** |
| Surveys & Pulse | Employee Survey |
| Help & Support (footer) | Employee Helpdesk |

## 3. Peer Talk rename

- Sidebar entry and `/workspace/messages` H1 + subtitle → "Peer Talk".
- Backend entitlements catalog (`ALL_HRMS_MODULES.messaging`) renamed
  "Staff Messaging & File Sharing" → **"Peer Talk"**.
- Functional keys unchanged (`messaging` module key, API routes, plan gating).
- (Initially shipped as "Peer Chat", renamed to "Peer Talk" per client decision.)

## 3b. Trademark notice on the logo

Superscript ™ added to every GlobizHR wordmark lockup: the shared
`components/brand/Logo.tsx` text-lockup (workspace sidebar + landing navbar),
the landing footer wordmark and the "Sign in to GlobizHr™" heading on the
login page. Custom uploaded logos (super-admin branding) are images and are
left untouched.

## 4. Entitlements fixed (Platform Admin → Plans → Manage Entitlements)

Root cause of "no Peer Talk / no Performance Management option": the catalog that feeds
the entitlements matrix (`ALL_HRMS_MODULES`) was a 14-key subset and had drifted from
`module-registry.ALL_MODULE_KEYS` (25 keys). Consequences fixed here:

- `messaging`/`appraisal` were present but under unrecognisable names — now "Peer Talk"
  and "Performance Management".
- **Key mismatch bug:** catalog had `analytics` while the sidebar gates on `reports` —
  renamed to `reports` (old `analytics` rows become harmless orphans; backfill adds
  `reports` rows on next backend boot).
- **Hidden-modules bug:** keys with no entitlement row default to DISABLED when a plan
  has a matrix, so schedules, shift-swaps, loans, onboarding, resignation, support,
  organization, settings, audit, outsource were silently OFF on every plan. All 22
  plan-gated keys are now in the catalog; `backfillPlanEntitlements()` (runs on boot)
  creates the missing rows enabled=true for existing plans automatically.
- New-plan seeding unchanged (tiers enable the full list).

## 5. Employee logins — where admins issue username/password

Already-existing backend (unchanged): `POST /employees/direct` (no-email staff, returns
`generatedPassword` once), `GET/PUT /employees/:id/login-access` (set/reset username +
password, clears pending invites, audit-logged).

New UI in **User Access** (`/workspace/settings/user-access`):

- "Employee logins (username & password)" card: every employee with email, invite
  status (Invite pending / Active) and a **Set login** action.
- Issue dialog: editable username (suggested from employee code/name), auto-generate a
  strong password or set one manually, generated password shown **once** with a copy
  button.
- Creating employees with credentials at hire time remains in Add Employee →
  "Direct create (no email)" flow, and per-employee reset on the employee detail page.
