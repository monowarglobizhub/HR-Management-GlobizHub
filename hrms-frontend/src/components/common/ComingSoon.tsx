"use client";

import React from "react";
import Link from "next/link";
import { Sparkles, ArrowRight, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Shared "Coming Soon" primitives.
 *
 * v3.9.6 introduced the Intelligence suite (AI Studio, OCR Assistant,
 * Surveys & Pulse). Capabilities that run fully in-product are live
 * immediately; capabilities that need an external AI/OCR service ship
 * with these badges so the feature surface is visible without faking
 * results.
 */

export function ComingSoonBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-600",
        className,
      )}
    >
      <Sparkles className="h-3 w-3" />
      Coming Soon
    </span>
  );
}

export function ComingSoonCard({
  icon: Icon,
  title,
  description,
  href,
  hrefLabel,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Optional deep-link to the module that will host the capability */
  href?: string;
  hrefLabel?: string;
  className?: string;
}) {
  return (
    <Card className={cn("border-dashed", className)}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-primary/10 p-2.5">
              <Icon className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="font-medium leading-tight">{title}</div>
              <ComingSoonBadge className="mt-1" />
            </div>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{description}</p>
        {href && (
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link href={href}>
              {hrefLabel || "Preview"} <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** Inline strip used inside existing module pages (recruitment, payroll, …). */
export function ComingSoonStrip({
  title,
  description,
  href,
  hrefLabel,
}: {
  title: string;
  description: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 px-4 py-3">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {title} <ComingSoonBadge />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      {href && (
        <Button asChild variant="outline" size="sm">
          <Link href={href}>
            {hrefLabel || "Open"} <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Link>
        </Button>
      )}
    </div>
  );
}
