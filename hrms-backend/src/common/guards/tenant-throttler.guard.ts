import { ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * v3.45.0 — Fixed throttling guard:
 *  - Global APP_GUARD runs BEFORE route-level AuthGuard, so req.user is
 *    normally undefined here. We verify the Bearer JWT directly via JwtService
 *    so authenticated employees ALWAYS get a per-employee bucket (even behind
 *    an office NAT), while forged tokens fall back to the IP bucket.
 *  - Uses shouldSkip() for /health, /uploads, /legal instead of Math.random()
 *    keys (which leaked unbounded memory into the throttler store).
 *  - Uses req.ip (respecting Express `trust proxy`) instead of blindly
 *    trusting a client-spoofable X-Forwarded-For header.
 */
@Injectable()
export class TenantThrottlerGuard extends ThrottlerGuard {
  @Optional()
  @Inject(JwtService)
  private readonly jwtService?: JwtService;

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Record<string, any>>();
    const path: string = req?.path ?? req?.originalUrl ?? '';
    if (
      path.startsWith('/health') ||
      path.startsWith('/uploads') ||
      path.startsWith('/legal')
    ) {
      return true;
    }
    return super.shouldSkip(context);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    // 1. If a guard already populated req.user, prefer it.
    const existing = req?.user;
    if (existing?.sub) return `emp:${existing.sub}`;
    if (existing?.id) return `plat:${existing.id}`;

    // 2. Otherwise verify Bearer JWT directly (global guard runs before AuthGuard).
    const authHeader: string | undefined = req?.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ') && this.jwtService) {
      const token = authHeader.slice(7).trim();
      if (token) {
        try {
          const payload = await this.jwtService.verifyAsync<Record<string, any>>(
            token,
          );
          if (payload?.sub) return `emp:${payload.sub}`;
          if (payload?.id) return `plat:${payload.id}`;
        } catch {
          // Invalid or expired JWT — fall through to IP bucket.
        }
      }
    }

    // 3. Anonymous / invalid token → trusted req.ip (set by Express trust proxy).
    const ip = req?.ip || req?.socket?.remoteAddress || 'unknown';
    return `ip:${String(ip)}`;
  }
}
