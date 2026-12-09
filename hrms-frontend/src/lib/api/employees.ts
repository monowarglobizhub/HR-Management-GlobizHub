import api from "../api";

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

  bulkImport: async (employees: any[]) => {
    const res = await api.post("/employees/bulk-import", { employees });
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

