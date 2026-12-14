import { calculateStateProfessionalTax } from './statutory-compliance/common/state-statutory.util';

/**
 * Statutory and CTC calculation engine according to Indian payroll standards
 * (rates as applicable FY 2026-27):
 * - Basic Salary: 40% - 50% of monthly CTC
 * - HRA: 50% of Basic for Metro, 40% for Non-Metro
 * - Standard Conveyance Allowance: ₹1,600 / mo
 * - Medical Allowance: ₹1,250 / mo
 * - EPF (Employee & Employer): 12% of basic up to the statutory wage ceiling
 *   ₹15,000 (customer Register of Wages methodology — Form No. XXVII
 *   [Rule 78(1)(a)], "Orginal ZNS LABS PAYROLL - PF (1).xlsx") → max ₹1,800/mo
 * - Professional Tax: Tamil Nadu practice per the customer register —
 *   ₹208/mo flat for gross > ₹12,500 (₹115/mo for ₹7,501–₹12,500)
 * - Special Allowance: balancing figure to reconcile Gross = CTC - Employer PF
 * - TDS (Income Tax): New Tax Regime slabs (Budget 2025, unchanged by
 *   Budget 2026) with standard deduction ₹75,000 and section 87A rebate
 *   (zero tax for total income up to ₹12,00,000 + marginal relief above it)
 */

export const EPF_WAGE_CEILING = 15000; // customer Register of Wages methodology (Form XXVII)
export const EPS_MAX_SHARE = 1250; // 8.33% of ₹15,000, rounded to whole rupee

export interface CtcCalculationInput {
  annualCTC: number;
  isMetro?: boolean;
  optOutPF?: boolean;
}

export interface CtcBreakdown {
  annualCTC: number;
  monthlyCTC: number;
  earnings: {
    basicSalary: number;
    hra: number;
    conveyanceAllowance: number;
    medicalAllowance: number;
    specialAllowance: number;
    otherAllowances: number;
    grossSalary: number;
  };
  deductions: {
    employeePf: number;
    employerPf: number;
    professionalTax: number;
    estimatedTds: number;
    totalDeductions: number;
  };
  netTakeHome: number;
  /** Code on Wages 2019 §7 "50% of remuneration" wage-split validation. */
  wageSplit: WageSplitValidation;
}

export interface WageSplitValidationInput {
  /** Total fixed monthly cost-to-company used as the split denominator. */
  monthlyCtc: number;
  basic: number;
  da: number;
  hra: number;
  conveyance: number;
  medical: number;
  specialAllowance: number;
  otherAllowances: number;
}

export interface WageSplitValidation {
  /** HRA + conveyance + medical + special + other allowances (the excluded components). */
  excludedTotal: number;
  /** excludedTotal as a percentage of monthlyCtc, rounded to 1 decimal. */
  excludedSharePct: number;
  /** true when the excluded components stay within 50% of monthlyCtc. */
  compliant: boolean;
  /** Amount by which the excluded components exceed the 50% limit (0 when compliant). */
  addBackToWages: number;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Code on Wages, 2019 — §7(3) read with §2(y) / §7(1): while computing the
 * "wages" on which statutory levies (EPF/ESI/gratuity) are based, the
 * prescribed allowances (HRA, conveyance, overtime, commission…) are
 * EXCLUDED, and if such allowances exceed 50% of the total remuneration the
 * excess must be ADDED BACK to wages. This validator flags a salary split
 * whose excluded allowances breach that 50% rule and quantifies the
 * add-back, so structures can be redesigned before they go live.
 */
export function validateWageSplit50(
  input: WageSplitValidationInput,
): WageSplitValidation {
  const monthlyCtc = Math.max(0, Number(input.monthlyCtc) || 0);
  const excludedTotal = Math.max(
    0,
    (Number(input.hra) || 0) +
      (Number(input.conveyance) || 0) +
      (Number(input.medical) || 0) +
      (Number(input.specialAllowance) || 0) +
      (Number(input.otherAllowances) || 0),
  );
  const halfLimit = monthlyCtc / 2;
  const excludedSharePct =
    monthlyCtc > 0
      ? Math.round((excludedTotal / monthlyCtc) * 1000) / 10
      : 0;
  const addBackToWages = Math.max(0, excludedTotal - halfLimit);

  return {
    excludedTotal: round2(excludedTotal),
    excludedSharePct: Math.max(0, excludedSharePct),
    compliant: excludedTotal <= halfLimit,
    addBackToWages: round2(addBackToWages),
  };
}

export function calculateCtcBreakdown(
  input: CtcCalculationInput,
): CtcBreakdown {
  const annualCTC = Math.max(0, input.annualCTC);
  const monthlyCTC = Math.round(annualCTC / 12);

  // 1. Basic Salary (40% of CTC)
  const basicSalary = Math.round(monthlyCTC * 0.4);

  // 2. HRA (50% of Basic if Metro, 40% otherwise)
  const hraRate = input.isMetro ? 0.5 : 0.4;
  const hra = Math.round(basicSalary * hraRate);

  // 3. Fixed Allowances
  const conveyanceAllowance = 1600;
  const medicalAllowance = 1250;

  // 4. Statutory PF (12% of Basic, capped at the statutory wage ceiling
  //    ₹15,000/mo = ₹1,800/mo — customer Register of Wages methodology)
  let employeePf = 0;
  let employerPf = 0;
  if (!input.optOutPF) {
    const pfWage = Math.min(basicSalary, EPF_WAGE_CEILING);
    employeePf = Math.round(pfWage * 0.12);
    employerPf = employeePf;
  }

  // 5. Professional Tax — Tamil Nadu practice per the customer Register of
  //    Wages (Form XXVII): ₹208/mo flat for gross > ₹12,500 (₹115/mo for
  //    ₹7,501–₹12,500). TN is the tenant default state.
  const professionalTax =
    calculateStateProfessionalTax({
      state: 'TAMIL NADU',
      grossSalary: monthlyCTC,
      month: 4,
    });

  // 6. Special Allowance = Monthly CTC - (Basic + HRA + Conveyance + Medical + Employer PF)
  const subtotalEarnings =
    basicSalary + hra + conveyanceAllowance + medicalAllowance;
  let specialAllowance = monthlyCTC - employerPf - subtotalEarnings;

  const otherAllowances = 0;
  if (specialAllowance < 0) {
    // If CTC is small, keep specialAllowance at 0 and adjust
    specialAllowance = 0;
  }

  const grossSalary =
    basicSalary +
    hra +
    conveyanceAllowance +
    medicalAllowance +
    specialAllowance +
    otherAllowances;

  // 7. Income Tax (TDS) under New Tax Regime (FY 2025-26 & 2026-27 rules —
  // Budget 2025 slabs, retained by Budget 2026). Standard deduction ₹75,000.
  const taxableAnnual = Math.max(0, annualCTC - 75000);
  let annualTax = 0;

  if (taxableAnnual > 2400000) {
    annualTax += (taxableAnnual - 2400000) * 0.3;
    annualTax += 400000 * 0.25;
    annualTax += 400000 * 0.2;
    annualTax += 400000 * 0.15;
    annualTax += 400000 * 0.1;
    annualTax += 400000 * 0.05;
  } else if (taxableAnnual > 2000000) {
    annualTax += (taxableAnnual - 2000000) * 0.25;
    annualTax += 400000 * 0.2;
    annualTax += 400000 * 0.15;
    annualTax += 400000 * 0.1;
    annualTax += 400000 * 0.05;
  } else if (taxableAnnual > 1600000) {
    annualTax += (taxableAnnual - 1600000) * 0.2;
    annualTax += 400000 * 0.15;
    annualTax += 400000 * 0.1;
    annualTax += 400000 * 0.05;
  } else if (taxableAnnual > 1200000) {
    annualTax += (taxableAnnual - 1200000) * 0.15;
    annualTax += 400000 * 0.1;
    annualTax += 400000 * 0.05;
  } else if (taxableAnnual > 800000) {
    annualTax += (taxableAnnual - 800000) * 0.1;
    annualTax += 400000 * 0.05;
  } else if (taxableAnnual > 400000) {
    annualTax += (taxableAnnual - 400000) * 0.05;
  }

  // Section 87A rebate: zero tax when TOTAL INCOME <= ₹12,00,000 (new regime,
  // rebate max ₹60,000); marginal relief caps tax at (income − ₹12L) just above.
  if (taxableAnnual <= 1200000) {
    annualTax = 0;
  } else {
    const excessIncome = taxableAnnual - 1200000;
    if (annualTax > excessIncome) {
      annualTax = excessIncome; // marginal relief
    }
    // Health and Education Cess @ 4%
    annualTax = Math.round(annualTax * 1.04);
  }

  const estimatedTds = Math.round(annualTax / 12);
  const totalDeductions = employeePf + professionalTax + estimatedTds;
  const netTakeHome = Math.max(0, grossSalary - totalDeductions);

  // Code on Wages 2019 §7 wage-split validation — monthlyCtc is the sum of
  // the fixed wage components plus the fixed employer PF the engine already
  // knows (basic + DA + HRA + conveyance + medical + special + other +
  // employer PF). No DA component is broken out in this CTC engine (0).
  const wageSplit = validateWageSplit50({
    monthlyCtc:
      basicSalary +
      hra +
      conveyanceAllowance +
      medicalAllowance +
      specialAllowance +
      otherAllowances +
      employerPf,
    basic: basicSalary,
    da: 0,
    hra,
    conveyance: conveyanceAllowance,
    medical: medicalAllowance,
    specialAllowance,
    otherAllowances,
  });

  return {
    annualCTC,
    monthlyCTC,
    earnings: {
      basicSalary,
      hra,
      conveyanceAllowance,
      medicalAllowance,
      specialAllowance,
      otherAllowances,
      grossSalary,
    },
    deductions: {
      employeePf,
      employerPf,
      professionalTax,
      estimatedTds,
      totalDeductions,
    },
    netTakeHome,
    wageSplit,
  };
}
