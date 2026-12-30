import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  UseGuards,
  Request,
  Response,
  ParseIntPipe,
  Query,
  Patch,
  Delete,
  Optional,
} from '@nestjs/common';
import type { Response as ExpressResponse } from 'express';
import { PayrollService } from './payroll.service';
import { PayrollRegisterXlsxService, MONTH_NAMES } from './payroll-register-xlsx.service';
import { PayrollDetailedReportXlsxService } from './payroll-detailed-report-xlsx.service';
import { PayrollChallanXlsxService } from './payroll-challan-xlsx.service';
import { WageRegisterXxviiService } from './wage-register-xxvii.service';
import { PayrollRegister4SheetService } from './payroll-register-4sheet.service';
import { PrismaService } from '../prisma/prisma.service';
import { BulkStatusDto } from './dto/bulk-status.dto';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import {
  PayrollTierGuard,
  RequirePayrollTier,
  PayrollFeatureTier,
} from './guards/payroll-tier.guard';
import { UpsertSalaryStructureDto } from './dto/upsert-salary-structure.dto';
import { BulkAssignTemplateDto } from './dto/bulk-assign-template.dto';
import { GenerateBatchPayrollDto } from './dto/generate-batch-payroll.dto';
import { UpsertPayrollAdjustmentsDto } from './dto/payroll-adjustments.dto';
import { CalculateCtcDto } from './dto/calculate-ctc.dto';
import { FinalSettlementDto } from './dto/final-settlement.dto';
import {
  UpsertTaxDeclarationDto,
  VerifyTaxDeclarationDto,
} from './dto/tax-declaration.dto';
import { CreateLoanDto, UpdateLoanStatusDto } from './dto/employee-loan.dto';
import { GratuityService } from './gratuity.service';

@Controller('payroll')
@UseGuards(AuthGuard, PermissionsGuard, PayrollTierGuard)
export class PayrollController {
  constructor(
    private readonly payrollService: PayrollService,
    private readonly payrollRegisterXlsxService: PayrollRegisterXlsxService,
    private readonly payrollDetailedReportXlsxService: PayrollDetailedReportXlsxService,
    private readonly payrollChallanXlsxService: PayrollChallanXlsxService,
    private readonly wageRegisterXxviiService: WageRegisterXxviiService,
    private readonly gratuityService: GratuityService,
    private readonly prisma: PrismaService,
    // Register-4Sheet workbook service (parallel workstream). Optional DI +
    // runtime fallback below keep the app bootable even while the payroll
    // module provider registration lags behind.
    //
    // CONTRACT: PayrollRegister4SheetService.generate4Sheet(
    //   month: number, year: number, companyId: string): Promise<Buffer>
    @Optional()
    private readonly payrollRegister4SheetService?: PayrollRegister4SheetService,
  ) {}

  // HR/Admin: Generate payroll for a single employee
  @Post('generate')
  @RequirePermissions('payroll.manage')
  async generatePayroll(
    @Request() req,
    @Body('employeeId') employeeId: string,
    @Body('month', ParseIntPipe) month: number,
    @Body('year', ParseIntPipe) year: number,
  ) {
    return this.payrollService.generateMonthlyPayroll(
      req.user.companyId,
      employeeId,
      month,
      year,
      req.user.sub,
    );
  }

  // HR/Admin: Bulk payroll run with Asynchronous Background Processing & Ticket (P-14)
  @Post(['batch', 'generate-batch'])
  @RequirePermissions('payroll.manage')
  async generateBatchPayroll(
    @Request() req,
    @Body() dto: GenerateBatchPayrollDto,
  ) {
    return this.payrollService.startBatchPayrollRun(
      req.user.companyId,
      dto.month,
      dto.year,
      req.user.sub,
      dto.departmentId,
    );
  }

  // HR/Admin: Track real-time progress of a batch payroll job
  @Get('batch/:jobId')
  @RequirePermissions('payroll.manage')
  async getBatchProgress(@Request() req, @Param('jobId') jobId: string) {
    return this.payrollService.getBatchRunProgress(req.user.companyId, jobId);
  }

  // HR/Admin: List past batch execution runs
  @Get('batch-runs')
  @RequirePermissions('payroll.manage')
  async listBatchRuns(
    @Request() req,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    return this.payrollService.listBatchRuns(
      req.user.companyId,
      month ? parseInt(month, 10) : undefined,
      year ? parseInt(year, 10) : undefined,
    );
  }

  // Enterprise: Flexible Pay Cycle Configuration (e.g. 26th-to-25th custom cut-offs)
  // v3.42.6 — manual pre-run adjustments (LOP days / extra pay / deductions)
  @Get('adjustments')
  @RequirePermissions('payroll.view')
  async listAdjustments(@Request() req, @Query('month') month: string, @Query('year') year: string) {
    return this.payrollService.listPayrollAdjustments(
      req.user.companyId,
      Number(month),
      Number(year),
    );
  }

  @Put('adjustments')
  @RequirePermissions('payroll.manage')
  async upsertAdjustments(@Request() req, @Body() dto: UpsertPayrollAdjustmentsDto) {
    return this.payrollService.upsertPayrollAdjustments(
      req.user.companyId,
      req.user.sub,
      dto.month,
      dto.year,
      dto.adjustments,
    );
  }

  @Delete('adjustments/:id')
  @RequirePermissions('payroll.manage')
  async deleteAdjustment(@Request() req, @Param('id') id: string) {
    return this.payrollService.deletePayrollAdjustment(req.user.companyId, id);
  }

  @Post('settings/pay-cycle')
  @Patch('settings/pay-cycle')
  @RequirePermissions('payroll.manage')
  @RequirePayrollTier(PayrollFeatureTier.ENTERPRISE)
  async updatePayCycleSettings(
    @Request() req,
    @Body('payCycleType') payCycleType: 'CALENDAR_MONTH' | 'CUSTOM_CUTOFF',
    @Body('payCycleStartDay') payCycleStartDay: number,
    @Body('payCycleEndDay') payCycleEndDay: number,
  ) {
    return this.payrollService.updatePayCycleSettings(
      req.user.companyId,
      payCycleType || 'CALENDAR_MONTH',
      payCycleStartDay || 1,
      payCycleEndDay || 0,
    );
  }

  // Enterprise: View Pending Retroactive Salary Revisions & Arrears
  @Get('arrears/pending')
  @RequirePermissions('payroll.view')
  @RequirePayrollTier(PayrollFeatureTier.ENTERPRISE)
  async getPendingRevisions(
    @Request() req,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.payrollService.getPendingSalaryRevisions(
      req.user.companyId,
      employeeId,
    );
  }

  // HR/Admin: Server-side CTC & Statutory Breakdown Calculator (P-08, P-17)
  @Post('calculate-ctc')
  @RequirePermissions('payroll.manage')
  calculateCtc(@Body() dto: CalculateCtcDto) {
    return this.payrollService.calculateCtc(dto);
  }

  // HR/Admin: Download bank payout advice file (CSV) for NEFT/RTGS bulk payment (P-19)
  @Get('bank-advice')
  @RequirePermissions('payroll.manage')
  async getBankAdvice(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Response() res: ExpressResponse,
  ) {
    const csvContent = await this.payrollService.generateBankAdviceCsv(
      req.user.companyId,
      month,
      year,
    );

    const filename = `bank_advice_${String(month).padStart(2, '0')}_${year}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csvContent);
  }

  // HR/Admin: Download comprehensive Monthly Salary Sheet & ECR Register (CSV)
  @Get('monthly-salary-sheet')
  @RequirePermissions('payroll.manage')
  async downloadMonthlySalarySheet(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Response() res: ExpressResponse,
  ) {
    const csvContent = await this.payrollService.generateMonthlySalarySheetCsv(
      req.user.companyId,
      month,
      year,
    );

    const filename = `salary_sheet_ecr_${String(month).padStart(2, '0')}_${year}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csvContent);
  }

  // v3.12.0 — Gratuity per the Payment of Gratuity Act, 1972 (India):
  // per-employee eligibility, 15/26 estimate, ₹20L cap and 4.81% provision
  @Get('gratuity/summary')
  @RequirePermissions('payroll.view')
  async gratuitySummary(@Request() req) {
    return this.gratuityService.getGratuitySummary(req.user.companyId);
  }

  // v3.23.0 — Gratuity detail for ONE employee (Act inputs, provision since
  // joining, payouts settled) + payout recording + payouts register.
  @Get('gratuity/:employeeId/detail')
  @RequirePermissions('payroll.view')
  async gratuityDetail(@Request() req, @Param('employeeId') employeeId: string) {
    return this.gratuityService.getGratuityDetail(req.user.companyId, employeeId);
  }

  @Post('gratuity/payouts')
  @RequirePermissions('payroll.manage')
  async recordGratuityPayout(@Request() req, @Body() body: any) {
    return this.gratuityService.recordGratuityPayout(
      req.user.companyId,
      body,
      req.user.sub,
    );
  }

  @Get('gratuity/payouts')
  @RequirePermissions('payroll.view')
  async listGratuityPayouts(
    @Request() req,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
  ) {
    return this.gratuityService.listGratuityPayouts(req.user.companyId, from, to);
  }

  // v3.13.0 — Payroll insights for the graphical console: 12-month payout
  // trend, department-wise cost split and YTD totals for the selected year
  @Get('insights')
  @RequirePermissions('payroll.view')
  async payrollInsights(@Request() req, @Query('year', ParseIntPipe) year: number) {
    return this.payrollService.getPayrollInsights(req.user.companyId, year);
  }

  // HR/Admin: Download the statutory Register of Wages (Excel) — v3.11.0 mirrors the
  // ZNS LABS business template (Tamil Nadu Contract Labour Rules Rule 78(1)(a))
  @Get('salary-register-xlsx')
  @RequirePermissions('payroll.manage')
  async downloadSalaryRegisterXlsx(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Response() res: ExpressResponse,
  ) {
    const workbookBuffer =
      await this.payrollRegisterXlsxService.generateSalaryRegisterWorkbook(
        req.user.companyId,
        month,
        year,
      );

    const monthName = MONTH_NAMES[month - 1] || String(month);
    const filename = `Payroll_Register_${monthName}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(workbookBuffer);
  }

  // HR/Admin: Detailed Payroll rows as JSON (Reports → Payroll details view).
  // Same computation as the Excel workbook — the reports page renders this
  // table and its Excel button downloads the workbook itself.
  @Get('detailed-report')
  @RequirePermissions('payroll.view')
  async getDetailedPayrollReport(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
  ) {
    return this.payrollDetailedReportXlsxService.getDetailedPayrollRows(
      req.user.companyId,
      month,
      year,
    );
  }

  // HR/Admin: Detailed Payroll Report (Excel) — every earnings / statutory /
  // other-deduction column on one sheet + a challan-ready statutory summary
  // sheet. Mirrors the customer's own PF-sheet layout (CEO req, Dec 2026).
  @Get('detailed-report-xlsx')
  @RequirePermissions('payroll.view')
  async downloadDetailedPayrollXlsx(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Response() res: ExpressResponse,
  ) {
    const workbookBuffer =
      await this.payrollDetailedReportXlsxService.generateDetailedPayrollWorkbook(
        req.user.companyId,
        month,
        year,
      );

    const monthName = MONTH_NAMES[month - 1] || String(month);
    const filename = `Detailed_Payroll_Report_${monthName}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(workbookBuffer);
  }

  // HR/Admin: EPF challan workbook (Excel) — TRRN-style A/c-wise summary
  // (A/c 1 / 10 / 2 / 21 / 22, total remittance) + register-style per-employee
  // ECR rows (UAN, name, EPF wages, EE, EPS, ER). Register-of-Wages math.
  @Get('pf-challan-xlsx')
  @RequirePermissions('payroll.view')
  async downloadPfChallanXlsx(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Query('establishmentId') establishmentId: string | undefined,
    @Response() res: ExpressResponse,
  ) {
    const workbookBuffer =
      await this.payrollChallanXlsxService.generatePfChallanWorkbook(
        req.user.companyId,
        month,
        year,
        establishmentId || undefined,
      );

    const monthName = MONTH_NAMES[month - 1] || String(month);
    const filename = `PF_Challan_${monthName}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(workbookBuffer);
  }

  // v3.23.0 — REGISTER OF WAGES (Form No. XXVII, Rule 78(1)(a) TN Contract
  // Labour Rules). Reproduces the customer's uploaded register workbook
  // column-for-column with live formulas for any wage period, fed from
  // SalaryStructure + PayrollRecord (LOP, loans, TDS, OT).
  @Get('wage-register-xlsx')
  @RequirePermissions('payroll.view')
  async downloadWageRegisterXlsx(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Query('branchId') branchId: string | undefined,
    @Response() res: ExpressResponse,
  ) {
    const { buffer, filename } =
      await this.wageRegisterXxviiService.generateWageRegisterWorkbook(
        req.user.companyId,
        month,
        year,
        branchId || undefined,
      );
    const monthName = MONTH_NAMES[month - 1] || String(month);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(buffer);
  }

  // HR/Admin: ESIC challan workbook (Excel) — employer code, wage/ESIC totals,
  // IP count, EE 0.75% / ER 3.25% contribution summary + per-employee rows.
  @Get('esic-challan-xlsx')
  @RequirePermissions('payroll.view')
  async downloadEsicChallanXlsx(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Query('establishmentId') establishmentId: string | undefined,
    @Response() res: ExpressResponse,
  ) {
    const workbookBuffer =
      await this.payrollChallanXlsxService.generateEsicChallanWorkbook(
        req.user.companyId,
        month,
        year,
        establishmentId || undefined,
      );

    const monthName = MONTH_NAMES[month - 1] || String(month);
    const filename = `ESIC_Challan_${monthName}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(workbookBuffer);
  }

  // HR/Admin: Bulk status transition (DRAFT -> APPROVED -> PAID) for a list of
  // payroll records. Each record goes through the SAME validation as
  // updatePayrollStatus; invalid transitions are skipped (not fatal) and
  // reported back per-id. All valid updates commit in ONE transaction.
  @Post('bulk-status')
  @RequirePermissions('payroll.manage')
  async bulkUpdateStatus(
    @Request() req,
    @Body() dto: BulkStatusDto & {
      paymentMode?: string;
      paymentRef?: string;
      paidDate?: string;
      paymentBankName?: string;
      paymentBankAccount?: string;
      paymentRemarks?: string;
    },
  ) {
    return this.payrollService.bulkUpdatePayrollStatus(
      req.user.companyId,
      dto.ids,
      dto.status,
      req.user.role,
      req.user.sub,
      dto,
    );
  }

  // HR/Admin: Dispatch payslip summary email to employee (P-18)
  @Post(':id/send-email')
  @RequirePermissions('payroll.manage')
  async sendPayslipEmail(@Request() req, @Param('id') id: string) {
    return this.payrollService.sendPayslipEmail(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  // HR/Admin: View company payrolls for a specific month
  @Get('company')
  @RequirePermissions('payroll.manage')
  async getCompanyPayroll(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
  ) {
    return this.payrollService.getCompanyPayrollByMonth(
      req.user.companyId,
      month,
      year,
    );
  }

  // Employee: Get their own payslips
  @Get('my-payslips')
  async getMyPayslips(@Request() req) {
    return this.payrollService.getMyPayslips(req.user.sub);
  }

  @Post(':id/log-download')
  async logDownload(@Request() req, @Param('id') id: string) {
    return this.payrollService.logPayslipDownload(
      req.user.sub,
      req.user.companyId,
      id,
    );
  }

  // HR/Admin: Get an employee's salary structure
  @Get('salary-structure/:employeeId')
  @RequirePermissions('payroll.view')
  async getSalaryStructure(
    @Request() req,
    @Param('employeeId') employeeId: string,
  ) {
    return this.payrollService.getSalaryStructure(
      req.user.companyId,
      employeeId,
    );
  }

  // HR/Admin: Set an employee's salary structure (supports both /salary-structure and /salary-structure/:employeeId)
  @Post(['salary-structure', 'salary-structure/:employeeId'])
  @RequirePermissions('payroll.manage')
  async setSalaryStructure(
    @Request() req,
    @Param('employeeId') paramEmpId: string,
    @Body('employeeId') bodyEmpId: string,
    @Body() dto: UpsertSalaryStructureDto,
  ) {
    const targetEmpId = paramEmpId || bodyEmpId || (dto as any)?.employeeId;
    const { employeeId: _id, ...salaryData } = dto as any;
    return this.payrollService.upsertSalaryStructure(
      req.user.companyId,
      targetEmpId,
      salaryData,
      req.user.sub,
    );
  }

  // v3.40.3 — SALARY SHEET: all employees with their full structures
  @Get('salary-sheet')
  @RequirePermissions('payroll.view')
  async getSalarySheet(@Request() req) {
    return this.payrollService.getSalarySheet(req.user.companyId);
  }

  // v3.40.3 — SALARY SHEET: bulk-save edited rows (same upsert path per row)
  @Post('salary-sheet/save')
  @RequirePermissions('payroll.manage')
  async saveSalarySheet(
    @Request() req,
    @Body() body: { rows: Array<{ employeeId: string; [key: string]: any }> },
  ) {
    return this.payrollService.saveSalarySheet(
      req.user.companyId,
      body?.rows || [],
      req.user.sub,
    );
  }

  // v3.40.3 — SALARY SHEET: preview a template's derived structure for an
  // annual CTC (assigning a template fills the row with these numbers)
  @Post('salary-sheet/preview-template')
  @RequirePermissions('payroll.view')
  async previewTemplateStructure(
    @Request() req,
    @Body() body: { templateId: string; annualCtc: number },
  ) {
    return this.payrollService.previewTemplateStructure(
      req.user.companyId,
      body?.templateId,
      Number(body?.annualCtc) || 0,
    );
  }

  // HR/Admin: Update payroll status (DRAFT -> APPROVED -> PAID)
  @Patch(':id/status')
  @RequirePermissions('payroll.manage')
  async updateStatus(
    @Request() req,
    @Param('id') id: string,
    @Body() body: {
      status: string;
      paymentMode?: string;
      paymentRef?: string;
      paidDate?: string;
      paymentBankName?: string;
      paymentBankAccount?: string;
      paymentRemarks?: string;
    },
  ) {
    return this.payrollService.updatePayrollStatus(
      req.user.companyId,
      id,
      body.status,
      req.user.role,
      req.user.sub,
      body,
    );
  }

  @Post('templates')
  @RequirePermissions('payroll.manage')
  async createTemplate(@Request() req, @Body() body: any) {
    return this.payrollService.createSalaryTemplate(req.user.companyId, body);
  }

  @Get('templates')
  @RequirePermissions('payroll.manage')
  async getTemplates(@Request() req) {
    return this.payrollService.getSalaryTemplates(req.user.companyId);
  }

  // HR/Admin: employeeId → assigned salary-structure summary (with a
  // best-effort matched template name) for showing which employees already
  // have a salary template/structure (CEO req, Dec 2026).
  @Get('templates/assignments')
  @RequirePermissions('payroll.view')
  async getTemplateAssignments(@Request() req) {
    return this.payrollService.getSalaryTemplateAssignments(
      req.user.companyId,
    );
  }

  // HR/Admin: assign ONE salary template to MANY employees with a COMMON CTC
  // or per-employee INDIVIDUAL CTCs (CEO req, Dec 2026).
  @Post('templates/bulk-assign')
  @RequirePermissions('payroll.manage')
  async bulkAssignTemplate(@Request() req, @Body() dto: BulkAssignTemplateDto) {
    return this.payrollService.bulkAssignSalaryTemplate(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  @Patch('templates/:id')
  @Put('templates/:id')
  @RequirePermissions('payroll.manage')
  async updateTemplate(
    @Request() req,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.payrollService.updateSalaryTemplate(
      req.user.companyId,
      id,
      body,
    );
  }

  @Delete('templates/:id')
  @RequirePermissions('payroll.manage')
  async deleteTemplate(@Request() req, @Param('id') id: string) {
    return this.payrollService.deleteSalaryTemplate(req.user.companyId, id);
  }

  // ==========================================
  // FULL & FINAL SETTLEMENT (F&F)
  // ==========================================
  @Post('settlement/calculate')
  @RequirePermissions('payroll.manage')
  async calculateSettlement(@Request() req, @Body() dto: FinalSettlementDto) {
    return this.payrollService.calculateFinalSettlement(
      req.user.companyId,
      dto,
    );
  }

  @Post('settlement/process')
  @RequirePermissions('payroll.manage')
  async processSettlement(@Request() req, @Body() dto: FinalSettlementDto) {
    return this.payrollService.processFinalSettlement(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  // ==========================================
  // SALARY HOLD & RELEASE
  // ==========================================
  @Patch(':id/hold')
  @RequirePermissions('payroll.manage')
  async holdPayroll(
    @Request() req,
    @Param('id') id: string,
    @Body('reason') reason: string,
  ) {
    return this.payrollService.holdPayrollRecord(
      req.user.companyId,
      id,
      reason,
      req.user.sub,
    );
  }

  @Patch(':id/release')
  @RequirePermissions('payroll.manage')
  async releasePayroll(@Request() req, @Param('id') id: string) {
    return this.payrollService.releasePayrollRecord(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  // ==========================================
  // INCOME TAX & IT DECLARATIONS
  // ==========================================
  @Post('tax-declarations')
  async upsertTaxDeclaration(
    @Request() req,
    @Body() dto: UpsertTaxDeclarationDto,
  ) {
    return this.payrollService.upsertTaxDeclaration(
      req.user.companyId,
      req.user.sub,
      dto,
      req.user.sub,
    );
  }

  @Get('tax-declarations/my')
  async getMyTaxDeclaration(
    @Request() req,
    @Query('financialYear') financialYear: string,
  ) {
    const fy = financialYear || '2026-2027';
    return this.payrollService.getTaxDeclaration(
      req.user.companyId,
      req.user.sub,
      fy,
    );
  }

  @Get('tax-declarations/company')
  @RequirePermissions('payroll.view')
  async listCompanyTaxDeclarations(
    @Request() req,
    @Query('financialYear') financialYear?: string,
  ) {
    return this.payrollService.listCompanyTaxDeclarations(
      req.user.companyId,
      financialYear,
    );
  }

  @Patch('tax-declarations/:id/verify')
  @RequirePermissions('payroll.manage')
  async verifyTaxDeclaration(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: VerifyTaxDeclarationDto,
  ) {
    return this.payrollService.verifyTaxDeclaration(
      req.user.companyId,
      id,
      dto,
      req.user.sub,
    );
  }

  // ==========================================
  // FORM 16 & FORM 24Q
  // ==========================================
  @Get('form16/my')
  async getMyForm16(
    @Request() req,
    @Query('financialYear') financialYear: string,
  ) {
    const fy = financialYear || '2026-2027';
    return this.payrollService.getForm16(req.user.companyId, req.user.sub, fy);
  }

  @Get('form16/:employeeId')
  @RequirePermissions('payroll.view')
  @RequirePayrollTier(PayrollFeatureTier.ENTERPRISE)
  async getEmployeeForm16(
    @Request() req,
    @Param('employeeId') employeeId: string,
    @Query('financialYear') financialYear: string,
  ) {
    const fy = financialYear || '2026-2027';
    return this.payrollService.getForm16(req.user.companyId, employeeId, fy);
  }

  @Get('form24q')
  @RequirePermissions('payroll.manage')
  @RequirePayrollTier(PayrollFeatureTier.ENTERPRISE)
  async downloadForm24Q(
    @Request() req,
    @Query('quarter') quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4',
    @Query('financialYear') financialYear: string,
    @Response() res: ExpressResponse,
  ) {
    const q = quarter || 'Q4';
    const fy = financialYear || '2026-2027';
    const result = await this.payrollService.getForm24Q(
      req.user.companyId,
      q,
      fy,
    );

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.fileName}"`,
    );
    return res.status(200).send(result.content);
  }

  // ==========================================
  // LOANS & SALARY ADVANCES
  // ==========================================
  @Post('loans')
  @RequirePermissions('payroll.manage')
  async createLoan(@Request() req, @Body() dto: CreateLoanDto) {
    return this.payrollService.createLoan(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  @Get('loans/my')
  async getMyLoans(@Request() req) {
    return this.payrollService.getMyLoans(req.user.sub);
  }

  @Get('loans/company')
  @RequirePermissions('payroll.view')
  async listCompanyLoans(
    @Request() req,
    @Query('status') status?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.payrollService.listCompanyLoans(
      req.user.companyId,
      status,
      employeeId,
    );
  }

  @Patch('loans/:id/status')
  @RequirePermissions('payroll.manage')
  async updateLoanStatus(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateLoanStatusDto,
  ) {
    return this.payrollService.updateLoanStatus(
      req.user.companyId,
      id,
      dto,
      req.user.sub,
    );
  }

  // ==========================================
  // ACCOUNTING JOURNAL VOUCHER (JV)
  // ==========================================
  @Get('journal-voucher')
  @RequirePermissions('payroll.manage')
  @RequirePayrollTier(PayrollFeatureTier.ENTERPRISE)
  async getPayrollJv(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Query('format') format: string,
    @Response() res: ExpressResponse,
  ) {
    const jv = await this.payrollService.generatePayrollJv(
      req.user.companyId,
      month,
      year,
    );

    if (format === 'csv') {
      const filename = `payroll_jv_${String(month).padStart(2, '0')}_${year}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`,
      );
      return res.status(200).send(jv.csvContent);
    }

    return res.status(200).json(jv);
  }

  // ==========================================
  // SECTION 194J CONSULTANT / DOCTOR PAYOUTS
  // ==========================================
  @Get('consultant/payouts')
  @RequirePermissions('payroll.view')
  async getConsultantPayouts(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
  ) {
    return this.payrollService.getConsultantPayouts(
      req.user.companyId,
      month,
      year,
    );
  }

  @Get('consultant/:employeeId/form16a')
  @RequirePermissions('payroll.view')
  @RequirePayrollTier(PayrollFeatureTier.ENTERPRISE)
  async getConsultantForm16A(
    @Request() req,
    @Param('employeeId') employeeId: string,
    @Query('financialYear') financialYear: string,
    @Query('quarter', ParseIntPipe) quarter: number,
  ) {
    return this.payrollService.generateForm16A(
      req.user.companyId,
      employeeId,
      financialYear || '2026-2027',
      quarter || 1,
    );
  }

  // ==========================================
  // BONUS AWARDS (FESTIVAL / PERFORMANCE / EX-GRATIA / ...)
  // ==========================================

  // HR/Admin: list bonus awards whose (month, year) wage period overlaps
  // the given date range, with employee code/name attached.
  @Get('bonuses')
  @RequirePermissions('payroll.view')
  async listBonuses(
    @Request() req,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.payrollService.getCompanyBonuses(
      req.user.companyId,
      from,
      to,
    );
  }

  // HR/Admin: create an APPROVED bonus award for an employee's wage month.
  // Body: { employeeId, month (1-12), year, type, label?, amount>0, note? }.
  // Rejected when that month's payroll record is already PAID.
  @Post('bonuses')
  @RequirePermissions('payroll.manage')
  async createBonus(@Request() req, @Body() body: any) {
    return this.payrollService.createBonus(
      req.user.companyId,
      body,
      req.user.sub,
    );
  }

  // HR/Admin: delete a bonus award (blocked once PAID or applied to a PAID
  // payroll record — immutable payout history).
  @Delete('bonuses/:id')
  @RequirePermissions('payroll.manage')
  async deleteBonus(@Request() req, @Param('id') id: string) {
    return this.payrollService.deleteBonus(req.user.companyId, id);
  }

  // HR/Admin: employer-cost finance summary over a date range — company KPIs,
  // department/branch/designation breakouts, per-employee cost table and the
  // period's bonus awards. branchId=all (default) or a branch uuid.
  @Get('finance-summary')
  @RequirePermissions('payroll.view')
  async getFinanceSummary(
    @Request() req,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.payrollService.getFinanceSummary(
      req.user.companyId,
      from,
      to,
      branchId || 'all',
    );
  }

  // ==========================================
  // 4-SHEET WAGE REGISTER WORKBOOK (Excel)
  // ==========================================

  // HR/Admin: 4-sheet wage register workbook (earnings / deductions /
  // statutory contributions / employer cost) for one payroll month.
  // Mirrors the customer's 4-sheet register layout (CEO req, Dec 2026).
  @Get('register-4sheet-xlsx')
  @RequirePermissions('payroll.view')
  async downloadRegister4SheetXlsx(
    @Request() req,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
    @Response() res: ExpressResponse,
  ) {
    // CONTRACT (parallel workstream): PayrollRegister4SheetService
    //   .generate4Sheet(month: number, year: number, companyId: string):
    //   Promise<Buffer> — keep the method name in sync with that service.
    // Optional DI + direct-construction fallback: the provider may not be
    // registered in payroll.module.ts yet; the service only needs the global
    // PrismaService, so constructing it inline is always safe.
    const register4SheetService =
      this.payrollRegister4SheetService ??
      new PayrollRegister4SheetService(this.prisma);

    const workbookBuffer = await register4SheetService.generate4Sheet(
      month,
      year,
      req.user.companyId,
    );

    const monthName = MONTH_NAMES[month - 1] || String(month);
    const filename = `Payroll_Register_4Sheet_${monthName}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(workbookBuffer);
  }

  // ==========================================
  // v3.47.0 — PHASE 2: Direct Payroll Edit, Recalculate & Bulk Importers
  // ==========================================
  @Patch(':id')
  @RequirePermissions('payroll.manage')
  async updatePayrollRecord(
    @Request() req,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.payrollService.updatePayrollRecord(
      req.user.companyId,
      id,
      req.user.sub,
      body || {},
    );
  }

  @Post(':id/recalculate')
  @RequirePermissions('payroll.manage')
  async recalculatePayrollRecord(@Request() req, @Param('id') id: string) {
    return this.payrollService.recalculatePayrollRecord(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  @Post('import/salary-structures')
  @RequirePermissions('payroll.manage')
  async importSalaryStructures(
    @Request() req,
    @Body('rows') rows: Array<Record<string, any>>,
  ) {
    return this.payrollService.importSalaryStructures(
      req.user.companyId,
      req.user.sub,
      rows,
    );
  }

  @Post('import/historical')
  @RequirePermissions('payroll.manage')
  async importHistoricalPayrolls(
    @Request() req,
    @Body('rows') rows: Array<Record<string, any>>,
  ) {
    return this.payrollService.importHistoricalPayrolls(
      req.user.companyId,
      req.user.sub,
      rows,
    );
  }
}
