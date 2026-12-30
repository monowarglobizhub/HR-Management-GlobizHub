import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { ApprovalWorkflowsService } from './approval-workflows.service';

/**
 * v3.30.0 — Power hierarchy + tenant-configurable approval chains.
 * Admin ranks the org's power bands (0 = top), then builds approval
 * hierarchies per event (leave, expenses) scoped company/branch/department/
 * role/designation-wise. The most specific active scope wins.
 */
@Controller('approval-hierarchy')
@UseGuards(AuthGuard)
export class ApprovalWorkflowsController {
  constructor(private readonly svc: ApprovalWorkflowsService) {}

  private assertAdmin(req: any) {
    if (!['SUPER_ADMIN', 'OWNER', 'HR_HEAD'].includes(req.user.role)) {
      throw new ForbiddenException('Only Admin / HR can manage approval hierarchies');
    }
  }

  // ── Power ranks (visual hierarchy) ──────────────────────────────────────
  @Get('power-ranks')
  async getPowerRanks(@Request() req) {
    return this.svc.getPowerRanks(req.user.companyId);
  }

  @Put('power-ranks')
  async putPowerRanks(@Request() req, @Body() body: { ranks: Array<{ rank: number; label: string; roleKeys: string[] }> }) {
    this.assertAdmin(req);
    return this.svc.replacePowerRanks(req.user.companyId, body?.ranks || []);
  }

  // ── Workflows ───────────────────────────────────────────────────────────
  @Get('workflows')
  async list(@Request() req, @Param() params: any) {
    this.assertAdmin(req);
    return this.svc.list(req.user.companyId);
  }

  @Get('workflows/:id')
  async get(@Request() req, @Param('id') id: string) {
    this.assertAdmin(req);
    return this.svc.get(req.user.companyId, id);
  }

  @Post('workflows')
  async create(
    @Request() req,
    @Body()
    body: {
      name: string;
      eventType: string;
      scopeType?: string;
      scopeId?: string | null;
      steps: Array<{ level: number; label: string; approverType: string; approverValue?: string | null; isFinal?: boolean }>;
    },
  ) {
    this.assertAdmin(req);
    return this.svc.create(req.user.companyId, body);
  }

  @Put('workflows/:id')
  async update(
    @Request() req,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      scopeType?: string;
      scopeId?: string | null;
      isActive?: boolean;
      steps?: Array<{ level: number; label: string; approverType: string; approverValue?: string | null; isFinal?: boolean }>;
    },
  ) {
    this.assertAdmin(req);
    return this.svc.update(req.user.companyId, id, body);
  }

  @Delete('workflows/:id')
  async remove(@Request() req, @Param('id') id: string) {
    this.assertAdmin(req);
    return this.svc.remove(req.user.companyId, id);
  }

  /** Dry-run: preview the resolved chain for a given employee. */
  @Post('preview')
  async preview(
    @Request() req,
    @Body() body: {
      eventType: string;
      employeeId?: string;
      // v3.42.0 — simulate "what if the request came from THIS branch/dept"
      branchId?: string | null;
      departmentId?: string | null;
    },
  ) {
    this.assertAdmin(req);
    return this.svc.previewChain(req.user.companyId, body?.eventType, body?.employeeId, {
      branchId: body?.branchId,
      departmentId: body?.departmentId,
    });
  }

  /** Pickers for the builder (branches, departments, roles, designations, users, power ranks). */
  @Get('pickers')
  async pickers(@Request() req) {
    this.assertAdmin(req);
    return this.svc.getPickers(req.user.companyId);
  }
}
