import api from "../api";

// ---------------------------------------------------------------------------
// Employee Surveys (v3.16.0) — role-scoped API helpers.
//
// Employee endpoints  : GET /surveys/mine, GET /surveys/mine/:id,
//                       POST /surveys/mine/:id/responses
// Admin endpoints     : GET /surveys/admin, POST /surveys/admin,
//                       PATCH /surveys/admin/:id, DELETE /surveys/admin/:id,
//                       GET /surveys/admin/:id/results
//
// Answer `value` conventions (backend contract):
//   SINGLE / MULTI → the selected option text ("Cafeteria food")
//   MULTI          → a single selected option text per answer entry
//   YESNO          → "Yes" | "No"
//   RATING         → "1".."5" (string)
//   TEXT           → free text
// ---------------------------------------------------------------------------

export type SurveyQuestionType = "SINGLE" | "MULTI" | "RATING" | "YESNO" | "TEXT";

export interface SurveyQuestion {
  id: string;
  text: string;
  type: SurveyQuestionType;
  options?: string[] | null;
  required?: boolean;
}

/** Employee view — one entry per survey assigned to me. */
export interface MySurvey {
  id: string;
  title: string;
  description?: string | null;
  dueDate?: string | null;
  submitted: boolean;
  totalQuestions: number;
  anonymous?: boolean;
}

/** Employee view — the fillable form payload. */
export interface MySurveyDetail {
  id: string;
  title: string;
  description?: string | null;
  anonymous?: boolean;
  questions: SurveyQuestion[];
}

export interface SurveyAnswer {
  questionId: string;
  value: string;
}

/** Admin view — one row per survey in the tenant. */
export interface AdminSurvey {
  id: string;
  title: string;
  description?: string | null;
  status: "DRAFT" | "PUBLISHED" | "CLOSED" | string;
  anonymous?: boolean;
  dueDate?: string | null;
  questionCount?: number;
  submitted?: number;
  assigned?: number;
  createdAt?: string | null;
}

export interface SurveyAudience {
  branchIds?: string[];
  departmentIds?: string[];
  roleNames?: string[];
}

export interface SurveyQuestionInput {
  text: string;
  type: SurveyQuestionType;
  options?: string[];
  required?: boolean;
}

export interface SurveyCreateInput {
  title: string;
  description?: string;
  anonymous?: boolean;
  dueDate?: string;
  audience?: SurveyAudience;
  questions: SurveyQuestionInput[];
}

/** Per-question result block returned by GET /surveys/admin/:id/results */
export interface SurveyQuestionResult {
  id: string;
  text: string;
  type: SurveyQuestionType;
  options?: string[] | null;
  /** option → response count (SINGLE / MULTI / YESNO) */
  counts?: Record<string, number> | null;
  /** average rating for RATING questions */
  average?: number | null;
  /** rating value → count for RATING questions */
  distribution?: Record<string, number> | null;
  /** free-text answers (TEXT); anonymized server-side when the survey is anonymous */
  answers?: string[] | null;
}

export interface SurveyResults {
  responseRate: { submitted: number; assigned: number };
  questions: SurveyQuestionResult[];
}

const surveyApiBase = {
  // ── Employee (self-service) ────────────────────────────────────────────────
  mine: async (): Promise<MySurvey[]> => {
    const res = await api.get<MySurvey[]>("/surveys/mine");
    return Array.isArray(res.data) ? res.data : [];
  },

  mineDetail: async (id: string): Promise<MySurveyDetail> => {
    const res = await api.get<MySurveyDetail>(`/surveys/mine/${id}`);
    return res.data;
  },

  submitResponses: async (id: string, answers: SurveyAnswer[]): Promise<unknown> => {
    const res = await api.post(`/surveys/mine/${id}/responses`, { answers });
    return res.data;
  },

  // ── Admin / HR (survey management) ─────────────────────────────────────────
  adminList: async (): Promise<AdminSurvey[]> => {
    const res = await api.get<AdminSurvey[]>("/surveys/admin");
    return Array.isArray(res.data) ? res.data : [];
  },

  adminCreate: async (data: SurveyCreateInput): Promise<AdminSurvey> => {
    const res = await api.post<AdminSurvey>("/surveys/admin", data);
    return res.data;
  },

  adminUpdate: async (id: string, data: Partial<SurveyCreateInput> & { status?: string }): Promise<AdminSurvey> => {
    const res = await api.patch<AdminSurvey>(`/surveys/admin/${id}`, data);
    return res.data;
  },

  adminDelete: async (id: string): Promise<unknown> => {
    const res = await api.delete(`/surveys/admin/${id}`);
    return res.data;
  },

  adminResults: async (id: string): Promise<SurveyResults> => {
    const res = await api.get<SurveyResults>(`/surveys/admin/${id}/results`);
    return res.data;
  },
};

export const surveysApi = surveyApiBase;
