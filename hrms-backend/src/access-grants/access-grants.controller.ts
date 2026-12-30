import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { AccessGrantsService } from './access-grants.service';

/**
 * v3.30.0 — Access Grants: the admin can hand any module (and its manage
 * actions) to a specific USER, DEPARTMENT, ROLE or DESIGNATION — beyond the
 * designation matrix. Effective access = designation defaults ∪ grants.
 */
@Controller('access-grants')
@UseGuards(AuthGuard)
export class AccessGrantsController {
  constructor(private readonly grants: AccessGrantsService) {}

  private assertAdmin(req: any) {
    if (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(req.user.role)) {
      throw new ForbiddenException('Only Admin / HR can manage access grants');
    }
  }

  /** All grants for the company, annotated with resolved scope names. */
  @Get()
  async list(@Request() req) {
    this.assertAdmin(req);
    return this.grants.list(req.user.companyId);
  }

  /** Pickers: users / departments / roles / designations in one call. */
  @Get('scopes')
  async scopes(@Request() req) {
    this.assertAdmin(req);
    return this.grants.getScopes(req.user.companyId);
  }

  @Post()
  async create(
    @Request() req,
    @Body()
    body: {
      scopeType: string;
      scopeId: string;
      moduleKey: string;
      sidebar?: boolean;
      actions?: string[];
    },
  ) {
    this.assertAdmin(req);
    return this.grants.upsert(req.user.companyId, req.user.sub, body);
  }

  /** Bulk grant one scope a set of modules (replaces that scope's grants). */
  @Put('bulk')
  async bulk(
    @Request() req,
    @Body()
    body: {
      scopeType: string;
      scopeId: string;
      grants: Array<{ moduleKey: string; sidebar: boolean; actions: string[] }>;
    },
  ) {
    this.assertAdmin(req);
    return this.grants.replaceScopeGrants(req.user.companyId, req.user.sub, body);
  }

  @Delete(':id')
  async remove(@Request() req, @Param('id') id: string) {
    this.assertAdmin(req);
    return this.grants.remove(req.user.companyId, id);
  }

  @Delete('module/:scopeType/:scopeId/:moduleKey')
  async removeModule(
    @Request() req,
    @Param('scopeType') scopeType: string,
    @Param('scopeId') scopeId: string,
    @Param('moduleKey') moduleKey: string,
  ) {
    this.assertAdmin(req);
    return this.grants.removeModule(scopeType as any, scopeId, moduleKey, req.user.companyId);
  }
}
