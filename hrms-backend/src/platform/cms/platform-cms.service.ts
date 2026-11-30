import { Injectable, Logger, OnModuleInit, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DEFAULT_SITE_CONFIG, SEED_CMS_PAGES, SiteConfig } from './cms-defaults';
import { PlatformSettingsService } from '../settings/platform-settings.service';

/**
 * Super-admin editable CMS:
 *  - SiteContent singleton stores the full public site configuration
 *    (brand, SEO, header menus, hero, section order/visibility/copy, footer).
 *  - CmsPage stores arbitrary custom pages (privacy, terms, contact, ...) with
 *    custom slugs and per-page SEO, rendered by the frontend at /[slug].
 *
 * The public landing page and footer are rendered from this configuration, so
 * every string on the marketing site is DB-driven and editable from the
 * Platform Admin console without redeploying.
 */
@Injectable()
export class PlatformCmsService implements OnModuleInit {
  private readonly logger = new Logger(PlatformCmsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PlatformSettingsService,
  ) {}

  async onModuleInit() {
    await this.ensureSeeded();
  }

  /** Seed site config + legal pages once (idempotent). */
  async ensureSeeded() {
    const existing = await this.prisma.siteContent.findUnique({
      where: { singletonKey: 'SITE' },
    });
    if (!existing) {
      await this.prisma.siteContent.create({
        data: { singletonKey: 'SITE', data: DEFAULT_SITE_CONFIG as any },
      });
      this.logger.log('CMS: seeded default site configuration');
    }

    const count = await this.prisma.cmsPage.count();
    if (count === 0) {
      // Seed legal/contact pages with slug deconfliction (never overwrite).
      for (const page of SEED_CMS_PAGES) {
        const dupe = await this.prisma.cmsPage.findUnique({
          where: { slug: page.slug },
        });
        if (!dupe) {
          await this.prisma.cmsPage.create({ data: { ...page } as any });
        }
      }
      this.logger.log(`CMS: seeded ${SEED_CMS_PAGES.length} default page(s)`);
    }
  }

  /**
   * Merged site config: DB values overlaid on DEFAULT_SITE_CONFIG so newly
   * introduced keys always resolve even if the DB row predates them.
   */
  private deepMerge<T>(base: T, patch: any): T {
    if (Array.isArray(base)) {
      return (Array.isArray(patch) ? patch : base) as any;
    }
    if (base && typeof base === 'object') {
      const out: any = { ...base };
      if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
        for (const k of Object.keys(patch)) {
          if (k in out) out[k] = this.deepMerge(out[k], patch[k]);
          else out[k] = patch[k];
        }
      }
      return out;
    }
    return (patch === undefined ? base : patch) as any;
  }

  async getSiteConfig(): Promise<SiteConfig> {
    const row = await this.prisma.siteContent.findUnique({
      where: { singletonKey: 'SITE' },
    });
    if (!row) return DEFAULT_SITE_CONFIG;
    return this.deepMerge(DEFAULT_SITE_CONFIG, row.data);
  }

  async getRawSiteConfig(): Promise<{ config: SiteConfig; updatedAt: Date; updatedBy: string | null }> {
    const row = await this.prisma.siteContent.findUnique({
      where: { singletonKey: 'SITE' },
    });
    return {
      config: await this.getSiteConfig(),
      updatedAt: row?.updatedAt ?? new Date(),
      updatedBy: row?.updatedBy ?? null,
    };
  }

  /** Deep-merge patch over the stored config (admin edits never lose keys). */
  async updateSiteConfig(patch: any, updatedBy: string): Promise<SiteConfig> {
    const current = await this.getSiteConfig();
    const merged = this.deepMerge(current, patch);
    await this.prisma.siteContent.upsert({
      where: { singletonKey: 'SITE' },
      create: { singletonKey: 'SITE', data: merged as any, updatedBy },
      update: { data: merged as any, updatedBy },
    });
    return merged;
  }

  /**
   * Public site payload: full config + live pricing/limits from SystemConfig
   * (single round-trip for the landing page SSR).
   */
  async getPublicSite() {
    const [config, pricing] = await Promise.all([
      this.getSiteConfig(),
      this.settings.getPublicConfig(),
    ]);
    const price = Number(pricing.pricePerUserPerMonth);
    const months = pricing.contractMonths || 12;
    const gst = Number(pricing.gstPercent) || 0;
    return {
      config,
      pricing: {
        ...pricing,
        pricePerUserPerMonth: price,
        annualPerUser: Math.round(price * months * 100) / 100,
        annualPerUserWithGst:
          Math.round(price * months * (1 + gst / 100) * 100) / 100,
      },
    };
  }

  // ---------------- Pages CRUD ----------------

  slugify(s: string): string {
    return s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\-_/]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  async listPages() {
    return this.prisma.cmsPage.findMany({
      orderBy: [{ sortOrder: 'asc' }, { updatedAt: 'desc' }],
    });
  }

  async listPublishedPages() {
    return this.prisma.cmsPage.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ sortOrder: 'asc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        slug: true,
        title: true,
        showInFooter: true,
        sortOrder: true,
        seoTitle: true,
        seoDescription: true,
        updatedAt: true,
      },
    });
  }

  async getPublishedPage(slug: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { slug } });
    if (!page || page.status !== 'PUBLISHED') {
      throw new NotFoundException(`No published page with slug "${slug}"`);
    }
    return page;
  }

  async getPageById(id: string) {
    const page = await this.prisma.cmsPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException(`Page ${id} not found`);
    return page;
  }

  async createPage(dto: any, updatedBy: string) {
    const slug = this.slugify(dto.slug || dto.title || 'page');
    const dupe = await this.prisma.cmsPage.findUnique({ where: { slug } });
    if (dupe) throw new NotFoundException(`Slug "${slug}" already exists`);
    return this.prisma.cmsPage.create({
      data: {
        slug,
        title: dto.title ?? 'Untitled',
        content: dto.content ?? '',
        status: dto.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
        showInFooter: !!dto.showInFooter,
        sortOrder: Number(dto.sortOrder ?? 100),
        seoTitle: dto.seoTitle ?? null,
        seoDescription: dto.seoDescription ?? null,
        seoKeywords: dto.seoKeywords ?? null,
        ogImage: dto.ogImage ?? null,
        updatedBy,
      },
    });
  }

  async updatePage(id: string, dto: any, updatedBy: string) {
    await this.getPageById(id);
    const data: any = { updatedBy };
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.content !== undefined) data.content = dto.content;
    if (dto.status !== undefined)
      data.status = dto.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
    if (dto.showInFooter !== undefined) data.showInFooter = !!dto.showInFooter;
    if (dto.sortOrder !== undefined) data.sortOrder = Number(dto.sortOrder);
    if (dto.seoTitle !== undefined) data.seoTitle = dto.seoTitle;
    if (dto.seoDescription !== undefined) data.seoDescription = dto.seoDescription;
    if (dto.seoKeywords !== undefined) data.seoKeywords = dto.seoKeywords;
    if (dto.ogImage !== undefined) data.ogImage = dto.ogImage;
    if (dto.slug !== undefined) {
      const slug = this.slugify(dto.slug);
      if (!slug) throw new NotFoundException('Invalid slug');
      const dupe = await this.prisma.cmsPage.findUnique({ where: { slug } });
      if (dupe && dupe.id !== id) throw new NotFoundException(`Slug "${slug}" already exists`);
      data.slug = slug;
    }
    return this.prisma.cmsPage.update({ where: { id }, data });
  }

  async deletePage(id: string) {
    await this.getPageById(id);
    await this.prisma.cmsPage.delete({ where: { id } });
    return { deleted: true };
  }
}
