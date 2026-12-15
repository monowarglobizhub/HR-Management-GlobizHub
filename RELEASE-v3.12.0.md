# GlobizHR v3.12.0 — Release Notes

Implementing the CEO's requirements from 08/12/26 + the three items carried
over from v3.11.0. Backend `nest build` exit 0 · frontend `next build` exit 0.

## Carried over from v3.11.0 (now done)

1. **Notifications to Finance Head & Management — without fail (item 6)**
   Every statutory change now notifies all OWNER + HR_HEAD users (type
   PAYROLL, deep link to the statutory page): rule/rate changes (with old →
   new rate and effective date), new/updated PF-ESIC establishments, and
   employee UAN/ESIC-IP updates.
2. **PF/ESIC benefits marquee (item 3)** — scrolling notice strip at the top
   of the employee dashboard: EPF 12% + 8.25% p.a. interest, EPS pension,
   EDLI ₹7 lakh cover, ESIC family medical care, gratuity eligibility, PT
   ₹200/₹300-Feb facts. Pauses on hover, reduced-motion safe, responsive.
3. **Enterprise offer (item 11)** — "Enterprise — Built around your
   requirements" banner card on the pricing section with the 6-point
   requirement list and a "Talk to us" CTA.

## New in this release

4. **Gratuity per Indian norms** — new Gratuity card in the Payroll Console
   (`GET /payroll/gratuity/summary`): Payment of Gratuity Act 1972 formula
   **15/26 × last drawn (Basic + DA) × completed years** (≥6 months rounds up),
   **5-year eligibility**, **₹20,00,000 cap**, plus **4.81% monthly provision**
   per employee, eligibility countdown for staff nearing 5 years, and
   company-wide liability + provision totals.
5. **Payroll country = India** — new **Payroll Country** selector in
   Settings → Payroll (persisted on CompanySettings.payrollCountry, "IN"
   default; other countries shown as coming soon). The sidebar group is now
   **"Payroll (India)"** and the statutory page carries an 🇮🇳 India badge.
   All statutory logic (PF/ESIC/PT/gratuity) is documented as India-specific.
6. **Guided statutory setup** — "Guided Setup (n/5)" checklist at the top of
   the statutory page walking admins through: ① PF establishment + EPFO code,
   ② ESIC establishment + employer code, ③ contribution rates, ④ employee
   UAN / ESIC IP mapping (with where-to-click guidance), ⑤ bulk template
   assignment → payroll → ECR. Steps auto-check from live data and deep-link
   to the right tab.
7. **Bulk salary template assignment** — "Assign to Employees" on every
   template + on the employees page: multi-select ACTIVE employees with
   **Common CTC** (one value) or **Individual CTC** (per-employee values,
   prefilled), one transaction, audit-logged
   (`POST /payroll/templates/bulk-assign`).
8. **Assigned-template visibility** — employees page shows a **Salary
   Template** column (best-effort template match or "Custom / Assigned
   values"), and the bulk-assign dialog shows each employee's currently
   assigned template so you never have to guess again.
9. **Bulk actions on the employees list** — row checkboxes + select-all-
   filtered, bulk bar with **Assign Salary Template** and **Export Selected
   (CSV)** (name/code/dept/DOJ/template/monthly gross…).
10. **On Shift Now** — `GET /schedules/on-shift-now` + a live roster section
    on the schedules page: per-shift cards (ACTIVE NOW / Upcoming / Ended,
    overnight-aware in the company timezone) showing each employee's photo,
    name, code, department, designation and clock-in state, auto-refreshing
    every 60s.
11. **Fixed: DA now persists on salary templates** — `SalaryTemplate.dearnessPercentOfCtc`
    was a form-only field (Prisma rejected it on save); it is now a real
    column, so DA survives template save/assign end-to-end.

## Deploy

Both packages bumped to `3.12.0`. Run `start.sh` as usual — `prisma db push`
applies the new additive columns (`SalaryTemplate.dearnessPercentOfCtc`,
`CompanySettings.payrollCountry`) automatically. No new dependencies.
