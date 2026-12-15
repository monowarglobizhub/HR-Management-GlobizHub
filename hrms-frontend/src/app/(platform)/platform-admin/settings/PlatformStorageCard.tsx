"use client";

// v3.27.0 — Super-admin file storage console.
// Choose where uploaded files (logos, profile photos, documents…) live:
//  • On-server storage (default) — served from /uploads, zero config.
//  • External S3-compatible storage (AWS S3, MinIO, R2, Spaces…) — map the
//    endpoint/credentials and image URLs are generated accordingly.

import { useCallback, useEffect, useState } from "react";
import { platformApi } from "@/lib/platform-api";
import {
  HardDrive,
  Cloud,
  Save,
  Loader2,
  PlugZap,
  CheckCircle2,
  AlertTriangle,
  Info,
} from "lucide-react";

const inputCls =
  "w-full h-10 px-3 rounded-xl border border-border bg-card text-sm text-foreground";

export default function PlatformStorageCard() {
  const [cfg, setCfg] = useState<any>(null);
  const [secret, setSecret] = useState("");
  const [testMsg, setTestMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await platformApi.get("/platform/settings/storage");
      setCfg(res.data);
    } catch {
      setTestMsg({ ok: false, message: "Failed to load storage settings" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading storage settings…
      </div>
    );
  }
  if (!cfg) return null;

  const isExternal = cfg.mode === "EXTERNAL";

  const save = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await platformApi.put("/platform/settings/storage", {
        mode: cfg.mode,
        endpoint: cfg.endpoint,
        region: cfg.region || "ap-south-1",
        bucket: cfg.bucket,
        accessKeyId: cfg.accessKeyId,
        // keep stored secret when the field is left blank
        secretAccessKey: secret || undefined,
        hasSecret: cfg.hasSecret,
        publicBaseUrl: cfg.publicBaseUrl,
        forcePathStyle: cfg.forcePathStyle !== false,
      });
      setCfg(res.data);
      setSecret("");
      setSaveMsg({ ok: true, message: res.data?.message || "Storage settings saved." });
    } catch (e: any) {
      setSaveMsg({
        ok: false,
        message: e?.response?.data?.message || "Failed to save storage settings",
      });
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await platformApi.post("/platform/settings/storage/test", {
        mode: cfg.mode,
        endpoint: cfg.endpoint,
        region: cfg.region || "ap-south-1",
        bucket: cfg.bucket,
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: secret || undefined,
        hasSecret: cfg.hasSecret,
        forcePathStyle: cfg.forcePathStyle !== false,
      });
      setTestMsg(res.data);
    } catch (e: any) {
      setTestMsg({ ok: false, message: e?.response?.data?.message || "Test failed" });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <HardDrive className="h-4 w-4" /> File storage — where uploads live
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Applies to company logos, profile photos, documents and every other
          upload across all organizations. Existing files stay where they were
          written; the mode governs new uploads and how their URLs are generated.
        </p>

        {/* Mode selector */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button
            onClick={() => setCfg({ ...cfg, mode: "LOCAL" })}
            className={`text-left rounded-2xl border p-4 transition-all ${
              !isExternal
                ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                : "border-border hover:border-primary/40"
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <HardDrive className="h-4 w-4" /> On-server storage
              <span className="text-[10px] font-bold uppercase text-muted-foreground">(default)</span>
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Files are stored on the application server and served from
              <code className="mx-1 rounded bg-muted px-1 py-0.5 text-[11px]">/uploads/…</code>.
              URLs are relative, so they work behind any domain or proxy.
            </span>
          </button>
          <button
            onClick={() => setCfg({ ...cfg, mode: "EXTERNAL" })}
            className={`text-left rounded-2xl border p-4 transition-all ${
              isExternal
                ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                : "border-border hover:border-primary/40"
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Cloud className="h-4 w-4" /> External storage
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Any S3-compatible object store (AWS S3, MinIO, Cloudflare R2,
              DigitalOcean Spaces…). Map it below — image URLs are generated
              from the public base URL or the endpoint.
            </span>
          </button>
        </div>

        {/* External mapping */}
        {isExternal && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-muted-foreground">
              S3 endpoint
              <input
                className={`${inputCls} mt-1`}
                placeholder="https://s3.ap-south-1.amazonaws.com (or MinIO URL)"
                value={cfg.endpoint || ""}
                onChange={(e) => setCfg({ ...cfg, endpoint: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Region
              <input
                className={`${inputCls} mt-1`}
                placeholder="ap-south-1"
                value={cfg.region || ""}
                onChange={(e) => setCfg({ ...cfg, region: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Bucket
              <input
                className={`${inputCls} mt-1`}
                placeholder="globizhr-uploads"
                value={cfg.bucket || ""}
                onChange={(e) => setCfg({ ...cfg, bucket: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Access key ID
              <input
                className={`${inputCls} mt-1`}
                placeholder="AKIA…"
                value={cfg.accessKeyId || ""}
                onChange={(e) => setCfg({ ...cfg, accessKeyId: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Secret access key {cfg.hasSecret ? "(stored — leave blank to keep)" : ""}
              <input
                type="password"
                className={`${inputCls} mt-1`}
                placeholder={cfg.hasSecret ? "••••••••" : "wJalrXUtnFEMI…"}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Public base URL (optional)
              <input
                className={`${inputCls} mt-1`}
                placeholder="https://cdn.example.com — used for generated image URLs"
                value={cfg.publicBaseUrl || ""}
                onChange={(e) => setCfg({ ...cfg, publicBaseUrl: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
              <input
                type="checkbox"
                checked={cfg.forcePathStyle !== false}
                onChange={(e) => setCfg({ ...cfg, forcePathStyle: e.target.checked })}
                className="size-4"
              />
              Path-style URLs (<code>endpoint/bucket/key</code>) — required for
              MinIO/R2, optional for AWS
            </label>
          </div>
        )}

        {/* Actions */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save storage settings
          </button>
          <button
            onClick={testConnection}
            disabled={testing}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-border text-foreground hover:bg-muted disabled:opacity-60"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
            Test connection
          </button>
        </div>

        {saveMsg && (
          <p
            className={`mt-3 text-xs flex items-center gap-2 ${
              saveMsg.ok ? "text-status-green" : "text-destructive"
            }`}
          >
            {saveMsg.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            {saveMsg.message}
          </p>
        )}
        {testMsg && (
          <p
            className={`mt-2 text-xs flex items-center gap-2 ${
              testMsg.ok ? "text-status-green" : "text-destructive"
            }`}
          >
            {testMsg.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            {testMsg.message}
          </p>
        )}

        <p className="mt-3 flex items-start gap-2 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          Tip: switching to external storage only affects new uploads — existing
          on-server files keep working at their current URLs. Switch back to
          on-server storage at any time.
        </p>
      </div>
    </div>
  );
}
