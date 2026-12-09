"use client";

/**
 * v3.19.0 — Platform Admin · Legal Pages editor (superadmin side of the
 * public legal viewer at /legal).
 *
 * Public reader side (no auth): /legal and /legal/[slug].
 *
 * Endpoints (backend ships in parallel — failures degrade gracefully):
 *   GET    /platform/legal
 *   POST   /platform/legal            { slug, title, content, published }
 *   PATCH  /platform/legal/:id
 *   DELETE /platform/legal/:id
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  legalApi,
  type LegalPlatformPage,
  type LegalUpsertPayload,
} from "@/lib/api";
import LegalDoc from "@/components/legal/LegalDoc";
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
  Scale,
  Plus,
  Pencil,
  Trash2,
  Eye,
  Loader2,
  Globe,
  AlertCircle,
  ExternalLink,
} from "lucide-react";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const fmtDate = (v?: string | null) =>
  v && !isNaN(new Date(v).getTime())
    ? new Date(v).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

const fmtVersion = (v?: number | string | null) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? `v${n}` : "—";
};

interface LegalForm {
  id: string; // "" = create
  slug: string;
  slugTouched: boolean; // stop auto-slugifying once the admin edits the slug
  title: string;
  content: string;
  published: boolean;
}

const EMPTY_FORM: LegalForm = {
  id: "",
  slug: "",
  slugTouched: false,
  title: "",
  content: "",
  published: true,
};

export default function PlatformLegalPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<LegalForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [viewing, setViewing] = useState<LegalPlatformPage | null>(null);

  // All legal pages (published + drafts) — normalize array | { items } shapes
  const { data, isLoading, isError } = useQuery({
    queryKey: ["platformLegal"],
    queryFn: legalApi.platformList,
    staleTime: 30 * 1000,
    retry: false,
  });

  const rows: LegalPlatformPage[] = useMemo(
    () => (Array.isArray(data) ? data : []),
    [data]
  );

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["platformLegal"] });

  const saveMutation = useMutation({
    mutationFn: async (payload: LegalUpsertPayload) => {
      if (form.id) return legalApi.platformPatch(form.id, payload);
      return legalApi.platformUpsert(payload);
    },
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      setForm(EMPTY_FORM);
      setFormError("");
    },
    onError: (err: any) => {
      setFormError(
        err?.response?.data?.message || "Failed to save the legal page."
      );
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ row, published }: { row: LegalPlatformPage; published: boolean }) => {
      if (row.id) return legalApi.platformPatch(row.id, { published });
      // Defensive: rows without an id fall back to the upsert-by-slug contract
      return legalApi.platformUpsert({
        slug: row.slug,
        title: row.title,
        content: row.content || "",
        published,
      });
    },
    onSuccess: invalidate,
    onError: (err: any) => {
      window.alert(
        err?.response?.data?.message || "Failed to update the published state."
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => legalApi.platformDelete(id),
    onSuccess: invalidate,
    onError: (err: any) => {
      window.alert(
        err?.response?.data?.message || "Failed to delete the legal page."
      );
    },
  });

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormError("");
    setDialogOpen(true);
  };

  const openEdit = (row: LegalPlatformPage) => {
    setForm({
      id: row.id || "",
      slug: row.slug || "",
      slugTouched: true,
      title: row.title || "",
      content: row.content || "",
      published: row.published !== false,
    });
    setFormError("");
    setDialogOpen(true);
  };

  const handleSave = () => {
    setFormError("");
    const slug = slugify(form.slug || form.title);
    if (!form.title.trim()) {
      setFormError("Title is required.");
      return;
    }
    if (!slug) {
      setFormError("Slug is required (e.g. terms-of-service).");
      return;
    }
    if (!SLUG_RE.test(slug)) {
      setFormError("Slug may only contain lowercase letters, numbers and hyphens.");
      return;
    }
    if (!form.content.trim()) {
      setFormError("Content is required.");
      return;
    }
    saveMutation.mutate({
      slug,
      title: form.title.trim(),
      content: form.content,
      published: form.published,
    });
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-6">
      <PageHeader
        icon={Scale}
        title="Legal Pages"
        description="Public Terms of Service, Privacy Policy, Refund Policy and similar documents shown at /legal"
        badge={
          <StatusChip tone="violet">
            <Globe className="h-3 w-3" /> Public viewer
          </StatusChip>
        }
        actions={
          <Button onClick={openCreate} className={btn.primary}>
            <Plus className="h-4 w-4" /> New legal page
          </Button>
        }
      />

      <SectionCard
        title="All legal documents"
        subtitle="Published pages appear instantly on the public /legal index — drafts stay internal"
        icon={Scale}
        actions={
          <span className="text-xs text-slate-400">
            {rows.length} page{rows.length === 1 ? "" : "s"}
          </span>
        }
        bodyClassName="p-0"
      >
        {isError ? (
          <div className="flex items-center gap-2 px-4 py-8 text-sm text-slate-400">
            <AlertCircle className="h-4 w-4" />
            The legal pages service is not available right now — try again later.
          </div>
        ) : isLoading ? (
          <div className="flex items-center gap-2 px-4 py-8 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading legal pages…
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-400">
            No legal pages yet — create “Terms of Service”, “Privacy Policy” or
            “Refund Policy” and they render at /legal/&lt;slug&gt;.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((row) => {
              const published = row.published !== false;
              return (
                <li
                  key={row.id || row.slug}
                  className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-semibold leading-snug ${published ? "text-slate-800" : "text-slate-400"}`}
                      >
                        {row.title}
                      </span>
                      <StatusChip tone="neutral">{fmtVersion(row.version)}</StatusChip>
                      <StatusChip tone={published ? "success" : "warning"}>
                        {published ? "Published" : "Draft"}
                      </StatusChip>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                      <code className="rounded bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                        /legal/{row.slug}
                      </code>
                      <span>Updated {fmtDate(row.updatedAt)}</span>
                      {published && (
                        <a
                          href={`/legal/${row.slug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" /> View public page
                        </a>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5 sm:self-center">
                    {/* Published toggle — drafts are hidden from every public viewer */}
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                      <Switch
                        checked={published}
                        disabled={toggleMutation.isPending}
                        onCheckedChange={(next: boolean) =>
                          toggleMutation.mutate({ row, published: next })
                        }
                        aria-label={`Turn ${published ? "off" : "on"} publication of ${row.title}`}
                      />
                      {published ? "Live" : "Draft"}
                    </label>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => setViewing(row)}
                      title="Preview content"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span className="sr-only">Preview</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => openEdit(row)}
                      title="Edit legal page"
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
                            `Delete “${row.title}”? It will disappear from the public /legal index immediately.`,
                          )
                        ) {
                          if (row.id) {
                            deleteMutation.mutate(row.id);
                          } else {
                            window.alert(
                              "This row has no id — it cannot be deleted right now.",
                            );
                          }
                        }
                      }}
                      title="Delete legal page"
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
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-indigo-600" />
              {form.id ? "Edit legal page" : "New legal page"}
            </DialogTitle>
            <DialogDescription>
              Simple markdown is supported — “# ” / “## ” become headings, “- ”
              becomes a list item, blank lines split paragraphs. Published pages
              are readable by anyone at /legal/&lt;slug&gt; without signing in.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600">
                  Title <span className="text-rose-500">*</span>
                </label>
                <Input
                  value={form.title}
                  onChange={(e) => {
                    const title = e.target.value;
                    setForm((f) => ({
                      ...f,
                      title,
                      slug: f.id || f.slugTouched ? f.slug : slugify(title),
                    }));
                  }}
                  placeholder="Terms of Service"
                  className="h-9"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600">
                  Slug <span className="text-rose-500">*</span>
                </label>
                <Input
                  value={form.slug}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      slug: e.target.value,
                      slugTouched: true,
                    }))
                  }
                  placeholder="terms-of-service"
                  className="h-9 font-mono text-xs"
                />
                <p className="text-[11px] text-slate-400">
                  Lowercase letters, numbers and hyphens — auto-suggested from
                  the title. Public URL: /legal/&lt;slug&gt;
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">
                Content <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={14}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder={"# Terms of Service\n\nIntro paragraph…\n\n## 1. Acceptance\n\n- First point\n- Second point"}
                className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary"
                spellCheck={false}
              />
              <p className="text-[11px] text-slate-400">
                {form.content.length} characters
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <Switch
                checked={form.published}
                onCheckedChange={(next: boolean) =>
                  setForm({ ...form, published: next })
                }
                aria-label="Publish this legal page"
              />
              {form.published
                ? "Published — visible on the public /legal index"
                : "Draft — hidden from the public viewer"}
            </label>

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
                "Create legal page"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* VIEW (READER PREVIEW) DIALOG — same renderer as the public page */}
      <Dialog open={Boolean(viewing)} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pr-6">
              {viewing?.title}
              <StatusChip tone="neutral">{fmtVersion(viewing?.version)}</StatusChip>
              <StatusChip tone={viewing?.published !== false ? "success" : "warning"}>
                {viewing?.published !== false ? "Published" : "Draft"}
              </StatusChip>
            </DialogTitle>
            <DialogDescription>
              Reader preview — exactly what visitors see at /legal/{viewing?.slug}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-slate-100 bg-white p-4 sm:p-6">
            <LegalDoc content={viewing?.content || ""} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewing(null)}>
              Close
            </Button>
            {viewing?.published !== false && viewing?.slug && (
              <Button
                variant="outline"
                onClick={() =>
                  window.open(`/legal/${viewing.slug}`, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open public page
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
