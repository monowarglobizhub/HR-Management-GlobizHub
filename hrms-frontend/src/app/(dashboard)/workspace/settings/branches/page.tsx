"use client";

/**
 * v3.45.0 — Branches management page with:
 *  - Inline create / delete / search
 *  - Branch Head & Branch HR Head assignment (entire branch reporting managers!)
 *  - Per-branch every-minute GPS tracking override (Inherit / ON / OFF + radius)
 *  - Per-branch clock-out radius toggle
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { organizationApi, employeesApi } from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Trash2,
  Loader2,
  MapPin,
  Building2,
  Search,
  Star,
  UserCheck,
  Navigation,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ToastProvider";
import { PAYSLIP_TEMPLATES } from "@/lib/payslipTemplates";

export default function BranchesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // v3.38.1 — per-branch clock-out policy: within geofence radius vs any location
  const toggleClockOutRadius = (branch: any) =>
    organizationApi
      .updateBranch(branch.id, {
        clockOutRadiusEnforced: branch.clockOutRadiusEnforced === false,
      })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ["branches"] });
        toast({ title: "Updated clock-out policy", variant: "success" });
      })
      .catch((err: any) =>
        toast({
          title: err?.response?.data?.message || "Failed to update branch",
          variant: "error",
        }),
      );

  // v3.45.0 — cycle per-branch every-minute GPS tracking: inherit (null) → ON (true) → OFF (false)
  const updateBranchMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      organizationApi.updateBranch(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      toast({ title: "Branch updated", variant: "success" });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to update branch",
        variant: "error",
      }),
  });

  const [newName, setNewName] = useState("");
  const [newCity, setNewCity] = useState("");
  const [search, setSearch] = useState("");

  const { data: branches, isLoading } = useQuery({
    queryKey: ["branches"],
    queryFn: () => organizationApi.getBranches(),
  });

  const { data: employeesData } = useQuery({
    queryKey: ["employees-branch-heads"],
    queryFn: () => employeesApi.getAll({ limit: 1000 }),
  });
  const employees: any[] = Array.isArray(employeesData)
    ? employeesData
    : employeesData?.data || employeesData?.employees || [];

  const createMutation = useMutation({
    mutationFn: (data: { name: string; city?: string }) =>
      organizationApi.createBranch({ name: data.name, city: data.city }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      setNewName("");
      setNewCity("");
      toast({ title: "Branch added", variant: "success" });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to add branch",
        variant: "error",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteBranch(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      toast({ title: "Branch deleted", variant: "success" });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to delete branch",
        variant: "error",
      }),
  });

  const filtered = useMemo(() => {
    const list = branches || [];
    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter(
      (b: any) =>
        (b.name || "").toLowerCase().includes(q) ||
        (b.city || "").toLowerCase().includes(q),
    );
  }, [branches, search]);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Branches &amp; Branch Heads
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Assign Branch Head &amp; Branch HR Head (entire-branch reporting managers), configure every-minute GPS tracking per branch, and control clock-out policy.
          </p>
        </div>
        <Link
          href="/workspace/settings"
          className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Full organization settings →
        </Link>
      </div>

      {/* Inline create */}
      <Card>
        <CardContent className="p-4">
          <p className="text-xs font-semibold text-foreground mb-2.5">Add a branch</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Branch name (e.g. Mumbai HQ)"
              className="flex-1"
            />
            <Input
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              placeholder="City (optional)"
              className="sm:w-44"
            />
            <Button
              onClick={() =>
                newName.trim() && createMutation.mutate({ name: newName.trim(), city: newCity.trim() || undefined })
              }
              disabled={!newName.trim() || createMutation.isPending}
            >
              {createMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              Add
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search branches by name or city…"
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Building2 className="size-8 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground mt-2">
              {(branches || []).length === 0 ? "No branches yet" : "No branches match your search"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {(branches || []).length === 0
                ? "Add your first office location above."
                : "Try a different search term."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((branch: any) => {
            const gpsMode =
              branch.breakMovementEnabled === true
                ? "on"
                : branch.breakMovementEnabled === false
                  ? "off"
                  : "inherit";
            return (
              <Card key={branch.id} className="group">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-3">
                      <div className="size-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                        <MapPin className="size-4.5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate flex items-center gap-1.5">
                          {branch.name}
                          {branch.isHeadquarters && (
                            <Badge variant="secondary" className="text-[10px] gap-0.5">
                              <Star className="size-2.5" /> HQ
                            </Badge>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {[branch.city, branch.address].filter(Boolean).join(" · ") || "No address set"}
                        </p>
                        {branch.allowedRadiusMeters != null && (
                          <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                            Geofence radius: {branch.allowedRadiusMeters} m
                          </p>
                        )}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 shrink-0"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Delete branch "${branch.name}"? Departments linked to it will be unassigned.`)) {
                          deleteMutation.mutate(branch.id);
                        }
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>

                  {/* Entire-branch reporting managers */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-border/60">
                    <label className="space-y-1">
                      <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        <UserCheck className="size-3" /> Branch Head
                      </span>
                      <select
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                        value={branch.headEmployeeId || ""}
                        onChange={(e) =>
                          updateBranchMutation.mutate({
                            id: branch.id,
                            data: { headEmployeeId: e.target.value || null },
                          })
                        }
                      >
                        <option value="">— Unassigned —</option>
                        {employees.map((emp: any) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.firstName} {emp.lastName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        <UserCheck className="size-3" /> Branch HR Head
                      </span>
                      <select
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                        value={branch.hrHeadEmployeeId || ""}
                        onChange={(e) =>
                          updateBranchMutation.mutate({
                            id: branch.id,
                            data: { hrHeadEmployeeId: e.target.value || null },
                          })
                        }
                      >
                        <option value="">— Unassigned —</option>
                        {employees.map((emp: any) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.firstName} {emp.lastName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Per-branch GPS & clock-out toggles */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      <Navigation className="size-3 text-muted-foreground" />
                      <span className="text-[11px] text-muted-foreground">1-min GPS:</span>
                      <select
                        className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
                        value={gpsMode}
                        onChange={(e) => {
                          const val =
                            e.target.value === "on"
                              ? true
                              : e.target.value === "off"
                                ? false
                                : null;
                          updateBranchMutation.mutate({
                            id: branch.id,
                            data: { breakMovementEnabled: val },
                          });
                        }}
                      >
                        <option value="inherit">Use company default</option>
                        <option value="on">Enabled for branch</option>
                        <option value="off">Disabled for branch</option>
                      </select>
                    </div>
                    <Badge
                      variant={branch.clockOutRadiusEnforced === false ? "secondary" : "default"}
                      className="text-[10px] cursor-pointer"
                      title="Click to switch this branch's clock-out policy"
                      onClick={() => toggleClockOutRadius(branch)}
                    >
                      {branch.clockOutRadiusEnforced === false
                        ? "Clock-out: any location"
                        : "Clock-out: within radius"}
                    </Badge>
                  </div>

                  {/* Per-branch Salary Slip PDF Template & Address Mode override */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-border/60">
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Payslip Template Override
                      </span>
                      <select
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-[11px]"
                        value={branch.payslipTemplate || ""}
                        onChange={(e) =>
                          updateBranchMutation.mutate({
                            id: branch.id,
                            data: { payslipTemplate: e.target.value || null },
                          })
                        }
                      >
                        <option value="">Use company global template</option>
                        {PAYSLIP_TEMPLATES.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Payslip Address Mode
                      </span>
                      <select
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-[11px]"
                        value={branch.payslipAddressMode || ""}
                        onChange={(e) =>
                          updateBranchMutation.mutate({
                            id: branch.id,
                            data: { payslipAddressMode: e.target.value || null },
                          })
                        }
                      >
                        <option value="">Use company default</option>
                        <option value="BRANCH">Branch Office only</option>
                        <option value="HQ">Head Office (HQ) only</option>
                        <option value="BOTH">Both HQ &amp; Branch</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Signatory Name (override)
                      </span>
                      <input
                        type="text"
                        defaultValue={branch.payslipSignatoryName || ""}
                        placeholder="Company default"
                        onBlur={(e) => {
                          const next = e.target.value.trim() || null;
                          if (next !== (branch.payslipSignatoryName || null)) {
                            updateBranchMutation.mutate({
                              id: branch.id,
                              data: { payslipSignatoryName: next },
                            });
                          }
                        }}
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Signatory Designation (override)
                      </span>
                      <input
                        type="text"
                        defaultValue={branch.payslipSignatoryDesignation || ""}
                        placeholder="e.g. Branch Manager"
                        onBlur={(e) => {
                          const next = e.target.value.trim() || null;
                          if (next !== (branch.payslipSignatoryDesignation || null)) {
                            updateBranchMutation.mutate({
                              id: branch.id,
                              data: { payslipSignatoryDesignation: next },
                            });
                          }
                        }}
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                      />
                    </label>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {(branches || []).length > 0 && (
        <p className="text-xs text-muted-foreground">
          <Badge variant="secondary">{(branches || []).length}</Badge>{" "}
          branch{(branches || []).length === 1 ? "" : "es"} in total.
        </p>
      )}
    </div>
  );
}
