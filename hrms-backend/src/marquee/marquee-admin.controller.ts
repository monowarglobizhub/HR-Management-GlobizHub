import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { MarqueeService } from './marquee.service';
import { CreateMarqueeDto, UpdateMarqueeDto } from './dto/marquee.dto';

/**
 * Org-admin surface: manage the company's ORG ticker rows; PLATFORM rows
 * appear read-only in the listing (super-admin owns them).
 */
@Controller('marquee/admin')
@UseGuards(AuthGuard, PermissionsGuard)
export class MarqueeAdminController {
  constructor(private readonly marqueeService: MarqueeService) {}

  @Get()
  @RequirePermissions('marquee.manage')
  async list(@Request() req) {
    return this.marqueeService.listAdmin(req.user.companyId);
  }

  @Post()
  @RequirePermissions('marquee.manage')
  async create(@Request() req, @Body() dto: CreateMarqueeDto) {
    return this.marqueeService.createOrg(req.user.companyId, dto);
  }

  @Patch(':id')
  @RequirePermissions('marquee.manage')
  async update(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateMarqueeDto,
  ) {
    return this.marqueeService.updateOrg(req.user.companyId, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('marquee.manage')
  async delete(@Request() req, @Param('id') id: string) {
    return this.marqueeService.deleteOrg(req.user.companyId, id);
  }
}
