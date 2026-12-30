"use client";

import { useEffect, useState, useRef } from "react";
import api, { employeesApi } from "@/lib/api";
import { downloadEmployeeBlob } from "@/lib/api/employees";
import {
  Upload,
  FileSpreadsheet,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Search,
  Users,
  Download,
  X,
  UserCheck,
  AlertTriangle,
  SlidersHorizontal,
  ArrowRight,
  Layers,
} from "lucide-react";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  parseEmployeeFile,
  applyColumnMapping,
  autoDetectMapping,
  SYSTEM_FIELDS,
  ColumnMapping,
  ParsedEmployeeRow,
  ParseResult,
  downloadSampleCsvTemplate,
  downloadSampleExcelTemplate,
} from "@/lib/bulkEmployeeParser";

interface BulkImportEmployeesModalProps {
  onImportSuccess?: () => void;
  // v3.22: branch context from the directory page — the NAME of the currently
  // selected branch, or null/undefined when "All Branches" is active. When set,
  // it is the fallback for rows whose mapped Branch cell is empty (a value in
  // the file always wins); when null, rows without a branch import branchless
  // with a per-row warning.
  fallbackBranchName?: string | null;
}

interface ImportSummary {
  totalProcessed: number;
  importedCount: number;
  skippedCount: number;
  imported: Array<{
    id: string;
    email: string;
    name: string;
    warnings?: string[];
  }>;
  skipped: Array<{ email: string; reason: string }>;
}

type WizardStep = "upload" | "preview" | "mapping";

// Salary basis sent as the top-level default for rows without their own
// "Salary Basis" column (a per-row value in the file always wins)
type SalaryBasisOption = "GROSS" | "BASIC" | "CTC_ANNUAL" | "NONE";

export function BulkImportEmployeesModal({
  onImportSuccess,
  fallbackBranchName,
}: BulkImportEmployeesModalProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<WizardStep>("upload");
  const [isParsing, setIsParsing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // File Inputs
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Parsed Preview State
  const [previewData, setPreviewData] = useState<ParseResult | null>(null);
  const [previewRows, setPreviewRows] = useState<ParsedEmployeeRow[]>([]);
  // v3.24.0 — multi-sheet workbooks: assign each sheet to a branch, skip
  // sheets you don't want, and upload once.
  const [sheetBranch, setSheetBranch] = useState<Record<string, string>>({});
  const [skipSheets, setSkipSheets] = useState<Record<string, boolean>>({});
  const [branchOptions, setBranchOptions] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    api
      .get("/organization/branches")
      .then((r) => setBranchOptions(r.data ?? []))
      .catch(() => {});
  }, []);
  // v3.39.0 — salary templates for the import mapping selector
  useEffect(() => {
    api
      .get("/payroll/templates")
      .then((r) => setSalaryTemplates(Array.isArray(r.data) ? r.data : []))
      .catch(() => {});
  }, []);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [removedEmails, setRemovedEmails] = useState<Set<string>>(new Set());
  const [searchFilter, setSearchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "VALID" | "INVALID">("ALL");
  const [salaryBasis, setSalaryBasis] = useState<SalaryBasisOption>("GROSS");
  // v3.39.0 — salary-template mapping: pick a company SalaryTemplate and the
  // imported salaries are split per the template (Basic/HRA/DA % of CTC,
  // employer PF % of Basic, fixed allowances). Component columns mapped in
  // the mapping step (Monthly Basic/HRA/DA/..., PF Employer, Prof. Tax,
  // TDS) override the computed values per component.
  const [salaryTemplates, setSalaryTemplates] = useState<Array<{ id: string; name: string }>>([]);
  const [salaryTemplateId, setSalaryTemplateId] = useState("");

  // v3.28.0 — smarter import controls
  // Which row holds the headers (some exports carry title/meta rows above).
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  // Default branch for rows whose Branch cell is empty (file value wins).
  const [defaultBranchId, setDefaultBranchId] = useState<string>("");
  // Import scope: every valid row, or a custom selection made in the table.
  const [selectionMode, setSelectionMode] = useState<"all" | "custom">("all");
  const [selectedRowIdx, setSelectedRowIdx] = useState<Set<number>>(new Set());

  // Post-Import Result State
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);

  const fileColumns = previewData?.columns ?? [];

  // v3.28.0 — a mapped "Full Name (auto-split)" column satisfies the
  // First/Last name requirement, so single-name-column files can import.
  const missingRequired = SYSTEM_FIELDS.filter((field) => {
    if (!field.required) return false;
    if (field.key === "firstName" || field.key === "lastName") {
      return !(
        mapping?.fullName ||
        mapping?.firstName ||
        mapping?.lastName
      );
    }
    return !(mapping?.[field.key] ?? "");
  });

  const resetState = () => {
    setStep("upload");
    setPreviewData(null);
    setPreviewRows([]);
    setMapping(null);
    setRemovedEmails(new Set());
    setSearchFilter("");
    setStatusFilter("ALL");
    setSalaryBasis("GROSS");
    setSalaryTemplateId("");
    setUploadedFile(null);
    setHeaderRowIndex(0);
    setDefaultBranchId("");
    setSelectionMode("all");
    setSelectedRowIdx(new Set());
    setParseError(null);
    setImportSummary(null);
    setIsParsing(false);
    setIsSubmitting(false);
  };

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      resetState();
    }
  };

  const runParse = async (file: File, headerRow: number) => {
    setIsParsing(true);
    setParseError(null);
    setImportSummary(null);
    try {
      const result = await parseEmployeeFile(file, { headerRowIndex: headerRow });
      setUploadedFile(file);
      setHeaderRowIndex(headerRow);
      setPreviewData(result);
      // v3.40.1 — import EVERY sheet: the top-level rows only ever held
      // the FIRST sheet, so extra sheets showed in the picker but never
      // reached the import payload. Merge all sheets (branch-wise
      // workbooks route each sheet via the sheet → branch assignment).
      const allRows =
        result.sheets && result.sheets.length
          ? result.sheets.flatMap((sh) => sh.rows)
          : result.rows;
      setPreviewRows(allRows);

      // v3.24.0 — auto-suggest sheet → branch by name overlap
      // ("AMBUR-L" → branch "Ambur"); the user can override each one.
      if (result.sheets && result.sheets.length > 1) {
        const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
        const init: Record<string, string> = {};
        for (const sh of result.sheets) {
          const nSheet = norm(sh.sheetName);
          const match = branchOptions.find(
            (b) => nSheet.includes(norm(b.name)) || norm(b.name).includes(nSheet.replace(/l$/, "")),
          );
          init[sh.sheetName] = match?.id ?? "";
        }
        setSheetBranch(init);
        setSkipSheets({});
      }
      setMapping(
        result.autoMapping ??
          autoDetectMapping(result.columns ?? [])
      );
      setRemovedEmails(new Set());
      setSearchFilter("");
      setStatusFilter("ALL");
      setStep("preview");
    } catch (err: any) {
      console.error("Failed to parse file:", err);
      setParseError(err.message || "Failed to parse the uploaded file.");
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
    e.target.value = "";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      const name = file.name.toLowerCase();
      if (name.endsWith(".xlsx") || name.endsWith(".xls") || name.endsWith(".csv")) {
        handleFileProcess(file);
      } else {
        setParseError("Please upload a valid Excel (.xlsx, .xls) or CSV (.csv) file.");
      }
    }
  };

  const handleRemoveRow = (row: ParsedEmployeeRow) => {
    setPreviewRows((prev) => prev.filter((r) => r.id !== row.id));
    if (row.email) {
      setRemovedEmails((prev) => new Set(prev).add(row.email));
    }
  };

  // Re-maps the parsed rows whenever the user adjusts a column select
  const handleMappingChange = (key: keyof ColumnMapping, column: string) => {
    if (!previewData || !mapping) return;
    const nextMapping: ColumnMapping = { ...mapping, [key]: column };
    setMapping(nextMapping);
    const remapped = applyColumnMapping(previewData, nextMapping);
    // v3.40.1 — keep ALL sheets after a re-map (first sheet re-mapped with
    // the user's columns, the rest rebuilt with their own auto-mapping).
    const allRows =
      remapped.sheets && remapped.sheets.length
        ? remapped.sheets.flatMap((sh) => sh.rows)
        : remapped.rows;
    setPreviewRows(allRows.filter((r) => !removedEmails.has(r.email)));
  };

  const validRows = previewRows.filter(
    (r) => r.isValid && !(r.sheetName && skipSheets[r.sheetName])
  );
  const invalidRows = previewRows.filter((r) => !r.isValid);

  const displayedRows = previewRows.filter((r) => {
    if (statusFilter === "VALID" && !r.isValid) return false;
    if (statusFilter === "INVALID" && r.isValid) return false;
    if (searchFilter.trim()) {
      const query = searchFilter.toLowerCase();
      return (
        r.firstName.toLowerCase().includes(query) ||
        r.lastName.toLowerCase().includes(query) ||
        r.email.toLowerCase().includes(query) ||
        r.department.toLowerCase().includes(query) ||
        r.designation.toLowerCase().includes(query) ||
        r.branch?.toLowerCase().includes(query) ||
        r.employeeCode?.toLowerCase().includes(query) ||
        (r.role || "").toLowerCase().includes(query)
      );
    }
    return true;
  });

  // New file always restarts at the first row
  const handleFileProcess = (file: File) => runParse(file, 0);

  // v3.28.0 — re-parse with a different header row
  const changeHeaderRow = async (rowIdx: number) => {
    if (!uploadedFile || rowIdx === headerRowIndex) return;
    setSelectedRowIdx(new Set());
    setSelectionMode("all");
    await runParse(uploadedFile, rowIdx);
  };

  // v3.28.0 — prefill the default branch from the page context (or the only
  // branch when the org has exactly one) and resolve its name for payloads.
  useEffect(() => {
    if (defaultBranchId) return;
    if (fallbackBranchName) {
      const match = branchOptions.find(
        (b) => b.name.toLowerCase() === fallbackBranchName.toLowerCase()
      );
      if (match) {
        setDefaultBranchId(match.id);
        return;
      }
    }
    if (branchOptions.length === 1) setDefaultBranchId(branchOptions[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchOptions, fallbackBranchName]);

  const defaultBranchName =
    branchOptions.find((b) => b.id === defaultBranchId)?.name ||
    fallbackBranchName ||
    null;

  // Client-side row warnings shown in the mapping preview: parser warnings
  // (e.g. unrecognized dates) plus the branchless-row warning when no branch
  // fallback exists at all.
  const rowPreviewWarnings = (row: ParsedEmployeeRow): string[] => {
    const list = [...(row.warnings ?? [])];
    if (!defaultBranchName && !(row.branch ?? "").trim()) {
      list.push("No branch in file and no default branch chosen — will import without branch");
    }
    return list;
  };

  // v3.28.0 — rows that will actually be imported (All or the custom pick)
  const rowsToImport =
    selectionMode === "all"
      ? validRows
      : validRows.filter((r) => selectedRowIdx.has(previewRows.indexOf(r)));

  const toggleRowSelected = (idx: number) =>
    setSelectedRowIdx((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  const selectShownRows = () =>
    setSelectedRowIdx(
      new Set(displayedRows.map((r) => previewRows.indexOf(r)))
    );

  const clearRowSelection = () => setSelectedRowIdx(new Set());

  // v3.22: the standard template is served by the backend
  // (GET /employees/import-template — "Employees" + "Instructions" sheets);
  // falls back to the locally generated template when the API is unreachable.
  const handleDownloadExcelTemplate = async () => {
    try {
      const res = await employeesApi.downloadImportTemplate();
      downloadEmployeeBlob(res, "employees-import-template.xlsx");
    } catch (err) {
      console.error("Falling back to the local Excel template:", err);
      downloadSampleExcelTemplate();
    }
  };

  const handleExecuteImport = async () => {
    if (rowsToImport.length === 0) return;
    setIsSubmitting(true);
    setParseError(null);

    try {
      const payload = rowsToImport.map((r) => ({
        firstName: r.firstName || undefined,
        lastName: r.lastName || undefined,
        email: r.email,
        phone: r.phone || undefined,
        department: r.department || undefined,
        designation: r.designation || undefined,
        role: r.role || "EMPLOYEE",
        // v3.22 enrichment columns passed through to the backend
        employeeCode: r.employeeCode?.trim() || undefined,
        // Branch fallback: a specific page-branch pre-fills empty cells;
        // with "All Branches" the file value is the only source.
        // v3.24.0 — a sheet-level branch assignment wins over the file's
        // own Branch column (that's the point of sheet→branch mapping)
        branch:
          (r.sheetName && sheetBranch[r.sheetName]) ||
          r.branch?.trim() ||
          defaultBranchName ||
          undefined,
        joiningDate: r.joiningDate || undefined,
        employmentType: r.employmentType?.trim() || undefined,
        // Journey & salary columns parsed from the file (all optional)
        salary: r.salary?.trim() || undefined,
        salaryBasis: r.salaryBasis?.trim() || undefined,
        // v3.39.0 — salary-template component columns (monthly INR amounts;
        // ctcAnnual yearly). Empty cells fall back to the template math.
        ctcAnnual: r.ctcAnnual?.trim() || undefined,
        monthlyBasic: r.monthlyBasic?.trim() || undefined,
        monthlyHra: r.monthlyHra?.trim() || undefined,
        monthlyDa: r.monthlyDa?.trim() || undefined,
        monthlyConveyance: r.monthlyConveyance?.trim() || undefined,
        monthlyMedical: r.monthlyMedical?.trim() || undefined,
        monthlySpecial: r.monthlySpecial?.trim() || undefined,
        pfEmployerMonthly: r.pfEmployerMonthly?.trim() || undefined,
        professionalTaxMonthly: r.professionalTaxMonthly?.trim() || undefined,
        tdsMonthly: r.tdsMonthly?.trim() || undefined,
        // v3.40.1 — ESIC / employee PF / loan instalment lines
        pfEmployeeMonthly: r.pfEmployeeMonthly?.trim() || undefined,
        esicEmployeeMonthly: r.esicEmployeeMonthly?.trim() || undefined,
        esicEmployerMonthly: r.esicEmployerMonthly?.trim() || undefined,
        loanDeductionMonthly: r.loanDeductionMonthly?.trim() || undefined,
        probationMonths: r.probationMonths?.trim() || undefined,
        uanNumber: r.uanNumber?.trim() || undefined,
        pfAccountNumber: r.pfAccountNumber?.trim() || undefined,
        // v3.43.0 — bank details columns (encrypted at rest server-side)
        bankName: r.bankName?.trim() || undefined,
        accountNumber: r.accountNumber?.trim() || undefined,
        ifscCode: r.ifscCode?.trim().toUpperCase() || undefined,
        panNumber: r.panNumber?.trim().toUpperCase() || undefined,
        gender: r.gender?.trim() || undefined,
      }));

      // salaryBasis (top level) = default basis for rows without their own;
      // rows carrying a Salary Basis column override it on the backend.
      const res = await api.post("/employees/bulk-import", {
        salaryBasis,
        // v3.39.0 — optional salary template drives the component math
        ...(salaryTemplateId ? { salaryTemplateId } : {}),
        employees: payload,
      });
      setImportSummary(res.data);
      if (onImportSuccess) {
        onImportSuccess();
      }
    } catch (err: any) {
      console.error("Bulk import failed:", err);
      setParseError(
        err?.response?.data?.message || err.message || "Failed to process bulk import.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger className="inline-flex h-9 items-center justify-center rounded-[10px] border border-border bg-card px-3.5 text-[14px] font-medium whitespace-nowrap text-foreground transition-all hover:bg-muted/50 apple-shadow-sm active:scale-[0.98] cursor-pointer">
        <Upload className="mr-2 h-4 w-4 text-primary" />
        <span>Bulk Import</span>
      </DialogTrigger>

      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-6 rounded-2xl overflow-hidden bg-card border-border">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-xl font-bold flex items-center gap-2 text-foreground">
            <Users className="h-5 w-5 text-primary" />
            Bulk Import & Invite Employees
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Import multiple team members at once via CSV or Excel sheet. System auto-matches columns, departments, and branches, validates emails, and dispatches onboarding invitations.
          </DialogDescription>
        </DialogHeader>

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={handleFileInputChange}
        />

        {/* PARSE / IMPORT ERROR */}
        {parseError && (
          <div className="shrink-0 my-2 p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {/* SUCCESS SUMMARY VIEW */}
        {importSummary ? (
          <div className="flex-1 overflow-y-auto py-4 space-y-4">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
                <div>
                  <h4 className="font-semibold text-sm">Bulk Import Processed</h4>
                  <p className="text-xs mt-0.5 opacity-90">
                    Successfully invited <strong>{importSummary.importedCount}</strong> employee(s) out of {importSummary.totalProcessed} processed.
                  </p>
                </div>
              </div>
            </div>

            {/* Skipped Details */}
            {importSummary.skippedCount > 0 && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-2 mb-2 font-semibold text-xs">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>Skipped Records ({importSummary.skippedCount})</span>
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 text-xs">
                  {importSummary.skipped.map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between py-1 border-b border-amber-500/10 last:border-0">
                      <span className="font-mono text-[11px]">{s.email}</span>
                      <span className="text-muted-foreground">{s.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Successfully Imported List (with per-row backend warnings) */}
            {importSummary.importedCount > 0 && (
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground border-b border-border">
                  Invited Employees ({importSummary.importedCount})
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-border">
                  {importSummary.imported.map((emp) => (
                    <div key={emp.id} className="p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-medium text-foreground">{emp.name}</p>
                          <p className="text-muted-foreground font-mono text-[11px]">{emp.email}</p>
                        </div>
                        <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px]">
                          Invitation Sent
                        </Badge>
                      </div>
                      {emp.warnings && emp.warnings.length > 0 && (
                        <div className="mt-1.5 space-y-0.5">
                          {emp.warnings.map((warning, wi) => (
                            <p
                              key={wi}
                              className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1"
                            >
                              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0 text-amber-500" />
                              <span>{warning}</span>
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : step === "mapping" && previewData && mapping ? (
          /* COLUMN MAPPING VIEW */
          <div className="flex-1 flex flex-col min-h-0 space-y-3">
            <div className="shrink-0 rounded-xl border border-border bg-muted/30 p-3 flex items-start gap-2">
              <SlidersHorizontal className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Map your file&apos;s columns to the system fields
                </p>
                <p className="text-muted-foreground mt-0.5">
                  Auto-matched from the header row — adjust any dropdown. Required fields are marked{" "}
                  <span className="text-destructive font-bold">*</span>. Choose{" "}
                  <strong>Full Name (auto-split)</strong> for a single name column — first and
                  last names are split for you. A branch written in the file always wins; empty
                  Branch cells fall back to the default branch below.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    Header row
                    <select
                      value={headerRowIndex}
                      disabled={isParsing}
                      onChange={(e) => changeHeaderRow(Number(e.target.value))}
                      className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
                    >
                      <option value={0}>Row 1 (first row)</option>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <option key={i} value={i}>
                          Row {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    Default branch (empty Branch cells)
                    <select
                      value={defaultBranchId}
                      onChange={(e) => setDefaultBranchId(e.target.value)}
                      className="max-w-48 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
                    >
                      <option value="">— none —</option>
                      {branchOptions.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {isParsing && (
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> Re-parsing…
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Mapping table */}
            <div className="shrink-0 max-h-52 overflow-y-auto border border-border rounded-xl">
              <Table>
                <TableHeader className="bg-muted/40 sticky top-0 z-10 backdrop-blur-xs">
                  <TableRow>
                    <TableHead className="w-1/2 text-[11px]">System field</TableHead>
                    <TableHead className="text-[11px]">Column in your file</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {SYSTEM_FIELDS.map((field) => {
                    const selected = mapping[field.key] ?? "";
                    const isMissing = field.required && !selected;
                    return (
                      <TableRow key={field.key}>
                        <TableCell className="text-xs font-medium">
                          {field.label}
                          {field.required && (
                            <span className="text-destructive font-bold"> *</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <select
                            value={selected}
                            onChange={(e) => handleMappingChange(field.key, e.target.value)}
                            className={`h-8 w-full px-2 rounded-lg border bg-card text-xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary ${
                              isMissing ? "border-destructive" : "border-border"
                            }`}
                          >
                            <option value="">— Not mapped —</option>
                            {fileColumns.map((col) => (
                              <option key={col} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="shrink-0 flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground font-medium">
                Mapped preview (first 5 rows)
              </p>
              {missingRequired.length > 0 && (
                <p className="text-[11px] text-destructive font-medium flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  Map required fields: {missingRequired.map((f) => f.label).join(", ")}
                </p>
              )}
            </div>

            {/* v3.24.0 — Sheets → Branch assignment for multi-sheet
                (branch-wise) workbooks: upload once, route each sheet. */}
            {previewData?.sheets && previewData.sheets.length > 1 && (
              <div className="border border-border rounded-xl p-3 space-y-2 shrink-0">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-emerald-600" />
                  Sheets detected ({previewData.sheets.length}) — assign each to a branch
                </p>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {previewData.sheets.map((sh) => (
                    <div key={sh.sheetName} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        className="accent-destructive"
                        checked={!!skipSheets[sh.sheetName]}
                        onChange={(e) =>
                          setSkipSheets((prev) => ({ ...prev, [sh.sheetName]: e.target.checked }))
                        }
                        title="Skip this sheet"
                      />
                      <span className="w-40 truncate font-medium" title={sh.sheetName}>
                        {sh.sheetName}
                      </span>
                      <span className="text-muted-foreground tabular-nums w-16">
                        {sh.validCount + sh.invalidCount} rows
                      </span>
                      <select
                        className="flex-1 rounded-md border border-border bg-background px-2 py-1"
                        value={sheetBranch[sh.sheetName] ?? ""}
                        disabled={!!skipSheets[sh.sheetName]}
                        onChange={(e) =>
                          setSheetBranch((prev) => ({ ...prev, [sh.sheetName]: e.target.value }))
                        }
                      >
                        <option value="">— use Branch column in file —</option>
                        {branchOptions.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Tick the checkbox to skip a sheet. Unassigned sheets fall back to the
                  Branch column inside the file, then to the page's branch filter.
                </p>
              </div>
            )}

            {/* v3.40.1 — import summary: every sheet's rows are counted in,
                not just the first sheet's */}
            {previewData?.sheets && previewData.sheets.length > 1 && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {previewData.sheets.map((sh) => {
                  const skipped = !!skipSheets[sh.sheetName];
                  const branchId = sheetBranch[sh.sheetName];
                  const branchName = branchId
                    ? branchOptions.find((b) => b.id === branchId)?.name
                    : null;
                  return (
                    <span
                      key={sh.sheetName}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                        skipped
                          ? "border-border/50 bg-muted/40 text-muted-foreground line-through"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                      }`}
                    >
                      <FileSpreadsheet className="h-3 w-3" />
                      {sh.sheetName}: {sh.validCount} valid
                      {branchName ? ` → ${branchName}` : ""}
                    </span>
                  );
                })}
              </div>
            )}

            {/* Live 5-row mapped preview */}
            <div className="flex-1 min-h-0 overflow-y-auto border border-border rounded-xl">
              <Table>
                <TableHeader className="bg-muted/40 sticky top-0 z-10 backdrop-blur-xs">
                  <TableRow>
                    <TableHead className="text-[11px]">Name</TableHead>
                    <TableHead className="text-[11px]">Email</TableHead>
                    {(previewData?.sheets?.length ?? 0) > 1 && (
                      <TableHead className="text-[11px]">Sheet</TableHead>
                    )}
                    <TableHead className="text-[11px]">Branch</TableHead>
                    <TableHead className="text-[11px]">Employee ID</TableHead>
                    <TableHead className="text-[11px]">Date of Joining</TableHead>
                    <TableHead className="text-[11px]">Type</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewRows.slice(0, 5).map((row) => {
                    return (
                      <TableRow key={row.id}>
                        <TableCell className="text-xs font-medium whitespace-nowrap">
                          {row.firstName} {row.lastName}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {row.email || "—"}
                        </TableCell>
                        {(previewData?.sheets?.length ?? 0) > 1 && (
                          <TableCell className="text-[11px] text-muted-foreground whitespace-nowrap max-w-[110px] truncate" title={row.sheetName}>
                            {row.sheetName || "—"}
                          </TableCell>
                        )}
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {row.branch?.trim() || fallbackBranchName || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {row.employeeCode || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {row.joiningDate || "today"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {row.employmentType || "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {previewRows.slice(0, 5).map((row) => {
                    const warnings = rowPreviewWarnings(row);
                    return warnings.length > 0 ? (
                      <TableRow key={`${row.id}-warnings`} className="hover:bg-transparent">
                        <TableCell colSpan={(previewData?.sheets?.length ?? 0) > 1 ? 7 : 6} className="py-1.5 border-0">
                          <div className="space-y-0.5">
                            {warnings.map((warning, wi) => (
                              <p
                                key={wi}
                                className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1"
                              >
                                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0 text-amber-500" />
                                <span>{warning}</span>
                              </p>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : null;
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : previewData ? (
          /* PREVIEW TABLE VIEW */
          <div className="flex-1 flex flex-col min-h-0 space-y-3">
            {/* Filter & Metric Bar */}
            <div className="shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-muted/30 p-3 rounded-xl border border-border">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={statusFilter === "ALL" ? "secondary" : "ghost"}
                  onClick={() => setStatusFilter("ALL")}
                  className="h-7 text-xs cursor-pointer"
                >
                  All ({previewRows.length})
                </Button>
                <Button
                  size="sm"
                  variant={statusFilter === "VALID" ? "secondary" : "ghost"}
                  onClick={() => setStatusFilter("VALID")}
                  className="h-7 text-xs text-emerald-600 cursor-pointer"
                >
                  Valid ({validRows.length})
                </Button>
                {invalidRows.length > 0 && (
                  <Button
                    size="sm"
                    variant={statusFilter === "INVALID" ? "secondary" : "ghost"}
                    onClick={() => setStatusFilter("INVALID")}
                    className="h-7 text-xs text-destructive cursor-pointer"
                  >
                    Invalid ({invalidRows.length})
                  </Button>
                )}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Filter rows..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="h-8 pl-8 text-xs bg-card"
                />
              </div>
            </div>

            {/* v3.28.0 — Import scope: everything, or a hand-picked selection */}
            <div className="shrink-0 rounded-xl border border-border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap text-xs">
                <span className="font-semibold text-foreground">Import scope:</span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-scope"
                    className="accent-primary"
                    checked={selectionMode === "all"}
                    onChange={() => {
                      setSelectionMode("all");
                      setSelectedRowIdx(new Set());
                    }}
                  />
                  <span>All rows ({validRows.length})</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-scope"
                    className="accent-primary"
                    checked={selectionMode === "custom"}
                    onChange={() => {
                      setSelectionMode("custom");
                      if (selectedRowIdx.size === 0) {
                        setSelectedRowIdx(
                          new Set(previewRows.map((_, i) => i).filter((i) => previewRows[i]?.isValid))
                        );
                      }
                    }}
                  />
                  <span>Selected only ({rowsToImport.length})</span>
                </label>
                {selectionMode === "custom" && (
                  <span className="text-[11px] text-muted-foreground">
                    Untick rows below to exclude them
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs cursor-pointer"
                  onClick={() => {
                    setSelectionMode("custom");
                    selectShownRows();
                  }}
                >
                  Select shown
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs cursor-pointer"
                  onClick={() => {
                    setSelectionMode("custom");
                    clearRowSelection();
                  }}
                >
                  Clear selection
                </Button>
              </div>
            </div>

            {/* Scrollable Table */}
            <div className="flex-1 overflow-y-auto border border-border rounded-xl">
              <Table>
                <TableHeader className="bg-muted/40 sticky top-0 z-10 backdrop-blur-xs">
                  <TableRow>
                    <TableHead className="w-8 text-[11px]">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        title="Select all shown valid rows"
                        checked={
                          displayedRows.length > 0 &&
                          displayedRows.every(
                            (r) =>
                              !r.isValid ||
                              selectedRowIdx.has(previewRows.indexOf(r))
                          )
                        }
                        onChange={(e) =>
                          e.target.checked ? selectShownRows() : clearRowSelection()
                        }
                      />
                    </TableHead>
                    <TableHead className="w-12 text-[11px]">Status</TableHead>
                    <TableHead className="text-[11px]">Name</TableHead>
                    <TableHead className="text-[11px]">Email</TableHead>
                    <TableHead className="text-[11px]">Department</TableHead>
                    <TableHead className="text-[11px]">Designation</TableHead>
                    <TableHead className="text-[11px]">Branch</TableHead>
                    <TableHead className="text-[11px]">Role</TableHead>
                    <TableHead className="w-10 text-[11px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayedRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                        No rows matching filter
                      </TableCell>
                    </TableRow>
                  ) : (
                    displayedRows.map((row) => {
                      const rowIndex = previewRows.indexOf(row);
                      return (
                      <TableRow key={row.id} className={!row.isValid ? "bg-destructive/5" : ""}>
                        <TableCell>
                          <input
                            type="checkbox"
                            className="accent-primary"
                            disabled={!row.isValid}
                            title={row.isValid ? "Include this row in the import" : "Invalid rows cannot be imported"}
                            checked={
                              row.isValid && selectedRowIdx.has(rowIndex)
                            }
                            onChange={() => toggleRowSelected(rowIndex)}
                          />
                        </TableCell>
                        <TableCell>
                          {row.isValid ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <div title={row.validationError}>
                              <AlertCircle className="h-4 w-4 text-destructive" />
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="font-medium text-xs">
                          {row.firstName} {row.lastName}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-muted-foreground">
                          {row.email}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.department || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.designation || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.branch || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-mono capitalize">
                            {(row.role || "").toLowerCase()}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive cursor-pointer"
                            onClick={() => handleRemoveRow(row)}
                            title="Remove row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : (
          /* INITIAL UPLOAD & TEMPLATE DOWNLOAD VIEW */
          <div className="flex-1 flex flex-col justify-center space-y-4 py-2">
            {/* Drag & Drop Area */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 ${
                isDragging
                  ? "border-primary bg-primary/5 scale-[0.99]"
                  : "border-border/80 hover:border-primary/50 hover:bg-muted/30"
              }`}
            >
              <div className="size-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
                {isParsing ? (
                  <Loader2 className="h-7 w-7 animate-spin" />
                ) : (
                  <Upload className="h-7 w-7" />
                )}
              </div>
              <div>
                <p className="font-semibold text-sm text-foreground">
                  {isParsing ? "Analyzing file..." : "Click to upload or drag & drop"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Supported formats: Excel (.xlsx, .xls) and CSV (.csv) up to 10MB
                </p>
              </div>
            </div>

            {/* Salary basis default for rows without a "Salary Basis" column */}
            <div className="bg-muted/30 border border-border rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-9 rounded-lg bg-indigo-500/10 flex items-center justify-center text-indigo-600 shrink-0">
                  <SlidersHorizontal className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <label htmlFor="bulk-import-salary-basis" className="text-xs font-semibold text-foreground">
                    Salary basis for rows without a basis column
                  </label>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    The quoted figure becomes the full structure: Basic 50% · DA 20% · HRA 10% · Other — plus statutory PF &amp; Professional Tax (Register of Wages methodology).
                  </p>
                </div>
              </div>
              <select
                id="bulk-import-salary-basis"
                value={salaryBasis}
                onChange={(e) => setSalaryBasis(e.target.value as SalaryBasisOption)}
                className="h-9 px-3 rounded-lg border border-border bg-card text-xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary shrink-0 w-full sm:w-44"
              >
                <option value="GROSS">Monthly Gross</option>
                <option value="BASIC">Monthly Basic</option>
                <option value="CTC_ANNUAL">Annual CTC</option>
                <option value="NONE">Skip salary</option>
              </select>
            </div>

            {/* v3.39.0 — Salary-template mapping: optional template whose
                component percentages (CTC → Basic/HRA/DA, Basic → employer
                PF, fixed allowances) are applied to every imported salary;
                the component columns mapped in the next step override the
                computed values per component. */}
            {salaryTemplates.length > 0 && (
              <div className="bg-muted/30 border border-border rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-9 rounded-lg bg-violet-500/10 flex items-center justify-center text-violet-600 shrink-0">
                    <Layers className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="bulk-import-salary-template" className="text-xs font-semibold text-foreground">
                      Apply a salary template (optional)
                    </label>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Map every imported salary through the template — Basic / HRA / DA % of CTC, employer PF % of Basic and fixed allowances. Component columns you map (Monthly HRA, PF Employer, …) override the computed values.
                    </p>
                  </div>
                </div>
                <select
                  id="bulk-import-salary-template"
                  value={salaryTemplateId}
                  onChange={(e) => setSalaryTemplateId(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-border bg-card text-xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary shrink-0 w-full sm:w-56"
                >
                  <option value="">No template — default split</option>
                  {salaryTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Template Download Card */}
            <div className="bg-muted/30 border border-border rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="size-9 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600 shrink-0">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-foreground">Need the standard spreadsheet format?</h4>
                  <p className="text-[11px] text-muted-foreground">Download pre-formatted sample templates with standard columns.</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs cursor-pointer gap-1.5"
                  onClick={downloadSampleCsvTemplate}
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs cursor-pointer gap-1.5"
                  onClick={handleDownloadExcelTemplate}
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* DIALOG FOOTER */}
        <DialogFooter className="shrink-0 mt-3 flex items-center justify-between border-t border-border pt-3">
          {importSummary ? (
            <Button
              className="ml-auto cursor-pointer"
              onClick={() => handleOpenChange(false)}
            >
              Done
            </Button>
          ) : step === "mapping" && previewData ? (
            <div className="w-full flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setStep("preview")}
                className="text-xs text-muted-foreground cursor-pointer"
                disabled={isSubmitting}
              >
                ← Back to preview
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleOpenChange(false)}
                  disabled={isSubmitting}
                  className="cursor-pointer text-xs"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={
                    rowsToImport.length === 0 ||
                    missingRequired.length > 0 ||
                    isSubmitting
                  }
                  onClick={handleExecuteImport}
                  className="cursor-pointer text-xs gap-1.5"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Importing ({rowsToImport.length})...
                    </>
                  ) : (
                    <>
                      <UserCheck className="h-3.5 w-3.5" />
                      {selectionMode === "all"
                        ? `Import & Invite all (${rowsToImport.length})`
                        : `Import & Invite selected (${rowsToImport.length})`}
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : previewData ? (
            <div className="w-full flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={resetState}
                className="text-xs text-muted-foreground cursor-pointer"
                disabled={isSubmitting}
              >
                Choose another file
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleOpenChange(false)}
                  disabled={isSubmitting}
                  className="cursor-pointer text-xs"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={validRows.length === 0 || isSubmitting}
                  onClick={() => setStep("mapping")}
                  className="cursor-pointer text-xs gap-1.5"
                >
                  Map Columns
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleOpenChange(false)}
              className="ml-auto cursor-pointer text-xs"
            >
              Close
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
