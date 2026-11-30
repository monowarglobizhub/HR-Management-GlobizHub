import api from "../api";

export const attendanceApi = {
  getMyStats: async () => {
    const res = await api.get("/attendance/my-stats");
    return res.data;
  },

  getMyHistory: async (params?: any) => {
    const res = await api.get("/attendance/my-history", { params });
    return res.data;
  },

  clockIn: async (data?: any) => {
    const res = await api.post("/attendance/clock-in", data);
    return res.data;
  },

  clockOut: async (data?: any) => {
    const res = await api.post("/attendance/clock-out", data);
    return res.data;
  },

  getApprovals: async (params?: any) => {
    const res = await api.get("/attendance/approvals", { params });
    return res.data;
  },

  approveCorrection: async (id: string, data: any) => {
    const res = await api.patch(`/attendance/approvals/${id}`, data);
    return res.data;
  },

  requestCorrection: async (data: {
    date: string;
    requestedCheckIn?: string;
    requestedCheckOut?: string;
    reason: string;
  }) => {
    const res = await api.post("/attendance/corrections", data);
    return res.data;
  },

  getCompanyRecords: async (params?: {
    date?: string;
    departmentId?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await api.get("/attendance/records", { params });
    return res.data;
  },

  exportAttendanceCsv: async (params?: {
    date?: string;
    departmentId?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await api.get("/attendance/export", {
      params,
      responseType: "blob",
    });
    return res.data;
  },
};


// ==========================================
// ADMIN MANUAL ATTENDANCE / RE-ISSUE CLOCK
// ==========================================

export const adminAttendanceApi = {
  /** Create or fully set one employee's attendance for one date */
  setAttendance: async (payload: {
    employeeId: string;
    date: string;
    checkInTime?: string;
    checkOutTime?: string;
    status?: string;
    reason: string;
  }) => {
    const res = await api.post("/attendance/admin/manual", payload);
    return res.data;
  },

  /** Edit an existing attendance record by id */
  updateAttendance: async (
    id: string,
    payload: {
      checkInTime?: string;
      checkOutTime?: string;
      status?: string;
      reason: string;
    }
  ) => {
    const res = await api.patch(`/attendance/admin/records/${id}`, payload);
    return res.data;
  },

  /** Void an employee's clock for one day so they can clock in again */
  reissueClock: async (payload: {
    employeeId: string;
    date?: string;
    reason: string;
  }) => {
    const res = await api.post("/attendance/admin/reissue-clock", payload);
    return res.data;
  },

  /** Correction audit trail for one employee */
  auditTrail: async (employeeId: string) => {
    const res = await api.get(`/attendance/admin/audit/${employeeId}`);
    return res.data;
  },
};
