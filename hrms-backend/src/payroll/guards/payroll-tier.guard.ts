import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { ModuleEntitlementGuard } from '../../platform/subscriptions/guards/module-entitlement.guard';

/**
 * v3.35.0 — plan-matrix driven payroll feature tiers.
 *
 * HISTORIC BEHAVIOUR (removed): the guard derived the company's tier purely
 * from its plan CODE (PLAN_STARTER=1 < PLAN_PRO=2 < PLAN_ENTERPRISE=3), so
 * statutory establishment access was hardcoded to the Enterprise edition and
 * the super-admin plan matrix had no say — the exact complaint raised
 * repeatedly ("why pf statutory hardcoded for enterprise edition, it can be
 * managed from super admin plan matrix").
 *
 * NEW BEHAVIOUR: each feature tier maps to a plan-matrix module key and the
 * check runs against the company's EFFECTIVE module set — organization
 * overrides > plan entitlement rows (matrix) > tier defaults — through the
 * same shared resolver/cache the global ModuleEntitlementGuard uses:
 *
 *   NORMAL     → no extra check (the global guard already gates 'payroll')
 *   GROWTH     → matrix key 'india'            (Statutory Compliance PF·ESI·PT·TDS)
 *   ENTERPRISE → matrix key 'payroll_advanced' (Form 24Q/16 · JV · Arrears)
 *
 * The super admin can now enable either pack on ANY plan from the matrix,
 * and per-organization overrides apply too. Legacy plans without any
 * configuration keep working: a missing plan/entitlement configuration
 * allows (same rule as the global guard), and an unlisted module key is
 * only blocked when a stored row / tier default explicitly disables it.
 */
export enum PayrollFeatureTier {
  STARTER = 'NORMAL', // Salary calculation + Payslips
  GROWTH = 'PRO', // + Statutory Returns (EPFO, ESIC, PT, TDS)
  ENTERPRISE = 'ENTERPRISE', // + Form 24Q, Form 16/16A, JV, Arrears
}

export const PAYROLL_TIER_KEY = 'payroll_feature_tier';
export const RequirePayrollTier = (minTier: PayrollFeatureTier) =>
  SetMetadata(PAYROLL_TIER_KEY, minTier);

/** Feature tier → plan-matrix module key that unlocks it. */
const TIER_MODULE_REQUIREMENT: Record<PayrollFeatureTier, string | null> = {
  [PayrollFeatureTier.STARTER]: null,
  [PayrollFeatureTier.GROWTH]: 'india',
  [PayrollFeatureTier.ENTERPRISE]: 'payroll_advanced',
};

/** Human names for the 403 payloads. */
const TIER_LABEL: Record<PayrollFeatureTier, string> = {
  [PayrollFeatureTier.STARTER]: 'Starter',
  [PayrollFeatureTier.GROWTH]: 'Statutory Compliance',
  [PayrollFeatureTier.ENTERPRISE]: 'Advanced Payroll',
};

@Injectable()
export class PayrollTierGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredTier = this.reflector.getAllAndOverride<PayrollFeatureTier>(
      PAYROLL_TIER_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredTier) {
      return true; // No tier restriction on this endpoint
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // Platform Super Admin and Platform service tokens bypass tier restrictions
    if (user?.isPlatform || user?.role === 'SUPER_ADMIN') {
      return true;
    }

    const companyId = user?.companyId;
    if (!companyId) {
      throw new ForbiddenException(
        'Tenant company context required for plan entitlement validation',
      );
    }

    const moduleKey = TIER_MODULE_REQUIREMENT[requiredTier];
    if (!moduleKey) return true; // NORMAL tier: global guard already gates payroll

    const plan = await ModuleEntitlementGuard.getPlanModules(
      this.prisma,
      companyId,
    );
    // Legacy tenant without a plan/entitlement configuration: allow
    if (!plan) return true;

    const enabled = plan.modules.get(moduleKey);
    if (enabled === undefined || enabled) return true;

    throw new ForbiddenException(
      `This feature requires the "${TIER_LABEL[requiredTier]}" module, which is not enabled for your ${plan.planName} plan. The platform administrator can enable it from the plan entitlement matrix (or grant your organization an override) — no plan upgrade needed.`,
    );
  }
}
