import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Scale,
  AlertCircle,
} from "lucide-react";
import { getPublicLegalPages, type LegalPageSummary } from "@/lib/legal-server";

/**
 * v3.19.0 — Public legal pages index (/legal, NO auth).
 *
 * Lists every published legal page (Terms of Service, Privacy Policy, Refund
 * Policy, …) as a card. Fetched server-side direct from the backend (same
 * pattern as lib/cms-server.ts) — failures degrade to a friendly state.
 *
 * Endpoint (backend ships in parallel):
 *   GET /legal → [{ slug, title, version, updatedAt }]
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Legal & Policies",
  description:
    "Terms of Service, Privacy Policy, Refund Policy and other legal documents governing GlobizHR.",
};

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
  return Number.isFinite(n) && n > 0 ? `v${n}` : null;
};

function LegalCard({ page }: { page: LegalPageSummary }) {
  const updated = fmtDate(page.updatedAt);
  const version = versionLabel(page.version);
  return (
    <Link
      href={`/legal/${page.slug}`}
      className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-orange-200 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
    >
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#F97316]">
          <FileText className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-bold text-slate-900 group-hover:text-[#F97316]">
            {page.title}
          </h2>
          {version && (
            <span className="mt-0.5 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Version {version.replace("v", "")}
            </span>
          )}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <span className="text-xs text-slate-500">
          {updated ? `Updated ${updated}` : "Published"}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#F97316]" />
      </div>
    </Link>
  );
}

export default async function LegalIndexPage() {
  const pages = await getPublicLegalPages();
  const available = pages !== null;
  const list = available ? pages : [];

  return (
    <div className="flex min-h-screen flex-col">
      {/* Sticky navbar — matches the public CMS page header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="group flex items-center gap-2.5">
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
            <div className="flex flex-col">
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
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition-colors hover:text-[#F97316] sm:text-sm"
          >
            <ArrowRight className="h-4 w-4 rotate-180" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 md:py-14">
        <div className="mb-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-bold text-[#F97316]">
              <Scale className="h-3.5 w-3.5" />
              <span className="uppercase tracking-wide">Policies &amp; Terms</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
              Legal &amp; Policies
            </h1>
            <p className="mt-1.5 max-w-xl text-sm text-slate-500">
              The agreements and policies that govern your use of GlobizHR.
            </p>
          </div>
          {list.length > 0 && (
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-500 border border-slate-200">
              {list.length} document{list.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {!available ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
            <AlertCircle className="h-8 w-8 text-slate-300" />
            <p className="text-sm text-slate-500">
              The legal pages service is not available right now — please try
              again later.
            </p>
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <FileText className="h-8 w-8 text-slate-300" />
            <p className="text-sm text-slate-500">
              No legal pages have been published yet.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => (
              <LegalCard key={p.slug} page={p} />
            ))}
          </div>
        )}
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
