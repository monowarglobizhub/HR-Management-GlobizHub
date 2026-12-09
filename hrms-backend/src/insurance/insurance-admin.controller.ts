import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { InsuranceService } from './insurance.service';
import {
  AdminCreateEnrollmentDto,
  CreateInsuranceSchemeDto,
  ListEnrollmentsQueryDto,
  UpdateEnrollmentDto,
  UpdateInsuranceSchemeDto,
} from './dto/insurance.dto';

/**
 * Org-admin surface for the Insurance & Schemes module (HR / owners /
 * managers granted the "insurance.manage" permission through the Designation
 * modulePermissions config — same mechanism as "survey.manage": the
 * permission key maps to the "insurance" module with any of the
 * create/edit/delete actions; SUPER_ADMIN / OWNER / HR_HEAD bypass).
 */
@Controller('insurance')
@UseGuards(AuthGuard, PermissionsGuard)
export class InsuranceAdminController {
  constructor(private readonly insuranceService: InsuranceService) {}

  // ── Scheme catalog ──

  @Get('schemes')
  @RequirePermissions('insurance.manage')
  async listSchemes(@Request() req) {
    return this.insuranceService.listSchemes(req.user.companyId);
  }

  @Post('schemes')
  @RequirePermissions('insurance.manage')
  async createScheme(@Request() req, @Body() dto: CreateInsuranceSchemeDto) {
    return this.insuranceService.createScheme(req.user.companyId, dto);
  }

  @Patch('schemes/:id')
  @RequirePermissions('insurance.manage')
  async updateScheme(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateInsuranceSchemeDto,
  ) {
    return this.insuranceService.updateScheme(req.user.companyId, id, dto);
  }

  @Delete('schemes/:id')
  @RequirePermissions('insurance.manage')
  async deleteScheme(@Request() req, @Param('id') id: string) {
    return this.insuranceService.deleteScheme(req.user.companyId, id);
  }

  // ── Enrollments ──

  @Get('enrollments')
  @RequirePermissions('insurance.manage')
  async listEnrollments(
    @Request() req,
    @Query() query: ListEnrollmentsQueryDto,
  ) {
    return this.insuranceService.listEnrollments(req.user.companyId, query);
  }

  @Post('enrollments')
  @RequirePermissions('insurance.manage')
  async createEnrollment(
    @Request() req,
    @Body() dto: AdminCreateEnrollmentDto,
  ) {
    return this.insuranceService.createEnrollmentForEmployee(
      req.user.companyId,
      dto,
    );
  }

  @Patch('enrollments/:id')
  @RequirePermissions('insurance.manage')
  async updateEnrollment(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateEnrollmentDto,
  ) {
    return this.insuranceService.updateEnrollment(
      req.user.companyId,
      id,
      dto,
    );
  }
}
