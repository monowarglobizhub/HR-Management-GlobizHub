/**
 * v3.34.0 — Platform (super-admin) search index + New Setup Guide content.
 *
 * The platform console previously had NO search bar and NO guide, so
 * searches like "new setup guide" returned nothing in production. This
 * module gives the PlatformHeader search bar a curated, always-available
 * index: every platform page plus the full setup-guide walkthrough, matched
 * client-side (no backend round-trip, works even if the API is slow).
 * Organizations are searched live through /platform/organizations?search=.
 */

export interface PlatformPageEntry {
  label: string;
  sub?: string;
  href: string;
  group: string;
  keywords?: string[];
}

export interface PlatformGuideTopic {
  id: string;
  step: number;
  title: string;
  summary: string;
  detail: string[];
  href?: string;
  cta?: string;
  keywords: string[];
}

// ── Curated page index (mirrors PlatformSidebar) ───────────────────────────
export const PLATFORM_PAGES: PlatformPageEntry[] = [
  { label: "Executive Dashboard", sub: "KPIs, MRR, active tenants", href: "/platform-admin/dashboard", group: "Overview", keywords: ["home", "metrics", "kpis", "mrr"] },
  { label: "Platform Analytics", sub: "30-day growth analytics", href: "/platform-admin/analytics", group: "Overview", keywords: ["growth", "charts"] },
  { label: "Global Reports", href: "/platform-admin/reports", group: "Overview" },
  { label: "System Health", sub: "Live service status", href: "/platform-admin/health", group: "Overview", keywords: ["uptime", "status"] },

  { label: "All Organizations", sub: "Every customer company", href: "/platform-admin/organizations", group: "Organizations", keywords: ["companies", "customers", "tenants", "list"] },
  { label: "Onboard Organization", sub: "Create a new customer", href: "/platform-admin/organizations/onboard", group: "Organizations", keywords: ["new customer", "add company", "signup", "create org"] },
  { label: "Approvals Queue", sub: "Pending org verifications", href: "/platform-admin/organizations/approvals", group: "Organizations", keywords: ["verify", "approve", "pending"] },
  { label: "Active Tenants", href: "/platform-admin/organizations/active", group: "Organizations" },
  { label: "Suspended Tenants", href: "/platform-admin/organizations/suspended", group: "Organizations" },

  { label: "Subscription Plans", sub: "Tiers, pricing, entitlement matrix", href: "/platform-admin/subscriptions/plans", group: "Billing", keywords: ["pricing", "tiers", "plans", "entitlements", "modules", "matrix"] },
  { label: "Active Subscriptions", href: "/platform-admin/subscriptions/active", group: "Billing" },
  { label: "Lifecycle History", href: "/platform-admin/subscriptions/history", group: "Billing" },
  { label: "Invoices", href: "/platform-admin/billing/invoices", group: "Billing", keywords: ["tax invoice", "gst"] },
  { label: "Payments Ledger", href: "/platform-admin/billing/payments", group: "Billing" },
  { label: "Failed Payments", href: "/platform-admin/billing/failed", group: "Billing", keywords: ["retry", "dunning"] },
  { label: "Discount Coupons", sub: "Create and manage codes", href: "/platform-admin/billing/discounts", group: "Billing", keywords: ["coupon", "promo", "discount", "code", "offer"] },

  { label: "HRMS Modules", sub: "Module registry", href: "/platform-admin/modules", group: "Modules" },
  { label: "Plan Entitlements", sub: "Plan × module matrix editor", href: "/platform-admin/modules/entitlements", group: "Modules", keywords: ["entitlement", "matrix", "gate", "enable", "disable module", "payroll access"] },
  { label: "Feature Flags", href: "/platform-admin/modules/feature-flags", group: "Modules", keywords: ["flags", "toggles", "rollout"] },

  { label: "Super Admins & Staff", href: "/platform-admin/users", group: "Team", keywords: ["platform users", "staff accounts", "admin accounts"] },
  { label: "Roles & Permissions", href: "/platform-admin/users/roles", group: "Team" },

  { label: "Audit Trail", href: "/platform-admin/monitoring/audit-logs", group: "Monitoring", keywords: ["audit log", "who did what"] },
  { label: "Security Events", href: "/platform-admin/monitoring/security-events", group: "Monitoring" },
  { label: "Operational Issues", href: "/platform-admin/monitoring/error-logs", group: "Monitoring" },

  { label: "Support Tickets", href: "/platform-admin/support", group: "Engagement" },
  { label: "Announcements", href: "/platform-admin/communication/announcements", group: "Engagement" },
  { label: "Marquee Ticker", href: "/platform-admin/marquee", group: "Engagement" },
  { label: "Notification Engine", href: "/platform-admin/communication/notifications", group: "Engagement" },
  { label: "Email Delivery Log", href: "/platform-admin/communication/templates", group: "Engagement", keywords: ["resend", "smtp"] },

  { label: "Landing Content Editor", href: "/platform-admin/cms", group: "Website" },
  { label: "Custom Pages", href: "/platform-admin/cms/pages", group: "Website" },
  { label: "Legal Pages", sub: "Terms, privacy, refund, GST", href: "/platform-admin/legal", group: "Website", keywords: ["terms", "privacy", "refund", "legal", "compliance"] },
  { label: "System Config Console", sub: "Pricing, freemium, GST, brand", href: "/platform-admin/settings", group: "Website", keywords: ["price per user", "49", "freemium", "trial", "gst", "branding", "configuration"] },
];

// ── The New Setup Guide (platform-wise, in launch order) ───────────────────
export const PLATFORM_GUIDE_TOPICS: PlatformGuideTopic[] = [
  {
    id: "welcome",
    step: 1,
    title: "Welcome — your SaaS owner console",
    summary: "What the platform console is, and who can use it.",
    detail: [
      "This console is the SaaS-owner side of GlobizHR. It is separate from tenant workspaces: here you run the business (plans, billing, customers), tenants run their HR.",
      "Your owner account is the SUPER_ADMIN (superadmin@globizhr.com). Staff logins (platform admin, billing, support, analyst) see a scoped console — manage them under Team → Super Admins & Staff.",
      "Every sensitive action you take here (plan edits, entitlement changes, coupon writes) is recorded in Monitoring → Audit Trail.",
    ],
    keywords: ["start", "begin", "welcome", "roles", "super admin", "staff"],
  },
  {
    id: "system-config",
    step: 2,
    title: "Set your commercial defaults",
    summary: "Price per user, freemium window, GST, brand — one console.",
    detail: [
      "Open System Config Console (Website group). This is the single source of truth for: price per user/month (default ₹49), the freemium window (default 5 users for 3 months), GST rate used on tax invoices, and brand name shown across the product.",
      "Tenant user-count limits also live here (maxUsersHardCap). Nothing is hardcoded — plans and the freemium cap all read this config.",
      "Changes apply to new invoices immediately; existing paid invoices are never rewritten.",
    ],
    href: "/platform-admin/settings",
    cta: "Open System Config Console",
    keywords: ["pricing", "rupees", "per user", "freemium", "trial", "gst", "tax", "brand", "config", "setup"],
  },
  {
    id: "plans",
    step: 3,
    title: "Create your subscription plans",
    summary: "Tiers with price, employee cap, annual contract.",
    detail: [
      "Subscription Plans (Billing group) is where tiers live. Seeded tiers: PLAN_FREE (freemium), PLAN_STARTER (Pay As You Grow), PLAN_PRO, PLAN_ENTERPRISE.",
      "For each plan set: code (PLAN_*), display name, monthly price, annual contract price, and maxEmployees (the seat cap for legacy orgs without prepaid seats).",
      "Deleting a plan removes its entitlement matrix — move its subscribers first.",
    ],
    href: "/platform-admin/subscriptions/plans",
    cta: "Open Subscription Plans",
    keywords: ["plan", "tier", "pricing", "new plan", "create plan", "annual", "monthly", "starter", "pro", "enterprise"],
  },
  {
    id: "entitlements",
    step: 4,
    title: "Configure the plan × module entitlement matrix",
    summary: "Which modules each tier unlocks — enforced immediately.",
    detail: [
      "Inside Subscription Plans, each plan opens a full matrix table: every HRMS module (employees, attendance, leave, payroll, recruitment, training, credentials, india-compliance…) with All/None per column.",
      "Paid/advanced modules (payroll, recruitment, training, credentials, india) should stay OFF on PLAN_FREE — the freemium tier unlocks the core set only.",
      "Saving applies instantly: tenant APIs start returning 403 MODULE_NOT_INCLUDED for gated modules, and re-enabling restores access right away (no restart needed).",
      "Need one company to see a module its plan lacks? Grant a per-organization override from that org's page in All Organizations — overrides always beat the matrix.",
    ],
    href: "/platform-admin/modules/entitlements",
    cta: "Open the Entitlement Matrix",
    keywords: ["entitlement", "matrix", "module", "unlock", "gate", "403", "payroll", "paid modules", "override", "access"],
  },
  {
    id: "feature-flags",
    step: 5,
    title: "Roll out with feature flags",
    summary: "Global on/off switches for platform features.",
    detail: [
      "Feature Flags (Modules group) are global switches — use them to disable a feature everywhere while you fix or phase it, without touching plans.",
      "Flags are checked at runtime; no deploy is needed to flip one.",
    ],
    href: "/platform-admin/modules/feature-flags",
    cta: "Open Feature Flags",
    keywords: ["feature", "flag", "toggle", "rollout", "beta"],
  },
  {
    id: "coupons",
    step: 6,
    title: "Launch discount coupons",
    summary: "Percentage or fixed-amount codes for upgrades and seats.",
    detail: [
      "Discount Coupons (Billing group) creates codes. Seeded: LAUNCH50 (50% off) and ANNUAL20 (20% off). Each has type (PERCENTAGE/FIXED), value, validity window and max usage.",
      "Codes work at plan upgrade checkout AND on seat top-ups. If a code zeroes the payable amount, the purchase completes instantly — no payment gateway hop.",
      "A FIXED value larger than the invoice total also zeroes it out — handy for full-comp deals; delete the code when the campaign ends.",
    ],
    href: "/platform-admin/billing/discounts",
    cta: "Open Discount Coupons",
    keywords: ["coupon", "discount", "promo", "code", "launch", "offer", "free months", "comp"],
  },
  {
    id: "onboard",
    step: 7,
    title: "Onboard your first customer",
    summary: "Create the org, verify, invite the owner.",
    detail: [
      "Use Onboard Organization (Organizations group): company profile, industry, size, and the owner's email. The owner receives an invite to set their password and lands in a trial/freemium state per your System Config.",
      "New signups appear in the Approvals Queue until verified. From the org's page you can grant entitlement overrides, see subscription state, and switch to their workspace for support (Open Tenant Workspace in the header).",
      "Reference data (designations, leave policies, the 2026 holiday calendar, starter insurance) is seeded for every real org by the master seeder — new orgs are productive on day one.",
    ],
    href: "/platform-admin/organizations/onboard",
    cta: "Onboard an Organization",
    keywords: ["customer", "onboard", "new company", "tenant", "invite", "trial", "verify", "signup", "setup company"],
  },
  {
    id: "billing-ops",
    step: 8,
    title: "Run billing operations",
    summary: "Invoices, payments ledger, failed payments.",
    detail: [
      "Invoices (Billing group) shows every GST-style tax invoice (INV-*); tenant admins settle them via the sandbox checkout in their workspace Billing page.",
      "Failed Payments lists dunning candidates — retry from there once the customer updates payment details.",
      "Seat top-ups and plan changes flow through the same checkout; coupons apply at both.",
    ],
    href: "/platform-admin/billing/invoices",
    cta: "Open Invoices",
    keywords: ["invoice", "payment", "billing", "failed", "retry", "revenue", "ledger", "checkout"],
  },
  {
    id: "legal",
    step: 9,
    title: "Publish legal pages",
    summary: "Terms, privacy, refund, GST policy — template copy.",
    detail: [
      "Legal Pages (Website group) manages the public documents served at /legal. Seeded copy is real, India-SaaS specific, and marked TEMPLATE — have counsel review before go-live.",
      "Edits bump the page version automatically; customers always see the latest published version.",
    ],
    href: "/platform-admin/legal",
    cta: "Open Legal Pages",
    keywords: ["legal", "terms", "privacy", "refund", "policy", "compliance", "counsel"],
  },
  {
    id: "day2",
    step: 10,
    title: "Day-2 operations",
    summary: "Support, audit, monitoring, marketing site.",
    detail: [
      "Support Tickets is the customer inbox; Answer with the built-in replies or escalate by email.",
      "Monitoring: System Health (services), Security Events (auth anomalies), Operational Issues (error logs), Audit Trail (every super-admin action).",
      "Engagement: Announcements broadcast to tenants, Marquee Ticker edits the landing-page strip, Notification Engine and Email Delivery Log cover outbound messaging.",
      "Website: Landing Content Editor and Custom Pages update the marketing site without a deploy.",
    ],
    keywords: ["support", "ticket", "monitor", "health", "audit", "announcements", "cms", "marquee", "operations", "daily"],
  },
];

// ── Matching ────────────────────────────────────────────────────────────────
function hay(entry: { label: string; sub?: string; keywords?: string[] }): string {
  return [entry.label, entry.sub || "", (entry.keywords || []).join(" ")]
    .join(" ")
    .toLowerCase();
}

function tokensMatch(haystack: string, q: string): boolean {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((t) => haystack.includes(t));
}

/** How many of the query's tokens the haystack contains (partial matches). */
function scoreTokens(haystack: string, q: string): number {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;
  return tokens.filter((t) => haystack.includes(t)).length;
}

export interface PlatformSearchResult {
  guideTopics: PlatformGuideTopic[];
  pages: PlatformPageEntry[];
  isGuideQuery: boolean;
}

export function searchPlatform(q: string): PlatformSearchResult {
  const query = q.trim();
  if (!query) {
    return { guideTopics: [], pages: [], isGuideQuery: false };
  }
  const isGuideQuery = ["guide", "setup", "start", "how", "help", "new", "next", "onboard", "tutorial"].some(
    (k) => query.toLowerCase().includes(k),
  );

  // v3.34.1 — partial-token scoring. An AND-match across "new setup guide"
  // matched nothing, so guide searches returned an empty dropdown in
  // production. Topics now rank by how many tokens they hit.
  const scored = PLATFORM_GUIDE_TOPICS.map((t) => ({
    topic: t,
    score: scoreTokens(hay({ label: t.title, sub: t.summary, keywords: t.keywords }), query),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => x.topic);

  // Guide-style queries ALWAYS surface the guide itself, even when no
  // individual topic matches every token.
  const guideTopics: PlatformGuideTopic[] = isGuideQuery
    ? [
        {
          id: "overview",
          step: 0,
          title: "Platform Setup Guide — full walkthrough",
          summary: "10 steps: defaults, plans, entitlements, coupons, onboarding, billing, legal, day-2 ops.",
          detail: [],
          keywords: ["guide", "setup", "new", "start", "help"],
        },
        ...scored,
      ]
    : scored;

  const pages = PLATFORM_PAGES.filter((p) => tokensMatch(hay(p), query)).slice(0, 8);
  return { guideTopics, pages, isGuideQuery };
}

/** Open the setup guide modal from anywhere in the platform console. */
export function openPlatformGuide(topicId?: string) {
  window.dispatchEvent(
    new CustomEvent("globiz:open-platform-guide", { detail: { topicId } }),
  );
}
