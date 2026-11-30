import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Shield } from "lucide-react";

import { getPublishedPage, getSiteConfig, getPublishedPages } from "@/lib/cms-server";
import Markdown from "@/components/cms/Markdown";

/**
 * Super-admin published custom pages rendered at /[slug]:
 * privacy, terms, refund-policy, contact and ANY new page created in the
 * Platform Admin console with a custom slug. Content + per-page SEO come
 * from the CMS (CmsPage table).
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [page, site] = await Promise.all([getPublishedPage(slug), getSiteConfig()]);
  if (!page) return {};
  const title = page.seoTitle || page.title;
  const template = site.seo?.titleTemplate || "%s | GlobizHR";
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
    <div className="min-h-screen bg-slate-950 text-slate-200">
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to GlobizHR
          </Link>
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Legal & Compliance
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-12 space-y-8">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight">{page.title}</h1>
          <p className="text-sm text-slate-400 mt-2">
            Last updated:{" "}
            {new Date(page.updatedAt).toLocaleDateString("en-IN", {
              year: "numeric",
              month: "long",
            })}{" "}
            • GlobizHR
          </p>
        </div>

        <section className="space-y-4 text-sm text-slate-300 leading-relaxed">
          <Markdown content={page.content} />
        </section>

        {pages.length > 1 ? (
          <div className="pt-6 border-t border-slate-800 flex flex-wrap gap-3">
            {pages
              .filter((p) => p.slug !== page.slug)
              .map((p) => (
                <Link
                  key={p.slug}
                  href={`/${p.slug}`}
                  className="text-xs px-3 py-1.5 rounded-full border border-slate-800 bg-slate-900/60 text-slate-400 hover:text-white hover:border-slate-600 transition-colors"
                >
                  {p.title}
                </Link>
              ))}
          </div>
        ) : null}

        <footer className="pt-8 border-t border-slate-800 text-xs text-slate-500 flex justify-between items-center">
          <span>&copy; {new Date().getFullYear()} GlobizHR. All rights reserved.</span>
          <span>A Product of Globizhub India Pvt Ltd</span>
        </footer>
      </main>
    </div>
  );
}
