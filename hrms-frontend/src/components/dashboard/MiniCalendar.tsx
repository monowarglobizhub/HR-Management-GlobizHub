"use client";

// src/components/dashboard/MiniCalendar.tsx
// Compact month calendar for dashboards: highlights today, company holidays
// (red dot) and the employee's approved/pending leave days (amber dot).

import { useMemo, useState } from "react";

interface MiniCalendarProps {
  holidays?: Array<{ date: string | Date; name?: string; type?: string; branchId?: string | null; branch?: { name?: string } | null }>;
  leaveDates?: Array<string | Date>;
  className?: string;
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function toKey(d: string | Date): string {
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export default function MiniCalendar({ holidays = [], leaveDates = [], className = "" }: MiniCalendarProps) {
  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth()); // 0-based

  const holidayKeys = useMemo(
    () =>
      new Map(
        holidays.map((h) => [
          toKey(h.date),
          `${h.name || "Holiday"}${h.type ? ` · ${h.type}` : ""}${h.branchId ? ` · ${h.branch?.name ?? "Branch"}` : " · Organisation-wide"}`,
        ]),
      ),
    [holidays],
  );
  const leaveKeys = useMemo(() => new Set(leaveDates.map((d) => toKey(d))), [leaveDates]);

  const firstDay = new Date(viewYear, viewMonth, 1);
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const startWeekday = firstDay.getDay();
  const todayKey = toKey(today);

  const cells: (number | null)[] = [
    ...Array.from({ length: startWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else setViewMonth((m) => m + 1);
  };

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  const monthHolidays = holidays
    .filter((h) => {
      const d = new Date(h.date);
      return d.getFullYear() === viewYear && d.getMonth() === viewMonth;
    })
    .slice(0, 3);

  return (
    <div className={`p-4 rounded-2xl border border-border bg-card shadow-sm ${className}`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-foreground">{monthLabel}</h3>
        <div className="flex items-center gap-1">
          <button onClick={prevMonth} aria-label="Previous month" className="h-6 w-6 rounded-md border border-border text-muted-foreground hover:bg-muted text-xs leading-none">
            ‹
          </button>
          <button onClick={nextMonth} aria-label="Next month" className="h-6 w-6 rounded-md border border-border text-muted-foreground hover:bg-muted text-xs leading-none">
            ›
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((d, i) => (
          <div key={`wd-${i}`} className="text-[10px] font-semibold text-muted-foreground py-1">
            {d}
          </div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`pad-${i}`} />;
          const key = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const isToday = key === todayKey;
          const isHoliday = holidayKeys.has(key);
          const isLeave = leaveKeys.has(key);
          return (
            <div
              key={key}
              title={isHoliday ? holidayKeys.get(key) : isLeave ? "On leave" : undefined}
              className={`relative h-7 flex items-center justify-center rounded-md text-[11px] ${
                isToday
                  ? "bg-primary text-primary-foreground font-bold"
                  : isHoliday
                  ? "bg-destructive/10 text-destructive font-semibold"
                  : isLeave
                  ? "bg-status-yellow/15 text-status-yellow font-semibold"
                  : "text-foreground hover:bg-muted"
              }`}
            >
              {day}
              {isLeave && !isToday && !isHoliday && (
                <span className="absolute bottom-0.5 right-0.5 h-1 w-1 rounded-full bg-status-yellow" />
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 pt-2 border-t border-border">
        <a href="/workspace/settings/holidays" className="text-[11px] text-primary hover:underline">Full calendar →</a>
      </div>

      {monthHolidays.length > 0 && (
        <div className="mt-1 space-y-1">
          {monthHolidays.map((h, i) => (
            <div key={i} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
              <span className="truncate" title={`${h.name || "Holiday"}${h.type ? ` · ${h.type}` : ""}${h.branchId ? ` · ${h.branch?.name ?? "Branch"}` : " · Organisation-wide"}`}>
                {new Date(h.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} — {h.name || "Holiday"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
