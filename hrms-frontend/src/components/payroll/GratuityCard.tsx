"use client";

/**
 * v3.12.0 — Gratuity (India) card for the Payroll Console.
 * Payment of Gratuity Act, 1972: 15/26 × last drawn (Basic + DA) × completed
 * years, 5-year eligibility, ₹20,00,000 cap, 4.81% monthly provision.
 */
import { useQuery } from "@tanstack/react-query";
import { payrollApi } from "@/lib/api/payroll";
import { BadgeIndianRupee, Info } from "lucide-react";

const inr = (n: number) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

export default function GratuityCard() {
  const { data, isLoading } = useQuery({
    queryKey: ["gratuitySummary"],
    queryFn: () => payrollApi.gratuitySummary(),
  });

  const eligible = (data?.employees || []).filter((e: any) => e.eligible);
  const upcoming = (data?.employees || []).filter(
    (e: any) => !e.eligible && e.yearsOfService >= 3 && e.lastDrawnBasicPlusDa > 0
  );

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 mt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-amber-900">
          <BadgeIndianRupee className="w-4 h-4" /> Gratuity — Payment of Gratuity Act, 1972 (India)
        </h3>
        {data && (
          <span className="text-xs text-amber-800 font-semibold">
            Eligible: {data.totals.eligibleCount} · Liability: {inr(data.totals.totalLiability)} · Monthly provision: {inr(data.totals.totalMonthlyProvision)}
          </span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-amber-800/80 leading-relaxed">
        <Info className="inline w-3 h-3 mr-1" />
        {data?.basis || "15/26 × last drawn (Basic + DA) × completed years · 5-year eligibility · cap ₹20,00,000 · provision @ 4.81% of (Basic + DA) per month"}
      </p>
      {isLoading ? (
        <p className="mt-3 text-xs text-amber-700">Loading gratuity estimates…</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-white/70 text-slate-600">
                <th className="text-left font-semibold px-2 py-1.5 border-b border-amber-200">Employee</th>
                <th className="text-left font-semibold px-2 py-1.5 border-b border-amber-200 hidden sm:table-cell">Department</th>
                <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200">Joined</th>
                <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200">Years</th>
                <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200">Last drawn (B+DA)</th>
                <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200">Gratuity est.</th>
                <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200 hidden sm:table-cell">Provision / mo</th>
              </tr>
            </thead>
            <tbody>
              {eligible.map((e: any) => (
                <tr key={e.employeeId} className="odd:bg-white/40">
                  <td className="px-2 py-1.5 border-b border-amber-100">
                    {e.name} <span className="text-slate-400">({e.employeeCode || "—"})</span>
                    <span className="ml-1.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold px-1.5 py-0.5">Eligible</span>
                  </td>
                  <td className="px-2 py-1.5 border-b border-amber-100 hidden sm:table-cell text-slate-500">{e.department || "—"}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{e.joiningDate ? new Date(e.joiningDate).toLocaleDateString("en-IN") : "—"}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{e.yearsOfService}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{inr(e.lastDrawnBasicPlusDa)}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono font-bold">{inr(e.gratuityEstimate)}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono hidden sm:table-cell">{inr(e.monthlyProvision)}</td>
                </tr>
              ))}
              {upcoming.slice(0, 5).map((e: any) => (
                <tr key={e.employeeId} className="odd:bg-white/20 text-slate-500">
                  <td className="px-2 py-1.5 border-b border-amber-100">
                    {e.name} <span className="text-slate-400">({e.employeeCode || "—"})</span>
                    <span className="ml-1.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold px-1.5 py-0.5">
                      {5 - e.yearsOfService} yr to eligibility
                    </span>
                  </td>
                  <td className="px-2 py-1.5 border-b border-amber-100 hidden sm:table-cell">{e.department || "—"}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{e.joiningDate ? new Date(e.joiningDate).toLocaleDateString("en-IN") : "—"}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{e.yearsOfService}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{inr(e.lastDrawnBasicPlusDa)}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">—</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono hidden sm:table-cell">{inr(e.monthlyProvision)}</td>
                </tr>
              ))}
              {eligible.length === 0 && upcoming.length === 0 && (
                <tr><td colSpan={7} className="px-2 py-4 text-center text-slate-400">No salary structures / joining dates recorded yet.</td></tr>
              )}
            </tbody>
          </table>
          {upcoming.length > 5 && (
            <p className="mt-1.5 text-[11px] text-amber-700">+{upcoming.length - 5} more employees approaching 5-year eligibility.</p>
          )}
        </div>
      )}
    </div>
  );
}
