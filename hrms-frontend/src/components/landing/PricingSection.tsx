"use client";

import Link from "next/link";
import { Building2, Check, Mail, Sparkles, Users } from "lucide-react";
import ScrollReveal from "@/components/ui/ScrollReveal";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { FALLBACK_PRICING, PublicPricing, SectionData } from "@/lib/cms-types";

/**
 * Public pricing section. Every number comes from the platform SystemConfig
 * (super-admin controlled): SSR pricing prop when available, client
 * GET /platform/public/config as fallback — when the super admin changes the
 * price, the freemium cap or the free-period length, this page reflects it.
 * Feature lists & copy are editable via CMS section data.
 */
interface PricingSectionProps {
  pricing?: PublicPricing;
  data?: SectionData;
}

export default function PricingSection({ pricing, data = {} }: PricingSectionProps) {
  const liveCfg = usePublicConfig();
  const cfg: PublicPricing = pricing ?? liveCfg ?? FALLBACK_PRICING;

  const fmt = (n: number) =>
    `${cfg.currency === "INR" ? "₹" : cfg.currency + " "}${
      Number.isInteger(n) ? n : n.toFixed(2)
    }`;

  const badge = data.badge ?? "Simple Pricing";
  const title =
    data.title ??
    `${fmt(cfg.pricePerUserPerMonth)} per user / month, billed annually`;
  const subtitle =
    data.subtitle ??
    `${fmt(cfg.annualPerUser)} per user per year (${cfg.contractMonths}-month contract). Start on the free plan — ${cfg.freemiumMonths} months, ${cfg.freemiumMaxUsers} users, upgrade when you're ready.`;

  const freemiumFeatures: string[] =
    data.freeFeatures ??
    [
      `Up to ${cfg.freemiumMaxUsers} users with verified business emails`,
      `Free for ${cfg.freemiumMonths} months — no credit card required`,
      "Employee directory, attendance, leave & shifts",
      "Document vault, tasks & announcements",
      "Keep everything when you upgrade",
    ];
  const paidFeatures: string[] =
    data.paidFeatures ??
    [
      `Unlimited seats — ${fmt(cfg.pricePerUserPerMonth)}/user/month, billed annually (${fmt(cfg.annualPerUser)}/user/year)`,
      "Seats added mid-term invoiced prorated to your contract end",
      "Automated payroll with statutory compliance (EPF/ESI/PT/TDS)",
      "Recruitment ATS, training & competency modules",
      "Priority support & Razorpay invoicing",
    ];
  const freeCtaLabel = data.freeCtaLabel ?? `Start Free — ${cfg.freemiumMaxUsers} Users`;
  const paidCtaLabel =
    data.paidCtaLabel ?? `Upgrade to Annual — ${fmt(cfg.annualPerUser)}/user/yr`;
  const footnote =
    data.footnote ??
    `Every limit, price and policy is controlled by the platform administrators — custom enterprise pricing available on request. Prices exclude GST (${cfg.gstPercent}%).`;

  // Enterprise engagement (carried over from v3.11.0): a scoped, custom-priced
  // banner below the self-serve plan cards. The CTA opens a prefilled enquiry
  // mail so prospects hand over their requirements in one step.
  const enterpriseFeatures: string[] = [
    "Unlimited employees & multi-company groups",
    "Custom statutory configurations per state/establishment",
    "Dedicated onboarding & data migration",
    "Priority SLA support",
    "Custom reports & integrations",
    "On-premise deployment options",
  ];
  const enterpriseMailto = `mailto:sales@globizhr.com?subject=${encodeURIComponent(
    "Enterprise Enquiry",
  )}&body=${encodeURIComponent(
    "Hello GlobizHR team,\n\nWe are interested in the Enterprise plan. Please contact us to scope an engagement.\n\nOur requirements:\n- Organisation / group name:\n- Number of employees:\n- Companies / group entities:\n- States / establishments to cover:\n- Modules required (payroll, recruitment, training, etc.):\n- Custom reports & integrations needed:\n- Preferred deployment (cloud / on-premise):\n\nThank you,\n",
  )}`;

  return (
    <section id="pricing" className="relative py-16 sm:py-24 bg-background overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-4xl h-64 bg-gradient-to-b from-primary/10 to-transparent blur-3xl pointer-events-none" />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 relative z-10">
        <ScrollReveal animation="fade-up">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-primary font-mono px-3 py-1 rounded-full border border-primary/25 bg-primary/5">
              <Sparkles className="h-3 w-3" />
              {badge}
            </span>
            <h2 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground mt-4">
              {title}
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground mt-3 leading-relaxed">
              {subtitle}
            </p>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 max-w-4xl mx-auto">
          {/* Freemium */}
          <ScrollReveal animation="fade-up">
            <div className="h-full rounded-3xl border border-border bg-card p-6 sm:p-8 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-foreground">Free</h3>
                <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-muted text-muted-foreground">
                  {cfg.freemiumMonths} MONTHS FREE
                </span>
              </div>
              <div className="mb-1">
                <span className="text-4xl font-black font-mono text-foreground">{fmt(0)}</span>
                <span className="text-xs text-muted-foreground"> / for {cfg.freemiumMonths} months</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1 mb-6">
                Everything a small team needs to run HR. Verify your business email and invite up to{" "}
                {cfg.freemiumMaxUsers} teammates.
              </p>
              <ul className="space-y-2.5 text-xs text-foreground flex-1">
                {freemiumFeatures.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/register/wizard"
                className="mt-6 inline-flex justify-center px-5 py-2.5 rounded-xl text-xs font-semibold border border-border bg-card text-foreground hover:border-primary hover:text-primary transition-colors"
              >
                <Users className="h-4 w-4 mr-2" />
                {freeCtaLabel}
              </Link>
            </div>
          </ScrollReveal>

          {/* Paid annual */}
          <ScrollReveal animation="fade-up" delay={100}>
            <div className="h-full rounded-3xl border-2 border-primary bg-gradient-to-br from-card via-card to-primary/10 p-6 sm:p-8 flex flex-col shadow-xl relative overflow-hidden">
              <div className="absolute top-4 right-4">
                <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-primary text-primary-foreground">
                  RECOMMENDED
                </span>
              </div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-foreground">Pay As You Grow</h3>
                <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-primary/15 text-primary">
                  {cfg.contractMonths}-MONTH CONTRACT
                </span>
              </div>
              <div className="mb-1">
                <span className="text-4xl font-black font-mono text-primary">{fmt(cfg.pricePerUserPerMonth)}</span>
                <span className="text-xs text-muted-foreground"> / user / month</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1 mb-6">
                Billed annually at {fmt(cfg.annualPerUser)} per user ({cfg.contractMonths} months). Add people any
                time — new seats are billed annually from their start date, prorated to your contract.
              </p>
              <ul className="space-y-2.5 text-xs text-foreground flex-1">
                {paidFeatures.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/register/wizard"
                className="mt-6 inline-flex justify-center px-5 py-2.5 rounded-xl text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors shadow-md"
              >
                {paidCtaLabel}
              </Link>
            </div>
          </ScrollReveal>
        </div>

        {/* Enterprise — custom scoped engagement (carried over from v3.11.0) */}
        <ScrollReveal animation="fade-up">
          <div className="mt-5 sm:mt-6 max-w-4xl mx-auto rounded-3xl border border-slate-700/60 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6 sm:p-8 text-white relative overflow-hidden shadow-xl">
            <div className="absolute top-0 right-0 w-72 h-72 bg-emerald-500/10 blur-3xl rounded-full pointer-events-none" />
            <div className="relative flex flex-col md:flex-row md:items-center gap-6 md:gap-8">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <Building2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <h3 className="text-lg font-bold text-white">Enterprise</h3>
                </div>
                <p className="text-xs text-slate-300 mb-4">
                  Built around your requirements
                </p>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                  {enterpriseFeatures.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-slate-200">
                      <Check className="h-3.5 w-3.5 text-emerald-400 mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col items-stretch md:items-center gap-3 md:w-56 shrink-0">
                <a
                  href={enterpriseMailto}
                  className="inline-flex justify-center px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors shadow-md"
                >
                  <Mail className="h-4 w-4 mr-2" />
                  Talk to us
                </a>
                <p className="text-[11px] text-slate-400 md:text-center leading-relaxed">
                  Custom pricing — scoped to your organisation&apos;s requirements
                </p>
              </div>
            </div>
          </div>
        </ScrollReveal>

        <p className="text-center text-[11px] text-muted-foreground mt-6">
          {footnote}
        </p>
      </div>
    </section>
  );
}
