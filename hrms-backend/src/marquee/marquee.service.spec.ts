import { Test, TestingModule } from '@nestjs/testing';
import { MarqueeService } from './marquee.service';
import { PrismaService } from '../prisma/prisma.service';

describe('MarqueeService targeting', () => {
  let service: MarqueeService;
  let prisma: any;

  const me = {
    id: 'emp-1',
    companyId: 'c1',
    branchId: 'b1',
    departmentId: 'd1',
    role: 'EMPLOYEE',
    department: { branchId: null },
    customRole: null,
    designation: null,
  };

  beforeEach(async () => {
    prisma = {
      employee: { findUnique: jest.fn().mockResolvedValue(me) },
      marquee: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [MarqueeService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<MarqueeService>(MarqueeService);
  });

  describe('getForEmployee', () => {
    function rowsMock(orgRows: any[], platformRows: any[]) {
      return jest.fn((args: any) =>
        args.where.scope === 'PLATFORM'
          ? Promise.resolve(platformRows)
          : Promise.resolve(orgRows),
      );
    }

    it('always includes PLATFORM rows and audience-matched ORG rows', async () => {
      const platformRow = {
        id: 'p1',
        text: 'Platform maintenance',
        tone: 'info',
        url: 'https://status.example.com',
        scope: 'PLATFORM',
        branchIds: [],
        departmentIds: [],
        roleNames: [],
      };
      const matchedOrgRow = {
        id: 'o1',
        text: 'Town hall on Friday',
        tone: 'success',
        url: null,
        scope: 'ORG',
        branchIds: ['b1'],
        departmentIds: [],
        roleNames: [],
      };
      const unmatchedOrgRow = {
        id: 'o2',
        text: 'Branch B2 only',
        tone: 'warning',
        url: null,
        scope: 'ORG',
        branchIds: ['b2'],
        departmentIds: [],
        roleNames: [],
      };
      const roleMatchedOrgRow = {
        id: 'o3',
        text: 'Employees only',
        tone: 'info',
        url: null,
        scope: 'ORG',
        branchIds: [],
        departmentIds: [],
        roleNames: ['Employee'],
      };
      const roleUnmatchedOrgRow = {
        id: 'o4',
        text: 'HR only',
        tone: 'info',
        url: null,
        scope: 'ORG',
        branchIds: [],
        departmentIds: [],
        roleNames: ['HR Head'],
      };

      prisma.marquee.findMany = rowsMock(
        [matchedOrgRow, unmatchedOrgRow, roleMatchedOrgRow, roleUnmatchedOrgRow],
        [platformRow],
      );

      const { items } = await service.getForEmployee('emp-1');
      const ids = items.map((i) => i.id);

      expect(ids).toContain('p1'); // platform always included
      expect(ids).toContain('o1'); // my branch
      expect(ids).toContain('o3'); // role "Employee" matches role EMPLOYEE
      expect(ids).not.toContain('o2'); // other branch
      expect(ids).not.toContain('o4'); // other role

      // Public shape only
      expect(items[0]).toEqual({
        id: 'p1',
        text: 'Platform maintenance',
        tone: 'info',
        url: 'https://status.example.com',
      });
    });

    it('matches ORG rows with an empty audience for everyone and dedupes by id', async () => {
      const everyone = {
        id: 'o1',
        text: 'All hands',
        tone: null,
        url: null,
        scope: 'ORG',
        branchIds: [],
        departmentIds: [],
        roleNames: [],
      };
      const platformSameId = {
        id: 'o1', // pathological duplicate id
        text: 'dup',
        tone: null,
        url: null,
        scope: 'PLATFORM',
        branchIds: [],
        departmentIds: [],
        roleNames: [],
      };
      prisma.marquee.findMany = rowsMock([everyone], [platformSameId]);

      const { items } = await service.getForEmployee('emp-1');
      expect(items).toHaveLength(1);
      expect(items[0].text).toBe('dup'); // platform listed first, duplicate dropped
    });
  });

  describe('org admin ownership guards', () => {
    it('refuses to update or delete another org / PLATFORM rows', async () => {
      prisma.marquee.findFirst.mockResolvedValue(null);

      await expect(
        service.updateOrg('c1', 'x', { enabled: false }),
      ).rejects.toThrow('Marquee item not found in your workspace');
      await expect(service.deleteOrg('c1', 'x')).rejects.toThrow(
        'Marquee item not found in your workspace',
      );
    });

    it('creates ORG rows scoped to the company with empty-audience defaults', async () => {
      prisma.marquee.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'new', ...data }),
      );

      const row = await service.createOrg('c1', { text: 'Hello' });
      expect(row.companyId).toBe('c1');
      expect(row.scope).toBe('ORG');
      expect(row.branchIds).toEqual([]);
      expect(row.departmentIds).toEqual([]);
      expect(row.roleNames).toEqual([]);
      expect(row.enabled).toBe(true);
    });
  });

  describe('platform surface', () => {
    it('creates PLATFORM rows with null companyId (pushed to ALL orgs)', async () => {
      prisma.marquee.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'p9', ...data }),
      );

      const row = await service.createPlatform({ text: 'Global notice' });
      expect(row.companyId).toBeNull();
      expect(row.scope).toBe('PLATFORM');
    });

    it('refuses to update/delete PLATFORM rows that do not exist or are ORG rows', async () => {
      prisma.marquee.findFirst.mockResolvedValue(null);
      await expect(service.updatePlatform('x', { enabled: false })).rejects.toThrow(
        'Platform marquee item not found',
      );
      await expect(service.deletePlatform('x')).rejects.toThrow(
        'Platform marquee item not found',
      );
    });
  });
});
