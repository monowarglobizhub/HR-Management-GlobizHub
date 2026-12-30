"use client";

/**
 * v3.51.0 — Bulk payroll import modals.
 *
 * Two modes:
 *  · "salary-structures" → POST /payroll/import/salary-structures
 *      upserts each employee's salary structure (matched by employeeCode or email)
 *  · "historical"        → POST /payroll/import/historical
 *      imports old/monthly payroll records (marked PAID) for payroll history
 *
 * Accepts .xlsx / .xls / .csv files; the first sheet is read, headers are
 * normalised (case/space-insensitive) and rows are previewed before import.
 */
import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Upload, CheckCircle2, AlertTriangle, FileSpreadsheet } from "lucide-react";
import { payrollApi } from "@/lib/api/payroll";

const STRUCTURE_COLUMNS = [
  "employeeCode", "email", "basicSalary", "dearnessAllowance", "hra",
  "conveyanceAllowance", "medicalAllowance", "specialAllowance", "otherAllowances",
  "employeePf", "pfContribution", "esicEmployee", "esicEmployer",
  "professionalTax", "taxDeduction", "loanDeduction",
];

const HISTORICAL_COLUMNS = [
  "employeeCode", "email", "month", "year", "totalWorkingDays", "presentDays",
  "unpaidLeaves", "basicPay", "allowances", "deductions", "netSalary",
  "employeePf", "employerPf", "employeeEsi", "employerEsi", "tdsDeduction",
  "status", "paymentMode", "paymentRef", "paidDate",
];

// Header normalisation: "Basic Salary" / "basic salary" / "BASIC_SALARY" → basicSalary
const normaliseKey = (k: string) =>
  String(k || "").trim().toLowerCase().replace(/[\s_-]+/g, "");

function normaliseRow(row: Record<string, any>, wanted: string[]): Record<string, any> {
  const map: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    map[normaliseKey(k)] = v;
  }
  const out: Record<string, any> = {};
  for (const col of wanted) {
    const v = map[normaliseKey(col)];
    if (v !== undefined && v !== null && v !== "") out[col] = v;
  }
  // Common aliases
  if (out.pfContribution === undefined && out.employeePf !== undefined) {
    out.pfContribution = out.employeePf;
  }
  return out;
}

export function PayrollImportModal({
  open,
  onOpenChange,
  mode,
}: {
  open: boolean;
  onOpenChange: (op: boolean) => void;
  mode: "salary-structures" | "historical";
}) {
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState("");
  const [result, setResult] = useState<{
    saved: number;
    failed: number;
    errors: Array<{ row: number; reason: string }>;
  } | null>(null);
  const [importing, setImporting] = useState(false);

  const wanted = mode === "salary-structures" ? STRUCTURE_COLUMNS : HISTORICAL_COLUMNS;

  const reset = () => {
    setRows([]);
    setFileName("");
    setParseError("");
    setResult(null);
    setParsing(false);
    setImporting(false);
  };

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setParsing(true);
    setParseError("");
    setResult(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: "" });
      const clean = raw
        .map((r) => normaliseRow(r, wanted))
        .filter((r) => Object.keys(r).length > 0);
      if (clean.length === 0) {
        setParseError("No data rows found. Check that the header row uses the expected column names.");
      } else {
        setRows(clean);
        setFileName(file.name);
      }
    } catch (e: any) {
      setParseError(e?.message || "Could not parse the file.");
    } finally {
      setParsing(false);
    }
  };

  const runImport = async () => {
    if (rows.length === 0) return;
    setImporting(true);
    try {
      const res =
        mode === "salary-structures"
          ? await payrollApi.importSalaryStructures(rows)
          : await payrollApi.importHistoricalPayrolls(rows);
      setResult(res);
    } catch (e: any) {
      setParseError(e?.response?.data?.message || e?.message || "Import failed");
    } finally {
      setImporting(false);
    }
  };

  const preview = useMemo(() => rows.slice(0, 8), [rows]);
  const previewCols = useMemo(() => {
    if (rows.length === 0) return [];
    return wanted.filter((c) => rows.some((r) => r[c] !== undefined));
  }, [rows, wanted]);

  return (
    <Dialog
      open={open}
      onOpenChange={(op) => {
        if (!op) reset();
        onOpenChange(op);
      }}
    >
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            {mode === "salary-structures"
              ? "Bulk Import Salary Structures"
              : "Bulk Import Historical Payrolls"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {mode === "salary-structures"
              ? "Upload an Excel/CSV file with one row per employee. Rows are matched by employeeCode or email and the salary structure is upserted — existing values are overwritten."
              : "Upload an Excel/CSV file with old payroll months (one row per employee-month). Records are marked PAID so the payroll history, registers and Form 16 data stay complete."}
          </DialogDescription>
        </DialogHeader>

        {/* COLUMN HINTS */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 space-y-1">
          <p className="font-semibold text-slate-700">Expected columns (case-insensitive, extras ignored):</p>
          <p className="font-mono leading-relaxed break-words">{wanted.join(",  ")}</p>
          {mode === "salary-structures" ? (
            <p>employeeCode or email is required to find the employee; numeric columns are ₹ monthly amounts.</p>
          ) : (
            <p>month (1-12) and year are required; netSalary defaults to basicPay + allowances − deductions when omitted; status defaults to PAID; paidDate accepts dd-mm-yyyy or yyyy-mm-dd.</p>
          )}
        </div>

        {/* FILE PICKER */}
        <div className="space-y-2">
          <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer w-full justify-center">
            {parsing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {fileName ? `Loaded ${fileName} — ${rows.length} row(s)` : "Choose .xlsx / .csv file"}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                reset();
                handleFile(e.target.files?.[0] || null);
              }}
            />
          </label>
          {parseError && (
            <p className="text-xs text-rose-600 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> {parseError}
            </p>
          )}
        </div>

        {/* PREVIEW */}
        {preview.length > 0 && !result && (
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 text-[11px] font-semibold text-slate-600">
              Preview (first {preview.length} of {rows.length} rows)
            </div>
            <div className="max-h-48 overflow-auto">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50 sticky top-0">
                  <tr>
                    {previewCols.map((c) => (
                      <th key={c} className="px-2 py-1.5 text-left font-semibold text-slate-600 border-b whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className="border-b border-slate-50">
                      {previewCols.map((c) => (
                        <td key={c} className="px-2 py-1 whitespace-nowrap text-slate-700">
                          {String(r[c] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* RESULT */}
        {result && (
          <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-2">
            <p className="flex items-center gap-1.5 font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4" /> {result.saved} row(s) imported successfully
              {result.failed > 0 ? `, ${result.failed} failed` : ""}
            </p>
            {result.errors?.length > 0 && (
              <div className="max-h-40 overflow-auto rounded border border-rose-100 bg-rose-50/50 p-2 space-y-1">
                {result.errors.map((er, i) => (
                  <p key={i} className="text-[11px] text-rose-700">
                    Row {er.row}: {er.reason}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
          >
            Close
          </Button>
          <Button
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
            disabled={rows.length === 0 || importing || !!result}
            onClick={runImport}
          >
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin mr-1" />
            ) : (
              <Upload className="w-4 h-4 mr-1" />
            )}
            Import {rows.length || ""} row(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
