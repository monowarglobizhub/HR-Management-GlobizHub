# GlobizHR v3.19.0 — Release Notes

One-command deployment, complete seed pipeline (platform + legal +
master data + optional demo), Legal Pages system with public viewer and
platform editor, updated deployment guide.
Backend `nest build` exit 0 · frontend `next build` exit 0 · tsc zero
errors · legal suite 7/7.

## Way to deploy — one command
- **`./deploy.sh`** (repo root): env checks (node ≥ 20, Postgres
  reachable) → install → `prisma db push` → seed everything → both
  builds → start. Flags `--skip-build`, `--seed-only`, `--help`;
  idempotent and re-runnable. Create `hrms-backend/.env` first — the
  script aborts with the exact missing-variable list.
- **DEPLOY-GUIDE.md** updated to v3.19: quick-deploy section, the new
  seed pipeline, verification checklist refreshed (legal routes, ₹15,000
  statutory math).

## Seed pipeline — everything in one entrypoint
`npm run seed:all` chains: platform data (SystemConfig, super admin,
plans + entitlement matrix, coupons, flags) → **legal pages** →
**master data**. `--with-demo` additionally seeds the full ZN Synergies
demo tenant. Standalone re-runs: `seed:legal`, `seed:master`. All
idempotent — upsert by natural keys, production-safe to re-run.

## Master data for real orgs (no demo PII)
Applies reference data to every existing company (or `--company <id>`):
- 7 default designations with base roles and colors.
- Starter leave policies: Casual 12/y, Sick 12/y, Earned 15/y
  (carry-forward).
- 2026 holiday calendar: fixed national days (Republic Day, Labour Day,
  Independence Day, Gandhi Jayanti, Christmas) + Pongal (TN); festival
  rows are clearly marked EXAMPLE for HR to localize.
- Starter insurance schemes: Group Health (80D), LIC Life Cover (80C),
  NPS — only when the catalogue is empty, marked editable.
- CompanySettings India defaults (12h clock, Asia/Kolkata, INR).

## Legal pages — new system
- `LegalPage` model + public endpoints `GET /legal`, `GET /legal/:slug`
  (no auth) and platform-admin CRUD (superadmin).
- Seeded template copy (India-SaaS, DPDP Act 2023-aware privacy, 800–
  1,100 words each): terms-of-service, privacy-policy, refund-policy,
  acceptable-use-policy, security-practice. **Template — have counsel
  review before go-live.**
- Public viewer at `/legal` + `/legal/[slug]` (clean prose layout, no
  HTML injection); login page footer links Terms · Privacy · Refund.
- Platform Admin → Legal Pages editor: create/edit, slug validation,
  published toggle (Live/Draft), version auto-bump, preview.

## Deploy
Both packages bumped to `3.19.0`. `deploy.sh` or `hrms-backend/start.sh`
as before — `prisma db push` on boot creates the LegalPage table; no new
dependencies. Sandbox caveat: no PostgreSQL here, so seeding was
verified by types, builds, jest (7/7) and dry-run parsing, not a live
DB run.
