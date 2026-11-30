import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { EmailService } from '../email/email.service';

/**
 * Organization-level email settings:
 *   - SMTP configuration (the business's own SMTP server)
 *   - Editable email templates for every core HR action
 *   - Email delivery logs
 *
 * Admin/HR-only surface: guarded here in the controller by role check so a
 * regular employee can neither read nor mutate any of it.
 */
@Controller('settings/email')
@UseGuards(AuthGuard)
export class EmailSettingsController {
  constructor(private readonly email: EmailService) {}

  private assertAdmin(req: any) {
    if (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD', 'MANAGER'].includes(req.user.role)) {
      throw new BadRequestException('Only Admin / HR can manage email settings');
    }
  }

  // ---------- SMTP ----------

  @Get('smtp')
  async getSmtp(@Request() req) {
    this.assertAdmin(req);
    return this.email.getTenantSmtp(req.user.companyId);
  }

  @Put('smtp')
  async saveSmtp(@Request() req, @Body() body: any) {
    this.assertAdmin(req);
    return this.email.saveTenantSmtp(req.user.companyId, body || {});
  }

  @Delete('smtp')
  async removeSmtp(@Request() req) {
    this.assertAdmin(req);
    return this.email.deleteTenantSmtp(req.user.companyId);
  }

  @Post('smtp/test')
  async testSmtp(@Request() req, @Body() body: { to: string }) {
    this.assertAdmin(req);
    if (!body?.to || !body.to.includes('@')) {
      throw new BadRequestException('A valid "to" email address is required');
    }
    return this.email.testTenantSmtp(req.user.companyId, body.to.trim());
  }

  // ---------- Templates ----------

  @Get('templates')
  async listTemplates(@Request() req) {
    this.assertAdmin(req);
    return this.email.listTemplatesForCompany(req.user.companyId);
  }

  @Put('templates/:key')
  async saveTemplate(
    @Request() req,
    @Param('key') key: string,
    @Body() body: { subject: string; bodyHtml: string },
  ) {
    this.assertAdmin(req);
    return this.email.saveCompanyTemplate(req.user.companyId, key, body || { subject: '', bodyHtml: '' });
  }

  @Delete('templates/:key')
  async resetTemplate(@Request() req, @Param('key') key: string) {
    this.assertAdmin(req);
    return this.email.resetCompanyTemplate(req.user.companyId, key);
  }

  @Post('templates/:key/test')
  async testTemplate(@Request() req, @Param('key') key: string, @Body() body: { to: string }) {
    this.assertAdmin(req);
    if (!body?.to || !body.to.includes('@')) {
      throw new BadRequestException('A valid "to" email address is required');
    }
    return this.email.sendTemplateTestEmail(req.user.companyId, key, body.to.trim());
  }

  // ---------- Logs ----------

  @Get('logs')
  async listLogs(@Request() req) {
    this.assertAdmin(req);
    return this.email.listCompanyEmailLogs(req.user.companyId, 100);
  }
}
