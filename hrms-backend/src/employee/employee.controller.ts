import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Body,
  Param,
  Query,
  Delete,
  UseGuards,
  Request,
  Response,
  ForbiddenException,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import type { Response as ExpressResponse } from 'express';

import { EmployeeService } from './employee.service';
import { EmployeeImportExportService } from './employee-import-export.service';
import { AuthGuard } from '../auth/auth.guard';
import { ProfilePhotoFile } from './profile-photo.util';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { QueryEmployeesDto } from './dto/query-employees.dto';
import { BulkImportEmployeesDto } from './dto/bulk-import-employee.dto';
import { BulkAssignDepartmentDto } from './dto/bulk-assign-department.dto';
import { SetHrBranchAccessDto } from './dto/hr-branch-access.dto';
// v3.39.0 — bulk deactivation from the employees directory multi-select
import { BulkDeactivateEmployeesDto } from './dto/bulk-deactivate-employees.dto';
// S-01: typed DTO that whitelists only self-editable profile fields
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
// v3.18: employee self-service income-tax regime choice (drives monthly TDS)
import { UpdateTaxRegimeDto } from '../insurance/dto/insurance.dto';
import {
  CreateDirectEmployeeDto,
  LoginAccessDto,
  WhatsAppResetLinkDto,
} from './dto/login-access.dto';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';

@Controller('employees')
@UseGuards(AuthGuard, PermissionsGuard)
export class EmployeeController {
  constructor(
    private readonly employeeService: EmployeeService,
    private readonly importExportService: EmployeeImportExportService,
  ) {}

  @Get()
  async getDirectory(@Request() req, @Query() query: QueryEmployeesDto) {
    return this.employeeService.findAllByCompany(req.user.companyId, query, req.user.sub);
  }

  // #11: Direct create for staff WITHOUT an email (security guards, field
  // workers) — no invite email; credentials are issued by the admin
  @Post('direct')
  @RequirePermissions('employee.create')
  async createDirectEmployee(
    @Request() req,
    @Body() dto: CreateDirectEmployeeDto,
  ) {
    return this.employeeService.createDirectEmployee(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  @Post('invite')
  @RequirePermissions('employee.create')
  async inviteEmployee(@Request() req, @Body() dto: CreateEmployeeDto) {
    return this.employeeService.inviteEmployee(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  @Post('bulk-import')
  @RequirePermissions('employee.create')
  async bulkImportEmployees(
    @Request() req,
    @Body() dto: BulkImportEmployeesDto,
  ) {
    return this.employeeService.bulkImportEmployees(
      req.user.companyId,
      dto.employees,
      req.user.sub,
      {
        salaryBasis: dto.salaryBasis,
        // v3.39.0 — salary-template mapping for the import
        salaryTemplateId: dto.salaryTemplateId,
      },
    );
  }

  // v3.39.0 — bulk deactivation from the employees directory multi-select.
  // Declared beside bulk-import so the literal path wins over the :id routes.
  @Post('bulk-deactivate')
  @RequirePermissions('employee.edit')
  async bulkDeactivateEmployees(
    @Request() req,
    @Body() dto: BulkDeactivateEmployeesDto,
  ) {
    return this.employeeService.bulkDeactivateEmployees(
      req.user.companyId,
      dto.employeeIds,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  // v3.42.1 — bulk RE-activation: mirror of bulk-deactivate. Declared beside
  // it so the literal path wins over the :id routes. Un-blocks app logins
  // that were disabled by a bulk deactivation.
  @Post('bulk-activate')
  @RequirePermissions('employee.edit')
  async bulkActivateEmployees(
    @Request() req,
    @Body() dto: BulkDeactivateEmployeesDto,
  ) {
    return this.employeeService.bulkActivateEmployees(
      req.user.companyId,
      dto.employeeIds,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  // v3.40.1 — bulk "assign a department" from the directory multi-select.
  @Post('bulk-assign-department')
  @RequirePermissions('employee.edit')
  async bulkAssignDepartment(
    @Request() req,
    @Body() dto: BulkAssignDepartmentDto,
  ) {
    return this.employeeService.bulkAssignDepartment(
      req.user.companyId,
      dto.employeeIds,
      dto.departmentId ?? null,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  // v3.40.5 — HR branch jurisdiction: view / replace the branch list an
  // HR Head manages. Empty list = company-wide (all branches).
  @Get(':id/hr-branch-access')
  @RequirePermissions('employee.edit')
  async getHrBranchAccess(@Request() req, @Param('id') id: string) {
    return this.employeeService.getHrBranchAccess(req.user.companyId, id);
  }

  @Put(':id/hr-branch-access')
  @RequirePermissions('employee.edit')
  async setHrBranchAccess(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: SetHrBranchAccessDto,
  ) {
    return this.employeeService.setHrBranchAccess(
      req.user.companyId,
      id,
      dto.branchIds || [],
      req.user.sub,
    );
  }

  // v3.22: standardized bulk-import template (.xlsx, "Employees" header +
  // sample rows and an "Instructions" sheet). Declared before the :id routes
  // so the literal path wins over GET :id/export.
  @Get('import-template')
  @RequirePermissions('employee.create')
  async downloadImportTemplate(@Response() res: ExpressResponse) {
    const buffer =
      await this.importExportService.generateImportTemplateWorkbook();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="employees-import-template.xlsx"',
    );
    return res.status(200).send(buffer);
  }

  // v3.22: company-wide employee export. branchId=all → "All Employees" sheet
  // plus one sheet per branch (branchless rows land in "No Branch"); a
  // specific branchId → that branch only; format=csv → single flat file with
  // the same columns. Same binary-response pattern as the payroll xlsx routes.
  @Get('export')
  @RequirePermissions('employee.manage')
  async exportEmployees(
    @Request() req,
    @Query('branchId') branchId: string | undefined,
    @Query('format') format: string | undefined,
    @Query('employmentType') employmentType: string | undefined,
    @Query('statutory') statutory: string | undefined,
    @Query('journeyPhase') journeyPhase: string | undefined,
    @Query('joinedFrom') joinedFrom: string | undefined,
    @Query('joinedTo') joinedTo: string | undefined,
    @Response() res: ExpressResponse,
  ) {
    const scope = branchId || 'all';
    // v3.23.0 — the export honours the same journey / statutory / DOJ filters
    // as the directory, so "what you filtered" is "what you export".
    const filters = {
      employmentType,
      statutory,
      journeyPhase,
      joinedFrom,
      joinedTo,
    };
    if (format === 'csv') {
      const { content, filename } =
        await this.importExportService.generateEmployeesExportCsv(
          req.user.companyId,
          scope,
          filters,
        );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`,
      );
      return res.status(200).send(content);
    }
    if (format === 'pdf') {
      const { buffer, filename } =
        await this.importExportService.generateEmployeesExportPdf(
          req.user.companyId,
          scope,
          filters,
        );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(buffer);
    }
    const { buffer, filename } =
      await this.importExportService.generateEmployeesExportWorkbook(
        req.user.companyId,
        scope,
        filters,
      );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(buffer);
  }

  // S-01 fix: typed DTO replaces raw `body: any` so role escalation fields are stripped by ValidationPipe
  // v3.16 photo fix: photo now stored locally under /uploads/profile-photos
  // (the S3-mock URL previously produced a dead link in /auth/me)
  @Patch('me')
  @UseInterceptors(ProfilePhotoFile('profileImage'))
  async updateMyProfile(
    @Request() req,
    @Body() dto: UpdateMyProfileDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.employeeService.updateMyProfile(req.user.sub, dto, file);
  }

  // v3.16: dedicated profile-photo upload (multipart "file", image/*, <=5MB).
  // Returns { photoUrl } — the same value persisted on Employee.profilePhoto
  // and rendered as profileImage by /auth/me.
  @Post('me/photo')
  @UseInterceptors(ProfilePhotoFile('file'))
  async uploadMyPhoto(
    @Request() req,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.employeeService.updateMyPhoto(req.user.sub, file);
  }

  // v3.32.1 — admins/HR set the photo for ANY employee of their org
  // (permission-gated like employee.edit; self-service stays on me/photo).
  @Post(':id/photo')
  @RequirePermissions('employee.edit')
  @UseInterceptors(ProfilePhotoFile('file'))
  async uploadEmployeePhoto(
    @Request() req,
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.employeeService.updateEmployeePhotoById(
      req.user.companyId,
      id,
      file,
      req.user.sub,
    );
  }

  @Get('me/devices')
  async getMyDevices(@Request() req) {
    return this.employeeService.getMyDevices(req.user.sub);
  }

  @Post('me/devices')
  async registerMyDevice(
    @Request() req,
    @Body() body: { deviceName: string; deviceIdentifier: string },
  ) {
    return this.employeeService.registerMyDevice(
      req.user.sub,
      body.deviceName,
      body.deviceIdentifier,
    );
  }

  @Delete('me/devices/:id')
  async revokeMyDevice(@Request() req, @Param('id') id: string) {
    return this.employeeService.revokeMyDevice(req.user.sub, id);
  }

  @Patch('me/notifications')
  async updateMyNotifications(@Request() req, @Body() body: any) {
    return this.employeeService.updateMyNotifications(req.user.sub, body);
  }

  // v3.18: employee self-service income-tax regime choice ("OLD" | "NEW"),
  // consumed by MonthlyTdsService when payroll computes the per-month TDS
  // printed on the payslip. Optionally stores taxAge for senior-citizen
  // deduction limits.
  @Patch('me/tax-regime')
  async updateMyTaxRegime(
    @Request() req,
    @Body() dto: UpdateTaxRegimeDto,
  ) {
    return this.employeeService.updateMyTaxRegime(req.user.sub, dto);
  }

  // Self-Service GDPR Article 15 / DPDP Data Portability Export
  @Get('me/export')
  async exportMyData(@Request() req) {
    return this.employeeService.exportEmployeeData(
      req.user.companyId,
      req.user.sub,
    );
  }

  // #11: Admin-issued login access (username + password) for staff without
  // an email — the employee logs in with this username or their employee code
  @Get(':id/login-access')
  @RequirePermissions('employee.edit')
  async getLoginAccess(@Request() req, @Param('id') id: string) {
    return this.employeeService.getLoginAccess(req.user.companyId, id);
  }

  @Put(':id/login-access')
  @RequirePermissions('employee.edit')
  async setLoginAccess(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: LoginAccessDto,
  ) {
    return this.employeeService.setLoginAccess(
      req.user.companyId,
      id,
      dto,
      req.user.sub,
    );
  }

  // v3.37.0 — WhatsApp reset-link sharing: one-time reset link (with expiry)
  // an HR/Admin can share on WhatsApp with staff who have no email.
  @Post(':id/whatsapp-reset-link')
  @RequirePermissions('employee.edit')
  async generateWhatsAppResetLink(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: WhatsAppResetLinkDto,
  ) {
    return this.employeeService.generateWhatsAppResetLink(
      req.user.companyId,
      id,
      dto,
      req.user.sub,
    );
  }

  // Update an employee (Admin feature)
  // v3.23.0 — employee journey: confirm out of probation
  @Patch(':id/confirm-probation')
  @RequirePermissions('employee.edit')
  async confirmProbation(@Request() req, @Param('id') id: string) {
    return this.employeeService.confirmProbation(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  @Patch(':id')
  @Put(':id')
  @RequirePermissions('employee.edit')
  async updateEmployee(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.employeeService.updateEmployee(
      req.user.companyId,
      id,
      dto,
      req.user.sub,
    );
  }

  // Delete an employee (Admin feature)

  // --- LIFECYCLE & DETAILS ENDPOINTS (Admin/HR feature) ---

  // v3.38.0 — all lifecycle routes now pass tenant + actor identity so the
  // service can enforce company scoping and self-or-HR ownership.
  @Get(':id/emergency-contacts')
  async getEmergencyContacts(@Request() req, @Param('id') id: string) {
    return this.employeeService.getEmergencyContacts(id, req.user.companyId);
  }

  @Post(':id/emergency-contacts')
  async addEmergencyContact(
    @Request() req,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.employeeService.addEmergencyContact(
      id,
      req.user.companyId,
      body,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  @Get(':id/skills')
  async getSkills(@Request() req, @Param('id') id: string) {
    return this.employeeService.getSkills(id, req.user.companyId);
  }

  @Post(':id/skills')
  async addSkill(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.employeeService.addSkill(
      id,
      req.user.companyId,
      body,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  @Get(':id/history')
  async getEmploymentHistory(@Request() req, @Param('id') id: string) {
    return this.employeeService.getEmploymentHistory(id, req.user.companyId);
  }

  @Post(':id/history')
  async addEmploymentHistory(
    @Request() req,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    // Ensure dates are converted properly
    const payload = {
      ...body,
      startDate: new Date(body.startDate),
      endDate: body.endDate ? new Date(body.endDate) : null,
    };
    return this.employeeService.addEmploymentHistory(
      id,
      req.user.companyId,
      payload,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  @Post(':id/exit')
  async processEmployeeExit(
    @Request() req,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.employeeService.processEmployeeExit(
      id,
      req.user.companyId,
      body,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  @Get('org-chart')
  async getOrgChart(@Request() req, @Query('branchId') branchId?: string) {
    return this.employeeService.getOrgChart(req.user.companyId, branchId || undefined);
  }

  @Post(':id/resend-invite')
  @RequirePermissions('employee.create')
  async resendInvite(@Request() req, @Param('id') id: string) {
    return this.employeeService.resendInvite(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  // Admin or Self GDPR Article 15 / DPDP Data Portability Export
  @Get(':id/export')
  async exportEmployeeData(@Request() req, @Param('id') id: string) {
    if (
      req.user.sub !== id &&
      !['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(
        ((req.user.effectiveRoles ?? [req.user.role]) as string[]).find((r) =>
          ['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(r),
        ) || '',
      )
    ) {
      throw new ForbiddenException(
        'You only have permission to export your own personal data.',
      );
    }
    return this.employeeService.exportEmployeeData(req.user.companyId, id);
  }

  @Post(':id/anonymize')
  @RequirePermissions('employee.delete')
  async anonymizeEmployee(@Request() req, @Param('id') id: string) {
    return this.employeeService.anonymizeEmployee(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  @Get(':id')
  async getEmployeeById(@Request() req, @Param('id') id: string) {
    // v3.43.0 — viewer id enables bank-detail masking for non-privileged eyes
    return this.employeeService.findEmployeeById(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  @Delete(':id/skills/:skillId')
  async removeSkill(
    @Request() req,
    @Param('id') id: string,
    @Param('skillId') skillId: string,
  ) {
    return this.employeeService.removeSkill(
      id,
      req.user.companyId,
      skillId,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  @Delete(':id/emergency-contacts/:contactId')
  async removeEmergencyContact(
    @Request() req,
    @Param('id') id: string,
    @Param('contactId') contactId: string,
  ) {
    return this.employeeService.removeEmergencyContact(
      id,
      req.user.companyId,
      contactId,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  @Delete(':id/history/:historyId')
  async removeEmploymentHistory(
    @Request() req,
    @Param('id') id: string,
    @Param('historyId') historyId: string,
  ) {
    return this.employeeService.removeEmploymentHistory(
      id,
      req.user.companyId,
      historyId,
      req.user.sub,
      req.user.effectiveRoles ?? req.user.role,
    );
  }

  // 3. Protect this specific route!
  @Delete(':id')
  @RequirePermissions('employee.delete')
  async removeEmployee(@Request() req, @Param('id') id: string) {
    return this.employeeService.removeEmployee(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }
}
