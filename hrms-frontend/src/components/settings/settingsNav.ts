// ============================================================
// Settings navigation config (v3.36.0)
// ============================================================
// Single source of truth for the settings second sidebar. Two kinds of
// destinations live side by side:
//   - `tab` items switch a section inside the main /workspace/settings
//     page (controlled via the ?tab= query param)
//   - `href` items navigate to dedicated settings sub-pages
// ============================================================

import {
  Building,
  Sparkles,
  Network,
  MapPin,
  Clock,
  Wifi,
  Banknote,
  Shield,
  Mail,
  Database,
  Megaphone,
  HeartPulse,
  CreditCard,
  GitBranch,
  Building2,
  BadgeCheck,
  CalendarDays,
  UserCog,
  KeyRound,
  Workflow,
  ScrollText,
  type LucideIcon,
} from "lucide-react";

export interface SettingsNavItem {
  label: string;
  desc?: string;
  icon: LucideIcon;
  /** In-page tab value (switches the ?tab= param on /workspace/settings). */
  tab?: string;
  /** Dedicated sub-page route. */
  href?: string;
  /** Roles allowed to see the item (undefined = everyone with settings access). */
  roles?: string[];
}

export interface SettingsNavGroup {
  title: string;
  items: SettingsNavItem[];
}

const EMAIL_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD", "MANAGER"];
const ADMIN_HR_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];

export function getSettingsNavGroups(role?: string | null): SettingsNavGroup[] {
  const has = (roles?: string[]) => !roles || (role ? roles.includes(role) : false);

  return [
    {
      title: "Company",
      items: [
        { label: "General", desc: "Identity, contact & locale", icon: Building, tab: "general" },
        { label: "Branding", desc: "Logo, theme & PDF footer", icon: Sparkles, tab: "branding" },
        { label: "Email", desc: "SMTP & notification sender", icon: Mail, tab: "email", roles: EMAIL_ROLES },
        { label: "Ticker", desc: "Announcements ticker", icon: Megaphone, tab: "ticker", roles: ADMIN_HR_ROLES },
        { label: "Insurance", desc: "Group schemes & enrollments", icon: HeartPulse, tab: "insurance", roles: ADMIN_HR_ROLES },
        { label: "Data Import", desc: "Bulk balances & loans upload", icon: Database, tab: "import", roles: ADMIN_HR_ROLES },
      ].filter((i) => has(i.roles)),
    },
    {
      title: "Organization",
      items: [
        { label: "Org Structure", desc: "Branches, departments & roles", icon: Network, tab: "organization" },
        { label: "Branches", desc: "Offices & geofences", icon: GitBranch, href: "/workspace/settings/branches" },
        { label: "Departments", desc: "Teams & reporting", icon: Building2, href: "/workspace/settings/departments" },
        { label: "Designations", desc: "Titles & permissions", icon: BadgeCheck, href: "/workspace/settings/designations" },
        { label: "Attendance Rules", desc: "Geofence, Wi-Fi & punch rules", icon: MapPin, tab: "attendance" },
        { label: "Shifts", desc: "Office hours & timings", icon: Clock, tab: "shifts" },
        { label: "Leaves", desc: "Quotas & policies", icon: CalendarDays, tab: "leaves" },
        { label: "Holidays", desc: "Calendar & restricted days", icon: CalendarDays, href: "/workspace/settings/holidays" },
      ],
    },
    {
      title: "Payroll & Security",
      items: [
        { label: "Payroll", desc: "Templates, pay cycle & letterhead", icon: Banknote, tab: "payroll" },
        { label: "Salary Templates", desc: "CTC & component presets", icon: Banknote, href: "/workspace/settings/payroll" },
        { label: "Security", desc: "Sessions, devices & audit", icon: Shield, tab: "security" },
        { label: "User Access", desc: "Branch scope & employee logins", icon: UserCog, href: "/workspace/settings/user-access" },
        { label: "Access Grants", desc: "Flexible per-user/dept grants", icon: KeyRound, href: "/workspace/settings/access-grants" },
        { label: "Approval Hierarchy", desc: "Who approves what", icon: Workflow, href: "/workspace/settings/approval-hierarchy" },
        { label: "Audit Logs", desc: "Every sensitive action", icon: ScrollText, href: "/workspace/settings/audit-logs" },
      ],
    },
    {
      title: "Plan",
      items: [
        { label: "Billing", desc: "Plan, quotas & invoices", icon: CreditCard, href: "/workspace/settings/billing" },
      ],
    },
  ];
}

/** Flat list of every in-page tab value (used for validation). */
export const SETTINGS_TABS = [
  "general",
  "branding",
  "organization",
  "attendance",
  "shifts",
  "leaves",
  "payroll",
  "security",
  "email",
  "import",
  "ticker",
  "insurance",
] as const;
