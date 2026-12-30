"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Mail,
  Server,
  Save,
  Loader2,
  Send,
  FileCode2,
  RotateCcw,
  History,
  CheckCircle2,
  XCircle,
  Pencil,
  Eye,
  EyeOff,
  Info,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ToastProvider";
import api from "@/lib/api";
import ReportsAutoEmailCard from "./ReportsAutoEmailCard";

interface SmtpState {
  configured: boolean;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromName: string;
  fromEmail: string;
  hasPassword: boolean;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
}

interface TemplateRow {
  key: string;
  name: string;
  description: string;
  variables: string | null;
  isSystem: boolean;
  overridden: boolean;
  subject: string;
  bodyHtml: string;
}

interface LogRow {
  id: string;
  to: string;
  subject: string;
  type: string;
  status: string;
  error: string | null;
  createdAt: string;
}

const STATUS_STYLES: Record<string, string> = {
  SENT: "bg-emerald-500/15 text-emerald-600",
  SIMULATED: "bg-amber-500/15 text-amber-600",
  FAILED: "bg-red-500/15 text-red-600",
};

/**
 * Organization Email settings:
 *  - Business SMTP so every core action email is delivered from the
 *    company's own address (leave approvals, tasks, assets, appraisals…)
 *  - Editable branded templates for each notification
 *  - Delivery log
 */
export default function EmailSettingsTab() {
  const { toast } = useToast();

  const [smtp, setSmtp] = useState<SmtpState | null>(null);
  const [form, setForm] = useState({
    host: "",
    port: "587",
    secure: false,
    username: "",
    password: "",
    fromName: "",
    fromEmail: "",
    enabled: true,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [savingSmtp, setSavingSmtp] = useState(false);
  const [testing, setTesting] = useState(false);

  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [editing, setEditing] = useState<TemplateRow | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateTestTo, setTemplateTestTo] = useState("");
  const [testingTemplate, setTestingTemplate] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const [logs, setLogs] = useState<LogRow[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [smtpRes, tplRes] = await Promise.all([
        api.get("/settings/email/smtp"),
        api.get("/settings/email/templates"),
      ]);
      const s: SmtpState = smtpRes.data;
      setSmtp(s);
      setForm({
        host: s.host,
        port: String(s.port || 587),
        secure: s.secure,
        username: s.username,
        password: "",
        fromName: s.fromName,
        fromEmail: s.fromEmail,
        enabled: s.enabled,
      });
      setTemplates(tplRes.data);
    } catch {
      toast({ title: "Could not load email settings", variant: "destructive" });
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const saveSmtp = async () => {
    if (!form.host.trim() || !form.username.trim() || !form.fromEmail.trim()) {
      toast({
        title: "Host, username and from email are required",
        variant: "destructive",
      });
      return;
    }
    setSavingSmtp(true);
    try {
      await api.put("/settings/email/smtp", {
        ...form,
        port: Number(form.port) || 587,
        password: form.password || undefined,
      });
      toast({ title: "SMTP configuration saved" });
      await loadAll();
    } catch (e: any) {
      toast({
        title: "Could not save SMTP",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setSavingSmtp(false);
    }
  };

  const removeSmtp = async () => {
    try {
      await api.delete("/settings/email/smtp");
      toast({ title: "SMTP configuration removed" });
      await loadAll();
    } catch {
      toast({ title: "Could not remove SMTP", variant: "destructive" });
    }
  };

  const testSmtp = async () => {
    if (!testTo.includes("@")) {
      toast({ title: "Enter a valid test email address", variant: "destructive" });
      return;
    }
    setTesting(true);
    try {
      const r = await api.post("/settings/email/smtp/test", { to: testTo });
      if (r.data?.ok) {
        toast({ title: "Test email sent successfully!" });
      } else {
        toast({
          title: "Test failed",
          description: r.data?.error || "Check the credentials and try again",
          variant: "destructive",
        });
      }
      await loadAll();
    } catch (e: any) {
      toast({
        title: "Test failed",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setTesting(false);
    }
  };

  const openTemplate = (t: TemplateRow) => {
    setEditing(t);
    setEditSubject(t.subject);
    setEditBody(t.bodyHtml);
    setTemplateTestTo("");
    setShowPreview(false);
  };

  const saveTemplate = async () => {
    if (!editing) return;
    setSavingTemplate(true);
    try {
      await api.put(`/settings/email/templates/${editing.key}`, {
        subject: editSubject,
        bodyHtml: editBody,
      });
      toast({ title: "Template updated" });
      setEditing(null);
      await loadAll();
    } catch (e: any) {
      toast({
        title: "Could not save template",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setSavingTemplate(false);
    }
  };

  const resetTemplate = async (key: string) => {
    try {
      await api.delete(`/settings/email/templates/${key}`);
      toast({ title: "Template reset to the GlobizHR default" });
      setEditing(null);
      await loadAll();
    } catch {
      toast({ title: "Could not reset template", variant: "destructive" });
    }
  };

  const testTemplate = async () => {
    if (!editing) return;
    if (!templateTestTo.includes("@")) {
      toast({ title: "Enter a valid test email address", variant: "destructive" });
      return;
    }
    setTestingTemplate(true);
    try {
      const r = await api.post(`/settings/email/templates/${editing.key}/test`, {
        to: templateTestTo,
      });
      toast({
        title: r.data ? "Sample email sent with demo data" : "Test email queued",
      });
    } catch (e: any) {
      toast({
        title: "Could not send sample",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setTestingTemplate(false);
    }
  };

  const openLogs = async () => {
    setLogsOpen(true);
    try {
      const r = await api.get("/settings/email/logs");
      setLogs(r.data);
    } catch {
      toast({ title: "Could not load email logs", variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      {/* SMTP configuration */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Server className="h-5 w-5 text-primary" />
                Your SMTP Server
              </CardTitle>
              <CardDescription>
                Set up your business SMTP (e.g. Gmail, Zoho, your own mail server). Every core
                action email — leave approvals, task assignments, assets, appraisals, payslips —
                will be delivered from <strong>your own address</strong>.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {smtp?.configured ? (
                <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30">
                  <CheckCircle2 className="mr-1 h-3 w-3" /> Configured
                </Badge>
              ) : (
                <Badge variant="outline">
                  <XCircle className="mr-1 h-3 w-3" /> Not configured
                </Badge>
              )}
              <Button variant="outline" size="sm" onClick={openLogs}>
                <History className="mr-1.5 h-3.5 w-3.5" /> Delivery log
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {!smtp?.configured && (
            <div className="flex items-start gap-2 rounded-xl border border-blue-500/30 bg-blue-500/5 p-3 text-sm">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <p className="text-muted-foreground">
                Until your SMTP is set up, emails fall back to the GlobizHR platform mail server
                and are logged as simulated when neither is configured. Nothing breaks — but your
                employees will receive mail from the platform, not from your domain.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>SMTP host</Label>
              <Input
                placeholder="smtp.gmail.com"
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Port</Label>
              <Input
                type="number"
                placeholder="587"
                value={form.port}
                onChange={(e) => setForm({ ...form, port: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Username</Label>
              <Input
                placeholder="hr@yourcompany.com"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>
                Password{" "}
                {smtp?.hasPassword && (
                  <span className="text-xs text-muted-foreground">
                    (stored — leave blank to keep)
                  </span>
                )}
              </Label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••••"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>From name</Label>
              <Input
                placeholder="Acme Corp HR"
                value={form.fromName}
                onChange={(e) => setForm({ ...form, fromName: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>From email</Label>
              <Input
                placeholder="hr@yourcompany.com"
                value={form.fromEmail}
                onChange={(e) => setForm({ ...form, fromEmail: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--primary)]"
                checked={form.secure}
                onChange={(e) => setForm({ ...form, secure: e.target.checked })}
              />
              TLS/SSL direct connection (port 465)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--primary)]"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />
              Enabled
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Button onClick={saveSmtp} disabled={savingSmtp}>
              {savingSmtp ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save SMTP
            </Button>
            <div className="flex items-center gap-1.5">
              <Input
                placeholder="you@yourcompany.com"
                className="w-56"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
              />
              <Button variant="outline" onClick={testSmtp} disabled={testing}>
                {testing ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Send className="mr-1.5 h-4 w-4" />
                )}
                Send test
              </Button>
            </div>
            {smtp?.configured && (
              <Button variant="ghost" onClick={removeSmtp} className="text-destructive">
                Remove configuration
              </Button>
            )}
            {smtp?.lastTestAt && (
              <span className="text-xs text-muted-foreground">
                Last test: {new Date(smtp.lastTestAt).toLocaleString("en-IN")} —{" "}
                {smtp.lastTestOk ? (
                  <span className="text-emerald-600">passed</span>
                ) : (
                  <span className="text-red-600">failed</span>
                )}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      <ReportsAutoEmailCard />

      {/* Templates */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Email Templates
          </CardTitle>
          <CardDescription>
            Edit the email your employees receive for every core action. Variables like{" "}
            <code className="rounded bg-muted px-1 text-xs">{"{{employeeName}}"}</code> are
            substituted automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {templates.map((t) => (
              <div
                key={t.key}
                className="flex items-start justify-between gap-3 rounded-xl border p-3.5 transition hover:border-primary/40"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{t.name}</span>
                    {t.overridden && (
                      <Badge className="bg-primary/10 text-primary border-primary/30 shrink-0">
                        edited
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {t.description}
                  </p>
                  <p className="mt-1.5 truncate text-xs text-muted-foreground">
                    <span className="font-medium">Subject:</span> {t.subject}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => openTemplate(t)}
                >
                  <Pencil className="mr-1 h-3 w-3" /> Edit
                </Button>
              </div>
            ))}
            {templates.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground lg:col-span-2">
                Loading templates…
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Template editor dialog */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-primary" />
              Edit template: {editing?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {editing?.variables && (
              <div className="rounded-lg border bg-muted/40 p-2.5">
                <p className="mb-1 text-xs font-semibold text-muted-foreground">
                  Available variables (click to copy)
                </p>
                <div className="flex flex-wrap gap-1">
                  {editing.variables.split(",").map((v) => (
                    <code
                      key={v}
                      className="cursor-pointer rounded bg-background px-1.5 py-0.5 text-[11px] hover:bg-primary/10"
                      title="Click to copy"
                      onClick={() => navigator.clipboard?.writeText(`{{${v.trim()}}}`)}
                    >
                      {`{{${v.trim()}}}`}
                    </code>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Subject</Label>
              <Input value={editSubject} onChange={(e) => setEditSubject(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Body (HTML)</Label>
                <Button variant="ghost" size="sm" onClick={() => setShowPreview((s) => !s)}>
                  <Eye className="mr-1 h-3.5 w-3.5" />
                  {showPreview ? "Edit HTML" : "Preview"}
                </Button>
              </div>
              {showPreview ? (
                <iframe
                  title="Email template preview"
                  sandbox=""
                  srcDoc={editBody}
                  className="h-64 w-full rounded-lg border bg-white"
                />
              ) : (
                <textarea
                  className="max-h-72 min-h-[200px] w-full resize-none rounded-lg border bg-transparent p-3 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Button
                onClick={saveTemplate}
                disabled={savingTemplate || !editSubject.trim()}
              >
                {savingTemplate ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                Save template
              </Button>
              <div className="flex items-center gap-1.5">
                <Input
                  placeholder="Send sample to…"
                  className="w-52"
                  value={templateTestTo}
                  onChange={(e) => setTemplateTestTo(e.target.value)}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={testTemplate}
                  disabled={testingTemplate}
                >
                  {testingTemplate ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Sample
                </Button>
              </div>
              {editing?.overridden && (
                <Button
                  variant="ghost"
                  className="text-destructive"
                  size="sm"
                  onClick={() => resetTemplate(editing.key)}
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Reset to default
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Logs dialog */}
      <Dialog open={logsOpen} onOpenChange={setLogsOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" /> Email delivery log
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-96 overflow-y-auto rounded-xl border">
            {logs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No emails sent yet for your organization.
              </p>
            ) : (
              logs.map((l) => (
                <div
                  key={l.id}
                  className="flex items-start gap-3 border-b px-3 py-2.5 last:border-b-0"
                >
                  <Badge className={`shrink-0 ${STATUS_STYLES[l.status] || "bg-muted"}`}>
                    {l.status}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{l.subject}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      to {l.to} · {l.type} · {new Date(l.createdAt).toLocaleString("en-IN")}
                    </div>
                    {l.error && (
                      <div className="mt-1 truncate rounded bg-red-500/10 px-1.5 py-0.5 text-xs text-red-600">
                        {l.error}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
