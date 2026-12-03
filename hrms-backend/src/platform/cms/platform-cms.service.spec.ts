import { Test, TestingModule } from '@nestjs/testing';
import { PlatformCmsService } from './platform-cms.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformSettingsService } from '../settings/platform-settings.service';
import { DEFAULT_SITE_CONFIG } from './cms-defaults';

/**
 * v3.8: the CMS is a JSON singleton deep-merged over DEFAULT_SITE_CONFIG.
 * These tests pin the contract the landing page and login page rely on:
 *  - brandings (logo/favicon URLs) and the `app` block resolve even when the
 *    stored row predates them (fresh deploys / legacy DB rows),
 *  - admin patches deep-merge without losing sibling keys,
 *  - the public payload always carries live pricing next to the config.
 */
describe('PlatformCmsService', () => {
  let service: PlatformCmsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      siteContent: {
        findUnique: jest.fn(),
        create: jest.fn(),
        upsert: jest.fn(),
      },
      cmsPage: {
        findUnique: jest.fn(),
        create: jest.fn(),
        count: jest.fn().mockResolvedValue(4),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlatformCmsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: PlatformSettingsService,
          useValue: {
            getPublicConfig: jest.fn().mockResolvedValue({
              currency: 'INR',
              pricePerUserPerMonth: 49,
              freemiumMaxUsers: 5,
              freemiumMonths: 3,
              contractMonths: 12,
              gstPercent: 18,
              gstEnabled: true,
            }),
          },
        },
      ],
    }).compile();

    service = module.get<PlatformCmsService>(PlatformCmsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getSiteConfig — legacy row merge', () => {
    it('resolves the v3.8 branding + app keys when the DB row predates them', async () => {
      // Simulate a row written before v3.8: no `app`, no branding URLs.
      const legacyRow: Record<string, any> = JSON.parse(
        JSON.stringify({ ...DEFAULT_SITE_CONFIG }),
      );
      delete legacyRow.app;
      delete legacyRow.brand.loginLogoUrl;
      delete legacyRow.brand.sidebarLogoUrl;
      delete legacyRow.brand.faviconUrl;
      prisma.siteContent.findUnique.mockResolvedValue({
        singletonKey: 'SITE',
        data: legacyRow,
        updatedAt: new Date(),
        updatedBy: 'seed',
      });

      const cfg = await service.getSiteConfig();

      // Branding assets default to "use the built-in asset".
      expect(cfg.brand.loginLogoUrl).toBe('');
      expect(cfg.brand.sidebarLogoUrl).toBe('');
      expect(cfg.brand.faviconUrl).toBe('');

      // The mobile-app block falls back to sensible copy with no store links
      // (badges stay hidden until the super admin sets real URLs).
      expect(cfg.app).toBeDefined();
      expect(cfg.app.playStoreUrl).toBe('');
      expect(cfg.app.appStoreUrl).toBe('');
      expect(cfg.app.showOnLogin).toBe(true);
      expect(cfg.app.heading.length).toBeGreaterThan(0);

      // Sibling keys survive the merge untouched.
      expect(cfg.brand.companyLegalName).toBe('GlobizHub India Pvt Ltd');
      expect(cfg.footer.contact.whatsappNumber).toBe('918402010207');
    });

    it('returns DEFAULT_SITE_CONFIG verbatim when nothing is stored', async () => {
      prisma.siteContent.findUnique.mockResolvedValue(null);
      const cfg = await service.getSiteConfig();
      expect(cfg.app.downloadCtaText).toBe(DEFAULT_SITE_CONFIG.app.downloadCtaText);
    });
  });

  describe('updateSiteConfig — deep merge', () => {
    it('stores an app patch without dropping the rest of the config', async () => {
      prisma.siteContent.findUnique.mockResolvedValue(null); // first read = defaults
      prisma.siteContent.upsert.mockImplementation(({ create }) =>
        Promise.resolve({ singletonKey: 'SITE', data: create.data, updatedAt: new Date() }),
      );

      const merged = await service.updateSiteConfig(
        {
          app: {
            playStoreUrl: 'https://play.google.com/store/apps/details?id=com.globizhr.app',
            appStoreUrl: 'https://apps.apple.com/app/globizhr/id000000000',
          },
        },
        'superadmin@globizhr.com',
      );

      expect(merged.app.playStoreUrl).toContain('play.google.com');
      expect(merged.app.appStoreUrl).toContain('apps.apple.com');
      // Untouched app keys keep their defaults (deep merge, not replace).
      expect(merged.app.showOnLogin).toBe(true);
      expect(merged.app.downloadCtaText).toBe(DEFAULT_SITE_CONFIG.app.downloadCtaText);
      // Untouched top-level keys stay intact.
      expect(merged.brand.companyLegalName).toBe('GlobizHub India Pvt Ltd');
      expect(merged.sections.length).toBe(DEFAULT_SITE_CONFIG.sections.length);

      const upsertArg = prisma.siteContent.upsert.mock.calls[0][0];
      expect(upsertArg.update.updatedBy).toBe('superadmin@globizhr.com');
    });

    it('keeps a previously saved custom heading when only the store URL changes', async () => {
      const stored = JSON.parse(JSON.stringify(DEFAULT_SITE_CONFIG)) as any;
      stored.app.heading = 'Custom app heading from CMS';
      prisma.siteContent.findUnique.mockResolvedValue({
        singletonKey: 'SITE',
        data: stored,
        updatedAt: new Date(),
        updatedBy: null,
      });
      prisma.siteContent.upsert.mockImplementation(({ create }) =>
        Promise.resolve({ singletonKey: 'SITE', data: create.data, updatedAt: new Date() }),
      );

      const merged = await service.updateSiteConfig(
        { app: { playStoreUrl: 'https://play.google.com/store/apps/details?id=x' } },
        'superadmin@globizhr.com',
      );
      expect(merged.app.heading).toBe('Custom app heading from CMS');
    });
  });

  describe('getPublicSite — landing payload', () => {
    it('returns config + live pricing (freemium months) in one payload', async () => {
      prisma.siteContent.findUnique.mockResolvedValue(null);
      const payload = await service.getPublicSite();

      expect(payload.pricing.freemiumMonths).toBe(3);
      expect(payload.pricing.freemiumMaxUsers).toBe(5);
      expect(payload.pricing.pricePerUserPerMonth).toBe(49);
      // annual = 49 * 12
      expect(payload.pricing.annualPerUser).toBe(588);
      // with 18% GST
      expect(payload.pricing.annualPerUserWithGst).toBeCloseTo(693.84, 2);
      // The landing pricing card renders the freemium window from this value.
      expect(payload.config.app).toBeDefined();
    });
  });
});
