"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { payrollApi } from "@/lib/api/payroll";
import { employeesApi } from "@/lib/api";
import { SectionCard } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Save, Loader2, CalendarClock } from "lucide-react";
/**
 * v3.42.6 — Pre-run payroll adjustments.
 * HR enters manual LOP days (overrides the attendance-derived LOP), extra
 * earnings and extra deductions per employee BEFORE running payroll.
 * Saved rows are consumed by generateMonthlyPayroll on the next run.
 */
export default function PreRunAdjustments({
  month,
  year,
}: {
  month: string;
  year: string;
}) {
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<{
    [employeeId: string]: {
      lopDaysOverride?: string;
      extraEarnings?: string;
      extraDeductions?: string;
      note?: string;
    };
  }>({});
  const [dirty, setDirty] = useState(false);

  const m = Number(month) || 0;
  const y = Number(year) || 0;

  const employeesQ = useQuery({
    queryKey: ["adjustments-employees"],
    queryFn: () => employeesApi.getAll({ limit: 1000 }),
  });
  const existingQ = useQuery({
    queryKey: ["payrollAdjustments", m, y],
    queryFn: () => payrollApi.listPayrollAdjustments({ month: m, year: y }),
    enabled: m > 0 && y > 0,
  });

  // Seed local edit state from existing adjustments
  useEffect(() => {
    const existing = Array.isArray(existingQ.data) ? existingQ.data : [];
    const seed: typeof rows = {};
    for (const r of existing) {
      seed[r.employeeId] = {
        lopDaysOverride:
          r.lopDaysOverride != null ? String(r.lopDaysOverride) : "",
        extraEarnings: r.extraEarnings ? String(r.extraEarnings) : "",
        extraDeductions: r.extraDeductions ? String(r.extraDeductions) : "",
        note: r.note || "",
      };
    }
    setRows(seed);
    setDirty(false);
  }, [existingQ.data]);

  const employees = useMemo(() => {
    const raw = (employeesQ.data as any)?.employees || employeesQ.data || [];
    const list = Array.isArray(raw) ? raw : raw.employees || [];
    return list.filter((e: any) => {
      if (e.employmentStatus === "TERMINATED") return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return `${e.firstName} ${e.lastName} ${e.employeeCode || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [employeesQ.data, search]);

  const [saveError, setSaveError] = useState<string | null>(null);
  const saveMutation = useMutation({
    mutationFn: () =>
      payrollApi.savePayrollAdjustments({
        month: m,
        year: y,
        adjustments: Object.entries(rows).map(([employeeId, r]) => ({
          employeeId,
          lopDaysOverride:
            r.lopDaysOverride === "" || r.lopDaysOverride == null
              ? null
              : Number(r.lopDaysOverride),
          extraEarnings: Number(r.extraEarnings) || 0,
          extraDeductions: Number(r.extraDeductions) || 0,
          note: r.note || "",
        })),
      }),
    onSuccess: () => {
      setSaveError(null);
      setDirty(false);
      existingQ.refetch();
    },
    onError: (err: any) => {
      setSaveError(
        err?.response?.data?.message ||
          "Failed to save pre-run payroll adjustments. Please check your entries and try again.",
      );
    },
  });

  const set = (id: string, field: string, value: string) => {
    setRows((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
    setDirty(true);
  };

  const existingCount = Object.values(rows).filter(
    (r) => r.lopDaysOverride || r.extraEarnings || r.extraDeductions || r.note,
  ).length;

  return (
    <SectionCard
      icon={CalendarClock}
      title="Pre-run adjustments — manual LOP & extras"
      subtitle="Set LOP days, extra earnings or deductions before running payroll. Blank LOP = attendance-derived. Values here override the automatic calculation for the selected month."
      actions={
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500">
            {existingCount} row{existingCount === 1 ? "" : "s"} set
          </span>
          <Button
            className="h-9 bg-amber-600 hover:bg-amber-700 text-white gap-2"
            disabled={saveMutation.isPending || !m || !y || !dirty}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Save adjustments
          </Button>
        </div>
      }
    >
      {saveError && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          {saveError}
        </div>
      )}
      <div className="relative w-full sm:w-64 mb-3">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input
          placeholder="Filter employees..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-9"
        />
      </div>

      <div className="overflow-x-auto -mx-1 px-1">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-3 font-semibold">Employee</th>
              <th className="py-2 px-2 font-semibold w-28">LOP days</th>
              <th className="py-2 px-2 font-semibold w-36">Extra earnings (₹)</th>
              <th className="py-2 px-2 font-semibold w-36">Extra deductions (₹)</th>
              <th className="py-2 px-2 font-semibold">Note</th>
            </tr>
          </thead>
          <tbody>
            {employees.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-400">
                  No employees match.
                </td>
              </tr>
            ) : (
              employees.map((e: any) => {
                const r = rows[e.id] || {};
                return (
                  <tr
                    key={e.id}
                    className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60"
                  >
                    <td className="py-2 pr-3">
                      <span className="font-medium text-slate-800">
                        {e.firstName} {e.lastName}
                      </span>
                      <span className="text-xs text-slate-400 ml-2">
                        {e.employeeCode || ""}
                      </span>
                    </td>
                    <td className="py-2 px-2">
                      <Input
                        type="number"
                        min={0}
                        max={62}
                        step="0.5"
                        placeholder="auto"
                        className="h-8 text-sm"
                        value={r.lopDaysOverride ?? ""}
                        onChange={(ev) => set(e.id, "lopDaysOverride", ev.target.value)}
                      />
                    </td>
                    <td className="py-2 px-2">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0"
                        className="h-8 text-sm"
                        value={r.extraEarnings ?? ""}
                        onChange={(ev) => set(e.id, "extraEarnings", ev.target.value)}
                      />
                    </td>
                    <td className="py-2 px-2">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0"
                        className="h-8 text-sm"
                        value={r.extraDeductions ?? ""}
                        onChange={(ev) => set(e.id, "extraDeductions", ev.target.value)}
                      />
                    </td>
                    <td className="py-2 px-2">
                      <Input
                        placeholder="e.g. unpaid leave Oct 4-6"
                        className="h-8 text-sm"
                        value={r.note ?? ""}
                        onChange={(ev) => set(e.id, "note", ev.target.value)}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {saveMutation.isSuccess && !dirty ? (
        <p className="text-xs text-emerald-600 mt-3">
          Saved — these values apply on the next payroll run for{" "}
          {month}/{year}.
        </p>
      ) : null}
    </SectionCard>
  );
}
