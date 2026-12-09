"use client";

/**
 * v3.16.0 — Employee Survey, fully wired to the backend.
 *
 * Role-aware in one page:
 *  • Employees (default)  → "My Surveys": assigned surveys with due chips,
 *    a fill-in dialog (radio / checkbox / 1–5 / Yes-No / text questions),
 *    required validation, submit + thank-you/locked states.
 *  • Admin / HR           → "Survey Management": list with status chips and
 *    counts, Create/Edit dialogs (audience multi-selects + dynamic question
 *    builder), Publish / Close / Delete, and a Results dialog with response
 *    rate StatCards, HBars option counts, rating distribution and text
 *    answers (anonymized label when the survey is anonymous).
 *
 * All API calls go through src/lib/api/surveys.ts and degrade gracefully to
 * empty states while the backend endpoints come online.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  ClipboardList,
  Plus,
  Trash2,
  Send,
  Loader2,
  CheckCircle2,
  Lock,
  CalendarClock,
  UsersRound,
  ShieldCheck,
  Pencil,
  Megaphone,
  XCircle,
  AlertCircle,
  FileText,
  Building2,
  Network,
  BadgeCheck,
} from "lucide-react";
import ModuleGate from "@/components/ModuleGate";
import { useToast } from "@/components/ToastProvider";
import { useViewMode } from "@/context/ViewModeContext";
import {
  PageHeader,
  SectionCard,
  StatCard,
  StatusChip,
  DataTableShell,
  th,
  td,
  statsGrid,
  btn,
} from "@/components/ui/kit";
import { HBars } from "@/components/ui/charts";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { organizationApi, type Branch, type Department, type Role } from "@/lib/api/organization";
import {
  surveysApi,
  type AdminSurvey,
  type MySurvey,
  type MySurveyDetail,
  type SurveyQuestion,
  type SurveyQuestionResult,
  type SurveyQuestionType,
} from "@/lib/api/surveys";

const ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];

const TYPE_LABELS: Record<SurveyQuestionType, string> = {
  SINGLE: "Single choice",
  MULTI: "Multiple choice",
  RATING: "1–5 rating",
  YESNO: "Yes / No",
  TEXT: "Open text",
};

const STATUS_CHIP_TONE: Record<string, string> = {
  DRAFT: "neutral",
  PUBLISHED: "success",
  CLOSED: "info",
};

const fmtDate = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const fmtDateShort = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "—";

/** Due-date chip: amber when due within 3 days, rose when past due. */
function DueChip({ dueDate, submitted }: { dueDate?: string | null; submitted?: boolean }) {
  if (submitted) return <StatusChip tone="success"><CheckCircle2 className="h-3 w-3" /> Submitted</StatusChip>;
  if (!dueDate) return <StatusChip tone="neutral">No due date</StatusChip>;
  const due = new Date(dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysLeft = Math.ceil((due.getTime() - today.getTime()) / 86_400_000);
  if (daysLeft < 0)
    return <StatusChip tone="danger"><AlertCircle className="h-3 w-3" /> Past due</StatusChip>;
  if (daysLeft <= 3)
    return <StatusChip tone="warning"><CalendarClock className="h-3 w-3" /> Due soon · {fmtDateShort(dueDate)}</StatusChip>;
  return <StatusChip tone="neutral"><CalendarClock className="h-3 w-3" /> Due {fmtDateShort(dueDate)}</StatusChip>;
}

// ═════════════════════════════════════════════════════════════════════════════
// Employee view — "My Surveys"
// ═════════════════════════════════════════════════════════════════════════════

function MySurveysView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [openSurveyId, setOpenSurveyId] = useState<string | null>(null);

  // The backend may still be rolling out — degrade to a clean empty state.
  const mineQ = useQuery({
    queryKey: ["surveys-mine"],
    queryFn: async () => {
      try {
        return await surveysApi.mine();
      } catch {
        return [] as MySurvey[];
      }
    },
  });

  const surveys = mineQ.data ?? [];
  const pending = surveys.filter((s) => !s.submitted);
  const pastDue = pending.filter((s) => s.dueDate && new Date(s.dueDate) < new Date());

  const openSurvey = surveys.find((s) => s.id === openSurveyId) || null;

  return (
    <div className="space-y-4">
      {/* KPI row */}
      <div className={statsGrid}>
        <StatCard label="Assigned to me" value={String(surveys.length)} icon={ClipboardList} tone="indigo" />
        <StatCard label="Pending" value={String(pending.length)} icon={CalendarClock} tone="amber" hint="Waiting for your response" />
        <StatCard label="Submitted" value={String(surveys.length - pending.length)} icon={CheckCircle2} tone="emerald" />
        <StatCard label="Past due" value={String(pastDue.length)} icon={AlertCircle} tone="rose" hint="Please catch up if any" />
      </div>

      {/* Survey cards */}
      {mineQ.isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : surveys.length === 0 ? (
        <SectionCard>
          <div className="py-12 text-center">
            <ClipboardList className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">No surveys assigned right now</p>
            <p className="mt-1 text-xs text-slate-400">
              When HR publishes a survey for you it will appear here with its due date.
            </p>
          </div>
        </SectionCard>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {surveys.map((s) => (
            <SectionCard key={s.id} title={s.title} icon={FileText}
              actions={<DueChip dueDate={s.dueDate} submitted={s.submitted} />}>
              <div className="space-y-3">
                {s.description ? (
                  <p className="text-xs leading-relaxed text-slate-500">{s.description}</p>
                ) : null}
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusChip tone="info">{s.totalQuestions} question{s.totalQuestions === 1 ? "" : "s"}</StatusChip>
                  {s.anonymous && (
                    <StatusChip tone="violet"><ShieldCheck className="h-3 w-3" /> Anonymous</StatusChip>
                  )}
                </div>
                <div>
                  {s.submitted ? (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      <div className="text-xs text-emerald-800">
                        <span className="font-semibold">Thank you — response recorded.</span>{" "}
                        This survey is locked for you.
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={`${btn.primary} w-full sm:w-auto`}
                      onClick={() => setOpenSurveyId(s.id)}
                    >
                      <Send className="h-3.5 w-3.5" /> Fill survey
                    </button>
                  )}
                </div>
              </div>
            </SectionCard>
          ))}
        </div>
      )}

      {/* Fill-survey dialog */}
      <Dialog
        open={!!openSurveyId}
        onOpenChange={(o) => {
          if (!o) setOpenSurveyId(null);
        }}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          {openSurvey && (
            <SurveyFillForm
              survey={openSurvey}
              surveyId={openSurvey.id}
              onClose={() => setOpenSurveyId(null)}
              onSubmitted={() => {
                queryClient.invalidateQueries({ queryKey: ["surveys-mine"] });
                toast({ title: "Response submitted", description: "Thank you for your feedback!", variant: "success" });
              }}
              onError={(msg) =>
                toast({ title: "Could not submit response", description: msg, variant: "destructive" })
              }
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Fill form (loads the detail, renders questions per type) ─────────────────

function SurveyFillForm({
  surveyId,
  survey,
  onClose,
  onSubmitted,
  onError,
}: {
  surveyId: string;
  survey: MySurvey;
  onClose: () => void;
  onSubmitted: () => void;
  onError: (msg?: string) => void;
}) {
  const detailQ = useQuery({
    queryKey: ["surveys-mine-detail", surveyId],
    queryFn: async () => {
      try {
        return await surveysApi.mineDetail(surveyId);
      } catch (e: any) {
        onError(e?.response?.data?.message ?? e?.message);
        return null;
      }
    },
    retry: false,
  });

  const submitM = useMutation({
    mutationFn: async (answers: { questionId: string; value: string }[]) =>
      surveysApi.submitResponses(surveyId, answers),
    onSuccess: () => {
      onSubmitted();
      // Keep the dialog open — it flips to the thank-you / locked state.
      setDone(true);
    },
    onError: (e: any) => onError(e?.response?.data?.message ?? e?.message),
  });

  const [done, setDone] = useState(false);
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  // SINGLE / YESNO / RATING / TEXT → string; MULTI → string[]
  const [single, setSingle] = useState<Record<string, string>>({});
  const [multi, setMulti] = useState<Record<string, string[]>>({});

  const detail: MySurveyDetail | null = detailQ.data ?? null;
  const questions = detail?.questions ?? [];

  const setSingleValue = (qid: string, value: string) => {
    setSingle((p) => ({ ...p, [qid]: value }));
    setErrors((p) => ({ ...p, [qid]: false }));
  };
  const toggleMulti = (qid: string, option: string) => {
    setMulti((p) => {
      const cur = p[qid] || [];
      const next = cur.includes(option) ? cur.filter((o) => o !== option) : [...cur, option];
      return { ...p, [qid]: next };
    });
    setErrors((p) => ({ ...p, [qid]: false }));
  };

  const validateAndSubmit = () => {
    const nextErrors: Record<string, boolean> = {};
    for (const q of questions) {
      if (!q.required) continue;
      const has =
        q.type === "MULTI"
          ? (multi[q.id] || []).length > 0
          : !!(single[q.id] || "").trim();
      if (!has) nextErrors[q.id] = true;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    // Backend contract: option text for SINGLE/MULTI/YESNO ("Yes"/"No"),
    // "1".."5" for RATING, free text for TEXT. MULTI sends one entry per
    // selected option.
    const answers: { questionId: string; value: string }[] = [];
    for (const q of questions) {
      if (q.type === "MULTI") {
        for (const opt of multi[q.id] || []) answers.push({ questionId: q.id, value: opt });
      } else {
        const v = single[q.id];
        if (v !== undefined && v !== "") answers.push({ questionId: q.id, value: v });
      }
    }
    submitM.mutate(answers);
  };

  // Already responded → thank-you / locked state
  if (survey.submitted || done) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{survey.title}</DialogTitle>
          <DialogDescription>Completed survey</DialogDescription>
        </DialogHeader>
        <div className="py-8 text-center">
          <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-emerald-500" />
          <p className="text-sm font-bold text-slate-800">Thank you for your response!</p>
          <p className="mt-1 text-xs text-slate-500">
            {survey.anonymous
              ? "Your answers were submitted anonymously — they cannot be linked back to you."
              : "Your response has been recorded."}{" "}
            This survey is now locked.
          </p>
        </div>
        <DialogFooter>
          <button type="button" className={btn.outline} onClick={onClose}>
            Close
          </button>
        </DialogFooter>
      </>
    );
  }

  // Loading / failure states for the detail fetch
  if (detailQ.isLoading) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{survey.title}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      </>
    );
  }
  if (!detail) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{survey.title}</DialogTitle>
        </DialogHeader>
        <div className="py-10 text-center text-sm text-slate-500">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-slate-300" />
          This survey could not be loaded right now. Please try again shortly.
        </div>
        <DialogFooter>
          <button type="button" className={btn.outline} onClick={onClose}>
            Close
          </button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{detail.title}</DialogTitle>
        <DialogDescription>
          {detail.description
            ? detail.description
            : `${questions.length} question${questions.length === 1 ? "" : "s"}`}
          {detail.anonymous ? " · Responses are anonymous" : ""}
        </DialogDescription>
      </DialogHeader>

      <div className="-mx-1 space-y-4 px-1">
        {questions.map((q, idx) => (
          <div
            key={q.id}
            className={`rounded-xl border px-4 py-3.5 ${errors[q.id] ? "border-rose-300 bg-rose-50/40" : "border-slate-200"}`}
          >
            <div className="mb-2.5 flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800">
                <span className="mr-1.5 text-slate-400">{idx + 1}.</span>
                {q.text}
                {q.required && <span className="ml-1 text-rose-500">*</span>}
              </p>
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                {TYPE_LABELS[q.type] || q.type}
              </span>
            </div>

            {/* SINGLE → radio list */}
            {q.type === "SINGLE" && (
              <div className="space-y-1.5">
                {(q.options || []).map((opt) => (
                  <label
                    key={opt}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 has-[:checked]:border-indigo-200 has-[:checked]:bg-indigo-50/60"
                  >
                    <input
                      type="radio"
                      name={`q_${q.id}`}
                      className="accent-indigo-600"
                      checked={single[q.id] === opt}
                      onChange={() => setSingleValue(q.id, opt)}
                    />
                    {opt}
                  </label>
                ))}
              </div>
            )}

            {/* MULTI → checkboxes */}
            {q.type === "MULTI" && (
              <div className="space-y-1.5">
                {(q.options || []).map((opt) => (
                  <label
                    key={opt}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 has-[:checked]:border-indigo-200 has-[:checked]:bg-indigo-50/60"
                  >
                    <input
                      type="checkbox"
                      className="accent-indigo-600"
                      checked={(multi[q.id] || []).includes(opt)}
                      onChange={() => toggleMulti(q.id, opt)}
                    />
                    {opt}
                  </label>
                ))}
              </div>
            )}

            {/* RATING → 1–5 segmented control */}
            {q.type === "RATING" && (
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSingleValue(q.id, String(n))}
                    className={`h-9 w-9 rounded-lg border text-sm font-semibold transition ${
                      single[q.id] === String(n)
                        ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                    title={`Rate ${n} of 5`}
                  >
                    {n}
                  </button>
                ))}
                <span className="ml-2 text-[11px] text-slate-400">1 = poor · 5 = excellent</span>
              </div>
            )}

            {/* YESNO → segmented Yes/No */}
            {q.type === "YESNO" && (
              <div className="flex items-center gap-2">
                {["Yes", "No"].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setSingleValue(q.id, opt)}
                    className={`h-9 rounded-lg border px-5 text-sm font-semibold transition ${
                      single[q.id] === opt
                        ? opt === "Yes"
                          ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                          : "border-rose-500 bg-rose-500 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}

            {/* TEXT → textarea */}
            {q.type === "TEXT" && (
              <Textarea
                rows={3}
                className="resize-none"
                placeholder="Type your answer…"
                value={single[q.id] || ""}
                onChange={(e) => setSingleValue(q.id, e.target.value)}
              />
            )}

            {errors[q.id] && (
              <p className="mt-2 text-[11px] font-semibold text-rose-600">This question is required.</p>
            )}
          </div>
        ))}
      </div>

      <DialogFooter>
        <button type="button" className={btn.outline} onClick={onClose} disabled={submitM.isPending}>
          Cancel
        </button>
        <button type="button" className={btn.primary} onClick={validateAndSubmit} disabled={submitM.isPending}>
          {submitM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Submit response
        </button>
      </DialogFooter>
    </>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Admin view — "Survey Management"
// ═════════════════════════════════════════════════════════════════════════════

interface BuilderRow {
  text: string;
  type: SurveyQuestionType;
  required: boolean;
  options: string; // comma-separated (SINGLE / MULTI)
}

const emptyBuilderRow = (): BuilderRow => ({ text: "", type: "SINGLE", required: true, options: "" });

function AdminSurveysView() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const adminQ = useQuery({
    queryKey: ["surveys-admin"],
    queryFn: async () => {
      try {
        return await surveysApi.adminList();
      } catch {
        return [] as AdminSurvey[];
      }
    },
  });

  const surveys = adminQ.data ?? [];
  const published = surveys.filter((s) => s.status === "PUBLISHED");
  const closed = surveys.filter((s) => s.status === "CLOSED");
  const totalResponses = surveys.reduce((sum, s) => sum + (Number(s.submitted) || 0), 0);

  // dialogs
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminSurvey | null>(null); // null = create
  const [resultsId, setResultsId] = useState<AdminSurvey | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["surveys-admin"] });

  const statusM = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) =>
      surveysApi.adminUpdate(id, { status }),
    onSuccess: (_d, vars) => {
      toast({ title: `Survey ${vars.status === "PUBLISHED" ? "published" : "closed"}`, variant: "success" });
      invalidate();
    },
    onError: (e: any) =>
      toast({ title: "Status change failed", description: e?.response?.data?.message ?? e?.message, variant: "destructive" }),
  });

  const deleteM = useMutation({
    mutationFn: async (id: string) => surveysApi.adminDelete(id),
    onSuccess: () => {
      toast({ title: "Survey deleted" });
      invalidate();
    },
    onError: (e: any) =>
      toast({ title: "Delete failed", description: e?.response?.data?.message ?? e?.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-4">
      {/* KPI row */}
      <div className={statsGrid}>
        <StatCard label="Total surveys" value={String(surveys.length)} icon={ClipboardList} tone="indigo" />
        <StatCard label="Published" value={String(published.length)} icon={Megaphone} tone="emerald" />
        <StatCard label="Closed" value={String(closed.length)} icon={XCircle} tone="slate" />
        <StatCard label="Responses collected" value={String(totalResponses)} icon={UsersRound} tone="violet" />
      </div>

      <SectionCard
        title="All surveys"
        subtitle="Create, publish and analyse employee surveys"
        icon={BarChart3}
        actions={
          <button
            type="button"
            className={btn.primary}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Create Survey
          </button>
        }
        bodyClassName="p-0"
      >
        {adminQ.isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
          </div>
        ) : surveys.length === 0 ? (
          <div className="py-12 text-center">
            <ClipboardList className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">No surveys yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Create your first survey — pick an audience, add questions and publish.
            </p>
          </div>
        ) : (
          <DataTableShell className="rounded-none border-0 shadow-none">
            <thead>
              <tr>
                <th className={th}>Survey</th>
                <th className={th}>Status</th>
                <th className={th}>Due</th>
                <th className={th}>Questions</th>
                <th className={th}>Responses</th>
                <th className={`${th} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {surveys.map((s) => {
                const rate =
                  Number(s.assigned) > 0
                    ? Math.round(((Number(s.submitted) || 0) / Number(s.assigned)) * 100)
                    : 0;
                return (
                  <tr key={s.id} className="hover:bg-slate-50/60">
                    <td className={td}>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-800">{s.title}</span>
                        {s.anonymous && (
                          <StatusChip tone="violet"><ShieldCheck className="h-3 w-3" /> Anonymous</StatusChip>
                        )}
                      </div>
                      {s.description ? (
                        <div className="mt-0.5 max-w-md truncate text-xs text-slate-400">{s.description}</div>
                      ) : null}
                    </td>
                    <td className={td}>
                      <StatusChip tone={STATUS_CHIP_TONE[s.status] || "neutral"}>{s.status}</StatusChip>
                    </td>
                    <td className={td}>{fmtDate(s.dueDate)}</td>
                    <td className={`${td} tabular-nums`}>{s.questionCount ?? 0}</td>
                    <td className={td}>
                      <span className="font-semibold tabular-nums text-slate-800">
                        {s.submitted ?? 0}
                      </span>
                      <span className="text-slate-400"> / {s.assigned ?? 0}</span>
                      <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${rate}%` }} />
                      </div>
                    </td>
                    <td className={`${td} text-right`}>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button type="button" className={btn.outline} onClick={() => setResultsId(s)}>
                          <BarChart3 className="h-3.5 w-3.5" /> Results
                        </button>
                        {s.status === "DRAFT" && (
                          <>
                            <button type="button" className={btn.outline} onClick={() => { setEditing(s); setFormOpen(true); }}>
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              className={btn.success}
                              disabled={statusM.isPending}
                              onClick={() => statusM.mutate({ id: s.id, status: "PUBLISHED" })}
                            >
                              <Megaphone className="h-3.5 w-3.5" /> Publish
                            </button>
                          </>
                        )}
                        {s.status === "PUBLISHED" && (
                          <button
                            type="button"
                            className={btn.outline}
                            disabled={statusM.isPending}
                            onClick={() => statusM.mutate({ id: s.id, status: "CLOSED" })}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Close
                          </button>
                        )}
                        <button
                          type="button"
                          className={btn.danger}
                          disabled={deleteM.isPending}
                          onClick={() => {
                            if (confirm(`Delete survey "${s.title}"? This removes its responses and cannot be undone.`)) {
                              deleteM.mutate(s.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTableShell>
        )}
      </SectionCard>

      {/* Create / Edit dialog */}
      <SurveyFormDialog
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          invalidate();
        }}
      />

      {/* Results dialog */}
      <Dialog open={!!resultsId} onOpenChange={(o) => !o && setResultsId(null)}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
          {resultsId && <SurveyResultsBody survey={resultsId} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Create / Edit dialog ─────────────────────────────────────────────────────

function SurveyFormDialog({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: AdminSurvey | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const isEdit = !!editing;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [dueDate, setDueDate] = useState("");
  const [rows, setRows] = useState<BuilderRow[]>([emptyBuilderRow()]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Audience master data — loaded defensively so the dialog opens even if
  // organization endpoints are unavailable.
  const branchesQ = useQuery({
    queryKey: ["surveys-aud-branches"],
    queryFn: async (): Promise<Branch[]> => {
      try {
        return await organizationApi.getBranches();
      } catch {
        return [];
      }
    },
    enabled: open,
  });
  const departmentsQ = useQuery({
    queryKey: ["surveys-aud-departments"],
    queryFn: async (): Promise<Department[]> => {
      try {
        return await organizationApi.getDepartments();
      } catch {
        return [];
      }
    },
    enabled: open,
  });
  const rolesQ = useQuery({
    queryKey: ["surveys-aud-roles"],
    queryFn: async (): Promise<Role[]> => {
      try {
        return await organizationApi.getRoles();
      } catch {
        return [];
      }
    },
    enabled: open,
  });

  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [roleNames, setRoleNames] = useState<string[]>([]);

  // Reset the form every time the dialog opens (create vs edit prefill)
  React.useEffect(() => {
    if (!open) return;
    setFormError(null);
    setTitle(editing?.title ?? "");
    setDescription(editing?.description ?? "");
    setAnonymous(editing?.anonymous ?? true);
    setDueDate(editing?.dueDate ? String(editing.dueDate).slice(0, 10) : "");
    setBranchIds([]);
    setDepartmentIds([]);
    setRoleNames([]);
    setRows(isEdit ? [] : [emptyBuilderRow()]);
  }, [open, editing, isEdit]);

  const toggle = (list: string[], setList: (v: string[]) => void, id: string) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const updateRow = (i: number, patch: Partial<BuilderRow>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const submit = async () => {
    setFormError(null);
    if (!title.trim()) {
      setFormError("Survey title is required.");
      return;
    }
    if (!isEdit) {
      const valid = rows.filter((r) => r.text.trim());
      if (valid.length === 0) {
        setFormError("Add at least one question.");
        return;
      }
      const badOption = valid.find(
        (r) => (r.type === "SINGLE" || r.type === "MULTI") &&
          r.options.split(",").map((o) => o.trim()).filter(Boolean).length < 2,
      );
      if (badOption) {
        setFormError(`"${badOption.text.slice(0, 40) || "A choice question"}" needs at least 2 options (comma separated).`);
        return;
      }
    }

    setBusy(true);
    try {
      if (isEdit && editing) {
        // Draft edit — metadata only; questions are fixed once created.
        // Audience is only sent when the admin actively picked targets, so an
        // untouched edit never wipes the survey's existing audience.
        await surveysApi.adminUpdate(editing.id, {
          title: title.trim(),
          description: description.trim() || undefined,
          anonymous,
          dueDate: dueDate || undefined,
          audience:
            branchIds.length || departmentIds.length || roleNames.length
              ? { branchIds, departmentIds, roleNames }
              : undefined,
        });
        toast({ title: "Survey updated", variant: "success" });
      } else {
        await surveysApi.adminCreate({
          title: title.trim(),
          description: description.trim() || undefined,
          anonymous,
          dueDate: dueDate || undefined,
          audience: { branchIds, departmentIds, roleNames },
          questions: rows
            .filter((r) => r.text.trim())
            .map((r) => ({
              text: r.text.trim(),
              type: r.type,
              required: r.required,
              options:
                r.type === "SINGLE" || r.type === "MULTI"
                  ? r.options.split(",").map((o) => o.trim()).filter(Boolean)
                  : undefined,
            })),
        });
        toast({ title: "Survey created as draft", description: "Publish it when you are ready to collect responses.", variant: "success" });
      }
      onSaved();
    } catch (e: any) {
      toast({
        title: isEdit ? "Could not update survey" : "Could not create survey",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit survey (draft)" : "Create survey"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Drafts can be edited until they are published. Questions are fixed after creation."
              : "Saved as a draft first — publish it to notify the selected audience."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {formError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">Title *</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Q3 Pulse Check"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">Due date</label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-600">Description</label>
            <Textarea
              rows={2}
              className="resize-none"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this survey about?"
            />
          </div>

          {/* Anonymous switch */}
          <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
            <div>
              <p className="text-sm font-semibold text-slate-700">Anonymous responses</p>
              <p className="text-[11px] text-slate-400">
                Employees' names are never stored with answers; results show counts and anonymized text only.
              </p>
            </div>
            <Switch checked={anonymous} onCheckedChange={setAnonymous} />
          </div>

          {/* Audience */}
          <div className="rounded-lg border border-slate-200">
            <div className="border-b border-slate-100 px-3 py-2">
              <p className="text-sm font-semibold text-slate-700">Audience</p>
              <p className="text-[11px] text-slate-400">
                Leave everything unchecked to send the survey to every active employee.
              </p>
            </div>
            <div className="grid gap-0 sm:grid-cols-3 sm:divide-x sm:divide-slate-100">
              <AudienceList
                icon={Building2}
                label="Branches"
                loading={branchesQ.isLoading}
                items={(branchesQ.data ?? []).map((b) => ({ id: b.id, name: b.name }))}
                selected={branchIds}
                onToggle={(id) => toggle(branchIds, setBranchIds, id)}
              />
              <AudienceList
                icon={Network}
                label="Departments"
                loading={departmentsQ.isLoading}
                items={(departmentsQ.data ?? []).map((d) => ({ id: d.id, name: d.name }))}
                selected={departmentIds}
                onToggle={(id) => toggle(departmentIds, setDepartmentIds, id)}
              />
              <AudienceList
                icon={BadgeCheck}
                label="Roles"
                loading={rolesQ.isLoading}
                items={(rolesQ.data ?? []).map((r) => ({ id: r.name, name: r.name }))}
                selected={roleNames}
                onToggle={(name) => toggle(roleNames, setRoleNames, name)}
              />
            </div>
          </div>

          {/* Question builder (create mode only) */}
          {!isEdit && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-700">
                  Questions <span className="font-normal text-slate-400">({rows.length})</span>
                </p>
                <button type="button" className={btn.outline} onClick={() => setRows((rs) => [...rs, emptyBuilderRow()])}>
                  <Plus className="h-3.5 w-3.5" /> Add question
                </button>
              </div>
              {rows.map((r, i) => (
                <div key={i} className="space-y-2 rounded-lg border border-slate-200 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-400">Q{i + 1}</span>
                    <Input
                      value={r.text}
                      onChange={(e) => updateRow(i, { text: e.target.value })}
                      placeholder="e.g. How satisfied are you with your workload?"
                      className="flex-1"
                    />
                    <select
                      className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                      value={r.type}
                      onChange={(e) => updateRow(i, { type: e.target.value as SurveyQuestionType })}
                    >
                      {(Object.keys(TYPE_LABELS) as SurveyQuestionType[]).map((t) => (
                        <option key={t} value={t}>{TYPE_LABELS[t]}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title="Remove question"
                      className={btn.ghost}
                      onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {(r.type === "SINGLE" || r.type === "MULTI") && (
                      <Input
                        value={r.options}
                        onChange={(e) => updateRow(i, { options: e.target.value })}
                        placeholder="Options, comma separated (e.g. Very satisfied, Satisfied, Neutral)"
                        className="min-w-[240px] flex-1"
                      />
                    )}
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        className="accent-indigo-600"
                        checked={r.required}
                        onChange={(e) => updateRow(i, { required: e.target.checked })}
                      />
                      Required
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <button type="button" className={btn.outline} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btn.primary} onClick={submit} disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isEdit ? "Save changes" : "Create draft survey"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AudienceList({
  icon: Icon,
  label,
  items,
  selected,
  onToggle,
  loading,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  items: { id: string; name: string }[];
  selected: string[];
  onToggle: (id: string) => void;
  loading?: boolean;
}) {
  return (
    <div className="p-3">
      <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      {loading ? (
        <p className="py-2 text-xs text-slate-400">Loading…</p>
      ) : items.length === 0 ? (
        <p className="py-2 text-xs text-slate-400">None configured</p>
      ) : (
        <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
          {items.map((it) => (
            <label key={it.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-slate-600 hover:bg-slate-50">
              <input
                type="checkbox"
                className="accent-indigo-600"
                checked={selected.includes(it.id)}
                onChange={() => onToggle(it.id)}
              />
              <span className="truncate">{it.name}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Results dialog ───────────────────────────────────────────────────────────

function SurveyResultsBody({ survey }: { survey: AdminSurvey }) {
  const resultsQ = useQuery({
    queryKey: ["surveys-admin-results", survey.id],
    queryFn: async () => {
      try {
        return await surveysApi.adminResults(survey.id);
      } catch {
        return null;
      }
    },
    retry: false,
  });

  const results = resultsQ.data ?? null;
  const rate = results
    ? Number(results.responseRate.assigned) > 0
      ? Math.round((Number(results.responseRate.submitted) / Number(results.responseRate.assigned)) * 100)
      : 0
    : 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Results — {survey.title}</DialogTitle>
        <DialogDescription>
          <span className="inline-flex items-center gap-1.5">
            {survey.anonymous ? (
              <StatusChip tone="violet"><ShieldCheck className="h-3 w-3" /> Anonymous — responses are anonymized</StatusChip>
            ) : (
              <StatusChip tone="neutral">Identified responses</StatusChip>
            )}
            <StatusChip tone={STATUS_CHIP_TONE[survey.status] || "neutral"}>{survey.status}</StatusChip>
          </span>
        </DialogDescription>
      </DialogHeader>

      {resultsQ.isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : !results ? (
        <div className="py-10 text-center text-sm text-slate-500">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-slate-300" />
          Results are not available yet — try again once responses start coming in.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Response rate */}
          <div className={statsGrid}>
            <StatCard label="Submitted" value={String(results.responseRate.submitted)} icon={CheckCircle2} tone="emerald" />
            <StatCard label="Assigned" value={String(results.responseRate.assigned)} icon={UsersRound} tone="indigo" />
            <StatCard label="Response rate" value={`${rate}%`} icon={BarChart3} tone="violet" />
          </div>

          {/* Per-question blocks */}
          {(results.questions || []).length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No questions recorded for this survey.</p>
          ) : (
            results.questions.map((q, i) => (
              <SectionCard
                key={q.id || i}
                title={`${i + 1}. ${q.text}`}
                icon={FileText}
                subtitle={TYPE_LABELS[q.type] || q.type}
              >
                <QuestionResultBody q={q} />
              </SectionCard>
            ))
          )}
        </div>
      )}
    </>
  );
}

function QuestionResultBody({ q }: { q: SurveyQuestionResult }) {
  const countsEntries = Object.entries(q.counts || {});
  const distEntries = Object.entries(q.distribution || {});
  const answers = q.answers || [];
  const total = countsEntries.reduce((s, [, v]) => s + Number(v), 0);

  if (q.type === "RATING") {
    const avg = q.average != null ? Number(q.average) : null;
    const distData = ["1", "2", "3", "4", "5"]
      .filter((k) => distEntries.some(([dk]) => dk === k))
      .map((k) => ({
        label: `${k} ★`,
        value: Number(distEntries.find(([dk]) => dk === k)?.[1] ?? 0),
      }));
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Average rating</p>
            <p className="text-2xl font-bold tabular-nums text-slate-900">
              {avg != null ? avg.toFixed(1) : "—"}
              <span className="ml-1 text-sm font-medium text-slate-400">/ 5</span>
            </p>
          </div>
          {distData.length > 0 && (
            <div className="min-w-[220px] flex-1">
              <HBars
                data={distData}
                format={(n) => `${n}`}
                colors={["#e11d48", "#f97316", "#d97706", "#059669", "#4f46e5"]}
              />
            </div>
          )}
        </div>
        {distData.length === 0 && <p className="text-xs text-slate-400">No responses yet.</p>}
      </div>
    );
  }

  if (q.type === "TEXT") {
    return (
      <div className="space-y-2">
        {answers.length === 0 ? (
          <p className="text-xs text-slate-400">No text responses yet.</p>
        ) : (
          answers.map((a, i) => (
            <div key={i} className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm text-slate-700">
              “{a}”
            </div>
          ))
        )}
      </div>
    );
  }

  // SINGLE / MULTI / YESNO → option counts as horizontal bars
  if (countsEntries.length > 0) {
    return (
      <div className="space-y-3">
        <HBars
          data={countsEntries.map(([label, v]) => ({ label, value: Number(v) }))}
          format={(n) => `${n}`}
        />
        <p className="text-[11px] text-slate-400">{total} response{total === 1 ? "" : "s"} recorded</p>
      </div>
    );
  }

  return <p className="text-xs text-slate-400">No responses yet.</p>;
}

// ═════════════════════════════════════════════════════════════════════════════
// Page shell — role switch
// ═════════════════════════════════════════════════════════════════════════════

export default function SurveysPage() {
  const { user, activeRole, isLoading: viewLoading } = useViewMode();
  const isAdmin =
    ADMIN_ROLES.includes(user?.role as string) && activeRole !== "EMPLOYEE";

  return (
    <ModuleGate moduleKey="surveys">
      {viewLoading ? (
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : (
        <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
          <PageHeader
            icon={BarChart3}
            title={isAdmin ? "Employee Survey" : "My Surveys"}
            badge={<StatusChip tone="info" className="uppercase tracking-wider">Feedback</StatusChip>}
            description={
              isAdmin
                ? "Create surveys, target the right audience and analyse responses — employees answer in My Surveys."
                : "Surveys assigned to you by HR — a couple of minutes each, honest answers welcome."
            }
          />

          {isAdmin ? (
            <Tabs defaultValue="manage">
              <TabsList className="flex-wrap">
                <TabsTrigger value="manage">
                  <BarChart3 className="mr-1.5 h-4 w-4" /> Survey Management
                </TabsTrigger>
                <TabsTrigger value="mine">
                  <ClipboardList className="mr-1.5 h-4 w-4" /> My Surveys
                </TabsTrigger>
              </TabsList>
              <TabsContent value="manage" className="mt-4">
                <AdminSurveysView />
              </TabsContent>
              <TabsContent value="mine" className="mt-4">
                <MySurveysView />
              </TabsContent>
            </Tabs>
          ) : (
            <MySurveysView />
          )}
        </div>
      )}
    </ModuleGate>
  );
}
