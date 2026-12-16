# GlobizHR — RELEASE v3.34.0 (2026-12-16)

## Platform Setup Guide + console search bar (the "new setup guide" feature)

**Problem:** the super-admin console had no search bar and no in-app guide, so
searches like "new setup guide" returned nothing in production.

**What shipped:**

- **Search bar in the platform header** (`PlatformHeader`) — desktop input +
  mobile search row. Matches a curated index of every platform page, the
  setup-guide topics (partial-token scoring, so "new setup guide" works), and
  **live organization lookup** via `GET /platform/organizations?search=` with a
  250 ms debounce. Keyboard: Esc closes; outside click closes.
- **Platform Setup Guide modal** (`components/platform/PlatformSetupGuide.tsx`) —
  a 10-step SaaS-launch walkthrough: welcome/roles → commercial defaults →
  plans → entitlement matrix → feature flags → coupons → onboarding →
  billing ops → legal pages → day-2 ops. Each step has deep-link CTAs,
  progress checkmarks persisted in localStorage, prev/next navigation.
- **Three entry points:** header "Setup Guide" button, header search-bar hits,
  and the `?openGuide=1[&topic=<id>]` deep link (works from any
  `/platform-admin/*` page — `PlatformGuideHost` is mounted in the layout).
- **Dashboard banner** "New here? Run the Platform Setup Guide".
- Content lives in `src/lib/platform-search.ts` (also the search index).

## Plan entitlements — stale-403 bugfix (backend)

**Problem (reproduced):** toggling a module off in the plan × module matrix
blocked the tenant immediately (403 `MODULE_NOT_INCLUDED`), but toggling it
back on did **not** restore access — the tenant stayed locked until the
guard's 15-second cache expired. With back-to-back edits the matrix looked
"stuck".

**Root cause:** `ModuleEntitlementGuard` is instantiated twice — once as the
global `APP_GUARD` (`useClass` in `app.module.ts`) and once via DI into
`PlatformSubscriptionService`. The per-instance cache meant
`updateEntitlements()` → `moduleGuard.invalidate()` cleared the DI copy while
the **gating** copy (APP_GUARD) kept serving the stale decision.

**Fix:** the cache is now a single `static` Map shared by every instance
(`guards/module-entitlement.guard.ts`). Invalidation always reaches the
instance that gates requests.

**Verified E2E (API + real UI):**

| Step | Result |
|---|---|
| Toggle payroll OFF on PLAN_STARTER (matrix switch) | DB row `isEnabled=false`, tenant `GET /payroll/batch-runs` → **403 MODULE_NOT_INCLUDED** |
| Toggle back ON (matrix switch) | DB row `isEnabled=true`, same request → **200 immediately** |

## Also in this release

- Frontend/backed version bumped to **3.34.0** (sidebar badge updated).
- `docs/SEEDING.md` — database seeding guide (seed.js, seed:all, master
  seeder, manage-superadmin, coupon SQL).
- Infra recovery notes: embedded Postgres runtime dirs (`pg_notify`,
  `pg_logical/*`) are recreated automatically by `scripts/pg_up.sh` after a
  machine recycle; `.pgdata` must stay `chmod 700`.

## Files touched

- `hrms-frontend/src/lib/platform-search.ts` (new — index + guide content)
- `hrms-frontend/src/components/platform/PlatformSetupGuide.tsx` (new)
- `hrms-frontend/src/components/platform/PlatformHeader.tsx` (search bar)
- `hrms-frontend/src/app/(platform)/platform-admin/layout.tsx` (guide host)
- `hrms-frontend/src/app/(platform)/platform-admin/dashboard/page.tsx` (banner)
- `hrms-frontend/src/components/platform/PlatformSidebar.tsx` (version badge)
- `hrms-backend/src/platform/subscriptions/guards/module-entitlement.guard.ts` (static cache fix)

## Credentials (sandbox, unchanged)

- Platform: `superadmin@globizhr.com` / `SuperAdmin@GlobizHR2026!`
- Tenant owner (Globix Corp Test): `admin@globixcorp.test` / `Test@12345`
  (password reset to the documented demo value this release for E2E)
