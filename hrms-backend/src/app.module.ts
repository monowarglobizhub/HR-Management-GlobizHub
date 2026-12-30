import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { EmployeeModule } from './employee/employee.module';
import { AttendanceModule } from './attendance/attendance.module';
import { ScheduleModule as CronModule } from '@nestjs/schedule'; // Background Timer
import { LeaveModule } from './leave/leave.module';
import { SettingsModule } from './settings/settings.module';
import { AccessGrantsModule } from './access-grants/access-grants.module';
import { ApprovalWorkflowsModule } from './approval-workflows/approval-workflows.module';
import { ScheduleModule } from './schedule/schedule.module'; // Local Shift Engine
import { OrganizationModule } from './organization/organization.module';
import { SearchModule } from './search/search.module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { PayrollModule } from './payroll/payroll.module';
import { S3Module } from './s3/s3.module';
import { DocumentModule } from './document/document.module';
import { AnnouncementModule } from './announcement/announcement.module';
import { TaskModule } from './task/task.module';
import { AuditModule } from './audit/audit.module';
import { ShiftSwapModule } from './shift-swap/shift-swap.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { NotificationModule } from './notification/notification.module';
import { ResignationModule } from './resignation/resignation.module';
import { RecruitmentModule } from './recruitment/recruitment.module';
import { TrainingModule } from './training/training.module';
import { PlatformModule } from './platform/platform.module';
import { SupportModule } from './support/support.module';
import { CredentialModule } from './credential/credential.module';
import { LoanModule } from './loan/loan.module';
import { ReportsModule } from './reports/reports.module';
import { MessagingModule } from './messaging/messaging.module';
import { AssetModule } from './asset/asset.module';
import { AppraisalModule } from './appraisal/appraisal.module';
import { PerformanceModule } from './performance/performance.module';
import { OutsourceModule } from './outsource/outsource.module';
import { ExpensesModule } from './expenses/expenses.module';
import { SurveysModule } from './surveys/surveys.module';
import { MarqueeModule } from './marquee/marquee.module';
import { InsuranceModule } from './insurance/insurance.module';
import { TdsModule } from './payroll/tax/tds.module';
import { LegalModule } from './legal/legal.module';
import { CopilotModule } from './copilot/copilot.module';

import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TenantThrottlerGuard } from './common/guards/tenant-throttler.guard';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import * as Joi from 'joi';
import { SentryInterceptor } from './common/interceptors/sentry.interceptor';
import { BillingCoreModule } from './platform/billing-core/billing-core.module';
import { SubscriptionGuard } from './platform/subscriptions/guards/subscription.guard';
import { ModuleEntitlementGuard } from './platform/subscriptions/guards/module-entitlement.guard';
import { UserModule } from './user/user.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        PORT: Joi.number().default(5000),
        DATABASE_URL: Joi.string().required(),
        JWT_SECRET: Joi.string().min(32).required(),
        // Must be exactly 64 hex characters (32 bytes) for AES-256-CBC
        ENCRYPTION_KEY: Joi.string()
          .length(64)
          .pattern(/^[0-9a-fA-F]+$/)
          .required(),
        // Required to prevent open-CORS bug when var is missing
        FRONTEND_ORIGIN: Joi.string().uri().required(),
        FRONTEND_URL: Joi.string().uri().required(),
        RESEND_API_KEY: Joi.string().required(),
        SENTRY_DSN: Joi.string().allow('', null).optional(),
        CORS_ALLOW_ALL: Joi.string().optional(),
        RAZORPAY_KEY_ID: Joi.string().allow('', null).optional(),
        RAZORPAY_KEY_SECRET: Joi.string().allow('', null).optional(),
        RAZORPAY_WEBHOOK_SECRET: Joi.string().allow('', null).optional(),
        SANDBOX_PAYMENTS: Joi.string().optional(),
      }),
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        transport:
          process.env.NODE_ENV !== 'production'
            ? { target: 'pino-pretty' }
            : undefined,
      },
    }),
    ServeStaticModule.forRoot({
      // v3.27.0 — resolve against the process working directory so the same
      // physical folder (hrms-backend/uploads) is served in dev (ts-node)
      // AND production (dist/src). The old __dirname-based path pointed at
      // dist/uploads in production, which never existed → every uploaded
      // image (profile photos, logos, documents) 404'd after upload.
      rootPath: join(process.cwd(), 'uploads'),
      serveRoot: '/uploads', // The URL prefix
    }),

    // v3.25.1 — THROTTLING FIX: 100 req/min shared per IP merged EVERYONE
    // behind an office NAT into one bucket → constant 429s. Raised to
    // 600/min (10 req/s) and tracked per-employee by TenantThrottlerGuard.
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 600, // 600 requests per minute, per employee/IP
      },
    ]),

    CronModule.forRoot(), // Initializes the background cron job timer
    ScheduleModule, // Initializes your custom employee shift schedule module
    BillingCoreModule, // Global: SystemConfig, Razorpay, subscription limits & guard
    UserModule, // Global: unified User identity hub (super admin + platform staff + company users)
    PrismaModule,
    AuthModule,
    EmployeeModule,
    AttendanceModule,
    LeaveModule,
    SettingsModule,
    AccessGrantsModule,
    ApprovalWorkflowsModule,
    OrganizationModule,
    SearchModule,
    PayrollModule,
    S3Module,
    DocumentModule,
    AnnouncementModule,
    TaskModule,
    AuditModule,
    ShiftSwapModule,
    OnboardingModule,
    OutsourceModule,
    NotificationModule,
    ResignationModule,
    RecruitmentModule,
    TrainingModule,
    PlatformModule,
    SupportModule,
    CredentialModule,
    LoanModule,
    ReportsModule,
    MessagingModule,
    AssetModule,
    AppraisalModule,
    PerformanceModule,
    ExpensesModule,
    SurveysModule,
    MarqueeModule,
    InsuranceModule, // Insurance & Schemes (employee-paid, 80C/80D)
    TdsModule, // Monthly income-tax (TDS 192) per-payslip service
    LegalModule, // Public legal pages (ToS, privacy, refunds) + platform CRUD
    CopilotModule, // v3.35.0 — Gpilot knowledge-base assistant on the API surface
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      // v3.25.1 — per-employee tracker instead of shared-IP bucket.
      useClass: TenantThrottlerGuard,
    },
    {
      // Global subscription enforcement: expired trials / overdue payments
      // lock the tenant to billing endpoints until settled.
      provide: APP_GUARD,
      useClass: SubscriptionGuard,
    },
    {
      // Global plan-module enforcement: every tenant route is checked
      // against the company's plan entitlement matrix (super-admin
      // controlled). Platform staff bypasses.
      provide: APP_GUARD,
      useClass: ModuleEntitlementGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: SentryInterceptor,
    },
  ],
})
export class AppModule {}
