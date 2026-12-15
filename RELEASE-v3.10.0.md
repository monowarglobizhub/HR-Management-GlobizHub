# GlobizHR v3.10.0 — Release Notes

Feature release implementing the CEO's requirements from 07/12/26 (PF & ESIC
challans, transparent statutory calculations, 20-point employee profile) plus a
full one-shot CMS seed. Backend `nest build` exit 0, frontend `next build`
exit 0; statutory / loans / assets routes smoke-tested 200.

## 1. PF & ESIC challans — generated portal-filing ready (Payroll → Statutory)

New **"Challans & Calc"** tab on the Statutory Compliance page:

- **EPFO Challan — A/c-wise breakup** computed from the month's payroll, in the
  exact shape the EPFO portal challan screen expects:
  - A/c 1 — EPF Employee Share (12% of EPF wages, ₹25,000 ceiling)
  - A/c 2 — EPS Employer Share (8.33%, capped ₹2,083/member)
  - A/c 10 — EPF Employer Difference
  - A/c 21 — EDLI Charges (0.50%)
  - A/c 22 — EPF Admin Charges (0.50%, min ₹500)
  - Member count, excluded-employee warning (missing UAN), due-date badge
    (15th of the following month), CSV download and print.
- **ESIC Challan — contribution summary**: total wages, employee share 0.75%,
  employer share 3.25%, IP count, exclusions (gross above ₹21,000 ceiling or no
  IP number), due date, CSV download.
- **Employee Calculation Details** — per-employee tables showing gross, wage
  heads (PF/EPS/EDLI wages), every contribution, and plain-language notes
  ("wage above ceiling — capped", "daily wage ≤ ₹176 — EE share exempt", "no
  UAN configured"), with PF / ESIC CSV exports.
- The preview reuses the **same calculators** that generate the official EPFO
  ECR (.txt) and ESIC (.csv) files, so challan and filing file can never drift
  apart.

New backend endpoints (same GROWTH-tier guard as the rest of statutory):
- `POST /payroll/statutory/challan-preview` — A/c-wise breakdown + member rows
- `POST /payroll/statutory/calculation-details` — rules + per-employee
  transparency payload (API consumers / integrations)

## 2. Employee profile management — the 20-point record

Employees → [employee] → **Details & Role** tab now has an **Employment
Profile** card covering the CEO's list:

- **Live money summary tiles**: Gross Salary and Net Salary (from the latest
  payroll run, falling back to the configured salary structure), **Loans
  availed / deductions** (count, active loans, outstanding, monthly EMI —
  links to the Loans module), **Expenses raised** (claim count and total —
  links to the Expenses module).
- **On-record items**: Date of Joining, Department, Current Designation, PF
  UAN No., ESIC No., Skills.
- **New editable fields** (also in the Edit modal): Date of Birth, Date of
  Marriage, Promotion Date, Last Appraisal On, Salary Increment Date, Skill
  Upgradation Request Date, Qualification, Past Experience, Technical
  Qualifications, Area of Operation / Expertise.

Backend: 10 new nullable `Employee` columns (schema.prisma; synced by
`prisma db push` in start.sh — additive, no data loss), `UpdateEmployeeDto`
extended, blank dates clear stored values, and `GET /employees/:id` now returns
an `employmentProfile` summary block computed server-side.

## 3. CMS — full seed in one pass

`SEED_CMS_PAGES` (hrms-backend/src/platform/cms/cms-defaults.ts) now seeds
**8 pages in a single seeding run** on first load, all editable from
Platform Admin → CMS → Pages:

| Slug | Page |
| --- | --- |
| `/terms` | Terms & Conditions |
| `/privacy` | Privacy Policy |
| `/refund-policy` | Refund Policy |
| `/contact` | Contact Us |
| `/about-us` | About Us (new) |
| `/help-center` | Help Center (new) |
| `/faq` | FAQ (new) |
| `/security` | Security (new) |

The marketing footer's Company & Help column now links About Us, Security
(`/security`), FAQ (`/faq`) and Help Center (`/help-center`) — replacing the
dead `/support` and `#security`/`#faq` anchor links. Seeding is idempotent:
existing pages are never overwritten.

## 4. Version

Both packages bumped to `3.10.0`. Deploy: run `start.sh` as usual — it applies
the schema additions via `prisma db push` automatically. No breaking API
changes; the new endpoints are additive.
