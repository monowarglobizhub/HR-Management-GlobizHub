import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

/**
 * SMTP delivery layer.
 *
 * Two levels of SMTP configuration:
 *  1. TENANT SMTP  — each business configures its own SMTP in Settings ->
 *     Email & Templates. Every company-scoped email (leave approvals, task
 *     assignments, payslips...) is delivered through the tenant's own SMTP
 *     so the email comes from the business itself.
 *  2. PLATFORM SMTP — GlobizHR's own SMTP for platform-level work
 *     (registration OTP, password reset, employee invites, billing notices).
 *     Read from SystemConfig.platformSmtp (editable by the super admin) and
 *     falls back to the SMTP_* environment variables.
 *
 * Passwords are stored AES-256-GCM encrypted with APP_SECRET.
 */

export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
  enabled: boolean;
}

@Injectable()
export class SmtpService {
  private readonly logger = new Logger(SmtpService.name);

  constructor(private prisma: PrismaService) {}

  // ---------- encryption helpers ----------

  private key(): Buffer {
    const secret = process.env.APP_SECRET || process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('APP_SECRET or JWT_SECRET must be set to encrypt/decrypt SMTP credentials.');
    }
    return crypto.createHash('sha256').update(secret).digest();
  }

  encryptSecret(plain: string): string {
    if (!plain) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key(), iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  decryptSecret(enc: string): string {
    if (!enc) return '';
    try {
      const [ivHex, tagHex, dataHex] = enc.split(':');
      if (!ivHex || !tagHex || !dataHex) return enc; // legacy plaintext
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.key(),
        Buffer.from(ivHex, 'hex'),
      );
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      return Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      return '';
    }
  }

  // ---------- transport resolution ----------

  async getTenantSettings(companyId: string): Promise<SmtpSettings | null> {
    const cfg = await this.prisma.smtpConfig.findUnique({ where: { companyId } });
    if (!cfg || !cfg.enabled) return null;
    return {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      username: cfg.username,
      password: this.decryptSecret(cfg.passwordEnc),
      fromName: cfg.fromName,
      fromEmail: cfg.fromEmail,
      enabled: cfg.enabled,
    };
  }

  async getPlatformSettings(): Promise<SmtpSettings | null> {
    // 1. SystemConfig.platformSmtp (super-admin editable)
    const sys = await this.prisma.systemConfig.findUnique({ where: { singletonKey: 'GLOBAL' } });
    const stored: any = (sys?.platformSmtp as any) || null;
    if (stored?.enabled && stored?.host) {
      return {
        host: stored.host,
        port: Number(stored.port) || 587,
        secure: !!stored.secure,
        username: stored.username || '',
        password: this.decryptSecret(stored.passwordEnc || ''),
        fromName: stored.fromName || 'GlobizHR',
        fromEmail: stored.fromEmail || '',
        enabled: true,
      };
    }
    // 2. Environment variables
    const host = process.env.SMTP_HOST;
    if (host) {
      return {
        host,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === 'true',
        username: process.env.SMTP_USER || '',
        password: process.env.SMTP_PASS || '',
        fromName: process.env.SMTP_FROM_NAME || 'GlobizHR',
        fromEmail: process.env.SMTP_FROM_EMAIL || process.env.SENDER_EMAIL || '',
        enabled: true,
      };
    }
    return null;
  }

  private transporter(settings: SmtpSettings) {
    return nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      auth: settings.username
        ? { user: settings.username, pass: settings.password }
        : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 12000,
      socketTimeout: 20000,
    });
  }

  private fromHeader(settings: SmtpSettings): string {
    const email = settings.fromEmail || settings.username;
    return settings.fromName ? `${settings.fromName} <${email}>` : email;
  }

  /** Try to send through a concrete SMTP settings object. */
  async trySend(
    settings: SmtpSettings,
    mail: { to: string; subject: string; html: string; attachments?: Array<{ filename: string; content: Buffer }> },
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const transport = this.transporter(settings);
      await transport.sendMail({
        from: this.fromHeader(settings),
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
      });
      transport.close();
      return { ok: true };
    } catch (e: any) {
      this.logger.warn(`SMTP send failed (${settings.host}): ${e?.message}`);
      return { ok: false, error: String(e?.message || e) };
    }
  }

  /** Verify credentials without sending an email. */
  async verify(settings: SmtpSettings): Promise<{ ok: boolean; error?: string }> {
    try {
      const transport = this.transporter(settings);
      await transport.verify();
      transport.close();
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e) };
    }
  }
}
