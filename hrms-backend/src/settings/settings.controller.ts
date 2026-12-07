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

  @Patch()
  @Put()
  async updateSettings(@Request() req, @Body() dto: UpdateCompanySettingsDto) {
    return this.settingsService.updateSettings(
      req.user.companyId,
      dto,
      req.user.role,
      req.user.sub,
    );
  }

  // ── v3.9.8: Company logo (branding) ─────────────────────────────────────
  // Upload replaces the current logo (PNG/JPG/SVG, stored on S3 like profile
  // photos); DELETE clears it ("no logo — org name only" mode).
  @Patch('company/logo')
  @UseInterceptors(FileInterceptor('logo'))
  async uploadCompanyLogo(@Request() req, @UploadedFile() file: any) {
    return this.settingsService.updateCompanyLogo(
      req.user.companyId,
      file,
      req.user.role,
      req.user.sub,
    );
  }

  @Delete('company/logo')
  async removeCompanyLogo(@Request() req) {
    return this.settingsService.updateCompanyLogo(
      req.user.companyId,
      null,
      req.user.role,
      req.user.sub,
    );
  }
}
