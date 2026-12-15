import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
import { SmtpService } from '../../email/smtp.service';

/**
 * Public-safe shape of the system configuration (no secrets, no internal flags).
 */
export interface PublicSystemConfig {
  currency: string;
  pricePerUserPerMonth: number;
  freemiumMaxUsers: number;
  /** Free-account duration in months (super-admin controlled) */
  freemiumMonths: number;
  /** Paid contract term in months (annual billing = 12) */
  contractMonths: number;
  gstPercent: number;
  /** Is GST tax computed on invoices? */
  gstEnabled: boolean;
  /** Invoice seller legal name (shown on tax invoices) */
  sellerLegalName: string;
  requireBusinessEmail: boolean;
  paymentGateway: string;
  selfSignupEnabled: boolean;
  publicCareersPage: boolean;
}

export interface FullSystemConfig extends PublicSystemConfig {
  id: string;
  invoiceDueDays: number;
  gracePeriodDays: number;
  minUsersPerInvoice: number;
  invoicePrefix: string;
  freeEmailDomains: string;
  maxUsersHardCap: number;
  /** Days before contract end when the renewal invoice is generated */
  renewalLeadDays: number;
  // Tax invoice identity
  sellerAddress: string;
  sellerGstin: string | null;
  sellerState: string;
  invoiceSacCode: string;
  invoiceNotes: string | null;
  updatedAt: Date;
  updatedBy: string | null;
}

@Injectable()
export class PlatformSettingsService implements OnModuleInit {
  private readonly logger = new Logger(PlatformSettingsService.name);
  private cache: FullSystemConfig | null = null;
  private cacheAt = 0;
  private readonly CACHE_TTL_MS = 30_000;

  constructor(
    private prisma: PrismaService,
    private smtp: SmtpService,
    private s3: S3Service,
  ) {}

  async onModuleInit() {
    await this.ensureConfig();
  }

  /**
   * Guarantee the singleton row exists (seeded with DB-level defaults).
   */
  async ensureConfig(): Promise<FullSystemConfig> {
    const existing = await this.prisma.systemConfig.findUnique({
      where: { singletonKey: 'GLOBAL' },
    });
    if (existing) return this.mapConfig(existing);
    const created = await this.prisma.systemConfig.create({ data: {} });
    this.logger.log('Seeded global SystemConfig singleton.');
    return this.mapConfig(created);
  }

  private mapConfig(row: any): FullSystemConfig {
    return {
      id: row.id,
      currency: row.currency,
      pricePerUserPerMonth: Number(row.pricePerUserPerMonth),
      invoiceDueDays: row.invoiceDueDays,
      gracePeriodDays: row.gracePeriodDays,
      minUsersPerInvoice: row.minUsersPerInvoice,
      gstPercent: Number(row.gstPercent),
      invoicePrefix: row.invoicePrefix,
      paymentGateway: row.paymentGateway,
      freemiumMaxUsers: row.freemiumMaxUsers,
      freemiumMonths: row.freemiumMonths,
      contractMonths: row.contractMonths,
      renewalLeadDays: row.renewalLeadDays,
      requireBusinessEmail: row.requireBusinessEmail,
      freeEmailDomains: row.freeEmailDomains,
      maxUsersHardCap: row.maxUsersHardCap,
      selfSignupEnabled: row.selfSignupEnabled,
      publicCareersPage: row.publicCareersPage,
      gstEnabled: row.gstEnabled,
      sellerLegalName: row.sellerLegalName,
      sellerAddress: row.sellerAddress,
      sellerGstin: row.sellerGstin ?? null,
      sellerState: row.sellerState,
      invoiceSacCode: row.invoiceSacCode,
      invoiceNotes: row.invoiceNotes ?? null,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
    };
  }

  /**
   * Get full config (cached 30s to keep hot paths cheap).
   */
  async getConfig(): Promise<FullSystemConfig> {
    if (this.cache && Date.now() - this.cacheAt < this.CACHE_TTL_MS) {
      return this.cache;
    }
    const row = await this.prisma.systemConfig.findUnique({
      where: { singletonKey: 'GLOBAL' },
    });
    if (!row) {
      // Race-safe: ensure then read
      const ensured = await this.ensureConfig();
      this.cache = ensured;
      this.cacheAt = Date.now();
      return ensured;
    }
    this.cache = this.mapConfig(row);
    this.cacheAt = Date.now();
    return this.cache;
  }

  /**
   * Force-fresh read (bypass cache) — used right after updates.
   */
  async getConfigFresh(): Promise<FullSystemConfig> {
    this.cache = null;
    return this.getConfig();
  }

  /**
   * Public-safe subset exposed to tenant frontend.
   */
  async getPublicConfig(): Promise<PublicSystemConfig> {
    const c = await this.getConfig();
    return {
      currency: c.currency,
      pricePerUserPerMonth: c.pricePerUserPerMonth,
      freemiumMaxUsers: c.freemiumMaxUsers,
      freemiumMonths: c.freemiumMonths,
      contractMonths: c.contractMonths,
      gstPercent: c.gstPercent,
      gstEnabled: c.gstEnabled,
      sellerLegalName: c.sellerLegalName,
      requireBusinessEmail: c.requireBusinessEmail,
      paymentGateway: c.paymentGateway,
      selfSignupEnabled: c.selfSignupEnabled,
      publicCareersPage: c.publicCareersPage,
    };
  }

  /**
   * Update configuration (Super Admin only — enforced at controller level).
   */
  async updateConfig(
    dto: Partial<{
      currency: string;
      pricePerUserPerMonth: number;
      invoiceDueDays: number;
      gracePeriodDays: number;
      minUsersPerInvoice: number;
      gstPercent: number;
      invoicePrefix: string;
      paymentGateway: string;
      freemiumMaxUsers: number;
      freemiumMonths: number;
      contractMonths: number;
      renewalLeadDays: number;
      requireBusinessEmail: boolean;
      freeEmailDomains: string;
      maxUsersHardCap: number;
      selfSignupEnabled: boolean;
      publicCareersPage: boolean;
      gstEnabled: boolean;
      sellerLegalName: string;
      sellerAddress: string;
      sellerGstin: string | null;
      sellerState: string;
      invoiceSacCode: string;
      invoiceNotes: string | null;
    }>,
    actorEmail?: string,
  ): Promise<FullSystemConfig> {
    await this.ensureConfig();
    const updated = await this.prisma.systemConfig.update({
      where: { singletonKey: 'GLOBAL' },
      data: {
        currency: dto.currency?.trim().toUpperCase(),
        pricePerUserPerMonth: dto.pricePerUserPerMonth,
        invoiceDueDays: dto.invoiceDueDays,
        gracePeriodDays: dto.gracePeriodDays,
        minUsersPerInvoice: dto.minUsersPerInvoice,
        gstPercent: dto.gstPercent,
        invoicePrefix: dto.invoicePrefix?.trim().toUpperCase(),
        paymentGateway: dto.paymentGateway?.trim().toUpperCase(),
        freemiumMaxUsers: dto.freemiumMaxUsers,
        freemiumMonths: dto.freemiumMonths,
        contractMonths: dto.contractMonths,
        renewalLeadDays: dto.renewalLeadDays,
        requireBusinessEmail: dto.requireBusinessEmail,
        freeEmailDomains: dto.freeEmailDomains,
        maxUsersHardCap: dto.maxUsersHardCap,
        selfSignupEnabled: dto.selfSignupEnabled,
        publicCareersPage: dto.publicCareersPage,
        gstEnabled: dto.gstEnabled,
        sellerLegalName: dto.sellerLegalName?.trim() || undefined,
        sellerAddress: dto.sellerAddress?.trim() || undefined,
        sellerGstin: dto.sellerGstin?.trim().toUpperCase() ?? null,
        sellerState: dto.sellerState?.trim() || undefined,
        invoiceSacCode: dto.invoiceSacCode?.trim() || undefined,
        invoiceNotes: dto.invoiceNotes ?? null,
        updatedBy: actorEmail || null,
      },
    });

    await this.prisma.platformAuditLog
      .create({
        data: {
          actorEmail: actorEmail || 'system',
          actorRole: 'SUPER_ADMIN',
          action: 'SYSTEM_CONFIG_UPDATE',
          targetEntity: 'SystemConfig',
          targetId: updated.id,
          afterState: updated as any,
        },
      })
      .catch(() => {});

    this.cache = null;
    return this.getConfigFresh();
  }

  /**
   * Check whether an email domain is a free/personal provider (blocked for
   * business-email requirements).
   */
  async isFreeEmailDomain(email: string): Promise<boolean> {
    const domain = email.split('@')[1]?.toLowerCase().trim();
    if (!domain) return false;
    const c = await this.getConfig();
    const blocked = c.freeEmailDomains
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    return blocked.includes(domain);
  }

  /**
   * Invalidate cache (e.g. after external config changes).
   */
  invalidate() {
    this.cache = null;
  }

  // ========================================================
  // PLATFORM SMTP — GlobizHR's own outgoing email server
  // Used for platform-level work: registration OTP, password
  // reset, employee invites, billing notices, verification.
  // Stored in SystemConfig.platformSmtp (encrypted password);
  // falls back to SMTP_* environment variables when unset.
  // ========================================================

  async getPlatformSmtp() {
    await this.ensureConfig();
    const settings = await this.smtp.getPlatformSettings();
    const stored: any = (await this.prisma.systemConfig.findUnique({
      where: { singletonKey: 'GLOBAL' },
    }))?.platformSmtp as any;
    return {
      source: stored?.enabled ? 'DATABASE' : process.env.SMTP_HOST ? 'ENV' : 'NONE',
      configured: !!settings,
      enabled: !!settings,
      host: settings?.host || '',
      port: settings?.port || 587,
      secure: !!settings?.secure,
      username: settings?.username || '',
      fromName: settings?.fromName || '',
      fromEmail: settings?.fromEmail || '',
      hasPassword: !!(stored?.passwordEnc || process.env.SMTP_PASS),
      isDbConfigured: !!stored?.enabled,
    };
  }

  async savePlatformSmtp(data: any) {
    await this.ensureConfig();
    const required = ['host', 'port', 'username', 'fromEmail'];
    for (const f of required) {
      if (data[f] === undefined || data[f] === null || data[f] === '') {
        throw new Error(`${f} is required`);
      }
    }
    const payload: any = {
      host: String(data.host).trim(),
      port: Number(data.port) || 587,
      secure: !!data.secure,
      username: String(data.username).trim(),
      fromName: String(data.fromName || 'GlobizHR').trim(),
      fromEmail: String(data.fromEmail).trim(),
      enabled: data.enabled !== false,
    };
    const current = await this.prisma.systemConfig.findUnique({ where: { singletonKey: 'GLOBAL' } });
    const stored: any = (current?.platformSmtp as any) || {};
    if (data.password) {
      payload.passwordEnc = this.smtp.encryptSecret(String(data.password));
    } else {
      payload.passwordEnc = stored.passwordEnc || '';
    }
    await this.prisma.systemConfig.update({
      where: { singletonKey: 'GLOBAL' },
      data: { platformSmtp: payload },
    });
    return this.getPlatformSmtp();
  }

  async clearPlatformSmtp() {
    await this.ensureConfig();
    await this.prisma.systemConfig.update({
      where: { singletonKey: 'GLOBAL' },
      data: { platformSmtp: { enabled: false } },
    });
    return { ok: true };
  }

  async testPlatformSmtp(to: string) {
    const settings = await this.smtp.getPlatformSettings();
    if (!settings) return { ok: false, error: 'Platform SMTP is not configured' };
    const r = await this.smtp.trySend(settings, {
      to,
      subject: 'GlobizHR platform email — SMTP test successful',
      html: '<p>Your GlobizHR platform SMTP configuration works. Platform-level emails (registration OTP, password resets, employee invites, billing notices) will be delivered from this server.</p>',
    });
    return r;
  }


  // ── v3.27.0: File storage (on-server vs external S3-compatible) ─────────
  /** Current storage configuration (secrets masked for the console). */
  async getStorageSettings() {
    const row = await this.prisma.storageSettings.findFirst();
    if (!row) {
      return {
        mode: 'LOCAL',
        endpoint: '',
        region: 'ap-south-1',
        bucket: '',
        accessKeyId: '',
        hasSecret: false,
        publicBaseUrl: '',
        forcePathStyle: true,
        updatedAt: null,
      };
    }
    return {
      mode: row.mode,
      endpoint: row.endpoint || '',
      region: row.region || 'ap-south-1',
      bucket: row.bucket || '',
      accessKeyId: row.accessKeyId || '',
      hasSecret: !!row.secretAccessKey,
      publicBaseUrl: row.publicBaseUrl || '',
      forcePathStyle: row.forcePathStyle,
      updatedAt: row.updatedAt,
    };
  }

  async updateStorageSettings(
    body: any,
    updatedBy: string,
  ) {
    const mode = body.mode === 'EXTERNAL' ? 'EXTERNAL' : 'LOCAL';
    const data: any = {
      mode,
      endpoint: body.endpoint || null,
      region: body.region || 'ap-south-1',
      bucket: body.bucket || null,
      accessKeyId: body.accessKeyId || null,
      // Empty secret = keep the stored one (console never echoes secrets)
      secretAccessKey: body.secretAccessKey || undefined,
      publicBaseUrl: body.publicBaseUrl || null,
      forcePathStyle: body.forcePathStyle !== false,
      updatedBy,
    };
    if (mode === 'EXTERNAL' && (!data.bucket || !data.accessKeyId || !data.secretAccessKey)) {
      throw new BadRequestException(
        'External storage needs at least a bucket, an access key and a secret key.',
      );
    }
    const existing = await this.prisma.storageSettings.findFirst();
    const row = existing
      ? await this.prisma.storageSettings.update({
          where: { id: existing.id },
          data: { ...data, secretAccessKey: data.secretAccessKey ?? existing.secretAccessKey },
        })
      : await this.prisma.storageSettings.create({
          data: { ...data, secretAccessKey: data.secretAccessKey ?? null },
        });
    return this.getStorageSettings().then((r) => ({
      ...r,
      savedAt: row.updatedAt,
      message: `Storage mode set to ${mode === 'EXTERNAL' ? 'external S3-compatible storage' : 'on-server storage'}. New uploads use it immediately.`,
    }));
  }

  /** Probe the external store with a tiny round-trip object. */
  async testStorageSettings(body: any) {
    const mode = body?.mode === 'EXTERNAL' ? 'EXTERNAL' : 'LOCAL';
    if (mode === 'LOCAL') {
      return { ok: true, message: 'On-server storage is always available (files served from /uploads).' };
    }
    if (!body?.bucket || !body?.accessKeyId || (!body?.secretAccessKey && !body?.hasSecret)) {
      return { ok: false, message: 'Bucket, access key and secret key are required.' };
    }
    try {
      const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
      const secret = body.secretAccessKey || body.storedSecret;
      const client = new S3Client({
        region: body.region || 'ap-south-1',
        credentials: { accessKeyId: body.accessKeyId, secretAccessKey: secret },
        endpoint: body.endpoint || undefined,
        forcePathStyle: body.forcePathStyle !== false,
      });
      const key = `__globizhr_connection_test_${Date.now()}.txt`;
      await client.send(new PutObjectCommand({
        Bucket: body.bucket,
        Key: key,
        Body: Buffer.from('GlobizHR storage connection test'),
        ContentType: 'text/plain',
      }));
      await client.send(new DeleteObjectCommand({ Bucket: body.bucket, Key: key }));
      return { ok: true, message: `Connected to "${body.bucket}" — read/write verified.` };
    } catch (error: any) {
      return { ok: false, message: error?.message || 'Connection failed' };
    }
  }


  // ── v3.29.0 — platform-wide sidebar branding defaults ───────────────────
  // Stored on the GLOBAL SystemConfig row next to platformSmtp. Values are
  // DEFAULTS: each organization can still tighten them in its own settings
  // (effective = platform AND org, resolved by SettingsService.getSidebarBranding).
  async getSidebarBranding(): Promise<{ showPoweredBy: boolean; showVersionNo: boolean }> {
    const sys = await this.prisma.systemConfig.findUnique({ where: { singletonKey: 'GLOBAL' } });
    const branding = (sys?.platformBranding as any) || {};
    return {
      showPoweredBy: branding.showPoweredBy !== false,
      showVersionNo: branding.showVersionNo !== false,
    };
  }

  async putSidebarBranding(body: { showPoweredBy?: boolean; showVersionNo?: boolean }) {
    const current = await this.getSidebarBranding();
    const next = {
      showPoweredBy: body.showPoweredBy === undefined ? current.showPoweredBy : !!body.showPoweredBy,
      showVersionNo: body.showVersionNo === undefined ? current.showVersionNo : !!body.showVersionNo,
    };
    await this.prisma.systemConfig.upsert({
      where: { singletonKey: 'GLOBAL' },
      update: { platformBranding: next },
      create: { singletonKey: 'GLOBAL', platformBranding: next } as any,
    });
    return next;
  }
}