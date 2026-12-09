import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  ChevronLeft,
  Scale,
} from "lucide-react";
import { getPublicLegalPage } from "@/lib/legal-server";
import LegalDoc from "@/components/legal/LegalDoc";

/**
 * v3.19.0 — Public legal page reader (/legal/[slug], NO auth).
 *
 * Clean article layout: white card, max-width prose column, title, version +
 * updated meta line, content rendered by the shared <LegalDoc /> renderer
 * (simple markdown → React elements, never raw HTML).
 *
 * Fetched server-side direct from the backend (same pattern as the CMS
 * /[slug] page) — missing or unpublished slugs fall through to the 404 page.
 *
 * Endpoint (backend ships in parallel):
 *   GET /legal/:slug → { slug, title, content, version, updatedAt, published }
 */

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await getPublicLegalPage(slug);
  if (!page) return { title: "Legal & Policies" };
  return {
    title: page.title,
    description: `${page.title} — GlobizHR legal document (version ${page.version}).`,
  };
}

const fmtDate = (v?: string | null) => {
  if (!v || isNaN(new Date(v).getTime())) return null;
  return new Date(v).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const versionLabel = (v?: number | string | null) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export default async function LegalArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = await getPublicLegalPage(slug);
  if (!page) notFound();

  const updated = fmtDate(page.updatedAt);
  const version = versionLabel(page.version);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Sticky navbar — matches the public CMS page header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/legal" className="group flex items-center gap-2.5">
            <div className="relative h-10 w-16 shrink-0 transition-transform duration-200 group-hover:scale-105">
              <Image
                src="/globizhr-logo.png"
                alt="GlobizHR Logo"
                fill
                className="object-contain"
                sizes="64px"
                priority
              />
            </div>
            <div className="hidden min-w-0 flex-col sm:flex">
              <span className="text-xl font-black leading-none tracking-tight text-slate-900">
                Globiz<span className="text-[#F97316]">HR</span>
              </span>
              <span className="mt-0.5 text-[10px] font-semibold text-slate-500">
                Legal Center
              </span>
            </div>
          </Link>
          <Link
            href="/"
            className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 transition-colors hover:text-[#F97316] sm:text-sm"
          >
            <ArrowRight className="h-4 w-4 rotate-180" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 md:py-14">
        {/* Breadcrumb / back to index */}
        <Link
          href="/legal"
          className="mb-5 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition-colors hover:text-[#F97316]"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          All legal pages
        </Link>

        <article className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-10">
          <div className="mb-8 border-b border-slate-100 pb-6">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-bold text-[#F97316]">
              <Scale className="h-3.5 w-3.5" />
              <span className="uppercase tracking-wide">GlobizHR Policy</span>
            </div>
            <h1 className="break-words text-2xl font-black tracking-tight text-slate-900 sm:text-3xl md:text-4xl">
              {page.title}
            </h1>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 sm:text-sm">
              {version !== null && (
                <>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    Version {version}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>
                {updated ? `Updated ${updated}` : "Published document"}
              </span>
            </p>
          </div>

          <LegalDoc content={page.content || ""} className="text-[15px]" />
        </article>

        {/* Footer nav back to the index */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/legal"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-orange-200 hover:text-[#F97316]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Back to Legal &amp; Policies
          </Link>
          <Link
            href="/"
            className="text-xs font-semibold text-slate-500 transition-colors hover:text-[#F97316]"
          >
            GlobizHR Home
          </Link>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:px-6">
          <span>
            &copy; {new Date().getFullYear()} GlobizHR. All rights reserved.
          </span>
          <span>A Product of GlobizHub India Pvt Ltd</span>
        </div>
      </footer>
    </div>
  );
}
