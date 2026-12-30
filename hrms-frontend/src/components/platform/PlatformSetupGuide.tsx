"use client";

/**
 * v3.34.0 — Platform Setup Guide modal (the "New Setup Guide").
 *
 * A step-by-step walkthrough for the SaaS owner: commercial defaults →
 * plans → entitlement matrix → flags → coupons → onboarding → billing →
 * legal → day-2 ops. Opened from the header search bar (guide hits),
 * the header Guide button, or /platform-admin/dashboard?openGuide=1.
 * Progress is persisted in localStorage so returning admins see where
 * they left off.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PLATFORM_GUIDE_TOPICS, type PlatformGuideTopic } from "@/lib/platform-search";
import {
  CheckCircle2,
  Circle,
  ChevronRight,
  ExternalLink,
  BookOpen,
  RotateCcw,
} from "lucide-react";

const PROGRESS_KEY = "globiz.platformGuide.progress.v1";

function loadProgress(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(PROGRESS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function PlatformSetupGuide({
  open,
  onOpenChange,
  initialTopicId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTopicId?: string | null;
}) {
  const [progress, setProgress] = useState<Record<string, boolean>>({});
  const [activeId, setActiveId] = useState<string>(PLATFORM_GUIDE_TOPICS[0].id);

  useEffect(() => {
    if (open) setProgress(loadProgress());
  }, [open]);

  useEffect(() => {
    if (open && initialTopicId) setActiveId(initialTopicId);
  }, [open, initialTopicId]);

  const toggleDone = useCallback((id: string) => {
    setProgress((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
      } catch {
        /* private mode — progress just won't persist */
      }
      return next;
    });
  }, []);

  const resetProgress = useCallback(() => {
    setProgress({});
    try {
      window.localStorage.removeItem(PROGRESS_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const active: PlatformGuideTopic = useMemo(
    () => PLATFORM_GUIDE_TOPICS.find((t) => t.id === activeId) || PLATFORM_GUIDE_TOPICS[0],
    [activeId],
  );
  const doneCount = PLATFORM_GUIDE_TOPICS.filter((t) => progress[t.id]).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-[calc(100vw-2rem)] sm:w-[calc(100vw-4rem)] max-h-[85vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-5 sm:px-6 pt-5 pb-4 pr-14 border-b border-border bg-gradient-to-r from-primary/5 to-transparent">
          <div>
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
              <BookOpen className="size-4.5 text-primary shrink-0" />
              Platform Setup Guide
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs sm:text-sm">
              Everything to launch GlobizHR as a SaaS — {doneCount}/{PLATFORM_GUIDE_TOPICS.length} steps done.
            </DialogDescription>
          </div>
          {/* Progress bar */}
          <div className="mt-3 h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${(doneCount / PLATFORM_GUIDE_TOPICS.length) * 100}%` }}
            />
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Step list */}
          <nav className="shrink-0 overflow-y-auto border-b sm:border-b-0 sm:border-r border-border p-2 sm:w-64">
            <ul className="space-y-0.5">
              {PLATFORM_GUIDE_TOPICS.map((t) => {
                const isActive = t.id === activeId;
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(t.id)}
                      className={`w-full flex items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? "bg-primary/10 text-foreground font-semibold"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {progress[t.id] ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-status-green" />
                      ) : (
                        <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/50" />
                      )}
                      <span className="min-w-0">
                        <span className="block font-mono text-[10px] uppercase tracking-wider opacity-70">
                          Step {t.step}
                        </span>
                        {t.title}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Detail pane */}
          <div className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-6">
            <p className="text-[11px] font-mono uppercase tracking-wider text-primary">
              Step {active.step} of {PLATFORM_GUIDE_TOPICS.length}
            </p>
            <h3 className="mt-1.5 text-lg font-bold text-foreground">{active.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{active.summary}</p>

            <ul className="mt-4 space-y-3">
              {active.detail.map((d, i) => (
                <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-foreground/90">
                  <ChevronRight className="mt-1 size-3.5 shrink-0 text-primary/70" />
                  <span>{d}</span>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {active.href && (
                <Button asChild size="sm" className="cursor-pointer">
                  <Link href={active.href} onClick={() => onOpenChange(false)}>
                    {active.cta || "Open page"}
                    <ExternalLink className="ml-1.5 size-3.5" />
                  </Link>
                </Button>
              )}
              <Button
                variant={progress[active.id] ? "outline" : "default"}
                size="sm"
                onClick={() => toggleDone(active.id)}
                className="cursor-pointer"
              >
                {progress[active.id] ? (
                  <>
                    <CheckCircle2 className="mr-1.5 size-3.5 text-status-green" />
                    Mark as not done
                  </>
                ) : (
                  "Mark step as done"
                )}
              </Button>
            </div>

            {/* Prev / next / reset */}
            <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
              <Button
                variant="ghost"
                size="sm"
                disabled={active.step <= 1}
                onClick={() => setActiveId(PLATFORM_GUIDE_TOPICS[active.step - 2].id)}
                className="cursor-pointer"
              >
                Previous
              </Button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetProgress}
                  title="Reset guide progress"
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted transition-colors cursor-pointer"
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={active.step >= PLATFORM_GUIDE_TOPICS.length}
                  onClick={() => setActiveId(PLATFORM_GUIDE_TOPICS[active.step].id)}
                  className="cursor-pointer"
                >
                  Next step
                  <ChevronRight className="ml-1 size-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mount once in the platform shell: listens for the header-search /
 * guide-button events and the ?openGuide=1 deep link.
 */
export function PlatformGuideHost() {
  const [open, setOpen] = useState(false);
  const [topicId, setTopicId] = useState<string | null>(null);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setTopicId(detail.topicId || null);
      setOpen(true);
    };
    window.addEventListener("globiz:open-platform-guide", onOpen);
    // Deep link: /platform-admin/<anywhere>?openGuide=1[&topic=<id>]
    const params = new URLSearchParams(window.location.search);
    if (params.get("openGuide") === "1") {
      setTopicId(params.get("topic"));
      setOpen(true);
      params.delete("openGuide");
      params.delete("topic");
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        window.location.pathname + (qs ? `?${qs}` : ""),
      );
    }
    return () => window.removeEventListener("globiz:open-platform-guide", onOpen);
  }, []);

  return (
    <PlatformSetupGuide
      open={open}
      onOpenChange={setOpen}
      initialTopicId={topicId}
    />
  );
}

export function GuideTriggerButton({
  onOpen,
}: {
  onOpen?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => (onOpen ? onOpen() : import("@/lib/platform-search").then((m) => m.openPlatformGuide()))}
      title="Open the Platform Setup Guide"
      className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer shrink-0"
    >
      <BookOpen className="size-3.5" />
      <span className="hidden sm:inline">Setup Guide</span>
    </button>
  );
}
