"use client";

import React, { useMemo, useState } from "react";
import {
  ScanLine,
  FileCheck2,
  Receipt,
  FileSearch,
  IdCard,
  Upload,
  ScanText,
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowRight,
  Info,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ComingSoonCard, ComingSoonBadge } from "@/components/common/ComingSoon";
import { OCR_VALIDATORS, type ValidationResult } from "@/lib/ocr/validators";

export default function OcrAssistantPage() {
  // Document verifier
  const [fieldKey, setFieldKey] = useState("pan");
  const [value, setValue] = useState("");
  const validator = OCR_VALIDATORS.find((v) => v.key === fieldKey) ?? OCR_VALIDATORS[0];
  const result: ValidationResult | null = useMemo(
    () => (value.trim() ? validator.run(value) : null),
    [validator, value],
  );

  // Receipt scanner (simulated preview flow behind Coming Soon)
  const [scanState, setScanState] = useState<"idle" | "scanning" | "done">("idle");
  const startScan = () => {
    setScanState("scanning");
    window.setTimeout(() => setScanState("done"), 1600);
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-primary/10 p-2.5">
            <ScanLine className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
              OCR Assistant <ComingSoonBadge />
            </h1>
            <p className="text-sm text-muted-foreground">
              Document intelligence for onboarding, payroll KYC and expenses
            </p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/workspace/ai">
            AI Studio <ArrowRight className="ml-1.5 h-4 w-4" />
          </Link>
        </Button>
      </div>

      <Tabs defaultValue="verify">
        <TabsList className="flex-wrap">
          <TabsTrigger value="verify">
            <FileCheck2 className="mr-1.5 h-4 w-4" /> Document Verifier
          </TabsTrigger>
          <TabsTrigger value="receipts">
            <Receipt className="mr-1.5 h-4 w-4" /> Receipt Scanner
          </TabsTrigger>
          <TabsTrigger value="resume">
            <FileSearch className="mr-1.5 h-4 w-4" /> Resume OCR
          </TabsTrigger>
          <TabsTrigger value="id">
            <IdCard className="mr-1.5 h-4 w-4" /> ID Verification
          </TabsTrigger>
        </TabsList>

        {/* ---------------- Document verifier (live) ---------------- */}
        <TabsContent value="verify" className="mt-4 space-y-4">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div>
                <Label>Identifier type</Label>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {OCR_VALIDATORS.map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => {
                        setFieldKey(v.key);
                        setValue("");
                      }}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        fieldKey === v.key
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-separator text-muted-foreground hover:bg-muted/60"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="max-w-sm space-y-1">
                <Label>Value to validate</Label>
                <Input
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={validator.placeholder}
                />
              </div>
              {result && (
                <div
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                    result.valid
                      ? "border-emerald-500/30 bg-emerald-500/5"
                      : "border-red-500/30 bg-red-500/5"
                  }`}
                >
                  {result.valid ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  )}
                  <div className="text-sm">
                    <span className="font-medium">{result.field}: </span>
                    {result.message}
                  </div>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                <ShieldCheck className="inline h-3.5 w-3.5 mr-1" />
                Aadhaar uses the real Verhoeff checksum, GSTIN the official mod-36 check digit — validation runs
                on-device. When OCR extraction ships, scanned documents will feed these checks automatically.
              </p>
            </CardContent>
          </Card>
          <ComingSoonCard
            icon={ScanText}
            title="Batch document verification"
            description="Drop a folder of employee documents — every identifier is extracted via OCR, validated with these checksums and queued for HR review."
          />
        </TabsContent>

        {/* ---------------- Receipt scanner ---------------- */}
        <TabsContent value="receipts" className="mt-4 space-y-4">
          <Card className="border-dashed">
            <CardContent className="p-6 space-y-4 text-center">
              <ComingSoonBadge className="mx-auto" />
              <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-2xl bg-muted">
                <Upload className="h-8 w-8 text-muted-foreground" />
              </div>
              <div>
                <div className="font-medium">Scan receipts & invoices</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  Snap or upload a receipt — vendor, amount, date, tax breakup (GST/VAT) and category are extracted
                  and pre-filled into your expense claim.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2">
                <Button size="sm" variant="outline" onClick={startScan} disabled={scanState === "scanning"}>
                  {scanState === "scanning" ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Processing…
                    </>
                  ) : (
                    <>
                      <ScanText className="mr-1.5 h-4 w-4" /> Preview extraction
                    </>
                  )}
                </Button>
              </div>
              {scanState === "done" && (
                <div className="mx-auto max-w-md rounded-lg border bg-muted/30 p-3 text-left">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-amber-600">
                    <Info className="h-3.5 w-3.5" /> Simulated output — real extraction ships with the OCR service
                  </div>
                  <pre className="overflow-x-auto text-xs leading-relaxed text-muted-foreground">{`{
  "vendor": "Skyline Cabs Pvt Ltd",
  "date": "2026-11-28",
  "amount": 1450.00,
  "tax": { "type": "GST", "rate": "5%", "amount": 69.05 },
  "category": "Travel - Local Conveyance",
  "matches_expense_policy": true,
  "receipt_quality": "good"
}`}</pre>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------- Resume OCR ---------------- */}
        <TabsContent value="resume" className="mt-4 space-y-4">
          <Card className="border-dashed">
            <CardContent className="p-6 space-y-3 text-center">
              <ComingSoonBadge className="mx-auto" />
              <FileSearch className="mx-auto h-10 w-10 text-muted-foreground" />
              <div>
                <div className="font-medium">OCR for PDFs & image resumes</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  Multi-format resume extraction (PDF, DOCX, images) feeding the same fit-scoring engine used by
                  the Resume Screener.
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/workspace/ai">
                  Use the text-based Resume Screener now <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------- ID verification ---------------- */}
        <TabsContent value="id" className="mt-4 space-y-4">
          <Card className="border-dashed">
            <CardContent className="p-6 space-y-3 text-center">
              <ComingSoonBadge className="mx-auto" />
              <IdCard className="mx-auto h-10 w-10 text-muted-foreground" />
              <div>
                <div className="font-medium">ID document verification & liveness</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  Photograph-based Aadhaar/PAN/passport verification with tamper detection and liveness match for
                  day-one-ready digital onboarding across 50+ document types.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
