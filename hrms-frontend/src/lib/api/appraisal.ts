import api from "../api";

export interface AppraisalCycle {
  id: string;
  name: string;
  description: string | null;
  periodStart: string;
  periodEnd: string;
  status: "DRAFT" | "ACTIVE" | "REVIEW" | "COMPLETED" | "CANCELLED";
  selfReviewDue: string | null;
  managerReviewDue: string | null;
  _count?: { reviews: number; goals: number; feedbacks: number };
}

export interface AppraisalGoal {
  id: string;
  cycleId: string;
  employeeId: string;
  title: string;
  kra: string | null;
  description: string | null;
  weight: number;
  target: string | null;
  achieved: string | null;
  progress: number;
  status: "DRAFT" | "ACTIVE" | "COMPLETED" | "DEFERRED";
  dueDate: string | null;
  managerComments: string | null;
  approvedAt: string | null;
}

export interface ReviewPerson {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  employeeCode: string | null;
  profilePhoto?: string | null;
  designation?: { name: string } | null;
  department?: { name: string } | null;
}

export interface AppraisalOutcome {
  id: string;
  type: "SALARY_REVISION" | "PROMOTION" | "TRAINING" | "BONUS" | "PIP";
  status: "PROPOSED" | "APPROVED" | "IMPLEMENTED" | "REJECTED";
  description: string | null;
  revisionPercent: number | null;
  newDesignation: string | null;
  effectiveDate: string | null;
  trainingProgramId: string | null;
  bonusAmount: number | null;
}

export interface AppraisalReview {
  id: string;
  cycleId: string;
  employeeId: string;
  managerId: string | null;
  status: "PENDING" | "SELF_SUBMITTED" | "MANAGER_REVIEWED" | "ACKNOWLEDGED";
  selfRating: number | null;
  selfComments: string | null;
  selfSubmittedAt: string | null;
  managerRating: number | null;
  managerComments: string | null;
  managerReviewedAt: string | null;
  finalRating: number | null;
  finalComments: string | null;
  acknowledgedAt: string | null;
  acknowledgementComment: string | null;
  employee: ReviewPerson;
  manager: { id: string; firstName: string; lastName: string } | null;
  outcomes: AppraisalOutcome[];
}

export interface FeedbackItem {
  id: string;
  rating: number;
  strengths: string | null;
  improvements: string | null;
  comment: string | null;
  anonymous: boolean;
  from: { name: string; designation?: string | null };
  createdAt: string;
}

export interface FeedbackSummary {
  count: number;
  averageRating: number | null;
  items: FeedbackItem[];
}

export interface MyReviewPayload {
  cycle: AppraisalCycle;
  review: AppraisalReview | null;
  goals: AppraisalGoal[];
  feedback: FeedbackSummary;
}

export interface CycleStats {
  totalReviews: number;
  byStatus: Record<string, number>;
  completionRate: number;
  averageManagerRating: number | null;
  averageFinalRating: number | null;
  distribution: Array<{ rating: number; count: number }>;
}

export interface FeedbackTarget {
  id: string;
  name: string;
  email: string;
  designation: { name: string } | null;
  feedbackGiven: boolean;
}

export const appraisalApi = {
  cycles: () => api.get<AppraisalCycle[]>("/appraisal/cycles").then((r) => r.data),
  createCycle: (data: Record<string, unknown>) =>
    api.post<AppraisalCycle>("/appraisal/cycles", data).then((r) => r.data),
  updateCycle: (id: string, data: Record<string, unknown>) =>
    api.put(`/appraisal/cycles/${id}`, data),
  activate: (id: string) => api.post(`/appraisal/cycles/${id}/activate`),
  reviewStage: (id: string) => api.post(`/appraisal/cycles/${id}/review-stage`),
  complete: (id: string) => api.post(`/appraisal/cycles/${id}/complete`),
  cancel: (id: string) => api.post(`/appraisal/cycles/${id}/cancel`),
  deleteCycle: (id: string) => api.delete(`/appraisal/cycles/${id}`),
  stats: (id: string) => api.get<CycleStats>(`/appraisal/cycles/${id}/stats`).then((r) => r.data),

  reviews: (cycleId: string, status?: string) =>
    api
      .get<AppraisalReview[]>(`/appraisal/cycles/${cycleId}/reviews`, {
        params: status ? { status } : undefined,
      })
      .then((r) => r.data),
  myReview: (cycleId: string) =>
    api.get<MyReviewPayload>(`/appraisal/cycles/${cycleId}/my-review`).then((r) => r.data),
  submitSelfReview: (reviewId: string, data: { selfRating: number; selfComments?: string }) =>
    api.post(`/appraisal/reviews/${reviewId}/self-review`, data),
  submitManagerReview: (
    reviewId: string,
    data: { managerRating: number; managerComments?: string },
  ) => api.post(`/appraisal/reviews/${reviewId}/manager-review`, data),
  finalize: (reviewId: string, data: { finalRating: number; finalComments?: string }) =>
    api.post(`/appraisal/reviews/${reviewId}/finalize`, data),
  acknowledge: (reviewId: string, comment?: string) =>
    api.post(`/appraisal/reviews/${reviewId}/acknowledge`, { comment }),

  goals: (cycleId: string, employeeId?: string) =>
    api
      .get<{ goals: AppraisalGoal[]; totalWeight: number }>(
        `/appraisal/cycles/${cycleId}/goals`,
        { params: employeeId ? { employeeId } : undefined },
      )
      .then((r) => r.data),
  createGoal: (cycleId: string, data: Record<string, unknown>) =>
    api.post(`/appraisal/cycles/${cycleId}/goals`, data).then((r) => r.data),
  updateGoal: (goalId: string, data: Record<string, unknown>) =>
    api.put(`/appraisal/goals/${goalId}`, data),
  deleteGoal: (goalId: string) => api.delete(`/appraisal/goals/${goalId}`),

  feedbackTargets: (cycleId: string, q?: string) =>
    api
      .get<FeedbackTarget[]>(`/appraisal/cycles/${cycleId}/feedback/targets`, {
        params: q ? { q } : undefined,
      })
      .then((r) => r.data),
  submitFeedback: (
    cycleId: string,
    data: {
      aboutEmployeeId: string;
      rating: number;
      strengths?: string;
      improvements?: string;
      comment?: string;
      anonymous?: boolean;
    },
  ) => api.post(`/appraisal/cycles/${cycleId}/feedback`, data),
  feedbackAbout: (cycleId: string, employeeId?: string) =>
    api
      .get<FeedbackSummary>(`/appraisal/cycles/${cycleId}/feedback`, {
        params: employeeId ? { employeeId } : undefined,
      })
      .then((r) => r.data),

  outcomes: (cycleId: string) =>
    api.get(`/appraisal/cycles/${cycleId}/outcomes`).then((r) => r.data),
  addOutcome: (reviewId: string, data: Record<string, unknown>) =>
    api.post(`/appraisal/reviews/${reviewId}/outcomes`, data).then((r) => r.data),
  updateOutcome: (outcomeId: string, data: { status?: string; description?: string }) =>
    api.put(`/appraisal/outcomes/${outcomeId}`, data),
};
