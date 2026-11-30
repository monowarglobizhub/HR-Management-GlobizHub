"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import ScrollReveal from "@/components/ui/ScrollReveal";
import { FALLBACK_PRICING, PublicPricing } from "@/lib/cms-types";
import {
  ArrowRight,
  Clock,
  Banknote,
  CheckCircle2,
  ArrowLeftRight,
  UserPlus,
  Building,
} from "lucide-react";

interface HeroSectionProps {
  hero?: {
    badge?: string;
    badgeBold?: string;
    titleLine1?: string;
    titleHighlight?: string;
    subtitle?: string;
    primaryCtaLabel?: string;
    primaryCtaHref?: string;
    secondaryCtaLabel?: string;
    secondaryCtaHref?: string;
    bullets?: string[];
    highlights?: { icon: string; title: string; text: string }[];
  };
  pricing?: PublicPricing;
}

const DEFAULT_HERO: NonNullable<HeroSectionProps["hero"]> = {
  badge: "Modern Workforce Operating Platform",
  badgeBold: "Payroll • Attendance • Shifts • Onboarding",
  titleLine1: "Streamline your entire HR operations",
  titleHighlight: "in one unified system",
  subtitle:
    "Manage employee records, track time & overtime, approve leave requests, coordinate shift rosters, assign tasks, and run 1-click payroll with automated payslip generation.",
  primaryCtaLabel: "Create Your Account",
  primaryCtaHref: "/register/wizard",
  secondaryCtaLabel: "Explore Dashboard",
  secondaryCtaHref: "/login",
  bullets: [],
  highlights: [
    { icon: "clock", title: "Accurate Attendance", text: "Clock-in, breaks & overtime logs" },
    { icon: "banknote", title: "1-Click Payroll", text: "Salary components & payslips" },
    { icon: "swap", title: "Shift Management", text: "Schedules & peer shift swaps" },
    { icon: "user-plus", title: "Easy Onboarding", text: "10-step company setup wizard" },
  ],
};

const HIGHLIGHT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  clock: Clock,
  banknote: Banknote,
  swap: ArrowLeftRight,
  "user-plus": UserPlus,
};

export default function HeroSection({ hero, pricing }: HeroSectionProps) {
  const h = { ...DEFAULT_HERO, ...(hero || {}) };
  const cfg = pricing ?? FALLBACK_PRICING;
  const bullets =
    h.bullets && h.bullets.length > 0
      ? h.bullets
      : [
          `${cfg.freemiumMonths}-month free plan — ${cfg.freemiumMaxUsers} users, no card required`,
          "Role-Based Access Control",
          "Secure Cloud Document Vault",
        ];
  const highlights = h.highlights && h.highlights.length > 0 ? h.highlights : DEFAULT_HERO.highlights!;

  return (
    <section className="relative pt-16 pb-24 md:pt-24 md:pb-32 overflow-hidden bg-gradient-to-b from-card via-background/40 to-background border-b border-border/40">

      {/* Subtle Background Mesh Glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[350px] bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="max-w-7xl mx-auto px-6 text-center">

        {/* Eyebrow Badge */}
        <div className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-primary/20 border border-primary/30 mb-8 shadow-sm">
          <Building className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          <span>{h.badge}</span>
          <span className="w-1 h-1 rounded-full bg-slate-400" />
          <span className="text-primary-foreground font-bold">{h.badgeBold}</span>
        </div>

        {/* Main Headline */}
        <h1 className="text-4xl sm:text-5xl md:text-7xl font-extrabold tracking-tight max-w-5xl mx-auto leading-[1.12]">
          {h.titleLine1} <br className="hidden md:block" />
          <span className="bg-gradient-to-r from-slate-900 via-slate-800 to-amber-600 dark:from-white dark:via-slate-200 dark:to-primary bg-clip-text text-transparent">
            {h.titleHighlight}
          </span>
        </h1>

        {/* Subtitle */}
        <p className="mt-6 text-base sm:text-lg md:text-xl text-muted-foreground max-w-3xl mx-auto leading-relaxed font-normal">
          {h.subtitle}
        </p>

        {/* Dual Action Buttons */}
        <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4 max-w-md mx-auto sm:max-w-none">
          <Link href={h.primaryCtaHref || "/register/wizard"} className="w-full sm:w-auto">
            <Button size="lg" className="h-13 px-8 text-base bg-primary hover:bg-primary/90 text-slate-900 font-bold shadow-xl shadow-primary/20 rounded-xl w-full sm:w-auto cursor-pointer">
              {h.primaryCtaLabel} <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </Link>
          <Link href={h.secondaryCtaHref || "/login"} className="w-full sm:w-auto">
            <Button size="lg" variant="outline" className="h-13 px-8 text-base border-border bg-card/60 backdrop-blur hover:bg-muted/60 text-foreground rounded-xl w-full sm:w-auto cursor-pointer">
              {h.secondaryCtaLabel}
            </Button>
          </Link>
        </div>

        {/* Reassurance Badges (DB-driven hero bullets / freemium figures) */}
        {bullets.length > 0 ? (
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground font-medium">
            {bullets.map((b, i) => (
              <span key={i} className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" /> {b}
              </span>
            ))}
          </div>
        ) : null}

        {/* Key Feature Metric Highlights Strip */}
        <ScrollReveal animation="fade-up" delay={150}>
          <div className="mt-16 pt-12 border-t border-border/60 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
            {highlights.map((hl, i) => {
              const Icon = HIGHLIGHT_ICONS[hl.icon] || Clock;
              return (
                <div key={i} className="p-4 bg-card/60 rounded-2xl border border-border hover:border-primary/40 hover:shadow-md transition-all duration-300">
                  <div className="p-2 w-10 h-10 mx-auto mb-3 bg-primary/20 rounded-xl flex items-center justify-center text-slate-900 dark:text-primary">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h4 className="text-xl font-bold text-foreground">{hl.title}</h4>
                  <p className="text-xs text-muted-foreground mt-1">{hl.text}</p>
                </div>
              );
            })}
          </div>
        </ScrollReveal>

      </div>
    </section>
  );
}
