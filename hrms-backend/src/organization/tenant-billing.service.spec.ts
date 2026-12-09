import { TenantBillingService } from './tenant-billing.service';

// tenant-billing.service pulls in the GST tax-invoice PDF chain (pdfkit →
// fontkit, ESM-only) that jest cannot require here. These modules are not
// under test — stub them so the import chain never loads pdfkit.
jest.mock('../common/pdf/tax-invoice-pdf', () => ({
  renderTaxInvoicePdf: jest.fn(),
}));
jest.mock('../common/pdf/pdf.util', () => ({
  loadLogoBuffer: jest.fn(),
  loadGlobizhrLogo: jest.fn(),
}));

/**
 * Focused coverage for the additive upgrade-prompt fields of
 * GET /organization/subscription/modules (getCompanyModules):
 * `planTiers` (full ordered ladder) and `nextPlan` (next tier + unlocks).
 * All of it is derived deterministically from TIER_DEFAULT_MODULES.
 */

const LADDER_ROWS = [
  { code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0 },
  { code: 'PLAN_STARTER', name: 'Pay As You Grow', monthlyPrice: 49 },
  { code: 'PLAN_PRO', name: 'Professional Tier', monthlyPrice: 4999 },
  { code: 'PLAN_ENTERPRISE', name: 'Enterprise Tier', monthlyPrice: 14999 },
];

describe('TenantBillingService — getCompanyModules upgrade details', () => {
  let service: TenantBillingService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      subscription: { findUnique: jest.fn() },
      organizationFeatureOverride: { findMany: jest.fn().mockResolvedValue([]) },
      platformPlan: { findMany: jest.fn().mockResolvedValue(LADDER_ROWS) },
    };
    service = new TenantBillingService(
      prisma,
      null as any,
      null as any,
      null as any,
      null as any,
    );
  });

  const withPlan = (plan: any, entitlements: any[] = []) => {
    prisma.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      freemiumEndsAt: null,
      plan: plan ? { ...plan, entitlements } : null,
    });
  };

  it('returns the full ordered planTiers ladder with prices from the plan rows', async () => {
    withPlan({ id: 'p1', code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0 });
    const res = await service.getCompanyModules('comp-1');

    expect(res.planTiers).toEqual([
      { code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0, isPaid: false },
      {
        code: 'PLAN_STARTER',
        name: 'Pay As You Grow',
        monthlyPrice: 49,
        isPaid: true,
      },
      {
        code: 'PLAN_PRO',
        name: 'Professional Tier',
        monthlyPrice: 4999,
        isPaid: true,
      },
      {
        code: 'PLAN_ENTERPRISE',
        name: 'Enterprise Tier',
        monthlyPrice: 14999,
        isPaid: true,
      },
    ]);
  });

  it('returns a STARTER nextPlan for PLAN_FREE with the non-AI tier unlocks, sorted by group then name', async () => {
    withPlan({ id: 'p1', code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0 });
    const res = await service.getCompanyModules('comp-1');

    expect(res.nextPlan).toMatchObject({
      code: 'PLAN_STARTER',
      name: 'Pay As You Grow',
      monthlyPrice: 49,
      isPaid: true,
    });
    expect(res.nextPlan!.unlocks.map((u: any) => u.key)).toEqual([
      // communicate
      'onboarding',
      'surveys',
      'messages',
      'recruitment',
      // operations
      'assets',
      'documents',
      'documents_admin',
      'outsource',
      'tasks',
      // payroll
      'expenses',
      'loans',
      'payslips',
      'payroll_console',
      'payroll',
      'salary_templates',
      // performance
      'performance_monthly',
      'appraisal',
      // talent
      'training',
    ]);
    const keys = res.nextPlan!.unlocks.map((u: any) => u.key);
    expect(keys).not.toContain('ai_studio'); // PRO-tier unlock only
    expect(keys).not.toContain('ocr_assistant');
    expect(keys).not.toContain('billing'); // alwaysOn — never plan-gated
    expect(keys).not.toContain('settings'); // alwaysOn — never plan-gated
    expect(keys).not.toContain('reports'); // already in the freemium tier set
  });

  it('returns a PRO nextPlan for PLAN_STARTER unlocking the AI modules', async () => {
    withPlan({
      id: 'p2',
      code: 'PLAN_STARTER',
      name: 'Pay As You Grow',
      monthlyPrice: 49,
    });
    const res = await service.getCompanyModules('comp-1');

    expect(res.nextPlan).toEqual({
      code: 'PLAN_PRO',
      name: 'Professional Tier',
      monthlyPrice: 4999,
      isPaid: true,
      unlocks: [
        { key: 'ai_studio', name: 'AI Studio' },
        { key: 'ocr_assistant', name: 'OCR Assistant' },
      ],
    });
  });

  it('returns the ENTERPRISE tier with empty unlocks for PLAN_PRO', async () => {
    withPlan({
      id: 'p3',
      code: 'PLAN_PRO',
      name: 'Professional Tier',
      monthlyPrice: 4999,
    });
    const res = await service.getCompanyModules('comp-1');

    expect(res.nextPlan).toEqual({
      code: 'PLAN_ENTERPRISE',
      name: 'Enterprise Tier',
      monthlyPrice: 14999,
      isPaid: true,
      unlocks: [],
    });
  });

  it('returns null nextPlan at the ladder top (PLAN_ENTERPRISE) and on structural PLAN_TRIAL', async () => {
    withPlan({
      id: 'p4',
      code: 'PLAN_ENTERPRISE',
      name: 'Enterprise Tier',
      monthlyPrice: 14999,
    });
    expect((await service.getCompanyModules('comp-1')).nextPlan).toBeNull();

    withPlan({ id: 'p5', code: 'PLAN_TRIAL', name: 'Trial', monthlyPrice: 0 });
    expect((await service.getCompanyModules('comp-1')).nextPlan).toBeNull();
  });

  it('returns null nextPlan when there is no plan, but still returns the ladder', async () => {
    prisma.subscription.findUnique.mockResolvedValue(null);
    const res = await service.getCompanyModules('comp-1');

    expect(res.plan).toBeNull();
    expect(res.nextPlan).toBeNull();
    expect(res.planTiers).toHaveLength(4);
  });

  it('keeps every pre-existing field of the response byte-compatible', async () => {
    withPlan(
      { id: 'p1', code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0 },
      [{ moduleKey: 'employees', isEnabled: true }],
    );
    const res = await service.getCompanyModules('comp-1');

    // Original field set (superset check — new fields may follow).
    expect(Object.keys(res)).toEqual(
      expect.arrayContaining([
        'plan',
        'subscriptionStatus',
        'freemiumEndsAt',
        'freemiumActive',
        'modules',
        'registry',
      ]),
    );
    expect(res.plan).toMatchObject({
      id: 'p1',
      code: 'PLAN_FREE',
      name: 'Freemium',
      monthlyPrice: 0,
      isPaid: false,
    });
    expect(res.subscriptionStatus).toBe('ACTIVE');
    expect(res.freemiumEndsAt).toBeNull();
    expect(res.freemiumActive).toBe(false);
    expect(res.modules).toEqual(
      expect.arrayContaining([{ key: 'employees', enabled: true }]),
    );
    expect(Array.isArray(res.registry)).toBe(true);
    expect(res.registry.length).toBeGreaterThan(0);
  });

  it('skips ladder tiers that are not provisioned in the environment', async () => {
    prisma.platformPlan.findMany.mockResolvedValue([
      { code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0 },
      { code: 'PLAN_ENTERPRISE', name: 'Enterprise Tier', monthlyPrice: 14999 },
    ]);
    withPlan({
      id: 'p2',
      code: 'PLAN_STARTER',
      name: 'Pay As You Grow',
      monthlyPrice: 49,
    });
    const res = await service.getCompanyModules('comp-1');

    // Only provisioned ladder rows are listed, still in ladder order.
    expect(res.planTiers).toEqual([
      { code: 'PLAN_FREE', name: 'Freemium', monthlyPrice: 0, isPaid: false },
      {
        code: 'PLAN_ENTERPRISE',
        name: 'Enterprise Tier',
        monthlyPrice: 14999,
        isPaid: true,
      },
    ]);
    // Ladder-next tier is PRO, which has no provisioned row → null.
    expect(res.nextPlan).toBeNull();
  });
});
