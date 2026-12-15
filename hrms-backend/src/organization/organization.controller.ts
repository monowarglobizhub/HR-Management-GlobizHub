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

  // Helper to ensure only Admins/HR can modify the organization structure
  private checkAdminAccess(role: string) {
    if (role !== 'SUPER_ADMIN' && role !== 'HR_HEAD' && role !== 'OWNER') {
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
      isHeadquarters?: boolean;
      headEmployeeId?: string | null;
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
    this.checkAdminAccess(req.user.role);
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
      isHeadquarters?: boolean;
      headEmployeeId?: string | null;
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
    this.checkAdminAccess(req.user.role);
    return this.organizationService.updateBranch(req.user.companyId, id, body);
  }

  @Delete('branches/:id')
  async deleteBranch(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.role);
    return this.organizationService.deleteBranch(req.user.companyId, id);
  }

  // --- DEPARTMENTS ---
  @Get('departments')
  async getDepartments(@Request() req) {
    return this.organizationService.getDepartments(req.user.companyId);
  }

  @Post('departments')
  async createDepartment(
    @Request() req,
    @Body() body: { name: string; branchId?: string },
  ) {
    this.checkAdminAccess(req.user.role);
    return this.organizationService.createDepartment(
      req.user.companyId,
      body.name,
      body.branchId,
    );
  }

  @Delete('departments/:id')
  async deleteDepartment(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.role);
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
    this.checkAdminAccess(req.user.role);
    return this.organizationService.createRole(
      req.user.companyId,
      body.name,
      body.departmentId,
    );
  }

  @Delete('roles/:id')
  async deleteRole(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.role);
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
    this.checkAdminAccess(req.user.role);
    return this.organizationService.createDesignation(req.user.companyId, body);
  }

  @Patch('designations/:id')
  async updateDesignation(
    @Request() req,
    @Param('id') id: string,
    @Body() body: UpdateDesignationDto,
  ) {
    this.checkAdminAccess(req.user.role);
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
    this.checkAdminAccess(req.user.role);
    return this.organizationService.updateDesignationPermissions(
      req.user.companyId,
      id,
      body,
    );
  }

  @Delete('designations/:id')
  async deleteDesignation(@Request() req, @Param('id') id: string) {
    this.checkAdminAccess(req.user.role);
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
