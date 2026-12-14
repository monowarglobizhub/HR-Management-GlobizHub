"use client";

/**
 * v3.12.0 — Gratuity (India) card for the Payroll Console.
 * Payment of Gratuity Act, 1972: 15/26 × last drawn (Basic + DA) × completed
 * years, 5-year eligibility, ₹20,00,000 cap, 4.81% monthly provision.
 * v3.22.0 — fuller management view: clickable rows open a per-employee detail
 * dialog (service history, act estimate, payouts) with inline payout
 * recording, plus a company-wide payout ledger under the summary.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { payrollApi } from "@/lib/api/payroll";
import { BadgeIndianRupee, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const inr = (n: number) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const fmtDate = (s?: string) =>
  s ? new Date(s).toLocaleDateString("en-IN") : "—";

const todayStr = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

const PAYOUT_MODES = ["NEFT", "CHEQUE", "CASH"] as const;

const payoutEmployeeName = (p: any) =>
  p?.employee?.name ||
  [p?.employee?.firstName, p?.employee?.lastName].filter(Boolean).join(" ") ||
  "—";

// Label / value pair used inside the detail dialog
function DetailStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </div>
      <div className="mt-0.5 text-sm font-medium text-slate-800">{value}</div>
    </div>
  );
}

// ── Per-employee detail dialog (service history + act estimate + payouts) ────
function GratuityDetailDialog({
  detail,
  onClose,
}: {
  detail: { id: string; name: string };
  onClose: () => void;
}) {
  const queryClient = useQueryClient();

  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutDate, setPayoutDate] = useState(todayStr());
  const [payoutMode, setPayoutMode] = useState("NEFT");
  const [payoutReference, setPayoutReference] = useState("");
  const [payoutNotes, setPayoutNotes] = useState("");

  const detailQ = useQuery({
    queryKey: ["gratuity-detail", detail.id],
    queryFn: () => payrollApi.gratuityDetail(detail.id),
  });

  const recordPayout = useMutation({
    mutationFn: () =>
      payrollApi.createGratuityPayout({
        employeeId: detail.id,
        amount: Number(payoutAmount),
        paidDate: payoutDate || undefined,
        mode: payoutMode as (typeof PAYOUT_MODES)[number],
        reference: payoutReference.trim() || undefined,
        notes: payoutNotes.trim() || undefined,
      }),
    onSuccess: (res) => {
      window.alert(res?.message || "Payout recorded.");
      setPayoutAmount("");
      setPayoutReference("");
      setPayoutNotes("");
      queryClient.invalidateQueries({ queryKey: ["gratuity-detail", detail.id] });
      queryClient.invalidateQueries({ queryKey: ["gratuity"] });
      queryClient.invalidateQueries({ queryKey: ["gratuity-payouts"] });
    },
    onError: (err: any) => {
      window.alert(
        err?.response?.data?.message ||
          err?.message ||
          "Failed to record the payout.",
      );
    },
  });

  const payoutValid = Number(payoutAmount) > 0;
  const d: any = detailQ.data;
  const emp = d?.employee || {};
  const act = d?.act || {};
  const payouts: any[] = d?.payouts || [];
  const totals = d?.totals || {};

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Gratuity detail — {detail.name}</DialogTitle>
          <DialogDescription>
            Service history, Payment of Gratuity Act estimate and payout ledger
            for this employee.
          </DialogDescription>
        </DialogHeader>

        {detailQ.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading gratuity detail…
          </div>
        ) : detailQ.isError || !d ? (
          <div className="py-8 text-center text-sm text-rose-600">
            Failed to load the gratuity detail.
          </div>
        ) : (
          <div className="space-y-3 py-1">
            <p className="text-xs text-slate-500">
              {emp.employeeCode ? `${emp.employeeCode} · ` : ""}
              {[emp.designation, emp.department, emp.branch]
                .filter(Boolean)
                .join(" · ") || "—"}
              {emp.employmentStatus ? ` · ${emp.employmentStatus}` : ""}
            </p>

            {/* Service history */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Service history
              </h4>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <DetailStat label="Joining date" value={fmtDate(emp.joiningDate)} />
                <DetailStat label="Completed years" value={act.completedYears ?? "—"} />
                <DetailStat label="Months of service" value={act.monthsOfService ?? "—"} />
                <DetailStat
                  label="Confirmation"
                  value={
                    emp.confirmationDate ? fmtDate(emp.confirmationDate) : "Not confirmed"
                  }
                />
              </div>
            </div>

            {/* Act estimate */}
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                Act estimate — Payment of Gratuity Act, 1972
              </h4>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <DetailStat
                  label="Last drawn (B+DA)"
                  value={inr(act.lastDrawnBasicPlusDa)}
                />
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Gratuity estimate
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-800">
                      {inr(act.gratuityEstimate)}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        act.eligible
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {act.eligible ? "Eligible" : "Not eligible"}
                    </span>
                  </div>
                </div>
                <DetailStat label="Provision accrued" value={inr(act.provisionAccrued)} />
                <DetailStat label="Monthly provision" value={inr(act.monthlyProvision)} />
              </div>
              {act.basis && (
                <p className="mt-2 text-[11px] text-amber-800/80 leading-relaxed">
                  <Info className="mr-1 inline w-3 h-3" />
                  {act.basis}
                </p>
              )}
            </div>

            {/* Payouts */}
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Payouts
              </h4>
              {payouts.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">No payouts recorded yet.</p>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-600">
                        <th className="px-2 py-1.5 text-left font-semibold">Amount</th>
                        <th className="px-2 py-1.5 text-left font-semibold">Date</th>
                        <th className="px-2 py-1.5 text-left font-semibold">Mode</th>
                        <th className="px-2 py-1.5 text-left font-semibold">Reference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payouts.map((p: any) => (
                        <tr key={p.id} className="border-t border-slate-100">
                          <td className="px-2 py-1.5 font-mono font-semibold">
                            {inr(p.amount)}
                          </td>
                          <td className="px-2 py-1.5 font-mono">{fmtDate(p.paidDate)}</td>
                          <td className="px-2 py-1.5">{p.mode || "—"}</td>
                          <td className="px-2 py-1.5 text-slate-500">{p.reference || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-2 flex flex-wrap justify-end gap-4 text-xs font-semibold text-slate-700">
                <span>
                  Total paid: <span className="font-mono">{inr(totals.totalPaid)}</span>
                </span>
                <span>
                  Net liability:{" "}
                  <span className="font-mono">{inr(totals.netLiability)}</span>
                </span>
              </div>
            </div>

            {/* Record payout */}
            <div className="rounded-lg border border-slate-200 p-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Record payout
              </h4>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Amount (₹)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(e.target.value)}
                    placeholder="0"
                    className="h-9 bg-fill text-[13px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Date
                  </label>
                  <Input
                    type="date"
                    value={payoutDate}
                    onChange={(e) => setPayoutDate(e.target.value)}
                    className="h-9 bg-fill text-[13px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Mode
                  </label>
                  <Select value={payoutMode} onValueChange={(v) => setPayoutMode(v ?? "NEFT")}>
                    <SelectTrigger className="h-9 text-[13px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYOUT_MODES.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Reference
                  </label>
                  <Input
                    value={payoutReference}
                    onChange={(e) => setPayoutReference(e.target.value)}
                    placeholder="UTR / cheque no."
                    className="h-9 bg-fill text-[13px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Notes
                  </label>
                  <Input
                    value={payoutNotes}
                    onChange={(e) => setPayoutNotes(e.target.value)}
                    placeholder="Optional note"
                    className="h-9 bg-fill text-[13px]"
                  />
                </div>
              </div>
              {payoutAmount !== "" && !payoutValid && (
                <p className="mt-2 text-[11px] text-rose-600">
                  Amount must be greater than 0.
                </p>
              )}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="h-9 text-xs" onClick={onClose}>
            Close
          </Button>
          <Button
            className="h-9 bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700"
            disabled={!payoutValid || recordPayout.isPending}
            onClick={() => recordPayout.mutate()}
          >
            {recordPayout.isPending && (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            )}
            Record payout
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function GratuityCard() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["gratuity"],
    queryFn: () => payrollApi.gratuitySummary(),
  });

  const eligible = (data?.employees || []).filter((e: any) => e.eligible);
  const upcoming = (data?.employees || []).filter(
    (e: any) => !e.eligible && e.yearsOfService >= 3 && e.lastDrawnBasicPlusDa > 0
  );

  // Company-wide payout ledger (below the summary table)
  const payoutsQ = useQuery({
    queryKey: ["gratuity-payouts"],
    queryFn: () => payrollApi.listGratuityPayouts(),
  });
  const allPayouts: any[] = payoutsQ.data?.payouts || [];
  const recentPayouts = [...allPayouts]
    .sort((a: any, b: any) => (b.paidDate || "").localeCompare(a.paidDate || ""))
    .slice(0, 10);

  // Detail dialog state — { id, name } while open, null when closed (form
  // state lives inside the dialog so it resets on every open).
  const [detail, setDetail] = useState<{ id: string; name: string } | null>(null);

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
                <tr
                  key={e.employeeId}
                  className="odd:bg-white/40 cursor-pointer transition-colors hover:bg-amber-100/70"
                  onClick={() => setDetail({ id: e.employeeId, name: e.name })}
                  title="Open gratuity detail"
                >
                  <td className="px-2 py-1.5 border-b border-amber-100">
                    {e.name} <span className="text-slate-400">({e.employeeCode || "—"})</span>
                    <span className="ml-1.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold px-1.5 py-0.5">Eligible</span>
                  </td>
                  <td className="px-2 py-1.5 border-b border-amber-100 hidden sm:table-cell text-slate-500">{e.department || "—"}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{fmtDate(e.joiningDate)}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{e.yearsOfService}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{inr(e.lastDrawnBasicPlusDa)}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono font-bold">{inr(e.gratuityEstimate)}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono hidden sm:table-cell">{inr(e.monthlyProvision)}</td>
                </tr>
              ))}
              {upcoming.slice(0, 5).map((e: any) => (
                <tr
                  key={e.employeeId}
                  className="odd:bg-white/20 text-slate-500 cursor-pointer transition-colors hover:bg-amber-100/70"
                  onClick={() => setDetail({ id: e.employeeId, name: e.name })}
                  title="Open gratuity detail"
                >
                  <td className="px-2 py-1.5 border-b border-amber-100">
                    {e.name} <span className="text-slate-400">({e.employeeCode || "—"})</span>
                    <span className="ml-1.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold px-1.5 py-0.5">
                      {5 - e.yearsOfService} yr to eligibility
                    </span>
                  </td>
                  <td className="px-2 py-1.5 border-b border-amber-100 hidden sm:table-cell">{e.department || "—"}</td>
                  <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{fmtDate(e.joiningDate)}</td>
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

      {/* Company-wide payout ledger */}
      <div className="mt-4 border-t border-amber-200 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-amber-900">Gratuity payouts</h4>
          {payoutsQ.data?.totals && (
            <span className="text-xs text-amber-800 font-semibold">
              Total paid: {inr(payoutsQ.data.totals.totalPaid)} · {payoutsQ.data.totals.count} payouts
            </span>
          )}
        </div>
        {payoutsQ.isLoading ? (
          <p className="mt-2 text-xs text-amber-700">Loading payouts…</p>
        ) : recentPayouts.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">No gratuity payouts recorded yet.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-white/70 text-slate-600">
                  <th className="text-left font-semibold px-2 py-1.5 border-b border-amber-200">Employee</th>
                  <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200">Amount</th>
                  <th className="text-right font-semibold px-2 py-1.5 border-b border-amber-200">Date</th>
                  <th className="text-left font-semibold px-2 py-1.5 border-b border-amber-200">Mode</th>
                </tr>
              </thead>
              <tbody>
                {recentPayouts.map((p: any) => (
                  <tr key={p.id} className="odd:bg-white/40">
                    <td className="px-2 py-1.5 border-b border-amber-100">
                      {payoutEmployeeName(p)}{" "}
                      <span className="text-slate-400">({p?.employee?.employeeCode || "—"})</span>
                    </td>
                    <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono font-semibold">{inr(p.amount)}</td>
                    <td className="px-2 py-1.5 border-b border-amber-100 text-right font-mono">{fmtDate(p.paidDate)}</td>
                    <td className="px-2 py-1.5 border-b border-amber-100">{p.mode || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {allPayouts.length > 10 && (
              <p className="mt-1.5 text-[11px] text-amber-700">
                Showing the 10 most recent of {allPayouts.length} payouts.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Per-employee detail dialog */}
      {detail && (
        <GratuityDetailDialog detail={detail} onClose={() => setDetail(null)} />
      )}
    </div>
  );
}
