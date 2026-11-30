"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Save,
  Loader2,
  RefreshCw,
  Globe,
  FileText,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Pencil,
} from "lucide-react";
import { platformApi } from "@/lib/platform-api";
import Markdown from "@/components/cms/Markdown";

/**
 * Super-admin Custom Pages editor: publish fully editable pages (privacy
 * policy, terms, contact, anything) with custom slugs, stored in the DB and
 * rendered publicly at /[slug] with per-page SEO.
 */

interface CmsPage {
  id: string;
  slug: string;
  title: string;
  content: string;
  status: string;
  showInFooter: boolean;
  sortOrder: number;
  seoTitle: string | null;
  seoDescription: string | null;
  seoKeywords: string | null;
  ogImage: string | null;
  updatedAt: string;
}

const inputCls =
  "w-full px-3 py-2 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40";
const labelCls = "block text-xs font-semibold text-muted-foreground mb-1.5";
const btnPrimary =
  "inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-60 transition-colors";
const btnGhost =
  "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors";

const BLANK: Partial<CmsPage> = {
  slug: "",
  title: "New Page",
  content: "## Heading\nStart writing your page content (markdown).",
  status: "DRAFT",
  showInFooter: false,
  sortOrder: 100,
};

export default function CmsPagesEditorPage() {
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [selected, setSelected] = useState<Partial<CmsPage> | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const fetchPages = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await platformApi.get("/platform/cms/pages");
      setPages(res.data);
      setSaveMsg(null);
    } catch (err: any) {
      setSaveMsg({
        ok: false,
        text: err?.response?.data?.message || "Failed to load pages. Super Admin access is required.",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPages();
  }, [fetchPages]);

  const openPage = (p: CmsPage) => {
    setSelected(structuredClone(p));
    setIsNew(false);
    setShowPreview(false);
    setSaveMsg(null);
  };

  const openNew = () => {
    setSelected(structuredClone(BLANK));
    setIsNew(true);
    setShowPreview(false);
    setSaveMsg(null);
  };

  const setField = (key: keyof CmsPage, value: any) => {
    setSelected((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const save = async () => {
    if (!selected) return;
    setIsSaving(true);
    setSaveMsg(null);
    try {
      if (isNew) {
        const res = await platformApi.post("/platform/cms/pages", selected);
        setPages((prev) => [...prev, res.data]);
        setSelected(res.data);
        setIsNew(false);
      } else {
        const res = await platformApi.put(`/platform/cms/pages/${selected.id}`, selected);
        setPages((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
        setSelected(res.data);
      }
      setSaveMsg({
        ok: true,
        text:
          selected.status === "PUBLISHED"
            ? `Saved & published — live at /${selected.slug}`
            : "Saved as draft.",
      });
    } catch (err: any) {
      setSaveMsg({
        ok: false,
        text: err?.response?.data?.message || "Failed to save page.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const remove = async (p: CmsPage) => {
    if (!confirm(`Delete page "${p.title}" (/${p.slug})? This cannot be undone.`)) return;
    try {
      await platformApi.delete(`/platform/cms/pages/${p.id}`);
      setPages((prev) => prev.filter((x) => x.id !== p.id));
      if (selected?.id === p.id) setSelected(null);
      setSaveMsg({ ok: true, text: `Deleted /${p.slug}.` });
    } catch (err: any) {
      setSaveMsg({ ok: false, text: err?.response?.data?.message || "Failed to delete." });
    }
  };

  const sortedPages = useMemo(
    () => [...pages].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [pages]
  );

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <FileText className="w-6 h-6 text-primary" /> Custom Pages
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Publish fully editable pages with custom slugs — privacy policy, terms, contact pages
            and anything you create. Content is stored in the database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className={btnGhost} onClick={fetchPages} disabled={isLoading}>
            <RefreshCw className={"w-3.5 h-3.5" + (isLoading ? " animate-spin" : "")} /> Reload
          </button>
          <button className={btnPrimary} onClick={openNew}>
            <Plus className="w-4 h-4" /> New page
          </button>
        </div>
      </div>

      {saveMsg ? (
        <div
          className={
            "flex items-center gap-2 text-sm px-4 py-3 rounded-xl border " +
            (saveMsg.ok
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
              : "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400")
          }
        >
          {saveMsg.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {saveMsg.text}
        </div>
      ) : null}

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Page list */}
        <div className="space-y-2">
          {isLoading && pages.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading…
            </div>
          ) : (
            sortedPages.map((p) => (
              <div
                key={p.id}
                className={
                  "rounded-xl border p-3 cursor-pointer transition-colors " +
                  (selected?.id === p.id && !isNew
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:border-primary/40")
                }
                onClick={() => openPage(p)}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-foreground truncate">{p.title}</p>
                    <p className="text-xs text-muted-foreground font-mono truncate">/{p.slug}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={
                        "text-[10px] font-bold px-2 py-0.5 rounded-full " +
                        (p.status === "PUBLISHED"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : "bg-muted text-muted-foreground")
                      }
                    >
                      {p.status}
                    </span>
                    <div className="flex gap-1">
                      <a
                        href={`/${p.slug}`}
                        target="_blank"
                        className="text-muted-foreground hover:text-primary"
                        onClick={(e) => e.stopPropagation()}
                        title="View public page"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        className="text-muted-foreground hover:text-red-400"
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(p);
                        }}
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Editor */}
        <div className="lg:col-span-2">
          {selected ? (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-foreground flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-primary" />
                  {isNew ? "Create page" : `Edit /${selected.slug}`}
                </h3>
                <div className="flex gap-2">
                  {selected.slug ? (
                    <a href={`/${selected.slug}`} target="_blank" className={btnGhost}>
                      <ExternalLink className="w-3.5 h-3.5" /> View
                    </a>
                  ) : null}
                  <button className={btnPrimary} onClick={save} disabled={isSaving}>
                    {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Save
                  </button>
                </div>
              </div>

              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Title</label>
                  <input
                    className={inputCls}
                    value={selected.title ?? ""}
                    onChange={(e) => setField("title", e.target.value)}
                  />
                </div>
                <div>
                  <label className={labelCls}>Slug (public URL: /slug)</label>
                  <input
                    className={inputCls + " font-mono text-xs"}
                    value={selected.slug ?? ""}
                    placeholder="privacy-policy"
                    onChange={(e) => setField("slug", e.target.value)}
                  />
                </div>
                <div>
                  <label className={labelCls}>Status</label>
                  <select
                    className={inputCls}
                    value={selected.status ?? "DRAFT"}
                    onChange={(e) => setField("status", e.target.value)}
                  >
                    <option value="DRAFT">DRAFT (hidden)</option>
                    <option value="PUBLISHED">PUBLISHED (live)</option>
                  </select>
                </div>
              </div>

              <div className="grid md:grid-cols-3 gap-4 items-end">
                <label className="flex items-center gap-2 text-sm text-muted-foreground pb-2">
                  <input
                    type="checkbox"
                    checked={!!selected.showInFooter}
                    onChange={(e) => setField("showInFooter", e.target.checked)}
                  />
                  Show in footer quick links
                </label>
                <div>
                  <label className={labelCls}>Sort order</label>
                  <input
                    type="number"
                    className={inputCls}
                    value={selected.sortOrder ?? 100}
                    onChange={(e) => setField("sortOrder", Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className={labelCls}>OG image</label>
                  <input
                    className={inputCls}
                    value={selected.ogImage ?? ""}
                    placeholder="/globizhr-logo.png"
                    onChange={(e) => setField("ogImage", e.target.value)}
                  />
                </div>
              </div>

              <div className="border-t border-border pt-4">
                <div className="flex items-center justify-between mb-2">
                  <label className={labelCls + " mb-0"}>Content (markdown)</label>
                  <button className={btnGhost} onClick={() => setShowPreview((p) => !p)}>
                    {showPreview ? "Edit" : "Preview"}
                  </button>
                </div>
                {showPreview ? (
                  <div className="rounded-lg border border-border bg-slate-950/95 p-6 max-h-[480px] overflow-y-auto">
                    <div className="max-w-3xl space-y-4 text-sm text-slate-300">
                      <Markdown content={selected.content ?? ""} />
                    </div>
                  </div>
                ) : (
                  <textarea
                    className={inputCls + " font-mono text-xs resize-y"}
                    rows={16}
                    value={selected.content ?? ""}
                    onChange={(e) => setField("content", e.target.value)}
                  />
                )}
              </div>

              <div className="border-t border-border pt-4 grid md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>SEO title</label>
                  <input
                    className={inputCls}
                    value={selected.seoTitle ?? ""}
                    onChange={(e) => setField("seoTitle", e.target.value)}
                  />
                </div>
                <div>
                  <label className={labelCls}>SEO keywords (comma separated)</label>
                  <input
                    className={inputCls}
                    value={selected.seoKeywords ?? ""}
                    onChange={(e) => setField("seoKeywords", e.target.value)}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className={labelCls}>SEO description</label>
                  <textarea
                    className={inputCls + " resize-y"}
                    rows={2}
                    value={selected.seoDescription ?? ""}
                    onChange={(e) => setField("seoDescription", e.target.value)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
              <Globe className="w-8 h-8 opacity-40" />
              <p className="text-sm">Select a page from the list or create a new one.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
