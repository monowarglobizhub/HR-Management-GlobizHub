import api from "../api";
import platformApi from "../platform-api";

/**
 * v3.16.0 — Marquee (announcements ticker) API helpers.
 *
 * Contracts:
 *  - Employee:    GET  /marquee                  → { items: [{ id, text, tone?, url? }] }
 *  - Org admin:   GET  /marquee/admin            → { org: [...], platform: [...] }
 *                 POST /marquee/admin            { text, tone?, url?, startsAt?, endsAt?, branchIds?, departmentIds?, roleNames? }
 *                 PATCH/DELETE /marquee/admin/:id
 *  - Superadmin:  GET/POST /platform/marquee, PATCH/DELETE /platform/marquee/:id
 *
 * All reads/writes fail soft at the component level (404/error → render nothing).
 */

export type MarqueeTone = "info" | "success" | "warning" | string;

export interface MarqueeItem {
  id: string;
  text: string;
  tone?: MarqueeTone;
  url?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  enabled?: boolean;
  branchIds?: string[] | null;
  departmentIds?: string[] | null;
  roleNames?: string[] | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface MarqueeAdminPayload {
  text: string;
  tone?: MarqueeTone;
  url?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  /** Empty array / undefined = ALL branches */
  branchIds?: string[] | null;
  /** Empty array / undefined = ALL departments */
  departmentIds?: string[] | null;
  /** Empty array / undefined = ALL roles */
  roleNames?: string[] | null;
  enabled?: boolean;
}

export interface MarqueePlatformPayload {
  text: string;
  tone?: MarqueeTone;
  url?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  enabled?: boolean;
}

/** Tenant-scoped endpoints (employee ticker + org admin management). */
export const marqueeApi = {
  list: async (): Promise<{ items: MarqueeItem[] }> => {
    const res = await api.get("/marquee");
    return res.data;
  },

  adminList: async (): Promise<{ org: MarqueeItem[]; platform: MarqueeItem[] }> => {
    const res = await api.get("/marquee/admin");
    return res.data;
  },

  adminCreate: async (data: MarqueeAdminPayload): Promise<MarqueeItem> => {
    const res = await api.post("/marquee/admin", data);
    return res.data;
  },

  adminUpdate: async (id: string, data: Partial<MarqueeAdminPayload>): Promise<MarqueeItem> => {
    const res = await api.patch(`/marquee/admin/${id}`, data);
    return res.data;
  },

  adminDelete: async (id: string): Promise<void> => {
    await api.delete(`/marquee/admin/${id}`);
  },
};

/** Platform-wide endpoints (superadmin console — uses the platform token). */
export const platformMarqueeApi = {
  list: async (): Promise<MarqueeItem[]> => {
    const res = await platformApi.get("/platform/marquee");
    return res.data;
  },

  create: async (data: MarqueePlatformPayload): Promise<MarqueeItem> => {
    const res = await platformApi.post("/platform/marquee", data);
    return res.data;
  },

  update: async (id: string, data: Partial<MarqueePlatformPayload>): Promise<MarqueeItem> => {
    const res = await platformApi.patch(`/platform/marquee/${id}`, data);
    return res.data;
  },

  delete: async (id: string): Promise<void> => {
    await platformApi.delete(`/platform/marquee/${id}`);
  },
};
