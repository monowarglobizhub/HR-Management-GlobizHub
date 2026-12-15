"use client";

import { designationsApi } from "@/lib/api";
import Link from "next/link";
import { useBulkSelection, SelectAllCheckbox, BulkActionBar } from "@/components/ui/bulk-select";
import { btn } from "@/components/ui/kit";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Trash2,
  Pencil,
  Shield,
  ChevronRight,
  ChevronDown,
  Loader2,
  Save,
  Users,
  LayoutDashboard,
  Eye,
  Monitor,
  Settings2,
  Check,
  Search,
  Palette,
  Lock,
  Info,
  ArrowUpCircle,
  Layers,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { usePlanModules } from "@/context/PlanModulesContext";
import { useToast } from "@/components/ToastProvider";
import {
  type Designation,
  SIDEBAR_MODULES,
  PERMISSION_MODULES,
  PERMISSION_ACTIONS,
  DASHBOARD_WIDGETS,
  DESIGNATION_COLORS,
  getDefaultSidebarModules,
  getDefaultDashboardWidgets,
  getDefaultModulePermissions,
} from "@/lib/permissions";
import {
  MODULE_REGISTRY,
  MODULE_GROUPS,
  ALWAYS_ON_MODULE_KEYS,
  type PlanModuleRegistryEntry,
} from "@/lib/plan-modules";

// ============================================================
// Constants & helpers
// ============================================================

const ROLE_LABELS: Record<string, string> = {
  EMPLOYEE: "Employee",
  MANAGER: "Manager",
  HR_HEAD: "HR Admin",
  SUPER_ADMIN: "Super Admin",
  OWNER: "Owner",
};

/** Widget key → the plan module its data depends on. Widgets not listed here are ungated. */
const WIDGET_MODULE_DEPENDENCY: Record<string, string> = {
  welcome_banner: "attendance",
  clock_in_widget: "attendance",
  attendance_stats: "attendance",
  leave_balance: "leave",
  leave_balances_table: "leave_approvals",
  employee_stats: "employees",
  team_overview: "employees",
  payroll_summary: "payroll",
};

/** Widgets that are always enabled at runtime and cannot be switched off. */
const FORCED_WIDGET_KEYS: string[] = ["clock_in_widget"];

/** Registry modules whose stored permissions use the full CRUD action vocabulary. */
const CRUD_PERMISSION_MODULE_KEYS = new Set<string>(
  PERMISSION_MODULES.map((m) => m.key)
);

const SIDEBAR_ICON_BY_KEY = new Map<string, LucideIcon>(
  SIDEBAR_MODULES.map((m) => [m.key, m.icon])
);

const getModuleIcon = (key: string): LucideIcon =>
  SIDEBAR_ICON_BY_KEY.get(key) ?? Layers;

const matchesSearch = (entry: PlanModuleRegistryEntry, rawQuery: string): boolean => {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return (
    entry.name.toLowerCase().includes(q) ||
    entry.key.toLowerCase().includes(q) ||
    entry.description.toLowerCase().includes(q)
  );
};

const formatMonthlyPrice = (monthlyPrice: number, isPaid: boolean): string => {
  if (!isPaid || monthlyPrice <= 0) return "Free";
  return `₹${monthlyPrice.toLocaleString("en-IN")}/month`;
};

// ============================================================
// Main Page Component
// ============================================================

export default function DesignationsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [selectedDesignation, setSelectedDesignation] = useState<Designation | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  // Fetch all designations
  const { data: designations = [], isLoading } = useQuery<Designation[]>({
    queryKey: ["designations"],
    queryFn: async () => {
      try {
        return await designationsApi.getAll();
      } catch {
        // API not ready — return empty so page still renders
        return [];
      }
    },
  });

  const filteredDesignations = designations.filter((d) =>
    (d.name || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  // ── Bulk selection (mark-all + bulk delete) over the visible, deletable
  // designations — system (isDefault) ones show no delete affordance either.
  const bulkSelectableIds = useMemo(
    () =>
      designations
        .filter(
          (d) =>
            !d.isDefault &&
            (d.name || "").toLowerCase().includes(searchQuery.toLowerCase())
        )
        .map((d) => d.id),
    [designations, searchQuery]
  );
  const bulk = useBulkSelection(bulkSelectableIds);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Sequential DELETE /organization/designations/:id per selected id with
  // per-item error capture; failures (e.g. designation in use) are collected
  // and reported together in one summary.
  const handleBulkDelete = async () => {
    const ids = Array.from(bulk.selected);
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `Delete ${ids.length} designation(s)? Employees using them will fall back to their base role defaults. This cannot be undone.`
      )
    )
      return;
    setBulkDeleting(true);
    const failures: string[] = [];
    try {
      for (const id of ids) {
        const name = designations.find((d) => d.id === id)?.name || id;
        try {
          await designationsApi.delete(id);
        } catch (err: any) {
          failures.push(
            `${name}: ${err?.response?.data?.message || err?.message || "delete failed"}`
          );
        }
      }
    } finally {
      queryClient.invalidateQueries({ queryKey: ["designations"] });
      if (selectedDesignation && ids.includes(selectedDesignation.id)) {
        setSelectedDesignation(null);
      }
      bulk.clear();
      setBulkDeleting(false);
    }
    alert(
      failures.length === 0
        ? `Deleted ${ids.length} designation(s)`
        : `Deleted ${ids.length - failures.length} designation(s); ${failures.length} failed:\n${failures.join("\n")}`
    );
  };

  const deleteDesignation = useMutation({
    mutationFn: async ({ id }: { id: string; name: string }) => {
      await designationsApi.delete(id);
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["designations"] });
      if (selectedDesignation) setSelectedDesignation(null);
      toast(`${variables.name} designation deleted`, "info");
    },
    onError: (err: any) => {
      toast({
        title: err?.response?.data?.message || "Failed to delete designation",
        variant: "destructive",
      });
    },
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground sm:text-3xl flex items-center gap-3">
            <div className="p-2.5 bg-primary/20 rounded-xl">
              <Shield className="w-6 h-6 text-secondary" />
            </div>
            Designations &amp; Permissions
          </h1>
          <p className="text-muted-foreground mt-1.5 text-sm max-w-2xl">
            Designation-wise access control — choose which sidebar modules, dashboard widgets and
            action permissions each designation gets. Assignment is plan-aware: modules not included
            in your current plan stay locked and show the upgrade path.
          </p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger className="inline-flex h-9 items-center justify-center rounded-md bg-secondary px-4 py-2 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary/90 shadow-sm cursor-pointer whitespace-nowrap">
            <Plus className="w-4 h-4 mr-2" />
            New Designation
          </DialogTrigger>
          <CreateDesignationDialog
            onClose={() => setCreateOpen(false)}
            onCreated={(d) => {
              setSelectedDesignation(d);
              setCreateOpen(false);
              toast({
                title: `${d.name} designation created`,
                description: "It starts with the base-role defaults — fine-tune sidebar, widget and permission access below.",
              });
            }}
          />
        </Dialog>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Panel — Designation List */}
        <div className="lg:col-span-4 space-y-4">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/60" />
            <Input
              placeholder="Search designations..."
              className="pl-10 bg-card border-border"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Select-all header for bulk delete */}
          {bulkSelectableIds.length > 0 && (
            <label className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground cursor-pointer">
              <SelectAllCheckbox
                checked={bulk.isAllSelected}
                indeterminate={bulk.count > 0 && !bulk.isAllSelected}
                onChange={bulk.toggleAll}
                label="Select all designations"
              />
              Select all
            </label>
          )}

          {/* Designation Cards */}
          <div className="space-y-2 max-h-[calc(100vh-280px)] overflow-y-auto pr-1">
            {isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="p-4 rounded-xl border border-border bg-card space-y-2">
                    <div className="flex items-center justify-between">
                      <Skeleton className="h-4 w-32 rounded" />
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </div>
                    <Skeleton className="h-3 w-48 rounded" />
                  </div>
                ))}
              </div>
            ) : filteredDesignations.length === 0 ? (
              <EmptyDesignationState onCreateClick={() => setCreateOpen(true)} />
            ) : (
              filteredDesignations.map((d) => (
                <DesignationCard
                  key={d.id}
                  designation={d}
                  isSelected={selectedDesignation?.id === d.id}
                  onSelect={() => setSelectedDesignation(d)}
                  selectionChecked={bulk.isSelected(d.id)}
                  onToggleSelection={() => bulk.toggle(d.id)}
                  onDelete={() => {
                    if (confirm(`Delete designation "${d.name}"? Employees using it will fall back to their base role defaults. This cannot be undone.`)) {
                      deleteDesignation.mutate({ id: d.id, name: d.name });
                    }
                  }}
                />
              ))
            )}
          </div>
        </div>

        {/* Right Panel — Permission Editor */}
        <div className="lg:col-span-8 min-w-0">
          {selectedDesignation ? (
            <PermissionEditor
              designation={selectedDesignation}
              onUpdate={(updated) => setSelectedDesignation(updated)}
            />
          ) : (
            <EmptyEditorState />
          )}
        </div>
      </div>

      {/* Bulk actions — delete every selected designation */}
      <BulkActionBar count={bulk.count} onClear={bulk.clear}>
        <button
          className={btn.danger}
          onClick={handleBulkDelete}
          disabled={bulkDeleting}
          title="Delete every selected designation"
        >
          <Trash2 className="h-4 w-4" />
          {bulkDeleting ? "Deleting..." : "Delete selected"}
        </button>
      </BulkActionBar>
    </div>
  );
}

// ============================================================
// Designation Card
// ============================================================

function DesignationCard({
  designation,
  isSelected,
  onSelect,
  onDelete,
  selectionChecked,
  onToggleSelection,
}: {
  designation: Designation;
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  selectionChecked?: boolean;
  onToggleSelection?: () => void;
}) {
  const { isEnabled } = usePlanModules();

  // Accurate counts: only modules that are actually assignable on this plan,
  // widgets whose dependent module is in the plan, and non-empty permission sets.
  const sidebar = Array.isArray(designation.sidebarModules) ? designation.sidebarModules : [];
  const widgets = Array.isArray(designation.dashboardWidgets) ? designation.dashboardWidgets : [];
  const moduleCount = sidebar.filter((k) => isEnabled(k)).length;
  const widgetCount = widgets.filter((k) => {
    const dep = WIDGET_MODULE_DEPENDENCY[k];
    return !dep || isEnabled(dep);
  }).length;
  const permissionCount = Object.values(designation.modulePermissions ?? {}).filter(
    (actions) => Array.isArray(actions) && actions.length > 0
  ).length;

  return (
    <div
      onClick={onSelect}
      className={`group relative p-4 rounded-xl border cursor-pointer transition-all duration-200 ${
        isSelected
          ? "bg-primary/10 border-primary/40 shadow-sm ring-1 ring-primary/20"
          : "bg-card border-border hover:border-primary/30 hover:bg-primary/5 hover:shadow-sm"
      }`}
    >
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-3 min-w-0">
          {!designation.isDefault && onToggleSelection && (
            <input
              type="checkbox"
              className="h-4 w-4 accent-indigo-600 cursor-pointer mt-3 shrink-0"
              checked={selectionChecked}
              onChange={onToggleSelection}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Select ${designation.name} designation`}
            />
          )}
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-sm"
            style={{ backgroundColor: designation.color || "#6366F1" }}
          >
            {designation.name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-sm text-foreground truncate">{designation.name}</h3>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-[10px] font-medium bg-muted text-muted-foreground px-2 py-0.5 rounded-full border border-border">
                {ROLE_LABELS[designation.baseRole] || designation.baseRole}
              </span>
              {designation.isDefault && (
                <span className="text-[10px] font-medium bg-primary/20 text-secondary px-2 py-0.5 rounded-full border border-primary/30">
                  System
                </span>
              )}
            </div>
            {designation.description && (
              <p className="text-[11px] text-muted-foreground mt-1.5 line-clamp-1">{designation.description}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!designation.isDefault && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="p-1.5 rounded-md text-muted-foreground/40 hover:text-rose-500 hover:bg-rose-500/10 opacity-0 group-hover:opacity-100 transition-all"
              title="Delete designation"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronRight
            className={`w-4 h-4 transition-colors ${
              isSelected ? "text-primary" : "text-muted-foreground/30"
            }`}
          />
        </div>
      </div>

      {/* Stats bar */}
      <div className="flex items-center gap-3 mt-3 pt-3 border-t border-border/50 flex-wrap">
        <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Monitor className="w-3 h-3" />
          <span>{moduleCount} modules</span>
        </div>
        <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <LayoutDashboard className="w-3 h-3" />
          <span>{widgetCount} widgets</span>
        </div>
        <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Shield className="w-3 h-3" />
          <span>{permissionCount} permissions</span>
        </div>
        {designation.employeeCount !== undefined && (
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Users className="w-3 h-3" />
            <span>{designation.employeeCount} users</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Empty States
// ============================================================

function EmptyDesignationState({ onCreateClick }: { onCreateClick: () => void }) {
  return (
    <div className="text-center py-16 px-6">
      <div className="w-16 h-16 mx-auto rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
        <Shield className="w-8 h-8 text-primary" />
      </div>
      <h3 className="font-semibold text-foreground text-base">No designations yet</h3>
      <p className="text-sm text-muted-foreground mt-2 max-w-xs mx-auto">
        Create your first designation to control which sidebar modules, dashboard widgets and
        permissions its employees get — starting from sensible role defaults.
      </p>
      <Button onClick={onCreateClick} className="mt-6 bg-secondary hover:bg-secondary/90 text-secondary-foreground">
        <Plus className="w-4 h-4 mr-2" />
        Create Designation
      </Button>
    </div>
  );
}

function EmptyEditorState() {
  return (
    <Card className="border-border bg-card shadow-sm h-full min-h-[500px] flex items-center justify-center">
      <div className="text-center py-16 px-6">
        <div className="w-20 h-20 mx-auto rounded-2xl bg-gradient-to-br from-primary/10 to-secondary/10 flex items-center justify-center mb-5">
          <Settings2 className="w-10 h-10 text-muted-foreground/30" />
        </div>
        <h3 className="font-semibold text-foreground text-lg">Select a designation</h3>
        <p className="text-sm text-muted-foreground mt-2 max-w-sm mx-auto">
          Choose a designation from the list to configure its sidebar access, dashboard widgets and
          permission details in one place.
        </p>
      </div>
    </Card>
  );
}

// ============================================================
// Create Designation Dialog
// ============================================================

function CreateDesignationDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (d: Designation) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [baseRole, setBaseRole] = useState("EMPLOYEE");
  const [color, setColor] = useState<string>(DESIGNATION_COLORS[0].value);

  const createMutation = useMutation({
    mutationFn: async () => {
      const defaultSidebar = getDefaultSidebarModules(baseRole);
      const defaultWidgets = getDefaultDashboardWidgets(baseRole);
      const defaultPerms = getDefaultModulePermissions(baseRole);

      return await designationsApi.create({
        name,
        description,
        baseRole,
        color,
        sidebarModules: defaultSidebar,
        dashboardWidgets: defaultWidgets,
        modulePermissions: defaultPerms,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["designations"] });
      onCreated(data);
    },
    onError: (err: any) => {
      toast({
        title: err?.response?.data?.message || "Failed to create designation",
        variant: "destructive",
      });
    },
  });

  return (
    <DialogContent className="sm:max-w-[480px] max-h-[88dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Plus className="w-5 h-5 text-primary" />
          Create New Designation
        </DialogTitle>
        <DialogDescription>
          Define the designation and pick a starting access level — sidebar modules, dashboard
          widgets and permissions follow the base role&apos;s defaults. Fine-tune everything after
          creation.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5 pt-2">
        {/* Name */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Designation Name</Label>
          <Input
            placeholder="e.g. Senior Developer, HR Executive, Team Lead..."
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {/* Description */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Description</Label>
          <Textarea
            placeholder="Brief description of this designation's responsibilities..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="resize-none"
          />
        </div>

        {/* Base Role */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Base Access Level</Label>
          <p className="text-[11px] text-muted-foreground -mt-1">
            Determines the starting defaults. Everything stays customizable after creation.
          </p>
          <Select value={baseRole} onValueChange={(val) => val && setBaseRole(val)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="EMPLOYEE">Employee — Basic access, personal views</SelectItem>
              <SelectItem value="MANAGER">Manager — Team management access</SelectItem>
              <SelectItem value="HR_HEAD">HR Admin — Full HR + payroll access</SelectItem>
              <SelectItem value="SUPER_ADMIN">Super Admin — Unrestricted access</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Color */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5" />
            Badge Color
          </Label>
          <div className="flex flex-wrap gap-2">
            {DESIGNATION_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setColor(c.value)}
                className={`w-8 h-8 rounded-lg border-2 transition-all duration-150 hover:scale-110 ${
                  color === c.value
                    ? "border-foreground shadow-md scale-110"
                    : "border-transparent"
                }`}
                style={{ backgroundColor: c.value }}
                title={c.name}
              />
            ))}
          </div>
        </div>

        {/* Preview */}
        <div className="p-4 bg-muted/30 rounded-xl border border-border">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Preview</p>
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm shadow-sm"
              style={{ backgroundColor: color }}
            >
              {name ? name.charAt(0).toUpperCase() : "?"}
            </div>
            <div>
              <p className="font-semibold text-sm text-foreground">{name || "Untitled Designation"}</p>
              <span className="text-[10px] font-medium bg-muted text-muted-foreground px-2 py-0.5 rounded-full border border-border">
                {ROLE_LABELS[baseRole] || baseRole}
              </span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => createMutation.mutate()}
            disabled={!name.trim() || createMutation.isPending}
            className="bg-secondary hover:bg-secondary/90 text-secondary-foreground"
          >
            {createMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Creating...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4 mr-2" />
                Create Designation
              </>
            )}
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}

// ============================================================
// Edit Designation Dialog (name / description / base role / color)
// ============================================================

function EditDesignationDialog({
  designation,
  onClose,
  onSaved,
}: {
  designation: Designation;
  onClose: () => void;
  onSaved: (d: Designation) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState(designation.name);
  const [description, setDescription] = useState(designation.description || "");
  const [baseRole, setBaseRole] = useState(designation.baseRole);
  const [color, setColor] = useState<string>(designation.color || DESIGNATION_COLORS[0].value);

  const updateMutation = useMutation({
    mutationFn: async () => {
      return await designationsApi.update(designation.id, {
        name: name.trim(),
        description,
        baseRole,
        color,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["designations"] });
      toast(`${data.name} designation updated`);
      onSaved(data);
      onClose();
    },
    onError: (err: any) => {
      toast({
        title: err?.response?.data?.message || "Failed to update designation",
        variant: "destructive",
      });
    },
  });

  return (
    <DialogContent className="sm:max-w-[480px] max-h-[88dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Pencil className="w-5 h-5 text-primary" />
          Edit Designation Details
        </DialogTitle>
        <DialogDescription>
          Update the designation&apos;s profile. Access configuration (sidebar, widgets,
          permissions) is managed in the editor tabs.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5 pt-2">
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Designation Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Description</Label>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="resize-none"
          />
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Base Access Level</Label>
          <p className="text-[11px] text-muted-foreground -mt-1">
            Changing this does not rewrite the saved access lists — adjust them in the editor tabs
            if needed.
          </p>
          <Select value={baseRole} onValueChange={(val) => val && setBaseRole(val as Designation["baseRole"])}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="EMPLOYEE">Employee — Basic access, personal views</SelectItem>
              <SelectItem value="MANAGER">Manager — Team management access</SelectItem>
              <SelectItem value="HR_HEAD">HR Admin — Full HR + payroll access</SelectItem>
              <SelectItem value="SUPER_ADMIN">Super Admin — Unrestricted access</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5" />
            Badge Color
          </Label>
          <div className="flex flex-wrap gap-2">
            {DESIGNATION_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setColor(c.value)}
                className={`w-8 h-8 rounded-lg border-2 transition-all duration-150 hover:scale-110 ${
                  color === c.value ? "border-foreground shadow-md scale-110" : "border-transparent"
                }`}
                style={{ backgroundColor: c.value }}
                title={c.name}
              />
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => updateMutation.mutate()}
            disabled={!name.trim() || updateMutation.isPending}
            className="bg-secondary hover:bg-secondary/90 text-secondary-foreground"
          >
            {updateMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" />
                Save Details
              </>
            )}
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}

// ============================================================
// Permission Editor Panel — Sidebar Access / Dashboard Widgets / Permission Details
// ============================================================

function PermissionEditor({
  designation,
  onUpdate,
}: {
  designation: Designation;
  onUpdate: (updated: Designation) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { isEnabled, plan, nextPlan } = usePlanModules();

  // Local editable state — initialized from the designation (role defaults when
  // the stored lists are empty, so legacy designations are healed on next save).
  const [sidebarModules, setSidebarModules] = useState<string[]>([]);
  const [modulePermissions, setModulePermissions] = useState<Record<string, string[]>>({});
  const [dashboardWidgets, setDashboardWidgets] = useState<string[]>([]);
  const [dirty, setDirty] = useState({ sidebar: false, widgets: false, permissions: false });
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [permissionSearch, setPermissionSearch] = useState("");
  const [expandedPlanKey, setExpandedPlanKey] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [customPermKey, setCustomPermKey] = useState("");
  const [customPermAction, setCustomPermAction] = useState("");

  // Reset state when the designation changes
  useEffect(() => {
    const storedSidebar = designation.sidebarModules;
    setSidebarModules(
      Array.isArray(storedSidebar) && storedSidebar.length > 0
        ? storedSidebar
        : getDefaultSidebarModules(designation.baseRole)
    );
    const storedWidgets = designation.dashboardWidgets;
    setDashboardWidgets(
      Array.isArray(storedWidgets) && storedWidgets.length > 0
        ? storedWidgets
        : getDefaultDashboardWidgets(designation.baseRole)
    );
    const storedPerms = designation.modulePermissions;
    setModulePermissions(
      storedPerms && Object.keys(storedPerms).length > 0
        ? { ...storedPerms }
        : getDefaultModulePermissions(designation.baseRole)
    );
    setDirty({ sidebar: false, widgets: false, permissions: false });
    setExpandedPlanKey(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designation.id]);

  const hasChanges = dirty.sidebar || dirty.widgets || dirty.permissions;
  const markDirty = (section: "sidebar" | "widgets" | "permissions") =>
    setDirty((d) => ({ ...d, [section]: true }));

  const saveMutation = useMutation({
    mutationFn: async () => {
      return await designationsApi.updatePermissions(designation.id, {
        // v3.31.0 — exactly what the admin toggled; no forced always-on keys.
        // New designations still START from the role defaults (which include
        // the core pages), and every module is now explicitly toggleable.
        sidebarModules,
        // The clock in/out widget is core functionality and auto-enabled at runtime.
        dashboardWidgets: Array.from(new Set([...dashboardWidgets, ...FORCED_WIDGET_KEYS])),
        modulePermissions,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["designations"] });
      queryClient.invalidateQueries({ queryKey: ["userDesignation"] });
      onUpdate(data);
      const changed: string[] = [];
      if (dirty.sidebar) changed.push("Sidebar access");
      if (dirty.widgets) changed.push("Dashboard widgets");
      if (dirty.permissions) changed.push("Permission details");
      if (changed.length === 1) {
        toast(`${changed[0]} saved for ${designation.name}`);
      } else if (changed.length > 1) {
        toast({
          title: `Access settings saved for ${designation.name}`,
          description: `${changed.join(", ")} were updated.`,
        });
      }
      setDirty({ sidebar: false, widgets: false, permissions: false });
    },
    onError: (err: any) => {
      toast({
        title: err?.response?.data?.message || "Failed to save access settings",
        variant: "destructive",
      });
    },
  });

  // ----- Sidebar Access helpers -----
  const toggleSidebarModule = (key: string) => {
    setSidebarModules((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
    markDirty("sidebar");
  };
  const selectGroup = (group: string) => {
    // v3.31.0 — every module is toggleable: "All" covers the whole plan-enabled group
    const keys = MODULE_REGISTRY
      .filter((m) => m.group === group && isEnabled(m.key))
      .map((m) => m.key);
    setSidebarModules((prev) => Array.from(new Set([...prev, ...keys])));
    markDirty("sidebar");
  };
  const clearGroup = (group: string) => {
    const keys = new Set(MODULE_REGISTRY.filter((m) => m.group === group).map((m) => m.key));
    setSidebarModules((prev) => prev.filter((k) => !keys.has(k)));
    markDirty("sidebar");
  };
  const selectAllSidebar = () => {
    setSidebarModules(
      MODULE_REGISTRY.filter((m) => isEnabled(m.key)).map((m) => m.key)
    );
    markDirty("sidebar");
  };
  const deselectAllSidebar = () => {
    setSidebarModules([]);
    markDirty("sidebar");
  };

  // ----- Dashboard Widgets helpers -----
  const toggleDashboardWidget = (key: string) => {
    setDashboardWidgets((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
    markDirty("widgets");
  };
  const selectAllWidgets = () => {
    setDashboardWidgets(
      DASHBOARD_WIDGETS.filter((w) => {
        const dep = WIDGET_MODULE_DEPENDENCY[w.key];
        return !dep || isEnabled(dep);
      }).map((w) => w.key)
    );
    markDirty("widgets");
  };
  const deselectAllWidgets = () => {
    setDashboardWidgets([]);
    markDirty("widgets");
  };

  // ----- Permission Details helpers -----
  const toggleModulePermission = (moduleKey: string, action: string) => {
    setModulePermissions((prev) => {
      const existing = prev[moduleKey] || [];
      const updated = existing.includes(action)
        ? existing.filter((a) => a !== action)
        : [...existing, action];
      const next = { ...prev };
      if (updated.length === 0) delete next[moduleKey];
      else next[moduleKey] = updated;
      return next;
    });
    markDirty("permissions");
  };
  // Modules without a CRUD action vocabulary: one switch grants full access
  // (writes the "manage" action string, mirroring backend "module.manage" guards).
  const toggleFullModulePermission = (moduleKey: string) => {
    setModulePermissions((prev) => {
      const next = { ...prev };
      if ((next[moduleKey] || []).length > 0) delete next[moduleKey];
      else next[moduleKey] = ["manage"];
      return next;
    });
    markDirty("permissions");
  };
  const removePermissionKey = (moduleKey: string) => {
    setModulePermissions((prev) => {
      const next = { ...prev };
      delete next[moduleKey];
      return next;
    });
    markDirty("permissions");
  };
  const addCustomPermission = () => {
    const key = customPermKey.trim().toLowerCase().replace(/\s+/g, "_");
    const action = customPermAction.trim().toLowerCase().replace(/\s+/g, "_");
    if (!key || !action) return;
    setModulePermissions((prev) => {
      const existing = prev[key] || [];
      if (existing.includes(action)) return prev;
      return { ...prev, [key]: [...existing, action] };
    });
    setCustomPermKey("");
    setCustomPermAction("");
    markDirty("permissions");
  };

  // Stored permission keys that don't map to a registry module or the CRUD
  // vocabulary (e.g. legacy backend keys like "shifts") — surfaced, not hidden.
  const customPermKeys = Object.keys(modulePermissions).filter(
    (k) => !MODULE_REGISTRY.some((m) => m.key === k) && !CRUD_PERMISSION_MODULE_KEYS.has(k)
  );

  // ----- Derived data -----
  const planEnabledCount = useMemo(
    () => MODULE_REGISTRY.filter((m) => isEnabled(m.key)).length,
    [isEnabled]
  );
  const notInPlanCount = useMemo(
    () => MODULE_REGISTRY.filter((m) => !m.alwaysOn && !isEnabled(m.key)).length,
    [isEnabled]
  );
  const enabledModuleCount = useMemo(() => sidebarModules.length, [sidebarModules]);
  const sidebarGroups = useMemo(
    () =>
      MODULE_GROUPS.map((group) => ({
        group,
        entries: MODULE_REGISTRY.filter(
          (m) => m.group === group && matchesSearch(m, sidebarSearch)
        ),
      })).filter((g) => g.entries.length > 0),
    [sidebarSearch]
  );
  const permissionGroups = useMemo(
    () =>
      MODULE_GROUPS.map((group) => ({
        group,
        entries: MODULE_REGISTRY.filter(
          (m) => m.group === group && matchesSearch(m, permissionSearch)
        ),
      })).filter((g) => g.entries.length > 0),
    [permissionSearch]
  );

  const widgetCategories = ["personal", "team", "admin", "company"] as const;
  const widgetCategoryLabels: Record<(typeof widgetCategories)[number], string> = {
    personal: "Personal Widgets",
    team: "Team Widgets",
    admin: "Admin & Management Widgets",
    company: "Company-wide Widgets",
  };

  return (
    <Card className="border-border bg-card shadow-sm">
      {/* Editor Header */}
      <CardHeader className="pb-4 border-b border-border">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center text-white font-bold text-base shadow-sm shrink-0"
              style={{ backgroundColor: designation.color || "#6366F1" }}
            >
              {designation.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <CardTitle className="text-lg truncate">{designation.name}</CardTitle>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <span className="text-[10px] font-medium bg-muted text-muted-foreground px-2 py-0.5 rounded-full border border-border">
                  {ROLE_LABELS[designation.baseRole] || designation.baseRole}
                </span>
                {designation.description && (
                  <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                    {designation.description}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              onClick={() => setEditOpen(true)}
              className="shrink-0"
              title="Edit name, description, base role and color"
            >
              <Pencil className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">Edit Details</span>
            </Button>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={!hasChanges || saveMutation.isPending}
              className={`shrink-0 font-semibold transition-all ${
                hasChanges
                  ? "bg-secondary hover:bg-secondary/90 text-secondary-foreground shadow-md"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {saveMutation.isPending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              {hasChanges ? "Save Changes" : "No Changes"}
            </Button>
          </div>
        </div>
      </CardHeader>

      {/* Plan awareness banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 bg-muted/20 border-b border-border">
        <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
          <Shield className="w-3.5 h-3.5 shrink-0 text-secondary" />
          <span className="truncate">
            Current plan: <span className="font-semibold text-foreground">{plan?.name || "—"}</span>
            {" · "}
            {planEnabledCount} of {MODULE_REGISTRY.length} modules included
            {notInPlanCount > 0 ? ` · ${notInPlanCount} need an upgrade` : ""}
          </span>
        </div>
        {nextPlan && (
          <Link
            href="/workspace/settings/billing"
            className="text-xs font-semibold text-primary hover:underline shrink-0"
          >
            See upgrade options
          </Link>
        )}
      </div>

      <CardContent className="p-0">
        <Tabs defaultValue="sidebar" className="w-full">
          <TabsList className="flex flex-row w-full justify-start gap-0 px-4 sm:px-6 pt-4 bg-transparent border-b border-border rounded-none h-auto pb-0 overflow-x-auto">
            <TabsTrigger
              value="sidebar"
              className="flex-none px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none text-muted-foreground"
            >
              <Monitor className="mr-1.5 h-4 w-4 shrink-0" />
              Sidebar Access
            </TabsTrigger>
            <TabsTrigger
              value="permissions"
              className="flex-none px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none text-muted-foreground"
            >
              <Shield className="mr-1.5 h-4 w-4 shrink-0" />
              Permission Details
            </TabsTrigger>
            <TabsTrigger
              value="dashboard"
              className="flex-none px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none text-muted-foreground"
            >
              <LayoutDashboard className="mr-1.5 h-4 w-4 shrink-0" />
              Dashboard Widgets
            </TabsTrigger>
          </TabsList>

          {/* ============================================================
              TAB 1: Sidebar Access — grouped by module group, plan-gated
              ============================================================ */}
          <TabsContent value="sidebar" className="p-4 sm:p-6 space-y-5 mt-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-foreground">Sidebar Access</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Controls which menu items employees with this designation see. Modules outside
                  your current plan are locked — upgrade to assign them.
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={selectAllSidebar}
                  className="text-[10px] font-semibold text-primary hover:text-primary/80 transition-colors px-2 py-1 rounded-md hover:bg-primary/10"
                >
                  Select All
                </button>
                <button
                  onClick={deselectAllSidebar}
                  className="text-[10px] font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-muted"
                >
                  Deselect All
                </button>
              </div>
            </div>

            {/* Search + enabled summary */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/60" />
                <Input
                  placeholder="Search modules (e.g. AI, payroll, leave)..."
                  className="pl-9 h-9 bg-card border-border text-xs"
                  value={sidebarSearch}
                  onChange={(e) => setSidebarSearch(e.target.value)}
                />
              </div>
              <span className="text-[11px] font-medium text-muted-foreground shrink-0">
                {enabledModuleCount} of {MODULE_REGISTRY.length} modules enabled
              </span>
            </div>

            {sidebarGroups.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-muted-foreground">No modules match your search.</p>
              </div>
            ) : (
              sidebarGroups.map(({ group, entries }) => {
                const groupEntries = MODULE_REGISTRY.filter((m) => m.group === group);
                const selectableKeys = groupEntries
                  .filter((m) => !m.alwaysOn && isEnabled(m.key))
                  .map((m) => m.key);
                const selectedInGroup = selectableKeys.filter((k) =>
                  sidebarModules.includes(k)
                ).length;
                const lockedInGroup = groupEntries.filter(
                  (m) => !m.alwaysOn && !isEnabled(m.key)
                ).length;
                return (
                  <div key={group} className="space-y-2">
                    {/* Group header with All / None */}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <h4 className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                          {group}
                        </h4>
                        <span className="text-[10px] text-muted-foreground/70">
                          {selectedInGroup}/{selectableKeys.length} enabled
                          {lockedInGroup > 0 ? ` · ${lockedInGroup} not in plan` : ""}
                        </span>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          onClick={() => selectGroup(group)}
                          disabled={selectableKeys.length === 0}
                          className="text-[10px] font-semibold text-primary hover:text-primary/80 transition-colors px-2 py-1 rounded-md hover:bg-primary/10 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          All
                        </button>
                        <button
                          onClick={() => clearGroup(group)}
                          disabled={selectableKeys.length === 0}
                          className="text-[10px] font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          None
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                      {entries.map((mod) => {
                        const Icon = getModuleIcon(mod.key);
                        const selected = sidebarModules.includes(mod.key);
                        const planAllowed = Boolean(mod.alwaysOn) || isEnabled(mod.key);
                        const rowKey = `mod:${mod.key}`;
                        return (
                          <PlanGateRow
                            key={mod.key}
                            icon={Icon}
                            label={mod.name}
                            description={mod.description}
                            moduleKey={mod.key}
                            selected={selected}
                            planLocked={!planAllowed}
                            expanded={expandedPlanKey === rowKey}
                            onExpandToggle={() =>
                              setExpandedPlanKey(expandedPlanKey === rowKey ? null : rowKey)
                            }
                            onToggle={() => toggleSidebarModule(mod.key)}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}

            {/* Live preview */}
            <SidebarPreview enabledModules={sidebarModules} designationColor={designation.color} />
          </TabsContent>

          {/* ============================================================
              TAB 2: Permission Details — readable action editor
              ============================================================ */}
          <TabsContent value="permissions" className="p-4 sm:p-6 space-y-5 mt-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-foreground">Permission Details</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Fine-grained action rights per module — exactly the view / create / edit / delete
                  flags the backend guards check. Modules without specific actions get one
                  full-access switch.
                </p>
              </div>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/60" />
              <Input
                placeholder="Search modules..."
                className="pl-9 h-9 bg-card border-border text-xs"
                value={permissionSearch}
                onChange={(e) => setPermissionSearch(e.target.value)}
              />
            </div>

            {permissionGroups.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-muted-foreground">No modules match your search.</p>
              </div>
            ) : (
              permissionGroups.map(({ group, entries }) => (
                <div key={group} className="space-y-2">
                  <h4 className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider pt-1">
                    {group}
                  </h4>
                  <div className="space-y-2">
                    {entries.map((mod) => {
                      const Icon = getModuleIcon(mod.key);
                      const perms = modulePermissions[mod.key] || [];
                      const planAllowed = Boolean(mod.alwaysOn) || isEnabled(mod.key);
                      const hasCrud = CRUD_PERMISSION_MODULE_KEYS.has(mod.key);
                      const rowKey = `perm:${mod.key}`;

                      if (hasCrud) {
                        // Full CRUD action editor (mirrors backend guards)
                        return (
                          <div key={mod.key}>
                            <div
                              onClick={
                                planAllowed
                                  ? undefined
                                  : () =>
                                      setExpandedPlanKey(
                                        expandedPlanKey === rowKey ? null : rowKey
                                      )
                              }
                              className={`p-3.5 rounded-xl border transition-all duration-200 ${
                                planAllowed
                                  ? "bg-card border-border"
                                  : "bg-muted/20 border-border cursor-pointer hover:bg-muted/40"
                              }`}
                            >
                              <div className="flex items-start sm:items-center justify-between gap-3 flex-col sm:flex-row">
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div className="p-2 rounded-lg bg-muted text-muted-foreground shrink-0">
                                    <Icon className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-foreground truncate">
                                      {mod.name}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground/60 line-clamp-1">
                                      {mod.description}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 sm:gap-3 shrink-0 flex-wrap">
                                  {PERMISSION_ACTIONS.map((action) => (
                                    <div
                                      key={action}
                                      className="flex flex-col items-center gap-1"
                                    >
                                      <PermissionCheckButton
                                        checked={perms.includes(action)}
                                        disabled={!planAllowed}
                                        onClick={() => toggleModulePermission(mod.key, action)}
                                        label={`${action} permission for ${mod.name}`}
                                      />
                                      <span className="text-[9px] font-medium text-muted-foreground capitalize">
                                        {action}
                                      </span>
                                    </div>
                                  ))}
                                  {!planAllowed && <NotInPlanChip />}
                                </div>
                              </div>
                            </div>
                            {!planAllowed && expandedPlanKey === rowKey && <PlanUpgradeCard moduleKey={rowKey} />}
                          </div>
                        );
                      }

                      // No action vocabulary — single full-module permission switch
                      return (
                        <PlanGateRow
                          key={mod.key}
                          icon={Icon}
                          label={mod.name}
                          description={mod.description}
                          moduleKey={mod.key}
                          selected={perms.length > 0}
                          planLocked={!planAllowed}
                          expanded={expandedPlanKey === rowKey}
                          onExpandToggle={() =>
                            setExpandedPlanKey(expandedPlanKey === rowKey ? null : rowKey)
                          }
                          onToggle={() => toggleFullModulePermission(mod.key)}
                        />
                      );
                    })}
                  </div>
                </div>
              ))
            )}

            {/* Custom / legacy permission keys */}
            <div className="space-y-2 pt-2">
              <h4 className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                Other Configured Permission Keys
              </h4>
              <p className="text-[10px] text-muted-foreground">
                Stored permission keys that don&apos;t map to a registry module (legacy or
                backend-specific keys). They stay saved even if not shown above.
              </p>
              {customPermKeys.length === 0 ? (
                <p className="text-xs text-muted-foreground/70 italic px-1 py-2">
                  No custom permission keys configured.
                </p>
              ) : (
                <div className="space-y-2">
                  {customPermKeys.map((key) => {
                    const perms = modulePermissions[key] || [];
                    return (
                      <div
                        key={key}
                        className="p-3.5 rounded-xl border bg-card border-border flex items-start sm:items-center justify-between gap-3 flex-col sm:flex-row"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="p-2 rounded-lg bg-muted text-muted-foreground shrink-0">
                            <Layers className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground font-mono truncate">
                              {key}
                            </p>
                            <p className="text-[10px] text-muted-foreground/60">
                              Custom permission key
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3 shrink-0 flex-wrap">
                          {PERMISSION_ACTIONS.map((action) => (
                            <div key={action} className="flex flex-col items-center gap-1">
                              <PermissionCheckButton
                                checked={perms.includes(action)}
                                onClick={() => toggleModulePermission(key, action)}
                                label={`${action} permission for ${key}`}
                              />
                              <span className="text-[9px] font-medium text-muted-foreground capitalize">
                                {action}
                              </span>
                            </div>
                          ))}
                          <button
                            onClick={() => removePermissionKey(key)}
                            title="Remove this permission key"
                            className="p-1.5 rounded-md text-muted-foreground/50 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Add custom permission row */}
              <div className="p-3.5 rounded-xl border border-dashed border-border bg-muted/10">
                <p className="text-xs font-semibold text-foreground">Add a Custom Permission</p>
                <p className="text-[10px] text-muted-foreground mt-0.5 mb-3">
                  For future or backend-specific keys — stored as module → action, e.g. survey →
                  manage.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    placeholder="Module key (e.g. survey)"
                    value={customPermKey}
                    onChange={(e) => setCustomPermKey(e.target.value)}
                    className="flex-1 h-9 text-xs"
                  />
                  <Input
                    placeholder="Action (e.g. manage)"
                    value={customPermAction}
                    onChange={(e) => setCustomPermAction(e.target.value)}
                    className="flex-1 h-9 text-xs"
                  />
                  <Button
                    variant="outline"
                    onClick={addCustomPermission}
                    disabled={!customPermKey.trim() || !customPermAction.trim()}
                    className="shrink-0"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    Add
                  </Button>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* ============================================================
              TAB 3: Dashboard Widgets — plan-gated where obvious
              ============================================================ */}
          <TabsContent value="dashboard" className="p-4 sm:p-6 space-y-5 mt-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-foreground">Dashboard Widgets</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Controls the widgets on the employee dashboard. Widgets that read from a module
                  follow that module&apos;s plan availability.
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={selectAllWidgets}
                  className="text-[10px] font-semibold text-primary hover:text-primary/80 transition-colors px-2 py-1 rounded-md hover:bg-primary/10"
                >
                  Select All
                </button>
                <button
                  onClick={deselectAllWidgets}
                  className="text-[10px] font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-muted"
                >
                  Deselect All
                </button>
              </div>
            </div>

            {widgetCategories.map((category) => {
              const categoryWidgets = DASHBOARD_WIDGETS.filter((w) => w.category === category);
              if (categoryWidgets.length === 0) return null;
              return (
                <div key={category} className="space-y-2">
                  <h4 className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider pt-1">
                    {widgetCategoryLabels[category]}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                    {categoryWidgets.map((widget) => {
                      const dep = WIDGET_MODULE_DEPENDENCY[widget.key];
                      const forced = FORCED_WIDGET_KEYS.includes(widget.key);
                      const selected = dashboardWidgets.includes(widget.key);
                      const planAllowed = !dep || isEnabled(dep);
                      const rowKey = `widget:${widget.key}`;
                      const description = forced
                        ? `${widget.description}. Always enabled — attendance punching is core HRMS functionality.`
                        : widget.description;
                      return (
                        <PlanGateRow
                          key={widget.key}
                          icon={LayoutDashboard}
                          label={widget.label}
                          description={description}
                          moduleKey={WIDGET_MODULE_DEPENDENCY[widget.key]}
                          selected={selected}
                          planLocked={!planAllowed && !forced}
                          expanded={expandedPlanKey === rowKey}
                          onExpandToggle={() =>
                            setExpandedPlanKey(expandedPlanKey === rowKey ? null : rowKey)
                          }
                          onToggle={() => toggleDashboardWidget(widget.key)}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </TabsContent>
        </Tabs>
      </CardContent>

      {/* Edit details dialog */}
      {editOpen && (
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <EditDesignationDialog
            designation={designation}
            onClose={() => setEditOpen(false)}
            onSaved={(d) => onUpdate(d)}
          />
        </Dialog>
      )}
    </Card>
  );
}

// ============================================================
// Plan-gated access row (sidebar modules, widgets, full-module permissions)
// ============================================================

function PlanGateRow({
  icon: Icon,
  label,
  description,
  moduleKey,
  selected,
  planLocked,
  expanded,
  onExpandToggle,
  onToggle,
  children,
}: {
  icon: LucideIcon;
  label: string;
  description: string;
  moduleKey?: string;
  selected: boolean;
  planLocked?: boolean;
  expanded?: boolean;
  onExpandToggle?: () => void;
  onToggle?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div
        onClick={planLocked ? onExpandToggle : onToggle}
        className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all duration-200 ${
          planLocked
            ? "bg-muted/20 border-border cursor-pointer hover:bg-muted/40"
            : selected
              ? "bg-primary/5 border-primary/30 hover:bg-primary/10 cursor-pointer"
              : "bg-card border-border hover:bg-muted/30 cursor-pointer"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`p-2 rounded-lg transition-colors shrink-0 ${
              selected && !planLocked
                ? "bg-primary/20 text-secondary"
                : "bg-muted text-muted-foreground"
            }`}
          >
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p
              className={`text-sm font-medium truncate ${
                selected && !planLocked ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {label}
            </p>
            <p className="text-[10px] text-muted-foreground/60 line-clamp-1">{description}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {children}
          {planLocked && <NotInPlanChip />}
          {!children && (
            <div className={planLocked ? "opacity-50 pointer-events-none" : ""}>
              <ToggleSwitch enabled={selected} />
            </div>
          )}
          {planLocked && (
            <ChevronDown
              className={`w-4 h-4 text-muted-foreground/50 transition-transform ${
                expanded ? "rotate-180" : ""
              }`}
            />
          )}
        </div>
      </div>
      {planLocked && expanded && <PlanUpgradeCard moduleKey={moduleKey} />}
    </div>
  );
}

// ============================================================
// Chips
// ============================================================

function NotInPlanChip() {
  return (
    <Badge variant="warning" className="h-5 px-2 text-[10px] gap-1 shrink-0">
      <Lock className="h-2.5 w-2.5" />
      Not in plan
    </Badge>
  );
}

function AlwaysOnChip() {
  return (
    <Badge variant="outline" className="h-5 px-2 text-[10px] gap-1 shrink-0">
      <Lock className="h-2.5 w-2.5" />
      Always on
    </Badge>
  );
}

// ============================================================
// Inline Upgrade Card (shown when a plan-locked row is clicked)
// ============================================================

function PlanUpgradeCard({ moduleKey }: { moduleKey?: string }) {
  const { nextPlan, plan, moduleUpgradePlan } = usePlanModules();

  // v3.30.0 — the DB entitlement matrix names the exact tier that unlocks
  // THIS module; show it when known so the badge says what to buy.
  const target = moduleKey ? moduleUpgradePlan[moduleKey] : undefined;
  if (target) {
    return (
      <div className="mt-2 rounded-xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-secondary/10 p-4">
        <div className="flex items-start gap-2.5">
          <ArrowUpCircle className="w-5 h-5 text-primary mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">
              Upgrade to {target.name} to unlock this module
              {" "}— {formatMonthlyPrice(target.monthlyPrice, target.isPaid)}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {plan ? `${plan.name} does not include this module. ` : ""}
              The {target.name} plan adds it to this workspace — sidebar pages
              and their actions unlock automatically once your plan changes.
            </p>
            <p className="text-[11px] text-muted-foreground mt-2.5">
              Go to{" "}
              <Link
                href="/workspace/settings/billing"
                className="font-semibold text-primary hover:underline"
              >
                Subscription &amp; Billing
              </Link>{" "}
              to upgrade.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!nextPlan) {
    return (
      <div className="mt-2 rounded-xl border border-amber-200/70 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10 p-4">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              Not included in your current plan
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {plan ? `${plan.name} does not include this module` : "Your current plan does not include this module"}
              , and no upgrade plan is configured for this workspace. Contact support to enable it.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const unlocks = Array.isArray(nextPlan.unlocks)
    ? nextPlan.unlocks.filter((u) => u && u.name)
    : [];

  return (
    <div className="mt-2 rounded-xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-secondary/10 p-4">
      <div className="flex items-start gap-2.5">
        <ArrowUpCircle className="w-5 h-5 text-primary mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            Upgrade to {nextPlan.name} — {formatMonthlyPrice(nextPlan.monthlyPrice, nextPlan.isPaid)}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {unlocks.length > 0
              ? `Unlocks ${unlocks.length} module${unlocks.length === 1 ? "" : "s"} not available on your current plan:`
              : "Includes every module in your current plan and more."}
          </p>
          {unlocks.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {unlocks.map((u) => (
                <span
                  key={u.key || u.name}
                  className="text-[10px] font-medium bg-primary/10 text-secondary border border-primary/20 px-2 py-0.5 rounded-full"
                >
                  {u.name}
                </span>
              ))}
            </div>
          )}
          <p className="text-[11px] text-muted-foreground mt-2.5">
            Talk to your account manager or visit{" "}
            <Link
              href="/workspace/settings/billing"
              className="font-semibold text-primary hover:underline"
            >
              Subscription &amp; Billing
            </Link>{" "}
            to upgrade.
          </p>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Permission action checkbox
// ============================================================

function PermissionCheckButton({
  checked,
  disabled,
  onClick,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={checked}
      disabled={disabled}
      onClick={onClick}
      className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center transition-all duration-200 ${
        checked
          ? "bg-secondary border-secondary text-secondary-foreground shadow-sm"
          : "bg-card border-border text-transparent hover:border-muted-foreground/30"
      } ${disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}`}
    >
      <Check className="w-3.5 h-3.5" />
    </button>
  );
}

// ============================================================
// Toggle Switch Component
// ============================================================

function ToggleSwitch({ enabled }: { enabled: boolean }) {
  return (
    <div
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
        enabled ? "bg-secondary" : "bg-border"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
          enabled ? "translate-x-4" : "translate-x-0"
        }`}
      />
    </div>
  );
}

// ============================================================
// Sidebar Preview Component
// ============================================================

function SidebarPreview({
  enabledModules,
  designationColor,
}: {
  enabledModules: string[];
  designationColor: string;
}) {
  // v3.31.0 — the preview shows exactly what this designation will see
  const enabledSet = new Set([...enabledModules]);
  const visibleModules = SIDEBAR_MODULES.filter((m) => enabledSet.has(m.key));

  return (
    <div className="mt-4 p-4 bg-muted/20 rounded-xl border border-border">
      <div className="flex items-center gap-2 mb-3">
        <Eye className="w-3.5 h-3.5 text-muted-foreground" />
        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          Live Sidebar Preview
        </span>
      </div>

      <div className="bg-card rounded-xl border border-border shadow-sm p-3 max-w-[220px]">
        {/* Brand */}
        <div className="pb-2 mb-2 border-b border-border">
          <span className="text-xs font-bold bg-gradient-to-r from-secondary to-primary bg-clip-text text-transparent">
            GlobizHR
          </span>
        </div>

        {/* Links */}
        <div className="space-y-0.5">
          {visibleModules.length === 0 ? (
            <p className="text-[10px] text-muted-foreground/60 italic py-4 text-center">
              No modules enabled
            </p>
          ) : (
            visibleModules.map((mod, idx) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.key}
                  className={`flex items-center px-2.5 py-1.5 rounded-lg text-[10px] font-medium transition-colors ${
                    idx === 0
                      ? "bg-primary/20 text-secondary"
                      : "text-muted-foreground hover:bg-muted/30"
                  }`}
                >
                  <Icon className="w-3 h-3 mr-2 shrink-0" />
                  {mod.label}
                </div>
              );
            })
          )}
        </div>
      </div>

      <p className="text-[9px] text-muted-foreground/40 mt-2 text-center">
        {visibleModules.length} of {SIDEBAR_MODULES.length} sidebar items visible (plan-gated
        modules are hidden at runtime too)
      </p>
    </div>
  );
}

