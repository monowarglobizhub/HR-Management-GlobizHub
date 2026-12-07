import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { NotificationService } from '../notification/notification.service';

const ADMIN_ROLES = ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'];

/**
 * Asset management: company asset register, assignment lifecycle
 * (assign / return / overdue), and maintenance logs.
 *
 * Admin console routes require the assets.view / assets.manage permission
 * (OWNER / HR_HEAD always pass). Employee routes are self-scoped.
 */
@Injectable()
export class AssetService {
  constructor(
    private prisma: PrismaService,
    private email: EmailService,
    private notifications: NotificationService,
  ) {}

  private assertAdmin(req: any) {
    if (!ADMIN_ROLES.includes(req.user.role)) {
      // designation-permission holders pass too (checked by PermissionsGuard);
      // MANAGER/EMPLOYEE without the permission never reach admin routes.
      throw new ForbiddenException('Asset admin access required');
    }
  }

  // ---------- categories ----------

  listCategories(companyId: string) {
    return this.prisma.assetCategory.findMany({
      where: { companyId },
      include: { _count: { select: { assets: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createCategory(companyId: string, data: { name: string; description?: string }) {
    const name = data.name?.trim();
    if (!name) throw new BadRequestException('Category name is required');
    const exists = await this.prisma.assetCategory.findFirst({
      where: { companyId, name: { equals: name, mode: 'insensitive' } },
    });
    if (exists) throw new ConflictException('Category already exists');
    return this.prisma.assetCategory.create({
      data: { companyId, name, description: data.description?.trim() || null },
    });
  }

  async updateCategory(
    companyId: string,
    id: string,
    data: { name?: string; description?: string },
  ) {
    const cat = await this.prisma.assetCategory.findFirst({ where: { id, companyId } });
    if (!cat) throw new NotFoundException('Category not found');
    return this.prisma.assetCategory.update({
      where: { id },
      data: {
        name: data.name?.trim() || cat.name,
        description: data.description !== undefined ? data.description : cat.description,
      },
    });
  }

  async deleteCategory(companyId: string, id: string) {
    const cat = await this.prisma.assetCategory.findFirst({ where: { id, companyId } });
    if (!cat) throw new NotFoundException('Category not found');
    const count = await this.prisma.asset.count({ where: { categoryId: id } });
    if (count > 0) {
      throw new BadRequestException(
        `Category has ${count} asset(s). Reassign them before deleting.`,
      );
    }
    await this.prisma.assetCategory.delete({ where: { id } });
    return { ok: true };
  }

  // ---------- assets ----------

  async listAssets(
    companyId: string,
    filters: { status?: string; categoryId?: string; q?: string; page?: number; pageSize?: number },
  ) {
    // Lazy overdue sweep: mark overdue assignments past their due date
    await this.prisma.assetAssignment.updateMany({
      where: {
        companyId,
        status: 'ASSIGNED',
        dueReturnDate: { lt: new Date() },
      },
      data: { status: 'OVERDUE' },
    });

    const where: any = { companyId };
    if (filters.status) where.status = filters.status;
    if (filters.categoryId) where.categoryId = filters.categoryId;
    if (filters.q?.trim()) {
      const term = filters.q.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { assetTag: { contains: term, mode: 'insensitive' } },
        { serialNumber: { contains: term, mode: 'insensitive' } },
        { brand: { contains: term, mode: 'insensitive' } },
      ];
    }
    const page = Math.max(Number(filters.page) || 1, 1);
    const pageSize = Math.min(Math.max(Number(filters.pageSize) || 20, 1), 100);

    const [total, assets] = await Promise.all([
      this.prisma.asset.count({ where }),
      this.prisma.asset.findMany({
        where,
        include: {
          category: { select: { id: true, name: true } },
          currentAssignee: {
            // v3.9.8: branch context so the UI can scope assets per branch
            select: {
              id: true, firstName: true, lastName: true, email: true, employeeCode: true,
              department: {
                select: { branchId: true, branch: { select: { id: true, name: true } } },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page, pageSize, items: assets };
  }

  async assetStats(companyId: string) {
    const byStatus = await this.prisma.asset.groupBy({
      by: ['status'],
      where: { companyId },
      _count: { _all: true },
      _sum: { purchaseCost: true },
    });
    const totalValue = await this.prisma.asset.aggregate({
      where: { companyId },
      _sum: { purchaseCost: true },
      _count: { _all: true },
    });
    const byCategory = await this.prisma.asset.groupBy({
      by: ['categoryId'],
      where: { companyId },
      _count: { _all: true },
    });
    const categories = await this.prisma.assetCategory.findMany({
      where: { companyId },
      select: { id: true, name: true },
    });
    const overdue = await this.prisma.assetAssignment.count({
      where: { companyId, status: 'ASSIGNED', dueReturnDate: { lt: new Date() } },
    });
    const maintenanceOpen = await this.prisma.assetMaintenanceLog.count({
      where: { asset: { companyId }, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } },
    });
    const catName = (id: string | null) =>
      id ? categories.find((c) => c.id === id)?.name || 'Unknown' : 'Uncategorized';
    return {
      total: totalValue._count._all,
      totalValue: totalValue._sum.purchaseCost || 0,
      byStatus: byStatus.map((s) => ({
        status: s.status,
        count: s._count._all,
        value: s._sum.purchaseCost || 0,
      })),
      byCategory: byCategory.map((c) => ({
        category: catName(c.categoryId),
        count: c._count._all,
      })),
      overdueReturns: overdue,
      openMaintenance: maintenanceOpen,
    };
  }

  async getAsset(companyId: string, id: string) {
    const asset = await this.prisma.asset.findFirst({
      where: { id, companyId },
      include: {
        category: true,
        currentAssignee: {
          select: { id: true, firstName: true, lastName: true, email: true, employeeCode: true },
        },
        assignments: {
          orderBy: { assignedAt: 'desc' },
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true, email: true, employeeCode: true },
            },
          },
        },
        maintenanceLogs: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!asset) throw new NotFoundException('Asset not found');
    return asset;
  }

  private async resolveCategory(companyId: string, categoryId?: string) {
    if (!categoryId) return null;
    const cat = await this.prisma.assetCategory.findFirst({
      where: { id: categoryId, companyId },
    });
    if (!cat) throw new BadRequestException('Invalid categoryId');
    return cat.id;
  }

  async createAsset(
    companyId: string,
    data: {
      assetTag: string;
      name: string;
      categoryId?: string;
      brand?: string;
      model?: string;
      serialNumber?: string;
      purchaseDate?: string;
      purchaseCost?: number;
      condition?: string;
      location?: string;
      notes?: string;
    },
  ) {
    if (!data.assetTag?.trim() || !data.name?.trim()) {
      throw new BadRequestException('assetTag and name are required');
    }
    const dup = await this.prisma.asset.findFirst({
      where: { companyId, assetTag: { equals: data.assetTag.trim(), mode: 'insensitive' } },
    });
    if (dup) throw new ConflictException(`Asset tag "${data.assetTag}" already exists`);
    const categoryId = await this.resolveCategory(companyId, data.categoryId);
    return this.prisma.asset.create({
      data: {
        companyId,
        assetTag: data.assetTag.trim(),
        name: data.name.trim(),
        categoryId,
        brand: data.brand?.trim() || null,
        model: data.model?.trim() || null,
        serialNumber: data.serialNumber?.trim() || null,
        purchaseDate: data.purchaseDate ? new Date(data.purchaseDate) : null,
        purchaseCost: data.purchaseCost != null ? Number(data.purchaseCost) : null,
        condition: data.condition || 'NEW',
        location: data.location?.trim() || null,
        notes: data.notes?.trim() || null,
      },
      include: { category: { select: { id: true, name: true } } },
    });
  }

  async updateAsset(
    companyId: string,
    id: string,
    data: Partial<{
      name: string;
      categoryId: string | null;
      brand: string;
      model: string;
      serialNumber: string;
      purchaseDate: string;
      purchaseCost: number;
      condition: string;
      location: string;
      notes: string;
      status: string;
    }>,
  ) {
    const asset = await this.prisma.asset.findFirst({ where: { id, companyId } });
    if (!asset) throw new NotFoundException('Asset not found');
    const patch: any = {};
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.categoryId !== undefined)
      patch.categoryId = await this.resolveCategory(companyId, data.categoryId || undefined);
    for (const key of ['brand', 'model', 'serialNumber', 'condition', 'location', 'notes']) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.purchaseDate !== undefined)
      patch.purchaseDate = data.purchaseDate ? new Date(data.purchaseDate) : null;
    if (data.purchaseCost !== undefined)
      patch.purchaseCost = data.purchaseCost != null ? Number(data.purchaseCost) : null;
    if (data.status !== undefined) {
      if (!['AVAILABLE', 'ASSIGNED', 'MAINTENANCE', 'RETIRED'].includes(data.status)) {
        throw new BadRequestException('Invalid status');
      }
      if (
        asset.status === 'ASSIGNED' &&
        data.status !== 'ASSIGNED' &&
        asset.currentAssigneeId
      ) {
        throw new BadRequestException(
          'Asset is currently assigned. Return it first, then change status.',
        );
      }
      patch.status = data.status;
    }
    return this.prisma.asset.update({ where: { id }, data: patch });
  }

  async deleteAsset(companyId: string, id: string) {
    const asset = await this.prisma.asset.findFirst({ where: { id, companyId } });
    if (!asset) throw new NotFoundException('Asset not found');
    if (asset.status === 'ASSIGNED') {
      throw new BadRequestException('Return the asset before deleting it');
    }
    await this.prisma.asset.delete({ where: { id } });
    return { ok: true };
  }

  // ---------- assignment lifecycle ----------

  async assignAsset(
    companyId: string,
    id: string,
    actorId: string,
    data: { employeeId: string; dueReturnDate?: string; notes?: string },
  ) {
    const asset = await this.prisma.asset.findFirst({ where: { id, companyId } });
    if (!asset) throw new NotFoundException('Asset not found');
    if (asset.status === 'ASSIGNED') {
      throw new BadRequestException('Asset is already assigned');
    }
    if (asset.status === 'RETIRED') {
      throw new BadRequestException('Retired assets cannot be assigned');
    }
    const employee = await this.prisma.employee.findFirst({
      where: { id: data.employeeId, companyId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');

    const [assignment] = await this.prisma.$transaction([
      this.prisma.assetAssignment.create({
        data: {
          companyId,
          assetId: id,
          employeeId: data.employeeId,
          assignedById: actorId,
          dueReturnDate: data.dueReturnDate ? new Date(data.dueReturnDate) : null,
          notes: data.notes?.trim() || null,
          status: 'ASSIGNED',
        },
        include: {
          employee: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      }),
      this.prisma.asset.update({
        where: { id },
        data: { status: 'ASSIGNED', currentAssigneeId: data.employeeId },
      }),
    ]);

    // ---- notifications + email (best-effort) ----
    try {
      const [assigner, category, company] = await Promise.all([
        this.prisma.employee.findUnique({
          where: { id: actorId },
          select: { firstName: true, lastName: true },
        }),
        asset.categoryId
          ? this.prisma.assetCategory.findUnique({ where: { id: asset.categoryId } })
          : Promise.resolve(null),
        this.prisma.company.findUnique({ where: { id: companyId } }),
      ]);
      const assignedByName = assigner
        ? `${assigner.firstName} ${assigner.lastName}`.trim()
        : 'HR Admin';
      const dueReturnDate = data.dueReturnDate
        ? new Date(data.dueReturnDate).toLocaleDateString('en-IN', {
            day: '2-digit', month: 'short', year: 'numeric',
          })
        : 'No due date';
      await this.notifications
        .sendInternalNotification(
          companyId,
          data.employeeId,
          `Asset assigned: ${asset.name}`,
          `${asset.assetTag} · return due ${dueReturnDate}`,
          'SYSTEM',
        )
        .catch(() => undefined);
      if (assignment.employee.email) {
        await this.email
          .sendCompanyTemplate({
            companyId,
            key: 'ASSET_ASSIGNED',
            to: assignment.employee.email,
            vars: {
              employeeName: `${assignment.employee.firstName} ${assignment.employee.lastName}`.trim(),
              companyName: company?.name || '',
              assetName: asset.name,
              assetTag: asset.assetTag,
              category: category?.name || 'General',
              assignedBy: assignedByName,
              dueReturnDate,
              assetsUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/workspace/assets`,
            },
          })
          .catch(() => undefined);
      }
    } catch {
      // best-effort
    }

    return assignment;
  }

  async returnAsset(
    companyId: string,
    id: string,
    data: { condition?: string; notes?: string },
  ) {
    const asset = await this.prisma.asset.findFirst({ where: { id, companyId } });
    if (!asset) throw new NotFoundException('Asset not found');
    if (asset.status !== 'ASSIGNED') {
      throw new BadRequestException('Asset is not currently assigned');
    }
    const open = await this.prisma.assetAssignment.findFirst({
      where: { assetId: id, status: { in: ['ASSIGNED', 'OVERDUE'] } },
      orderBy: { assignedAt: 'desc' },
    });
    if (!open) throw new NotFoundException('Open assignment not found');

    const condition = data.condition || 'GOOD';
    const nextStatus = condition === 'DAMAGED' ? 'MAINTENANCE' : 'AVAILABLE';

    await this.prisma.$transaction([
      this.prisma.assetAssignment.update({
        where: { id: open.id },
        data: {
          status: 'RETURNED',
          returnedAt: new Date(),
          returnCondition: condition,
          notes: data.notes?.trim() || open.notes,
        },
      }),
      this.prisma.asset.update({
        where: { id },
        data: { status: nextStatus, currentAssigneeId: null, condition },
      }),
    ]);

    // ---- notify asset admins by email (best-effort) ----
    try {
      const returner = open.employeeId
        ? await this.prisma.employee.findUnique({
            where: { id: open.employeeId },
            select: { firstName: true, lastName: true },
          })
        : null;
      const admins = await this.prisma.employee.findMany({
        where: {
          companyId,
          role: { in: ['SUPER_ADMIN', 'OWNER', 'HR_HEAD'] },
          employmentStatus: 'ACTIVE',
        },
        select: { id: true, email: true, firstName: true, lastName: true },
      });
      for (const a of admins) {
        if (!a.email) continue;
        await this.email
          .sendCompanyTemplate({
            companyId,
            key: 'ASSET_RETURNED',
            to: a.email,
            vars: {
              adminName: `${a.firstName} ${a.lastName}`.trim(),
              employeeName: returner
                ? `${returner.firstName} ${returner.lastName}`.trim()
                : 'Unknown',
              assetName: asset.name,
              assetTag: asset.assetTag,
              condition,
              returnedAt: new Date().toLocaleString('en-IN'),
              assetsUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/workspace/assets`,
            },
          })
          .catch(() => undefined);
      }
    } catch {
      // best-effort
    }

    return { ok: true, assetStatus: nextStatus };
  }

  // ---------- maintenance ----------

  async addMaintenance(
    companyId: string,
    assetId: string,
    data: {
      type: string;
      description?: string;
      vendor?: string;
      cost?: number;
      scheduledDate?: string;
    },
  ) {
    const asset = await this.prisma.asset.findFirst({ where: { id: assetId, companyId } });
    if (!asset) throw new NotFoundException('Asset not found');
    if (!['REPAIR', 'SERVICE', 'INSPECTION', 'CALIBRATION'].includes(data.type)) {
      throw new BadRequestException('Invalid maintenance type');
    }
    const [log] = await this.prisma.$transaction([
      this.prisma.assetMaintenanceLog.create({
        data: {
          assetId,
          type: data.type,
          description: data.description?.trim() || null,
          vendor: data.vendor?.trim() || null,
          cost: data.cost != null ? Number(data.cost) : null,
          scheduledDate: data.scheduledDate ? new Date(data.scheduledDate) : null,
          status: 'SCHEDULED',
        },
      }),
      this.prisma.asset.update({
        where: { id: assetId },
        data: {
          status: asset.status === 'ASSIGNED' ? 'ASSIGNED' : 'MAINTENANCE',
        },
      }),
    ]);
    return log;
  }

  async completeMaintenance(
    companyId: string,
    logId: string,
    data: { completedDate?: string; cost?: number; outcome?: string },
  ) {
    const log = await this.prisma.assetMaintenanceLog.findFirst({
      where: { id: logId, asset: { companyId } },
      include: { asset: true },
    });
    if (!log) throw new NotFoundException('Maintenance log not found');
    if (log.status === 'COMPLETED') {
      throw new BadRequestException('Maintenance already completed');
    }
    const asset = log.asset;
    const openAssignment = await this.prisma.assetAssignment.findFirst({
      where: { assetId: asset.id, status: { in: ['ASSIGNED', 'OVERDUE'] } },
    });
    const nextAssetStatus = openAssignment ? 'ASSIGNED' : 'AVAILABLE';
    const [, updated] = await this.prisma.$transaction([
      this.prisma.assetMaintenanceLog.update({
        where: { id: logId },
        data: {
          status: 'COMPLETED',
          completedDate: data.completedDate ? new Date(data.completedDate) : new Date(),
          cost: data.cost != null ? Number(data.cost) : log.cost,
          description: data.outcome
            ? `${log.description || ''}\nOutcome: ${data.outcome}`.trim()
            : log.description,
        },
      }),
      this.prisma.asset.update({
        where: { id: asset.id },
        data: {
          status: nextAssetStatus,
          condition: data.outcome === 'DAMAGED_BEYOND_REPAIR' ? 'DAMAGED' : asset.condition,
        },
      }),
    ]);
    return updated;
  }

  async cancelMaintenance(companyId: string, logId: string) {
    const log = await this.prisma.assetMaintenanceLog.findFirst({
      where: { id: logId, asset: { companyId } },
      include: { asset: true },
    });
    if (!log) throw new NotFoundException('Maintenance log not found');
    const openAssignment = await this.prisma.assetAssignment.findFirst({
      where: { assetId: log.assetId, status: { in: ['ASSIGNED', 'OVERDUE'] } },
    });
    await this.prisma.$transaction([
      this.prisma.assetMaintenanceLog.update({
        where: { id: logId },
        data: { status: 'CANCELLED' },
      }),
      this.prisma.asset.update({
        where: { id: log.assetId },
        data: { status: openAssignment ? 'ASSIGNED' : 'AVAILABLE' },
      }),
    ]);
    return { ok: true };
  }

  // ---------- employee self-service ----------

  async myAssets(companyId: string, employeeId: string) {
    const assignments = await this.prisma.assetAssignment.findMany({
      where: { companyId, employeeId },
      include: {
        asset: {
          include: { category: { select: { id: true, name: true } } },
        },
      },
      orderBy: { assignedAt: 'desc' },
    });
    return {
      current: assignments.filter((a) => a.status === 'ASSIGNED' || a.status === 'OVERDUE'),
      history: assignments.filter((a) => a.status === 'RETURNED'),
    };
  }

  async directory(companyId: string, q?: string) {
    const where: any = { companyId, employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] } };
    if (q?.trim()) {
      const term = q.trim();
      where.OR = [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }
    return this.prisma.employee.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        employeeCode: true,
        designation: { select: { name: true } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 300,
    });
  }
}
