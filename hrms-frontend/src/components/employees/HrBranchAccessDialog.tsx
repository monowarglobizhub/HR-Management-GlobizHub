"use client";

/**
 * v3.40.5 — HR branch jurisdiction dialog.
 *
 * Choose which branches an HR Head manages:
 *  - at least one branch ticked → they manage ONLY those branches
 *  - nothing ticked (cleared)   → company-wide: they manage EVERY branch
 *
 * This drives the backend HR scoping used by the Date-of-Joining guard and
 * (going forward) other HR-scoped checks.
 */

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Building2, Globe, Loader2 } from "lucide-react";
import { organizationApi } from "@/lib/api/organization";
import { employeesApi } from "@/lib/api/employees";

export function HrBranchAccessDialog({
  open,
  onOpenChange,
  hrEmployee,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hrEmployee: { id: string; firstName: string; lastName: string };
  onSaved?: () => void;
}) {
  const { toast } = useToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const branchesQuery = useQuery({
    queryKey: ["branches", open],
    queryFn: () => organizationApi.getBranches(),
    enabled: open,
  });

  useEffect(() => {
    if (!open || !hrEmployee?.id) return;
    employeesApi
      .getHrBranchAccess(hrEmployee.id)
      .then((res: any) => {
        setSelected(res.branchIds || []);
        setLoadedFor(hrEmployee.id);
      })
      .catch(() => {
        setSelected([]);
        setLoadedFor(hrEmployee.id);
      });
  }, [open, hrEmployee?.id]);

  const toggle = (branchId: string) => {
    setSelected((prev) =>
      prev.includes(branchId)
        ? prev.filter((b) => b !== branchId)
        : [...prev, branchId],
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      const res: any = await employeesApi.setHrBranchAccess(
        hrEmployee.id,
        selected,
      );
      toast(
        res.companyWide
          ? `${res.hrName} now manages ALL branches (company-wide).`
          : `${res.hrName} now manages ${res.branchIds.length} branch${res.branchIds.length > 1 ? "es" : ""}.`,
      );
      onSaved?.();
      onOpenChange(false);
    } catch (err: any) {
      toast(err.response?.data?.message || "Failed to save HR branches", "error");
    } finally {
      setSaving(false);
    }
  };

  const branches: any[] = (branchesQuery.data as any[]) || [];
  const companyWide = selected.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Building2 className="w-4 h-4 text-primary" />
            HR branches — {hrEmployee?.firstName} {hrEmployee?.lastName}
          </DialogTitle>
          <DialogDescription>
            Tick the branches this HR Head manages. Leave everything unticked
            to let them manage <strong>all branches</strong> (company-wide).
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-64 overflow-y-auto rounded-lg border divide-y">
          {branches.length === 0 && (
            <p className="text-sm text-slate-400 p-3">
              No branches defined yet — HR manages the whole company.
            </p>
          )}
          {branches.map((b: any) => (
            <label
              key={b.id}
              className="flex items-center gap-2.5 px-3 py-2.5 text-sm cursor-pointer hover:bg-muted/60"
            >
              <input
                type="checkbox"
                checked={selected.includes(b.id)}
                onChange={() => toggle(b.id)}
              />
              <span className="flex-1">{b.name}</span>
              {b.location ? (
                <span className="text-xs text-slate-400">{b.location}</span>
              ) : null}
            </label>
          ))}
        </div>

        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          {companyWide ? (
            <>
              <Globe className="w-3.5 h-3.5 text-emerald-600" />
              Currently company-wide — every branch, no restrictions.
            </>
          ) : (
            <>
              <Building2 className="w-3.5 h-3.5 text-sky-600" />
              Currently limited to {selected.length} branch
              {selected.length > 1 ? "es" : ""}.
            </>
          )}
        </p>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={saving || loadedFor !== hrEmployee?.id}>
            {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
            Save access
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
