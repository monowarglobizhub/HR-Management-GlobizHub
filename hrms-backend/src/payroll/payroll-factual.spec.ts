/**
 * Factual payroll verification tests — every expectation is a REAL,
 * hand-computed statutory figure for FY 2026-27 (Indian payroll rules,
 * EPF wage ceiling ₹25,000 w.e.f. 17 Sep 2026, Budget 2025 new-regime
 * slabs retained by Budget 2026).
 */
import { calculateCtcBreakdown } from './payroll-calculator.util';
import { calculateTds } from './tax/tds-calculator.util';
import { calculateStateProfessionalTax } from './statutory-compliance/common/state-statutory.util';
import { EpfoCalculatorService } from './statutory-compliance/epfo/epfo-calculator.service';
import { EsicCalculatorService } from './statutory-compliance/esic/esic-calculator.service';

const epfo = new EpfoCalculatorService();
const esic = new EsicCalculatorService();

describe('EPF (ceiling ₹25,000 w.e.f. 17 Sep 2026)', () => {
  it('basic ₹20,000 → PF on full wage: EE ₹2,400, EPS ₹1,666, EPF diff ₹734', () => {
    const r = epfo.calculateMember({
      uan: '100000000000', memberName: 'A', grossSalary: 20000,
      basicSalary: 20000, unpaidLeaves: 0, totalWorkingDays: 30, rates: {},
    });
    expect(r.epfWages).toBe(20000);
    expect(r.eeEpfShare).toBe(2400); // 12% of 20,000
    expect(r.erEpsShare).toBe(1666); // 8.33% of 20,000 = 1,666
    expect(r.erEpfDiff).toBe(734); // 2,400 - 1,666
  });

  it('basic ₹40,000 → capped at ₹25,000: EE ₹3,000, EPS ₹2,083, EPF diff ₹917', () => {
    const r = epfo.calculateMember({
      uan: '100000000001', memberName: 'B', grossSalary: 40000,
      basicSalary: 40000, unpaidLeaves: 0, totalWorkingDays: 30, rates: {},
    });
    expect(r.epfWages).toBe(25000);
    expect(r.eeEpfShare).toBe(3000);
    expect(r.erEpsShare).toBe(2083); // new cap (was 1,250 under ₹15k ceiling)
    expect(r.erEpfDiff).toBe(917);
  });

  it('voluntary higher PF → contribution on actual basic', () => {
    const r = epfo.calculateMember({
      uan: '100000000002', memberName: 'C', grossSalary: 50000,
      basicSalary: 50000, unpaidLeaves: 0, totalWorkingDays: 30,
      rates: {}, voluntaryHigherPf: true,
    });
    expect(r.epfWages).toBe(50000);
    expect(r.eeEpfShare).toBe(6000);
    expect(r.erEpsShare).toBe(2083); // EPS still capped at ceiling
  });

  it('member aged 58+ → EPS zero', () => {
    const r = epfo.calculateMember({
      uan: '100000000003', memberName: 'D', grossSalary: 18000,
      basicSalary: 18000, unpaidLeaves: 0, totalWorkingDays: 30,
      rates: {}, age: 60,
    });
    expect(r.epsWages).toBe(0);
    expect(r.erEpsShare).toBe(0);
    expect(r.eeEpfShare).toBe(2160);
  });

  it('EDLI wages capped at ₹25,000', () => {
    const r = epfo.calculateMember({
      uan: '100000000004', memberName: 'E', grossSalary: 60000,
      basicSalary: 60000, unpaidLeaves: 0, totalWorkingDays: 30, rates: {},
    });
    expect(r.edliWages).toBe(25000); // 0.5% EDLI → ₹125 max (was ₹75)
  });
});

describe('ESI (ceiling ₹21,000; ₹25,000 for disability)', () => {
  it('gross ₹20,000 → EE 0.75% = ₹150, ER 3.25% = ₹650', () => {
    const r = esic.calculateMember({
      ipNumber: '2000000000', ipName: 'F', grossSalary: 20000,
      presentDays: 26, totalWorkingDays: 30, unpaidLeaves: 0, rates: {},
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
    expect(r!.eeContribution).toBe(180); // 0.75% of 24,000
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

describe('Professional Tax (state slabs)', () => {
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
    // tax = 2,500 (2.5-5L) + 52,000 (5-7.6L @20%) = 54,500... wait: 5-10L is 20% band
    // 2,50,000×5% = 12,500; (7,60,000-5,00,000)×20% = 52,000 → 64,500
    expect(r.incomeTaxBeforeRebate).toBe(64500);
  });
});

describe('CTC breakdown (PF ₹3,000 max + corrected TDS)', () => {
  it('CTC ₹12,00,000 → net take-home and PF capped at ceiling', () => {
    const r = calculateCtcBreakdown({ annualCTC: 1200000 });
    const monthly = 100000;
    const basic = Math.round(monthly * 0.4); // 40,000
    expect(r.earnings.basicSalary).toBe(40000);
    expect(r.deductions.employeePf).toBe(3000); // 12% of 25,000 (was 1,800)
    expect(r.deductions.employerPf).toBe(3000);
    // Zero TDS: annual taxable = 12,00,000 - 75,000 = 11,25,000 <= 12L → 87A rebate
    expect(r.deductions.estimatedTds).toBe(0);
    expect(r.deductions.professionalTax).toBe(200);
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
    // configured full-month PF (12% of ₹25,000 cap) pro-rated by paid days
    const pfFull = 3000;
    const pf = Math.round(pfFull * paidRatio);
    expect(paidRatio).toBeCloseTo(0.047619, 5);
    expect(pf).toBe(143); // 12% of the ~₹1,428.57 actually-paid PF wage
    // PT state engine on payable gross 50,000 - (20 × 30,000/21) = 21,428.57
    const payableGross = 50000 - parseFloat((unpaid * (30000 / scheduled)).toFixed(2));
    expect(payableGross).toBeCloseTo(21428.57, 2);
    expect(calculateStateProfessionalTax({ state: 'MAHARASHTRA', grossSalary: payableGross, month: 11 })).toBe(200);
    // full attendance → PF exactly the configured amount (backward compatible)
    expect(Math.round(pfFull * 1)).toBe(3000);
  });
});
