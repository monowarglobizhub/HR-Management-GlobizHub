import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PlatformAuthGuard } from '../platform/auth/guards/platform-auth.guard';
import { PlatformRolesGuard } from '../platform/auth/guards/platform-roles.guard';
import { PlatformRoles } from '../platform/auth/decorators/platform-roles.decorator';
import { LegalService } from './legal.service';
import { CreateLegalPageDto, UpdateLegalPageDto } from './dto/legal.dto';

/**
 * Super-admin CRUD for the legal pages shown on the public site.
 * Follows the platform-admin controller auth pattern (PlatformAuthGuard +
 * PlatformRolesGuard, SUPER_ADMIN only) — identical to MarqueePlatformController.
 *
 *    GET    /platform/legal       all pages incl. drafts
 *    POST   /platform/legal       create
 *    PATCH  /platform/legal/:id   update title/content/published/version
 *    DELETE /platform/legal/:id   remove
 */
@Controller('platform/legal')
@UseGuards(PlatformAuthGuard, PlatformRolesGuard)
export class LegalPlatformController {
  constructor(private readonly legalService: LegalService) {}

  @Get()
  @PlatformRoles('SUPER_ADMIN')
  async listAll() {
    return this.legalService.listAll();
  }

  @Post()
  @PlatformRoles('SUPER_ADMIN')
  async create(@Body() dto: CreateLegalPageDto) {
    return this.legalService.create(dto);
  }

  @Patch(':id')
  @PlatformRoles('SUPER_ADMIN')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLegalPageDto) {
    return this.legalService.update(id, dto);
  }

  @Delete(':id')
  @PlatformRoles('SUPER_ADMIN')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.legalService.remove(id);
  }
}
