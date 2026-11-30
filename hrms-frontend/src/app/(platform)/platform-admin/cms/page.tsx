"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Save,
  Loader2,
  RefreshCw,
  Globe,
  PanelTop,
  LayoutTemplate,
  Columns3,
  SearchCheck,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Upload,
} from "lucide-react";
import { platformApi } from "@/lib/platform-api";
import { SiteConfig, SiteSection } from "@/lib/cms-types";

/**
 * Super-admin Landing Content Editor.
 * Everything on the public marketing site is editable here and saved to the
 * CMS (SiteContent singleton) — header menus, hero copy, section order,
 * visibility and copy, footer columns/socials/contact, and page SEO.
 */

type TabKey = "brand" | "header" | "hero" | "sections" | "app" | "footer" | "seo";

const TABS: { key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "brand", label: "Brand & Logos", icon: Globe },
  { key: "header", label: "Header Menu", icon: PanelTop },
  { key: "hero", label: "Hero", icon: PanelTop },
  { key: "sections", label: "Sections", icon: LayoutTemplate },
  { key: "app", label: "Mobile App", icon: Smartphone },
  { key: "footer", label: "Footer & Contact", icon: Columns3 },
  { key: "seo", label: "SEO", icon: SearchCheck },
];

const inputCls =
  "w-full px-3 py-2 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40";
const labelCls = "block text-xs font-semibold text-muted-foreground mb-1.5";
const cardCls = "rounded-2xl border border-border bg-card p-5 space-y-4";
const btnPrimary =
  "inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-60 transition-colors";
const btnGhost =
  "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors";

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <input
        className={inputCls}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Area({
  label,
  value,
  onChange,
  rows = 3,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  hint?: string;
}) {
  return (
    <div>
      <label className={labelCls}>
        {label}
        {hint ? <span className="font-normal opacity-70"> — {hint}</span> : null}
      </label>
      <textarea
        className={inputCls + " resize-y"}
        rows={rows}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/**
 * v3.8: one branding-asset row (preview + URL field + upload + reset).
 * Defined at module scope so the URL input keeps focus while typing.
 */
function BrandingAssetRow({
  label,
  hint,
  value,
  inputId,
  onChange,
  onUpload,
}: {
  label: string;
  hint: string;
  value: string;
  inputId: string;
  onChange: (v: string) => void;
  onUpload: (inputId: string, apply: (url: string) => void) => Promise<void>;
}) {
  return (
    <div className="rounded-xl border border-border p-4 space-y-3">
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-lg bg-muted/60 border border-border flex items-center justify-center overflow-hidden shrink-0">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt={label} className="max-w-full max-h-full object-contain" />
          ) : (
            <span className="text-[10px] text-muted-foreground">empty</span>
          )}
        </div>
        <div className="flex-1">
          <Field label={label} value={value} onChange={onChange} placeholder="/uploads/branding/… or https://…" />
          <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="file"
          id={inputId}
          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/gif"
          className="hidden"
          onChange={() => onUpload(inputId, onChange)}
        />
        <button
          type="button"
          className={btnGhost}
          onClick={() => document.getElementById(inputId)?.click()}
        >
          <Upload className="w-3.5 h-3.5" /> Upload image
        </button>
        {value ? (
          <button type="button" className={btnGhost + " text-red-400 hover:text-red-300"} onClick={() => onChange("")}>
            <Trash2 className="w-3.5 h-3.5" /> Use default
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default function LandingContentEditorPage() {
  const [tab, setTab] = useState<TabKey>("brand");
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sectionsJson, setSectionsJson] = useState<Record<string, string>>({});
  const [sectionsJsonOpen, setSectionsJsonOpen] = useState<Record<string, boolean>>({});

  const fetchConfig = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await platformApi.get("/platform/cms/site");
      setConfig(res.data.config);
      setSaveMsg(null);
    } catch (err: any) {
      setSaveMsg({
        ok: false,
        text: err?.response?.data?.message || "Failed to load site content. Super Admin access is required.",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const patch = (fn: (draft: SiteConfig) => SiteConfig) => {
    setConfig((prev) => (prev ? fn(structuredClone(prev)) : prev));
  };

  const save = async () => {
    if (!config) return;
    setIsSaving(true);
    setSaveMsg(null);
    try {
      const res = await platformApi.put("/platform/cms/site", { patch: config });
      setConfig(res.data.config);
      setSaveMsg({ ok: true, text: "Site content saved — the landing page updates instantly." });
    } catch (err: any) {
      setSaveMsg({
        ok: false,
        text: err?.response?.data?.message || "Failed to save site content.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  // ---------- section helpers ----------
  const moveSection = (id: string, dir: -1 | 1) => {
    patch((draft) => {
      const arr = draft.sections;
      const idx = arr.findIndex((s) => s.id === id);
      const next = idx + dir;
      if (idx >= 0 && next >= 0 && next < arr.length) {
        [arr[idx], arr[next]] = [arr[next], arr[idx]];
      }
      return draft;
    });
  };

  const toggleSectionVisible = (id: string) => {
    patch((draft) => {
      const s = draft.sections.find((x) => x.id === id);
      if (s) s.visible = s.visible === false ? true : false;
      return draft;
    });
  };

  const addSection = () => {
    patch((draft) => {
      const id = `sec-custom-${Date.now().toString(36)}`;
      draft.sections.push({
        id,
        type: "custom",
        visible: true,
        data: {
          badge: "NEW SECTION",
          title: "Custom section title",
          body: "## Heading\nParagraph text — supports **bold**, *italic*, [links](https://example.com), lists and more.",
        },
      } as unknown as SiteSection);
      return draft;
    });
  };

  const removeSection = (id: string) => {
    patch((draft) => {
      draft.sections = draft.sections.filter((s) => s.id !== id);
      return draft;
    });
  };

  const updateSectionData = (id: string, key: string, value: any) => {
    patch((draft) => {
      const s = draft.sections.find((x) => x.id === id);
      if (!s) return draft;
      s.data = { ...(s.data || {}), [key]: value };
      return draft;
    });
  };

  const applySectionJson = (id: string, raw: string) => {
    try {
      const parsed = JSON.parse(raw || "{}");
      patch((draft) => {
        const s = draft.sections.find((x) => x.id === id);
        if (s) s.data = parsed;
        return draft;
      });
      setSaveMsg({ ok: true, text: "Section JSON applied — remember to Save." });
    } catch {
      setSaveMsg({ ok: false, text: "Invalid JSON — not applied." });
    }
  };

  // v3.8: upload a branding asset (login logo / sidebar logo / favicon / app
  // banner) to the backend; the returned /uploads/branding URL is written
  // into the config field via the `apply` callback.
  const uploadBranding = async (inputId: string, apply: (url: string) => void) => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await platformApi.post("/platform/cms/branding/upload", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      apply(res.data.url);
      setSaveMsg({ ok: true, text: `Image uploaded (${res.data.url}) — remember to Save.` });
      if (input) input.value = "";
    } catch (err: any) {
      setSaveMsg({
        ok: false,
        text: err?.response?.data?.message || "Upload failed — allowed: png, jpg, webp, svg, ico (max 5 MB).",
      });
    }
  };

  const footer = config?.footer;
  const contact = footer?.contact;

  const body = useMemo(() => {
    if (isLoading) {
      return (
        <div className="flex items-center justify-center py-24 text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin mr-3" /> Loading site content…
        </div>
      );
    }
    if (!config) {
      return (
        <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-3">
          <AlertTriangle className="w-8 h-8 text-amber-500" />
          <p className="text-sm">{saveMsg?.text || "Site content unavailable."}</p>
          <button className={btnPrimary} onClick={fetchConfig}>
            <RefreshCw className="w-4 h-4" /> Retry
          </button>
        </div>
      );
    }

    switch (tab) {
      case "brand":
        return (
          <div className="space-y-5">
            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Brand Identity</h3>
              <div className="grid md:grid-cols-2 gap-4">
                <Field
                  label="Brand name (light part)"
                  value={config.brand.nameLight}
                  onChange={(v) => patch((d) => ((d.brand.nameLight = v), d))}
                />
                <Field
                  label="Brand name (accent part)"
                  value={config.brand.nameAccent}
                  onChange={(v) => patch((d) => ((d.brand.nameAccent = v), d))}
                />
                <Field
                  label="Tagline"
                  value={config.brand.tagline}
                  onChange={(v) => patch((d) => ((d.brand.tagline = v), d))}
                />
                <Field
                  label="Company legal name"
                  value={config.brand.companyLegalName}
                  onChange={(v) => patch((d) => ((d.brand.companyLegalName = v), d))}
                />
              </div>
              <Area
                label="About text (footer / meta)"
                value={config.brand.aboutText}
                onChange={(v) => patch((d) => ((d.brand.aboutText = v), d))}
              />
              <Field
                label="Company website URL"
                value={config.brand.companyUrl}
                onChange={(v) => patch((d) => ((d.brand.companyUrl = v), d))}
              />
              <Field
                label="Compliance note"
                value={config.brand.complianceNote}
                onChange={(v) => patch((d) => ((d.brand.complianceNote = v), d))}
              />
            </div>

            {/* v3.8: branding assets — applied across the product */}
            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Logos & Favicon</h3>
              <p className="text-xs text-muted-foreground -mt-2">
                Upload once, applied everywhere: the login screen, the workspace sidebar, and the
                browser tab icon. Leave empty to use the built-in GlobizHR art.
              </p>
              <BrandingAssetRow
                label="Login page logo"
                hint="Shown in the card on the sign-in screen. Square-ish art works best."
                value={config.brand.loginLogoUrl ?? ""}
                inputId="branding-login-logo"
                onChange={(v) => patch((d) => ((d.brand.loginLogoUrl = v), d))}
                onUpload={uploadBranding}
              />
              <BrandingAssetRow
                label="Sidebar logo"
                hint="Shown at the top of the workspace sidebar (expanded and collapsed)."
                value={config.brand.sidebarLogoUrl ?? ""}
                inputId="branding-sidebar-logo"
                onChange={(v) => patch((d) => ((d.brand.sidebarLogoUrl = v), d))}
                onUpload={uploadBranding}
              />
              <BrandingAssetRow
                label="Favicon"
                hint="Browser tab icon — applied on the next page load after saving."
                value={config.brand.faviconUrl ?? ""}
                inputId="branding-favicon"
                onChange={(v) => patch((d) => ((d.brand.faviconUrl = v), d))}
                onUpload={uploadBranding}
              />
            </div>
          </div>
        );

      case "header":
        return (
          <div className={cardCls}>
            <h3 className="font-bold text-foreground">Header Menu Items</h3>
            <p className="text-xs text-muted-foreground -mt-2">
              Anchor links (#section), page links (/contact) or external URLs (https://…).
            </p>
            <div className="space-y-2">
              {(config.header.menuItems || []).map((m, i) => (
                <div key={m.id || i} className="flex items-center gap-2">
                  <input
                    className={inputCls + " flex-1"}
                    value={m.label}
                    placeholder="Label"
                    onChange={(e) => {
                      const v = e.target.value;
                      patch((d) => ((d.header.menuItems[i].label = v), d));
                    }}
                  />
                  <input
                    className={inputCls + " flex-1 font-mono text-xs"}
                    value={m.href}
                    placeholder="/contact or #pricing"
                    onChange={(e) => {
                      const v = e.target.value;
                      patch((d) => ((d.header.menuItems[i].href = v), d));
                    }}
                  />
                  <button
                    className={btnGhost}
                    onClick={() =>
                      patch((d) => {
                        const arr = d.header.menuItems;
                        if (i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
                        return d;
                      })
                    }
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    className={btnGhost}
                    onClick={() =>
                      patch((d) => {
                        const arr = d.header.menuItems;
                        if (i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
                        return d;
                      })
                    }
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    className={btnGhost + " text-red-400 hover:text-red-300"}
                    onClick={() =>
                      patch((d) => {
                        d.header.menuItems = d.header.menuItems.filter((_, j) => j !== i);
                        return d;
                      })
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <button
              className={btnGhost}
              onClick={() =>
                patch((d) => {
                  d.header.menuItems.push({
                    id: `m-${Date.now().toString(36)}`,
                    label: "New Item",
                    href: "#",
                  });
                  return d;
                })
              }
            >
              <Plus className="w-3.5 h-3.5" /> Add menu item
            </button>
            <hr className="border-border" />
            <div className="grid md:grid-cols-4 gap-4">
              <Field
                label="Sign In label"
                value={config.header.signInLabel}
                onChange={(v) => patch((d) => ((d.header.signInLabel = v), d))}
              />
              <Field
                label="Sign In link"
                value={config.header.signInHref}
                onChange={(v) => patch((d) => ((d.header.signInHref = v), d))}
              />
              <Field
                label="CTA label"
                value={config.header.ctaLabel}
                onChange={(v) => patch((d) => ((d.header.ctaLabel = v), d))}
              />
              <Field
                label="CTA link"
                value={config.header.ctaHref}
                onChange={(v) => patch((d) => ((d.header.ctaHref = v), d))}
              />
            </div>
          </div>
        );

      case "hero":
        return (
          <div className="space-y-5">
            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Hero Copy</h3>
              <div className="grid md:grid-cols-2 gap-4">
                <Field
                  label="Badge"
                  value={config.hero.badge}
                  onChange={(v) => patch((d) => ((d.hero.badge = v), d))}
                />
                <Field
                  label="Badge bold part"
                  value={config.hero.badgeBold}
                  onChange={(v) => patch((d) => ((d.hero.badgeBold = v), d))}
                />
              </div>
              <Field
                label="Headline (line 1)"
                value={config.hero.titleLine1}
                onChange={(v) => patch((d) => ((d.hero.titleLine1 = v), d))}
              />
              <Field
                label="Headline (highlight line)"
                value={config.hero.titleHighlight}
                onChange={(v) => patch((d) => ((d.hero.titleHighlight = v), d))}
              />
              <Area
                label="Subtitle"
                value={config.hero.subtitle}
                onChange={(v) => patch((d) => ((d.hero.subtitle = v), d))}
              />
              <div className="grid md:grid-cols-4 gap-4">
                <Field
                  label="Primary CTA label"
                  value={config.hero.primaryCtaLabel}
                  onChange={(v) => patch((d) => ((d.hero.primaryCtaLabel = v), d))}
                />
                <Field
                  label="Primary CTA link"
                  value={config.hero.primaryCtaHref}
                  onChange={(v) => patch((d) => ((d.hero.primaryCtaHref = v), d))}
                />
                <Field
                  label="Secondary CTA label"
                  value={config.hero.secondaryCtaLabel}
                  onChange={(v) => patch((d) => ((d.hero.secondaryCtaLabel = v), d))}
                />
                <Field
                  label="Secondary CTA link"
                  value={config.hero.secondaryCtaHref}
                  onChange={(v) => patch((d) => ((d.hero.secondaryCtaHref = v), d))}
                />
              </div>
              <Area
                label="Reassurance bullets (one per line; empty = auto freemium text)"
                rows={3}
                value={(config.hero.bullets || []).join("\n")}
                onChange={(v) =>
                  patch((d) => {
                    d.hero.bullets = v.split("\n").filter((x) => x.trim() !== "");
                    return d;
                  })
                }
              />
            </div>
            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Feature Highlight Cards</h3>
              <div className="grid md:grid-cols-2 gap-4">
                {(config.hero.highlights || []).map((hl, i) => (
                  <div key={i} className="rounded-xl border border-border p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Card {i + 1}
                      </span>
                      <select
                        className="px-2 py-1 rounded-lg border border-border bg-card text-xs"
                        value={hl.icon}
                        onChange={(e) =>
                          patch((d) => {
                            d.hero.highlights[i].icon = e.target.value;
                            return d;
                          })
                        }
                      >
                        <option value="clock">clock</option>
                        <option value="banknote">banknote</option>
                        <option value="swap">swap</option>
                        <option value="user-plus">user-plus</option>
                      </select>
                    </div>
                    <input
                      className={inputCls}
                      value={hl.title}
                      onChange={(e) =>
                        patch((d) => {
                          d.hero.highlights[i].title = e.target.value;
                          return d;
                        })
                      }
                    />
                    <input
                      className={inputCls}
                      value={hl.text}
                      onChange={(e) =>
                        patch((d) => {
                          d.hero.highlights[i].text = e.target.value;
                          return d;
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        );

      case "sections": {
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Order, visibility and copy of every landing section. Add custom markdown sections
                freely.
              </p>
              <button className={btnGhost} onClick={addSection}>
                <Plus className="w-3.5 h-3.5" /> Add custom section
              </button>
            </div>
            {config.sections.map((s) => {
              const d = s.data || {};
              const open = sectionsJsonOpen[s.id];
              return (
                <div key={s.id} className={cardCls}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-1 rounded-lg bg-primary/10 text-primary text-[10px] font-bold font-mono uppercase">
                        {s.type}
                      </span>
                      <button
                        className={btnGhost}
                        onClick={() => toggleSectionVisible(s.id)}
                        title={s.visible === false ? "Hidden" : "Visible"}
                      >
                        {s.visible === false ? (
                          <EyeOff className="w-3.5 h-3.5 text-red-400" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button className={btnGhost} onClick={() => moveSection(s.id, -1)}>
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button className={btnGhost} onClick={() => moveSection(s.id, 1)}>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        className={btnGhost}
                        onClick={() => setSectionsJsonOpen((p) => ({ ...p, [s.id]: !p[s.id] }))}
                      >
                        {"{ } JSON"}
                      </button>
                      <button
                        className={btnGhost + " text-red-400 hover:text-red-300"}
                        onClick={() => removeSection(s.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {s.type === "custom" ? (
                    <div className="grid md:grid-cols-2 gap-4">
                      <Field
                        label="Anchor ID (optional, e.g. testimonials)"
                        value={String(d.anchorId ?? "")}
                        onChange={(v) => updateSectionData(s.id, "anchorId", v)}
                      />
                    </div>
                  ) : null}

                  <div className="grid md:grid-cols-2 gap-4">
                    <Field
                      label="Badge"
                      value={String(d.badge ?? "")}
                      onChange={(v) => updateSectionData(s.id, "badge", v)}
                      placeholder="Leave empty to use built-in copy"
                    />
                    <Field
                      label="CTA label"
                      value={String(d.ctaLabel ?? "")}
                      onChange={(v) => updateSectionData(s.id, "ctaLabel", v)}
                    />
                  </div>
                  <Field
                    label="Title"
                    value={String(d.title ?? "")}
                    onChange={(v) => updateSectionData(s.id, "title", v)}
                    placeholder="Leave empty to use built-in copy"
                  />
                  <Area
                    label="Subtitle"
                    value={String(d.subtitle ?? "")}
                    onChange={(v) => updateSectionData(s.id, "subtitle", v)}
                  />
                  <Area
                    label="Feature bullets (one per line)"
                    rows={3}
                    value={(d.bullets as string[] | undefined)?.join("\n") ?? ""}
                    onChange={(v) =>
                      updateSectionData(
                        s.id,
                        "bullets",
                        v.split("\n").filter((x) => x.trim() !== "")
                      )
                    }
                  />
                  <Field
                    label="CTA link"
                    value={String(d.ctaHref ?? "")}
                    onChange={(v) => updateSectionData(s.id, "ctaHref", v)}
                  />
                  {s.type === "custom" ? (
                    <Area
                      label="Body (markdown)"
                      rows={7}
                      value={String(d.body ?? "")}
                      onChange={(v) => updateSectionData(s.id, "body", v)}
                    />
                  ) : null}

                  {open ? (
                    <div>
                      <label className={labelCls}>
                        Raw section data (JSON) — advanced: steps, stats, cards, faqs, feature lists
                      </label>
                      <textarea
                        className={inputCls + " font-mono text-xs resize-y"}
                        rows={10}
                        value={sectionsJson[s.id] ?? JSON.stringify(s.data ?? {}, null, 2)}
                        onChange={(e) => setSectionsJson((p) => ({ ...p, [s.id]: e.target.value }))}
                      />
                      <div className="flex gap-2 mt-2">
                        <button
                          className={btnPrimary}
                          onClick={() => applySectionJson(s.id, sectionsJson[s.id] ?? "")}
                        >
                          Apply JSON
                        </button>
                        <button
                          className={btnGhost}
                          onClick={() =>
                            setSectionsJson((p) => ({
                              ...p,
                              [s.id]: JSON.stringify(s.data ?? {}, null, 2),
                            }))
                          }
                        >
                          Reset to current
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      }

      case "app": {
        // v3.8: mobile app download configuration. The store badges appear on
        // the landing "mobile" section and (optionally) on the login page as
        // soon as a URL is filled in — empty URLs simply hide the badge.
        const appCfg = config.app ?? {
          playStoreUrl: "",
          appStoreUrl: "",
          appBannerUrl: "",
          eyebrow: "",
          heading: "",
          downloadCtaText: "",
          downloadNote: "",
          showOnLogin: true,
        };
        return (
          <div className="space-y-5">
            <div className={cardCls}>
              <h3 className="font-bold text-foreground">App Store Links</h3>
              <p className="text-xs text-muted-foreground -mt-2">
                Official Google Play / App Store badge links. Shown on the landing page mobile
                section and (optionally) the login page — a badge hides itself while its URL is
                empty.
              </p>
              <Field
                label="Google Play URL"
                value={appCfg.playStoreUrl ?? ""}
                onChange={(v) => patch((d) => ((d.app.playStoreUrl = v), d))}
                placeholder="https://play.google.com/store/apps/details?id=…"
              />
              <Field
                label="App Store URL"
                value={appCfg.appStoreUrl ?? ""}
                onChange={(v) => patch((d) => ((d.app.appStoreUrl = v), d))}
                placeholder="https://apps.apple.com/app/…"
              />
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={appCfg.showOnLogin !== false}
                  onChange={(e) =>
                    patch((d) => {
                      d.app.showOnLogin = e.target.checked;
                      return d;
                    })
                  }
                />
                Show download badges on the login page too
              </label>
            </div>

            <div className={cardCls}>
              <h3 className="font-bold text-foreground">App Banner &amp; Download CTA</h3>
              <BrandingAssetRow
                label="App banner image"
                hint="Shown in the landing mobile section next to the download CTA (replaces the phone mockup when set)."
                value={appCfg.appBannerUrl ?? ""}
                inputId="branding-app-banner"
                onChange={(v) => patch((d) => ((d.app.appBannerUrl = v), d))}
                onUpload={uploadBranding}
              />
              <Field
                label="Section eyebrow"
                value={appCfg.eyebrow ?? ""}
                onChange={(v) => patch((d) => ((d.app.eyebrow = v), d))}
                placeholder="MOBILE APP"
              />
              <Field
                label="Section heading"
                value={appCfg.heading ?? ""}
                onChange={(v) => patch((d) => ((d.app.heading = v), d))}
                placeholder="GlobizHR goes wherever your people go"
              />
              <Area
                label="Download CTA text"
                rows={3}
                value={appCfg.downloadCtaText ?? ""}
                onChange={(v) => patch((d) => ((d.app.downloadCtaText = v), d))}
              />
              <Field
                label="Download note (under the badges)"
                value={appCfg.downloadNote ?? ""}
                onChange={(v) => patch((d) => ((d.app.downloadNote = v), d))}
              />
            </div>
          </div>
        );
      }

      case "footer": {
        const cols = footer?.columns || [];
        const socials = footer?.social || [];
        return (
          <div className="space-y-5">
            <div className={cardCls}>
              <h3 className="font-bold text-foreground">About & Contact (all DB-driven)</h3>
              <Area
                label="Footer tagline"
                rows={1}
                value={footer?.tagline ?? ""}
                onChange={(v) => patch((d) => ((d.footer.tagline = v), d))}
              />
              <Area
                label="About text"
                value={footer?.aboutText ?? ""}
                onChange={(v) => patch((d) => ((d.footer.aboutText = v), d))}
              />
              <Area
                label="Address (one line per row)"
                rows={2}
                value={(contact?.addressLines || []).join("\n")}
                onChange={(v) =>
                  patch((d) => {
                    d.footer.contact.addressLines = v.split("\n").filter((x) => x.trim() !== "");
                    return d;
                  })
                }
              />
              <div className="grid md:grid-cols-2 gap-4">
                <Field
                  label="Email"
                  value={contact?.email ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.contact.email = v), d))}
                />
                <Field
                  label="WhatsApp number (country code, digits only)"
                  value={contact?.whatsappNumber ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.contact.whatsappNumber = v), d))}
                />
                <Field
                  label="WhatsApp demo message"
                  value={contact?.whatsappDemoMessage ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.contact.whatsappDemoMessage = v), d))}
                />
                <Field
                  label="WhatsApp enterprise message"
                  value={contact?.whatsappEnterpriseMessage ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.contact.whatsappEnterpriseMessage = v), d))}
                />
              </div>
              <Field
                label="Compliance note"
                value={contact?.complianceNote ?? ""}
                onChange={(v) => patch((d) => ((d.footer.contact.complianceNote = v), d))}
              />
            </div>

            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Social Links</h3>
              <div className="space-y-2">
                {socials.map((s, i) => (
                  <div key={s.id || i} className="flex items-center gap-2">
                    <select
                      className="px-2 py-2 rounded-lg border border-border bg-card text-xs w-32"
                      value={s.platform}
                      onChange={(e) =>
                        patch((d) => {
                          d.footer.social[i].platform = e.target.value;
                          return d;
                        })
                      }
                    >
                      <option value="linkedin">LinkedIn</option>
                      <option value="instagram">Instagram</option>
                      <option value="facebook">Facebook</option>
                      <option value="x">X (Twitter)</option>
                      <option value="youtube">YouTube</option>
                    </select>
                    <input
                      className={inputCls + " flex-1 font-mono text-xs"}
                      value={s.url}
                      placeholder="https://…"
                      onChange={(e) =>
                        patch((d) => {
                          d.footer.social[i].url = e.target.value;
                          return d;
                        })
                      }
                    />
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={s.visible}
                        onChange={(e) =>
                          patch((d) => {
                            d.footer.social[i].visible = e.target.checked;
                            return d;
                          })
                        }
                      />
                      show
                    </label>
                  </div>
                ))}
              </div>
              <button
                className={btnGhost}
                onClick={() =>
                  patch((d) => {
                    d.footer.social.push({
                      id: `s-${Date.now().toString(36)}`,
                      platform: "linkedin",
                      url: "",
                      visible: true,
                    });
                    return d;
                  })
                }
              >
                <Plus className="w-3.5 h-3.5" /> Add social link
              </button>
            </div>

            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Footer Link Columns</h3>
              <div className="space-y-4">
                {cols.map((col, ci) => (
                  <div key={col.id || ci} className="rounded-xl border border-border p-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        className={inputCls + " flex-1 font-semibold"}
                        value={col.title}
                        placeholder="Column title"
                        onChange={(e) =>
                          patch((d) => {
                            d.footer.columns[ci].title = e.target.value;
                            return d;
                          })
                        }
                      />
                      <button
                        className={btnGhost + " text-red-400 hover:text-red-300"}
                        onClick={() =>
                          patch((d) => {
                            d.footer.columns = d.footer.columns.filter((_, j) => j !== ci);
                            return d;
                          })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {col.links.map((l, li) => (
                      <div key={l.id || li} className="flex items-center gap-2">
                        <input
                          className={inputCls + " w-48"}
                          value={l.label}
                          placeholder="Label"
                          onChange={(e) =>
                            patch((d) => {
                              d.footer.columns[ci].links[li].label = e.target.value;
                              return d;
                            })
                          }
                        />
                        <input
                          className={inputCls + " flex-1 font-mono text-xs"}
                          value={l.href}
                          placeholder="/privacy or https://…"
                          onChange={(e) =>
                            patch((d) => {
                              d.footer.columns[ci].links[li].href = e.target.value;
                              return d;
                            })
                          }
                        />
                        <button
                          className={btnGhost + " text-red-400 hover:text-red-300"}
                          onClick={() =>
                            patch((d) => {
                              d.footer.columns[ci].links = d.footer.columns[ci].links.filter(
                                (_, j) => j !== li
                              );
                              return d;
                            })
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      className={btnGhost}
                      onClick={() =>
                        patch((d) => {
                          d.footer.columns[ci].links.push({
                            id: `l-${Date.now().toString(36)}`,
                            label: "New link",
                            href: "#",
                          });
                          return d;
                        })
                      }
                    >
                      <Plus className="w-3.5 h-3.5" /> Add link
                    </button>
                  </div>
                ))}
              </div>
              <button
                className={btnGhost}
                onClick={() =>
                  patch((d) => {
                    d.footer.columns.push({
                      id: `col-${Date.now().toString(36)}`,
                      title: "New Column",
                      links: [],
                    });
                    return d;
                  })
                }
              >
                <Plus className="w-3.5 h-3.5" /> Add column
              </button>
            </div>

            <div className={cardCls}>
              <h3 className="font-bold text-foreground">Bottom Bar</h3>
              <div className="grid md:grid-cols-2 gap-4">
                <Field
                  label="Copyright (supports {year})"
                  value={footer?.copyright ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.copyright = v), d))}
                />
                <Field
                  label="Legal note"
                  value={footer?.legalNote ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.legalNote = v), d))}
                />
                <Field
                  label="Legal URL"
                  value={footer?.legalUrl ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.legalUrl = v), d))}
                />
                <Field
                  label="Back-to-top label"
                  value={footer?.backToTopLabel ?? ""}
                  onChange={(v) => patch((d) => ((d.footer.backToTopLabel = v), d))}
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={footer?.showBackToTop !== false}
                  onChange={(e) =>
                    patch((d) => {
                      d.footer.showBackToTop = e.target.checked;
                      return d;
                    })
                  }
                />
                Show back-to-top button
              </label>
            </div>
          </div>
        );
      }

      case "seo":
        return (
          <div className={cardCls}>
            <h3 className="font-bold text-foreground">Landing Page SEO</h3>
            <Field
              label="Meta title"
              value={config.seo.title}
              onChange={(v) => patch((d) => ((d.seo.title = v), d))}
            />
            <Field
              label="Title template (inner pages)"
              value={config.seo.titleTemplate}
              onChange={(v) => patch((d) => ((d.seo.titleTemplate = v), d))}
            />
            <Area
              label="Meta description"
              value={config.seo.description}
              onChange={(v) => patch((d) => ((d.seo.description = v), d))}
            />
            <Area
              label="Keywords (comma separated)"
              rows={2}
              value={config.seo.keywords}
              onChange={(v) => patch((d) => ((d.seo.keywords = v), d))}
            />
            <div className="grid md:grid-cols-2 gap-4">
              <Field
                label="OG image path or URL"
                value={config.seo.ogImage}
                onChange={(v) => patch((d) => ((d.seo.ogImage = v), d))}
              />
              <Field
                label="Canonical URL (used in sitemap/robots)"
                value={config.seo.canonicalUrl}
                onChange={(v) => patch((d) => ((d.seo.canonicalUrl = v), d))}
                placeholder="https://hr.globizhub.com"
              />
              <Field
                label="Robots directive"
                value={config.seo.robots}
                onChange={(v) => patch((d) => ((d.seo.robots = v), d))}
                placeholder="index, follow"
              />
              <Field
                label="Twitter handle"
                value={config.seo.twitterHandle}
                onChange={(v) => patch((d) => ((d.seo.twitterHandle = v), d))}
                placeholder="@globizhr"
              />
              <Field
                label="Google site verification code"
                value={config.seo.googleSiteVerification}
                onChange={(v) => patch((d) => ((d.seo.googleSiteVerification = v), d))}
              />
            </div>
          </div>
        );
    }
  }, [isLoading, config, tab, sectionsJson, sectionsJsonOpen, saveMsg, fetchConfig]);

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <Globe className="w-6 h-6 text-primary" /> Landing Content Editor
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every string on the public site — header, hero, sections, footer, socials, contact and
            SEO — is editable here and stored in the database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className={btnGhost} onClick={fetchConfig} disabled={isLoading}>
            <RefreshCw className={"w-3.5 h-3.5" + (isLoading ? " animate-spin" : "")} /> Reload
          </button>
          <button className={btnPrimary} onClick={save} disabled={isSaving || !config}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save changes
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

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={
              "inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors " +
              (tab === t.key
                ? "bg-primary text-primary-foreground shadow-md"
                : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/60")
            }
          >
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {body}
    </div>
  );
}
