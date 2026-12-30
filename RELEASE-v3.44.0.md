# GlobizHR v3.44.0 — Break Movement Geofence, Sound Notifications & Face ID Attendance

This release turns the tea/lunch break system into a **movement-control
feature**, makes notifications **audible**, and adds **biometric (Face ID)
attendance** so every employee — including staff who cannot read, type or
remember credentials — can mark their own attendance.

---

## 1. Break / movement optimization (the 50-meter rule)

Like a biometric device at the gate, the app now watches WHERE the employee
is while clocked in, and every break is recorded OUT and IN with GPS.

### How it works
- While an employee is **clocked in**, the clock widget checks the device GPS
  against the **work reference point** (clock-in branch, else company office)
  once a minute.
- **Within the movement radius (default 50 m)** — a green "inside the work
  area" chip shows the live distance.
- **Beyond the radius** — a loud amber prompt asks the employee to mark a
  break: *"You have moved away from your work location — mark a break?"*
  - **Mark Tea/Lunch/Personal break (out)** → the break starts with the GPS
    position and the distance recorded.
  - **I'm at my post — remind me in 10 min** → snoozes the prompt.
- While **on break**, when the employee walks back inside the radius the app
  prompts *"Welcome back — end break?"* → records the break IN with the
  return distance. Work time resumes only after the break IN.
- Break minutes still count against the daily/weekly/monthly allowance and
  are deducted from worked hours exactly as before.

### Management report (Reports → Break & Movement)
- **Per-employee summary**: breaks count, total break time, longest break,
  **out-of-area breaks** and out-of-area time per head.
- **Per-break detail**: date, type (Tea/Lunch/Personal), break OUT time,
  break IN time, minutes, GPS distance at start ("Out dist.") and end
  ("Back dist."), and an **Out-of-area** flag.
- **CSV/Excel** download carries every column; **PDF** export included.
- Company settings (Settings → Attendance): enable/disable the geofence and
  change the radius (default 50 m).

### Data model
- `AttendanceBreak` gained `breakType` (TEA/LUNCH/PERSONAL/OTHER),
  `startLatitude/Longitude/DistanceMeters`, `endLatitude/Longitude/
  DistanceMeters` and `outsideGeofence`.
- `CompanySettings` gained `breakMovementEnabled` +
  `breakMovementRadiusMeters` (default 50).
- Migration: `20261230150000_v3_44_0_face_id_break_movement` (boot `db push`
  applies it automatically).

---

## 2. Notification sound + after-hours clock-out notifications

### Sound ("Notifications received are not noticed due to this")
- Every **NEW** in-app notification now plays a chime (WebAudio, no asset
  files): a soft two-note tone for regular notifications and a **louder
  rising three-note tone** for urgent ones — `[URGENT]` broadcasts and
  `[After-hours]` clock-outs.
- The notification dropdown has a **Sound on / Muted** toggle (persisted per
  browser, default ON) so Dept Heads can silence it in meetings.

### Log-out notifications (previously not implemented)
- **Every clock-out** now alerts the management hierarchy — the employee's
  explicit **reporting managers**, Management (Owner/Super Admin),
  **Branch Head**, **HR Head**, **Dept Head** and branch-wise HR/Accounts —
  with name, code, punch time (tenant timezone), worked HH:MM and break
  minutes.
- **After working hours**: when the punch lands beyond shift end + grace
  period, the alert is escalated with the **`[After-hours]`** marker and
  says exactly how many minutes after shift end the employee clocked out —
  those play the louder alert tone for the Dept Head.
- **Auto clock-out** (forgotten session closed by the system) now also
  notifies the managers, not only the employee.

---

## 3. Face ID attendance (biometric clock for everyone)

A shared **Face ID Kiosk** at `/workspace/attendance/face` (tablet at the
gate / factory floor) where any employee marks attendance by FACE:

- **One big button — CLOCK IN / OUT.** The camera detects the face, the
  server matches it against enrolled employees and clocks the matched
  person in or out. The result card shows **name + IN/OUT + time + match
  %** in large text for 4 seconds, then auto-resets for the next person.
- Built for **illiterate users**: nothing to type, nothing to remember.
- **Enrollment**: "My Face ID" card captures 3 samples from the camera;
  HR/management can **enroll for any employee** right at the kiosk (with a
  searchable employee picker) and see the enrollment roster.
- **Server-side matching** on euclidean distance of 128-d face descriptors —
  photos are never stored, only math vectors. Threshold configurable in
  Settings → Attendance (default 0.55, lower = stricter).
- **All geofence / Wi-Fi rules still apply** — Face ID replaces the "who",
  never the "where". Punches are stamped `verificationMethod = FACE_ID`
  with the match confidence for audit.
- **Graceful degradation**: the face runtime + tiny models (~2 MB) load from
  CDN at runtime (nothing heavy in the app bundle); offline the kiosk shows
  a friendly message and the normal clock buttons keep working.
- Company-level toggle: Settings → Attendance → "Face ID attendance".

---

## Files changed (high level)

### Backend
- `prisma/schema.prisma` — AttendanceBreak movement fields, FaceEnrollment
  model, CompanySettings face/movement settings, Attendance.faceMatchConfidence
- `prisma/migrations/20261230150000_v3_44_0_face_id_break_movement/migration.sql`
- `src/attendance/attendance.service.ts` — break GPS recording, movement
  verdict, clock-out + after-hours manager notifications (manual and auto),
  `getBreakReport` / `exportBreakReportCsv`, my-stats `breakMovement` block
- `src/attendance/face-attendance.service.ts` — NEW: enroll / status /
  remove / roster / face-clock (match + auto in-or-out)
- `src/attendance/attendance.controller.ts` — `break-start`/`break-end` GPS,
  `GET breaks/report(+csv)`, `face/enroll`, `face/status`, `face/enroll`
  (DELETE), `face/enrollments`, `face/clock`
- `src/attendance/dto/clock-in.dto.ts` — StartBreakDto/EndBreakDto coords,
  FaceClockDto, FaceEnrollDto
- `src/settings/…` — Face ID + movement settings pass-through (DTO + service)

### Frontend
- `src/lib/sound.ts` — NEW: WebAudio chimes + persisted mute toggle
- `src/lib/faceSdk.ts` — NEW: CDN face-api runtime loader + descriptor capture
- `src/components/Header.tsx` — chime on new notifications + Sound on/Muted
- `src/components/dashboard/AttendanceWidget.tsx` — 60-second movement
  watcher, live distance chip, out-of-area prompt, back-to-work prompt,
  GPS + break-type on break start/end
- `src/app/(dashboard)/workspace/attendance/face/page.tsx` — NEW: kiosk +
  enrollment + HR roster
- `src/app/(dashboard)/workspace/reports/page.tsx` — Break & Movement dataset
  (summary chips, per-employee table, per-break table, CSV/PDF export)
- `src/app/(dashboard)/workspace/settings/page.tsx` — movement + Face ID
  settings
- `src/lib/api/attendance.ts`, `src/lib/api/settings.ts` — API contracts

## Deploy
`./deploy.sh` (or boot the backend): `prisma db push` applies the new
columns/table automatically; both `npm run build` pass.
