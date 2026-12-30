import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDesignationDto } from './dto/create-designation.dto';
import { UpdateDesignationDto } from './dto/update-designation.dto';
import { UpdateDesignationPermissionsDto } from './dto/update-designation-permissions.dto';
import { PlatformSettingsService } from '../platform/settings/platform-settings.service';
import {
  KNOWN_PLAN_MODULE_KEYS,
  LEGACY_MODULE_ALIASES,
} from '../platform/subscriptions/module-registry';
import { addMonths } from '../common/time';

@Injectable()
export class OrganizationService {
  constructor(
    private prisma: PrismaService,
    private settings: PlatformSettingsService,
  ) {}

  // v3.25.0 — setup checklist counts powering the getting-started guide.
  async setupProgress(companyId: string) {
    const [
      departments,
      designations,
      branches,
      shifts,
      leavePolicies,
      totalEmployees,
      activeEmployees,
      invitedEmployees,
      company,
    ] = await Promise.all([
      this.prisma.department.count({ where: { companyId } }),
      this.prisma.designation.count({ where: { companyId } }),
      this.prisma.branch.count({ where: { companyId } }),
      this.prisma.shift.count({ where: { companyId } }),
      this.prisma.leavePolicy.count({ where: { companyId } }),
      this.prisma.employee.count({ where: { companyId } }),
      this.prisma.employee.count({
        where: { companyId, employmentStatus: 'ACTIVE' },
      }),
      this.prisma.employee.count({
        where: { companyId, employmentStatus: 'INVITED' },
      }),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { onboardingCompleted: true },
      }),
    ]);
    return {
      departments,
      designations,
      branches,
      shifts,
      leavePolicies,
      totalEmployees,
      activeEmployees,
      invitedEmployees,
      onboardingCompleted: !!company?.onboardingCompleted,
    };
  }

  // ==========================================
  // BRANCHES
  // ==========================================

  async getBranches(companyId: string) {
    const [branches, settings] = await Promise.all([
      this.prisma.branch.findMany({
        where: { companyId },
        orderBy: { createdAt: 'asc' },
        include: {
          headEmployee: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          // v3.41.0 — per-branch HR head
          hrHead: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          // v3.9.9: employees per branch — drives the seat-usage hover on billing
          _count: { select: { departments: true, employees: true } },
        },
      }),
      this.prisma.companySettings.findUnique({ where: { companyId } }),
    ]);

    // v3.24.0 — HQ inheritance: an empty branch value falls back to the
    // headquarters branch, then to the company-wide settings, so a new branch
    // is operational before anyone configures it.
    const hq = branches.find((b) => b.isHeadquarters) || null;
    return branches.map((b) => ({
      ...b,
      effective: {
        latitude: b.latitude ?? hq?.latitude ?? settings?.officeLatitude ?? null,
        longitude: b.longitude ?? hq?.longitude ?? settings?.officeLongitude ?? null,
        allowedRadiusMeters:
          b.allowedRadiusMeters ?? hq?.allowedRadiusMeters ?? settings?.allowedRadiusMeters ?? null,
        wifiSsids: b.wifiSsids.length
          ? b.wifiSsids
          : hq?.wifiSsids.length
            ? hq.wifiSsids
            : settings?.officeWifiSsids ?? [],
        officeIpAddress:
          b.officeIpAddress ?? hq?.officeIpAddress ?? settings?.officeIpAddress ?? null,
        isIpRestrictionOn:
          b.isIpRestrictionOn ?? hq?.isIpRestrictionOn ?? settings?.isIpRestrictionOn ?? false,
        employeeIdFormat:
          b.employeeIdFormat ?? settings?.employeeIdFormat ?? '{PREFIX}-{DEPT}-{NUMBER}',
        employeeIdPrefix: b.employeeIdPrefix ?? settings?.employeeIdPrefix ?? null,
        employeeIdDigits: b.employeeIdDigits ?? settings?.employeeIdDigits ?? 3,
      },
    }));
  }

  async createBranch(
    companyId: string,
    data: {
      name: string;
      address?: string;
      country?: string | null;
      state?: string | null;
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      allowedRadiusMeters?: number | null;
      // v3.38.1 — clock-out policy (radius-enforced vs any location)
      clockOutRadiusEnforced?: boolean | null;
      // v3.45.0 — per-branch every-minute GPS tracking override (null = inherit company)
      breakMovementEnabled?: boolean | null;
      breakMovementRadiusMeters?: number | null;
      // v3.47.0 — per-branch payslip template / address / signatory overrides
      payslipTemplate?: string | null;
      payslipAddressMode?: string | null;
      payslipSignatoryName?: string | null;
      payslipSignatoryDesignation?: string | null;
      payslipSignatureUrl?: string | null;
      isHeadquarters?: boolean;
      headEmployeeId?: string | null;
      // v3.41.0 — per-branch HR head
      hrHeadEmployeeId?: string | null;
      // v3.9.9: per-branch attendance network policy
      wifiSsids?: string[] | null;
      officeIpAddress?: string | null;
      isIpRestrictionOn?: boolean | null;
      // v3.24.0 — statutory/contact + per-branch Employee ID template
      gstNumber?: string | null;
      panNumber?: string | null;
      contactPhone?: string | null;
      contactEmail?: string | null;
      employeeIdFormat?: string | null;
      employeeIdPrefix?: string | null;
      employeeIdDigits?: number | null;
    },
  ) {
    // Validate the branch head belongs to this company
    let headEmployeeId: string | null = null;
    if (data.headEmployeeId) {
      const head = await this.prisma.employee.findFirst({
        where: { id: data.headEmployeeId, companyId },
        select: { id: true },
      });
      if (!head) {
        throw new BadRequestException('Branch head must be an employee of this company');
      }
      headEmployeeId = head.id;
    }
    // v3.41.0 — validate the branch HR head belongs to this company too
    let hrHeadEmployeeId: string | null = null;
    if (data.hrHeadEmployeeId) {
      const hrHead = await this.prisma.employee.findFirst({
        where: { id: data.hrHeadEmployeeId, companyId },
        select: { id: true },
      });
      if (!hrHead) {
        throw new BadRequestException('Branch HR head must be an employee of this company');
      }
      hrHeadEmployeeId = hrHead.id;
    }
    return this.prisma.branch.create({
      data: {
        companyId,
        name: data.name,
        address: data.address,
        country: data.country ?? null,
        state: data.state ?? null,
        city: data.city ?? null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        allowedRadiusMeters: data.allowedRadiusMeters ?? null,
        clockOutRadiusEnforced: data.clockOutRadiusEnforced ?? true,
        breakMovementEnabled: data.breakMovementEnabled ?? null,
        breakMovementRadiusMeters: data.breakMovementRadiusMeters ?? null,
        isHeadquarters: data.isHeadquarters ?? false,
        headEmployeeId,
        hrHeadEmployeeId,
        wifiSsids: data.wifiSsids ?? [],
        officeIpAddress: data.officeIpAddress ?? null,
        isIpRestrictionOn: data.isIpRestrictionOn ?? null,
        gstNumber: data.gstNumber ?? null,
        panNumber: data.panNumber ?? null,
        contactPhone: data.contactPhone ?? null,
        contactEmail: data.contactEmail ?? null,
        employeeIdFormat: data.employeeIdFormat ?? null,
        employeeIdPrefix: data.employeeIdPrefix ?? null,
        employeeIdDigits: data.employeeIdDigits ?? null,
      },
      include: {
        headEmployee: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        hrHead: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
    });
  }

  /**
   * v3.41.0 — full reporting hierarchy for the org tree:
   * branch (branch head + HR head) → departments (dept head + per-branch
   * heads + member counts) → dept members with their manager chain.
   */
  async getOrgHierarchy(companyId: string) {
    const [branches, floatingEmployees] = await Promise.all([
      this.prisma.branch.findMany({
        where: { companyId },
        orderBy: { createdAt: 'asc' },
        include: {
          headEmployee: {
            select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    designation: { select: { name: true } },
                  },
          },
          hrHead: {
            select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    designation: { select: { name: true } },
                  },
          },
          departments: {
            orderBy: { createdAt: 'asc' },
            include: {
              head: {
                select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    designation: { select: { name: true } },
                  },
              },
              branchHeads: {
                include: {
                  head: {
                    select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    designation: { select: { name: true } },
                  },
                  },
                  branch: { select: { id: true, name: true } },
                },
              },
              _count: { select: { employees: true } },
            },
          },
          _count: { select: { employees: true } },
        },
      }),
      // Employees with no department — shown under their branch (or company)
      this.prisma.employee.findMany({
        where: { companyId, employmentStatus: 'ACTIVE', departmentId: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          designation: { select: { name: true } },
          branchId: true,
        },
        orderBy: { firstName: 'asc' },
      }),
    ]);

    return {
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        isHeadquarters: b.isHeadquarters,
        branchHead: b.headEmployee,
        hrHead: b.hrHead,
        employeeCount: b._count.employees,
        departments: b.departments.map((d) => ({
          id: d.id,
          name: d.name,
          head: d.head,
          branchHeads: d.branchHeads.map((dbh) => ({
            branchId: dbh.branchId,
            branchName: dbh.branch.name,
            head: dbh.head,
          })),
          memberCount: d._count.employees,
        })),
        membersWithoutDepartment: floatingEmployees.filter(
          (e) => e.branchId === b.id,
        ),
      })),
      unassignedEmployees: floatingEmployees.filter((e) => !e.branchId),
    };
  }

  async updateBranch(
    companyId: string,
    branchId: string,
    data: {
      name?: string;
      address?: string;
      country?: string | null;
      state?: string | null;
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      allowedRadiusMeters?: number | null;
      // v3.38.1 — clock-out policy (radius-enforced vs any location)
      clockOutRadiusEnforced?: boolean | null;
      // v3.45.0 — per-branch every-minute GPS tracking override (null = inherit company)
      breakMovementEnabled?: boolean | null;
      breakMovementRadiusMeters?: number | null;
      // v3.47.0 — per-branch payslip template / address / signatory overrides
      payslipTemplate?: string | null;
      payslipAddressMode?: string | null;
      payslipSignatoryName?: string | null;
      payslipSignatoryDesignation?: string | null;
      payslipSignatureUrl?: string | null;
      isHeadquarters?: boolean;
      headEmployeeId?: string | null;
      // v3.41.0 — per-branch HR head
      hrHeadEmployeeId?: string | null;
      // v3.9.9: per-branch attendance network policy
      wifiSsids?: string[] | null;
      officeIpAddress?: string | null;
      isIpRestrictionOn?: boolean | null;
      // v3.24.0 — statutory/contact + per-branch Employee ID template
      gstNumber?: string | null;
      panNumber?: string | null;
      contactPhone?: string | null;
      contactEmail?: string | null;
      employeeIdFormat?: string | null;
      employeeIdPrefix?: string | null;
      employeeIdDigits?: number | null;
    },
  ) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, companyId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    let headEmployeeId: string | null | undefined = undefined;
    if (data.headEmployeeId !== undefined) {
      if (data.headEmployeeId === null || data.headEmployeeId === '') {
        headEmployeeId = null;
      } else {
        const head = await this.prisma.employee.findFirst({
          where: { id: data.headEmployeeId, companyId },
          select: { id: true },
        });
        if (!head) {
          throw new BadRequestException('Branch head must be an employee of this company');
        }
        headEmployeeId = head.id;
      }
    }

    // v3.41.0 — per-branch HR head (null/'' clears it)
    let hrHeadEmployeeId: string | null | undefined = undefined;
    if (data.hrHeadEmployeeId !== undefined) {
      if (data.hrHeadEmployeeId === null || data.hrHeadEmployeeId === '') {
        hrHeadEmployeeId = null;
      } else {
        const hrHead = await this.prisma.employee.findFirst({
          where: { id: data.hrHeadEmployeeId, companyId },
          select: { id: true },
        });
        if (!hrHead) {
          throw new BadRequestException('Branch HR head must be an employee of this company');
        }
        hrHeadEmployeeId = hrHead.id;
      }
    }

    return this.prisma.branch.update({
      where: { id: branchId },
      data: {
        name: data.name,
        address: data.address,
        country: data.country,
        state: data.state,
        city: data.city,
        latitude: data.latitude,
        longitude: data.longitude,
        allowedRadiusMeters: data.allowedRadiusMeters,
        clockOutRadiusEnforced: data.clockOutRadiusEnforced ?? undefined,
        ...(data.breakMovementEnabled !== undefined
          ? { breakMovementEnabled: data.breakMovementEnabled }
          : {}),
        ...(data.breakMovementRadiusMeters !== undefined
          ? { breakMovementRadiusMeters: data.breakMovementRadiusMeters }
          : {}),
        ...(data.payslipTemplate !== undefined
          ? { payslipTemplate: data.payslipTemplate || null }
          : {}),
        ...(data.payslipAddressMode !== undefined
          ? { payslipAddressMode: data.payslipAddressMode || null }
          : {}),
        ...(data.payslipSignatoryName !== undefined
          ? { payslipSignatoryName: data.payslipSignatoryName || null }
          : {}),
        ...(data.payslipSignatoryDesignation !== undefined
          ? { payslipSignatoryDesignation: data.payslipSignatoryDesignation || null }
          : {}),
        ...(data.payslipSignatureUrl !== undefined
          ? { payslipSignatureUrl: data.payslipSignatureUrl || null }
          : {}),
        isHeadquarters: data.isHeadquarters,
        hrHeadEmployeeId,
        // v3.9.9: per-branch attendance network policy (null wifi → clear list)
        wifiSsids: data.wifiSsids === null ? { set: [] } : data.wifiSsids,
        officeIpAddress: data.officeIpAddress,
        isIpRestrictionOn: data.isIpRestrictionOn,
        gstNumber: data.gstNumber,
        panNumber: data.panNumber,
        contactPhone: data.contactPhone,
        contactEmail: data.contactEmail,
        employeeIdFormat: data.employeeIdFormat,
        employeeIdPrefix: data.employeeIdPrefix,
        employeeIdDigits: data.employeeIdDigits,
        ...(headEmployeeId !== undefined ? { headEmployeeId } : {}),
      },
      include: {
        headEmployee: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
    });
  }

  async deleteBranch(companyId: string, branchId: string) {
    // Verify it belongs to the company before deleting
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, companyId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const departmentCount = await this.prisma.department.count({
      where: { branchId },
    });
    if (departmentCount > 0) {
      throw new BadRequestException(
        `Cannot delete branch because it is assigned to ${departmentCount} department(s). Please reassign or remove them first.`,
      );
    }

    return this.prisma.branch.delete({ where: { id: branchId } });
  }

  // ==========================================
  // DEPARTMENTS
  // ==========================================

  async getDepartments(companyId: string) {
    return this.prisma.department.findMany({
      where: { companyId },
      // v3.40.1 — head + live member count travel with every department row
      // so the UI can show "who leads this department" and its roster size.
      include: {
        branch: true,
        head: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            profilePhoto: true,
          },
        },
        // v3.40.2 — per-branch heads for the same department
        branchHeads: {
          include: {
            head: { select: { id: true, firstName: true, lastName: true, role: true } },
            branch: { select: { id: true, name: true } },
          },
        },
        _count: { select: { employees: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async validateDepartmentHead(companyId: string, headId?: string | null) {
    if (!headId) return null;
    const head = await this.prisma.employee.findFirst({
      where: { id: headId, companyId },
      select: { id: true },
    });
    if (!head) {
      throw new NotFoundException('Selected department head does not exist in your organisation.');
    }
    return headId;
  }

  async createDepartment(
    companyId: string,
    name: string,
    branchId?: string,
    headId?: string,
  ) {
    // v3.40.1 — assign the department head directly on creation.
    const validatedHead = await this.validateDepartmentHead(companyId, headId);
    return this.prisma.department.create({
      data: {
        companyId,
        name,
        branchId,
        headId: validatedHead,
      },
      include: { head: { select: { id: true, firstName: true, lastName: true, role: true } } },
    });
  }

  // v3.40.1 — rename / re-branch / set the head of an existing department.
  async updateDepartment(
    companyId: string,
    departmentId: string,
    data: { name?: string; branchId?: string | null; headId?: string | null },
  ) {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, companyId },
      select: { id: true },
    });
    if (!dept) throw new NotFoundException('Department not found');

    const update: any = {};
    if (data.name !== undefined) {
      const name = (data.name || '').trim();
      if (!name) throw new BadRequestException('Department name cannot be empty.');
      update.name = name;
    }
    if (data.branchId !== undefined) update.branchId = data.branchId || null;
    if (data.headId !== undefined) {
      update.headId = await this.validateDepartmentHead(companyId, data.headId);
    }
    return this.prisma.department.update({
      where: { id: departmentId },
      data: update,
      include: { head: { select: { id: true, firstName: true, lastName: true, role: true } } },
    });
  }

  // v3.40.1 — department-wise roster.
  async getDepartmentMembers(companyId: string, departmentId: string) {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, companyId },
      select: { id: true, name: true, headId: true },
    });
    if (!dept) throw new NotFoundException('Department not found');
    return this.prisma.employee.findMany({
      where: { departmentId, companyId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        employeeCode: true,
        profilePhoto: true,
        isActive: true,
        employmentStatus: true,
        reportingManagerId: true,
        designation: { select: { name: true, color: true } },
      },
      orderBy: { firstName: 'asc' },
    });
  }

  // v3.40.1 — add employees to a department (bulk). Employees already in
  // another department are MOVED here (reassignment), matching the
  // "assign a department" bulk action in the directory.
  async addDepartmentMembers(
    companyId: string,
    departmentId: string,
    employeeIds: string[],
  ) {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, companyId },
      select: { id: true, name: true },
    });
    if (!dept) throw new NotFoundException('Department not found');
    const ids = [...new Set((employeeIds || []).filter(Boolean))];
    if (ids.length === 0) {
      throw new BadRequestException('No employees selected.');
    }
    const members = await this.prisma.employee.findMany({
      where: { id: { in: ids }, companyId },
      select: { id: true },
    });
    if (members.length !== ids.length) {
      throw new BadRequestException(
        'One or more selected employees do not exist in your organisation.',
      );
    }
    await this.prisma.employee.updateMany({
      where: { id: { in: ids }, companyId },
      data: { departmentId },
    });
    return { departmentId, assigned: ids.length, department: dept.name };
  }

  // v3.40.2 — per-branch department heads: the same department can have a
  // DIFFERENT head per branch. The branch head is the department's default
  // reporting manager for members of that branch, taking priority over the
  // department-wide head.
  async setDepartmentBranchHead(
    companyId: string,
    departmentId: string,
    branchId: string,
    headId: string | null,
  ) {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, companyId },
      select: { id: true, name: true },
    });
    if (!dept) throw new NotFoundException('Department not found');
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, companyId },
      select: { id: true, name: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    if (!headId) {
      await this.prisma.departmentBranchHead.deleteMany({
        where: { departmentId, branchId, companyId },
      });
      return { departmentId, branchId, headId: null };
    }
    const head = await this.prisma.employee.findFirst({
      where: { id: headId, companyId },
      select: { id: true },
    });
    if (!head) {
      throw new NotFoundException('Selected head does not exist in your organisation.');
    }
    await this.prisma.departmentBranchHead.upsert({
      where: {
        departmentId_branchId: { departmentId, branchId },
      },
      create: { companyId, departmentId, branchId, headId },
      update: { headId },
    });
    return { departmentId, branchId, headId, department: dept.name, branch: branch.name };
  }

  async removeDepartmentBranchHead(
    companyId: string,
    departmentId: string,
    branchId: string,
  ) {
    const removed = await this.prisma.departmentBranchHead.deleteMany({
      where: { departmentId, branchId, companyId },
    });
    if (removed.count === 0) {
      throw new NotFoundException('No branch-wise head set for this department/branch pair.');
    }
    return { departmentId, branchId, removed: true };
  }

  // v3.40.1 — remove one employee from the department (unassign only when
  // the employee actually belongs to this department).
  async removeDepartmentMember(
    companyId: string,
    departmentId: string,
    employeeId: string,
  ) {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, companyId },
      select: { id: true },
    });
    if (!dept) throw new NotFoundException('Department not found');
    const member = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId, departmentId },
      select: { id: true },
    });
    if (!member) {
      throw new NotFoundException('Employee is not in this department.');
    }
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { departmentId: null },
    });
    return { departmentId, removed: employeeId };
  }

  async deleteDepartment(companyId: string, departmentId: string) {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, companyId },
    });
    if (!dept) throw new NotFoundException('Department not found');

    const employeeCount = await this.prisma.employee.count({
      where: { departmentId },
    });
    if (employeeCount > 0) {
      throw new BadRequestException(
        `Cannot delete department because it is assigned to ${employeeCount} employee(s). Please reassign them first.`,
      );
    }

    const requisitionCount = await this.prisma.jobRequisition.count({
      where: { departmentId, status: { notIn: ['CLOSED', 'CANCELLED'] } },
    });
    if (requisitionCount > 0) {
      throw new BadRequestException(
        `Cannot delete department because it is linked to ${requisitionCount} active job requisition(s).`,
      );
    }

    const roleCount = await this.prisma.role.count({
      where: { departmentId },
    });
    if (roleCount > 0) {
      throw new BadRequestException(
        `Cannot delete department because it is assigned to ${roleCount} role(s). Please remove or reassign them first.`,
      );
    }

    return this.prisma.department.delete({ where: { id: departmentId } });
  }

  // ==========================================
  // ROLES
  // ==========================================

  async getRoles(companyId: string) {
    return this.prisma.role.findMany({
      where: { companyId },
      include: { department: true }, // Include department details if assigned
      orderBy: { createdAt: 'asc' },
    });
  }

  async createRole(companyId: string, name: string, departmentId?: string) {
    return this.prisma.role.create({
      data: {
        companyId,
        name,
        departmentId,
      },
    });
  }

  async deleteRole(companyId: string, roleId: string) {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, companyId },
    });
    if (!role) throw new NotFoundException('Role not found');

    const employeeCount = await this.prisma.employee.count({
      where: { roleId },
    });
    if (employeeCount > 0) {
      throw new BadRequestException(
        `Cannot delete role because it is assigned to ${employeeCount} employee(s). Please reassign them first.`,
      );
    }

    return this.prisma.role.delete({ where: { id: roleId } });
  }

  // ==========================================
  // DESIGNATIONS & PERMISSIONS
  // ==========================================

  async getDesignations(companyId: string) {
    let designations = await this.prisma.designation.findMany({
      where: { companyId },
      include: {
        _count: {
          select: { employees: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    // Workspaces created before Designation was introduced stored the job
    // titles selected during setup as legacy roles. Promote those titles the
    // first time they are requested so recruitment forms have valid IDs to use.
    if (designations.length === 0) {
      const legacyRoles = await this.prisma.role.findMany({
        where: { companyId },
        select: { name: true },
      });

      if (legacyRoles.length > 0) {
        await this.prisma.designation.createMany({
          data: legacyRoles.map((role) => ({
            companyId,
            name: role.name,
            baseRole: 'EMPLOYEE',
          })),
          skipDuplicates: true,
        });

        designations = await this.prisma.designation.findMany({
          where: { companyId },
          include: {
            _count: {
              select: { employees: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        });
      }
    }

    return designations.map((d) => ({
      ...d,
      employeeCount: d._count.employees,
    }));
  }

  async getDesignationById(companyId: string, id: string) {
    const designation: any = await this.prisma.designation.findFirst({
      where: { id, companyId },
      include: {
        _count: {
          select: {
            employees: true,
            jobRequisitions: true,
            manpowerRequisitions: true,
          },
        },
        employees: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            email: true,
            profilePhoto: true,
            department: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });

    if (!designation) {
      throw new NotFoundException('Designation not found');
    }

    return {
      ...designation,
      employeeCount: designation._count?.employees ?? 0,
      jobRequisitionsCount: designation._count?.jobRequisitions ?? 0,
      manpowerRequisitionsCount: designation._count?.manpowerRequisitions ?? 0,
    };
  }

  /**
   * Designation permission keys must come from the plan module registry so
   * the designation editor, the workspace sidebar and plan enforcement all
   * speak the same vocabulary (see MODULE_REGISTRY in
   * platform/subscriptions/module-registry.ts). Legacy stored spellings
   * (messaging, shift-swaps, analytics) are auto-accepted via
   * LEGACY_MODULE_ALIASES and normalized to their canonical registry key
   * before persisting; canonical keys are left untouched.
   *
   * Empty arrays / empty objects stay legal — downstream they mean "use the
   * role defaults", so only non-empty input is key-validated. Unknown keys
   * throw a BadRequestException naming every offending key.
   */
  private normalizeDesignationModuleKeys(dto: {
    sidebarModules?: string[];
    dashboardWidgets?: string[];
    modulePermissions?: Record<string, any>;
  }): {
    sidebarModules?: string[];
    dashboardWidgets?: string[];
    modulePermissions?: Record<string, any>;
  } {
    const toCanonical = (key: string): string =>
      LEGACY_MODULE_ALIASES[key] ?? key;

    const isKnown = (key: string): boolean =>
      KNOWN_PLAN_MODULE_KEYS.has(key) || LEGACY_MODULE_ALIASES[key] !== undefined;

    // Widget keys are a separate namespace from module keys: they mirror the
    // frontend DASHBOARD_WIDGETS registry and are consumed by
    // PermissionContext.isWidgetEnabled — module keys are invalid here.
    const DESIGNATION_WIDGET_KEYS = [
      'welcome_banner',
      'clock_in_widget',
      'attendance_stats',
      'employee_stats',
      'leave_balance',
      'leave_balances_table',
      'team_activity',
      'announcements',
      'quick_actions',
      'team_overview',
      'quick_reports',
      'payroll_summary',
    ];

    // modulePermissions keys written before the canonical registry that the
    // PermissionsGuard still consumes verbatim — accepted, never rewritten.
    const LEGACY_PERMISSION_KEYS = new Set(['shifts']);

    const assertKnown = (field: string, keys: string[]) => {
      const unknown = keys.filter((k) => !isKnown(k));
      if (unknown.length > 0) {
        throw new BadRequestException(
          `Unknown ${field} key(s): ${unknown
            .map((k) => `"${k}"`)
            .join(', ')}. Valid keys come from the plan module registry (GET /organization/subscription/modules → registry); legacy aliases (messaging, shift-swaps, analytics) are accepted automatically.`,
        );
      }
    };

    const assertKnownWidgets = (field: string, keys: string[]) => {
      const unknown = keys.filter(
        (k) => !DESIGNATION_WIDGET_KEYS.includes(k),
      );
      if (unknown.length > 0) {
        throw new BadRequestException(
          `Unknown ${field} key(s): ${unknown
            .map((k) => `"${k}"`)
            .join(', ')}. Valid widget keys: ${DESIGNATION_WIDGET_KEYS.join(', ')}.`,
        );
      }
    };

    const normalizeList = (
      field: string,
      list: string[] | undefined,
    ): string[] | undefined => {
      if (list === undefined) return undefined;
      if (list.length === 0) return list; // empty = "use role defaults"
      assertKnown(field, list);
      // Normalize aliases to canonical and de-duplicate mixed spellings
      // (["messaging", "messages"] collapses to ["messages"]).
      const out: string[] = [];
      for (const key of list) {
        const canonical = toCanonical(key);
        if (!out.includes(canonical)) out.push(canonical);
      }
      return out;
    };

    const normalizeWidgetList = (
      field: string,
      list: string[] | undefined,
    ): string[] | undefined => {
      if (list === undefined) return undefined;
      if (list.length === 0) return list; // empty = "use role defaults"
      assertKnownWidgets(field, list);
      return Array.from(new Set(list));
    };

    const sidebarModules = normalizeList('sidebarModules', dto.sidebarModules);
    const dashboardWidgets = normalizeWidgetList(
      'dashboardWidgets',
      dto.dashboardWidgets,
    );

    let modulePermissions: Record<string, any> | undefined;
    if (
      dto.modulePermissions !== undefined &&
      dto.modulePermissions !== null &&
      typeof dto.modulePermissions === 'object' &&
      !Array.isArray(dto.modulePermissions)
    ) {
      const keys = Object.keys(dto.modulePermissions);
      if (keys.length > 0) {
        const unknown = keys.filter(
          (k) => !isKnown(k) && !LEGACY_PERMISSION_KEYS.has(k),
        );
        if (unknown.length > 0) {
          throw new BadRequestException(
            `Unknown modulePermissions key(s): ${unknown
              .map((k) => `"${k}"`)
              .join(', ')}. Valid keys come from the plan module registry (GET /organization/subscription/modules → registry); legacy keys (messaging, shift-swaps, analytics, shifts) are accepted automatically.`,
          );
        }
        modulePermissions = {};
        for (const key of keys) {
          // Last spelling wins when both a legacy and a canonical key arrive;
          // legacy permission keys (e.g. "shifts") are kept verbatim because
          // the PermissionsGuard still looks them up by their stored name.
          modulePermissions[
            LEGACY_PERMISSION_KEYS.has(key) ? key : toCanonical(key)
          ] = dto.modulePermissions[key];
        }
      } else {
        modulePermissions = dto.modulePermissions;
      }
    }

    return { sidebarModules, dashboardWidgets, modulePermissions };
  }

  async createDesignation(companyId: string, dto: CreateDesignationDto) {
    const normalized = this.normalizeDesignationModuleKeys({
      sidebarModules: dto.sidebarModules,
      dashboardWidgets: dto.dashboardWidgets,
      modulePermissions: dto.modulePermissions,
    });

    return this.prisma.designation.create({
      data: {
        companyId,
        name: dto.name,
        description: dto.description,
        baseRole: dto.baseRole,
        color: dto.color || '#6366F1',
        sidebarModules: normalized.sidebarModules ?? [],
        modulePermissions: normalized.modulePermissions ?? {},
        dashboardWidgets: normalized.dashboardWidgets ?? [],
      },
    });
  }

  async updateDesignation(
    companyId: string,
    id: string,
    dto: UpdateDesignationDto,
  ) {
    const designation = await this.prisma.designation.findFirst({
      where: { id, companyId },
    });
    if (!designation) throw new NotFoundException('Designation not found');

    return this.prisma.designation.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.baseRole !== undefined && { baseRole: dto.baseRole }),
      },
    });
  }

  async updateDesignationPermissions(
    companyId: string,
    id: string,
    dto: UpdateDesignationPermissionsDto,
  ) {
    const designation = await this.prisma.designation.findFirst({
      where: { id, companyId },
    });
    if (!designation) throw new NotFoundException('Designation not found');

    const normalized = this.normalizeDesignationModuleKeys({
      sidebarModules: dto.sidebarModules,
      dashboardWidgets: dto.dashboardWidgets,
      modulePermissions: dto.modulePermissions,
    });

    return this.prisma.designation.update({
      where: { id },
      data: {
        // v3.38.0 FIX — partial PATCHes wiped the omitted fields (every DTO
        // field is optional). Only overwrite what the caller actually sent.
        ...(dto.sidebarModules !== undefined
          ? { sidebarModules: normalized.sidebarModules ?? [] }
          : {}),
        ...(dto.modulePermissions !== undefined
          ? { modulePermissions: normalized.modulePermissions ?? {} }
          : {}),
        ...(dto.dashboardWidgets !== undefined
          ? { dashboardWidgets: normalized.dashboardWidgets ?? [] }
          : {}),
      },
    });
  }

  async deleteDesignation(companyId: string, id: string) {
    const designation = await this.prisma.designation.findFirst({
      where: { id, companyId },
    });
    if (!designation) throw new NotFoundException('Designation not found');
    if (designation.isDefault) {
      throw new ForbiddenException('Cannot delete default system designation');
    }

    const employeeCount = await this.prisma.employee.count({
      where: { designationId: id },
    });
    if (employeeCount > 0) {
      throw new BadRequestException(
        `Cannot delete designation because it is assigned to ${employeeCount} employee(s). Please reassign them first.`,
      );
    }

    const activeRequisitions = await this.prisma.jobRequisition.count({
      where: { designationId: id, status: { notIn: ['CLOSED', 'CANCELLED'] } },
    });
    if (activeRequisitions > 0) {
      throw new BadRequestException(
        `Cannot delete designation because it is linked to ${activeRequisitions} active job requisition(s).`,
      );
    }

    const activeManpower = await this.prisma.manpowerRequisition.count({
      where: {
        designationId: id,
        status: { notIn: ['REJECTED', 'CANCELLED'] },
      },
    });
    if (activeManpower > 0) {
      throw new BadRequestException(
        `Cannot delete designation because it is linked to ${activeManpower} active manpower requisition(s).`,
      );
    }

    return this.prisma.designation.delete({
      where: { id },
    });
  }

  /**
   * Get tenant subscription overview, resource usage and available plans
   */
  async getSubscriptionOverview(companyId: string) {
    let subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
      include: {
        plan: {
          include: {
            entitlements: true,
          },
        },
      },
    });

    // If subscription is missing, auto-create the Freemium fallback
    if (!subscription) {
      const freePlan = await this.prisma.platformPlan.findFirst({
        where: { code: 'PLAN_FREE' },
        include: { entitlements: true },
      });

      if (freePlan) {
        const config = await this.settings.getConfig();
        const now = new Date();
        const freemiumEndsAt = addMonths(now, config.freemiumMonths || 3);
        subscription = await this.prisma.subscription.create({
          data: {
            companyId,
            planId: freePlan.id,
            billingCycle: 'ANNUAL',
            status: 'ACTIVE',
            startDate: now,
            freemiumEndsAt,
            currentPeriodEnd: freemiumEndsAt,
          },
          include: {
            plan: {
              include: {
                entitlements: true,
              },
            },
          },
        });
      }
    }

    const [
      activeEmployeesCount,
      totalDocumentsCount,
      availablePlans,
      recentInvoices,
    ] = await Promise.all([
      this.prisma.employee.count({
        where: { companyId, exitRecord: null },
      }),
      this.prisma.document.count({
        where: { companyId },
      }),
      this.prisma.platformPlan.findMany({
        where: { isPublic: true, isActive: true },
        orderBy: { monthlyPrice: 'asc' },
        include: { entitlements: true },
      }),
      this.prisma.invoice.findMany({
        where: { companyId },
        take: 5,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // v3.9: seats PRE-PAID by the org (buy-seats flow) are the effective cap;
    // legacy orgs keep the plan-wide maxEmployees.
    const seatsPaid = (subscription as any)?.seatsPaid ?? null;
    const maxEmployees =
      seatsPaid ?? subscription?.plan?.maxEmployees ?? 25;
    const maxStorageGb = subscription?.plan?.maxStorageGb ?? 5;
    const estimatedStorageGb = Number(
      (totalDocumentsCount * 0.005 + 0.1).toFixed(2),
    );

    const currentPeriodEnd = subscription?.currentPeriodEnd
      ? new Date(subscription.currentPeriodEnd)
      : new Date();
    const now = new Date();
    const daysRemaining = Math.max(
      0,
      Math.ceil(
        (currentPeriodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
      ),
    );

    return {
      subscription: subscription
        ? {
            id: subscription.id,
            status: subscription.status,
            billingCycle: subscription.billingCycle,
            startDate: subscription.startDate,
            currentPeriodEnd: subscription.currentPeriodEnd,
            trialEndsAt: (subscription as any).freemiumEndsAt,
            freemiumEndsAt: (subscription as any).freemiumEndsAt,
            contractStartsAt: (subscription as any).contractStartsAt,
            contractEndsAt: (subscription as any).contractEndsAt,
            daysRemaining,
            plan: {
              id: subscription.plan.id,
              name: subscription.plan.name,
              code: subscription.plan.code,
              description: subscription.plan.description,
              monthlyPrice: Number(subscription.plan.monthlyPrice),
              annualPrice: Number(subscription.plan.annualPrice),
              currency: subscription.plan.currency,
              maxEmployees: subscription.plan.maxEmployees,
              maxStorageGb: subscription.plan.maxStorageGb,
              trialDays: subscription.plan.trialDays,
            },
            entitlements: subscription.plan.entitlements.map((e) => ({
              moduleKey: e.moduleKey,
              isEnabled: e.isEnabled,
            })),
          }
        : null,
      usage: {
        activeEmployees: activeEmployeesCount,
        maxEmployees,
        seatsPaid,
        employeeUsagePct: Math.min(
          100,
          Math.round((activeEmployeesCount / maxEmployees) * 100),
        ),
        storageUsedGb: estimatedStorageGb,
        maxStorageGb,
        storageUsagePct: Math.min(
          100,
          Math.round((estimatedStorageGb / maxStorageGb) * 100),
        ),
      },
      availablePlans: availablePlans.map((p) => ({
        id: p.id,
        name: p.name,
        code: p.code,
        description: p.description,
        monthlyPrice: Number(p.monthlyPrice),
        annualPrice: Number(p.annualPrice),
        currency: p.currency,
        maxEmployees: p.maxEmployees,
        maxStorageGb: p.maxStorageGb,
        trialDays: p.trialDays,
        entitlements: p.entitlements.map((e) => ({
          moduleKey: e.moduleKey,
          isEnabled: e.isEnabled,
        })),
      })),
      recentInvoices: recentInvoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        amountDue: Number(inv.amountDue),
        amountPaid: Number(inv.amountPaid),
        currency: inv.currency,
        status: inv.status,
        dueDate: inv.dueDate,
        paidAt: inv.paidAt,
        createdAt: inv.createdAt,
      })),
    };
  }

  /**
   * Get all invoices for this tenant organization
   */
  async getCompanyInvoices(companyId: string) {
    const invoices = await this.prisma.invoice.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      include: {
        payments: {
          orderBy: { createdAt: 'desc' },
        },
        subscription: {
          include: { plan: true },
        },
      },
    });

    return invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      amountDue: Number(inv.amountDue),
      amountPaid: Number(inv.amountPaid),
      currency: inv.currency,
      status: inv.status,
      dueDate: inv.dueDate,
      paidAt: inv.paidAt,
      createdAt: inv.createdAt,
      planName: inv.subscription?.plan?.name || 'Subscription Plan',
      payments: inv.payments.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        currency: p.currency,
        gateway: p.gateway,
        status: p.status,
        createdAt: p.createdAt,
      })),
    }));
  }

  /**
   * Get single invoice detail with full company tax & payment records
   */
  async getCompanyInvoiceById(companyId: string, invoiceId: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
      include: {
        company: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            gstin: true,
            pan: true,
            address: true,
            city: true,
            state: true,
            country: true,
            pincode: true,
          },
        },
        subscription: {
          include: {
            plan: true,
          },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!invoice) throw new NotFoundException('Invoice not found');

    return {
      ...invoice,
      amountDue: Number(invoice.amountDue),
      amountPaid: Number(invoice.amountPaid),
      payments: invoice.payments.map((p) => ({
        ...p,
        amount: Number(p.amount),
      })),
    };
  }
}
