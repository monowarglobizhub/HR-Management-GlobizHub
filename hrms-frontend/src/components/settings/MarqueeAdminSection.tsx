"use client";

/**
 * v3.16.0 — "Marquee / Announcements ticker" management section for the
 * Company Settings page (org admin side of the Marquee system UI).
 *
 * - Lists the organisation's ticker rows (+ platform-wide rows, read-only).
 * - Create / Edit dialog: text, tone, optional link, optional startsAt/endsAt
 *   window, audience targeting via Branch / Department / Role multi-selects
 *   with "All" as the default (empty selection = everyone).
 * - Per-row enabled toggle (PATCH) — the "off" switch for org / branch
 *   targeting — and delete.
 * - All backend failures degrade gracefully (the backend ships these
 *   endpoints in parallel).
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  marqueeApi,
  organizationApi,
  type MarqueeItem,
} from "@/lib/api";
import { SectionCard, btn, StatusChip } from "@/components/ui/kit";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ToastProvider";
import {
  Megaphone,
  Plus,
  Pencil,
  Trash2,
  Globe,
  Loader2,
  Users,
  Building2,
  Network,
  ShieldCheck,
} from "lucide-react";

const TONE_OPTIONS: Array<{ value: string; label: string; chip: string }> = [
  { value: "info", label: "Info", chip: "info" },
  { value: "success", label: "Success", chip: "success" },
  { value: "warning", label: "Warning", chip: "warning" },
];

const toneChip = (tone?: string) =>
  TONE_OPTIONS.find((t) => t.value === tone)?.chip || "info";

const audienceLabel = (item: MarqueeItem) => {
  const parts: string[] = [];
  if (Array.isArray(item.branchIds) && item.branchIds.length > 0)
    parts.push(`${item.branchIds.length} branch${item.branchIds.length === 1 ? "" : "es"}`);
  if (Array.isArray(item.departmentIds) && item.departmentIds.length > 0)
    parts.push(
      `${item.departmentIds.length} department${item.departmentIds.length === 1 ? "" : "s"}`,
    );
  if (Array.isArray(item.roleNames) && item.roleNames.length > 0)
    parts.push(`${item.roleNames.length} role${item.roleNames.length === 1 ? "" : "s"}`);
  return parts.length > 0 ? parts.join(" · ") : "All employees";
};

const scheduleLabel = (item: MarqueeItem) => {
  const fmt = (v?: string | null) =>
    v && !isNaN(new Date(v).getTime())
      ? new Date(v).toLocaleString("en-IN", {
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })
      : null;
  const from = fmt(item.startsAt);
  const to = fmt(item.endsAt);
  if (!from && !to) return null;
  return `Runs ${from || "now"} → ${to || "no end"}`;
};

// ── Audience multi-select chips ("All" default — empty = everyone) ──────────
function AudiencePicker({
  icon: Icon,
  label,
  options,
  selected,
  onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  options: Array<{ id: string; name: string }>;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const all = selected.length === 0;
  return (
    <div className="min-w-0 space-y-1.5">
      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        <Icon className="h-3.5 w-3.5 text-slate-400" /> {label}
      </label>
      <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/60 p-2">
        <button
          type="button"
          onClick={() => onChange([])}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            all
              ? "border-indigo-300 bg-indigo-600 text-white"
              : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
          }`}
        >
          All
        </button>
        {options.map((o) => {
          const active = selected.includes(o.id);
          return (
            <button
              key={o.id}
              type="button"
              onClick={() =>
                onChange(
                  active ? selected.filter((id) => id !== o.id) : [...selected, o.id],
                )
              }
              className={`max-w-[180px] truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                active
                  ? "border-indigo-300 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
              }`}
              title={o.name}
            >
              {o.name}
            </button>
          );
        })}
      </div>
      <p className="text-[10px] text-slate-400">
        {all ? "Applies to every employee" : "Only the selected audience sees this"}
      </p>
    </div>
  );
}

interface MarqueeForm {
  id: string; // "" = create
  text: string;
  tone: string;
  url: string;
  startsAt: string; // datetime-local value
  endsAt: string;
  branchIds: string[];
  departmentIds: string[];
  roleNames: string[];
}

const EMPTY_FORM: MarqueeForm = {
  id: "",
  text: "",
  tone: "info",
  url: "",
  startsAt: "",
  endsAt: "",
  branchIds: [],
  departmentIds: [],
  roleNames: [],
};

const toLocalInput = (v?: string | null) => {
  if (!v || isNaN(new Date(v).getTime())) return "";
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function MarqueeAdminSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<MarqueeForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");

  // Ticker rows: { org: [...], platform: [...] } — degrades to empty lists
  const { data: adminData, isLoading } = useQuery({
    queryKey: ["marqueeAdmin"],
    queryFn: marqueeApi.adminList,
    staleTime: 30 * 1000,
    retry: false,
  });

  const orgRows: MarqueeItem[] = useMemo(() => {
    const d: any = adminData;
    if (Array.isArray(d)) return d;
    return Array.isArray(d?.org) ? d.org : [];
  }, [adminData]);

  const platformRows: MarqueeItem[] = useMemo(() => {
    const d: any = adminData;
    return Array.isArray(d?.platform) ? d.platform : [];
  }, [adminData]);

  // Audience options — same query keys as the settings page (deduped by
  // react-query) using the existing api helpers.
  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    queryFn: organizationApi.getBranches,
    staleTime: 5 * 60 * 1000,
  });
  const { data: departments = [] } = useQuery({
    queryKey: ["departments"],
    queryFn: organizationApi.getDepartments,
    staleTime: 5 * 60 * 1000,
  });
  const { data: roles = [] } = useQuery({
    queryKey: ["roles"],
    queryFn: organizationApi.getRoles,
    staleTime: 5 * 60 * 1000,
  });

  const invalidateMarquee = () => {
    queryClient.invalidateQueries({ queryKey: ["marqueeAdmin"] });
    queryClient.invalidateQueries({ queryKey: ["marquee"] });
  };

  const saveMutation = useMutation({
    mutationFn: async (payload: any) => {
      if (form.id) return marqueeApi.adminUpdate(form.id, payload);
      return marqueeApi.adminCreate(payload);
    },
    onSuccess: () => {
      invalidateMarquee();
      setDialogOpen(false);
      setForm(EMPTY_FORM);
      setFormError("");
      toast({
        title: form.id ? "Announcement updated" : "Announcement published",
        description: "The workspace ticker has been refreshed.",
        variant: "success",
      });
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.message || "Failed to save the announcement.");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      marqueeApi.adminUpdate(id, { enabled }),
    onSuccess: () => invalidateMarquee(),
    onError: (err: any) => {
      toast({
        title: "Could not update the announcement",
        description: err?.response?.data?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => marqueeApi.adminDelete(id),
    onSuccess: () => {
      invalidateMarquee();
      toast({ title: "Announcement deleted", variant: "success" });
    },
    onError: (err: any) => {
      toast({
        title: "Could not delete the announcement",
        description: err?.response?.data?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormError("");
    setDialogOpen(true);
  };

  const openEdit = (row: MarqueeItem) => {
    setForm({
      id: row.id,
      text: row.text || "",
      tone: row.tone || "info",
      url: row.url || "",
      startsAt: toLocalInput(row.startsAt),
      endsAt: toLocalInput(row.endsAt),
      branchIds: Array.isArray(row.branchIds) ? row.branchIds : [],
      departmentIds: Array.isArray(row.departmentIds) ? row.departmentIds : [],
      roleNames: Array.isArray(row.roleNames) ? row.roleNames : [],
    });
    setFormError("");
    setDialogOpen(true);
  };

  const handleSave = () => {
    setFormError("");
    if (!form.text.trim()) {
      setFormError("Announcement text is required.");
      return;
    }
    const toIso = (v: string) => {
      if (!v) return null;
      const d = new Date(v);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };
    saveMutation.mutate({
      text: form.text.trim(),
      tone: form.tone,
      url: form.url.trim() || null,
      startsAt: toIso(form.startsAt),
      endsAt: toIso(form.endsAt),
      // Empty selection = All (undefined / null reads as "everyone")
      branchIds: form.branchIds.length > 0 ? form.branchIds : null,
      departmentIds: form.departmentIds.length > 0 ? form.departmentIds : null,
      roleNames: form.roleNames.length > 0 ? form.roleNames : null,
    });
  };

  const renderRow = (row: MarqueeItem, platform: boolean) => {
    const enabled = row.enabled !== false;
    const sched = scheduleLabel(row);
    return (
      <li
        key={row.id}
        className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:gap-3"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip tone={toneChip(row.tone)}>{row.tone || "info"}</StatusChip>
            {platform && (
              <StatusChip tone="violet">
                <Globe className="h-3 w-3" /> Platform
              </StatusChip>
            )}
            <span
              className={`text-sm font-medium leading-snug ${enabled ? "text-slate-800" : "text-slate-400 line-through"}`}
            >
              {row.text}
            </span>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
            <span>
              {platform ? "All organisations, above every workspace" : audienceLabel(row)}
            </span>
            {sched && <span>{sched}</span>}
            {row.url && (
              <a
                href={row.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-600 hover:underline"
              >
                {row.url}
              </a>
            )}
          </p>
        </div>

        {platform ? (
          <span className="shrink-0 self-start text-[11px] font-semibold uppercase tracking-wide text-slate-400 sm:self-center">
            Read-only
          </span>
        ) : (
          <div className="flex shrink-0 items-center gap-2.5 sm:self-center">
            {/* Enabled toggle — the "off" switch for org / branch targeting */}
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Switch
                checked={enabled}
                disabled={toggleMutation.isPending}
                onCheckedChange={(next: boolean) =>
                  toggleMutation.mutate({ id: row.id, enabled: next })
                }
                aria-label={`Turn ${enabled ? "off" : "on"} announcement`}
              />
              {enabled ? "On" : "Off"}
            </label>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => openEdit(row)}
              title="Edit announcement"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="sr-only">Edit</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (window.confirm("Delete this announcement from the ticker?")) {
                  deleteMutation.mutate(row.id);
                }
              }}
              title="Delete announcement"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="sr-only">Delete</span>
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <SectionCard
      title="Marquee / Announcements ticker"
      subtitle="Rolling announcements shown above every workspace page"
      icon={Megaphone}
      actions={
        <Button size="sm" onClick={openCreate} className={btn.primary}>
          <Plus className="h-4 w-4" /> New announcement
        </Button>
      }
    >
      <div className="space-y-4">
        {/* ORG ROWS */}
        {isLoading ? (
          <p className="flex items-center gap-2 py-6 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading announcements…
          </p>
        ) : orgRows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-sm text-slate-400">
            No announcements yet — create one and it will scroll above every
            workspace page for the audience you pick.
          </p>
        ) : (
          <ul className="space-y-2">{orgRows.map((row) => renderRow(row, false))}</ul>
        )}

        {/* PLATFORM ROWS (read-only) */}
        {platformRows.length > 0 && (
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <Globe className="h-3.5 w-3.5 text-violet-500" />
              Platform-wide (set by GlobizHR — read-only)
            </p>
            <ul className="space-y-2">
              {platformRows.map((row) => renderRow(row, true))}
            </ul>
          </div>
        )}

        {/* CREATE / EDIT DIALOG */}
        <Dialog open={dialogOpen} onOpenChange={(o) => !o && setDialogOpen(false)}>
          <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-indigo-600" />
                {form.id ? "Edit announcement" : "New announcement"}
              </DialogTitle>
              <DialogDescription>
                Scrolls above the workspace pages of the audience you pick.
                Leave the schedule empty to run it indefinitely.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600">
                  Text <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={2}
                  value={form.text}
                  onChange={(e) => setForm({ ...form, text: e.target.value })}
                  placeholder="e.g. Payroll for March closes on the 25th — submit expenses by Friday."
                  className="w-full rounded-lg border border-input bg-background p-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">Tone</label>
                  <select
                    value={form.tone}
                    onChange={(e) => setForm({ ...form, tone: e.target.value })}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    {TONE_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">
                    Link (optional)
                  </label>
                  <Input
                    type="url"
                    value={form.url}
                    onChange={(e) => setForm({ ...form, url: e.target.value })}
                    placeholder="https://…"
                    className="h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">
                    Starts at (optional)
                  </label>
                  <Input
                    type="datetime-local"
                    value={form.startsAt}
                    onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">
                    Ends at (optional)
                  </label>
                  <Input
                    type="datetime-local"
                    value={form.endsAt}
                    onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                    className="h-9"
                  />
                </div>
              </div>

              {/* AUDIENCE — "All" default; branch / department / role targeting */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <Users className="h-3.5 w-3.5 text-slate-400" /> Audience
                </p>
                <AudiencePicker
                  icon={Building2}
                  label="Branches"
                  options={branches.map((b: any) => ({ id: b.id, name: b.name }))}
                  selected={form.branchIds}
                  onChange={(next) => setForm({ ...form, branchIds: next })}
                />
                <AudiencePicker
                  icon={Network}
                  label="Departments"
                  options={departments.map((d: any) => ({ id: d.id, name: d.name }))}
                  selected={form.departmentIds}
                  onChange={(next) => setForm({ ...form, departmentIds: next })}
                />
                <AudiencePicker
                  icon={ShieldCheck}
                  label="Roles"
                  options={roles.map((r: any) => ({ id: r.name, name: r.name }))}
                  selected={form.roleNames}
                  onChange={(next) => setForm({ ...form, roleNames: next })}
                />
              </div>

              {formError && <p className="text-xs text-rose-600">{formError}</p>}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleSave}
                disabled={saveMutation.isPending}
                className={btn.primary}
              >
                {saveMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : form.id ? (
                  "Save changes"
                ) : (
                  "Publish"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </SectionCard>
  );
}

export default MarqueeAdminSection;
