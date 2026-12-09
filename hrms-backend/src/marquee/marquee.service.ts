import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { audienceMatchesEmployee } from '../surveys/audience.helper';
import {
  CreateMarqueeDto,
  CreatePlatformMarqueeDto,
  UpdateMarqueeDto,
  UpdatePlatformMarqueeDto,
} from './dto/marquee.dto';

const AUDIENCE_INCLUDE = {
  department: { select: { branchId: true } },
  customRole: { select: { name: true } },
  designation: { select: { name: true } },
} as const;

function toPublicItem(row: {
  id: string;
  text: string;
  tone: string | null;
  url: string | null;
}) {
  return { id: row.id, text: row.text, tone: row.tone, url: row.url };
}

@Injectable()
export class MarqueeService {
  constructor(private prisma: PrismaService) {}

  // ─────────────────────────────────────────────────────────────
  // Employee ticker (any authenticated employee)
  // ─────────────────────────────────────────────────────────────

  /**
   * Rows shown on the scrolling ticker for one employee:
   *  - every enabled, in-window PLATFORM row (superadmin -> ALL orgs)
   *  - enabled, in-window ORG rows of my company that match my audience
   * Merged and de-duplicated by id.
   */
  async getForEmployee(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: AUDIENCE_INCLUDE,
    });
    if (!employee) {
      throw new ForbiddenException('Employee profile not found');
    }

    const now = new Date();
    const inWindow = [
      { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
    ];

    const [orgRows, platformRows] = await Promise.all([
      this.prisma.marquee.findMany({
        where: {
          scope: 'ORG',
          companyId: employee.companyId,
          enabled: true,
          AND: inWindow,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.marquee.findMany({
        where: { scope: 'PLATFORM', enabled: true, AND: inWindow },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const context = {
      branchId: employee.branchId,
      departmentId: employee.departmentId,
      role: employee.role,
      department: employee.department,
      customRole: employee.customRole,
      designation: employee.designation,
    };

    // ORG rows additionally match branch / department / role audience
    const matchedOrgRows = orgRows.filter((row) =>
      audienceMatchesEmployee(row, context),
    );

    // Merge + dedupe (PLATFORM ids and ORG ids cannot collide in practice,
    // but dedupe keeps the contract airtight)
    const seen = new Set<string>();
    const items = [...platformRows, ...matchedOrgRows]
      .filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      })
      .map(toPublicItem);

    return { items };
  }

  // ─────────────────────────────────────────────────────────────
  // Org admin surface
  // ─────────────────────────────────────────────────────────────

  /** All org rows (editable) + PLATFORM rows (read-only). */
  async listAdmin(companyId: string) {
    const rows = await this.prisma.marquee.findMany({
      where: { OR: [{ companyId }, { scope: 'PLATFORM' }] },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      ...row,
      readonly: row.scope === 'PLATFORM',
    }));
  }

  async createOrg(companyId: string, dto: CreateMarqueeDto) {
    return this.prisma.marquee.create({
      data: {
        companyId,
        text: dto.text.trim(),
        tone: dto.tone ?? null,
        url: dto.url ?? null,
        enabled: dto.enabled ?? true,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        branchIds: dto.branchIds ?? [],
        departmentIds: dto.departmentIds ?? [],
        roleNames: dto.roleNames ?? [],
        scope: 'ORG',
      },
    });
  }

  async updateOrg(companyId: string, id: string, dto: UpdateMarqueeDto) {
    const row = await this.prisma.marquee.findFirst({
      where: { id, companyId, scope: 'ORG' },
    });
    // PLATFORM rows are owned by the super-admin, org admins cannot touch them
    if (!row) {
      throw new NotFoundException('Marquee item not found in your workspace');
    }
    return this.prisma.marquee.update({ where: { id }, data: this.buildUpdateData(dto) });
  }

  async deleteOrg(companyId: string, id: string) {
    const row = await this.prisma.marquee.findFirst({
      where: { id, companyId, scope: 'ORG' },
      select: { id: true },
    });
    if (!row) {
      throw new NotFoundException('Marquee item not found in your workspace');
    }
    await this.prisma.marquee.delete({ where: { id } });
    return { success: true };
  }

  // ─────────────────────────────────────────────────────────────
  // Platform (super-admin) surface
  // ─────────────────────────────────────────────────────────────

  async listPlatform() {
    return this.prisma.marquee.findMany({
      where: { scope: 'PLATFORM' },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPlatform(dto: CreatePlatformMarqueeDto) {
    return this.prisma.marquee.create({
      data: {
        // null companyId = platform-wide, shown to every organization
        companyId: null,
        text: dto.text.trim(),
        tone: dto.tone ?? null,
        url: dto.url ?? null,
        enabled: dto.enabled ?? true,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        scope: 'PLATFORM',
      },
    });
  }

  async updatePlatform(id: string, dto: UpdatePlatformMarqueeDto) {
    const row = await this.prisma.marquee.findFirst({
      where: { id, scope: 'PLATFORM' },
    });
    if (!row) {
      throw new NotFoundException('Platform marquee item not found');
    }
    return this.prisma.marquee.update({ where: { id }, data: this.buildUpdateData(dto) });
  }

  async deletePlatform(id: string) {
    const row = await this.prisma.marquee.findFirst({
      where: { id, scope: 'PLATFORM' },
      select: { id: true },
    });
    if (!row) {
      throw new NotFoundException('Platform marquee item not found');
    }
    await this.prisma.marquee.delete({ where: { id } });
    return { success: true };
  }

  // ─────────────────────────────────────────────────────────────

  private buildUpdateData(
    dto: UpdateMarqueeDto | UpdatePlatformMarqueeDto,
  ): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    if (dto.text !== undefined) {
      const text = dto.text.trim();
      if (!text) throw new BadRequestException('Marquee text cannot be empty');
      data.text = text;
    }
    if (dto.tone !== undefined) data.tone = dto.tone;
    if (dto.url !== undefined) data.url = dto.url;
    if (dto.enabled !== undefined) data.enabled = dto.enabled;
    if (dto.startsAt !== undefined) {
      data.startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    }
    if (dto.endsAt !== undefined) {
      data.endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    }
    // Audience fields only exist on ORG rows
    if ('branchIds' in dto && (dto as UpdateMarqueeDto).branchIds !== undefined) {
      data.branchIds = (dto as UpdateMarqueeDto).branchIds;
    }
    if (
      'departmentIds' in dto &&
      (dto as UpdateMarqueeDto).departmentIds !== undefined
    ) {
      data.departmentIds = (dto as UpdateMarqueeDto).departmentIds;
    }
    if ('roleNames' in dto && (dto as UpdateMarqueeDto).roleNames !== undefined) {
      data.roleNames = (dto as UpdateMarqueeDto).roleNames;
    }
    return data;
  }
}
