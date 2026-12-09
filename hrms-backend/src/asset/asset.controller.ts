import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { RequirePlanModule } from '../platform/subscriptions/guards/module-entitlement.guard';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { AssetService } from './asset.service';

/**
 * Asset management.
 *
 * Plan-gated by the global ModuleEntitlementGuard (module key: "assets")
 * and subscription-gated by the global SubscriptionGuard. Role checks:
 *  - admin routes: OWNER / SUPER_ADMIN / HR_HEAD (+ designation perms)
 *  - employee routes: self-scoped to req.user.sub
 */
@Controller('assets')
@RequirePlanModule('assets')
@UseGuards(AuthGuard, PermissionsGuard)
export class AssetController {
  constructor(private readonly assets: AssetService) {}

  // ---------- categories ----------
  @Get('categories')
  @RequirePermissions('assets.view')
  listCategories(@Request() req) {
    return this.assets.listCategories(req.user.companyId);
  }

  @Post('categories')
  @RequirePermissions('assets.manage')
  createCategory(@Request() req, @Body() body: { name: string; description?: string }) {
    return this.assets.createCategory(req.user.companyId, body);
  }

  @Put('categories/:id')
  @RequirePermissions('assets.manage')
  updateCategory(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { name?: string; description?: string },
  ) {
    return this.assets.updateCategory(req.user.companyId, id, body);
  }

  @Delete('categories/:id')
  @RequirePermissions('assets.manage')
  deleteCategory(@Request() req, @Param('id') id: string) {
    return this.assets.deleteCategory(req.user.companyId, id);
  }

  // ---------- assets ----------
  @Get('stats')
  @RequirePermissions('assets.view')
  stats(@Request() req) {
    return this.assets.assetStats(req.user.companyId);
  }

  @Get('my')
  myAssets(@Request() req) {
    return this.assets.myAssets(req.user.companyId, req.user.sub);
  }

  @Get('directory')
  @RequirePermissions('assets.view')
  directory(@Request() req, @Query('q') q?: string) {
    return this.assets.directory(req.user.companyId, q);
  }

  @Get()
  @RequirePermissions('assets.view')
  listAssets(
    @Request() req,
    @Query('status') status?: string,
    @Query('categoryId') categoryId?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.assets.listAssets(req.user.companyId, {
      status,
      categoryId,
      q,
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 20,
    });
  }

  @Get(':id')
  @RequirePermissions('assets.view')
  getAsset(@Request() req, @Param('id') id: string) {
    return this.assets.getAsset(req.user.companyId, id);
  }

  @Post()
  @RequirePermissions('assets.manage')
  createAsset(@Request() req, @Body() body: any) {
    return this.assets.createAsset(req.user.companyId, body);
  }

  @Put(':id')
  @RequirePermissions('assets.manage')
  updateAsset(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.assets.updateAsset(req.user.companyId, id, body);
  }

  @Delete(':id')
  @RequirePermissions('assets.manage')
  deleteAsset(@Request() req, @Param('id') id: string) {
    return this.assets.deleteAsset(req.user.companyId, id);
  }

  // ---------- lifecycle ----------
  @Post(':id/assign')
  @RequirePermissions('assets.manage')
  assign(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { employeeId: string; dueReturnDate?: string; notes?: string },
  ) {
    return this.assets.assignAsset(req.user.companyId, id, req.user.sub, body);
  }

  @Post(':id/return')
  @RequirePermissions('assets.manage')
  returnAsset(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { condition?: string; notes?: string },
  ) {
    return this.assets.returnAsset(req.user.companyId, id, body);
  }

  @Post(':id/maintenance')
  @RequirePermissions('assets.manage')
  addMaintenance(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { type: string; description?: string; vendor?: string; cost?: number; scheduledDate?: string },
  ) {
    return this.assets.addMaintenance(req.user.companyId, id, body);
  }

  @Post('maintenance/:logId/complete')
  @RequirePermissions('assets.manage')
  completeMaintenance(
    @Request() req,
    @Param('logId') logId: string,
    @Body() body: { completedDate?: string; cost?: number; outcome?: string },
  ) {
    return this.assets.completeMaintenance(req.user.companyId, logId, body);
  }

  @Post('maintenance/:logId/cancel')
  @RequirePermissions('assets.manage')
  cancelMaintenance(@Request() req, @Param('logId') logId: string) {
    return this.assets.cancelMaintenance(req.user.companyId, logId);
  }
}
