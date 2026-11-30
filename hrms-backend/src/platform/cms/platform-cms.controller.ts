import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { PlatformRolesGuard } from '../auth/guards/platform-roles.guard';
import { PlatformRoles } from '../auth/decorators/platform-roles.decorator';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformCmsService } from './platform-cms.service';

/**
 * Super-admin CMS administration surface (Platform Admin console).
 */
@Controller('platform/cms')
@UseGuards(PlatformAuthGuard, PlatformRolesGuard)
export class PlatformCmsController {
  constructor(private readonly cms: PlatformCmsService) {}

  @Get('site')
  async getSite() {
    return this.cms.getRawSiteConfig();
  }

  @Put('site')
  @PlatformRoles('SUPER_ADMIN')
  async updateSite(@Body() body: { patch: any }, @CurrentPlatformUser() user: any) {
    const config = await this.cms.updateSiteConfig(body?.patch ?? body, user.email);
    return { config, updatedAt: new Date() };
  }

  @Get('pages')
  async listPages() {
    return this.cms.listPages();
  }

  @Post('pages')
  @PlatformRoles('SUPER_ADMIN')
  async createPage(@Body() dto: any, @CurrentPlatformUser() user: any) {
    return this.cms.createPage(dto, user.email);
  }

  @Put('pages/:id')
  @PlatformRoles('SUPER_ADMIN')
  async updatePage(@Param('id') id: string, @Body() dto: any, @CurrentPlatformUser() user: any) {
    return this.cms.updatePage(id, dto, user.email);
  }

  @Delete('pages/:id')
  @PlatformRoles('SUPER_ADMIN')
  async deletePage(@Param('id') id: string) {
    return this.cms.deletePage(id);
  }
}
