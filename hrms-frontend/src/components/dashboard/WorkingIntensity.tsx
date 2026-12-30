"use client";

// src/components/dashboard/WorkingIntensity.tsx
// Working-intensity view: per-day hours as a bar/heat strip for the last
// N days (employee: own hours; company scope: aggregated hours from
// /attendance/intensity?scope=company[&branchId=]).

import { formatHM } from "@/lib/hours";

interface SeriesPoint {
  date: string; // yyyy-mm-dd
  hours: number;
  present: number;
  late: number;
}

interface WorkingIntensityProps {
  series: SeriesPoint[];
  avgHours?: number;
  targetHours?: number; // default 8h full day
  title?: string;
  className?: string;
}

function intensityColor(hours: number, target: number): string {
  if (!hours || hours <= 0) return "bg-slate-200 dark:bg-slate-700";
  const ratio = hours / Math.max(target, 1);
  if (ratio >= 1) return "bg-emerald-500";
  if (ratio >= 0.75) return "bg-emerald-400";
  if (ratio >= 0.5) return "bg-amber-400";
  return "bg-orange-300";
}

export default function WorkingIntensity({
  series,
  avgHours,
  targetHours = 8,
  title = "Working Intensity",
  className = "",
}: WorkingIntensityProps) {
  const points = (series || []).slice();
  const maxHours = Math.max(targetHours, ...points.map((p) => p.hours || 0), 1);
  const activeDays = points.filter((p) => (p.hours || 0) > 0).length;
  const totalHours = Math.round(points.reduce((a, p) => a + (p.hours || 0), 0) * 10) / 10;

  return (
    <div className={`p-4 rounded-2xl border border-border bg-card shadow-sm ${className}`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          last {points.length} days
        </span>
      </div>

      <div className="flex items-end gap-[3px] h-20">
        {points.map((p) => {
          const h = p.hours || 0;
          const heightPct = Math.max(4, Math.round((h / maxHours) * 100));
          const dateLabel = new Date(p.date + "T00:00:00").toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
          });
          return (
            <div
              key={p.date}
              title={`${dateLabel}: ${h}h worked${p.late ? " (late)" : ""}${h === 0 && p.present === 0 ? " (no record)" : ""}`}
              className="flex-1 rounded-t-sm relative group"
              style={{ height: "100%" }}
            >
              <div className="absolute bottom-0 inset-x-0 rounded-t-sm">
                <div className={`w-full rounded-t-sm ${intensityColor(h, targetHours)}`} style={{ height: `${heightPct}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between mt-2 text-[10px] text-muted-foreground">
        <span>{points.length ? new Date(points[0].date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : ""}</span>
        <span>now</span>
      </div>

      <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-border">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Avg / Day</p>
          <p className="text-sm font-bold text-foreground font-mono">{formatHM(avgHours ?? 0)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Total</p>
          <p className="text-sm font-bold text-foreground font-mono">{formatHM(totalHours)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Active Days</p>
          <p className="text-sm font-bold text-foreground font-mono">{activeDays}</p>
        </div>
      </div>

      <div className="flex items-center gap-3 mt-2 text-[9px] text-muted-foreground">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-orange-300" />&lt;4h</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-amber-400" />&lt;6h</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-400" />&lt;{targetHours}h</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" />≥{targetHours}h</span>
      </div>
    </div>
  );
}
