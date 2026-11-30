# GlobizHR - Human Resource Management System

A modern, production-ready full-stack application for managing human resources. GlobizHR provides a comprehensive suite of tools for handling employee data, attendance, payroll, leave management, shift scheduling, and more.

## 🚀 Tech Stack

### Frontend (`hrms-frontend`)
- **Framework:** [Next.js](https://nextjs.org/) (App Router)
- **UI Library:** React, [Tailwind CSS](https://tailwindcss.com/)
- **Components:** [shadcn/ui](https://ui.shadcn.com/)
- **State Management:** [Zustand](https://zustand-demo.pmnd.rs/)
- **Mobile Support:** [Capacitor](https://capacitorjs.com/) (Android)

### Backend (`hrms-backend`)
- **Framework:** [NestJS](https://nestjs.com/)
- **Database:** PostgreSQL with [Prisma ORM](https://www.prisma.io/)
- **Security:** Helmet, Throttler (Rate Limiting), Joi (Env Validation)
- **Observability:** `nestjs-pino` (Structured Logging), [Sentry](https://sentry.io/) (Error Tracking)

---

## 🌟 Key Features

- **Unified User hub:** every person on the platform — super admins, platform staff, company owners, managers and employees — resolves to a single `User` identity row linked to their domain profile.
- **Employee Management:** Complete CRUD for employee records and organizational structure.
- **Attendance & Leave Tracking:** Track daily attendance, clock-ins, clock-outs, and manage employee leave requests.
- **Shift Scheduling & Swapping:** Dynamic shift assignments and a robust engine for employees to request and approve shift swaps.
- **Payroll Processing:** Automated payroll calculations based on attendance and salary bands.
- **Loans & Advances:** Full loan lifecycle — company policy settings, request → approve → disburse → repayments (payroll auto-deduction, manual recording or Razorpay online repayment), amortization schedule and immutable activity history.
- **Business email delivery (v3.5):** every organisation connects its own SMTP (Settings > Email; password stored AES-256-GCM encrypted) and edits branded email templates for every core action - leave submitted/approved/rejected, task assigned, asset assigned/returned, appraisal review/result, payslip, announcement, shift swap. Delivery chain: tenant SMTP -> GlobizHR platform SMTP (Platform Admin > Settings > Platform Email or SMTP_* env) -> Resend -> logged simulation. Full delivery log per company.
- **Staff messaging v2 (v3.5):** groups (create/rename/delete/members/admins), conversation search, pin & mute, emoji reactions + WhatsApp-style emoji picker, replies, message editing, image thumbnails, date separators.
- **CMS landing (v3.5):** the exact original GlobizHR marketing page, fully editable from Platform Admin > CMS - header menu, hero, every section, footer (contact, WhatsApp, social links) and SEO; legal pages (terms/privacy/refund/contact) seeded with the original wording; pricing read live from SystemConfig (INR, annual billing, freemium months/users).
- **UI polish (v3.7):** standard page padding on Assets, Appraisal and Messages (they previously sat flush against the sidebar), light theme moved from pale gold #FDCD56 to readable amber #D97706 (dark theme keeps the golden tone), landing navbar brand replaced with the crisp shared text-lockup, pale amber stars/icons deepened, and a fixed adminAttendanceApi import in the Attendance page.
- **Loans full admin CRUD (v3.7):** PATCH /loans/:id (edit type/principal/interest/tenure/start/notes with EMI + outstanding recalculation), DELETE /loans/:id (removes loan + repayment history), DELETE /loans/:id/repayments/:repaymentId (removes a mis-recorded repayment, recalculates totals, reopens PAID_OFF loans); Loans page adds a prefilled Edit dialog, Delete confirmation and per-row/per-repayment actions behind payroll.manage.
- **Messaging quick actions (v3.7):** a header menu in every chat exposes Conversation info / Rename group / Add members / Delete group / Leave group, with Rename and Add members deep-linking into the group-info dialog and a spelled-out delete confirmation.
- **Super-admin branding (v3.8):** Platform Admin > CMS > Brand & Logos uploads/sets the login-page logo, workspace sidebar logo and favicon (new POST /platform/cms/branding/upload, images ≤ 5 MB, served from /uploads/branding); a client-side useBranding hook applies them across the product, and the favicon swaps in without breaking static rendering.
- **Mobile-app store badges (v3.8):** the landing mobile section and the login page render the official Google Play / App Store badges (bundled locally in public/badges) whose links, app banner image and download CTA copy come from the CMS `app` block (Platform Admin > CMS > Mobile App tab); a badge hides itself while its store URL is empty, and a `showOnLogin` switch controls the login page.
- **Honest pricing copy (v3.8):** the Free Plan badge reads "Free for N months" from SystemConfig.freemiumMonths (no more "FREE FOREVER"), the ₹49 Business Plan badge dropped the word "Recommended" and reads "Billed annually" with an explicit ₹588 per user / year line.
- **Collapsible sidebar (v3.8):** the workspace sidebar collapses to a 76 px icons-only rail with tooltips; the choice persists in localStorage.
- **Console hygiene (v3.8):** removed the 404s caused by /icon.png and /apple-icon.png metadata references (files never existed) and the Messages-page TypeError from unguarded `senderName.split()` on group previews.
- **Buy seats (v3.9):** organizations on an active annual contract can buy 1/2/5/10+ additional seats directly from Settings > Billing (prorated per-seat quote + GST, sandbox/Razorpay/manual settlement); payment raises `subscription.seatsPaid`, the seats meter shows "in use / paid", and adding employees inside the paid pool raises NO extra invoice (legacy per-add seat billing only runs for orgs that never bought seats).
- **Honest invoices (v3.9):** the Billing payment modal collects only the pending ISSUED invoice instead of the full contract quote; the on-screen Tax Receipt replaced its hard-coded placeholder seller block with the real SystemConfig snapshot (seller name/address/GSTIN, SAC, CGST/SGST or IGST breakup) plus the GlobizHR logo; the invoice PDF gains the same logo fallback and seat descriptions.
- **Plan governance (v3.9):** DELETE /platform/plans/:id with guards (freemium/trial + plans in use are refused 409) and a Delete action in the plans console; the Entitlement Matrix editor gained Select-all / Deselect-all for the module restriction matrix.
- **Checkout 503 fix (v3.9):** placeholder Razorpay keys are treated as unconfigured (falls back to sandbox/manual instead of a raw 503) and gateway rejections in sandbox mode fall back to the simulator order.
- **Report PDF engine rebuild (v3.6):** every PDF export now measures each block before placement (no text overlap), stamps footers without auto-pagination (no blank trailing pages, correct "Page X of Y"), never leaves a lone table header at a page bottom, and embeds DejaVu Sans so the rupee glyph renders - all money cells are prefixed with ₹.
- **Attendance re-issue clock (v3.6):** Admin/HR can manually set or correct a day's record (POST /attendance/admin/manual) and void one employee's clock for a day so they can punch again after a misclick (POST /attendance/admin/reissue-clock) - the previous record is preserved in a permanent audit trail (GET /attendance/admin/audit/:employeeId) and the employee is notified.
- **Statutory payroll verification (v3.6):** EPF (employee 12%, employer EPS 8.33% capped ₹2,083 with the remainder to EPF), ESI (0.75% / 3.25% under ₹21,000), per-state Professional Tax slabs (MH, KA, TG, WB, TN, DL) and TDS slabs are implemented and covered by dedicated factual-calculation test suites; 44 test suites / 237 tests all pass.
- **Fresh-deployment guide (v3.6):** DEPLOY-GUIDE.md ships in the archive - prerequisites, database, environment file, prisma db push, the full idempotent seed pipeline, builds, first-login checks, verification scripts and troubleshooting.
- - **Reports console:** business owners get period-based reports (today / yesterday / last 7 / last 30 / this month / last month / this year / custom) on employees, attendance, leave, payroll and loans — exportable as CSV, Excel and PDF on the company letterhead (logo, legal name, address, GSTIN). Super admins get the same global report system at organization and platform level.
- **GST Tax Invoices:** invoices compute CGST/SGST (intra-state) or IGST (inter-state) from super-admin configuration and render a compliant tax-invoice PDF with SAC code, place of supply and amount in words.
- **Plan-wise module restrictions:** every module (payroll, recruitment, training, credentials, statutory…) is gated by the plan entitlement matrix that super admins edit per plan — enforced globally by the API guard and reflected in the UI sidebar/pages with upgrade prompts.
- **CMS & fully editable public site (v3.3):** the entire marketing site is database-driven and editable from the Platform Admin console — header menu items/links, hero copy, every landing section (order, visibility and copy), a fully editable footer (columns, links, social icons, WhatsApp, address, email), per-page SEO (title/description/keywords/OG/robots/canonical) and unlimited custom pages (privacy policy, terms, contact pages…) published at custom slugs (`/privacy`, `/terms`, `/your-page`). Pricing figures on the landing page always come from the live SystemConfig, so changing the plan price/freemium limits updates the public site instantly. Includes DB-driven `sitemap.xml` and `robots.txt`.
- **Staff Messaging with file sharing (v3.4):** internal 1:1 and group chat for every employee — direct chats (deduplicated), named groups with add/leave, unread badges, read receipts, soft-delete of own messages, in-app notifications, and multi-file attachments (up to 10 files x 15 MB each) served through the app. Every conversation is company-scoped and participant-gated.
- **Asset Management (v3.4):** full company asset register — categories, asset tags (unique per company), serials, purchase cost/date, condition, location; assign/return lifecycle with due-return dates and automatic overdue detection, maintenance logs (service/repair/inspection/calibration with vendor & cost), live stats (count, value, overdue returns, open maintenance) and an employee self-service "assets with me" view.
- **Performance & Appraisal (v3.4):** appraisal cycles (draft → active → calibration → completed) that auto-create a review for every active employee; weighted goals/KRAs with progress tracking and manager approval; self review → manager review → HR final rating → employee acknowledgement; anonymous 360 peer feedback with HR-only identity visibility; outcomes (salary revision %, promotion, training, bonus, PIP) recorded against reviews and visible to the employee.
- **Document Management:** Secure upload and storage of employee documents using AWS S3.
- **Announcements & Tasks:** Company-wide announcements and individual task assignments.

---

## 💳 SaaS Billing, Freemium & Platform Controls

### Pricing model (fully super-admin controlled — nothing hardcoded)

| Item | Default | Where to change |
|---|---|---|
| Price per user / month | **Rs.49** | Platform Admin -> System Config Console |
| Contract term | **12 months, billed annually upfront** (Rs.588/user/yr) | Platform Admin -> System Config Console |
| Freemium user cap | **5 users** | Platform Admin -> System Config Console |
| Free period length | **3 months** (there is no separate trial — free IS the trial) | Platform Admin -> System Config Console |
| Renewal lead time | 30 days before contract end | Platform Admin -> System Config Console |
| Invoice due days / grace period | 7 / 3 days | Platform Admin -> System Config Console |
| GST on invoices | 18% | Platform Admin -> System Config Console |
| Blocked personal email domains | gmail/yahoo/outlook/... | Platform Admin -> System Config Console |
| Platform-wide seat hard cap | 10,000 users/org | Platform Admin -> System Config Console |

### How the lifecycle works

1. **Signup** - organization registers through `/register/wizard` with a **verified business email**
   (OTP-verified; personal domains like gmail.com are rejected - list is configurable). The admin
   account starts on the **Free plan immediately: 5 users for 3 months** (both configurable).
2. **Free period end** - the workspace locks to billing endpoints (HTTP 402 with an upgrade message)
   until the organization upgrades. Nobody loses their data.
3. **Upgrade** - tenant admins open **Settings -> Subscription & Billing** and pay
   `activeUsers x pricePerUserPerMonth x contractMonths` (e.g. 5 users = Rs.2,940/year) via
   **Razorpay Checkout**. The amount is always computed **server-side** from the SystemConfig +
   live employee count - the browser can never set it.
4. **Seats added mid-term** - every new user (invite, bulk import, candidate conversion) is invoiced
   **annually from the day they are added, prorated until the contract ends** (per-seat =
   price x 12 x remainingDays / termDays). Unpaid seat invoices follow the same grace/past-due rules.
5. **Annual renewal** - `renewalLeadDays` before contract end the cron issues ONE renewal invoice
   for the next term; paying it extends the contract automatically. Overdue invoices flip the
   subscription to `PAST_DUE` after the grace period: the workspace is locked to billing endpoints
   until the payment is verified.
6. **Landing page pricing** - the public site reads live numbers from
   `GET /platform/public/config` (price, contract term, freemium cap, free-period length, GST):
   change them in the super-admin console and the marketing page updates instantly.

### Anti-bypass guarantees

- Checkout amounts are computed and stored server-side; clients submit only gateway ids + signature.
- Razorpay checkout results are verified with `HMAC_SHA256(order_id|payment_id, key_secret)`
  (timing-safe) and cross-checked against the Razorpay Payments API.
- Webhooks (`POST /platform/billing/webhook`) **always** require a valid signature
  (`x-razorpay-signature` over the raw body) - unsigned requests are rejected in every environment.
- Payments cannot over-credit or partially credit an invoice; idempotency keys + unique gateway
  payment ids prevent double-crediting; coupon usage counters are incremented exactly once per
  settled invoice.
- Seat limits (freemium cap, plan seats, platform hard cap) are enforced on **every** user-creating
  flow: invites, bulk imports, registration-wizard invites and candidate conversion.
- Role escalation is blocked: invites/imports can never create `SUPER_ADMIN`/`OWNER` users.

### Payment gateway configuration

```env
RAZORPAY_KEY_ID="rzp_live_xxx"
RAZORPAY_KEY_SECRET="xxx"
RAZORPAY_WEBHOOK_SECRET="xxx"   # webhook URL: https://<backend>/platform/billing/webhook
SANDBOX_PAYMENTS="false"        # dev-only simulator; NEVER true in production
DB_POOL_MAX="10"                # pg connection pool per API process
```

Without keys the checkout falls back to manual settlement: the invoice is issued, the subscription
stays active during the due window, and platform billing admins can record bank-transfer payments
(full ledger + audit trail).

### Seeding & creating the Super Admin

```bash
cd hrms-backend
cp .env.example .env            # set DATABASE_URL + JWT_SECRET + ENCRYPTION_KEY + Razorpay keys
npm install                     # (or bun install) — generates the Prisma client
npx prisma db push              # create/update the schema
npm run seed                    # super admin + plans + SystemConfig + coupons + feature flags
npm run seed:demo               # same + demo tenant "Globiz Demo Co" (paid annual, 5 users)
```

The seed is **idempotent** — re-running never duplicates or overwrites existing records.
It prints the resulting credentials. Defaults: `superadmin@globizhr.com / SuperAdmin@GlobizHR2026!`
(override via `PLATFORM_SUPER_ADMIN_EMAIL` / `PLATFORM_SUPER_ADMIN_PASSWORD` in .env).

> **Upgrading from an older build (v2 or earlier)?** The first `npx prisma db push` will warn
> that it drops `Subscription.trialEndsAt` and `CompanySettings.requireSelfie` and asks
> *"Do you want to ignore the warning(s)?"* — answer **y**. Both columns are intentionally
> retired: the 7-day trial was replaced by the configurable freemium period
> (`Subscription.freemiumEndsAt`, default 3 months) and selfie capture moved to platform config.
> On the next backend boot the app **auto-repairs** existing subscriptions: any row without a
> freemium window gets the configured free months assigned (status ACTIVE, or EXPIRED if the
> window already passed), so no existing company is silently locked out. The unique indexes on
> `Employee.userId` / `PlatformUser.userId` are new nullable columns — existing rows are all
> NULL and cannot collide.

Manage additional super admins any time:

```bash
node scripts/manage-superadmin.js list                                   # list platform + workspace admins
node scripts/manage-superadmin.js create <email> <password> First Last   # add a super admin
```

A super admin is ALSO auto-created at backend boot if none exists (`PLATFORM_ADMIN_EMAIL` /
`PLATFORM_ADMIN_PASSWORD` env vars, same defaults). Every super admin and tenant user is
mirrored into the unified `User` hub (one identity row per person — see the Key Features list).

### Seeding details (plans & module matrix)

The seed provisions the plan entitlement matrix used for plan-wise module restrictions:

- `PLAN_FREE` (freemium): core modules only — employees, attendance, leave, schedules,
  shift-swaps, documents, tasks, announcements, onboarding, organization, resignation,
  settings, support, **reports, loans, audit**.
- Paid plans (`PLAN_STARTER` / `PLAN_PRO` / `PLAN_ENTERPRISE`): every module enabled.
- Existing entitlement rows are never overwritten by re-running the seed — the matrix belongs
  to the super admin after provisioning (edit it from Platform Console → Modules → Plan
  Entitlements; changes go live within 15 seconds).

### New in this release (loans, reports, GST, gating)

| System | Where |
| --- | --- |
| Loans & advances console | `/workspace/loans` (owner: policy, approvals, repayments, history; employee: self-service + Razorpay repayment). API under `/loans`. Payroll auto-deducts the EMI of `ACTIVE` loans and records `PAYROLL` repayments. |
| Tenant reports | `/workspace/reports` + `GET /reports/summary|data/:dataset|export/:dataset?format=csv|excel|pdf` |
| Global platform reports | Platform Console → Global Reports (`/platform-admin/reports`) + `GET /platform/reports/*` |
| Tax invoice PDF | Tenant billing page → "PDF" button (`GET /organization/billing/invoices/:id/pdf`), super admin: `GET /platform/billing/invoices/:id/pdf` |
| GST configuration | Platform Console → Settings → "GST & Invoicing" tab (enable, rate, seller identity, SAC, notes) |
| Razorpay connect status | Platform Console → Settings → Pricing & Billing → connection card (`GET /platform/system/payment-gateway`) |

---

## 🛠️ Getting Started

### Prerequisites
- Node.js (v20+)
- npm or yarn
- Docker & Docker Compose (for easy database setup)

### 1. Backend Setup

1. Navigate to the backend directory:
   ```bash
   cd hrms-backend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Set up your environment variables:
   Copy `.env.example` to `.env` (or create one) and ensure you fill in `DATABASE_URL`, `JWT_SECRET`, and `SENTRY_DSN`.

4. Start the database (using Docker Compose from the root):
   ```bash
   cd ..
   docker-compose up -d db
   cd hrms-backend
   ```

5. Run database migrations:
   ```bash
   npx prisma generate
   npx prisma db push
   ```

6. Start the development server:
   ```bash
   npm run start:dev
   ```
   The backend will be running at `http://localhost:5000`.

### 2. Frontend Setup

1. Navigate to the frontend directory:
   ```bash
   cd hrms-frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Set up environment variables:
   Create a `.env.local` file and configure your API URL:
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:5000
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
   The frontend will be available at `http://localhost:3000`.

---

## 📦 Deployment (Production Readiness)

This repository includes a multi-stage `Dockerfile` and `docker-compose.yml` for deploying the backend to production.
The CI/CD pipeline is configured via GitHub Actions (`.github/workflows/ci.yml`) to automatically lint and test code on pull requests.

For the frontend, it is heavily optimized for deployment on [Vercel](https://vercel.com).

## 💬 New Modules in v3.4 (Messaging · Assets · Appraisal)

Three fully-implemented modules ship in v3.4 (backend + frontend + sidebar + plan gating):

| Module | Routes | Key features |
|---|---|---|
| **Messages** | `/workspace/messages` (`/messaging/*` API) | Direct + group chat, file sharing (10 files x 15 MB), unread counts, notifications, participant-scoped security |
| **Assets** | `/workspace/assets` (`/assets/*` API) | Register, categories, assignment lifecycle, overdue sweep, maintenance, stats; employee "my assets" tab |
| **Performance** | `/workspace/appraisal` (`/appraisal/*` API) | Cycles, goals/KRAs, self + manager + final reviews, acknowledgement, 360 feedback, outcomes |

Role behaviour: admins/HR get consoles, managers act on direct reports, employees get
self-service (goals, self review, acknowledgement, peer feedback, my assets, chats).
All three are plan-gated (`messaging`, `assets`, `appraisal` keys in the super-admin
plan matrix) and enabled by default on existing plans via a startup backfill.

---

## 🌐 CMS: Fully Editable Public Site (v3.3)

The marketing site is no longer hardcoded. Every string, link, section and SEO tag lives in
the database and is editable by the super admin — no redeploy needed.

### Where to edit (Platform Admin console)

| Page | What you can edit |
|---|---|
| **Website & Content → Landing Content Editor** (`/platform-admin/cms`) | Brand identity, header menu items + links (+ Sign In/CTA labels), hero copy + CTA + reassurance bullets + highlight cards, **every section's** order / visibility / badge / title / subtitle / bullets / CTA (advanced raw-JSON editor per section for FAQs, stats, steps, compliance cards), footer about text + address + email + WhatsApp number & pre-filled demo/enterprise messages, social links (LinkedIn / Instagram / Facebook / X / YouTube, each with show-hide), footer link columns (unlimited columns × unlimited links), bottom-bar copyright/legal note, and full SEO settings (title, template, description, keywords, OG image, canonical URL, robots directive, Twitter handle, Google site verification) |
| **Website & Content → Custom Pages** (`/platform-admin/cms/pages`) | Unlimited pages with custom slugs rendered at `/{slug}` — markdown body with live preview, DRAFT/PUBLISHED status, footer quick-link flag, sort order, per-page SEO (title / description / keywords / OG image) |
| **System Config Console** (`/platform-admin/settings`) | Pricing & freemium numbers shown on the landing page (Rs.49/user/mo, 3 months free, 5 users cap, GST %) |

### How it works

- `SiteContent` (singleton JSON) stores brand / seo / header / hero / sections / footer;
  `CmsPage` stores custom pages. Seeded automatically on first boot with the production
  GlobizHR content (Bengaluru HQ address, WhatsApp **+91 84020 10207** with demo &
  enterprise pre-filled messages, LinkedIn/Instagram/Facebook links, legal pages).
- Public API: `GET /cms/site` (config + live pricing), `GET /cms/pages`, `GET /cms/pages/:slug`
  (unauthenticated). Admin API: `GET|PUT /platform/cms/site`, `GET|POST|PUT|DELETE
  /platform/cms/pages/:id` (Super Admin only, JWT-gated).
- The landing page (`/`) is server-rendered from the CMS with graceful fallback defaults if
  the backend is unreachable; edits appear on the next page load (no cache to bust).
- `/privacy`, `/terms`, `/refund-policy`, `/contact` are now CMS pages (previously hardcoded
  React files) — edit their content from the console without touching code.
- SEO extras: DB-driven `sitemap.xml` (landing + every published page) and `robots.txt`
  (respects the robots directive and canonical URL set in the console).
- New section types available out of the box: `steps`, `stats`, `compliance`, plus fully
  free-form `custom` markdown sections (badge/title/body/CTA/anchor id).

## 🩹 What's Fixed in v3.2.1

- **Loans & Reports pages unreachable (HTTP 404)** — the Next.js same-origin proxy
  (`next.config.ts → BACKEND_PREFIXES`) was missing the `loans` and `reports` prefixes,
  so browser calls to `/loans/*` and `/reports/*` never reached the NestJS backend.
  Both prefixes are now registered (verified 200 through the gateway).
- **Common Unauthorized screen + route guard** — a new client-side `RouteGuard` wraps every
  `/workspace` page and derives access from the SAME rules the sidebar uses
  (`src/lib/routes.ts`). Opening a page your role/designation/plan does not include —
  by typing the URL, a stale bookmark or a stale link — renders a friendly
  **Access Denied** screen (role vs plan reason, attempted path, Back to Dashboard /
  Help & Support / upgrade actions) instead of loading a broken page. The backend guard
  chain remains the enforcement layer; employees still cannot reach admin APIs (403).
- **Leave data-leak fix (security)** — `GET /leaves/approvals` previously returned ALL
  company pending requests (with private reasons) to plain employees, and
  `GET /leaves/company` / `GET /leaves/company-balances` were fully open. Now:
  employees get an empty approvals list and HTTP 403 on company-wide leave reads;
  managers see only their direct reports; admins/HR unchanged (verified E2E).
- **Dead API call fixed** — the Create Offer modal fetched `/employee` (singular, no such
  route → empty reporting-manager dropdown); corrected to `/employees`.
- **Sidebar completeness (zero orphan pages)** — every workspace page is now reachable:
  Org Chart (previously unreachable for EVERYONE), Shift Swaps entry pointing to the real
  `/workspace/schedules/shift-swaps` page (the old item pointed at the My Shifts page and
  is now correctly labelled "My Shifts"), Reports visible to admins/HR, Loans visible to
  everyone (plan-gated; the page switches between admin console and self-service view).
  Dashboard is now part of every role's default modules (employees/managers previously
  had no Dashboard entry despite landing on it).
- **Mobile tab bar is role-aware** — the bottom navigation now filters by the same module
  permissions (employees no longer see Directory/Settings tabs they cannot use).
- **Toast crash (workspace blanking)** — the custom ToastProvider accepts both call
  styles (`toast("msg")` and `toast({ title, description, variant })`), renders title +
  description, caps the queue, and can no longer crash the layout tree from any call site.
- **`GET /organization/subscription/modules` 404** — route + controller verified in the
  current build; rebuild with `npx nest build` and restart `node dist/src/main.js` if a
  stale dist is deployed.
- **Legacy subscription auto-repair** — on boot, any subscription without a freemium window
  (created before the trial columns were retired) is assigned the configured free months
  (ACTIVE, or EXPIRED if the window already passed).
- **Logo aspect-ratio warnings** — logo images now carry explicit intrinsic
  `width`/`height` + `h-full w-full object-contain` inside sized parents (no more
  "width or height modified" console warnings).
- **UI polish layer** — tabular numerals in tables, balanced/responsive page titles,
  table header + row hover refinements, softer focus rings, button micro-interactions,
  reduced-motion support, iOS zoom prevention on form controls.
- **Frontend type-check clean** — `npx tsc --noEmit` passes with 0 errors.

Full details: `GlobizHR-Status-Security-Report-v3.2.pdf` (module coverage matrix,
security audit with the per-role API evidence, limitations and the prioritised roadmap).

### Environment reference

Complete, code-audited variable lists live in:
- `mini-services/hrms-backend/.env.example` (backend: DB, JWT, encryption key, Razorpay,
  Resend, S3/MinIO, AI keys, platform bootstrap, pool sizing)
- `.env.example` (frontend: `NEXT_PUBLIC_API_URL`, gateway port, proxy origin, AI keys)


## ⚡ Performance & Memory Optimizations (v2)

**Database (PostgreSQL / Prisma)**
- 21 new compound indexes across 19 hot models (tenant FKs: `Department`, `Role`,
  `Announcement`, `LeavePolicy`, `Shift`, `Branch`, `LeaveTransaction`,
  `ShiftSwapRequest`, `ResignationRequest`, `EmployeeLoan`, onboarding, statutory,
  plus `Subscription[status, trialEndsAt]` and `Invoice[subscriptionId, periodStart, status]`
  for the billing lifecycle sweeps).
- Subscription cron de-N+1'd: trial downgrades went from 3 queries **per trial**
  to 3 queries total (`updateMany` + `createMany` audit + batched notifications);
  monthly invoicing went from 4 queries **per subscription** to ~7 fixed queries
  (batched idempotency check, `groupBy` usage counts, `createMany` invoices/audits);
  past-due evaluation now filters `dueDate` in SQL via index instead of loading
  every issued invoice into memory, and restores via one `groupBy`.
- Right-sized pg connection pool: `DB_POOL_MAX` (default 10), `idleTimeoutMillis`
  30s, `connectionTimeoutMillis` 5s, `statement_timeout` 30s, TCP keepalive on.
- Graceful shutdown: `enableShutdownHooks()` + `onModuleDestroy` release pool
  sockets on SIGTERM/SIGINT instead of leaking them.

**Memory / payload (frontend)**
- Public brand assets recompressed 79-83% smaller (logo.png 316KB → 56KB,
  emblem 124KB → 20KB, horizontal 119KB → 21KB, logo.jpg 86KB → 39KB) with
  palette quantization; dimensions and transparency preserved, and
  `images.unoptimized` keeps sharp buffers off the server (flat RSS).
- Production builds strip `console.*` (except `error`/`warn`) from client
  bundles, ship no browser source maps, and drop `x-powered-by`.

**Repository size**
- The legacy `capacitor/` native iOS/Android shell (5.7MB: duplicated 2732px
  splash screens, intro MP4s, first-generation native view controllers that are
  not wired to this web app) is not part of this archive. The runnable system is
  the Next.js frontend + NestJS backend in this zip.

## 🔑 Demo credentials (after seeding)

| Role | Login | Password | Portal |
|---|---|---|---|
| Platform super admin | `superadmin@globizhr.com` | `SuperAdmin@GlobizHR2026!` | `/platform-admin` |
| Tenant owner (demo co) | `admin@globizdemo.test` | `Test@12345` | `/workspace/dashboard` |
| Employee (demo co) | `emp1@globizdemo.test` … `emp4@…` | `Test@12345` | `/workspace/dashboard` |

> Note: employee passwords are only set once the invitation is accepted
> (`employmentStatus = ACTIVE`). The seed activates its demo employees automatically.

## 🔒 Security & Monitoring
- Ensure `SENTRY_DSN` is correctly configured in production for real-time error alerts.
- Structured JSON logging is enabled in production (via Pino) for easy aggregation.
- The NestJS backend is protected with `helmet` and strict CORS policies.
