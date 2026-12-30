import api from "../api";

// ==========================================
// BREAKS (start / end + live usage counters)
// Backend contract: GET /attendance/my-stats returns a `break` block with
// used vs. allowance minutes per period and `effectiveWorkedSeconds`
// (clock-in → now minus closed + open break seconds).
// ==========================================

/** Break usage counters — same shape in my-stats, break-start and break-end. */
export interface AttendanceBreakUsage {
  onBreak: boolean;
  breakStartedAt: string | null;
  todayBreakMinutes: number;
  /** null = no cap for this period */
  todayBreakAllowanceMinutes: number | null;
  weekBreakMinutes: number;
  weekBreakAllowanceMinutes: number | null;
  monthBreakMinutes: number;
  monthBreakAllowanceMinutes: number | null;
  /** clock-in → now minus closed + open break seconds */
  effectiveWorkedSeconds: number;
}

/** GET /attendance/my-stats response (v3.19.0 + break block). */
export interface MyAttendanceStats {
  checkInTime?: string | null;
  checkOutTime?: string | null;
  allowMultiPunch?: boolean;
  break?: AttendanceBreakUsage;
  // Field / deputation attendance extras
  isFieldStaff?: boolean;
  activePlacements?: Array<{
    id: string;
    clientName: string;
    clientAddress?: string | null;
    roleAtClient?: string | null;
  }>;
  todayFieldApprovalStatus?: string | null;
  todayDeputationPoint?: string | null;
  // Legacy/extra fields (todayStatus, presentDays, ...) — permissive on purpose
  [key: string]: any;
}

/** POST /attendance/break-start response (v3.44.0 adds movement verdict). */
export interface StartBreakResponse {
  breakId: string;
  startedAt: string;
  /** e.g. "Daily break allowance exceeded" — set when breakEnforcement === "WARN" */
  warning?: string;
  /** v3.44.0 — set when the break began beyond the movement radius */
  movementNotice?: string | null;
  outsideGeofence?: boolean;
  distanceMeters?: number | null;
  usage: AttendanceBreakUsage;
}

/** POST /attendance/break-end response (v3.44.0 adds the return distance). */
export interface EndBreakResponse {
  minutes: number;
  totalBreakMinutes: number;
  distanceMeters?: number | null;
  warning?: string;
}

/**
 * Shared implementation for the monthly attendance Excel workbook
 * (GET /attendance/report-xlsx). Blob response — callers download `res.data`
 * as `Attendance-<Month>-<Year>.xlsx`. `branchId` narrows to one branch.
 */
const getAttendanceReportXlsx = async (
  month: number,
  year: number,
  branchId?: string,
  employeeIds?: string[] // v3.23.1 — bulk "export selected" from the register
) => {
  const res = await api.get("/attendance/report-xlsx", {
    params: {
      month,
      year,
      ...(branchId ? { branchId } : {}),
      ...(employeeIds?.length ? { employeeIds: employeeIds.join(",") } : {}),
    },
    responseType: "blob",
  });
  return res;
};

export const attendanceApi = {
  getMyStats: async (): Promise<MyAttendanceStats> => {
    const res = await api.get("/attendance/my-stats");
    return res.data;
  },

  startBreak: async (
    note?: string,
    data?: {
      latitude?: number | null;
      longitude?: number | null;
      breakType?: string;
    },
  ): Promise<StartBreakResponse> => {
    // v3.23.1 — carry the break type label ("Tea break", …) into the record
    // v3.44.0 — carry device GPS + the TEA/LUNCH/PERSONAL enum for the
    // movement geofence report.
    const payload: Record<string, unknown> = {};
    if (note) payload.note = note;
    if (data?.breakType) payload.breakType = data.breakType;
    if (data?.latitude != null) payload.latitude = data.latitude;
    if (data?.longitude != null) payload.longitude = data.longitude;
    const res = await api.post(
      "/attendance/break-start",
      Object.keys(payload).length ? payload : undefined,
    );
    return res.data;
  },

  endBreak: async (data?: {
    latitude?: number | null;
    longitude?: number | null;
  }): Promise<EndBreakResponse> => {
    const res = await api.post(
      "/attendance/break-end",
      data && data.latitude != null && data.longitude != null
        ? { latitude: data.latitude, longitude: data.longitude }
        : undefined,
    );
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

  // v3.40.6 — answer "continue overtime" on the shift-end prompt so the
  // 10-minute auto shift-end does not fire.
  acknowledgeOvertime: async () => {
    const res = await api.post("/attendance/overtime/acknowledge");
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
    branchId?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await api.get("/attendance/records", { params });
    return res.data;
  },

  // ==========================================
  // SHIFT ↔ ATTENDANCE CROSS-LINKS (CEO requirement: shifts & attendance
  // correlate) — live roster totals + per-shift attendance summary + the
  // per-day intensity series used by the attendance insight strip.
  // ==========================================

  /** Live "On Shift Now" roster from the schedules module. */
  getOnShiftNow: async () => {
    const res = await api.get("/schedules/on-shift-now");
    return res.data;
  },

  /** Per-shift attendance summary for a date (defaults to tenant today). */
  getShiftAttendanceSummary: async (params?: { date?: string }) => {
    const res = await api.get("/schedules/attendance-summary", { params });
    return res.data;
  },

  /** Working-intensity per-day series (scope: company | self). */
  getWorkingIntensity: async (params?: {
    scope?: string;
    days?: number;
    branchId?: string;
  }) => {
    const res = await api.get("/attendance/intensity", { params });
    return res.data;
  },

  exportAttendanceCsv: async (params?: {
    date?: string;
    departmentId?: string;
    branchId?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await api.get("/attendance/export", {
      params,
      responseType: "blob",
    });
    return res.data;
  },

  // ==========================================
  // ATTENDANCE DETAIL REPORT (monthly, per-day punches with clock-in/out) —
  // Reports → Attendance detail tab (CEO req, Dec 2026: the report view must
  // show clock in / clock out and every punch detail).
  // ==========================================
  getDetailReport: async (params?: {
    month?: number;
    year?: number;
    branchId?: string;
    departmentId?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await api.get("/attendance/detail-report", { params });
    return res.data;
  },

  exportDetailReportCsv: async (params?: {
    month?: number;
    year?: number;
    branchId?: string;
    departmentId?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await api.get("/attendance/detail-report/csv", {
      params,
      responseType: "blob",
    });
    return res.data;
  },

  /**
   * Monthly attendance workbook (Excel) — GET /attendance/report-xlsx.
   * Returns the full Axios response so callers can stream `res.data` as a
   * Blob download (filename: Attendance-<Month>-<Year>.xlsx).
   */
  getReportXlsx: getAttendanceReportXlsx,

  // v3.18.0: Monthly late-coming summary (admin) — GET /attendance/late-summary
  // ?month=&year= → [{ employeeId, employeeName, employeeCode, lateDays,
  // totalLateMinutes, worstLateMinutes }]
  getLateSummary: async (month: number, year: number) => {
    const res = await api.get("/attendance/late-summary", {
      params: { month, year },
    });
    return res.data;
  },

  // ==========================================
  // FIELD / DEPUTATION ATTENDANCE APPROVALS
  // Field punches (field staff / outsource deputation placements) only count
  // as present after an HR Head or the employee's Department Head accepts
  // them.
  // ==========================================

  /** List field attendance punches by approval status (default PENDING). */
  getFieldApprovals: async (params?: { status?: string }) => {
    const res = await api.get("/attendance/field-approvals", { params });
    return res.data;
  },

  /** Approve or reject a field attendance punch. */
  reviewFieldApproval: async (data: {
    attendanceId: string;
    decision: "APPROVED" | "REJECTED";
    notes?: string;
  }) => {
    const res = await api.post("/attendance/field-approvals/approve", data);
    return res.data;
  },

  // ==========================================
  // v3.44.0 — BREAK & MOVEMENT REPORT (management)
  // ==========================================

  /** Monthly break & movement report (per break + per-employee summary). */
  getBreakReport: async (params?: {
    month?: number;
    year?: number;
    branchId?: string;
    departmentId?: string;
    employeeId?: string;
  }) => {
    const res = await api.get("/attendance/breaks/report", { params });
    return res.data;
  },

  /** CSV of the break & movement report (blob download). */
  exportBreakReportCsv: async (params?: {
    month?: number;
    year?: number;
    branchId?: string;
    departmentId?: string;
    employeeId?: string;
  }) => {
    const res = await api.get("/attendance/breaks/report/csv", {
      params,
      responseType: "blob",
    });
    return res.data;
  },

  // ==========================================
  // v3.44.0 — FACE ID / BIOMETRIC ATTENDANCE
  // ==========================================

  /** Enroll (self) or enroll-for (HR) with 1–5 descriptor samples. */
  faceEnroll: async (data: {
    descriptors: number[][];
    photoUrl?: string;
    employeeId?: string;
  }) => {
    const res = await api.post("/attendance/face/enroll", data);
    return res.data;
  },

  /** Face enrollment status of the logged-in user. */
  faceStatus: async (): Promise<FaceIdStatus> => {
    const res = await api.get("/attendance/face/status");
    return res.data;
  },

  /** Remove the logged-in user's own face enrollment. */
  faceRemove: async () => {
    const res = await api.delete("/attendance/face/enroll");
    return res.data;
  },

  /** Admin roster: who has enrolled. */
  faceEnrollments: async () => {
    const res = await api.get("/attendance/face/enrollments");
    return res.data as FaceEnrollmentRow[];
  },

  /** Kiosk punch: match the live descriptor, clock the matched employee. */
  faceClock: async (data: {
    descriptor: number[];
    latitude?: number | null;
    longitude?: number | null;
    wifiSsid?: string;
    branchId?: string;
  }): Promise<FaceClockResponse> => {
    const res = await api.post("/attendance/face/clock", data);
    return res.data;
  },
};

// ---- v3.44.0 Face ID contract types ----
export interface FaceIdStatus {
  faceIdEnabled: boolean;
  maxDistance: number;
  enrolled: boolean;
  enrolledAt: string | null;
  photoUrl: string | null;
}

export interface FaceEnrollmentRow {
  employeeId: string;
  employeeName: string;
  employeeCode: string | null;
  photoUrl: string | null;
  department: string | null;
  branch: string | null;
  enrolled: boolean;
  enrolledAt: string | null;
}

export interface FaceClockResponse {
  matched: true;
  action: "CLOCK_IN" | "CLOCK_OUT";
  confidence: number;
  employee: {
    id: string;
    name: string;
    code: string | null;
    photoUrl: string | null;
  };
  time: string;
  message: string;
  data: any;
}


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
  // v3.42.3 — bulk re-issue: void stuck clocks for ALL active employees or a
  // selected set (one call, per-employee results).
  reissueClockBulk: async (payload: {
    employeeIds?: string[];
    all?: boolean;
    date?: string;
    reason: string;
  }) => {
    const res = await api.post("/attendance/admin/reissue-clock-bulk", payload);
    return res.data;
  },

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

  /** Monthly attendance workbook (Excel) — Payroll Console header download */
  getReportXlsx: getAttendanceReportXlsx,

  /** Bulk import historical attendance rows (v3.49.0 column/row mapping UI) */
  importAttendance: async (
    rows: Array<{
      employeeCode?: string;
      email?: string;
      date: string;
      checkInTime?: string;
      checkOutTime?: string;
      status?: string;
      notes?: string;
    }>
  ) => {
    const res = await api.post("/attendance/import", { rows });
    return res.data as {
      imported: number;
      updated: number;
      failed: number;
      total: number;
      errors: Array<{ row: number; message: string }>;
    };
  },
};
