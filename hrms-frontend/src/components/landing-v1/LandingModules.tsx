"use client";

import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  UserCheck,
  Users,
  Calculator,
  Clock,
  Target,
  GraduationCap,
  Receipt,
  Boxes,
  MessageSquare,
  LogOut,
  HelpCircle,
  BrainCircuit,
  ScanLine,
  BarChart3,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import ScrollReveal from "./ScrollReveal";

/**
 * "All modules in one place" section — a single grid showing every GlobizHR
 * module (mirrors the internal sidebar naming: Asset Management, Performance
 * Management, …) plus the Intelligence Suite banner (AI Studio, OCR
 * Assistant, Employee Survey).
 */

interface ModuleTile {
  icon: LucideIcon;
  title: string;
  text: string;
}

const MODULES: ModuleTile[] = [
  {
    icon: Briefcase,
    title: "Recruitment Management",
    text: "End-to-end ATS with manpower requisitions, AI-assisted resume screening, careers page, interview pipelines and offer management.",
  },
  {
    icon: UserCheck,
    title: "Employee Onboarding",
    text: "Digital onboarding with Aadhaar/PAN verification, task checklists, document collection and policy acknowledgements — day-one ready.",
  },
  {
    icon: Users,
    title: "Core HR",
    text: "Centralised employee database with org charts, role hierarchies, document management and a self-service portal for everyone.",
  },
  {
    icon: Calculator,
    title: "Payroll Management",
    text: "India-compliant payroll with automated PF, ESI, PT and TDS, anomaly checks before disbursement and one-click payslips.",
  },
  {
    icon: Clock,
    title: "Leave & Attendance",
    text: "Web and mobile clock-in with GPS & geo-fencing, shift schedules, overtime tracking and smart alerts for unusual patterns.",
  },
  {
    icon: Target,
    title: "Performance Management",
    text: "Goals/KRAs, appraisal cycles and 360° feedback — with AI-assisted insights that flag high performers and early attrition signals.",
  },
  {
    icon: GraduationCap,
    title: "Learning Management",
    text: "Training plans, sessions, competencies and assessments with expense tracking and certification-ready records.",
  },
  {
    icon: Receipt,
    title: "Expense Management",
    text: "Expense claims with bills, multi-level approvals and reimbursements — with OCR receipt scanning coming soon.",
  },
  {
    icon: Boxes,
    title: "Asset Management",
    text: "Full asset lifecycle — allocation, custody history, maintenance schedules and return tracking for every company asset.",
  },
  {
    icon: MessageSquare,
    title: "Peer Talk",
    text: "Internal 1:1 and group messaging with file sharing, so teams coordinate without leaving the HR workspace.",
  },
  {
    icon: LogOut,
    title: "Exit Management",
    text: "Structured resignations with notice-period calculation, multi-department clearance and full & final settlement tracking.",
  },
  {
    icon: HelpCircle,
    title: "Employee Helpdesk",
    text: "Ticketing with SLA tracking and a searchable knowledge base, so HR queries get answered fast.",
  },
];

const INTELLIGENCE = [
  {
    icon: BrainCircuit,
    title: "AI Studio",
    badge: "New · Live",
    text: "On-device resume screening & fit scoring, sentiment analysis, attrition-risk radar, payroll anomaly guard and AI goal suggestions.",
  },
  {
    icon: ScanLine,
    title: "OCR Assistant",
    badge: "New · Live validators",
    text: "PAN, Aadhaar (Verhoeff checksum), GSTIN, IFSC and UAN verification built in — receipt & document scanning shipping next.",
  },
  {
    icon: BarChart3,
    title: "Employee Survey",
    badge: "New · Live",
    text: "eNPS, weekly pulse checks, a survey builder and an anonymous feedback channel with engagement trends.",
  },
];

export default function LandingModules({ data }: { data?: Record<string, any> }) {
  const d = data || {};
  const modules = (d.modules as ModuleTile[] | undefined) ?? MODULES;
  const intelligence = (d.intelligence as typeof INTELLIGENCE | undefined) ?? INTELLIGENCE;

  return (
    <section id="modules" className="py-16 md:py-24 bg-white border-t border-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Heading */}
        <div className="text-center max-w-3xl mx-auto">
          <ScrollReveal delay={0}>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span>{d.eyebrow ?? "ALL MODULES · ONE PLACE"}</span>
            </div>
          </ScrollReveal>
          <ScrollReveal delay={100}>
            <h2 className="mt-4 text-2xl sm:text-3xl md:text-4xl font-black text-slate-900 tracking-tight leading-tight">
              {d.heading ?? "Every HR module your team needs, in one place"}
            </h2>
          </ScrollReveal>
          <ScrollReveal delay={150}>
            <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
              {d.subheading ??
                "From hiring to exit — recruitment, payroll, attendance, assets and more. Switch on only the modules in your plan; everything lives in one clean workspace."}
            </p>
          </ScrollReveal>
        </div>

        {/* 12-module grid — vertical on phones, 2 on tablets, 4 on desktop */}
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {modules.map((m, i) => (
            <ScrollReveal key={m.title} delay={100 + (i % 4) * 60}>
              <div className="group h-full p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-amber-300 hover:shadow-md hover:shadow-amber-50 transition-all text-left">
                <div className="w-11 h-11 rounded-xl bg-amber-500/10 flex items-center justify-center">
                  <m.icon className="w-5 h-5 text-amber-600" />
                </div>
                <h3 className="mt-3.5 text-[15px] font-bold text-slate-900">{m.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">{m.text}</p>
              </div>
            </ScrollReveal>
          ))}
        </div>

        {/* Intelligence Suite banner */}
        <ScrollReveal delay={120}>
          <div className="mt-10 rounded-2xl border border-slate-900 bg-slate-950 text-white p-6 md:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold bg-white/10 border border-white/15 tracking-wide">
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>INTELLIGENCE SUITE · INCLUDED IN EVERY PLAN</span>
                </div>
                <h3 className="mt-3 text-xl md:text-2xl font-black tracking-tight">
                  AI &amp; OCR, built into the workspace — not an add-on
                </h3>
                <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
                  Ship with every plan at no extra cost. Access is role-aware: HR &amp; admins get the full resume-screening suite, employees see only what they are granted.
                </p>
              </div>
              <Link
                href="/login"
                className="inline-flex shrink-0 items-center gap-2 px-5 py-2.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-lg text-sm font-bold transition-colors"
              >
                <span>Try it free</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              {intelligence.map((t) => (
                <div key={t.title} className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-amber-500/15 flex items-center justify-center">
                        <t.icon className="w-5 h-5 text-amber-400" />
                      </div>
                      <span className="font-bold text-[15px]">{t.title}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold uppercase tracking-wide">
                      {t.badge}
                    </span>
                  </div>
                  <p className="mt-2.5 text-[13px] leading-relaxed text-slate-300">{t.text}</p>
                </div>
              ))}
            </div>
          </div>
        </ScrollReveal>

      </div>
    </section>
  );
}
