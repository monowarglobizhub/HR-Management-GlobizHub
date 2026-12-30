import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  resolveEffectiveModules,
  resolveModuleKey,
  UNGATED_PREFIXES,
} from '../module-registry';

export const REQUIRED_PLAN_MODULE_KEY = 'required_plan_module';
export const RequirePlanModule = (moduleKey: string) =>
  SetMetadata(REQUIRED_PLAN_MODULE_KEY, moduleKey);

export const SKIP_PLAN_MODULE_KEY = 'skip_plan_module_check';
export const SkipPlanModuleCheck = () =>
  SetMetadata(SKIP_PLAN_MODULE_KEY, true);

interface PlanModuleCacheEntry {
  /** moduleKey -> enabled? */
  modules: Map<string, boolean>;
  planName: string;
  planCode: string;
  isPaidPlan: boolean;
  at: number;
}

/**
 * GLOBAL plan-module enforcement guard.
 *
 * Runs for every request (registered as APP_GUARD right after the
 * SubscriptionGuard). The required module is derived from the request path
 * via the module registry, so every tenant controller is plan-gated with
 * zero per-controller code:
 *
 *  1. OrganizationFeatureOverride for the company (super-admin granted/
 *     revoked per organization) always wins.
 *  2. Explicit PlanEntitlement row for the company's plan (super-admin
 *     matrix: plan x module).
 *  3. Default: paid plans unlock everything; PLAN_FREE only unlocks the
 *     core freemium module set.
 *
 * Platform staff sessions bypass. Auth/notifications/support/billing stay
 * reachable (aligned with SubscriptionGuard so a locked account can still
 * reach the upgrade path).
 */
@Injectable()
export class ModuleEntitlementGuard implements CanActivate {
  /**
   * v3.33.1 fix — the guard is instantiated twice: once as APP_GUARD
   * (useClass in app.module.ts) and once via DI into
   * PlatformSubscriptionService. With a per-instance cache,
   * service.invalidate() cleared the DI copy while the APP_GUARD copy kept
   * serving stale 403 MODULE_NOT_INCLUDED responses after a super-admin
   * re-enabled a module. The cache is now a single static Map shared by
   * every instance, so invalidate() always reaches the gating instance.
   */
  private static readonly cache = new Map<string, PlanModuleCacheEntry>();
  private static readonly CACHE_TTL_STATIC = 15_000;
  private readonly CACHE_TTL_MS = ModuleEntitlementGuard.CACHE_TTL_STATIC;

  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Explicit controller/handler opt-out
    const skipped = this.reflector.getAllAndOverride<boolean>(
      SKIP_PLAN_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (skipped) return true;

    const request = context.switchToHttp().getRequest();
    const rawPath: string = request.originalUrl || request.url || '/';
    const path = rawPath.split('?')[0].replace(/^\/+/, '');

    // Never gate the platform admin surface, auth, uploads or careers
    if (!path || UNGATED_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) {
      return true;
    }

    // Decorator override wins over the route-derived module
    const overrideModule = this.reflector.getAllAndOverride<string>(
      REQUIRED_PLAN_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredModule = overrideModule || resolveModuleKey(path);
    if (!requiredModule) return true;

    // Identify the tenant session (global guard runs before controller
    // AuthGuards, so decode the JWT ourselves like SubscriptionGuard does)
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) return true; // AuthGuard rejects later
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
      });
    } catch {
      return true; // invalid token -> AuthGuard will reject properly
    }

    if (payload?.isPlatform || payload?.isSupportDiagnosticSession) return true;
    const companyId = payload?.companyId;
    if (!companyId) return true;

    const plan = await this.resolvePlanState(companyId);

    // Legacy tenant without a plan/entitlement configuration: allow
    if (!plan) return true;

    const enabled = plan.modules.get(requiredModule);
    if (enabled === undefined || enabled) return true;

    throw new HttpException(
      {
        statusCode: HttpStatus.FORBIDDEN,
        error: 'MODULE_NOT_INCLUDED',
        moduleKey: requiredModule,
        plan: plan.planName,
        message: `Access blocked: The "${requiredModule}" module is not included in your current "${plan.planName}" plan. What to do: ask your Organization Owner to upgrade your plan under Settings → Billing (or contact GlobizHR support to enable a per-organization override).`,
        upgradeUrl: '/workspace/settings/billing',
      },
      HttpStatus.FORBIDDEN,
    );
  }

  /**
   * Effective module availability for a company:
   * overrides > plan entitlements > plan-tier defaults. Cached 15s.
   */
  private async resolvePlanState(
    companyId: string,
  ): Promise<PlanModuleCacheEntry | null> {
    return ModuleEntitlementGuard.resolvePlanStateFor(this.prisma, companyId);
  }

  /** Static core of resolvePlanState — shared via getPlanModules(). */
  private static async resolvePlanStateFor(
    prisma: PrismaService,
    companyId: string,
  ): Promise<PlanModuleCacheEntry | null> {
    const cached = ModuleEntitlementGuard.cache.get(companyId);
    if (cached && Date.now() - cached.at < ModuleEntitlementGuard.CACHE_TTL_STATIC)
      return cached;

    const subscription = await prisma.subscription.findUnique({
      where: { companyId },
      include: {
        plan: { include: { entitlements: true } },
      },
    });
    if (!subscription || !subscription.plan) return null;

    const overrides = await prisma.organizationFeatureOverride.findMany({
      where: { companyId },
      select: { moduleKey: true, isEnabled: true },
    });
    const overrideMap = new Map(
      overrides.map((o) => [o.moduleKey.toLowerCase(), o.isEnabled]),
    );

    const entitlementMap = new Map<string, boolean>();
    for (const e of subscription.plan.entitlements ?? []) {
      entitlementMap.set(e.moduleKey.toLowerCase(), e.isEnabled);
    }

    const isPaidPlan = Number(subscription.plan.monthlyPrice) > 0;

    // Shared resolver (same logic as the tenant effective-matrix endpoint):
    // overrides > plan entitlement rows (canonical or legacy spelling) >
    // plan-tier defaults for registry keys without rows. alwaysOn registry
    // modules (dashboard/my_profile/billing/settings) are never gated.
    const modules = resolveEffectiveModules({
      overrideMap,
      entitlementMap,
      planCode: subscription.plan.code,
      isPaidPlan,
    });

    const entry: PlanModuleCacheEntry = {
      modules,
      planName: subscription.plan.name,
      planCode: subscription.plan.code,
      isPaidPlan,
      at: Date.now(),
    };
    ModuleEntitlementGuard.cache.set(companyId, entry);
    return entry;
  }

  /**
   * Shared, cache-backed resolver for ANY consumer that needs a company's
   * effective module map (v3.35.0: PayrollTierGuard uses this instead of
   * hardcoding plan-code tier weights, so statutory/advanced payroll access
   * follows the super-admin plan matrix). One static cache, one
   * invalidation path (invalidate()).
   */
  static async getPlanModules(
    prisma: PrismaService,
    companyId: string,
  ): Promise<PlanModuleCacheEntry | null> {
    return ModuleEntitlementGuard.resolvePlanStateFor(prisma, companyId);
  }

  invalidate(companyId?: string) {
    if (companyId) ModuleEntitlementGuard.cache.delete(companyId);
    else ModuleEntitlementGuard.cache.clear();
  }
}

// Re-export ForbiddenException for consumers that want to raise module
// errors manually (kept for backwards compatibility with older imports).
export { ForbiddenException };
