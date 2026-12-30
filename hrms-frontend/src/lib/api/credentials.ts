/**
 * v3.51.0 — Credentials / compliance API client.
 *
 * Talks to the existing backend credential module (src/credential):
 *   GET  /credentials/compliance-dashboard   → summary + typeDistribution + urgentAlerts
 *   GET  /credentials/company                → filterable company-wide credential list
 *   GET  /credentials/employee/:employeeId   → one employee's credentials
 *   PATCH /credentials/:id/verify            → { status: VERIFIED | REJECTED, rejectionReason? }
 */
import api from "../api";

export interface CredentialRow {
  id: string;
  employeeId: string;
  employee?: {
    id: string;
    firstName: string;
    lastName: string;
    employeeCode?: string;
    department?: { name: string } | null;
    designation?: { name: string } | null;
  };
  title: string;
  credentialType: string;
  registrationNumber: string;
  issuingAuthority: string;
  issueDate?: string | null;
  expiryDate?: string | null;
  doesNotExpire: boolean;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  rejectionReason?: string | null;
  documentUrl?: string | null;
  notes?: string | null;
}

export interface ComplianceDashboard {
  summary: {
    totalCredentials: number;
    verifiedCount: number;
    pendingCount: number;
    rejectedCount: number;
    activeCount: number;
    expiring30DaysCount: number;
    expiring60DaysCount: number;
    expiredCount: number;
    nonCompliantStaffCount: number;
    overallComplianceRate: number;
  };
  typeDistribution: Record<string, number>;
  urgentAlerts: Array<{
    id: string;
    employee: { id: string; firstName: string; lastName: string; employeeCode?: string };
    title: string;
    credentialType: string;
    registrationNumber: string;
    expiryDate?: string | null;
    daysRemaining?: number | null;
    urgency: "EXPIRED" | "EXPIRING_30_DAYS" | string;
  }>;
}

export const credentialsApi = {
  getComplianceDashboard: async (): Promise<ComplianceDashboard> => {
    const res = await api.get("/credentials/compliance-dashboard");
    return res.data;
  },

  getCompanyCredentials: async (params?: {
    credentialType?: string;
    verificationStatus?: string;
    expiringWithinDays?: number;
    search?: string;
  }): Promise<CredentialRow[]> => {
    const res = await api.get("/credentials/company", { params });
    return res.data;
  },

  getEmployeeCredentials: async (employeeId: string): Promise<CredentialRow[]> => {
    const res = await api.get(`/credentials/employee/${employeeId}`);
    return res.data;
  },

  // PATCH /credentials/:id/verify — { status: VERIFIED | REJECTED, rejectionReason? }
  verifyCredential: async (
    id: string,
    data: { status: "VERIFIED" | "REJECTED"; rejectionReason?: string }
  ): Promise<CredentialRow> => {
    const res = await api.patch(`/credentials/${id}/verify`, data);
    return res.data;
  },
};

export const credentialTypeLabels: Record<string, string> = {
  MEDICAL_COUNCIL_REGISTRATION: "Medical Council",
  NURSING_COUNCIL_REGISTRATION: "Nursing Council",
  PHARMACY_COUNCIL_REGISTRATION: "Pharmacy Council",
  DENTAL_COUNCIL_REGISTRATION: "Dental Council",
  LIFE_SUPPORT_BLS: "BLS",
  LIFE_SUPPORT_ACLS: "ACLS",
  PALS: "PALS",
  ATLS: "ATLS",
  RADIATION_SAFETY: "Radiation Safety",
  BOARD_SPECIALIZATION: "Board Specialization",
  CLINICAL_PRIVILEGE: "Clinical Privilege",
  OTHER: "Other",
};
