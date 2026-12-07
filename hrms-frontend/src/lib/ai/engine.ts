/**
 * GlobizHR AI Studio — in-product intelligence engines (v3.9.6).
 *
 * These are deterministic, dependency-free implementations that run fully
 * client-side: sentiment analysis, resume parsing + fit scoring, goal/KRA
 * suggestion, payroll anomaly detection and attrition-risk scoring.
 *
 * They are transparent rule/lexicon engines on purpose — HR decisions stay
 * explainable. Deeper ML/LLM features ship separately behind "Coming Soon".
 */

// ---------------------------------------------------------------------------
// 1) Sentiment analysis (lexicon + negation + intensifiers)
// ---------------------------------------------------------------------------

const POSITIVE: Record<string, number> = {
  good: 1, great: 1.6, excellent: 1.8, amazing: 1.7, awesome: 1.6, fantastic: 1.8,
  happy: 1.4, glad: 1.2, love: 1.7, loved: 1.7, like: 0.6, liked: 0.6, enjoy: 1.2,
  enjoyed: 1.2, satisfied: 1.3, satisfying: 1.3, supportive: 1.5, helpful: 1.3,
  friendly: 1.2, motivated: 1.4, inspired: 1.3, proud: 1.4, valued: 1.5,
  appreciated: 1.5, recognised: 1.3, recognized: 1.3, respected: 1.4, trusted: 1.3,
  fair: 1.0, smooth: 0.9, fast: 0.7, quick: 0.7, clear: 0.8, balanced: 1.2,
  flexible: 1.0, growing: 1.1, learning: 0.8, opportunities: 0.9, comfortable: 0.9,
  transparent: 1.1, collaborative: 1.2, rewarding: 1.3, stable: 0.7, improved: 1.1,
  best: 1.4, wonderful: 1.6, perfect: 1.7, outstanding: 1.8, recommend: 1.2,
};

const NEGATIVE: Record<string, number> = {
  bad: 1.2, poor: 1.3, terrible: 1.8, awful: 1.7, horrible: 1.8, worst: 1.8,
  hate: 1.7, hated: 1.7, dislike: 1.0, unhappy: 1.5, dissatisfied: 1.5,
  frustrated: 1.5, frustrating: 1.5, angry: 1.5, upset: 1.3, stressed: 1.4,
  stressful: 1.5, burned: 1.2, burnout: 1.8, exhausted: 1.5, overloaded: 1.4,
  unfair: 1.6, biased: 1.5, ignored: 1.3, unappreciated: 1.5, micromanaged: 1.5,
  micromanagement: 1.5, toxic: 1.8, hostile: 1.6, slow: 0.8, delayed: 0.9,
  delays: 0.9, confusing: 1.0, unclear: 1.0, chaotic: 1.2, underpaid: 1.6,
  overworked: 1.5, stuck: 1.0, stagnant: 1.3, demotivated: 1.6, disappointed: 1.4,
  disappointing: 1.4, disrespect: 1.6, discriminated: 1.8, harassed: 1.8,
  quit: 1.0, leaving: 0.8, resign: 0.9, resigned: 0.9, blame: 0.9, blameed: 0.9,
  blameed_: 0, politics: 1.2, favoritism: 1.5, nepotism: 1.5, blamee: 0,
};

const INTENSIFIERS: Record<string, number> = {
  very: 1.5, really: 1.4, extremely: 1.9, highly: 1.5, super: 1.5,
  absolutely: 1.7, totally: 1.5, completely: 1.6, quite: 1.2, so: 1.2,
};

const NEGATIONS = new Set([
  "not", "no", "never", "hardly", "barely", "isn't", "wasn't", "aren't",
  "don't", "doesn't", "didn't", "can't", "cannot", "won't", "wouldn't",
  "couldn't", "shouldn't", "lack", "lacks", "lacking", "without", "less",
]);

export interface SentimentToken {
  word: string;
  weight: number;
  kind: "positive" | "negative";
}

export interface SentimentResult {
  /** -1 (very negative) … +1 (very positive) */
  score: number;
  label: "Positive" | "Mixed" | "Neutral" | "Negative";
  positives: SentimentToken[];
  negatives: SentimentToken[];
  sentenceCount: number;
}

export function analyzeSentiment(text: string): SentimentResult {
  const clean = text.toLowerCase().replace(/[^a-z'\s]/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  const positives: SentimentToken[] = [];
  const negatives: SentimentToken[] = [];
  let total = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = i > 0 ? words[i - 1] : "";
    const prev2 = i > 1 ? words[i - 2] : "";
    const negated = NEGATIONS.has(prev) || NEGATIONS.has(prev2);

    let weight = POSITIVE[w];
    let kind: "positive" | "negative" | null = weight ? "positive" : null;
    if (!weight) {
      weight = NEGATIVE[w];
      if (weight) kind = "negative";
    }
    if (!weight || !kind) continue;

    let mult = INTENSIFIERS[prev] ? INTENSIFIERS[prev] : 1;
    if (negated) mult *= -0.8; // "not good" reads negative, softer than explicit
    const eff = weight * mult;
    total += eff;
    const token: SentimentToken = { word: w, weight: Number(eff.toFixed(2)), kind };
    if (eff >= 0) positives.push(token);
    else negatives.push({ ...token, weight: Number(Math.abs(eff).toFixed(2)), kind: "negative" });
  }

  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0).length || 1;
  // Normalise by length so longer rants don't automatically look extreme.
  const normalized = Math.max(-1, Math.min(1, total / Math.sqrt(Math.max(words.length, 4) * 2)));

  let label: SentimentResult["label"] = "Neutral";
  if (normalized >= 0.25) label = "Positive";
  else if (normalized <= -0.25) label = "Negative";
  else if (positives.length > 0 && negatives.length > 0) label = "Mixed";

  return {
    score: Number(normalized.toFixed(2)),
    label,
    positives: positives.slice(0, 8),
    negatives: negatives.slice(0, 8),
    sentenceCount: sentences,
  };
}

// ---------------------------------------------------------------------------
// 2) Resume parsing + fit scoring
// ---------------------------------------------------------------------------

const SKILL_LEXICON = [
  // engineering
  "javascript", "typescript", "react", "next.js", "node", "node.js", "python",
  "java", "spring boot", "nestjs", "express", "graphql", "rest api", "sql",
  "postgresql", "mysql", "mongodb", "redis", "docker", "kubernetes", "aws",
  "azure", "gcp", "ci/cd", "git", "linux", "terraform", "kafka", "rabbitmq",
  "html", "css", "tailwind", "vue", "angular", "flutter", "react native",
  "android", "ios", "swift", "kotlin", "c++", "c#", ".net", "php", "laravel",
  "django", "flask", "pandas", "numpy", "tensorflow", "pytorch", "machine learning",
  "data science", "tableau", "power bi", "excel", "sap", "salesforce",
  // hr / business
  "payroll", "recruitment", "ats", "onboarding", "hrms", "statutory compliance",
  "pf", "esi", "tds", "labour law", "employee relations", "performance management",
  "okr", "kra", "lms", "training", "compensation", "benefits", "hr analytics",
  // general
  "project management", "agile", "scrum", "jira", "confluence", "figma",
  "accounting", "tally", "gst", "audit", "budgeting", "forecasting",
  "customer support", "sales", "marketing", "seo", "content", "communication",
  "leadership", "negotiation", "presentation",
];

export interface ResumeParseResult {
  name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  linkedin: string | null;
  skills: string[];
  degrees: string[];
  experienceYears: number | null;
  companies: string[];
  certifications: string[];
  wordCount: number;
}

export interface ResumeFitResult {
  score: number; // 0-100
  matched: string[];
  missing: string[];
  verdict: "Strong match" | "Good match" | "Partial match" | "Weak match";
}

const DEGREE_PATTERNS = [
  /b\.?tech|b\.?e\b|bachelor of engineering/i,
  /b\.?sc|bachelor of science/i,
  /b\.?com|bachelor of commerce/i,
  /b\.?ca\b/i,
  /m\.?tech|m\.?e\b|master of engineering/i,
  /m\.?sc|master of science/i,
  /m\.?com|master of commerce/i,
  /m\.?ca\b/i,
  /mba|master of business/i,
  /ph\.?d|doctorate/i,
  /diploma/i,
  /ca\b|chartered accountant/i,
  /cs\b|company secretary/i,
  /cfa/i,
];

export function parseResume(text: string): ResumeParseResult {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const email = text.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/)?.[0] ?? null;
  const phone =
    text.match(/(?:\+91[\s-]?)?(?:[6-9]\d{4}[\s-]?\d{5}|\d{3}[\s-]\d{3}[\s-]\d{4})/)?.[0] ?? null;
  const linkedin = text.match(/(?:linkedin\.com\/in\/[\w-]+)/i)?.[0] ?? null;
  const location = text.match(/\b(?:bengaluru|bangalore|hyderabad|pune|mumbai|delhi|noida|gurgaon|gurugram|chennai|kolkata|ahmedabad|jaipur|indore|kochi|remote)\b/i)?.[0] ?? null;

  // Name: first short line near the top that isn't a label/contact line.
  let name: string | null = null;
  for (const l of lines.slice(0, 6)) {
    if (l.length <= 42 && /^[A-Za-z][A-Za-z .'-]+$/.test(l) && !/resume|curriculum|cv\b|profile|@|\d/i.test(l)) {
      name = l.replace(/\s+/g, " ");
      break;
    }
  }

  const lower = text.toLowerCase();
  const skills = SKILL_LEXICON.filter((s) =>
    new RegExp(`(^|[^a-z])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`, "i").test(lower),
  );

  const degrees = DEGREE_PATTERNS.map((r) => text.match(r)?.[0]).filter((d): d is string => !!d);

  // Experience: explicit "X years" wins; else sum date ranges like 2019-2022.
  let experienceYears: number | null = null;
  const explicit = [...text.matchAll(/(\d{1,2})(?:\s*\+)?\s*years?/gi)]
    .map((m) => parseInt(m[1], 10))
    .filter((n) => n > 0 && n < 45);
  if (explicit.length) experienceYears = Math.max(...explicit);

  const companies = [
    ...text.matchAll(
      /(?:at|with|employer|company)\s*:?\s+([A-Z][\w&.,' ]{1,40})/g,
    ),
  ]
    .map((m) => m[1].trim().replace(/[.,]$/, ""))
    .filter((c) => c.length > 2)
    .slice(0, 8);

  const certifications = [
    ...text.matchAll(
      /(?:certified|certification|certificate)\s*:?\s*([\w+ ,.-]{3,60})/gi,
    ),
  ]
    .map((m) => m[1].trim())
    .slice(0, 6);

  return {
    name,
    email,
    phone,
    location,
    linkedin,
    skills,
    degrees: [...new Set(degrees)].slice(0, 6),
    experienceYears,
    companies,
    certifications,
    wordCount: lower.split(/\s+/).filter(Boolean).length,
  };
}

export function scoreResumeFit(
  parsed: ResumeParseResult,
  mustHaveSkills: string[],
  minYears: number,
): ResumeFitResult {
  const wanted = mustHaveSkills.map((s) => s.trim().toLowerCase()).filter(Boolean);
  const have = new Set(parsed.skills.map((s) => s.toLowerCase()));
  const matched = wanted.filter((w) => have.has(w));
  const missing = wanted.filter((w) => !have.has(w));

  const skillPart = wanted.length ? (matched.length / wanted.length) * 60 : 40;
  const expPart =
    parsed.experienceYears == null
      ? 10
      : parsed.experienceYears >= minYears
        ? 25
        : Math.max(0, (parsed.experienceYears / Math.max(minYears, 1)) * 25);
  const contactPart = (parsed.email ? 8 : 0) + (parsed.phone ? 7 : 0);
  const score = Math.round(Math.min(100, skillPart + expPart + contactPart));

  const verdict: ResumeFitResult["verdict"] =
    score >= 80 ? "Strong match" : score >= 60 ? "Good match" : score >= 40 ? "Partial match" : "Weak match";

  return { score, matched, missing, verdict };
}

// ---------------------------------------------------------------------------
// 3) Goal / KRA suggester (role-aware SMART templates)
// ---------------------------------------------------------------------------

const GOAL_TEMPLATES: Record<string, string[]> = {
  engineering: [
    "Ship the {Q} roadmap commitments with < 2 Sev-1 production incidents",
    "Reduce average API response time by 20% before quarter end",
    "Raise automated test coverage from {x}% to 80% across core services",
    "Complete one certification in cloud architecture this half",
  ],
  sales: [
    "Achieve {q} quarterly revenue target with ≥ 90% collection rate",
    "Grow qualified pipeline by 25% quarter-over-quarter",
    "Convert ≥ 30% of demo-stage opportunities to closed-won",
    "Reduce average deal cycle time from 45 to 35 days",
  ],
  hr: [
    "Fill {n} open requisitions within a 30-day time-to-hire",
    "Complete 100% statutory filings (PF/ESI/PT/TDS) before due dates every month",
    "Lift eNPS from {x} to +15 through quarterly pulse actions",
    "Roll out the new-hire 30/60/90 plan to every joiner this quarter",
  ],
  finance: [
    "Close monthly books within 5 working days",
    "Maintain zero audit findings on statutory compliance this year",
    "Reduce receivables ageing > 60 days by 30%",
    "Automate 3 recurring reconciliation workflows this half",
  ],
  support: [
    "Maintain first-response time under 2 hours for 95% of tickets",
    "Achieve CSAT ≥ 4.5/5 across the quarter",
    "Resolve 70% of tickets at first contact",
    "Publish 10 new knowledge-base articles from recurring issues",
  ],
  marketing: [
    "Generate {n} marketing-qualified leads per month at ≤ {x} cost per lead",
    "Grow organic traffic 25% over the quarter with 8 SEO articles",
    "Launch 2 product campaigns with measurable attribution",
    "Lift email engagement rate from {x}% to 28%",
  ],
  operations: [
    "Cut average turnaround time on requests by 15% this quarter",
    "Maintain inventory accuracy above 98% in monthly audits",
    "Achieve 100% on-time vendor SLA compliance",
    "Document SOPs for the top 10 recurring processes",
  ],
};

const KRA_TEMPLATES: Record<string, string[]> = {
  engineering: ["Code quality & delivery", "System reliability", "Collaboration & reviews", "Learning & mentoring"],
  sales: ["Revenue attainment", "Pipeline health", "Client retention", "Forecast accuracy"],
  hr: ["Talent acquisition", "Compliance & governance", "Employee experience", "HR analytics & reporting"],
  finance: ["Reporting accuracy", "Statutory compliance", "Cost control", "Process automation"],
  support: ["Response & resolution SLAs", "Customer satisfaction", "Knowledge quality", "Team utilization"],
  marketing: ["Lead generation", "Brand reach", "Content quality", "Campaign ROI"],
  operations: ["Process efficiency", "Quality & accuracy", "Vendor management", "Cost optimization"],
};

export interface GoalSuggestion {
  goals: string[];
  kras: string[];
  note: string;
}

function departmentKey(department: string): string {
  const d = department.toLowerCase();
  if (/(engineer|develop|tech|it\b|software|data)/.test(d)) return "engineering";
  if (/(sales|business dev|revenue)/.test(d)) return "sales";
  if (/(hr|human resource|people)/.test(d)) return "hr";
  if (/(finance|account|tax)/.test(d)) return "finance";
  if (/(support|customer success|service desk)/.test(d)) return "support";
  if (/(marketing|brand|growth)/.test(d)) return "marketing";
  return "operations";
}

export function suggestGoals(
  department: string,
  designation: string,
  seniority: "junior" | "mid" | "senior" | "lead",
): GoalSuggestion {
  const key = departmentKey(department);
  const quarter = `Q${Math.floor(new Date().getMonth() / 3) + 1}`;
  const scale = seniority === "junior" ? 0.7 : seniority === "mid" ? 1 : 1.3;
  const goals = (GOAL_TEMPLATES[key] || GOAL_TEMPLATES.operations).map((g) =>
    g
      .replace("{Q}", quarter)
      .replace("{q}", seniority === "junior" ? "70% of" : seniority === "lead" ? "130% of" : "100% of")
      .replace("{n}", String(Math.max(1, Math.round(5 * scale))))
      .replace("{x}", seniority === "junior" ? "60" : "75"),
  );
  const levelNote =
    seniority === "lead"
      ? "As a lead, add one people-development goal (e.g., mentor two juniors to independent delivery)."
      : seniority === "junior"
        ? "Keep goals outcome-anchored but learning-heavy — pair each with a skill you will build."
        : "Balance delivery goals with one improvement (process/quality) and one growth goal.";
  return {
    goals: goals.slice(0, 4),
    kras: KRA_TEMPLATES[key] || KRA_TEMPLATES.operations,
    note: `Suggested for ${designation || "this role"} in ${department || "the department"}. ${levelNote}`,
  };
}

// ---------------------------------------------------------------------------
// 4) Payroll anomaly detector (rule-based pre-disbursement checks)
// ---------------------------------------------------------------------------

export interface PayrollRow {
  id: string;
  name: string;
  gross: number;
  net: number;
  pf: number;
  days: number;
  bank: string;
}

export interface PayrollAnomaly {
  rowId: string;
  name: string;
  severity: "high" | "medium" | "low";
  rule: string;
  detail: string;
}

export function detectPayrollAnomalies(rows: PayrollRow[]): PayrollAnomaly[] {
  const out: PayrollAnomaly[] = [];
  if (rows.length === 0) return out;

  const grosses = rows.map((r) => r.gross).sort((a, b) => a - b);
  const median =
    grosses.length % 2
      ? grosses[(grosses.length - 1) / 2]
      : ((grosses[grosses.length / 2 - 1] ?? 0) + (grosses[grosses.length / 2] ?? 0)) / 2;

  const seenNet = new Map<string, string[]>();

  for (const r of rows) {
    if (r.net > r.gross) {
      out.push({ rowId: r.id, name: r.name, severity: "high", rule: "Net exceeds gross", detail: `Net ₹${r.net.toLocaleString("en-IN")} > gross ₹${r.gross.toLocaleString("en-IN")} — check deductions and reimbursements.` });
    }
    if (r.gross > 15000 && r.pf <= 0) {
      out.push({ rowId: r.id, name: r.name, severity: "high", rule: "EPF missing", detail: `Gross above the ₹15,000 EPF wage ceiling threshold but PF contribution is ₹0 — verify PF applicability or exemption.` });
    }
    if (r.days > 31) {
      out.push({ rowId: r.id, name: r.name, severity: "medium", rule: "Paid days impossible", detail: `${r.days} paid days in the month — attendance import likely double-counted.` });
    }
    if (median > 0 && Math.abs(r.gross - median) / median > 0.4) {
      out.push({ rowId: r.id, name: r.name, severity: "medium", rule: "Gross variance vs register median", detail: `Gross deviates >40% from the register median (₹${Math.round(median).toLocaleString("en-IN")}). Confirm arrears/loss-of-pay are intended.` });
    }
    if (r.net < 0) {
      out.push({ rowId: r.id, name: r.name, severity: "high", rule: "Negative net pay", detail: `Net ₹${r.net.toLocaleString("en-IN")} — deductions exceed earnings; recoveries need spreading.` });
    }
    const key = `${r.net}|${r.bank}`;
    seenNet.set(key, [...(seenNet.get(key) || []), r.name]);
  }

  for (const [, names] of seenNet) {
    if (names.length > 1) {
      for (const n of names) {
        out.push({ rowId: n, name: n, severity: "low", rule: "Duplicate net + bank combination", detail: `Same net amount and bank account as ${names.filter((x) => x !== n).join(", ")} — confirm these are not duplicate payouts.` });
      }
    }
  }

  const order = { high: 0, medium: 1, low: 2 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

// ---------------------------------------------------------------------------
// 5) Attrition risk radar (transparent weighted scoring)
// ---------------------------------------------------------------------------

export interface AttritionInput {
  name: string;
  tenureYears: number;        // 0-30
  lastRating: number;         // 1-5
  salaryPercentile: number;   // 0-100 vs role market
  unplannedLeaveDays: number; // last 90 days
  monthsSincePromotion: number;
  engagementScore: number;    // 0-100 (pulse/eNPS contribution)
  exitInterviewMentions?: number; // negative mentions in stay/exit surveys
}

export interface AttritionResult {
  name: string;
  risk: number; // 0-100
  band: "Low" | "Watch" | "Elevated" | "Critical";
  factors: { label: string; impact: number }[];
}

export function attritionRisk(i: AttritionInput): AttritionResult {
  const factors: { label: string; impact: number }[] = [];
  let risk = 18; // baseline

  const tenureImpact = i.tenureYears < 1 ? 14 : i.tenureYears > 2 && i.tenureYears < 4 ? 8 : i.tenureYears > 7 ? 4 : 2;
  risk += tenureImpact;
  factors.push({ label: i.tenureYears < 1 ? "First-year tenure (highest risk window)" : "Tenure profile", impact: tenureImpact });

  const ratingImpact = i.lastRating <= 2 ? 6 : i.lastRating >= 4.5 ? -8 : 0;
  risk += ratingImpact;
  factors.push({ label: i.lastRating >= 4.5 ? "Top performer — retention-critical" : "Performance rating", impact: ratingImpact });

  const salaryImpact = i.salaryPercentile < 30 ? 16 : i.salaryPercentile < 50 ? 8 : i.salaryPercentile > 75 ? -6 : 0;
  risk += salaryImpact;
  factors.push({ label: "Market pay position", impact: salaryImpact });

  const leaveImpact = Math.min(15, i.unplannedLeaveDays * 1.5);
  risk += leaveImpact;
  if (leaveImpact >= 5) factors.push({ label: "Unplanned absence spike", impact: Number(leaveImpact.toFixed(1)) });

  const promoImpact = i.monthsSincePromotion > 30 ? 10 : i.monthsSincePromotion > 18 ? 5 : 0;
  risk += promoImpact;
  if (promoImpact >= 5) factors.push({ label: "Long time since last promotion", impact: promoImpact });

  const engageImpact = i.engagementScore < 40 ? 18 : i.engagementScore < 60 ? 9 : i.engagementScore > 80 ? -8 : 0;
  risk += engageImpact;
  factors.push({ label: i.engagementScore < 40 ? "Low engagement (pulse signals)" : "Engagement level", impact: engageImpact });

  if (i.exitInterviewMentions && i.exitInterviewMentions > 0) {
    const m = Math.min(12, i.exitInterviewMentions * 4);
    risk += m;
    factors.push({ label: "Negative sentiment in surveys/feedback", impact: m });
  }

  const clamped = Math.max(0, Math.min(100, Math.round(risk)));
  const band: AttritionResult["band"] =
    clamped >= 75 ? "Critical" : clamped >= 55 ? "Elevated" : clamped >= 35 ? "Watch" : "Low";

  return { name: i.name, risk: clamped, band, factors: factors.filter((f) => f.impact !== 0) };
}
