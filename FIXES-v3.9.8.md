# GlobizHR v3.9.8 — Release Notes (Branch Scoping, Branding & Settings)

Companion to FIXES-v3.9.7.md. Frontend `next build` exit 0, backend
`tsc --noEmit` clean; landing / login / org-chart / user-access / assets /
loans all return 200 on the production build.

## 1. Org Chart follows the selected branch

Root cause: `GET /employees/org-chart` ignored the navbar branch selector
entirely — the chart always showed the whole company.

- Backend: `getOrgChart(companyId, branchId?)` — when `?branchId=` is passed,
  only that branch's people are returned (roots become members whose manager
  is outside the branch). `department.branch` relationships respected.
- Frontend: the org chart reads the global branch store
  (`useBranchStore`), passes the branch id, and re-fetches on change
  (`queryKey` includes it). A **branch chip** under the title shows the
  current scope ("All Branches" / "Mumbai Branch (HQ)" …).

## 2. Branch scoping on User Access, Assets, Loans (and why it "showed all branches")

The global branch selector existed (zustand `useBranchStore`, header
`HeaderBranchControl`) but only 4 screens consumed it. Fixes:

- **User Access** (`/workspace/settings/user-access`): the employee list now
  passes the selected branch to `GET /employees?branchId=…` (server-side
  filter — the endpoint already supported it) and shows a "Showing: …" chip.
  Previously it listed employees of **all** branches no matter what the
  selector said.
- **Asset Management**: backend payload now includes the assignee's
  `department.branch` (was assignee-only). The register filters by the
  selected branch client-side; unassigned (company-level) assets appear only
  under "All Branches" — with a clear empty-state message. CSV export
  respects the scope. Branch chip added to the header.
- **Loans & Advances**: backend list payload now includes the borrower's
  `department.branch`. The loan book, stat cards and repayment counts scope
  to the selected branch (admin view). Branch chip added.
- Employees / Expenses / Reports / dashboards already used the store —
  unchanged.

## 3. Professional branded PDFs (logo, address, Powered by)

`src/lib/pdf.ts` gained a branding layer used by every PDF generator:

- **`loadLogoDataUrl(url)`** — fetches the company logo and normalises it to
  a ≤256 px PNG data URL (handles PNG/JPG/WEBP/SVG; private/failed URLs
  degrade gracefully to the text-only header). Cached per URL.
- **Header**: white logo plate inside the green band (payslips, tax invoices,
  report exports), organisation name fitted next to it.
- **Address**: payslips show company/branch office address
  (`breakdown.meta.companyAddress` → company office address → Settings
  office address); invoices keep seller address; report headers show org name.
- **Footer**: "Powered by GlobizHR" centred at the bottom of every page
  (payslip, tax invoice, every `generateTablePdf` export — the table footer
  line now reads `org • Generated … • Powered by GlobizHR`).
- **Hidden on paid plans**: `usePdfBranding()` (new `src/lib/use-pdf-branding.ts`)
  resolves the active plan from `GET /organization/subscription`; paid plans
  never render the footer. Free/trial companies can still toggle it off
  (see §4).
- Payroll payloads now pre-sign the private S3 `companyLogo` URL
  (`attachPayslipLetterheadUrls`), so payslip PDFs can actually fetch it.
- Wired into: **My Payslips**, **Payroll admin payslips**, **Reports**
  (late/leave/expense exports), **Tax invoices** (logo field available).

## 4. Settings → Branding tab (logo upload/remove/size guide)

New **Branding** tab in `/workspace/settings` (between General and
Organization):

- **Upload / Replace / Remove logo** — `PATCH /settings/company/logo`
  (multipart, S3-backed, PNG/JPG/WEBP/SVG ≤2 MB) and
  `DELETE /settings/company/logo` ("no logo — org name only" mode). Admins &
  managers only; audited.
- **Live preview** — logo or the organisation-name fallback, exactly as PDFs
  render it.
- **Size guide** — square 512×512 PNG with transparency, dark-on-transparent
  art, ≤2 MB, white-plate rendering note.
- **Powered-by toggle** — persisted via `CompanySettings.showPoweredBy`
  (new schema column, default ON). On paid plans the toggle is replaced by a
  "hidden automatically" notice.
- Settings tabs row: 10-column grid → **11 columns** so the new tab doesn't
  overflow on desktop (mobile already scrolls horizontally).

## 5. Backend changes summary

| Where | Change |
| --- | --- |
| `employee.service.ts` / controller | org-chart `?branchId=` scoping |
| `asset.service.ts` | list payload: assignee `department.branch` |
| `loan.service.ts` | list payload: borrower `department.branch` |
| `settings.controller.ts` / service / module | `PATCH|DELETE /settings/company/logo` (S3 upload, validation, audit) |
| `settings.service.ts` + DTO | `showPoweredBy` whitelisted setting |
| `prisma/schema.prisma` | `CompanySettings.showPoweredBy Boolean @default(true)` |
| `payroll.service.ts` | pre-signed `companyLogo` URL in payslip payloads |

**Deploy note:** run `npx prisma db push` once before starting the backend —
the `showPoweredBy` column is new (nullable-safe default, no data migration).

## 6. Version

Both packages bumped to `3.9.8`. Seed unchanged (office address already
seeded; `showPoweredBy` defaults to true server-side).
