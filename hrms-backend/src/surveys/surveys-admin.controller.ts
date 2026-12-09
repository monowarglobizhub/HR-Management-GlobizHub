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
import { SurveysService } from './surveys.service';
import { CreateSurveyDto, UpdateSurveyDto } from './dto/survey.dto';

/**
 * Org-admin surface for the Employee Survey module (HR / owners / managers
 * with the survey.manage permission).
 */
@Controller('surveys/admin')
@UseGuards(AuthGuard, PermissionsGuard)
export class SurveysAdminController {
  constructor(private readonly surveysService: SurveysService) {}

  @Get()
  @RequirePermissions('survey.manage')
  async list(@Request() req) {
    return this.surveysService.listAdmin(req.user.companyId);
  }

  @Post()
  @RequirePermissions('survey.manage')
  async create(@Request() req, @Body() dto: CreateSurveyDto) {
    return this.surveysService.create(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  @Patch(':id')
  @RequirePermissions('survey.manage')
  async update(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateSurveyDto,
  ) {
    return this.surveysService.update(req.user.companyId, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('survey.manage')
  async delete(@Request() req, @Param('id') id: string) {
    return this.surveysService.delete(req.user.companyId, id);
  }

  @Get(':id/results')
  @RequirePermissions('survey.manage')
  async results(@Request() req, @Param('id') id: string) {
    return this.surveysService.getResults(req.user.companyId, id);
  }
}
