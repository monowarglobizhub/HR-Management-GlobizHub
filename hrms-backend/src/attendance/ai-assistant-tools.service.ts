import { Injectable, Logger } from '@nestjs/common';
import { AttendanceService } from './attendance.service';

// ==========================================
// AI ASSISTANT TOOL REGISTRY (attendance domain)
// Exposes the late-report / shift-reminder capabilities to the AI assistant
// via a standard function-calling tool definition shape:
//   { name, description, parameters (JSON schema), handler }
// `getToolDefinitions()` returns the schemas to advertise to the LLM and
// `executeTool(name, args, ctx)` dispatches a tool call to its handler.
// ==========================================

export interface AiToolParameterProperty {
  type: 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
  minimum?: number;
  maximum?: number;
  enum?: string[];
}

export interface AiToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, AiToolParameterProperty>;
    required?: string[];
  };
}

/** Identity of the authenticated user on whose behalf the tool runs */
export interface AiToolCallContext {
  employeeId: string;
  companyId: string;
  role: string;
}

export interface AiToolResult {
  success: boolean;
  /** Human-readable answer the assistant can quote directly */
  message?: string;
  data?: any;
}

const LATE_REPORT_ROLES = ['HR_HEAD', 'OWNER', 'SUPER_ADMIN', 'MANAGER'];

@Injectable()
export class AttendanceAiToolsService {
  private readonly logger = new Logger(AttendanceAiToolsService.name);

  constructor(private attendance: AttendanceService) {}

  /** Tool schemas to advertise to the LLM (function-calling tools array). */
  getToolDefinitions(): AiToolDefinition[] {
    return [
      {
        name: 'get_late_report',
        description:
          'Get the company late-arrival report for a specific month: per-employee late counts, total late minutes, habitual latecomers (5+ lates in the month) and individual incidents. Restricted to HR, owner, super admin and manager users.',
        parameters: {
          type: 'object',
          properties: {
            month: {
              type: 'integer',
              description:
                'Calendar month as a number from 1 (January) to 12 (December). Defaults to the current month.',
              minimum: 1,
              maximum: 12,
            },
            year: {
              type: 'integer',
              description:
                '4-digit year, e.g. 2026. Defaults to the current year.',
            },
          },
          required: [],
        },
      },
      {
        name: 'set_shift_reminder',
        description:
          "Set the current user's own shift-start reminder lead time, in minutes before the shift starts (between 5 and 120). Use when the user says things like \"set my shift reminder to 20 minutes\" or \"remind me 10 minutes before my shift\".",
        parameters: {
          type: 'object',
          properties: {
            minutes: {
              type: 'integer',
              description:
                'Minutes before shift start to send the reminder (5 to 120).',
              minimum: 5,
              maximum: 120,
            },
          },
          required: ['minutes'],
        },
      },
      {
        name: 'get_shift_reminder',
        description:
          "Get the current user's own shift-start reminder preference (minutes before the shift starts at which they are reminded).",
        parameters: {
          type: 'object',
          properties: {},
          required: [],
        },
      },
    ];
  }

  /** Dispatch a tool call by name. Never throws — returns a tool result. */
  async executeTool(
    name: string,
    args: Record<string, any>,
    ctx: AiToolCallContext,
  ): Promise<AiToolResult> {
    try {
      switch (name) {
        case 'get_late_report':
          return await this.toolGetLateReport(args, ctx);
        case 'set_shift_reminder':
          return await this.toolSetShiftReminder(args, ctx);
        case 'get_shift_reminder':
          return await this.toolGetShiftReminder(ctx);
        default:
          return {
            success: false,
            message: `Unknown tool "${name}". Available tools: get_late_report, set_shift_reminder, get_shift_reminder.`,
          };
      }
    } catch (err: any) {
      this.logger.error(
        `AI tool "${name}" failed: ${err?.message}`,
      );
      return {
        success: false,
        message: `The tool "${name}" could not be completed: ${err?.message || 'unexpected error'}.`,
      };
    }
  }

  private async toolGetLateReport(
    args: Record<string, any>,
    ctx: AiToolCallContext,
  ): Promise<AiToolResult> {
    if (!LATE_REPORT_ROLES.includes(ctx.role)) {
      return {
        success: false,
        message:
          'You need an HR, manager, owner or super admin role to view the late report.',
      };
    }

    const month =
      args?.month !== undefined && args?.month !== null && args?.month !== ''
        ? Number(args.month)
        : undefined;
    const year =
      args?.year !== undefined && args?.year !== null && args?.year !== ''
        ? Number(args.year)
        : undefined;

    const report = await this.attendance.getLateReport(
      ctx.companyId,
      month,
      year,
    );
    const { summary } = report;
    return {
      success: true,
      message: `Late report for ${String(report.month).padStart(2, '0')}/${report.year}: ${summary.employeesWithLates} employee(s) with lates, ${summary.totalLateIncidents} late incident(s), ${summary.totalLateMinutes} total late minutes, ${summary.habitualCount} habitual latecomer(s).`,
      data: report,
    };
  }

  private async toolSetShiftReminder(
    args: Record<string, any>,
    ctx: AiToolCallContext,
  ): Promise<AiToolResult> {
    const minutes = Number(args?.minutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) {
      return {
        success: false,
        message: 'The reminder must be a whole number of minutes between 5 and 120.',
      };
    }

    const result = await this.attendance.updateShiftReminderPreference(
      ctx.employeeId,
      minutes,
    );
    return {
      success: true,
      message: result.message,
      data: result,
    };
  }

  private async toolGetShiftReminder(
    ctx: AiToolCallContext,
  ): Promise<AiToolResult> {
    const result = await this.attendance.getShiftReminderPreference(
      ctx.employeeId,
    );
    return {
      success: true,
      message: `Your shift reminder is set to ${result.reminderMinutes} minutes before your shift starts.`,
      data: result,
    };
  }
}
