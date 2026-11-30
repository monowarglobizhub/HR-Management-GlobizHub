"use client";

import ScrollReveal from "@/components/ui/ScrollReveal";
import Markdown from "@/components/cms/Markdown";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SectionData } from "@/lib/cms-types";

/**
 * Fully free-form section: any super-admin-defined content (markdown body),
 * with optional badge/title/CTA. Lets the landing page grow custom blocks
 * (testimonials, announcements, banners...) without code changes.
 */
export default function CustomSection({ data = {} }: { data?: SectionData }) {
  const badge = data.badge ?? "";
  const title = data.title ?? "";
  const body = data.body ?? "";
  const ctaLabel = data.ctaLabel ?? "";
  const ctaHref = data.ctaHref ?? "";
  const anchor = data.anchorId ? String(data.anchorId) : undefined;

  return (
    <section id={anchor} className="py-16 sm:py-20 bg-background border-b border-border/40">
      <div className="max-w-4xl mx-auto px-6">
        <ScrollReveal animation="fade-up">
          {badge ? (
            <span className="inline-block text-[11px] font-bold uppercase tracking-widest text-primary font-mono px-3 py-1 rounded-full border border-primary/25 bg-primary/5 mb-4">
              {badge}
            </span>
          ) : null}
          {title ? (
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground mb-5">
              {title}
            </h2>
          ) : null}
          <Markdown content={body} />
          {ctaLabel && ctaHref ? (
            <Link
              href={ctaHref}
              className="mt-6 inline-flex items-center gap-1.5 font-bold text-primary hover:underline text-sm"
            >
              {ctaLabel} <ArrowRight className="w-4 h-4" />
            </Link>
          ) : null}
        </ScrollReveal>
      </div>
    </section>
  );
}
