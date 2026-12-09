import api from "../api";

/**
 * v3.18.0 — Insurance module API helper (group insurance schemes +
 * employee enrollments + the employee tax-regime switch).
 *
 * Contracts (backend):
 *  - Admin schemes:    GET/POST /insurance/schemes
 *                      PATCH/DELETE /insurance/schemes/:id
 *      Scheme: { name, schemeType: "LIC"|"HEALTH"|"NPS"|"OTHER", provider,
 *                taxSection: "80C"|"80D"|null, defaultPremium, description, active }
 *  - Admin enrollments: GET /insurance/enrollments?month&year&status
 *                       POST /insurance/enrollments
 *                       PATCH /insurance/enrollments/:id  (approve→ACTIVE / cancel / edit)
 *  - Employee self-service: GET /insurance/mine → { enrollments: [...], monthlyTotal }
 *                           POST /insurance/mine { schemeId, policyNumber, monthlyPremium }
 *                           PATCH /insurance/mine/:id  (cancel a REQUESTED request)
 *  - Tax regime: PATCH /employees/me/tax-regime { taxRegime: "OLD"|"NEW" }
 */

export type InsuranceSchemeType = "LIC" | "HEALTH" | "NPS" | "OTHER";
export type InsuranceTaxSection = "80C" | "80D" | null;
export type InsuranceEnrollmentStatus = "REQUESTED" | "ACTIVE" | "CANCELLED";

export interface InsuranceScheme {
  id: string;
  name: string;
  schemeType: InsuranceSchemeType;
  provider?: string;
  taxSection?: InsuranceTaxSection;
  defaultPremium?: number;
  description?: string;
  active?: boolean;
}

export const insuranceApi = {
  // ── Admin: schemes ──────────────────────────────────────────────────────────
  listSchemes: async (): Promise<InsuranceScheme[]> => {
    const res = await api.get("/insurance/schemes");
    return Array.isArray(res.data) ? res.data : res.data?.schemes ?? [];
  },

  createScheme: async (data: Partial<InsuranceScheme>) => {
    const res = await api.post("/insurance/schemes", data);
    return res.data;
  },

  updateScheme: async (id: string, data: Partial<InsuranceScheme>) => {
    const res = await api.patch(`/insurance/schemes/${id}`, data);
    return res.data;
  },

  deleteScheme: async (id: string) => {
    const res = await api.delete(`/insurance/schemes/${id}`);
    return res.data;
  },

  // ── Admin: enrollments ──────────────────────────────────────────────────────
  listEnrollments: async (params?: {
    month?: number;
    year?: number;
    status?: string;
  }) => {
    const res = await api.get("/insurance/enrollments", { params });
    return Array.isArray(res.data) ? res.data : res.data?.enrollments ?? [];
  },

  createEnrollment: async (data: {
    employeeId: string;
    schemeId: string;
    policyNumber?: string;
    monthlyPremium?: number;
    startDate?: string;
  }) => {
    const res = await api.post("/insurance/enrollments", data);
    return res.data;
  },

  updateEnrollment: async (
    id: string,
    data: {
      status?: InsuranceEnrollmentStatus;
      policyNumber?: string;
      monthlyPremium?: number;
      startDate?: string;
      schemeId?: string;
    }
  ) => {
    const res = await api.patch(`/insurance/enrollments/${id}`, data);
    return res.data;
  },

  // ── Employee self-service ───────────────────────────────────────────────────
  getMine: async (): Promise<{
    enrollments: Array<{
      id: string;
      schemeName?: string;
      schemeType?: InsuranceSchemeType;
      schemeId?: string;
      policyNumber?: string;
      monthlyPremium?: number;
      taxSection?: InsuranceTaxSection;
      status?: InsuranceEnrollmentStatus;
      startDate?: string;
      endDate?: string;
    }>;
    monthlyTotal?: number;
  }> => {
    const res = await api.get("/insurance/mine");
    return res.data ?? { enrollments: [], monthlyTotal: 0 };
  },

  requestEnrollment: async (data: {
    schemeId: string;
    policyNumber?: string;
    monthlyPremium?: number;
  }) => {
    const res = await api.post("/insurance/mine", data);
    return res.data;
  },

  cancelMine: async (id: string) => {
    const res = await api.patch(`/insurance/mine/${id}`);
    return res.data;
  },

  // ── Employee tax regime ─────────────────────────────────────────────────────
  updateTaxRegime: async (taxRegime: "OLD" | "NEW") => {
    const res = await api.patch("/employees/me/tax-regime", { taxRegime });
    return res.data;
  },
};
