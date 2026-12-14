import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * v3.12.0 — Gratuity per the Payment of Gratuity Act, 1972 (India).
 *
 * Eligibility: 5 years of continuous service (relaxed only on death/disability).
 * Formula: (15/26) × last drawn (Basic + DA) × completed years of service,
 * where a fraction of ≥ 6 months counts as a completed year.
 * Statutory cap: ₹20,00,000 (2018 amendment).
 * Monthly provision: ≈ 4.81% of (Basic + DA) — the standard provision rate
 * used for actuarial funding under the Act.
 */
const GRATUITY_CAP = 2_000_000;
const PROVISION_RATE = 0.0481;

@Injectable()
export class GratuityService {
  constructor(private readonly prisma: PrismaService) {}

  async getGratuitySummary(companyId: string) {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, employmentStatus: 'ACTIVE' },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        joiningDate: true,
        department: { select: { name: true } },
        designation: { select: { name: true } },
        salaryStructure: {
          select: { basicSalary: true, dearnessAllowance: true },
        },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    const now = new Date();
    const rows = employees.map((e) => {
      const months = e.joiningDate
        ? (now.getFullYear() - e.joiningDate.getFullYear()) * 12 +
          (now.getMonth() - e.joiningDate.getMonth())
        : 0;
      // ≥ 6 months of the remainder rounds up to a full year (Act convention)
      const completedYears =
        months >= 12 ? Math.floor(months / 12) + (months % 12 >= 6 ? 1 : 0) : 0;
      const lastDrawn =
        Number(e.salaryStructure?.basicSalary ?? 0) +
        Number(e.salaryStructure?.dearnessAllowance ?? 0);
      const eligible = completedYears >= 5 && lastDrawn > 0;
      const gratuity = eligible
        ? Math.min(Math.round((15 / 26) * lastDrawn * completedYears), GRATUITY_CAP)
        : 0;
      return {
        employeeId: e.id,
        name: `${e.firstName} ${e.lastName}`.trim(),
        employeeCode: e.employeeCode,
        department: e.department?.name ?? null,
        designation: e.designation?.name ?? null,
        joiningDate: e.joiningDate,
        yearsOfService: completedYears,
        eligible,
        lastDrawnBasicPlusDa: lastDrawn,
        gratuityEstimate: gratuity,
        monthlyProvision: lastDrawn > 0 ? Math.round(lastDrawn * PROVISION_RATE) : 0,
      };
    });

    return {
      asOf: now.toISOString(),
      basis:
        'Payment of Gratuity Act, 1972 (India): 15/26 × last drawn (Basic + DA) × completed years · 5-year eligibility · cap ₹20,00,000 · monthly provision @ 4.81%',
      employees: rows,
      totals: {
        eligibleCount: rows.filter((r) => r.eligible).length,
        totalLiability: rows.reduce((s, r) => s + r.gratuityEstimate, 0),
        totalMonthlyProvision: rows.reduce((s, r) => s + r.monthlyProvision, 0),
      },
    };
  }

  // ==========================================================================
  // v3.23.0 — GRATUITY DETAIL for one employee: the Act's inputs, the running
  // provision since joining and the payouts already settled against them.
  // ==========================================================================
  async getGratuityDetail(companyId: string, employeeId: string) {
    const e = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        joiningDate: true,
        employmentStatus: true,
        probationMonths: true,
        confirmationDate: true,
        department: { select: { name: true } },
        designation: { select: { name: true } },
        branch: { select: { name: true } },
        salaryStructure: { select: { basicSalary: true, dearnessAllowance: true } },
      },
    });
    if (!e) throw new NotFoundException('Employee not found');

    const now = new Date();
    const months = e.joiningDate
      ? (now.getFullYear() - e.joiningDate.getFullYear()) * 12 +
        (now.getMonth() - e.joiningDate.getMonth())
      : 0;
    const completedYears =
      months >= 12 ? Math.floor(months / 12) + (months % 12 >= 6 ? 1 : 0) : 0;
    const lastDrawn =
      Number(e.salaryStructure?.basicSalary ?? 0) +
      Number(e.salaryStructure?.dearnessAllowance ?? 0);
    const eligible = completedYears >= 5 && lastDrawn > 0;
    const gratuity = eligible
      ? Math.min(Math.round((15 / 26) * lastDrawn * completedYears), GRATUITY_CAP)
      : 0;
    // Provision accrued since joining at the 4.81% monthly rate (approximation
    // used for funding; statutory liability is the 15/26 formula above).
    const provisionAccrued = Math.round(
      lastDrawn * PROVISION_RATE * Math.max(0, months),
    );

    const payouts = await this.prisma.gratuityPayout.findMany({
      where: { employeeId },
      orderBy: { paidDate: 'desc' },
    });
    const totalPaid = payouts.reduce((s, p) => s + p.amount, 0);

    return {
      employee: {
        id: e.id,
        name: `${e.firstName} ${e.lastName}`.trim(),
        employeeCode: e.employeeCode,
        department: e.department?.name ?? null,
        designation: e.designation?.name ?? null,
        branch: e.branch?.name ?? null,
        joiningDate: e.joiningDate,
        probationMonths: e.probationMonths,
        confirmationDate: e.confirmationDate,
        employmentStatus: e.employmentStatus,
      },
      act: {
        basis:
          'Payment of Gratuity Act, 1972: 15/26 × last drawn (Basic + DA) × completed years · 5-year eligibility · cap ₹20,00,000',
        completedYears,
        monthsOfService: months,
        lastDrawnBasicPlusDa: lastDrawn,
        eligible,
        gratuityEstimate: gratuity,
        provisionAccrued,
        monthlyProvision: lastDrawn > 0 ? Math.round(lastDrawn * PROVISION_RATE) : 0,
      },
      payouts: payouts.map((p) => ({
        id: p.id,
        amount: p.amount,
        paidDate: p.paidDate,
        mode: p.mode,
        reference: p.reference,
        notes: p.notes,
      })),
      totals: { totalPaid, netLiability: Math.max(0, gratuity - totalPaid) },
    };
  }

  async recordGratuityPayout(
    companyId: string,
    dto: { employeeId: string; amount: number; paidDate?: string; mode?: string; reference?: string; notes?: string },
    actorId?: string,
  ) {
    if (!dto.amount || dto.amount <= 0) {
      throw new BadRequestException('Payout amount must be greater than zero.');
    }
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    const payout = await this.prisma.gratuityPayout.create({
      data: {
        companyId,
        employeeId: dto.employeeId,
        amount: dto.amount,
        paidDate: dto.paidDate ? new Date(dto.paidDate) : new Date(),
        mode: dto.mode || 'NEFT',
        reference: dto.reference || null,
        notes: dto.notes || null,
        recordedBy: actorId || null,
      },
    });
    return {
      success: true,
      payout,
      message: `Gratuity payout of ₹${dto.amount.toLocaleString('en-IN')} recorded for ${employee.firstName} ${employee.lastName}.`,
    };
  }

  async listGratuityPayouts(companyId: string, from?: string, to?: string) {
    const where: any = { companyId };
    if (from || to) {
      where.paidDate = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
      };
    }
    const payouts = await this.prisma.gratuityPayout.findMany({
      where,
      orderBy: { paidDate: 'desc' },
      select: {
        id: true,
        amount: true,
        paidDate: true,
        mode: true,
        reference: true,
        notes: true,
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: { select: { name: true } },
            branch: { select: { name: true } },
          },
        },
      },
    });
    return {
      payouts,
      totals: {
        count: payouts.length,
        totalPaid: payouts.reduce((s, p) => s + p.amount, 0),
      },
    };
  }
}
