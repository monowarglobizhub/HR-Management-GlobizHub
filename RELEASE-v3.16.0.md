# GlobizHR v3.16.0 — Release Notes

Employee Survey module (full), Marquee ticker system, profile photo fix,
role-visibility corrections, attendance clock times everywhere, statutory
guide accordion, settings UI refresh, auto-enabled clock widget.
Backend `nest build` exit 0 · frontend `next build` exit 0 · tsc zero
errors · 29 new survey/marquee tests pass.
**Deploy note:** 5 new tables ship in this release — `start.sh` already
runs `prisma db push` on boot, which creates them.

## Employee Survey — fully functional (replaces demo data)
- New backend module (`Survey`, `SurveyQuestion`, `SurveyResponse`,
  `SurveyAnswer`): admin CRUD with **audience targeting** (branches /
  departments / roles, empty = everyone), anonymous mode, due dates,
  DRAFT → PUBLISHED → CLOSED lifecycle; question types SINGLE, MULTI,
  RATING (1–5), YESNO, TEXT. One submission per employee (resubmission
  replaces answers), required-question validation.
- Employee view: "My Surveys" with due chips and a clean fill dialog
  per question type, thank-you/locked state after submitting.
- Admin view: management table with response progress, question builder,
  Publish/Close/Delete, and a **Results** dialog — response rate, option
  counts as bars, rating averages + distribution, text answers
  (anonymized when the survey is anonymous — names are never exposed).

## Marquee ticker — org, branch, role & department targeting
- New backend module with `GET /marquee` resolving active items for the
  current user (platform-wide + org rows matched on branch/department/
  role), and admin CRUD (`marquee.manage`) with per-row **on/off switch**
  and optional start/end windows.
- Scrolling ticker bar above every workspace page: tone-coloured items,
  click-through links, pause on hover, per-session dismiss, renders
  nothing when empty or unavailable.
- Admin manages their org's ticker in **Settings → Ticker**: create with
  custom text/link/window and audience (all, specific branches, roles,
  departments) — so an admin can switch it off for their org or target
  specific branches only.
- Superadmin can run an **organisation-wide** marquee from
  Platform Admin → Marquee Ticker (runs for ALL orgs).

## Profile photo upload — fixed
- Root cause: uploads went to S3 in mock mode, storing fake URLs that
  broke the avatar (`BACKEND_URL` + full URL). Now photos store locally
  under `uploads/profile-photos` (served at `/uploads/...`), the endpoint
  is `POST /employees/me/photo`, and `/auth/me` returns a correct URL.
  Both profile pages upload properly, show progress/errors, and refresh
  the navbar avatar immediately.

## Role visibility — practical fixes
- **AI Studio** is admin/HR only: hidden from the employee sidebar and
  the page itself shows Access Restricted for employees.
- **Surveys**: employees land on "My Surveys" only — admin tooling is
  unreachable for them.
- **Performance**: non-console users get a clean "My Performance" view —
  their own self / manager / final ratings and peer feedback, with a
  clear empty state when no appraisal record exists in the cycle.

## Attendance — clock times everywhere
- Approvals page now shows **Clock In (requested) / Clock Out
  (requested)** in h:mm AM/PM plus the recorded punch when available;
  schedules roster rows gained clock-out chips; register and personal
  views keep their existing Clock In/Out columns.

## Statutory guide — collapsed, click to expand
- The Guided Setup card is now an accordion: 5 collapsed rows (title +
  Open button), clicking a row extends it to read the instructions, one
  open at a time with a smooth transition; first step auto-opens on a
  fresh org, progress "(n/5)" retained.

## Settings nav & clock widget
- Settings navigation is now a uniform tile grid (icon tiles, one-line
  descriptions, active highlight, responsive 1→2→3 columns).
- The clock-in widget is **auto-enabled for every employee role** (the
  permission default now covers all roles and ignores opt-in gating),
  with a ticking clock and today's punch state; admins see it on the
  admin dashboard too.

## Deploy
Both packages bumped to `3.16.0`. Run `start.sh` as usual — it performs
`prisma db push` for the new tables. No new dependencies.
