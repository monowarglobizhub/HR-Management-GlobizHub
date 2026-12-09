import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { SurveysService } from './surveys.service';
import { SubmitSurveyDto } from './dto/survey.dto';

/**
 * Employee self-service surface — every authenticated employee of the tenant
 * sees the surveys they were assigned to (audience match), no extra
 * permission required.
 */
@Controller('surveys/mine')
@UseGuards(AuthGuard)
export class SurveysEmployeeController {
  constructor(private readonly surveysService: SurveysService) {}

  @Get()
  async listMine(@Request() req) {
    return this.surveysService.listMine(req.user.sub);
  }

  @Get(':id')
  async getMine(@Request() req, @Param('id') id: string) {
    return this.surveysService.getMine(req.user.sub, id);
  }

  @Post(':id/responses')
  async submit(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: SubmitSurveyDto,
  ) {
    return this.surveysService.submit(req.user.sub, id, dto);
  }
}
