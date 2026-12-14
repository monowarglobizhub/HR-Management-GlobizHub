/**
 * ONE shared statutory wage engine for PF / EPS / ESI — used by the monthly
 * payroll run (payroll.service.ts), the EPFO calculator, the ESIC calculator,
 * the statutory challans/ECR and every register/report export, so the numbers
 * can never drift apart.
 *
 * Methodology is the customer's ground-truth Register of Wages
 * (Form No. XXVII [Rule 78(1)(a)], "Orginal ZNS LABS PAYROLL - PF (1).xlsx",
 * Tamil Nadu), verified row by row:
 *   - EPF Wages   = min(basic + DA *earned*, statutory wage ceiling) — the
 *                   ceiling is DATE-AWARE: ₹15,000 (legacy) before
 *                   17 Sep 2026, ₹25,000 from 17 Sep 2026 onwards (EPF
 *                   Schemes 2026). Historical months stay on the legacy
 *                   ₹15,000 ceiling per the customer Register of Wages:
 *                   KIRUBAKARAN Aug: 27,000 + 10,800 → 15,000;
 *                   MAKIMA: 10,000 + 4,000 → 14,000;
 *                   ALEENA (LOP 2/31): 9,355 + 3,742 → 13,097.
 *   - Employee PF = round(EPF wages × 12%)              — 15,000→1,800;
 *                   14,000→1,680; 13,097→1,572; 11,106→1,333.
 *   - Employer PF = round(EPF wages × 12%) (same as EE — register col 31),
 *                   split into EPS = min(round(EPF wages × 8.33%), ₹1,250)
 *                   (8.33% of the legacy ₹15,000 ceiling = ₹1,249.50 → ₹1,250)
 *                   and EPF (A/c 2, 3.67%) = employer PF − EPS.
 *   - ESI applies when gross *earned* ≤ ₹21,000:
 *                   EE = ceil(gross earned × 0.75%)     — 20,000→150;
 *                   18,710→141; 15,866→119.
 *                   ER = ceil(gross earned × 3.25%)     — 20,000→650;
 *                   18,710→609; 15,866→516.
 */

/**
 * Legacy EPF wage ceiling — ₹15,000/month. Applies to wage months BEFORE
 * 17 Sep 2026 (kept as the named constant for backwards compatibility and
 * because historical registers/challans were computed on it).
 */
export const EPF_WAGE_CEILING = 15000;
/**
 * EPF wage ceiling from 17 Sep 2026 — ₹25,000/month (EPF Schemes 2026:
 * the statutory wage ceiling for EPF/EPS/EDLI coverage rises from ₹15,000
 * to ₹25,000 w.e.f. 17-09-2026). Only wage months ON/AFTER that date use it.
 */
export const EPF_WAGE_CEILING_2026 = 25000;
/** Date the ₹25,000 ceiling takes effect (EPF Schemes 2026, w.e.f. 17 Sep 2026). */
export const EPF_WAGE_CEILING_2026_EFFECTIVE = new Date('2026-09-17T00:00:00Z');

/**
 * Date-aware statutory EPF wage ceiling. Wage periods before 17 Sep 2026
 * are capped at the legacy ₹15,000; periods on/after that date at ₹25,000.
 * Callers computing a MONTHLY payroll should pass the middle of the wage
 * month (e.g. new Date(Date.UTC(year, month - 1, 15))) so historical months
 * always stay on the legacy ceiling.
 */
export function getEpfoWageCeiling(onDate: Date = new Date()): number {
  return onDate >= EPF_WAGE_CEILING_2026_EFFECTIVE
    ? EPF_WAGE_CEILING_2026
    : EPF_WAGE_CEILING;
}

/** EPS max share: 8.33% of ₹15,000 = ₹1,249.50 → ₹1,250. */
export const EPS_MAX_SHARE = 1250;

export const EPF_EE_RATE = 0.12;
export const EPS_RATE = 0.0833;
export const ESI_WAGE_CEILING = 21000; // ₹25,000 for employees with disability
export const ESI_EE_RATE = 0.0075;
export const ESI_ER_RATE = 0.0325;
/** Employee share exempt when daily wage ≤ ₹176 (ESIC rule). */
export const ESI_DAILY_WAGE_EXEMPT = 176;

export interface EpfoSharesInput {
  /** Earned (LOP-prorated) basic wages for the month. */
  earnedBasic: number;
  /** Earned Dearness Allowance for the month (EPF wages = basic + DA). */
  earnedDa?: number;
  /** Voluntary higher PF: contribute on the actual (uncapped) basic + DA. */
  voluntaryHigherPf?: boolean;
  /** Members aged 58+ have no EPS (pension) share. */
  age?: number;
  /**
   * Date that selects the statutory wage ceiling (legacy ₹15,000 before
   * 17 Sep 2026, ₹25,000 from that date). Pass the middle of the wage month
   * (new Date(Date.UTC(year, month - 1, 15))) for monthly payroll runs;
   * defaults to now.
   */
  onDate?: Date;
}

export interface EpfoSharesResult {
  /** EPF wages (min of basic+DA earned and the ceiling) rounded. */
  pfWages: number;
  /** round(pfWages × 12%) — deducted from the employee. */
  employeePf: number;
  /** round(pfWages × 12%) — employer cost, equal to the employee share. */
  employerPf: number;
  /** EPS employer share (A/c 10): min(round(pfWages × 8.33%), ₹1,250), 0 at 58+. */
  eps: number;
  /** EPF employer difference (A/c 2, 3.67%): employerPf − eps. */
  epfDiff: number;
  /** EDLI wages (same ceiling basis). */
  edliWages: number;
}

/**
 * EPF wage basis = earned basic + earned DA. Returns every A/c-wise share.
 */
export function computeEpfoShares(input: EpfoSharesInput): EpfoSharesResult {
  const basic = Math.max(0, Math.round(input.earnedBasic || 0));
  const da = Math.max(0, Math.round(input.earnedDa || 0));
  const wageBasis = basic + da;

  const pfWages = input.voluntaryHigherPf
    ? wageBasis
    : Math.min(wageBasis, getEpfoWageCeiling(input.onDate));

  const employeePf = Math.round(pfWages * EPF_EE_RATE);
  const employerPf = employeePf; // register col 31 equals the employee share

  const isPensionEligible = input.age === undefined || input.age < 58;
  const eps = isPensionEligible
    ? Math.min(Math.round(pfWages * EPS_RATE), EPS_MAX_SHARE)
    : 0;
  const epfDiff = Math.max(0, employerPf - eps);

  return {
    pfWages,
    employeePf,
    employerPf,
    eps,
    epfDiff,
    edliWages: pfWages,
  };
}

export interface EsicSharesInput {
  /** Gross wages EARNED this month (after LOP proration). */
  earnedGross: number;
  /** Days paid/present — drives the daily-wage exemption check. */
  presentDays: number;
  /** Wage ceiling is ₹25,000 for employees with disability. */
  hasDisability?: boolean;
}

export interface EsicSharesResult {
  employeeEsi: number;
  employerEsi: number;
  esiWages: number;
}

/**
 * ESI: applies when the gross EARNED ≤ ₹21,000 (₹25,000 disability).
 * EE = ceil(gross × 0.75%), ER = ceil(gross × 3.25%). Returns null when the
 * employee is out of coverage so callers can leave the columns blank.
 */
export function computeEsicShares(
  input: EsicSharesInput,
): EsicSharesResult | null {
  const wageCeiling = input.hasDisability ? 25000 : ESI_WAGE_CEILING;
  const earnedGross = Math.round(Math.max(0, input.earnedGross || 0));
  if (earnedGross > wageCeiling) return null;

  const presentDays = Math.max(0, input.presentDays || 0);

  // Rule: exemption from employee share for daily wage up to ₹176
  const dailyWage = presentDays > 0 ? earnedGross / presentDays : 0;
  const isExemptDailyWage = dailyWage > 0 && dailyWage <= ESI_DAILY_WAGE_EXEMPT;

  const employeeEsi = isExemptDailyWage
    ? 0
    : Math.ceil(earnedGross * ESI_EE_RATE);
  const employerEsi = Math.ceil(earnedGross * ESI_ER_RATE);

  return { employeeEsi, employerEsi, esiWages: earnedGross };
}
