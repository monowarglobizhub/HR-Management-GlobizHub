import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private jwtService: JwtService,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('No token found');
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      // Joi schema prevents reaching here in production, but guard as a safeguard
      throw new UnauthorizedException(
        'Server misconfiguration: JWT_SECRET not set',
      );
    }

    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret: jwtSecret,
      });

      // P0 Multi-Tenant Security: Platform tokens must not access workspace tenant APIs directly
      if (payload.isPlatform) {
        throw new ForbiddenException(
          'Access denied: Platform credentials cannot access workspace tenant resources directly',
        );
      }

      // P0 Multi-Tenant Security: Tenant token must have a valid companyId
      if (
        !payload.companyId ||
        typeof payload.companyId !== 'string' ||
        !payload.companyId.trim()
      ) {
        throw new UnauthorizedException('Tenant company context is required');
      }

      // SOFT-DELETE enforcement: offboarded employees (RESIGNED/TERMINATED,
      // hub user deactivated) must be rejected even while a previously issued
      // JWT has not expired yet.
      if (payload.sub) {
        const employee = await this.prisma.employee
          .findUnique({
            where: { id: payload.sub },
            // v3.40.0 — multiple roles: also load the DB role + extraRoles
            // so the union below always reflects the latest grants.
            select: { employmentStatus: true, role: true, extraRoles: true },
          })
          .catch(() => null);
        if (
          employee &&
          ['RESIGNED', 'TERMINATED'].includes(employee.employmentStatus)
        ) {
          throw new UnauthorizedException(
            'Your account has been offboarded and deactivated.',
          );
        }
        // v3.40.0 — multiple roles per user: effectiveRoles = primary JWT
        // role + extra DB roles, deduped. Services and guards read this
        // union, so a newly granted extra role applies WITHOUT re-login.
        if (employee && employee.role) {
          payload.effectiveRoles = [
            ...new Set([
              payload.role,
              ...((employee.extraRoles ?? []) as string[]),
            ]),
          ].filter(Boolean);
        }
      }

      // Attach the payload to the request object
      request['user'] = payload;
    } catch (err) {
      if (
        err instanceof ForbiddenException ||
        err instanceof UnauthorizedException
      ) {
        throw err;
      }
      throw new UnauthorizedException('Invalid token');
    }
    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
