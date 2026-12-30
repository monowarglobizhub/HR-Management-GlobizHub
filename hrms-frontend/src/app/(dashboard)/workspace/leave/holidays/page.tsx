"use client";

// v3.29.0 — Holidays (My Space): every role sees the org's holiday calendar
// for the year. Plan-gated behind the Leave module (routes.ts).

import { useEffect, useState } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import api from "@/lib/api";

interface Holiday {
  id: string;
  name: string;
  date: string;
  branchId?: string | null;
  branchName?: string | null;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function HolidaysPage() {
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const year = new Date().getFullYear();

  useEffect(() => {
    api
      .get("/leaves/holidays")
      .then((r) => {
        const list = Array.isArray(r.data) ? r.data : r.data?.data ?? [];
        setHolidays(list);
      })
      .catch((e) =>
        setError(e?.response?.data?.message || "Failed to load holidays")
      )
      .finally(() => setLoading(false));
  }, []);

  const sorted = [...holidays].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-primary/15 p-2.5 text-primary">
          <CalendarDays className="size-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">
            Holidays {year}
          </h1>
          <p className="text-xs text-muted-foreground">
            Your organization&apos;s holiday calendar — plan your leave around
            these days.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="flex items-center justify-center py-12 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading holidays…
        </p>
      ) : error ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-3 text-xs text-destructive">
          {error}
        </p>
      ) : sorted.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          No holidays have been configured for your organization yet.
        </p>
      ) : (
        <div className="space-y-4">
          {MONTHS.map((month) => {
            const inMonth = sorted.filter((h) => {
              const d = new Date(h.date);
              return (
                d.getMonth() === MONTHS.indexOf(month) &&
                d.getFullYear() === year
              );
            });
            if (inMonth.length === 0) return null;
            return (
              <div
                key={month}
                className="overflow-hidden rounded-2xl border border-border bg-card"
              >
                <p className="border-b border-hairline bg-muted/40 px-4 py-2 text-xs font-semibold text-foreground">
                  {month} {year}
                </p>
                <ul className="divide-y divide-hairline">
                  {inMonth.map((h) => {
                    const d = new Date(h.date);
                    return (
                      <li
                        key={h.id || `${h.name}-${h.date}`}
                        className="flex items-center gap-3 px-4 py-2.5"
                      >
                        <span className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-muted/40 text-[10px] leading-none">
                          <span className="font-bold text-foreground">
                            {d.getDate()}
                          </span>
                          <span className="mt-0.5 text-muted-foreground">
                            {d.toLocaleString("en-IN", { weekday: "short" })}
                          </span>
                        </span>
                        <span className="text-sm font-medium text-foreground">
                          {h.name}
                        </span>
                        {h.branchName && (
                          <span className="ml-auto rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                            {h.branchName}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
