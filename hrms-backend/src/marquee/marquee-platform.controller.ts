import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PlatformAuthGuard } from '../platform/auth/guards/platform-auth.guard';
import { PlatformRolesGuard } from '../platform/auth/guards/platform-roles.guard';
import { PlatformRoles } from '../platform/auth/decorators/platform-roles.decorator';
import { MarqueeService } from './marquee.service';
import {
  CreatePlatformMarqueeDto,
  UpdatePlatformMarqueeDto,
} from './dto/marquee.dto';

/**
 * Super-admin surface for PLATFORM-wide ticker rows (pushed to ALL orgs).
 * Follows the platform-admin controller auth pattern.
 */
@Controller('platform/marquee')
@UseGuards(PlatformAuthGuard, PlatformRolesGuard)
export class MarqueePlatformController {
  constructor(private readonly marqueeService: MarqueeService) {}

  @Get()
  @PlatformRoles('SUPER_ADMIN')
  async list() {
    return this.marqueeService.listPlatform();
  }

  @Post()
  @PlatformRoles('SUPER_ADMIN')
  async create(@Body() dto: CreatePlatformMarqueeDto) {
    return this.marqueeService.createPlatform(dto);
  }

  @Patch(':id')
  @PlatformRoles('SUPER_ADMIN')
  async update(@Param('id') id: string, @Body() dto: UpdatePlatformMarqueeDto) {
    return this.marqueeService.updatePlatform(id, dto);
  }

  @Delete(':id')
  @PlatformRoles('SUPER_ADMIN')
  async delete(@Param('id') id: string) {
    return this.marqueeService.deletePlatform(id);
  }
}
