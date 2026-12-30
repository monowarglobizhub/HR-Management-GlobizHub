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

      // SOFT-DELETE & SESSION-REVOCATION enforcement:
      //  - Offboarded / deactivated / deleted employees are rejected immediately.
      //  - Logging out increments sessionVersion so old JWTs stop working right away.
      //  - effectiveRoles is ALWAYS derived from the DB (not stale JWT role claims),
      //    so demotions and newly granted extraRoles apply immediately.
      if (payload.sub) {
        const employee = await this.prisma.employee.findFirst({
          where: { id: payload.sub, companyId: payload.companyId },
          select: {
            employmentStatus: true,
            isActive: true,
            sessionVersion: true,
            role: true,
            extraRoles: true,
          },
        });
        if (!employee) {
          throw new UnauthorizedException(
            'Your account is no longer available. Please sign in again or contact your HR administrator.',
          );
        }
        if (
          employee.isActive === false ||
          ['RESIGNED', 'TERMINATED'].includes(employee.employmentStatus)
        ) {
          throw new UnauthorizedException(
            'Your account has been offboarded or deactivated. Contact your HR administrator if you believe this is a mistake.',
          );
        }
        if (
          typeof payload.sv === 'number' &&
          (employee.sessionVersion ?? 0) !== payload.sv
        ) {
          throw new UnauthorizedException(
            'Your session has been signed out. Please log in again to continue.',
          );
        }
        // Always reflect authoritative DB role + extraRoles
        payload.role = employee.role;
        payload.effectiveRoles = [
          ...new Set([
            employee.role,
            ...((employee.extraRoles ?? []) as string[]),
          ]),
        ].filter(Boolean);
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
