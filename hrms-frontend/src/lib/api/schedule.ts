/**
 * v3.41.0 — Schedules / shifts / roster API client.
 *
 * The pages used to call /schedules/* with raw axios calls; this client
 * gathers shift CRUD, the new shift templates (named weekly patterns),
 * copy-week and the roster helpers in one typed place.
 */
import api from "../api";

export interface ShiftTemplateSlot {
  weekday: number; // 0 = Monday … 6 = Sunday
  shiftId?: string | null;
  isDayOff?: boolean;
}

export const scheduleApi = {
  // ── Shifts (now with supervisor + responsibilities + advanced fields) ──
  getShifts: async (): Promise<any[]> => {
    const res = await api.get("/schedules/shifts");
    return res.data;
  },
  createShift: async (data: {
    name: string;
    startTime: string;
    endTime: string;
    isNightShift?: boolean;
    allowMultiPunch?: boolean;
    isSplitShift?: boolean;
    // v3.41.0 — advanced template fields
    supervisorId?: string | null;
    supervisorResponsibilities?: string[];
    colorCode?: string | null;
    gracePeriodMinutes?: number | null;
    breakMinutes?: number | null;
    overtimeAfterMinutes?: number | null;
    isActive?: boolean;
  }): Promise<any> => {
    const res = await api.post("/schedules/shifts", data);
    return res.data;
  },
  updateShift: async (id: string, data: any): Promise<any> => {
    const res = await api.patch(`/schedules/shifts/${id}`, data);
    return res.data;
  },
  deleteShift: async (id: string): Promise<any> => {
    const res = await api.delete(`/schedules/shifts/${id}`);
    return res.data;
  },

  // ── Shift templates (named weekly patterns) ──
  getTemplates: async (): Promise<any[]> => {
    const res = await api.get("/schedules/templates");
    return res.data;
  },
  createTemplate: async (data: {
    name: string;
    description?: string;
    slots: ShiftTemplateSlot[];
  }): Promise<any> => {
    const res = await api.post("/schedules/templates", data);
    return res.data;
  },
  updateTemplate: async (
    id: string,
    data: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
      slots?: ShiftTemplateSlot[];
    },
  ): Promise<any> => {
    const res = await api.patch(`/schedules/templates/${id}`, data);
    return res.data;
  },
  deleteTemplate: async (id: string): Promise<any> => {
    const res = await api.delete(`/schedules/templates/${id}`);
    return res.data;
  },
  applyTemplate: async (
    id: string,
    data: {
      employeeIds: string[];
      startDate: string;
      weeks: number;
      overwriteExisting?: boolean;
    },
  ): Promise<any> => {
    const res = await api.post(`/schedules/templates/${id}/apply`, data);
    return res.data;
  },

  // ── Roster helpers ──
  copyWeek: async (data: {
    fromWeekStart: string;
    toWeekStart: string;
    employeeIds?: string[];
    overwriteExisting?: boolean;
  }): Promise<any> => {
    const res = await api.post("/schedules/copy-week", data);
    return res.data;
  },

  // ── v3.51.0 — department-wide bulk assign ────────────────────────────────
  // POST /schedules/bulk-assign-department — the backend resolves every ACTIVE
  // employee of the department (manager-scope enforced), so the frontend does
  // not have to send a full employeeIds list.
  bulkAssignDepartment: async (data: {
    departmentId: string;
    shiftId?: string;
    isDayOff?: boolean;
    startDate: string;
    endDate: string;
    daysOfWeek?: number[];
    overwrite?: boolean;
  }): Promise<any> => {
    const res = await api.post("/schedules/bulk-assign-department", data);
    return res.data;
  },
};
