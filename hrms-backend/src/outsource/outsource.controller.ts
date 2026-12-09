// src/outsource/outsource.controller.ts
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
import { RequirePlanModule } from '../platform/subscriptions/guards/module-entitlement.guard';
import { AuthGuard } from '../auth/auth.guard';
import { OutsourceService } from './outsource.service';

@Controller('outsource')
@RequirePlanModule('outsource')
@UseGuards(AuthGuard)
export class OutsourceController {
  constructor(private readonly outsourceService: OutsourceService) {}

  // ---------- STATS ----------
  @Get('stats')
  async getStats(@Request() req) {
    return this.outsourceService.getStats(req.user.companyId);
  }

  // ---------- CLIENTS ----------
  @Get('clients')
  async listClients(@Request() req) {
    return this.outsourceService.listClients(req.user.companyId);
  }

  @Post('clients')
  async createClient(@Request() req, @Body() body: any) {
    return this.outsourceService.createClient(req.user.companyId, body);
  }

  @Patch('clients/:id')
  async updateClient(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.outsourceService.updateClient(req.user.companyId, id, body);
  }

  @Delete('clients/:id')
  async deleteClient(@Request() req, @Param('id') id: string) {
    return this.outsourceService.deleteClient(req.user.companyId, id);
  }

  // ---------- PLACEMENTS ----------
  @Get('placements')
  async listPlacements(@Request() req, @Query('status') status?: string) {
    return this.outsourceService.listPlacements(req.user.companyId, status);
  }

  @Post('placements')
  async createPlacement(@Request() req, @Body() body: any) {
    return this.outsourceService.createPlacement(req.user.companyId, body);
  }

  @Patch('placements/:id')
  async updatePlacement(
    @Request() req,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.outsourceService.updatePlacement(req.user.companyId, id, body);
  }

  @Post('placements/:id/end')
  async endPlacement(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { endDate?: string },
  ) {
    return this.outsourceService.endPlacement(req.user.companyId, id, body?.endDate);
  }
}
