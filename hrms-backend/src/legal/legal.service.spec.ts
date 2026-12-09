import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { LegalService } from './legal.service';
import { PrismaService } from '../prisma/prisma.service';

describe('LegalService', () => {
  let service: LegalService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      legalPage: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [LegalService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<LegalService>(LegalService);
  });

  it('listPublished returns only published pages with light fields', async () => {
    prisma.legalPage.findMany.mockResolvedValue([
      { slug: 'privacy-policy', title: 'Privacy Policy', version: 1, updatedAt: new Date() },
    ]);
    const rows = await service.listPublished();
    expect(prisma.legalPage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { published: true } }),
    );
    expect(rows[0].slug).toBe('privacy-policy');
  });

  it('getBySlug throws NotFound for unknown slugs', async () => {
    prisma.legalPage.findFirst.mockResolvedValue(null);
    await expect(service.getBySlug('nope')).rejects.toThrow(NotFoundException);
  });

  it('getBySlug returns the page when published', async () => {
    prisma.legalPage.findFirst.mockResolvedValue({ slug: 'terms', published: true });
    const page = await service.getBySlug('terms');
    expect(page.slug).toBe('terms');
  });

  it('create rejects duplicate slugs', async () => {
    prisma.legalPage.findUnique.mockResolvedValue({ id: 'x' });
    await expect(
      service.create({ slug: 'terms-of-service', title: 'T', content: 'C' } as any),
    ).rejects.toThrow(ConflictException);
    expect(prisma.legalPage.create).not.toHaveBeenCalled();
  });

  it('update auto-bumps version when content changes', async () => {
    prisma.legalPage.findUnique.mockResolvedValue({
      id: 'p1',
      version: 2,
      content: 'old',
    });
    prisma.legalPage.update.mockImplementation(({ data }) => ({
      id: 'p1',
      ...data,
    }));
    const result = await service.update('p1', { content: 'new' } as any);
    expect(result.version).toBe(3);
  });

  it('update keeps version when only published flag changes', async () => {
    prisma.legalPage.findUnique.mockResolvedValue({
      id: 'p1',
      version: 2,
      content: 'old',
    });
    prisma.legalPage.update.mockImplementation(({ data }) => ({
      id: 'p1',
      ...data,
    }));
    const result = await service.update('p1', { published: false } as any);
    expect(result.version).toBeUndefined();
  });

  it('remove throws NotFound for missing pages', async () => {
    prisma.legalPage.findUnique.mockResolvedValue(null);
    await expect(service.remove('missing')).rejects.toThrow(NotFoundException);
  });
});
