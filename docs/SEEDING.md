# GlobizHR — Database Seeding Guide (v3.33.0)

Everything below is verified against the repo (`hrms-backend/scripts/`). All seeders are **idempotent** — safe to re-run; existing rows are kept, missing rows are created, and employee passwords are only written on *create* (so password changes made in the app survive re-seeding).

---

## 0. Which seeder do I need?

| You want… | Command |
|---|---|
| Platform console + full demo company (development) | `npm run seed` |
| Platform console only — **no** demo tenant (production) | `npm run seed:prod` |
| Everything incl. the deep demo dataset | `npm run seed:all -- --with-demo` |
| Legal pages (Terms/Privacy/Refund…) only | `npm run seed:legal` |
| Reference data for **real** orgs (designations, leave policies, 2026 holidays, insurance) | `npm run seed:master` |
| Create / manage a platform SUPER_ADMIN | `node scripts/manage-superadmin.js create <email> <password>` |

All commands run from **`hrms-backend/`** with the backend `.env` present.

---

## 1. Prerequisites (fresh machine)

```bash
cd hrms-backend
npm install                # installs deps; postinstall runs prisma generate
cp .env.example .env       # then edit the values below
npx prisma generate        # client → dist/generated/prisma (skipped if postinstall did it)
npx prisma db push         # create/refresh the schema in the database
npm run build              # compiles dist/ (the seeders prefer dist/generated)
```

**Minimum `.env` keys:**

```ini
DATABASE_URL=postgresql://hrms:<PASSWORD>@127.0.0.1:5432/hrms
JWT_SECRET=<at least 32 random characters>
FRONTEND_URL=http://localhost:3000
PORT=5000
```

Any Postgres 14+ works. If you don't have one, this repo ships an embedded Postgres runner (see §9).

---

## 2. Quick start — the three common scenarios

### A. Local development (demo company included)

```bash
cd hrms-backend
npm run seed               # platform data + "Globiz Demo Co" tenant
npm run start:dev          # backend on :5000
cd ../hrms-frontend && npm run dev
```

Log in at `/login` with `admin@globizdemo.test` / `Test@12345` (tenant owner), or the platform console at `/platform-admin/login` with `superadmin@globizhr.com` / `SuperAdmin@GlobizHR2026!`.

### B. Production / customer deployment (no fake data)

```bash
npm run seed:prod          # seed.js --platform-only
npm run seed:legal         # Terms, Privacy, Refund, GST pages
npm run seed:master        # designations / leave policies / 2026 holidays / insurance for the new org
```

`seed:master` adds **reference data only** — no demo employees, no fake PII. Target one org with `--company <companyId>`; without the flag it applies to every existing company.

### C. Rich demo for a sales call

```bash
npm run seed:all -- --with-demo
```

Runs, in order: platform + demo company (`seed.js --with-demo`) → deep demo dataset (`prisma/master-seed.ts`: employees, attendance, payroll, leaves, recruitment…) → legal pages → master reference data.

---

## 3. Seeder reference

### `scripts/seed.js` — the main seed (one command, everything basic)

```bash
node scripts/seed.js                  # platform data + demo company (default)
node scripts/seed.js --platform-only  # platform data only
node scripts/seed.js --with-demo      # same as default (kept for compatibility)
```

What it creates, in order:

1. **SystemConfig** — billing defaults: ₹49/user/month, annual contract, GST settings, freemium 5 users / 3 months.
2. **SaaS Owner** — the platform `SUPER_ADMIN` account (see §4).
3. **Platform staff** — one demo account per platform role: `PLATFORM_ADMIN`, `BILLING_ADMIN`, `SUPPORT_ADMIN`, `PLATFORM_ANALYST`.
4. **Plans** — `PLAN_FREE` (freemium) through Enterprise tiers + the **entitlement matrix** (free plan = core modules only; payroll/recruitment/training/etc. are paid modules).
5. **Coupons** — `LAUNCH50` (50% off) and `ANNUAL20` (20% off), valid until Jan 1 of next year, 1000 uses each (see §5).
6. **Feature flags.**
7. **Demo tenant** (unless `--platform-only`) — see §6.
8. **User hub backfill** — links `Employee`/`PlatformUser` rows into the unified `User` table.

**Environment overrides** (all optional):

```bash
PLATFORM_SUPER_ADMIN_EMAIL=ceo@mycompany.com \
PLATFORM_SUPER_ADMIN_PASSWORD='MyStrongPass!2026' \
npm run seed
```

`PLATFORM_STAFF_PASSWORD` similarly overrides the staff password.

It prints the full credentials table when it finishes.

### `scripts/seed-all.sh` — orchestrator

```bash
npm run seed:all                 # platform only + legal + master (no demo tenant)
npm run seed:all -- --with-demo  # + demo company + deep demo dataset
```

Uses plain `node` + `ts-node` (no bun). Fails fast if `ts-node` isn't installed.

### `scripts/seed-legal.ts`

Upserts the public legal documents served at `GET /legal` and editable in the platform console (`/platform/legal`). Real India-SaaS template copy, each page carries a TEMPLATE banner. Re-runs bump the page **version** only when the copy in the file changed.

### `scripts/seed-master.ts` — reference data for real organizations

- **Designations** (only when the company lacks one with that name)
- **Leave policies** (starter set: Casual 12/y, Sick 12/y, Earned 15/y with carry-forward)
- **Holiday calendar 2026** (national fixed dates + Pongal (TN) + clearly-marked EXAMPLE rows for Diwali/Eid)
- **Starter insurance schemes** and India-default company settings

```bash
npm run seed:master                      # every company
npm run seed:master -- --company <id>    # one company
```

### `scripts/manage-superadmin.js` — platform user admin

```bash
node scripts/manage-superadmin.js list
node scripts/manage-superadmin.js create <email> <password>
node scripts/manage-superadmin.js set-password <email> <newPassword>
node scripts/manage-superadmin.js verify <email>
node scripts/manage-superadmin.js create-workspace-admin <email> <password> <companyId>
```

---

## 4. Accounts created by the seed

| Portal | Account | Password | Role |
|---|---|---|---|
| Platform console (`/platform-admin/login`) | `superadmin@globizhr.com` | `SuperAdmin@GlobizHR2026!` | SUPER_ADMIN (SaaS Owner) |
| Platform console | `platformadmin@globizhr.com` | `PlatformStaff@GlobizHR2026!` | PLATFORM_ADMIN |
| Platform console | `billing@globizhr.com` | `PlatformStaff@GlobizHR2026!` | BILLING_ADMIN |
| Platform console | `support@globizhr.com` | `PlatformStaff@GlobizHR2026!` | SUPPORT_ADMIN |
| Platform console | `analyst@globizhr.com` | `PlatformStaff@GlobizHR2026!` | PLATFORM_ANALYST |
| Workspace (`/login`) — demo tenant | `admin@globizdemo.test` | `Test@12345` | OWNER (Globiz Demo Co) |
| Workspace | `priya.deshmukh@globizdemo.test` | `Test@12345` | HR_HEAD |
| Workspace | `rahul.kulkarni@globizdemo.test` (Pune), `sneha.rao@…` (Mumbai), `karthik.reddy@…` (Bengaluru) | `Test@12345` | MANAGER (branch heads) |
| Workspace — **no-email staff demo** | username `guard001` or employee code `GZ-007` | `Guard@123` | Security guard (email is literally NULL) |

> ⚠️ Change every password before any real deployment (`manage-superadmin.js set-password` for platform users).

---

## 5. Coupons (discount codes)

**Seeded automatically:** `LAUNCH50` (PERCENTAGE 50) and `ANNUAL20` (PERCENTAGE 20), valid to Jan 1 next year, `maxUsage: 1000`.

Codes apply on **plan upgrade checkout and seat top-ups** (as of v3.33.0): the dialog previews the discount live, and if a code zeroes the payable amount the purchase completes instantly without a payment gateway.

**Add your own coupon** — two ways:

1. **Platform UI (recommended):** log in to `/platform-admin` → Billing → Discounts → create with code, type (PERCENTAGE/FIXED), value, expiry, max usage.
2. **SQL (e.g. a full-comp code for a committed deal):**

```sql
INSERT INTO "Coupon" (id, code, name, "discountType", "discountValue",
                      "validUntil", "maxUsage", "usageCount", "isActive", "updatedAt")
VALUES (gen_random_uuid(), 'FULLCOMP', 'Full comp — signed deal',
        'FIXED', 100000, now() + interval '90 days', 10, 0, true, now())
ON CONFLICT (code) DO UPDATE
  SET "discountValue" = EXCLUDED."discountValue", "isActive" = true,
      "validUntil" = EXCLUDED."validUntil";
```

A `FIXED` value larger than the invoice total zeroes it out → instant free purchase. Delete test codes from the Discounts page when done.

---

## 6. What the demo tenant contains

**Globiz Demo Co** — Maharashtra/Pune HQ, INR, 12-hour clock, `Asia/Kolkata`:

- **3 branches** (branch is the root org unit; every employee carries a direct `branchId`): Head Office Pune (geofenced HQ), Mumbai Branch, Bengaluru Branch.
- **Departments per branch**, one Branch Head (`MANAGER`) per branch, a Main HR Head, branch-wise HR and Accounts staff via custom Role records ("HR", "ACCOUNTS"), regular employees with branch + department.
- **Hierarchy:** Owner → Branch Heads → HR Head → department heads.
- **Designations with per-designation page access** (User Access demo), salary templates per band.
- **Paid annual subscription** (`PLAN_STARTER`, ACTIVE) with a PAID GST tax invoice (`INV-2026-*`) and payment record — so Billing shows a fully settled history.
- Previous-month **PAID payroll** records, assets & assignments, loans, documents, tasks, training programs, outsource clients & placements.
- **Leave balances** (casual 12 / medical 10 / earned 15) and recent branch-geofenced **attendance** history including late/absent days.
- **Performance** chains, an active cycle, and weighted targets.
- **No-email staff demo** (the guard) to test username/code login.

---

## 7. Re-running safely (idempotency rules)

- Every entity is an upsert / find-or-create keyed on natural keys (code, email, name).
- Re-runs print `exists (...)` per row and change nothing.
- **Employee passwords are written only on CREATE** — in-app password changes survive re-seeding.
- `seed-legal.ts` bumps the page version only when its copy actually changed.
- Platform plans/config never overwrite manual edits made in the console.

---

## 8. Resetting the database

```bash
# drop everything and rebuild the schema, then re-seed
npx prisma db push --force-reset
npx prisma generate
npm run build && npm run seed            # dev: with demo company
```

`--force-reset` **deletes all data** — organizations, employees, invoices, everything. Never point it at a production database. (If migrations are in use instead of `db push`, substitute `npx prisma migrate reset`.)

---

## 9. This sandbox's specifics

- **Postgres** runs embedded at `127.0.0.1:5432`, database `hrms`, user `hrms`, password `hrms_test_2026` (`hrms-backend/.env` points here). Start/stop with `/home/z/my-project/scripts/pg_up.sh` (data lives in `/home/z/my-project/.pgdata`).
- **Seeding here:** `cd /home/z/my-project/workspace/GlobizHR-optimized/hrms-backend && npm run seed` — same commands as above; the current DB was seeded this way, plus a `FULLCOMP` test coupon from the v3.33.0 E2E run (remove it via Platform Admin → Billing → Discounts if unwanted).
- **Services:** backend `node dist/src/main.js` on `:5000`, frontend `npx next start -p 3000`. Restart them after re-seeding only if you changed billing config that is cached.

---

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| `DATABASE_URL missing — copy .env.example to .env first.` | Create `hrms-backend/.env` (§1). |
| `Error: @prisma/adapter-pg …` or Prisma client not found | `npx prisma generate`, then `npm run build` (seeders load the client from `dist/generated`). |
| `✗ ts-node is not installed` (seed:all) | `npm install` in `hrms-backend`. |
| `P1001: can't reach database` | Postgres isn't running — `bash /home/z/my-project/scripts/pg_up.sh` (sandbox) or start your own Postgres. |
| Duplicate-key errors on re-run | You changed a natural key (email/code); reset with §8 or fix the row manually. |
| Login fails after seeding | Check the credentials table printed at the end of the seed run; for platform users use `manage-superadmin.js set-password`. |
| Seeded but plans/coupons missing in console | The seed step that failed is printed — re-run with `--platform-only` and read the log line-by-line. |
