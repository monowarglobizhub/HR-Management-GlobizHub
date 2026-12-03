// src/outsource/outsource.service.ts
import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * OUTSOURCE MODULE — lets an HR agency use GlobizHR and outsource its own
 * employees to different client companies (placements), with billing rate
 * and engagement status tracking.
 */
@Injectable()
export class OutsourceService {
  constructor(private prisma: PrismaService) {}

  // ---------- CLIENT COMPANIES ----------

  async listClients(companyId: string) {
    return this.prisma.outsourceClient.findMany({
      where: { companyId },
      include: {
        _count: { select: { placements: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createClient(
    companyId: string,
    data: {
      name: string;
      contactPerson?: string;
      email?: string;
      phone?: string;
      address?: string;
      gstin?: string;
      industry?: string;
      notes?: string;
    },
  ) {
    if (!data.name?.trim()) {
      throw new BadRequestException('Client company name is required');
    }
    return this.prisma.outsourceClient.create({
      data: { companyId, ...data, name: data.name.trim() },
    });
  }

  async updateClient(
    companyId: string,
    clientId: string,
    data: Partial<{
      name: string;
      contactPerson: string;
      email: string;
      phone: string;
      address: string;
      gstin: string;
      industry: string;
      notes: string;
      status: string;
    }>,
  ) {
    const client = await this.prisma.outsourceClient.findFirst({
      where: { id: clientId, companyId },
    });
    if (!client) throw new NotFoundException('Client company not found');
    return this.prisma.outsourceClient.update({
      where: { id: clientId },
      data,
    });
  }

  async deleteClient(companyId: string, clientId: string) {
    const client = await this.prisma.outsourceClient.findFirst({
      where: { id: clientId, companyId },
    });
    if (!client) throw new NotFoundException('Client company not found');
    const activePlacements = await this.prisma.outsourcePlacement.count({
      where: { clientId, status: 'ACTIVE' },
    });
    if (activePlacements > 0) {
      throw new BadRequestException(
        `Cannot delete: ${activePlacements} active placement(s) exist for this client. End them first.`,
      );
    }
    return this.prisma.outsourceClient.delete({ where: { id: clientId } });
  }

  // ---------- PLACEMENTS ----------

  async listPlacements(companyId: string, status?: string) {
    return this.prisma.outsourcePlacement.findMany({
      where: { companyId, ...(status ? { status } : {}) },
      include: {
        client: { select: { id: true, name: true, industry: true } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            employeeCode: true,
            designation: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPlacement(
    companyId: string,
    data: {
      clientId: string;
      employeeId: string;
      roleAtClient?: string;
      startDate?: string | Date;
      endDate?: string | Date | null;
      billingRate?: number | null;
      currency?: string;
      billingType?: string;
      notes?: string;
    },
  ) {
    // Tenant ownership checks
    const [client, employee] = await Promise.all([
      this.prisma.outsourceClient.findFirst({
        where: { id: data.clientId, companyId },
      }),
      this.prisma.employee.findFirst({
        where: { id: data.employeeId, companyId },
      }),
    ]);
    if (!client) throw new NotFoundException('Client company not found');
    if (!employee) throw new NotFoundException('Employee not found');

    const activeExisting = await this.prisma.outsourcePlacement.findFirst({
      where: { employeeId: data.employeeId, status: 'ACTIVE' },
    });
    if (activeExisting) {
      throw new BadRequestException(
        'This employee already has an active placement. End it before creating a new one.',
      );
    }

    return this.prisma.outsourcePlacement.create({
      data: {
        companyId,
        clientId: data.clientId,
        employeeId: data.employeeId,
        roleAtClient: data.roleAtClient || null,
        startDate: data.startDate ? new Date(data.startDate) : new Date(),
        endDate: data.endDate ? new Date(data.endDate) : null,
        billingRate: data.billingRate ?? null,
        currency: data.currency || 'INR',
        billingType: data.billingType || 'MONTHLY',
        notes: data.notes || null,
        status: 'ACTIVE',
      },
      include: {
        client: { select: { id: true, name: true } },
        employee: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async endPlacement(companyId: string, placementId: string, endDate?: string | Date) {
    const placement = await this.prisma.outsourcePlacement.findFirst({
      where: { id: placementId, companyId },
    });
    if (!placement) throw new NotFoundException('Placement not found');
    if (placement.status !== 'ACTIVE') {
      throw new BadRequestException('Placement is already ended');
    }
    return this.prisma.outsourcePlacement.update({
      where: { id: placementId },
      data: {
        status: 'ENDED',
        endDate: endDate ? new Date(endDate) : new Date(),
      },
    });
  }

  async updatePlacement(
    companyId: string,
    placementId: string,
    data: Partial<{
      roleAtClient: string;
      billingRate: number;
      currency: string;
      billingType: string;
      notes: string;
      startDate: string | Date;
    }>,
  ) {
    const placement = await this.prisma.outsourcePlacement.findFirst({
      where: { id: placementId, companyId },
    });
    if (!placement) throw new NotFoundException('Placement not found');
    const { startDate, ...rest } = data;
    return this.prisma.outsourcePlacement.update({
      where: { id: placementId },
      data: {
        ...rest,
        ...(startDate ? { startDate: new Date(startDate) } : {}),
      },
    });
  }

  // ---------- DASHBOARD STATS ----------

  async getStats(companyId: string) {
    const [clients, activePlacements, endedPlacements, placements] =
      await Promise.all([
        this.prisma.outsourceClient.count({ where: { companyId } }),
        this.prisma.outsourcePlacement.count({
          where: { companyId, status: 'ACTIVE' },
        }),
        this.prisma.outsourcePlacement.count({
          where: { companyId, status: 'ENDED' },
        }),
        this.prisma.outsourcePlacement.findMany({
          where: { companyId, status: 'ACTIVE' },
          select: { billingRate: true, currency: true },
        }),
      ]);
    const monthlyRevenue = placements.reduce(
      (sum, p) => sum + (p.billingRate || 0),
      0,
    );
    return {
      totalClients: clients,
      activePlacements,
      endedPlacements,
      monthlyRevenue,
    };
  }
}
