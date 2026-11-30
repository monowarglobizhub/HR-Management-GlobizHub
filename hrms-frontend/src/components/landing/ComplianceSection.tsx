"use client";

import ScrollReveal from "@/components/ui/ScrollReveal";
import { Landmark, CheckCircle2 } from "lucide-react";
import { SectionData } from "@/lib/cms-types";

const DEFAULT_CARDS = [
  {
    title: "Employees' Provident Fund (EPF)",
    text: "12% Employee + 12% Employer with ₹15,000 wage cap",
  },
  {
    title: "Employees' State Insurance (ESIC)",
    text: "0.75% Employee + 3.25% Employer with ₹21,000 threshold",
  },
  {
    title: "Professional Tax (PT) & TDS",
    text: "State-wise PT slabs and Income Tax regime deductions",
  },
];

export default function ComplianceSection({ data = {} }: { data?: SectionData }) {
  const badge = data.badge ?? "STATUTORY COMPLIANCE";
  const title = data.title ?? "100% Indian Rules";
  const subtitle =
    data.subtitle ??
    "GlobizHR is designed around how Indian companies actually pay and manage people, so you spend less time on spreadsheets and statutory work.";
  const cards = (data.cards as typeof DEFAULT_CARDS) ?? DEFAULT_CARDS;

  return (
    <section id="compliance" className="py-16 sm:py-24 bg-card/30 border-b border-border/60">
      <div className="max-w-6xl mx-auto px-6">
        <ScrollReveal animation="fade-up">
          <div className="grid lg:grid-cols-2 gap-10 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-primary/20 text-slate-900 dark:text-primary border border-primary/30">
                <Landmark className="w-3.5 h-3.5" /> {badge}
              </div>
              <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight text-foreground leading-tight mt-4">
                {title}
              </h2>
              <p className="text-muted-foreground text-base leading-relaxed mt-4">{subtitle}</p>
              <ul className="mt-5 space-y-2 text-sm">
                {(data.bullets as string[]) ?? [
                  "EPF, ESI, Professional Tax and TDS in payroll",
                  "Salary structures with Basic, HRA and allowances",
                  "Loss of Pay calculated automatically from leave records",
                  "Holiday calendars for your offices and states",
                  "Pricing in ₹, with GST invoices",
                ].map((b: string, i: number) => (
                  <li key={i} className="flex items-start gap-2.5 font-medium text-foreground">
                    <CheckCircle2 className="w-4 h-4 text-primary mt-0.5 shrink-0" /> {b}
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-4">
              {cards.map((c, i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-border bg-card p-5 flex items-start justify-between gap-4 hover:border-primary/40 transition-all"
                >
                  <div>
                    <h4 className="font-bold text-foreground text-sm">{c.title}</h4>
                    <p className="text-xs text-muted-foreground mt-1">{c.text}</p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                    AUTOMATED
                  </span>
                </div>
              ))}
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
