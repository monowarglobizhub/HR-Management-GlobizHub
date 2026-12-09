"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Target,
  Plus,
  Loader2,
  ClipboardList,
  Users,
  Trophy,
  BarChart3,
  Send,
  Check,
  CheckCircle2,
  Star,
  MessageSquareQuote,
  Trash2,
  Award,
  TrendingUp,
  GraduationCap,
  Briefcase,
  Banknote,
  ShieldAlert,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { SectionCard } from "@/components/ui/kit";
import { DonutChart, HBars } from "@/components/ui/charts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ModuleGate from "@/components/ModuleGate";
import { useToast } from "@/components/ToastProvider";
import { ComingSoonStrip } from "@/components/common/ComingSoon";
import { useViewMode } from "@/context/ViewModeContext";
import {
  appraisalApi,
  AppraisalCycle,
  AppraisalReview,
  AppraisalGoal,
  CycleStats,
  MyReviewPayload,
  FeedbackTarget,
  FeedbackSummary,
} from "@/lib/api/appraisal";

const CYCLE_STYLES: Record<string, string> = {
  DRAFT: "bg-gray-500/15 text-gray-600 border-gray-500/30",
  ACTIVE: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  REVIEW: "bg-blue-500/15 text-blue-600 border-blue-500/30",
  COMPLETED: "bg-purple-500/15 text-purple-600 border-purple-500/30",
  CANCELLED: "bg-red-500/15 text-red-600 border-red-500/30",
};

const REVIEW_STYLES: Record<string, string> = {
  PENDING: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  SELF_SUBMITTED: "bg-blue-500/15 text-blue-600 border-blue-500/30",
  MANAGER_REVIEWED: "bg-purple-500/15 text-purple-600 border-purple-500/30",
  ACKNOWLEDGED: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
};

const OUTCOME_ICONS: Record<string, any> = {
  SALARY_REVISION: TrendingUp,
  PROMOTION: Briefcase,
  TRAINING: GraduationCap,
  BONUS: Banknote,
  PIP: ShieldAlert,
};

const dateFmt = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const RatingStars = ({
  value,
  onChange,
  readOnly,
}: {
  value: number | null | undefined;
  onChange?: (v: number) => void;
  readOnly?: boolean;
}) => (
  <div className="flex items-center gap-0.5">
    {[1, 2, 3, 4, 5].map((s) => (
      <button
        key={s}
        type="button"
        disabled={readOnly}
        onClick={() => onChange?.(s)}
        className={readOnly ? "cursor-default" : "transition hover:scale-110"}
      >
        <Star
          className={`h-5 w-5 ${
            value && s <= value ? "fill-amber-500 text-amber-500" : "text-muted-foreground/40"
          }`}
        />
      </button>
    ))}
  </div>
);

function AppraisalPageInner() {
  const { user } = useViewMode();
  const { toast } = useToast();
  const isAdmin =
    user?.role === "SUPER_ADMIN" || user?.role === "OWNER" || user?.role === "HR_HEAD";
  const isManager = user?.role === "MANAGER";
  const isConsole = isAdmin || isManager;

  const [loading, setLoading] = useState(true);
  const [myLoading, setMyLoading] = useState(true);
  const [cycles, setCycles] = useState<AppraisalCycle[]>([]);
  const [activeCycleId, setActiveCycleId] = useState<string | null>(null);
  const [stats, setStats] = useState<CycleStats | null>(null);
  const [reviews, setReviews] = useState<AppraisalReview[]>([]);
  const [myData, setMyData] = useState<MyReviewPayload | null>(null);
  const [targets, setTargets] = useState<FeedbackTarget[]>([]);

  // dialogs
  const [busy, setBusy] = useState(false);
  const [showCycleForm, setShowCycleForm] = useState(false);
  const [cycleForm, setCycleForm] = useState({
    name: "",
    description: "",
    periodStart: "",
    periodEnd: "",
    selfReviewDue: "",
    managerReviewDue: "",
  });
  const [managerReview, setManagerReview] = useState<{
    review: AppraisalReview;
    rating: number;
    comments: string;
  } | null>(null);
  const [finalizeData, setFinalizeData] = useState<{
    review: AppraisalReview;
    rating: number;
    comments: string;
  } | null>(null);
  const [feedbackForm, setFeedbackForm] = useState<{
    target: FeedbackTarget;
    rating: number;
    strengths: string;
    improvements: string;
    comment: string;
    anonymous: boolean;
  } | null>(null);
  const [goalForm, setGoalForm] = useState<{
    title: string;
    kra: string;
    description: string;
    weight: string;
    target: string;
    dueDate: string;
  } | null>(null);
  const [outcomeForm, setOutcomeForm] = useState<{
    review: AppraisalReview;
    type: string;
    description: string;
    revisionPercent: string;
    newDesignation: string;
    effectiveDate: string;
    bonusAmount: string;
  } | null>(null);
  const [outcomeEdit, setOutcomeEdit] = useState<{
    id: string;
    status: string;
    description: string;
  } | null>(null);
  const [showFeedbackAbout, setShowFeedbackAbout] = useState<{
    name: string;
    data: FeedbackSummary;
  } | null>(null);

  const activeCycle = cycles.find((c) => c.id === activeCycleId) || null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await appraisalApi.cycles();
      setCycles(list);
      const preferred =
        list.find((c) => c.status === "ACTIVE") ||
        list.find((c) => c.status === "REVIEW") ||
        list[0];
      setActiveCycleId((prev) => prev || preferred?.id || null);
    } catch (e: any) {
      toast({
        title: "Could not load appraisal cycles",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadCycleData = useCallback(async () => {
    if (!activeCycleId) return;
    const jobs: Promise<any>[] = [];
    setMyLoading(true);
    if (isConsole) {
      jobs.push(
        appraisalApi.stats(activeCycleId).then(setStats).catch(() => setStats(null)),
        appraisalApi.reviews(activeCycleId).then(setReviews).catch(() => setReviews([])),
      );
    }
    jobs.push(
      appraisalApi.myReview(activeCycleId).then(setMyData).catch(() => setMyData(null)),
    );
    if (activeCycle && ["ACTIVE", "REVIEW"].includes(activeCycle.status)) {
      jobs.push(appraisalApi.feedbackTargets(activeCycleId).then(setTargets).catch(() => setTargets([])));
    }
    await Promise.all(jobs);
    setMyLoading(false);
  }, [activeCycleId, isConsole, activeCycle?.status]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadCycleData();
  }, [loadCycleData]);

  const createCycle = async () => {
    if (!cycleForm.name.trim() || !cycleForm.periodStart || !cycleForm.periodEnd) {
      toast({ title: "Name, start and end are required", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const c = await appraisalApi.createCycle({
        name: cycleForm.name,
        description: cycleForm.description || undefined,
        periodStart: cycleForm.periodStart,
        periodEnd: cycleForm.periodEnd,
        selfReviewDue: cycleForm.selfReviewDue || undefined,
        managerReviewDue: cycleForm.managerReviewDue || undefined,
      });
      toast({ title: "Cycle created as draft" });
      setShowCycleForm(false);
      setCycleForm({
        name: "",
        description: "",
        periodStart: "",
        periodEnd: "",
        selfReviewDue: "",
        managerReviewDue: "",
      });
      await load();
      setActiveCycleId(c.id);
    } catch (e: any) {
      toast({
        title: "Could not create cycle",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const cycleAction = async (id: string, action: "activate" | "reviewStage" | "complete" | "cancel" | "deleteCycle") => {
    if (action === "deleteCycle" && !confirm("Delete this cycle? Only drafts/cancelled can be deleted.")) return;
    if (action === "cancel" && !confirm("Cancel this cycle? In-flight reviews will be stopped.")) return;
    if (action === "complete" && !confirm("Complete this cycle? Reviews become final.")) return;
    try {
      if (action === "activate") await appraisalApi.activate(id);
      else if (action === "reviewStage") await appraisalApi.reviewStage(id);
      else if (action === "complete") await appraisalApi.complete(id);
      else if (action === "cancel") await appraisalApi.cancel(id);
      else await appraisalApi.deleteCycle(id);
      toast({ title: `Cycle ${action.replace("Stage", " stage").replace("Cycle", " deleted")}` });
      await load();
    } catch (e: any) {
      toast({
        title: "Action failed",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const submitManagerReview = async () => {
    if (!managerReview) return;
    if (!managerReview.rating) {
      toast({ title: "Pick a rating", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await appraisalApi.submitManagerReview(managerReview.review.id, {
        managerRating: managerReview.rating,
        managerComments: managerReview.comments || undefined,
      });
      toast({ title: "Manager review submitted" });
      setManagerReview(null);
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not submit review",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const submitFinalize = async () => {
    if (!finalizeData) return;
    setBusy(true);
    try {
      await appraisalApi.finalize(finalizeData.review.id, {
        finalRating: finalizeData.rating,
        finalComments: finalizeData.comments || undefined,
      });
      toast({ title: "Final rating recorded" });
      setFinalizeData(null);
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not finalize",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const submitAck = async () => {
    const review = myData?.review;
    if (!review) return;
    setBusy(true);
    try {
      await appraisalApi.acknowledge(review.id);
      toast({ title: "Review acknowledged" });
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not acknowledge",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const submitFeedback = async () => {
    if (!feedbackForm || !activeCycleId) return;
    if (!feedbackForm.rating) {
      toast({ title: "Pick a rating", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await appraisalApi.submitFeedback(activeCycleId, {
        aboutEmployeeId: feedbackForm.target.id,
        rating: feedbackForm.rating,
        strengths: feedbackForm.strengths || undefined,
        improvements: feedbackForm.improvements || undefined,
        comment: feedbackForm.comment || undefined,
        anonymous: feedbackForm.anonymous,
      });
      toast({ title: "Feedback submitted" });
      setFeedbackForm(null);
      const t = await appraisalApi.feedbackTargets(activeCycleId);
      setTargets(t);
    } catch (e: any) {
      toast({
        title: "Could not submit feedback",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const createGoal = async () => {
    if (!goalForm || !activeCycleId) return;
    if (!goalForm.title.trim()) {
      toast({ title: "Goal title is required", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await appraisalApi.createGoal(activeCycleId, {
        title: goalForm.title,
        kra: goalForm.kra || undefined,
        description: goalForm.description || undefined,
        weight: Number(goalForm.weight) || 20,
        target: goalForm.target || undefined,
        dueDate: goalForm.dueDate || undefined,
      });
      toast({ title: "Goal added" });
      setGoalForm(null);
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not add goal",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const updateGoal = async (goal: AppraisalGoal, patch: Record<string, unknown>) => {
    try {
      await appraisalApi.updateGoal(goal.id, patch);
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not update goal",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const deleteGoal = async (goal: AppraisalGoal) => {
    if (!confirm(`Delete goal "${goal.title}"? This cannot be undone.`)) return;
    try {
      await appraisalApi.deleteGoal(goal.id);
      toast({ title: "Goal deleted" });
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not delete goal",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const submitOutcomeUpdate = async () => {
    if (!outcomeEdit) return;
    setBusy(true);
    try {
      await appraisalApi.updateOutcome(outcomeEdit.id, {
        status: outcomeEdit.status,
        description: outcomeEdit.description || undefined,
      });
      toast({ title: "Outcome updated" });
      setOutcomeEdit(null);
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not update outcome",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const submitSelfReview = async () => {
    const review = myData?.review;
    if (!review) return;
    setBusy(true);
    try {
      await appraisalApi.submitSelfReview(review.id, {
        selfRating: review.selfRating || 3,
        selfComments: review.selfComments || undefined,
      });
      toast({ title: "Self review submitted" });
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not submit self review",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const saveSelfDraft = async (patch: { selfRating?: number; selfComments?: string }) => {
    // optimistic local edit before final submit
    if (!myData?.review) return;
    setMyData({
      ...myData,
      review: { ...myData.review, ...patch } as any,
    });
  };

  const submitOutcome = async () => {
    if (!outcomeForm) return;
    setBusy(true);
    try {
      await appraisalApi.addOutcome(outcomeForm.review.id, {
        type: outcomeForm.type,
        description: outcomeForm.description || undefined,
        revisionPercent: outcomeForm.revisionPercent ? Number(outcomeForm.revisionPercent) : undefined,
        newDesignation: outcomeForm.newDesignation || undefined,
        effectiveDate: outcomeForm.effectiveDate || undefined,
        bonusAmount: outcomeForm.bonusAmount ? Number(outcomeForm.bonusAmount) : undefined,
      });
      toast({ title: "Outcome recorded" });
      setOutcomeForm(null);
      loadCycleData();
    } catch (e: any) {
      toast({
        title: "Could not record outcome",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const viewFeedbackAbout = async (employeeId: string, name: string) => {
    if (!activeCycleId) return;
    try {
      const data = await appraisalApi.feedbackAbout(activeCycleId, employeeId);
      setShowFeedbackAbout({ name, data });
    } catch {
      toast({ title: "Could not load feedback", variant: "destructive" });
    }
  };

  const myGoalsWeight = useMemo(
    () => (myData?.goals || []).reduce((s, g) => s + (g.weight || 0), 0),
    [myData],
  );

  if (loading) {
    return (
      <ModuleGate moduleKey="appraisal">
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </ModuleGate>
    );
  }

  return (
    <ModuleGate moduleKey="appraisal">
      <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-primary/10 p-2.5">
              <Target className="h-5 w-5 text-primary" />
            </div>
            <div>
              {/* v3.16.0: employees get a clean "My Performance" header instead
                  of the admin console title */}
              <h1 className="text-xl font-semibold tracking-tight">
                {isConsole ? "Performance Management" : "My Performance"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {isConsole
                  ? "Goals, reviews, 360 feedback and outcomes"
                  : "Your goals, self review, manager rating and peer feedback"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              className="h-9 rounded-md border bg-transparent px-2.5 text-sm"
              value={activeCycleId || ""}
              onChange={(e) => setActiveCycleId(e.target.value || null)}
            >
              <option value="">Select cycle</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status})
                </option>
              ))}
            </select>
            {isAdmin && (
              <Button size="sm" onClick={() => setShowCycleForm(true)}>
                <Plus className="mr-1.5 h-4 w-4" /> New cycle
              </Button>
            )}
          </div>
        </div>

        {/* AI Studio cross-links: goal suggestions + calibration preview (v3.9.6)
            v3.16.0: admins only — AI Studio is no longer an employee surface */}
        {isAdmin && (
          <ComingSoonStrip
            title="AI goal & KRA suggestions + calibration toolkit"
            description="SMART goal suggestions per department/seniority, plus a 9-box calibration and bell-curve normalisation workspace — both preview in AI Studio today."
            href="/workspace/ai"
            hrefLabel="Open AI Studio"
          />
        )}

        {cycles.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center">
              <ClipboardList className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">
                No appraisal cycles yet.
                {isAdmin
                  ? ' Create the first cycle with "New cycle".'
                  : " HR will launch one soon."}
              </p>
            </CardContent>
          </Card>
        ) : !activeCycle ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Select a cycle from the dropdown.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {/* Cycle banner + admin actions */}
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold">{activeCycle.name}</h2>
                    <Badge variant="outline" className={CYCLE_STYLES[activeCycle.status]}>
                      {activeCycle.status}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {dateFmt(activeCycle.periodStart)} → {dateFmt(activeCycle.periodEnd)}
                    {activeCycle.selfReviewDue && ` · self review due ${dateFmt(activeCycle.selfReviewDue)}`}
                    {activeCycle.managerReviewDue && ` · manager review due ${dateFmt(activeCycle.managerReviewDue)}`}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex flex-wrap gap-2">
                    {activeCycle.status === "DRAFT" && (
                      <Button size="sm" onClick={() => cycleAction(activeCycle.id, "activate")}>
                        Launch cycle
                      </Button>
                    )}
                    {activeCycle.status === "ACTIVE" && (
                      <Button variant="outline" size="sm" onClick={() => cycleAction(activeCycle.id, "reviewStage")}>
                        Move to calibration
                      </Button>
                    )}
                    {["ACTIVE", "REVIEW"].includes(activeCycle.status) && (
                      <Button variant="outline" size="sm" onClick={() => cycleAction(activeCycle.id, "complete")}>
                        Complete
                      </Button>
                    )}
                    {!["COMPLETED"].includes(activeCycle.status) && (
                      <Button variant="ghost" size="sm" onClick={() => cycleAction(activeCycle.id, "cancel")}>
                        Cancel
                      </Button>
                    )}
                    {["DRAFT", "CANCELLED"].includes(activeCycle.status) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => cycleAction(activeCycle.id, "deleteCycle")}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5 text-red-500" /> Delete
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Admin console stats */}
            {isConsole && stats && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard icon={<Users className="h-4 w-4 text-blue-600" />} label="Reviews" value={String(stats.totalReviews)} />
                <StatCard icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />} label="Completion" value={`${stats.completionRate}%`} />
                <StatCard icon={<Star className="h-4 w-4 text-amber-500" />} label="Avg manager rating" value={stats.averageManagerRating != null ? `${stats.averageManagerRating} / 5` : "—"} />
                <StatCard icon={<BarChart3 className="h-4 w-4 text-purple-600" />} label="Avg final rating" value={stats.averageFinalRating != null ? `${stats.averageFinalRating} / 5` : "—"} />
              </div>
            )}

            {/* v3.16.0: employee "My Performance" score summary — employees see
                their own scores (self / manager / final / peer avg) instead of
                the admin console stats */}
            {!isConsole && myData && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard icon={<Star className="h-4 w-4 text-amber-500" />} label="My self rating" value={myData.review?.selfRating ? `${myData.review.selfRating} / 5` : "Not yet"} />
                <StatCard icon={<Users className="h-4 w-4 text-blue-600" />} label="Manager rating" value={myData.review?.managerRating ? `${myData.review.managerRating} / 5` : "Pending"} />
                <StatCard icon={<Award className="h-4 w-4 text-purple-600" />} label="Final rating" value={myData.review?.finalRating ? `${myData.review.finalRating} / 5` : "—"} />
                <StatCard icon={<MessageSquareQuote className="h-4 w-4 text-emerald-600" />} label="Peer feedback" value={myData.feedback.averageRating != null ? `${myData.feedback.averageRating} / 5` : `${myData.feedback.count} received`} />
              </div>
            )}

            {/* Admin console — rating distribution + review status mix (v3.14.0) */}
            {isConsole && stats && (stats.distribution?.length > 0 || Object.keys(stats.byStatus || {}).length > 0) && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {(stats.distribution?.length ?? 0) > 0 && (
                  <SectionCard title="Rating distribution" subtitle="Manager / final ratings recorded in this cycle">
                    <HBars
                      data={stats.distribution.map((d) => ({ label: `${d.rating} ★`, value: d.count }))}
                    />
                  </SectionCard>
                )}
                {Object.keys(stats.byStatus || {}).length > 0 && (
                  <SectionCard title="Review status mix" subtitle={`${stats.totalReviews} review(s) in the cycle`}>
                    <DonutChart
                      data={Object.entries(stats.byStatus).map(([label, value]) => ({
                        label: label.replace(/_/g, " ").toLowerCase(),
                        value,
                      }))}
                      centerValue={String(stats.totalReviews)}
                      centerLabel="reviews"
                    />
                  </SectionCard>
                )}
              </div>
            )}

            {/* Reviews console (admin + manager) */}
            {isConsole && (
              <Card>
                <CardContent className="p-0">
                  <div className="border-b px-4 py-3 text-sm font-semibold">Review console</div>
                  {reviews.length === 0 ? (
                    <div className="py-10 text-center text-sm text-muted-foreground">
                      {isAdmin
                        ? "Launch the cycle to generate a review for every active employee."
                        : "No direct-report reviews in this cycle yet."}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="px-4 py-2.5">Employee</th>
                            <th className="px-4 py-2.5">Branch</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">Self</th>
                            <th className="px-4 py-2.5">Manager</th>
                            <th className="px-4 py-2.5">Final</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reviews.map((r) => (
                            <tr key={r.id} className="border-b last:border-0 hover:bg-muted/40">
                              <td className="px-4 py-2.5">
                                <div className="font-medium">
                                  {r.employee.firstName} {r.employee.lastName}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {r.employee.designation?.name || r.employee.email}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge variant="outline" className="text-[10px] font-medium bg-muted/40">
                                  {(r.employee as any)?.department?.branch?.name || "—"}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge variant="outline" className={REVIEW_STYLES[r.status]}>
                                  {r.status.replace("_", " ")}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5">
                                {r.selfRating ? <RatingStars value={r.selfRating} readOnly /> : "—"}
                              </td>
                              <td className="px-4 py-2.5">
                                {r.managerRating ? <RatingStars value={r.managerRating} readOnly /> : "—"}
                              </td>
                              <td className="px-4 py-2.5">
                                {r.finalRating ? <RatingStars value={r.finalRating} readOnly /> : "—"}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => viewFeedbackAbout(r.employeeId, `${r.employee.firstName} ${r.employee.lastName}`)}
                                  >
                                    <MessageSquareQuote className="mr-1 h-3.5 w-3.5" /> 360
                                  </Button>
                                  {["SELF_SUBMITTED"].includes(r.status) && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        setManagerReview({ review: r, rating: 3, comments: "" })
                                      }
                                    >
                                      Review
                                    </Button>
                                  )}
                                  {isAdmin && ["MANAGER_REVIEWED", "ACKNOWLEDGED"].includes(r.status) && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        setFinalizeData({
                                          review: r,
                                          rating: r.finalRating || r.managerRating || 3,
                                          comments: r.finalComments || "",
                                        })
                                      }
                                    >
                                      Finalize
                                    </Button>
                                  )}
                                  {isAdmin && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        setOutcomeForm({
                                          review: r,
                                          type: "SALARY_REVISION",
                                          description: "",
                                          revisionPercent: "",
                                          newDesignation: "",
                                          effectiveDate: "",
                                          bonusAmount: "",
                                        })
                                      }
                                    >
                                      <Trophy className="mr-1 h-3.5 w-3.5" /> Outcome
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* My appraisal (employee view) */}
            {myData && (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardContent className="p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold">My goals ({myGoalsWeight}% weight)</h3>
                      {["DRAFT", "ACTIVE"].includes(activeCycle.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setGoalForm({
                              title: "",
                              kra: "",
                              description: "",
                              weight: "20",
                              target: "",
                              dueDate: "",
                            })
                          }
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" /> Add goal
                        </Button>
                      )}
                    </div>
                    {(myData.goals || []).length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        No goals yet. Add your goals/KRAs for this cycle.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {myData.goals.map((g) => (
                          <GoalRow
                            key={g.id}
                            goal={g}
                            onUpdate={updateGoal}
                            onDelete={isAdmin ? deleteGoal : undefined}
                          />
                        ))}
                      </div>
                    )}

                    {/* Self review */}
                    {myData.review && (
                      <div className="mt-4 border-t pt-3">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-sm font-semibold">My self review</h3>
                          <Badge variant="outline" className={REVIEW_STYLES[myData.review.status]}>
                            {myData.review.status.replace("_", " ")}
                          </Badge>
                        </div>
                        {["PENDING", "SELF_SUBMITTED"].includes(myData.review.status) &&
                        ["ACTIVE", "REVIEW"].includes(activeCycle.status) ? (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-3">
                              <span className="text-sm text-muted-foreground">Overall self rating:</span>
                              <RatingStars
                                value={myData.review.selfRating}
                                onChange={(v) => saveSelfDraft({ selfRating: v })}
                              />
                            </div>
                            <textarea
                              className="min-h-[70px] w-full resize-none rounded-md border bg-transparent px-3 py-2 text-sm"
                              placeholder="Summarise your achievements this period…"
                              value={myData.review.selfComments || ""}
                              onChange={(e) => saveSelfDraft({ selfComments: e.target.value })}
                            />
                            <Button
                              size="sm"
                              onClick={submitSelfReview}
                              disabled={!myData.review.selfRating || busy}
                            >
                              <Send className="mr-1.5 h-3.5 w-3.5" /> Submit self review
                            </Button>
                          </div>
                        ) : (
                          <div className="space-y-1 text-sm">
                            {myData.review.selfRating && (
                              <RatingStars value={myData.review.selfRating} readOnly />
                            )}
                            {myData.review.selfComments && (
                              <p className="text-muted-foreground">{myData.review.selfComments}</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Manager result + acknowledge */}
                    {myData.review && myData.review.managerRating && (
                      <div className="mt-4 border-t pt-3">
                        <h3 className="mb-2 text-sm font-semibold">Manager review</h3>
                        <RatingStars value={myData.review.managerRating} readOnly />
                        {myData.review.managerComments && (
                          <p className="mt-1 text-sm text-muted-foreground">{myData.review.managerComments}</p>
                        )}
                        {myData.review.finalRating && (
                          <p className="mt-2 text-sm">
                            <span className="font-medium">Final rating:</span>{" "}
                            <RatingStars value={myData.review.finalRating} readOnly />
                          </p>
                        )}
                        {myData.review.outcomes?.length > 0 && (
                          <div className="mt-3 space-y-1.5">
                            {myData.review.outcomes.map((o) => {
                              const Icon = OUTCOME_ICONS[o.type] || Trophy;
                              return (
                                <div
                                  key={o.id}
                                  className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm"
                                >
                                  <Icon className="h-4 w-4 text-primary" />
                                  <span>{(o.type || "").replace("_", " ").toLowerCase()}</span>
                                  {o.revisionPercent != null && <span>+{o.revisionPercent}%</span>}
                                  {o.newDesignation && <span>→ {o.newDesignation}</span>}
                                  {isAdmin && (
                                    <button
                                      className="text-[10px] font-medium text-primary underline"
                                      onClick={() =>
                                        setOutcomeEdit({ id: o.id, status: o.status, description: o.description || "" })
                                      }
                                    >
                                      Edit
                                    </button>
                                  )}
                                  <Badge variant="outline" className="text-[10px]">
                                    {o.status}
                                  </Badge>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {myData.review.status === "MANAGER_REVIEWED" && (
                          <Button
                            size="sm"
                            className="mt-3"
                            onClick={submitAck}
                            disabled={busy}
                          >
                            <Check className="mr-1.5 h-3.5 w-3.5" /> Acknowledge review
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-4">
                    <h3 className="mb-1 text-sm font-semibold">Peer feedback about me</h3>
                    <div className="mb-3 flex items-center gap-3 text-sm text-muted-foreground">
                      <span>
                        {myData.feedback.count} submission{myData.feedback.count !== 1 ? "s" : ""}
                      </span>
                      {myData.feedback.averageRating != null && (
                        <span className="flex items-center gap-1">
                          <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
                          avg {myData.feedback.averageRating} / 5
                        </span>
                      )}
                    </div>
                    {myData.feedback.items.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        No peer feedback yet.
                      </p>
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto">
                        {myData.feedback.items.map((f) => (
                          <div key={f.id} className="rounded-md border px-3 py-2 text-sm">
                            <div className="flex items-center justify-between">
                              <span className="font-medium">{f.from?.name}</span>
                              <RatingStars value={f.rating} readOnly />
                            </div>
                            {f.strengths && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                <span className="font-medium text-emerald-600">Strengths:</span>{" "}
                                {f.strengths}
                              </p>
                            )}
                            {f.improvements && (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                <span className="font-medium text-amber-600">Improve:</span>{" "}
                                {f.improvements}
                              </p>
                            )}
                            {f.comment && (
                              <p className="mt-0.5 text-xs text-muted-foreground">{f.comment}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Give feedback */}
                    {["ACTIVE", "REVIEW"].includes(activeCycle.status) && targets.length > 0 && (
                      <div className="mt-4 border-t pt-3">
                        <h3 className="mb-2 text-sm font-semibold">Give peer feedback</h3>
                        <div className="max-h-56 space-y-1 overflow-y-auto">
                          {targets.map((t) => (
                            <div key={t.id} className="flex items-center justify-between rounded-md border px-3 py-1.5">
                              <div>
                                <div className="text-sm">{t.name}</div>
                                <div className="text-xs text-muted-foreground">
                                  {t.designation?.name || t.email}
                                </div>
                              </div>
                              {t.feedbackGiven ? (
                                <Badge variant="outline" className="text-[10px]">
                                  <Check className="mr-0.5 h-3 w-3" /> Given
                                </Badge>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setFeedbackForm({
                                      target: t,
                                      rating: 0,
                                      strengths: "",
                                      improvements: "",
                                      comment: "",
                                      anonymous: true,
                                    })
                                  }
                                >
                                  Rate
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* v3.16.0: employees without a review record in this cycle — a clear
                empty state instead of a bare cycle banner */}
            {!isConsole && !myData && !myLoading && (
              <Card>
                <CardContent className="py-12 text-center">
                  <ClipboardList className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">
                    No appraisal record for you in this cycle yet. Your goals, self review and
                    ratings will appear here once your manager or HR starts your review.
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>

      {/* Cycle create dialog */}
      <Dialog open={showCycleForm} onOpenChange={setShowCycleForm}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New appraisal cycle</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Name *</Label>
              <Input
                placeholder="H1 2026 Performance Review"
                value={cycleForm.name}
                onChange={(e) => setCycleForm({ ...cycleForm, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Period start *</Label>
                <Input
                  type="date"
                  value={cycleForm.periodStart}
                  onChange={(e) => setCycleForm({ ...cycleForm, periodStart: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Period end *</Label>
                <Input
                  type="date"
                  value={cycleForm.periodEnd}
                  onChange={(e) => setCycleForm({ ...cycleForm, periodEnd: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Self review due</Label>
                <Input
                  type="date"
                  value={cycleForm.selfReviewDue}
                  onChange={(e) => setCycleForm({ ...cycleForm, selfReviewDue: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Manager review due</Label>
                <Input
                  type="date"
                  value={cycleForm.managerReviewDue}
                  onChange={(e) => setCycleForm({ ...cycleForm, managerReviewDue: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Description</Label>
              <Input
                value={cycleForm.description}
                onChange={(e) => setCycleForm({ ...cycleForm, description: e.target.value })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowCycleForm(false)}>
              Cancel
            </Button>
            <Button onClick={createCycle} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Create cycle
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Manager review dialog */}
      <Dialog open={!!managerReview} onOpenChange={(v) => !v && setManagerReview(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manager review</DialogTitle>
          </DialogHeader>
          {managerReview && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {managerReview.review.employee.firstName} {managerReview.review.employee.lastName}
                {managerReview.review.selfRating && (
                  <>
                    {" "}· self rating:{" "}
                    <span className="font-medium">{managerReview.review.selfRating}/5</span>
                  </>
                )}
              </p>
              {managerReview.review.selfComments && (
                <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  <span className="mb-0.5 block text-xs font-medium text-muted-foreground">
                    Employee self assessment
                  </span>
                  {managerReview.review.selfComments}
                </div>
              )}
              <div className="space-y-1">
                <Label>Your rating</Label>
                <RatingStars
                  value={managerReview.rating}
                  onChange={(v) => setManagerReview({ ...managerReview, rating: v })}
                />
              </div>
              <div className="space-y-1">
                <Label>Comments</Label>
                <textarea
                  className="min-h-[80px] w-full resize-none rounded-md border bg-transparent px-3 py-2 text-sm"
                  placeholder="Performance summary, achievements, development areas…"
                  value={managerReview.comments}
                  onChange={(e) => setManagerReview({ ...managerReview, comments: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setManagerReview(null)}>
              Cancel
            </Button>
            <Button onClick={submitManagerReview} disabled={busy}>
              Submit review
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Finalize dialog */}
      <Dialog open={!!finalizeData} onOpenChange={(v) => !v && setFinalizeData(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Finalize review</DialogTitle>
          </DialogHeader>
          {finalizeData && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {finalizeData.review.employee.firstName} {finalizeData.review.employee.lastName} ·
                manager rated {finalizeData.review.managerRating ?? "—"}/5
              </p>
              <div className="space-y-1">
                <Label>Final rating</Label>
                <RatingStars
                  value={finalizeData.rating}
                  onChange={(v) => setFinalizeData({ ...finalizeData, rating: v })}
                />
              </div>
              <div className="space-y-1">
                <Label>Final comments</Label>
                <textarea
                  className="min-h-[70px] w-full resize-none rounded-md border bg-transparent px-3 py-2 text-sm"
                  value={finalizeData.comments}
                  onChange={(e) => setFinalizeData({ ...finalizeData, comments: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFinalizeData(null)}>
              Cancel
            </Button>
            <Button onClick={submitFinalize} disabled={busy}>
              Save final rating
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Peer feedback dialog */}
      <Dialog open={!!feedbackForm} onOpenChange={(v) => !v && setFeedbackForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Peer feedback</DialogTitle>
          </DialogHeader>
          {feedbackForm && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">About {feedbackForm.target.name}</p>
              <div className="space-y-1">
                <Label>Rating</Label>
                <RatingStars
                  value={feedbackForm.rating || null}
                  onChange={(v) => setFeedbackForm({ ...feedbackForm, rating: v })}
                />
              </div>
              <div className="space-y-1">
                <Label>Strengths</Label>
                <Input
                  value={feedbackForm.strengths}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, strengths: e.target.value })}
                  placeholder="What does this person do well?"
                />
              </div>
              <div className="space-y-1">
                <Label>Areas to improve</Label>
                <Input
                  value={feedbackForm.improvements}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, improvements: e.target.value })}
                  placeholder="Where can they grow?"
                />
              </div>
              <div className="space-y-1">
                <Label>Comment</Label>
                <Input
                  value={feedbackForm.comment}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, comment: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={feedbackForm.anonymous}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, anonymous: e.target.checked })}
                />
                Submit anonymously
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFeedbackForm(null)}>
              Cancel
            </Button>
            <Button onClick={submitFeedback} disabled={busy}>
              Submit feedback
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Goal dialog */}
      <Dialog open={!!goalForm} onOpenChange={(v) => !v && setGoalForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add goal / KRA</DialogTitle>
          </DialogHeader>
          {goalForm && (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <Label>Title *</Label>
                <Input
                  value={goalForm.title}
                  onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })}
                  placeholder="Reduce support response time to < 2h"
                />
              </div>
              <div className="space-y-1">
                <Label>KRA / category</Label>
                <Input
                  value={goalForm.kra}
                  onChange={(e) => setGoalForm({ ...goalForm, kra: e.target.value })}
                  placeholder="Customer Success"
                />
              </div>
              <div className="space-y-1">
                <Label>Weight (%)</Label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  value={goalForm.weight}
                  onChange={(e) => setGoalForm({ ...goalForm, weight: e.target.value })}
                />
              </div>
              <div className="col-span-2 space-y-1">
                <Label>Success target</Label>
                <Input
                  value={goalForm.target}
                  onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })}
                  placeholder="Measurable target…"
                />
              </div>
              <div className="space-y-1">
                <Label>Due date</Label>
                <Input
                  type="date"
                  value={goalForm.dueDate}
                  onChange={(e) => setGoalForm({ ...goalForm, dueDate: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setGoalForm(null)}>
              Cancel
            </Button>
            <Button onClick={createGoal} disabled={busy}>
              Add goal
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Outcome dialog */}
      <Dialog open={!!outcomeForm} onOpenChange={(v) => !v && setOutcomeForm(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record outcome</DialogTitle>
          </DialogHeader>
          {outcomeForm && (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <Label>Type</Label>
                <select
                  className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                  value={outcomeForm.type}
                  onChange={(e) => setOutcomeForm({ ...outcomeForm, type: e.target.value })}
                >
                  <option value="SALARY_REVISION">Salary revision</option>
                  <option value="PROMOTION">Promotion</option>
                  <option value="TRAINING">Training recommendation</option>
                  <option value="BONUS">Bonus</option>
                  <option value="PIP">Performance improvement plan</option>
                </select>
              </div>
              {outcomeForm.type === "SALARY_REVISION" && (
                <div className="space-y-1">
                  <Label>Revision (%)</Label>
                  <Input
                    type="number"
                    value={outcomeForm.revisionPercent}
                    onChange={(e) => setOutcomeForm({ ...outcomeForm, revisionPercent: e.target.value })}
                  />
                </div>
              )}
              {outcomeForm.type === "PROMOTION" && (
                <div className="space-y-1">
                  <Label>New designation</Label>
                  <Input
                    value={outcomeForm.newDesignation}
                    onChange={(e) => setOutcomeForm({ ...outcomeForm, newDesignation: e.target.value })}
                  />
                </div>
              )}
              {outcomeForm.type === "BONUS" && (
                <div className="space-y-1">
                  <Label>Bonus amount (₹)</Label>
                  <Input
                    type="number"
                    value={outcomeForm.bonusAmount}
                    onChange={(e) => setOutcomeForm({ ...outcomeForm, bonusAmount: e.target.value })}
                  />
                </div>
              )}
              <div className="space-y-1">
                <Label>Effective date</Label>
                <Input
                  type="date"
                  value={outcomeForm.effectiveDate}
                  onChange={(e) => setOutcomeForm({ ...outcomeForm, effectiveDate: e.target.value })}
                />
              </div>
              <div className="col-span-2 space-y-1">
                <Label>Description / notes</Label>
                <textarea
                  className="min-h-[60px] w-full resize-none rounded-md border bg-transparent px-3 py-2 text-sm"
                  value={outcomeForm.description}
                  onChange={(e) => setOutcomeForm({ ...outcomeForm, description: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOutcomeForm(null)}>
              Cancel
            </Button>
            <Button onClick={submitOutcome} disabled={busy}>
              Record outcome
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Outcome edit dialog (updateOutcome) */}
      <Dialog open={!!outcomeEdit} onOpenChange={(v) => !v && setOutcomeEdit(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Update outcome</DialogTitle>
          </DialogHeader>
          {outcomeEdit && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Status</Label>
                <select
                  className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                  value={outcomeEdit.status}
                  onChange={(e) => setOutcomeEdit({ ...outcomeEdit, status: e.target.value })}
                >
                  <option value="PROPOSED">Proposed</option>
                  <option value="APPROVED">Approved</option>
                  <option value="IMPLEMENTED">Implemented</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Description / notes</Label>
                <textarea
                  className="min-h-[60px] w-full resize-none rounded-md border bg-transparent px-3 py-2 text-sm"
                  value={outcomeEdit.description}
                  onChange={(e) => setOutcomeEdit({ ...outcomeEdit, description: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOutcomeEdit(null)}>
              Cancel
            </Button>
            <Button onClick={submitOutcomeUpdate} disabled={busy}>
              Save outcome
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Feedback about dialog */}
      <Dialog open={!!showFeedbackAbout} onOpenChange={(v) => !v && setShowFeedbackAbout(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>360 feedback — {showFeedbackAbout?.name}</DialogTitle>
          </DialogHeader>
          {showFeedbackAbout && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {showFeedbackAbout.data.count} submission
                {showFeedbackAbout.data.count !== 1 ? "s" : ""}
                {showFeedbackAbout.data.averageRating != null &&
                  ` · avg ${showFeedbackAbout.data.averageRating}/5`}
              </p>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {showFeedbackAbout.data.items.map((f) => (
                  <div key={f.id} className="rounded-md border px-3 py-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{f.from?.name || "Peer"}</span>
                      <RatingStars value={f.rating} readOnly />
                    </div>
                    {f.comment && <p className="mt-1 text-xs text-muted-foreground">{f.comment}</p>}
                    {f.strengths && (
                      <p className="text-xs text-muted-foreground">Strengths: {f.strengths}</p>
                    )}
                    {f.improvements && (
                      <p className="text-xs text-muted-foreground">Improve: {f.improvements}</p>
                    )}
                  </div>
                ))}
                {showFeedbackAbout.data.items.length === 0 && (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No feedback collected yet.
                  </p>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </ModuleGate>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-3.5">
        <div className="rounded-lg bg-muted p-2">{icon}</div>
        <div>
          <div className="text-lg font-semibold leading-none">{value}</div>
          <div className="mt-1 text-xs text-muted-foreground">{label}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function GoalRow({
  goal,
  onUpdate,
  onDelete,
}: {
  goal: AppraisalGoal;
  onUpdate: (goal: AppraisalGoal, patch: Record<string, unknown>) => void;
  onDelete?: (goal: AppraisalGoal) => void;
}) {
  return (
    <div className="rounded-lg border px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{goal.title}</div>
          <div className="text-xs text-muted-foreground">
            {goal.kra || "General"} · {goal.weight}% weight · due {dateFmt(goal.dueDate)}
          </div>
        </div>
        <Badge
          variant="outline"
          className={
            goal.status === "ACTIVE"
              ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/30"
              : goal.status === "COMPLETED"
                ? "bg-blue-500/15 text-blue-600 border-blue-500/30"
                : "bg-gray-500/15 text-gray-600 border-gray-500/30"
          }
        >
          {goal.status}
        </Badge>
      </div>
      {goal.target && (
        <p className="mt-1 text-xs text-muted-foreground">
          Target: {goal.target}
          {goal.achieved ? ` · Achieved: ${goal.achieved}` : ""}
        </p>
      )}
      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${goal.progress}%` }}
          />
        </div>
        <span className="w-9 text-right text-xs text-muted-foreground">{goal.progress}%</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={goal.progress}
          onChange={(e) => onUpdate(goal, { progress: Number(e.target.value) })}
          className="h-1.5 flex-1 accent-[var(--primary)]"
        />
        {goal.status === "DRAFT" && (
          <Button size="sm" variant="outline" onClick={() => onUpdate(goal, { status: "ACTIVE" })}>
            Submit for approval
          </Button>
        )}
        {goal.status !== "COMPLETED" && (
          <Button size="sm" variant="ghost" onClick={() => onUpdate(goal, { status: "COMPLETED" })}>
            <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark complete
          </Button>
        )}
        {onDelete && (
          <Button
            size="sm"
            variant="ghost"
            className="text-red-600"
            onClick={() => onDelete(goal)}
            title="Delete this goal"
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
          </Button>
        )}
      </div>
      {goal.managerComments && (
        <p className="mt-1.5 rounded bg-muted/50 px-2 py-1.5 text-xs text-muted-foreground">
          Manager: {goal.managerComments}
        </p>
      )}
    </div>
  );
}

export default function AppraisalPage() {
  return <AppraisalPageInner />;
}
