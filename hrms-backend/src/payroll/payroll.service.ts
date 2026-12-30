import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { decrypt } from '../common/utils/encryption.util';
import {
  calculateCtcBreakdown,
  CtcCalculationInput,
  validateWageSplit50,
} from './payroll-calculator.util';
import { calculateStateProfessionalTax } from './statutory-compliance/common/state-statutory.util';
import {
  computeEpfoShares,
  computeEsicShares,
  EPF_WAGE_CEILING,
  EPS_MAX_SHARE,
  ESI_WAGE_CEILING,
} from './statutory-compliance/common/statutory-wage.engine';
import { BonusType, Prisma } from '../../generated/prisma/client';
import { calculateTds } from './tax/tds-calculator.util';
import { buildStructureFromSalaryTemplate } from '../common/salary-components.util';
import { Form16GeneratorService } from './tax/form16-generator.service';
import { PayrollJvService } from './journal/payroll-jv.service';
import { StatutoryCalculatorService } from './statutory-compliance/common/statutory-calculator.service';
import { PayrollBatchQueueService } from './batch/payroll-batch-queue.service';
import {
  UpsertTaxDeclarationDto,
  VerifyTaxDeclarationDto,
} from './dto/tax-declaration.dto';
import { CreateLoanDto, UpdateLoanStatusDto } from './dto/employee-loan.dto';
import {
  BulkAssignTemplateDto,
} from './dto/bulk-assign-template.dto';

@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3Service: S3Service,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
    private readonly form16Service: Form16GeneratorService,
    private readonly jvService: PayrollJvService,
    private readonly statutoryCalculator: StatutoryCalculatorService,
    @Inject(forwardRef(() => PayrollBatchQueueService))
    private readonly batchQueue: PayrollBatchQueueService,
    private readonly moduleRef: ModuleRef,
    // Parallel workstreams (insurance schemes + monthly TDS) may not be
    // registered yet — optional DI + runtime resolution keep payroll buildable
    // and runnable either way. Every call site is try/catch-guarded: if the
    // service is missing mid-flight, the deduction falls back to 0 and is
    // logged; payroll must never crash.
    @Optional() @Inject('InsuranceService')
    private readonly insuranceService?: any,
    @Optional() @Inject('MonthlyTdsService')
    private readonly monthlyTdsService?: any,
  ) {}

  /**
   * Resolves the InsuranceService from the parallel workstream at runtime
   * (string DI token first, then a whole-app class lookup). Returns null when
   * the module has not landed yet — callers treat that as "no premiums".
   * Contract: getEmployeeMonthlyPremiums(companyId, employeeId, month, year)
   *   → { total, items: [{ schemeName, schemeType, policyNumber,
   *        monthlyPremium, taxSection: '80C'|'80D'|null }] }
   */
  private resolveInsuranceService(): any | null {
    if (this.insuranceService) return this.insuranceService;
    try {
      const mod: any = require('../insurance/insurance.service');
      const cls = mod?.InsuranceService;
      if (cls && this.moduleRef) {
        return this.moduleRef.get(cls, { strict: false });
      }
    } catch {
      /* insurance module not built/registered yet — parallel dev */
    }
    return null;
  }

  /**
   * Resolves the MonthlyTdsService at runtime. Returns null when missing.
   * Contract: computeMonthlyTds(input) → { monthlyTds, annualTaxable,
   *   annualTax, slabs, regime, standardDeduction, rebateApplied }
   */
  private resolveMonthlyTdsService(): any | null {
    if (this.monthlyTdsService) return this.monthlyTdsService;
    try {
      const mod: any = require('./tax/monthly-tds.service');
      const cls = mod?.MonthlyTdsService;
      if (cls && this.moduleRef) {
        return this.moduleRef.get(cls, { strict: false });
      }
    } catch {
      /* monthly TDS service not built/registered yet — parallel dev */
    }
    return null;
  }

  /**
   * Insurance / scheme premiums for one employee+month. Defensive: any failure
   * (service missing, runtime error, malformed payload) yields a zero total.
   */
  private async getInsuranceDeduction(
    companyId: string,
    employeeId: string,
    month: number,
    year: number,
  ): Promise<{ total: number; items: any[] }> {
    const service = this.resolveInsuranceService();
    if (!service?.getEmployeeMonthlyPremiums) return { total: 0, items: [] };
    try {
      const res = await service.getEmployeeMonthlyPremiums(
        companyId,
        employeeId,
        month,
        year,
      );
      const total = Number(res?.total);
      const items = Array.isArray(res?.items) ? res.items : [];
      return {
        total: Number.isFinite(total) && total > 0 ? total : 0,
        items,
      };
    } catch (err: any) {
      console.warn(
        `[payroll] InsuranceService.getEmployeeMonthlyPremiums unavailable, insurance deduction = 0: ${err?.message || err}`,
      );
      return { total: 0, items: [] };
    }
  }

  /**
   * Letterheads are stored as private S3 objects. Convert the stored URL to a
   * short-lived view URL for API consumers without changing the saved value.
   */
  private async attachPayslipLetterheadUrls(records: any[]) {
    return Promise.all(
      records.map(async (record) => {
        const breakdown = record.breakdown;
        const snapshotUrl = breakdown?.meta?.letterheadUrl;
        const currentUrl = record.company?.settings?.payslipHeaderUrl;
        const sourceUrl = snapshotUrl || currentUrl;

        // v3.9.8: sign the company logo too — payslip PDFs embed it in the
        // branded header, and the raw S3 URL is private.
        let settingsOut = record.company?.settings;
        const logoUrl = settingsOut?.companyLogo;
        if (settingsOut && logoUrl) {
          try {
            settingsOut = {
              ...settingsOut,
              companyLogo: await this.s3Service.getPresignedUrl(logoUrl),
            };
          } catch {
            /* keep the raw URL — the client falls back to text-only header */
          }
        }

        if (!sourceUrl && settingsOut === record.company?.settings) return record;

        const viewUrl = sourceUrl ? await this.s3Service.getPresignedUrl(sourceUrl) : undefined;
        return {
          ...record,
          company: record.company
            ? {
                ...record.company,
                settings: settingsOut
                  ? viewUrl
                    ? { ...settingsOut, payslipHeaderUrl: viewUrl }
                    : settingsOut
                  : settingsOut,
              }
            : record.company,
          breakdown: snapshotUrl
            ? {
                ...breakdown,
                meta: { ...breakdown.meta, letterheadUrl: viewUrl },
              }
            : breakdown,
        };
      }),
    );
  }

  // ==========================================
  // HELPER: WORKING DAYS CALCULATION
  // ==========================================

  /**
   * P-16: Working days calculated using company working-days configuration
   * rather than hardcoding Saturday and Sunday as weekends.
   */
  private async calculateWorkingDaysInRange(
    startDate: Date,
    endDate: Date,
    companyId: string,
    companyWorkingDays?: string[],
  ): Promise<number> {
    const start = new Date(startDate);
    const end = new Date(endDate);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    const holidays = await this.prisma.holiday.findMany({
      where: { companyId, date: { gte: start, lte: end } },
      select: { date: true },
    });

    const holidayDates = holidays.map((h) => h.date.getTime());
    let workingDays = 0;
    const currentDate = new Date(start);

    const dayNames = [
      'SUNDAY',
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY',
      'SATURDAY',
    ];
    const activeWorkingDays =
      companyWorkingDays && companyWorkingDays.length > 0
        ? companyWorkingDays.map((d) => d.toUpperCase())
        : ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];

    while (currentDate <= end) {
      const dayName = dayNames[currentDate.getDay()];
      const isWorkingDay = activeWorkingDays.includes(dayName);
      const isHoliday = holidayDates.includes(currentDate.getTime());

      if (isWorkingDay && !isHoliday) {
        workingDays++;
      }
      currentDate.setDate(currentDate.getDate() + 1);
    }
    return workingDays;
  }

  // ==========================================
  // CORE: GENERATE MONTHLY PAYROLL
  // ==========================================

  /**
   * Resolves the start and end dates for a payroll cycle.
   * Supports standard calendar months (1st to end-of-month) as well as enterprise
   * custom cut-off windows (e.g., 26th of previous month to 25th of current month).
   */
  getPayCycleDateRange(
    month: number,
    year: number,
    settings?: {
      payCycleType?: string | null;
      payCycleStartDay?: number | null;
      payCycleEndDay?: number | null;
    } | null,
  ) {
    const isCustom =
      settings?.payCycleType === 'CUSTOM_CUTOFF' &&
      (settings?.payCycleStartDay || 1) > 1;

    if (isCustom) {
      const startDay = settings?.payCycleStartDay || 26;
      const endDay =
        settings?.payCycleEndDay && settings.payCycleEndDay > 0
          ? settings.payCycleEndDay
          : startDay - 1;

      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;

      const cycleStart = new Date(
        Date.UTC(prevYear, prevMonth - 1, startDay, 0, 0, 0, 0),
      );
      const cycleEnd = new Date(
        Date.UTC(year, month - 1, endDay, 23, 59, 59, 999),
      );
      const daysInCycle =
        Math.round(
          (cycleEnd.getTime() - cycleStart.getTime()) / (1000 * 60 * 60 * 24),
        ) + 1;

      return {
        cycleStart,
        cycleEnd,
        daysInPeriod: daysInCycle,
        cycleType: 'CUSTOM_CUTOFF',
        startDay,
        endDay,
      };
    }

    const cycleStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cycleEnd = new Date(
      Date.UTC(year, month - 1, daysInMonth, 23, 59, 59, 999),
    );

    return {
      cycleStart,
      cycleEnd,
      daysInPeriod: daysInMonth,
      cycleType: 'CALENDAR_MONTH',
      startDay: 1,
      endDay: daysInMonth,
    };
  }

  // ──────────────────────────────────────────────────────────────
  // v3.42.6 — manual pre-run adjustments (LOP / extras) CRUD
  // ──────────────────────────────────────────────────────────────

  async listPayrollAdjustments(companyId: string, month: number, year: number) {
    return this.prisma.payrollAdjustment.findMany({
      where: { companyId, month, year },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async upsertPayrollAdjustments(
    companyId: string,
    userId: string,
    month: number,
    year: number,
    entries: Array<{
      employeeId: string;
      lopDaysOverride?: number | null;
      extraEarnings?: number;
      extraDeductions?: number;
      note?: string;
    }>,
  ) {
    const saved: any[] = [];
    for (const e of entries) {
      // Skip entries that carry no data at all (empty row submitted by UI)
      const empty =
        (e.lopDaysOverride == null || Number(e.lopDaysOverride) === 0) &&
        !Number(e.extraEarnings) &&
        !Number(e.extraDeductions) &&
        !(e.note || '').trim();
      const belongs = await this.prisma.employee.findFirst({
        where: { id: e.employeeId, companyId },
        select: { id: true },
      });
      if (!belongs) continue;
      if (empty) {
        // Clear any previously saved adjustment for a now-empty row
        await this.prisma.payrollAdjustment
          .deleteMany({
            where: { employeeId: e.employeeId, companyId, month, year },
          })
          .catch(() => undefined);
        continue;
      }
      const rec = await this.prisma.payrollAdjustment.upsert({
        where: {
          employeeId_month_year: { employeeId: e.employeeId, month, year },
        },
        create: {
          companyId,
          employeeId: e.employeeId,
          month,
          year,
          lopDaysOverride:
            e.lopDaysOverride == null ? null : Number(e.lopDaysOverride),
          extraEarnings: Number(e.extraEarnings) || 0,
          extraDeductions: Number(e.extraDeductions) || 0,
          note: e.note?.trim() || null,
          createdById: userId,
        },
        update: {
          lopDaysOverride:
            e.lopDaysOverride == null ? null : Number(e.lopDaysOverride),
          extraEarnings: Number(e.extraEarnings) || 0,
          extraDeductions: Number(e.extraDeductions) || 0,
          note: e.note?.trim() || null,
          createdById: userId,
        },
      });
      saved.push(rec);
    }
    return { saved: saved.length, month, year };
  }

  async deletePayrollAdjustment(companyId: string, id: string) {
    const rec = await this.prisma.payrollAdjustment.findUnique({
      where: { id },
      select: { companyId: true },
    });
    if (!rec || rec.companyId !== companyId) {
      throw new NotFoundException('Adjustment not found');
    }
    await this.prisma.payrollAdjustment.delete({ where: { id } });
    return { ok: true };
  }

  async generateMonthlyPayroll(
    companyId: string,
    employeeId: string,
    month: number,
    year: number,
    generatedById: string,
  ) {
    if (month < 1 || month > 12) {
      throw new BadRequestException('Month must be between 1 and 12.');
    }
    if (year < 2020 || year > 2100) {
      throw new BadRequestException('Invalid payroll year.');
    }

    // 1. Fetch Company Settings for branding, working days, and flexible Pay Cycle
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: {
        name: true,
        settings: {
          select: {
            payslipHeaderUrl: true,
            workingDays: true,
            payCycleType: true,
            payCycleStartDay: true,
            payCycleEndDay: true,
            nightShiftAllowanceRate: true,
          },
        },
      },
    });

    // Resolve flexible pay cycle boundaries (Calendar vs Custom Cut-off e.g. 26th-25th)
    const cycle = this.getPayCycleDateRange(month, year, company?.settings);
    const { cycleStart, cycleEnd, daysInPeriod } = cycle;

    // 2. Prevent Double-Processing
    // v3.37.0 FIX — CANCELLED records no longer brick the month: a cancelled
    // draft can be re-generated (the old guard matched ANY record, so one
    // cancellation permanently blocked that employee+month).
    const existingRecord = await this.prisma.payrollRecord.findFirst({
      where: { employeeId, month, year, status: { not: 'CANCELLED' } },
    });
    if (existingRecord) {
      throw new BadRequestException(
        `Payroll for ${month}/${year} has already been generated for this employee.`,
      );
    }

    // 3. Fetch Employee & Active Salary Structure
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      include: { salaryStructure: true },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found in your company.');
    }

    if (employee.employmentStatus === 'INVITED') {
      throw new BadRequestException(
        'Cannot generate payroll for an employee with INVITED status.',
      );
    }

    const structure = employee.salaryStructure;
    if (!structure) {
      throw new NotFoundException(
        'No active salary structure found for this employee.',
      );
    }

    // Scheduled working days in the pay cycle
    const totalScheduledWorkingDays = await this.calculateWorkingDaysInRange(
      cycleStart,
      cycleEnd,
      companyId,
      company?.settings?.workingDays,
    );

    // ========================================================
    // DOCTOR / CONSULTANT 194J PROFESSIONAL FEES PIPELINE
    // ========================================================
    const isConsultant =
      (employee as any).workerType === 'CONSULTANT' ||
      (employee as any).tdsSection === '194J';

    if (isConsultant) {
      const retainerFee =
        (structure as any).retainerFee > 0
          ? (structure as any).retainerFee
          : structure.basicSalary;

      // Handle custom earnings/allowances (OPD share, surgery share, on-call allowances)
      let customEarningsTotal = 0;
      let customDeductionsTotal = 0;
      const customBreakdown: any[] = [];

      if (Array.isArray(structure.customComponents)) {
        for (const comp of structure.customComponents as any[]) {
          const val = Number(comp.value) || 0;
          if (comp.type === 'EARNING') {
            customEarningsTotal += val;
          } else if (comp.type === 'DEDUCTION') {
            customDeductionsTotal += val;
          }
          customBreakdown.push({
            name: comp.name,
            type: comp.type,
            amount: val,
          });
        }
      }

      const variableAllowances =
        (structure.otherAllowances || 0) +
        customEarningsTotal +
        ((structure as any).opdConsultationRate || 0);

      const grossProfessionalFees = parseFloat(
        (retainerFee + variableAllowances).toFixed(2),
      );

      // Bonus awards for this consultant-month are paid out with the
      // professional fees (same treatment as the salaried run: paid in full,
      // never LOP-prorated, taxable — under 194J here; no EPF/ESI applies).
      const bonusAwards = await this.prisma.bonusAward.findMany({
        where: {
          companyId,
          employeeId,
          month,
          year,
          status: 'APPROVED',
        },
        orderBy: { createdAt: 'asc' },
      });
      const bonusTotal = bonusAwards.reduce((s, b) => s + (b.amount || 0), 0);
      const totalPayoutWithBonus = parseFloat(
        (grossProfessionalFees + bonusTotal).toFixed(2),
      );

      // Section 194J TDS: Flat 10% (or employee configured rate e.g. 2% or 10%)
      const tdsRate = (employee as any).tdsRate ?? 10;
      // Section 194J statutory threshold is ₹30,000/year — the bonus is part
      // of the payment for professional services, so it counts towards the
      // threshold and the TDS base.
      let calculated194jTds = 0;
      if (
        totalPayoutWithBonus * 12 >= 30000 ||
        totalPayoutWithBonus >= 30000
      ) {
        calculated194jTds = parseFloat(
          ((totalPayoutWithBonus * tdsRate) / 100).toFixed(2),
        );
      }

      // Check active loans/advances for this consultant
      const activeLoan = await this.prisma.employeeLoan.findFirst({
        where: {
          employeeId,
          status: { in: ['APPROVED', 'ACTIVE'] },
          remainingBalance: { gt: 0 },
        },
      });

      let loanDeduction = 0;
      if (activeLoan) {
        loanDeduction = Math.min(
          activeLoan.monthlyEmi,
          activeLoan.remainingBalance,
        );
      }

      const totalDeductions = parseFloat(
        (calculated194jTds + loanDeduction + customDeductionsTotal).toFixed(2),
      );
      const netPayout = parseFloat(
        Math.max(0, totalPayoutWithBonus - totalDeductions).toFixed(2),
      );

      const consultantRecord = await this.prisma.payrollRecord.create({
        data: {
          companyId,
          employeeId,
          month,
          year,
          totalWorkingDays: totalScheduledWorkingDays,
          presentDays: totalScheduledWorkingDays,
          unpaidLeaves: 0,
          overtimeHours: 0,

          basicPay: retainerFee,
          allowances: variableAllowances,
          deductions: totalDeductions,
          netSalary: netPayout,
          loanDeductions: loanDeduction,
          tdsDeduction: calculated194jTds,

          // Bonus snapshot — same convention as the salaried snapshot
          bonusAmount: bonusTotal,
          bonusBreakdown: bonusAwards.map((b) => ({
            id: b.id,
            type: b.type,
            label: b.label,
            amount: b.amount,
          })),

          workerType: 'CONSULTANT',
          tdsSection: '194J',
          tdsRate,
          formType: 'FORM_16A',
          professionalFees: grossProfessionalFees,

          status: 'DRAFT',
          processedById: generatedById,
          processedDate: new Date(),

          breakdown: {
            meta: {
              companyName: company?.name ?? null,
              letterheadUrl: company?.settings?.payslipHeaderUrl ?? null,
              generatedAt: new Date().toISOString(),
              payoutType: 'PROFESSIONAL_FEES_194J',
              formType: 'FORM_16A',
            },
            professionalFees: {
              retainerFee,
              variableFees: variableAllowances,
              customEarnings: customEarningsTotal,
              customComponents: customBreakdown,
              grossProfessionalFees,
            },
            bonuses: {
              // Paid with the fees; taxable under 194J (see taxDetails)
              total: bonusTotal,
              awards: bonusAwards.map((b) => ({
                id: b.id,
                type: b.type,
                label: b.label,
                amount: b.amount,
              })),
            },
            taxDetails: {
              section: '194J',
              natureOfPayment: 'Fees for Professional or Technical Services',
              rate: tdsRate,
              tdsDeducted: calculated194jTds,
              thresholdApplicable: 30000,
            },
            statutoryExemptions: {
              epfo: 'EXEMPT',
              esic: 'EXEMPT',
              professionalTax: 'EXEMPT',
              labourWelfareFund: 'EXEMPT',
              reason: 'Independent Professional Consultant / Doctor u/s 194J',
            },
            deductions: {
              tds: calculated194jTds,
              loans: loanDeduction,
              customDeductions: customDeductionsTotal,
              totalDeductions,
            },
            netPayout,
          },
        },
      });

      // Lock the consultant's bonus awards into this snapshot as well.
      if (bonusAwards.length) {
        await this.prisma.bonusAward.updateMany({
          where: { id: { in: bonusAwards.map((b) => b.id) } },
          data: { appliedToPayroll: true },
        });
      }

      // Audit Log
      await this.auditService.logAction(
        companyId,
        generatedById,
        'CREATE',
        'PayrollRecord',
        consultantRecord.id,
        null,
        { month, year, employeeId, netSalary: netPayout, tdsSection: '194J' },
      );

      return consultantRecord;
    }

    // 5. ATTENDANCE & LEAVE RECONCILIATION
    // Fetch all APPROVED leaves overlapping this pay cycle
    const overlappingLeaves = await this.prisma.leaveRequest.findMany({
      where: {
        employeeId,
        status: 'APPROVED',
        startDate: { lte: cycleEnd },
        endDate: { gte: cycleStart },
      },
      include: {
        allocation: {
          include: {
            leavePolicy: true,
          },
        },
      },
    });

    let approvedUnpaidLeaveDays = 0;
    let approvedPaidLeaveDays = 0;

    for (const leave of overlappingLeaves) {
      const isUnpaid =
        leave.type === 'UNPAID' ||
        leave.allocation?.leavePolicy?.isPaid === false;

      const effectiveStart =
        leave.startDate < cycleStart ? cycleStart : leave.startDate;
      const effectiveEnd = leave.endDate > cycleEnd ? cycleEnd : leave.endDate;

      const chunkDays = await this.calculateWorkingDaysInRange(
        effectiveStart,
        effectiveEnd,
        companyId,
        company?.settings?.workingDays,
      );

      if (isUnpaid) {
        approvedUnpaidLeaveDays += chunkDays;
      } else {
        approvedPaidLeaveDays += chunkDays;
      }
    }

    // Fetch Attendance records in the pay cycle
    const attendanceRecords = await this.prisma.attendance.findMany({
      where: {
        employeeId,
        companyId,
        date: {
          gte: cycleStart,
          lte: cycleEnd,
        },
      },
      select: {
        status: true,
        isHalfDay: true,
        overtimeHours: true,
        shift: {
          select: {
            isNightShift: true,
          },
        },
      },
    });

    let attendanceWorkedDays = 0;
    let totalOvertimeHours = 0;
    let nightShiftsCount = 0;

    for (const att of attendanceRecords) {
      // LATE is a worked day (the employee arrived after shift start but
      // worked) — treating it as an absence made every late arrival a full
      // month LOP. Only true non-work statuses (ABSENT, no record) fall
      // through to the unexcused-absence LOP below.
      if (att.status === 'PRESENT' || att.status === 'LATE') {
        attendanceWorkedDays += att.isHalfDay ? 0.5 : 1.0;
        if ((att as any).shift?.isNightShift) {
          nightShiftsCount += att.isHalfDay ? 0.5 : 1.0;
        }
      } else if (att.status === 'HALF_DAY') {
        attendanceWorkedDays += 0.5;
        if ((att as any).shift?.isNightShift) {
          nightShiftsCount += 0.5;
        }
      }
      totalOvertimeHours += att.overtimeHours || 0;
    }

    const nightShiftRate =
      (company?.settings as any)?.nightShiftAllowanceRate || 0;
    const totalNightShiftAllowance = nightShiftsCount * nightShiftRate;

    // P-02: Attendance-linked LOP:
    // If an employee neither attended nor was on approved paid leave during a working day,
    // that unexcused absence is deducted.
    // v3.37.0 FIX — approved UNPAID leave days are also "accounted" days: they
    // were already counted in approvedUnpaidLeaveDays below, so leaving them
    // out here made the shortfall double-count every unpaid-leave day
    // (once as the shortfall, once as approved unpaid leave) and prorated
    // the whole salary twice as hard.
    const accountedDays =
      attendanceWorkedDays + approvedPaidLeaveDays + approvedUnpaidLeaveDays;
    const unexcusedAbsenceDays = Math.max(
      0,
      totalScheduledWorkingDays - accountedDays,
    );
    let totalUnpaidDays = Math.min(
      totalScheduledWorkingDays,
      approvedUnpaidLeaveDays + unexcusedAbsenceDays,
    );

    // v3.42.6 — HR-entered manual pre-run adjustments. lopDaysOverride
    // REPLACES the attendance-derived LOP (admin decides the final LOP);
    // extra earnings/deductions ride along the custom components below.
    const manualAdjustment = await this.prisma.payrollAdjustment
      .findUnique({
        where: { employeeId_month_year: { employeeId, month, year } },
      })
      .catch(() => null);
    if (manualAdjustment?.lopDaysOverride != null) {
      totalUnpaidDays = Math.min(
        totalScheduledWorkingDays,
        Math.max(0, Number(manualAdjustment.lopDaysOverride)),
      );
    }

    // 6. FINANCIAL MATH
    const workingDaysDivisor =
      totalScheduledWorkingDays > 0 ? totalScheduledWorkingDays : daysInPeriod;

    // ================================================================
    // EARNED-WAGE PRORATION — customer Register of Wages methodology
    // (Form No. XXVII [Rule 78(1)(a)]): every fixed component is paid at
    // actual × daysWorked/totalDays (e.g. basic 12,500 at 26/30 → 10,833),
    // so gross EARNED wages (and the statutory wages derived from them)
    // reflect LOP. Attendance-driven pay (overtime, night-shift allowance)
    // and arrears are earned as worked and are NOT prorated again.
    // ================================================================
    const paidRatio =
      workingDaysDivisor > 0
        ? Math.max(
            0,
            Math.min(
              1,
              (workingDaysDivisor - totalUnpaidDays) / workingDaysDivisor,
            ),
          )
        : 1;
    const prorate = (component: number): number =>
      Math.round((component || 0) * paidRatio);

    // P-01: Calculate hourly rate and overtime pay (standard 8-hour shift)
    const hourlyRate =
      totalScheduledWorkingDays > 0
        ? structure.basicSalary / (totalScheduledWorkingDays * 8)
        : structure.basicSalary / (daysInPeriod * 8);
    const overtimePay = parseFloat(
      (totalOvertimeHours * hourlyRate).toFixed(2),
    );

    // P-06: Include dearnessAllowance & otherAllowances in earnings
    const dearnessAllowance = (structure as any).dearnessAllowance || 0;
    const otherAllowances = structure.otherAllowances || 0;

    // Handle dynamic custom components (custom allowances & custom deductions)
    let customEarningsTotal = 0;
    let customDeductionsTotal = 0;
    const customBreakdown: any[] = [];

    if (Array.isArray(structure.customComponents)) {
      for (const comp of structure.customComponents as any[]) {
        const val = Number(comp.value) || 0;
        if (comp.type === 'EARNING') {
          customEarningsTotal += val;
        } else if (comp.type === 'DEDUCTION') {
          customDeductionsTotal += val;
        }
        customBreakdown.push({
          name: comp.name,
          type: comp.type,
          amount: val,
        });
      }
    }

    // v3.45.0 — manual extra earnings entered before the run are ONE-OFF
    // adjustments (incentives, arrears, reimbursements) and MUST NOT be
    // prorated down by LOP days. Keep them separate from customEarningsTotal.
    let manualExtraEarnings = 0;
    if (manualAdjustment?.extraEarnings) {
      const amount = Math.max(0, Number(manualAdjustment.extraEarnings));
      manualExtraEarnings = amount;
      customBreakdown.push({
        name: manualAdjustment.note?.trim()
          ? `Manual: ${manualAdjustment.note.trim()}`.slice(0, 80)
          : 'Manual earning adjustment',
        type: 'EARNING',
        amount,
      });
    }
    if (manualAdjustment?.extraDeductions) {
      const amount = Math.max(0, Number(manualAdjustment.extraDeductions));
      customDeductionsTotal += amount;
      customBreakdown.push({
        name: manualAdjustment.note?.trim()
          ? `Manual: ${manualAdjustment.note.trim()}`.slice(0, 80)
          : 'Manual deduction adjustment',
        type: 'DEDUCTION',
        amount,
      });
    }

    const allowances =
      dearnessAllowance +
      structure.hra +
      structure.conveyanceAllowance +
      structure.medicalAllowance +
      structure.specialAllowance +
      otherAllowances +
      customEarningsTotal +
      overtimePay +
      totalNightShiftAllowance;

    // ========================================================
    // RETROACTIVE SALARY REVISIONS & ARREARS ENGINE (SaaS Feature)
    // ========================================================
    let totalArrearsPay = 0;
    // v3.37.0 FIX — arrears rework:
    //  1. Multiple pending revisions are applied CUMULATIVELY (each past
    //     month is topped up to the latest revision effective by then) —
    //     the old code diffed every revision against the same stale
    //     basicPay, paying the full diff twice when two revisions were
    //     pending at once.
    //  2. The HRA delta comes from the employee's actual HRA/basic ratio
    //     instead of a hardcoded 40%.
    //  3. Revisions are settled only when the payroll record is APPROVED —
    //     settling at DRAFT meant a cancelled/hold draft permanently ate
    //     the arrears (settled but never paid). Settlement happens in
    //     settleArrearsForApproval() from the saved breakdown.
    const arrearsBreakdown: Array<{
      revisionId: string;
      reason: string | null;
      effectiveDate: string;
      backdatedMonth: number;
      backdatedYear: number;
      diffBasic: number;
      diffGross: number;
    }> = [];

    const pendingRevisions = await this.prisma.salaryRevisionHistory.findMany({
      where: {
        employeeId,
        companyId,
        isSettled: false,
      },
      orderBy: { effectiveDate: 'asc' },
    });

    const hraRatio =
      structure.basicSalary > 0
        ? Math.min(0.5, Math.max(0, structure.hra / structure.basicSalary))
        : 0.4;

    const pastRecordsForArrears = await this.prisma.payrollRecord.findMany({
      where: {
        employeeId,
        companyId,
        status: { in: ['APPROVED', 'PAID'] },
        OR: [{ year: { lt: year } }, { year, month: { lt: month } }],
      },
      orderBy: [{ year: 'asc' }, { month: 'asc' }],
    });

    if (pendingRevisions.length > 0) {
      let revIdx = 0;
      let currentBasic: number | null = null;
      let currentRevIds: string[] = [];

      for (const pr of pastRecordsForArrears) {
        const prDate = new Date(Date.UTC(pr.year, pr.month - 1, 1));
        // Advance every revision effective at or before this past month.
        while (
          revIdx < pendingRevisions.length &&
          new Date(
            Date.UTC(
              pendingRevisions[revIdx].effectiveDate.getUTCFullYear(),
              pendingRevisions[revIdx].effectiveDate.getUTCMonth(),
              1,
            ),
          ) <= prDate
        ) {
          currentBasic = pendingRevisions[revIdx].newBasicSalary;
          currentRevIds.push(pendingRevisions[revIdx].id);
          revIdx++;
        }
        if (currentBasic == null) continue;

        const diffBasic = Math.max(0, currentBasic - pr.basicPay);
        if (diffBasic <= 0) continue;
        const diffHra = Math.round(diffBasic * hraRatio);
        const diffGross = diffBasic + diffHra;

        totalArrearsPay += diffGross;
        arrearsBreakdown.push({
          revisionId: currentRevIds[currentRevIds.length - 1],
          reason: pendingRevisions[revIdx - 1]?.reason ?? null,
          effectiveDate:
            pendingRevisions[revIdx - 1]?.effectiveDate.toISOString() ??
            new Date().toISOString(),
          backdatedMonth: pr.month,
          backdatedYear: pr.year,
          diffBasic,
          diffGross,
        });
      }
    }

    const grossEarnings = structure.basicSalary + allowances + totalArrearsPay;

    // Earned (LOP-prorated) wages — fixed components prorate, attendance-driven
    // earnings (overtime / night shift) and arrears do not.
    const earnedBasic = prorate(structure.basicSalary);
    const earnedDa = prorate(dearnessAllowance);
    // v3.37.0 — per-component earned amounts so the payslip rows add up to
    // the totals they show (the old breakdown only carried the aggregate).
    const earnedHra = prorate(structure.hra);
    const earnedConveyance = prorate(structure.conveyanceAllowance);
    const earnedMedical = prorate(structure.medicalAllowance);
    const earnedSpecial = prorate(structure.specialAllowance);
    const earnedOtherAllowances = prorate(otherAllowances);
    const earnedCustomEarnings = prorate(customEarningsTotal);
    const earnedFixed =
      earnedBasic +
      earnedDa +
      earnedHra +
      earnedConveyance +
      earnedMedical +
      earnedSpecial +
      earnedOtherAllowances +
      earnedCustomEarnings;
    const grossEarned = parseFloat(
      (
        earnedFixed +
        manualExtraEarnings +
        overtimePay +
        totalNightShiftAllowance +
        totalArrearsPay
      ).toFixed(2),
    );

    // Wages actually payable after loss-of-pay — statutory wages (EPF/ESI/PT)
    // are levied on the month's EARNED salary, not the contracted gross.
    // LOP deduction applies ONLY to prorated fixed salary (never subtract
    // one-off manualExtraEarnings from LOP!).
    const lopDeduction = parseFloat(
      Math.max(0, grossEarnings - (grossEarned - manualExtraEarnings)).toFixed(2),
    );
    const payableGross = grossEarned;

    // ================================================================
    // BONUS AWARDS — approved BonusAward rows for this employee+month.
    // Bonuses are paid on top of the earned (LOP-prorated) gross:
    //   - NOT prorated by LOP (paid in full),
    //   - NOT part of EPF wages (PF stays on basic + DA),
    //   - but IS taxable (flows into the TDS base) and ESI-applicable
    //     (flows into the ESI gross), and is paid out in net salary.
    // ================================================================
    const bonusAwards = await this.prisma.bonusAward.findMany({
      where: {
        companyId,
        employeeId,
        month,
        year,
        status: 'APPROVED',
      },
      orderBy: { createdAt: 'asc' },
    });
    const bonusTotal = bonusAwards.reduce((s, b) => s + (b.amount || 0), 0);
    const totalGrossWithBonus = payableGross + bonusTotal;

    // ================================================================
    // STATUTORY WAGES — ONE shared engine (statutory-wage.engine.ts),
    // methodology of the customer's Register of Wages (Form XXVII):
    //   EPF wages = min(basic + DA earned, statutory ceiling) — the ceiling
    //   is DATE-AWARE: ₹15,000 (legacy) for wage months before 17 Sep 2026,
    //   ₹25,000 from 17 Sep 2026 (EPF Schemes 2026); historical months stay
    //   on the legacy ceiling. EE/ER PF = round(12% of EPF wages); EPS 8.33%
    //   capped ₹1,250; ESI (gross earned ≤ ₹21,000) EE = ceil(0.75%),
    //   ER = ceil(3.25%).
    // ================================================================
    // Enroll employee in EPF if EITHER employer pfContribution OR employeePf
    // is configured (Salary Sheet / bulk import edits employeePf directly).
    const pfEnrolled =
      (structure.pfContribution || 0) > 0 ||
      ((structure as any).employeePf || 0) > 0;
    const pfShares = computeEpfoShares({
      earnedBasic,
      earnedDa,
      // Middle of the wage month selects the ceiling that applied to THIS
      // wage period — past months always remain on the legacy ₹15,000.
      onDate: new Date(Date.UTC(year, month - 1, 15)),
    });
    const pfWages = pfEnrolled ? pfShares.pfWages : 0;
    const employeePf = pfEnrolled ? pfShares.employeePf : 0;
    const employerPf = pfEnrolled ? pfShares.employerPf : 0;
    const employerEps = pfEnrolled ? pfShares.eps : 0;
    const employerEpfDiff = pfEnrolled ? pfShares.epfDiff : 0;

    const esiShares = computeEsicShares({
      // ESI gross INCLUDES bonus (bonus is ESI-applicable, though not LOP-prorated)
      earnedGross: totalGrossWithBonus,
      presentDays: Math.max(0, totalScheduledWorkingDays - totalUnpaidDays),
    });
    const employeeEsi = esiShares ? esiShares.employeeEsi : 0;
    const employerEsi = esiShares ? esiShares.employerEsi : 0;
    const esiWages = esiShares ? esiShares.esiWages : 0;

    // Professional Tax: Dynamic State PT or configured value. The tenant
    // default state is Tamil Nadu — the customer register deducts a flat
    // ₹208/month for earned gross > ₹12,500 (₹115 for ₹7,501–₹12,500).
    const statePt = calculateStateProfessionalTax({
      state: (company?.settings as any)?.state || 'TAMIL NADU',
      // PT gross INCLUDES bonus (bonuses are taxable wages for PT slabs)
      grossSalary: totalGrossWithBonus,
      month,
    });
    const professionalTax =
      structure.professionalTax > 0 ? structure.professionalTax : statePt;

    // ---- Insurance / scheme premiums (parallel workstream, defensive) ----
    // Called FIRST: its 80C/80D totals feed the monthly TDS projection.
    const insurance = await this.getInsuranceDeduction(
      companyId,
      employeeId,
      month,
      year,
    );
    const insuranceDeduction = insurance.total;
    const insurance80c = insurance.items
      .filter((i) => i?.taxSection === '80C')
      .reduce((s, i) => s + (Number(i?.monthlyPremium) || 0), 0);
    const insurance80d = insurance.items
      .filter((i) => i?.taxSection === '80D')
      .reduce((s, i) => s + (Number(i?.monthlyPremium) || 0), 0);

    // ---- Monthly TDS (parallel workstream, defensive) ----
    // Projects the month's gross over 12 months, adds the insurance 80C/80D
    // totals and follows the employee's tax regime.
    const currentFinancialYear =
      month >= 4 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
    const approvedTaxDeclaration =
      await this.prisma.employeeTaxDeclaration.findFirst({
        where: {
          employeeId,
          financialYear: currentFinancialYear,
          status: 'APPROVED',
        },
      });

    const regime =
      ((employee as any).taxRegime as string) ||
      (approvedTaxDeclaration?.regime as string) ||
      'NEW';

    let calculatedTds = structure.taxDeduction || 0;
    let tdsSource = 'STRUCTURE';
    const monthlyTdsService = this.resolveMonthlyTdsService();
    if (monthlyTdsService?.computeMonthlyTds) {
      try {
        const tdsResult = await monthlyTdsService.computeMonthlyTds({
          employeeId,
          companyId,
          month,
          year,
          regime,
          // TDS base INCLUDES bonus (bonuses are taxable salary income)
          monthlyGross: totalGrossWithBonus,
          annualGross: totalGrossWithBonus * 12, // monthlyGross × 12 projection
          insurance80c,
          insurance80d,
        });
        const monthlyTds = Number(tdsResult?.monthlyTds);
        if (Number.isFinite(monthlyTds) && monthlyTds >= 0) {
          calculatedTds = monthlyTds;
          tdsSource = 'MONTHLY_TDS_SERVICE';
        } else {
          console.warn(
            '[payroll] MonthlyTdsService.computeMonthlyTds returned no usable monthlyTds — falling back to configured/declaration TDS',
          );
        }
      } catch (err: any) {
        console.warn(
          `[payroll] MonthlyTdsService.computeMonthlyTds unavailable, falling back to configured/declaration TDS: ${err?.message || err}`,
        );
      }
    }
    if (tdsSource === 'STRUCTURE' && approvedTaxDeclaration) {
      // Legacy path (declaration-driven) while the monthly TDS service is not
      // registered — same engine as before this change.
      const tdsResult = calculateTds({
        // TDS base INCLUDES bonus (annualised: monthly gross with bonus × 12)
        annualGrossSalary: totalGrossWithBonus * 12,
        annualBasicSalary: structure.basicSalary * 12,
        annualHraReceived: structure.hra * 12,
        regime: (approvedTaxDeclaration.regime as 'OLD' | 'NEW') || 'NEW',
        isMetro: approvedTaxDeclaration.isMetro,
        annualRentPaid: approvedTaxDeclaration.annualRentPaid,
        section80C: approvedTaxDeclaration.section80C,
        section80D: approvedTaxDeclaration.section80D,
        section24b: approvedTaxDeclaration.section24b,
        section80E: approvedTaxDeclaration.section80E,
        section80G: approvedTaxDeclaration.section80G,
        otherDeductions: approvedTaxDeclaration.otherExemptions,
      });
      calculatedTds = tdsResult.monthlyTds;
      tdsSource = 'DECLARATION';
    }
    const incomeTaxDeduction = calculatedTds;

    // Loans & Advances: Check for active loan and compute monthly deduction
    const activeLoan = await this.prisma.employeeLoan.findFirst({
      where: {
        employeeId,
        status: { in: ['APPROVED', 'ACTIVE'] },
        remainingBalance: { gt: 0 },
      },
    });

    let loanDeduction = 0;
    if (activeLoan) {
      loanDeduction = Math.min(
        activeLoan.monthlyEmi,
        activeLoan.remainingBalance,
      );
    }

    const standardDeductions =
      employeePf +
      employeeEsi +
      incomeTaxDeduction +
      professionalTax +
      insuranceDeduction +
      customDeductionsTotal +
      loanDeduction;
    const totalDeductions = standardDeductions + lopDeduction;
    // Net payout = earned gross + bonus (full, never LOP-prorated) − deductions
    const netSalary = parseFloat(
      Math.max(0, totalGrossWithBonus - totalDeductions).toFixed(2),
    );

    // Code on Wages 2019 §7 wage-split check over the SalaryStructure's fixed
    // monthly components (advisory metadata — never blocks the payroll run).
    let wageSplitMeta: {
      excludedTotal: number;
      excludedSharePct: number;
      compliant: boolean;
      addBackToWages: number;
    } | null = null;
    try {
      wageSplitMeta = validateWageSplit50({
        monthlyCtc:
          structure.basicSalary +
          dearnessAllowance +
          structure.hra +
          structure.conveyanceAllowance +
          structure.medicalAllowance +
          structure.specialAllowance +
          otherAllowances,
        basic: structure.basicSalary,
        da: dearnessAllowance,
        hra: structure.hra,
        conveyance: structure.conveyanceAllowance,
        medical: structure.medicalAllowance,
        specialAllowance: structure.specialAllowance,
        otherAllowances: otherAllowances,
      });
    } catch {
      // wageSplit is advisory — ignore malformed structures
    }

    // 7. CREATE IMMUTABLE SNAPSHOT
    const record = await this.prisma.payrollRecord.create({
      data: {
        companyId,
        employeeId,
        month,
        year,
        totalWorkingDays: totalScheduledWorkingDays,
        presentDays: Math.max(0, totalScheduledWorkingDays - totalUnpaidDays),
        unpaidLeaves: totalUnpaidDays,
        overtimeHours: totalOvertimeHours,
        nightShiftAllowance: totalNightShiftAllowance,

        basicPay: structure.basicSalary,
        allowances,
        arrearsPay: totalArrearsPay,
        deductions: totalDeductions,
        netSalary,
        loanDeductions: loanDeduction,
        tdsDeduction: calculatedTds,

        // Bonus snapshot — paid on top of earned wages, outside EPF wages
        bonusAmount: bonusTotal,
        bonusBreakdown: bonusAwards.map((b) => ({
          id: b.id,
          type: b.type,
          label: b.label,
          amount: b.amount,
        })),

        // Statutory snapshot — Register of Wages methodology (see engine)
        pfWages,
        employeePf,
        employerPf,
        employeeEsi,
        employerEsi,
        insuranceDeduction,
        incomeTaxDeduction,

        workerType: 'SALARIED',
        tdsSection: '192',
        formType: 'FORM_16',

        status: 'DRAFT',
        processedById: generatedById,
        processedDate: new Date(),

        breakdown: {
          meta: {
            companyName: company?.name ?? null,
            letterheadUrl: company?.settings?.payslipHeaderUrl ?? null,
            generatedAt: new Date().toISOString(),
            // Code on Wages 2019 §7 50%-rule wage-split validation
            wageSplit: wageSplitMeta,
          },
          payCycle: {
            cycleType: cycle.cycleType,
            startDay: cycle.startDay,
            endDay: cycle.endDay,
            startDate: cycle.cycleStart.toISOString(),
            endDate: cycle.cycleEnd.toISOString(),
          },
          arrears: {
            totalArrears: totalArrearsPay,
            settledRevisionsCount: pendingRevisions.length,
            details: arrearsBreakdown,
          },
          bonuses: {
            // Paid in full on top of earned wages; excluded from EPF wages,
            // included in ESI/TDS bases (see statutory snapshot below)
            total: bonusTotal,
            awards: bonusAwards.map((b) => ({
              id: b.id,
              type: b.type,
              label: b.label,
              amount: b.amount,
            })),
          },
          attendanceSummary: {
            scheduledWorkingDays: totalScheduledWorkingDays,
            daysWorked: attendanceWorkedDays,
            paidLeaveDays: approvedPaidLeaveDays,
            unpaidLeaveDays: approvedUnpaidLeaveDays,
            unexcusedAbsenceDays,
            totalLopDays: totalUnpaidDays,
          },
          earnings: {
            basic: structure.basicSalary,
            dearnessAllowance,
            hra: structure.hra,
            conveyance: structure.conveyanceAllowance,
            medical: structure.medicalAllowance,
            special: structure.specialAllowance,
            otherAllowances,
            customEarnings: customEarningsTotal,
            customComponents: customBreakdown,
            overtimePay,
            overtimeHours: totalOvertimeHours,
            arrearsPay: totalArrearsPay,
            total: grossEarnings,
            // Earned (LOP-prorated) wages — Register of Wages U..AB columns
            earnedBasic,
            earnedDa,
            earnedGross: grossEarned,
            // v3.37.0 — earned per component (payslip rows == totals)
            earnedHra,
            earnedConveyance,
            earnedMedical,
            earnedSpecial,
            earnedOtherAllowances,
            earnedCustomEarnings,
          },
          deductions: {
            pf: employeePf,
            tax: calculatedTds,
            tdsSource,
            profTax: professionalTax,
            insurance: {
              total: insuranceDeduction,
              items: insurance.items,
            },
            employeeEsi,
            // Employer contributions are employer COSTS, not deductions
            employerPf,
            employerEsi,
            loanDeduction,
            customDeductions: customDeductionsTotal,
            lop: lopDeduction,
            lopDays: totalUnpaidDays,
            total: totalDeductions,
          },
          statutory: {
            // Register of Wages / challan-ready summary — EPF wages =
            // min(basic + DA earned, date-aware ceiling: ₹15,000 legacy,
            // ₹25,000 from 17 Sep 2026); EE = ER = round(12%); EPS 8.33%
            // capped ₹1,250; ESI on gross earned ≤ ₹21,000.
            method: 'REGISTER_OF_WAGES_V1',
            pfWages,
            employeePf,
            employerPf,
            employerEps,
            employerEpfDiff,
            esiWages,
            employeeEsi,
            employerEsi,
            professionalTax,
          },
        },
      },
    });

    // Bonuses are now carried by an immutable payroll snapshot — lock the
    // awards so they cannot be silently re-paid in a later run.
    if (bonusAwards.length) {
      await this.prisma.bonusAward.updateMany({
        where: { id: { in: bonusAwards.map((b) => b.id) } },
        data: { appliedToPayroll: true },
      });
    }

    // Record loan repayment if loan deducted
    if (loanDeduction > 0 && activeLoan) {
      const updatedBalance = Math.max(
        0,
        activeLoan.remainingBalance - loanDeduction,
      );
      await this.prisma.loanRepayment.create({
        data: {
          loanId: activeLoan.id,
          payrollRecordId: record.id,
          amount: loanDeduction,
          principalPaid: loanDeduction,
          interestPaid: 0,
          month,
          year,
          status: 'PAID',
          method: 'PAYROLL',
          paidAt: new Date(),
          reference: `payroll:${record.id}`,
        },
      });
      await this.prisma.employeeLoan.update({
        where: { id: activeLoan.id },
        data: {
          totalPaid: activeLoan.totalPaid + loanDeduction,
          remainingBalance: updatedBalance,
          status: updatedBalance <= 0 ? 'PAID_OFF' : 'ACTIVE',
        },
      });
    }

    // Auto-calculate statutory contributions (EPFO/ESIC) for employee
    try {
      const profile = await this.prisma.employeeStatutoryProfile.findFirst({
        where: { employeeId },
      });
      if (profile) {
        await this.statutoryCalculator.calculateAndSnapshot(companyId, {
          establishmentId: profile.establishmentId,
          month,
          year,
          type: 'ALL',
        });
      }
    } catch {
      // Allow payroll creation to proceed even if establishment rules have not been configured yet
    }

    // S-18: Audit log
    await this.auditService.logAction(
      companyId,
      generatedById,
      'CREATE',
      'PayrollRecord',
      record.id,
      null,
      { month, year, employeeId, netSalary },
    );

    return record;
  }

  // ==========================================
  // BULK PAYROLL RUN (P-14)
  // ==========================================

  async generateBatchPayroll(
    companyId: string,
    month: number,
    year: number,
    actorId: string,
    departmentId?: string,
  ) {
    if (month < 1 || month > 12) {
      throw new BadRequestException('Month must be between 1 and 12.');
    }
    if (year < 2020 || year > 2100) {
      throw new BadRequestException('Invalid payroll year.');
    }

    // Fetch active employees
    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: 'ACTIVE',
        ...(departmentId ? { departmentId } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        salaryStructure: { select: { id: true } },
      },
      orderBy: { employeeCode: 'asc' },
    });

    const existingRecords = await this.prisma.payrollRecord.findMany({
      where: { companyId, month, year },
      select: { employeeId: true },
    });
    const existingIds = new Set(existingRecords.map((r) => r.employeeId));

    const generatedRecords: any[] = [];
    const skipped: Array<{ employeeId: string; name: string; reason: string }> =
      [];

    for (const emp of employees) {
      const name = `${emp.firstName} ${emp.lastName}`.trim();
      if (!emp.salaryStructure) {
        skipped.push({
          employeeId: emp.id,
          name,
          reason: 'No salary structure configured',
        });
        continue;
      }

      if (existingIds.has(emp.id)) {
        skipped.push({
          employeeId: emp.id,
          name,
          reason: 'Payroll already generated for this month/year',
        });
        continue;
      }

      try {
        const record = await this.generateMonthlyPayroll(
          companyId,
          emp.id,
          month,
          year,
          actorId,
        );
        generatedRecords.push(record);
      } catch (err: any) {
        skipped.push({
          employeeId: emp.id,
          name,
          reason: err.message || 'Generation failed',
        });
      }
    }

    await this.auditService.logAction(
      companyId,
      actorId,
      'CREATE',
      'PayrollBatch',
      `${year}-${month}`,
      null,
      {
        totalEmployees: employees.length,
        generatedCount: generatedRecords.length,
        skippedCount: skipped.length,
      },
    );

    return {
      success: true,
      month,
      year,
      totalEmployees: employees.length,
      generatedCount: generatedRecords.length,
      skippedCount: skipped.length,
      records: generatedRecords,
      skipped,
    };
  }

  // ==========================================
  // CTC STATUTORY ENGINE (P-08, P-17)
  // ==========================================

  calculateCtc(dto: CtcCalculationInput) {
    return calculateCtcBreakdown(dto);
  }

  // ==========================================
  // BANK ADVICE EXPORT (P-19)
  // ==========================================

  async generateBankAdviceCsv(
    companyId: string,
    month: number,
    year: number,
  ): Promise<string> {
    const records = await this.prisma.payrollRecord.findMany({
      where: {
        companyId,
        month,
        year,
        status: { in: ['APPROVED', 'PAID'] },
      },
      include: {
        employee: {
          select: {
            employeeCode: true,
            firstName: true,
            lastName: true,
            bankName: true,
            accountNumber: true,
            ifscCode: true,
            panNumber: true,
          },
        },
      },
      orderBy: { employee: { employeeCode: 'asc' } },
    });

    if (records.length === 0) {
      throw new NotFoundException(
        `No APPROVED or PAID payroll records found for ${month}/${year}. Approve payroll first before generating Bank Advice.`,
      );
    }

    const headers = [
      'Employee ID',
      'Employee Name',
      'Bank Name',
      'Account Number',
      'IFSC Code',
      'PAN Number',
      'Net Pay (INR)',
      'Status',
      'Payment Mode',
      'UTR / Reference',
      'Paid Date',
      'Source Bank Account',
      'Payment Narration',
    ];

    const escapeCsv = (val: string | null | undefined): string => {
      if (val === null || val === undefined) return '""';
      let str = String(val);
      if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = records.map((r: any) => {
      const emp = r.employee;
      const bankName = decrypt(emp.bankName) || 'N/A';
      const accountNumber = decrypt(emp.accountNumber) || 'N/A';
      const ifsc = decrypt(emp.ifscCode) || 'N/A';
      const pan = decrypt(emp.panNumber) || 'N/A';
      const name = `${emp.firstName} ${emp.lastName}`.trim();
      const narration = `Salary for ${String(month).padStart(2, '0')}/${year}`;
      const paidDateStr = r.paidDate
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
            new Date(r.paidDate),
          )
        : '';

      return [
        escapeCsv(emp.employeeCode || 'N/A'),
        escapeCsv(name),
        escapeCsv(bankName),
        escapeCsv(accountNumber),
        escapeCsv(ifsc),
        escapeCsv(pan),
        r.netSalary.toFixed(2),
        escapeCsv(r.status),
        escapeCsv(r.paymentMode || 'NEFT'),
        escapeCsv(r.paymentRef || ''),
        escapeCsv(paidDateStr),
        escapeCsv(
          [r.paymentBankName, r.paymentBankAccount].filter(Boolean).join(' '),
        ),
        escapeCsv(narration),
      ].join(',');
    });

    // UTF-8 BOM for Excel compatibility
    return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  }

  // ==========================================
  // MONTHLY SALARY SHEET & ECR COMPATIBLE EXPORT
  // ==========================================

  async generateMonthlySalarySheetCsv(
    companyId: string,
    month: number,
    year: number,
  ): Promise<string> {
    const records = await this.prisma.payrollRecord.findMany({
      where: { companyId, month, year },
      include: {
        employee: {
          select: {
            employeeCode: true,
            firstName: true,
            lastName: true,
            uanNumber: true,
            panNumber: true,
            bankName: true,
            accountNumber: true,
            ifscCode: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
            statutoryProfiles: {
              select: {
                epfoUan: true,
                esicIpNumber: true,
              },
            },
          },
        },
      },
      orderBy: { employee: { employeeCode: 'asc' } },
    });

    if (records.length === 0) {
      throw new NotFoundException(
        `No payroll records found for ${month}/${year}. Please process payroll first.`,
      );
    }

    // Standard 11 EPFO ECR columns followed by full salary breakdown and banking details
    const headers = [
      'UAN',
      'Member Name',
      'Gross Wages',
      'EPF Wages',
      'EPS Wages',
      'EDLI Wages',
      'EE Share Remitted (12%)',
      'EPS Share Remitted (8.33%)',
      'ER EPF Difference (3.67%)',
      'NCP Days',
      'Refund of Advances',
      'Employee ID',
      'Department',
      'Designation',
      'Scheduled Working Days',
      'Days Present',
      'Unpaid Days (LOP)',
      'Basic Pay',
      'Allowances',
      'Arrears',
      'Overtime Hours',
      'Total Deductions',
      'TDS Deducted',
      'Net Salary',
      'Bank Name',
      'Account Number',
      'IFSC Code',
      'PAN Number',
    ];

    const escapeCsv = (val: string | number | null | undefined): string => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    // Register-of-Wages methodology (Form XXVII): EPF wages =
    // min(basic + DA earned, date-aware ceiling — ₹15,000 legacy before
    // 17 Sep 2026, ₹25,000 from that date); EE = ER = round(12%); EPS 8.33%
    // capped ₹1,250. Stored per-record columns are authoritative for new
    // runs; the engine recomputes them for historical months.
    const rows = records.map((r: any) => {
      const emp = r.employee;
      const cleanName = `${emp.firstName} ${emp.lastName}`
        .trim()
        .replace(/[^a-zA-Z\s.]/g, '');
      const rawUan = emp.uanNumber
        ? decrypt(emp.uanNumber)
        : emp.statutoryProfiles?.[0]?.epfoUan;
      const uan = (rawUan || '').replace(/\D/g, '').trim();

      const grossWages = Math.round(
        r.basicPay + r.allowances + (r.arrearsPay || 0),
      );
      const breakdownDa = Number(r.breakdown?.earnings?.dearnessAllowance) || 0;
      const stored = {
        pfWages: Number(r.pfWages) || 0,
        employeePf: Number(r.employeePf) || 0,
        employerPf: Number(r.employerPf) || 0,
      };
      const computed = computeEpfoShares({
        earnedBasic: Math.round(r.basicPay),
        earnedDa: Math.round(breakdownDa),
        // Wage month midpoint — historical months stay on the legacy ceiling
        onDate: new Date(Date.UTC(year, month - 1, 15)),
      });
      const epfWage = stored.pfWages > 0 ? stored.pfWages : computed.pfWages;
      const eeEpfShare =
        stored.employeePf > 0 ? stored.employeePf : computed.employeePf;
      const employerPf =
        stored.employerPf > 0 ? stored.employerPf : computed.employerPf;
      const epsWage = epfWage;
      const edliWage = epfWage;
      const erEpsShare = Math.min(
        Math.round(epsWage * 0.0833),
        EPS_MAX_SHARE,
      );
      const erEpfDiff = Math.max(0, eeEpfShare - erEpsShare);

      const ncpDays = r.unpaidLeaves || 0;
      const refundOfAdvances = 0;

      const bankName = emp.bankName ? decrypt(emp.bankName) : 'N/A';
      const accountNumber = emp.accountNumber
        ? decrypt(emp.accountNumber)
        : 'N/A';
      const ifsc = emp.ifscCode ? decrypt(emp.ifscCode) : 'N/A';
      const pan = emp.panNumber ? decrypt(emp.panNumber) : 'N/A';

      return [
        escapeCsv(uan || 'N/A'),
        escapeCsv(cleanName),
        grossWages.toString(),
        epfWage.toString(),
        epsWage.toString(),
        edliWage.toString(),
        eeEpfShare.toString(),
        erEpsShare.toString(),
        erEpfDiff.toString(),
        ncpDays.toString(),
        refundOfAdvances.toString(),
        escapeCsv(emp.employeeCode || 'N/A'),
        escapeCsv(emp.department?.name || 'General'),
        escapeCsv(emp.designation?.name || 'Staff'),
        r.totalWorkingDays.toString(),
        r.presentDays.toString(),
        r.unpaidLeaves.toString(),
        r.basicPay.toFixed(2),
        r.allowances.toFixed(2),
        (r.arrearsPay || 0).toFixed(2),
        (r.overtimeHours || 0).toString(),
        r.deductions.toFixed(2),
        (r.tdsDeduction || 0).toFixed(2),
        r.netSalary.toFixed(2),
        escapeCsv(bankName),
        escapeCsv(accountNumber),
        escapeCsv(ifsc),
        escapeCsv(pan),
      ].join(',');
    });

    // UTF-8 BOM for Excel / external software compatibility
    return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  }

  // ==========================================
  // PAYSLIP EMAIL DISPATCH (P-18)
  // ==========================================

  async sendPayslipEmail(companyId: string, recordId: string, actorId: string) {
    const record = await this.prisma.payrollRecord.findUnique({
      where: { id: recordId },
      include: {
        employee: {
          select: { email: true, firstName: true, lastName: true },
        },
        company: {
          select: { name: true },
        },
      },
    });

    if (!record || record.companyId !== companyId) {
      throw new NotFoundException('Payroll record not found.');
    }

    if (!['APPROVED', 'PAID'].includes(record.status)) {
      throw new BadRequestException(
        'Payslip email can only be sent for APPROVED or PAID payroll records.',
      );
    }

    const employeeName =
      `${record.employee.firstName} ${record.employee.lastName}`.trim();

    if (!record.employee.email) {
      throw new BadRequestException(
        'This employee has no email on file — download the payslip and share it directly.',
      );
    }

    const sent = await this.emailService.sendPayslipEmail({
      email: record.employee.email,
      employeeName,
      month: record.month,
      year: record.year,
      netSalary: record.netSalary,
      companyName: record.company.name,
      breakdown: record.breakdown,
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'DOWNLOAD',
      'PayrollRecord',
      record.id,
      null,
      { sent, email: record.employee.email },
    );

    return {
      success: sent,
      message: sent
        ? `Payslip email dispatched to ${record.employee.email}`
        : 'Failed to dispatch email via provider',
    };
  }

  // ==========================================
  // v3.13.0: PAYROLL INSIGHTS — graphical console data
  // 12-month net payout trend, department-wise split, YTD totals
  // ==========================================

  async getPayrollInsights(companyId: string, year: number) {
    const records = await this.prisma.payrollRecord.findMany({
      where: { companyId, year },
      select: {
        month: true,
        netSalary: true,
        basicPay: true,
        allowances: true,
        employee: { select: { department: { select: { name: true } } } },
      },
    });

    const monthNames = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const monthly = monthNames.map((label, i) => ({
      label,
      month: i + 1,
      net: 0,
      gross: 0,
      headcount: 0,
    }));
    const deptMap = new Map<string, number>();
    let ytdNet = 0;
    let ytdGross = 0;

    for (const r of records) {
      const m = monthly[(r.month || 1) - 1];
      if (m) {
        m.net += Number(r.netSalary || 0);
        m.gross += Number(r.basicPay || 0) + Number(r.allowances || 0);
        m.headcount += 1;
      }
      ytdNet += Number(r.netSalary || 0);
      ytdGross += Number(r.basicPay || 0) + Number(r.allowances || 0);
      const dept = r.employee?.department?.name || 'Unassigned';
      deptMap.set(dept, (deptMap.get(dept) || 0) + Number(r.netSalary || 0));
    }

    return {
      year,
      monthly,
      byDepartment: [...deptMap.entries()]
        .map(([name, total]) => ({ name, total: Math.round(total) }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 8),
      totals: {
        ytdNet: Math.round(ytdNet),
        ytdGross: Math.round(ytdGross),
        records: records.length,
        avgMonthlyNet: Math.round(ytdNet / 12),
        peakMonth: monthly.reduce((best, m) => (m.net > best.net ? m : best), monthly[0]).month,
      },
    };
  }

  // ==========================================
  // HR/ADMIN: GET COMPANY PAYROLLS
  // ==========================================

  async getCompanyPayrollByMonth(
    companyId: string,
    month: number,
    year: number,
  ) {
    const records = await this.prisma.payrollRecord.findMany({
      where: { companyId, month, year },
      include: {
        company: {
          select: {
            name: true,
            settings: {
              select: {
                payslipHeaderUrl: true,
                payslipLogo: true,
                companyLogo: true,
                officeAddress: true,
                city: true,
                state: true,
                zipCode: true,
                taxId: true,
                currency: true,
                payslipTemplate: true,
                payslipCustomTemplates: true,
                payslipAddressMode: true,
                payslipShowBankDetails: true,
                payslipShowSignature: true,
                payslipSignatoryName: true,
                payslipSignatoryDesignation: true,
                payslipSignatureUrl: true,
                payslipSecondarySignatoryName: true,
                payslipSecondarySignatoryDesignation: true,
                payslipSecondarySignatureUrl: true,
              },
            },
          },
        },
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeCode: true,
            joiningDate: true,
            bankName: true,
            accountNumber: true,
            ifscCode: true,
            panNumber: true,
            uanNumber: true,
            statutoryProfiles: { select: { esicIpNumber: true }, take: 1 },
            designation: { select: { name: true } },
            branch: {
              select: {
                id: true,
                name: true,
                address: true,
                city: true,
                state: true,
                payslipTemplate: true,
                payslipAddressMode: true,
                payslipSignatoryName: true,
                payslipSignatoryDesignation: true,
                payslipSignatureUrl: true,
              },
            },
            department: {
              select: {
                name: true,
                branch: {
                  select: {
                    id: true,
                    name: true,
                    address: true,
                    city: true,
                    state: true,
                    payslipTemplate: true,
                    payslipAddressMode: true,
                    payslipSignatoryName: true,
                    payslipSignatoryDesignation: true,
                    payslipSignatureUrl: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { netSalary: 'desc' },
    });

    const decryptedRecords = records.map((r: any) => ({
      ...r,
      employee: r.employee
        ? {
            ...r.employee,
            bankName: r.employee.bankName ? decrypt(r.employee.bankName) : null,
            accountNumber: r.employee.accountNumber
              ? decrypt(r.employee.accountNumber)
              : null,
            ifscCode: r.employee.ifscCode ? decrypt(r.employee.ifscCode) : null,
            panNumber: r.employee.panNumber ? decrypt(r.employee.panNumber) : null,
            uanNumber: r.employee.uanNumber ? decrypt(r.employee.uanNumber) : null,
            esicIpNumber: r.employee.statutoryProfiles?.[0]?.esicIpNumber ?? null,
          }
        : r.employee,
    }));

    return this.attachPayslipLetterheadUrls(decryptedRecords);
  }

  // ==========================================
  // HR/ADMIN: SET SALARY STRUCTURE (S-17)
  // ==========================================
  // =====================================================================
  // v3.40.3 — SALARY SHEET (Excel-like all-employee grid)
  // =====================================================================

  /** Every non-exited employee + their full salary structure, one call. */
  async getSalarySheet(companyId: string) {
    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: { notIn: ['RESIGNED', 'TERMINATED'] },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        employmentStatus: true,
        employmentType: true,
        branchId: true,
        departmentId: true,
        designationId: true,
        branch: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        designation: { select: { id: true, name: true } },
        salaryStructure: true,
      },
    });

    return {
      employees: employees.map((e) => {
        const s: any = e.salaryStructure || null;
        const gross = s
          ? Math.round(
              (Number(s.basicSalary) || 0) +
                (Number(s.dearnessAllowance) || 0) +
                (Number(s.hra) || 0) +
                (Number(s.conveyanceAllowance) || 0) +
                (Number(s.medicalAllowance) || 0) +
                (Number(s.specialAllowance) || 0) +
                (Number(s.otherAllowances) || 0) +
                (Number(s.retainerFee) || 0),
            )
          : 0;
        const deductions = s
          ? Math.round(
              (Number(s.employeePf) || Number(s.pfContribution) || 0) +
                (Number(s.esicEmployee) || 0) +
                (Number(s.professionalTax) || 0) +
                (Number(s.loanDeduction) || 0) +
                (Number(s.taxDeduction) || 0),
            )
          : 0;
        return {
          ...e,
          computed: {
            monthlyGross: gross,
            totalDeductions: deductions,
            monthlyNet: gross - deductions,
            annualCTC: gross ? gross * 12 : 0,
            hasStructure: !!s,
          },
        };
      }),
      count: employees.length,
      withStructure: employees.filter((e) => e.salaryStructure).length,
    };
  }

  /**
   * Bulk-save rows edited in the salary sheet. Each row goes through the
   * SAME upsertSalaryStructure path as a single edit, so revision history,
   * arrears triggers and audit logs behave identically.
   */
  async saveSalarySheet(
    companyId: string,
    rows: Array<{ employeeId: string; [key: string]: any }>,
    actorId?: string,
  ) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('No rows to save.');
    }
    if (rows.length > 250) {
      throw new BadRequestException(
        'Save at most 250 rows at a time — split larger sheets.',
      );
    }

    const results: Array<{
      employeeId: string;
      ok: boolean;
      error?: string;
      structure?: any;
    }> = [];
    let saved = 0;

    for (const row of rows) {
      const employeeId = String(row.employeeId || '');
      if (!employeeId) {
        results.push({ employeeId: '', ok: false, error: 'Missing employeeId' });
        continue;
      }
      try {
        const { employeeId: _eid, ...structureData } = row;
        const structure = await this.upsertSalaryStructure(
          companyId,
          employeeId,
          structureData,
          actorId,
        );
        saved += 1;
        results.push({ employeeId, ok: true, structure });
      } catch (err: any) {
        results.push({
          employeeId,
          ok: false,
          error: err?.response?.message || err?.message || 'Save failed',
        });
      }
    }

    return { saved, failed: results.filter((r) => !r.ok).length, results };
  }

  /**
   * Preview what a salary template produces for a given annual CTC — the
   * salary sheet fills the row with these numbers when a template is
   * assigned (server-side math, no client-side duplication of the rules).
   */
  async previewTemplateStructure(
    companyId: string,
    templateId: string,
    annualCtc: number,
  ) {
    const template = await this.prisma.salaryTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) {
      throw new NotFoundException('Salary template not found.');
    }
    const ctc = Number(annualCtc);
    if (!ctc || ctc <= 0) {
      throw new BadRequestException(
        'Enter the employee annual CTC before assigning a template.',
      );
    }
    const derived = buildStructureFromSalaryTemplate(template, ctc);
    return { templateId, templateName: template.name, annualCTC: ctc, derived };
  }

  async upsertSalaryStructure(
    companyId: string,
    employeeId: string,
    data: any,
    actorId?: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your company.');
    }

    const {
      companyId: _cid,
      employeeId: _eid,
      annualCTC: _ctc,
      ...structureData
    } = data;

    const payload = {
      basicSalary: Number(structureData.basicSalary) || 0,
      hra: Number(structureData.hra) || 0,
      otherAllowances: Number(structureData.otherAllowances) || 0,
      conveyanceAllowance: Number(structureData.conveyanceAllowance) || 0,
      medicalAllowance: Number(structureData.medicalAllowance) || 0,
      specialAllowance: Number(structureData.specialAllowance) || 0,
      pfContribution: Number(structureData.pfContribution) || 0,
      taxDeduction: Number(structureData.taxDeduction) || 0,
      professionalTax: Number(structureData.professionalTax) || 0,
      // v3.40.3 — salary-sheet bulk edits also carry these optional fields
      // (only touched when the caller actually sent them, same contract as
      // the v3.37.0 customComponents fix)
      ...(structureData.dearnessAllowance !== undefined
        ? { dearnessAllowance: Number(structureData.dearnessAllowance) || 0 }
        : {}),
      ...(structureData.employeePf !== undefined
        ? { employeePf: Number(structureData.employeePf) || 0 }
        : {}),
      ...(structureData.esicEmployee !== undefined
        ? { esicEmployee: Number(structureData.esicEmployee) || 0 }
        : {}),
      ...(structureData.esicEmployer !== undefined
        ? { esicEmployer: Number(structureData.esicEmployer) || 0 }
        : {}),
      ...(structureData.loanDeduction !== undefined
        ? { loanDeduction: Number(structureData.loanDeduction) || 0 }
        : {}),
      ...(structureData.retainerFee !== undefined
        ? { retainerFee: Number(structureData.retainerFee) || 0 }
        : {}),
      ...(structureData.opdConsultationRate !== undefined
        ? { opdConsultationRate: Number(structureData.opdConsultationRate) || 0 }
        : {}),
      ...(structureData.surgeriesSharePercentage !== undefined
        ? { surgeriesSharePercentage: Number(structureData.surgeriesSharePercentage) || 0 }
        : {}),
      // v3.37.0 FIX — only touch customComponents when the caller actually
      // sent them: the console's routine Basic/HRA edit omitted the key and
      // silently wiped custom earnings/deductions on every save.
      customComponents:
        structureData.customComponents !== undefined
          ? structureData.customComponents
          : undefined,
      ...(structureData.effectiveDate
        ? { effectiveDate: new Date(structureData.effectiveDate) }
        : {}),
    };

    // Check for existing structure to record retroactive revisions & arrears
    const existingStructure = await this.prisma.salaryStructure.findUnique({
      where: { employeeId },
    });

    if (existingStructure && structureData.effectiveDate) {
      const effectiveDate = new Date(structureData.effectiveDate);
      const now = new Date();
      const currentMonthStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      );

      // If effective date is backdated prior to current calendar month
      if (effectiveDate < currentMonthStart) {
        const prevBasic = existingStructure.basicSalary;
        const newBasic = payload.basicSalary;
        const prevCtc = (existingStructure as any).annualCTC || prevBasic * 12;
        const newCtc = Number(_ctc) || newBasic * 12;

        if (newBasic > prevBasic || newCtc > prevCtc) {
          await this.prisma.salaryRevisionHistory.create({
            data: {
              companyId,
              employeeId,
              previousBasicSalary: prevBasic,
              newBasicSalary: newBasic,
              previousCtc: prevCtc,
              newCtc: newCtc,
              effectiveDate,
              reason:
                structureData.revisionReason ||
                structureData.reason ||
                'Annual Appraisal / Increment Revision',
              isSettled: false,
              createdById: actorId || null,
            },
          });
        }
      }
    }

    const result = await this.prisma.salaryStructure.upsert({
      where: { employeeId },
      update: payload,
      create: {
        ...payload,
        employeeId,
        companyId,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'SalaryStructure',
      employeeId,
      null,
      { employeeId, ...payload },
    );

    return result;
  }

  async getSalaryStructure(companyId: string, employeeId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      include: { salaryStructure: true },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your company.');
    }
    return employee.salaryStructure;
  }

  // ==========================================
  // BULK SALARY-TEMPLATE ASSIGNMENT (CEO req, Dec 2026)
  // Assign ONE template to MANY employees with a COMMON CTC or INDIVIDUAL
  // CTCs. Uses the same CTC → component computation as the existing
  // single-assign flow so results are identical either way.
  // ==========================================

  /**
   * CTC → SalaryStructure component builder.
   *
   * Mirrors the existing single-assign computation on the Payroll Admin
   * screen (frontend `workspace/payroll/admin/page.tsx`): Basic and HRA as
   * % of monthly CTC, PF as % of Basic, fixed-or-percent Conveyance /
   * Medical / Prof. Tax, custom components resolved per their calculation
   * type, and Special Allowance as the balancing figure so the components
   * add up to the exact CTC. `annualCtc` is ANNUAL (divided by 12 here),
   * matching the single-assign input.
   *
   * Dearness Allowance is derived from `dearnessPercentOfCtc` when the
   * template record carries that percent (optional template field) and then
   * joins the fixed components, reducing the Special Allowance balance.
   */
  async bulkAssignSalaryTemplate(
    companyId: string,
    dto: BulkAssignTemplateDto,
    actorId?: string,
  ) {
    const template = await this.prisma.salaryTemplate.findFirst({
      where: { id: dto.templateId, companyId },
    });
    if (!template) {
      throw new NotFoundException('Salary template not found.');
    }

    const employeeIds = Array.from(
      new Set(dto.employeeIds.map((id) => String(id).trim()).filter(Boolean)),
    );
    if (employeeIds.length === 0) {
      throw new BadRequestException(
        'Select at least one employee to assign the template to.',
      );
    }

    // Company membership check: employees outside the caller's company are
    // reported per-employee instead of failing the whole batch.
    const employees = await this.prisma.employee.findMany({
      where: { id: { in: employeeIds }, companyId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        employmentStatus: true,
      },
    });
    const employeeById = new Map(employees.map((e) => [e.id, e]));
    const failed: Array<{ employeeId: string; reason: string }> = [];
    for (const id of employeeIds) {
      if (!employeeById.has(id)) {
        failed.push({
          employeeId: id,
          reason: 'Employee not found in your company.',
        });
      }
    }
    const validEmployees = employees.filter(
      (e) => e.employmentStatus !== 'RESIGNED' && e.employmentStatus !== 'TERMINATED',
    );
    for (const e of employees) {
      if (
        e.employmentStatus === 'RESIGNED' ||
        e.employmentStatus === 'TERMINATED'
      ) {
        failed.push({
          employeeId: e.id,
          reason: 'Employee is offboarded (resigned/terminated).',
        });
      }
    }
    if (validEmployees.length === 0) {
      return { assigned: 0, failed };
    }

    // CTC resolution: COMMON applies one annual CTC to everyone, INDIVIDUAL
    // requires an entry (> 0) for every valid selected employee.
    const ctcByEmployee = new Map<string, number>();
    if (dto.ctcMode === 'COMMON') {
      const commonCtc = Number(dto.commonCtc);
      if (!commonCtc || commonCtc <= 0) {
        throw new BadRequestException(
          'Provide a Common CTC greater than 0 for the selected employees.',
        );
      }
      for (const e of validEmployees) {
        ctcByEmployee.set(e.id, commonCtc);
      }
    } else {
      const entries = new Map(
        (dto.individualCtcs || []).map((entry) => [entry.employeeId, entry]),
      );
      const missing: string[] = [];
      for (const e of validEmployees) {
        const ctc = Number(entries.get(e.id)?.ctc);
        if (!ctc || ctc <= 0) {
          missing.push(
            `${e.firstName} ${e.lastName}${e.employeeCode ? ` (${e.employeeCode})` : ''}`,
          );
          continue;
        }
        ctcByEmployee.set(e.id, ctc);
      }
      if (missing.length > 0) {
        throw new BadRequestException(
          `Individual CTC is missing or invalid for: ${missing.join(', ')}.`,
        );
      }
    }

    const assignments = validEmployees.map((e) => ({
      employeeId: e.id,
      annualCtc: ctcByEmployee.get(e.id)!,
      components: buildStructureFromSalaryTemplate(
        template,
        ctcByEmployee.get(e.id)!,
      ),
    }));

    // One atomic transaction: upsert on the employeeId unique keeps each
    // employee's existing structure id (re-assignment replaces the values).
    await this.prisma.$transaction(async (tx) => {
      for (const a of assignments) {
        await tx.salaryStructure.upsert({
          where: { employeeId: a.employeeId },
          update: { ...a.components },
          create: { ...a.components, employeeId: a.employeeId },
        });
      }
    });

    for (const a of assignments) {
      await this.auditService.logAction(
        companyId,
        actorId || null,
        'UPDATE',
        'SalaryStructure',
        a.employeeId,
        null,
        {
          source: 'BULK_TEMPLATE_ASSIGN',
          templateId: template.id,
          templateName: template.name,
          ctcMode: dto.ctcMode,
          annualCtc: a.annualCtc,
          ...a.components,
        },
      );
    }

    return { assigned: assignments.length, failed };
  }

  /**
   * Map of employeeId → assigned salary-structure summary for the company.
   *
   * SalaryStructure stores raw component values only (no templateId), so the
   * exact template name is not persisted. As a best-effort hint we
   * reverse-match each structure against the company's templates: a template
   * "matches" when re-computing its components at the structure's implied
   * CTC reproduces the stored values (±₹1 rounding). The match is returned
   * only when exactly one template reproduces the values — otherwise the
   * frontend shows the structure as custom/assigned values.
   */
  async getSalaryTemplateAssignments(companyId: string) {
    const [structures, templates] = await Promise.all([
      this.prisma.salaryStructure.findMany({
        where: { employee: { companyId } },
        select: {
          employeeId: true,
          basicSalary: true,
          dearnessAllowance: true,
          hra: true,
          otherAllowances: true,
          conveyanceAllowance: true,
          medicalAllowance: true,
          specialAllowance: true,
          pfContribution: true,
          professionalTax: true,
          customComponents: true,
          updatedAt: true,
        },
      }),
      this.prisma.salaryTemplate.findMany({ where: { companyId } }),
    ]);

    const result: Record<
      string,
      {
        basicSalary: number;
        gross: number;
        updatedAt: Date;
        matchedTemplateId?: string;
        matchedTemplateName?: string;
      }
    > = {};

    for (const s of structures) {
      const storedCustom = Array.isArray(s.customComponents)
        ? (s.customComponents as any[])
        : [];
      // Manual "other allowances" mean the values no longer follow a template
      // split — skip reverse-matching for those employees.
      const isCustomizable = !s.otherAllowances;
      const customEarningsSum = storedCustom
        .filter((c) => c.type === 'EARNING')
        .reduce((sum, c) => sum + (Number(c.value) || 0), 0);
      const gross =
        s.basicSalary +
        s.dearnessAllowance +
        s.hra +
        s.otherAllowances +
        s.conveyanceAllowance +
        s.medicalAllowance +
        s.specialAllowance +
        customEarningsSum;

      let match: { matchedTemplateId?: string; matchedTemplateName?: string } = {};
      if (isCustomizable && templates.length > 0) {
        // In the single-assign split the employer PF is part of CTC but not
        // an earning, so monthly CTC = earnings + PF.
        const impliedAnnualCtc = (gross + s.pfContribution) * 12;
        const close = (a: number, b: number) => Math.abs(a - b) <= 1;
        const matches = templates.filter((t: any) => {
          const expected = buildStructureFromSalaryTemplate(
            t,
            impliedAnnualCtc,
          );
          if (!close(expected.basicSalary, s.basicSalary)) return false;
          if (!close(expected.dearnessAllowance, s.dearnessAllowance))
            return false;
          if (!close(expected.hra, s.hra)) return false;
          if (!close(expected.conveyanceAllowance, s.conveyanceAllowance))
            return false;
          if (!close(expected.medicalAllowance, s.medicalAllowance))
            return false;
          if (!close(expected.professionalTax, s.professionalTax)) return false;
          if (!close(expected.pfContribution, s.pfContribution)) return false;
          // Special allowance is the balancing figure — when the computed
          // balance was clamped to 0 the implied CTC is unreliable, so only
          // compare it when the expected balance is positive.
          if (
            expected.specialAllowance > 0 &&
            !close(expected.specialAllowance, s.specialAllowance)
          ) {
            return false;
          }
          const expectedCustom = expected.customComponents;
          if (expectedCustom.length !== storedCustom.length) return false;
          const storedByKey = new Map(
            storedCustom.map((c) => [`${c.name}|${c.type}`, c]),
          );
          for (const exp of expectedCustom) {
            const stored = storedByKey.get(`${exp.name}|${exp.type}`);
            if (!stored) return false;
            if (!close(Number(stored.value) || 0, Number(exp.value) || 0)) {
              return false;
            }
          }
          return true;
        });
        if (matches.length === 1) {
          match = {
            matchedTemplateId: matches[0].id,
            matchedTemplateName: matches[0].name,
          };
        }
      }

      result[s.employeeId] = {
        basicSalary: s.basicSalary,
        gross,
        updatedAt: s.updatedAt,
        ...match,
      };
    }

    return result;
  }

  // ==========================================
  // EMPLOYEE: GET MY PAYSLIPS
  // ==========================================
  async getMyPayslips(employeeId: string) {
    const records = await this.prisma.payrollRecord.findMany({
      where: {
        employeeId,
        status: { in: ['APPROVED', 'PAID'] },
      },
      include: {
        company: {
          select: {
            name: true,
            settings: {
              select: {
                payslipHeaderUrl: true,
                payslipLogo: true,
                companyLogo: true,
                officeAddress: true,
                city: true,
                state: true,
                zipCode: true,
                taxId: true,
                currency: true,
                payslipTemplate: true,
                payslipCustomTemplates: true,
                payslipAddressMode: true,
                payslipShowBankDetails: true,
                payslipShowSignature: true,
                payslipSignatoryName: true,
                payslipSignatoryDesignation: true,
                payslipSignatureUrl: true,
                payslipSecondarySignatoryName: true,
                payslipSecondarySignatoryDesignation: true,
                payslipSecondarySignatureUrl: true,
              },
            },
          },
        },
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeCode: true,
            designation: { select: { name: true } },
            uanNumber: true,
            pfAccountNumber: true,
            statutoryProfiles: { select: { esicIpNumber: true }, take: 1 },
            panNumber: true,
            bankName: true,
            accountNumber: true,
            ifscCode: true,
            joiningDate: true,
            branch: {
              select: {
                id: true,
                name: true,
                address: true,
                city: true,
                state: true,
                payslipTemplate: true,
                payslipAddressMode: true,
                payslipSignatoryName: true,
                payslipSignatoryDesignation: true,
                payslipSignatureUrl: true,
              },
            },
            department: {
              select: {
                name: true,
                branch: {
                  select: {
                    id: true,
                    name: true,
                    address: true,
                    city: true,
                    state: true,
                    payslipTemplate: true,
                    payslipAddressMode: true,
                    payslipSignatoryName: true,
                    payslipSignatoryDesignation: true,
                    payslipSignatureUrl: true,
                  },
                },
              },
            },
            salaryStructure: {
              select: {
                basicSalary: true,
                hra: true,
                conveyanceAllowance: true,
                medicalAllowance: true,
                specialAllowance: true,
                otherAllowances: true,
                pfContribution: true,
                professionalTax: true,
              },
            },
          },
        },
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });

    // Decrypt bank/statutory fields on the employee's own payslips so the PDF
    // displays the real disbursement bank instead of "Bank: —".
    const decryptedRecords = records.map((r: any) => ({
      ...r,
      employee: r.employee
        ? {
            ...r.employee,
            bankName: r.employee.bankName ? decrypt(r.employee.bankName) : null,
            accountNumber: r.employee.accountNumber
              ? decrypt(r.employee.accountNumber)
              : null,
            ifscCode: r.employee.ifscCode ? decrypt(r.employee.ifscCode) : null,
            uanNumber: r.employee.uanNumber
              ? decrypt(r.employee.uanNumber)
              : null,
            pfAccountNumber: r.employee.pfAccountNumber
              ? decrypt(r.employee.pfAccountNumber)
              : null,
            esicIpNumber: r.employee.statutoryProfiles?.[0]?.esicIpNumber ?? null,
            panNumber: r.employee.panNumber ? decrypt(r.employee.panNumber) : null,
          }
        : r.employee,
    }));

    return this.attachPayslipLetterheadUrls(decryptedRecords);
  }

  // ==========================================
  // HR/ADMIN: UPDATE PAYROLL STATUS (P-09, P-10)
  // ==========================================
  // ==========================================
  // v3.37.0 — arrears settlement on approval. Reads the record's saved
  // breakdown.arrears.details (revision ids) and marks those revisions
  // settled with the amounts actually paid. Safe to call repeatedly
  // (already-settled revisions are skipped).
  // ==========================================
  private async settleArrearsForApproval(record: any, companyId: string) {
    const details: Array<{
      revisionId: string;
      diffGross: number;
    }> = record?.breakdown?.arrears?.details || [];
    if (!details.length) return;

    for (const item of details) {
      if (!item?.revisionId) continue;
      await this.prisma.salaryRevisionHistory.updateMany({
        where: {
          id: item.revisionId,
          companyId,
          isSettled: false,
        },
        data: {
          isSettled: true,
          arrearsAmount: item.diffGross,
          arrearsPaidInMonth: record.month,
          arrearsPaidInYear: record.year,
        },
      });
    }
  }

  async updatePayrollStatus(
    companyId: string,
    recordId: string,
    status: string,
    role: string,
    actorId?: string,
    paymentMeta?: {
      paymentMode?: string;
      paymentRef?: string;
      paidDate?: string;
      paymentBankName?: string;
      paymentBankAccount?: string;
      paymentRemarks?: string;
    },
  ) {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'MANAGER', 'OWNER', 'ACCOUNTANT'].includes(role)) {
      throw new ForbiddenException(
        'You do not have permission to approve or settle payroll. Contact your Organization Owner or HR Head.',
      );
    }

    const ALLOWED_STATUSES = ['DRAFT', 'APPROVED', 'PAID', 'CANCELLED'];
    if (!ALLOWED_STATUSES.includes(status)) {
      throw new BadRequestException(
        `Invalid status '${status}'. Allowed statuses are: ${ALLOWED_STATUSES.join(', ')}`,
      );
    }

    const record = await this.prisma.payrollRecord.findUnique({
      where: { id: recordId },
    });

    if (!record || record.companyId !== companyId) {
      throw new NotFoundException('Payroll record not found.');
    }

    // P-09: PAID status cannot be reverted
    if (record.status === 'PAID') {
      throw new BadRequestException(
        'A PAID payroll record cannot be modified or reverted.',
      );
    }

    // P-09: Must be APPROVED before PAID
    if (status === 'PAID' && record.status !== 'APPROVED') {
      throw new BadRequestException(
        'Payroll record must be APPROVED before it can be marked as PAID.',
      );
    }

    // P-10: Maker-checker: Generator cannot self-approve payroll
    if (
      status === 'APPROVED' &&
      record.processedById &&
      actorId &&
      record.processedById === actorId
    ) {
      if (role !== 'SUPER_ADMIN' && role !== 'OWNER') {
        throw new ForbiddenException(
          'Maker-checker policy: You cannot approve a payroll record you generated. An independent approver is required.',
        );
      }
    }

    const updated = await this.prisma.payrollRecord.update({
      where: { id: recordId },
      data: {
        status,
        ...(status === 'PAID'
          ? {
              paymentMode: paymentMeta?.paymentMode || 'NEFT',
              paymentRef: paymentMeta?.paymentRef || null,
              paidDate: paymentMeta?.paidDate
                ? new Date(paymentMeta.paidDate)
                : new Date(),
              paymentBankName: paymentMeta?.paymentBankName || null,
              paymentBankAccount: paymentMeta?.paymentBankAccount || null,
              paymentRemarks: paymentMeta?.paymentRemarks || null,
              paidById: actorId || null,
            }
          : {}),
      },
    });

    // v3.37.0 FIX — arrears settle on APPROVAL, not at draft generation:
    // the salary revisions paid as arrears in this record are marked
    // settled only now, from the saved breakdown. A cancelled or held
    // draft no longer permanently eats backdated pay.
    if (status === 'APPROVED') {
      await this.settleArrearsForApproval(record, companyId);
    }

    // Bonus sync: the month's approved bonus awards were paid with the payout
    if (status === 'PAID') {
      await this.markBonusesPaidForRecord(updated);
    }

    // S-18 / P-12: Audit log
    await this.auditService.logAction(
      companyId,
      actorId || null,
      'UPDATE',
      'PayrollRecord',
      recordId,
      { status: record.status },
      { status },
    );

    return updated;
  }

  // ==========================================
  // BULK STATUS TRANSITION (CEO req, Dec 2026)
  // POST /payroll/bulk-status { ids, status }
  // Every record runs through the SAME validation as updatePayrollStatus
  // (exists + tenant scoping, PAID is final, PAID requires APPROVED,
  // maker-checker for self-approval). Invalid transitions are SKIPPED with a
  // per-record reason instead of failing the whole call; all valid updates
  // commit inside ONE transaction, then a single audit entry per updated
  // record is written.
  // ==========================================
  async bulkUpdatePayrollStatus(
    companyId: string,
    ids: string[],
    status: string,
    role: string,
    actorId?: string,
    paymentMeta?: {
      paymentMode?: string;
      paymentRef?: string;
      paidDate?: string;
      paymentBankName?: string;
      paymentBankAccount?: string;
      paymentRemarks?: string;
    },
  ): Promise<{
    updated: number;
    status: string;
    skipped: { id: string; reason: string }[];
  }> {
    if (!['SUPER_ADMIN', 'HR_HEAD', 'MANAGER', 'OWNER', 'ACCOUNTANT'].includes(role)) {
      throw new ForbiddenException(
        'You do not have permission to approve or settle payroll.',
      );
    }

    const ALLOWED_STATUSES = ['DRAFT', 'APPROVED', 'PAID', 'CANCELLED'];
    if (!ALLOWED_STATUSES.includes(status)) {
      throw new BadRequestException(
        `Invalid status '${status}'. Allowed statuses are: ${ALLOWED_STATUSES.join(', ')}`,
      );
    }

    const uniqueIds = Array.from(new Set(ids.filter((id) => !!id)));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Provide at least one payroll record id.');
    }

    const skipped: { id: string; reason: string }[] = [];

    await this.prisma.$transaction(async (tx) => {
      const records = await tx.payrollRecord.findMany({
        where: { id: { in: uniqueIds } },
      });
      const byId = new Map(records.map((r) => [r.id, r]));

      for (const id of uniqueIds) {
        const record = byId.get(id);
        if (!record || record.companyId !== companyId) {
          skipped.push({ id, reason: 'Payroll record not found.' });
          continue;
        }
        // P-09: PAID status cannot be reverted
        if (record.status === 'PAID') {
          skipped.push({
            id,
            reason: 'A PAID payroll record cannot be modified or reverted.',
          });
          continue;
        }
        // P-09: Must be APPROVED before PAID
        if (status === 'PAID' && record.status !== 'APPROVED') {
          skipped.push({
            id,
            reason: 'Payroll record must be APPROVED before it can be marked as PAID.',
          });
          continue;
        }
        // P-10: Maker-checker: Generator cannot self-approve payroll
        if (
          status === 'APPROVED' &&
          record.processedById &&
          actorId &&
          record.processedById === actorId
        ) {
          if (role !== 'SUPER_ADMIN' && role !== 'OWNER') {
            skipped.push({
              id,
              reason:
                'Maker-checker policy: You cannot approve a payroll record you generated. An independent approver is required.',
            });
            continue;
          }
        }
        await tx.payrollRecord.update({
          where: { id },
          data: {
            status,
            ...(status === 'PAID'
              ? {
                  paymentMode: paymentMeta?.paymentMode || 'NEFT',
                  paymentRef: paymentMeta?.paymentRef || null,
                  paidDate: paymentMeta?.paidDate
                    ? new Date(paymentMeta.paidDate)
                    : new Date(),
                  paymentBankName: paymentMeta?.paymentBankName || null,
                  paymentBankAccount: paymentMeta?.paymentBankAccount || null,
                  paymentRemarks: paymentMeta?.paymentRemarks || null,
                  paidById: actorId || null,
                }
              : {}),
          },
        });
        // Bonus sync inside the SAME transaction: awards flip to PAID
        // atomically with the payroll record's status change.
        if (status === 'PAID') {
          await this.markBonusesPaidForRecord(record, tx);
        }
      }
    });

    // S-18 / P-12: one audit entry per actually-updated record
    const updatedCount = uniqueIds.length - skipped.length;
    for (const id of uniqueIds.filter(
      (id) => !skipped.some((s) => s.id === id),
    )) {
      await this.auditService.logAction(
        companyId,
        actorId || null,
        'UPDATE',
        'PayrollRecord',
        id,
        null,
        { status, bulk: true },
      );
    }

    return { updated: updatedCount, status, skipped };
  }

  /**
   * Bonus→PAID sync: when a payroll record transitions to PAID, the approved
   * BonusAward rows for the same employee+month+year were paid with it — flip
   * them to status 'PAID' so they can no longer be edited or deleted (the
   * bonus endpoints guard on this). Defensive: a bonus sync failure must
   * never fail the payout, so errors are logged and swallowed.
   */
  private async markBonusesPaidForRecord(
    record: {
      employeeId: string;
      companyId: string;
      month: number;
      year: number;
    },
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<void> {
    try {
      await client.bonusAward.updateMany({
        where: {
          employeeId: record.employeeId,
          companyId: record.companyId,
          month: record.month,
          year: record.year,
          status: 'APPROVED',
        },
        data: { status: 'PAID' },
      });
    } catch (err: any) {
      console.warn(
        `[payroll] Failed to sync BonusAward → PAID for ${record.employeeId} ${record.month}/${record.year}: ${err?.message || err}`,
      );
    }
  }

  // ==========================================
  // HR/ADMIN: SALARY TEMPLATES
  // ==========================================
  async createSalaryTemplate(companyId: string, data: any) {
    const {
      id: _id,
      companyId: _companyId,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...templateData
    } = data;
    return this.prisma.salaryTemplate.create({
      data: { ...templateData, companyId },
    });
  }

  async getSalaryTemplates(companyId: string) {
    return this.prisma.salaryTemplate.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateSalaryTemplate(companyId: string, templateId: string, data: any) {
    const template = await this.prisma.salaryTemplate.findFirst({
      where: { id: templateId, companyId },
    });

    if (!template) {
      throw new NotFoundException('Salary template not found.');
    }

    const {
      id: _id,
      companyId: _companyId,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...templateData
    } = data;

    return this.prisma.salaryTemplate.update({
      where: { id: templateId },
      data: templateData,
    });
  }

  async deleteSalaryTemplate(companyId: string, templateId: string) {
    const template = await this.prisma.salaryTemplate.findFirst({
      where: { id: templateId, companyId },
    });

    if (!template) {
      throw new NotFoundException('Salary template not found.');
    }

    return this.prisma.salaryTemplate.delete({
      where: { id: templateId },
    });
  }

  async logPayslipDownload(
    employeeId: string,
    companyId: string,
    payrollId: string,
  ) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { firstName: true, lastName: true, role: true },
    });

    const payroll = await this.prisma.payrollRecord.findFirst({
      where: { id: payrollId, companyId },
      select: {
        month: true,
        year: true,
        employee: { select: { firstName: true, lastName: true } },
      },
    });

    if (!payroll) throw new NotFoundException('Payroll record not found.');

    const actorName = employee
      ? `${employee.firstName} ${employee.lastName}`
      : 'Unknown';
    const targetName = `${payroll.employee.firstName} ${payroll.employee.lastName}`;
    const desc = `${actorName} (${employee?.role || 'User'}) downloaded payslip of ${targetName} for Month ${payroll.month}/${payroll.year}`;

    await this.auditService.logAction(
      companyId,
      employeeId,
      'DOWNLOAD',
      'PayrollRecord',
      payrollId,
      null,
      { description: desc },
    );

    return { success: true };
  }

  // ==========================================
  // FULL & FINAL SETTLEMENT (F&F) ENGINE (P-15)
  // ==========================================
  async calculateFinalSettlement(
    companyId: string,
    dto: {
      employeeId: string;
      exitDate: string;
      noticeShortfallDays?: number;
      additionalBonus?: number;
      additionalDeductions?: number;
      remarks?: string;
    },
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId },
      include: {
        salaryStructure: true,
        exitRecord: true,
        leaveAllocations: {
          include: { leavePolicy: true },
        },
      },
    });

    if (!employee)
      throw new NotFoundException('Employee not found in your company.');
    const structure = employee.salaryStructure;
    if (!structure) {
      throw new BadRequestException(
        'Employee does not have an active salary structure.',
      );
    }

    const exitDate = new Date(dto.exitDate);
    const joiningDate = employee.joiningDate
      ? new Date(employee.joiningDate)
      : new Date(employee.createdAt);

    // 1. Service Tenure (Years)
    const diffMs = exitDate.getTime() - joiningDate.getTime();
    const tenureYears = Math.max(
      0,
      parseFloat((diffMs / (365.25 * 24 * 60 * 60 * 1000)).toFixed(2)),
    );

    // 2. Gratuity (Payment of Gratuity Act, 1972)
    // Gratuity = (15 * Last drawn basic * Tenure in years) / 26
    let gratuity = 0;
    const isEligibleForGratuity = tenureYears >= 4.8;
    if (isEligibleForGratuity) {
      gratuity = Math.round((15 * structure.basicSalary * tenureYears) / 26);
      gratuity = Math.min(2000000, gratuity); // Statutory cap
    }

    // 3. Leave Encashment (Earned & Casual Leave unused balances)
    let unusedPaidLeaveDays = 0;
    employee.leaveAllocations?.forEach((alloc) => {
      if (alloc.leavePolicy?.isPaid) {
        const remaining = Math.max(0, alloc.allocatedDays - alloc.usedDays);
        unusedPaidLeaveDays += remaining;
      }
    });

    const dailyBasicRate = structure.basicSalary / 30;
    const leaveEncashment = parseFloat(
      (unusedPaidLeaveDays * dailyBasicRate).toFixed(2),
    );

    // 4. Prorated Monthly Pay for Days Worked in Exit Month
    const daysInExitMonth = new Date(
      exitDate.getFullYear(),
      exitDate.getMonth() + 1,
      0,
    ).getDate();
    const workedDaysInExitMonth = Math.min(exitDate.getDate(), daysInExitMonth);
    const grossMonthly =
      structure.basicSalary +
      structure.hra +
      structure.conveyanceAllowance +
      structure.medicalAllowance +
      structure.specialAllowance +
      (structure.otherAllowances || 0);
    const dailyGrossRate = grossMonthly / daysInExitMonth;
    const proratedSalary = parseFloat(
      (workedDaysInExitMonth * dailyGrossRate).toFixed(2),
    );

    // 5. Notice Period Recovery
    const shortfallDays = dto.noticeShortfallDays || 0;
    const noticeRecovery = parseFloat(
      (shortfallDays * dailyGrossRate).toFixed(2),
    );

    // 6. Assets return check
    const hasReturnedAssets = employee.exitRecord?.hasReturnedAssets ?? false;

    // 7. Net Settlement Calculation
    const additionalBonus = dto.additionalBonus || 0;
    const additionalDeductions = dto.additionalDeductions || 0;

    const totalEarnings =
      proratedSalary + leaveEncashment + gratuity + additionalBonus;
    const totalDeductions = noticeRecovery + additionalDeductions;
    const netSettlementAmount = parseFloat(
      (totalEarnings - totalDeductions).toFixed(2),
    );

    return {
      employee: {
        id: employee.id,
        name: (employee.firstName + ' ' + employee.lastName).trim(),
        employeeCode: employee.employeeCode,
        joiningDate,
        exitDate,
        tenureYears,
        hasReturnedAssets,
      },
      earnings: {
        proratedSalary,
        workedDaysInExitMonth,
        leaveEncashment,
        unusedPaidLeaveDays,
        gratuity,
        isEligibleForGratuity,
        additionalBonus,
        totalEarnings,
      },
      recoveries: {
        noticeRecovery,
        shortfallDays,
        additionalDeductions,
        totalDeductions,
      },
      netSettlementAmount,
      currency: 'INR',
      remarks: dto.remarks || 'Full and Final Settlement',
    };
  }

  async processFinalSettlement(
    companyId: string,
    dto: {
      employeeId: string;
      exitDate: string;
      noticeShortfallDays?: number;
      additionalBonus?: number;
      additionalDeductions?: number;
      remarks?: string;
    },
    actorId: string,
  ) {
    const calculation = await this.calculateFinalSettlement(companyId, dto);

    await this.prisma.employeeExit.upsert({
      where: { employeeId: dto.employeeId },
      update: {
        status: 'COMPLETED',
        exitDate: new Date(dto.exitDate),
        exitInterviewNotes:
          'F&F Processed. Net Settlement: INR ' +
          calculation.netSettlementAmount +
          '. ' +
          (dto.remarks || ''),
      },
      create: {
        employeeId: dto.employeeId,
        exitDate: new Date(dto.exitDate),
        reason: 'RESIGNED',
        status: 'COMPLETED',
        exitInterviewNotes:
          'F&F Processed. Net Settlement: INR ' +
          calculation.netSettlementAmount +
          '. ' +
          (dto.remarks || ''),
      },
    });

    await this.prisma.employee.update({
      where: { id: dto.employeeId },
      data: { employmentStatus: 'TERMINATED' },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'CREATE',
      'PayrollRecord',
      dto.employeeId,
      null,
      {
        action: 'FULL_AND_FINAL_SETTLEMENT',
        netSettlementAmount: calculation.netSettlementAmount,
        gratuity: calculation.earnings.gratuity,
        leaveEncashment: calculation.earnings.leaveEncashment,
      },
    );

    return {
      success: true,
      settlement: calculation,
    };
  }

  // ==========================================
  // SALARY HOLD & RELEASE
  // ==========================================
  async holdPayrollRecord(
    companyId: string,
    recordId: string,
    reason: string,
    actorId: string,
  ) {
    const record = await this.prisma.payrollRecord.findFirst({
      where: { id: recordId, companyId },
    });
    if (!record) throw new NotFoundException('Payroll record not found.');
    if (record.status === 'PAID') {
      throw new BadRequestException(
        'Cannot hold a payroll record that has already been marked as PAID.',
      );
    }

    const updated = await this.prisma.payrollRecord.update({
      where: { id: recordId },
      data: {
        status: 'HELD',
        isHeld: true,
        holdReason: reason || 'Salary placed on hold by HR',
        // v3.37.0 FIX — remember the pre-hold status: release used to force
        // the record to APPROVED, letting the same person bypass the
        // maker-checker approval by hold → release on a DRAFT record.
        breakdown: {
          ...((record.breakdown as any) || {}),
          statusBeforeHold: record.status,
        },
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'PayrollRecord',
      recordId,
      { status: record.status },
      { status: 'HELD', holdReason: reason },
    );

    return updated;
  }

  async releasePayrollRecord(
    companyId: string,
    recordId: string,
    actorId: string,
  ) {
    const record = await this.prisma.payrollRecord.findFirst({
      where: { id: recordId, companyId },
    });
    if (!record) throw new NotFoundException('Payroll record not found.');
    if (record.status !== 'HELD') {
      throw new BadRequestException('Payroll record is not currently on hold.');
    }

    const updated = await this.prisma.payrollRecord.update({
      where: { id: recordId },
      data: {
        // v3.37.0 FIX — restore the status the record had before the hold
        // (DRAFT stays DRAFT and still needs proper approval) instead of
        // silently approving it.
        status: (record.breakdown as any)?.statusBeforeHold || 'DRAFT',
        isHeld: false,
        releasedAt: new Date(),
        releasedById: actorId,
        breakdown: {
          ...((record.breakdown as any) || {}),
          statusBeforeHold: null,
        },
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'PayrollRecord',
      recordId,
      { status: 'HELD' },
      { status: 'APPROVED' },
    );

    return updated;
  }

  // ==========================================
  // INCOME TAX & IT DECLARATIONS
  // ==========================================
  async upsertTaxDeclaration(
    companyId: string,
    employeeId: string,
    dto: UpsertTaxDeclarationDto,
    actorId: string,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your company.');
    }

    const payload: any = {
      regime: dto.regime || 'NEW',
      section80C: Number(dto.section80C) || 0,
      section80CDetails: dto.section80CDetails ?? null,
      section80D: Number(dto.section80D) || 0,
      section80DDetails: dto.section80DDetails ?? null,
      section24b: Number(dto.section24b) || 0,
      section80E: Number(dto.section80E) || 0,
      section80G: Number(dto.section80G) || 0,
      otherExemptions: Number(dto.otherExemptions) || 0,
      annualRentPaid: Number(dto.annualRentPaid) || 0,
      landlordPan: dto.landlordPan || null,
      landlordName: dto.landlordName || null,
      rentalAddress: dto.rentalAddress || null,
      isMetro: Boolean(dto.isMetro),
      proofDocuments: dto.proofDocuments ?? null,
      status: dto.status || 'SUBMITTED',
    };

    const result = await this.prisma.employeeTaxDeclaration.upsert({
      where: {
        employeeId_financialYear: {
          employeeId,
          financialYear: dto.financialYear,
        },
      },
      update: payload,
      create: {
        ...payload,
        companyId,
        employeeId,
        financialYear: dto.financialYear,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'EmployeeTaxDeclaration',
      result.id,
      null,
      { financialYear: dto.financialYear, regime: dto.regime },
    );

    return result;
  }

  async getTaxDeclaration(
    companyId: string,
    employeeId: string,
    financialYear: string,
  ) {
    return this.prisma.employeeTaxDeclaration.findUnique({
      where: {
        employeeId_financialYear: {
          employeeId,
          financialYear,
        },
      },
    });
  }

  async listCompanyTaxDeclarations(companyId: string, financialYear?: string) {
    return this.prisma.employeeTaxDeclaration.findMany({
      where: {
        companyId,
        ...(financialYear ? { financialYear } : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async verifyTaxDeclaration(
    companyId: string,
    declarationId: string,
    dto: VerifyTaxDeclarationDto,
    actorId: string,
  ) {
    const dec = await this.prisma.employeeTaxDeclaration.findFirst({
      where: { id: declarationId, companyId },
    });
    if (!dec) throw new NotFoundException('Tax declaration not found.');

    const updated = await this.prisma.employeeTaxDeclaration.update({
      where: { id: declarationId },
      data: {
        status: dto.status,
        rejectionReason: dto.status === 'REJECTED' ? dto.rejectionReason : null,
        verifiedById: actorId,
        verifiedAt: new Date(),
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'EmployeeTaxDeclaration',
      declarationId,
      { status: dec.status },
      { status: dto.status },
    );

    return updated;
  }

  // ==========================================
  // LOANS & SALARY ADVANCES
  // ==========================================
  async createLoan(companyId: string, dto: CreateLoanDto, actorId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, companyId },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your company.');
    }

    const principal = Number(dto.principalAmount);
    const tenure = Math.max(1, Number(dto.tenureMonths));
    const rate = Number(dto.interestRate || 0);

    let monthlyEmi = principal / tenure;
    if (rate > 0) {
      const monthlyRate = rate / 12 / 100;
      monthlyEmi =
        (principal * monthlyRate * Math.pow(1 + monthlyRate, tenure)) /
        (Math.pow(1 + monthlyRate, tenure) - 1);
    }
    monthlyEmi = parseFloat(monthlyEmi.toFixed(2));

    const loan = await this.prisma.employeeLoan.create({
      data: {
        companyId,
        employeeId: dto.employeeId,
        type: dto.type,
        principalAmount: principal,
        interestRate: rate,
        tenureMonths: tenure,
        monthlyEmi,
        remainingBalance: principal,
        totalPaid: 0,
        reason: dto.reason || null,
        status: 'ACTIVE',
        approvedById: actorId,
        disbursedDate: new Date(),
        deductionStartMonth:
          dto.deductionStartMonth || new Date().getMonth() + 1,
        deductionStartYear: dto.deductionStartYear || new Date().getFullYear(),
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'CREATE',
      'EmployeeLoan',
      loan.id,
      null,
      { principal, tenure, type: dto.type },
    );

    return loan;
  }

  async listCompanyLoans(
    companyId: string,
    status?: string,
    employeeId?: string,
  ) {
    return this.prisma.employeeLoan.findMany({
      where: {
        companyId,
        ...(status ? { status } : {}),
        ...(employeeId ? { employeeId } : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
          },
        },
        repayments: {
          orderBy: { repaymentDate: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getMyLoans(employeeId: string) {
    return this.prisma.employeeLoan.findMany({
      where: { employeeId },
      include: {
        repayments: {
          orderBy: { repaymentDate: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateLoanStatus(
    companyId: string,
    loanId: string,
    dto: UpdateLoanStatusDto,
    actorId: string,
  ) {
    const loan = await this.prisma.employeeLoan.findFirst({
      where: { id: loanId, companyId },
    });
    if (!loan) throw new NotFoundException('Loan record not found.');

    const updated = await this.prisma.employeeLoan.update({
      where: { id: loanId },
      data: {
        status: dto.status,
        rejectionReason: dto.rejectionReason || null,
        approvedById: ['APPROVED', 'ACTIVE'].includes(dto.status)
          ? actorId
          : loan.approvedById,
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'EmployeeLoan',
      loanId,
      { status: loan.status },
      { status: dto.status },
    );

    return updated;
  }

  // ==========================================
  // FORM 16, FORM 24Q & JOURNAL VOUCHER (JV)
  // ==========================================
  async getForm16(
    companyId: string,
    employeeId: string,
    financialYear: string,
  ) {
    return this.form16Service.generateForm16(
      companyId,
      employeeId,
      financialYear,
    );
  }

  async getForm24Q(
    companyId: string,
    quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4',
    financialYear: string,
  ) {
    return this.form16Service.generateForm24Q(
      companyId,
      quarter,
      financialYear,
    );
  }

  async generatePayrollJv(companyId: string, month: number, year: number) {
    return this.jvService.generatePayrollJv(companyId, month, year);
  }

  // ========================================================
  // FORM 16A & 194J CONSULTANT SPECIALIST CERTIFICATE
  // ========================================================

  async generateForm16A(
    companyId: string,
    employeeId: string,
    financialYear: string,
    quarter: number,
  ) {
    if (quarter < 1 || quarter > 4) {
      throw new BadRequestException('Quarter must be between 1 and 4.');
    }

    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      include: { settings: true },
    });
    if (!company) throw new NotFoundException('Company not found.');

    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      include: { department: true, designation: true },
    });
    if (!employee) throw new NotFoundException('Consultant not found.');

    // Q1: Apr-Jun, Q2: Jul-Sep, Q3: Oct-Dec, Q4: Jan-Mar
    const quarterMonthMap: Record<number, number[]> = {
      1: [4, 5, 6],
      2: [7, 8, 9],
      3: [10, 11, 12],
      4: [1, 2, 3],
    };
    const months = quarterMonthMap[quarter];
    const [startYearStr, endYearStr] = financialYear.split('-').map(Number);
    const targetYear = quarter === 4 ? endYearStr : startYearStr;

    const records = await this.prisma.payrollRecord.findMany({
      where: {
        companyId,
        employeeId,
        month: { in: months },
        year: targetYear,
        OR: [{ tdsSection: '194J' }, { workerType: 'CONSULTANT' }],
      },
      orderBy: { month: 'asc' },
    });

    const totalGrossPaid = records.reduce(
      (acc, r) =>
        acc +
        (r.professionalFees ||
          (r.breakdown as any)?.professionalFees?.grossProfessionalFees ||
          r.basicPay + r.allowances),
      0,
    );
    const totalTdsDeducted = records.reduce(
      (acc, r) => acc + (r.tdsDeduction || 0),
      0,
    );

    const certificateNumber = `194J-${companyId.slice(0, 6).toUpperCase()}-${employee.panNumber || 'NOPAN'}-Q${quarter}-${financialYear}`;

    return {
      certificateNumber,
      section: '194J',
      natureOfPayment: 'Fees for Professional or Technical Services',
      financialYear,
      quarter: `Q${quarter}`,
      deductor: {
        name: company.name,
        tan:
          company.gstin || (company.settings as any)?.taxId || 'NOT_CONFIGURED',
        pan: company.pan || 'NOT_CONFIGURED',
        address: company.address || company.settings?.officeAddress || '',
      },
      deductee: {
        name: `${employee.firstName} ${employee.lastName}`,
        pan: employee.panNumber || 'PAN_NOT_PROVIDED',
        employeeCode: employee.employeeCode,
        designation: employee.designation?.name || 'Consultant Specialist',
        department: employee.department?.name || 'Medical Services',
      },
      summary: {
        grossAmountCredited: parseFloat(totalGrossPaid.toFixed(2)),
        taxDeducted: parseFloat(totalTdsDeducted.toFixed(2)),
        taxDeposited: parseFloat(totalTdsDeducted.toFixed(2)),
        recordCount: records.length,
      },
      monthlyBreakdown: records.map((r) => ({
        month: r.month,
        year: r.year,
        grossPaid: r.professionalFees || r.basicPay + r.allowances,
        tdsDeducted: r.tdsDeduction,
        netPaid: r.netSalary,
        status: r.status,
      })),
      generatedAt: new Date().toISOString(),
    };
  }

  async getConsultantPayouts(companyId: string, month: number, year: number) {
    const records = await this.prisma.payrollRecord.findMany({
      where: {
        companyId,
        month,
        year,
        OR: [{ tdsSection: '194J' }, { workerType: 'CONSULTANT' }],
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            panNumber: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const totalGross = records.reduce(
      (sum, r) => sum + (r.professionalFees || r.basicPay + r.allowances),
      0,
    );
    const totalTds = records.reduce((sum, r) => sum + (r.tdsDeduction || 0), 0);
    const totalNet = records.reduce((sum, r) => sum + r.netSalary, 0);

    return {
      month,
      year,
      totalConsultants: records.length,
      totalGrossProfessionalFees: parseFloat(totalGross.toFixed(2)),
      totalTds194jDeducted: parseFloat(totalTds.toFixed(2)),
      totalNetPayout: parseFloat(totalNet.toFixed(2)),
      records,
    };
  }

  // ==========================================
  // ASYNC BATCH RUNS (SaaS Scalability)
  // ==========================================
  async startBatchPayrollRun(
    companyId: string,
    month: number,
    year: number,
    actorId: string,
    departmentId?: string,
  ) {
    return this.batchQueue.enqueueBatchRun(
      companyId,
      month,
      year,
      actorId,
      departmentId,
    );
  }

  async getBatchRunProgress(companyId: string, jobId: string) {
    return this.batchQueue.getBatchRunProgress(companyId, jobId);
  }

  async listBatchRuns(companyId: string, month?: number, year?: number) {
    return this.batchQueue.listBatchRuns(companyId, month, year);
  }

  // ==========================================
  // PAY CYCLE SETTINGS & REVISIONS (SaaS Configuration)
  // ==========================================
  async updatePayCycleSettings(
    companyId: string,
    payCycleType: 'CALENDAR_MONTH' | 'CUSTOM_CUTOFF',
    payCycleStartDay: number,
    payCycleEndDay: number,
  ) {
    return this.prisma.companySettings.update({
      where: { companyId },
      data: {
        payCycleType,
        payCycleStartDay: payCycleStartDay || 1,
        payCycleEndDay: payCycleEndDay || 0,
      },
    });
  }

  async getPendingSalaryRevisions(companyId: string, employeeId?: string) {
    return this.prisma.salaryRevisionHistory.findMany({
      where: {
        companyId,
        isSettled: false,
        ...(employeeId ? { employeeId } : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: { select: { name: true } },
          },
        },
      },
      orderBy: { effectiveDate: 'desc' },
    });
  }

  // ==========================================
  // BONUS AWARDS (FESTIVAL / PERFORMANCE / EX-GRATIA / ...)
  // ==========================================

  /** Parse a YYYY-MM-DD query param; null when absent, 400 on garbage. */
  private parseRangeDate(
    value: string | undefined | null,
    label: string,
  ): Date | null {
    if (value === undefined || value === null || `${value}`.trim() === '') {
      return null;
    }
    const s = `${value}`.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      throw new BadRequestException(
        `${label} must be a valid YYYY-MM-DD date.`,
      );
    }
    const d = new Date(`${s}T00:00:00.000Z`);
    if (isNaN(d.getTime())) {
      throw new BadRequestException(
        `${label} must be a valid YYYY-MM-DD date.`,
      );
    }
    return d;
  }

  /** Does the (month, year) wage period overlap the [from, to] range? */
  private bonusPeriodOverlapsRange(
    month: number,
    year: number,
    from: Date | null,
    to: Date | null,
  ): boolean {
    const periodStart = new Date(Date.UTC(year, month - 1, 1));
    const periodEnd = new Date(Date.UTC(year, month, 1)); // 1st of next month (exclusive)
    if (from && periodEnd <= from) return false;
    if (to && periodStart > to) return false;
    return true;
  }

  private roundMoney(value: number): number {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  /** Shared DTO shape for bonus rows across the list/finance endpoints. */
  private mapBonusAwardRow(b: any) {
    const emp = b.employee;
    return {
      id: b.id,
      employeeId: b.employeeId,
      employeeCode: emp?.employeeCode ?? null,
      employeeName: emp
        ? `${emp.firstName ?? ''} ${emp.lastName ?? ''}`.trim()
        : null,
      month: b.month,
      year: b.year,
      type: b.type,
      label: b.label ?? null,
      amount: this.roundMoney(b.amount),
      note: b.note ?? null,
      status: b.status,
    };
  }

  /** Bonus awards for a company whose wage period overlaps [from, to] (+ optional branch filter). */
  private async listBonusRows(
    companyId: string,
    fromDate: Date | null,
    toDate: Date | null,
    branchId?: string | null,
  ) {
    const awards = await this.prisma.bonusAward.findMany({
      where: {
        companyId,
        ...(branchId && branchId !== 'all'
          ? { employee: { branchId } }
          : {}),
      },
      include: {
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true },
        },
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }, { createdAt: 'desc' }],
    });
    return awards
      .filter((b) =>
        this.bonusPeriodOverlapsRange(b.month, b.year, fromDate, toDate),
      )
      .map((b) => this.mapBonusAwardRow(b));
  }

  /**
   * GET payroll/bonuses?from=YYYY-MM-DD&to=YYYY-MM-DD — every bonus award
   * whose (month, year) wage period overlaps the given range, with employee
   * code/name attached.
   */
  async getCompanyBonuses(
    companyId: string,
    from?: string | null,
    to?: string | null,
  ) {
    const fromDate = this.parseRangeDate(from, 'from');
    const toDate = this.parseRangeDate(to, 'to');
    const bonuses = await this.listBonusRows(companyId, fromDate, toDate);
    return { bonuses };
  }

  /**
   * POST payroll/bonuses — create an APPROVED bonus award for an employee's
   * wage month. Blocked when the month's payroll record is already PAID
   * (money paid out cannot be adjusted by adding a new bonus).
   */
  async createBonus(companyId: string, body: any, actorId: string) {
    const employeeId = `${body?.employeeId ?? ''}`.trim();
    if (!employeeId) {
      throw new BadRequestException('employeeId is required.');
    }

    const month = Number(body?.month);
    const year = Number(body?.year);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException(
        'month must be an integer between 1 and 12.',
      );
    }
    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      throw new BadRequestException('Invalid payroll year.');
    }

    const type = `${body?.type ?? ''}`.trim().toUpperCase();
    const validTypes = Object.values(BonusType) as string[];
    if (!validTypes.includes(type)) {
      throw new BadRequestException(
        `type must be one of: ${validTypes.join(', ')}.`,
      );
    }

    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('amount must be a number greater than 0.');
    }

    const label =
      body?.label !== undefined &&
      body?.label !== null &&
      `${body.label}`.trim() !== ''
        ? `${body.label}`.trim()
        : null;
    const note =
      body?.note !== undefined &&
      body?.note !== null &&
      `${body.note}`.trim() !== ''
        ? `${body.note}`.trim()
        : null;

    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in your company.');
    }

    // PayrollRecord @@unique([employeeId, month, year]) — compound unique lookup
    const paidRecord = await this.prisma.payrollRecord.findUnique({
      where: { employeeId_month_year: { employeeId, month, year } },
      select: { id: true, status: true },
    });
    if (paidRecord?.status === 'PAID') {
      throw new BadRequestException(
        `Payroll for ${month}/${year} is already PAID for this employee — new bonuses can no longer be added for that month.`,
      );
    }

    const created = await this.prisma.bonusAward.create({
      data: {
        companyId,
        employeeId,
        month,
        year,
        type: type as BonusType,
        label,
        amount,
        note,
        status: 'APPROVED',
        createdById: actorId || null,
      },
      include: {
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true },
        },
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId || null,
      'CREATE',
      'BonusAward',
      created.id,
      null,
      {
        employeeId,
        month,
        year,
        type,
        amount: this.roundMoney(amount),
      },
    );

    return this.mapBonusAwardRow(created);
  }

  /**
   * DELETE payroll/bonuses/:id — blocked once the award is PAID, or once it
   * has been applied to a payroll record that is now PAID (immutable history).
   */
  async deleteBonus(companyId: string, id: string) {
    const award = await this.prisma.bonusAward.findFirst({
      where: { id, companyId },
    });
    if (!award) {
      throw new NotFoundException('Bonus award not found.');
    }

    if (award.status === 'PAID') {
      throw new BadRequestException(
        'A PAID bonus award cannot be deleted.',
      );
    }
    if (award.appliedToPayroll) {
      const paidRecord = await this.prisma.payrollRecord.findFirst({
        where: {
          employeeId: award.employeeId,
          month: award.month,
          year: award.year,
          status: 'PAID',
        },
        select: { id: true },
      });
      if (paidRecord) {
        throw new BadRequestException(
          'This bonus has been applied to a PAID payroll record and can no longer be deleted.',
        );
      }
    }

    await this.prisma.bonusAward.delete({ where: { id: award.id } });

    await this.auditService.logAction(
      companyId,
      null,
      'DELETE',
      'BonusAward',
      award.id,
      { month: award.month, year: award.year, amount: award.amount },
      null,
    );

    return {
      success: true,
      id: award.id,
      message: 'Bonus award deleted.',
    };
  }

  // ==========================================
  // FINANCE SUMMARY (Reports → Finance view)
  // ==========================================

  /**
   * GET payroll/finance-summary?from=YYYY-MM-DD&to=YYYY-MM-DD&branchId=all|<uuid>
   * Employer-cost view over every payroll record whose (month, year) wage
   * period overlaps the range: company KPIs, department/branch/designation
   * breakouts, a per-employee cost table (sorted by employer cost desc) and
   * the period's bonus awards. All money is rounded to 2 decimals.
   */
  async getFinanceSummary(
    companyId: string,
    from?: string | null,
    to?: string | null,
    branchId?: string | null,
  ) {
    const fromDate = this.parseRangeDate(from, 'from');
    const toDate = this.parseRangeDate(to, 'to');

    // Iterate (month, year) wage periods overlapping the range — inclusive on
    // both ends. Without an explicit range, fall back to "every month that has
    // payroll" (no month filter) and filter by overlap below.
    const periods: Array<{ month: number; year: number }> = [];
    if (fromDate && toDate) {
      const cursor = new Date(
        Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), 1),
      );
      const endMonth = new Date(
        Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), 1),
      );
      for (
        let m = new Date(cursor.getTime());
        m <= endMonth;
        m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))
      ) {
        periods.push({
          month: m.getUTCMonth() + 1,
          year: m.getUTCFullYear(),
        });
      }
    }

    const records = await this.prisma.payrollRecord.findMany({
      where: {
        companyId,
        ...(periods.length
          ? { OR: periods.map((p) => ({ month: p.month, year: p.year })) }
          : {}),
        ...(branchId && branchId !== 'all'
          ? { employee: { branchId } }
          : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
            designation: { select: { name: true } },
            branch: { select: { name: true } },
            salaryStructure: { select: { dearnessAllowance: true } },
            // v3.23.0 — journey fields for the phase / type finance breakdowns
            employmentType: true,
            joiningDate: true,
            probationMonths: true,
            confirmationDate: true,
          },
        },
      },
    });

    const filtered = records.filter((rec) =>
      this.bonusPeriodOverlapsRange(rec.month, rec.year, fromDate, toDate),
    );

    const grossOfRecord = (rec: any): number =>
      Number(rec.basicPay || 0) +
      Number(rec.allowances || 0) +
      Number(rec.arrearsPay || 0) +
      Number(rec.nightShiftAllowance || 0) +
      Number(rec.bonusAmount || 0);

    // Gratuity provision: 4.81% of (basic pay + DA of the employee's salary
    // structure) — matches the 15/26 estimate provision of the Payment of
    // Gratuity Act practice used by the gratuity engine.
    const gratuityOfRecord = (rec: any): number =>
      Math.round(
        0.0481 *
          (Number(rec.basicPay || 0) +
            Number(
              (rec.employee as any)?.salaryStructure?.dearnessAllowance ?? 0,
            )) *
          100,
      ) / 100;

    const employerCostOfRecord = (rec: any): number =>
      grossOfRecord(rec) +
      Number(rec.employerPf || 0) +
      Number(rec.employerEsi || 0) +
      gratuityOfRecord(rec);

    // ---- Company KPIs ----
    const headcount = new Set(filtered.map((r) => r.employeeId)).size;
    const gross = filtered.reduce((s, r) => s + grossOfRecord(r), 0);
    const net = filtered.reduce((s, r) => s + Number(r.netSalary || 0), 0);
    const totalDeductions = filtered.reduce(
      (s, r) => s + Number(r.deductions || 0),
      0,
    );
    const employerPf = filtered.reduce(
      (s, r) => s + Number(r.employerPf || 0),
      0,
    );
    const employerEsi = filtered.reduce(
      (s, r) => s + Number(r.employerEsi || 0),
      0,
    );
    const gratuityProvision = filtered.reduce(
      (s, r) => s + gratuityOfRecord(r),
      0,
    );
    const bonusTotal = filtered.reduce(
      (s, r) => s + Number(r.bonusAmount || 0),
      0,
    );
    const totalEmployerCost =
      gross + employerPf + employerEsi + gratuityProvision;

    // ---- Department / branch / designation breakouts ----
    interface GroupAgg {
      name: string;
      employees: Set<string>;
      gross: number;
      deductions: number;
      net: number;
      employerPf: number;
      employerEsi: number;
      gratuity: number;
    }
    const buildBreakout = (
      nameOf: (rec: any) => string | null | undefined,
    ): Array<{
      name: string;
      headcount: number;
      gross: number;
      deductions: number;
      net: number;
      employerCost: number;
    }> => {
      const map = new Map<string, GroupAgg>();
      for (const rec of filtered) {
        const raw = nameOf(rec);
        const name = raw && `${raw}`.trim() !== '' ? `${raw}`.trim() : 'Unassigned';
        let g = map.get(name);
        if (!g) {
          g = {
            name,
            employees: new Set<string>(),
            gross: 0,
            deductions: 0,
            net: 0,
            employerPf: 0,
            employerEsi: 0,
            gratuity: 0,
          };
          map.set(name, g);
        }
        g.employees.add(rec.employeeId);
        g.gross += grossOfRecord(rec);
        g.deductions += Number(rec.deductions || 0);
        g.net += Number(rec.netSalary || 0);
        g.employerPf += Number(rec.employerPf || 0);
        g.employerEsi += Number(rec.employerEsi || 0);
        g.gratuity += gratuityOfRecord(rec);
      }
      return [...map.values()]
        .map((g) => ({
          name: g.name,
          headcount: g.employees.size,
          gross: this.roundMoney(g.gross),
          deductions: this.roundMoney(g.deductions),
          net: this.roundMoney(g.net),
          employerCost: this.roundMoney(
            g.gross + g.employerPf + g.employerEsi + g.gratuity,
          ),
        }))
        .sort((a, b) => b.employerCost - a.employerCost);
    };

    const byDepartment = buildBreakout(
      (rec) => (rec.employee as any)?.department?.name,
    );
    const byBranch = buildBreakout(
      (rec) => (rec.employee as any)?.branch?.name,
    );
    const byDesignation = buildBreakout(
      (rec) => (rec.employee as any)?.designation?.name,
    );

    // ---- v3.23.0 journey breakdowns ----------------------------------------
    // byEmploymentType: full-time / part-time / intern / contract payroll.
    // byPhase: probation vs confirmed measured AT the wage period (an
    // employee mid-probation in March shows under PROBATION for March even if
    // confirmed later), using confirmationDate when set, else joiningDate +
    // probationMonths (the Employee model's default window is 3 months).
    const phaseOfRecord = (rec: any): 'PROBATION' | 'CONFIRMED' => {
      const emp = rec.employee;
      const periodEnd = new Date(Date.UTC(rec.year, rec.month, 0));
      if (emp?.confirmationDate) {
        return new Date(emp.confirmationDate) <= periodEnd
          ? 'CONFIRMED'
          : 'PROBATION';
      }
      const joining = emp?.joiningDate ? new Date(emp.joiningDate) : null;
      if (joining) {
        const months = emp.probationMonths ?? 3;
        const probationEnd = new Date(
          joining.getFullYear(),
          joining.getMonth() + months,
          joining.getDate(),
        );
        return probationEnd.getTime() <= periodEnd.getTime()
          ? 'CONFIRMED'
          : 'PROBATION';
      }
      return 'CONFIRMED';
    };
    const byEmploymentType = buildBreakout((rec) =>
      (rec.employee as any)?.employmentType
        ? String((rec.employee as any).employmentType).replace('_', ' ')
        : 'Full time',
    );
    const byPhase = buildBreakout((rec) => phaseOfRecord(rec));

    // ---- Per-employee cost table (employer cost desc) ----
    const employees = filtered
      .map((rec) => {
        const emp = rec.employee as any;
        return {
          employeeId: rec.employeeId,
          employeeCode: emp?.employeeCode ?? null,
          name: emp
            ? `${emp.firstName ?? ''} ${emp.lastName ?? ''}`.trim()
            : null,
          department:
            emp?.department?.name && `${emp.department.name}`.trim() !== ''
              ? emp.department.name
              : 'Unassigned',
          designation:
            emp?.designation?.name && `${emp.designation.name}`.trim() !== ''
              ? emp.designation.name
              : 'Unassigned',
          branch:
            emp?.branch?.name && `${emp.branch.name}`.trim() !== ''
              ? emp.branch.name
              : 'Unassigned',
          employmentType: emp?.employmentType
            ? String(emp.employmentType).replace('_', ' ')
            : 'Full time',
          phase: phaseOfRecord(rec),
          gross: this.roundMoney(grossOfRecord(rec)),
          deductions: this.roundMoney(Number(rec.deductions || 0)),
          net: this.roundMoney(Number(rec.netSalary || 0)),
          employerCost: this.roundMoney(employerCostOfRecord(rec)),
        };
      })
      .sort((a, b) => b.employerCost - a.employerCost);

    const bonuses = await this.listBonusRows(
      companyId,
      fromDate,
      toDate,
      branchId,
    );

    return {
      from: fromDate ? fromDate.toISOString() : null,
      to: toDate ? toDate.toISOString() : null,
      kpis: {
        headcount,
        gross: this.roundMoney(gross),
        net: this.roundMoney(net),
        totalDeductions: this.roundMoney(totalDeductions),
        employerPf: this.roundMoney(employerPf),
        employerEsi: this.roundMoney(employerEsi),
        gratuityProvision: this.roundMoney(gratuityProvision),
        bonusTotal: this.roundMoney(bonusTotal),
        totalEmployerCost: this.roundMoney(totalEmployerCost),
      },
      byDepartment,
      byBranch,
      byDesignation,
      byEmploymentType,
      byPhase,
      employees,
      bonuses,
    };
  }

  // =========================================================================
  // v3.47.0 — PHASE 2: Direct Record Edit, Recalculate & Bulk Importers
  // =========================================================================

  /** Edit a DRAFT or APPROVED payroll record directly and recompute netSalary. */
  async updatePayrollRecord(
    companyId: string,
    recordId: string,
    actorId: string,
    body: {
      basicPay?: number;
      allowances?: number;
      deductions?: number;
      unpaidLeaves?: number;
      lateDeduction?: number;
      bonusAmount?: number;
      paymentMode?: string;
      paymentRef?: string;
      paidDate?: string;
      paymentBankName?: string;
      paymentBankAccount?: string;
      paymentRemarks?: string;
    },
  ) {
    const existing = await this.prisma.payrollRecord.findFirst({
      where: { id: recordId, companyId },
    });
    if (!existing) throw new NotFoundException('Payroll record not found.');
    if (existing.status === 'PAID') {
      throw new BadRequestException(
        'Cannot edit a PAID payroll record for audit compliance. Void or adjust next month instead.',
      );
    }

    const basicPay =
      body.basicPay !== undefined ? Number(body.basicPay) : existing.basicPay;
    const allowances =
      body.allowances !== undefined
        ? Number(body.allowances)
        : existing.allowances;
    const bonusAmount =
      body.bonusAmount !== undefined
        ? Number(body.bonusAmount)
        : existing.bonusAmount;
    const prevLateDed = (existing as any).lateDeduction ?? 0;
    const nextLateDed =
      body.lateDeduction !== undefined
        ? Math.max(0, Number(body.lateDeduction))
        : prevLateDed;
    const baseDeductions =
      body.deductions !== undefined
        ? Number(body.deductions)
        : existing.deductions + (nextLateDed - prevLateDed);
    const unpaidLeaves =
      body.unpaidLeaves !== undefined
        ? Math.max(0, Number(body.unpaidLeaves))
        : existing.unpaidLeaves;
    const netSalary = Math.max(
      0,
      parseFloat(
        (
          basicPay +
          allowances +
          bonusAmount +
          (existing.arrearsPay || 0) -
          baseDeductions
        ).toFixed(2),
      ),
    );

    const updated = await this.prisma.payrollRecord.update({
      where: { id: recordId },
      data: {
        basicPay,
        allowances,
        deductions: baseDeductions,
        unpaidLeaves,
        bonusAmount,
        netSalary,
        lateDeduction: nextLateDed,
        ...(body.paymentMode !== undefined ? { paymentMode: body.paymentMode } : {}),
        ...(body.paymentRef !== undefined ? { paymentRef: body.paymentRef } : {}),
        ...(body.paidDate ? { paidDate: new Date(body.paidDate) } : {}),
        ...(body.paymentBankName !== undefined
          ? { paymentBankName: body.paymentBankName }
          : {}),
        ...(body.paymentBankAccount !== undefined
          ? { paymentBankAccount: body.paymentBankAccount }
          : {}),
        ...(body.paymentRemarks !== undefined
          ? { paymentRemarks: body.paymentRemarks }
          : {}),
      },
    });

    await this.auditService.logAction(
      companyId,
      actorId,
      'UPDATE',
      'PayrollRecord',
      recordId,
      { netSalary: existing.netSalary, deductions: existing.deductions },
      { netSalary: updated.netSalary, deductions: updated.deductions, lateDeduction: nextLateDed },
    );

    return updated;
  }

  /** Recalculate a non-PAID payroll record cleanly from latest attendance & structure. */
  async recalculatePayrollRecord(
    companyId: string,
    recordId: string,
    actorId: string,
  ) {
    const existing = await this.prisma.payrollRecord.findFirst({
      where: { id: recordId, companyId },
    });
    if (!existing) throw new NotFoundException('Payroll record not found.');
    if (existing.status === 'PAID') {
      throw new BadRequestException(
        'PAID payroll records cannot be recalculated for audit compliance.',
      );
    }

    await this.prisma.payrollRecord.delete({ where: { id: recordId } });
    return this.generateMonthlyPayroll(
      companyId,
      existing.employeeId,
      existing.month,
      existing.year,
      actorId,
    );
  }

  /** Bulk import standalone salary structures by employeeCode or email. */
  async importSalaryStructures(
    companyId: string,
    actorId: string,
    rows: Array<Record<string, any>>,
  ) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('Provide at least one salary structure row.');
    }
    let saved = 0;
    const errors: Array<{ row: number; reason: string }> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        const code = String(r.employeeCode || '').trim();
        const email = String(r.email || '').trim().toLowerCase();
        const emp = await this.prisma.employee.findFirst({
          where: {
            companyId,
            OR: [
              ...(code ? [{ employeeCode: code }] : []),
              ...(email ? [{ email }] : []),
            ],
          },
          select: { id: true },
        });
        if (!emp) {
          errors.push({ row: i + 1, reason: `Employee not found (${code || email || 'missing identifier'})` });
          continue;
        }
        await this.upsertSalaryStructure(
          companyId,
          emp.id,
          {
            basicSalary: Number(r.basicSalary) || 0,
            dearnessAllowance: Number(r.dearnessAllowance) || 0,
            hra: Number(r.hra) || 0,
            conveyanceAllowance: Number(r.conveyanceAllowance) || 0,
            medicalAllowance: Number(r.medicalAllowance) || 0,
            specialAllowance: Number(r.specialAllowance) || 0,
            otherAllowances: Number(r.otherAllowances) || 0,
            employeePf: Number(r.employeePf) || 0,
            pfContribution: Number(r.pfContribution ?? r.employeePf) || 0,
            esicEmployee: Number(r.esicEmployee) || 0,
            esicEmployer: Number(r.esicEmployer) || 0,
            professionalTax: Number(r.professionalTax) || 0,
            taxDeduction: Number(r.taxDeduction) || 0,
            loanDeduction: Number(r.loanDeduction) || 0,
          },
          actorId,
        );
        saved++;
      } catch (e: any) {
        errors.push({ row: i + 1, reason: e?.message || 'Import failed' });
      }
    }
    return { saved, failed: errors.length, errors };
  }

  /** Bulk import historical/old payroll records (marked PAID with optional payment meta). */
  async importHistoricalPayrolls(
    companyId: string,
    actorId: string,
    rows: Array<Record<string, any>>,
  ) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('Provide at least one historical payroll row.');
    }
    let saved = 0;
    const errors: Array<{ row: number; reason: string }> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        const code = String(r.employeeCode || '').trim();
        const email = String(r.email || '').trim().toLowerCase();
        const month = Number(r.month);
        const year = Number(r.year);
        if (!month || month < 1 || month > 12 || !year || year < 2000) {
          errors.push({ row: i + 1, reason: 'Invalid month (1-12) or year' });
          continue;
        }
        const emp = await this.prisma.employee.findFirst({
          where: {
            companyId,
            OR: [
              ...(code ? [{ employeeCode: code }] : []),
              ...(email ? [{ email }] : []),
            ],
          },
          select: { id: true },
        });
        if (!emp) {
          errors.push({ row: i + 1, reason: `Employee not found (${code || email || 'missing identifier'})` });
          continue;
        }
        const basicPay = Number(r.basicPay) || 0;
        const allowances = Number(r.allowances) || 0;
        const deductions = Number(r.deductions) || 0;
        const netSalary =
          r.netSalary !== undefined ? Number(r.netSalary) : basicPay + allowances - deductions;
        await this.prisma.payrollRecord.upsert({
          where: {
            employeeId_month_year: { employeeId: emp.id, month, year },
          },
          update: {
            basicPay,
            allowances,
            deductions,
            netSalary,
            employeePf: Number(r.employeePf) || 0,
            employerPf: Number(r.employerPf) || 0,
            employeeEsi: Number(r.employeeEsi) || 0,
            employerEsi: Number(r.employerEsi) || 0,
            tdsDeduction: Number(r.tdsDeduction) || 0,
            status: String(r.status || 'PAID').toUpperCase(),
            paymentMode: r.paymentMode || 'NEFT',
            paymentRef: r.paymentRef || null,
            paidDate: r.paidDate ? new Date(r.paidDate) : null,
            paymentBankName: r.paymentBankName || null,
            paymentRemarks: r.paymentRemarks || 'Imported historical record',
          },
          create: {
            companyId,
            employeeId: emp.id,
            month,
            year,
            totalWorkingDays: Number(r.totalWorkingDays) || 30,
            presentDays: Number(r.presentDays) || 30,
            unpaidLeaves: Number(r.unpaidLeaves) || 0,
            basicPay,
            allowances,
            deductions,
            netSalary,
            employeePf: Number(r.employeePf) || 0,
            employerPf: Number(r.employerPf) || 0,
            employeeEsi: Number(r.employeeEsi) || 0,
            employerEsi: Number(r.employerEsi) || 0,
            tdsDeduction: Number(r.tdsDeduction) || 0,
            status: String(r.status || 'PAID').toUpperCase(),
            paymentMode: r.paymentMode || 'NEFT',
            paymentRef: r.paymentRef || null,
            paidDate: r.paidDate ? new Date(r.paidDate) : null,
            paymentBankName: r.paymentBankName || null,
            paymentRemarks: r.paymentRemarks || 'Imported historical record',
            processedById: actorId,
            processedDate: new Date(),
          },
        });
        saved++;
      } catch (e: any) {
        errors.push({ row: i + 1, reason: e?.message || 'Import failed' });
      }
    }
    return { saved, failed: errors.length, errors };
  }
}
