"use client";

import ScrollReveal from "@/components/ui/ScrollReveal";
import { ShieldCheck, ClipboardList, FolderLock, Smartphone, Bell, Lock } from "lucide-react";
import { SectionData } from "@/lib/cms-types";

const DEFAULT_CARDS = [
  {
    icon: "shield",
    title: "Role-Based Access Control",
    text: "Admin, HR Manager, and Staff permission guards.",
  },
  {
    icon: "audit",
    title: "Immutable Audit Logs",
    text: "Full activity logs for administrative traceability.",
  },
  {
    icon: "vault",
    title: "Encrypted Document Vault",
    text: "Secure cloud storage for employee files & IDs.",
  },
];

const CARD_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  shield: ShieldCheck,
  audit: ClipboardList,
  vault: FolderLock,
  mobile: Smartphone,
  bell: Bell,
  lock: Lock,
};

export default function SecurityBanner({ data = {} }: { data?: SectionData }) {
  const cards = (data.cards as typeof DEFAULT_CARDS) ?? DEFAULT_CARDS;
  return (
    <section id="security" className="py-20 bg-card border-y border-border/80">
      <div className="max-w-7xl mx-auto px-6">
        <ScrollReveal animation="fade-up">
          <div className="grid md:grid-cols-3 gap-8 text-center md:text-left items-center">
            {cards.map((c, i) => {
              const Icon = CARD_ICONS[c.icon] || ShieldCheck;
              const tones = [
                "bg-primary/20 text-slate-900 dark:text-primary",
                "bg-blue-500/10 text-blue-600",
                "bg-purple-500/10 text-purple-600",
              ];
              return (
                <div key={i} className="flex items-center justify-center md:justify-start space-x-4">
                  <div className={`p-3 rounded-2xl ${tones[i % tones.length]}`}>
                    <Icon className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="font-bold text-foreground">{c.title}</h4>
                    <p className="text-sm text-muted-foreground">{c.text}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
