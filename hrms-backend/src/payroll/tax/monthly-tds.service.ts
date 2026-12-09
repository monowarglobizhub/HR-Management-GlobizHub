import { Injectable } from '@nestjs/common';
import {
  buildSlabBreakdown,
  calculateTds,
  NEW_REGIME_SLABS,
  OLD_REGIME_SLABS,
} from './tds-calculator.util';

// ─────────────────────────────────────────────────────────────────────────────
// Monthly TDS (Section 192) service — the per-pay-period entry point the
// payroll service calls while building each payslip. It annualizes the
// month's gross salary and computes the income tax under the employee's
// chosen regime, so "income tax per month as per the current financial
// rules" appears on the payslip.
//
// Insurance premiums (employee-paid) are ALWAYS deducted from salary by
// payroll regardless of regime; they only reduce TAX under the OLD regime
// (80C up to ₹1.5L, 80D up to ₹25k / ₹50k senior citizen). Under the NEW
// regime they give no tax benefit.
// ─────────────────────────────────────────────────────────────────────────────

export interface MonthlyTdsInput {
  /** Gross salary for ONE month (before any deductions). */
  monthlyGross: number;
  regime: 'OLD' | 'NEW';
  /** Employee-paid insurance premiums qualifying under 80C for the month × relevant period, ANNUAL basis. */
  insurance80c: number;
  /** Employee-paid health insurance premiums qualifying under 80D, ANNUAL basis. */
  insurance80d: number;
  /** Other 80C investments/declarations (annual). */
  other80c?: number;
  /** Other 80D amounts (annual). */
  other80d?: number;
  /** Already-computed HRA exemption for the year (OLD regime only). */
  hraExemptAnnual?: number;
  /** Employer NPS contribution (80CCD(2)), annual — allowed under BOTH regimes. */
  npsEmployerAnnual?: number;
  /** Employee age — 60+ unlocks the ₹50k senior-citizen 80D cap (OLD regime). */
  age?: number;
}

export interface MonthlyTdsSlabRow {
  from: number;
  to: number;
  rate: number;
  tax: number;
}

export interface MonthlyTdsResult {
  /** Rounded monthly TDS to withhold from this month's salary (≥ 0). */
  monthlyTds: number;
  /** Annual taxable income after standard deduction / exemptions / deductions. */
  annualTaxable: number;
  /** Annual tax INCLUDING 4% health & education cess, after 87A rebate. */
  annualTax: number;
  /** Slab-wise split of the tax on annualTaxable (pre-rebate). */
  slabs: MonthlyTdsSlabRow[];
  regime: 'OLD' | 'NEW';
  standardDeduction: number;
  /** True when the Section 87A rebate reduced the tax. */
  rebateApplied: boolean;
}

const OLD_80C_CAP = 150_000;
const OLD_80D_CAP = 25_000;
const OLD_80D_CAP_SENIOR = 50_000;
const SENIOR_CITIZEN_AGE = 60;
const OLD_87A_INCOME_LIMIT = 500_000;
const CESS_RATE = 0.04;
// 80CCD(2) employer-NPS caps: 10% of salary (OLD) / 14% (NEW). Salary is
// proxied by gross salary when basic + DA is not supplied.
const NPS_EMPLOYER_CAP_OLD = 0.1;
const NPS_EMPLOYER_CAP_NEW = 0.14;

function nonNegative(value: number | undefined | null): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, n);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

@Injectable()
export class MonthlyTdsService {
  computeMonthlyTds(input: MonthlyTdsInput): MonthlyTdsResult {
    const regime = input.regime === 'OLD' ? 'OLD' : 'NEW';
    const monthlyGross = nonNegative(input.monthlyGross);
    const annualGross = Math.round(monthlyGross * 12);

    if (regime === 'NEW') {
      return this.computeNewRegime(input, annualGross);
    }
    return this.computeOldRegime(input, annualGross);
  }

  // ─────────────────────────────────────────────────────────────
  // NEW regime — delegates to the shared Section-192 engine so the 87A
  // rebate + marginal-relief implementation stays in ONE place.
  // Standard deduction ₹75,000; NO chapter VI-A deductions (insurance
  // premiums give no tax benefit); Budget 2025 slabs (0-4L nil … >24L 30%).
  // ─────────────────────────────────────────────────────────────
  private computeNewRegime(
    input: MonthlyTdsInput,
    annualGross: number,
  ): MonthlyTdsResult {
    // 80CCD(2): employer NPS remains deductible under the new regime
    // (115BAC exception), capped at 14% of salary.
    const npsEmployer = Math.min(
      nonNegative(input.npsEmployerAnnual),
      Math.round(annualGross * NPS_EMPLOYER_CAP_NEW),
    );
    const effectiveGross = Math.max(0, annualGross - npsEmployer);

    const result = calculateTds({
      annualGrossSalary: effectiveGross,
      annualBasicSalary: effectiveGross,
      annualHraReceived: 0,
      regime: 'NEW',
      // Full-year projection: no TDS already paid, 12 pay periods
      tdsAlreadyPaid: 0,
      remainingMonthsInFY: 12,
    });

    return {
      monthlyTds: Math.max(0, Math.round(result.totalAnnualTax / 12)),
      annualTaxable: result.taxableIncome,
      annualTax: round2(result.totalAnnualTax),
      slabs: buildSlabBreakdown(result.taxableIncome, NEW_REGIME_SLABS),
      regime: 'NEW',
      standardDeduction: result.standardDeduction,
      rebateApplied: result.rebate87A > 0,
    };
  }

  // ─────────────────────────────────────────────────────────────
  // OLD regime — standard deduction ₹50,000; HRA exemption as provided;
  // 80C capped at ₹1.5L (insurance + other), 80D capped at ₹25k
  // (₹50k for age ≥ 60); old-regime slabs (0-2.5L nil, 2.5-5L 5%,
  // 5-10L 20%, >10L 30%); 87A rebate ₹12,500 up to ₹5L taxable; 4% cess.
  // ─────────────────────────────────────────────────────────────
  private computeOldRegime(
    input: MonthlyTdsInput,
    annualGross: number,
  ): MonthlyTdsResult {
    const standardDeduction = Math.min(50_000, annualGross);
    const hraExempt = Math.min(
      nonNegative(input.hraExemptAnnual),
      annualGross,
    );

    const isSenior = nonNegative(input.age) >= SENIOR_CITIZEN_AGE;
    const allowed80C = Math.min(
      OLD_80C_CAP,
      nonNegative(input.insurance80c) + nonNegative(input.other80c),
    );
    const allowed80D = Math.min(
      isSenior ? OLD_80D_CAP_SENIOR : OLD_80D_CAP,
      nonNegative(input.insurance80d) + nonNegative(input.other80d),
    );
    const npsEmployer = Math.min(
      nonNegative(input.npsEmployerAnnual),
      Math.round(annualGross * NPS_EMPLOYER_CAP_OLD),
    );

    const annualTaxable = Math.max(
      0,
      Math.round(
        annualGross -
          standardDeduction -
          hraExempt -
          allowed80C -
          allowed80D -
          npsEmployer,
      ),
    );

    // Old-regime slab tax (mirrors calculateTds()'s OLD branch)
    let tax = 0;
    if (annualTaxable > 1_000_000) {
      tax += (annualTaxable - 1_000_000) * 0.3;
      tax += 500_000 * 0.2;
      tax += 250_000 * 0.05;
    } else if (annualTaxable > 500_000) {
      tax += (annualTaxable - 500_000) * 0.2;
      tax += 250_000 * 0.05;
    } else if (annualTaxable > 250_000) {
      tax += (annualTaxable - 250_000) * 0.05;
    }

    // Section 87A (old regime): 100% rebate up to ₹12,500 while taxable
    // income ≤ ₹5,00,000 (slab tax at ₹5L is exactly ₹12,500).
    let rebate87A = 0;
    if (annualTaxable <= OLD_87A_INCOME_LIMIT) {
      rebate87A = tax;
    }

    const taxAfterRebate = Math.max(0, tax - rebate87A);
    const cess = Math.round(taxAfterRebate * CESS_RATE);
    const annualTax = taxAfterRebate + cess;

    return {
      monthlyTds: Math.max(0, Math.round(annualTax / 12)),
      annualTaxable,
      annualTax: round2(annualTax),
      slabs: buildSlabBreakdown(annualTaxable, OLD_REGIME_SLABS),
      regime: 'OLD',
      standardDeduction,
      rebateApplied: rebate87A > 0,
    };
  }
}
