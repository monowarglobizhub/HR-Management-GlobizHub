import './load-env';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { Logger } from 'nestjs-pino';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  // rawBody is required for verifying Razorpay webhook signatures (HMAC over
  // the exact bytes the gateway signed).
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  // Initialize Sentry conditionally
  if (process.env.SENTRY_DSN) {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      integrations: [nodeProfilingIntegration()],
      // S-16: lower sampling in production — 100% is fine for dev/staging only
      tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
      profilesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    });
  }

  app.useLogger(app.get(Logger));
  // Trust the first proxy hop (nginx/Caddy/load balancer) so req.ip reflects
  // the real client IP without trusting arbitrarily spoofed X-Forwarded-For chains.
  const expressApp = app.getHttpAdapter().getInstance();
  if (typeof expressApp?.set === 'function') {
    expressApp.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));
  }
  app.use(helmet());
  // Protect sensitive private upload directories (invoices, documents, messaging)
  // with JWT verification + nosniff headers while keeping public branding images reachable.
  if (typeof expressApp?.use === 'function') {
    // Hoist JwtService lookup once at boot instead of per-request
    const uploadJwt = app.get(JwtService);
    expressApp.use('/uploads', (req: any, res: any, next: any) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const p = String(req.path || '');
      const isPrivate =
        p.startsWith('/invoices/') ||
        p.startsWith('/messaging/') ||
        p.startsWith('/documents/');
      if (!isPrivate) return next();
      const authHeader = String(req.headers?.authorization || '');
      const qToken = String(req.query?.token || '');
      const token = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : qToken;
      if (!token) {
        return res
          .status(401)
          .json({ message: 'Authentication required to access this file.' });
      }
      try {
        uploadJwt.verify(token, { secret: process.env.JWT_SECRET });
        return next();
      } catch {
        return res
          .status(401)
          .json({ message: 'Invalid or expired token for private file access.' });
      }
    });
  }
  // SIGTERM/SIGINT -> onModuleDestroy hooks (PrismaService releases its pool
  // sockets immediately instead of leaking them until force-kill).
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);

      // Sandbox / staging convenience: CORS_ALLOW_ALL=true opens the API for
      // same-origin gateway proxies. Never enable in production.
      if (
        process.env.CORS_ALLOW_ALL === 'true' &&
        process.env.NODE_ENV !== 'production'
      ) {
        return callback(null, true);
      }

      // S-13: Use exact string comparison only — no wildcard regex conversion.
      // Listing "https://*.vercel.app" would previously allow every Vercel tenant.
      // Allowed origins must be explicit, comma-separated in FRONTEND_ORIGIN.
      const configuredOrigins = (process.env.FRONTEND_ORIGIN ?? '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);

      const isProduction = process.env.NODE_ENV === 'production';
      // In development, automatically allow localhost and 127.0.0.1 on any port
      const isLocalhost =
        !isProduction &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

      if (isLocalhost || configuredOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(
          new Error(`Not allowed by CORS: Origin ${origin} is not authorized`),
        );
      }
    },
    credentials: true,
  });
  // v3.25.0 — one-time-safe repair: owners created before the signup fix are
  // ACTIVE + confirmed from boot (never "Invited", never in probation).
  try {
    const prisma = app.get(PrismaService);
    await prisma.employee.updateMany({
      where: {
        role: 'OWNER',
        employmentStatus: { in: ['INVITED', 'ONBOARDING'] },
      },
      data: { employmentStatus: 'ACTIVE' },
    });
    await prisma.employee.updateMany({
      where: { role: 'OWNER', confirmationDate: null },
      data: { confirmationDate: new Date(), probationMonths: 0 },
    });
  } catch {
    // Never block boot on the repair.
  }

  // v3.25.1 — India-first timezone: any tenant still on the legacy "UTC"
  // default is moved to Asia/Kolkata so clock, shift, holiday and payroll
  // math matches the India rollout even when migrations are skipped.
  try {
    const prisma = app.get(PrismaService);
    await prisma.companySettings.updateMany({
      where: { timeZone: 'UTC' },
      data: { timeZone: 'Asia/Kolkata' },
    });
  } catch {
    // Never block boot on the repair.
  }

  await app.listen(process.env.PORT ?? 5000);
}
void bootstrap();
