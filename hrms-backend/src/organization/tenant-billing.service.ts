import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformSettingsService } from '../platform/settings/platform-settings.service';
import { RazorpayService } from '../platform/billing/razorpay.service';
import { PlatformBillingService } from '../platform/billing/platform-billing.service';
import { SubscriptionGuard } from '../platform/subscriptions/guards/subscription.guard';
import {
  FREEMIUM_CORE_MODULES,
  MODULE_REGISTRY,
  PLAN_TIER_LADDER,
  TIER_DEFAULT_MODULES,
  tierDefaultSet,
  resolveEffectiveModules, LEGACY_MODULE_ALIASES } from '../platform/subscriptions/module-registry';
import { computeGst } from '../common/gst';
import { renderTaxInvoicePdf } from '../common/pdf/tax-invoice-pdf';
import { loadLogoBuffer, loadGlobizhrLogo } from '../common/pdf/pdf.util';
import { addMonths, remainingFraction } from '../common/time';

/**
 * Tenant self-service billing: real per-user metered checkout with Razorpay.
 *
 * SECURITY MODEL (no client-side bypass possible):
 *  - The client never sends an amount. The server reads SystemConfig
 *    (pricePerUserPerMonth) and the live employee count, computes the invoice,
 *    and creates the Razorpay order itself.
 *  - Checkout success requires HMAC-SHA256(order_id|payment_id, KEY_SECRET)
 *    verification server-side, plus a direct Razorpay payment fetch to
 *    confirm the captured amount (defense in depth).
 *  - Sandbox simulation (SANDBOX_PAYMENTS=true, non-production only) still
 *    goes through the same HMAC verification path — it merely lets the demo
 *    complete without live gateway keys.
 */
@Injectable()
export class TenantBillingService {
  private readonly logger = new Logger(TenantBillingService.name);

  constructor(
    private prisma: PrismaService,
    private settings: PlatformSettingsService,
    private razorpay: RazorpayService,
    private platformBilling: PlatformBillingService,
    private subGuard: SubscriptionGuard,
  ) {}

  /**
   * Is the sandbox payment simulator active? (non-production only)
   */
  isSandboxPayments(): boolean {
    return (
      process.env.SANDBOX_PAYMENTS === 'true' &&
      process.env.NODE_ENV !== 'production'
    );
  }

  /**
   * Effective module availability for the tenant's plan — used by the
   * frontend to filter navigation and show upgrade prompts.
   * Order: org overrides > plan entitlements > tier defaults.
   *
   * v3.14: returns an entry for EVERY canonical registry key (sidebar key)
   * plus all legacy stored keys, merging stored plan modules with the
   * registry so newly added modules never come back undefined. Also returns
   * the full registry (names/descriptions/groups) additively so any page can
   * render plan/module details.
   */
  async getCompanyModules(companyId: string) {
    const [subscription, overrides, ladderPlans] = await Promise.all([
      this.prisma.subscription.findUnique({
        where: { companyId },
        include: { plan: { include: { entitlements: true } } },
      }),
      this.prisma.organizationFeatureOverride.findMany({
        where: { companyId },
        select: { moduleKey: true, isEnabled: true },
      }),
      this.prisma.platformPlan.findMany({
        where: { code: { in: [...PLAN_TIER_LADDER] } },
        select: { code: true, name: true, monthlyPrice: true, entitlements: true },
      }),
    ]);

    const plan = subscription?.plan ?? null;
    const isPaidPlan = plan ? Number(plan.monthlyPrice) > 0 : true;
    const overrideMap = new Map(
      overrides.map((o) => [o.moduleKey.toLowerCase(), o.isEnabled]),
    );
    const entitlementMap = new Map<string, boolean>();
    for (const e of plan?.entitlements ?? []) {
      entitlementMap.set(e.moduleKey.toLowerCase(), e.isEnabled);
    }

    const freemiumEndsAt = subscription?.freemiumEndsAt ?? null;
    const freemiumActive =
      plan?.code === 'PLAN_FREE' &&
      !!freemiumEndsAt &&
      new Date(freemiumEndsAt) > new Date();

    // Shared resolver (identical to the ModuleEntitlementGuard): overrides >
    // plan entitlement rows (canonical or legacy spelling) > tier defaults.
    const resolved = resolveEffectiveModules({
      overrideMap,
      entitlementMap,
      planCode: plan?.code ?? null,
      isPaidPlan,
    });

    // Legacy parity: the pre-registry response always carried the statutory
    // add-on keys below (resolved the historical way: override > row >
    // plan-matrix default). Registry keys supersede them; these stay so
    // existing frontends keep seeing them.
    const planHasMatrix = entitlementMap.size > 0;
    for (const legacyKey of ['credentials', 'india']) {
      if (!resolved.has(legacyKey)) {
        const enabled = overrideMap.has(legacyKey)
          ? overrideMap.get(legacyKey)!
          : entitlementMap.has(legacyKey)
            ? entitlementMap.get(legacyKey)!
            : planHasMatrix
              ? false
              : isPaidPlan || FREEMIUM_CORE_MODULES.has(legacyKey);
        resolved.set(legacyKey, enabled);
      }
    }

    const modules = [...resolved.keys()]
      .sort()
      .map((key) => ({ key, enabled: resolved.get(key)! }));

    // Additive (v3.17): upgrade-prompt details. Deterministic — always derived
    // from the plan CODE tier defaults (TIER_DEFAULT_MODULES), never from this
    // org's custom overrides, so the UI and enforcement can never diverge.
    const planTiers = this.buildPlanTiers(ladderPlans);
    const nextPlan = this.buildNextPlan(
      plan?.code ?? null,
      tierDefaultSet(plan?.code ?? null, isPaidPlan),
      planTiers,
    );

    // v3.30.0 — per-module upgrade target FROM THE DB ENTITLEMENT MATRIX
    // (what the super admin actually configured), not tier defaults: for
    // every module disabled for this org, the cheapest/lowest tier above the
    // current one whose matrix enables it. UI renders "Upgrade to {name}".
    const currentIdx = PLAN_TIER_LADDER.indexOf(plan?.code ?? '');
    const entitlementsByCode = new Map<string, Map<string, boolean>>();
    for (const lp of ladderPlans as any[]) {
      const map = new Map<string, boolean>();
      for (const e of lp.entitlements ?? []) {
        const raw = String(e.moduleKey).toLowerCase();
        // seeded rows may carry legacy spellings — normalize to registry keys
        map.set(LEGACY_MODULE_ALIASES[raw] ?? raw, e.isEnabled);
      }
      entitlementsByCode.set(lp.code, map);
    }
    const moduleUpgradePlan: Record<string, { code: string; name: string; monthlyPrice: number }> = {};
    for (const [key, enabled] of resolved) {
      if (enabled) continue;
      for (let i = currentIdx + 1; i < PLAN_TIER_LADDER.length; i++) {
        const code = PLAN_TIER_LADDER[i];
        const rows = entitlementsByCode.get(code);
        let unlocksIt: boolean;
        if (rows && rows.has(key.toLowerCase())) {
          // explicit row wins
          unlocksIt = rows.get(key.toLowerCase()) === true;
        } else {
          // no explicit row for this key on that tier → tier default decides
          unlocksIt = TIER_DEFAULT_MODULES[code]?.has(key) ?? false;
        }
        if (unlocksIt) {
          const tier = planTiers.find((t) => t.code === code);
          if (tier) {
            moduleUpgradePlan[key] = { code: tier.code, name: tier.name, monthlyPrice: tier.monthlyPrice };
            break;
          }
        }
      }
    }

    return {
      plan: plan
        ? {
            id: plan.id,
            code: plan.code,
            name: plan.name,
            monthlyPrice: Number(plan.monthlyPrice),
            isPaid: isPaidPlan,
          }
        : null,
      subscriptionStatus: subscription?.status ?? null,
      freemiumEndsAt,
      freemiumActive,
      modules,
      // Additive: canonical registry with details so the UI can render every
      // module with name/group/description and its plan availability.
      registry: MODULE_REGISTRY.map((m) => ({
        ...m,
        enabled: resolved.get(m.key) ?? true,
      })),
      // Additive: the full ordered plan ladder for upgrade details.
      planTiers,
      // Additive: next tier above the current plan (null when already at the
      // ladder top or on a structural PLAN_TRIAL) with the registry modules
      // its tier defaults enable over the current tier defaults.
      nextPlan,
      // v3.30.0 — moduleKey → the plan tier (from the DB matrix) that unlocks it
      moduleUpgradePlan,
    };
  }

  /**
   * The ordered plan ladder (PLAN_FREE → PLAN_STARTER → PLAN_PRO →
   * PLAN_ENTERPRISE). Only tiers provisioned in this environment are listed,
   * always in the fixed ladder order; prices come from the live plan rows.
   */
  private buildPlanTiers(
    ladderPlans: Array<{ code: string; name: string; monthlyPrice: unknown }>,
  ): Array<{
    code: string;
    name: string;
    monthlyPrice: number;
    isPaid: boolean;
  }> {
    const byCode = new Map(ladderPlans.map((p) => [p.code, p]));
    return PLAN_TIER_LADDER.filter((code) => byCode.has(code)).map((code) => {
      const row = byCode.get(code)!;
      const monthlyPrice = Number(row.monthlyPrice);
      return {
        code,
        name: row.name,
        monthlyPrice,
        isPaid: monthlyPrice > 0,
      };
    });
  }

  /**
   * Next tier ABOVE the current plan in PLAN_TIER_LADDER with `unlocks`:
   * registry modules disabled under the current tier defaults but enabled
   * under the next tier's defaults (names from MODULE_REGISTRY, sorted by
   * group then name). alwaysOn modules are excluded — resolveEffectiveModules
   * forces them open for every plan, so they can never be part of an unlock.
   *
   * PLAN_TRIAL is not purchasable, so it is resolved against its underlying
   * paid tier: the lowest PAID ladder tier whose tier defaults unlock
   * anything disabled under the trial's tier defaults. tierDefaultSet
   * resolves PLAN_TRIAL to the full registry set (TIER_ALL_KEYS, same as the
   * top tiers), so nothing is left to unlock and this deterministically
   * yields null — a trial already showcases every module.
   */
  private buildNextPlan(
    planCode: string | null,
    currentTierSet: ReadonlySet<string>,
    planTiers: Array<{
      code: string;
      name: string;
      monthlyPrice: number;
      isPaid: boolean;
    }>,
  ) {
    if (!planCode) return null;

    let nextCode: string | null = null;
    if (planCode === 'PLAN_TRIAL') {
      for (const code of PLAN_TIER_LADDER) {
        if (code === 'PLAN_FREE') continue; // paid tiers only
        const tierSet = TIER_DEFAULT_MODULES[code];
        if (!tierSet) continue;
        const unlocksAnything = MODULE_REGISTRY.some(
          (m) => !m.alwaysOn && !currentTierSet.has(m.key) && tierSet.has(m.key),
        );
        if (unlocksAnything) {
          nextCode = code;
          break;
        }
      }
    } else {
      const ladderIdx = PLAN_TIER_LADDER.indexOf(planCode);
      if (ladderIdx >= 0 && ladderIdx < PLAN_TIER_LADDER.length - 1) {
        nextCode = PLAN_TIER_LADDER[ladderIdx + 1];
      }
    }

    if (!nextCode) return null;
    const tier = planTiers.find((t) => t.code === nextCode);
    if (!tier) return null; // next tier not provisioned in this environment

    const nextTierSet =
      TIER_DEFAULT_MODULES[nextCode] ?? tierDefaultSet(nextCode, true);
    const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
    const unlocks = MODULE_REGISTRY.filter(
      (m) => !m.alwaysOn && !currentTierSet.has(m.key) && nextTierSet.has(m.key),
    )
      .sort((a, b) => cmp(a.group, b.group) || cmp(a.name, b.name))
      .map((m) => ({ key: m.key, name: m.name }));

    return {
      code: nextCode,
      name: tier.name,
      monthlyPrice: tier.monthlyPrice,
      isPaid: tier.isPaid,
      unlocks,
    };
  }

  /**
   * Compute the current ANNUAL amount for a company (server-side truth):
   * activeUsers x pricePerUserPerMonth x contractMonths, billed upfront for
   * the whole contract term.
   */
  async quote(companyId: string) {
    const config = await this.settings.getConfig();
    const [activeUsers, subscription, company] = await Promise.all([
      this.prisma.employee.count({ where: { companyId, exitRecord: null } }),
      this.prisma.subscription.findUnique({ where: { companyId } }),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { state: true, gstin: true },
      }),
    ]);
    const billable = Math.max(config.minUsersPerInvoice, activeUsers);
    const baseAmount =
      billable * config.pricePerUserPerMonth * config.contractMonths;
    const gst = computeGst(
      baseAmount,
      config.gstPercent,
      company?.state,
      config.sellerState,
      config.gstEnabled,
    );
    const amount = Math.round((baseAmount + gst.taxAmount) * 100) / 100;
    return {
      activeUsers,
      billableUsers: billable,
      perUserPrice: config.pricePerUserPerMonth,
      contractMonths: config.contractMonths,
      baseAmount: Math.round(baseAmount * 100) / 100,
      tax: {
        label: gst.taxLabel,
        rate: gst.taxRate,
        amount: gst.taxAmount,
        cgst: gst.cgstAmount,
        sgst: gst.sgstAmount,
        igst: gst.igstAmount,
        placeOfSupply: gst.placeOfSupply,
      },
      amount,
      currency: config.currency,
      gstPercent: config.gstPercent,
      isFreemium: subscription
        ? subscription.planId
          ? (await this.prisma.platformPlan.findUnique({ where: { id: subscription.planId } }))?.code === 'PLAN_FREE'
          : false
        : true,
    };
  }

  /**
   * Create (or reuse) the payable invoice for the current period and open a
   * Razorpay order. Activates the paid plan immediately with the invoice due
   * in invoiceDueDays (grace behaviour handled by the lifecycle cron).
   */
  async checkout(
    companyId: string,
    dto: { couponCode?: string },
    actor: { id: string; email: string },
  ) {
    const config = await this.settings.getConfig();

    // Company must exist (AuthGuard guarantees session company)
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
    });
    if (!company) throw new BadRequestException('Company not found');

    // Resolve or bootstrap the subscription row
    let subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
    });
    if (!subscription) {
      const freePlan = await this.prisma.platformPlan.findFirst({
        where: { code: 'PLAN_FREE' },
      });
      if (!freePlan) {
        throw new ServiceUnavailableException(
          'Billing plans are not provisioned yet. Contact platform support.',
        );
      }
      subscription = await this.prisma.subscription.create({
        data: {
          companyId,
          planId: freePlan.id,
          billingCycle: 'MONTHLY',
          status: 'ACTIVE',
          currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        },
      });
    }

    // Already on a paid contract with a valid period and no pending invoice?
    const paidPlan =
      subscription.planId &&
      (await this.prisma.platformPlan.findUnique({
        where: { id: subscription.planId },
      }))?.code !== 'PLAN_FREE';
    if (
      paidPlan &&
      subscription.status === 'ACTIVE' &&
      subscription.contractEndsAt &&
      subscription.contractEndsAt > new Date()
    ) {
      const pendingInvoice = await this.prisma.invoice.findFirst({
        where: { companyId, status: 'ISSUED' },
        orderBy: { createdAt: 'desc' },
      });
      if (!pendingInvoice) {
        throw new ConflictException(
          `Your subscription is already active until ${subscription.contractEndsAt.toDateString()}.`,
        );
      }
      return this.buildCheckoutResponse(pendingInvoice, null);
    }

    // Server-side amount computation (annual: users x perUser x contractMonths)
    // GST (when enabled) is computed on the discounted base; the invoice
    // total = base + tax. Tax snapshot fields are stored on the invoice for
    // the PDF/tax-invoice design.
    const quote = await this.quote(companyId);
    let baseAmount = quote.baseAmount;
    let couponCode: string | null = null;

    let freeCheckout = false;
    if (dto.couponCode && dto.couponCode.trim()) {
      const validated = await this.platformBilling.validateCoupon(
        dto.couponCode,
        baseAmount,
      );
      baseAmount = Math.max(0, validated.finalAmount);
      couponCode = validated.code;
    }

    // v3.33.0 — a coupon can legitimately zero out the amount (100% or
    // full-value codes). Instead of refusing checkout, settle it for free:
    // the invoice is marked PAID with a zero-value COUPON payment and the
    // plan/seat activation below proceeds immediately.
    if (baseAmount <= 0) {
      freeCheckout = true;
    }

    const gst = computeGst(
      baseAmount,
      config.gstPercent,
      company.state,
      config.sellerState,
      config.gstEnabled,
    );
    const amount = Math.round((baseAmount + gst.taxAmount) * 100) / 100;

    // Contract term for this invoice (annual: now -> now + contractMonths)
    const now = new Date();
    const contractStartsAt = now;
    const contractEndsAt = addMonths(now, config.contractMonths);

    // Reuse an open invoice for the current term if one exists (payment retry)
    let invoice = await this.prisma.invoice.findFirst({
      where: {
        companyId,
        status: 'ISSUED',
        periodStart: contractStartsAt,
        periodEnd: contractEndsAt,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (invoice) {
      invoice = await this.prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          amountDue: amount,
          couponCode,
          perUserPrice: config.pricePerUserPerMonth,
          userCount: quote.billableUsers,
          dueDate: new Date(now.getTime() + config.invoiceDueDays * 86400000),
          taxableAmount: gst.taxableAmount,
          taxLabel: gst.taxLabel,
          taxRate: gst.taxRate,
          taxAmount: gst.taxAmount,
          cgstAmount: gst.cgstAmount,
          sgstAmount: gst.sgstAmount,
          igstAmount: gst.igstAmount,
          placeOfSupply: gst.placeOfSupply,
          sellerName: config.sellerLegalName,
          sellerAddress: config.sellerAddress,
          sellerGstin: config.sellerGstin ?? null,
          buyerGstin: company.gstin ?? null,
          sacCode: config.invoiceSacCode,
          notes: config.invoiceNotes ?? null,
        },
      });
    } else {
      const year = now.getFullYear();
      const invoiceNumber = await this.nextInvoiceNumber(
        config.invoicePrefix,
        year,
      );
      invoice = await this.prisma.invoice.create({
        data: {
          invoiceNumber,
          companyId,
          subscriptionId: subscription.id,
          amountDue: amount,
          currency: config.currency,
          status: 'ISSUED',
          dueDate: new Date(now.getTime() + config.invoiceDueDays * 86400000),
          couponCode,
          periodStart: contractStartsAt,
          periodEnd: contractEndsAt,
          perUserPrice: config.pricePerUserPerMonth,
          userCount: quote.billableUsers,
          taxableAmount: gst.taxableAmount,
          taxLabel: gst.taxLabel,
          taxRate: gst.taxRate,
          taxAmount: gst.taxAmount,
          cgstAmount: gst.cgstAmount,
          sgstAmount: gst.sgstAmount,
          igstAmount: gst.igstAmount,
          placeOfSupply: gst.placeOfSupply,
          sellerName: config.sellerLegalName,
          sellerAddress: config.sellerAddress,
          sellerGstin: config.sellerGstin ?? null,
          buyerGstin: company.gstin ?? null,
          sacCode: config.invoiceSacCode,
          notes: config.invoiceNotes ?? null,
        },
      });
    }

    // Activate the paid plan for the annual contract. v3.9: the billed seats
    // become this org's pre-paid seat pool (buy-seats model).
    const paidPlanRow = await this.prisma.platformPlan.findFirst({
      where: { code: 'PLAN_STARTER', isActive: true },
    });
    if (paidPlanRow) {
      await this.prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          planId: paidPlanRow.id,
          billingCycle: 'ANNUAL',
          status: 'ACTIVE',
          contractStartsAt,
          contractEndsAt,
          currentPeriodEnd: contractEndsAt,
          freemiumEndsAt: null,
          seatsPaid: quote.billableUsers,
        },
      });
    }

    await this.prisma.platformAuditLog
      .create({
        data: {
          actorEmail: actor.email,
          actorRole: 'SUPER_ADMIN',
          action: 'CHECKOUT_STARTED',
          targetEntity: 'Invoice',
          targetId: invoice.id,
          companyId,
          afterState: {
            invoiceNumber: invoice.invoiceNumber,
            amount,
            couponCode,
            gateway: this.razorpay.isConfigured()
              ? 'RAZORPAY'
              : this.isSandboxPayments()
                ? 'SANDBOX'
                : 'MANUAL',
          } as any,
        },
      })
      .catch(() => {});

    // v3.33.0 — fully-discounted checkout: no gateway, instant settlement.
    if (freeCheckout) {
      await this.settleFreeInvoice(invoice, couponCode, actor);
      return {
        freeCheckout: true,
        message: 'Coupon covered the entire amount — your plan is active.',
        invoice: {
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          amountDue: Number(invoice.amountDue),
          currency: invoice.currency,
          couponCode,
          status: 'PAID',
        },
      };
    }

    return this.buildCheckoutResponse(invoice, null);
  }

  /**
   * Collision-free invoice number: MAX existing sequence for this year + 1
   * (count()-based numbering duplicates after voided/deleted invoices).
   * Retries once on the rare concurrent-creation race.
   */
  private async nextInvoiceNumber(prefix: string, year: number): Promise<string> {
    const padded = (n: number) => String(n).padStart(5, '0');
    for (let attempt = 0; attempt < 3; attempt++) {
      const last = await this.prisma.invoice.findFirst({
        where: { invoiceNumber: { startsWith: `${prefix}-${year}-` } },
        orderBy: { invoiceNumber: 'desc' },
        select: { invoiceNumber: true },
      });
      const lastSeq = last
        ? parseInt(last.invoiceNumber.split('-').pop() ?? '0', 10)
        : 0;
      const candidate = `${prefix}-${year}-${padded(lastSeq + 1)}`;
      const exists = await this.prisma.invoice.findUnique({
        where: { invoiceNumber: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    // Last resort: timestamp suffix keeps uniqueness without blocking billing
    return `${prefix}-${year}-${Date.now().toString().slice(-8)}`;
  }

  private async buildCheckoutResponse(invoice: any, order: any) {
    const config = await this.settings.getConfig();
    const sandbox = this.isSandboxPayments();
    // Sandbox simulator takes precedence so dev environments never hit the
    // real gateway; production (no SANDBOX_PAYMENTS) always uses live keys.
    const useRazorpay = this.razorpay.isConfigured() && !sandbox;

    let orderId: string | null = null;
    if (useRazorpay) {
      try {
        const created = await this.razorpay.createOrder({
          amountPaise: Math.round(Number(invoice.amountDue) * 100),
          currency: invoice.currency,
          receipt: invoice.invoiceNumber,
          notes: { invoiceId: invoice.id },
        });
        orderId = created.id;
      } catch (err: any) {
        // v3.9 fix: a rejected/unreachable gateway used to bubble up as a raw
        // 503. In sandbox mode fall back to the simulator order; otherwise
        // re-raise with an actionable message.
        if (sandbox) {
          this.logger.warn(
            `Razorpay order failed (${err?.message}) — falling back to sandbox order for ${invoice.invoiceNumber}`,
          );
          orderId = `order_sbx_${crypto.randomBytes(10).toString('hex')}`;
        } else {
          throw err;
        }
      }
    } else if (sandbox) {
      orderId = `order_sbx_${crypto.randomBytes(10).toString('hex')}`;
    }

    if (orderId) {
      // Track the order as a PENDING payment (idempotency key = order id)
      await this.prisma.payment.upsert({
        where: { idempotencyKey: orderId },
        update: { invoiceId: invoice.id, amount: Number(invoice.amountDue) },
        create: {
          invoiceId: invoice.id,
          amount: Number(invoice.amountDue),
          currency: invoice.currency,
          gateway: useRazorpay ? 'RAZORPAY' : 'RAZORPAY',
          idempotencyKey: orderId,
          status: 'PENDING',
        },
      });
    }

    return {
      invoice: {
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        amountDue: Number(invoice.amountDue),
        currency: invoice.currency,
        dueDate: invoice.dueDate,
        perUserPrice: invoice.perUserPrice ? Number(invoice.perUserPrice) : null,
        userCount: invoice.userCount,
        couponCode: invoice.couponCode,
        periodStart: invoice.periodStart,
        periodEnd: invoice.periodEnd,
      },
      gateway: {
        mode: useRazorpay ? 'RAZORPAY' : sandbox ? 'SANDBOX' : 'MANUAL',
        orderId,
        keyId: useRazorpay ? this.razorpay.getKeyId() : null,
      },
      config: {
        currency: config.currency,
        pricePerUserPerMonth: config.pricePerUserPerMonth,
        gstPercent: config.gstPercent,
      },
      tax: invoice.taxLabel
        ? {
            label: invoice.taxLabel,
            rate: invoice.taxRate ? Number(invoice.taxRate) : 0,
            amount: invoice.taxAmount ? Number(invoice.taxAmount) : 0,
            cgst: invoice.cgstAmount ? Number(invoice.cgstAmount) : 0,
            sgst: invoice.sgstAmount ? Number(invoice.sgstAmount) : 0,
            igst: invoice.igstAmount ? Number(invoice.igstAmount) : 0,
            placeOfSupply: invoice.placeOfSupply,
          }
        : null,
    };
  }

  /**
   * v3.9: quote for buying `seats` additional seats on top of the current
   * contract. Active annual contract → each seat is billed prorated from
   * today until the contract ends; GST applies exactly as on contract
   * invoices. Orgs without an active contract must use the normal checkout
   * (the contract invoice already includes their seats).
   */
  async seatQuote(companyId: string, seats: number) {
    const n = Math.floor(Number(seats) || 0);
    if (n < 1) throw new BadRequestException('Seat count must be at least 1');
    if (n > 1000) throw new BadRequestException('Seat count too large (max 1000 per purchase)');

    const config = await this.settings.getConfig();
    const [subscription, company] = await Promise.all([
      this.prisma.subscription.findUnique({ where: { companyId } }),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { state: true, gstin: true },
      }),
    ]);
    const now = new Date();
    const activeContract =
      subscription?.status === 'ACTIVE' &&
      subscription.contractStartsAt &&
      subscription.contractEndsAt &&
      new Date(subscription.contractEndsAt) > now;
    if (!activeContract) {
      throw new ConflictException(
        'Buy seats is available once your annual contract is active — use Upgrade to start or renew your contract first.',
      );
    }

    const start = new Date(subscription.contractStartsAt!);
    const end = new Date(subscription.contractEndsAt!);
    const termDays = Math.max(
      1,
      Math.round((end.getTime() - start.getTime()) / 86400000),
    );
    const frac = remainingFraction(now, end, termDays);
    const annualPerSeat = config.pricePerUserPerMonth * config.contractMonths;
    const perSeat = Math.round(annualPerSeat * frac * 100) / 100;
    const baseAmount = Math.round(perSeat * n * 100) / 100;
    const gst = computeGst(
      baseAmount,
      config.gstPercent,
      company?.state,
      config.sellerState,
      config.gstEnabled,
    );
    const amount = Math.round((baseAmount + gst.taxAmount) * 100) / 100;

    return {
      seats: n,
      perSeatAmount: perSeat,
      baseAmount,
      prorationDays: Math.round(frac * termDays),
      contractEndsAt: end,
      tax: {
        label: gst.taxLabel,
        rate: gst.taxRate,
        amount: gst.taxAmount,
        cgst: gst.cgstAmount,
        sgst: gst.sgstAmount,
        igst: gst.igstAmount,
        placeOfSupply: gst.placeOfSupply,
      },
      amount,
      currency: config.currency,
      gstPercent: config.gstPercent,
    };
  }

  /**
   * v3.9: create the payable invoice + gateway order for `seats` additional
   * seats. The invoice is kind=SEATS and settles seatsPaid += seats on
   * verification (the org can then add employees up to the new seat count).
   */
  async seatCheckout(
    companyId: string,
    seats: number,
    actor: { id: string; email: string },
    couponCode?: string,
  ) {
    const n = Math.floor(Number(seats) || 0);
    if (n < 1) throw new BadRequestException('Seat count must be at least 1');

    const quote = await this.seatQuote(companyId, n);
    // v3.33.0 — coupons now apply to seat top-ups as well: discount the
    // prorated seat base, recompute GST on the discounted base. A coupon
    // that zeroes the amount settles the purchase instantly (no gateway).
    let seatCouponCode: string | null = null;
    if (couponCode && couponCode.trim()) {
      const validated = await this.platformBilling.validateCoupon(
        couponCode,
        quote.baseAmount,
      );
      const discountedBase = Math.max(0, validated.finalAmount);
      const config0 = await this.settings.getConfig();
      const company0 = await this.prisma.company.findUnique({
        where: { id: companyId },
        select: { state: true },
      });
      const gst0 = computeGst(
        discountedBase,
        config0.gstPercent,
        company0?.state,
        config0.sellerState,
        config0.gstEnabled,
      );
      quote.baseAmount = discountedBase;
      quote.amount = Math.round((discountedBase + gst0.taxAmount) * 100) / 100;
      quote.tax = {
        label: gst0.taxLabel,
        rate: gst0.taxRate,
        amount: gst0.taxAmount,
        cgst: gst0.cgstAmount,
        sgst: gst0.sgstAmount,
        igst: gst0.igstAmount,
        placeOfSupply: gst0.placeOfSupply,
      };
      seatCouponCode = validated.code;
    }
    const config = await this.settings.getConfig();
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
    });
    if (!company) throw new BadRequestException('Company not found');
    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
    });
    if (!subscription) throw new BadRequestException('Subscription not found');

    const now = new Date();
    const contractEndsAt = new Date(quote.contractEndsAt);
    const invoiceNumber = await this.nextInvoiceNumber(
      config.invoicePrefix,
      now.getFullYear(),
    );
    const invoice = await this.prisma.invoice.create({
      data: {
        invoiceNumber,
        companyId,
        subscriptionId: subscription.id,
        amountDue: quote.amount,
        currency: config.currency,
        status: 'ISSUED',
        dueDate: new Date(now.getTime() + config.invoiceDueDays * 86400000),
        periodStart: now,
        periodEnd: contractEndsAt,
        couponCode: seatCouponCode,
        perUserPrice: config.pricePerUserPerMonth,
        userCount: n,
        kind: 'SEATS',
        taxableAmount: quote.tax.label ? quote.baseAmount : quote.amount,
        taxLabel: quote.tax.label,
        taxRate: quote.tax.rate,
        taxAmount: quote.tax.amount,
        cgstAmount: quote.tax.cgst,
        sgstAmount: quote.tax.sgst,
        igstAmount: quote.tax.igst,
        placeOfSupply: quote.tax.placeOfSupply,
        sellerName: config.sellerLegalName,
        sellerAddress: config.sellerAddress,
        sellerGstin: config.sellerGstin ?? null,
        buyerGstin: company.gstin ?? null,
        sacCode: config.invoiceSacCode,
        notes: config.invoiceNotes ?? null,
      },
    });

    await this.prisma.platformAuditLog
      .create({
        data: {
          actorEmail: actor.email,
          actorRole: 'SUPER_ADMIN',
          action: 'SEAT_PURCHASE_STARTED',
          targetEntity: 'Invoice',
          targetId: invoice.id,
          companyId,
          afterState: {
            invoiceNumber,
            seats: n,
            amount: quote.amount,
            prorationDays: quote.prorationDays,
          } as any,
        },
      })
      .catch(() => {});

    // v3.33.0 — fully-discounted seat purchase: settle immediately and grow
    // the pre-paid seat pool without a gateway round-trip.
    if (Number(quote.amount) <= 0) {
      await this.settleFreeInvoice(invoice, seatCouponCode, actor);
      await this.prisma.subscription.update({
        where: { id: subscription.id },
        data: { seatsPaid: (subscription.seatsPaid ?? 0) + n },
      });
      this.subGuard.invalidate(companyId);
      return {
        freeCheckout: true,
        message: 'Coupon covered the entire amount — seats added instantly.',
        invoice: {
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          amountDue: Number(invoice.amountDue),
          currency: invoice.currency,
          couponCode: seatCouponCode,
          status: 'PAID',
        },
        seatsAdded: n,
        seatsPaid: (subscription.seatsPaid ?? 0) + n,
      };
    }

    return this.buildCheckoutResponse(invoice, null);
  }

  /**
   * Render the GST tax invoice PDF (letterhead + tax breakup) for a tenant
   * invoice. Ownership is enforced: the invoice must belong to the company.
   */
  async renderInvoicePdf(companyId: string, invoiceId: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
    });
    if (!invoice) throw new BadRequestException('Invoice not found');

    const [company, config] = await Promise.all([
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: {
          name: true,
          address: true,
          city: true,
          state: true,
          pincode: true,
          gstin: true,
          email: true,
          settings: { select: { companyLogo: true } },
        },
      }),
      this.settings.getConfig(),
    ]);

    // v3.9: fall back to the bundled GlobizHR brand logo so every customer
    // tax invoice carries our identity even before the tenant uploads one.
    const logo =
      (await loadLogoBuffer(company?.settings?.companyLogo ?? null)) ??
      loadGlobizhrLogo();
    const buffer = await renderTaxInvoicePdf(
      invoice as any,
      company ?? { name: 'Customer' },
      logo,
    );

    // Best-effort persistent copy so the invoice list can deep-link later
    try {
      const uploadsDir = path.resolve(process.cwd(), 'uploads', 'invoices');
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, `${invoice.invoiceNumber}.pdf`), buffer);
      await this.prisma.invoice
        .update({ where: { id: invoice.id }, data: { pdfUrl: `/uploads/invoices/${invoice.invoiceNumber}.pdf` } })
        .catch(() => {});
    } catch {
      // streaming response works regardless
    }

    return buffer;
  }

  /**
   * v3.33.0 — settle a fully-discounted invoice without a gateway: mark the
   * invoice PAID, record a zero-value COUPON payment (idempotent) and
   * consume the coupon exactly once.
   */
  private async settleFreeInvoice(
    invoice: {
      id: string;
      companyId?: string;
      invoiceNumber: string;
      amountDue: any;
      currency: string;
    },
    couponCode: string | null,
    actor: { id: string; email: string },
  ) {
    await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        amountPaid: Number(invoice.amountDue) || 0,
        status: 'PAID',
        paidAt: new Date(),
      },
    });
    await this.prisma.payment.upsert({
      where: { idempotencyKey: `coupon_${invoice.id}` },
      update: { status: 'SUCCEEDED', failureReason: null },
      create: {
        invoiceId: invoice.id,
        amount: Number(invoice.amountDue) || 0,
        currency: invoice.currency || 'INR',
        gateway: 'COUPON',
        idempotencyKey: `coupon_${invoice.id}`,
        status: 'SUCCEEDED',
      },
    });
    if (couponCode) {
      await this.prisma.coupon
        .updateMany({
          where: { code: couponCode },
          data: { usageCount: { increment: 1 } },
        })
        .catch(() => {});
    }
    await this.prisma.platformAuditLog
      .create({
        data: {
          actorEmail: actor.email,
          actorRole: 'TENANT_ADMIN',
          action: 'FREE_CHECKOUT_SETTLED',
          targetEntity: 'Invoice',
          targetId: invoice.id,
          companyId: (invoice as any).companyId,
          afterState: {
            invoiceNumber: invoice.invoiceNumber,
            couponCode,
            amount: Number(invoice.amountDue) || 0,
            settledBy: 'COUPON',
          } as any,
        },
      })
      .catch(() => {});
  }

  /**
   * v3.33.0 — tenant-facing coupon preview: validates the code server-side
   * against the LIVE quote (contract or prorated seats), recomputes GST on
   * the discounted base and returns the payable amount so the UI can show
   * the discount before checkout — and flag a full-discount instant purchase.
   */
  async couponPreview(
    companyId: string,
    code: string,
    mode: 'contract' | 'seats',
    seats?: number,
  ) {
    const clean = (code || '').trim().toUpperCase();
    if (!clean) throw new BadRequestException('Coupon code is required');

    const [config, company] = await Promise.all([
      this.settings.getConfig(),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { state: true },
      }),
    ]);
    const q =
      mode === 'seats'
        ? await this.seatQuote(companyId, Math.max(1, Math.floor(Number(seats) || 1)))
        : await this.quote(companyId);

    const validated = await this.platformBilling.validateCoupon(clean, q.baseAmount);
    const discountedBase = Math.max(0, validated.finalAmount);
    const gst = computeGst(
      discountedBase,
      config.gstPercent,
      company?.state,
      config.sellerState,
      config.gstEnabled,
    );
    const payable = Math.round((discountedBase + gst.taxAmount) * 100) / 100;

    return {
      code: validated.code,
      name: validated.name,
      discountType: validated.discountType,
      discountValue: validated.discountValue,
      originalAmount: q.amount,
      discountAmount: Math.round((q.amount - payable) * 100) / 100,
      payable,
      currency: q.currency,
      freeCheckout: payable <= 0,
    };
  }

  /**
   * Verify a Razorpay checkout result. Signature verification is mandatory;
   * the captured amount is double-checked against Razorpay when reachable.
   */
  async verifyCheckout(
    companyId: string,
    body: {
      invoiceId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
    actor: { id: string; email: string },
  ) {
    const { invoiceId, razorpayOrderId, razorpayPaymentId, razorpaySignature } =
      body;
    if (!invoiceId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      throw new BadRequestException(
        'invoiceId, razorpayOrderId, razorpayPaymentId and razorpaySignature are required',
      );
    }

    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
    });
    if (!invoice) throw new BadRequestException('Invoice not found');

    const payment = await this.prisma.payment.findUnique({
      where: { idempotencyKey: razorpayOrderId },
    });
    if (!payment || payment.invoiceId !== invoiceId) {
      throw new BadRequestException(
        'Unknown order: the checkout order does not match this invoice',
      );
    }

    if (payment.status === 'SUCCEEDED') {
      return { success: true, alreadyProcessed: true, invoiceNumber: invoice.invoiceNumber };
    }

    const sandbox = this.isSandboxPayments() && razorpayOrderId.startsWith('order_sbx_');

    // 1. HMAC verification (mandatory in every mode)
    const signatureValid = this.razorpay.verifyCheckoutSignature(
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    );
    if (!signatureValid) {
      await this.prisma.payment
        .update({
          where: { id: payment.id },
          data: { status: 'FAILED', failureReason: 'Checkout signature verification failed' },
        })
        .catch(() => {});
      throw new BadRequestException('Payment signature verification failed');
    }

    // 2. Gateway-side confirmation (skipped only in explicit sandbox mode)
    if (!sandbox) {
      const remote = await this.razorpay.fetchPayment(razorpayPaymentId);
      if (remote) {
        if (remote.status !== 'captured' && remote.status !== 'authorized') {
          throw new BadRequestException(
            `Payment is not captured yet (status: ${remote.status})`,
          );
        }
        const remoteAmount = Number(remote.amount) / 100;
        if (remoteAmount + 0.01 < Number(invoice.amountDue)) {
          throw new BadRequestException(
            'Captured amount is less than the invoice amount',
          );
        }
      }
    }

    // 3. Idempotent settlement
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'SUCCEEDED',
        gatewayPaymentId: razorpayPaymentId,
        failureReason: null,
      },
    });

    await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        amountPaid: Number(invoice.amountDue),
        status: 'PAID',
        paidAt: new Date(),
      },
    });

    // Restore/activate subscription + extend contract on RENEWAL payments
    // (a renewal invoice's period covers the NEXT contract term).
    // v3.9: SEATS invoices instead grow this org's pre-paid seat pool
    // (seatsPaid += userCount) and never touch the contract dates.
    const sub = await this.prisma.subscription.findUnique({
      where: { companyId },
    });
    if (sub) {
      if ((invoice as any).kind === 'SEATS') {
        await this.prisma.subscription.update({
          where: { id: sub.id },
          data: {
            status: 'ACTIVE',
            seatsPaid: (sub.seatsPaid ?? 0) + (invoice.userCount ?? 0),
          },
        });
        this.logger.log(
          `Seat purchase settled: +${invoice.userCount} seat(s) for company ${companyId} (now ${(sub.seatsPaid ?? 0) + (invoice.userCount ?? 0)})`,
        );
      } else {
        const periodEnd = invoice.periodEnd ? new Date(invoice.periodEnd) : null;
        const isRenewal =
          periodEnd &&
          (!sub.contractEndsAt || periodEnd > new Date(sub.contractEndsAt));
        await this.prisma.subscription.update({
          where: { id: sub.id },
          data: {
            status: 'ACTIVE',
            // v3.9: the invoice defines the pre-paid seat pool for its term.
            // A RENEWAL re-bills current users, so it sets the new pool;
            // a mid-term (re)payment never shrinks seats already bought.
            seatsPaid: isRenewal
              ? invoice.userCount ?? sub.seatsPaid ?? undefined
              : invoice.userCount != null
                ? Math.max(sub.seatsPaid ?? 0, invoice.userCount)
                : undefined,
            ...(isRenewal
              ? {
                  contractStartsAt: invoice.periodStart
                    ? new Date(invoice.periodStart)
                    : new Date(),
                  contractEndsAt: periodEnd,
                  currentPeriodEnd: periodEnd,
                }
              : {}),
          },
        });
      }
    }

    // Consume coupon exactly once
    if (invoice.couponCode) {
      await this.prisma.coupon
        .update({
          where: { code: invoice.couponCode },
          data: { usageCount: { increment: 1 } },
        })
        .catch(() => {});
    }

    await this.prisma.platformAuditLog
      .create({
        data: {
          actorEmail: actor.email,
          actorRole: 'SUPER_ADMIN',
          action: 'PAYMENT_VERIFIED',
          targetEntity: 'Payment',
          targetId: payment.id,
          companyId,
          afterState: {
            invoiceNumber: invoice.invoiceNumber,
            amount: Number(invoice.amountDue),
            gatewayPaymentId: razorpayPaymentId,
            orderId: razorpayOrderId,
          } as any,
        },
      })
      .catch(() => {});

    await this.notifyAdmins(companyId, 'Payment received', `Invoice ${invoice.invoiceNumber} for ₹${Number(invoice.amountDue)} has been paid successfully. Thank you!`).catch(() => {});

    // Lift any payment-hold lock immediately
    this.subGuard.invalidate(companyId);

    this.logger.log(
      `Checkout verified for company ${companyId}: invoice ${invoice.invoiceNumber} settled via ${razorpayOrderId}`,
    );

    return { success: true, invoiceNumber: invoice.invoiceNumber };
  }

  /**
   * SANDBOX-ONLY: complete a pending sandbox order through the real
   * verification path (HMAC signature is computed with the configured
   * RAZORPAY_KEY_SECRET and validated by verifyCheckout). Non-production only.
   */
  async simulateSandboxPayment(
    companyId: string,
    invoiceId: string,
    actor: { id: string; email: string },
  ) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
    });
    if (!invoice) throw new BadRequestException('Invoice not found');

    const order = await this.prisma.payment.findFirst({
      where: { invoiceId, status: 'PENDING', idempotencyKey: { startsWith: 'order_sbx_' } },
    });
    if (!order) {
      throw new BadRequestException(
        'No pending sandbox order found for this invoice. Run checkout first.',
      );
    }

    const paymentId = `pay_sbx_${crypto.randomBytes(8).toString('hex')}`;
    const secret = process.env.RAZORPAY_KEY_SECRET || 'sandbox-dev-secret';
    const signature = crypto
      .createHmac('sha256', secret)
      .update(`${order.idempotencyKey}|${paymentId}`)
      .digest('hex');

    return this.verifyCheckout(
      companyId,
      {
        invoiceId,
        razorpayOrderId: order.idempotencyKey,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
      },
      actor,
    );
  }

  private async notifyAdmins(companyId: string, title: string, message: string) {
    const admins = await this.prisma.employee.findMany({
      where: {
        companyId,
        exitRecord: null,
        role: { in: ['OWNER', 'SUPER_ADMIN', 'HR_HEAD'] },
        inviteToken: null,
      },
      select: { id: true },
    });
    if (admins.length === 0) return;
    await this.prisma.notification.createMany({
      data: admins.map((a) => ({
        companyId,
        userId: a.id,
        title,
        message,
        type: 'BILLING',
      })),
    });
  }
}
