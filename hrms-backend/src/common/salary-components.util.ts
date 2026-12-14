/**
 * v3.23.0 — Salary component derivation shared by the employee import, the
 * Register of Wages (Form XXVII) and the finance phase breakdown.
 *
 * The customer's Register of Wages workbook ("Orginal ZNS LABS PAYROLL - PF")
 * fixes the structure of a quoted salary:
 *   Basic 50% · DA 20% · HRA 10% · Other cash payments = remainder
 * and the statutory rules applied on top:
 *   EPF wages  = min(70% × gross, 15,000)   → EE/ER PF = min(12%, cap 1,800)
 *   ESI        = only when gross ≤ 21,000 (EE 0.75% / ER 3.25% of earned gross)
 *   Prof. Tax  = Tamil Nadu monthly slab 25 / 53 / 115 / 171 / 208
 */

export type SalaryBasis = 'GROSS' | 'BASIC' | 'CTC_ANNUAL' | 'NONE';

export const PT_SLABS = [
  { min: 12501, amount: 208 },
  { min: 10001, amount: 171 },
  { min: 7501, amount: 115 },
  { min: 5001, amount: 53 },
  { min: 3501, amount: 25 },
  { min: 0, amount: 0 },
] as const;

/** Tamil Nadu monthly professional tax slab (Form XXVII methodology). */
export function professionalTaxForMonthlyGross(gross: number): number {
  for (const slab of PT_SLABS) {
    if (gross >= slab.min) return slab.amount;
  }
  return 0;
}

export interface DerivedSalary {
  basicSalary: number;
  dearnessAllowance: number;
  hra: number;
  otherAllowances: number;
  pfContribution: number;
  professionalTax: number;
}

/**
 * Derive the full SalaryStructure from one quoted figure.
 *  - GROSS      → the figure is the monthly gross (register column T)
 *  - BASIC      → the figure is monthly basic; gross = figure ÷ 50%
 *  - CTC_ANNUAL → the figure is annual CTC; gross = figure ÷ 12
 */
export function deriveSalaryComponents(
  amount: number,
  basis: Exclude<SalaryBasis, 'NONE'>,
): DerivedSalary {
  let gross = amount;
  if (basis === 'CTC_ANNUAL') gross = amount / 12;
  if (basis === 'BASIC') gross = amount / 0.5;

  const basic = Math.round(gross * 0.5);
  const da = Math.round(gross * 0.2);
  const hra = Math.round(gross * 0.1);
  const otherAllowances = Math.max(0, Math.round(gross - basic - da - hra));

  // EPF wage = min(70% × gross, ₹15,000) → EE PF = min(12% × EPF wage, ₹1,800)
  const epfWages = Math.min(Math.round(gross * 0.7), 15000);
  const pfContribution = Math.min(Math.round(epfWages * 0.12), 1800);

  return {
    basicSalary: basic,
    dearnessAllowance: da,
    hra,
    otherAllowances,
    pfContribution,
    professionalTax: professionalTaxForMonthlyGross(gross),
  };
}
