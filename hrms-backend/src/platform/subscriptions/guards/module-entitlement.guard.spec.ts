import {
  ModuleEntitlementGuard,
  REQUIRED_PLAN_MODULE_KEY,
} from './module-entitlement.guard';
import { ForbiddenException, HttpException } from '@nestjs/common';

describe('ModuleEntitlementGuard', () => {
  let guard: ModuleEntitlementGuard;
  let reflector: any;
  let prisma: any;
  let jwt: any;

  beforeEach(() => {
    jwt = {
      verifyAsync: jest
        .fn()
        .mockResolvedValue({ sub: 'user-1', companyId: 'comp-1', portal: 'EMPLOYEE' }),
    };
    reflector = {
      getAllAndOverride: jest.fn(),
    };
    prisma = {
      organizationFeatureOverride: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockReturnValue([]),
      },
      subscription: {
        findUnique: jest.fn(),
      },
      company: {
        findUnique: jest.fn(),
      },
    };
    guard = new ModuleEntitlementGuard(reflector, prisma, jwt);
  });

  const createMockContext = (user: any) => {
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({
          user,
          originalUrl: '/payroll/periods',
          headers: { authorization: 'Bearer test-token' },
        }),
      }),
    } as any;
  };

  it('should allow access if no plan module is required', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === REQUIRED_PLAN_MODULE_KEY ? null : undefined,
    );
    const context = createMockContext({ companyId: 'comp-1' });
    const allowed = await guard.canActivate(context);
    expect(allowed).toBe(true);
  });

  it('should allow access if user is a Platform Super Admin', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === REQUIRED_PLAN_MODULE_KEY ? 'payroll' : undefined,
    );
    const context = createMockContext({ isPlatform: true });
    const allowed = await guard.canActivate(context);
    expect(allowed).toBe(true);
  });

  it('should allow access if tenant has an active plan with the module enabled', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === REQUIRED_PLAN_MODULE_KEY ? 'payroll' : undefined,
    );
    prisma.organizationFeatureOverride.findMany.mockResolvedValue([]);
    prisma.subscription.findUnique.mockResolvedValue({
      plan: {
        name: 'Pro Tier',
        entitlements: [{ moduleKey: 'payroll', isEnabled: true }],
      },
    });

    const context = createMockContext({ companyId: 'comp-1' });
    const allowed = await guard.canActivate(context);
    expect(allowed).toBe(true);
  });

  it('should throw ForbiddenException if tenant active plan has the module disabled', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === REQUIRED_PLAN_MODULE_KEY ? 'recruitment' : undefined,
    );
    prisma.organizationFeatureOverride.findMany.mockResolvedValue([]);
    prisma.subscription.findUnique.mockResolvedValue({
      plan: {
        name: 'Starter Tier',
        entitlements: [{ moduleKey: 'recruitment', isEnabled: false }],
      },
    });

    const context = createMockContext({ companyId: 'comp-1' });
    await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
    try {
      await guard.canActivate(context);
    } catch (e: any) {
      expect(e.response?.error).toBe('MODULE_NOT_INCLUDED');
      expect(e.response?.statusCode).toBe(403);
    }
  });

  it('should prioritize organization feature override over plan entitlement', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === REQUIRED_PLAN_MODULE_KEY ? 'payroll' : undefined,
    );
    // Plan has payroll enabled, but company override explicitly disabled it!
    prisma.subscription.findUnique.mockResolvedValue({
      plan: {
        name: 'Pro Tier',
        code: 'PRO',
        monthlyPrice: 499,
        entitlements: [{ moduleKey: 'payroll', isEnabled: true }],
      },
    });
    prisma.organizationFeatureOverride.findMany.mockResolvedValue([
      { moduleKey: 'payroll', isEnabled: false },
    ]);

    const context = createMockContext({ companyId: 'comp-1' });
    await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
    try {
      await guard.canActivate(context);
    } catch (e: any) {
      expect(e.response?.error).toBe('MODULE_NOT_INCLUDED');
    }
  });
});
