import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  ForbiddenException,
  Patch,
} from '@nestjs/common';
import { OrganizationService } from './organization.service';
import { AuthGuard } from '../auth/auth.guard';
import { CreateDesignationDto } from './dto/create-designation.dto';
import { UpdateDesignationDto } from './dto/update-designation.dto';
import { UpdateDesignationPermissionsDto } from './dto/update-designation-permissions.dto';

@Controller('organization')
@UseGuards(AuthGuard) // Protect all routes with JWT
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  // Helper to ensure only Admins/HR can modify the organization structure.
  // v3.40.1 — accepts the effectiveRoles union (multiple roles per user).
  private checkAdminAccess(role: string | string[]) {
    const roles = Array.isArray(role) ? role : [role];
    if (!roles.some((r) => ['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(r || ''))) {
      throw new ForbiddenException(
        'Only Admins or HR can modify organizational structure.',
      );
    }
  }

  // v3.25.0 — setup checklist for the getting-started guide (owner/HR dashboards)
  @Get('setup-progress')
  async setupProgress(@Request() req) {
    return this.organizationService.setupProgress(req.user.companyId);
  }

  // --- BRANCHES ---
  @Get('branches')
  async getBranches(@Request() req) {
    return this.organizationService.getBranches(req.user.companyId);
  }

  @Post('branches')
  async createBranch(
    @Request() req,
    @Body()
    body: {
      name: string;
      address?: string;
      country?: string | null;
      state?: string | null;
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      allowedRadiusMeters?: number | null;
      clockOutRadiusEnforced?: boolean | null;
      breakMovementEnabled?: boolean | null;
      breakMovementRadiusMeters?: number | null;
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
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.createBranch(req.user.companyId, body);
  }

  @Patch('branches/:id')
  async updateBranch(
    @Request() req,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      address?: string;
      country?: string | null;
      state?: string | null;
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      allowedRadiusMeters?: number | null;
      clockOutRadiusEnforced?: boolean | null;
      breakMovementEnabled?: boolean | null;
      breakMovementRadiusMeters?: number | null;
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
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.updateBranch(req.user.companyId, id, body);
  }

  @Delete('branches/:id')
  async deleteBranch(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.deleteBranch(req.user.companyId, id);
  }

  // --- DEPARTMENTS ---
  // v3.41.0 — full reporting hierarchy: branch (branch head + HR head)
  // → departments (dept head + per-branch heads + member counts) → members.
  @Get('hierarchy')
  async getOrgHierarchy(@Request() req) {
    return this.organizationService.getOrgHierarchy(req.user.companyId);
  }

  @Get('departments')
  async getDepartments(@Request() req) {
    return this.organizationService.getDepartments(req.user.companyId);
  }

  @Post('departments')
  async createDepartment(
    @Request() req,
    @Body() body: { name: string; branchId?: string; headId?: string },
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.createDepartment(
      req.user.companyId,
      body.name,
      body.branchId,
      body.headId,
    );
  }

  // v3.40.1 — rename a department / set its head (the department's default
  // reporting manager) after creation.
  @Patch('departments/:id')
  async updateDepartment(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { name?: string; branchId?: string | null; headId?: string | null },
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.updateDepartment(
      req.user.companyId,
      id,
      body,
    );
  }

  // v3.40.1 — department-wise roster: everyone currently in the department.
  @Get('departments/:id/employees')
  async getDepartmentMembers(@Request() req, @Param('id') id: string) {
    return this.organizationService.getDepartmentMembers(req.user.companyId, id);
  }

  // v3.40.1 — add employees to a department (bulk; also reassigns between
  // departments — an employee already in another department moves here).
  @Post('departments/:id/employees')
  async addDepartmentMembers(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { employeeIds: string[] },
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.addDepartmentMembers(
      req.user.companyId,
      id,
      body.employeeIds || [],
    );
  }

  // v3.40.2 — per-branch department heads (same department, different head
  // per branch). Set/clear with branchId + optional headId.
  @Post('departments/:id/branch-heads')
  async setDepartmentBranchHead(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { branchId: string; headId?: string | null },
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.setDepartmentBranchHead(
      req.user.companyId,
      id,
      body.branchId,
      body.headId ?? null,
    );
  }

  @Delete('departments/:id/branch-heads/:branchId')
  async removeDepartmentBranchHead(
    @Request() req,
    @Param('id') id: string,
    @Param('branchId') branchId: string,
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.removeDepartmentBranchHead(
      req.user.companyId,
      id,
      branchId,
    );
  }

  // v3.40.1 — remove one employee from the department (clears the link).
  @Delete('departments/:id/employees/:employeeId')
  async removeDepartmentMember(
    @Request() req,
    @Param('id') id: string,
    @Param('employeeId') employeeId: string,
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.removeDepartmentMember(
      req.user.companyId,
      id,
      employeeId,
    );
  }

  @Delete('departments/:id')
  async deleteDepartment(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.deleteDepartment(req.user.companyId, id);
  }

  // --- ROLES ---
  @Get('roles')
  async getRoles(@Request() req) {
    return this.organizationService.getRoles(req.user.companyId);
  }

  @Post('roles')
  async createRole(
    @Request() req,
    @Body() body: { name: string; departmentId?: string },
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.createRole(
      req.user.companyId,
      body.name,
      body.departmentId,
    );
  }

  @Delete('roles/:id')
  async deleteRole(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.deleteRole(req.user.companyId, id);
  }

  // --- DESIGNATIONS ---
  @Get('designations')
  async getDesignations(@Request() req) {
    return this.organizationService.getDesignations(req.user.companyId);
  }

  @Get('designations/:id')
  async getDesignationById(@Request() req, @Param('id') id: string) {
    return this.organizationService.getDesignationById(req.user.companyId, id);
  }

  @Post('designations')
  async createDesignation(@Request() req, @Body() body: CreateDesignationDto) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.createDesignation(req.user.companyId, body);
  }

  @Patch('designations/:id')
  async updateDesignation(
    @Request() req,
    @Param('id') id: string,
    @Body() body: UpdateDesignationDto,
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.updateDesignation(
      req.user.companyId,
      id,
      body,
    );
  }

  @Patch('designations/:id/permissions')
  async updateDesignationPermissions(
    @Request() req,
    @Param('id') id: string,
    @Body() body: UpdateDesignationPermissionsDto,
  ) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.updateDesignationPermissions(
      req.user.companyId,
      id,
      body,
    );
  }

  @Delete('designations/:id')
  async deleteDesignation(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.effectiveRoles ?? req.user.role);
    return this.organizationService.deleteDesignation(req.user.companyId, id);
  }

  // --- SUBSCRIPTION & BILLING (TENANT SELF-SERVICE) ---
  @Get('subscription')
  async getSubscription(@Request() req) {
    return this.organizationService.getSubscriptionOverview(req.user.companyId);
  }

  @Get('billing/invoices')
  async getBillingInvoices(@Request() req) {
    return this.organizationService.getCompanyInvoices(req.user.companyId);
  }

  @Get('billing/invoices/:id')
  async getBillingInvoiceById(@Request() req, @Param('id') id: string) {
    return this.organizationService.getCompanyInvoiceById(
      req.user.companyId,
      id,
    );
  }
}
