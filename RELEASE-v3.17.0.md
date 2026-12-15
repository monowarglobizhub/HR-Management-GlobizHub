# GlobizHR v3.17.0 — Release Notes

Designation-wise access editor (sidebar, widgets, permissions — AI & OCR
included) with plan-gated assignment and upgrade details.
Backend `nest build` exit 0 · frontend `next build` exit 0 · tsc zero
errors · organization/tenant-billing suites 40/40.

## Designations page — complete access editor, designation-wise

The Designations settings page is now a full per-designation access
editor (kept: list with color/baseRole/employee counts, live sidebar
preview, create seeded from role defaults, delete with confirm, plus a
new Edit Details dialog):

- **Sidebar Access** — all 38 modules from the canonical registry grouped
  by section (Core HR, Attendance & Leave, Payroll, Performance,
  Operations, System — **AI Studio and OCR Assistant included**), with
  per-group All/None, search, descriptions per module, and locked
  "Always on" chips for dashboard / my profile / settings / billing.
  Subtitle explains: "Controls which menu items employees with this
  designation see."
- **Dashboard Widgets** — every dashboard widget (Welcome Banner,
  Clock In/Out, Attendance/Employee Stats, Leave Balance, Live Activity,
  Announcements, Quick Actions, Team Overview, Quick Reports, Payroll
  Summary…) with All/None; widget↔module plan mapping applied; the
  clock-in widget is locked "Always on" to match its runtime
  auto-enable.
- **Permission Details** — the raw permissions JSON is replaced by a
  readable editor: modules with the guard's action vocabulary get
  View/Create/Edit/Delete checkboxes; modules without one (AI Studio,
  OCR, Surveys…) get a full-module toggle (`["manage"]`); legacy keys
  (e.g. `shifts`) remain editable under "Other Configured Permission
  Keys"; custom "module → action" rows can be added for future keys.
- Refined texts throughout: page description, section subtitles, empty
  states, save toasts ("Sidebar access saved for {designation}") — no
  raw JSON anywhere.

## Plan-gated assignment with upgrade details

- Every module/widget row first checks the org's **current plan**: only
  plan-enabled modules can be assigned. Plan-disabled rows show an amber
  "Not in plan" chip and an inline **upgrade card**:
  "Upgrade to {next plan} — ₹{price}/month" listing exactly which modules
  the next tier unlocks (e.g. Starter → Professional unlocks AI Studio +
  OCR Assistant), with a link to Subscription & Billing. At the top tier
  the card reads "Not included in your current plan — contact support."
- Backend additions (all additive) to `GET /organization/subscription/modules`:
  `nextPlan` { code, name, monthlyPrice, unlocks[] } computed
  deterministically from the tier ladder (Freemium → Pay As You Grow →
  Professional → Enterprise) and `planTiers` (the full priced ladder).
- An editor plan banner shows "Current plan: X · n of 38 modules
  included · N need an upgrade".

## Correctness fixes along the way

- **Empty-array trap**: a designation saved with empty sidebar/widget
  lists used to blank the whole sidebar for its holders (`??` only
  falls back on null) — empty lists now mean "role defaults", and the
  editor pre-seeds from role defaults so saves heal the data.
- **Key validation** on designation saves: `sidebarModules` and
  `modulePermissions` keys are validated against the module registry
  (legacy aliases messaging/shift-swaps/analytics auto-normalized;
  legacy permission key `shifts` accepted verbatim), and
  `dashboardWidgets` is validated against the widget namespace
  (welcome_banner, clock_in_widget, attendance_stats, employee_stats,
  leave_balance, leave_balances_table, team_activity, announcements,
  quick_actions, team_overview, quick_reports, payroll_summary) —
  clear 400 errors name every offending key. This also caught and fixed
  a regression where saving widgets after v3.17 backend validation would
  have been rejected.

## Deploy

Both packages bumped to `3.17.0`. Run `start.sh` as usual (no new
dependencies, no schema changes in this release).
