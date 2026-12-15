import './load-env';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { Logger } from 'nestjs-pino';
import { PrismaService } from './prisma/prisma.service';
import { seedHolidaysForCompany } from './common/indian-holidays';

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
  app.use(helmet());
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

    // v3.26.0 — every organisation deserves a usable holiday calendar:
    // seed the common Indian list for companies that have no holidays yet
    // (idempotent; fire-and-forget so boot is never blocked).
    const holidayless = await prisma.company.findMany({
      where: { holidays: { none: {} } },
      select: { id: true },
      take: 20,
    });
    for (const co of holidayless) {
      seedHolidaysForCompany(prisma, co.id).catch(() => {});
    }
  } catch {
    // Never block boot on the repair.
  }

  await app.listen(process.env.PORT ?? 5000);
}
void bootstrap();
