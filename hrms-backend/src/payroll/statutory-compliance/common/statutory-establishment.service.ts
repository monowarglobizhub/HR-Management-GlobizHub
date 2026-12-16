import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  CreateEstablishmentDto,
  UpdateEstablishmentDto,
} from '../dto/establishment.dto';
import { UpsertEmployeeStatutoryProfileDto } from '../dto/employee-statutory-profile.dto';

@Injectable()
export class StatutoryEstablishmentService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * v3.12.0 — statutory changes reach Finance Head / Management without fail.
   */
  private async notifyLeaders(companyId: string, title: string, message: string) {
    try {
      const recipients = await this.prisma.employee.findMany({
        where: { companyId, role: { in: ['OWNER', 'HR_HEAD'] as any } },
        select: { id: true },
      });
      if (recipients.length === 0) return;
      await this.prisma.notification.createMany({
        data: recipients.map((r) => ({
          userId: r.id,
          companyId,
          title,
          message,
          type: 'PAYROLL',
          link: '/workspace/payroll/statutory',
        })),
      });
    } catch {
      // notifications must never break the statutory operation
    }
  }

  async listEstablishments(companyId: string) {
    return this.prisma.statutoryEstablishment.findMany({
      where: { companyId },
      include: {
        configurations: true,
        _count: {
          select: {
            employeeProfiles: true,
            returns: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async getEstablishment(companyId: string, id: string) {
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id, companyId },
      include: {
        configurations: true,
        rules: {
          orderBy: { effectiveFrom: 'desc' },
        },
      },
    });
    if (!establishment) {
      throw new NotFoundException('Establishment not found');
    }
    return establishment;
  }

  async createEstablishment(companyId: string, dto: CreateEstablishmentDto) {
    const establishment = await this.prisma.statutoryEstablishment.create({
      data: {
        companyId,
        name: dto.name,
        epfoEstablishmentCode: dto.epfoEstablishmentCode,
        epfoExtension: dto.epfoExtension,
        esicEmployerCode: dto.esicEmployerCode,
        registrationDate: dto.registrationDate
          ? new Date(dto.registrationDate)
          : null,
      },
    });

    // v3.12.0: new establishment → Finance Head & Management
    await this.notifyLeaders(
      companyId,
      'New statutory establishment added',
      `"${establishment.name}" was added to statutory compliance (EPFO code: ${dto.epfoEstablishmentCode || '—'}, ESIC code: ${dto.esicEmployerCode || '—'}).`,
    );

    return establishment;
  }

  async updateEstablishment(
    companyId: string,
    id: string,
    dto: UpdateEstablishmentDto,
  ) {
    const exists = await this.prisma.statutoryEstablishment.findFirst({
      where: { id, companyId },
    });
    if (!exists) {
      throw new NotFoundException('Establishment not found');
    }

    const establishment = await this.prisma.statutoryEstablishment.update({
      where: { id },
      data: {
        name: dto.name,
        epfoEstablishmentCode: dto.epfoEstablishmentCode,
        epfoExtension: dto.epfoExtension,
        esicEmployerCode: dto.esicEmployerCode,
        registrationDate: dto.registrationDate
          ? new Date(dto.registrationDate)
          : undefined,
      },
    });

    // v3.12.0: establishment change → Finance Head & Management
    await this.notifyLeaders(
      companyId,
      'Statutory establishment updated',
      `"${establishment.name}" statutory establishment details were updated. Please verify PF/ESIC filings.`,
    );

    return establishment;
  }

  /**
   * v3.35.0 — delete a statutory establishment. Blocked while employee
   * statutory profiles still reference it so PF/ESI history is never
   * orphaned; the UI surfaces the message so HR can reassign first.
   */
  async deleteEstablishment(companyId: string, id: string) {
    const exists = await this.prisma.statutoryEstablishment.findFirst({
      where: { id, companyId },
    });
    if (!exists) {
      throw new NotFoundException('Establishment not found');
    }

    const linkedProfiles =
      await this.prisma.employeeStatutoryProfile.count({
        where: { establishmentId: id },
      });
    if (linkedProfiles > 0) {
      throw new NotFoundException(
        `${linkedProfiles} employee statutory profile(s) still reference "${exists.name}". Reassign or remove them before deleting this establishment.`,
      );
    }

    await this.prisma.statutoryEstablishment.delete({ where: { id } });

    await this.notifyLeaders(
      companyId,
      'Statutory establishment removed',
      `"${exists.name}" was removed from statutory compliance. Verify open PF/ESIC filings for this establishment.`,
    );

    return { deleted: true, id };
  }

  async upsertEmployeeProfile(
    companyId: string,
    dto: UpsertEmployeeStatutoryProfileDto,
  ) {
    // Validate establishment belongs to company
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id: dto.establishmentId, companyId },
    });
    if (!establishment) {
      throw new NotFoundException('Establishment not found');
    }

    // Validate employee belongs to company
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const effectiveFrom = dto.effectiveFrom
      ? new Date(dto.effectiveFrom)
      : new Date();
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : null;

    const profile = await this.prisma.employeeStatutoryProfile.upsert({
      where: {
        employeeId_establishmentId_effectiveFrom: {
          employeeId: dto.employeeId,
          establishmentId: dto.establishmentId,
          effectiveFrom,
        },
      },
      create: {
        employeeId: dto.employeeId,
        establishmentId: dto.establishmentId,
        epfoUan: dto.epfoUan,
        esicIpNumber: dto.esicIpNumber,
        effectiveFrom,
        effectiveTo,
      },
      update: {
        epfoUan: dto.epfoUan,
        esicIpNumber: dto.esicIpNumber,
        effectiveTo,
      },
    });

    // v3.12.0: employee statutory ID change (UAN / ESIC IP) → Finance Head & Management
    await this.notifyLeaders(
      companyId,
      'Employee statutory ID updated',
      `${employee.firstName} ${employee.lastName} — UAN: ${dto.epfoUan || '—'}, ESIC IP: ${dto.esicIpNumber || '—'} on establishment "${establishment.name}".`,
    );

    return profile;
  }

  async listEmployeeProfiles(companyId: string, establishmentId: string) {
    const establishment = await this.prisma.statutoryEstablishment.findFirst({
      where: { id: establishmentId, companyId },
    });
    if (!establishment) {
      throw new NotFoundException('Establishment not found');
    }

    return this.prisma.employeeStatutoryProfile.findMany({
      where: { establishmentId },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
          },
        },
      },
      orderBy: { employee: { firstName: 'asc' } },
    });
  }
}
