import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { StatutoryRulesService } from '../common/statutory-rules.service';
import { EpfoCalculatorService, EPFO_WAGE_CEILING, EPS_MAX_SHARE } from '../epfo/epfo-calculator.service';
import { EcrMemberRecord } from '../epfo/epfo-provider.interface';
import { EsicCalculatorService } from '../esic/esic-calculator.service';
import { EsicMemberRecord } from '../esic/esic-provider.interface';
import { GenerateStatutoryFileDto } from '../dto/statutory-operations.dto';

const ESIC_WAGE_CEILING = 21000; // ₹21,000 gross/month (₹25,000 for PwD handled inside the calculator)
const ESIC_DAILY_WAGE_EXEMPT = 176; // Employee share exempt when daily wage ≤ ₹176

export interface ChallanMemberRow {
  employeeCode: string | null;
  name: string;
  uan?: string;
  ipNumber?: string;
  grossSalary: number;
  basicPay: number;
  // PF-specific
  epfWage?: number;
  epsWage?: number;
  edliWage?: number;
  eeEpfShare?: number;
  erEpsShare?: number;
  erEpfDiff?: number;
  edliCharge?: number;
  // ESIC-specific
  esicWage?: number;
  eeContribution?: number;
  erContribution?: number;
  included: boolean;
  notes: string[];
}

/**
 * v3.10.0 — transparent challan previews & per-employee calculation details.
 *
 * The CEO requirement: PF & ESIC challans generated in the exact A/c-wise
 * shape the EPFO / ESIC portals expect, so HR can file them directly, plus a
 * fully transparent per-employee breakdown of how every rupee is computed.
 * Everything reuses the same EpfoCalculatorService / EsicCalculatorService
 * that the official ECR + ESIC files are built from, so the challan, the
 * file and this preview can never drift apart.
 */
@Injectable()
export class StatutoryChallanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rulesService: StatutoryRulesService,
    private readonly epfoCalculator: EpfoCalculatorService,
    private readonly esicCalculator: EsicCalculatorService,
  ) {}

  /** 15th of the following month — statutory due date for both EPFO & ESIC. */
  private dueDateFor(year: number, month: number): string {
    const d = new Date(Date.UTC(year, month, 15)); // month is 1-based → month index = month
    return d.toISOString().split('T')[0];
  }

  /**
   * GET/POST preview → A/c-wise EPFO challan + ESIC challan for the month,
   * with per-employee rows. Does NOT persist anything — pure preview.
   */
  async previewChallans(companyId: string, dto: GenerateStatutoryFileDto) {
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id: dto.establishmentId, companyId },
    });
    if (!establishment) {
      throw new NotFoundException('Establishment not found');
    }

    const payrollRecords = await this.prisma.payrollRecord.findMany({
      where: { companyId, month: dto.month, year: dto.year },
      include: { employee: { include: { statutoryProfiles: true } } },
    });
    if (payrollRecords.length === 0) {
      throw new BadRequestException(
        `No processed payroll records found for ${dto.month}/${dto.year}. Please process payroll first.`,
      );
    }

    const monthDate = new Date(Date.UTC(dto.year, dto.month - 1, 1));
    const rates = await this.rulesService.getActiveRules(dto.establishmentId, monthDate);
    const dueDate = this.dueDateFor(dto.year, dto.month);

    // ---------- EPFO challan ----------
    const pfMembers: ChallanMemberRow[] = [];
    const pfRecords: EcrMemberRecord[] = [];
    for (const pr of payrollRecords) {
      const stat =
        pr.employee.statutoryProfiles?.find((sp) => sp.establishmentId === dto.establishmentId) ||
        pr.employee.statutoryProfiles?.[0];
      const uan = stat?.epfoUan || pr.employee.uanNumber || '';
      const cleanUan = String(uan).replace(/\D/g, '').trim();
      const gross = pr.basicPay + pr.allowances;
      const notes: string[] = [];
      let member: EcrMemberRecord | null = null;

      if (!cleanUan) {
        notes.push('No UAN configured — member excluded from EPFO challan');
      } else {
        const storedPfWages = Number((pr as any).pfWages) || 0;
        const storedEe = Number((pr as any).employeePf) || 0;
        const storedEr = Number((pr as any).employerPf) || 0;
        member = this.epfoCalculator.calculateMember({
          uan: cleanUan,
          memberName: `${pr.employee.firstName} ${pr.employee.lastName}`,
          grossSalary: gross,
          basicSalary: pr.basicPay,
          // Earned DA from the payroll run snapshot — EPF wages = basic + DA
          // earned per the customer Register of Wages (Form XXVII).
          dearnessAllowance:
            Number((pr.breakdown as any)?.earnings?.dearnessAllowance) || 0,
          unpaidLeaves: pr.unpaidLeaves,
          totalWorkingDays: pr.totalWorkingDays,
          rates,
        });
        if (storedPfWages > 0 && storedEe > 0 && storedEr > 0) {
          // The monthly run's statutory snapshot columns are authoritative
          // (same shared engine, computed on the run's earned wages).
          const eps = Math.min(Math.round(storedPfWages * 0.0833), EPS_MAX_SHARE);
          member.epfWages = storedPfWages;
          member.epsWages = storedPfWages;
          member.edliWages = storedPfWages;
          member.eeEpfShare = storedEe;
          member.erEpsShare = eps;
          member.erEpfDiff = Math.max(0, storedEr - eps);
        }
        pfRecords.push(member);
        if (pr.basicPay > EPFO_WAGE_CEILING) {
          notes.push(`Basic ₹${pr.basicPay} above ₹${EPFO_WAGE_CEILING} ceiling — PF wage capped`);
        }
        if (member.erEpsShare === 0) {
          notes.push('No EPS (pension) share for this member');
        }
        const edliCharge = Math.round(member.edliWages * (rates['EDLI'] ?? 0.005));
        pfMembers.push({
          employeeCode: pr.employee.employeeCode,
          name: `${pr.employee.firstName} ${pr.employee.lastName}`,
          uan: cleanUan,
          grossSalary: Math.round(gross),
          basicPay: Math.round(pr.basicPay),
          epfWage: member.epfWages,
          epsWage: member.epsWages,
          edliWage: member.edliWages,
          eeEpfShare: member.eeEpfShare,
          erEpsShare: member.erEpsShare,
          erEpfDiff: member.erEpfDiff,
          edliCharge,
          included: true,
          notes,
        });
      }

      if (notes.length > 0 && !cleanUan) {
        pfMembers.push({
          employeeCode: pr.employee.employeeCode,
          name: `${pr.employee.firstName} ${pr.employee.lastName}`,
          grossSalary: Math.round(gross),
          basicPay: Math.round(pr.basicPay),
          included: false,
          notes,
        });
      }
    }

    const totalEpfWages = pfRecords.reduce((s, r) => s + r.epfWages, 0);
    const totalEpsWages = pfRecords.reduce((s, r) => s + r.epsWages, 0);
    const totalEdliWages = pfRecords.reduce((s, r) => s + r.edliWages, 0);
    const totalEeEpf = pfRecords.reduce((s, r) => s + r.eeEpfShare, 0);
    const totalErEps = pfRecords.reduce((s, r) => s + r.erEpsShare, 0);
    const totalErEpfDiff = pfRecords.reduce((s, r) => s + r.erEpfDiff, 0);
    const totalEdli = Math.round(totalEdliWages * (rates['EDLI'] ?? 0.005));
    const adminRate = rates['EPF_ADMIN'] ?? 0.005;
    const totalAdmin = totalEpfWages > 0 ? Math.max(500, Math.round(totalEpfWages * adminRate)) : 0;
    const pfGrandTotal = totalEeEpf + totalErEps + totalErEpfDiff + totalEdli + totalAdmin;

    const pfChallan = {
      type: 'PF' as const,
      establishmentName: establishment.name,
      establishmentCode: establishment.epfoEstablishmentCode || '',
      extensionCode: establishment.epfoExtension || '',
      month: dto.month,
      year: dto.year,
      dueDate,
      memberCount: pfRecords.length,
      excludedCount: pfMembers.filter((m) => !m.included).length,
      wageTotals: {
        epfWages: totalEpfWages,
        epsWages: totalEpsWages,
        edliWages: totalEdliWages,
      },
      // A/c heads exactly as the EPFO portal ECR challan entry screen expects them
      // (A/c 1 = EPF EE + ER diff, A/c 2 = EPF Admin, A/c 10 = EPS, A/c 21 = EDLI, A/c 22 = EDLI Admin)
      accounts: [
        { accountNo: 'A/c 1', label: 'EPF Employee Share + Employer Diff', basis: `12% EE + 3.67% ER diff of EPF wages (ceiling ₹${EPFO_WAGE_CEILING})`, amount: totalEeEpf + totalErEpfDiff },
        { accountNo: 'A/c 2', label: 'EPF Admin Charges', basis: `${(adminRate * 100).toFixed(2)}% of EPF wages (min ₹500)`, amount: totalAdmin },
        { accountNo: 'A/c 10', label: 'EPS Employer Share (Pension)', basis: `8.33% of EPS wages, max ₹${EPS_MAX_SHARE}/member`, amount: totalErEps },
        { accountNo: 'A/c 21', label: 'EDLI Charges', basis: `${((rates['EDLI'] ?? 0.005) * 100).toFixed(2)}% of EDLI wages`, amount: totalEdli },
        { accountNo: 'A/c 22', label: 'EDLI Admin Charges', basis: '0.00% (waived by EPFO)', amount: 0 },
      ],
      grandTotal: pfGrandTotal,
      members: pfMembers,
    };

    // ---------- ESIC challan ----------
    const esicMembers: ChallanMemberRow[] = [];
    const esicRecords: EsicMemberRecord[] = [];
    for (const pr of payrollRecords) {
      const stat =
        pr.employee.statutoryProfiles?.find((sp) => sp.establishmentId === dto.establishmentId) ||
        pr.employee.statutoryProfiles?.[0];
      const ipNumber = stat?.esicIpNumber || '';
      const gross = pr.basicPay + pr.allowances;
      const notes: string[] = [];

      if (!ipNumber) {
        notes.push('No ESIC IP number configured — not filed in ESIC challan');
        esicMembers.push({
          employeeCode: pr.employee.employeeCode,
          name: `${pr.employee.firstName} ${pr.employee.lastName}`,
          grossSalary: Math.round(gross),
          basicPay: Math.round(pr.basicPay),
          included: false,
          notes,
        });
        continue;
      }

      const res = this.esicCalculator.calculateMember({
        ipNumber,
        ipName: `${pr.employee.firstName} ${pr.employee.lastName}`,
        // Gross EARNED (snapshot minus LOP) — ESI coverage per the customer
        // Register of Wages is on the gross earned wages ≤ ₹21,000.
        grossSalary: Math.max(
          0,
          gross - (Number((pr.breakdown as any)?.deductions?.lop) || 0),
        ),
        totalWorkingDays: pr.totalWorkingDays,
        presentDays: pr.presentDays,
        unpaidLeaves: pr.unpaidLeaves,
        rates,
      });

      if (res) {
        const storedEsiEe = Number((pr as any).employeeEsi) || 0;
        const storedEsiEr = Number((pr as any).employerEsi) || 0;
        if (storedEsiEe > 0 || storedEsiEr > 0) {
          // Monthly run's stored snapshot is authoritative.
          res.eeContribution = storedEsiEe;
          res.erContribution = storedEsiEr;
          res.totalContribution = storedEsiEe + storedEsiEr;
        }
      }

      if (!res) {
        notes.push(`Gross ₹${Math.round(gross)} above ₹${ESIC_WAGE_CEILING} ceiling — ESIC not applicable`);
        esicMembers.push({
          employeeCode: pr.employee.employeeCode,
          name: `${pr.employee.firstName} ${pr.employee.lastName}`,
          ipNumber,
          grossSalary: Math.round(gross),
          basicPay: Math.round(pr.basicPay),
          included: false,
          notes,
        });
        continue;
      }

      const dailyWage = pr.presentDays > 0 ? gross / pr.presentDays : 0;
      if (dailyWage > 0 && dailyWage <= ESIC_DAILY_WAGE_EXEMPT) {
        notes.push(`Daily wage ₹${dailyWage.toFixed(0)} ≤ ₹${ESIC_DAILY_WAGE_EXEMPT} — employee share exempt`);
      }
      esicRecords.push(res);
      esicMembers.push({
        employeeCode: pr.employee.employeeCode,
        name: `${pr.employee.firstName} ${pr.employee.lastName}`,
        ipNumber,
        grossSalary: Math.round(gross),
        basicPay: Math.round(pr.basicPay),
        esicWage: res.totalMonthlyWages,
        eeContribution: res.eeContribution,
        erContribution: res.erContribution,
        included: true,
        notes,
      });
    }

    const esicTotalWages = esicRecords.reduce((s, r) => s + r.totalMonthlyWages, 0);
    const esicTotalEe = esicRecords.reduce((s, r) => s + r.eeContribution, 0);
    const esicTotalEr = esicRecords.reduce((s, r) => s + r.erContribution, 0);
    const esicGrandTotal = esicTotalEe + esicTotalEr;

    const esicChallan = {
      type: 'ESI' as const,
      establishmentName: establishment.name,
      employerCode: establishment.esicEmployerCode || '',
      month: dto.month,
      year: dto.year,
      dueDate,
      ipCount: esicRecords.length,
      excludedCount: esicMembers.filter((m) => !m.included).length,
      totalWages: esicTotalWages,
      lines: [
        { label: 'Employee Share (0.75% of gross wages)', amount: esicTotalEe },
        { label: 'Employer Share (3.25% of gross wages)', amount: esicTotalEr },
      ],
      grandTotal: esicGrandTotal,
      members: esicMembers,
    };

    return {
      month: dto.month,
      year: dto.year,
      dueDate,
      rates,
      pf: pfChallan,
      esic: esicChallan,
    };
  }

  /**
   * Transparent per-employee calculation details for the month — the
   * "clear information on PF and ESIC calculations" requirement.
   */
  async getCalculationDetails(companyId: string, dto: GenerateStatutoryFileDto) {
    const preview = await this.previewChallans(companyId, dto);
    return {
      month: dto.month,
      year: dto.year,
      rules: {
        pfWageCeiling: EPFO_WAGE_CEILING,
        epsMaxShare: EPS_MAX_SHARE,
        esicWageCeiling: ESIC_WAGE_CEILING,
        esicDailyWageExempt: ESIC_DAILY_WAGE_EXEMPT,
        rates: preview.rates,
      },
      pf: {
        members: preview.pf.members,
        totals: {
          memberCount: preview.pf.memberCount,
          epfWages: preview.pf.wageTotals.epfWages,
          eeEpfShare: preview.pf.accounts[0].amount,
          erEpsShare: preview.pf.accounts[1].amount,
          erEpfDiff: preview.pf.accounts[2].amount,
          edli: preview.pf.accounts[3].amount,
          admin: preview.pf.accounts[4].amount,
          grandTotal: preview.pf.grandTotal,
        },
      },
      esic: {
        members: preview.esic.members,
        totals: {
          ipCount: preview.esic.ipCount,
          totalWages: preview.esic.totalWages,
          eeTotal: preview.esic.lines[0].amount,
          erTotal: preview.esic.lines[1].amount,
          grandTotal: preview.esic.grandTotal,
        },
      },
      dueDate: preview.dueDate,
    };
  }

  /**
   * v3.11.0 — yearly statutory summary for the Reports tab: coverage
   * (employee counts) + financials (EE/ER splits) per month, aggregated
   * from the immutable StatutoryContribution snapshots.
   */
  async getYearSummary(companyId: string, establishmentId: string, year: number) {
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id: establishmentId, companyId },
    });
    if (!establishment) throw new NotFoundException('Establishment not found');

    const rows = await this.prisma.statutoryContribution.findMany({
      where: {
        companyId,
        establishmentId,
        month: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) },
      },
      select: {
        month: true,
        category: true,
        employeeAmount: true,
        employerAmount: true,
        employeeId: true,
        version: true,
      },
    });

    // Keep only the latest version per (month, employee, category)
    const latest = new Map<string, any>();
    for (const r of rows) {
      const key = `${r.month.toISOString().slice(0, 7)}|${r.employeeId}|${r.category}`;
      const prev = latest.get(key);
      if (!prev || r.version > prev.version) latest.set(key, r);
    }

    const months: any[] = [];
    for (let m = 1; m <= 12; m++) {
      const prefix = `${year}-${String(m).padStart(2, '0')}`;
      const mr = [...latest.values()].filter((r) => r.month.toISOString().slice(0, 7) === prefix);
      const sum = (cat: string, side: 'employeeAmount' | 'employerAmount') =>
        mr.filter((r) => r.category === cat).reduce((s, r) => s + Number(r[side]), 0);
      const count = (cat: string) =>
        new Set(mr.filter((r) => r.category === cat).map((r) => r.employeeId)).size;
      months.push({
        month: m,
        pf: {
          members: count('EPF_EE'),
          ee: sum('EPF_EE', 'employeeAmount'),
          er: sum('EPF_EE', 'employerAmount') + sum('EPF_ER', 'employerAmount') + sum('EPS_ER', 'employerAmount'),
          edli: sum('EDLI', 'employerAmount'),
        },
        esic: {
          members: count('ESI_EE'),
          ee: sum('ESI_EE', 'employeeAmount'),
          er: sum('ESI_EE', 'employerAmount'),
        },
      });
    }

    const totals = months.reduce(
      (t, mo) => ({
        pfEe: t.pfEe + mo.pf.ee,
        pfEr: t.pfEr + mo.pf.er,
        edli: t.edli + mo.pf.edli,
        esicEe: t.esicEe + mo.esic.ee,
        esicEr: t.esicEr + mo.esic.er,
      }),
      { pfEe: 0, pfEr: 0, edli: 0, esicEe: 0, esicEr: 0 },
    );

    return { year, establishmentName: establishment.name, months, totals };
  }
}
