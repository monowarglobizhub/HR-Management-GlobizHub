import { Module } from '@nestjs/common';
import { MonthlyTdsService } from './monthly-tds.service';

/**
 * Monthly income-tax (TDS Section 192) module. Exports MonthlyTdsService so
 * the payroll module can call `computeMonthlyTds(...)` per pay period and
 * print the monthly income tax on every payslip.
 */
@Module({
  providers: [MonthlyTdsService],
  exports: [MonthlyTdsService],
})
export class TdsModule {}
