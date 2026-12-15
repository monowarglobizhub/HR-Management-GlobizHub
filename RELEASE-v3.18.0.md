# GlobizHR v3.18.0 — Release Notes

Statutory correctness per your Register of Wages, employer contributions,
separate PF & ESIC challans, late-coming reporting, Employee Insurance &
Schemes, monthly income tax on payslips.
Backend `nest build` exit 0 · frontend `next build` exit 0 · tsc zero
errors · payroll/attendance/insurance/tax suites 101/101.

## PF & ESIC — now calculated per your Excel sheet (Register of Wages, Form No. XXVII)
Verified against your real rows and built into ONE shared engine used by
payroll run, payslips, ECR, challans and reports (they can no longer drift):
- **EPF Wages = min(Basic + DA after LOP proration, ₹15,000)** — the
  ₹25,000 ceiling previously in the code was wrong; the ₹15,000 classic
  ceiling now drives everything (fixtures pre-verified against your rows:
  27000+10800 → 15000/1800, 10000+4000 → 14000/1680).
- LOP proration: earned = actual × daysWorked/totalDays (12500 × 26/30 →
  10833 — matches your June sheet).
- **Employee PF = round(12%)** and **Employer PF = round(12%)** (EPS
  8.33% capped ₹1,250 + EPF 3.67% within it).
- **ESI applies at gross earned ≤ ₹21,000**: Employee ceil(0.75%),
  Employer ceil(3.25%) (20000 → 150/650; LOP 18709.68 → 141/609).
- **Prof. Tax (TN) = ₹208/month** for gross > ₹12,500 (your flat-208
  practice), ₹115 for ₹7,501–₹12,500; other states keep their slabs.
- Net wages = gross earned − (PF + ESI + PT + insurance + income tax +
  other deductions) — matching your Total Deductions / Net Wages columns.

## Employer deductions shown — not just employee
- Payroll records now store pfWages, employeePf, employerPf, employeeEsi,
  employerEsi, insuranceDeduction, incomeTaxDeduction.
- **Payslips** show an "Employer Contribution" block (Employer PF,
  Employer ESI) and a statutory wages summary (EPF wages / ESI wages).
- Payroll console: Employer PF / Employer ESI columns + month-total chips.
- Registers and the detailed report read the stored values (engine
  fallback for historical months).

## Separate PF and ESIC challans
- **`GET /payroll/pf-challan-xlsx`** — TRRN-style A/c box (A/c 1 EE 12%,
  A/c 10 EPS 8.33%, A/c 2 ER 3.67%, A/c 21 EDLI 0.5%, A/c 22 Admin 0.5%
  min ₹500, TOTAL remittance) + full ECR rows (UAN, wages, EE/EPS/ER).
- **`GET /payroll/esic-challan-xlsx`** — employer code, IP count, wages,
  EE 0.75% / ER 3.25% totals + per-IP rows.
- Both downloadable from the Payroll Console header and the Statutory
  page's Challans tab, with establishment selector.

## Late-coming information
- Attendance workbook gains **Late Days / Late Mins** columns after
  P/A/L/OD, with late rows highlighted.
- New `GET /attendance/late-summary` feeds an admin "Late Coming" card
  (total late days, total minutes, employees late ≥3 days, per-employee
  table) and the register shows "9:58 AM (+12m late)" inline.

## Insurance & Schemes (employee-paid, tax-benefit flagged)
- Admin catalog (Settings → Insurance): schemes of type LIC / HEALTH /
  NPS / OTHER with provider, tax section (80C / 80D), default premium.
- Enrollments per employee (admin adds/approves; employees self-request
  → REQUESTED → admin approves ACTIVE), policy number, monthly premium,
  month filters and totals.
- Premiums flow into payroll as an employee-paid "Insurance" deduction
  line and appear on payslips; under the OLD regime they reduce tax
  (80C ₹1.5L cap, 80D ₹25k/₹50k senior) — under the NEW regime they are
  deducted but give no tax benefit (per current law).

## Monthly income tax on payslips (current financial rules)
- Employees choose their regime in self-service (NEW default):
  **NEW regime** — ₹75,000 standard deduction, Budget 2025 slabs
  (0–4L nil … >24L 30%), 87A rebate ₹60k up to ₹12L with marginal
  relief, 4% cess; **OLD regime** — ₹50k standard deduction, 80C/80D
  (insurance counts), HRA exemption, old slabs + rebate.
- Annual projection (monthly gross × 12) → annual tax → **monthly TDS =
  round(annual tax / 12)**, stored per payroll record and shown on the
  payslip as Income Tax (TDS). The existing 194J flat-rate path for
  professional fees is untouched.

## Deploy
Both packages bumped to `3.18.0`. `start.sh` as usual — `prisma db push`
on boot creates the new insurance tables + payroll columns; no new
dependencies.
