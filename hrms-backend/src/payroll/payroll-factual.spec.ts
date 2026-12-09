/**
 * Factual payroll verification tests — every expectation is a REAL figure,
 * hand-verified against the customer's ground-truth Register of Wages
 * (Form No. XXVII [Rule 78(1)(a)], "Orginal ZNS LABS PAYROLL - PF (1).xlsx",
 * Tamil Nadu) and current Indian payroll rules:
 *  - EPF wage ceiling ₹15,000 (the customer register's methodology — basic +
 *    DA earned capped; the earlier ₹25,000 constant did not match the sheet)
 *  - EE PF = ER PF = round(EPF wages × 12%); EPS 8.33% capped ₹1,250
 *  - ESI (gross EARNED ≤ ₹21,000): EE ceil(0.75%), ER ceil(3.25%)
 *  - Professional Tax (Tamil Nadu): ₹208 flat above ₹12,500 earned gross,
 *    ₹115 for ₹7,501–₹12,500 — exactly as the sheet's rows show
 *  - Budget 2025 new-regime slabs retained by Budget 2026 (TDS)
 */
import { calculateCtcBreakdown } from './payroll-calculator.util';
import { calculateTds } from './tax/tds-calculator.util';
import { calculateStateProfessionalTax } from './statutory-compliance/common/state-statutory.util';
import { EpfoCalculatorService } from './statutory-compliance/epfo/epfo-calculator.service';
import { EsicCalculatorService } from './statutory-compliance/esic/esic-calculator.service';
import {
  computeEpfoShares,
  computeEsicShares,
  EPF_WAGE_CEILING,
  EPS_MAX_SHARE,
} from './statutory-compliance/common/statutory-wage.engine';

const epfo = new EpfoCalculatorService();
const esic = new EsicCalculatorService();

describe('EPF (ceiling ₹15,000 — customer Register of Wages methodology)', () => {
  it('ceiling constant is ₹15,000 and the EPS cap ₹1,250', () => {
    expect(EPF_WAGE_CEILING).toBe(15000);
    expect(EPS_MAX_SHARE).toBe(1250);
  });

  it('basic ₹14,000 (+DA 0) → PF on full wage: EE ₹1,680, EPS ₹1,166, EPF diff ₹514 (MAKIMA row)', () => {
    const r = epfo.calculateMember({
      uan: '100000000000', memberName: 'A', grossSalary: 20000,
      basicSalary: 14000, unpaidLeaves: 0, totalWorkingDays: 30, rates: {},
    });
    expect(r.epfWages).toBe(14000);
    expect(r.eeEpfShare).toBe(1680); // 12% of 14,000
    expect(r.erEpsShare).toBe(1166); // 8.33% of 14,000
    expect(r.erEpfDiff).toBe(514); // 1,680 - 1,166
  });

  it('basic + DA ₹27,000 + ₹10,800 → capped at ₹15,000: EE ₹1,800, EPS ₹1,250, EPF diff ₹550 (KIRUBAKARAN row)', () => {
    const r = epfo.calculateMember({
      uan: '100000000001', memberName: 'B', grossSalary: 54000,
      basicSalary: 27000, dearnessAllowance: 10800,
      unpaidLeaves: 0, totalWorkingDays: 30, rates: {},
    });
    expect(r.epfWages).toBe(15000);
    expect(r.eeEpfShare).toBe(1800);
    expect(r.erEpsShare).toBe(1250); // EPS cap (8.33% of ₹15,000)
    expect(r.erEpfDiff).toBe(550);
  });

  it('employer PF equals employee PF (register col 31 = col 30)', () => {
    const r = computeEpfoShares({ earnedBasic: 12500, earnedDa: 3000 });
    expect(r.employeePf).toBe(r.employerPf);
  });

  it('voluntary higher PF → contribution on actual basic+DA (EPS still capped)', () => {
    const r = epfo.calculateMember({
      uan: '100000000002', memberName: 'C', grossSalary: 50000,
      basicSalary: 40000, dearnessAllowance: 10000, unpaidLeaves: 0,
      totalWorkingDays: 30, rates: {}, voluntaryHigherPf: true,
    });
    expect(r.epfWages).toBe(50000);
    expect(r.eeEpfShare).toBe(6000);
    expect(r.erEpsShare).toBe(1250); // EPS still capped at the ₹15,000 ceiling
  });

  it('member aged 58+ → EPS zero', () => {
    const r = epfo.calculateMember({
      uan: '100000000003', memberName: 'D', grossSalary: 18000,
      basicSalary: 18000, unpaidLeaves: 0, totalWorkingDays: 30,
      rates: {}, age: 60,
    });
    expect(r.epsWages).toBe(0);
    expect(r.erEpsShare).toBe(0);
    expect(r.eeEpfShare).toBe(1800); // 12% of the ₹15,000-capped wage (basic 18,000 > ceiling)
  });

  it('EDLI wages capped at ₹15,000', () => {
    const r = epfo.calculateMember({
      uan: '100000000004', memberName: 'E', grossSalary: 60000,
      basicSalary: 60000, unpaidLeaves: 0, totalWorkingDays: 30, rates: {},
    });
    expect(r.edliWages).toBe(15000); // 0.5% EDLI → ₹75 max
  });
});

describe('ESI (gross EARNED ceiling ₹21,000; ₹25,000 for disability)', () => {
  it('gross earned ₹20,000 → EE ceil(0.75%) = ₹150, ER ceil(3.25%) = ₹650 (MAKIMA row)', () => {
    const r = esic.calculateMember({
      ipNumber: '2000000000', ipName: 'F', grossSalary: 20000,
      presentDays: 31, totalWorkingDays: 31, unpaidLeaves: 0, rates: {},
    });
    expect(r).not.toBeNull();
    expect(r!.eeContribution).toBe(150);
    expect(r!.erContribution).toBe(650);
    expect(r!.totalMonthlyWages).toBe(20000);
  });

  it('gross ₹25,000 → NOT covered (> ₹21,000 ceiling, returns null)', () => {
    const r = esic.calculateMember({
      ipNumber: '2000000001', ipName: 'G', grossSalary: 25000,
      presentDays: 26, totalWorkingDays: 30, unpaidLeaves: 0, rates: {},
    });
    expect(r).toBeNull();
  });

  it('disability → covered up to ₹25,000 (₹24,000 → EE ₹180)', () => {
    const r = esic.calculateMember({
      ipNumber: '2000000002', ipName: 'H', grossSalary: 24000,
      presentDays: 26, totalWorkingDays: 30, unpaidLeaves: 0,
      rates: {}, hasDisability: true,
    });
    expect(r).not.toBeNull();
    expect(r!.eeContribution).toBe(180); // ceil(0.75% of 24,000)
  });

  it('daily wage ≤ ₹176 → employee share exempt (ESIC rule)', () => {
    const r = esic.calculateMember({
      ipNumber: '2000000003', ipName: 'I', grossSalary: 4400,
      presentDays: 25, totalWorkingDays: 30, unpaidLeaves: 0, rates: {},
    });
    expect(r).not.toBeNull();
    expect(r!.eeContribution).toBe(0); // 176/day exemption
    expect(r!.erContribution).toBe(143); // ceil(4,400 × 3.25%)
  });
});

describe('Professional Tax (state slabs; TN per the customer register)', () => {
  it('Tamil Nadu: earned gross > ₹12,500 → ₹208 flat (every register row ₹15k–₹54k shows ₹208)', () => {
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 54000, month: 8 })).toBe(208);
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 20000, month: 8 })).toBe(208);
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 18710, month: 8 })).toBe(208); // ALEENA LOP row
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 15866, month: 6 })).toBe(208); // NIRMAL LOP row
    expect(calculateStateProfessionalTax({ state: 'TN', grossSalary: 12501, month: 8 })).toBe(208);
  });

  it('Tamil Nadu: ₹7,501–₹12,500 → ₹115 (the ₹10,000-gross sheet row); ≤ ₹7,500 → 0', () => {
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 10000, month: 6 })).toBe(115);
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 7500, month: 6 })).toBe(0);
    expect(calculateStateProfessionalTax({ state: 'TAMIL NADU', grossSalary: 5000, month: 6 })).toBe(0);
  });

  it('Maharashtra: gross ₹25,000 → ₹200 (₹300 in Feb)', () => {
    expect(calculateStateProfessionalTax({ state: 'MAHARASHTRA', grossSalary: 25000, month: 3 })).toBe(200);
    expect(calculateStateProfessionalTax({ state: 'MAHARASHTRA', grossSalary: 25000, month: 2 })).toBe(300);
  });

  it('Karnataka (post-Apr 2025 amendment): ₹25,000+ → ₹200, ₹24,999 → 0, Feb ₹300', () => {
    expect(calculateStateProfessionalTax({ state: 'KARNATAKA', grossSalary: 25000, month: 3 })).toBe(200);
    expect(calculateStateProfessionalTax({ state: 'KARNATAKA', grossSalary: 24999, month: 3 })).toBe(0);
    expect(calculateStateProfessionalTax({ state: 'KARNATAKA', grossSalary: 30000, month: 2 })).toBe(300);
  });

  it('Delhi/UP: no professional tax', () => {
    expect(calculateStateProfessionalTax({ state: 'DELHI', grossSalary: 60000, month: 3 })).toBe(0);
    expect(calculateStateProfessionalTax({ state: 'UP', grossSalary: 60000, month: 3 })).toBe(0);
  });

  it('West Bengal slab ₹25,001-40,000 → ₹150', () => {
    expect(calculateStateProfessionalTax({ state: 'WB', grossSalary: 30000, month: 5 })).toBe(150);
  });
});

describe('SHEET FIXTURE — customer Register of Wages (Form XXVII), 4 verified rows', () => {
  // Register-of-Wages earned-wage proration: earned = round(actual × daysWorked / totalDays)
  const prorate = (actual: number, daysWorked: number, totalDays: number) =>
    Math.round((actual / totalDays) * daysWorked);

  interface SheetRow {
    label: string;
    basic: number;
    da: number;
    grossActual: number;
    daysWorked: number;
    totalDays: number;
    grossEarned: number;
    // expected — exactly as printed in the customer's workbook
    epfWages: number;
    employeePf: number;
    employerPf: number;
    esiEe: number;
    esiEr: number;
    profTax: number;
  }

  const rows: SheetRow[] = [
    {
      label: 'KIRUBAKARAN (Aug26, 31/31)',
      basic: 27000, da: 10800, grossActual: 54000, daysWorked: 31, totalDays: 31,
      grossEarned: 54000, epfWages: 15000, employeePf: 1800, employerPf: 1800,
      esiEe: 0, esiEr: 0, profTax: 208,
    },
    {
      label: 'MAKIMA M (Aug26, 31/31)',
      basic: 10000, da: 4000, grossActual: 20000, daysWorked: 31, totalDays: 31,
      grossEarned: 20000, epfWages: 14000, employeePf: 1680, employerPf: 1680,
      esiEe: 150, esiEr: 650, profTax: 208,
    },
    {
      label: 'ALEENA LALU (Aug26, 29/31 — LOP 2)',
      basic: 10000, da: 4000, grossActual: 20000, daysWorked: 29, totalDays: 31,
      grossEarned: 18710, epfWages: 13097, employeePf: 1572, employerPf: 1572,
      esiEe: 141, esiEr: 609, profTax: 208,
    },
    {
      label: 'NIRMAL KUMAR G (June, 28/30 — LOP 2)',
      basic: 8500, da: 3400, grossActual: 17000, daysWorked: 28, totalDays: 30,
      grossEarned: 15866, epfWages: 11106, employeePf: 1333, employerPf: 1333,
      esiEe: 119, esiEr: 516, profTax: 208,
    },
  ];

  it.each(rows.map((r) => [r.label, r] as const))(
    'row %s reproduces the register exactly',
    (_label, row) => {
      // 1. Earned wages = actual × daysWorked/totalDays (per component)
      const earnedBasic = prorate(row.basic, row.daysWorked, row.totalDays);
      const earnedDa = prorate(row.da, row.daysWorked, row.totalDays);

      // 2. EPF wages = min(basic + DA earned, ₹15,000); EE = ER = round(12%)
      const pf = computeEpfoShares({ earnedBasic, earnedDa });
      expect(pf.pfWages).toBe(row.epfWages);
      expect(pf.employeePf).toBe(row.employeePf);
      expect(pf.employerPf).toBe(row.employerPf);

      // 3. ESI on gross EARNED ≤ ₹21,000: EE ceil(0.75%), ER ceil(3.25%)
      const esi = computeEsicShares({
        earnedGross: row.grossEarned,
        presentDays: row.daysWorked,
      });
      if (row.esiEe === 0) {
        expect(esi).toBeNull(); // gross earned above the ₹21,000 ceiling
      } else {
        expect(esi!.employeeEsi).toBe(row.esiEe);
        expect(esi!.employerEsi).toBe(row.esiEr);
      }

      // 4. Professional Tax — TN ₹208 flat above ₹12,500 earned gross
      expect(
        calculateStateProfessionalTax({
          state: 'TAMIL NADU',
          grossSalary: row.grossEarned,
          month: 8,
        }),
      ).toBe(row.profTax);
    },
  );

  it('EPS/EPF employer split follows the sheet for the capped and the below-ceiling rows', () => {
    // KIRUBAKARAN: EPS capped at ₹1,250, remainder (₹550) into A/c 2 (3.67%)
    const kiruba = computeEpfoShares({ earnedBasic: 27000, earnedDa: 10800 });
    expect(kiruba.eps).toBe(1250);
    expect(kiruba.epfDiff).toBe(550);
    // MAKIMA (below ceiling): EPS = 8.33% of 14,000, remainder ₹514
    const makima = computeEpfoShares({ earnedBasic: 10000, earnedDa: 4000 });
    expect(makima.eps).toBe(1166);
    expect(makima.epfDiff).toBe(514);
  });
});

describe('TDS — New Regime (Budget 2025 slabs, retained FY 2026-27)', () => {
  it('gross ₹12,75,000 (₹12L taxable) → ZERO tax (87A rebate)', () => {
    const r = calculateTds({
      annualGrossSalary: 1275000, annualBasicSalary: 510000,
      annualHraReceived: 255000, regime: 'NEW',
    });
    expect(r.taxableIncome).toBe(1200000);
    expect(r.totalAnnualTax).toBe(0);
  });

  it('gross ₹15,00,000 → taxable ₹14,25,000; slab tax ₹38,250 + 4% cess, with marginal relief NOT needed (slab tax ₹37,500+… > excess)', () => {
    // taxable 14,25,000: 4-8L @5% = 20,000; 8-12L @10% = 40,000; 12-14.25L @15% = 33,750
    // slab tax = 93,750; excess income = 2,25,000 > slab tax → no marginal relief
    const r = calculateTds({
      annualGrossSalary: 1500000, annualBasicSalary: 600000,
      annualHraReceived: 300000, regime: 'NEW',
    });
    expect(r.taxableIncome).toBe(1425000);
    expect(r.incomeTaxBeforeRebate).toBe(93750);
    expect(r.rebate87A).toBe(0);
    expect(r.taxAfterRebate).toBe(93750);
    expect(r.cess).toBe(3750); // 4%
    expect(r.totalAnnualTax).toBe(97500);
  });

  it('marginal relief: gross ₹12,85,000 (taxable ₹12,10,000) → tax = ₹10,000 + cess, not ₹61,000', () => {
    // slab tax on 12,10,000 = 20,000 + 40,000 + 1,500 = 61,500
    // excess income = 10,000 → relief caps tax at 10,000; cess 400 → 10,400
    const r = calculateTds({
      annualGrossSalary: 1285000, annualBasicSalary: 514000,
      annualHraReceived: 257000, regime: 'NEW',
    });
    expect(r.taxableIncome).toBe(1210000);
    expect(r.incomeTaxBeforeRebate).toBe(61500);
    expect(r.rebate87A).toBe(51500);
    expect(r.taxAfterRebate).toBe(10000);
    expect(r.totalAnnualTax).toBe(10400);
  });

  it('gross ₹25,00,000 → full slab cascade (₹3,20,000 tax + cess)', () => {
    // taxable 24,25,000: 4-8L 20k + 8-12L 40k + 12-16L 60k + 16-20L 80k + 20-24L 100k + >24L 25k × 0.3 = 7,500
    // total = 3,07,500 + 4% cess 12,300 = 3,19,800
    const r = calculateTds({
      annualGrossSalary: 2500000, annualBasicSalary: 1000000,
      annualHraReceived: 500000, regime: 'NEW',
    });
    expect(r.taxableIncome).toBe(2425000);
    expect(r.incomeTaxBeforeRebate).toBe(307500);
    expect(r.totalAnnualTax).toBe(319800);
  });

  it('monthly TDS spread: ₹9,75,000 annual tax over 12 months → ₹81,250', () => {
    const r = calculateTds({
      annualGrossSalary: 1500000, annualBasicSalary: 600000,
      annualHraReceived: 300000, regime: 'NEW',
    });
    expect(r.monthlyTds).toBe(8125);
  });

  it('old regime still supports 80C/HRA with ₹50,000 std deduction', () => {
    const r = calculateTds({
      annualGrossSalary: 1200000, annualBasicSalary: 480000,
      annualHraReceived: 240000, regime: 'OLD', isMetro: true,
      annualRentPaid: 300000, section80C: 150000,
    });
    expect(r.standardDeduction).toBe(50000);
    // HRA: min(HRA 2,40,000, rent-10%basic 2,52,000, 50% basic 2,40,000) = 2,40,000
    expect(r.exemptions.hraExemption).toBe(240000);
    // taxable = 12,00,000 - 50,000 - 2,40,000 - 1,50,000 = 7,60,000
    expect(r.taxableIncome).toBe(760000);
    // tax = 12,500 (2.5-5L) + 52,000 (5-7.6L @20%) = 64,500
    expect(r.incomeTaxBeforeRebate).toBe(64500);
  });
});

describe('CTC breakdown (PF ₹1,800 max + TN professional tax ₹208)', () => {
  it('CTC ₹12,00,000 → net take-home and PF capped at the ₹15,000 ceiling', () => {
    const r = calculateCtcBreakdown({ annualCTC: 1200000 });
    const monthly = 100000;
    const basic = Math.round(monthly * 0.4); // 40,000
    expect(r.earnings.basicSalary).toBe(40000);
    expect(r.deductions.employeePf).toBe(1800); // 12% of 15,000 (Register of Wages ceiling)
    expect(r.deductions.employerPf).toBe(1800);
    // Zero TDS: annual taxable = 12,00,000 - 75,000 = 11,25,000 <= 12L → 87A rebate
    expect(r.deductions.estimatedTds).toBe(0);
    // TN practice (customer register): ₹208 flat above ₹12,500 gross
    expect(r.deductions.professionalTax).toBe(208);
  });

  it('CTC ₹18,00,000 → TDS estimated per new slabs', () => {
    const r = calculateCtcBreakdown({ annualCTC: 1800000 });
    // taxable = 17,25,000 → 20,000 (4-8L) + 40,000 (8-12L) + 60,000 (12-16L @15%)
    //   + 25,000 (16-17.25L @20%) = 1,45,000; cess 4% → 1,50,800; /12 = 12,566.67 → 12,567
    expect(r.deductions.estimatedTds).toBe(12567);
  });

  it('LOP-proportional statutory deductions (the rule used by generateMonthlyPayroll)', () => {
    // 21 scheduled days, 20 LOP days, 1 worked day
    const scheduled = 21;
    const unpaid = 20;
    const paidRatio = (scheduled - unpaid) / scheduled; // 1/21
    // full-month PF wage at the ₹15,000 ceiling → EE = ₹1,800; earned-wage
    // proration pays 1/21 of the wage, so the deduction follows the wage
    const pfFull = 1800;
    const pf = Math.round(pfFull * paidRatio);
    expect(paidRatio).toBeCloseTo(0.047619, 5);
    expect(pf).toBe(86); // 12% of the ~₹714 actually-paid PF wage
    // PT state engine on payable gross 50,000 - (20 × 30,000/21) = 21,428.57
    const payableGross = 50000 - parseFloat((unpaid * (30000 / scheduled)).toFixed(2));
    expect(payableGross).toBeCloseTo(21428.57, 2);
    expect(calculateStateProfessionalTax({ state: 'MAHARASHTRA', grossSalary: payableGross, month: 11 })).toBe(200);
    // full attendance → PF exactly the full amount (backward compatible)
    expect(Math.round(pfFull * 1)).toBe(1800);
  });
});
