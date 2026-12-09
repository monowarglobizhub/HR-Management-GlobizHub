import { Controller, Get, Param } from '@nestjs/common';
import { LegalService } from './legal.service';

/**
 * PUBLIC legal pages — NO authentication, same posture as /auth/login
 * (the route simply carries no AuthGuard; the global Throttler,
 * SubscriptionGuard and ModuleEntitlementGuard all let anonymous traffic
 * through, see subscription.guard.ts PUBLIC_PREFIXES handling).
 *
 *    GET /legal          -> published pages: [{slug, title, version, updatedAt}]
 *    GET /legal/:slug    -> full page content (404 for drafts / unknown)
 *
 * These endpoints must stay readable without a login so prospective
 * customers, employees and candidates can review the terms before signing up.
 */
@Controller('legal')
export class LegalController {
  constructor(private readonly legalService: LegalService) {}

  @Get()
  async listPublished() {
    return this.legalService.listPublished();
  }

  @Get(':slug')
  async getBySlug(@Param('slug') slug: string) {
    return this.legalService.getBySlug(slug);
  }
}
