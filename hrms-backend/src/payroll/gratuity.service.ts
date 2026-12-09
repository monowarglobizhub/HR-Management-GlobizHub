import { Injectable } from '@nestjs/common';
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
}
