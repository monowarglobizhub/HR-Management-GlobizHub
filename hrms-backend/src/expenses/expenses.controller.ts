import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RequirePlanModule } from '../platform/subscriptions/guards/module-entitlement.guard';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response as ExpressResponse } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { ExpensesService } from './expenses.service';
import {
  CreateExpenseDto,
  ExpenseCommentDto,
  ExpenseRejectDto,
} from './dto/expense.dto';

/**
 * Expense claims — employee submissions with a 4-level approval chain
 * (HR -> Accounts -> Branch Manager -> Management), bill upload, company
 * listing and monthly reports (JSON + CSV).
 */
@Controller('expenses')
@RequirePlanModule('expenses')
@UseGuards(AuthGuard, PermissionsGuard)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  private actor(req: any) {
    return {
      id: req.user.sub,
      role: req.user.role,
      name: req.user.email ?? req.user.sub,
    };
  }

  // Viewer identity for list/report endpoints ({ sub, role } shape)
  private viewer(req: any) {
    return { sub: req.user.sub, role: req.user.role };
  }

  private csvFilename(month?: string, year?: string): string {
    const mm = month ? month.padStart(2, '0') : 'all';
    return `expense_report_${mm}_${year ?? 'all'}.csv`;
  }

  // S-10 parity with document uploads: 10MB limit, bills must be image or PDF
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: (_, file, cb) => {
        if (
          !file.mimetype.match(/^image\/(jpeg|png|webp)|application\/pdf$/i)
        ) {
          return cb(
            new BadRequestException(
              'Only image (JPEG, PNG, WEBP) or PDF bill files are allowed.',
            ),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  uploadBill(@Request() req, @UploadedFile() file?: Express.Multer.File) {
    void req;
    if (!file) {
      throw new BadRequestException('Bill file is required.');
    }
    return this.expenses.uploadBill(file);
  }

  // Submit own expense claim
  @Post()
  create(@Request() req, @Body() dto: CreateExpenseDto) {
    return this.expenses.createClaim(req.user.companyId, req.user.sub, dto);
  }

  // Own claims, newest first
  @Get('my')
  listMine(@Request() req) {
    return this.expenses.listMine(req.user.sub);
  }

  // Claims awaiting the current user's approval level
  @Get('pending')
  listPending(@Request() req) {
    return this.expenses.listPending(req.user.companyId, {
      sub: req.user.sub,
      role: req.user.role,
    });
  }

  // Company-wide monthly report
  @Get('report')
  getReport(
    @Request() req,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.expenses.getReport(req.user.companyId, this.viewer(req), {
      month,
      year,
      branchId,
      status,
    });
  }

  // Company-wide monthly report (CSV attachment, same filters)
  @Get('report/csv')
  async getReportCsv(
    @Request() req,
    @Res() res: ExpressResponse,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    const csvContent = await this.expenses.getReportCsv(
      req.user.companyId,
      this.viewer(req),
      { month, year, branchId, status },
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${this.csvFilename(month, year)}"`,
    );
    return res.status(200).send(csvContent);
  }

  // Company-wide claim list (HR / Management / Managers)
  @Get()
  listCompany(
    @Request() req,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.expenses.listCompany(req.user.companyId, this.viewer(req), {
      month,
      year,
      status,
      branchId,
      employeeId,
    });
  }

  @Post(':id/approve')
  approve(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: ExpenseCommentDto,
  ) {
    return this.expenses.approve(
      req.user.companyId,
      id,
      this.actor(req),
      dto?.comment,
    );
  }

  @Post(':id/reject')
  reject(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: ExpenseRejectDto,
  ) {
    return this.expenses.reject(
      req.user.companyId,
      id,
      this.actor(req),
      dto.comment,
    );
  }

  @Post(':id/reimburse')
  reimburse(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: ExpenseCommentDto,
  ) {
    return this.expenses.reimburse(
      req.user.companyId,
      id,
      this.actor(req),
      dto?.comment,
    );
  }
}
