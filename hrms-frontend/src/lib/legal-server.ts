import "server-only";

/**
 * v3.19.0 — Server-side fetchers for the PUBLIC legal pages viewer
 * (/legal, /legal/[slug]). Mirrors lib/cms-server.ts: the render server
 * calls the NestJS backend directly (SSR) instead of going through the
 * browser-side gateway — required both for SEO and because the /legal
 * page routes share their path with the public API in sandbox mode.
 *
 * Contracts (backend ships in parallel — every failure degrades to null):
 *   GET /legal       → [{ slug, title, version, updatedAt }] (published only, NO auth)
 *   GET /legal/:slug → { slug, title, content, version, updatedAt, published }
 */

const BACKEND =
  process.env.BACKEND_ORIGIN ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:5000";

export interface LegalPageSummary {
  slug: string;
  title: string;
  version: number;
  updatedAt: string;
}

export interface LegalPageDetail extends LegalPageSummary {
  content: string;
  published: boolean;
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

/** GET /legal — published pages for the public index. null when unavailable. */
export async function getPublicLegalPages(): Promise<LegalPageSummary[] | null> {
  const data = await fetchBackend<LegalPageSummary[] | { items: LegalPageSummary[] }>(
    "/legal"
  );
  if (data === null) return null;
  if (Array.isArray(data)) return data;
  return Array.isArray((data as any)?.items) ? (data as any).items : [];
}

/** GET /legal/:slug — one published page. null when missing/unpublished/unreachable. */
export async function getPublicLegalPage(slug: string): Promise<LegalPageDetail | null> {
  return fetchBackend<LegalPageDetail>(`/legal/${encodeURIComponent(slug)}`);
}
