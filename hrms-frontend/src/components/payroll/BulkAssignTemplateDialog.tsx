"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import { Users, Search, Briefcase, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ToastProvider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

/**
 * Bulk salary-template assignment (CEO req, Dec 2026): pick MANY employees,
 * assign ONE salary template, with a COMMON CTC (single annual value for
 * everyone) or INDIVIDUAL CTCs (per-employee annual values). Shared by the
 * Payroll settings templates grid and the Employee directory bulk actions.
 */
interface BulkAssignTemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When opened from a specific template card, that template is locked in. */
  fixedTemplate?: { id: string; name: string } | null;
  /** Employees already selected by the caller (e.g. directory checkboxes). */
  preselectedEmployeeIds?: string[];
  /** Called after a successful assignment so the caller can refresh its data. */
  onAssigned?: (result: {
    assigned: number;
    failed: Array<{ employeeId: string; reason: string }>;
  }) => void;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);

export function BulkAssignTemplateDialog({
  open,
  onOpenChange,
  fixedTemplate = null,
  preselectedEmployeeIds = [],
  onAssigned,
}: BulkAssignTemplateDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [templateId, setTemplateId] = useState("");
  const [ctcMode, setCtcMode] = useState<"COMMON" | "INDIVIDUAL">("COMMON");
  const [commonCtc, setCommonCtc] = useState("");
  const [individualCtcs, setIndividualCtcs] = useState<Record<string, string>>({});

  // Reset the dialog state each time it opens
  useEffect(() => {
    if (open) {
      setSearch("");
      setSelectedIds(new Set(preselectedEmployeeIds));
      setTemplateId(fixedTemplate?.id || "");
      setCtcMode("COMMON");
      setCommonCtc("");
      setIndividualCtcs({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Templates (same cache key as the Payroll settings grid)
  const { data: templates } = useQuery({
    queryKey: ["salaryTemplates"],
    queryFn: () => api.get("/payroll/templates").then((res) => res.data),
    enabled: open,
  });

  // employeeId → currently assigned salary-structure summary
  const { data: assignments } = useQuery({
    queryKey: ["salaryTemplateAssignments"],
    queryFn: () =>
      api.get("/payroll/templates/assignments").then((res) => res.data),
    enabled: open,
  });

  // Active employees for the picker
  const { data: employees, isLoading: loadingEmployees } = useQuery({
    queryKey: ["employeesForBulkAssign", "ACTIVE"],
    queryFn: () =>
      api
        .get("/employees", { params: { status: "ACTIVE" } })
        .then((res) => res.data),
    enabled: open,
  });

  const activeEmployees: any[] = Array.isArray(employees) ? employees : [];

  // Drop preselections that are not ACTIVE employees in this company
  useEffect(() => {
    if (!open || activeEmployees.length === 0) return;
    setSelectedIds((prev) => {
      const valid = new Set(activeEmployees.map((e: any) => e.id));
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeEmployees.length]);

  const filteredEmployees = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return activeEmployees;
    return activeEmployees.filter((emp: any) => {
      const name = `${emp.firstName} ${emp.lastName}`.toLowerCase();
      const code = (emp.employeeCode || "").toLowerCase();
      const dept = (emp.department?.name || "").toLowerCase();
      return name.includes(term) || code.includes(term) || dept.includes(term);
    });
  }, [activeEmployees, search]);

  const selectedTemplate = fixedTemplate
    ? fixedTemplate
    : (templates || []).find((t: any) => t.id === templateId) || null;

  const currentAssignment = (empId: string) =>
    assignments?.[empId] as
      | {
          basicSalary: number;
          gross: number;
          matchedTemplateName?: string;
        }
      | undefined;

  // Prefill individual CTCs with the employee's current gross × 12 when known
  const prefillCtc = (empId: string) =>
    currentAssignment(empId)
      ? String(Math.round(currentAssignment(empId)!.gross * 12))
      : "";

  const toggleEmployee = (empId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) {
        next.delete(empId);
      } else {
        next.add(empId);
        if (ctcMode === "INDIVIDUAL" && !individualCtcs[empId]) {
          setIndividualCtcs((c) => ({
            ...c,
            [empId]: prefillCtc(empId),
          }));
        }
      }
      return next;
    });
  };

  const switchCtcMode = (mode: "COMMON" | "INDIVIDUAL") => {
    setCtcMode(mode);
    if (mode === "INDIVIDUAL") {
      setIndividualCtcs((prev) => {
        const next = { ...prev };
        selectedIds.forEach((id) => {
          if (!next[id]) next[id] = prefillCtc(id);
        });
        return next;
      });
    }
  };

  const allFilteredSelected =
    filteredEmployees.length > 0 &&
    filteredEmployees.every((emp: any) => selectedIds.has(emp.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      if (allFilteredSelected) {
        // Uncheck only the shown rows, keep selections made elsewhere
        const next = new Set(prev);
        filteredEmployees.forEach((emp: any) => next.delete(emp.id));
        return next;
      }
      const next = new Set(prev);
      filteredEmployees.forEach((emp: any) => {
        next.add(emp.id);
        if (ctcMode === "INDIVIDUAL" && !individualCtcs[emp.id]) {
          setIndividualCtcs((c) => ({ ...c, [emp.id]: prefillCtc(emp.id) }));
        }
      });
      return next;
    });
  };

  // Inline validation
  const missingCtcNames: string[] = [];
  if (ctcMode === "INDIVIDUAL") {
    selectedIds.forEach((id) => {
      const ctc = Number(individualCtcs[id]);
      if (!ctc || ctc <= 0) {
        const emp = activeEmployees.find((e: any) => e.id === id);
        if (emp) missingCtcNames.push(`${emp.firstName} ${emp.lastName}`);
      }
    });
  }

  const validationError = useMemo(() => {
    if (!selectedTemplate) return "Select a salary template to assign.";
    if (selectedIds.size === 0) return "Select at least one employee.";
    if (ctcMode === "COMMON") {
      if (!Number(commonCtc) || Number(commonCtc) <= 0) {
        return "Enter a Common CTC greater than 0 (annual).";
      }
    } else if (missingCtcNames.length > 0) {
      return `Enter an Individual CTC greater than 0 for: ${missingCtcNames.slice(0, 5).join(", ")}${missingCtcNames.length > 5 ? ` +${missingCtcNames.length - 5} more` : ""}.`;
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplate, selectedIds, ctcMode, commonCtc, individualCtcs]);

  const assignMutation = useMutation({
    mutationFn: async () => {
      const body: any = {
        templateId: selectedTemplate!.id,
        employeeIds: [...selectedIds],
        ctcMode,
      };
      if (ctcMode === "COMMON") {
        body.commonCtc = Number(commonCtc);
      } else {
        body.individualCtcs = [...selectedIds].map((id) => ({
          employeeId: id,
          ctc: Number(individualCtcs[id]),
        }));
      }
      const res = await api.post("/payroll/templates/bulk-assign", body);
      return res.data as {
        assigned: number;
        failed: Array<{ employeeId: string; reason: string }>;
      };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["salaryTemplateAssignments"] });
      queryClient.invalidateQueries({ queryKey: ["salaryTemplates"] });
      const failedNote =
        result.failed.length > 0
          ? ` ${result.failed.length} could not be assigned.`
          : "";
      toast({
        title: `Assigned "${selectedTemplate!.name}" to ${result.assigned} employee${result.assigned === 1 ? "" : "s"}.`,
        description: failedNote || undefined,
        variant: result.failed.length > 0 ? "warning" : undefined,
      });
      if (result.failed.length > 0) {
        console.warn("Bulk assign failures:", result.failed);
      }
      onAssigned?.(result);
      onOpenChange(false);
    },
    onError: (error: any) => {
      toast(
        error.response?.data?.message ||
          "Failed to assign the salary template.",
        "error",
      );
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto bg-card border-border sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Users className="h-5 w-5 text-indigo-600" />
            Assign Salary Template to Employees
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* TEMPLATE SELECTOR (hidden when opened from a template card) */}
          {!fixedTemplate && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                Salary Template *
              </label>
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400"
              >
                <option value="">Select a template…</option>
                {(templates || []).map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {fixedTemplate && (
            <div className="flex items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-sm text-indigo-800">
              <Briefcase className="h-4 w-4 shrink-0" />
              <span>
                Template: <strong>{fixedTemplate.name}</strong>
              </span>
            </div>
          )}

          {/* CTC MODE */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">CTC Mode *</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => switchCtcMode("COMMON")}
                className={`flex-1 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                  ctcMode === "COMMON"
                    ? "border-indigo-400 bg-indigo-50 text-indigo-800"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                <span className="font-semibold">Common CTC</span>
                <span className="block text-xs text-slate-500">
                  One annual CTC applied to every selected employee
                </span>
              </button>
              <button
                type="button"
                onClick={() => switchCtcMode("INDIVIDUAL")}
                className={`flex-1 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                  ctcMode === "INDIVIDUAL"
                    ? "border-indigo-400 bg-indigo-50 text-indigo-800"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                <span className="font-semibold">Individual CTC</span>
                <span className="block text-xs text-slate-500">
                  A separate annual CTC per employee
                </span>
              </button>
            </div>
            {ctcMode === "COMMON" && (
              <div className="space-y-1.5 pt-1">
                <label className="text-xs font-medium text-slate-500">
                  Common Annual CTC (₹)
                </label>
                <Input
                  type="number"
                  min="0"
                  placeholder="e.g. 600000"
                  value={commonCtc}
                  onChange={(e) => setCommonCtc(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* EMPLOYEE PICKER */}
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label className="text-sm font-medium text-slate-700">
                Employees ({selectedIds.size} selected)
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Search name, code, department…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 w-full pl-8 sm:w-56"
                />
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
              {loadingEmployees ? (
                <div className="p-6 text-center text-sm text-slate-400">
                  Loading employees…
                </div>
              ) : filteredEmployees.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-400">
                  No active employees match the search.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  <li className="flex items-center gap-3 bg-slate-50/80 px-3 py-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-indigo-600"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label="Select all filtered employees"
                    />
                    <span className="text-xs font-semibold text-slate-500">
                      Select all shown
                    </span>
                  </li>
                  {filteredEmployees.map((emp: any) => {
                    const assignment = currentAssignment(emp.id);
                    const isSelected = selectedIds.has(emp.id);
                    const ctcInvalid =
                      ctcMode === "INDIVIDUAL" &&
                      isSelected &&
                      (!Number(individualCtcs[emp.id]) ||
                        Number(individualCtcs[emp.id]) <= 0);
                    return (
                      <li
                        key={emp.id}
                        className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 accent-indigo-600"
                            checked={isSelected}
                            onChange={() => toggleEmployee(emp.id)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-medium text-slate-900">
                                {emp.firstName} {emp.lastName}
                              </span>
                              {emp.employeeCode && (
                                <span className="font-mono text-[11px] text-slate-400">
                                  {emp.employeeCode}
                                </span>
                              )}
                              {assignment ? (
                                <Badge
                                  variant="outline"
                                  className="border-emerald-200 bg-emerald-50 text-[10px] font-semibold text-emerald-700"
                                  title={`Current salary structure: ${formatCurrency(assignment.gross)}/mo gross`}
                                >
                                  {assignment.matchedTemplateName ||
                                    `Assigned · ${formatCurrency(assignment.gross)}/mo`}
                                </Badge>
                              ) : (
                                <span className="text-[10px] italic text-slate-400">
                                  no salary structure
                                </span>
                              )}
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              {emp.department?.name || "Unassigned"}
                            </span>
                          </span>
                        </label>
                        {ctcMode === "INDIVIDUAL" && isSelected && (
                          <div className="w-full sm:w-40">
                            <Input
                              type="number"
                              min="0"
                              placeholder="Annual CTC (₹)"
                              value={individualCtcs[emp.id] ?? ""}
                              onChange={(e) =>
                                setIndividualCtcs((c) => ({
                                  ...c,
                                  [emp.id]: e.target.value,
                                }))
                              }
                              className={`h-8 text-xs ${ctcInvalid ? "border-rose-400 focus:border-rose-500" : ""}`}
                            />
                            {ctcInvalid && (
                              <p className="mt-0.5 text-[10px] font-medium text-rose-600">
                                CTC required (&gt; 0)
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* VALIDATION ERROR */}
          {validationError && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => assignMutation.mutate()}
            disabled={!!validationError || assignMutation.isPending}
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            {assignMutation.isPending
              ? "Assigning…"
              : `Assign to ${selectedIds.size} employee${selectedIds.size === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
