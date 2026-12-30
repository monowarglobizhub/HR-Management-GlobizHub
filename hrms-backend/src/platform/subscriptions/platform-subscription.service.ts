import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformSettingsService } from '../settings/platform-settings.service';
import { CreatePlanDto } from './dto/create-plan.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { UpdateEntitlementsDto } from './dto/update-entitlements.dto';
import { LEGACY_MODULE_ALIASES } from './module-registry';
import { ModuleEntitlementGuard } from './guards/module-entitlement.guard';
import { AssignSubscriptionDto } from './dto/assign-subscription.dto';
import {
  KNOWN_PLAN_MODULE_KEYS,
  resolveEffectiveModules,
} from './module-registry';
import { addMonths } from '../../common/time';

/**
 * Entitlements catalog shown in Platform Admin -> Plans -> Manage
 * Entitlements. Names match the workspace sidebar (v3.9.6: "Core HR",
 * "Peer Talk", "Performance Management", …).
 *
 * v3.9.6 fixes: every plan-gated key from module-registry.ALL_MODULE_KEYS
 * now has a catalog entry — previously schedules/shift-swaps/loans/reports/
 * onboarding/resignation/support/organization/settings/audit/outsource had
 * no entitlement rows, so tenants with a plan matrix had those features
 * plan-gated OFF by default (`analytics` was also orphaned — the sidebar
 * gates on `reports`).
 */
export const ALL_HRMS_MODULES = [
  {
    key: 'employees',
    name: 'Core HR',
    description: 'Employee directory, org chart, documents & self-service',
  },
  {
    key: 'attendance',
    name: 'Attendance & Shifts',
    description: 'Web, mobile GPS & geo-fencing clock-in with rosters',
  },
  {
    key: 'leave',
    name: 'Leave Management',
    description: 'Leave requests, quota balance & approval workflows',
  },
  {
    key: 'schedules',
    name: 'Schedules & Rosters',
    description: 'Shift schedules, publish & manage team rosters',
  },
  {
    key: 'shift-swaps',
    name: 'Shift Swaps',
    description: 'Peer shift swap requests and approvals',
  },
  {
    key: 'onboarding',
    name: 'Employee Onboarding',
    description: 'Digital onboarding, KYC verification & checklists',
  },
  {
    key: 'documents',
    name: 'Document Management',
    description: 'E-signatures, contracts, letters & certificates',
  },
  {
    key: 'tasks',
    name: 'Tasks & Checklists',
    description: 'Departmental assignments & due dates',
  },
  {
    key: 'announcements',
    name: 'Company Announcements',
    description: 'Broadcast notices, bulletin boards & alerts',
  },
  {
    key: 'messaging',
    name: 'Peer Talk',
    description: 'Internal 1:1 & group chat with file sharing',
  },
  {
    key: 'assets',
    name: 'Asset Management',
    description: 'Company asset register, assignment & maintenance',
  },
  {
    key: 'appraisal',
    name: 'Performance Management',
    description: 'Goals/KRAs, appraisal cycles, 360 feedback & outcomes',
  },
  {
    key: 'payroll',
    name: 'Payroll Management',
    description: 'Salary structures, monthly pay runs, deductions & payslips',
  },
  {
    key: 'recruitment',
    name: 'Recruitment Management',
    description: 'Requisitions, candidate pipelines, scorecards & offers',
  },
  {
    key: 'training',
    name: 'Learning Management',
    description: 'Training plans, competencies, sessions & assessments',
  },
  {
    key: 'loans',
    name: 'Loans & Salary Advances',
    description: 'Loan requests, approvals & salary advances',
  },
  {
    key: 'resignation',
    name: 'Exit Management',
    description: 'Resignations, notice periods & clearance workflows',
  },
  {
    key: 'support',
    name: 'Employee Helpdesk',
    description: 'Ticketing, SLA tracking & knowledge base',
  },
  {
    key: 'reports',
    name: 'Reports & Analytics',
    description: 'Executive dashboards, churn, turnover & heatmaps',
  },
  {
    key: 'organization',
    name: 'Organization Settings',
    description: 'Branches, departments & company configuration',
  },
  {
    key: 'settings',
    name: 'Workspace Settings',
    description: 'Payroll, holidays, billing & access settings',
  },
  {
    key: 'audit',
    name: 'Audit Logs',
    description: 'Security-relevant action audit trail',
  },
  {
    key: 'outsource',
    name: 'Outsource Management',
    description: 'Outsourced staff records & access',
  },
];

@Injectable()
export class PlatformSubscriptionService implements OnModuleInit {
  private readonly logger = new Logger(PlatformSubscriptionService.name);

  constructor(
    private prisma: PrismaService,
    private settings: PlatformSettingsService,
    private moduleGuard: ModuleEntitlementGuard,
  ) {}

  async onModuleInit() {
    await this.seedDefaultPlans();
    await this.backfillMissingSubscriptions();
    await this.backfillPlanEntitlements();
  }

  /**
   * Ensure EVERY plan has entitlement rows for all known module keys.
   * Covers newly shipped modules (messaging/assets/appraisal) so existing
   * tenants are never silently locked out after an upgrade — the new
   * modules default to ENABLED on existing plans (super admin can turn
   * any of them off from the plan matrix).
   */
  async backfillPlanEntitlements() {
    try {
      const plans = await this.prisma.platformPlan.findMany({ select: { id: true } });
      let created = 0;
      for (const plan of plans) {
        const existing = await this.prisma.planEntitlement.findMany({
          where: { planId: plan.id },
          select: { moduleKey: true },
        });
        const have = new Set(existing.map((e) => e.moduleKey));
        const missing = ALL_HRMS_MODULES.filter((m) => !have.has(m.key));
        for (const mod of missing) {
          await this.prisma.planEntitlement.create({
            data: { planId: plan.id, moduleKey: mod.key, isEnabled: true },
          });
          created++;
        }
      }
      if (created > 0) {
        this.logger.log(
          `Backfilled ${created} missing plan entitlement row(s) for new modules`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Plan entitlement backfill skipped: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Seed default SaaS tiers with entitlements if database is empty
   */
  async seedDefaultPlans() {
    try {
      const planCount = await this.prisma.platformPlan.count();
      if (planCount > 0) return;

      this.logger.log(
        'Seeding default Platform Subscription Plans & Entitlements...',
      );

      const allModuleKeys = ALL_HRMS_MODULES.map((m) => m.key);
      const coreModuleKeys = [
        'employees',
        'attendance',
        'leave',
        'documents',
        'tasks',
        'announcements',
      ];

      const defaultTiers = [
        {
          name: 'Freemium',
          code: 'PLAN_FREE',
          description:
            'Free account: up to the platform-configured user cap (default 5) with verified business emails, for the platform-configured duration (default 3 months).',
          monthlyPrice: 0,
          annualPrice: 0,
          maxEmployees: 5,
          maxStorageGb: 2,
          trialDays: 0,
          isPublic: true,
          enabledModules: allModuleKeys,
        },
        {
          name: 'Pay As You Grow',
          code: 'PLAN_STARTER',
          description:
            'Per-user pricing (price/user/month configured by the platform, default Rs.49) billed annually — ₹588/user/year. Seats added mid-term are invoiced prorated until contract end.',
          monthlyPrice: 49,
          annualPrice: 588,
          maxEmployees: 10000,
          maxStorageGb: 10,
          trialDays: 0,
          isPublic: true,
          enabledModules: allModuleKeys,
        },
        {
          name: 'Professional Tier',
          code: 'PLAN_PRO',
          description:
            'Legacy tiered plan (kept for enterprise feature gating).',
          monthlyPrice: 4999,
          annualPrice: 49990,
          maxEmployees: 200,
          maxStorageGb: 25,
          trialDays: 0,
          isPublic: true,
          enabledModules: allModuleKeys,
        },
        {
          name: 'Enterprise Tier',
          code: 'PLAN_ENTERPRISE',
          description:
            'High-scale multi-branch organization tier with dedicated limits and custom overrides.',
          monthlyPrice: 14999,
          annualPrice: 149990,
          maxEmployees: 1000,
          maxStorageGb: 100,
          trialDays: 0,
          isPublic: true,
          enabledModules: allModuleKeys,
        },
      ];

      for (const tier of defaultTiers) {
        const plan = await this.prisma.platformPlan.create({
          data: {
            name: tier.name,
            code: tier.code,
            description: tier.description,
            monthlyPrice: tier.monthlyPrice,
            annualPrice: tier.annualPrice,
            maxEmployees: tier.maxEmployees,
            maxStorageGb: tier.maxStorageGb,
            trialDays: tier.trialDays,
            isPublic: tier.isPublic,
          },
        });

        // Seed entitlements
        for (const mod of ALL_HRMS_MODULES) {
          await this.prisma.planEntitlement.create({
            data: {
              planId: plan.id,
              moduleKey: mod.key,
              isEnabled: tier.enabledModules.includes(mod.key),
            },
          });
        }
      }

      this.logger.log('Default subscription tiers seeded successfully.');
    } catch (err: any) {
      this.logger.warn(
        `Could not seed default subscription tiers: ${err.message}`,
      );
    }
  }

  /**
   * Backfill missing subscriptions for any existing companies
   */
  async backfillMissingSubscriptions() {
    try {
      // ── Legacy repair (pre-freemium rows): subscriptions created while
      // trialEndsAt existed. Once that column is dropped they are left with
      // no window at all — assign the configured free months so nothing is
      // silently locked after a schema sync on an existing database.
      const legacySubs = await this.prisma.subscription.findMany({
        where: { freemiumEndsAt: null },
        select: { id: true, startDate: true },
      });
      if (legacySubs.length > 0) {
        const config = await this.settings.getConfig();
        const months = config.freemiumMonths || 3;
        const now = Date.now();
        for (const sub of legacySubs) {
          const end = addMonths(sub.startDate || new Date(), months);
          await this.prisma.subscription.update({
            where: { id: sub.id },
            data: {
              freemiumEndsAt: end,
              currentPeriodEnd: end,
              status: end.getTime() < now ? 'EXPIRED' : 'ACTIVE',
            },
          });
        }
        this.logger.log(
          `Repaired ${legacySubs.length} legacy subscription(s): freemium window assigned.`,
        );
      }

      const companiesWithoutSub = await this.prisma.company.findMany({
        where: {
          subscriptions: {
            none: {},
          },
        },
        select: { id: true, name: true, createdAt: true, subscription: true },
      });

      if (companiesWithoutSub.length === 0) return;

      this.logger.log(
        `Found ${companiesWithoutSub.length} companies without active Subscription records. Auto-provisioning...`,
      );

      const freePlan =
        (await this.prisma.platformPlan.findFirst({
          where: { code: 'PLAN_FREE' },
        })) ||
        (await this.prisma.platformPlan.findFirst({
          where: { isActive: true },
          orderBy: { monthlyPrice: 'asc' },
        }));

      if (!freePlan) return;

      const config = await this.settings.getConfig();

      for (const comp of companiesWithoutSub) {
        const start = comp.createdAt || new Date();
        const freemiumEndsAt = addMonths(
          start,
          config.freemiumMonths || 3,
        );
        const isPast = freemiumEndsAt.getTime() < Date.now();

        await this.prisma.subscription.create({
          data: {
            companyId: comp.id,
            planId: freePlan.id,
            billingCycle: 'ANNUAL',
            // Already-past backfills land directly on freemium-expired
            status: isPast ? 'EXPIRED' : 'ACTIVE',
            startDate: start,
            freemiumEndsAt,
            currentPeriodEnd: freemiumEndsAt,
          },
        });
      }

      this.logger.log(
        `Successfully provisioned subscriptions for ${companiesWithoutSub.length} companies.`,
      );
    } catch (err: any) {
      this.logger.warn(
        `Could not backfill missing subscriptions: ${err.message}`,
      );
    }
  }

  /**
   * List all subscription plans with entitlements & subscriber counts.
   * Additive v3.14: each plan also carries `effectiveModules` — the full
   * canonical registry resolved for that plan (stored rows merged with
   * tier defaults) so admin UIs can render the complete matrix with
   * details for keys that have no stored row yet.
   */
  async getAllPlans() {
    const plans = await this.prisma.platformPlan.findMany({
      orderBy: { monthlyPrice: 'asc' },
      include: {
        entitlements: true,
        _count: { select: { subscriptions: true } },
      },
    });
    return plans.map((plan) => this.withEffectiveModules(plan));
  }

  /**
   * Get single plan by ID
   */
  async getPlanById(id: string) {
    const plan = await this.prisma.platformPlan.findUnique({
      where: { id },
      include: {
        entitlements: true,
        _count: { select: { subscriptions: true } },
      },
    });
    if (!plan) throw new NotFoundException('Subscription plan not found');
    return this.withEffectiveModules(plan);
  }

  /**
   * Additive helper: attach the effective (registry-complete) module matrix
   * to a plan row without changing any existing field.
   */
  private withEffectiveModules<
    T extends {
      code: string;
      monthlyPrice: any;
      entitlements?: Array<{ moduleKey: string; isEnabled: boolean }>;
    },
  >(plan: T): T & {
    effectiveModules: Array<{ key: string; enabled: boolean }>;
  } {
    const entitlementMap = new Map<string, boolean>();
    for (const e of plan.entitlements ?? []) {
      entitlementMap.set(e.moduleKey.toLowerCase(), e.isEnabled);
    }
    const resolved = resolveEffectiveModules({
      overrideMap: new Map(),
      entitlementMap,
      planCode: plan.code,
      isPaidPlan: Number(plan.monthlyPrice) > 0,
    });
    return {
      ...plan,
      effectiveModules: [...resolved.keys()]
        .sort()
        .map((key) => ({ key, enabled: resolved.get(key)! })),
    };
  }

  /**
   * Create a new subscription plan tier
   */
  async createPlan(dto: CreatePlanDto, actorId?: string, actorEmail?: string) {
    const existing = await this.prisma.platformPlan.findFirst({
      where: {
        OR: [
          { code: dto.code.trim().toUpperCase() },
          { name: dto.name.trim() },
        ],
      },
    });
    if (existing) {
      throw new ConflictException(
        'A subscription plan with this code or name already exists',
      );
    }

    const plan = await this.prisma.platformPlan.create({
      data: {
        name: dto.name.trim(),
        code: dto.code.trim().toUpperCase(),
        description: dto.description,
        monthlyPrice: dto.monthlyPrice,
        annualPrice: dto.annualPrice,
        currency: dto.currency || 'INR',
        maxEmployees: dto.maxEmployees,
        maxStorageGb: dto.maxStorageGb || 5,
        trialDays: dto.trialDays !== undefined ? dto.trialDays : 14,
        isPublic: dto.isPublic !== undefined ? dto.isPublic : true,
      },
    });

    // Populate all known modules into PlanEntitlement
    for (const mod of ALL_HRMS_MODULES) {
      await this.prisma.planEntitlement.create({
        data: {
          planId: plan.id,
          moduleKey: mod.key,
          isEnabled: true,
        },
      });
    }

    if (actorId && actorEmail) {
      this.prisma.platformAuditLog
        .create({
          data: {
            actorId,
            actorEmail,
            actorRole: 'SUPER_ADMIN',
            action: 'PLAN_CREATE',
            targetEntity: 'PlatformPlan',
            targetId: plan.id,
            afterState: plan as any,
          },
        })
        .catch((err) =>
          this.logger.error('Failed to log plan creation audit', err),
        );
    }

    return this.getPlanById(plan.id);
  }

  /**
   * Update plan pricing, employee quotas, or trial duration
   */
  async updatePlan(
    id: string,
    dto: UpdatePlanDto,
    actorId?: string,
    actorEmail?: string,
  ) {
    const plan = await this.prisma.platformPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Subscription plan not found');

    const updated = await this.prisma.platformPlan.update({
      where: { id },
      data: {
        name: dto.name ? dto.name.trim() : undefined,
        description:
          dto.description !== undefined ? dto.description : undefined,
        monthlyPrice:
          dto.monthlyPrice !== undefined ? dto.monthlyPrice : undefined,
        annualPrice:
          dto.annualPrice !== undefined ? dto.annualPrice : undefined,
        maxEmployees:
          dto.maxEmployees !== undefined ? dto.maxEmployees : undefined,
        maxStorageGb:
          dto.maxStorageGb !== undefined ? dto.maxStorageGb : undefined,
        trialDays: dto.trialDays !== undefined ? dto.trialDays : undefined,
        isPublic: dto.isPublic !== undefined ? dto.isPublic : undefined,
        isActive: dto.isActive !== undefined ? dto.isActive : undefined,
      },
      include: { entitlements: true },
    });

    if (actorId && actorEmail) {
      this.prisma.platformAuditLog
        .create({
          data: {
            actorId,
            actorEmail,
            actorRole: 'SUPER_ADMIN',
            action: 'PLAN_UPDATE',
            targetEntity: 'PlatformPlan',
            targetId: id,
            beforeState: plan as any,
            afterState: updated as any,
          },
        })
        .catch((err) =>
          this.logger.error('Failed to log plan update audit', err),
        );
    }

    return updated;
  }

  /**
   * Update the module entitlement matrix for a plan.
   *
   * v3.14: accepts ANY canonical registry key (MODULE_REGISTRY — the 38
   * workspace sidebar modules) plus every legacy module key ever shipped;
   * unknown keys are rejected with 400 so typos can never silently create
   * dead entitlement rows.
   */
  async updateEntitlements(
    planId: string,
    dto: UpdateEntitlementsDto,
    actorId?: string,
    actorEmail?: string,
  ) {
    const plan = await this.prisma.platformPlan.findUnique({
      where: { id: planId },
    });
    if (!plan) throw new NotFoundException('Subscription plan not found');

    const unknownKeys = [
      ...new Set(
        dto.entitlements
          .map((e) => (e.moduleKey ?? '').trim().toLowerCase())
          .filter((k) => k.length > 0 && !KNOWN_PLAN_MODULE_KEYS.has(k)),
      ),
    ];
    if (unknownKeys.length > 0) {
      throw new BadRequestException(
        `Unknown module key(s): ${unknownKeys.join(', ')}. Valid keys are the canonical module registry (GET /platform/subscriptions/modules/registry) plus legacy module keys.`,
      );
    }

    // v3.28.0 fix: persist EVERY key in its canonical spelling. The matrix
    // editor reads/writes canonical registry keys ('messages'), while older
    // rows were saved as route keys ('messaging'). Mixed spellings made the
    // console display "off" while the entitlement stayed on, and a toggle
    // could silently write a contradictory second row. Canonicalize here,
    // drop the stale legacy-spelled duplicate, then flush the guard cache so
    // restrictions apply immediately (both UI and API level).
    const writtenKeys = new Set<string>();
    for (const ent of dto.entitlements) {
      const raw = (ent.moduleKey ?? '').trim().toLowerCase();
      if (!raw) continue;
      const canonical = LEGACY_MODULE_ALIASES[raw] ?? raw;
      await this.prisma.planEntitlement.upsert({
        where: {
          planId_moduleKey: {
            planId,
            moduleKey: canonical,
          },
        },
        update: { isEnabled: ent.isEnabled },
        create: {
          planId,
          moduleKey: canonical,
          isEnabled: ent.isEnabled,
        },
      });
      writtenKeys.add(canonical);
    }
    // Remove legacy-spelled rows that now duplicate a canonical one.
    for (const [legacy, canonical] of Object.entries(LEGACY_MODULE_ALIASES)) {
      if (!writtenKeys.has(canonical)) continue;
      try {
        await this.prisma.planEntitlement.deleteMany({
          where: { planId, moduleKey: legacy },
        });
      } catch {
        // cleanup is best-effort; the resolver prefers canonical rows anyway
      }
    }
    // Restrictions take effect immediately — clear per-company guard caches.
    this.moduleGuard.invalidate();

    if (actorId && actorEmail) {
      this.prisma.platformAuditLog
        .create({
          data: {
            actorId,
            actorEmail,
            actorRole: 'SUPER_ADMIN',
            action: 'PLAN_ENTITLEMENT_UPDATE',
            targetEntity: 'PlatformPlan',
            targetId: planId,
            afterState: dto.entitlements as any,
          },
        })
        .catch((err) =>
          this.logger.error('Failed to log entitlement update audit', err),
        );
    }

    return this.getPlanById(planId);
  }

  /**
   * v3.9: delete a subscription plan (super-admin console "Delete" action).
   *
   * Guards:
   *  - PLAN_FREE / PLAN_TRIAL are structural and can never be deleted
   *    (the freemium pipeline and new-tenant bootstrapping depend on them);
   *  - plans still referenced by any subscription are refused (409) —
   *    deactivate the plan instead so history stays intact;
   *  - otherwise the plan and its entitlement matrix are removed together.
   */
  async deletePlan(planId: string, actorId?: string, actorEmail?: string) {
    const plan = await this.prisma.platformPlan.findUnique({
      where: { id: planId },
      include: { _count: { select: { subscriptions: true } } },
    });
    if (!plan) throw new NotFoundException('Subscription plan not found');

    if (plan.code === 'PLAN_FREE' || plan.code === 'PLAN_TRIAL') {
      throw new ConflictException(
        `The "${plan.name}" plan is a structural plan (freemium/trial pipeline) and cannot be deleted. Deactivate it instead.`,
      );
    }

    const subscriberCount = plan._count?.subscriptions ?? 0;
    if (subscriberCount > 0) {
      throw new ConflictException(
        `"${plan.name}" still has ${subscriberCount} subscription(s) attached and cannot be deleted. Deactivate the plan or move those organizations first.`,
      );
    }

    await this.prisma.$transaction([
      this.prisma.planEntitlement.deleteMany({ where: { planId } }),
      this.prisma.platformPlan.delete({ where: { id: planId } }),
    ]);

    if (actorId && actorEmail) {
      this.prisma.platformAuditLog
        .create({
          data: {
            actorId,
            actorEmail,
            actorRole: 'SUPER_ADMIN',
            action: 'PLAN_DELETED',
            targetEntity: 'PlatformPlan',
            targetId: planId,
            reason: `Plan ${plan.code} (${plan.name}) deleted`,
            afterState: { code: plan.code, name: plan.name } as any,
          },
        })
        .catch((err) =>
          this.logger.error('Failed to log plan deletion audit', err),
        );
    }

    return { deleted: true, deletedPlanId: planId, code: plan.code };
  }

  /**
   * List all tenant subscriptions
   */
  async getAllSubscriptions(query: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query.search) {
      where.company = {
        name: { contains: query.search.trim(), mode: 'insensitive' },
      };
    }

    const [total, items] = await Promise.all([
      this.prisma.subscription.count({ where }),
      this.prisma.subscription.findMany({
        where,
        skip,
        take: limit,
        orderBy: { currentPeriodEnd: 'asc' },
        include: {
          company: {
            select: {
              id: true,
              name: true,
              email: true,
              status: true,
              _count: { select: { employees: true } },
            },
          },
          plan: true,
        },
      }),
    ]);

    return {
      data: items.map((sub) => ({
        id: sub.id,
        companyId: sub.companyId,
        companyName: sub.company.name,
        companyEmail: sub.company.email,
        companyStatus: sub.company.status,
        employeeCount: sub.company._count.employees,
        planName: sub.plan.name,
        planCode: sub.plan.code,
        maxEmployees: sub.plan.maxEmployees,
        monthlyPrice: Number(sub.plan.monthlyPrice),
        billingCycle: sub.billingCycle,
        status: sub.status,
        startDate: sub.startDate,
        currentPeriodEnd: sub.currentPeriodEnd,
        freemiumEndsAt: (sub as any).freemiumEndsAt,
        contractEndsAt: sub.contractEndsAt,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Assign or transition a company's subscription plan (freemium period
   * extension for the FREE plan; seat/term management for paid plans)
   */
  async assignOrUpdateSubscription(
    dto: AssignSubscriptionDto,
    actorId?: string,
    actorEmail?: string,
  ) {
    const [company, plan] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: dto.companyId } }),
      this.prisma.platformPlan.findUnique({ where: { id: dto.planId } }),
    ]);

    if (!company) throw new NotFoundException('Company organization not found');
    if (!plan) throw new NotFoundException('Subscription plan not found');

    const extensionDays =
      dto.extensionDays || (dto.status === 'TRIAL' ? plan.trialDays || 14 : 30);
    const periodEnd = new Date();
    periodEnd.setDate(periodEnd.getDate() + extensionDays);

    const subscription = await this.prisma.subscription.upsert({
      where: { companyId: dto.companyId },
      update: {
        planId: dto.planId,
        billingCycle: (dto.billingCycle as any) || 'ANNUAL',
        status: (dto.status as any) || 'ACTIVE',
        currentPeriodEnd: periodEnd,
        ...(plan.code === 'PLAN_FREE' ? { freemiumEndsAt: periodEnd } : {}),
      },
      create: {
        companyId: dto.companyId,
        planId: dto.planId,
        billingCycle: (dto.billingCycle as any) || 'ANNUAL',
        status: (dto.status as any) || 'ACTIVE',
        currentPeriodEnd: periodEnd,
        freemiumEndsAt: plan.code === 'PLAN_FREE' ? periodEnd : null,
      },
      include: { plan: true },
    });

    // Ensure plan/status changes take effect immediately across all guards
    this.moduleGuard.invalidate(dto.companyId);

    if (actorId && actorEmail) {
      this.prisma.platformAuditLog
        .create({
          data: {
            actorId,
            actorEmail,
            actorRole: 'SUPER_ADMIN',
            action: 'SUBSCRIPTION_CHANGE',
            targetEntity: 'Subscription',
            targetId: subscription.id,
            companyId: dto.companyId,
            afterState: {
              planName: plan.name,
              status: subscription.status,
              periodEnd,
            } as any,
          },
        })
        .catch((err) =>
          this.logger.error('Failed to log subscription change audit', err),
        );
    }

    return subscription;
  }

  /**
   * Set company-specific feature override
   */
  async setCompanyOverride(
    companyId: string,
    moduleKey: string,
    isEnabled: boolean,
    reason?: string,
    actorId?: string,
    actorEmail?: string,
  ) {
    const override = await this.prisma.organizationFeatureOverride.upsert({
      where: {
        companyId_moduleKey: {
          companyId,
          moduleKey: moduleKey.toLowerCase(),
        },
      },
      update: { isEnabled, reason: reason || null },
      create: {
        companyId,
        moduleKey: moduleKey.toLowerCase(),
        isEnabled,
        reason: reason || null,
      },
    });

    // Clear module entitlement cache immediately so overrides apply at once
    this.moduleGuard.invalidate(companyId);

    if (actorId && actorEmail) {
      this.prisma.platformAuditLog
        .create({
          data: {
            actorId,
            actorEmail,
            actorRole: 'SUPER_ADMIN',
            action: 'FEATURE_OVERRIDE_SET',
            targetEntity: 'OrganizationFeatureOverride',
            targetId: override.id,
            companyId,
            afterState: override as any,
            reason: reason || null,
          },
        })
        .catch((err) =>
          this.logger.error('Failed to log feature override audit', err),
        );
    }

    return override;
  }

  /**
   * List overrides for a company
   */
  async getCompanyOverrides(companyId: string) {
    return this.prisma.organizationFeatureOverride.findMany({
      where: { companyId },
      orderBy: { moduleKey: 'asc' },
    });
  }

  /**
   * Subscription lifecycle history from audit log
   */
  async getSubscriptionHistory(query: {
    companyId?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = {
      OR: [
        {
          targetEntity: {
            in: ['Subscription', 'PlatformPlan', 'OrganizationFeatureOverride'],
          },
        },
        {
          action: {
            in: [
              'SUBSCRIPTION_CHANGE',
              'PLAN_CREATE',
              'PLAN_UPDATE',
              'PLAN_ENTITLEMENT_UPDATE',
              'FEATURE_OVERRIDE_SET',
            ],
          },
        },
      ],
    };

    if (query.companyId) {
      where.companyId = query.companyId;
    }

    const [total, items] = await Promise.all([
      this.prisma.platformAuditLog.count({ where }),
      this.prisma.platformAuditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          company: {
            select: { id: true, name: true, email: true },
          },
        },
      }),
    ]);

    return {
      data: items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
