"use client";

import React, { useMemo, useState } from "react";
import {
  BarChart3,
  Megaphone,
  ClipboardList,
  LayoutTemplate,
  Plus,
  Trash2,
  Eye,
  Send,
  ThumbsUp,
  Meh,
  ThumbsDown,
  Info,
  Sparkles,
  HeartPulse,
  CalendarClock,
  UsersRound,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ComingSoonCard, ComingSoonBadge } from "@/components/common/ComingSoon";
import { useToast } from "@/components/ToastProvider";

// ---------------------------------------------------------------------------
// Demo analytics (seeded, deterministic)
// ---------------------------------------------------------------------------

const DEMO_TREND = [
  { month: "Jun", enps: 28, participation: 74 },
  { month: "Jul", enps: 33, participation: 79 },
  { month: "Aug", enps: 38, participation: 82 },
  { month: "Sep", enps: 41, participation: 85 },
  { month: "Oct", enps: 45, participation: 87 },
  { month: "Nov", enps: 49, participation: 88 },
];

const DEMO_RESPONSES: { score: number; comment: string; team: string }[] = [
  { score: 9, comment: "Great culture, transparent leadership and real growth here.", team: "Engineering" },
  { score: 10, comment: "Best workplace I have had — flexible hours genuinely work.", team: "Design" },
  { score: 8, comment: "Good balance overall; reviews could be more frequent.", team: "Sales" },
  { score: 9, comment: "Supportive manager, clear goals, quick approvals.", team: "Finance" },
  { score: 6, comment: "Work is fine but the appraisal cycle feels opaque.", team: "Operations" },
  { score: 5, comment: "Slow promotions and the commute policy needs a rethink.", team: "Support" },
  { score: 9, comment: "Learning budget and training modules are excellent.", team: "Engineering" },
  { score: 4, comment: "Understaffed team — weekends get burned too often.", team: "Support" },
  { score: 7, comment: "Pay is okay, culture is strong, tools need upgrades.", team: "Operations" },
  { score: 10, comment: "Proud to recommend — recognition is timely and fair.", team: "Sales" },
];

function enpsOf(responses: { score: number }[]) {
  const promoters = responses.filter((r) => r.score >= 9).length;
  const passives = responses.filter((r) => r.score >= 7 && r.score <= 8).length;
  const detractors = responses.filter((r) => r.score <= 6).length;
  const n = Math.max(responses.length, 1);
  return {
    promoters: Math.round((promoters / n) * 100),
    passives: Math.round((passives / n) * 100),
    detractors: Math.round((detractors / n) * 100),
    enps: Math.round(((promoters - detractors) / n) * 100),
    promotersRaw: promoters,
    passivesRaw: passives,
    detractorsRaw: detractors,
  };
}

// ---------------------------------------------------------------------------
// Template library (FlexiEle-style survey suite)
// ---------------------------------------------------------------------------

const TEMPLATES = [
  { name: "Weekly Pulse", cadence: "Weekly", questions: "2–3 questions", desc: "Two-minute mood check with one open comment — instant sentiment read.", icon: HeartPulse, live: true },
  { name: "eNPS (quarterly)", cadence: "Quarterly", questions: "1 scored + 1 open", desc: "The classic 0–10 recommendation score with an anonymous comment.", icon: ThumbsUp, live: true },
  { name: "Onboarding 30/60/90", cadence: "Per new joiner", questions: "6 questions", desc: "Role clarity, manager support and early retention-gap detection at day 30, 60 and 90.", icon: CalendarClock, live: false },
  { name: "Exit Intelligence", cadence: "On resignation", questions: "5 questions", desc: "Auto-triggers on resignation: exit reasons, manager rating, recommendation score.", icon: UsersRound, live: false },
  { name: "Employee Wellbeing", cadence: "Monthly", questions: "4 questions", desc: "Workload adequacy, stress and burnout indicators with trend tracking.", icon: HeartPulse, live: false },
  { name: "Stay Interview", cadence: "Quarterly (top performers)", questions: "5 questions", desc: "Retention drivers and early flight-risk detection for critical talent.", icon: Megaphone, live: false },
];

interface BuilderQuestion {
  text: string;
  type: "rating" | "text" | "multiple";
  options?: string[];
}

export default function SurveysPage() {
  const { toast } = useToast();

  // Builder
  const [title, setTitle] = useState("November Pulse Check");
  const [questions, setQuestions] = useState<BuilderQuestion[]>([
    { text: "How was your workload this week?", type: "rating" },
    { text: "One thing that could be better?", type: "text" },
  ]);
  const [newQuestion, setNewQuestion] = useState("");
  const [newType, setNewType] = useState<BuilderQuestion["type"]>("rating");
  const [showPreview, setShowPreview] = useState(false);

  const enps = useMemo(() => enpsOf(DEMO_RESPONSES), []);

  const addQuestion = () => {
    if (!newQuestion.trim()) {
      toast({ title: "Enter a question first", variant: "error" });
      return;
    }
    setQuestions((q) => [...q, { text: newQuestion.trim(), type: newType }]);
    setNewQuestion("");
    toast({ title: "Question added", description: "The draft survey now has " + (questions.length + 1) + " questions." });
  };

  const launch = () => {
    toast({
      title: "Survey saved as draft",
      description: "Distribution, reminders and response collection go live with the full Surveys module.",
      variant: "success",
    });
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-primary/10 p-2.5">
            <BarChart3 className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
              Employee Survey <ComingSoonBadge />
            </h1>
            <p className="text-sm text-muted-foreground">
              Listen, understand, act — eNPS, pulse checks and the template library
            </p>
          </div>
        </div>
        <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
          Anonymous by default
        </Badge>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">
            <BarChart3 className="mr-1.5 h-4 w-4" /> Overview
          </TabsTrigger>
          <TabsTrigger value="builder">
            <ClipboardList className="mr-1.5 h-4 w-4" /> Survey Builder
          </TabsTrigger>
          <TabsTrigger value="templates">
            <LayoutTemplate className="mr-1.5 h-4 w-4" /> Templates
          </TabsTrigger>
        </TabsList>

        {/* ---------------- Overview ---------------- */}
        <TabsContent value="overview" className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">eNPS</div>
                <div className="mt-1 text-3xl font-semibold">{enps.enps > 0 ? `+${enps.enps}` : enps.enps}</div>
                <div className="mt-1 text-xs text-emerald-600">▲ +21 pts over 6 months</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Participation</div>
                <div className="mt-1 text-3xl font-semibold">88%</div>
                <div className="mt-1 text-xs text-muted-foreground">2,112 of 2,400 invited</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Promoters</div>
                <div className="mt-1 text-3xl font-semibold text-emerald-600">{enps.promoters}%</div>
                <div className="mt-1 text-xs text-muted-foreground">scored 9–10</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Detractors</div>
                <div className="mt-1 text-3xl font-semibold text-red-500">{enps.detractors}%</div>
                <div className="mt-1 text-xs text-muted-foreground">scored 0–6</div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-4">
              <div className="font-medium mb-3">eNPS & participation trend (last 6 pulses)</div>
              <div className="flex items-end gap-4 h-40">
                {DEMO_TREND.map((t) => (
                  <div key={t.month} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex w-full items-end justify-center gap-1" style={{ height: 120 }}>
                      <div
                        className="w-1/2 rounded-t bg-primary"
                        style={{ height: `${Math.max(6, (t.enps / 60) * 120)}px` }}
                        title={`eNPS ${t.enps}`}
                      />
                      <div
                        className="w-1/3 rounded-t bg-emerald-500/50"
                        style={{ height: `${(t.participation / 100) * 120}px` }}
                        title={`Participation ${t.participation}%`}
                      />
                    </div>
                    <span className="text-xs text-muted-foreground">{t.month}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary" /> eNPS</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/50" /> Participation %</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="font-medium mb-3">Latest pulse — verbatim comments (anonymised)</div>
              <div className="space-y-2.5">
                {DEMO_RESPONSES.map((r, i) => (
                  <div key={i} className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
                    <div className="flex shrink-0 items-center gap-1.5">
                      {r.score >= 9 ? (
                        <ThumbsUp className="h-4 w-4 text-emerald-600" />
                      ) : r.score >= 7 ? (
                        <Meh className="h-4 w-4 text-amber-500" />
                      ) : (
                        <ThumbsDown className="h-4 w-4 text-red-500" />
                      )}
                      <span className="text-sm font-semibold">{r.score}</span>
                    </div>
                    <div className="text-sm">
                      <span className="text-muted-foreground">[{r.team}] </span>
                      {r.comment}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                <Info className="inline h-3.5 w-3.5 mr-1" />
                Responses are anonymised before managers see them; teams are shown only when a segment has 5+
                responses.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------- Builder ---------------- */}
        <TabsContent value="builder" className="mt-4 space-y-4">
          <Card>
            <CardContent className="p-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Survey title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Anonymity</Label>
                  <div className="flex h-9 items-center text-sm text-muted-foreground">
                    Anonymous responses, encrypted at rest
                  </div>
                </div>
              </div>

              <div className="rounded-lg border p-3 space-y-2">
                <div className="text-sm font-medium">Add question</div>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <Input
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                    placeholder="e.g., Do you have the tools to do your job well?"
                    onKeyDown={(e) => e.key === "Enter" && addQuestion()}
                  />
                  <select
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as BuilderQuestion["type"])}
                  >
                    <option value="rating">1–5 rating</option>
                    <option value="text">Open text</option>
                    <option value="multiple">Multiple choice</option>
                  </select>
                  <Button size="sm" onClick={addQuestion}>
                    <Plus className="mr-1 h-4 w-4" /> Add
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {questions.map((q, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5">
                    <div className="text-sm">
                      <span className="mr-2 font-semibold text-muted-foreground">Q{i + 1}</span>
                      {q.text}
                      <Badge variant="secondary" className="ml-2">
                        {q.type === "rating" ? "1–5" : q.type === "text" ? "text" : "choice"}
                      </Badge>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Remove"
                      onClick={() => setQuestions((qs) => qs.filter((_, idx) => idx !== i))}
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                ))}
                {questions.length === 0 && (
                  <p className="py-4 text-center text-sm text-muted-foreground">No questions yet.</p>
                )}
              </div>

              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setShowPreview((s) => !s)}>
                  <Eye className="mr-1.5 h-4 w-4" /> {showPreview ? "Hide preview" : "Preview"}
                </Button>
                <Button size="sm" onClick={launch}>
                  <Send className="mr-1.5 h-4 w-4" /> Save draft
                </Button>
              </div>

              {showPreview && (
                <div className="rounded-lg border bg-muted/30 p-4">
                  <div className="font-medium">{title}</div>
                  <p className="text-xs text-muted-foreground mb-3">Anonymous · ~2 minutes</p>
                  <div className="space-y-4">
                    {questions.map((q, i) => (
                      <div key={i}>
                        <div className="text-sm font-medium">{i + 1}. {q.text}</div>
                        {q.type === "rating" && (
                          <div className="mt-1.5 flex gap-1.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <span key={n} className="flex h-8 w-8 items-center justify-center rounded-full border text-xs">
                                {n}
                              </span>
                            ))}
                          </div>
                        )}
                        {q.type === "text" && <div className="mt-1.5 h-16 rounded border bg-background" />}
                        {q.type === "multiple" && (
                          <div className="mt-1.5 space-y-1.5 text-sm text-muted-foreground">
                            {["Option A", "Option B", "Option C"].map((o) => (
                              <div key={o} className="flex items-center gap-2">
                                <span className="h-3.5 w-3.5 rounded-full border" /> {o}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          <ComingSoonCard
            icon={Send}
            title="Distribution & reminders"
            description="Slack/Teams/email delivery, smart reminders to non-responders, closes and result publishing — wired into the notifications centre."
          />
        </TabsContent>

        {/* ---------------- Templates ---------------- */}
        <TabsContent value="templates" className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {TEMPLATES.map((t) => (
              <Card key={t.name}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="rounded-xl bg-primary/10 p-2.5">
                        <t.icon className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <div className="font-medium leading-tight">{t.name}</div>
                        <div className="text-xs text-muted-foreground">{t.cadence} · {t.questions}</div>
                      </div>
                    </div>
                    {!t.live && <ComingSoonBadge />}
                  </div>
                  <p className="mt-2.5 text-sm text-muted-foreground">{t.desc}</p>
                  {t.live && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => {
                        setQuestions(
                          t.name === "eNPS (quarterly)"
                            ? [{ text: "How likely are you to recommend GlobizHR as a place to work? (0–10)", type: "rating" }, { text: "What is the main reason for your score?", type: "text" }]
                            : [{ text: "How was your energy this week?", type: "rating" }, { text: "Anything blocking you?", type: "text" }, { text: "One thing that went well?", type: "text" }]
                        );
                        toast({ title: `Loaded "${t.name}" into the builder`, variant: "success" });
                      }}
                    >
                      Use template
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <ComingSoonCard
              icon={Sparkles}
              title="AI insights & action planning"
              description="Auto-clustered comment themes, sentiment heat maps by team and AI-suggested action plans with progress tracking."
            />
            <ComingSoonCard
              icon={UsersRound}
              title="Auto-triggered lifecycle surveys"
              description="Onboarding 30/60/90 check-ins fire on join dates; Exit Intelligence fires on resignation approval — zero manual scheduling."
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
