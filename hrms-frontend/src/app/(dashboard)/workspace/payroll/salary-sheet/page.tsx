"use client";

import Link from "next/link";

/**
 * v3.40.3 — SALARY SHEET: an Excel-like grid of every employee's full
 * salary structure.
 *
 *  - one row per employee, every SalaryStructure field as an inline,
 *    editable cell (click a cell, type, tab across — like a spreadsheet)
 *  - gross / deductions / net / annual CTC recompute live as you type
 *  - "Template" column: pick a salary template and (given the row's
 *    annual CTC) the server fills the earnings cells from the template
 *    rules — the same math payslips use, never duplicated client-side
 *  - Save per row, or "Save unsaved" for the whole sheet (chunked, same
 *    upsert path as a single edit so revision history stays intact)
 *  - totals footer, search / department / branch filters, unsaved-only
 *    view, and a one-click Excel (.xlsx) export of the full sheet
 */

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ToastProvider";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { EXPORT_EXCEL_OUTLINE_BTN } from "@/lib/ui-styles";
import { Input } from "@/components/ui/input";
import {
  Download,
  Loader2,
  Save,
  Search,
  Sheet,
  TriangleAlert,
} from "lucide-react";
import { payrollApi } from "@/lib/api/payroll";
import { useModulePermission } from "@/context/PermissionContext";

const NUMERIC_FIELDS = [
  { key: "basicSalary", label: "Basic", group: "earn" },
  { key: "dearnessAllowance", label: "DA", group: "earn" },
  { key: "hra", label: "HRA", group: "earn" },
  { key: "conveyanceAllowance", label: "Conv.", group: "earn" },
  { key: "medicalAllowance", label: "Medical", group: "earn" },
  { key: "specialAllowance", label: "Special", group: "earn" },
  { key: "otherAllowances", label: "Other", group: "earn" },
  { key: "retainerFee", label: "Retainer", group: "earn" },
  { key: "employeePf", label: "PF", group: "ded" },
  { key: "esicEmployee", label: "ESIC", group: "ded" },
  { key: "professionalTax", label: "Prof. tax", group: "ded" },
  { key: "loanDeduction", label: "Loan", group: "ded" },
  { key: "taxDeduction", label: "TDS", group: "ded" },
] as const;

type NumericKey = (typeof NUMERIC_FIELDS)[number]["key"];

interface SheetRow {
  id: string;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  department: { name: string } | null;
  branch: { name: string } | null;
  designation: { name: string } | null;
  employmentStatus: string;
  salaryStructure: Record<string, any> | null;
  computed: {
    monthlyGross: number;
    totalDeductions: number;
    monthlyNet: number;
    annualCTC: number;
    hasStructure: boolean;
  };
  // local edit state
  values: Record<string, string>;
  dirty: Set<string>;
  saving?: boolean;
  savedTick?: boolean;
}

function money(n: number): string {
  return (Math.round(n * 100) / 100).toLocaleString("en-IN");
}

/** live gross / deductions / net from the current cell values */
function recompute(values: Record<string, string>) {
  const num = (k: string) => parseFloat(values[k]) || 0;
  const gross =
    num("basicSalary") +
    num("dearnessAllowance") +
    num("hra") +
    num("conveyanceAllowance") +
    num("medicalAllowance") +
    num("specialAllowance") +
    num("otherAllowances") +
    num("retainerFee");
  const ded =
    (num("employeePf") || num("pfContribution")) +
    num("esicEmployee") +
    num("professionalTax") +
    num("loanDeduction") +
    num("taxDeduction");
  return { gross, ded, net: gross - ded };
}

export default function SalarySheetPage() {
  const { toast } = useToast();
  // tiny adapters so call sites stay readable on the project's toast API
  const toastCallErr = (m: string) => toast(m, "error");
  const toastCallOk = (m: string) => toast(m);
  const toastCallInfo = (m: string) => toast(m, "info");
  const toastCallWarn = (m: string) =>
    toast({ title: m, variant: "warning" });
  const queryClient = useQueryClient();
  const canView = useModulePermission("payroll", "view");
  const canManage =
    useModulePermission("payroll", "edit") ||
    useModulePermission("payroll", "create") ||
    useModulePermission("payroll", "delete");

  const [rows, setRows] = useState<SheetRow[]>([]);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [unsavedOnly, setUnsavedOnly] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);

  const sheetQuery = useQuery({
    queryKey: ["salary-sheet"],
    queryFn: payrollApi.getSalarySheet,
    enabled: canView,
  });

  const templatesQuery = useQuery({
    queryKey: ["salary-templates"],
    queryFn: payrollApi.getSalaryTemplates,
    enabled: canView,
  });

  // hydrate local editable rows whenever the sheet (re)loads
  const loadedCount = sheetQuery.data?.employees?.length ?? 0;
  const [hydratedFor, setHydratedFor] = useState(0);
  if (loadedCount > 0 && hydratedFor !== loadedCount && rows.length === 0) {
    const hydrated: SheetRow[] = (sheetQuery.data.employees as any[]).map(
      (e) => {
        const s = e.salaryStructure || {};
        const values: Record<string, string> = {};
        NUMERIC_FIELDS.forEach(({ key }) => {
          values[key] =
            s[key] !== undefined && s[key] !== null ? String(s[key]) : "";
        });
        return {
          ...e,
          salaryStructure: e.salaryStructure,
          values,
          dirty: new Set<string>(),
        };
      },
    );
    setRows(hydrated);
    setHydratedFor(loadedCount);
  }
  if (sheetQuery.isSuccess && loadedCount === 0 && rows.length > 0) {
    setRows([]);
    setHydratedFor(0);
  }

  const departments = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => r.department?.name && set.add(r.department.name));
    return Array.from(set).sort();
  }, [rows]);

  const branches = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => r.branch?.name && set.add(r.branch.name));
    return Array.from(set).sort();
  }, [rows]);

  const setCell = (rowId: string, key: string, value: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const clean = value.replace(/[^0-9.]/g, "");
        return {
          ...r,
          values: { ...r.values, [key]: clean },
          dirty: new Set(r.dirty).add(key),
          savedTick: false,
        };
      }),
    );
  };

  const markRowClean = (rowId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, dirty: new Set() } : r)),
    );
  };

  const applyTemplate = async (rowId: string, templateId: string) => {
    if (!templateId) return;
    const row = rows.find((r) => r.id === rowId);
    if (!row) return;
    const { gross } = recompute(row.values);
    const annualCtc = gross * 12;
    if (annualCtc <= 0) {
      toastCallErr(
        "Fill at least one earning (or the Basic) first — the template needs the annual CTC to derive the structure.",
      );
      return;
    }
    try {
      const res = await payrollApi.previewSalaryTemplate(templateId, annualCtc);
      const d = res.derived;
      setRows((prev) =>
        prev.map((r) => {
          if (r.id !== rowId) return r;
          const values = { ...r.values };
          const dirty = new Set(r.dirty);
          (
            [
              "basicSalary",
              "dearnessAllowance",
              "hra",
              "conveyanceAllowance",
              "medicalAllowance",
              "specialAllowance",
              "employeePf",
              "taxDeduction",
              "professionalTax",
            ] as NumericKey[]
          ).forEach((k) => {
            values[k] = d[k] !== undefined && d[k] !== null ? String(d[k]) : "";
            dirty.add(k);
          });
          return { ...r, values, dirty, savedTick: false };
        }),
      );
      toastCallOk(
        `${res.templateName} applied to ${row.firstName} ${row.lastName} — review the cells, then Save.`,
      );
    } catch (err: any) {
      toastCallErr(
        err.response?.data?.message || "Could not derive from the template.",
      );
    }
  };

  const saveRow = async (rowId: string) => {
    const row = rows.find((r) => r.id === rowId);
    if (!row) return;
    setRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, saving: true } : r)),
    );
    try {
      await saveRowsInternal([row]);
      markRowClean(rowId);
      setRows((prev) =>
        prev.map((r) =>
          r.id === rowId ? { ...r, saving: false, savedTick: true } : r,
        ),
      );
      toastCallOk(`${row.firstName} ${row.lastName}: salary saved.`);
    } catch (err: any) {
      setRows((prev) =>
        prev.map((r) => (r.id === rowId ? { ...r, saving: false } : r)),
      );
      toastCallErr(err.message || "Save failed.");
    }
  };

  async function saveRowsInternal(
    targets: SheetRow[],
  ): Promise<{ saved: number; failed: number; results: any[] }> {
    const payload = targets.map((r) => {
      const nums = Object.fromEntries(
        NUMERIC_FIELDS.map(({ key }) => [
          key,
          parseFloat(r.values[key]) || 0,
        ]),
      );
      return {
        employeeId: r.id,
        ...nums,
        // Mirror employeePf into pfContribution when pfContribution is unset so
        // generateMonthlyPayroll always sees PF enrollment from Salary Sheet edits.
        ...(nums.employeePf > 0 && !(r.salaryStructure?.pfContribution > 0)
          ? { pfContribution: nums.employeePf }
          : {}),
        // keep any existing custom components untouched
        customComponents: r.salaryStructure?.customComponents ?? undefined,
      };
    });
    const res = await payrollApi.saveSalarySheet(payload);
    if (res.failed > 0) {
      const firstErr = res.results?.find((x: any) => !x.ok)?.error;
      toastCallWarn(
        `${res.saved} saved, ${res.failed} failed${firstErr ? ` — ${firstErr}` : ""}`,
      );
    }
    return res;
  }

  const saveAll = async () => {
    const targets = rows.filter((r) => r.dirty.size > 0);
    if (targets.length === 0) {
      toastCallInfo("Nothing to save — no cells changed.");
      return;
    }
    setBulkSaving(true);
    try {
      // server caps 250 rows per call — chunk big sheets and track ONLY succeeded IDs
      let saved = 0;
      const succeededIds = new Set<string>();
      for (let i = 0; i < targets.length; i += 250) {
        const chunk = targets.slice(i, i + 250);
        const res = await saveRowsInternal(chunk);
        saved += res.saved;
        if (Array.isArray(res.results)) {
          res.results.forEach((x: any, idx: number) => {
            if (x?.ok) succeededIds.add(x.employeeId || chunk[idx]?.id);
          });
        } else if (res.failed === 0) {
          chunk.forEach((t) => succeededIds.add(t.id));
        }
      }
      setRows((prev) =>
        prev.map((r) =>
          succeededIds.has(r.id)
            ? { ...r, dirty: new Set(), savedTick: true, saving: false }
            : r,
        ),
      );
      if (saved === targets.length) {
        toastCallOk(`Saved ${saved} employee${saved > 1 ? "s" : ""}.`);
      }
      queryClient.invalidateQueries({ queryKey: ["salary-sheet"] });
    } catch (err: any) {
      toastCallErr(err.response?.data?.message || "Bulk save failed.");
    } finally {
      setBulkSaving(false);
    }
  };

  const exportSheet = () => {
    const exportRows = filteredRows.map((r) => {
      const { gross, ded, net } = recompute(r.values);
      const out: Record<string, any> = {
        Employee: `${r.firstName} ${r.lastName}`,
        Code: r.employeeCode || "",
        Department: r.department?.name || "",
        Branch: r.branch?.name || "",
        Designation: r.designation?.name || "",
        Status: r.employmentStatus,
      };
      NUMERIC_FIELDS.forEach(({ key, label }) => {
        out[label] = parseFloat(r.values[key]) || 0;
      });
      out["Monthly Gross"] = Math.round(gross);
      out["Total Deductions"] = Math.round(ded);
      out["Monthly Net"] = Math.round(net);
      out["Annual CTC"] = Math.round(gross * 12);
      return out;
    });
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Salary Sheet");
    XLSX.writeFile(wb, `salary-sheet-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (deptFilter && r.department?.name !== deptFilter) return false;
      if (branchFilter && r.branch?.name !== branchFilter) return false;
      if (unsavedOnly && r.dirty.size === 0) return false;
      if (!q) return true;
      return (
        `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) ||
        (r.employeeCode || "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, deptFilter, branchFilter, unsavedOnly]);

  const totals = useMemo(() => {
    const acc: Record<string, number> = {};
    filteredRows.forEach((r) => {
      NUMERIC_FIELDS.forEach(({ key }) => {
        acc[key] = (acc[key] || 0) + (parseFloat(r.values[key]) || 0);
      });
    });
    return acc;
  }, [filteredRows]);

  const totalGross = filteredRows.reduce(
    (s, r) => s + recompute(r.values).gross,
    0,
  );
  const totalNet = filteredRows.reduce(
    (s, r) => s + recompute(r.values).net,
    0,
  );
  const dirtyCount = rows.filter((r) => r.dirty.size > 0).length;

  if (!canView) {
    return (
      <div className="p-6 text-sm text-slate-500">
        You do not have permission to view payroll data.
      </div>
    );
  }

  if (sheetQuery.isLoading) {
    return (
      <div className="flex items-center justify-center p-10 gap-2 text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin" /> Loading salary sheet…
      </div>
    );
  }

  const cellCls =
    "w-full h-7 rounded border border-transparent bg-transparent px-2 text-right text-xs tabular-nums hover:border-slate-300 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500";

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-full">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Sheet className="w-5 h-5 text-emerald-600" />
            Salary Sheet
            <span className="text-xs font-normal text-slate-400">
              Excel-style — click any cell to edit
            </span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {rows.length} employees · {rows.filter((r) => r.salaryStructure).length}{" "}
            with a salary structure · {dirtyCount} unsaved
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={EXPORT_EXCEL_OUTLINE_BTN} onClick={exportSheet}>
            <Download className="w-4 h-4" /> Export .xlsx
          </button>
          {canManage && (
            <Button
              size="sm"
              onClick={saveAll}
              disabled={bulkSaving || dirtyCount === 0}
            >
              {bulkSaving ? (
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
              ) : (
                <Save className="w-4 h-4 mr-1.5" />
              )}
              Save unsaved {dirtyCount > 0 ? `(${dirtyCount})` : ""}
            </Button>
          )}
        </div>
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-2.5 text-slate-400" />
          <Input
            placeholder="Search name or code"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full sm:w-52 pl-7 text-sm"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="h-8 text-sm rounded-md border border-input bg-background px-2"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="h-8 text-sm rounded-md border border-input bg-background px-2"
        >
          <option value="">All branches</option>
          {branches.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={unsavedOnly}
            onChange={(e) => setUnsavedOnly(e.target.checked)}
          />
          Unsaved only
        </label>
        {!canManage && (
          <span className="text-[11px] text-amber-600 flex items-center gap-1">
            <TriangleAlert className="w-3 h-3" /> read-only (payroll manage
            permission required to edit)
          </span>
        )}
      </div>

      {/* grid */}
      <div className="rounded-xl border overflow-x-auto bg-white shadow-sm">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-slate-100 text-slate-600">
              <th
                rowSpan={2}
                className="sticky left-0 z-20 bg-slate-100 border-r px-3 py-1.5 text-left font-semibold min-w-[170px]"
              >
                Employee
              </th>
              <th
                rowSpan={2}
                className="border-r px-2 py-1.5 text-left font-semibold min-w-[110px]"
              >
                Dept / Branch
              </th>
              <th
                rowSpan={2}
                className="border-r px-2 py-1.5 text-left font-semibold min-w-[140px]"
              >
                Salary template
              </th>
              <th
                colSpan={8}
                className="border-b border-r px-2 py-1 text-center font-semibold text-emerald-700 bg-emerald-50"
              >
                Monthly earnings
              </th>
              <th
                colSpan={5}
                className="border-b border-r px-2 py-1 text-center font-semibold text-rose-700 bg-rose-50"
              >
                Monthly deductions
              </th>
              <th
                rowSpan={2}
                className="border-r px-2 py-1.5 text-right font-semibold bg-slate-50"
              >
                Gross
              </th>
              <th
                rowSpan={2}
                className="border-r px-2 py-1.5 text-right font-semibold bg-slate-50"
              >
                Net
              </th>
              <th rowSpan={2} className="px-2 py-1.5" />
            </tr>
            <tr className="bg-slate-50 text-slate-500">
              {NUMERIC_FIELDS.map(({ key, label, group }) => (
                <th
                  key={key}
                  className={`border-r px-1 py-1 text-right font-medium min-w-[72px] ${
                    group === "earn"
                      ? "text-emerald-700 bg-emerald-50/60"
                      : "text-rose-700 bg-rose-50/60"
                  }`}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((r) => {
              const { gross, net } = recompute(r.values);
              const isDirty = r.dirty.size > 0;
              return (
                <tr
                  key={r.id}
                  className={`border-t ${
                    isDirty ? "bg-amber-50/60" : "hover:bg-slate-50/60"
                  }`}
                >
                  <td className="sticky left-0 z-10 border-r bg-inherit px-3 py-1">
                    <Link
                      href={`/workspace/employees/${r.id}`}
                      className={`font-medium text-xs whitespace-nowrap hover:text-primary hover:underline block transition-colors ${
                        isDirty ? "text-amber-700 dark:text-amber-300" : "text-foreground"
                      }`}
                      title={`Open ${r.firstName} ${r.lastName}'s profile & bank details`}
                    >
                      {r.firstName} {r.lastName}
                      {r.savedTick ? (
                        <span className="ml-1 text-emerald-600">✓</span>
                      ) : null}
                    </Link>
                    <div className="text-[10px] text-muted-foreground">
                      {r.employeeCode || "—"} ·{" "}
                      {r.designation?.name || r.employmentStatus}
                    </div>
                  </td>
                  <td className="border-r px-2 py-1 text-muted-foreground whitespace-nowrap">
                    <div className="text-[11px]">{r.department?.name || "—"}</div>
                    <div className="text-[10px] text-muted-foreground/80">
                      {r.branch?.name || "—"}
                    </div>
                  </td>
                  <td className="border-r px-2 py-1">
                    {canManage ? (
                      <select
                        value=""
                        onChange={(e) => applyTemplate(r.id, e.target.value)}
                        className="w-full h-7 text-xs rounded border border-slate-200 bg-white px-1"
                        title="Pick a template to fill this row from its rules"
                      >
                        <option value="">Assign template…</option>
                        {(templatesQuery.data || []).map((t: any) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  {NUMERIC_FIELDS.map(({ key, group }) => (
                    <td
                      key={key}
                      className={`border-r p-0 ${
                        group === "earn" ? "bg-emerald-50/30" : "bg-rose-50/30"
                      } ${r.dirty.has(key) ? "outline outline-1 outline-amber-400" : ""}`}
                    >
                      {canManage ? (
                        <input
                          inputMode="decimal"
                          className={cellCls}
                          value={r.values[key]}
                          onChange={(e) => setCell(r.id, key, e.target.value)}
                          placeholder="0"
                        />
                      ) : (
                        <div className="h-7 px-2 flex items-center justify-end text-xs tabular-nums text-slate-600">
                          {r.values[key] || "0"}
                        </div>
                      )}
                    </td>
                  ))}
                  <td className="border-r px-2 py-1 text-right font-semibold tabular-nums text-emerald-800">
                    {money(gross)}
                  </td>
                  <td className="border-r px-2 py-1 text-right font-semibold tabular-nums text-slate-800">
                    {money(net)}
                  </td>
                  <td className="px-1 py-1 text-center">
                    {canManage && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={r.saving || r.dirty.size === 0}
                        onClick={() => saveRow(r.id)}
                        title="Save this row"
                      >
                        {r.saving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {filteredRows.length === 0 && (
              <tr>
                <td
                  colSpan={19}
                  className="px-4 py-10 text-center text-slate-400 text-sm"
                >
                  No employees match the current filters.
                </td>
              </tr>
            )}
          </tbody>
          {filteredRows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 bg-slate-100 font-semibold text-slate-700">
                <td className="sticky left-0 z-20 bg-slate-100 border-r px-3 py-1.5 text-xs">
                  Totals ({filteredRows.length})
                </td>
                <td className="border-r" />
                <td className="border-r" />
                {NUMERIC_FIELDS.map(({ key, group }) => (
                  <td
                    key={key}
                    className={`border-r px-2 py-1.5 text-right tabular-nums ${
                      group === "earn"
                        ? "text-emerald-800 bg-emerald-50/40"
                        : "text-rose-800 bg-rose-50/40"
                    }`}
                  >
                    {money(totals[key] || 0)}
                  </td>
                ))}
                <td className="border-r px-2 py-1.5 text-right tabular-nums text-emerald-800">
                  {money(totalGross)}
                </td>
                <td className="border-r px-2 py-1.5 text-right tabular-nums">
                  {money(totalNet)}
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <p className="text-[11px] text-slate-400">
        Editing mirrors payslip math: Gross = Basic + DA + HRA + Conveyance +
        Medical + Special + Other + Retainer · Net = Gross − (PF, ESIC, Prof.
        tax, Loan, TDS). Every save goes through the same salary-structure
        upsert as a single edit, so backdated increases still record revisions
        and arrears. "Other" absorbs ad-hoc allowances; template custom
        components on an existing structure are preserved.
      </p>
    </div>
  );
}
