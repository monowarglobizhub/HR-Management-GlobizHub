"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Copy, Download, Loader2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useViewMode } from "@/context/ViewModeContext";
import { leavesApi, organizationApi } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";

const ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];

const TYPE_STYLES: Record<string, string> = {
  NATIONAL: "bg-red-500/15 text-red-600 border-red-500/30",
  PUBLIC: "bg-red-500/15 text-red-600 border-red-500/30",
  REGIONAL: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  RESTRICTED: "bg-orange-500/15 text-orange-600 border-orange-500/30",
  COMPANY: "bg-violet-500/15 text-violet-600 border-violet-500/30",
  CUSTOM: "bg-sky-500/15 text-sky-600 border-sky-500/30",
};

const TYPE_OPTIONS = ["NATIONAL", "PUBLIC", "REGIONAL", "RESTRICTED", "COMPANY", "CUSTOM"];

interface HolidayRow {
  id: string;
  name: string;
  date: string;
  type: string;
  branchId: string | null;
  branch?: { id: string; name: string; isHeadquarters?: boolean } | null;
}

const err = (e: any, fallback: string) => e?.response?.data?.message ?? e?.message ?? fallback;
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function HolidayCalendarPage() {
  const { user } = useViewMode();
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const branchAccess: string[] = (user as any)?.branchAccess ?? [];
  const isAdmin = ADMIN_ROLES.includes(user?.role) || branchAccess.length === 0;

  const [scopeBranchId, setScopeBranchId] = useState<string>(""); // "" = organisation-wide
  const [calMonth, setCalMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [form, setForm] = useState({ name: "", date: "", type: "PUBLIC" });

  // v3.26.0 — one-click sync of the common Indian holiday list (full year
  // from the public Nager.Date API; core national days when offline)
  const [syncYear, setSyncYear] = useState<number>(() => new Date().getFullYear());
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const syncM = useMutation({
    mutationFn: () =>
      leavesApi.syncPublicHolidays({
        year: Number(syncYear),
        ...(scopeBranchId ? { branchId: scopeBranchId } : {}),
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ["holidays", scopeBranchId] });
      setSyncMsg(
        `${res.added} holiday${res.added === 1 ? "" : "s"} added for ${res.year}` +
          (res.skipped ? ` · ${res.skipped} already present` : "") +
          ` — source: ${res.source === "NAGER_API" ? "public holiday API (full year)" : "core national list (API offline)"}`,
      );
      setTimeout(() => setSyncMsg(null), 9000);
    },
    onError: (e: any) => setSyncMsg(err(e, "Holiday sync failed")),
    onSettled: () => setTimeout(() => setSyncMsg(null), 9000),
  });

  const branchesQ = useQuery({ queryKey: ["orgBranches"], queryFn: () => organizationApi.getBranches() });
  const holidaysQ = useQuery({
    queryKey: ["holidays", scopeBranchId],
    queryFn: () => leavesApi.getHolidays(scopeBranchId || undefined),
  });

  const branches = useMemo(() => {
    const all: any[] = (branchesQ.data as any[]) ?? [];
    return isAdmin ? all : all.filter((b) => branchAccess.includes(b.id));
  }, [branchesQ.data, isAdmin, branchAccess]);

  const holidays: HolidayRow[] = (holidaysQ.data as HolidayRow[]) ?? [];
  // In a branch scope the API already returns organisation-wide + branch rows;
  // in the organisation-wide view show only scope-less rows.
  const inScope = (h: HolidayRow) => (scopeBranchId ? true : !h.branchId);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["holidays"] });
    qc.invalidateQueries({ queryKey: ["holidaysList"] });
    qc.invalidateQueries({ queryKey: ["dashboardHolidays"] });
  };

  const addM = useMutation({
    mutationFn: () =>
      leavesApi.addHoliday({
        name: form.name,
        date: form.date,
        type: form.type,
        branchId: scopeBranchId || null,
      }),
    onSuccess: () => {
      toast({ title: `Holiday added ${scopeBranchId ? "for this branch" : "organisation-wide"}` });
      setForm({ name: "", date: "", type: form.type });
      invalidate();
    },
    onError: (e) =>
      toast({ title: "Could not add holiday", description: err(e, "Check the date — one holiday per date per scope"), variant: "destructive" }),
  });

  const delM = useMutation({
    mutationFn: (id: string) => leavesApi.deleteHoliday(id),
    onSuccess: () => {
      toast({ title: "Holiday removed" });
      invalidate();
    },
    onError: (e) => toast({ title: "Could not remove", description: err(e, ""), variant: "destructive" }),
  });

  // Edit holiday dialog state + update mutation (updateHoliday → PUT /leaves/holidays/:id)
  const [editHoliday, setEditHoliday] = useState<HolidayRow | null>(null);
  const [editForm, setEditForm] = useState<{ name: string; date: string; type: string; branchId: string | null }>({ name: "", date: "", type: "PUBLIC", branchId: null });

  const editM = useMutation({
    mutationFn: (payload: { id: string; data: { name?: string; date?: string; type?: string; branchId?: string | null } }) =>
      leavesApi.updateHoliday(payload.id, payload.data),
    onSuccess: () => {
      toast({ title: "Holiday updated" });
      setEditHoliday(null);
      invalidate();
    },
    onError: (e) => toast({ title: "Could not update holiday", description: err(e, ""), variant: "destructive" }),
  });

  const copyM = useMutation({
    mutationFn: () => leavesApi.copyHolidays({ fromBranchId: null, toBranchIds: [scopeBranchId] }),
    onSuccess: (r: any) => {
      toast({ title: `Copied ${r.copied} holiday(s) from the organisation calendar` });
      invalidate();
    },
    onError: (e) => toast({ title: "Copy failed", description: err(e, ""), variant: "destructive" }),
  });

  const onCsv = async (file: File) => {
    const text = await file.text();
    const rows = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, date, type] = line.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
        return { name, date, type: (type || "PUBLIC").toUpperCase(), branchId: scopeBranchId || null };
      })
      .filter((r) => r.name && r.date);
    if (!rows.length) {
      toast({
        title: "No rows found",
        description: "CSV format: name,date,type — e.g. Diwali,2026-11-08,PUBLIC",
        variant: "destructive",
      });
      return;
    }
    try {
      const res: any = await leavesApi.importHolidays(rows);
      toast({ title: `Imported ${res.created} holiday(s)`, description: `${res.skipped} skipped (duplicates/invalid)` });
      invalidate();
    } catch (e) {
      toast({ title: "Import failed", description: err(e, ""), variant: "destructive" });
    }
  };

  // ---- full month grid ----
  const byDate = useMemo(() => {
    const map = new Map<string, HolidayRow[]>();
    holidays.filter(inScope).forEach((h) => {
      const k = dayKey(new Date(h.date));
      map.set(k, [...(map.get(k) ?? []), h]);
    });
    return map;
  }, [holidays, scopeBranchId]);

  const daysInMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
  const lead = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1).getDay();
  const cells: (Date | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(calMonth.getFullYear(), calMonth.getMonth(), i + 1)),
  ];
  const todayKey = dayKey(new Date());
  const monthName = calMonth.toLocaleString("en-IN", { month: "long", year: "numeric" });

  const upcoming = useMemo(
    () =>
      holidays
        .filter(inScope)
        .filter((h) => new Date(h.date).getTime() >= Date.now() - 24 * 3600 * 1000)
        .slice(0, 5),
    [holidays, scopeBranchId],
  );

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="p-2 rounded-lg bg-primary/10">
          <CalendarDays className="h-5 w-5 text-primary" />
        </span>
        <div className="min-w-0">
          <h1 className="type-title-2 font-semibold">Holiday Calendar</h1>
          <p className="text-sm text-label-secondary">
            Organisation-wide and branch-wise holidays — public, restricted or custom, per locality.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <select
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={scopeBranchId}
            onChange={(e) => setScopeBranchId(e.target.value)}
            aria-label="Holiday scope"
          >
            <option value="">Organisation-wide (HQ default)</option>
            {branches.map((b: any) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.isHeadquarters ? " (HQ)" : ""}
              </option>
            ))}
          </select>
          {scopeBranchId && (
            <Button size="sm" variant="outline" disabled={copyM.isPending} onClick={() => copyM.mutate()}>
              <Copy className="w-4 h-4 mr-1" /> Copy from organisation
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
            <Upload className="w-4 h-4 mr-1" /> Upload CSV
          </Button>
          {/* v3.26.0 — common Indian holidays: full-year sync, always editable */}
          <input
            type="number"
            min={2000}
            max={2100}
            value={syncYear}
            onChange={(e) =>
              setSyncYear(Number(e.target.value) || new Date().getFullYear())
            }
            aria-label="Holiday year"
            className="h-9 w-20 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          />
          <Button size="sm" variant="outline" disabled={syncM.isPending} onClick={() => syncM.mutate()}>
            <CalendarDays className="w-4 h-4 mr-1" />
            {syncM.isPending ? "Syncing…" : "Sync India holidays"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onCsv(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Full calendar month view with hover details */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{monthName}</CardTitle>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}>←</Button>
            <Button size="sm" variant="ghost" onClick={() => setCalMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</Button>
            <Button size="sm" variant="ghost" onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}>→</Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground mb-1">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (!d) return <div key={`e${i}`} className="min-h-[64px] rounded-md bg-muted/30" />;
              const k = dayKey(d);
              const rows = byDate.get(k) ?? [];
              const isToday = k === todayKey;
              return (
                <div
                  key={k}
                  className={`min-h-[64px] rounded-md border p-1 text-left ${isToday ? "border-primary ring-1 ring-primary" : "border-border"}`}
                >
                  <p className={`text-xs ${isToday ? "font-bold text-primary" : "text-muted-foreground"}`}>{d.getDate()}</p>
                  {rows.map((h) => (
                    <div
                      key={h.id}
                      title={`${h.name} · ${h.type} · ${h.branchId ? `Branch: ${h.branch?.name ?? ""}` : "Organisation-wide"}`}
                      className={`mt-0.5 truncate rounded px-1 py-0.5 text-[10px] font-medium border cursor-default ${TYPE_STYLES[h.type] ?? TYPE_STYLES.CUSTOM}`}
                    >
                      {h.name}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Hover a holiday for details — colour by type: red public/national, amber regional, orange restricted, violet company, sky custom.
          </p>
        </CardContent>
      </Card>

      {/* Add + list */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-1">
          <CardHeader><CardTitle className="text-base">Add holiday</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input placeholder="e.g. Diwali" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Type</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                {TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <p className="text-xs text-muted-foreground">
              Scope: <strong>{scopeBranchId ? branches.find((b: any) => b.id === scopeBranchId)?.name ?? "branch" : "Organisation-wide"}</strong>
            </p>
            <Button className="w-full" disabled={!form.name || !form.date || addM.isPending} onClick={() => addM.mutate()}>
              {addM.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Add
            </Button>
            <a
              download="holidays-template.csv"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent("name,date,type\nDiwali,2026-11-08,PUBLIC\nChristmas,2026-12-25,PUBLIC")}`}
              className="inline-flex items-center gap-1 text-xs text-primary underline"
            >
              <Download className="w-3 h-3" /> CSV template
            </a>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">
              Holidays {scopeBranchId ? "— this branch + organisation-wide" : "— organisation-wide"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {holidaysQ.isLoading ? (
              <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[520px]">
                  <thead>
                    <tr className="text-left text-muted-foreground text-xs">
                      <th className="py-2">Date</th>
                      <th className="py-2">Name</th>
                      <th className="py-2">Type</th>
                      <th className="py-2">Scope</th>
                      <th className="py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {holidays.filter(inScope).map((h) => (
                      <tr key={h.id} className="border-t">
                        <td className="py-2 whitespace-nowrap">
                          {new Date(h.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                        </td>
                        <td className="py-2 font-medium">{h.name}</td>
                        <td className="py-2"><Badge className={TYPE_STYLES[h.type] ?? TYPE_STYLES.CUSTOM} variant="outline">{h.type}</Badge></td>
                        <td className="py-2 text-xs text-muted-foreground">{h.branchId ? (h.branch?.name ?? "Branch") : "Organisation-wide"}</td>
                        <td className="py-2 text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Edit holiday"
                              onClick={() => {
                                setEditHoliday(h);
                                setEditForm({
                                  name: h.name,
                                  date: String(h.date).slice(0, 10),
                                  type: h.type,
                                  branchId: h.branchId,
                                });
                              }}
                            >
                              <Pencil className="w-4 h-4 text-slate-500" />
                            </Button>
                            <Button size="sm" variant="ghost" className="text-red-600" disabled={delM.isPending} onClick={() => delM.mutate(h.id)}>
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {holidays.filter(inScope).length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-muted-foreground">
                          No holidays in this scope yet — add one or copy from the organisation calendar.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {upcoming.length > 0 && (
              <p className="text-xs text-muted-foreground mt-3">
                Next: {upcoming.map((h) => `${h.name} (${new Date(h.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })})`).join(" · ")}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* EDIT HOLIDAY DIALOG (updateHoliday) */}
      <Dialog open={!!editHoliday} onOpenChange={(v) => !v && setEditHoliday(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit holiday</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Date</Label>
                <Input type="date" value={editForm.date} onChange={(e) => setEditForm({ ...editForm, date: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Type</Label>
                <select
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={editForm.type}
                  onChange={(e) => setEditForm({ ...editForm, type: e.target.value })}
                >
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Scope</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                value={editForm.branchId || ""}
                onChange={(e) => setEditForm({ ...editForm, branchId: e.target.value || null })}
              >
                <option value="">Organisation-wide</option>
                {branches.map((b: any) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditHoliday(null)}>Cancel</Button>
            <Button
              disabled={!editForm.name || !editForm.date || editM.isPending}
              onClick={() => editHoliday && editM.mutate({ id: editHoliday.id, data: editForm })}
            >
              {editM.isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {syncMsg && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-emerald-200 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300 shadow-lg">
          {syncMsg}
        </div>
      )}
    </div>
  );
}
