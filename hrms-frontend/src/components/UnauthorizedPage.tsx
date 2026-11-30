"use client";

// src/components/UnauthorizedPage.tsx
// Common "Access Denied" screen rendered by the RouteGuard whenever a user
// opens a workspace page their role/designation/plan does not include.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Headset, LayoutDashboard, Lock, Sparkles } from "lucide-react";

export default function UnauthorizedPage({
  attemptedPath,
  reason,
  moduleLabel,
  planModuleKey,
}: {
  attemptedPath?: string;
  reason?: "role" | "module" | "plan";
  moduleLabel?: string;
  planModuleKey?: string;
}) {
  const router = useRouter();

  const headline =
    reason === "plan"
      ? `${moduleLabel ?? "This module"} is not in your plan`
      : reason === "module"
        ? "You don't have access to this module"
        : "Access denied";

  const detail =
    reason === "plan"
      ? `Your current plan does not include ${moduleLabel ?? "this module"}. Upgrade to unlock it for your whole workspace — your data stays intact.`
      : `Your role or designation does not include the ${moduleLabel ? `"${moduleLabel}"` : "this"} module. If you believe this is a mistake, ask your HR administrator to review the designation permissions.`;

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10">
          <Lock className="h-7 w-7 text-destructive" />
        </div>

        <h2 className="text-lg font-bold text-foreground tracking-tight">{headline}</h2>
        <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{detail}</p>

        {attemptedPath && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-muted/70 px-2.5 py-1 font-mono text-[11px] text-muted-foreground break-all">
            {attemptedPath}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2">
          <Link
            href="/workspace/dashboard"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
          >
            <LayoutDashboard className="h-4 w-4" />
            Back to Dashboard
          </Link>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => router.back()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Go back
            </button>
            <Link
              href="/workspace/support"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors"
            >
              <Headset className="h-4 w-4" />
              Help &amp; Support
            </Link>
          </div>

          {reason === "plan" && (
            <Link
              href="/workspace/settings/billing"
              className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/15 transition-colors"
            >
              <Sparkles className="h-4 w-4" />
              View plans &amp; upgrade
            </Link>
          )}
        </div>

        <p className="mt-4 text-[11px] text-muted-foreground">
          Access is managed per designation by your HR administrator.
        </p>
      </div>
    </div>
  );
}
