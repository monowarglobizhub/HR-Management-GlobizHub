import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { UpsertStatutoryRuleDto } from '../dto/statutory-rule.dto';
import { Decimal } from '@prisma/client/runtime/library';

export const DEFAULT_STATUTORY_RATES: Record<string, number> = {
  EPF: 0.12, // 12% employee share
  EPS: 0.0833, // 8.33% employer pension
  EDLI: 0.005, // 0.50% employer insurance
  EPF_ADMIN: 0.005, // 0.50% employer admin charges
  ESI_EE: 0.0075, // 0.75% employee ESI
  ESI_ER: 0.0325, // 3.25% employer ESI
};

@Injectable()
export class StatutoryRulesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * v3.12.0 — bring every statutory change to the Finance Head / Management
   * without fail (CEO requirement): OWNER + HR_HEAD get a PAYROLL notification.
   */
  private async notifyLeaders(companyId: string, title: string, message: string) {
    try {
      const recipients = await this.prisma.employee.findMany({
        where: { companyId, role: { in: ['OWNER', 'HR_HEAD'] as any } },
        select: { id: true },
      });
      if (recipients.length === 0) return;
      await this.prisma.notification.createMany({
        data: recipients.map((r) => ({
          userId: r.id,
          companyId,
          title,
          message,
          type: 'PAYROLL',
          link: '/workspace/payroll/statutory',
        })),
      });
    } catch {
      // notifications must never break the statutory operation
    }
  }

  async getActiveRules(establishmentId: string, asOfDate: Date = new Date()) {
    const rules = await this.prisma.statutoryRule.findMany({
      where: {
        establishmentId,
        effectiveFrom: { lte: asOfDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
      },
    });

    const rates: Record<string, number> = { ...DEFAULT_STATUTORY_RATES };
    for (const rule of rules) {
      rates[rule.category] = Number(rule.rate);
    }
    return rates;
  }

  async upsertRule(companyId: string, dto: UpsertStatutoryRuleDto) {
    // Ensure establishment belongs to company
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id: dto.establishmentId, companyId },
    });
    if (!establishment) {
      throw new NotFoundException('Establishment not found');
    }

    const effectiveFrom = new Date(dto.effectiveFrom);
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : null;

    const rule = await this.prisma.statutoryRule.upsert({
      where: {
        establishmentId_category_effectiveFrom: {
          establishmentId: dto.establishmentId,
          category: dto.category,
          effectiveFrom,
        },
      },
      create: {
        establishmentId: dto.establishmentId,
        category: dto.category,
        rate: new Decimal(dto.rate),
        effectiveFrom,
        effectiveTo,
      },
      update: {
        rate: new Decimal(dto.rate),
        effectiveTo,
      },
    });

    // v3.12.0: statutory rate change → Finance Head & Management, without fail
    await this.notifyLeaders(
      companyId,
      'Statutory rule updated — Finance review',
      `${dto.category} rate for "${establishment.name}" set to ${Number(dto.rate) * 100}% w.e.f. ${effectiveFrom.toLocaleDateString('en-IN')}. Please review payroll impact.`,
    );

    return rule;
  }

  async listRules(companyId: string, establishmentId: string) {
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id: establishmentId, companyId },
    });
    if (!establishment) {
      throw new NotFoundException('Establishment not found');
    }

    return this.prisma.statutoryRule.findMany({
      where: { establishmentId },
      orderBy: { effectiveFrom: 'desc' },
    });
  }
}
