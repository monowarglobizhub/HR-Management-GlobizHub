import { Injectable } from '@nestjs/common';
import { EsicMemberRecord } from './esic-provider.interface';
import {
  computeEsicShares,
  ESI_WAGE_CEILING,
} from '../common/statutory-wage.engine';

export interface EsicCalculationInput {
  ipNumber: string;
  ipName: string;
  grossSalary: number;
  totalWorkingDays: number;
  presentDays: number;
  unpaidLeaves: number;
  rates: Record<string, number>;
  hasDisability?: boolean; // Wage ceiling is 25,000 for employees with disability
}

/**
 * Calculates monthly ESIC contributions. Delegates to the ONE shared statutory
 * wage engine (statutory-wage.engine.ts): ESI applies when the gross earned
 * wages are ≤ ₹21,000 (₹25,000 disability); EE = ceil(0.75%),
 * ER = ceil(3.25%); employee share exempt for daily wage ≤ ₹176.
 */
@Injectable()
export class EsicCalculatorService {
  calculateMember(input: EsicCalculationInput): EsicMemberRecord | null {
    const shares = computeEsicShares({
      earnedGross: input.grossSalary,
      presentDays: input.presentDays,
      hasDisability: input.hasDisability,
    });
    if (!shares) return null;

    const noOfDaysWagesPaid = Math.max(0, input.presentDays);

    return {
      ipNumber: input.ipNumber,
      ipName: input.ipName,
      noOfDaysWagesPaid,
      totalMonthlyWages: shares.esiWages,
      reasonForZeroWages: noOfDaysWagesPaid === 0 ? 1 : 0, // 0 = normal worked, 1 = on leave
      eeContribution: shares.employeeEsi,
      erContribution: shares.employerEsi,
      totalContribution: shares.employeeEsi + shares.employerEsi,
    };
  }
}

// Kept for callers that reference the ceiling constant directly.
export const ESIC_WAGE_CEILING = ESI_WAGE_CEILING;
