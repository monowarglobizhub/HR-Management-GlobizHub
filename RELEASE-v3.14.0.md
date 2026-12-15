# GlobizHR v3.14.0 — Release Notes

Per-plan module matrix (Super Admin) + platform-wide graphical views.
Backend `nest build` exit 0 · frontend `next build` exit 0 (100 routes) ·
`tsc` zero errors · subscriptions guard tests 14/14 pass.

## Every page is now plan-selectable (Super Admin)

- **Canonical module registry** (`module-registry.ts`): all 38 workspace
  modules with name, one-line description and group; `dashboard`,
  `my_profile`, `settings`, `billing` are marked Always-on and can never be
  restricted.
- **New `GET /platform/subscriptions/modules/registry`** — the Super Admin
  UI fetches the registry live (local typed fallback if unreachable).
- **`GET /organization/subscription/modules`** now returns the effective
  matrix for **every** registry key (plus legacy keys), so the sidebar,
  route guard and pages can never show an unresolvable module. Backward
  compatible — existing `modules: {key, enabled}[]` shape preserved.
- **Storage without schema changes**: per-plan selection keeps using the
  existing `PlanEntitlement` rows; new keys resolve through
  **tier defaults** (PLAN_FREE gets workspace + core HR + attendance/leave
  basics; PLAN_STARTER everything except AI Studio/OCR; PLAN_PRO /
  PLAN_ENTERPRISE everything) and legacy rows/aliases keep working.
- **Why some pages "worked in free but not enterprise"**: module keys were
  inconsistent (`messaging` vs `messages`, `shift-swaps` vs `shift_swaps`)
  and 24 modules had no key at all — both fixed: every sidebar item and
  every route rule now carries its canonical key, and `PUT
  /platform/plans/:id/entitlements` validates keys and rejects unknown
  ones with a clear error.

## Super Admin matrix UI (clear + detailed)

- `platform-admin/subscriptions/plans` now has a **plan × module matrix**:
  one row per module (group badge, name, key, one-line description), one
  column per plan with accessible toggle switches, optimistic coalesced
  saves, per-column "All / None" buttons and `x/N` counts, Always-on rows
  shown as a locked chip, search + group filters, per-plan StatCards, and
  "Edit Modules" on each plan card scrolls to its column. All existing
  plan/price/tenant management kept.

## Enforcement everywhere

- `@RequirePlanModule` added to 22 controllers (training suite, expenses,
  loans, assets, tasks, documents, outsource, onboarding, resignation,
  appraisal, performance) on top of the global path-derived guard.
- Frontend: **23 route-segment gates** + 6 in-page gates via `ModuleGate`
  (upgrade prompt instead of dead 403), and `RouteGuard` rules now carry
  canonical keys — direct URL access to a non-entitled module shows the
  upgrade screen.

## Graphical views applied everywhere else

Kit + SVG charts added to **12 more pages**, all computed from data the
pages already fetch (no new endpoints): appraisal (rating distribution,
status mix), reports (late-minutes, leave-by-type, expense category/status
bars), onboarding (pipeline by stage, dossier completion mix), recruitment
(stage funnel, applications per job), tasks (status donut, overdue KPIs),
resignation (exit pipeline, exits by department), loans (loan book by
status, principal by type), assets (status donut, category bars),
outsource (placements by client, status mix), documents admin (category
bars, verification mix) + employee documents (StatCards), my-payslips
(net take-home trend, latest composition). Surveys/messages skipped
(chat UI / demo data — no aggregate fit).

## Deploy

Both packages bumped to `3.14.0`. No schema changes, no new dependencies —
run `start.sh` as usual.
