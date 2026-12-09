"use client";

/**
 * Quick Enroll — one-click cohort enrollment for a training plan.
 * Uses the existing POST /training/enrollments mutation; kit-styled UI only.
 */
import React, { useState, useEffect, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UserPlus, Search, Loader2, Building2, Users, Check } from "lucide-react";
import api from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { btn, StatusChip } from "@/components/ui/kit";

interface QuickEnrollModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  plan: { id: string; title: string } | null;
}

export default function QuickEnrollModal({
  isOpen,
  onClose,
  onSuccess,
  plan,
}: QuickEnrollModalProps) {
  const { toast } = useToast();
  const [employees, setEmployees] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds([]);
    setSearch("");
    setLoading(true);
    api
      .get("/employees")
      .then((res) => setEmployees(res.data || []))
      .catch(() => setEmployees([]))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) =>
      [e.firstName, e.lastName, e.employeeCode, e.department?.name, e.designation?.name]
        .map((v) => (v || "").toLowerCase())
        .some((v) => v.includes(q)),
    );
  }, [employees, search]);

  const toggle = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const handleSubmit = async () => {
    if (!plan || selectedIds.length === 0) return;
    try {
      setSubmitting(true);
      const res = await api.post("/training/enrollments", {
        planId: plan.id,
        employeeIds: selectedIds,
      });
      const count = Array.isArray(res.data) ? res.data.length : selectedIds.length;
      toast(
        count > 0
          ? `${count} employee${count > 1 ? "s" : ""} enrolled in "${plan.title}"`
          : "Selected employees were already enrolled in this plan",
        "success",
      );
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast(err.response?.data?.message || "Failed to enroll employees", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg rounded-2xl border shadow-2xl p-6">
        <DialogHeader className="pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
              <UserPlus className="h-5 w-5" />
            </span>
            <div>
              <DialogTitle className="text-lg font-bold tracking-tight text-slate-900">
                Quick Enroll Employees
              </DialogTitle>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Plan: <span className="font-medium">{plan?.title || "—"}</span>
              </p>
            </div>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          </div>
        ) : (
          <div className="space-y-3 pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Search name, code, department..."
                  className="h-8 pl-8 text-xs"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <StatusChip tone="info">
                {selectedIds.length} selected
              </StatusChip>
            </div>

            <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-1.5">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  No employees match this search.
                </p>
              ) : (
                filtered.map((emp) => {
                  const isSelected = selectedIds.includes(emp.id);
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => toggle(emp.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isSelected
                          ? "border-indigo-200 bg-indigo-50 font-medium text-indigo-900"
                          : "border-transparent text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                            isSelected
                              ? "bg-indigo-600 text-white"
                              : "border border-slate-200 bg-slate-100 text-slate-500"
                          }`}
                        >
                          {isSelected ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            (emp.firstName?.[0] || "") + (emp.lastName?.[0] || "")
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">
                            {emp.firstName} {emp.lastName}
                          </span>
                          <span className="flex items-center gap-1 text-[10px] text-slate-400">
                            <Building2 className="h-2.5 w-2.5" />
                            {emp.department?.name || "General"} · {emp.designation?.name || emp.role}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {emp.employeeCode || ""}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        <DialogFooter className="pt-3 border-t border-slate-100 mt-3">
          <button type="button" className={btn.outline} onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button
            type="button"
            className={btn.primary}
            onClick={handleSubmit}
            disabled={submitting || selectedIds.length === 0 || !plan}
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Users className="h-3.5 w-3.5" />
            )}
            Enroll {selectedIds.length > 0 ? `(${selectedIds.length})` : ""}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
