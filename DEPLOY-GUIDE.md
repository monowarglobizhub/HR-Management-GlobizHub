# GlobizHR HRMS — Fresh Deployment Guide (v3.19)

This guide takes a **completely fresh machine** from zero to a running
GlobizHR HRMS with all seed data in place. Follow the steps in order — every
command has been executed end-to-end on a clean environment before shipping
v3.6.

**Stack:** Next.js 16 frontend · NestJS 11 backend · PostgreSQL 15/17 · Prisma 6 · Node.js ≥ 20

**Archive layout**

```
GlobizHR-optimized/
├── README.md                 ← project overview + version history
├── DEPLOY-GUIDE.md           ← this file
├── DEMO-CREDENTIALS.txt      ← all seeded logins
├── docker-compose.yml        ← optional container stack (backend + postgres)
├── GlobizHR-Changelog-v1-to-v3.7.pdf
├── docs/                     ← original module documentation
├── hrms-backend/             ← NestJS API (source)
└── hrms-frontend/            ← Next.js app (source)
```

---

## 0. Quick deploy (one command)

```bash
cd GlobizHR-optimized
./deploy.sh
```

`deploy.sh` (repo root) performs every documented step in order: checks
(Node.js ≥ 20 + npm, Postgres reachable from `.env`) → dependency install →
`prisma db push` → **seed everything** (platform data, legal pages, master
data — set `DEPLOY_WITH_DEMO=1` to also seed the demo tenant) → backend and
frontend builds → start. Flags: `--skip-build`, `--seed-only`, `--help`.
It is strict-mode and safe to re-run. Create `hrms-backend/.env` first
(§3.2) — the script aborts with the exact missing-variable list if it is
absent.

---

## 1. Prerequisites

| Requirement | Version | Check |
| --- | --- | --- |
| Node.js | ≥ 20 LTS (22 recommended) | `node -v` |
| npm | ≥ 10 (bundled with Node) | `npm -v` |
| PostgreSQL | 15 or 17, **running and reachable** | `psql --version` |
| (Optional) Docker + Compose | any recent | `docker compose version` |

You have two options for the database:

- **Option A — system PostgreSQL** (recommended for production): install
  PostgreSQL 15+ natively and create an empty database.
- **Option B — docker-compose**: everything (DB + backend) containerised;
  the frontend still runs on the host.

---

## 2. Create the database

**Option A — system PostgreSQL**

```bash
sudo -u postgres psql <<'SQL'
CREATE USER hrms WITH PASSWORD 'hrms_pass_2026';
CREATE DATABASE hrms OWNER hrms;
SQL
```

Connection string for the steps below:

```
DATABASE_URL=postgresql://hrms:hrms_pass_2026@127.0.0.1:5432/hrms?schema=public
```

**Option B — docker-compose** (skips this section; the compose file starts
PostgreSQL itself with `hrms_user / hrms_db`). Start it later in §6.

---

## 3. Backend setup (`hrms-backend/`)

### 3.1 Install dependencies

```bash
cd GlobizHR-optimized/hrms-backend
npm install
```

### 3.2 Configure the environment

Create `.env` in `hrms-backend/` (all variables below are **required** by the
startup validation — the server refuses to boot with a missing one):

```bash
cat > .env <<'EOF'
# --- core ---
PORT=5000
DATABASE_URL=postgresql://hrms:hrms_pass_2026@127.0.0.1:5432/hrms?schema=public

# --- security ---
# JWT secret: any string >= 32 chars. Generate: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
JWT_SECRET=<paste-generated-48-bytes>
# AES encryption key: EXACTLY 64 hex chars (32 bytes). Generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
ENCRYPTION_KEY=<paste-generated-32-bytes-as-hex>

# --- CORS / URLs ---
FRONTEND_ORIGIN=http://localhost:3000
FRONTEND_URL=http://localhost:3000

# --- email fallback (required; can be a dummy value if unused) ---
RESEND_API_KEY=dummy-resend-key

# --- payments (optional; sandbox defaults) ---
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
SANDBOX_PAYMENTS=true

# --- misc ---
CORS_ALLOW_ALL=false
DB_POOL_MAX=10
EOF
```

**Platform-level (GlobizHR) email** is read from the database first
(Platform Admin → Settings → Platform Email) and falls back to these optional
variables when unset:

```
SMTP_HOST=smtp.provider.example
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=platform-mail@example.com
SMTP_PASS=...
SMTP_FROM_NAME=GlobizHR
SMTP_FROM_EMAIL=platform-mail@example.com
```

### 3.3 Push the schema (Prisma)

> `migrate dev` is **not** used in this project — `db push` is the supported
> workflow. Answer `y` if Prisma asks about dropping/creating columns on a
> fresh database (there is nothing to lose).

```bash
npx prisma generate     # regenerates the client into generated/prisma
npx prisma db push
```

### 3.4 Seed all data (v3.19 pipeline)

```bash
npm run seed:all                 # platform data + legal pages + master data (production-safe)
npm run seed:all -- --with-demo  # additionally seeds the full demo tenant
```

Individual steps are standalone re-runnable (`npm run seed:legal`,
`npm run seed:master`) and the whole pipeline is idempotent — upsert by
natural keys, safe to re-run against an existing database:

| # | Seed step | Contents |
| --- | --- | --- |
| 1 | Platform data | SystemConfig (₹49/user/mo, freemium 5 users / 3 months), super admin `superadmin@globizhr.com` / `SuperAdmin@GlobizHR2026!`, platform staff, plan tiers + entitlement matrix, coupons, feature flags |
| 2 | Legal pages | Published pages with India-SaaS template copy — Terms of Service, Privacy Policy (DPDP Act 2023-aware), Refund & Cancellation, Acceptable Use, Security Practice — served at `/legal/<slug>`, editable in Platform Admin → Legal Pages. **Template copy — have counsel review before go-live** |
| 3 | Master data (every company) | Default designations (Owner/Director, HR Head, Manager, Team Lead, Executive, Field Executive, Accounts Executive), starter leave policies (Casual 12, Sick 12, Earned 15 carry-forward), 2026 holidays (fixed national days + Pongal; festival rows marked EXAMPLE — adjust to your region), starter insurance schemes (Health 80D, LIC 80C, NPS), CompanySettings India defaults |
| 4 | Demo tenant (`--with-demo`) | Full ZN Synergies demo — 24 employees, branches, shifts, a month of attendance incl. late punches, payroll records with statutory breakdown, loans/assets/training/appraisals. **Demo only — never on production** |

`node scripts/seed.js [--with-demo]` and `npm run seed:demo` still work as
before. Seeded login credentials print at the end.

### 3.5 Build and start

```bash
npm run build        # npx nest build → dist/src/main.js
node dist/src/main.js
```

Backend listens on **http://localhost:5000**. Sanity check:

```bash
curl http://localhost:5000/                # → {"message":"GlobizHR API is running"}
```

---

## 4. Frontend setup (`hrms-frontend/`)

```bash
cd ../hrms-frontend
npm install
```

Create `.env.local` (only needed when the backend is not on the default port):

```bash
cat > .env.local <<'EOF'
NEXT_PUBLIC_API_URL=http://localhost:5000
NEXT_PUBLIC_BACKEND_PORT=5000
EOF
```

Build and start:

```bash
npm run build    # ~87 routes compile; first build takes a few minutes
npm run start    # or: npm run dev
```

Frontend listens on **http://localhost:3000**.

---

## 5. First-login verification

| Role | URL | Email | Password |
| --- | --- | --- | --- |
| Platform super admin | `/platform-admin/login` | `superadmin@globizhr.com` | `SuperAdmin@GlobizHR2026!` |
| Tenant admin (demo) | `/login` | `admin@globizdemo.test` | `Test@12345` |

Smoke checklist (each item maps to a shipped v3.6 fix):

1. **Logins** — both accounts sign in without a 500.
2. **Landing page** — `http://localhost:3000/` renders the original GlobizHR
   marketing design with DB pricing (₹49, annual, freemium 5 users / 3 months).
3. **Legal pages** — `/legal` lists the seeded pages and `/legal/terms-of-service`,
   `/legal/privacy-policy`, `/legal/refund-policy` render the template copy;
   edit or unpublish them in Platform Admin → Legal Pages.
4. **Reports** — Reports module → export attendance / payroll / employees as
   PDF: every file is a single page, no overlapping text, money prefixed with ₹.
5. **Attendance** — punch a clock as an employee; as admin run
   *Attendance → Re-issue clock* for that employee; the employee can punch
   again and the audit trail shows the correction.
6. **Payroll** — generate a payroll run; EPF wages = min(Basic + DA, ₹15,000)
   with EE/ER PF 12% each, ESI (0.75% / 3.25% at gross earned ≤ ₹21,000),
   TN Prof. Tax ₹208, insurance and monthly income-tax lines match the
   Register of Wages methodology (`src/payroll/payroll-factual.spec.ts`
   documents every formula incl. the customer-sheet fixtures).
7. **Messaging / Assets / Appraisals** — all three modules open without
   console errors and honour the tenant's plan entitlements.
8. **Email** — Settings → Email: save tenant SMTP, send a test mail; approve a
   leave request and confirm a templated email is logged in
   Settings → Email → Delivery log.
9. **Branding & mobile app (v3.8)** — as platform super admin open
   **Platform Admin → CMS**:
   - *Brand & Logos* tab → upload a login logo / sidebar logo / favicon →
     Save; the login card, the workspace sidebar and the browser tab update
     (favicon on next page load).
   - *Mobile App* tab → paste your real Google Play and App Store URLs →
     Save; the official badges appear on the landing mobile section and on
     the login page (untick *Show download badges on the login page too* to
     hide them there). A badge stays hidden while its URL is empty.
   - *Pricing* — the Free card badge reads “Free for N months” from
     SystemConfig (`freemiumMonths`); the ₹49 card is labelled
     “Billed annually”.
10. **Sidebar (v3.8)** — collapse the workspace sidebar with the panel
    toggle; the icons-only rail persists across reloads.
11. **Seats & invoices (v3.9)** — as tenant admin open Settings →
    Subscription & Billing: the seats meter shows “in use / paid”. Click
    **Buy seats**, pick 1/2/5/10 and settle (sandbox gateway in fresh
    installs) — new seats are usable immediately and no invoice is raised
    when employees are added inside the paid pool. **Pay Invoice** collects
    only the outstanding invoice. Tax invoices (PDF and on-screen receipt)
    show the super-admin seller details, GST breakup and the GlobizHR logo.
12. **Plans (v3.9)** — Platform Admin → Subscription Plans: Delete is
    refused for freemium/trial plans and plans still attached to tenants;
    Entitlements → Select/Deselect all modules flips the whole restriction
    matrix at once.

Full credential list: `DEMO-CREDENTIALS.txt`.

---

## 6. Optional: container stack

```bash
cd GlobizHR-optimized
cp hrms-backend/.env hrms-backend/.env.compose   # keep a copy
docker compose up --build -d     # starts postgres + backend
# frontend stays on the host: cd hrms-frontend && npm run start
```

The compose file wires the backend to the `db` service automatically; the
`DATABASE_URL` from §3.1 is overridden inside the container.

---

## 7. Automated verification (all shipped in the archive)

| Script | Location | Purpose |
| --- | --- | --- |
| `e2e-v36.sh` | project `scripts/` (dev sandbox) — steps reproduced in §5 checklist | boots DB + backend, exercises auth, attendance re-issue, payroll, PDF exports |
| `smoke-test.sh` | same | login + module sweep |
| `page-sweep.sh` | same | crawls every frontend route for runtime errors |
| `api-crosscheck.py` | same | per-role API authorisation matrix |
| `audit.py` | same | automated security audit |

Backend unit tests (run from `hrms-backend/`):

```bash
npx jest          # 44 suites / 237 tests — all green at v3.7
```

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Config validation error: JWT_SECRET … required` | `.env` missing or empty | re-create from §3.2 |
| `ENCRYPTION_KEY` rejected | not exactly 64 hex chars | regenerate with the `randomBytes(32)` command |
| Prisma connect ECONNREFUSED | DB not running | start PostgreSQL / `docker compose up -d db` first |
| Login 500 mid-session | DB restarted after boot | restart the backend process |
| Port 5000 already in use | stale backend | `pkill -f "node dist/src/main.js"` then start again |
| Stale `postmaster.pid` (manual PG runs) | unclean shutdown | remove `$PGDATA/postmaster.pid` when PostgreSQL is confirmed dead |
| PDF reports missing ₹ | custom font stripped | v3.6 embeds DejaVu Sans automatically — verify `hrms-backend/assets/fonts/` is not excluded by your deploy tooling |
| Employee can't clock again after test punch | by design, one punch per day | admin → Attendance → **Re-issue clock** (v3.6) |

---

## 9. Production hardening checklist

- Generate **unique** `JWT_SECRET` and `ENCRYPTION_KEY` per environment; never
  reuse the demo values.
- Point `FRONTEND_ORIGIN` / `FRONTEND_URL` at the real domain (CORS is enforced).
- Configure real Razorpay keys and set `SANDBOX_PAYMENTS=false`; register the
  webhook at `POST /platform/webhooks/razorpay`.
- Configure the platform SMTP (Platform Admin → Settings → Platform Email) so
  OTPs and billing notices deliver from your domain.
- Take `pg_dump` snapshots before major ops; the seed script is idempotent but
  production data is not re-seedable.
- Review `docs/` for module-level administration guides.

---

*GlobizHR v3.9 — buy-seats flow with pre-paid seat pools, pay-only-what-is-owed
invoices, branded GST tax invoices (PDF + on-screen receipt), plan delete with
guards, entitlement select/deselect-all and the checkout 503 root fix. For the
full v1 → v3.9 history see `GlobizHR-Changelog-v1-to-v3.9.pdf`.*
