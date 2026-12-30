import {
  Controller,
  Get,
  Put,
  Body,
  Patch,
  Delete,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Request,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SettingsService } from './settings.service';
import { AuthGuard } from '../auth/auth.guard';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';

@Controller('settings')
@UseGuards(AuthGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  async getSettings(@Request() req) {
    return this.settingsService.getSettings(req.user.companyId);
  }

  // v3.29.0 fix: @Patch() and @Put() stacked on ONE method silently drop the
  // first route (route metadata overwrite) — PUT /settings 404'd and the
  // settings "schedule email" card failed to save. Split into two handlers.
  @Patch()
  async updateSettingsPatch(@Request() req, @Body() dto: UpdateCompanySettingsDto) {
    return this.settingsService.updateSettings(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  @Put()
  async updateSettingsPut(@Request() req, @Body() dto: UpdateCompanySettingsDto) {
    return this.settingsService.updateSettings(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  // v3.29.0 — effective sidebar branding (platform ∩ org toggles + logos)
  @Get('branding')
  async getBranding(@Request() req) {
    return this.settingsService.getSidebarBranding(req.user.companyId);
  }

  // ── v3.9.8: Company logo (branding) ─────────────────────────────────────
  // Upload replaces the current logo (PNG/JPG/SVG, stored on S3 like profile
  // photos); DELETE clears it ("no logo — org name only" mode).
  // v3.29.0 — ?kind=general|sidebar|payslip selects the branding surface
  @Patch('company/logo')
  @UseInterceptors(
    FileInterceptor('logo', {
      limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB cap before buffering into memory
    }),
  )
  async uploadCompanyLogo(
    @Request() req,
    @UploadedFile() file: any,
    @Query('kind') kind?: string,
  ) {
    return this.settingsService.updateCompanyLogo(
      req.user.companyId,
      file,
      req.user.role,
      req.user.sub,
      kind,
    );
  }

  @Delete('company/logo')
  async removeCompanyLogo(@Request() req, @Query('kind') kind?: string) {
    return this.settingsService.updateCompanyLogo(
      req.user.companyId,
      null,
      req.user.role,
      req.user.sub,
      kind,
    );
  }
}
