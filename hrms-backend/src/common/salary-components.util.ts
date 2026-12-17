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

// ---------------------------------------------------------------
// Salary-template mapping (v3.39.0)
// ---------------------------------------------------------------

export interface TemplateDerivedSalary {
  basicSalary: number;
  dearnessAllowance: number;
  hra: number;
  conveyanceAllowance: number;
  medicalAllowance: number;
  specialAllowance: number;
  pfContribution: number;
  taxDeduction: number;
  professionalTax: number;
  customComponents: any[];
}

/**
 * v3.39.0 — derives a full SalaryStructure from a SalaryTemplate and an
 * annual CTC. Single source of truth shared by the payroll bulk-assign flow
 * and the employee bulk-import template mapping:
 *   basic  = monthly CTC × basicPercentOfCtc
 *   hra    = monthly CTC × hraPercentOfCtc
 *   DA     = monthly CTC × dearnessPercentOfCtc
 *   PF     = basic × pfPercentOfBasic (employer contribution)
 *   conveyance / medical / prof tax = fixed amount, or % of CTC when the
 *                                     template flags isXxxPercent
 *   custom components resolve PERCENT_OF_CTC / PERCENT_OF_BASIC / FIXED
 *   special allowance absorbs the remainder so the components sum to CTC.
 */
export function buildStructureFromSalaryTemplate(
  template: any,
  annualCtc: number,
): TemplateDerivedSalary {
  const monthlyCtc = annualCtc / 12;

  const basic = monthlyCtc * ((Number(template.basicPercentOfCtc) || 0) / 100);
  const hra = monthlyCtc * ((Number(template.hraPercentOfCtc) || 0) / 100);
  const pf = basic * ((Number(template.pfPercentOfBasic) || 0) / 100);

  const conveyance = template.isConveyancePercent
    ? monthlyCtc * ((Number(template.conveyanceFixed) || 0) / 100)
    : Number(template.conveyanceFixed) || 0;

  const medical = template.isMedicalPercent
    ? monthlyCtc * ((Number(template.medicalFixed) || 0) / 100)
    : Number(template.medicalFixed) || 0;

  const profTax = template.isProfTaxPercent
    ? monthlyCtc * ((Number(template.profTaxFixed) || 0) / 100)
    : Number(template.profTaxFixed) || 0;

  const daPercent = Number(template.dearnessPercentOfCtc) || 0;
  const dearnessAllowance = daPercent > 0 ? monthlyCtc * (daPercent / 100) : 0;

  let customEarningsTotal = 0;
  const calculatedCustom = (
    Array.isArray(template.customComponents) ? template.customComponents : []
  ).map((comp: any) => {
    let calculatedValue = Number(comp.value) || 0;
    if (comp.calculationType === 'PERCENT_OF_CTC') {
      calculatedValue = monthlyCtc * (Number(comp.value) / 100);
    } else if (comp.calculationType === 'PERCENT_OF_BASIC') {
      calculatedValue = basic * (Number(comp.value) / 100);
    }
    calculatedValue = Math.round(calculatedValue);
    if (comp.type === 'EARNING') {
      customEarningsTotal += calculatedValue;
    }
    return { ...comp, value: calculatedValue };
  });

  const fixedComponents =
    basic +
    hra +
    dearnessAllowance +
    conveyance +
    medical +
    pf +
    customEarningsTotal;
  const special = monthlyCtc - fixedComponents;

  return {
    basicSalary: Math.round(basic),
    dearnessAllowance: Math.round(dearnessAllowance),
    hra: Math.round(hra),
    conveyanceAllowance: Math.round(conveyance),
    medicalAllowance: Math.round(medical),
    specialAllowance: Math.round(special > 0 ? special : 0),
    pfContribution: Math.round(pf),
    taxDeduction: 0, // Defaults to 0, same as the single-assign flow
    professionalTax: Math.round(profTax),
    customComponents: calculatedCustom,
  };
}
