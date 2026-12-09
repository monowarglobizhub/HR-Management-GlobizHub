import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InsuranceService } from './insurance.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * In-memory mock of the enrollment table mimicking the Prisma filters used
 * by InsuranceService (status equality, employeeId, startDate lt, endDate
 * gte-or-null overlap).
 */
function makeEnrollmentMock(rows: any[]) {
  return jest.fn(({ where }: any) => {
    let result = [...rows];
    if (where?.status) {
      result = result.filter((r) => r.status === where.status);
    }
    if (where?.employeeId) {
      result = result.filter((r) => r.employeeId === where.employeeId);
    }
    if (where?.companyId) {
      result = result.filter((r) => r.companyId === where.companyId);
    }
    if (where?.startDate?.lt) {
      result = result.filter((r) => r.startDate < where.startDate.lt);
    }
    if (where?.OR) {
      result = result.filter((r) =>
        where.OR.some((cond: any) => {
          if (cond.endDate === null) return r.endDate === null;
          if (cond.endDate?.gte) return r.endDate && r.endDate >= cond.endDate.gte;
          return false;
        }),
      );
    }
    return Promise.resolve(result);
  });
}

describe('InsuranceService', () => {
  let service: InsuranceService;
  let prisma: any;

  const scheme80c = {
    id: 'scheme-80c',
    companyId: 'c1',
    name: 'LIC Jeevan Anand',
    schemeType: 'LIC',
    provider: 'LIC',
    taxSection: '80C',
    defaultPremium: 1500,
    description: null,
    active: true,
  };
  const scheme80d = {
    id: 'scheme-80d',
    companyId: 'c1',
    name: 'Star Health Family',
    schemeType: 'HEALTH',
    provider: 'Star Health',
    taxSection: '80D',
    defaultPremium: 800,
    description: null,
    active: true,
  };

  // APRIL 2026 window: 2026-04-01 .. 2026-05-01
  const d = (iso: string) => new Date(iso);
  const overlappingRows = [
    {
      id: 'enr-1',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80c',
      scheme: scheme80c,
      policyNumber: 'LIC-111',
      monthlyPremium: 1500,
      startDate: d('2026-01-01'),
      endDate: null,
      status: 'ACTIVE',
      createdAt: d('2026-01-01'),
    },
    {
      id: 'enr-2',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80d',
      scheme: scheme80d,
      policyNumber: null,
      monthlyPremium: 800,
      startDate: d('2026-04-15'),
      endDate: null,
      status: 'ACTIVE',
      createdAt: d('2026-04-15'),
    },
    {
      id: 'enr-3',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80c',
      scheme: { ...scheme80c, id: 'scheme-80c-2', name: 'PPF-style plan' },
      policyNumber: 'LIC-222',
      monthlyPremium: 2500,
      startDate: d('2026-03-01'),
      endDate: d('2026-04-10'), // ends inside April → still counts for April
      status: 'ACTIVE',
      createdAt: d('2026-03-01'),
    },
    {
      id: 'enr-4',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80d',
      scheme: scheme80d,
      policyNumber: 'OLD-1',
      monthlyPremium: 999,
      startDate: d('2026-02-01'),
      endDate: d('2026-03-31'), // ended before April → excluded
      status: 'ACTIVE',
      createdAt: d('2026-02-01'),
    },
    {
      id: 'enr-5',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80c',
      scheme: scheme80c,
      policyNumber: 'FUTURE',
      monthlyPremium: 700,
      startDate: d('2026-05-01'), // starts next month → excluded
      endDate: null,
      status: 'ACTIVE',
      createdAt: d('2026-04-20'),
    },
    {
      id: 'enr-6',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80d',
      scheme: scheme80d,
      policyNumber: 'PEND-1',
      monthlyPremium: 600,
      startDate: d('2026-04-01'),
      endDate: null,
      status: 'REQUESTED', // not approved yet → excluded
      createdAt: d('2026-04-01'),
    },
    {
      id: 'enr-7',
      companyId: 'c1',
      employeeId: 'emp-1',
      schemeId: 'scheme-80c',
      scheme: scheme80c,
      policyNumber: 'DEAD-1',
      monthlyPremium: 500,
      startDate: d('2026-04-01'),
      endDate: null,
      status: 'CANCELLED', // cancelled → excluded
      createdAt: d('2026-04-02'),
    },
  ];

  beforeEach(() => {
    prisma = {
      employee: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'emp-1', companyId: 'c1' }),
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'emp-1', companyId: 'c1' }),
      },
      insuranceScheme: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      employeeInsurance: {
        findMany: makeEnrollmentMock(overlappingRows),
        findFirst: jest.fn(),
        create: jest.fn(({ data }: any) =>
          Promise.resolve({ id: 'enr-new', ...data }),
        ),
        update: jest.fn(({ data, where }: any) =>
          Promise.resolve({ id: where.id, ...data }),
        ),
      },
    };
    service = new InsuranceService(prisma as unknown as PrismaService);
  });

  // ─────────────────────────────────────────────────────────────
  // Payroll integration contract
  // ─────────────────────────────────────────────────────────────

  describe('getEmployeeMonthlyPremiums (payroll contract)', () => {
    it('sums ACTIVE enrollments overlapping the month with per-item tax sections', async () => {
      const result = await service.getEmployeeMonthlyPremiums(
        'c1',
        'emp-1',
        4,
        2026,
      );

      expect(result.items).toHaveLength(3);
      expect(result.items.map((i) => i.schemeId)).toEqual([
        'scheme-80c',
        'scheme-80d',
        'scheme-80c-2',
      ]);
      expect(result.total).toBe(4800);

      const lic = result.items.find((i) => i.schemeId === 'scheme-80c')!;
      expect(lic).toEqual({
        schemeId: 'scheme-80c',
        schemeName: 'LIC Jeevan Anand',
        schemeType: 'LIC',
        policyNumber: 'LIC-111',
        monthlyPremium: 1500,
        taxSection: '80C',
      });
      const health = result.items.find((i) => i.schemeId === 'scheme-80d')!;
      expect(health.taxSection).toBe('80D');
    });

    it('rejects invalid month/year', async () => {
      await expect(
        service.getEmployeeMonthlyPremiums('c1', 'emp-1', 13, 2026),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getEmployeeMonthlyPremiums('c1', 'emp-1', 0, 2026),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getEmployeeMonthlyPremiums('c1', 'emp-1', 4, 1899),
      ).rejects.toThrow(BadRequestException);
    });

    it('normalizes unknown tax sections to null', async () => {
      prisma.employeeInsurance.findMany = makeEnrollmentMock([
        {
          id: 'enr-x',
          companyId: 'c1',
          employeeId: 'emp-1',
          schemeId: 'scheme-x',
          scheme: { ...scheme80c, id: 'scheme-x', taxSection: 'XYZ' },
          policyNumber: null,
          monthlyPremium: 100.456,
          startDate: d('2026-04-01'),
          endDate: null,
          status: 'ACTIVE',
          createdAt: d('2026-04-01'),
        },
      ]);

      const result = await service.getEmployeeMonthlyPremiums(
        'c1',
        'emp-1',
        4,
        2026,
      );
      expect(result.items[0].taxSection).toBeNull();
      expect(result.items[0].monthlyPremium).toBe(100.46); // rounded to paise
      expect(result.total).toBe(100.46);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Employee self-service
  // ─────────────────────────────────────────────────────────────

  describe('requestEnrollment', () => {
    it('creates a REQUESTED enrollment using the scheme default premium', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue(scheme80c);
      const created = await service.requestEnrollment('emp-1', {
        schemeId: 'scheme-80c',
        policyNumber: 'LIC-999',
      });

      expect(prisma.employeeInsurance.create).toHaveBeenCalled();
      const data = prisma.employeeInsurance.create.mock.calls[0][0].data;
      expect(data.status).toBe('REQUESTED');
      expect(data.monthlyPremium).toBe(1500); // scheme defaultPremium
      expect(data.policyNumber).toBe('LIC-999');
      expect(created.status).toBe('REQUESTED');
    });

    it('prefers the employee-entered premium over the default', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue(scheme80c);
      await service.requestEnrollment('emp-1', {
        schemeId: 'scheme-80c',
        monthlyPremium: 2500,
      });
      const data = prisma.employeeInsurance.create.mock.calls[0][0].data;
      expect(data.monthlyPremium).toBe(2500);
    });

    it('rejects when no premium and no scheme default', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue({
        ...scheme80c,
        defaultPremium: null,
      });
      await expect(
        service.requestEnrollment('emp-1', { schemeId: 'scheme-80c' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects inactive schemes', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue({
        ...scheme80c,
        active: false,
      });
      await expect(
        service.requestEnrollment('emp-1', { schemeId: 'scheme-80c' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('translates a P2002 unique violation into a friendly 400', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue(scheme80c);
      prisma.employeeInsurance.create.mockRejectedValue({ code: 'P2002' });
      await expect(
        service.requestEnrollment('emp-1', { schemeId: 'scheme-80c' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('cancelOwnRequest', () => {
    it('cancels own pending (REQUESTED) enrollment', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue({
        id: 'enr-6',
        status: 'REQUESTED',
      });
      await service.cancelOwnRequest('emp-1', 'enr-6');
      const args = prisma.employeeInsurance.update.mock.calls[0][0];
      expect(args.where.id).toBe('enr-6');
      expect(args.data.status).toBe('CANCELLED');
      expect(args.data.endDate).toBeInstanceOf(Date);
    });

    it('refuses to cancel an ACTIVE policy (admin does that)', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue({
        id: 'enr-1',
        status: 'ACTIVE',
      });
      await expect(
        service.cancelOwnRequest('emp-1', 'enr-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('404s for a foreign enrollment id', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue(null);
      await expect(
        service.cancelOwnRequest('emp-1', 'missing'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('listMine', () => {
    it('returns own enrollments plus this month total and per-section totals', async () => {
      // Freeze "now" to April 2026 via the listMine call — the service uses
      // the real clock, so assert on shape + totals consistency instead of a
      // fixed month.
      prisma.employeeInsurance.findMany = makeEnrollmentMock(
        overlappingRows.filter((r) => r.id !== 'enr-4' && r.id !== 'enr-5'),
      );

      const result = await service.listMine('emp-1');

      expect(result.enrollments).toHaveLength(5);
      const first = result.enrollments[0];
      expect(first).toMatchObject({
        id: 'enr-1',
        schemeId: 'scheme-80c',
        schemeName: 'LIC Jeevan Anand',
        taxSection: '80C',
        status: 'ACTIVE',
      });
      // monthlyTotal matches the payroll contract for the same month
      const contract = await service.getEmployeeMonthlyPremiums(
        'c1',
        'emp-1',
        new Date().getUTCMonth() + 1,
        new Date().getUTCFullYear(),
      );
      expect(result.monthlyTotal).toBe(contract.total);
      // per-section totals only count tax-qualifying ACTIVE items
      const sum80c = contract.items
        .filter((i) => i.taxSection === '80C')
        .reduce((s, i) => s + i.monthlyPremium, 0);
      expect(result.taxSectionTotals['80C']).toBeCloseTo(sum80c, 2);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Admin surface
  // ─────────────────────────────────────────────────────────────

  describe('admin enrollments', () => {
    it('creates an ACTIVE enrollment for an employee directly', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue(scheme80c);
      const created = await service.createEnrollmentForEmployee('c1', {
        employeeId: 'emp-1',
        schemeId: 'scheme-80c',
        monthlyPremium: 1500,
        startDate: '2026-04-01T00:00:00.000Z',
      });

      const data = prisma.employeeInsurance.create.mock.calls[0][0].data;
      expect(data.status).toBe('ACTIVE');
      expect(data.companyId).toBe('c1');
      expect(created.status).toBe('ACTIVE');
    });

    it('rejects admin enrollment into an inactive scheme', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue({
        ...scheme80c,
        active: false,
      });
      await expect(
        service.createEnrollmentForEmployee('c1', {
          employeeId: 'emp-1',
          schemeId: 'scheme-80c',
          monthlyPremium: 1500,
          startDate: '2026-04-01T00:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('approves a REQUESTED enrollment → ACTIVE without touching dates', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue({
        id: 'enr-6',
        status: 'REQUESTED',
      });
      await service.updateEnrollment('c1', 'enr-6', { status: 'ACTIVE' });
      const args = prisma.employeeInsurance.update.mock.calls[0][0];
      expect(args.data.status).toBe('ACTIVE');
      expect(args.data.endDate).toBeUndefined();
    });

    it('cancels with an endDate defaulting to today', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue({
        id: 'enr-1',
        status: 'ACTIVE',
      });
      await service.updateEnrollment('c1', 'enr-1', { status: 'CANCELLED' });
      const args = prisma.employeeInsurance.update.mock.calls[0][0];
      expect(args.data.status).toBe('CANCELLED');
      expect(args.data.endDate).toBeInstanceOf(Date);
    });

    it('edits premium and policy number in the same call', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue({
        id: 'enr-1',
        status: 'ACTIVE',
      });
      await service.updateEnrollment('c1', 'enr-1', {
        monthlyPremium: 2200,
        policyNumber: 'LIC-111-REV',
      });
      const args = prisma.employeeInsurance.update.mock.calls[0][0];
      expect(args.data.monthlyPremium).toBe(2200);
      expect(args.data.policyNumber).toBe('LIC-111-REV');
    });

    it('refuses moving an enrollment back to REQUESTED', async () => {
      prisma.employeeInsurance.findFirst.mockResolvedValue({
        id: 'enr-1',
        status: 'ACTIVE',
      });
      await expect(
        service.updateEnrollment('c1', 'enr-1', { status: 'REQUESTED' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('deleteScheme', () => {
    it('soft-deactivates a scheme that has enrollments', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue({
        id: 'scheme-80c',
        companyId: 'c1',
        _count: { enrollments: 3 },
      });
      const result = await service.deleteScheme('c1', 'scheme-80c');
      expect(prisma.insuranceScheme.update).toHaveBeenCalledWith({
        where: { id: 'scheme-80c' },
        data: { active: false },
      });
      expect(prisma.insuranceScheme.delete).not.toHaveBeenCalled();
      expect(result).toEqual({
        success: true,
        deactivated: true,
        deleted: false,
      });
    });

    it('hard-deletes an unused scheme', async () => {
      prisma.insuranceScheme.findFirst.mockResolvedValue({
        id: 'scheme-80c',
        companyId: 'c1',
        _count: { enrollments: 0 },
      });
      const result = await service.deleteScheme('c1', 'scheme-80c');
      expect(prisma.insuranceScheme.delete).toHaveBeenCalledWith({
        where: { id: 'scheme-80c' },
      });
      expect(result.deleted).toBe(true);
    });
  });
});
