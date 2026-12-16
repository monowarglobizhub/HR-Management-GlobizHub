import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { matchHRMSKnowledge } from './copilot-knowledge';
import type { CopilotResponse } from './copilot-knowledge';
import { AuthGuard } from '../auth/auth.guard';

/** Request payload (class so decorator metadata has a runtime value). */
export class CopilotBodyDto {
  message?: string;
  currentRoute?: string;
  role?: string;
}

/**
 * v3.35.0 — Gpilot on the API surface.
 *
 * The assistant previously lived ONLY as a Next.js route (/api/copilot).
 * Deployments that proxy /api/* straight to the NestJS backend returned 404
 * for every copilot call (the exact console error reported). The backend now
 * serves the same contract at /copilot using the shared HRMS knowledge base,
 * so the widget works no matter how traffic is routed. (LLM-provider calls
 * stay on the Next.js route when it is reachable — the frontend tries it
 * first and falls back to this endpoint.)
 */
@Controller('copilot')
@UseGuards(AuthGuard)
export class CopilotController {
  @Post()
  answer(@Body() body: CopilotBodyDto): CopilotResponse {
    const message = (body?.message || '').toString().slice(0, 2000);
    const currentRoute = (body?.currentRoute || '/workspace/dashboard')
      .toString()
      .slice(0, 200);
    const role = (body?.role || 'EMPLOYEE').toString().slice(0, 50);
    try {
      return matchHRMSKnowledge(message, currentRoute, role);
    } catch {
      return {
        reply:
          'Sorry, I ran into an issue retrieving that information. Please try again or visit the Support module.',
        suggestedActions: [{ label: 'Help & Support', url: '/workspace/support' }],
        source: 'knowledge_base',
      };
    }
  }
}
