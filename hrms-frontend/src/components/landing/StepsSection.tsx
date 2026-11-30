"use client";

import ScrollReveal from "@/components/ui/ScrollReveal";
import { SectionData } from "@/lib/cms-types";

const DEFAULT_STEPS = [
  {
    step: "1",
    title: "Set up your company",
    text: "Our 10-step wizard covers departments, designations, shifts, leave types and holidays.",
  },
  {
    step: "2",
    title: "Add your team",
    text: "Invite employees or import them. Each person gets their own login with the right access.",
  },
  {
    step: "3",
    title: "Run your HR",
    text: "Track attendance, approve leave and run payroll. Payslips reach employees automatically.",
  },
];

export default function StepsSection({ data = {} }: { data?: SectionData }) {
  const badge = data.badge ?? "GET STARTED IN MINUTES";
  const title = data.title ?? "Up and running in 3 simple steps";
  const steps = (data.steps as typeof DEFAULT_STEPS) ?? DEFAULT_STEPS;

  return (
    <section id="steps" className="py-16 sm:py-20 bg-background border-b border-border/40">
      <div className="max-w-6xl mx-auto px-6">
        <ScrollReveal animation="fade-up">
          <div className="text-center mb-10">
            <span className="inline-block text-[11px] font-bold uppercase tracking-widest text-primary font-mono px-3 py-1 rounded-full border border-primary/25 bg-primary/5">
              {badge}
            </span>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-foreground mt-4">
              {title}
            </h2>
          </div>
          <div className="grid md:grid-cols-3 gap-5">
            {steps.map((s, i) => (
              <div
                key={i}
                className="relative rounded-2xl border border-border bg-card p-6 hover:border-primary/40 hover:shadow-lg transition-all duration-300"
              >
                <div className="absolute -top-4 left-6 w-9 h-9 rounded-xl bg-primary text-primary-foreground font-black flex items-center justify-center shadow-md text-sm">
                  {s.step}
                </div>
                <h3 className="font-bold text-foreground mt-4 mb-2">{s.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{s.text}</p>
              </div>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
