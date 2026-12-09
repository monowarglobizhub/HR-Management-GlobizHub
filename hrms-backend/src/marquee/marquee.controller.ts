import { Controller, Get, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { MarqueeService } from './marquee.service';

/**
 * Scrolling ticker for any authenticated employee of the tenant:
 * PLATFORM rows (superadmin) + audience-matched ORG rows.
 */
@Controller('marquee')
@UseGuards(AuthGuard)
export class MarqueeController {
  constructor(private readonly marqueeService: MarqueeService) {}

  @Get()
  async getMarquee(@Request() req) {
    return this.marqueeService.getForEmployee(req.user.sub);
  }
}
