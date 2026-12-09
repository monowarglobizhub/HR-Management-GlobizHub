/**
 * v3.19.0 — Shared lightweight renderer for public legal page content.
 *
 * The backend stores plain-text-ish content that may contain simple markdown:
 *   # / ## / ###  → headings
 *   "- " / "* "   → bulleted list items
 *   "1. " style   → numbered list items
 *   blank lines   → paragraph breaks (consecutive text lines merge into one)
 *
 * Everything is rendered as React text nodes — content is admin-authored but
 * NEVER injected as HTML, so there is no XSS surface
 * (no dangerouslySetInnerHTML anywhere in this pipeline).
 *
 * Used by BOTH the public viewer (/legal, /legal/[slug]) and the platform
 * admin editor's view mode so they render identically.
 */

import React from "react";

type Block =
  | { kind: "h1" | "h2" | "h3"; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] };

function parseBlocks(content: string): Block[] {
  const lines = (content || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "p", text: paragraph.join(" ").trim() });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ kind: list.kind, items: list.items });
      list = null;
    }
  };

  for (const raw of lines) {
    const t = raw.trim();

    if (!t) {
      flushParagraph();
      flushList();
      continue;
    }

    const h = /^(#{1,3})\s+(.*)$/.exec(t);
    if (h) {
      flushParagraph();
      flushList();
      blocks.push({
        kind: (["h1", "h2", "h3"] as const)[h[1].length - 1],
        text: h[2].replace(/#+\s*$/, "").trim(),
      });
      continue;
    }

    const ul = /^[-*•]\s+(.*)$/.exec(t);
    if (ul) {
      flushParagraph();
      if (!list || list.kind !== "ul") {
        flushList();
        list = { kind: "ul", items: [] };
      }
      list.items.push(ul[1].trim());
      continue;
    }

    const ol = /^\d+[.)]\s+(.*)$/.exec(t);
    if (ol) {
      flushParagraph();
      if (!list || list.kind !== "ol") {
        flushList();
        list = { kind: "ol", items: [] };
      }
      list.items.push(ol[1].trim());
      continue;
    }

    flushList();
    paragraph.push(t);
  }
  flushParagraph();
  flushList();
  return blocks;
}

export default function LegalDoc({
  content,
  className = "",
}: {
  content: string;
  /** Extra classes for the outer container (spacing/typography tweaks). */
  className?: string;
}) {
  const blocks = parseBlocks(content);

  if (blocks.length === 0) {
    return (
      <p className={`text-sm italic text-slate-400 ${className}`}>
        This page has no content yet.
      </p>
    );
  }

  return (
    <div className={`space-y-4 text-slate-700 ${className}`}>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "h1":
            return (
              <h2
                key={i}
                className="pt-2 text-lg sm:text-xl font-bold tracking-tight text-slate-900 break-words"
              >
                {b.text}
              </h2>
            );
          case "h2":
            return (
              <h3
                key={i}
                className="pt-2 text-base sm:text-lg font-semibold text-slate-900 break-words"
              >
                {b.text}
              </h3>
            );
          case "h3":
            return (
              <h4
                key={i}
                className="pt-1 text-sm sm:text-base font-semibold text-slate-800 break-words"
              >
                {b.text}
              </h4>
            );
          case "ul":
            return (
              <ul
                key={i}
                className="list-disc space-y-1.5 pl-5 marker:text-slate-400"
              >
                {b.items.map((it, j) => (
                  <li key={j} className="leading-relaxed break-words">
                    {it}
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol
                key={i}
                className="list-decimal space-y-1.5 pl-5 marker:text-slate-400"
              >
                {b.items.map((it, j) => (
                  <li key={j} className="leading-relaxed break-words">
                    {it}
                  </li>
                ))}
              </ol>
            );
          default:
            return (
              <p key={i} className="leading-relaxed break-words">
                {b.text}
              </p>
            );
        }
      })}
    </div>
  );
}
