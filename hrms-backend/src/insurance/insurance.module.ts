import { Module } from '@nestjs/common';
import { InsuranceAdminController } from './insurance-admin.controller';
import { InsuranceEmployeeController } from './insurance-employee.controller';
import { InsuranceService } from './insurance.service';

/**
 * Insurance & Schemes module — employee-paid insurance enrollment with
 * OLD-regime 80C / 80D tax qualification. Exports InsuranceService so the
 * payroll module can pull `getEmployeeMonthlyPremiums(companyId, employeeId,
 * month, year)` per pay period.
 */
@Module({
  controllers: [InsuranceAdminController, InsuranceEmployeeController],
  providers: [InsuranceService],
  exports: [InsuranceService],
})
export class InsuranceModule {}
