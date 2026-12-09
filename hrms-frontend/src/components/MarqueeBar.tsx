"use client";

/**
 * v3.16.0 — MarqueeBar: the slim announcements ticker shown above every
 * workspace page for every employee.
 *
 * - GET /marquee via react-query (60s staleTime); 404 / error / empty →
 *   renders NOTHING (never crashes the shell).
 * - Items scroll sequentially in a seamless CSS keyframes loop (track
 *   duplicated 2×), pause on hover, tone-colored dot per item, item is a
 *   clickable link when `url` is present.
 * - Dismissible per session (sessionStorage flag survives navigation).
 */

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { marqueeApi, type MarqueeItem } from "@/lib/api/marquee";
import { Megaphone, X } from "lucide-react";

const DISMISS_KEY = "globizhr_marquee_dismissed_v1";

const TONE_DOT: Record<string, string> = {
  info: "bg-indigo-500",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
};

const TONE_TEXT: Record<string, string> = {
  info: "text-indigo-800 dark:text-indigo-200",
  success: "text-emerald-800 dark:text-emerald-200",
  warning: "text-amber-800 dark:text-amber-200",
};

function normalizeItems(data: any): MarqueeItem[] {
  const raw: any[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return raw
    .filter((it) => it && typeof it.text === "string" && it.text.trim().length > 0)
    .filter((it) => it.enabled !== false)
    .map((it, i) => ({
      id: String(it.id ?? `m-${i}`),
      text: String(it.text).trim(),
      tone: it.tone || "info",
      url: it.url || null,
    }));
}

export function MarqueeBar() {
  const [dismissed, setDismissed] = useState(true); // SSR-safe: hidden until mounted

  // Restore the per-session dismissal (never during SSR)
  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  const { data, isError } = useQuery({
    queryKey: ["marquee"],
    queryFn: marqueeApi.list,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const items = useMemo(() => normalizeItems(data), [data]);

  const dismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore private-mode storage failures
    }
  };

  // Graceful: no items, API error (e.g. 404 before backend ships) or dismissed
  if (isError || dismissed || items.length === 0) return null;

  const durationSec = Math.max(24, items.length * 12);

  return (
    <div
      role="region"
      aria-label="Announcements ticker"
      className="relative z-10 flex w-full max-w-full items-stretch overflow-hidden border-b border-indigo-100 bg-indigo-50/90 dark:border-indigo-900/60 dark:bg-indigo-950/40"
    >
      {/* Keyframes for the seamless scroll (duplicated track = -50% loop) */}
      <style>{`
        @keyframes marquee-scroll {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        .marquee-track {
          animation: marquee-scroll var(--marquee-duration, 40s) linear infinite;
          will-change: transform;
        }
        .marquee-track:hover { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) {
          .marquee-track { animation: none; }
        }
      `}</style>

      {/* Label cap */}
      <span className="flex shrink-0 items-center gap-1.5 border-r border-indigo-100 bg-indigo-100/70 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-900/40 dark:text-indigo-200">
        <Megaphone className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Updates</span>
      </span>

      {/* Scrolling items — duplicated once for the seamless -50% loop */}
      <div className="min-w-0 flex-1 overflow-hidden">
        <div
          className="marquee-track flex w-max max-w-none items-center"
          style={{ ["--marquee-duration" as any]: `${durationSec}s` }}
        >
          {[...items, ...items].map((item, idx) => {
            const tone = String(item.tone || "info");
            const inner = (
              <>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[tone] || TONE_DOT.info}`}
                  aria-hidden
                />
                <span
                  className={`whitespace-nowrap text-xs font-medium ${TONE_TEXT[tone] || TONE_TEXT.info}`}
                >
                  {item.text}
                </span>
              </>
            );
            return (
              <span key={`${item.id}-${idx}`} className="flex items-center px-4 py-1.5">
                {item.url ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 rounded-md px-1 py-0.5 hover:underline"
                    title={item.text}
                  >
                    {inner}
                  </a>
                ) : (
                  <span className="flex items-center gap-1.5">{inner}</span>
                )}
                <span
                  className="ml-4 h-3 w-px bg-indigo-200 dark:bg-indigo-800"
                  aria-hidden
                />
              </span>
            );
          })}
        </div>
      </div>

      {/* Per-session dismiss */}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss announcements ticker"
        title="Hide the ticker for this session"
        className="shrink-0 border-l border-indigo-100 px-2.5 text-indigo-500 transition-colors hover:bg-indigo-100/70 hover:text-indigo-800 dark:border-indigo-900/60 dark:hover:bg-indigo-900/40"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default MarqueeBar;
