import { Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { SearchService } from './search.service';

@Controller('search')
@UseGuards(AuthGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  // v3.26.0 — global search across people, org structure, shifts, leave
  // policies and platform pages (also surfaces the getting-started guide).
  @Get()
  async search(@Request() req, @Query('q') q?: string) {
    return this.searchService.search(req.user.companyId, (q || '').trim());
  }
}
