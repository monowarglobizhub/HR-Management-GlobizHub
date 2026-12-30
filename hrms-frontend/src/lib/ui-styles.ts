// ============================================================
// v3.49.0 — Unified Design System Tokens & Button Styles
// ============================================================
// One consistent palette across registration, login, workspace,
// reports, payroll, and Super Admin:
//   • Primary actions   → brand primary
//   • Excel / CSV       → emerald green (+ FileSpreadsheet icon)
//   • PDF exports       → crimson red (+ FileText icon)
//   • Standard height   → h-9 (36px), rounded-lg, text-xs font-semibold
// ============================================================

export const EXPORT_EXCEL_BTN =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 disabled:cursor-not-allowed disabled:opacity-50";

export const EXPORT_EXCEL_OUTLINE_BTN =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-600/30 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700 shadow-sm transition-colors hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50 disabled:cursor-not-allowed disabled:opacity-50";

export const EXPORT_PDF_BTN =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 disabled:cursor-not-allowed disabled:opacity-50";

export const EXPORT_PDF_OUTLINE_BTN =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-600/30 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 shadow-sm transition-colors hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50 disabled:cursor-not-allowed disabled:opacity-50";

export const PRIMARY_ACTION_BTN =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50";

export const SECONDARY_ACTION_BTN =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3.5 text-xs font-semibold text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const TAB_BAR_CONTAINER =
  "flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-border bg-muted/60 p-1";

export const TAB_ITEM_BASE =
  "inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-all cursor-pointer";

export const TAB_ITEM_ACTIVE = "bg-card text-foreground shadow-sm ring-1 ring-border/60";
export const TAB_ITEM_IDLE = "text-muted-foreground hover:bg-background/60 hover:text-foreground";
