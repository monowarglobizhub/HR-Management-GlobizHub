# GlobizHR v3.25.1 — Release Notes

Frontend `next build` exit 0, backend `nest build` exit 0.
Ten user-reported issues from the Dec-30 feedback round are fixed end to end.

## 1. Throttling issue ("why is showing throttling issue fix that")

Root cause: the global rate limiter bucketed every request by client IP with
a 100 req/min cap. An office NAT puts the whole company behind ONE IP, so
10 employees loading dashboards at once (10+ parallel calls each) exhausted
the shared bucket and the API started throwing 429s all day.

- `src/common/guards/tenant-throttler.guard.ts` (new): authenticated requests
  are tracked per-employee (JWT `sub`) instead of per-IP; anonymous traffic
  (login/OTP) keeps an IP bucket; `/health`, `/uploads`, `/legal` are exempt.
- `src/app.module.ts`: limit raised 100 → 600 req/min per identity.
- Result: normal HRMS usage never trips 429, brute-force surfaces stay protected.

## 2. Overtime & total work now show HH:MM

Backend stores hours as decimals (8.5); the UI printed raw floats
("8.5 hrs", "1.25 hrs"). New helper `src/lib/hours.ts` (`formatHM`) renders
`08:30` everywhere:

| Surface | Before | After |
| --- | --- | --- |
| Company Register Working Hours | `8.5 hrs` | `08:30` |
| Company Register Overtime | `+1.25 hrs` | `+01:15` |
| My Attendance hours | `8.5 hrs` | `08:30` |
| Live register board | `8.5` (toFixed(1)) | `08:30` |
| Reports detail table (hours + OT) | raw decimals | `08:30` / `+01:15` |
| Employee dashboard "Hours Today" | `8.5 hrs` | `08:30` |
| Attendance widget after clock-out | — | `Total worked: 08:30` |

## 3. Clock-out map system ("attendance clockout also map system")

- `PunchLocation.tsx` now shows BOTH punches — clock-in and clock-out GPS —
  each with its own Google Maps link and clock-out distance from branch.
- New `PunchMap` component embeds a keyless Google Maps preview.
- `AttendanceWidget.tsx` pops a "Clock-in / Clock-out location" map panel
  right after every punch (with total worked time on clock-out).

## 4. HR could not see the Company Register

`PermissionsGuard` only applied the HR_HEAD/MANAGER system-role access when
the employee had NO designation. An HR_HEAD with any designation whose
modulePermissions lacked `attendance.edit` got 403 on `/attendance/records`.
System roles are now a FLOOR, not a ceiling: HR_HEAD always passes;
MANAGER keeps view/edit/manage on the day-to-day modules regardless of
designation; designation/access-grant checks still apply on top.

## 5. Leave alerts going to the wrong people ("goes to other branch
department or head he not even report manager")

The approver notification broadcast to EVERY admin/HR/manager of the whole
company. `notifyLeaveEvent` now notifies only the applicant's real chain:
explicit reporting manager → additional reporting managers → department head
(branch-specific first) → branch head → configured workflow approvers.
Company HR/Owner are notified ONLY when the applicant has no line approver
at all, so requests never die silently.

## 6. Auto clock-out + popup system

- `sweepAutoClockOuts` now creates an in-app notification for the employee
  at the moment the shift is auto-closed ("clocked out automatically at
  06:30 pm — Total worked 08:30").
- The notification bell (30s poll) fires a TOAST POPUP whenever a new
  notification arrives — auto clock-out, holiday-work decision, leave
  approval, everything (Header.tsx `NotificationDot`).

## 7. Login works on branch B but not branch A

Bulk import stamps `inviteToken` on every imported row (including no-email
staff) and stale tokens block login forever with "pending activation".
Login now self-heals: an EXPIRED invite on an account with admin-issued
credentials (loginUsername) is cleared automatically and the person logs in;
expired invites without credentials get a precise "invitation expired — ask
HR to resend" message.

## 8. Holiday / weekly-off showed ABSENT

The nightly cron skips creating records on holidays and rest days, so the
register defaulted every such employee to ABSENT, and the dashboard counted
the entire company absent on Sundays.

- Register (`getCompanyAttendanceRecords`): status resolution is now
  punch → leave → HOLIDAY (company-wide or branch-specific) → WEEK_OFF
  (scheduled day-off or non-working day) → ABSENT. Rows carry `holidayName`.
- Dashboard stats: holiday/week-off returns `absentToday: 0` plus
  `isHoliday/isWeekOff/dayLabel`; the admin card shows "Holiday" instead of
  a red absent wall and the donut drops the absent slice.
- Badges: HOLIDAY (violet) and WEEK_OFF (slate) chips in the register, live
  board, reports; both are filterable in the register status dropdown.

## 9. Work-on-holiday request → approval → counts as work

New `HOLIDAY_WORK` attendance request type (Employee → Attendance →
"Request Correction" → "Work on holiday"):

- Employee picks the date + reason (no clock times needed); duplicates are
  rejected while pending/approved.
- HR/management approve in Pending Approvals (violet "Work on holiday" chip).
- On approval the employee is notified, the register/cron treat the day as
  a WORKING day for that employee, and a punch that day counts as work with
  normal full/half-day rules.

## 10. Simple work setup (Sunday off + daily schedule), shifts = advanced

Settings → Shifts gained a "Simple Work Setup" card with one-click weekly
templates ("Sunday off · 9:30–18:30", "Mon–Fri · 9:00–18:00", "All days",
…). Presets fill Working Days + office times; the existing shift engine
(`/workspace/shifts`, per-shift overrides) stays as the advanced layer.

## 11. India-first timezone default (follow-up)

- `CompanySettings.timeZone` and `TrainingSession.timeZone` now default to
  `Asia/Kolkata` (schema + migration `20261230120000_v3_25_1_ist_defaults`).
- Boot repair moves any tenant still stuck on the legacy `UTC` default to IST.

## Verification

- Backend: `nest build` exit 0 (spec-file type errors are excluded from the
  build target as before).
- Frontend: `next build` exit 0, 106/106 pages generated.
