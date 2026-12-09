import { MonthlyTdsService } from './monthly-tds.service';
import { calculateTds } from './tds-calculator.util';

describe('MonthlyTdsService', () => {
  let service: MonthlyTdsService;

  beforeEach(() => {
    service = new MonthlyTdsService();
  });

  // ─────────────────────────────────────────────────────────────
  // NEW regime (Budget 2025 slabs, ₹75k standard deduction, 87A rebate)
  // ─────────────────────────────────────────────────────────────

  it('NEW regime ₹60k/month gross → fully rebated (zero TDS)', () => {
    // Annual gross 7,20,000 − 75,000 std deduction = 6,45,000 taxable.
    // Slab tax ₹12,250 < ₹60,000 rebate (taxable ≤ ₹12L) → zero tax.
    const result = service.computeMonthlyTds({
      monthlyGross: 60000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
    });

    expect(result.regime).toBe('NEW');
    expect(result.annualTaxable).toBe(645000);
    expect(result.standardDeduction).toBe(75000);
    expect(result.rebateApplied).toBe(true);
    expect(result.annualTax).toBe(0);
    expect(result.monthlyTds).toBe(0);
    // Slab breakdown: slab tax before rebate
    const slabTaxSum = result.slabs.reduce((sum, s) => sum + s.tax, 0);
    expect(slabTaxSum).toBeCloseTo(12250, 0);
    expect(result.slabs[0]).toEqual({
      from: 0,
      to: 400000,
      rate: 0,
      tax: 0,
    });
  });

  it('NEW regime ₹1.1L/month gross → marginal relief just above ₹12L', () => {
    // Annual 13,20,000 − 75,000 = 12,45,000 taxable.
    // Slab tax 66,750; excess income 45,000 → rebate capped at 21,750
    // (marginal relief) → tax 45,000 + 4% cess = 46,800 → ₹3,900/month.
    const result = service.computeMonthlyTds({
      monthlyGross: 110000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
    });

    expect(result.annualTaxable).toBe(1245000);
    expect(result.rebateApplied).toBe(true);
    expect(result.annualTax).toBe(46800);
    expect(result.monthlyTds).toBe(3900);
  });

  it('NEW regime ₹2L/month gross → no rebate, top-band 25%', () => {
    // Annual 24,00,000 − 75,000 = 23,25,000 taxable (above ₹12L → no rebate).
    const result = service.computeMonthlyTds({
      monthlyGross: 200000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
    });

    expect(result.annualTaxable).toBe(2325000);
    expect(result.rebateApplied).toBe(false);
    expect(result.annualTax).toBe(292500);
    expect(result.monthlyTds).toBe(24375);
    expect(result.slabs[result.slabs.length - 1]).toEqual({
      from: 2000000,
      to: 2325000,
      rate: 0.25,
      tax: 81250,
    });
  });

  it('NEW regime matches the shared calculateTds() engine', () => {
    const result = service.computeMonthlyTds({
      monthlyGross: 125000,
      regime: 'NEW',
      insurance80c: 12000,
      insurance80d: 3000,
    });
    const reference = calculateTds({
      annualGrossSalary: 125000 * 12,
      annualBasicSalary: 125000 * 12,
      annualHraReceived: 0,
      regime: 'NEW',
      tdsAlreadyPaid: 0,
      remainingMonthsInFY: 12,
    });
    expect(result.monthlyTds).toBe(reference.monthlyTds);
    expect(result.annualTaxable).toBe(reference.taxableIncome);
    expect(result.annualTax).toBe(reference.totalAnnualTax);
    expect(result.standardDeduction).toBe(75000);
  });

  it('NEW regime: insurance premiums give NO tax benefit', () => {
    const without = service.computeMonthlyTds({
      monthlyGross: 90000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
    });
    const withInsurance = service.computeMonthlyTds({
      monthlyGross: 90000,
      regime: 'NEW',
      insurance80c: 15000,
      insurance80d: 5000,
      other80c: 50000,
      other80d: 10000,
    });
    expect(withInsurance.annualTaxable).toBe(without.annualTaxable);
    expect(withInsurance.annualTax).toBe(without.annualTax);
    expect(withInsurance.monthlyTds).toBe(without.monthlyTds);
  });

  it('NEW regime: employer NPS (80CCD(2)) stays deductible, capped at 14%', () => {
    // Annual 18,00,000; NPS 2,52,000 (exactly 14%) → effective 15,48,000
    // → taxable 14,73,000.
    const withNps = service.computeMonthlyTds({
      monthlyGross: 150000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
      npsEmployerAnnual: 252000,
    });
    const withoutNps = service.computeMonthlyTds({
      monthlyGross: 150000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
    });

    expect(withNps.annualTaxable).toBe(1473000);
    expect(withNps.annualTax).toBe(104988);
    expect(withNps.monthlyTds).toBe(8749);
    expect(withoutNps.annualTaxable).toBe(1725000);
    expect(withoutNps.monthlyTds).toBe(12567);
    // Over-cap contribution is clamped to 14% of salary
    const clamped = service.computeMonthlyTds({
      monthlyGross: 150000,
      regime: 'NEW',
      insurance80c: 0,
      insurance80d: 0,
      npsEmployerAnnual: 999999,
    });
    expect(clamped.annualTaxable).toBe(1473000);
  });

  // ─────────────────────────────────────────────────────────────
  // OLD regime (₹50k std deduction, 80C/80D, ₹5L 87A rebate)
  // ─────────────────────────────────────────────────────────────

  it('OLD regime: 80C/80D insurance premiums lower the tax', () => {
    // Annual 9,60,000. With 80C 1,50,000 + 80D 24,000 → taxable 7,36,000.
    const withInsurance = service.computeMonthlyTds({
      monthlyGross: 80000,
      regime: 'OLD',
      insurance80c: 150000,
      insurance80d: 24000,
    });
    const withoutInsurance = service.computeMonthlyTds({
      monthlyGross: 80000,
      regime: 'OLD',
      insurance80c: 0,
      insurance80d: 0,
    });

    expect(withInsurance.annualTaxable).toBe(736000);
    expect(withInsurance.annualTax).toBe(62088);
    expect(withInsurance.monthlyTds).toBe(5174);
    expect(withoutInsurance.annualTaxable).toBe(910000);
    expect(withoutInsurance.annualTax).toBe(98280);
    expect(withoutInsurance.monthlyTds).toBe(8190);
    // Insurance saves ₹36,192 of annual tax
    expect(withoutInsurance.annualTax - withInsurance.annualTax).toBeCloseTo(
      36192,
      0,
    );
  });

  it('OLD regime: 80C is capped at ₹1.5L across insurance + other', () => {
    // 80C declared 2,00,000 (1,60,000 insurance + 40,000 other) → allowed 1,50,000.
    // Annual 9,60,000 − 50,000 − 1,50,000 − 24,000 = 7,36,000 (same as at-cap case).
    const result = service.computeMonthlyTds({
      monthlyGross: 80000,
      regime: 'OLD',
      insurance80c: 160000,
      insurance80d: 24000,
      other80c: 40000,
    });
    expect(result.annualTaxable).toBe(736000);
    expect(result.monthlyTds).toBe(5174);
  });

  it('OLD regime: senior citizens get the ₹50k 80D cap, others ₹25k', () => {
    const base = {
      monthlyGross: 60000,
      regime: 'OLD' as const,
      insurance80c: 0,
      insurance80d: 50000,
    };
    const senior = service.computeMonthlyTds({ ...base, age: 65 });
    const nonSenior = service.computeMonthlyTds({ ...base, age: 45 });

    // Senior: 7,20,000 − 50,000 − 50,000 = 6,20,000 taxable
    expect(senior.annualTaxable).toBe(620000);
    expect(senior.annualTax).toBe(37960);
    expect(senior.monthlyTds).toBe(3163);
    // Non-senior: 80D clamped to 25,000 → 6,45,000 taxable
    expect(nonSenior.annualTaxable).toBe(645000);
    expect(nonSenior.annualTax).toBe(43160);
    expect(nonSenior.monthlyTds).toBe(3597);

    // Even an 80,000 senior declaration clamps to 50,000
    const clamped = service.computeMonthlyTds({
      ...base,
      insurance80d: 80000,
      other80d: 10000,
      age: 70,
    });
    expect(clamped.annualTaxable).toBe(620000);
  });

  it('OLD regime: HRA exemption reduces taxable income', () => {
    const result = service.computeMonthlyTds({
      monthlyGross: 80000,
      regime: 'OLD',
      insurance80c: 150000,
      insurance80d: 24000,
      hraExemptAnnual: 96000,
    });
    expect(result.annualTaxable).toBe(640000);
    expect(result.annualTax).toBe(42120);
    expect(result.monthlyTds).toBe(3510);
  });

  it('OLD regime: 87A rebate boundary at ₹5L taxable income', () => {
    // Taxable exactly 5,00,000 → full rebate → zero TDS
    const atBoundary = service.computeMonthlyTds({
      monthlyGross: 45833.33,
      regime: 'OLD',
      insurance80c: 0,
      insurance80d: 0,
    });
    expect(atBoundary.annualTaxable).toBe(500000);
    expect(atBoundary.rebateApplied).toBe(true);
    expect(atBoundary.annualTax).toBe(0);
    expect(atBoundary.monthlyTds).toBe(0);

    // ₹1 above the boundary → rebate lost
    const aboveBoundary = service.computeMonthlyTds({
      monthlyGross: 45834,
      regime: 'OLD',
      insurance80c: 0,
      insurance80d: 0,
    });
    expect(aboveBoundary.annualTaxable).toBe(500008);
    expect(aboveBoundary.rebateApplied).toBe(false);
    expect(aboveBoundary.annualTax).toBe(13001.6);
    expect(aboveBoundary.monthlyTds).toBe(1083);
  });

  it('guards against negative / missing amounts', () => {
    const result = service.computeMonthlyTds({
      monthlyGross: -5000,
      regime: 'OLD',
      insurance80c: -100,
      insurance80d: undefined as unknown as number,
    });
    expect(result.annualTaxable).toBe(0);
    expect(result.monthlyTds).toBe(0);
    expect(result.rebateApplied).toBe(false);
  });
});
