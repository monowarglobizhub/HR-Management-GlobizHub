import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";

import { getPublishedPage, getSiteConfig, getPublishedPages } from "@/lib/cms-server";
import Markdown from "@/components/cms/Markdown";

/**
 * Super-admin published custom pages rendered at /[slug]:
 * terms, privacy, refund-policy, contact and ANY new page created in the
 * Platform Admin console with a custom slug. Content + per-page SEO come
 * from the CMS (CmsPage table).
 *
 * Design = exact copy of the original GlobizHR legal pages: sticky white
 * navbar with the official logo, orange document badge, white rounded card.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [page, site] = await Promise.all([getPublishedPage(slug), getSiteConfig()]);
  if (!page) return {};
  const title = page.seoTitle || page.title;
  const template = (site as any).seo?.titleTemplate || "%s | GlobizHR";
  return {
    title: title.includes("|") ? title : template.replace("%s", title),
    description: page.seoDescription || undefined,
    keywords: page.seoKeywords ? page.seoKeywords.split(",").map((k) => k.trim()) : undefined,
    openGraph: {
      title,
      description: page.seoDescription || undefined,
      images: page.ogImage ? [page.ogImage] : undefined,
      type: "article",
    },
  };
}

export default async function CmsSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = await getPublishedPage(slug);
  if (!page) notFound();

  // Footer quick links (published pages) for cross-navigation
  const pages = await getPublishedPages();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* Top Navbar — exact copy of the v1 legal page header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2.5 focus:outline-none group"
          >
            <div className="relative h-10 w-16 shrink-0 transition-transform group-hover:scale-105 duration-200">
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
              <span className="text-xl font-black text-slate-900 tracking-tight leading-none">
                Globiz<span className="text-[#F97316]">HR</span>
              </span>
              <span className="text-[10px] font-semibold text-slate-500 mt-0.5">
                {page.title}
              </span>
            </div>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#F97316] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12 md:py-16">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-10 shadow-sm">
          {/* Header */}
          <div className="border-b border-slate-100 pb-6 mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-orange-50 border border-orange-200 text-[#F97316] text-xs font-bold rounded-full mb-3">
              <FileText className="w-3.5 h-3.5" />
              <span className="uppercase tracking-wide">{page.title}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-slate-900 tracking-tight">
              {page.title}
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Last updated:{" "}
              {new Date(page.updatedAt).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              })}{" "}
              • GlobizHub India Pvt Ltd
            </p>
          </div>

          <div className="space-y-4">
            <Markdown content={page.content} />
          </div>

          {/* Cross links to other published pages */}
          {pages.length > 1 ? (
            <div className="pt-6 mt-8 border-t border-slate-100 flex flex-wrap gap-3">
              {pages
                .filter((p) => p.slug !== page.slug)
                .map((p) => (
                  <Link
                    key={p.slug}
                    href={`/${p.slug}`}
                    className="text-xs px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:text-[#F97316] hover:border-orange-200 transition-colors"
                  >
                    {p.title}
                  </Link>
                ))}
            </div>
          ) : null}

          <footer className="pt-8 mt-4 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap justify-between items-center gap-2">
            <span>&copy; {new Date().getFullYear()} GlobizHR. All rights reserved.</span>
            <span>A Product of GlobizHub India Pvt Ltd</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
