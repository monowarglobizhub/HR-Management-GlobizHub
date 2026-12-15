# GlobizHR v3.13.0 — Release Notes

Unified UI/UX release implementing the CEO's 08/12/26 design directive.
Backend `nest build` exit 0 · frontend `next build` exit 0 · `tsc` zero
errors app-wide · attendance/schedule specs 17/17 pass.

## Unified design system (no more hand-rolled UI)

- **New kit** (`src/components/ui/kit.tsx`): `PageHeader` (icon-tile title
  rows), `StatCard` KPI tiles, `StatusChip` status pills (6 tones),
  `SectionCard`, `DataTableShell` + `th`/`td`/`num` (one table look
  everywhere), `btn.{primary,outline,danger,success,ghost}` (one button
  language), grid helpers.
- **Zero-dependency charts** (`src/components/ui/charts.tsx`): `BarChart`,
  `HBars`, `DonutChart`, `AreaTrend`, `ProgressBar`, ₹ Indian number
  formatting and L/Cr compacting — no new npm packages needed.
- **One font**: Poppins via next/font is the single family app-wide;
  tabular-nums on all numeric columns.

## Pages unified & made graphical (kit + charts applied)

- **Employees** — PageHeader, 5 click-to-filter StatCards, StatusChip
  statuses, unified table; bulk actions intact.
- **Leave (admin + self)** — pending/approved StatCards, leave-type and
  monthly-request charts, unified table and approve/reject buttons.
- **Expenses** — spend StatCards, category HBars + status donut, unified
  tables and approval buttons.
- **Dashboard (admin)** — kit header + StatCards, "Attendance Mix Today"
  donut and "Leave Balance Leaders" bars.
- **Payroll Console** — new **Payroll Insights** panel
  (`GET /payroll/insights`): 12-month net-payout AreaTrend, department-wise
  YTD cost DonutChart, YTD/average/peak-month totals, plus the v3.12.0
  Gratuity card beneath.
- Light-touch header unification across support, shifts, tasks, documents,
  loans, assets, AI and OCR pages.

## Fixed: "every page should work"

- App-wide icon-import audit: `tsc` now reports **zero** errors — the two
  long-standing legacy errors are fixed (settings branches wifiSsids typing,
  user-access `err` shadowing), plus every missing icon/name class resolved.
- Full `next build` compiles all 94 pages cleanly.

## Sidebar order (per requirement)

- **Dashboard is now the first item**; the Peer Talk ("Communicate") block
  follows immediately after it. Payroll (India), Attendance & Leave and all
  other groups unchanged.

## Shift management ↔ attendance are now correlated

- Attendance register rows show the **assigned shift** (name + time window,
  night-shift chip) resolved from schedule roster → active swap overrides →
  punch shift.
- **Late minutes are computed against the employee's own shift start**
  ("+23m vs shift" with tooltip), not a blanket office start time.
- New `GET /schedules/attendance-summary?date=` — per-shift Present / Late /
  Absent / On-leave / Half-day / field-approval counts + attendance-rate
  bars on the schedules page under "On Shift Now".
- Cross-links both ways: shift cards → `/workspace/attendance?date=…&shift=…`
  (auto-filtered, highlighted, clearable banner), attendance rows ↔ shift
  context. Insight strip: Present / Absent / Late / On-duty-now StatCards +
  14-day attendance-% BarChart.

## Training & skill development — optimised

- Overview-first layout: 6 StatCards (active programs, upcoming sessions,
  enrollment rate, completion rate, avg assessment score, spend YTD).
- Graphs: enrollment by program, category donut, 12-month session trend,
  department participation, completion progress bars, skill-gap summary.
- New `GET /training/analytics` aggregation endpoint.
- **Skill matrix**: employees × competencies proficiency grid with
  Beginner→Expert chips and "needs training" flags.
- Upcoming-sessions timeline with seats-filled progress and one-click
  Enroll / Record Attendance / Mark Complete (new QuickEnrollModal).
- All 4 training modals unified to kit styling.

## Deploy

Both packages bumped to `3.13.0`. No schema changes, no new dependencies —
run `start.sh` as usual.
