"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileSignature, Loader2, Save, Upload, AlertTriangle } from "lucide-react";
import api, { resolveAssetUrl } from "@/lib/api";
import { PAYSLIP_TEMPLATES } from "@/lib/payslipTemplates";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ToastProvider";

export function PayslipTemplateSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const primaryFileRef = useRef<HTMLInputElement>(null);
  const secondaryFileRef = useRef<HTMLInputElement>(null);

  const settingsQ = useQuery({
    queryKey: ["companySettings"],
    queryFn: async () => (await api.get("/settings")).data,
  });
  const s = settingsQ.data || {};

  const [draft, setDraft] = useState<Record<string, any>>({});
  const val = (k: string, fallback: any) =>
    draft[k] !== undefined ? draft[k] : s[k] !== undefined && s[k] !== null ? s[k] : fallback;

  const saveM = useMutation({
    mutationFn: (payload: Record<string, any>) => api.patch("/settings", payload),
    onSuccess: () => {
      setDraft({});
      qc.invalidateQueries({ queryKey: ["companySettings"] });
      toast({ title: "Payslip template & policy settings saved", variant: "success" });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to save payslip settings",
        variant: "error",
      }),
  });

  const uploadSig = async (kind: "signature" | "secondarySignature", file: File) => {
    const fd = new FormData();
    fd.append("logo", file);
    try {
      await api.patch(`/settings/company/logo?kind=${kind}`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      qc.invalidateQueries({ queryKey: ["companySettings"] });
      toast({ title: "Signature image uploaded", variant: "success" });
    } catch (err: any) {
      toast({
        title: err?.response?.data?.message || "Signature upload failed",
        variant: "error",
      });
    }
  };

  const selectedTemplate = val("payslipTemplate", "classic-bank");
  const addressMode = val("payslipAddressMode", "BRANCH");
  const showBank = val("payslipShowBankDetails", true);
  const showSig = val("payslipShowSignature", true);
  const lateEnabled = val("latePenaltyEnabled", false);
  const lateMode = val("latePenaltyMode", "PER_LATE_HALF_DAY");

  return (
    <div className="space-y-6">
      {/* 1. 10 Global Salary Slip PDF Templates */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Global Salary Slip PDF Template (10 Designs)</CardTitle>
              <CardDescription className="text-xs">
                Applies across your entire company. You can override the template or address mode per branch under{" "}
                <a href="/workspace/settings/branches" className="text-primary underline">
                  Settings → Branches
                </a>
                .
              </CardDescription>
            </div>
            <Button
              size="sm"
              disabled={saveM.isPending || Object.keys(draft).length === 0}
              onClick={() => saveM.mutate(draft)}
              className="gap-1.5"
            >
              {saveM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Design
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {PAYSLIP_TEMPLATES.map((tpl) => {
              const active = selectedTemplate === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      payslipTemplate: tpl.id,
                      payslipShowBankDetails: tpl.defaultShowBank,
                    }))
                  }
                  className={`group relative flex flex-col rounded-xl border p-3 text-left transition-all ${
                    active
                      ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                      : "border-border hover:border-primary/40 hover:bg-muted/30"
                  }`}
                >
                  <div
                    className="mb-2 h-8 w-full rounded-md shadow-inner flex items-center justify-between px-2"
                    style={{ backgroundColor: `rgb(${tpl.headerBg.join(",")})`, color: `rgb(${tpl.headerText.join(",")})` }}
                  >
                    <span className="text-[10px] font-bold">SALARY SLIP</span>
                    {active && <Check className="h-3.5 w-3.5" />}
                  </div>
                  <p className="text-xs font-semibold text-foreground leading-snug">{tpl.name}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground line-clamp-2">{tpl.description}</p>
                  <Badge variant="secondary" className="mt-2 w-fit text-[9px]">
                    {tpl.badge}
                  </Badge>
                </button>
              );
            })}
          </div>

          {/* Address mode & bank toggle */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border bg-muted/20 p-4 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-foreground">Company Address on PDF</span>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                value={addressMode}
                onChange={(e) => setDraft((d) => ({ ...d, payslipAddressMode: e.target.value }))}
              >
                <option value="BRANCH">Branch Office location only</option>
                <option value="HQ">Head Office (HQ) only</option>
                <option value="BOTH">Both Head Office &amp; Branch</option>
              </select>
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={!!showBank}
                onChange={(e) => setDraft((d) => ({ ...d, payslipShowBankDetails: e.target.checked }))}
                className="h-4 w-4"
              />
              Show employee bank details on payslip
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={!!showSig}
                onChange={(e) => setDraft((d) => ({ ...d, payslipShowSignature: e.target.checked }))}
                className="h-4 w-4"
              />
              Include authorized signature on PDFs
            </label>
          </div>
        </CardContent>
      </Card>

      {/* 2. Authorized Signatures (Primary + Secondary) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileSignature className="h-4 w-4 text-primary" /> Authorized Document Signatures
          </CardTitle>
          <CardDescription className="text-xs">
            Assign signatory name, designation, and signature image. Stamped on generated Salary Slips and reports when &quot;Include authorized signature&quot; is checked.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Primary Signatory */}
          <div className="space-y-3 rounded-lg border p-4">
            <p className="text-xs font-semibold text-foreground">Primary Signatory (Right side)</p>
            <Input
              placeholder="Name (e.g. Rajesh Kumar)"
              value={val("payslipSignatoryName", "")}
              onChange={(e) => setDraft((d) => ({ ...d, payslipSignatoryName: e.target.value }))}
              className="h-9 text-xs"
            />
            <Input
              placeholder="Designation (e.g. Director / HR Head)"
              value={val("payslipSignatoryDesignation", "")}
              onChange={(e) => setDraft((d) => ({ ...d, payslipSignatoryDesignation: e.target.value }))}
              className="h-9 text-xs"
            />
            <div className="flex items-center gap-3">
              {s.payslipSignatureUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveAssetUrl(s.payslipSignatureUrl)}
                  alt="Primary signature"
                  className="h-10 max-w-[140px] rounded border bg-white object-contain p-1"
                />
              )}
              <input
                ref={primaryFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && uploadSig("signature", e.target.files[0])}
              />
              <Button size="sm" variant="outline" onClick={() => primaryFileRef.current?.click()} className="gap-1.5 text-xs">
                <Upload className="h-3.5 w-3.5" /> Upload Signature
              </Button>
            </div>
          </div>

          {/* Secondary Signatory */}
          <div className="space-y-3 rounded-lg border p-4">
            <p className="text-xs font-semibold text-foreground">Secondary Signatory (Optional — Left side)</p>
            <Input
              placeholder="Name (e.g. Priya Sharma)"
              value={val("payslipSecondarySignatoryName", "")}
              onChange={(e) => setDraft((d) => ({ ...d, payslipSecondarySignatoryName: e.target.value }))}
              className="h-9 text-xs"
            />
            <Input
              placeholder="Designation (e.g. Prepared By / Accountant)"
              value={val("payslipSecondarySignatoryDesignation", "")}
              onChange={(e) => setDraft((d) => ({ ...d, payslipSecondarySignatoryDesignation: e.target.value }))}
              className="h-9 text-xs"
            />
            <div className="flex items-center gap-3">
              {s.payslipSecondarySignatureUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveAssetUrl(s.payslipSecondarySignatureUrl)}
                  alt="Secondary signature"
                  className="h-10 max-w-[140px] rounded border bg-white object-contain p-1"
                />
              )}
              <input
                ref={secondaryFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && uploadSig("secondarySignature", e.target.files[0])}
              />
              <Button size="sm" variant="outline" onClick={() => secondaryFileRef.current?.click()} className="gap-1.5 text-xs">
                <Upload className="h-3.5 w-3.5" /> Upload Signature
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Automated Late-Coming Penalty Policy */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-600" /> Late-Coming Deduction Policy (Payroll)
          </CardTitle>
          <CardDescription className="text-xs">
            Automatically compute late-coming deductions during monthly payroll runs. You can always override per employee before finalizing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={!!lateEnabled}
              onChange={(e) => setDraft((d) => ({ ...d, latePenaltyEnabled: e.target.checked }))}
              className="h-4 w-4"
            />
            Enable automatic late-coming wages deduction during payroll generation
          </label>
          {lateEnabled && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-xs font-medium">Penalty Mode</span>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                  value={lateMode}
                  onChange={(e) => setDraft((d) => ({ ...d, latePenaltyMode: e.target.value }))}
                >
                  <option value="PER_LATE_HALF_DAY">Every N lates = 0.5 day LOP</option>
                  <option value="PER_MINUTE">Per late minute (₹/min)</option>
                  <option value="FIXED_PER_LATE">Fixed ₹ per late day</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium">Threshold (e.g. every 3 lates)</span>
                <Input
                  type="number"
                  min={1}
                  value={val("latePenaltyThreshold", 3)}
                  onChange={(e) => setDraft((d) => ({ ...d, latePenaltyThreshold: Number(e.target.value) || 3 }))}
                  className="h-9 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium">Rate (₹/min or ₹/late)</span>
                <Input
                  type="number"
                  min={0}
                  value={val("latePenaltyRate", 0)}
                  onChange={(e) => setDraft((d) => ({ ...d, latePenaltyRate: Number(e.target.value) || 0 }))}
                  className="h-9 text-xs"
                />
              </label>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
