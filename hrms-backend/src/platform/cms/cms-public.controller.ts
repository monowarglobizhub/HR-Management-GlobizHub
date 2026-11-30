import { Controller, Get, Param } from '@nestjs/common';
import { PlatformCmsService } from './platform-cms.service';

/**
 * UNAUTHENTICATED public CMS surface for the marketing site:
 *  - GET /cms/site       -> full editable site config + live SystemConfig pricing
 *  - GET /cms/pages      -> published pages (footer link discovery)
 *  - GET /cms/pages/:slug -> published page content (custom slugs)
 */
@Controller('cms')
export class CmsPublicController {
  constructor(private readonly cms: PlatformCmsService) {}

  @Get('site')
  async getSite() {
    return this.cms.getPublicSite();
  }

  @Get('pages')
  async listPages() {
    return this.cms.listPublishedPages();
  }

  @Get('pages/:slug')
  async getPage(@Param('slug') slug: string) {
    return this.cms.getPublishedPage(slug);
  }
}
