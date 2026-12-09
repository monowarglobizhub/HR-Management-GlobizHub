"use client";

import React, { useMemo, useState } from "react";
import {
  BrainCircuit,
  FileSearch,
  HeartPulse,
  Radar,
  Calculator,
  Target,
  Sparkles,
  Wand2,
  MessageSquareText,
  FileText,
  ShieldCheck,
  ArrowUpRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ComingSoonCard, ComingSoonBadge } from "@/components/common/ComingSoon";
import {
  analyzeSentiment,
  parseResume,
  scoreResumeFit,
  suggestGoals,
  detectPayrollAnomalies,
  attritionRisk,
  type AttritionInput,
  type ResumeParseResult,
  type ResumeFitResult,
  type SentimentResult,
  type PayrollAnomaly,
  type AttritionResult,
} from "@/lib/ai/engine";
import { PageHeader } from "@/components/ui/kit";
import { Loader2, Lock } from "lucide-react";
import { useViewMode } from "@/context/ViewModeContext";

// v3.16.0: AI Studio is an admin/HR console — attrition radar, payroll guard
// and resume screening are people-ops tools. Employees get the standard
// restricted block (the sidebar already hides the nav entry for them).
const AI_ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];

const SAMPLE_RESUME = `Ananya Sharma
Bengaluru | +91 98765 43210 | ananya.sharma@gmail.com | linkedin.com/in/ananyasharma

SUMMARY
HR professional with 6 years of experience in recruitment, onboarding and payroll
compliance for a 1200-employee manufacturing group.

EXPERIENCE
HR Specialist at Tirupati Industries Ltd (2020 - Present)
- Ran end to end recruitment for 80+ roles using an ATS
- Processed payroll with PF, ESI and PT filings across 3 states
HR Executive at Brightline Services (2018 - 2020)

SKILLS
recruitment, payroll, statutory compliance, pf, esi, tds, onboarding, hrms,
employee relations, excel, communication

EDUCATION
MBA (HR), Symbiosis, 2018
Certified in Labour Law Compliance`;

const SAMPLE_FEEDBACK_BAD = `Honestly the last quarter has been stressful. My manager is helpful but the workload is not balanced at all and approvals are very slow. I feel underpaid compared to the market and there is clear favoritism in project allocation. The new hybrid policy is good though.`;

const SAMPLE_PAYROLL: { id: string; name: string; gross: number; net: number; pf: number; days: number; bank: string }[] = [
  { id: "E-101", name: "Rohit Verma", gross: 82000, net: 71050, pf: 1800, days: 22, bank: "HDFC-4451" },
  { id: "E-102", name: "Priya Nair", gross: 46000, net: 41800, pf: 1800, days: 22, bank: "ICICI-9021" },
  { id: "E-103", name: "Amit Joshi", gross: 12000, net: 11650, pf: 0, days: 22, bank: "SBI-1102" },
  { id: "E-104", name: "Sneha Kulkarni", gross: 96000, net: 101200, pf: 1800, days: 22, bank: "AXIS-3388" },
  { id: "E-105", name: "Karan Mehta", gross: 61000, net: 54200, pf: 1800, days: 31, bank: "HDFC-7719" },
  { id: "E-106", name: "Divya Iyer", gross: 58000, net: 52150, pf: 1800, days: 22, bank: "ICICI-9021" },
  { id: "E-107", name: "Arjun Rao", gross: 45000, net: 40900, pf: 0, days: 22, bank: "SBI-5560" },
  { id: "E-108", name: "Meera Pillai", gross: 132000, net: 118700, pf: 1800, days: 20, bank: "KOTAK-2245" },
];

const DEMO_EMPLOYEES: AttritionInput[] = [
  { name: "Ananya Sharma", tenureYears: 0.6, lastRating: 4.6, salaryPercentile: 42, unplannedLeaveDays: 4, monthsSincePromotion: 7, engagementScore: 48, exitInterviewMentions: 1 },
  { name: "Rohit Verma", tenureYears: 3.2, lastRating: 3.8, salaryPercentile: 65, unplannedLeaveDays: 1, monthsSincePromotion: 14, engagementScore: 74 },
  { name: "Priya Nair", tenureYears: 5.1, lastRating: 4.9, salaryPercentile: 22, unplannedLeaveDays: 3, monthsSincePromotion: 34, engagementScore: 55, exitInterviewMentions: 2 },
  { name: "Amit Joshi", tenureYears: 8.4, lastRating: 3.2, salaryPercentile: 80, unplannedLeaveDays: 0, monthsSincePromotion: 10, engagementScore: 82 },
  { name: "Sneha Kulkarni", tenureYears: 1.4, lastRating: 4.1, salaryPercentile: 58, unplannedLeaveDays: 7, monthsSincePromotion: 12, engagementScore: 38, exitInterviewMentions: 3 },
  { name: "Karan Mehta", tenureYears: 2.7, lastRating: 4.4, salaryPercentile: 71, unplannedLeaveDays: 2, monthsSincePromotion: 9, engagementScore: 79 },
];

const RISK_STYLES: Record<string, string> = {
  Low: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  Watch: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  Elevated: "bg-orange-500/15 text-orange-600 border-orange-500/30",
  Critical: "bg-red-500/15 text-red-600 border-red-500/30",
};

function ScoreBar({ value, tone = "primary" }: { value: number; tone?: "primary" | "amber" | "red" | "emerald" }) {
  const colors: Record<string, string> = {
    primary: "bg-primary",
    amber: "bg-amber-500",
    red: "bg-red-500",
    emerald: "bg-emerald-500",
  };
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full rounded-full ${colors[tone]}`}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export default function AiStudioPage() {
  // Role gate — employees never see the studio, even via a direct URL.
  const { user, activeRole, isLoading: viewLoading } = useViewMode();
  const isAdmin =
    AI_ADMIN_ROLES.includes(user?.role as string) && activeRole !== "EMPLOYEE";

  if (viewLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
          <Lock className="h-7 w-7 text-primary" />
        </div>
        <h2 className="text-xl font-bold tracking-tight text-foreground">Access Restricted</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          AI Studio is available to Administrators and HR only — it works with payroll
          registers, attrition data and candidate information across the organisation.
        </p>
        <Button onClick={() => (window.location.href = "/workspace/dashboard")} className="text-xs gap-2">
          Return to Dashboard
        </Button>
      </div>
    );
  }

  // Resume screener
  const [resumeText, setResumeText] = useState("");
  const [mustSkills, setMustSkills] = useState("recruitment, payroll, statutory compliance, hrms");
  const [minYears, setMinYears] = useState("3");
  const parsed: ResumeParseResult | null = useMemo(
    () => (resumeText.trim().length > 30 ? parseResume(resumeText) : null),
    [resumeText],
  );
  const fit: ResumeFitResult | null = useMemo(() => {
    if (!parsed) return null;
    return scoreResumeFit(parsed, mustSkills.split(","), parseInt(minYears, 10) || 0);
  }, [parsed, mustSkills, minYears]);

  // Sentiment
  const [feedback, setFeedback] = useState("");
  const sentiment: SentimentResult | null = useMemo(
    () => (feedback.trim().length > 5 ? analyzeSentiment(feedback) : null),
    [feedback],
  );

  // Attrition
  const [employees, setEmployees] = useState(DEMO_EMPLOYEES);
  const attrition: AttritionResult[] = useMemo(
    () => employees.map((e) => attritionRisk(e)),
    [employees],
  );

  // Payroll guard
  const [payrollRows] = useState(SAMPLE_PAYROLL);
  const [payrollRan, setPayrollRan] = useState(false);
  const anomalies: PayrollAnomaly[] = useMemo(
    () => (payrollRan ? detectPayrollAnomalies(payrollRows) : []),
    [payrollRan, payrollRows],
  );

  // Goal suggester
  const [dept, setDept] = useState("Human Resources");
  const [designation, setDesignation] = useState("HR Specialist");
  const [seniority, setSeniority] = useState<"junior" | "mid" | "senior" | "lead">("mid");
  const goals = useMemo(() => suggestGoals(dept, designation, seniority), [dept, designation, seniority]);

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <PageHeader
        icon={BrainCircuit}
        title="AI Studio"
        badge={<ComingSoonBadge />}
        description="In-product intelligence for hiring, payroll, people-risk and goals — explainable by design"
      />

      <Tabs defaultValue="resume">
        <TabsList className="flex-wrap">
          <TabsTrigger value="resume">
            <FileSearch className="mr-1.5 h-4 w-4" /> Resume Screener
          </TabsTrigger>
          <TabsTrigger value="sentiment">
            <HeartPulse className="mr-1.5 h-4 w-4" /> Sentiment
          </TabsTrigger>
          <TabsTrigger value="attrition">
            <Radar className="mr-1.5 h-4 w-4" /> Attrition Radar
          </TabsTrigger>
          <TabsTrigger value="payroll">
            <Calculator className="mr-1.5 h-4 w-4" /> Payroll Guard
          </TabsTrigger>
          <TabsTrigger value="goals">
            <Target className="mr-1.5 h-4 w-4" /> Goal Suggester
          </TabsTrigger>
        </TabsList>

        {/* ---------------- Resume screener ---------------- */}
        <TabsContent value="resume" className="space-y-4 mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Paste resume text</Label>
                  <Button variant="ghost" size="sm" onClick={() => setResumeText(SAMPLE_RESUME)}>
                    <Wand2 className="mr-1.5 h-3.5 w-3.5" /> Load sample
                  </Button>
                </div>
                <Textarea
                  rows={12}
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder="Paste any resume/CV text — the parser extracts contact details, skills, education and experience instantly, on-device."
                />
              </CardContent>
            </Card>
            <div className="space-y-4">
              <Card>
                <CardContent className="p-4 grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-3 space-y-1">
                    <Label>Must-have skills (comma separated)</Label>
                    <Input value={mustSkills} onChange={(e) => setMustSkills(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Min. years experience</Label>
                    <Input type="number" min={0} value={minYears} onChange={(e) => setMinYears(e.target.value)} />
                  </div>
                </CardContent>
              </Card>

              {parsed && fit ? (
                <>
                  <Card>
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="font-medium">Fit score</div>
                        <Badge variant="outline">{fit.verdict}</Badge>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-semibold">{fit.score}</span>
                        <div className="flex-1">
                          <ScoreBar value={fit.score} tone={fit.score >= 60 ? "emerald" : fit.score >= 40 ? "amber" : "red"} />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {fit.matched.map((s) => (
                          <Badge key={s} variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                            <CheckCircle2 className="mr-1 h-3 w-3" /> {s}
                          </Badge>
                        ))}
                        {fit.missing.map((s) => (
                          <Badge key={s} variant="outline" className="bg-red-500/10 text-red-500 border-red-500/30">
                            <XCircle className="mr-1 h-3 w-3" /> {s}
                          </Badge>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-4">
                      <div className="font-medium mb-2">Extracted profile</div>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div><span className="text-muted-foreground">Name:</span> {parsed.name || "—"}</div>
                        <div><span className="text-muted-foreground">Email:</span> {parsed.email || "—"}</div>
                        <div><span className="text-muted-foreground">Phone:</span> {parsed.phone || "—"}</div>
                        <div><span className="text-muted-foreground">Location:</span> {parsed.location || "—"}</div>
                        <div><span className="text-muted-foreground">Experience:</span> {parsed.experienceYears != null ? `${parsed.experienceYears} yrs` : "—"}</div>
                        <div><span className="text-muted-foreground">LinkedIn:</span> {parsed.linkedin || "—"}</div>
                      </div>
                      <div className="mt-3">
                        <span className="text-muted-foreground text-sm">Skills detected ({parsed.skills.length}):</span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {parsed.skills.slice(0, 24).map((s) => (
                            <Badge key={s} variant="secondary">{s}</Badge>
                          ))}
                        </div>
                      </div>
                      {parsed.degrees.length > 0 && (
                        <div className="mt-3 text-sm">
                          <span className="text-muted-foreground">Education:</span> {parsed.degrees.join(", ")}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </>
              ) : (
                <Card className="border-dashed">
                  <CardContent className="p-6 text-sm text-muted-foreground text-center">
                    Paste or load a resume to see the on-device parser in action.
                    <div className="mt-2 flex items-center justify-center gap-2 text-xs">
                      <Info className="h-3.5 w-3.5" /> Parsing runs locally — nothing leaves the browser.
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
          <ComingSoonCard
            icon={Sparkles}
            title="AI candidate ranking & auto-interview summaries"
            description="LLM-assisted ranking across the full pipeline, bias-aware screening notes and auto-drafted interview scorecards from interviewer feedback."
          />
        </TabsContent>

        {/* ---------------- Sentiment ---------------- */}
        <TabsContent value="sentiment" className="space-y-4 mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Feedback / exit interview / survey comment</Label>
                  <Button variant="ghost" size="sm" onClick={() => setFeedback(SAMPLE_FEEDBACK_BAD)}>
                    <Wand2 className="mr-1.5 h-3.5 w-3.5" /> Load sample
                  </Button>
                </div>
                <Textarea
                  rows={10}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Paste employee feedback to gauge sentiment before it reaches a manager dashboard."
                />
              </CardContent>
            </Card>
            <div className="space-y-4">
              {sentiment ? (
                <>
                  <Card>
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="font-medium">Overall sentiment</div>
                        <Badge variant="outline" className={
                          sentiment.label === "Positive" ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                          : sentiment.label === "Negative" ? "bg-red-500/10 text-red-500 border-red-500/30"
                          : sentiment.label === "Mixed" ? "bg-amber-500/10 text-amber-600 border-amber-500/30"
                          : ""
                        }>
                          {sentiment.label}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-semibold w-14">{sentiment.score.toFixed(2)}</span>
                        <div className="flex-1">
                          <ScoreBar
                            value={((sentiment.score + 1) / 2) * 100}
                            tone={sentiment.score >= 0.25 ? "emerald" : sentiment.score <= -0.25 ? "red" : "amber"}
                          />
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Scale −1 → +1 across {sentiment.sentenceCount} sentence(s). Lexicon scoring with negation
                        and intensifier handling.
                      </p>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <div className="text-xs font-medium text-emerald-600 mb-1">Positive drivers</div>
                          <div className="flex flex-wrap gap-1.5">
                            {sentiment.positives.map((p) => (
                              <Badge key={p.word} variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                                {p.word} +{p.weight}
                              </Badge>
                            ))}
                            {sentiment.positives.length === 0 && <span className="text-muted-foreground">None</span>}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs font-medium text-red-500 mb-1">Risk drivers</div>
                          <div className="flex flex-wrap gap-1.5">
                            {sentiment.negatives.map((p) => (
                              <Badge key={p.word} variant="outline" className="bg-red-500/10 text-red-500 border-red-500/30">
                                {p.word} −{p.weight}
                              </Badge>
                            ))}
                            {sentiment.negatives.length === 0 && <span className="text-muted-foreground">None</span>}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </>
              ) : (
                <Card className="border-dashed">
                  <CardContent className="p-6 text-sm text-muted-foreground text-center">
                    Paste feedback text to analyse. Use it on exit interviews, stay interviews, resignation reasons
                    and open survey comments.
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
          <ComingSoonCard
            icon={MessageSquareText}
            title="Org-wide sentiment stream & themes"
            description="Continuous sentiment aggregation across surveys, resignation reasons and help-desk tickets with trend heat maps and theme clustering."
          />
        </TabsContent>

        {/* ---------------- Attrition radar ---------------- */}
        <TabsContent value="attrition" className="space-y-4 mt-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <div className="font-medium">Attrition risk radar</div>
                  <p className="text-xs text-muted-foreground">
                    Transparent weighted model: tenure, rating, market pay, unplanned absence, promotion gap,
                    engagement and survey signals.
                  </p>
                </div>
                <Badge variant="outline">Demo cohort</Badge>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Employee</th>
                      <th className="px-3 py-2">Risk</th>
                      <th className="px-3 py-2">Band</th>
                      <th className="px-3 py-2">Top factors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attrition.map((a) => (
                      <tr key={a.name} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{a.name}</td>
                        <td className="px-3 py-2.5 w-40">
                          <div className="flex items-center gap-2">
                            <span className="w-8 font-semibold">{a.risk}</span>
                            <div className="flex-1">
                              <ScoreBar value={a.risk} tone={a.risk >= 55 ? "red" : a.risk >= 35 ? "amber" : "emerald"} />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant="outline" className={RISK_STYLES[a.band]}>{a.band}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                          {a.factors.slice(0, 2).map((f) => f.label).join(" · ") || "Balanced profile"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                <Info className="inline h-3.5 w-3.5 mr-1" />
                Every factor and its weight is visible — managers see <em>why</em> a person is flagged before they
                act. Connects to pulse surveys and exit analytics as those roll out.
              </p>
            </CardContent>
          </Card>
          <ComingSoonCard
            icon={Radar}
            title="Predictive attrition (ML) with retention playbooks"
            description="Trained model over full workforce history with suggested interventions — stay interviews, compensation review, growth paths — per risk band."
          />
        </TabsContent>

        {/* ---------------- Payroll guard ---------------- */}
        <TabsContent value="payroll" className="space-y-4 mt-4">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium">Pre-disbursement anomaly check</div>
                  <p className="text-xs text-muted-foreground">
                    The same checks FlexiEle-style HRMS platforms run before payroll release — EPF applicability,
                    gross variance, duplicate payouts, impossible paid-days.
                  </p>
                </div>
                <Button size="sm" onClick={() => setPayrollRan(true)} disabled={payrollRan}>
                  <ShieldCheck className="mr-1.5 h-4 w-4" /> Run checks
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Employee</th>
                      <th className="px-3 py-2">Gross</th>
                      <th className="px-3 py-2">Net</th>
                      <th className="px-3 py-2">PF</th>
                      <th className="px-3 py-2">Days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payrollRows.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="px-3 py-2 font-medium">{r.name}</td>
                        <td className="px-3 py-2">₹{r.gross.toLocaleString("en-IN")}</td>
                        <td className="px-3 py-2">₹{r.net.toLocaleString("en-IN")}</td>
                        <td className="px-3 py-2">₹{r.pf.toLocaleString("en-IN")}</td>
                        <td className="px-3 py-2">{r.days}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {payrollRan && (
                <div className="space-y-2">
                  {anomalies.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" /> Register is clean — no anomalies detected.
                    </div>
                  ) : (
                    anomalies.map((a, idx) => (
                      <div key={idx} className="flex items-start gap-2.5 rounded-lg border px-3 py-2">
                        <AlertTriangle
                          className={`mt-0.5 h-4 w-4 shrink-0 ${a.severity === "high" ? "text-red-500" : a.severity === "medium" ? "text-amber-500" : "text-muted-foreground"}`}
                        />
                        <div>
                          <div className="text-sm font-medium">
                            {a.name} — {a.rule}
                            <Badge variant="outline" className={`ml-2 ${a.severity === "high" ? "bg-red-500/10 text-red-500 border-red-500/30" : a.severity === "medium" ? "bg-amber-500/10 text-amber-600 border-amber-500/30" : ""}`}>
                              {a.severity}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">{a.detail}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </CardContent>
          </Card>
          <ComingSoonCard
            icon={Sparkles}
            title="Auto-run inside Payroll Processing (step 4)"
            description="These checks will run automatically on the live payroll register during Review & Approve, blocking disbursement on high-severity hits until cleared."
          />
        </TabsContent>

        {/* ---------------- Goal suggester ---------------- */}
        <TabsContent value="goals" className="space-y-4 mt-4">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label>Department</Label>
                  <Input value={dept} onChange={(e) => setDept(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Designation</Label>
                  <Input value={designation} onChange={(e) => setDesignation(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Seniority</Label>
                  <select
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={seniority}
                    onChange={(e) => setSeniority(e.target.value as typeof seniority)}
                  >
                    <option value="junior">Junior (0–2 yrs)</option>
                    <option value="mid">Mid (3–6 yrs)</option>
                    <option value="senior">Senior (7+ yrs)</option>
                    <option value="lead">Lead / Manager</option>
                  </select>
                </div>
              </div>
              <div className="rounded-lg border bg-muted/30 p-3">
                <div className="text-sm font-medium mb-1.5">Suggested SMART goals ({dept})</div>
                <ul className="space-y-1.5 text-sm">
                  {goals.goals.map((g) => (
                    <li key={g} className="flex items-start gap-2">
                      <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                      <span>{g}</span>
                    </li>
                  ))}
                </ul>
                <div className="text-sm font-medium mt-3 mb-1.5">Focus KRAs</div>
                <div className="flex flex-wrap gap-1.5">
                  {goals.kras.map((k) => (
                    <Badge key={k} variant="secondary">{k}</Badge>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">{goals.note}</p>
              </div>
            </CardContent>
          </Card>
          <ComingSoonCard
            icon={FileText}
            title="Push suggestions into Appraisal cycles"
            description="One-click import of suggested goals/KRAs into the live appraisal cycle with manager editing and employee acknowledgement flows."
          />
        </TabsContent>
      </Tabs>

      {/* Roadmap strip */}
      <div className="grid gap-4 md:grid-cols-3">
        <ComingSoonCard
          icon={MessageSquareText}
          title="Conversational HR Copilot"
          description="Ask leave balances, policy questions and payroll queries in natural language across the whole workspace."
        />
        <ComingSoonCard
          icon={FileText}
          title="AI job descriptions & offer letters"
          description="Draft role descriptions, screening questions and offer letters from a job requisition in one click."
        />
        <ComingSoonCard
          icon={ArrowUpRight}
          title="Cross-module AI insights feed"
          description="Weekly digest: hiring funnel drops, absenteeism spikes, payroll anomalies resolved, engagement movements."
        />
      </div>
    </div>
  );
}
