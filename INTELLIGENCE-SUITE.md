# Intelligence Suite — AI Studio · OCR Assistant · Surveys & Pulse (v3.9.6)

Inspired by the FlexiEle platform feature analysis (December 2026), this release adds the
three capabilities GlobizHR was missing, plus cross-links from existing modules. Everything
runs fully client-side with zero backend/migration changes.

## What's new

### 1. AI Studio — `/workspace/ai` (sidebar: Intelligence → AI Studio)

Five **live, working tools** (deterministic engines in `src/lib/ai/engine.ts`):

| Tool | What it does | Engine |
|---|---|---|
| Resume Screener | Paste resume text → extracts name, email, phone, location, LinkedIn, skills, degrees, experience, companies, certifications; scores fit vs. must-have skills + min years | Regex + 100-skill lexicon, weighted fit score 0–100 |
| Sentiment Analyzer | Feedback/exit-interview text → −1…+1 score, Positive/Mixed/Neutral/Negative label, positive & risk driver tokens | Lexicon + negation ("not good") + intensifiers ("very"), length-normalised |
| Attrition Radar | Demo cohort of 6 employees with risk 0–100, Low/Watch/Elevated/Critical bands, and per-factor explanations | Transparent weighted model (tenure, rating, market pay, absence, promotion gap, engagement, survey signals) |
| Payroll Guard | Run pre-disbursement anomaly checks on a register: EPF missing above ₹15k gross, net>gross, negative net, gross variance >40% vs median, paid-days >31, duplicate net+bank | Rule-based, severity-ranked |
| Goal Suggester | Department + designation + seniority → SMART goals and KRA focus areas (7 department families) | Template engine with quantified targets |

**Coming Soon (clearly badged):** AI candidate ranking & auto-interview summaries, org-wide
sentiment stream/themes, predictive attrition ML with retention playbooks, auto-run of Payroll
Guard inside step 4 of payroll processing, goal push into appraisal cycles, conversational HR
Copilot, AI job descriptions/offer letters, cross-module insights feed.

### 2. OCR Assistant — `/workspace/ocr` (sidebar: Intelligence → OCR Assistant)

| Capability | Status |
|---|---|
| Document Verifier — PAN (format + holder-type), Aadhaar (**real Verhoeff checksum**), IFSC, GSTIN (**real mod-36 check digit**), UAN, Indian mobile, email, bank account | **Live** in `src/lib/ocr/validators.ts` |
| Receipt Scanner (vendor/amount/GST extraction into expense claims) | Coming Soon — simulated preview flow included |
| Resume OCR (PDF/image → parser) | Coming Soon — text path live via AI Studio |
| ID verification & liveness (50+ document types) | Coming Soon |

### 3. Surveys & Pulse — `/workspace/surveys` (sidebar: Intelligence → Surveys & Pulse)

The missing FlexiEle-style module, seeded with demo analytics:

- **Overview:** live eNPS calculation (promoters/passives/detractors), participation trend bar
  chart (6 months), anonymised verbatim comments with team segments
- **Survey Builder (live):** add rating/text/multiple-choice questions, reorder, delete,
  employee-facing preview, save as draft (toast feedback)
- **Template library:** Weekly Pulse, eNPS, Onboarding 30/60/90, Exit Intelligence, Wellbeing,
  Stay Interview — the first two load into the builder directly; rest badged Coming Soon
- **Coming Soon:** distribution/reminders via notifications centre, AI insights & action plans,
  auto-triggered lifecycle surveys (join dates / resignation approval)

## Cross-module enhancement strips (`ComingSoonStrip`)

Each existing module now surfaces its AI/OCR upgrade path with a deep link:

- **Recruitment** → AI Resume Screening & fit scoring
- **Payroll Administration** → AI payroll anomaly guard (auto-run at Review & Approve later)
- **Performance & Appraisal** → AI goal/KRA suggestions + calibration toolkit
- **Onboarding** → OCR document verification (checksum validators live today)
- **Expenses** → OCR receipt scanning
- **Resignation & Exit** → Exit intelligence & sentiment analytics

## Files

```
src/components/common/ComingSoon.tsx            # ComingSoonBadge / ComingSoonCard / ComingSoonStrip
src/lib/ai/engine.ts                            # sentiment, resume parser+fit, goals, payroll anomalies, attrition
src/lib/ocr/validators.ts                       # PAN/Aadhaar/IFSC/GSTIN/UAN/mobile/email/bank validators
src/app/(dashboard)/workspace/ai/page.tsx       # AI Studio (5 tabs)
src/app/(dashboard)/workspace/ocr/page.tsx      # OCR Assistant (4 tabs)
src/app/(dashboard)/workspace/surveys/page.tsx  # Surveys & Pulse (3 tabs)
src/components/Sidebar.tsx                      # "Intelligence" nav section + always-visible rule
+ ComingSoonStrip insertions in 6 module pages
```

## Design decisions

- **No backend changes:** all engines are pure TypeScript running on-device — no Prisma
  migration, no new API surface, works offline and in demo tenants.
- **Explainable by design:** every AI score shows its factors (e.g. attrition radar lists each
  factor's impact). HR decisions stay auditable.
- **Honest "Coming Soon":** capabilities that genuinely need an external AI/OCR service are
  badged and previewable, never faked as live results.
- **No plan gating:** the Intelligence section is self-service for every signed-in role
  (`isItemVisible` early-return added in `Sidebar.tsx` — without it the new keys would fall
  through to `canAccessModule ?? false` and be hidden for everyone).
