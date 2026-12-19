import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { ReportsService } from './reports.service';
import { ReportExportService } from './report-export.service';
import { resolveRange } from './report-range';

const DAY_MS = 24 * 60 * 60 * 1000;

const ATT_COLUMNS = [
  { key: 'name', label: 'Employee' },
  { key: 'department', label: 'Department' },
  { key: 'present', label: 'Present' },
  { key: 'absent', label: 'Absent' },
  { key: 'halfDay', label: 'Half days' },
  { key: 'late', label: 'Late arrivals' },
  { key: 'attendanceRate', label: 'Attendance %' },
];

/**
 * Auto-email for reports: the attendance summary report is sent on a
 * schedule (DAILY / WEEKLY / MONTHLY) using the company's own SMTP
 * settings, and can be triggered manually (POST /reports/email-now).
 */
@Injectable()
export class ReportsEmailService {
  private readonly logger = new Logger(ReportsEmailService.name);

  constructor(
    private prisma: PrismaService,
    private email: EmailService,
    private reports: ReportsService,
    private exporter: ReportExportService,
  ) {}

  private async recipientsFor(companyId: string): Promise<string[]> {
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
      select: { reportEmailRecipients: true, officialEmail: true },
    });
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { email: true },
    });
    const raw = [
      settings?.reportEmailRecipients ?? '',
      settings?.officialEmail ?? '',
      company?.email ?? '',
    ].join(',');
    return [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.includes('@')))];
  }

  private async buildContext(companyId: string, branchId?: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: {
        name: true,
        address: true,
        email: true,
        phone: true,
        settings: {
          select: {
            legalName: true, officeAddress: true, city: true, state: true,
            zipCode: true, taxId: true, officialEmail: true, officialPhone: true,
            companyLogo: true,
          },
        },
      },
    });
    const logo = await this.exporter.loadCompanyLogo(company?.settings?.companyLogo ?? null);
    let branchLabel = 'All Branches';
    if (branchId) {
      const b = await this.prisma.branch.findFirst({ where: { id: branchId, companyId } });
      branchLabel = b?.name ?? 'Branch';
    }
    return {
      companyName: company?.settings?.legalName || company?.name || 'GlobizHR',
      addressLines: [
        company?.settings?.officeAddress || company?.address || '',
        [company?.settings?.city, company?.settings?.state, company?.settings?.zipCode]
          .filter(Boolean)
          .join(', '),
      ].filter(Boolean),
      logoBuffer: logo,
      extraHeaderLines: [
        company?.settings?.taxId ? `GSTIN: ${company.settings.taxId}` : '',
        company?.settings?.officialEmail || company?.email || '',
        company?.settings?.officialPhone || company?.phone || '',
        branchId ? `Branch: ${branchLabel}` : '',
      ].filter(Boolean),
      branchLabel,
      companyDisplayName: company?.name ?? 'GlobizHR',
    };
  }

  /** Build + send one attendance summary email. Returns delivery info. */
  async sendAttendanceSummary(companyId: string, actorId?: string, branchIdOverride?: string) {
    const recipients = await this.recipientsFor(companyId);
    if (!recipients.length) {
      throw new BadRequestException('No report email recipients configured — set them in Settings → Email (Reports auto-email)');
    }
    const range = resolveRange('last_month');
    const settings = await this.prisma.companySettings.findUnique({
      where: { companyId },
      select: { reportEmailBranchId: true },
    });
    const branchId = branchIdOverride ?? settings?.reportEmailBranchId ?? undefined;
    const ctx = await this.buildContext(companyId, branchId);
    const rows = await this.reports.attendance(companyId, range, branchId);
    if (!rows.length) {
      throw new BadRequestException(`No attendance rows for ${range.label} in scope (${ctx.branchLabel})`);
    }

    const generatedAt = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    const footer = `${ctx.companyDisplayName} • ${ctx.branchLabel} • Attendance Summary report • ${range.label} • Generated ${generatedAt} • Powered by GlobizHR`;
    const tables = [{ title: `Attendance Summary — ${range.label}`, columns: ATT_COLUMNS, rows }];
    const pdf = await this.exporter.toPdf(tables, {
      companyName: ctx.companyName,
      addressLines: ctx.addressLines,
      logoBuffer: ctx.logoBuffer,
      extraHeaderLines: ctx.extraHeaderLines,
      reportTitle: 'Attendance Summary Report',
      rangeLabel: range.label,
      footer,
    } as any);
    const csv = await this.exporter.toCsv(tables as any);

    const preview = rows.slice(0, 150);
    const html = `
      <div style="font-family:Segoe UI,Arial,sans-serif;max-width:760px">
        <h2 style="margin:0 0 4px">Attendance Summary — ${range.label}</h2>
        <p style="margin:0 0 12px;color:#555">${ctx.companyDisplayName} • ${ctx.branchLabel} • Generated ${generatedAt}</p>
        <table style="border-collapse:collapse;width:100%;font-size:13px" cellpadding="6">
          <tr style="background:#f1f5f9;text-align:left">
            ${ATT_COLUMNS.map((c) => `<th style="border:1px solid #e2e8f0">${c.label}</th>`).join('')}
          </tr>
          ${preview
            .map(
              (r: any) => `<tr>
            ${ATT_COLUMNS.map((c) => `<td style="border:1px solid #e2e8f0">${r[c.key] ?? ''}</td>`).join('')}
          </tr>`,
            )
            .join('')}
        </table>
        ${rows.length > preview.length ? `<p style="color:#555">…and ${rows.length - preview.length} more (see attached PDF/CSV).</p>` : ''}
        <p style="color:#94a3b8;font-size:12px;margin-top:16px">Powered by GlobizHR — automated report (Settings → Email controls the schedule).</p>
      </div>`;
    const stamp = new Date().toISOString().slice(0, 10);
    const suffix = ctx.branchLabel === 'All Branches' ? '' : `-${ctx.branchLabel.replace(/\s+/g, '-').toLowerCase()}`;
    const result = await this.email.sendReportEmail({
      companyId,
      to: recipients,
      subject: `Attendance Summary — ${ctx.companyDisplayName} (${ctx.branchLabel}) — ${range.label}`,
      html,
      attachments: [
        { filename: `attendance-summary-${stamp}${suffix}.pdf`, content: pdf },
        { filename: `attendance-summary-${stamp}${suffix}.csv`, content: Buffer.from(csv, 'utf-8') },
      ],
    });
    if (!result.ok) {
      throw new BadRequestException(`Report email failed: ${result.error ?? 'unknown error'}`);
    }
    await this.prisma.companySettings.update({
      where: { companyId },
      data: { reportEmailLastSentAt: new Date() },
    }).catch(() => {});
    this.logger.log(`attendance summary emailed for ${companyId} (${ctx.branchLabel}) → ${recipients.join(', ')}${actorId ? ` (by ${actorId})` : ''}`);
    return { ok: true, sentTo: recipients, branch: ctx.branchLabel, range: range.label, employees: rows.length };
  }

  /** Daily 08:00 sweep — sends according to each company's frequency. */
  @Cron('0 8 * * *', { timeZone: 'Asia/Kolkata' })
  async autoSendScheduledReports() {
    const now = new Date();
    try {
      const enabled = await this.prisma.companySettings.findMany({
        where: { reportEmailEnabled: true, reportEmailFrequency: { in: ['DAILY', 'WEEKLY', 'MONTHLY'] } },
        select: { companyId: true, reportEmailFrequency: true, reportEmailLastSentAt: true },
      });
      for (const s of enabled) {
        const last = s.reportEmailLastSentAt?.getTime() ?? 0;
        let due = false;
        if (s.reportEmailFrequency === 'DAILY') due = now.getTime() - last >= DAY_MS;
        if (s.reportEmailFrequency === 'WEEKLY') due = now.getDay() === 1 && now.getTime() - last >= 6 * DAY_MS;
        if (s.reportEmailFrequency === 'MONTHLY') due = now.getDate() === 1 && now.getTime() - last >= 27 * DAY_MS;
        if (!due) continue;
        try {
          await this.sendAttendanceSummary(s.companyId);
        } catch (e: any) {
          this.logger.warn(`scheduled report email failed for ${s.companyId}: ${e?.message ?? e}`);
        }
      }
    } catch (e: any) {
      this.logger.warn(`report email sweep failed: ${e?.message ?? e}`);
    }
  }
}
