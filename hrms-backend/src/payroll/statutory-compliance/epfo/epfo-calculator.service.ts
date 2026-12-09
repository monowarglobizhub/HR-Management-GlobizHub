import { Injectable } from '@nestjs/common';
import { EcrMemberRecord } from './epfo-provider.interface';
import {
  computeEpfoShares,
  EPF_WAGE_CEILING,
  EPS_MAX_SHARE,
} from '../common/statutory-wage.engine';

// Re-exported for existing consumers (statutory challan, ECR generator):
// the values now live in the ONE shared statutory wage engine.
export const EPFO_WAGE_CEILING = EPF_WAGE_CEILING; // ₹15,000
export { EPS_MAX_SHARE }; // ₹1,250 (8.33% of ₹15,000)

export interface EpfoCalculationInput {
  uan: string;
  memberName: string;
  grossSalary: number;
  basicSalary: number;
  /** Earned Dearness Allowance — EPF wages = basic + DA (Register of Wages). */
  dearnessAllowance?: number;
  unpaidLeaves: number;
  totalWorkingDays: number;
  rates: Record<string, number>;
  voluntaryHigherPf?: boolean;
  age?: number;
}

/**
 * Calculates EPFO contribution for an employee for a given month.
 * Delegates the A/c-wise math to the ONE shared statutory wage engine
 * (statutory-wage.engine.ts) so payroll, ECR, challans and reports agree.
 */
@Injectable()
export class EpfoCalculatorService {
  calculateMember(input: EpfoCalculationInput): EcrMemberRecord {
    const isPensionEligible = input.age === undefined || input.age < 58;
    const shares = computeEpfoShares({
      earnedBasic: input.basicSalary,
      earnedDa: input.dearnessAllowance,
      voluntaryHigherPf: input.voluntaryHigherPf,
      age: input.age,
    });

    return {
      uan: input.uan,
      memberName: input.memberName,
      grossWages: Math.round(input.grossSalary),
      epfWages: shares.pfWages,
      // EPS wage basis is zeroed for members aged 58+ (no pension coverage)
      epsWages: isPensionEligible ? shares.pfWages : 0,
      edliWages: shares.edliWages,
      eeEpfShare: shares.employeePf,
      erEpsShare: shares.eps,
      erEpfDiff: shares.epfDiff,
      ncpDays: Math.max(0, input.unpaidLeaves),
      refundOfAdvances: 0,
    };
  }
}
