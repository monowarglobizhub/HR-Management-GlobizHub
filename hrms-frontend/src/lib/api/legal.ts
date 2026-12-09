import api from "../api";
import platformApi from "../platform-api";

/**
 * v3.19.0 — Public legal pages (Terms of Service, Privacy Policy, Refund
 * Policy, …) API helpers.
 *
 * Contracts (backend ships in parallel — consumers must fail soft):
 *  - Public (NO auth):  GET /legal        → [{ slug, title, version, updatedAt }] (published only)
 *                       GET /legal/:slug  → { slug, title, content, version, updatedAt, published }
 *  - Superadmin:        GET    /platform/legal
 *                       POST   /platform/legal   { slug, title, content, published }
 *                       PATCH  /platform/legal/:id
 *                       DELETE /platform/legal/:id
 *
 * Content is plain-text-ish with simple markdown headings/lists — it is
 * ALWAYS rendered through <LegalDoc /> (React elements, never raw HTML).
 */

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

/** Row shape returned by the platform console list (full record incl. id). */
export interface LegalPlatformPage extends LegalPageDetail {
  id?: string;
}

export interface LegalUpsertPayload {
  slug: string;
  title: string;
  content: string;
  published: boolean;
}

/** Public, unauthenticated reader endpoints (base hrms axios instance). */
export const legalApi = {
  /** GET /legal → published pages only. Normalizes array | { items } shapes. */
  list: async (): Promise<LegalPageSummary[]> => {
    const res = await api.get("/legal");
    const d: any = res.data;
    return Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : [];
  },

  /** GET /legal/:slug → one published page (null when missing/unpublished). */
  get: async (slug: string): Promise<LegalPageDetail | null> => {
    try {
      const res = await api.get(`/legal/${encodeURIComponent(slug)}`);
      return (res.data as LegalPageDetail) || null;
    } catch (err: any) {
      if (err?.response?.status === 404) return null;
      throw err;
    }
  },

  /** GET /platform/legal — full records for the superadmin console. */
  platformList: async (): Promise<LegalPlatformPage[]> => {
    const res = await platformApi.get("/platform/legal");
    const d: any = res.data;
    return Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : [];
  },

  /** POST /platform/legal — create (or upsert-by-slug) a legal page. */
  platformUpsert: async (data: LegalUpsertPayload): Promise<LegalPlatformPage> => {
    const res = await platformApi.post("/platform/legal", data);
    return res.data;
  },

  /** PATCH /platform/legal/:id — partial update (e.g. the published toggle). */
  platformPatch: async (
    id: string,
    data: Partial<LegalUpsertPayload>
  ): Promise<LegalPlatformPage> => {
    const res = await platformApi.patch(`/platform/legal/${encodeURIComponent(id)}`, data);
    return res.data;
  },

  /** DELETE /platform/legal/:id */
  platformDelete: async (id: string): Promise<void> => {
    await platformApi.delete(`/platform/legal/${encodeURIComponent(id)}`);
  },
};
