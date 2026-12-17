import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  ParseIntPipe,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CredentialService } from './credential.service';
import { CreateCredentialDto } from './dto/create-credential.dto';
import { UpdateCredentialDto } from './dto/update-credential.dto';
import { VerifyCredentialDto } from './dto/verify-credential.dto';
import { CredentialType } from '../../generated/prisma/enums';

@Controller('credentials')
// v3.38.0 — the Passport JwtAuthGuard's validate() returns { userId, email } with NO sub/role,
// so req.user.sub was undefined everywhere: 'my credentials' leaked the whole company's
// records (Prisma strips undefined from where) and every permission check evaluated
// against an arbitrary row. The custom AuthGuard is what every other controller uses.
@UseGuards(AuthGuard, PermissionsGuard)
export class CredentialController {
  constructor(private readonly credentialService: CredentialService) {}

  @Post()
  async createCredential(@Request() req, @Body() dto: CreateCredentialDto) {
    return this.credentialService.createCredential(
      req.user.companyId,
      req.user.sub,
      dto,
    );
  }

  @Get('my')
  async getMyCredentials(@Request() req) {
    return this.credentialService.getEmployeeCredentials(
      req.user.companyId,
      req.user.sub,
    );
  }

  @Get('compliance-dashboard')
  @RequirePermissions('employee.view')
  async getComplianceDashboard(@Request() req) {
    return this.credentialService.getComplianceDashboard(req.user.companyId);
  }

  @Get('company')
  @RequirePermissions('employee.view')
  async listCompanyCredentials(
    @Request() req,
    @Query('credentialType') credentialType?: CredentialType,
    @Query('verificationStatus') verificationStatus?: string,
    @Query('expiringWithinDays') expiringWithinDays?: string,
    @Query('search') search?: string,
  ) {
    return this.credentialService.listCompanyCredentials(req.user.companyId, {
      credentialType,
      verificationStatus,
      expiringWithinDays: expiringWithinDays
        ? parseInt(expiringWithinDays, 10)
        : undefined,
      search,
    });
  }

  @Get('employee/:employeeId')
  @RequirePermissions('employee.view')
  async getEmployeeCredentials(
    @Request() req,
    @Param('employeeId') employeeId: string,
  ) {
    return this.credentialService.getEmployeeCredentials(
      req.user.companyId,
      employeeId,
    );
  }

  @Put(':id')
  async updateCredential(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateCredentialDto,
  ) {
    return this.credentialService.updateCredential(
      req.user.companyId,
      id,
      dto,
      req.user.sub,
      req.user.role,
    );
  }

  @Patch(':id/verify')
  @RequirePermissions('employee.manage')
  async verifyCredential(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: VerifyCredentialDto,
  ) {
    return this.credentialService.verifyCredential(
      req.user.companyId,
      id,
      req.user.sub,
      dto,
    );
  }

  @Delete(':id')
  @RequirePermissions('employee.manage')
  async deleteCredential(@Request() req, @Param('id') id: string) {
    return this.credentialService.deleteCredential(req.user.companyId, id);
  }
}
