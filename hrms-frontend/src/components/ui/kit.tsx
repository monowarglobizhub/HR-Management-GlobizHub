"use client";

/**
 * v3.13.0 — Unified UI kit (single source of truth for the app's look).
 * Every page should compose these primitives instead of hand-rolling
 * headers, KPI tiles, chips and button styles so the whole platform
 * reads as one product with one font, one rhythm, one visual language.
 */
import { ReactNode } from "react";
import { cn } from "@/lib/utils";

// ── Button style tokens — reuse these for every action ───────────────────────
export const btn = {
  primary:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none",
  outline:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none",
  danger:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 disabled:pointer-events-none",
  success:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 disabled:pointer-events-none",
  ghost:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50",
};

// ── PageHeader — uniform title row (icon tile, title, badge, description, actions)
export function PageHeader({
  icon: Icon,
  title,
  description,
  actions,
  badge,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-3">
        {Icon && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            {title}
            {badge}
          </h1>
          {description && (
            <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">{description}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

// ── StatCard — unified KPI tile ──────────────────────────────────────────────
const statTones: Record<string, string> = {
  indigo: "border-indigo-100 bg-indigo-50/70 text-indigo-700",
  emerald: "border-emerald-100 bg-emerald-50/70 text-emerald-700",
  amber: "border-amber-100 bg-amber-50/70 text-amber-800",
  rose: "border-rose-100 bg-rose-50/70 text-rose-700",
  violet: "border-violet-100 bg-violet-50/70 text-violet-700",
  slate: "border-slate-200 bg-slate-50 text-slate-600",
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "indigo",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof statTones | string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border bg-white p-4 shadow-xs",
        className
      )}
    >
      {Icon && (
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
            statTones[tone] || statTones.indigo
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {label}
        </p>
        {/* v3.32.0 — value can host block content (Skeleton): use div */}
        <div className="mt-0.5 truncate text-lg font-bold tabular-nums text-slate-900 sm:text-xl">
          {value}
        </div>
        {hint && <p className="mt-0.5 truncate text-[11px] text-slate-400">{hint}</p>}
      </div>
    </div>
  );
}

// ── StatusChip — unified status pill ─────────────────────────────────────────
const chipTones: Record<string, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
  info: "border-indigo-200 bg-indigo-50 text-indigo-700",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
  neutral: "border-slate-200 bg-slate-50 text-slate-600",
};

export function StatusChip({
  tone = "neutral",
  children,
  className,
}: {
  tone?: keyof typeof chipTones | string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        chipTones[tone] || chipTones.neutral,
        className
      )}
    >
      {children}
    </span>
  );
}

// ── SectionCard — uniform card with header row ──────────────────────────────
export function SectionCard({
  title,
  subtitle,
  icon: Icon,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-slate-200 bg-white shadow-xs",
        className
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-indigo-600" />}
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-800">{title}</h3>
              {subtitle && (
                <p className="truncate text-[11px] text-slate-400">{subtitle}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </div>
  );
}

// ── DataTable primitives — one consistent table look everywhere ─────────────
export function DataTableShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs",
        className
      )}
    >
      <table className="w-full text-xs sm:text-sm">{children}</table>
    </div>
  );
}

export const th =
  "whitespace-nowrap border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";

export const td = "border-b border-slate-100 px-3 py-2.5 text-slate-700";

export const num = "tabular-nums font-mono text-[13px] text-right";

// ── Grid helpers ─────────────────────────────────────────────────────────────
export const statsGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
export const twoCol = "grid grid-cols-1 gap-4 lg:grid-cols-2";
export const threeCol = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3";
