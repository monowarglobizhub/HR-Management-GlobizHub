"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  FileSignature,
  Loader2,
  Save,
  Upload,
  AlertTriangle,
  Eye,
  Copy,
  Pencil,
  Trash2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Building2,
  Plus,
  Sparkles,
  FileText,
  RefreshCw,
} from "lucide-react";
import api, { resolveAssetUrl } from "@/lib/api";
import { organizationApi, type Branch } from "@/lib/api/organization";
import {
  DEFAULT_SECTION_ORDER,
  PAYSLIP_SECTION_LABELS,
  PAYSLIP_TEMPLATES,
  hexToRgb,
  rgbToHex,
  type PayslipAddressMode,
  type PayslipSectionKey,
  type PayslipTemplateMeta,
} from "@/lib/payslipTemplates";
import { generatePayslipPdf, loadLogoDataUrl } from "@/lib/pdf";
import { usePdfBranding } from "@/lib/use-pdf-branding";
import {
  EXPORT_PDF_OUTLINE_BTN,
  PRIMARY_ACTION_BTN,
  SECONDARY_ACTION_BTN,
} from "@/lib/ui-styles";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ToastProvider";

function cloneTemplateMeta(tpl: PayslipTemplateMeta, suffix?: string): PayslipTemplateMeta {
  const uid = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    ...tpl,
    id: uid,
    name: `${tpl.name.replace(/ \(Copy.*\)$/i, "")}${suffix || " (Copy)"}`,
    badge: "Custom",
    isCustom: true,
    showLogo: tpl.showLogo !== false,
    showSignature: tpl.showSignature !== false,
    showEmployerContribs: tpl.showEmployerContribs !== false,
    sectionOrder: Array.isArray(tpl.sectionOrder) && tpl.sectionOrder.length
      ? [...tpl.sectionOrder]
      : [...DEFAULT_SECTION_ORDER],
  };
}

export function PayslipTemplateSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const branding = usePdfBranding();
  const primaryFileRef = useRef<HTMLInputElement>(null);
  const secondaryFileRef = useRef<HTMLInputElement>(null);

  const settingsQ = useQuery({
    queryKey: ["companySettings"],
    queryFn: async () => (await api.get("/settings")).data,
  });
  const branchesQ = useQuery<Branch[]>({
    queryKey: ["branchesForTemplateStudio"],
    queryFn: () => organizationApi.getBranches(),
  });

  const s = settingsQ.data || {};
  const branches = branchesQ.data || [];

  const [draft, setDraft] = useState<Record<string, any>>({});
  const val = (k: string, fallback: any) =>
    draft[k] !== undefined ? draft[k] : s[k] !== undefined && s[k] !== null ? s[k] : fallback;

  const customTemplates: PayslipTemplateMeta[] = useMemo(() => {
    const raw = val("payslipCustomTemplates", []);
    return Array.isArray(raw) ? raw : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.payslipCustomTemplates, s.payslipCustomTemplates]);

  const allTemplates = useMemo(
    () => [...PAYSLIP_TEMPLATES, ...customTemplates],
    [customTemplates],
  );

  // Preview modal state
  const [previewTpl, setPreviewTpl] = useState<PayslipTemplateMeta | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Drag-and-drop Builder state
  const [editingTpl, setEditingTpl] = useState<PayslipTemplateMeta | null>(null);
  const [builderPreviewUrl, setBuilderPreviewUrl] = useState<string | null>(null);
  const [builderPreviewLoading, setBuilderPreviewLoading] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Branch assignment dialog state
  const [assignTpl, setAssignTpl] = useState<PayslipTemplateMeta | null>(null);
  const [assignBusyId, setAssignBusyId] = useState<string | null>(null);

  // Always revoke object URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  useEffect(() => {
    return () => {
      if (builderPreviewUrl) URL.revokeObjectURL(builderPreviewUrl);
    };
  }, [builderPreviewUrl]);

  const saveM = useMutation({
    mutationFn: (payload: Record<string, any>) => api.patch("/settings", payload),
    onSuccess: () => {
      setDraft({});
      qc.invalidateQueries({ queryKey: ["companySettings"] });
      qc.invalidateQueries({ queryKey: ["companyPdfBrandingSettings"] });
      toast({ title: "Payslip template & policy settings saved", variant: "success" });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to save payslip settings",
        variant: "error",
      }),
  });

  const buildSampleBlobUrl = async (tpl: PayslipTemplateMeta): Promise<string> => {
    const primarySigUrl = s.payslipSignatureUrl || null;
    const secondarySigUrl = s.payslipSecondarySignatureUrl || null;
    const [primarySigImg, secondarySigImg] = await Promise.all([
      primarySigUrl ? loadLogoDataUrl(primarySigUrl) : Promise.resolve(null),
      secondarySigUrl ? loadLogoDataUrl(secondarySigUrl) : Promise.resolve(null),
    ]);
    const hqAddress = [s.officeAddress, s.city, s.state, s.zipCode].filter(Boolean).join(", ");
    const firstBranch = branches[0];
    const branchAddress = firstBranch
      ? [firstBranch.address, firstBranch.city, firstBranch.state].filter(Boolean).join(", ")
      : hqAddress;
    const now = new Date();
    const doc = await generatePayslipPdf({
      month: now.getMonth() + 1,
      year: now.getFullYear(),
      payslipNumber: "PS-PREVIEW-001",
      employeeName: "Aarav Sharma",
      employeeCode: "EMP001",
      designation: "Senior Operations Executive",
      department: "Operations",
      branchName: firstBranch?.name || "Head Office",
      joiningDate: "2023-04-01",
      uanNumber: "101234567890",
      esicIpNumber: "1100234567",
      panNumber: "ABCDE1234F",
      bankName: "HDFC Bank",
      accountNumber: "50100123456789",
      ifscCode: "HDFC0001234",
      totalWorkingDays: 30,
      presentDays: 29,
      paidDays: 29,
      lopDays: 1,
      paymentMode: "NEFT",
      paymentRef: "UTR202612PREVIEW",
      currency: s.currency || "INR",
      templateId: tpl.id,
      templateConfig: tpl,
      addressMode: (tpl.addressMode || val("payslipAddressMode", "BRANCH")) as PayslipAddressMode,
      showLogo: tpl.showLogo !== false,
      showBankDetails: tpl.defaultShowBank,
      showEmployerContribs: tpl.showEmployerContribs !== false,
      showSignature: tpl.showSignature !== false && val("payslipShowSignature", true),
      sectionOrder: tpl.sectionOrder || DEFAULT_SECTION_ORDER,
      primarySignature: {
        name: val("payslipSignatoryName", "Rajesh Kumar"),
        designation: val("payslipSignatoryDesignation", "HR Head / Director"),
        imageDataUrl: primarySigImg,
      },
      secondarySignature: {
        name: val("payslipSecondarySignatoryName", ""),
        designation: val("payslipSecondarySignatoryDesignation", ""),
        imageDataUrl: secondarySigImg,
      },
      company: {
        name: s.companyName || branding.companyName || "Your Company Pvt. Ltd.",
        address: hqAddress || "Plot 42, Industrial Estate, New Delhi 110020",
        hqAddress: hqAddress || "Plot 42, Industrial Estate, New Delhi 110020",
        branchAddress: branchAddress || "Branch Park, Sector 18, Gurugram 122015",
        gstin: s.taxId || "07AABCU9603R1ZM",
        logoDataUrl: branding.logoDataUrl,
        poweredBy: branding.poweredBy,
      },
      earnings: [
        { label: "Basic Salary", amount: 25000 },
        { label: "House Rent Allowance (HRA)", amount: 12500 },
        { label: "Conveyance Allowance", amount: 2000 },
        { label: "Special Allowance", amount: 8500 },
      ],
      deductions: [
        { label: "EPF Employee (12%)", amount: 1800 },
        { label: "Professional Tax", amount: 200 },
        { label: "Loss of Pay (1 day)", amount: 1600 },
      ],
      employerContribs: {
        epfEr: 1800,
        eps: 1250,
        edli: 75,
        esicEr: 0,
      },
      grossEarnings: 48000,
      totalDeductions: 3600,
      netSalary: 44400,
    });
    const blob = doc.output("blob");
    return URL.createObjectURL(blob);
  };

  const openPreview = async (tpl: PayslipTemplateMeta) => {
    setPreviewTpl(tpl);
    setPreviewLoading(true);
    try {
      const url = await buildSampleBlobUrl(tpl);
      setPreviewBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err: any) {
      toast({ title: err?.message || "Could not render PDF preview", variant: "error" });
    } finally {
      setPreviewLoading(false);
    }
  };

  const refreshBuilderPreview = async (tpl: PayslipTemplateMeta) => {
    setBuilderPreviewLoading(true);
    try {
      const url = await buildSampleBlobUrl(tpl);
      setBuilderPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch {
      /* non-fatal */
    } finally {
      setBuilderPreviewLoading(false);
    }
  };

  const openBuilder = (tpl: PayslipTemplateMeta) => {
    const draftCopy: PayslipTemplateMeta = tpl.isCustom
      ? {
          ...tpl,
          showLogo: tpl.showLogo !== false,
          showSignature: tpl.showSignature !== false,
          showEmployerContribs: tpl.showEmployerContribs !== false,
          addressMode: (tpl.addressMode || val("payslipAddressMode", "BRANCH")) as PayslipAddressMode,
          sectionOrder:
            Array.isArray(tpl.sectionOrder) && tpl.sectionOrder.length
              ? [...tpl.sectionOrder]
              : [...DEFAULT_SECTION_ORDER],
        }
      : cloneTemplateMeta(tpl, " (Custom)");
    setEditingTpl(draftCopy);
    void refreshBuilderPreview(draftCopy);
  };

  const handleClone = (tpl: PayslipTemplateMeta) => {
    const cloned = cloneTemplateMeta(tpl);
    const next = [...customTemplates, cloned];
    saveM.mutate({ payslipCustomTemplates: next });
  };

  const handleDeleteCustom = (tplId: string) => {
    const next = customTemplates.filter((t) => t.id !== tplId);
    const payload: Record<string, any> = { payslipCustomTemplates: next };
    if (selectedTemplate === tplId) {
      payload.payslipTemplate = "classic-bank";
    }
    saveM.mutate(payload);
  };

  const handleActivateGlobal = (tpl: PayslipTemplateMeta) => {
    saveM.mutate({
      payslipTemplate: tpl.id,
      payslipShowBankDetails: tpl.defaultShowBank,
      ...(tpl.addressMode ? { payslipAddressMode: tpl.addressMode } : {}),
    });
  };

  const handleSaveBuilder = (activateGlobal: boolean) => {
    if (!editingTpl) return;
    if (!editingTpl.name.trim()) {
      toast({ title: "Template name is required", variant: "error" });
      return;
    }
    const existingIdx = customTemplates.findIndex((t) => t.id === editingTpl.id);
    const nextList =
      existingIdx >= 0
        ? customTemplates.map((t, i) => (i === existingIdx ? editingTpl : t))
        : [...customTemplates, editingTpl];
    const payload: Record<string, any> = { payslipCustomTemplates: nextList };
    if (activateGlobal) {
      payload.payslipTemplate = editingTpl.id;
      payload.payslipShowBankDetails = editingTpl.defaultShowBank;
      if (editingTpl.addressMode) payload.payslipAddressMode = editingTpl.addressMode;
    }
    saveM.mutate(payload, {
      onSuccess: () => setEditingTpl(null),
    });
  };

  const moveSection = (from: number, to: number) => {
    if (!editingTpl) return;
    const order = [...(editingTpl.sectionOrder || DEFAULT_SECTION_ORDER)];
    if (to < 0 || to >= order.length || from === to) return;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    const updated = { ...editingTpl, sectionOrder: order };
    setEditingTpl(updated);
  };

  const handleAssignBranch = async (branchId: string, templateId: string | null) => {
    setAssignBusyId(branchId);
    try {
      await organizationApi.updateBranch(branchId, { payslipTemplate: templateId });
      await qc.invalidateQueries({ queryKey: ["branchesForTemplateStudio"] });
      toast({
        title: templateId
          ? "Template assigned to branch"
          : "Branch reset to global company template",
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: err?.response?.data?.message || "Failed to update branch template",
        variant: "error",
      });
    } finally {
      setAssignBusyId(null);
    }
  };

  const uploadSig = async (kind: "signature" | "secondarySignature", file: File) => {
    const fd = new FormData();
    fd.append("logo", file);
    try {
      await api.patch(`/settings/company/logo?kind=${kind}`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      qc.invalidateQueries({ queryKey: ["companySettings"] });
      qc.invalidateQueries({ queryKey: ["companyPdfBrandingSettings"] });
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
      {/* 1. Salary Slip PDF Template Studio */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                Salary Slip Template Studio ({allTemplates.length} Designs)
              </CardTitle>
              <CardDescription className="text-xs">
                Preview live PDFs, clone &amp; edit with our drag-and-drop section builder, include/hide logo, bank details &amp; signatures, and activate globally or per branch.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openBuilder(allTemplates[0])}
                className={SECONDARY_ACTION_BTN}
              >
                <Plus className="h-3.5 w-3.5" />
                New Custom Template
              </button>
              <Button
                size="sm"
                disabled={saveM.isPending || Object.keys(draft).length === 0}
                onClick={() => saveM.mutate(draft)}
                className="h-9 gap-1.5"
              >
                {saveM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save Defaults
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Template Cards Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {allTemplates.map((tpl) => {
              const active = selectedTemplate === tpl.id;
              const assignedBranches = branches.filter((b) => b.payslipTemplate === tpl.id);
              return (
                <div
                  key={tpl.id}
                  className={`flex flex-col justify-between rounded-xl border p-3 transition-all ${
                    active
                      ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <div>
                    <div
                      className="mb-2.5 flex h-9 w-full items-center justify-between rounded-lg px-2.5 shadow-inner"
                      style={{
                        backgroundColor: `rgb(${tpl.headerBg.join(",")})`,
                        color: `rgb(${tpl.headerText.join(",")})`,
                      }}
                    >
                      <span className="text-[10px] font-bold tracking-wide">SALARY SLIP</span>
                      {active && (
                        <span className="inline-flex items-center gap-1 rounded bg-white/20 px-1.5 py-0.5 text-[9px] font-semibold">
                          <Check className="h-3 w-3" /> Global
                        </span>
                      )}
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground leading-snug">{tpl.name}</p>
                      <Badge variant={tpl.isCustom ? "default" : "secondary"} className="shrink-0 text-[9px]">
                        {tpl.isCustom ? "Custom" : tpl.badge}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">{tpl.description}</p>
                    {assignedBranches.length > 0 && (
                      <p className="mt-1.5 flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Building2 className="h-3 w-3 shrink-0" />
                        {assignedBranches.map((b) => b.name).join(", ")}
                      </p>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
                    <button
                      type="button"
                      onClick={() => openPreview(tpl)}
                      title="Live PDF Preview"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-50 px-2 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/30 dark:text-rose-300"
                    >
                      <Eye className="h-3 w-3" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => openBuilder(tpl)}
                      title="Edit in Drag-and-Drop Builder"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10px] font-semibold text-foreground hover:bg-muted"
                    >
                      <Pencil className="h-3 w-3" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClone(tpl)}
                      disabled={saveM.isPending}
                      title="Clone Template"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10px] font-semibold text-foreground hover:bg-muted"
                    >
                      <Copy className="h-3 w-3" /> Clone
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssignTpl(tpl)}
                      title="Assign to Branch"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10px] font-semibold text-foreground hover:bg-muted"
                    >
                      <Building2 className="h-3 w-3" /> Branch
                    </button>
                    {!active && (
                      <button
                        type="button"
                        onClick={() => handleActivateGlobal(tpl)}
                        disabled={saveM.isPending}
                        className="ml-auto inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-[10px] font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        <Check className="h-3 w-3" /> Activate
                      </button>
                    )}
                    {tpl.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustom(tpl.id)}
                        disabled={saveM.isPending}
                        title="Delete Custom Template"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-rose-500/30 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Global Address / Bank / Signature Defaults */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-muted/30 p-4 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-foreground">Default Company Address on PDF</span>
              <select
                className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                value={addressMode}
                onChange={(e) => setDraft((d) => ({ ...d, payslipAddressMode: e.target.value }))}
              >
                <option value="BRANCH">Branch Office location only</option>
                <option value="HQ">Head Office (HQ) only</option>
                <option value="BOTH">Both Head Office &amp; Branch</option>
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 pt-5 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={!!showBank}
                onChange={(e) => setDraft((d) => ({ ...d, payslipShowBankDetails: e.target.checked }))}
                className="h-4 w-4 accent-primary"
              />
              Show employee bank details on payslip
            </label>
            <label className="flex cursor-pointer items-center gap-2 pt-5 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={!!showSig}
                onChange={(e) => setDraft((d) => ({ ...d, payslipShowSignature: e.target.checked }))}
                className="h-4 w-4 accent-primary"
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
            Assign signatory name, designation, and signature image. Stamped on generated Salary Slips and PDF reports when &quot;Include authorized signature&quot; is enabled.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-border bg-background p-4">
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
              <button
                type="button"
                onClick={() => primaryFileRef.current?.click()}
                className={SECONDARY_ACTION_BTN}
              >
                <Upload className="h-3.5 w-3.5" /> Upload Signature
              </button>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-background p-4">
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
              <button
                type="button"
                onClick={() => secondaryFileRef.current?.click()}
                className={SECONDARY_ACTION_BTN}
              >
                <Upload className="h-3.5 w-3.5" /> Upload Signature
              </button>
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
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={!!lateEnabled}
              onChange={(e) => setDraft((d) => ({ ...d, latePenaltyEnabled: e.target.checked }))}
              className="h-4 w-4 accent-primary"
            />
            Enable automatic late-coming wages deduction during payroll generation
          </label>
          {lateEnabled && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-xs font-medium">Penalty Mode</span>
                <select
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                  value={lateMode}
                  onChange={(e) => setDraft((d) => ({ ...d, latePenaltyMode: e.target.value }))}
                >
                  <option value="PER_LATE_HALF_DAY">Every N lates = 0.5 day LOP</option>
                  <option value="PER_MINUTE">Per late minute (INR/min)</option>
                  <option value="FIXED_PER_LATE">Fixed INR per late day</option>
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
                <span className="text-xs font-medium">Rate (INR/min or INR/late)</span>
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

      {/* LIVE PDF PREVIEW MODAL */}
      <Dialog
        open={!!previewTpl}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewTpl(null);
            if (previewBlobUrl) {
              URL.revokeObjectURL(previewBlobUrl);
              setPreviewBlobUrl(null);
            }
          }
        }}
      >
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-hidden flex flex-col bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-rose-600" />
              Live PDF Preview — {previewTpl?.name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Rendered using your company logo, addresses, and authorized signatures with sample employee figures.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-[520px] overflow-hidden rounded-lg border border-border bg-muted/40">
            {previewLoading ? (
              <div className="flex h-full min-h-[520px] items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin text-primary" /> Rendering PDF preview...
              </div>
            ) : previewBlobUrl ? (
              <iframe title="Payslip PDF Preview" src={previewBlobUrl} className="h-[520px] w-full bg-white" />
            ) : (
              <div className="flex h-full min-h-[520px] items-center justify-center text-xs text-muted-foreground">
                No preview generated.
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            {previewTpl && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const tpl = previewTpl;
                    setPreviewTpl(null);
                    openBuilder(tpl);
                  }}
                  className={SECONDARY_ACTION_BTN}
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit in Builder
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleActivateGlobal(previewTpl);
                    setPreviewTpl(null);
                  }}
                  className={PRIMARY_ACTION_BTN}
                >
                  <Check className="h-3.5 w-3.5" /> Activate Globally
                </button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DRAG-AND-DROP TEMPLATE BUILDER DIALOG */}
      <Dialog
        open={!!editingTpl}
        onOpenChange={(open) => {
          if (!open) {
            setEditingTpl(null);
            if (builderPreviewUrl) {
              URL.revokeObjectURL(builderPreviewUrl);
              setBuilderPreviewUrl(null);
            }
          }
        }}
      >
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              Drag-and-Drop Salary Slip Builder
            </DialogTitle>
            <DialogDescription className="text-xs">
              Customize colors, layout, logo/bank/signature/address visibility, and drag sections into your preferred order. Click Refresh Preview to inspect the real A4 PDF.
            </DialogDescription>
          </DialogHeader>

          {editingTpl && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Left Column: Controls & Drag-and-Drop Section List */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-foreground">Template Name</span>
                    <Input
                      value={editingTpl.name}
                      onChange={(e) => setEditingTpl({ ...editingTpl, name: e.target.value })}
                      className="h-9 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-foreground">Layout Style</span>
                    <select
                      className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                      value={editingTpl.layout}
                      onChange={(e) =>
                        setEditingTpl({
                          ...editingTpl,
                          layout: e.target.value as PayslipTemplateMeta["layout"],
                        })
                      }
                    >
                      <option value="standard">Standard Corporate</option>
                      <option value="bordered">Formal Bordered Certificate</option>
                      <option value="minimal">Minimal Clean</option>
                      <option value="compact">Compact High-Density</option>
                      <option value="ledger">Dual-Column Ledger</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-foreground">Address Mode</span>
                    <select
                      className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                      value={editingTpl.addressMode || "BRANCH"}
                      onChange={(e) =>
                        setEditingTpl({
                          ...editingTpl,
                          addressMode: e.target.value as PayslipAddressMode,
                        })
                      }
                    >
                      <option value="BRANCH">Branch Office Only</option>
                      <option value="HQ">Head Office (HQ) Only</option>
                      <option value="BOTH">Both HQ &amp; Branch</option>
                    </select>
                  </label>
                </div>

                {/* Visibility Toggles */}
                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
                  {[
                    { key: "showLogo", label: "Show Company Logo", val: editingTpl.showLogo !== false },
                    { key: "defaultShowBank", label: "Show Bank Details", val: editingTpl.defaultShowBank },
                    { key: "showSignature", label: "Show Signatures", val: editingTpl.showSignature !== false },
                    {
                      key: "showEmployerContribs",
                      label: "Show Employer EPF/ESIC",
                      val: editingTpl.showEmployerContribs !== false,
                    },
                  ].map((opt) => (
                    <label key={opt.key} className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={opt.val}
                        onChange={(e) =>
                          setEditingTpl({ ...editingTpl, [opt.key]: e.target.checked })
                        }
                        className="h-4 w-4 accent-primary"
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>

                {/* Colors */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {[
                    { label: "Header Bg", key: "headerBg" as const },
                    { label: "Header Text", key: "headerText" as const },
                    { label: "Accent", key: "accent" as const },
                    { label: "Table Head Bg", key: "tableHeaderBg" as const },
                    { label: "Net Bar Bg", key: "netBg" as const },
                    { label: "Net Bar Text", key: "netText" as const },
                  ].map((c) => (
                    <label key={c.key} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs">
                      <span className="truncate font-medium text-foreground">{c.label}</span>
                      <input
                        type="color"
                        value={rgbToHex(editingTpl[c.key])}
                        onChange={(e) => {
                          const rgb = hexToRgb(e.target.value, editingTpl[c.key]);
                          setEditingTpl({
                            ...editingTpl,
                            [c.key]: rgb,
                            ...(c.key === "accent" ? { accentHex: e.target.value } : {}),
                          });
                        }}
                        className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                    </label>
                  ))}
                </div>

                {/* Drag-and-Drop Section Reorder List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Section Order (Drag &amp; Drop or use arrows)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTpl({ ...editingTpl, sectionOrder: [...DEFAULT_SECTION_ORDER] })
                      }
                      className="text-[11px] font-medium text-primary hover:underline"
                    >
                      Reset Order
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {(editingTpl.sectionOrder || DEFAULT_SECTION_ORDER).map((secKey: PayslipSectionKey, idx: number, arr) => {
                      const info = PAYSLIP_SECTION_LABELS[secKey];
                      return (
                        <div
                          key={secKey}
                          draggable
                          onDragStart={() => setDragIdx(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragIdx !== null && dragIdx !== idx) moveSection(dragIdx, idx);
                            setDragIdx(null);
                          }}
                          onDragEnd={() => setDragIdx(null)}
                          className={`flex cursor-grab items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-all active:cursor-grabbing ${
                            dragIdx === idx
                              ? "border-primary bg-primary/10 opacity-75"
                              : "border-border bg-background hover:border-primary/40"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-foreground">{info?.title || secKey}</p>
                              <p className="truncate text-[10px] text-muted-foreground">{info?.hint}</p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSection(idx, idx - 1)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border hover:bg-muted disabled:opacity-30"
                              aria-label="Move section up"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === arr.length - 1}
                              onClick={() => moveSection(idx, idx + 1)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border hover:bg-muted disabled:opacity-30"
                              aria-label="Move section down"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Column: Live PDF Preview */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">Live A4 PDF Preview</span>
                  <button
                    type="button"
                    onClick={() => void refreshBuilderPreview(editingTpl)}
                    disabled={builderPreviewLoading}
                    className={EXPORT_PDF_OUTLINE_BTN}
                  >
                    {builderPreviewLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Refresh Preview
                  </button>
                </div>
                <div className="flex-1 min-h-[480px] overflow-hidden rounded-xl border border-border bg-muted/40">
                  {builderPreviewLoading ? (
                    <div className="flex h-[480px] items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" /> Updating PDF...
                    </div>
                  ) : builderPreviewUrl ? (
                    <iframe
                      title="Template Builder Live PDF"
                      src={builderPreviewUrl}
                      className="h-[480px] w-full bg-white"
                    />
                  ) : (
                    <div className="flex h-[480px] items-center justify-center text-xs text-muted-foreground">
                      Click Refresh Preview to render.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-3 border-t border-border">
            <button type="button" onClick={() => setEditingTpl(null)} className={SECONDARY_ACTION_BTN}>
              Cancel
            </button>
            <button
              type="button"
              disabled={saveM.isPending}
              onClick={() => handleSaveBuilder(false)}
              className={SECONDARY_ACTION_BTN}
            >
              <Save className="h-3.5 w-3.5" /> Save Template
            </button>
            <button
              type="button"
              disabled={saveM.isPending}
              onClick={() => handleSaveBuilder(true)}
              className={PRIMARY_ACTION_BTN}
            >
              <Check className="h-3.5 w-3.5" /> Save &amp; Activate Globally
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ASSIGN TEMPLATE TO BRANCH DIALOG */}
      <Dialog open={!!assignTpl} onOpenChange={(open) => !open && setAssignTpl(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-primary" />
              Assign &quot;{assignTpl?.name}&quot; to Branches
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select which branches should override the global company payslip template with this design.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {branches.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No branches configured yet.
              </p>
            ) : (
              assignTpl &&
              branches.map((b) => {
                const isAssigned = b.payslipTemplate === assignTpl.id;
                const busy = assignBusyId === b.id;
                return (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{b.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {isAssigned
                          ? "Currently using this template"
                          : b.payslipTemplate
                            ? `Using: ${allTemplates.find((t) => t.id === b.payslipTemplate)?.name || b.payslipTemplate}`
                            : "Using global default"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAssignBranch(b.id, isAssigned ? null : assignTpl.id)}
                      className={isAssigned ? SECONDARY_ACTION_BTN : PRIMARY_ACTION_BTN}
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isAssigned ? (
                        "Reset to Global"
                      ) : (
                        "Assign"
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setAssignTpl(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
