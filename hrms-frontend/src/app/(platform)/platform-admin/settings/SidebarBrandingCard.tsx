"use client";

// v3.29.0 — super-admin toggle for the tenant sidebar footer: show/hide the
// "Powered by GlobizHR" attribution and the version number. These are
// PLATFORM-WIDE DEFAULTS — each organization can further tighten them in its
// own Settings (effective = platform default AND org switch).

import { useEffect, useState } from "react";
import { Eye, Loader2, Save } from "lucide-react";
import { platformApi } from "@/lib/platform-api";

export default function SidebarBrandingCard() {
  const [form, setForm] = useState({ showPoweredBy: true, showVersionNo: true });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    platformApi
      .get("/platform/settings/sidebar-branding")
      .then((r) => {
        setForm({
          showPoweredBy: r.data?.showPoweredBy !== false,
          showVersionNo: r.data?.showVersionNo !== false,
        });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    setSavedMsg("");
    try {
      const r = await platformApi.put("/platform/settings/sidebar-branding", form);
      setForm({
        showPoweredBy: r.data?.showPoweredBy !== false,
        showVersionNo: r.data?.showVersionNo !== false,
      });
      setSavedMsg("Saved — applies to every workspace sidebar.");
    } catch (e: any) {
      setSavedMsg(e?.response?.data?.message || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Eye className="h-5 w-5 text-primary" />
            Workspace Sidebar Branding
          </h3>
          <p className="mt-1 text-sm text-muted-foreground max-w-2xl">
            Platform-wide defaults for the footer every workspace sidebar shows.
            Organizations can hide it further in their own settings, but cannot
            re-enable it if you turn it off here.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : (
        <>
          <label className="flex cursor-pointer select-none items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-emerald-600"
              checked={form.showPoweredBy}
              onChange={(e) =>
                setForm({ ...form, showPoweredBy: e.target.checked })
              }
            />
            <span className="text-sm text-foreground">
              Show “Powered by GlobizHR” in workspace sidebars
            </span>
          </label>
          <label className="flex cursor-pointer select-none items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-emerald-600"
              checked={form.showVersionNo}
              onChange={(e) =>
                setForm({ ...form, showVersionNo: e.target.checked })
              }
            />
            <span className="text-sm text-foreground">
              Show the version number (e.g. v3.29.0) next to it
            </span>
          </label>
          <div className="flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center gap-2 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save branding defaults
            </button>
            {savedMsg && (
              <span className="text-xs text-muted-foreground">{savedMsg}</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
