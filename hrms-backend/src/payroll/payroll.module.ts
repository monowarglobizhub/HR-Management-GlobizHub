import { Module } from '@nestjs/common';
import { PayrollService } from './payroll.service';
import { PayrollController } from './payroll.controller';
import { PayrollRegisterXlsxService } from './payroll-register-xlsx.service';
import { PayrollRegister4SheetService } from './payroll-register-4sheet.service';
import { PayrollDetailedReportXlsxService } from './payroll-detailed-report-xlsx.service';
import { PayrollChallanXlsxService } from './payroll-challan-xlsx.service';
import { WageRegisterXxviiService } from './wage-register-xxvii.service';
import { GratuityService } from './gratuity.service';
import { PrismaModule } from '../prisma/prisma.module';
import { S3Module } from '../s3/s3.module';
import { AuditModule } from '../audit/audit.module';
import { EmailModule } from '../email/email.module';
import { StatutoryComplianceModule } from './statutory-compliance/statutory-compliance.module';
import { Form16GeneratorService } from './tax/form16-generator.service';
import { PayrollJvService } from './journal/payroll-jv.service';
import { PayrollBatchQueueService } from './batch/payroll-batch-queue.service';
import { PayrollTierGuard } from './guards/payroll-tier.guard';

// ------------------------------------------------------------------
// Parallel workstreams (insurance schemes + monthly TDS) may not have
// landed yet. Lazy require() keeps this module buildable/bootable while
// those files are absent; the moment they exist they are wired into DI
// automatically. PayrollService consumes them defensively (optional DI
// tokens + ModuleRef class lookup + try/catch → deduction falls back to 0).
// ------------------------------------------------------------------
let InsuranceModule: any = null;
try {
  InsuranceModule = require('../insurance/insurance.module').InsuranceModule;
} catch {
  /* insurance module not built yet — parallel dev */
}

let MonthlyTdsService: any = null;
try {
  MonthlyTdsService = require('./tax/monthly-tds.service').MonthlyTdsService;
} catch {
  /* monthly TDS service not built yet — parallel dev */
}

@Module({
  imports: [
    PrismaModule,
    S3Module,
    AuditModule,
    EmailModule,
    StatutoryComplianceModule,
    ...(InsuranceModule ? [InsuranceModule] : []),
  ],
  controllers: [PayrollController],
  providers: [
    PayrollService,
    PayrollRegisterXlsxService,
    PayrollRegister4SheetService,
    PayrollDetailedReportXlsxService,
    PayrollChallanXlsxService,
    WageRegisterXxviiService,
    GratuityService,
    Form16GeneratorService,
    PayrollJvService,
    PayrollBatchQueueService,
    PayrollTierGuard,
    // Registered locally when the parallel agent's service file exists so
    // PayrollService can resolve it without depending on app.module wiring.
    ...(MonthlyTdsService ? [MonthlyTdsService] : []),
  ],
  exports: [
    PayrollService,
    PayrollRegisterXlsxService,
    StatutoryComplianceModule,
    Form16GeneratorService,
    PayrollJvService,
    PayrollBatchQueueService,
    PayrollTierGuard,
  ],
})
export class PayrollModule {}
