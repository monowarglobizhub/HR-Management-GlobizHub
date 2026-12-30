"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Upload,
  FileSpreadsheet,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ArrowLeft,
  Download,
} from "lucide-react";
import { attendanceApi } from "@/lib/api/attendance";
import { useToast } from "@/components/ToastProvider";
import {
  EXPORT_EXCEL_OUTLINE_BTN,
  PRIMARY_ACTION_BTN,
  SECONDARY_ACTION_BTN,
} from "@/lib/ui-styles";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: () => void;
}

type FieldKey =
  | "employeeCode"
  | "email"
  | "date"
  | "checkInTime"
  | "checkOutTime"
  | "status"
  | "notes";

const FIELD_DEFS: Array<{
  key: FieldKey;
  label: string;
  required?: boolean;
  hint: string;
  aliases: string[];
}> = [
  {
    key: "employeeCode",
    label: "Employee Code",
    hint: "e.g. EMP001 (Code or Email required)",
    aliases: ["employeecode", "empcode", "code", "empid", "employeeid", "id", "staffcode"],
  },
  {
    key: "email",
    label: "Work Email",
    hint: "Fallback match if code is absent",
    aliases: ["email", "workemail", "mail", "emailaddress"],
  },
  {
    key: "date",
    label: "Attendance Date",
    required: true,
    hint: "YYYY-MM-DD or DD-MM-YYYY",
    aliases: ["date", "attendancedate", "workdate", "day", "punchdate"],
  },
  {
    key: "checkInTime",
    label: "Clock-In Time",
    hint: "09:30, 09:30 AM, or ISO",
    aliases: ["checkin", "checkintime", "clockin", "intime", "timein", "in", "punchin", "login"],
  },
  {
    key: "checkOutTime",
    label: "Clock-Out Time",
    hint: "18:30, 06:30 PM, or ISO",
    aliases: ["checkout", "checkouttime", "clockout", "outtime", "timeout", "out", "punchout", "logout"],
  },
  {
    key: "status",
    label: "Status",
    hint: "PRESENT / ABSENT / HALF_DAY / ON_LEAVE / P / A / L",
    aliases: ["status", "attendancestatus", "mark", "state"],
  },
  {
    key: "notes",
    label: "Notes / Remarks",
    hint: "Optional remarks",
    aliases: ["notes", "note", "remarks", "remark", "reason", "comment"],
  },
];

function normHeader(h: string): string {
  return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function formatCellValue(v: any): string {
  if (v == null) return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, "0");
    const d = String(v.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(v).trim();
}

export function BulkImportAttendanceModal({
  open,
  onOpenChange,
  onImported,
}: Props) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState("");
  const [rawGrid, setRawGrid] = useState<string[][]>([]);
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, number>>>({});
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{
    imported: number;
    updated: number;
    failed: number;
    total: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const reset = () => {
    setStep(1);
    setFileName("");
    setRawGrid([]);
    setHeaderRowIdx(0);
    setMapping({});
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClose = (next: boolean) => {
    if (!next && !importing) reset();
    onOpenChange(next);
  };

  const autoMapHeaders = (headers: string[]) => {
    const next: Partial<Record<FieldKey, number>> = {};
    const used = new Set<number>();
    for (const field of FIELD_DEFS) {
      const idx = headers.findIndex((h, i) => {
        if (used.has(i)) return false;
        const nh = normHeader(h);
        if (!nh) return false;
        return field.aliases.some((a) => nh === a || nh.includes(a));
      });
      if (idx >= 0) {
        next[field.key] = idx;
        used.add(idx);
      }
    }
    setMapping(next);
  };

  const handleFile = async (file: File) => {
    if (!file) return;
    setParsing(true);
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) throw new Error("The uploaded file has no sheets.");
      const sheet = wb.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, {
        header: 1,
        defval: "",
        raw: false,
      });
      const cleaned = matrix
        .map((r) => (Array.isArray(r) ? r.map(formatCellValue) : []))
        .filter((r) => r.some((cell) => cell.length > 0));
      if (cleaned.length < 2) {
        throw new Error("Need at least 1 header row and 1 data row.");
      }
      setFileName(file.name);
      setRawGrid(cleaned);
      setHeaderRowIdx(0);
      autoMapHeaders(cleaned[0]);
      setStep(2);
    } catch (err: any) {
      toast({ title: err?.message || "Could not read the uploaded spreadsheet.", variant: "error" });
    } finally {
      setParsing(false);
    }
  };

  const handleHeaderRowChange = (idx: number) => {
    setHeaderRowIdx(idx);
    if (rawGrid[idx]) autoMapHeaders(rawGrid[idx]);
  };

  const headers = useMemo(() => rawGrid[headerRowIdx] ?? [], [rawGrid, headerRowIdx]);
  const dataRows = useMemo(() => rawGrid.slice(headerRowIdx + 1), [rawGrid, headerRowIdx]);

  const mappedRows = useMemo(() => {
    return dataRows
      .map((r) => ({
        employeeCode: mapping.employeeCode != null ? r[mapping.employeeCode] || undefined : undefined,
        email: mapping.email != null ? r[mapping.email] || undefined : undefined,
        date: mapping.date != null ? r[mapping.date] || "" : "",
        checkInTime: mapping.checkInTime != null ? r[mapping.checkInTime] || undefined : undefined,
        checkOutTime: mapping.checkOutTime != null ? r[mapping.checkOutTime] || undefined : undefined,
        status: mapping.status != null ? r[mapping.status] || undefined : undefined,
        notes: mapping.notes != null ? r[mapping.notes] || undefined : undefined,
      }))
      .filter((r) => r.date || r.employeeCode || r.email);
  }, [dataRows, mapping]);

  const canProceedToPreview =
    mapping.date != null && (mapping.employeeCode != null || mapping.email != null);

  const handleDownloadSample = async () => {
    const XLSX = await import("xlsx");
    const sample = [
      {
        "Employee Code": "EMP001",
        "Work Email": "rahul@company.com",
        "Attendance Date": "2026-12-01",
        "Clock-In Time": "09:30",
        "Clock-Out Time": "18:30",
        Status: "PRESENT",
        Notes: "Imported historical punch",
      },
      {
        "Employee Code": "EMP002",
        "Work Email": "priya@company.com",
        "Attendance Date": "2026-12-01",
        "Clock-In Time": "10:15",
        "Clock-Out Time": "18:45",
        Status: "LATE",
        Notes: "Biometric export",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Attendance");
    XLSX.writeFile(wb, "GlobizHR_Attendance_Import_Template.xlsx");
  };

  const handleImport = async () => {
    if (!mappedRows.length) {
      toast({ title: "No valid rows found to import.", variant: "error" });
      return;
    }
    setImporting(true);
    try {
      const res = await attendanceApi.importAttendance(mappedRows.slice(0, 2000));
      setResult(res);
      setStep(4);
      if (res.imported + res.updated > 0) {
        toast({
          title: `Attendance imported: ${res.imported} added, ${res.updated} updated${res.failed ? `, ${res.failed} failed` : ""}.`,
          variant: "success",
        });
        onImported?.();
      } else {
        toast({ title: `Import finished with ${res.failed} errors.`, variant: "error" });
      }
    } catch (err: any) {
      toast({
        title: err?.response?.data?.message || err?.message || "Failed to import attendance.",
        variant: "error",
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            Import Historical Attendance
          </DialogTitle>
          <DialogDescription>
            Upload an Excel or CSV attendance sheet, map columns &amp; header row, preview, and import in IST (Asia/Kolkata).
          </DialogDescription>
        </DialogHeader>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs font-medium">
          {[
            { n: 1, label: "1. Upload File" },
            { n: 2, label: "2. Map Columns" },
            { n: 3, label: "3. Preview" },
            { n: 4, label: "4. Results" },
          ].map((s, idx) => (
            <React.Fragment key={s.n}>
              <span
                className={
                  step === s.n
                    ? "rounded-md bg-primary px-2 py-0.5 text-primary-foreground"
                    : step > s.n
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-muted-foreground"
                }
              >
                {s.label}
              </span>
              {idx < 3 && <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/60" />}
            </React.Fragment>
          ))}
        </div>

        {/* STEP 1 — UPLOAD */}
        {step === 1 && (
          <div className="space-y-4 py-2">
            <div
              onClick={() => fileInputRef.current?.click()}
              className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/30 px-6 py-10 text-center transition-colors hover:border-emerald-500/60 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/10"
            >
              {parsing ? (
                <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
              ) : (
                <Upload className="h-8 w-8 text-emerald-600" />
              )}
              <p className="mt-3 text-sm font-semibold text-foreground">
                {parsing ? "Reading spreadsheet..." : "Click to upload Excel (.xlsx, .xls) or CSV"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Supports up to 2,000 rows per batch. Dates in YYYY-MM-DD or DD-MM-YYYY; times in HH:MM or 09:30 AM.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-4 py-3">
              <div className="text-xs text-muted-foreground">
                Need a clean starting file with ready-made column headers?
              </div>
              <button type="button" onClick={handleDownloadSample} className={EXPORT_EXCEL_OUTLINE_BTN}>
                <Download className="h-3.5 w-3.5" />
                Download Sample Template
              </button>
            </div>
          </div>
        )}

        {/* STEP 2 — COLUMN & ROW MAPPING */}
        {step === 2 && (
          <div className="space-y-4 py-2">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs">
              <span className="font-medium text-foreground">
                File: <span className="text-emerald-600 dark:text-emerald-400">{fileName}</span> ({rawGrid.length} non-empty rows)
              </span>
              <label className="flex items-center gap-2 text-muted-foreground">
                <span>Header row:</span>
                <select
                  value={headerRowIdx}
                  onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                >
                  {rawGrid.slice(0, Math.min(8, rawGrid.length)).map((row, idx) => (
                    <option key={idx} value={idx}>
                      Row {idx + 1}: {row.slice(0, 3).filter(Boolean).join(" | ").slice(0, 36)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {FIELD_DEFS.map((field) => (
                <div
                  key={field.key}
                  className="rounded-lg border border-border bg-background p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      {field.label}
                      {field.required && <span className="ml-1 text-rose-500">*</span>}
                    </label>
                    {mapping[field.key] != null && (
                      <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        Mapped
                      </span>
                    )}
                  </div>
                  <select
                    value={mapping[field.key] ?? ""}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value === "" ? undefined : Number(e.target.value),
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-xs text-foreground"
                  >
                    <option value="">— Ignore / Not in file —</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        Col {i + 1}: {h || `(Column ${i + 1})`}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-muted-foreground">{field.hint}</p>
                </div>
              ))}
            </div>

            {!canProceedToPreview && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Map <strong>Attendance Date</strong> and at least one of <strong>Employee Code</strong> or <strong>Work Email</strong> to continue.
              </div>
            )}
          </div>
        )}

        {/* STEP 3 — PREVIEW */}
        {step === 3 && (
          <div className="space-y-4 py-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Showing first {Math.min(8, mappedRows.length)} of <strong className="text-foreground">{mappedRows.length}</strong> rows to import. Existing punches on the same date will be updated.
              </span>
              {mappedRows.length > 2000 && (
                <span className="font-semibold text-amber-600">Only first 2,000 rows will be sent.</span>
              )}
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/70 text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Emp Code</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">In</th>
                    <th className="px-3 py-2">Out</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {mappedRows.slice(0, 8).map((r, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-mono">{r.employeeCode || "—"}</td>
                      <td className="px-3 py-2">{r.email || "—"}</td>
                      <td className="px-3 py-2 font-medium">{r.date || "—"}</td>
                      <td className="px-3 py-2">{r.checkInTime || "—"}</td>
                      <td className="px-3 py-2">{r.checkOutTime || "—"}</td>
                      <td className="px-3 py-2">{r.status || "Auto"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STEP 4 — RESULTS */}
        {step === 4 && result && (
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 p-3 text-center dark:bg-emerald-950/30">
                <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{result.imported}</p>
                <p className="text-xs text-muted-foreground">New Records</p>
              </div>
              <div className="rounded-lg border border-blue-500/30 bg-blue-50 p-3 text-center dark:bg-blue-950/30">
                <p className="text-2xl font-bold text-blue-700 dark:text-blue-300">{result.updated}</p>
                <p className="text-xs text-muted-foreground">Updated</p>
              </div>
              <div className="rounded-lg border border-rose-500/30 bg-rose-50 p-3 text-center dark:bg-rose-950/30">
                <p className="text-2xl font-bold text-rose-700 dark:text-rose-300">{result.failed}</p>
                <p className="text-xs text-muted-foreground">Failed</p>
              </div>
            </div>

            {result.errors.length > 0 ? (
              <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-muted text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 w-20">Row</th>
                      <th className="px-3 py-2">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {result.errors.map((e, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-mono text-rose-600">#{e.row}</td>
                        <td className="px-3 py-1.5 text-foreground">{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                All {result.total} attendance rows were imported cleanly!
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {step === 2 && (
            <>
              <button type="button" onClick={() => setStep(1)} className={SECONDARY_ACTION_BTN}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="button"
                disabled={!canProceedToPreview}
                onClick={() => setStep(3)}
                className={PRIMARY_ACTION_BTN}
              >
                Preview Rows
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <button type="button" onClick={() => setStep(2)} className={SECONDARY_ACTION_BTN}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={handleImport}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {importing ? "Importing..." : `Import ${Math.min(2000, mappedRows.length)} Rows`}
              </button>
            </>
          )}
          {step === 4 && (
            <Button onClick={() => handleClose(false)} className="h-9">
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
