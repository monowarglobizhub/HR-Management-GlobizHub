import axios from "axios";
import { applyGatewayRouting } from "./gateway";

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "";

/**
 * v3.29.0 — resolve a stored file URL ("/uploads/...", "/assets/...") against
 * the BACKEND origin. In production the frontend and backend deploy on
 * different origins: a bare relative URL would hit the Next.js server and 404
 * (the exact bug where a company logo uploaded fine but never rendered after
 * `next build`). Dev stays unchanged — the next.config proxy serves those
 * paths on the same origin.
 */
export function resolveAssetUrl(path?: string | null): string {
  if (!path) return "";
  const p = String(path).trim();
  if (!p || /^(data:|blob:)/i.test(p)) return p;
  const backend =
    process.env.NEXT_PUBLIC_BACKEND_ORIGIN || API_BASE_URL || "";
  // v3.32.0 — legacy rows may carry absolute URLs pointing at the backend's
  // own host (http://localhost:5000/... from a prod build without
  // BACKEND_URL). Re-anchor those to the API origin the browser knows.
  const localhostMatch = p.match(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/.*)$/i);
  if (localhostMatch) {
    return `${backend.replace(/\/$/, "")}${localhostMatch[3]}`;
  }
  if (/^https?:/i.test(p)) return p;
  if (!p.startsWith("/")) return p;
  return `${backend.replace(/\/$/, "")}${p}`;
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

// Automatically attach the JWT token to every request
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const isPlatform = window.location.pathname.startsWith("/platform-admin");
    const token = isPlatform
      ? localStorage.getItem("platform_token") || localStorage.getItem("hrms_token") || localStorage.getItem("token")
      : localStorage.getItem("hrms_token") || localStorage.getItem("token");

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  // Sandbox/same-origin gateway routing (no-op when NEXT_PUBLIC_API_URL is set)
  if (config.url) {
    config.url = applyGatewayRouting(config.url);
  }
  return config;
});

// Automatically handle 401 Unauthorized (expired or invalid token).
// v3.24.1 — REVALIDATE BEFORE LOGGING OUT: infrastructure layers (edge/gateway
// proxies, restarting backends) can answer 401 while the token is still
// perfectly valid. Only a confirmed-invalid token ends the session now —
// otherwise the user sees the normal error message instead of losing their
// login mid-action (e.g. right after clicking Clock In).
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    // Provide clear, actionable messages whenever a guard or rate limiter blocks a call.
    if (status === 429 && error.response?.data) {
      const retryAfter = error.response?.headers?.["retry-after"];
      error.response.data.message =
        error.response.data.message && !String(error.response.data.message).includes("ThrottlerException")
          ? error.response.data.message
          : `Too many requests in a short window. Please wait ${retryAfter ? `${retryAfter}s` : "a few seconds"} and try again.`;
    }
    if (status === 403 && error.response?.data?.message && !String(error.response.data.message).includes("What to do")) {
      const raw = String(error.response.data.message);
      if (raw.toLowerCase().includes("permission")) {
        error.response.data.message = `${raw} — What to do: ask your Organization Owner or HR Head to enable this permission in Settings → Designations or Settings → Access Grants.`;
      }
    }
    if (status === 401 && typeof window !== "undefined") {
      const isPlatform = window.location.pathname.startsWith("/platform-admin");
      // Do not wipe platform administration session from workspace API failures
      if (!isPlatform) {
        const token =
          localStorage.getItem("hrms_token") || localStorage.getItem("token");
        if (!token) {
          if (!window.location.pathname.startsWith("/login")) {
            window.location.href = "/login";
          }
          return Promise.reject(error);
        }
        // Cheap authenticated GET with the SAME token: 200 → session is fine
        // (transient/infra 401); 401 → the token really is dead → log out.
        return axios
          .get(applyGatewayRouting("/settings"), {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 8000,
          })
          .then(() => Promise.reject(error))
          .catch((reErr: any) => {
            if (reErr?.response?.status === 401) {
              localStorage.removeItem("hrms_token");
              localStorage.removeItem("token");
              if (!window.location.pathname.startsWith("/login")) {
                window.location.href = "/login";
              }
            }
            return Promise.reject(error);
          });
      }
    }
    return Promise.reject(error);
  }
);

// Re-export domain modules
export { documentsApi } from "./api/documents";
export { employeesApi } from "./api/employees";
export { attendanceApi } from "./api/attendance";
export { leavesApi } from "./api/leaves";
export { payrollApi } from "./api/payroll";
export { authApi } from "./api/auth";
export { designationsApi } from "./api/designations";
export { settingsApi } from "./api/settings";
export { organizationApi } from "./api/organization";
export { auditApi } from "./api/audit";
export { surveysApi } from "./api/surveys";
export { marqueeApi, platformMarqueeApi } from "./api/marquee";
export { insuranceApi } from "./api/insurance";
export type {
  InsuranceScheme,
  InsuranceSchemeType,
  InsuranceTaxSection,
  InsuranceEnrollmentStatus,
} from "./api/insurance";
export type {
  MarqueeItem,
  MarqueeTone,
  MarqueeAdminPayload,
  MarqueePlatformPayload,
} from "./api/marquee";
export { legalApi } from "./api/legal";
export type {
  LegalPageSummary,
  LegalPageDetail,
  LegalPlatformPage,
  LegalUpsertPayload,
} from "./api/legal";

export default api;
