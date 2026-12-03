# GlobizHR v3.9.2 — Branch Platform, jsPDF, Currency & Dashboard Release

## 1. Branch system across the platform (NEW)
- **Navbar**: employees see their own branch chip next to the org name; admins/HR/managers get a **branch selector** ("All Branches" or a specific branch) that drives branch-wise views.
- **Session**: `/auth/me` now includes the employee's department branch; `/employees` list includes department.branch.
- **Branch-scoped data**: `GET /attendance/admin-stats?branchId=` and `GET /employees?branchId=` filter by branch; Admin + HR dashboards, headings and stats respect the navbar selection (company-wide vs branch view).
- **Branch admin UI** (Settings → Organization): add/edit branches with geofence (lat/lng/radius), HQ flag, **Branch Head assignment** (approves leaves for the branch) and State/City dropdowns from the bundled geo dataset.

## 2. All PDFs via jsPDF — no html canvas capture (NEW)
- Added `jspdf` and a shared `src/lib/pdf.ts` (branded vector-PDF generators; no canvas anywhere — there never was html2canvas, and now no `window.print()` flows either for payslips/invoices).
- **Employee payslip download FIXED**: the preview modal had no download button at all — it now has **Download PDF** (saves file + audit-logs like HR flow) and **Print View** (opens PDF in a new tab), built via jsPDF with earnings/deductions, net-pay band, employee info grid and company header.
- **HR payslip modal**: "Download PDF (jsPDF)" replaces `window.print()`, reading the stored payroll breakdown.
- **Tax invoice modal**: "Print / Save PDF" now generates a real jsPDF tax invoice (seller/buyer blocks, GST breakup CGST/SGST/IGST, payments ledger) instead of browser print.
- **Salary Sheet PDF**: new client-side jsPDF export next to the CSV export in payroll admin (totals row included).

## 3. Company currency everywhere (NEW)
- `CompanySettings.currency` (default **INR**) editable in Settings → General; exposed via `/auth/me` (company.settings.currency).
- `src/lib/currency.ts`: `useCurrency()` hook + `formatMoney()` + `currencySymbol()` — all money views use the company currency; fixed the hardcoded `$` in payroll → Structures, the hardcoded-INR formatter in payroll admin, payslip/invoice PDFs take the currency, and outsource/other new code follows the hook.

## 4. Dashboards enhanced (NEW)
- **Greeting card**: date line, branch chip ("📍 Branch"), org + branch in the copy, live status ("Your status today is clocked in/not clocked in"), Days Present chip added.
- **Mini calendar** on Employee/Admin/HR dashboards: month navigation, today highlight, company holidays (red) and the employee's own leave days (amber, from /leaves/my ranges).
- **Working-intensity view**: per-day hours heat bars for the last 30 days (employee: own hours via new `GET /attendance/intensity`; admin/HR: company or branch-scoped aggregate) with avg/total/active-day stats and a legend.
- Clock-in widget already carries the branch geofence selector from v3.9.1.

## 5. Payroll for multiple employees at once (NEW)
- Backend batch engine already existed (`POST /payroll/batch`, progress + history endpoints) — now fully wired in the UI: **Batch Payroll panel** on Payroll Admin with department scoping, **live progress bar** (polls `/payroll/batch/:jobId`), failure count and recent run history.

## 6. Pending invoice → direct Pay (NEW)
- Platform Admin → Invoices: pending (ISSUED) invoices now show a prominent **Pay Now** button (confirm → backend marks PAID and auto-records the MANUAL_BANK settlement). Tenant billing keeps its direct "Pay ₹X securely" Razorpay checkout for unpaid invoices.

## 7. State/City dropdowns from the geo package (NEW)
- `src/components/common/StateCitySelect.tsx` (cascading State → City from the bundled city-state dataset) used in the branch add/edit forms (composes into the branch address); the onboarding wizard Step 9 already used the same package.

## Verification
- Backend `tsc --noEmit`: **0 errors**. Frontend `tsc --noEmit`: **0 errors**. Prisma client regenerated; `start.sh db push` applies `CompanySettings.currency` on first boot.
- Full `next build` not run in this sandbox — run it before deploying.

## Known follow-ups
- Reports module keeps its server-side PDFKit PDFs (already real vector PDFs, not canvas) — candidates to migrate to jsPDF if you want everything client-side.
- The Company address City/State inputs on the General settings tab can adopt StateCitySelect for full dropdown coverage.
