import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { InsuranceService } from './insurance.service';
import { SelfRequestEnrollmentDto } from './dto/insurance.dto';

/**
 * Employee self-service surface for the Insurance & Schemes module.
 * Insurance is purely employee-paid: staff pick a scheme, optionally enter a
 * policy number and premium, and their request lands as REQUESTED awaiting
 * admin approval. No extra permission required beyond authentication.
 */
@Controller('insurance/mine')
@UseGuards(AuthGuard)
export class InsuranceEmployeeController {
  constructor(private readonly insuranceService: InsuranceService) {}

  @Get()
  async listMine(@Request() req) {
    return this.insuranceService.listMine(req.user.sub);
  }

  @Post()
  async requestEnrollment(
    @Request() req,
    @Body() dto: SelfRequestEnrollmentDto,
  ) {
    return this.insuranceService.requestEnrollment(req.user.sub, dto);
  }

  @Patch(':id')
  async cancelOwnRequest(@Request() req, @Param('id') id: string) {
    return this.insuranceService.cancelOwnRequest(req.user.sub, id);
  }
}
