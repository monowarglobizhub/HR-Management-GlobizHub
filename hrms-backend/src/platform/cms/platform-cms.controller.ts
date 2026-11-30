import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { PlatformRolesGuard } from '../auth/guards/platform-roles.guard';
import { PlatformRoles } from '../auth/decorators/platform-roles.decorator';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformCmsService } from './platform-cms.service';

/**
 * v3.8: branding asset uploads (login logo / sidebar logo / favicon / mobile
 * app banner). Stored under dist/uploads/branding and served from
 * /uploads/branding/* by the static module. NOTE: this file compiles to
 * dist/src/platform/cms/, so three levels up reach dist/ (same convention
 * ServeStaticModule uses from dist/src/).
 */
export const BRANDING_UPLOAD_DIR = join(__dirname, '..', '..', '..', 'uploads', 'branding');
const BRANDING_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico', '.gif']);
const BRANDING_MAX_BYTES = 5 * 1024 * 1024;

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

  /** v3.8: upload a branding image, returns the public /uploads/branding URL. */
  @Post('branding/upload')
  @PlatformRoles('SUPER_ADMIN')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_, __, cb) => {
          fs.mkdirSync(BRANDING_UPLOAD_DIR, { recursive: true });
          cb(null, BRANDING_UPLOAD_DIR);
        },
        filename: (_, file, cb) => {
          const ext = extname(file.originalname).toLowerCase();
          cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
        },
      }),
      limits: { fileSize: BRANDING_MAX_BYTES },
      fileFilter: (_, file, cb) => {
        const ok = BRANDING_IMAGE_EXT.has(extname(file.originalname).toLowerCase());
        if (!ok) {
          cb(new BadRequestException('Only image files (png, jpg, webp, svg, ico) are allowed'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  uploadBrandingAsset(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');
    return {
      url: `/uploads/branding/${file.filename}`,
      sizeBytes: file.size,
      mimeType: file.mimetype,
    };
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
