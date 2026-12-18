"use client";

/**
 * v3.41.0 — Shift Timings & Policies page, now a full shift management page.
 *
 * Previously read-only (v3.20.x review cards). Now HR can:
 *  • create / edit / delete shift templates (name, hours, night split)
 *  • assign a shift-wise SUPERVISOR (search by name) and describe their
 *    responsibilities — "change shift wise supervisor and their responsibility"
 *  • colour-code shifts for the roster grid
 *  • override the company-wide rules per shift: grace period, break minutes,
 *    overtime-after minutes (blank = inherit company setting)
 *  • deactivate a shift without deleting it (isActive)
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { scheduleApi } from "@/lib/api/schedule";
import { Clock, ShieldAlert, Coffee, Sun, Moon, CalendarDays, Loader2, Plus, Pencil, Trash2, UserCog, ListChecks } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CardGridSkeleton } from "@/components/skeletons";
import { PageHeader } from "@/components/ui/kit";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import EmployeeSearchSelect, {
  fullName, useEmployeesForPicker,
} from "@/components/ui/employee-search-select";

const COLORS = [
  { code: "", label: "Default" },
  { code: "#6366f1", label: "Indigo" },
  { code: "#f59e0b", label: "Amber" },
  { code: "#10b981", label: "Emerald" },
  { code: "#ef4444", label: "Red" },
  { code: "#8b5cf6", label: "Violet" },
];

interface ShiftRow {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  isNightShift?: boolean;
  isSplitShift?: boolean;
  allowMultiPunch?: boolean;
  supervisorId?: string | null;
  supervisor?: { id: string; firstName: string; lastName: string; designation?: { name?: string } | null } | null;
  supervisorResponsibilities?: string[];
  colorCode?: string | null;
  gracePeriodMinutes?: number | null;
  breakMinutes?: number | null;
  overtimeAfterMinutes?: number | null;
  isActive?: boolean;
}

const emptyForm = {
  id: "",
  name: "",
  startTime: "09:00",
  endTime: "17:00",
  isNightShift: false,
  isSplitShift: false,
  allowMultiPunch: false,
  supervisorId: null as string | null,
  responsibilities: "",
  colorCode: "",
  gracePeriodMinutes: "",
  breakMinutes: "",
  overtimeAfterMinutes: "",
  isActive: true,
};

export default function ShiftsPage() {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });

  const { data: settings } = useQuery({
    queryKey: ["companySettings"],
    queryFn: async () => {
      const { settingsApi } = await import("@/lib/api");
      return settingsApi.getSettings();
    },
  });

  const { data: shifts, isLoading } = useQuery({
    queryKey: ["companyShifts"],
    queryFn: scheduleApi.getShifts,
  });

  const { data: employees } = useEmployeesForPicker();

  const saveMutation = useMutation({
    mutationFn: (payload: any) =>
      payload.id
        ? scheduleApi.updateShift(payload.id, payload)
        : scheduleApi.createShift(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["companyShifts"] });
      queryClient.invalidateQueries({ queryKey: ["shiftTemplates"] });
      setFormOpen(false);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to save shift"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => scheduleApi.deleteShift(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["companyShifts"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to delete shift"),
  });

  const supervisorName = (s: ShiftRow) => {
    if (!s.supervisor) return null;
    return fullName(s.supervisor as any);
  };

  const openCreate = () => setForm({ ...emptyForm });
  const openEdit = (s: ShiftRow) =>
    setForm({
      id: s.id,
      name: s.name,
      startTime: s.startTime,
      endTime: s.endTime,
      isNightShift: !!s.isNightShift,
      isSplitShift: !!s.isSplitShift,
      allowMultiPunch: !!s.allowMultiPunch,
      supervisorId: s.supervisorId ?? null,
      responsibilities: (s.supervisorResponsibilities || []).join(", "),
      colorCode: s.colorCode ?? "",
      gracePeriodMinutes: s.gracePeriodMinutes != null ? String(s.gracePeriodMinutes) : "",
      breakMinutes: s.breakMinutes != null ? String(s.breakMinutes) : "",
      overtimeAfterMinutes: s.overtimeAfterMinutes != null ? String(s.overtimeAfterMinutes) : "",
      isActive: s.isActive ?? true,
    });

  const submit = () => {
    if (!form.name.trim()) return;
    const num = (v: string) => (v.trim() === "" ? null : Math.max(0, parseInt(v, 10) || 0));
    saveMutation.mutate({
      id: form.id || undefined,
      name: form.name.trim(),
      startTime: form.startTime,
      endTime: form.endTime,
      isNightShift: form.isNightShift,
      isSplitShift: form.isSplitShift,
      allowMultiPunch: form.allowMultiPunch,
      supervisorId: form.supervisorId,
      supervisorResponsibilities: form.responsibilities
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean),
      colorCode: form.colorCode || null,
      gracePeriodMinutes: num(form.gracePeriodMinutes),
      breakMinutes: num(form.breakMinutes),
      overtimeAfterMinutes: num(form.overtimeAfterMinutes),
      isActive: form.isActive,
    });
  };

  const shiftList = (shifts || []) as ShiftRow[];
  const sorted = useMemo(
    () => [...shiftList].sort((a, b) => (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0)),
    [shiftList],
  );

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8 font-sans">
      <PageHeader
        icon={Clock}
        title="Shift Timings & Policies"
        description="Create and manage shift templates, shift supervisors and their responsibilities."
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left Column: Rules & Policies */}
        <div className="md:col-span-1 space-y-6">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="bg-slate-50 border-b border-slate-100">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center">
                <ShieldAlert className="w-4 h-4 mr-2 text-indigo-500" /> Policy Rules
              </CardTitle>
              <CardDescription>Company defaults — shifts can override.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 pt-5 text-sm">
              <div className="flex justify-between border-b pb-3.5">
                <span className="text-slate-500">Grace Period</span>
                <span className="font-semibold text-slate-900">{settings?.gracePeriodMinutes || 15} minutes</span>
              </div>
              <div className="flex justify-between border-b pb-3.5">
                <span className="text-slate-500">Full-Day Minimum</span>
                <span className="font-semibold text-slate-900">{settings?.minimumHoursForFullDay || 8.0} hours</span>
              </div>
              <div className="flex justify-between border-b pb-3.5">
                <span className="text-slate-500">Half-Day Minimum</span>
                <span className="font-semibold text-slate-900">{settings?.halfDayMinHours || 4.0} hours</span>
              </div>
              <div className="flex justify-between pb-1">
                <span className="text-slate-500">Device Restrictions</span>
                <span className="font-semibold text-slate-900">
                  {settings?.oneDevicePerEmployee ? "1 Device Limit" : "Multiple Allowed"}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="bg-slate-50 border-b border-slate-100">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center">
                <CalendarDays className="w-4 h-4 mr-2 text-indigo-500" /> Working Days
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-5 flex flex-wrap gap-2">
              {settings?.workingDays && settings.workingDays.length > 0 ? (
                settings.workingDays.map((day: string) => (
                  <Badge key={day} variant="secondary" className="bg-slate-100 text-slate-700 capitalize">
                    {day.toLowerCase()}
                  </Badge>
                ))
              ) : (
                <span className="text-slate-400 italic text-xs">No working days set.</span>
              )}
            </CardContent>
          </Card>

          <Button className="w-full" onClick={() => { openCreate(); setFormOpen(true); }}>
            <Plus className="size-4 mr-1" /> Add shift
          </Button>
        </div>

        {/* Right Column: Shifts */}
        <div className="md:col-span-2 space-y-4">
          <h2 className="text-lg font-bold text-slate-800 flex items-center">
            <Clock className="w-5 h-5 mr-2 text-indigo-500" /> Shift Templates
          </h2>

          {isLoading ? (
            <CardGridSkeleton count={4} columns={2} showAvatar={false} />
          ) : sorted.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-slate-200 rounded-2xl bg-white text-slate-500">
              <Coffee className="w-8 h-8 mx-auto text-slate-300 mb-2" />
              <p className="text-sm">No shift definitions yet — add your first shift.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {sorted.map((s) => {
                const color = s.colorCode || undefined;
                return (
                  <div
                    key={s.id}
                    className={`flex flex-col justify-between p-5 rounded-2xl border transition-all hover:shadow-md ${
                      s.isNightShift ? "bg-indigo-50/50 border-indigo-100 text-indigo-900" : "bg-amber-50/50 border-amber-100 text-amber-900"
                    } ${!s.isActive ? "opacity-50" : ""}`}
                    style={color ? { borderLeft: `4px solid ${color}` } : undefined}
                  >
                    <div className="flex justify-between items-start mb-3">
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-900 text-base truncate">{s.name}</h4>
                        <p className="text-xs opacity-75 mt-0.5">
                          {s.isNightShift ? "Night shift" : s.isSplitShift ? "Split shift" : "Day shift"}
                          {!s.isActive && " · inactive"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          className="p-1.5 rounded-md hover:bg-white/60 text-slate-500"
                          title="Edit shift"
                          onClick={() => { openEdit(s); setFormOpen(true); }}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          className="p-1.5 rounded-md hover:bg-white/60 text-destructive"
                          title="Delete shift"
                          onClick={() => {
                            if (window.confirm(`Delete shift "${s.name}"? Schedules using it will keep a dangling reference.`)) {
                              deleteMutation.mutate(s.id);
                            }
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                        {s.isNightShift ? <Moon className="w-4 h-4 text-indigo-500 ml-1" /> : <Sun className="w-4 h-4 text-amber-500 ml-1" />}
                      </div>
                    </div>

                    <p className="text-lg font-black text-slate-900">
                      {s.startTime} - {s.endTime}
                    </p>

                    <div className="mt-3 pt-3 border-t border-slate-200/40 space-y-1.5 text-xs">
                      <p className="flex items-center gap-1.5 text-slate-600">
                        <UserCog className="size-3.5 text-slate-400" />
                        Supervisor: <span className="font-semibold text-slate-800">{supervisorName(s) || "Not assigned"}</span>
                      </p>
                      {(s.supervisorResponsibilities?.length ?? 0) > 0 && (
                        <p className="flex items-start gap-1.5 text-slate-600">
                          <ListChecks className="size-3.5 text-slate-400 mt-0.5 shrink-0" />
                          <span className="flex flex-wrap gap-1">
                            {s.supervisorResponsibilities!.map((r, i) => (
                              <Badge key={i} variant="outline" className="text-[10px] bg-white/60">{r}</Badge>
                            ))}
                          </span>
                        </p>
                      )}
                      {(s.gracePeriodMinutes != null || s.breakMinutes != null || s.overtimeAfterMinutes != null) && (
                        <p className="text-slate-500">
                          {s.gracePeriodMinutes != null && `Grace ${s.gracePeriodMinutes}m · `}
                          {s.breakMinutes != null && `Break ${s.breakMinutes}m · `}
                          {s.overtimeAfterMinutes != null && `OT after ${s.overtimeAfterMinutes}m`}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? `Edit shift — ${form.name}` : "Add shift"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Morning" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Colour</Label>
                <div className="flex gap-1.5 flex-wrap pt-1">
                  {COLORS.map((c) => (
                    <button
                      key={c.code || "default"}
                      type="button"
                      title={c.label}
                      onClick={() => setForm({ ...form, colorCode: c.code })}
                      className={`size-6 rounded-full border-2 ${form.colorCode === c.code ? "border-foreground" : "border-transparent"}`}
                      style={c.code ? { background: c.code } : { background: "repeating-linear-gradient(45deg,#ddd,#ddd 4px,#fff 4px,#fff 8px)" }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Start time</Label>
                <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">End time</Label>
                <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.isNightShift} onChange={(e) => setForm({ ...form, isNightShift: e.target.checked })} />
                Night shift
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.isSplitShift} onChange={(e) => setForm({ ...form, isSplitShift: e.target.checked })} />
                Split shift
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.allowMultiPunch} onChange={(e) => setForm({ ...form, allowMultiPunch: e.target.checked })} />
                Allow multi-punch
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                Active
              </label>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Shift supervisor
              </Label>
              <EmployeeSearchSelect
                employees={employees || []}
                value={form.supervisorId}
                onChange={(id) => setForm({ ...form, supervisorId: id })}
                placeholder="Search employee by name…"
                emptyLabel="No supervisor (clear selection)"
              />
              <p className="text-[10px] text-muted-foreground">
                The supervisor is responsible for this shift's roster — shown on shift cards and the roster grid; change any time.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Supervisor responsibilities
              </Label>
              <Input
                value={form.responsibilities}
                onChange={(e) => setForm({ ...form, responsibilities: e.target.value })}
                placeholder="e.g. Approve swaps, Track attendance, Handle late arrivals (comma-separated)"
              />
              <p className="text-[10px] text-muted-foreground">Separate multiple responsibilities with commas.</p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Grace (min)</Label>
                <Input type="number" min={0} value={form.gracePeriodMinutes} onChange={(e) => setForm({ ...form, gracePeriodMinutes: e.target.value })} placeholder="default" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Break (min)</Label>
                <Input type="number" min={0} value={form.breakMinutes} onChange={(e) => setForm({ ...form, breakMinutes: e.target.value })} placeholder="default" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">OT after (min)</Label>
                <Input type="number" min={0} value={form.overtimeAfterMinutes} onChange={(e) => setForm({ ...form, overtimeAfterMinutes: e.target.value })} placeholder="default" />
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Leave a rule blank to inherit the company-wide setting.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button onClick={submit} disabled={!form.name.trim() || saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : form.id ? "Save changes" : "Add shift"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
