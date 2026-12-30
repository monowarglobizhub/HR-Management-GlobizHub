import { Injectable, InternalServerErrorException, Logger, OnModuleInit } from '@nestjs/common';
import { Resend } from 'resend';
import { PrismaService } from '../prisma/prisma.service';
import { SmtpService, SmtpSettings } from './smtp.service';
import { DEFAULT_EMAIL_TEMPLATES } from './email-templates';

/**
 * Central email delivery with full delivery logging.
 *
 * Delivery chain for company-scoped emails:
 *   1. Tenant SMTP (business configured their own SMTP)
 *   2. Platform SMTP (GlobizHR's own SMTP — SystemConfig.platformSmtp or env)
 *   3. Resend API (if RESEND_API_KEY configured)
 *   4. SIMULATED (development: logged only)
 *
 * Platform emails (registration OTP, password reset, invites) skip the
 * tenant step and use platform SMTP -> Resend -> SIMULATED.
 *
 * Templates: seeded defaults live in email-templates.ts; companies can
 * override subject/body per template key from Settings -> Email & Templates.
 */
@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);
  private resend: Resend;
  private readonly isPlaceholderKey: boolean;

  constructor(
    private prisma: PrismaService,
    private smtp: SmtpService,
  ) {
    const apiKey = process.env.RESEND_API_KEY || '';
    this.isPlaceholderKey =
      !apiKey || apiKey.startsWith('re_placeholder') || apiKey === 're_your-resend-api-key-here';
    this.resend = new Resend(this.isPlaceholderKey ? 're_placeholder_key' : apiKey);
  }

  /** Seed the platform-level default templates on boot (idempotent). */
  async onModuleInit() {
    try {
      for (const t of DEFAULT_EMAIL_TEMPLATES) {
        const existing = await this.prisma.emailTemplate.findFirst({
          where: { companyId: null, key: t.key },
        });
        if (!existing) {
          await this.prisma.emailTemplate.create({
            data: {
              companyId: null,
              key: t.key,
              name: t.name,
              description: t.description,
              subject: t.subject,
              bodyHtml: t.bodyHtml,
              variables: t.variables,
              isSystem: true,
            },
          });
        }
      }
      this.logger.log('Email templates seeded');
    } catch (e: any) {
      this.logger.warn(`Email template seeding skipped: ${e?.message}`);
    }
  }

  private async logEmail(
    to: string,
    subject: string,
    type: string,
    status: 'SENT' | 'FAILED' | 'SIMULATED',
    error?: string,
    companyId?: string,
  ) {
    try {
      await this.prisma.emailLog.create({
        data: { to, subject, type, status, error: error || null, companyId: companyId || null },
      });
    } catch (e: any) {
      this.logger.warn(`Failed to write email log: ${e?.message}`);
    }
  }

  private async deliver(params: {
    from: string;
    to: string;
    subject: string;
    html: string;
    type: string;
    companyId?: string;
    throwOnError?: boolean;
    /** company-scoped emails try the tenant's own SMTP first */
    preferTenantSmtp?: boolean;
    attachments?: Array<{ filename: string; content: Buffer }>;
  }): Promise<boolean> {
    const { from, to, subject, html, type, companyId, throwOnError, preferTenantSmtp, attachments } = params;

    // ---- 1. Tenant SMTP (business's own sender identity) ----
    if (preferTenantSmtp && companyId) {
      const tenant = await this.smtp.getTenantSettings(companyId);
      if (tenant) {
        const r = await this.smtp.trySend(tenant, { to, subject, html, attachments });
        if (r.ok) {
          await this.logEmail(to, subject, type, 'SENT', undefined, companyId);
          return true;
        }
        await this.logEmail(
          to,
          subject,
          type,
          'FAILED',
          `tenant SMTP: ${r.error}`,
          companyId,
        );
        // fall through to platform channels
      }
    }

    // ---- 2. Platform SMTP (GlobizHR's own) ----
    const platform = await this.smtp.getPlatformSettings();
    if (platform) {
      const r = await this.smtp.trySend(platform, { to, subject, html });
      if (r.ok) {
        await this.logEmail(to, subject, type, 'SENT', undefined, companyId);
        return true;
      }
      await this.logEmail(
        to,
        subject,
        type,
        'FAILED',
        `platform SMTP: ${r.error}`,
        companyId,
      );
      // fall through to Resend
    }

    // ---- 3. Resend API ----
    if (this.isPlaceholderKey) {
      this.logger.log(
        `[EMAIL SIMULATED] type=${type} to=${to} subject="${subject}" (no RESEND_API_KEY configured)`,
      );
      await this.logEmail(to, subject, type, 'SIMULATED', undefined, companyId);
      return true;
    }

    try {
      const { error } = await this.resend.emails.send({ from, to, subject, html });
      if (error) {
        this.logger.warn(`Resend API error for ${type} to ${to}: ${error.message}`);
        await this.logEmail(to, subject, type, 'FAILED', error.message, companyId);
        if (throwOnError) {
          throw new InternalServerErrorException(error.message || 'Failed to send email');
        }
        return false;
      }
      await this.logEmail(to, subject, type, 'SENT', undefined, companyId);
      return true;
    } catch (error: any) {
      this.logger.warn(`Failed to send ${type} email to ${to}: ${error?.message}`);
      await this.logEmail(to, subject, type, 'FAILED', String(error?.message || error), companyId);
      if (throwOnError) {
        if (error instanceof InternalServerErrorException) throw error;
        throw new InternalServerErrorException('Failed to send email');
      }
      return false;
    }
  }

  private fromEmail(): string {
    return (
      process.env.RESEND_FROM_EMAIL ||
      process.env.SENDER_EMAIL ||
      'GlobizHR <onboarding@resend.dev>'
    );
  }

  // ========================================================
  // TEMPLATE ENGINE — company emails for core HR actions
  // ========================================================

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private renderTemplate(
    text: string,
    vars: Record<string, any>,
    escape = false,
  ): string {
    return (text || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name) => {
      const v = vars[name];
      if (v === undefined || v === null || v === '') return '—';
      const str = String(v);
      return escape ? this.escapeHtml(str) : str;
    });
  }

  /**
   * Send an email for a company-scoped workflow using the configured template.
   * Resolution order: company override -> platform default -> raw fallback.
   * Delivery order: tenant SMTP -> platform SMTP -> Resend -> SIMULATED.
   * Best-effort by default: never throws (workflow actions must not fail).
   */
  async sendCompanyTemplate(params: {
    companyId: string;
    key: string;
    to: string;
    vars: Record<string, any>;
    fallbackSubject?: string;
    fallbackHtml?: string;
  }): Promise<boolean> {
    const { companyId, key, to, vars } = params;
    if (!to) return false;

    try {
      const override = await this.prisma.emailTemplate.findFirst({
        where: { companyId, key },
      });
      const def = await this.prisma.emailTemplate.findFirst({
        where: { companyId: null, key },
      });

      const subject =
        override?.subject || def?.subject || params.fallbackSubject || `Notification (${key})`;
      const bodyHtml =
        override?.bodyHtml || def?.bodyHtml || params.fallbackHtml || '<p>{{message}}</p>';

      const companyName = await this.resolveCompanyName(companyId, vars.companyName);

      return await this.deliver({
        from: this.fromEmail(),
        to,
        subject: this.renderTemplate(subject, { ...vars, companyName }, false),
        html: this.renderTemplate(bodyHtml, { ...vars, companyName }, true),
        type: key,
        companyId,
        preferTenantSmtp: true,
      });
    } catch (e: any) {
      this.logger.warn(`sendCompanyTemplate(${key}) failed: ${e?.message}`);
      await this.logEmail(to, params.fallbackSubject || key, key, 'FAILED', String(e?.message || e), companyId);
      return false;
    }
  }

  /**
   * Ad-hoc tenant email used by the scheduled reports — tenant SMTP first
   * (the company's own sender identity), platform SMTP / Resend as fallback.
   */
  async sendReportEmail(params: {
    companyId: string;
    to: string[];
    subject: string;
    html: string;
    attachments?: Array<{ filename: string; content: Buffer }>;
  }): Promise<{ ok: boolean; error?: string }> {
    const results = await Promise.all(
      params.to.map((to) =>
        this.deliver({
          from: this.fromEmail(),
          to,
          subject: params.subject,
          html: params.html,
          type: 'REPORT',
          companyId: params.companyId,
          preferTenantSmtp: true,
          attachments: params.attachments,
        }).then((ok) => ({ ok, to })),
      ),
    );
    const failed = results.filter((r) => !r.ok);
    if (failed.length === params.to.length) {
      return { ok: false, error: 'All recipients failed — check SMTP settings' };
    }
    return { ok: true, error: failed.length ? `${failed.length}/${params.to.length} failed` : undefined };
  }

  private async resolveCompanyName(companyId: string, hint?: string): Promise<string> {
    if (hint) return hint;
    try {
      const c = await this.prisma.company.findUnique({ where: { id: companyId } });
      return c?.name || 'Your Company';
    } catch {
      return 'Your Company';
    }
  }

  // ========================================================
  // SMTP SETTINGS (tenant) + TEMPLATE CRUD for the settings UI
  // ========================================================

  async getTenantSmtp(companyId: string) {
    const cfg = await this.prisma.smtpConfig.findUnique({ where: { companyId } });
    if (!cfg) {
      return {
        configured: false,
        enabled: false,
        host: '',
        port: 587,
        secure: false,
        username: '',
        fromName: '',
        fromEmail: '',
        hasPassword: false,
        lastTestAt: null,
        lastTestOk: null,
      };
    }
    return {
      configured: true,
      enabled: cfg.enabled,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      username: cfg.username,
      fromName: cfg.fromName,
      fromEmail: cfg.fromEmail,
      hasPassword: !!cfg.passwordEnc,
      lastTestAt: cfg.lastTestAt,
      lastTestOk: cfg.lastTestOk,
    };
  }

  async saveTenantSmtp(companyId: string, data: any) {
    const required = ['host', 'port', 'username', 'fromEmail'];
    for (const f of required) {
      if (data[f] === undefined || data[f] === null || data[f] === '') {
        throw new InternalServerErrorException(`${f} is required`);
      }
    }
    const payload: any = {
      host: String(data.host).trim(),
      port: Number(data.port) || 587,
      secure: !!data.secure,
      username: String(data.username).trim(),
      fromName: String(data.fromName || '').trim(),
      fromEmail: String(data.fromEmail).trim(),
      enabled: data.enabled !== false,
    };
    // only overwrite the password when a new one is provided
    if (data.password) {
      payload.passwordEnc = this.smtp.encryptSecret(String(data.password));
    } else if (data.deletePassword) {
      payload.passwordEnc = '';
    }
    const existing = await this.prisma.smtpConfig.findUnique({ where: { companyId } });
    if (existing) {
      await this.prisma.smtpConfig.update({ where: { companyId }, data: payload });
    } else {
      await this.prisma.smtpConfig.create({ data: { ...payload, companyId } });
    }
    return this.getTenantSmtp(companyId);
  }

  async deleteTenantSmtp(companyId: string) {
    await this.prisma.smtpConfig.deleteMany({ where: { companyId } });
    return { ok: true };
  }

  async testTenantSmtp(companyId: string, to: string) {
    const settings = await this.smtp.getTenantSettings(companyId);
    if (!settings) {
      return { ok: false, error: 'SMTP is not configured yet' };
    }
    const r = await this.smtp.trySend(settings, {
      to,
      subject: 'GlobizHR test email — SMTP works!',
      html: '<p>Congratulations! Your SMTP configuration works. Emails for core HR actions (leave approvals, tasks, assets, appraisals, payslips) will be delivered from this address.</p>',
    });
    await this.prisma.smtpConfig.updateMany({
      where: { companyId },
      data: { lastTestAt: new Date(), lastTestOk: r.ok },
    });
    return r;
  }

  /** Company templates merged over the platform defaults. */
  async listTemplatesForCompany(companyId: string) {
    const [defaults, overrides] = await Promise.all([
      this.prisma.emailTemplate.findMany({ where: { companyId: null } }),
      this.prisma.emailTemplate.findMany({ where: { companyId } }),
    ]);
    const overrideMap = new Map(overrides.map((o) => [o.key, o]));
    return defaults.map((d) => {
      const o = overrideMap.get(d.key);
      return {
        key: d.key,
        name: d.name,
        description: d.description,
        variables: d.variables,
        isSystem: d.isSystem,
        overridden: !!o,
        subject: o?.subject ?? d.subject,
        bodyHtml: o?.bodyHtml ?? d.bodyHtml,
        updatedAt: o?.updatedAt || d.updatedAt,
      };
    });
  }

  async saveCompanyTemplate(companyId: string, key: string, data: { subject: string; bodyHtml: string }) {
    if (!data?.subject?.trim() || !data?.bodyHtml?.trim()) {
      throw new InternalServerErrorException('subject and bodyHtml are required');
    }
    const def = await this.prisma.emailTemplate.findFirst({
      where: { companyId: null, key },
    });
    if (!def) throw new InternalServerErrorException(`Unknown template key: ${key}`);

    const existing = await this.prisma.emailTemplate.findFirst({
      where: { companyId, key },
    });
    if (existing) {
      await this.prisma.emailTemplate.update({
        where: { id: existing.id },
        data: { subject: data.subject, bodyHtml: data.bodyHtml },
      });
    } else {
      await this.prisma.emailTemplate.create({
        data: {
          companyId,
          key,
          name: def.name,
          description: def.description,
          variables: def.variables,
          isSystem: false,
          subject: data.subject,
          bodyHtml: data.bodyHtml,
        },
      });
    }
    // also reset the override row when content matches the default
    return { ok: true };
  }

  async resetCompanyTemplate(companyId: string, key: string) {
    await this.prisma.emailTemplate.deleteMany({ where: { companyId, key } });
    return { ok: true };
  }

  async sendTemplateTestEmail(companyId: string, key: string, to: string) {
    const templates = await this.listTemplatesForCompany(companyId);
    const t = templates.find((x) => x.key === key);
    if (!t) throw new InternalServerErrorException(`Unknown template key: ${key}`);
    const sampleVars: Record<string, string> = {
      employeeName: 'Rahul Sharma',
      approverName: 'Priya Nair',
      assigneeName: 'Rahul Sharma',
      assignerName: 'Priya Nair',
      adminName: 'Priya Nair',
      reviewerName: 'Priya Nair',
      requesterName: 'Amit Patel',
      recipientName: 'Rahul Sharma',
      companyName: 'Demo Textiles Pvt Ltd',
      leaveType: 'Casual Leave',
      startDate: '05 Jan 2026',
      endDate: '07 Jan 2026',
      totalDays: '3',
      reason: 'Family function',
      statusUrl: '#',
      approvalUrl: '#',
      taskTitle: 'Quarterly stock audit',
      dueDate: '12 Jan 2026',
      priority: 'High',
      taskUrl: '#',
      assetName: 'MacBook Pro 14',
      assetTag: 'AST-0007',
      category: 'IT Equipment',
      assignedBy: 'Priya Nair',
      assetsUrl: '#',
      condition: 'Good',
      returnedAt: new Date().toLocaleString('en-IN'),
      cycleName: 'FY2026 Mid-Year Review',
      overallRating: '4.2 / 5',
      outcomeSummary: 'Strong performer — recommended for promotion',
      resultUrl: '#',
      month: 'January',
      year: '2026',
      netSalary: '45,000.00',
      payslipUrl: '#',
      title: 'Town hall on Friday',
      message: 'Join us for the quarterly town hall at 4 PM in the main hall.',
      senderName: 'Priya Nair',
      myShift: 'Morning (9 AM - 6 PM)',
      theirShift: 'Evening (2 PM - 11 PM)',
      swapUrl: '#',
      rejectionReason: 'Team is short-staffed that week',
    };
    return this.sendCompanyTemplate({
      companyId,
      key,
      to,
      vars: sampleVars,
      fallbackSubject: t.subject,
    });
  }

  async listCompanyEmailLogs(companyId: string, limit = 100) {
    return this.prisma.emailLog.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 300),
    });
  }

  async sendPasswordResetEmail(email: string, resetUrl: string) {
    await this.deliver({
      from: this.fromEmail(),
      to: email,
      subject: 'Reset Your Password - HRMS',
      type: 'PASSWORD_RESET',
      throwOnError: true,
      html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
            <h2 style="color: #0f172a;">Password Reset Request</h2>
            <p>We received a request to reset your password for your HRMS account.</p>
            <p>Click the button below to choose a new password. <strong>This link expires in 15 minutes.</strong></p>

            <a href="${resetUrl}" style="background-color: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; margin: 16px 0; font-weight: bold;">
              Reset Password
            </a>

            <p style="color: #64748b; font-size: 14px; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 16px;">
              If you didn't request this, please safely ignore this email. Your password will remain unchanged.
            </p>
          </div>
        `,
    });
  }

  async sendRegistrationOtpEmail(email: string, otp: string) {
    await this.deliver({
      from: this.fromEmail(),
      to: email,
      subject: `${otp} is your GlobizHR Verification Code`,
      type: 'REGISTRATION_OTP',
      html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1e293b; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
            <div style="background-color: #0f172a; color: #ffffff; padding: 24px 32px; text-align: center;">
              <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">GlobizHR</h1>
              <p style="margin: 6px 0 0 0; color: #94a3b8; font-size: 13px;">Organization Setup Verification</p>
            </div>
            <div style="padding: 32px 28px;">
              <h2 style="font-size: 18px; font-weight: 700; color: #0f172a; margin-top: 0;">Verify Your Email Address</h2>
              <p style="font-size: 14px; color: #475569; line-height: 1.6;">
                Welcome to GlobizHR! Use the 6-digit verification code below to verify your email address and continue setting up your organization:
              </p>
              <div style="background-color: #f8fafc; border: 2px dashed #cbd5e1; border-radius: 10px; padding: 20px; text-align: center; margin: 24px 0;">
                <span style="font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #0056fd; font-family: monospace;">${otp}</span>
              </div>
              <p style="font-size: 13px; color: #64748b; line-height: 1.5; margin: 0;">
                This code will expire in <strong>10 minutes</strong>. If you did not initiate this setup request, you can safely ignore this email.
              </p>
            </div>
            <div style="background-color: #f8fafc; padding: 16px 28px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #94a3b8;">
              © ${new Date().getFullYear()} GlobizHR. All rights reserved.
            </div>
          </div>
        `,
    });
  }

  async sendEmployeeInvitationEmail(
    email: string,
    firstName: string,
    employeeCode: string | null,
    inviteToken: string,
    companyId?: string,
  ) {
    const magicLink = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/set-password?token=${inviteToken}`;
    await this.deliver({
      from: this.fromEmail(),
      to: email,
      subject: 'Welcome to the Team! Set your password',
      type: 'EMPLOYEE_INVITE',
      companyId,
      html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #10b981;">Welcome to GlobizHR, ${firstName}!</h2>
            <p>You have been invited to join your company's HRMS workspace.</p>
            ${employeeCode ? `<p>Your official Employee ID is: <strong>${employeeCode}</strong></p>` : `<p>Your official Employee ID will be assigned upon completion and verification of your onboarding checklist.</p>`}
            <p>Please click the secure link below to set your permanent password and complete your onboarding.</p>
            <a href="${magicLink}" style="display: inline-block; padding: 12px 24px; margin-top: 15px; background-color: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: bold;">Set Password & Start Onboarding</a>
            <p style="margin-top: 30px; font-size: 12px; color: #888;">If you didn't expect this invitation, you can safely ignore this email.</p>
          </div>
        `,
    });
  }

  /**
   * P-18: Server-side payslip email dispatch
   */
  async sendPayslipEmail(params: {
    email: string;
    employeeName: string;
    month: number;
    year: number;
    netSalary: number;
    companyName: string;
    breakdown: any;
    portalUrl?: string;
    companyId?: string;
  }) {
    const monthNames = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const monthName = monthNames[params.month - 1] || `Month ${params.month}`;
    const earnings = params.breakdown?.earnings || {};
    const deductions = params.breakdown?.deductions || {};
    const statutory = params.breakdown?.statutory || {};
    const insurance = deductions.insurance?.items || [];
    const insuranceRows = insurance
      .map(
        (item: any) =>
          `<div>${item?.schemeName || 'Insurance/Scheme'}${
            item?.policyNumber ? ` (${item.policyNumber})` : ''
          }: ₹${(Number(item?.monthlyPremium) || 0).toLocaleString('en-IN')}</div>`,
      )
      .join('');
    const inr = (v: any): string => `₹${(Number(v) || 0).toLocaleString('en-IN')}`;
    const viewUrl =
      params.portalUrl ||
      `${process.env.FRONTEND_URL || 'http://localhost:3000'}/workspace/my-payslips`;

    return this.deliver({
      from: this.fromEmail(),
      to: params.email,
      subject: `Your Payslip for ${monthName} ${params.year} - ${params.companyName}`,
      type: 'PAYSLIP',
      companyId: params.companyId,
      html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; color: #1e293b; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #0f172a; color: #ffffff; padding: 24px 32px;">
              <h1 style="margin: 0; font-size: 20px; font-weight: 700;">${params.companyName}</h1>
              <p style="margin: 4px 0 0 0; color: #94a3b8; font-size: 14px;">Salary Statement for ${monthName} ${params.year}</p>
            </div>

            <div style="padding: 32px;">
              <p style="font-size: 15px; margin-top: 0;">Dear <strong>${params.employeeName}</strong>,</p>
              <p style="font-size: 14px; color: #475569;">Your salary for the month of <strong>${monthName} ${params.year}</strong> has been processed and credited.</p>

              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 16px 20px; margin: 24px 0;">
                <div style="font-size: 13px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Net Salary Pay</div>
                <div style="font-size: 28px; font-weight: 800; color: #059669; margin-top: 4px;">₹${params.netSalary.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>

              <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px;">
                <thead>
                  <tr style="background-color: #f1f5f9; text-align: left;">
                    <th style="padding: 10px 12px; border: 1px solid #e2e8f0; width: 50%;">Earnings</th>
                    <th style="padding: 10px 12px; border: 1px solid #e2e8f0; width: 50%;">Deductions</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style="padding: 8px 12px; border: 1px solid #e2e8f0; vertical-align: top;">
                      <div>Basic Salary: ₹${(earnings.basic || 0).toLocaleString('en-IN')}</div>
                      ${earnings.hra ? `<div>HRA: ₹${earnings.hra.toLocaleString('en-IN')}</div>` : ''}
                      ${earnings.conveyance ? `<div>Conveyance: ₹${earnings.conveyance.toLocaleString('en-IN')}</div>` : ''}
                      ${earnings.medical ? `<div>Medical: ₹${earnings.medical.toLocaleString('en-IN')}</div>` : ''}
                      ${earnings.special ? `<div>Special Allowance: ₹${earnings.special.toLocaleString('en-IN')}</div>` : ''}
                      ${earnings.overtimePay ? `<div>Overtime (${earnings.overtimeHours || 0} hrs): ₹${earnings.overtimePay.toLocaleString('en-IN')}</div>` : ''}
                      ${earnings.otherAllowances ? `<div>Other Allowances: ₹${earnings.otherAllowances.toLocaleString('en-IN')}</div>` : ''}
                      <div style="margin-top: 8px; font-weight: 700; border-top: 1px dashed #cbd5e1; padding-top: 4px;">Gross: ₹${(earnings.total || 0).toLocaleString('en-IN')}</div>
                    </td>
                    <td style="padding: 8px 12px; border: 1px solid #e2e8f0; vertical-align: top;">
                      ${deductions.pf ? `<div>Provident Fund (PF): ${inr(deductions.pf)}</div>` : ''}
                      ${deductions.employeeEsi ? `<div>ESI (Employee): ${inr(deductions.employeeEsi)}</div>` : ''}
                      ${deductions.profTax ? `<div>Professional Tax: ${inr(deductions.profTax)}</div>` : ''}
                      ${deductions.tax ? `<div>Income Tax (TDS): ${inr(deductions.tax)}</div>` : ''}
                      ${insuranceRows}
                      ${deductions.lop ? `<div>Loss of Pay (LOP): ${inr(deductions.lop)} (${deductions.lopDays || 0} days)</div>` : ''}
                      <div style="margin-top: 8px; font-weight: 700; border-top: 1px dashed #cbd5e1; padding-top: 4px;">Total Deductions: ${inr(deductions.total)}</div>
                      ${(deductions.employerPf || deductions.employerEsi) ? `<div style="margin-top: 8px; color: #475569; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                        ${deductions.employerPf ? `<div>Employer PF Contribution: ${inr(deductions.employerPf)}</div>` : ''}
                        ${deductions.employerEsi ? `<div>Employer ESI Contribution: ${inr(deductions.employerEsi)}</div>` : ''}
                        <div style="font-size: 11px; color: #94a3b8;">Employer contributions — paid over and above your salary, not deducted from it.</div>
                      </div>` : ''}
                    </td>
                  </tr>
                </tbody>
              </table>

              ${(statutory.pfWages || statutory.esiWages) ? `
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px 20px; margin: 0 0 24px 0; font-size: 12px; color: #475569;">
                <div style="font-weight: 700; color: #1e293b; margin-bottom: 4px;">Statutory Wages Summary</div>
                ${statutory.pfWages ? `<div>EPF Wages (basic + DA earned, capped ₹15,000): ${inr(statutory.pfWages)}</div>` : ''}
                ${statutory.esiWages ? `<div>ESI Wages (gross earned): ${inr(statutory.esiWages)}</div>` : ''}
              </div>` : ''}

              <div style="text-align: center; margin: 32px 0 16px 0;">
                <a href="${viewUrl}" style="background-color: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-size: 14px; font-weight: 600; display: inline-block;">
                  View & Download Full Payslip
                </a>
              </div>

              <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 24px;">
                This is a system generated communication. Please reach out to your HR/Payroll department for any inquiries.
              </p>
            </div>
          </div>
        `,
    });
  }
}
