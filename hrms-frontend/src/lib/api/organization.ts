import api from "../api";

export interface Branch {
  id: string;
  name: string;
  address?: string;
  country?: string | null;
  state?: string | null;
  city?: string | null;
  // Branch-wise attendance geofence
  latitude?: number | null;
  longitude?: number | null;
  allowedRadiusMeters?: number | null;
  clockOutRadiusEnforced?: boolean | null;
  breakMovementEnabled?: boolean | null;
  breakMovementRadiusMeters?: number | null;
  payslipTemplate?: string | null;
  payslipAddressMode?: string | null;
  payslipSignatoryName?: string | null;
  payslipSignatoryDesignation?: string | null;
  payslipSignatureUrl?: string | null;
  isHeadquarters?: boolean;
  headEmployeeId?: string | null;
  headEmployee?: { id: string; firstName: string; lastName: string; email: string } | null;
  // v3.41.0 — per-branch HR head
  hrHeadEmployeeId?: string | null;
  hrHead?: { id: string; firstName: string; lastName: string; email: string } | null;
  _count?: { departments: number; employees?: number };
  // v3.24.0 — statutory/contact + per-branch employee ID template
  gstNumber?: string | null;
  panNumber?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  employeeIdFormat?: string | null;
  employeeIdPrefix?: string | null;
  employeeIdDigits?: number | null;
  wifiSsids?: string[];
  officeIpAddress?: string | null;
  isIpRestrictionOn?: boolean | null;
  // v3.24.0 — HQ-inherited effective settings (computed server-side)
  effective?: {
    latitude?: number | null;
    longitude?: number | null;
    allowedRadiusMeters?: number | null;
    wifiSsids: string[];
    officeIpAddress?: string | null;
    isIpRestrictionOn?: boolean;
    employeeIdFormat?: string | null;
    employeeIdPrefix?: string | null;
    employeeIdDigits?: number | null;
  };
}

export interface Department {
  id: string;
  name: string;
  branchId?: string;
  branch?: Branch;
  // v3.40.1/v3.41.0 — department head + per-branch heads + member count
  headId?: string | null;
  head?: { id: string; firstName: string; lastName: string } | null;
  branchHeads?: {
    branchId: string;
    branch?: { id: string; name: string } | null;
    head: { id: string; firstName: string; lastName: string } | null;
  }[];
  _count?: { employees: number };
}

export interface Role {
  id: string;
  name: string;
  departmentId?: string;
  department?: Department;
}

export const organizationApi = {
  // Branches
  getBranches: async (): Promise<Branch[]> => {
    const res = await api.get("/organization/branches");
    return res.data;
  },

  // v3.41.0 — full reporting hierarchy (branch → departments → heads/members)
  getHierarchy: async (): Promise<any> => {
    const res = await api.get("/organization/hierarchy");
    return res.data;
  },
  // v3.25.0 — setup checklist counts for the getting-started guide
  getSetupProgress: async () => {
    const res = await api.get("/organization/setup-progress");
    return res.data;
  },
  createBranch: async (data: {
    name: string;
    city?: string | null;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
    allowedRadiusMeters?: number | null;
    clockOutRadiusEnforced?: boolean | null;
    breakMovementEnabled?: boolean | null;
    breakMovementRadiusMeters?: number | null;
    isHeadquarters?: boolean;
    headEmployeeId?: string | null;
    // v3.41.0 — per-branch HR head
    hrHeadEmployeeId?: string | null;
    // v3.9.9: per-branch attendance network policy
    wifiSsids?: string[];
    officeIpAddress?: string | null;
    isIpRestrictionOn?: boolean;
    // v3.24.0 — statutory/contact + per-branch employee ID template
    gstNumber?: string | null;
    panNumber?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    employeeIdPrefix?: string | null;
    employeeIdDigits?: number | null;
  }): Promise<Branch> => {
    const res = await api.post("/organization/branches", data);
    return res.data;
  },
  updateBranch: async (
    id: string,
    data: {
      name?: string;
      address?: string;
      latitude?: number | null;
      longitude?: number | null;
      allowedRadiusMeters?: number | null;
      clockOutRadiusEnforced?: boolean | null;
      breakMovementEnabled?: boolean | null;
      breakMovementRadiusMeters?: number | null;
      payslipTemplate?: string | null;
      payslipAddressMode?: string | null;
      payslipSignatoryName?: string | null;
      payslipSignatoryDesignation?: string | null;
      payslipSignatureUrl?: string | null;
      isHeadquarters?: boolean;
      headEmployeeId?: string | null;
      // v3.41.0 — per-branch HR head
      hrHeadEmployeeId?: string | null;
      wifiSsids?: string[];
      officeIpAddress?: string | null;
      isIpRestrictionOn?: boolean;
      // v3.24.0 — statutory/contact + per-branch employee ID template
      gstNumber?: string | null;
      panNumber?: string | null;
      contactPhone?: string | null;
      contactEmail?: string | null;
      employeeIdPrefix?: string | null;
      employeeIdDigits?: number | null;
    }
  ): Promise<Branch> => {
    const res = await api.patch(`/organization/branches/${id}`, data);
    return res.data;
  },
  deleteBranch: async (id: string): Promise<any> => {
    const res = await api.delete(`/organization/branches/${id}`);
    return res.data;
  },

  // Departments
  getDepartments: async (): Promise<Department[]> => {
    const res = await api.get("/organization/departments");
    return res.data;
  },
  createDepartment: async (data: {
    name: string;
    branchId?: string | null;
    // v3.40.1 - department head assigned directly on creation
    headId?: string | null;
  }): Promise<Department> => {
    const res = await api.post("/organization/departments", data);
    return res.data;
  },
  // v3.40.1 - rename / re-branch / set the department head after creation
  updateDepartment: async (
    id: string,
    data: { name?: string; branchId?: string | null; headId?: string | null },
  ): Promise<Department> => {
    const res = await api.patch(`/organization/departments/${id}`, data);
    return res.data;
  },
  // v3.40.1 - department-wise roster + add/remove
  getDepartmentMembers: async (id: string): Promise<any[]> => {
    const res = await api.get(`/organization/departments/${id}/employees`);
    return res.data;
  },
  addDepartmentMembers: async (
    id: string,
    employeeIds: string[],
  ): Promise<any> => {
    const res = await api.post(`/organization/departments/${id}/employees`, {
      employeeIds,
    });
    return res.data;
  },
  // v3.40.2 - per-branch department heads (same department, different head
  // per branch); headId null clears the mapping.
  setDepartmentBranchHead: async (
    id: string,
    branchId: string,
    headId: string | null,
  ): Promise<any> => {
    const res = await api.post(`/organization/departments/${id}/branch-heads`, {
      branchId,
      headId,
    });
    return res.data;
  },
  removeDepartmentBranchHead: async (
    id: string,
    branchId: string,
  ): Promise<any> => {
    const res = await api.delete(
      `/organization/departments/${id}/branch-heads/${branchId}`,
    );
    return res.data;
  },
  removeDepartmentMember: async (
    id: string,
    employeeId: string,
  ): Promise<any> => {
    const res = await api.delete(
      `/organization/departments/${id}/employees/${employeeId}`,
    );
    return res.data;
  },
  deleteDepartment: async (id: string): Promise<any> => {
    const res = await api.delete(`/organization/departments/${id}`);
    return res.data;
  },

  // Roles
  getRoles: async (): Promise<Role[]> => {
    const res = await api.get("/organization/roles");
    return res.data;
  },
  createRole: async (data: {
    name: string;
    departmentId?: string;
  }): Promise<Role> => {
    const res = await api.post("/organization/roles", data);
    return res.data;
  },
  deleteRole: async (id: string): Promise<any> => {
    const res = await api.delete(`/organization/roles/${id}`);
    return res.data;
  },

  // Subscription & Billing (Tenant Self-Service)
  getSubscriptionOverview: async (): Promise<any> => {
    const res = await api.get("/organization/subscription");
    return res.data;
  },
  getInvoiceById: async (id: string): Promise<any> => {
    const res = await api.get(`/organization/billing/invoices/${id}`);
    return res.data;
  },

  // Real checkout flow (amounts are always computed server-side)
  getBillingConfig: async (): Promise<any> => {
    const res = await api.get("/organization/billing/config");
    return res.data;
  },
  getBillingQuote: async (): Promise<any> => {
    const res = await api.get("/organization/billing/quote");
    return res.data;
  },
  startCheckout: async (couponCode?: string): Promise<any> => {
    const res = await api.post("/organization/billing/checkout", {
      couponCode: couponCode || undefined,
    });
    return res.data;
  },
  verifyCheckout: async (payload: {
    invoiceId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): Promise<any> => {
    const res = await api.post("/organization/billing/checkout/verify", payload);
    return res.data;
  },
  simulateSandboxPayment: async (invoiceId: string): Promise<any> => {
    const res = await api.post("/organization/billing/checkout/simulate", {
      invoiceId,
    });
    return res.data;
  },
  // v3.9: buy additional seats on the active annual contract
  getSeatQuote: async (seats: number): Promise<any> => {
    const res = await api.get("/organization/billing/seats/quote", {
      params: { seats },
    });
    return res.data;
  },
  startSeatCheckout: async (seats: number, couponCode?: string): Promise<any> => {
    const res = await api.post("/organization/billing/seats/checkout", {
      seats,
      couponCode: couponCode || undefined,
    });
    return res.data;
  },
  // v3.33.0 — server-side coupon validation against the live quote
  // (side-effect free: nothing is consumed until checkout settles).
  previewCoupon: async (couponCode: string, mode: "contract" | "seats", seats?: number): Promise<any> => {
    const res = await api.post("/organization/billing/coupon/preview", {
      couponCode,
      mode,
      seats,
    });
    return res.data;
  },
};

