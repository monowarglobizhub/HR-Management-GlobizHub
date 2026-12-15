import { BadRequestException, Body, Controller, Delete, Get, Post, Put, UseGuards } from '@nestjs/common';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { PlatformRolesGuard } from '../auth/guards/platform-roles.guard';
import { PlatformRoles } from '../auth/decorators/platform-roles.decorator';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformSettingsService } from './platform-settings.service';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';

export class UpdateSystemConfigDto {
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsNumber() @Min(0) pricePerUserPerMonth?: number;
  @IsOptional() @IsInt() @Min(0) invoiceDueDays?: number;
  @IsOptional() @IsInt() @Min(0) gracePeriodDays?: number;
  @IsOptional() @IsInt() @Min(1) minUsersPerInvoice?: number;
  @IsOptional() @IsNumber() @Min(0) gstPercent?: number;
  @IsOptional() @IsString() invoicePrefix?: string;
  @IsOptional() @IsString() paymentGateway?: string;
  @IsOptional() @IsInt() @Min(1) freemiumMaxUsers?: number;
  @IsOptional() @IsInt() @Min(1) freemiumMonths?: number;
  @IsOptional() @IsInt() @Min(1) @Max(60) contractMonths?: number;
  @IsOptional() @IsInt() @Min(0) renewalLeadDays?: number;
  @IsOptional() @IsBoolean() requireBusinessEmail?: boolean;
  @IsOptional() @IsString() @MinLength(1) freeEmailDomains?: string;
  @IsOptional() @IsInt() @Min(1) maxUsersHardCap?: number;
  @IsOptional() @IsBoolean() selfSignupEnabled?: boolean;
  @IsOptional() @IsBoolean() publicCareersPage?: boolean;
  // ---- GST / tax invoice identity ----
  @IsOptional() @IsBoolean() gstEnabled?: boolean;
  @IsOptional() @IsString() @MinLength(2) sellerLegalName?: string;
  @IsOptional() @IsString() sellerAddress?: string;
  @IsOptional() @IsString() sellerGstin?: string;
  @IsOptional() @IsString() sellerState?: string;
  @IsOptional() @IsString() invoiceSacCode?: string;
  @IsOptional() @IsString() invoiceNotes?: string;
}

@Controller('platform/settings')
@UseGuards(PlatformAuthGuard, PlatformRolesGuard)
export class PlatformSettingsController {
  constructor(private readonly settingsService: PlatformSettingsService) {}

  /** Full configuration console (Super Admin console reads this) */
  @Get()
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN', 'BILLING_ADMIN')
  async getConfig() {
    return this.settingsService.getConfigFresh();
  }

  /** Update configuration — SUPER_ADMIN only (no hardcoded limits anywhere) */
  @Put()
  @PlatformRoles('SUPER_ADMIN')
  async updateConfig(
    @Body() dto: UpdateSystemConfigDto,
    @CurrentPlatformUser() currentUser: any,
  ) {
    return this.settingsService.updateConfig(dto, currentUser.email);
  }

  // ---- platform SMTP (GlobizHR's own outgoing email) ----

  // v3.29.0 — platform-wide sidebar branding defaults (Powered-by / version)
  @Get('sidebar-branding')
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
  async getSidebarBranding() {
    return this.settingsService.getSidebarBranding();
  }

  @Put('sidebar-branding')
  @PlatformRoles('SUPER_ADMIN')
  async putSidebarBranding(@Body() body: { showPoweredBy?: boolean; showVersionNo?: boolean }) {
    return this.settingsService.putSidebarBranding(body || {});
  }

  @Get('smtp')
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
  async getSmtp() {
    return this.settingsService.getPlatformSmtp();
  }

  @Put('smtp')
  @PlatformRoles('SUPER_ADMIN')
  async saveSmtp(@Body() body: any) {
    return this.settingsService.savePlatformSmtp(body || {});
  }

  @Delete('smtp')
  @PlatformRoles('SUPER_ADMIN')
  async clearSmtp() {
    return this.settingsService.clearPlatformSmtp();
  }

  @Post('smtp/test')
  @PlatformRoles('SUPER_ADMIN')
  async testSmtp(@Body() body: { to: string }) {
    if (!body?.to || !body.to.includes('@')) {
      throw new BadRequestException('A valid "to" email address is required');
    }
    return this.settingsService.testPlatformSmtp(body.to.trim());
  }

  // ── v3.27.0: File storage console (on-server vs external) ───────────────
  @Get('storage')
  @PlatformRoles('SUPER_ADMIN')
  async getStorage() {
    return this.settingsService.getStorageSettings();
  }

  @Put('storage')
  @PlatformRoles('SUPER_ADMIN')
  async updateStorage(@Body() body: any, @CurrentPlatformUser() user?: any) {
    return this.settingsService.updateStorageSettings(
      body,
      user?.id || 'super-admin',
    );
  }

  @Post('storage/test')
  @PlatformRoles('SUPER_ADMIN')
  async testStorage(@Body() body: any) {
    return this.settingsService.testStorageSettings(body);
  }
}
