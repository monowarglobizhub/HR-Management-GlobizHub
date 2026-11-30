import "server-only";
import {
  FALLBACK_PRICING,
  FALLBACK_SITE_CONFIG,
  PublicPricing,
  SiteConfig,
} from "./cms-types";

/**
 * Server-side CMS fetchers used by the landing page, custom slug pages,
 * sitemap and robots. Calls the NestJS backend directly (SSR) — every value
 * is super-admin editable from the Platform Admin console. Falls back to
 * built-in defaults when the backend is unreachable so the marketing site
 * never goes blank.
 */

const BACKEND =
  process.env.BACKEND_ORIGIN ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:5000";

/** Public site base URL used for sitemap/robots/metadata (SEO setting wins). */
export function getSiteBaseUrl(canonicalUrl?: string): string {
  const base =
    (canonicalUrl || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  return base || "http://localhost:3000";
}

async function fetchBackend<T>(path: string, timeoutMs = 4000): Promise<T | null> {
  try {
    const res = await fetch(`${BACKEND}${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface SitePayload {
  config: SiteConfig;
  pricing: PublicPricing;
}

export async function getSitePayload(): Promise<SitePayload> {
  const data = await fetchBackend<{
    config: SiteConfig;
    pricing: PublicPricing;
  }>("/cms/site");
  if (!data?.config) {
    return { config: FALLBACK_SITE_CONFIG, pricing: FALLBACK_PRICING };
  }
  return {
    config: data.config,
    pricing: { ...FALLBACK_PRICING, ...(data.pricing || {}) },
  };
}

export async function getSiteConfig(): Promise<SiteConfig> {
  return (await getSitePayload()).config;
}

export interface CmsPageRecord {
  id: string;
  slug: string;
  title: string;
  content: string;
  status: string;
  showInFooter: boolean;
  sortOrder: number;
  seoTitle: string | null;
  seoDescription: string | null;
  seoKeywords: string | null;
  ogImage: string | null;
  updatedAt: string;
}

export async function getPublishedPage(slug: string): Promise<CmsPageRecord | null> {
  return fetchBackend<CmsPageRecord>(`/cms/pages/${encodeURIComponent(slug)}`);
}

export async function getPublishedPages(): Promise<
  Pick<CmsPageRecord, "slug" | "title" | "updatedAt" | "seoTitle">[]
> {
  const pages = await fetchBackend<
    Pick<CmsPageRecord, "slug" | "title" | "updatedAt" | "seoTitle">[]
  >("/cms/pages");
  return Array.isArray(pages) ? pages : [];
}
