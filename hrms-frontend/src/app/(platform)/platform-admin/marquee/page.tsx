"use client";

/**
 * v3.16.0 — Platform Admin · Marquee Ticker (superadmin side of the Marquee
 * system UI).
 *
 * Runs for ALL organisations, above every workspace. Platform-wide rows are
 * the read-only "Platform" section inside each tenant's settings page.
 *
 * Endpoints (backend ships in parallel — failures degrade gracefully):
 *   GET    /platform/marquee
 *   POST   /platform/marquee            { text, tone?, url?, startsAt?, endsAt? }
 *   PATCH  /platform/marquee/:id
 *   DELETE /platform/marquee/:id
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  platformMarqueeApi,
  type MarqueeItem,
  type MarqueePlatformPayload,
} from "@/lib/api";
import { PageHeader, SectionCard, btn, StatusChip } from "@/components/ui/kit";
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
import {
  Megaphone,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Globe,
  AlertCircle,
} from "lucide-react";

const TONE_OPTIONS = [
  { value: "info", label: "Info", chip: "info" },
  { value: "success", label: "Success", chip: "success" },
  { value: "warning", label: "Warning", chip: "warning" },
];

const toneChip = (tone?: string) =>
  TONE_OPTIONS.find((t) => t.value === tone)?.chip || "info";

const fmtWindow = (row: MarqueeItem) => {
  const f = (v?: string | null) =>
    v && !isNaN(new Date(v).getTime())
      ? new Date(v).toLocaleString("en-IN", {
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })
      : null;
  const from = f(row.startsAt);
  const to = f(row.endsAt);
  if (!from && !to) return "Runs always";
  return `Runs ${from || "now"} → ${to || "no end"}`;
};

const toLocalInput = (v?: string | null) => {
  if (!v || isNaN(new Date(v).getTime())) return "";
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

interface PlatformMarqueeForm {
  id: string; // "" = create
  text: string;
  tone: string;
  url: string;
  startsAt: string;
  endsAt: string;
}

const EMPTY_FORM: PlatformMarqueeForm = {
  id: "",
  text: "",
  tone: "info",
  url: "",
  startsAt: "",
  endsAt: "",
};

export default function PlatformMarqueePage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<PlatformMarqueeForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");

  // Platform-wide marquee rows — normalize array | { items } shapes
  const { data, isLoading, isError } = useQuery({
    queryKey: ["platformMarquee"],
    queryFn: platformMarqueeApi.list,
    staleTime: 30 * 1000,
    retry: false,
  });

  const rows: MarqueeItem[] = useMemo(() => {
    const d: any = data;
    if (Array.isArray(d)) return d;
    return Array.isArray(d?.items) ? d.items : [];
  }, [data]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["platformMarquee"] });

  const saveMutation = useMutation({
    mutationFn: async (payload: MarqueePlatformPayload) => {
      if (form.id) return platformMarqueeApi.update(form.id, payload);
      return platformMarqueeApi.create(payload);
    },
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      setForm(EMPTY_FORM);
      setFormError("");
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.message || "Failed to save the marquee.");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      platformMarqueeApi.update(id, { enabled }),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => platformMarqueeApi.delete(id),
    onSuccess: invalidate,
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
    });
    setFormError("");
    setDialogOpen(true);
  };

  const handleSave = () => {
    setFormError("");
    if (!form.text.trim()) {
      setFormError("Text is required.");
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
    });
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-6">
      <PageHeader
        icon={Megaphone}
        title="Marquee Ticker"
        description="Runs for ALL organisations, above every workspace"
        badge={
          <StatusChip tone="violet">
            <Globe className="h-3 w-3" /> Platform-wide
          </StatusChip>
        }
        actions={
          <Button onClick={openCreate} className={btn.primary}>
            <Plus className="h-4 w-4" /> New platform marquee
          </Button>
        }
      />

      <SectionCard
        title="Platform-wide marquees"
        subtitle="Every row scrolls above the workspace pages of all tenant organisations"
        icon={Globe}
        actions={
          <span className="text-xs text-slate-400">{rows.length} row{rows.length === 1 ? "" : "s"}</span>
        }
        bodyClassName="p-0"
      >
        {isError ? (
          <div className="flex items-center gap-2 px-4 py-8 text-sm text-slate-400">
            <AlertCircle className="h-4 w-4" />
            The marquee service is not available right now — try again later.
          </div>
        ) : isLoading ? (
          <div className="flex items-center gap-2 px-4 py-8 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading marquees…
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-400">
            No platform marquees yet — create one and it appears above every
            organisation&apos;s workspace instantly.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((row) => {
              const enabled = row.enabled !== false;
              return (
                <li
                  key={row.id}
                  className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip tone={toneChip(row.tone)}>{row.tone || "info"}</StatusChip>
                      <span
                        className={`text-sm font-medium leading-snug ${enabled ? "text-slate-800" : "text-slate-400 line-through"}`}
                      >
                        {row.text}
                      </span>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                      <span>{fmtWindow(row)}</span>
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

                  <div className="flex shrink-0 items-center gap-2.5 sm:self-center">
                    {/* Enabled toggle — off rows never reach any organisation */}
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                      <Switch
                        checked={enabled}
                        disabled={toggleMutation.isPending}
                        onCheckedChange={(next: boolean) =>
                          toggleMutation.mutate({ id: row.id, enabled: next })
                        }
                        aria-label={`Turn ${enabled ? "off" : "on"} platform marquee`}
                      />
                      {enabled ? "On" : "Off"}
                    </label>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => openEdit(row)}
                      title="Edit marquee"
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
                        if (
                          window.confirm(
                            "Remove this marquee from ALL organisations' workspaces?",
                          )
                        ) {
                          deleteMutation.mutate(row.id);
                        }
                      }}
                      title="Delete marquee"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="sr-only">Delete</span>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {/* CREATE / EDIT DIALOG */}
      <Dialog open={dialogOpen} onOpenChange={(o) => !o && setDialogOpen(false)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-indigo-600" />
              {form.id ? "Edit platform marquee" : "New platform marquee"}
            </DialogTitle>
            <DialogDescription>
              Runs for ALL organisations, above every workspace. Leave the
              schedule empty to run it indefinitely.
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
                placeholder="e.g. Scheduled maintenance this Sunday 02:00–03:00 IST."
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

            {formError && <p className="text-xs text-rose-600">{formError}</p>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saveMutation.isPending} className={btn.primary}>
              {saveMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : form.id ? (
                "Save changes"
              ) : (
                "Publish to all organisations"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
