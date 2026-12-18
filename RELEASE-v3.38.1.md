# GlobizHR v3.38.1 — Clock-out geofence (branch-wise) + early-leave detection

## 1. Clock-out is now geofence-aware (branch-wise policy)

Clock-in has always verified the branch/company geofence; clock-out only
stored coordinates — anyone could clock out from anywhere. Companies can now
choose, per branch, whether clock-out must stay inside the geofence radius:

- `Branch.clockOutRadiusEnforced` (Boolean, default **true**) — strict mode:
  clock-out is rejected outside the branch radius with a precise error
  (distance + allowed radius). Coordinates-missing clock-outs are also
  rejected in strict mode (location is mandatory).
- `CompanySettings.clockOutRadiusEnforced` (Boolean, default **true**) —
  fallback for attendance rows without a branch (single-office tenants).
- Branch geofence (lat/lng/radius) wins over company-wide office coordinates —
  same precedence as clock-in.
- Field-staff exemption (`fieldStaffUnrestricted` + `isFieldStaff`) is honored
  on clock-out exactly like clock-in.
- `Attendance.checkOutDistanceMeters` stores the measured distance for audit
  even when enforcement is off.
- Deputation / field-approval flows are untouched — clock-out still closes
  sessions and accumulates hours; approvals recompute the final status.

**Keep the old behavior after deploy:** set the company-wide
`clockOutRadiusEnforced = false` (and/or per branch) in settings.

## 2. Early-leave detection on clock-out

Clocking out before the assigned shift end is now flagged:

- `Attendance.isEarlyLeave` + `Attendance.earlyLeaveMinutes` are computed
  against the shift end rebuilt on the clock-in's tenant-local calendar day
  (night shifts end the next day). The late-marking grace period
  (`gracePeriodMinutes`, default 15) is reused symmetrically.
- The hours-based HALF_DAY rule still decides the final status — early leave
  is the visible REASON a short day happened.
- Clock-out response message appends e.g. `Early leave: 47 min before shift end.`
- Attendance admin table shows `(-47m early)` next to the punch-out time;
  the live board appends `· early leave` to the status pill.

## 3. Branch settings UI

Settings → Branches: every branch card shows a clickable policy chip —
**Clock-out: within radius** / **Clock-out: any location** — toggling calls
`updateBranch` and refreshes the list.

## Deploy

`deploy.sh` runs `prisma db push`, which converges the three new columns
(no migration file needed). Rebuild backend + frontend.
