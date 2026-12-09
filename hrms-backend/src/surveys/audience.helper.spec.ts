import { buildEmployeeAudienceWhere, audienceMatchesEmployee } from './audience.helper';

const baseContext = {
  branchId: 'b1',
  departmentId: 'd1',
  role: 'EMPLOYEE',
  department: { branchId: null },
  customRole: null,
  designation: null,
};

describe('audience helper (shared by Surveys + Marquee)', () => {
  describe('audienceMatchesEmployee', () => {
    it('matches everyone when the audience is null / empty', () => {
      expect(audienceMatchesEmployee(null, baseContext)).toBe(true);
      expect(
        audienceMatchesEmployee({ branchIds: [], departmentIds: [], roleNames: [] }, baseContext),
      ).toBe(true);
      expect(audienceMatchesEmployee({}, baseContext)).toBe(true);
    });

    it('matches on branch, including the department-branch fallback', () => {
      expect(
        audienceMatchesEmployee({ branchIds: ['b1'] }, baseContext),
      ).toBe(true);
      expect(
        audienceMatchesEmployee({ branchIds: ['b2'] }, baseContext),
      ).toBe(false);

      const noDirectBranch = { ...baseContext, branchId: null, department: { branchId: 'b9' } };
      expect(audienceMatchesEmployee({ branchIds: ['b9'] }, noDirectBranch)).toBe(true);
      expect(audienceMatchesEmployee({ branchIds: ['b1'] }, noDirectBranch)).toBe(false);
    });

    it('matches on department', () => {
      expect(
        audienceMatchesEmployee({ departmentIds: ['d1'] }, baseContext),
      ).toBe(true);
      expect(
        audienceMatchesEmployee({ departmentIds: ['d2'] }, baseContext),
      ).toBe(false);
      expect(
        audienceMatchesEmployee({ departmentIds: ['d1'] }, { ...baseContext, departmentId: null }),
      ).toBe(false);
    });

    it('matches fixed roles case/separator-insensitively', () => {
      expect(audienceMatchesEmployee({ roleNames: ['EMPLOYEE'] }, baseContext)).toBe(true);
      expect(audienceMatchesEmployee({ roleNames: ['Employee'] }, baseContext)).toBe(true);

      const manager = { ...baseContext, role: 'MANAGER' };
      expect(audienceMatchesEmployee({ roleNames: ['Hr Head'] }, manager)).toBe(false);
      const hrHead = { ...baseContext, role: 'HR_HEAD' };
      expect(audienceMatchesEmployee({ roleNames: ['hr head'] }, hrHead)).toBe(true);
      expect(audienceMatchesEmployee({ roleNames: ['HR_HEAD'] }, hrHead)).toBe(true);
    });

    it('matches custom roles and designations by name', () => {
      const custom = {
        ...baseContext,
        role: 'EMPLOYEE',
        customRole: { name: 'Site Supervisor' },
      };
      expect(audienceMatchesEmployee({ roleNames: ['Site Supervisor'] }, custom)).toBe(true);
      expect(audienceMatchesEmployee({ roleNames: ['site supervisor'] }, custom)).toBe(true);

      const designated = {
        ...baseContext,
        role: 'EMPLOYEE',
        designation: { name: 'Nurse' },
      };
      expect(audienceMatchesEmployee({ roleNames: ['Nurse'] }, designated)).toBe(true);
      expect(audienceMatchesEmployee({ roleNames: ['Doctor'] }, designated)).toBe(false);
    });

    it('combines branch + department + role with AND semantics', () => {
      const audience = { branchIds: ['b1'], departmentIds: ['d1'], roleNames: ['EMPLOYEE'] };
      expect(audienceMatchesEmployee(audience, baseContext)).toBe(true);
      expect(
        audienceMatchesEmployee({ ...audience, branchIds: ['b2'] }, baseContext),
      ).toBe(false);
    });
  });

  describe('buildEmployeeAudienceWhere', () => {
    it('produces an empty filter for everyone', () => {
      expect(buildEmployeeAudienceWhere(null)).toEqual({});
      expect(buildEmployeeAudienceWhere({})).toEqual({});
    });

    it('filters by direct branch and department-branch fallback', () => {
      const where = buildEmployeeAudienceWhere({ branchIds: ['b1'] }) as any;
      expect(where).toBeDefined();
      const ands = Array.isArray(where.AND) ? where.AND : [where.AND];
      const orBlock = ands.find((c: any) => c.OR);
      expect(orBlock).toBeDefined();
      expect(orBlock.OR).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ branchId: { in: ['b1'] } }),
          expect.objectContaining({
            department: { branchId: { in: ['b1'] } },
          }),
        ]),
      );
    });

    it('filters by department id', () => {
      const where = buildEmployeeAudienceWhere({ departmentIds: ['d1'] }) as any;
      expect(where.departmentId).toEqual({ in: ['d1'] });
    });

    it('filters by fixed role and free-text role names', () => {
      const where = buildEmployeeAudienceWhere({
        roleNames: ['MANAGER', 'Site Supervisor'],
      }) as any;
      const ands = Array.isArray(where.AND) ? where.AND : [where.AND];
      const orBlock = ands.find((c: any) => c.OR);
      expect(orBlock).toBeDefined();
      expect(orBlock.OR).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: { in: ['MANAGER'] } }),
          expect.objectContaining({
            customRole: { name: { in: ['Site Supervisor'], mode: 'insensitive' } },
          }),
          expect.objectContaining({
            designation: { name: { in: ['Site Supervisor'], mode: 'insensitive' } },
          }),
        ]),
      );
    });
  });
});
