import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminCreateEnrollmentDto,
  CreateInsuranceSchemeDto,
  SelfRequestEnrollmentDto,
  UpdateEnrollmentDto,
  UpdateInsuranceSchemeDto,
} from './dto/insurance.dto';

/** Monthly premium item — part of the payroll integration contract. */
export interface EmployeeMonthlyPremiumItem {
  schemeId: string;
  schemeName: string;
  schemeType: string;
  policyNumber: string | null;
  monthlyPremium: number;
  taxSection: '80C' | '80D' | null;
}

export interface EmployeeMonthlyPremiums {
  total: number;
  items: EmployeeMonthlyPremiumItem[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** First millisecond of `month` (1-12) in `year`, UTC. */
function monthStartUtc(month: number, year: number): Date {
  return new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
}

/** First millisecond of the FOLLOWING month, UTC (exclusive upper bound). */
function monthEndUtc(month: number, year: number): Date {
  return new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
}

@Injectable()
export class InsuranceService {
  constructor(private prisma: PrismaService) {}

  // ─────────────────────────────────────────────────────────────
  // Admin surface — scheme catalog
  // ─────────────────────────────────────────────────────────────

  async listSchemes(companyId: string) {
    const schemes = await this.prisma.insuranceScheme.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
      },
    });

    return schemes.map((scheme) => ({
      id: scheme.id,
      name: scheme.name,
      schemeType: scheme.schemeType,
      provider: scheme.provider,
      taxSection: scheme.taxSection,
      defaultPremium: scheme.defaultPremium,
      description: scheme.description,
      active: scheme.active,
      createdAt: scheme.createdAt,
      activeEnrollments: scheme._count.enrollments,
    }));
  }

  async createScheme(companyId: string, dto: CreateInsuranceSchemeDto) {
    return this.prisma.insuranceScheme.create({
      data: {
        companyId,
        name: dto.name.trim(),
        schemeType: dto.schemeType ?? 'OTHER',
        provider: dto.provider ?? null,
        taxSection: dto.taxSection ?? null,
        defaultPremium: dto.defaultPremium ?? null,
        description: dto.description ?? null,
        active: true,
      },
    });
  }

  async updateScheme(
    companyId: string,
    id: string,
    dto: UpdateInsuranceSchemeDto,
  ) {
    const scheme = await this.prisma.insuranceScheme.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!scheme) {
      throw new NotFoundException('Insurance scheme not found');
    }

    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.schemeType !== undefined) data.schemeType = dto.schemeType;
    if (dto.provider !== undefined) data.provider = dto.provider;
    if (dto.taxSection !== undefined) data.taxSection = dto.taxSection;
    if (dto.defaultPremium !== undefined)
      data.defaultPremium = dto.defaultPremium;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.active !== undefined) data.active = dto.active;

    return this.prisma.insuranceScheme.update({ where: { id }, data });
  }

  /**
   * Soft delete: schemes that already have enrollments are deactivated
   * (active = false) so history keeps its references; unused schemes are
   * removed outright.
   */
  async deleteScheme(companyId: string, id: string) {
    const scheme = await this.prisma.insuranceScheme.findFirst({
      where: { id, companyId },
      include: { _count: { select: { enrollments: true } } },
    });
    if (!scheme) {
      throw new NotFoundException('Insurance scheme not found');
    }

    if (scheme._count.enrollments > 0) {
      await this.prisma.insuranceScheme.update({
        where: { id },
        data: { active: false },
      });
      return { success: true, deactivated: true, deleted: false };
    }

    await this.prisma.insuranceScheme.delete({ where: { id } });
    return { success: true, deactivated: false, deleted: true };
  }

  // ─────────────────────────────────────────────────────────────
  // Admin surface — enrollments
  // ─────────────────────────────────────────────────────────────

  /**
   * List enrollments, optionally filtered to those overlapping a month
   * (month+year) and/or a status. Overlap = ACTIVE enrollment that covers at
   * least one day of the requested month.
   */
  async listEnrollments(
    companyId: string,
    opts: { month?: number; year?: number; status?: string } = {},
  ) {
    const where: Record<string, unknown> = { companyId };
    if (opts.status) {
      where.status = opts.status;
    }
    if (opts.month && opts.year) {
      const monthStart = monthStartUtc(opts.month, opts.year);
      const monthEnd = monthEndUtc(opts.month, opts.year);
      where.startDate = { lt: monthEnd };
      where.OR = [{ endDate: null }, { endDate: { gte: monthStart } }];
    }

    const rows = await this.prisma.employeeInsurance.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
          },
        },
        scheme: {
          select: {
            id: true,
            name: true,
            schemeType: true,
            taxSection: true,
            provider: true,
          },
        },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      employee: row.employee,
      scheme: {
        id: row.scheme.id,
        name: row.scheme.name,
        schemeType: row.scheme.schemeType,
        provider: row.scheme.provider,
      },
      taxSection: this.normalizeTaxSection(row.scheme.taxSection),
      policyNumber: row.policyNumber,
      monthlyPremium: row.monthlyPremium,
      startDate: row.startDate,
      endDate: row.endDate,
      status: row.status,
      createdAt: row.createdAt,
    }));
  }

  /** Admin adds an enrollment for an employee directly as ACTIVE. */
  async createEnrollmentForEmployee(
    companyId: string,
    dto: AdminCreateEnrollmentDto,
  ) {
    const [employee, scheme] = await Promise.all([
      this.prisma.employee.findFirst({
        where: { id: dto.employeeId, companyId },
        select: { id: true },
      }),
      this.prisma.insuranceScheme.findFirst({
        where: { id: dto.schemeId, companyId },
        select: { id: true, active: true, name: true },
      }),
    ]);
    if (!employee) {
      throw new NotFoundException('Employee not found in your workspace');
    }
    if (!scheme) {
      throw new NotFoundException('Insurance scheme not found');
    }
    if (!scheme.active) {
      throw new BadRequestException(
        `"${scheme.name}" is no longer active and cannot accept new enrollments`,
      );
    }

    const startDate = new Date(dto.startDate);
    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Invalid startDate');
    }

    try {
      return await this.prisma.employeeInsurance.create({
        data: {
          companyId,
          employeeId: dto.employeeId,
          schemeId: dto.schemeId,
          policyNumber: dto.policyNumber ?? null,
          monthlyPremium: dto.monthlyPremium,
          startDate,
          endDate: dto.endDate ? new Date(dto.endDate) : null,
          status: 'ACTIVE',
        },
        include: { scheme: { select: { id: true, name: true } } },
      });
    } catch (error) {
      throw this.mapUniqueViolation(error, 'Enrollment already exists');
    }
  }

  /**
   * Admin update: approve (REQUESTED -> ACTIVE), cancel (-> CANCELLED with
   * endDate defaulting to today) or edit premium / policy / dates.
   */
  async updateEnrollment(
    companyId: string,
    id: string,
    dto: UpdateEnrollmentDto,
  ) {
    const enrollment = await this.prisma.employeeInsurance.findFirst({
      where: { id, companyId },
      select: { id: true, status: true },
    });
    if (!enrollment) {
      throw new NotFoundException('Enrollment not found');
    }

    const data: Record<string, unknown> = {};
    if (dto.monthlyPremium !== undefined)
      data.monthlyPremium = dto.monthlyPremium;
    if (dto.policyNumber !== undefined) data.policyNumber = dto.policyNumber;
    if (dto.startDate !== undefined) {
      const startDate = new Date(dto.startDate);
      if (Number.isNaN(startDate.getTime())) {
        throw new BadRequestException('Invalid startDate');
      }
      data.startDate = startDate;
    }
    if (dto.endDate !== undefined) {
      data.endDate = dto.endDate ? new Date(dto.endDate) : null;
    }

    if (dto.status !== undefined) {
      if (dto.status === 'REQUESTED') {
        throw new BadRequestException(
          'An enrollment cannot be moved back to REQUESTED',
        );
      }
      if (dto.status === 'ACTIVE' && enrollment.status === 'CANCELLED') {
        throw new BadRequestException(
          'A cancelled enrollment cannot be re-approved',
        );
      }
      data.status = dto.status;
      if (dto.status === 'CANCELLED' && dto.endDate === undefined) {
        data.endDate = new Date();
      }
    }

    return this.prisma.employeeInsurance.update({
      where: { id },
      data,
      include: { scheme: { select: { id: true, name: true } } },
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Employee self-service surface
  // ─────────────────────────────────────────────────────────────

  /**
   * Own enrollments + this month's ACTIVE premium total + per-item tax
   * section. Response shape consumed by the frontend:
   * {
   *   enrollments: [{ id, schemeId, schemeName, schemeType, provider,
   *                   policyNumber, monthlyPremium, startDate, endDate,
   *                   status, taxSection, createdAt }],
   *   monthlyTotal: number,
   *   taxSectionTotals: { '80C': number, '80D': number }
   * }
   */
  async listMine(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, companyId: true },
    });
    if (!employee) {
      throw new ForbiddenException('Employee profile not found');
    }

    const now = new Date();
    const enrollments = await this.prisma.employeeInsurance.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
      include: {
        scheme: {
          select: {
            id: true,
            name: true,
            schemeType: true,
            provider: true,
            taxSection: true,
          },
        },
      },
    });

    const { total, items } = await this.getEmployeeMonthlyPremiums(
      employee.companyId,
      employeeId,
      now.getUTCMonth() + 1,
      now.getUTCFullYear(),
    );

    const taxSectionTotals: { '80C': number; '80D': number } = {
      '80C': 0,
      '80D': 0,
    };
    for (const item of items) {
      if (item.taxSection) {
        taxSectionTotals[item.taxSection] = round2(
          taxSectionTotals[item.taxSection] + item.monthlyPremium,
        );
      }
    }

    return {
      enrollments: enrollments.map((row) => ({
        id: row.id,
        schemeId: row.scheme.id,
        schemeName: row.scheme.name,
        schemeType: row.scheme.schemeType,
        provider: row.scheme.provider,
        taxSection: this.normalizeTaxSection(row.scheme.taxSection),
        policyNumber: row.policyNumber,
        monthlyPremium: row.monthlyPremium,
        startDate: row.startDate,
        endDate: row.endDate,
        status: row.status,
        createdAt: row.createdAt,
      })),
      monthlyTotal: total,
      taxSectionTotals,
    };
  }

  /** Employee self-request — lands as REQUESTED awaiting admin approval. */
  async requestEnrollment(employeeId: string, dto: SelfRequestEnrollmentDto) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, companyId: true },
    });
    if (!employee) {
      throw new ForbiddenException('Employee profile not found');
    }

    const scheme = await this.prisma.insuranceScheme.findFirst({
      where: { id: dto.schemeId, companyId: employee.companyId },
    });
    if (!scheme) {
      throw new NotFoundException('Insurance scheme not found');
    }
    if (!scheme.active) {
      throw new BadRequestException(
        `"${scheme.name}" is no longer active and cannot accept new requests`,
      );
    }

    // Premium: employee-entered value, else the scheme's suggested premium
    const monthlyPremium =
      dto.monthlyPremium !== undefined && dto.monthlyPremium !== null
        ? dto.monthlyPremium
        : (scheme.defaultPremium ?? 0);
    if (monthlyPremium <= 0) {
      throw new BadRequestException(
        'monthlyPremium is required (this scheme has no default premium)',
      );
    }

    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();
    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Invalid startDate');
    }

    try {
      return await this.prisma.employeeInsurance.create({
        data: {
          companyId: employee.companyId,
          employeeId,
          schemeId: dto.schemeId,
          policyNumber: dto.policyNumber ?? null,
          monthlyPremium,
          startDate,
          status: 'REQUESTED',
        },
        include: { scheme: { select: { id: true, name: true } } },
      });
    } catch (error) {
      throw this.mapUniqueViolation(
        error,
        'You already have a request for this scheme with the same policy number',
      );
    }
  }

  /** Employee may cancel only their own still-pending (REQUESTED) entries. */
  async cancelOwnRequest(employeeId: string, id: string) {
    const enrollment = await this.prisma.employeeInsurance.findFirst({
      where: { id, employeeId },
      select: { id: true, status: true },
    });
    if (!enrollment) {
      throw new NotFoundException('Enrollment not found');
    }
    if (enrollment.status !== 'REQUESTED') {
      throw new ForbiddenException(
        'Only pending requests can be cancelled here — ask your admin to cancel an active policy',
      );
    }

    return this.prisma.employeeInsurance.update({
      where: { id },
      data: { status: 'CANCELLED', endDate: new Date() },
      include: { scheme: { select: { id: true, name: true } } },
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Payroll integration contract (consumed by payroll service)
  // ─────────────────────────────────────────────────────────────

  /**
   * EMPLOYEE-PAID premiums for the given month: sums ACTIVE enrollments that
   * overlap the month (startDate < month end AND endDate >= month start or
   * null). Used by payroll to deduct the premium from salary and to feed
   * 80C / 80DOLD-regime tax benefits into the monthly TDS computation.
   */
  async getEmployeeMonthlyPremiums(
    companyId: string,
    employeeId: string,
    month: number,
    year: number,
  ): Promise<EmployeeMonthlyPremiums> {
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isInteger(year) ||
      year < 1970 ||
      year > 2200
    ) {
      throw new BadRequestException(
        'month must be 1-12 and year must be a valid calendar year',
      );
    }

    const monthStart = monthStartUtc(month, year);
    const monthEnd = monthEndUtc(month, year);

    const enrollments = await this.prisma.employeeInsurance.findMany({
      where: {
        companyId,
        employeeId,
        status: 'ACTIVE',
        startDate: { lt: monthEnd },
        OR: [{ endDate: null }, { endDate: { gte: monthStart } }],
      },
      include: {
        scheme: {
          select: { id: true, name: true, schemeType: true, taxSection: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const items: EmployeeMonthlyPremiumItem[] = enrollments.map((row) => ({
      schemeId: row.scheme.id,
      schemeName: row.scheme.name,
      schemeType: row.scheme.schemeType,
      policyNumber: row.policyNumber,
      monthlyPremium: round2(row.monthlyPremium),
      taxSection: this.normalizeTaxSection(row.scheme.taxSection),
    }));

    const total = round2(
      items.reduce((sum, item) => sum + item.monthlyPremium, 0),
    );

    return { total, items };
  }

  // ─────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────

  private normalizeTaxSection(value: string | null): '80C' | '80D' | null {
    return value === '80C' || value === '80D' ? value : null;
  }

  private mapUniqueViolation(error: unknown, message: string): Error {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: string }).code === 'P2002'
    ) {
      return new BadRequestException(message);
    }
    return error as Error;
  }
}
