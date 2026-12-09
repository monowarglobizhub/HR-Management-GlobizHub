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
  ForbiddenException,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';

import { EmployeeService } from './employee.service';
import { AuthGuard } from '../auth/auth.guard';
import { ProfilePhotoFile } from './profile-photo.util';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { QueryEmployeesDto } from './dto/query-employees.dto';
import { BulkImportEmployeesDto } from './dto/bulk-import-employee.dto';
// S-01: typed DTO that whitelists only self-editable profile fields
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
// v3.18: employee self-service income-tax regime choice (drives monthly TDS)
import { UpdateTaxRegimeDto } from '../insurance/dto/insurance.dto';
import {
  CreateDirectEmployeeDto,
  LoginAccessDto,
} from './dto/login-access.dto';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';

@Controller('employees')
@UseGuards(AuthGuard, PermissionsGuard)
export class EmployeeController {
  constructor(private readonly employeeService: EmployeeService) {}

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
    );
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

  // Update an employee (Admin feature)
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

  @Get(':id/emergency-contacts')
  async getEmergencyContacts(@Param('id') id: string) {
    return this.employeeService.getEmergencyContacts(id);
  }

  @Post(':id/emergency-contacts')
  async addEmergencyContact(@Param('id') id: string, @Body() body: any) {
    return this.employeeService.addEmergencyContact(id, body);
  }

  @Get(':id/skills')
  async getSkills(@Param('id') id: string) {
    return this.employeeService.getSkills(id);
  }

  @Post(':id/skills')
  async addSkill(@Param('id') id: string, @Body() body: any) {
    return this.employeeService.addSkill(id, body);
  }

  @Get(':id/history')
  async getEmploymentHistory(@Param('id') id: string) {
    return this.employeeService.getEmploymentHistory(id);
  }

  @Post(':id/history')
  async addEmploymentHistory(@Param('id') id: string, @Body() body: any) {
    // Ensure dates are converted properly
    const payload = {
      ...body,
      startDate: new Date(body.startDate),
      endDate: body.endDate ? new Date(body.endDate) : null,
    };
    return this.employeeService.addEmploymentHistory(id, payload);
  }

  @Post(':id/exit')
  async processEmployeeExit(@Param('id') id: string, @Body() body: any) {
    return this.employeeService.processEmployeeExit(id, body);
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
      !['SUPER_ADMIN', 'HR_HEAD', 'OWNER'].includes(req.user.role)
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
    return this.employeeService.findEmployeeById(req.user.companyId, id);
  }

  @Delete(':id/skills/:skillId')
  async removeSkill(
    @Param('id') id: string,
    @Param('skillId') skillId: string,
  ) {
    return this.employeeService.removeSkill(id, skillId);
  }

  @Delete(':id/emergency-contacts/:contactId')
  async removeEmergencyContact(
    @Param('id') id: string,
    @Param('contactId') contactId: string,
  ) {
    return this.employeeService.removeEmergencyContact(id, contactId);
  }

  @Delete(':id/history/:historyId')
  async removeEmploymentHistory(
    @Param('id') id: string,
    @Param('historyId') historyId: string,
  ) {
    return this.employeeService.removeEmploymentHistory(id, historyId);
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
