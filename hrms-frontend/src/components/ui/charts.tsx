"use client";

/**
 * v3.13.0 — Zero-dependency SVG chart primitives (no recharts/chart.js needed).
 * Pure CSS/SVG, fully responsive, uniform colors and typography across the app.
 */
import { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const CHART_COLORS = [
  "#4f46e5", // indigo-600
  "#059669", // emerald-600
  "#d97706", // amber-600
  "#e11d48", // rose-600
  "#7c3aed", // violet-600
  "#0891b2", // cyan-600
  "#65a30d", // lime-600
  "#dc2626", // red-600
];

// ── Vertical bar chart ───────────────────────────────────────────────────────
export function BarChart({
  data,
  height = 150,
  color = CHART_COLORS[0],
  format,
  className,
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
  color?: string;
  format?: (n: number) => string;
  className?: string;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className={cn("w-full", className)} style={{ overflowX: data.length > 12 ? "auto" : undefined }}>
      <div className="flex items-end gap-1.5" style={{ height, minWidth: data.length > 12 ? data.length * 34 : undefined }}>
        {data.map((d, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${format ? format(d.value) : d.value}`}>
            <span className="text-[10px] font-semibold tabular-nums text-slate-500">
              {format ? format(d.value) : d.value}
            </span>
            <div
              className="w-full max-w-[26px] rounded-t-md transition-all"
              style={{
                height: `${Math.max((d.value / max) * (height - 34), d.value > 0 ? 4 : 1)}px`,
                backgroundColor: color,
                opacity: 0.85,
              }}
            />
            <span className="max-w-[48px] truncate text-[10px] text-slate-400">{d.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Horizontal bars (ranked lists) ───────────────────────────────────────────
export function HBars({
  data,
  format,
  colors,
  className,
}: {
  data: Array<{ label: string; value: number }>;
  format?: (n: number) => string;
  colors?: string[];
  className?: string;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className={cn("space-y-2", className)}>
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className="w-24 shrink-0 truncate text-slate-500 sm:w-32" title={d.label}>
            {d.label}
          </span>
          <div className="h-3.5 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(d.value / max) * 100}%`,
                backgroundColor: (colors || CHART_COLORS)[i % (colors || CHART_COLORS).length],
              }}
            />
          </div>
          <span className="w-16 shrink-0 text-right font-semibold tabular-nums text-slate-700">
            {format ? format(d.value) : d.value}
          </span>
        </div>
      ))}
      {data.length === 0 && (
        <p className="py-4 text-center text-xs text-slate-400">No data yet</p>
      )}
    </div>
  );
}

// ── Donut chart with legend ──────────────────────────────────────────────────
export function DonutChart({
  data,
  size = 150,
  thickness = 18,
  centerLabel,
  centerValue,
  format,
  className,
}: {
  data: Array<{ label: string; value: number; color?: string }>;
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: ReactNode;
  format?: (n: number) => string;
  className?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-4 sm:justify-start", className)}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f1f5f9" strokeWidth={thickness} />
          {total > 0 &&
            data.map((d, i) => {
              const frac = d.value / total;
              const dash = frac * c;
              const el = (
                <circle
                  key={i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={d.color || CHART_COLORS[i % CHART_COLORS.length]}
                  strokeWidth={thickness}
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={-offset}
                  strokeLinecap="butt"
                >
                  <title>{`${d.label}: ${format ? format(d.value) : d.value}`}</title>
                </circle>
              );
              offset += dash;
              return el;
            })}
        </svg>
        {(centerValue !== undefined || centerLabel) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-sm font-bold tabular-nums text-slate-900">{centerValue}</span>
            {centerLabel && <span className="text-[10px] text-slate-400">{centerLabel}</span>}
          </div>
        )}
      </div>
      <div className="min-w-[120px] space-y-1.5">
        {data.slice(0, 7).map((d, i) => (
          <div key={i} className="flex items-center gap-2 text-xs">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: d.color || CHART_COLORS[i % CHART_COLORS.length] }}
            />
            <span className="min-w-0 flex-1 truncate text-slate-500">{d.label}</span>
            <span className="font-semibold tabular-nums text-slate-700">
              {format ? format(d.value) : d.value}
              {total > 0 && <span className="ml-1 font-normal text-slate-400">{Math.round((d.value / total) * 100)}%</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Area trend (12-month style sparkline with axis labels) ───────────────────
export function AreaTrend({
  data,
  height = 150,
  color = CHART_COLORS[0],
  format,
  className,
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
  color?: string;
  format?: (n: number) => string;
  className?: string;
}) {
  const w = 600;
  const h = height;
  const pad = { t: 10, b: 22, l: 4, r: 4 };
  const max = Math.max(...data.map((d) => d.value), 1);
  const stepX = data.length > 1 ? (w - pad.l - pad.r) / (data.length - 1) : 0;
  const pt = (i: number, v: number) => [pad.l + i * stepX, pad.t + (1 - v / max) * (h - pad.t - pad.b)];
  const line = data.map((d, i) => pt(i, d.value).join(",")).join(" ");
  const area = `${pad.l},${h - pad.b} ${line} ${pad.l + (data.length - 1) * stepX},${h - pad.b}`;
  const id = `grad-${color.replace("#", "")}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn("w-full", className)} style={{ height }} preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0.03" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {data.map((d, i) => {
        const [x, y] = pt(i, d.value);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="3" fill="#fff" stroke={color} strokeWidth="1.5">
              <title>{`${d.label}: ${format ? format(d.value) : d.value}`}</title>
            </circle>
            {i % Math.ceil(data.length / 12 || 1) === 0 && (
              <text x={x} y={h - 6} textAnchor="middle" fontSize="10" fill="#94a3b8">
                {d.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ── Progress bar ─────────────────────────────────────────────────────────────
export function ProgressBar({
  value,
  max = 100,
  tone = "indigo",
  className,
}: {
  value: number;
  max?: number;
  tone?: "indigo" | "emerald" | "amber" | "rose" | "violet";
  className?: string;
}) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  const tones: Record<string, string> = {
    indigo: "bg-indigo-600",
    emerald: "bg-emerald-600",
    amber: "bg-amber-500",
    rose: "bg-rose-600",
    violet: "bg-violet-600",
  };
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)}>
      <div className={cn("h-full rounded-full", tones[tone] || tones.indigo)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export const inrFmt = (n: number) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

export const compact = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_00_00_000) return `${(n / 1_00_00_000).toFixed(1)}Cr`;
  if (abs >= 1_00_000) return `${(n / 1_00_000).toFixed(1)}L`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return `${Math.round(n)}`;
};
