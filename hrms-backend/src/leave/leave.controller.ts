import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Put,
  Body,
  Patch,
  Param,
  UseGuards,
  Request,
  Delete,
  ParseIntPipe,
  Query,
  Res,
} from '@nestjs/common';
import type { Response as ExpressResponse } from 'express';
import { LeaveService } from './leave.service';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CreateLeaveDto } from './dto/create-leave.dto';
import { CreateLeavePolicyDto } from './dto/create-leave-policy.dto';
import { UpdateLeavePolicyDto } from './dto/update-leave-policy.dto';
import { UpdateLeaveStatusDto } from './dto/update-leave-status.dto';
import { RevertLeaveDto } from './dto/revert-leave.dto';
import { AdjustLeaveBalanceDto } from './dto/adjust-leave-balance.dto';
import { ImportOpeningBalancesDto } from './dto/import-opening-balances.dto';
import { LeaveStatus } from '../../generated/prisma/client';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';

@Controller(['leaves', 'leave'])
@UseGuards(AuthGuard, PermissionsGuard)
export class LeaveController {
  constructor(private readonly leaveService: LeaveService) {}

  @Post()
  async create(@Request() req, @Body() dto: CreateLeaveDto) {
    return this.leaveService.createLeaveRequest(
      req.user.sub,
      req.user.companyId,
      dto,
    );
  }

  @Get('my')
  async getMyLeaves(@Request() req) {
    return this.leaveService.getMyLeaves(req.user.sub);
  }

  // Alias for my leaves
  @Get('my-leaves')
  async getMyLeavesAlias(@Request() req) {
    return this.leaveService.getMyLeaves(req.user.sub);
  }

  // Manager & HR pending approvals desk (employees get an empty list)
  @Get('approvals')
  async getApprovals(@Request() req) {
    return this.leaveService.getApprovals(req.user.companyId, req.user);
  }

  @Get('company')
  async getAllCompanyLeaves(
    @Request() req,
    @Query('status') status?: LeaveStatus,
  ) {
    return this.leaveService.getAllCompanyLeaves(
      req.user.companyId,
      { status },
      req.user,
    );
  }

  // Alias for company leaves (compatible with /leaves/admin/company)
  @Get('admin/company')
  async getAdminCompanyLeaves(
    @Request() req,
    @Query('status') status?: LeaveStatus,
  ) {
    return this.leaveService.getAllCompanyLeaves(
      req.user.companyId,
      { status },
      req.user,
    );
  }

  @Get('company-balances')
  async getAllCompanyLeaveBalances(@Request() req) {
    return this.leaveService.getAllCompanyLeaveBalances(
      req.user.companyId,
      req.user,
    );
  }

  // ==========================================
  // COMPANY LEAVE REPORT (JSON + CSV)
  // ==========================================

  /** Parse optional month/year query strings with validation. */
  private parseMonthYear(
    month?: string,
    year?: string,
  ): { month?: number; year?: number } {
    const parsed: { month?: number; year?: number } = {};
    if (month !== undefined && month !== '') {
      const m = Number(month);
      if (!Number.isInteger(m) || m < 1 || m > 12) {
        throw new BadRequestException(
          'month must be an integer between 1 and 12',
        );
      }
      parsed.month = m;
    }
    if (year !== undefined && year !== '') {
      const y = Number(year);
      if (!Number.isInteger(y) || y < 2000 || y > 2100) {
        throw new BadRequestException('year must be a valid year');
      }
      parsed.year = y;
    }
    return parsed;
  }

  @Get('report')
  async getCompanyLeaveReport(
    @Request() req,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.leaveService.getCompanyLeaveReport(
      req.user.companyId,
      { sub: req.user.sub, role: req.user.role },
      {
        ...this.parseMonthYear(month, year),
        ...(branchId ? { branchId } : {}),
      },
    );
  }

  @Get('report/csv')
  async getCompanyLeaveReportCsv(
    @Request() req,
    @Res() res: ExpressResponse,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('branchId') branchId?: string,
  ) {
    const csvContent = await this.leaveService.getCompanyLeaveReportCsv(
      req.user.companyId,
      { sub: req.user.sub, role: req.user.role },
      {
        ...this.parseMonthYear(month, year),
        ...(branchId ? { branchId } : {}),
      },
    );
    const y = year && year !== '' ? year : String(new Date().getFullYear());
    const filename = `leave_report_${month ? month.padStart(2, '0') : 'all'}_${y}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csvContent);
  }

  // ==========================================
  // BULK IMPORT: OPENING LEAVE BALANCES
  // ==========================================

  // Frontend parses the Excel file and posts JSON here (no server-side
  // Excel parsing). Guard: OWNER / HR_HEAD (enforced in the service).
  @Post('import-opening')
  async importOpeningBalances(
    @Request() req,
    @Body() dto: ImportOpeningBalancesDto,
  ) {
    return this.leaveService.importOpeningBalances(req.user.companyId, dto, {
      id: req.user.sub,
      role: req.user.role,
    });
  }

  @Get('balance')
  async getBalance(@Request() req) {
    return this.leaveService.getLeaveBalance(req.user.sub, req.user.companyId);
  }

  @Get('my-balance')
  async getMyBalance(@Request() req) {
    return this.leaveService.getMyAllocations(req.user.sub);
  }

  // Employee withdraws / cancels pending or approved future leave
  @Post(':id/withdraw')
  async withdrawLeave(@Request() req, @Param('id') id: string) {
    return this.leaveService.withdrawLeaveRequest(
      req.user.companyId,
      id,
      req.user.sub,
      req.user.role,
    );
  }

  @Patch(':id/status')
  async updateStatus(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateLeaveStatusDto,
  ) {
    return this.leaveService.updateLeaveStatus(
      req.user.companyId,
      id,
      dto.status,
      req.user.role,
      req.user.sub,
      dto.rejectionReason,
    );
  }

  // v3.51.0 — revert an APPROVED leave back to PENDING or REJECTED
  // (management-only; balance reversal + audit + notifications in service).
  @Post(':id/revert')
  async revertLeave(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: RevertLeaveDto,
  ) {
    return this.leaveService.revertApprovedLeave(
      req.user.companyId,
      id,
      req.user.sub,
      req.user.role,
      dto.targetStatus,
      dto.reason,
    );
  }

  // HR manual balance adjustment / comp-off credit
  @Post('adjust-balance')
  @RequirePermissions('leave.manage')
  async adjustBalance(@Request() req, @Body() dto: AdjustLeaveBalanceDto) {
    return this.leaveService.adjustLeaveBalance(
      req.user.companyId,
      dto,
      req.user.sub,
    );
  }

  // HR/Admin: Run year-end carry-forward and balance expiration
  @Post('process-carry-forward')
  @RequirePermissions('leave.manage')
  async processCarryForward(
    @Request() req,
    @Body('fromYear', ParseIntPipe) fromYear: number,
    @Body('toYear', ParseIntPipe) toYear: number,
  ) {
    return this.leaveService.processYearEndCarryForward(
      req.user.companyId,
      fromYear,
      toYear,
      req.user.sub,
    );
  }

  @Get('holidays')
  async getHolidays(@Request() req, @Query('branchId') branchId?: string) {
    return this.leaveService.getHolidays(req.user.companyId, branchId, req.user.sub);
  }

  @Post('holidays')
  @RequirePermissions('leave.manage')
  async addHoliday(@Request() req, @Body() body: any) {
    return this.leaveService.addHoliday(req.user.companyId, body, req.user.sub);
  }

  @Put('holidays/:id')
  @RequirePermissions('leave.manage')
  async updateHoliday(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.leaveService.updateHoliday(req.user.companyId, id, body, req.user.sub);
  }

  @Post('holidays/import')
  @RequirePermissions('leave.manage')
  async importHolidays(@Request() req, @Body() body: any) {
    return this.leaveService.importHolidays(req.user.companyId, body.rows, req.user.sub);
  }

  @Post('holidays/copy')
  @RequirePermissions('leave.manage')
  async copyHolidays(@Request() req, @Body() body: any) {
    return this.leaveService.copyHolidays(req.user.companyId, body, req.user.sub);
  }

  @Delete('holidays/:id')
  @RequirePermissions('leave.manage')
  async removeHoliday(@Request() req, @Param('id') id: string) {
    return this.leaveService.removeHoliday(
      req.user.companyId,
      id,
      req.user.sub,
    );
  }

  // ==========================================
  // LEAVE POLICY MANAGEMENT
  // ==========================================
  @Post('policy')
  @RequirePermissions('leave.manage')
  async createPolicy(@Request() req, @Body() dto: CreateLeavePolicyDto) {
    return this.leaveService.createLeavePolicy(req.user.companyId, dto);
  }

  @Get('policy')
  async getPolicies(@Request() req) {
    return this.leaveService.getCompanyPolicies(req.user.companyId);
  }

  @Patch('policy/:id')
  @RequirePermissions('leave.manage')
  async updatePolicy(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: UpdateLeavePolicyDto,
  ) {
    return this.leaveService.updateLeavePolicy(req.user.companyId, id, dto);
  }

  @Delete('policy/:id')
  @RequirePermissions('leave.manage')
  async deletePolicy(@Request() req, @Param('id') id: string) {
    return this.leaveService.deleteLeavePolicy(req.user.companyId, id);
  }
}
