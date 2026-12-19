import api from "../api";

// v3.22: shared blob-download helper for the employee import/export endpoints.
// Reads the attachment filename from Content-Disposition (falling back to the
// supplied name) and triggers a browser download. Reused by the employees page
// export buttons and the bulk-import modal's template download.
export function downloadEmployeeBlob(
  res: { data: Blob; headers: unknown },
  fallbackFilename: string,
): void {
  const headers = (res.headers ?? {}) as Record<string, unknown>;
  const disposition = String(headers["content-disposition"] ?? "");
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const filename = match?.[1] || fallbackFilename;
  const url = URL.createObjectURL(res.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = decodeURIComponent(filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const employeesApi = {
  getAll: async (params?: any) => {
    const res = await api.get("/employees", { params });
    return res.data;
  },

  getById: async (employeeId: string) => {
    const res = await api.get(`/employees/${employeeId}`);
    return res.data;
  },

  update: async (employeeId: string, data: any) => {
    const res = await api.patch(`/employees/${employeeId}`, data);
    return res.data;
  },

  // v3.39.0 — bulk deactivation from the directory multi-select. Disables
  // the Employee + unified User login (reversible); the backend skips
  // self-deactivation and Owner targets with a per-item reason.
  bulkDeactivate: async (employeeIds: string[]) => {
    const res = await api.post("/employees/bulk-deactivate", { employeeIds });
    return res.data;
  },

  // v3.42.1 — bulk RE-activation: restores login access blocked by a bulk
  // deactivation (Employee + unified User). Mirror of bulkDeactivate.
  bulkActivate: async (employeeIds: string[]) => {
    const res = await api.post("/employees/bulk-activate", { employeeIds });
    return res.data;
  },

  invite: async (data: any) => {
    const res = await api.post("/employees/invite", data);
    return res.data;
  },

  // Admin-issued login for staff WITHOUT an email (e.g. security guards).
  // POST /employees/direct — creates an ACTIVE employee with email null and
  // no invite; response includes `generatedPassword` only when the admin did
  // not provide one (show it once). branchId assigns the employee's branch
  // directly (branch is the root org unit); when omitted along with a
  // departmentId the backend inherits the department's branch.
  createDirect: async (data: {
    firstName: string;
    lastName: string;
    phone?: string;
    role?: string;
    branchId?: string | null;
    departmentId?: string | null;
    designationId?: string | null;
    reportingManagerId?: string | null;
    employeeCode?: string;
    loginUsername?: string;
    password?: string;
  }) => {
    const res = await api.post("/employees/direct", data);
    return res.data;
  },

  // Login access management (username / password for no-email staff).
  getLoginAccess: async (employeeId: string) => {
    const res = await api.get(`/employees/${employeeId}/login-access`);
    return res.data;
  },

  updateLoginAccess: async (
    employeeId: string,
    data: { loginUsername?: string; password?: string; autoGenerate?: boolean }
  ) => {
    const res = await api.put(`/employees/${employeeId}/login-access`, data);
    return res.data;
  },

  // v3.37.0 — WhatsApp reset-link sharing: HR/Admin generate a one-time
  // password reset link (with expiry) to share with staff who have no email.
  whatsappResetLink: async (employeeId: string, expiresInMinutes?: number) => {
    const res = await api.post(`/employees/${employeeId}/whatsapp-reset-link`, {
      expiresInMinutes,
    });
    return res.data;
  },

  // v3.22: bulk import rows carry the optional enrichment columns parsed from
  // the import template (branch is the branch NAME as written in the file; the
  // backend matches it case-insensitively). joiningDate is an ISO yyyy-mm-dd
  // string produced by the frontend parser.
  bulkImport: async (
    employees: Array<{
      firstName?: string;
      lastName?: string;
      email: string;
      phone?: string;
      department?: string;
      designation?: string;
      role?: string;
      employeeCode?: string;
      branch?: string;
      joiningDate?: string;
      employmentType?: string;
      gender?: string;
    }>
  ) => {
    const res = await api.post("/employees/bulk-import", { employees });
    return res.data as {
      success: boolean;
      totalProcessed: number;
      importedCount: number;
      skippedCount: number;
      imported: Array<{
        id: string;
        email: string;
        name: string;
        warnings?: string[];
      }>;
      skipped: Array<{ email: string; reason: string }>;
    };
  },

  // v3.22: standardized import template (.xlsx with "Employees" + "Instructions"
  // sheets) — returns the raw axios response so callers can read the
  // Content-Disposition filename.
  downloadImportTemplate: async () => {
    const res = await api.get("/employees/import-template", {
      responseType: "blob",
    });
    return res;
  },

  // v3.22: company-wide employee export. branchId "all" → "All Employees"
  // sheet plus one sheet per branch; a branch uuid → that branch only.
  // format "xlsx" → workbook, "csv" → single flat file. Returns the raw axios
  // response (Blob data + headers).
  exportEmployees: async (branchId: string, format: "xlsx" | "csv") => {
    const res = await api.get("/employees/export", {
      params: { branchId, format },
      responseType: "blob",
    });
    return res;
  },

  // v3.40.1 - bulk "assign a department" from the directory multi-select
  // v3.40.5 — HR branch jurisdiction (empty branchIds = company-wide)
  getHrBranchAccess: async (employeeId: string): Promise<any> => {
    const res = await api.get(`/employees/${employeeId}/hr-branch-access`);
    return res.data;
  },

  setHrBranchAccess: async (employeeId: string, branchIds: string[]): Promise<any> => {
    const res = await api.put(`/employees/${employeeId}/hr-branch-access`, {
      branchIds,
    });
    return res.data;
  },

  bulkAssignDepartment: async (
    employeeIds: string[],
    departmentId: string | null,
  ) => {
    const res = await api.post(`/employees/bulk-assign-department`, {
      employeeIds,
      departmentId,
    });
    return res.data;
  },
  resendInvite: async (employeeId: string) => {
    const res = await api.post(`/employees/${employeeId}/resend-invite`);
    return res.data;
  },

  delete: async (employeeId: string) => {
    const res = await api.delete(`/employees/${employeeId}`);
    return res.data;
  },

  // v3.16.0: self-service profile photo upload — POST /employees/me/photo
  // (multipart, field "file"). Backend stores the image and returns { photoUrl }.
  uploadPhoto: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await api.post("/employees/me/photo", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data as { photoUrl?: string };
  },
  // v3.32.1 — admins/HR can set a photo for ANY employee of their org
  // (the self-service endpoint above only works for the logged-in user).
  uploadPhotoFor: async (employeeId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await api.post(`/employees/${employeeId}/photo`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data as { photoUrl?: string };
  },

  // Skills
  addSkill: async (employeeId: string, data: any) => {
    const res = await api.post(`/employees/${employeeId}/skills`, data);
    return res.data;
  },

  removeSkill: async (employeeId: string, skillId: string) => {
    const res = await api.delete(`/employees/${employeeId}/skills/${skillId}`);
    return res.data;
  },

  // Emergency Contacts
  addEmergencyContact: async (employeeId: string, data: any) => {
    const res = await api.post(`/employees/${employeeId}/emergency-contacts`, data);
    return res.data;
  },

  removeEmergencyContact: async (employeeId: string, contactId: string) => {
    const res = await api.delete(`/employees/${employeeId}/emergency-contacts/${contactId}`);
    return res.data;
  },

  // History & Exit
  removeHistory: async (employeeId: string, historyId: string) => {
    const res = await api.delete(`/employees/${employeeId}/history/${historyId}`);
    return res.data;
  },

  processExit: async (employeeId: string, data: any) => {
    const res = await api.post(`/employees/${employeeId}/exit`, data);
    return res.data;
  },

  // v3.9.8: optional branchId — the navbar branch selector re-scopes the chart
  getOrgChart: async (branchId?: string) => {
    const res = await api.get("/employees/org-chart", {
      params: branchId && branchId !== "all" ? { branchId } : undefined,
    });
    return res.data;
  },
};

