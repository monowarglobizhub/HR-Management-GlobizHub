import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformSettingsService } from '../settings/platform-settings.service';
import { addMonths, remainingFraction } from '../../common/time';
import { computeGst } from '../../common/gst';

export interface SubscriptionUsageInfo {
  status: string;
  planCode: string | null;
  planName: string | null;
  maxUsers: number;
  activeUsers: number;
  /** v3.9: seats pre-paid by this org (null = legacy orgs, cap from plan). */
  seatsPaid: number | null;
  isFreemium: boolean;
  freemiumEndsAt: Date | null;
  contractEndsAt: Date | null;
}

/**
 * Central enforcement of user-count limits. Every user-creating flow
 * (invite, bulk import, registration wizard invites, candidate conversion)
 * MUST call assertCanAddUsers(). Limits live in SystemConfig + Plan rows —
 * nothing is hardcoded.
 */
@Injectable()
export class SubscriptionLimitsService {
  private readonly logger = new Logger(SubscriptionLimitsService.name);
  private readonly usageCache = new Map<
    string,
    { info: SubscriptionUsageInfo; at: number }
  >();
  private readonly CACHE_TTL_MS = 20_000;

  constructor(
    private prisma: PrismaService,
    private settings: PlatformSettingsService,
  ) {}

  invalidate(companyId?: string) {
    if (companyId) this.usageCache.delete(companyId);
    else this.usageCache.clear();
  }

  /**
   * Fresh read bypassing the cache — ALWAYS used by enforcement paths so a
   * plan change takes effect immediately.
   */
  async getUsageInfoFresh(companyId: string): Promise<SubscriptionUsageInfo> {
    this.usageCache.delete(companyId);
    return this.getUsageInfo(companyId);
  }

  /**
   * Resolve current subscription state + limits for a company.
   */
  async getUsageInfo(companyId: string): Promise<SubscriptionUsageInfo> {
    const cached = this.usageCache.get(companyId);
    if (cached && Date.now() - cached.at < this.CACHE_TTL_MS) return cached.info;

    const [subscription, activeUsers] = await Promise.all([
      this.prisma.subscription.findUnique({
        where: { companyId },
        include: {
          plan: { select: { code: true, name: true, maxEmployees: true } },
        },
      }),
      this.prisma.employee.count({
        where: { companyId, exitRecord: null },
      }),
    ]);

    const config = await this.settings.getConfig();
    const now = new Date();

    const status = subscription?.status || 'ACTIVE';
    const planCode = subscription?.plan?.code || null;
    const planName = subscription?.plan?.name || null;
    const seatsPaid = (subscription as any)?.seatsPaid ?? null;
    // v3.9: seats PRE-PAID by the org win over the plan-wide default cap.
    // Legacy orgs (seatsPaid never set) keep the plan.maxEmployees cap.
    let maxUsers =
      seatsPaid ?? subscription?.plan?.maxEmployees ?? config.maxUsersHardCap;

    const isFreemium =
      planCode === 'PLAN_FREE' ||
      status === 'EXPIRED' ||
      status === 'CANCELLED';
    if (isFreemium) maxUsers = config.freemiumMaxUsers;

    const info: SubscriptionUsageInfo = {
      status,
      planCode,
      planName,
      maxUsers,
      activeUsers,
      seatsPaid,
      isFreemium,
      freemiumEndsAt: (subscription as any)?.freemiumEndsAt || null,
      contractEndsAt: subscription?.contractEndsAt || null,
    };
    this.usageCache.set(companyId, { info, at: Date.now() });
    return info;
  }

  /**
   * Throw a descriptive 402/403 when adding `count` users would breach a limit.
   */
  async assertCanAddUsers(companyId: string, count = 1) {
    // Fresh read (cache-bypassed) so plan changes apply immediately
    const info = await this.getUsageInfoFresh(companyId);
    const config = await this.settings.getConfig();

    // Hard platform-wide cap (super-admin controlled)
    if (info.activeUsers + count > config.maxUsersHardCap) {
      throw new HttpException(
        `Platform-wide seat limit (${config.maxUsersHardCap} users) reached. Contact support to raise your capacity.`,
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    if (info.isFreemium) {
      const cap = config.freemiumMaxUsers;
      if (info.activeUsers + count > cap) {
        throw new HttpException(
          `The free plan is limited to ${cap} users for ${config.freemiumMonths} month(s) with verified business emails. You currently have ${info.activeUsers} active users. Upgrade to a paid annual subscription for unlimited team growth, or remove exited members first.`,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      return info;
    }

    // Paid plan: pre-paid seats (v3.9) or plan.maxEmployees (legacy).
    if (info.activeUsers + count > info.maxUsers) {
      const needed = info.activeUsers + count - info.maxUsers;
      throw new HttpException(
        `Your "${info.planName}" plan covers ${info.maxUsers} seat(s) and you currently use ${info.activeUsers}. Buy ${needed} more seat(s) from Settings → Subscription & Billing → “Buy seats”, then add your team members.`,
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return info;
  }

  /**
   * Legacy seat billing: charges employees added while the org still runs on
   * the plan-wide cap (subscription.seatsPaid == null). v3.9 orgs that bought
   * their seats up-front (seatsPaid set) are pre-paid — adding employees
   * within their seats must NOT raise another invoice, so this returns early.
   *
   * Fire-and-forget safe: callers invoke after the user row is created and
   * MUST NOT block or fail the user flow if billing fails (logged, notified).
   */
  async chargeNewSeats(companyId: string, count: number): Promise<void> {
    try {
      if (!count || count <= 0) return;
      const info = await this.getUsageInfoFresh(companyId);
      const config = await this.settings.getConfig();
      const now = new Date();

      // v3.9: orgs on the buy-seats model pre-paid their seats — adding an
      // employee within seatsPaid is already covered by their invoices.
      if (info.seatsPaid != null) return;

      // Only paid, active annual contracts get seat charges
      const isPaidContract =
        !info.isFreemium &&
        info.planCode !== 'PLAN_FREE' &&
        info.status === 'ACTIVE' &&
        info.contractEndsAt &&
        info.contractEndsAt > now;
      if (!isPaidContract) return;

      const [sub, company] = await Promise.all([
        this.prisma.subscription.findUnique({
          where: { companyId },
          select: { id: true, contractStartsAt: true, contractEndsAt: true },
        }),
        this.prisma.company.findUnique({
          where: { id: companyId },
          select: { state: true, gstin: true },
        }),
      ]);
      if (!sub?.contractEndsAt || !sub.contractStartsAt) return;

      const termDays = Math.max(
        1,
        Math.round(
          (sub.contractEndsAt.getTime() - sub.contractStartsAt.getTime()) /
            86400000,
        ),
      );
      const frac = remainingFraction(now, sub.contractEndsAt, termDays);
      const annualPerSeat = config.pricePerUserPerMonth * config.contractMonths;
      const perSeat = Math.round(annualPerSeat * frac * 100) / 100;
      const taxable = Math.round(perSeat * count * 100) / 100;
      if (taxable <= 0) return;

      // v3.9: seat invoices now carry the full GST + seller snapshot so the
      // customer tax invoice renders exactly like a contract invoice.
      const gst = computeGst(
        taxable,
        config.gstPercent,
        company?.state,
        config.sellerState,
        config.gstEnabled,
      );
      const amount = Math.round((taxable + gst.taxAmount) * 100) / 100;

      // Collision-safe numbering (MAX existing sequence + 1) — the old
      // count()-based scheme produced duplicate invoice numbers once any
      // invoice was voided/deleted, silently killing the seat charge.
      const padded = (n: number) => String(n).padStart(5, '0');
      const year = now.getFullYear();
      const last = await this.prisma.invoice.findFirst({
        where: { invoiceNumber: { startsWith: `${config.invoicePrefix}-${year}-` } },
        orderBy: { invoiceNumber: 'desc' },
        select: { invoiceNumber: true },
      });
      const lastSeq = last
        ? parseInt(last.invoiceNumber.split('-').pop() ?? '0', 10)
        : 0;
      const invoice = await this.prisma.invoice.create({
        data: {
          invoiceNumber: `${config.invoicePrefix}-${year}-${padded(lastSeq + 1)}`,
          companyId,
          subscriptionId: sub.id,
          amountDue: amount,
          currency: config.currency,
          status: 'ISSUED',
          dueDate: new Date(now.getTime() + config.invoiceDueDays * 86400000),
          periodStart: now,
          periodEnd: sub.contractEndsAt,
          perUserPrice: config.pricePerUserPerMonth,
          userCount: count,
          kind: 'SEATS',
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
          buyerGstin: company?.gstin ?? null,
          sacCode: config.invoiceSacCode,
          notes: config.invoiceNotes ?? null,
        },
      });

      await this.prisma.platformAuditLog
        .create({
          data: {
            actorEmail: 'billing@globizhr.system',
            actorRole: 'SYSTEM',
            action: 'SEAT_INVOICE_ISSUED',
            targetEntity: 'Invoice',
            targetId: invoice.id,
            companyId,
            reason: `${count} new seat(s) added on annual contract`,
            afterState: {
              invoiceNumber: invoice.invoiceNumber,
              amount,
              seats: count,
              prorationDays: Math.round(frac * termDays),
            } as any,
          },
        })
        .catch(() => {});

      await this.notifyAdmins(
        companyId,
        `New seat${count > 1 ? 's' : ''} added — invoice issued`,
        `${count} new seat${count > 1 ? 's were' : ' was'} added to your annual contract. A prorated invoice ${invoice.invoiceNumber} for ${config.currency} ${amount} (covering ${Math.round(frac * termDays)} day(s) until ${sub.contractEndsAt.toDateString()}) is now due. Pay from Settings > Billing.`,
      ).catch(() => {});

      this.logger.log(
        `Seat invoice ${invoice.invoiceNumber} issued for company ${companyId}: ${count} seat(s), ${config.currency} ${amount}`,
      );
    } catch (err: any) {
      // Billing must never block the user-management flow
      this.logger.error(
        `Seat charge failed for company ${companyId}: ${err?.message}`,
      );
    }
  }

  private async notifyAdmins(
    companyId: string,
    title: string,
    message: string,
  ) {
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

  /**
   * Enforce business-email domain policy (freemium module requirement):
   * freemium organizations may only add users on verified business domains.
   */
  async assertEmailAllowedForOrg(companyId: string, email: string) {
    const info = await this.getUsageInfoFresh(companyId);
    const config = await this.settings.getConfig();
    if (!config.requireBusinessEmail) return;
    if (!info.isFreemium) return;

    if (await this.settings.isFreeEmailDomain(email)) {
      throw new ForbiddenException(
        'The free plan requires a verified business email (for example name@yourcompany.com). Personal email providers like Gmail, Yahoo or Outlook cannot be used here. Upgrade to a paid plan to allow any email domain.',
      );
    }
  }

  /**
   * Sanitize tenant-assigned roles — prevent privilege escalation through
   * invite/import payloads. SUPER_ADMIN/OWNER can never be assigned here.
   */
  sanitizeAssignableRole(role?: string | null): string {
    if (!role) return 'EMPLOYEE';
    const upper = String(role).toUpperCase().replace(/\s+/g, '_');
    // v3.35.0 — ACCOUNTANT added as an assignable workspace system role
    if (['HR_HEAD', 'MANAGER', 'EMPLOYEE', 'ACCOUNTANT'].includes(upper))
      return upper;
    return 'EMPLOYEE';
  }
}
