// ============================================================
// v3.47.0 — 10 Global Professional Salary Slip PDF Templates
// ============================================================
// Single source of truth shared by:
//   - Settings → Payroll (global company template selector)
//   - Settings → Branches (per-branch template & address override)
//   - lib/pdf.ts (generatePayslipPdf renderer)
// ============================================================

export type PayslipTemplateId =
  | "classic-bank"
  | "classic-nobank"
  | "executive-navy"
  | "minimal-clean"
  | "emerald-modern"
  | "slate-compact"
  | "dual-column"
  | "royal-bordered"
  | "teal-hospital"
  | "dark-header-pro"
  | (string & {});

export type PayslipAddressMode = "HQ" | "BRANCH" | "BOTH";

export type PayslipSectionKey =
  | "header"
  | "address"
  | "employee"
  | "earnings_deductions"
  | "employer_contribs"
  | "signature"
  | "footer";

export const DEFAULT_SECTION_ORDER: PayslipSectionKey[] = [
  "header",
  "address",
  "employee",
  "earnings_deductions",
  "employer_contribs",
  "signature",
  "footer",
];

export const PAYSLIP_SECTION_LABELS: Record<PayslipSectionKey, { title: string; hint: string }> = {
  header: { title: "Header Banner & Logo", hint: "Company logo, title, month & year" },
  address: { title: "Company Address & Ref", hint: "HQ / Branch address, GSTIN & payslip no." },
  employee: { title: "Employee Info Grid", hint: "Code, designation, UAN, ESIC, days, bank" },
  earnings_deductions: { title: "Earnings, Deductions & Net Pay", hint: "Side-by-side table, totals & net bar" },
  employer_contribs: { title: "Employer EPF / ESIC Box", hint: "Company statutory contribution summary" },
  signature: { title: "Authorized Signatures", hint: "Primary & optional secondary sign blocks" },
  footer: { title: "Footer Disclaimer", hint: "Computer-generated note" },
};

export interface PayslipTemplateMeta {
  id: PayslipTemplateId;
  name: string;
  description: string;
  defaultShowBank: boolean;
  showLogo?: boolean;
  showSignature?: boolean;
  showEmployerContribs?: boolean;
  addressMode?: PayslipAddressMode;
  sectionOrder?: PayslipSectionKey[];
  isCustom?: boolean;
  layout: "standard" | "bordered" | "minimal" | "compact" | "ledger";
  accent: [number, number, number];
  accentHex: string;
  headerBg: [number, number, number];
  headerText: [number, number, number];
  tableHeaderBg: [number, number, number];
  tableHeaderText: [number, number, number];
  netBg: [number, number, number];
  netText: [number, number, number];
  badge: string;
}

export function hexToRgb(hex: string, fallback: [number, number, number] = [16, 185, 129]): [number, number, number] {
  const clean = String(hex || "").replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgbToHex(rgb?: [number, number, number]): string {
  if (!Array.isArray(rgb) || rgb.length !== 3) return "#10b981";
  return (
    "#" +
    rgb
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0"))
      .join("")
  );
}

export const PAYSLIP_TEMPLATES: PayslipTemplateMeta[] = [
  {
    id: "classic-bank",
    name: "Classic Corporate (With Bank)",
    description: "Clean emerald corporate payslip showing full bank disbursement details and signature block.",
    defaultShowBank: true,
    layout: "standard",
    accent: [16, 185, 129],
    accentHex: "#10b981",
    headerBg: [16, 185, 129],
    headerText: [255, 255, 255],
    tableHeaderBg: [236, 253, 245],
    tableHeaderText: [6, 95, 70],
    netBg: [30, 41, 59],
    netText: [255, 255, 255],
    badge: "Default · Bank",
  },
  {
    id: "classic-nobank",
    name: "Classic Corporate (No Bank)",
    description: "Same crisp corporate layout with bank account details hidden for privacy or cash payouts.",
    defaultShowBank: false,
    layout: "standard",
    accent: [16, 185, 129],
    accentHex: "#10b981",
    headerBg: [16, 185, 129],
    headerText: [255, 255, 255],
    tableHeaderBg: [236, 253, 245],
    tableHeaderText: [6, 95, 70],
    netBg: [30, 41, 59],
    netText: [255, 255, 255],
    badge: "Privacy · No Bank",
  },
  {
    id: "executive-navy",
    name: "Executive Navy",
    description: "Deep navy executive masthead tailored for dual HQ & Branch addresses and board-grade clarity.",
    defaultShowBank: true,
    layout: "bordered",
    accent: [30, 58, 138],
    accentHex: "#1e3a8a",
    headerBg: [15, 23, 42],
    headerText: [255, 255, 255],
    tableHeaderBg: [30, 58, 138],
    tableHeaderText: [255, 255, 255],
    netBg: [30, 58, 138],
    netText: [255, 255, 255],
    badge: "Executive · Bank",
  },
  {
    id: "minimal-clean",
    name: "Minimal Clean (No Bank)",
    description: "Modern light-header layout with generous whitespace and subtle divider lines — ideal for startups.",
    defaultShowBank: false,
    layout: "minimal",
    accent: [71, 85, 105],
    accentHex: "#475569",
    headerBg: [248, 250, 252],
    headerText: [15, 23, 42],
    tableHeaderBg: [241, 245, 249],
    tableHeaderText: [30, 41, 59],
    netBg: [15, 23, 42],
    netText: [255, 255, 255],
    badge: "Minimal · No Bank",
  },
  {
    id: "emerald-modern",
    name: "Modern Emerald Pro",
    description: "Rich forest-emerald band with full statutory EPF/ESIC summary box and bank details.",
    defaultShowBank: true,
    layout: "standard",
    accent: [5, 150, 105],
    accentHex: "#059669",
    headerBg: [6, 95, 70],
    headerText: [255, 255, 255],
    tableHeaderBg: [5, 150, 105],
    tableHeaderText: [255, 255, 255],
    netBg: [6, 95, 70],
    netText: [255, 255, 255],
    badge: "Modern · Statutory",
  },
  {
    id: "slate-compact",
    name: "Compact Single-Page",
    description: "High-density slate grid designed for manufacturing, security, and retail with many allowances.",
    defaultShowBank: true,
    layout: "compact",
    accent: [71, 85, 105],
    accentHex: "#475569",
    headerBg: [51, 65, 85],
    headerText: [255, 255, 255],
    tableHeaderBg: [226, 232, 240],
    tableHeaderText: [15, 23, 42],
    netBg: [51, 65, 85],
    netText: [255, 255, 255],
    badge: "Compact · Bank",
  },
  {
    id: "dual-column",
    name: "Dual-Column Ledger",
    description: "Crisp Indian accounting ledger style with framed earnings/deductions columns and bank block.",
    defaultShowBank: true,
    layout: "ledger",
    accent: [79, 70, 229],
    accentHex: "#4f46e5",
    headerBg: [49, 46, 129],
    headerText: [255, 255, 255],
    tableHeaderBg: [238, 242, 255],
    tableHeaderText: [49, 46, 129],
    netBg: [49, 46, 129],
    netText: [255, 255, 255],
    badge: "Ledger · Bank",
  },
  {
    id: "royal-bordered",
    name: "Formal Bordered Certificate",
    description: "Outer-framed formal PSU / corporate certificate layout with bold double-border aesthetics.",
    defaultShowBank: true,
    layout: "bordered",
    accent: [146, 64, 14],
    accentHex: "#92400e",
    headerBg: [120, 53, 15],
    headerText: [255, 255, 255],
    tableHeaderBg: [254, 243, 199],
    tableHeaderText: [120, 53, 15],
    netBg: [120, 53, 15],
    netText: [255, 255, 255],
    badge: "Formal · Bordered",
  },
  {
    id: "teal-hospital",
    name: "Clinical Teal",
    description: "Calm teal masthead tailored for hospitals, clinics, schools, and shift-based institutions.",
    defaultShowBank: true,
    layout: "standard",
    accent: [13, 148, 136],
    accentHex: "#0d9488",
    headerBg: [17, 94, 89],
    headerText: [255, 255, 255],
    tableHeaderBg: [204, 251, 241],
    tableHeaderText: [17, 94, 89],
    netBg: [17, 94, 89],
    netText: [255, 255, 255],
    badge: "Healthcare · Bank",
  },
  {
    id: "dark-header-pro",
    name: "Charcoal Header Pro",
    description: "Premium monochrome charcoal header with full statutory breakdown, bank details & dual signatures.",
    defaultShowBank: true,
    layout: "ledger",
    accent: [24, 24, 27],
    accentHex: "#18181b",
    headerBg: [24, 24, 27],
    headerText: [255, 255, 255],
    tableHeaderBg: [244, 244, 245],
    tableHeaderText: [24, 24, 27],
    netBg: [24, 24, 27],
    netText: [255, 255, 255],
    badge: "Pro · Dual Sign",
  },
];

export function getPayslipTemplate(id?: string | null): PayslipTemplateMeta {
  return (
    PAYSLIP_TEMPLATES.find((t) => t.id === id) ?? PAYSLIP_TEMPLATES[0]
  );
}

/** Resolve a built-in OR custom/cloned template stored in CompanySettings.payslipCustomTemplates */
export function resolvePayslipTemplate(
  id?: string | null,
  customTemplates?: PayslipTemplateMeta[] | null,
): PayslipTemplateMeta {
  const list = Array.isArray(customTemplates) ? customTemplates : [];
  if (id) {
    const customMatch = list.find((t) => t && t.id === id);
    if (customMatch) {
      return {
        ...PAYSLIP_TEMPLATES[0],
        ...customMatch,
        sectionOrder:
          Array.isArray(customMatch.sectionOrder) && customMatch.sectionOrder.length
            ? customMatch.sectionOrder
            : DEFAULT_SECTION_ORDER,
      };
    }
  }
  return getPayslipTemplate(id);
}
