/**
 * Minimal, dependency-free Markdown renderer for CMS page content.
 * Supports: h1/h2/h3, paragraphs, bold, italic, inline code, links,
 * unordered/ordered lists, blockquotes and hr. Output is rendered as React
 * elements (never raw HTML injection) so admin content cannot XSS the site.
 */
import React from "react";

function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Tokenizer for **bold**, *italic*, `code`, [text](href)
  const re =
    /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-i${i++}`;
    if (tok.startsWith("**")) {
      nodes.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-slate-100 text-orange-700 text-[0.85em] font-mono"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("[")) {
      const mm = /\[([^\]]+)\]\(([^)]+)\)/.exec(tok);
      if (mm) {
        nodes.push(
          <a
            key={key}
            href={mm[2]}
            target={mm[2].startsWith("http") ? "_blank" : undefined}
            rel={mm[2].startsWith("http") ? "noopener noreferrer" : undefined}
            className="text-[#F97316] font-bold hover:underline underline-offset-2"
          >
            {mm[1]}
          </a>
        );
      }
    } else {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export default function Markdown({ content }: { content: string }) {
  const lines = (content || "").split("\n");
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];
  let key = 0;

  const flushList = () => {
    if (!list) return;
    const L = list;
    const items = L.items.map((it, idx) => (
      <li key={idx}>{renderInline(it, `${key}-li${idx}`)}</li>
    ));
    blocks.push(
      L.ordered ? (
        <ol key={`b${key++}`} className="list-decimal list-inside space-y-1.5 pl-1 marker:text-slate-400">
          {items}
        </ol>
      ) : (
        <ul key={`b${key++}`} className="list-disc list-inside space-y-2 pl-5 marker:text-slate-400">
          {items}
        </ul>
      )
    );
    list = null;
  };

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push(
      <p key={`b${key++}`} className="leading-relaxed">
        {renderInline(paragraph.join(" "), `p${key}`)}
      </p>
    );
    paragraph = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const t = line.trim();

    if (!t) {
      flushParagraph();
      flushList();
      continue;
    }
    if (t.startsWith("### ")) {
      flushParagraph();
      flushList();
      const txt = t.slice(4);
      blocks.push(
        <h3 key={`b${key++}`} className="text-base font-bold text-slate-900 pt-2">
          {renderInline(txt, `h3${key}`)}
        </h3>
      );
      continue;
    }
    if (t.startsWith("## ")) {
      flushParagraph();
      flushList();
      const txt = t.slice(3);
      blocks.push(
        <h2
          key={`b${key++}`}
          className="text-lg sm:text-xl font-bold text-slate-900 border-b border-slate-100 pb-2 pt-4"
        >
          {renderInline(txt, `h2${key}`)}
        </h2>
      );
      continue;
    }
    if (t.startsWith("# ")) {
      flushParagraph();
      flushList();
      blocks.push(
        <h1 key={`b${key++}`} className="text-2xl font-extrabold text-slate-900">
          {renderInline(t.slice(2), `h1${key}`)}
        </h1>
      );
      continue;
    }
    if (t === "---") {
      flushParagraph();
      flushList();
      blocks.push(<hr key={`b${key++}`} className="border-slate-200" />);
      continue;
    }
    if (t.startsWith("> ")) {
      flushParagraph();
      flushList();
      blocks.push(
        <blockquote
          key={`b${key++}`}
          className="border-l-4 border-orange-400/70 pl-4 py-2 text-slate-600 italic"
        >
          {renderInline(t.slice(2), `q${key}`)}
        </blockquote>
      );
      continue;
    }
    const ulMatch = /^[-*]\s+(.*)$/.exec(t);
    if (ulMatch) {
      flushParagraph();
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(ulMatch[1]);
      continue;
    }
    const olMatch = /^\d+[.)]\s+(.*)$/.exec(t);
    if (olMatch) {
      flushParagraph();
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(olMatch[1]);
      continue;
    }
    flushList();
    paragraph.push(t);
  }
  flushParagraph();
  flushList();

  return <div className="space-y-4 text-sm sm:text-base text-slate-600">{blocks}</div>;
}
