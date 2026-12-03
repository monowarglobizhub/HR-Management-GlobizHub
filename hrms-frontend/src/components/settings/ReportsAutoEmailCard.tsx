"use client";

// Reports auto-email card — lives on the Email settings tab (SMTP section).
// Controls the scheduled attendance-summary email (DAILY / WEEKLY / MONTHLY)
// that uses the tenant SMTP configuration saved right above it.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Loader2, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { organizationApi } from "@/lib/api/organization";
import api from "@/lib/api";
import { useToast } from "@/components/ToastProvider";

const err = (e: any, fallback: string) => e?.response?.data?.message ?? e?.message ?? fallback;

export default function ReportsAutoEmailCard() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    reportEmailEnabled: false,
    reportEmailFrequency: "WEEKLY",
    reportEmailRecipients: "",
    reportEmailBranchId: "",
    reportEmailLastSentAt: null as string | null,
  });
  const [loaded, setLoaded] = useState(false);

  const { data: branches = [] } = useQuery({
    queryKey: ["reportEmailBranches"],
    queryFn: () => organizationApi.getBranches(),
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    api
      .get("/settings")
      .then((r) => {
        const s = r.data ?? {};
        setForm({
          reportEmailEnabled: !!s.reportEmailEnabled,
          reportEmailFrequency: s.reportEmailFrequency || "WEEKLY",
          reportEmailRecipients: s.reportEmailRecipients || "",
          reportEmailBranchId: s.reportEmailBranchId || "",
          reportEmailLastSentAt: s.reportEmailLastSentAt || null,
        });
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      await api.put("/settings", {
        reportEmailEnabled: form.reportEmailEnabled,
        reportEmailFrequency: form.reportEmailFrequency,
        reportEmailRecipients: form.reportEmailRecipients || null,
        reportEmailBranchId: form.reportEmailBranchId || null,
      });
      toast({ title: "Report auto-email settings saved" });
    } catch (e) {
      toast({ title: "Could not save", description: err(e, "Only Admins can change settings"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const testNow = async () => {
    setBusy(true);
    try {
      const r = await api.post("/reports/email-now", { branchId: form.reportEmailBranchId || null });
      toast({
        title: "Attendance summary emailed",
        description: `${(r.data?.sentTo || []).length} recipient(s) · ${r.data?.branch} · ${r.data?.range}`,
      });
    } catch (e) {
      toast({ title: "Send failed", description: err(e, "Save your SMTP settings first"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-primary" />
          Reports auto-email (attendance summary)
        </CardTitle>
        <CardDescription>
          Emails the monthly attendance summary (PDF + CSV) automatically using your SMTP settings. Recipients fall back
          to your official email. {form.reportEmailLastSentAt ? `Last sent ${new Date(form.reportEmailLastSentAt).toLocaleString("en-IN")}.` : "Not sent yet."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!loaded ? (
          <div className="flex justify-center p-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label>Schedule</Label>
                <select
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                  value={form.reportEmailFrequency}
                  onChange={(e) => setForm({ ...form, reportEmailFrequency: e.target.value })}
                >
                  <option value="OFF">Off</option>
                  <option value="DAILY">Daily (08:00)</option>
                  <option value="WEEKLY">Weekly (Mon 08:00)</option>
                  <option value="MONTHLY">Monthly (1st, 08:00)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Enabled</label>
                <div>
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--primary)]"
                    checked={form.reportEmailEnabled}
                    onChange={(e) => setForm({ ...form, reportEmailEnabled: e.target.checked, reportEmailFrequency: e.target.checked && form.reportEmailFrequency === "OFF" ? "WEEKLY" : form.reportEmailFrequency })}
                  />
                  <span className="text-sm ml-1.5">Send scheduled reports</span>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Branch scope</Label>
                <select
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                  value={form.reportEmailBranchId}
                  onChange={(e) => setForm({ ...form, reportEmailBranchId: e.target.value })}
                >
                  <option value="">All Branches (overall)</option>
                  {(branches as any[]).map((b: any) => (
                    <option key={b.id} value={b.id}>{b.name}{b.isHeadquarters ? " (HQ)" : ""}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Recipients (comma-separated emails)</Label>
              <Input
                placeholder="owner@company.com, accounts@company.com"
                value={form.reportEmailRecipients}
                onChange={(e) => setForm({ ...form, reportEmailRecipients: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={save}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
                Save
              </Button>
              <Button variant="outline" disabled={busy} onClick={testNow}>
                Send attendance summary now
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
