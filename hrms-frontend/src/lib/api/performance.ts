import api from "../api";

// ---------------------------------------------------------------------------
// Monthly Target Assignment & Performance Review
// ---------------------------------------------------------------------------

export interface PerformanceCycle {
  id: string;
  name: string;
  month: number;
  year: number;
  status: "DRAFT" | "ACTIVE" | "CLOSED" | "CANCELLED";
  assignmentStart: string;
  assignmentDeadline: string;
  acknowledgementDeadline: string;
  selfAssessmentStart: string;
  selfAssessmentDeadline: string;
  officerReviewDeadline: string;
  queryWindowStart: string;
  queryWindowEnd: string;
  approvalDeadline: string;
  closureDate: string;
  lockedAt: string | null;
  forwardedToAccountsAt: string | null;
  _count?: { employeeCycles: number; targets: number; queries: number };
}

export interface PerformanceEmployeeRef {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  employeeCode: string | null;
  profilePhoto?: string | null;
  designation?: { name: string } | null;
  department?: { id?: string; name?: string; headId?: string | null } | null;
  branch?: { id?: string; name?: string; headEmployeeId?: string | null } | null;
  reportingManagerId?: string | null;
  roleId?: string | null;
}

export interface PerformanceEmployeeCycle {
  id: string;
  cycleId: string;
  employeeId: string;
  status: "PENDING_ACKNOWLEDGEMENT" | "SELF_ASSESSMENT_PENDING" | "SELF_ASSESSED" | "UNDER_REVIEW" | "REVIEWED" | "APPROVED" | "LOCKED";
  acknowledgementDeadlineOverride?: string | null;
  selfAssessmentDeadlineOverride?: string | null;
  officerReviewDeadlineOverride?: string | null;
  reportingOfficerId?: string | null;
  finalScore: number | null;
  finalRating: string | null;
  officerRemarks: string | null;
  salaryInputs?: Record<string, unknown> | null;
  selfSubmittedAt: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  lockedAt: string | null;
  employee: PerformanceEmployeeRef;
  _count?: { targets: number; queries: number };
}

export interface PerformanceTarget {
  id: string;
  cycleId: string;
  employeeCycleId: string;
  employeeId: string;
  title: string;
  deliverable: string | null;
  expectedOutcome: string | null;
  weight: number;
  dueDate: string | null;
  assignedAt: string;
  status: "ASSIGNED" | "ACKNOWLEDGED" | "SELF_ASSESSED" | "REVIEWED";
  acknowledgedAt: string | null;
  acknowledgementNote: string | null;
  selfStatus: string | null;
  selfAchievementPct: number | null;
  selfRemarks: string | null;
  selfEvidenceUrl: string | null;
  selfSubmittedAt: string | null;
  reviewScore: number | null;
  reviewComments: string | null;
  adjustmentNote: string | null;
  reviewedAt: string | null;
  employee?: { id: string; firstName: string; lastName: string; employeeCode: string | null; department?: { name: string } | null };
  assignedBy?: { firstName: string; lastName: string } | null;
  queries?: unknown[];
}

export interface PerformanceApprovalStep {
  id: string;
  employeeCycleId: string;
  level: number;
  label: string;
  approverId: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  comments: string | null;
  actedAt: string | null;
  isFinal: boolean;
  approver?: { id: string; firstName: string; lastName: string; designation?: { name: string } | null };
  employeeCycle?: Record<string, any>;
}

export interface PerformanceQuery {
  id: string;
  cycleId: string;
  employeeCycleId: string;
  targetId: string | null;
  text: string;
  status: "OPEN" | "RESOLVED" | "ESCALATED";
  response: string | null;
  resolvedAt: string | null;
  createdAt: string;
  raisedBy: { id: string; firstName: string; lastName: string; employeeCode: string | null };
  target?: { id: string; title: string } | null;
  employeeCycle?: { employee: { id: string; firstName: string; lastName: string } };
  respondedBy?: { firstName: string; lastName: string } | null;
  escalatedTo?: { firstName: string; lastName: string } | null;
}

export interface PerformanceAnalyticsGroup {
  name: string;
  employees: number;
  assessed: number;
  approved: number;
  pending: number;
  avgScore: number | null;
  avgSelfAchievement: number | null;
  onTimeRate: number | null;
}

export interface PerformanceAnalytics {
  cycle: { id: string; name: string; status: string };
  totals: { employees: number; assessed: number; approved: number; awaitingApproval: number; avgScore: number | null };
  byDepartment: PerformanceAnalyticsGroup[];
  byBranch: PerformanceAnalyticsGroup[];
}

const CYCLE_DATES = [
  "assignmentStart", "assignmentDeadline", "acknowledgementDeadline",
  "selfAssessmentStart", "selfAssessmentDeadline", "officerReviewDeadline",
  "queryWindowStart", "queryWindowEnd", "approvalDeadline", "closureDate",
] as const;

export const performanceApi = {
  cycles: () => api.get<PerformanceCycle[]>("/performance/cycles").then((r) => r.data),

  cycle: (id: string) =>
    api.get<{ cycle: PerformanceCycle; employees: PerformanceEmployeeCycle[] }>(`/performance/cycles/${id}`).then((r) => r.data),

  createCycle: (data: Record<string, unknown>) => api.post("/performance/cycles", data).then((r) => r.data),

  updateCycle: (id: string, data: Record<string, unknown>) => api.put(`/performance/cycles/${id}`, data).then((r) => r.data),

  activateCycle: (id: string) => api.post(`/performance/cycles/${id}/activate`).then((r) => r.data),

  cancelCycle: (id: string) => api.post(`/performance/cycles/${id}/cancel`).then((r) => r.data),

  assignTargets: (cycleId: string, assignments: Array<{ employeeId: string; reportingOfficerId?: string | null; targets: Array<Record<string, unknown>> }>) =>
    api.post(`/performance/cycles/${cycleId}/targets`, { assignments }).then((r) => r.data),

  targets: (cycleId: string, params?: { employeeId?: string; mine?: string }) =>
    api.get<PerformanceTarget[]>(`/performance/cycles/${cycleId}/targets`, { params }).then((r) => r.data),

  updateTarget: (targetId: string, data: Record<string, unknown>) => api.put(`/performance/targets/${targetId}`, data).then((r) => r.data),

  deleteTarget: (targetId: string) => api.delete(`/performance/targets/${targetId}`).then((r) => r.data),

  my: (cycleId: string) =>
    api.get<{ cycle: PerformanceCycle; record: (PerformanceEmployeeCycle & { targets: PerformanceTarget[]; approvals: PerformanceApprovalStep[]; queries: PerformanceQuery[]; deadlines?: { acknowledgement: string; selfAssessment: string; review: string } }) | null }>(`/performance/cycles/${cycleId}/my`).then((r) => r.data),

  acknowledge: (cycleId: string, note?: string) => api.post(`/performance/cycles/${cycleId}/acknowledge`, { note }).then((r) => r.data),

  submitSelfAssessment: (cycleId: string, assessments: Array<Record<string, unknown>>) =>
    api.post(`/performance/cycles/${cycleId}/self-assessment`, { assessments }).then((r) => r.data),

  overrideDates: (cycleId: string, employeeId: string, data: Record<string, unknown>) =>
    api.put(`/performance/cycles/${cycleId}/employee-dates/${employeeId}`, data).then((r) => r.data),

  submitReview: (cycleId: string, employeeId: string, data: Record<string, unknown>) =>
    api.post(`/performance/cycles/${cycleId}/review/${employeeId}`, data).then((r) => r.data),

  myApprovals: () => api.get<PerformanceApprovalStep[]>("/performance/approvals/mine").then((r) => r.data),

  actApproval: (stepId: string, action: "APPROVED" | "REJECTED", comments?: string) =>
    api.post(`/performance/approvals/${stepId}/act`, { action, comments }).then((r) => r.data),

  raiseQuery: (cycleId: string, data: { text: string; targetId?: string | null }) =>
    api.post(`/performance/cycles/${cycleId}/queries`, data).then((r) => r.data),

  queries: (cycleId: string) => api.get<PerformanceQuery[]>(`/performance/cycles/${cycleId}/queries`).then((r) => r.data),

  respondQuery: (queryId: string, data: { response?: string; escalateToId?: string | null }) =>
    api.post(`/performance/queries/${queryId}/respond`, data).then((r) => r.data),

  accountsReport: (cycleId: string, format?: "csv" | "json") =>
    api.get(`/performance/cycles/${cycleId}/reports/accounts`, { params: { format } }).then((r) => r.data),

  employeeReport: (cycleId: string, employeeId: string) =>
    api.get(`/performance/cycles/${cycleId}/reports/employee/${employeeId}`).then((r) => r.data),

  analytics: (cycleId: string) => api.get<PerformanceAnalytics>(`/performance/cycles/${cycleId}/analytics`).then((r) => r.data),

  lockCycle: (id: string) => api.post(`/performance/cycles/${id}/lock`).then((r) => r.data),

  forwardAccounts: (id: string) => api.post(`/performance/cycles/${id}/forward-accounts`).then((r) => r.data),
};

export { CYCLE_DATES };
