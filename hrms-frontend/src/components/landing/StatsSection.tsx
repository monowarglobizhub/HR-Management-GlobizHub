"use client";

import ScrollReveal from "@/components/ui/ScrollReveal";
import { SectionData } from "@/lib/cms-types";

const DEFAULT_STATS = [
  { value: "₹1,000 Cr+", label: "ANNUAL PAYOUTS DISBURSED" },
  { value: "99.98%", label: "ON-TIME SLA SETTLEMENT" },
  { value: "150+", label: "STATUTORY JURISDICTIONS" },
  { value: "0%", label: "HIDDEN PLATFORM FEES" },
];

export default function StatsSection({ data = {} }: { data?: SectionData }) {
  const stats = (data.stats as typeof DEFAULT_STATS) ?? DEFAULT_STATS;

  return (
    <section id="stats" className="py-14 bg-slate-950 border-y border-slate-800/80">
      <div className="max-w-6xl mx-auto px-6">
        <ScrollReveal animation="fade-up">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
            {stats.map((s, i) => (
              <div key={i}>
                <p className="text-2xl sm:text-4xl font-black font-mono bg-gradient-to-r from-sky-400 to-primary bg-clip-text text-transparent">
                  {s.value}
                </p>
                <p className="text-[10px] sm:text-[11px] font-bold text-slate-400 tracking-widest mt-2">
                  {s.label}
                </p>
              </div>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
