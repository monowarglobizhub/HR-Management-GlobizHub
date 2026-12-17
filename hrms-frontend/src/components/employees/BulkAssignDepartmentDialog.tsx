"use client";

// v3.40.1 — bulk "Assign a Department" dialog: move every selected employee
// into one department (or clear their department assignment). Mirrors the
// BulkAssignTemplateDialog interaction: preselected employees, a single
// picker, a per-item skip summary from the backend.
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Building2, Loader2 } from "lucide-react";
import { organizationApi } from "@/lib/api";
import { employeesApi } from "@/lib/api/employees";

export function BulkAssignDepartmentDialog({
  open,
  onOpenChange,
  preselectedEmployeeIds,
  onAssigned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedEmployeeIds: string[];
  onAssigned?: (result: { assigned: number; skipped: { name: string; reason: string }[] }) => void;
}) {
  const [departments, setDepartments] = useState<any[]>([]);
  const [departmentId, setDepartmentId] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [summary, setSummary] = useState<{ assigned: number; skipped: { name: string; reason: string }[] } | null>(null);

  useEffect(() => {
    if (open) {
      organizationApi
        .getDepartments()
        .then((deps) => setDepartments(deps as any[]))
        .catch(() => setDepartments([]));
      setDepartmentId("");
      setSummary(null);
    }
  }, [open]);

  const handleSubmit = async () => {
    if (preselectedEmployeeIds.length === 0) return;
    setIsSubmitting(true);
    try {
      const result = await employeesApi.bulkAssignDepartment(
        preselectedEmployeeIds,
        departmentId || null,
      );
      const skipped = (result.skipped || []).filter((s: any) => s.reason);
      setSummary({ assigned: result.assignedCount ?? 0, skipped });
      onAssigned?.({ assigned: result.assignedCount ?? 0, skipped });
    } catch (err: any) {
      alert(err.response?.data?.message || "Failed to assign the department");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-emerald-600" />
            Assign department to {preselectedEmployeeIds.length} employee{preselectedEmployeeIds.length === 1 ? "" : "s"}
          </DialogTitle>
          <DialogDescription>
            Employees are moved into the selected department — anyone already in another department is reassigned. The department's reporting line follows its head.
          </DialogDescription>
        </DialogHeader>

        {summary ? (
          <div className="space-y-2 text-sm">
            <p className="font-medium text-emerald-700">
              {summary.assigned} employee{summary.assigned === 1 ? "" : "s"} assigned.
            </p>
            {summary.skipped.length > 0 && (
              <div className="text-xs text-muted-foreground space-y-1">
                <p className="font-medium">Skipped:</p>
                {summary.skipped.map((s, i) => (
                  <p key={i}>
                    {s.name || "Unknown"} — {s.reason}
                  </p>
                ))}
              </div>
            )}
          </div>
        ) : (
          <select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="h-10 w-full text-sm rounded-md border border-input bg-white px-3"
          >
            <option value="">No department (clear assignment)</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d._count?.employees ? ` — ${d._count.employees} member(s)` : ""}
              </option>
            ))}
          </select>
        )}

        <DialogFooter>
          {summary ? (
            <Button onClick={() => onOpenChange(false)} className="cursor-pointer">
              Done
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting} className="cursor-pointer">
                Cancel
              </Button>
              <Button onClick={handleSubmit} disabled={isSubmitting} className="cursor-pointer">
                {isSubmitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                Assign
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
