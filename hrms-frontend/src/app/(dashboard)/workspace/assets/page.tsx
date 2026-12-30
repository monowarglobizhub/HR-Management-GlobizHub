"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Boxes,
  Plus,
  Search,
  Loader2,
  Pencil,
  Trash2,
  ArrowRight,
  Undo2,
  Wrench,
  PackageCheck,
  PackageX,
  Package,
  History,
  Wallet,
  AlertTriangle,
  Tag,
  Download,
  Building2,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { btn, PageHeader, SectionCard } from "@/components/ui/kit";
import { DonutChart, HBars } from "@/components/ui/charts";
import { Input } from "@/components/ui/input";
import { useBranchStore } from "@/store/useBranchStore";
import { EXPORT_EXCEL_OUTLINE_BTN } from "@/lib/ui-styles";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ModuleGate from "@/components/ModuleGate";
import { useToast } from "@/components/ToastProvider";
import { useViewMode } from "@/context/ViewModeContext";
import {
  assetsApi,
  Asset,
  AssetDetail,
  AssetStats,
  AssetCategory,
  MaintenanceLog,
  MyAssets,
  AssetEmployee,
} from "@/lib/api/assets";

const STATUS_STYLES: Record<string, string> = {
  AVAILABLE: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  ASSIGNED: "bg-blue-500/15 text-blue-600 border-blue-500/30",
  MAINTENANCE: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  RETIRED: "bg-gray-500/15 text-gray-600 border-gray-500/30",
  OVERDUE: "bg-red-500/15 text-red-600 border-red-500/30",
  RETURNED: "bg-gray-500/15 text-gray-600 border-gray-500/30",
};

const money = (n: number | null | undefined) =>
  n != null
    ? `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
    : "—";

const dateFmt = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const emptyForm = {
  assetTag: "",
  name: "",
  categoryId: "",
  brand: "",
  model: "",
  serialNumber: "",
  purchaseDate: "",
  purchaseCost: "",
  condition: "NEW",
  location: "",
  notes: "",
};

function AssetsPageInner() {
  const { user } = useViewMode();
  const { toast } = useToast();
  const isAdmin =
    user?.role === "SUPER_ADMIN" || user?.role === "OWNER" || user?.role === "HR_HEAD";

  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AssetStats | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);

  // v3.9.8: branch scoping — the navbar branch selector narrows the register
  // to assets whose current assignee belongs to the selected branch.
  // Unassigned (company-level) assets only appear in "All Branches".
  const { selectedBranchId, selectedBranchName } = useBranchStore();
  const branchVisibleAssets = useMemo(() => {
    if (selectedBranchId === "all") return assets;
    return (assets as any[]).filter(
      (a) => (a as any).currentAssignee?.department?.branch?.id === selectedBranchId,
    ) as Asset[];
  }, [assets, selectedBranchId]);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [myAssets, setMyAssets] = useState<MyAssets | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");

  // dialogs
  const [showForm, setShowForm] = useState(false);
  const [editAsset, setEditAsset] = useState<Asset | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [busy, setBusy] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [assignAsset, setAssignAsset] = useState<Asset | null>(null);
  const [assignTo, setAssignTo] = useState("");
  const [assignDue, setAssignDue] = useState("");
  const [assignNotes, setAssignNotes] = useState("");
  const [showReturn, setShowReturn] = useState(false);
  const [returnAsset, setReturnAsset] = useState<Asset | null>(null);
  const [returnCondition, setReturnCondition] = useState("GOOD");
  const [returnNotes, setReturnNotes] = useState("");
  const [showMaintenance, setShowMaintenance] = useState(false);
  const [maintAsset, setMaintAsset] = useState<Asset | null>(null);
  const [maintForm, setMaintForm] = useState({
    type: "SERVICE",
    description: "",
    vendor: "",
    cost: "",
    scheduledDate: "",
  });
  const [detail, setDetail] = useState<AssetDetail | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [showCategory, setShowCategory] = useState(false);
  const [newCategory, setNewCategory] = useState({ name: "", description: "" });
  const [editCat, setEditCat] = useState<AssetCategory | null>(null);
  const [maintAction, setMaintAction] = useState<MaintenanceLog | null>(null);
  const [maintDone, setMaintDone] = useState({ date: "", cost: "", outcome: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (isAdmin) {
        const [s, list, cats] = await Promise.all([
          assetsApi.stats(),
          assetsApi.list({
            status: statusFilter || undefined,
            categoryId: categoryFilter || undefined,
            q: search || undefined,
            pageSize: 100,
          }),
          assetsApi.categories(),
        ]);
        setStats(s);
        setAssets((list as any).items || list);
        setCategories(cats);
      } else {
        setMyAssets(await assetsApi.myAssets());
      }
    } catch (e: any) {
      toast({
        title: "Could not load assets",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, statusFilter, categoryFilter, search, toast]);

  useEffect(() => {
    const t = setTimeout(() => load(), isAdmin && search ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, isAdmin, search]);

  const openCreate = () => {
    setEditAsset(null);
    setForm({ ...emptyForm });
    setShowForm(true);
  };

  const openEdit = (a: Asset) => {
    setEditAsset(a);
    setForm({
      assetTag: a.assetTag,
      name: a.name,
      categoryId: a.categoryId || "",
      brand: a.brand || "",
      model: a.model || "",
      serialNumber: a.serialNumber || "",
      purchaseDate: a.purchaseDate ? a.purchaseDate.slice(0, 10) : "",
      purchaseCost: a.purchaseCost != null ? String(a.purchaseCost) : "",
      condition: a.condition || "NEW",
      location: a.location || "",
      notes: a.notes || "",
    });
    setShowForm(true);
  };

  const saveAsset = async () => {
    if (!form.assetTag.trim() || !form.name.trim()) {
      toast({ title: "Asset tag and name are required", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        ...form,
        categoryId: form.categoryId || undefined,
        purchaseCost: form.purchaseCost ? Number(form.purchaseCost) : undefined,
        purchaseDate: form.purchaseDate || undefined,
      };
      if (editAsset) {
        await assetsApi.update(editAsset.id, payload);
        toast({ title: "Asset updated" });
      } else {
        await assetsApi.create(payload);
        toast({ title: "Asset added to register" });
      }
      setShowForm(false);
      load();
    } catch (e: any) {
      toast({
        title: "Could not save asset",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const deleteAsset = async (a: Asset) => {
    if (!confirm(`Delete asset "${a.assetTag}"? This cannot be undone.`)) return;
    try {
      await assetsApi.remove(a.id);
      toast({ title: "Asset deleted" });
      load();
    } catch (e: any) {
      toast({
        title: "Could not delete asset",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const openAssign = (a: Asset) => {
    setAssignAsset(a);
    setAssignTo("");
    setAssignDue("");
    setAssignNotes("");
    setShowAssign(true);
  };

  const submitAssign = async () => {
    if (!assignAsset || !assignTo) {
      toast({ title: "Pick an employee", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await assetsApi.assign(assignAsset.id, {
        employeeId: assignTo,
        dueReturnDate: assignDue || undefined,
        notes: assignNotes || undefined,
      });
      toast({ title: "Asset assigned" });
      setShowAssign(false);
      load();
    } catch (e: any) {
      toast({
        title: "Could not assign asset",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const openReturn = (a: Asset) => {
    setReturnAsset(a);
    setReturnCondition("GOOD");
    setReturnNotes("");
    setShowReturn(true);
  };

  const submitReturn = async () => {
    if (!returnAsset) return;
    setBusy(true);
    try {
      await assetsApi.return(returnAsset.id, {
        condition: returnCondition,
        notes: returnNotes || undefined,
      });
      toast({ title: "Asset returned" });
      setShowReturn(false);
      load();
    } catch (e: any) {
      toast({
        title: "Could not return asset",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  // Export the asset register as CSV (advanced reporting)
  const exportCsv = () => {
    const rows = [
      [
        "Asset Tag",
        "Name",
        "Category",
        "Brand",
        "Model",
        "Serial Number",
        "Status",
        "Condition",
        "Location",
        "Assignee",
        "Purchase Date",
        "Purchase Cost (INR)",
        "Notes",
      ],
      ...branchVisibleAssets.map((a) => [
        a.assetTag,
        a.name,
        a.category?.name || "",
        a.brand || "",
        a.model || "",
        a.serialNumber || "",
        a.status,
        a.condition || "",
        a.location || "",
        [a.currentAssignee?.firstName, a.currentAssignee?.lastName].filter(Boolean).join(" ") || "",
        a.purchaseDate ? new Date(a.purchaseDate).toLocaleDateString("en-IN") : "",
        a.purchaseCost != null ? String(a.purchaseCost) : "",
        (a.notes || "").replace(/\n/g, " "),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `asset-register-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openMaintenance = (a: Asset) => {
    setMaintAsset(a);
    setMaintForm({ type: "SERVICE", description: "", vendor: "", cost: "", scheduledDate: "" });
    setShowMaintenance(true);
  };

  const submitMaintenance = async () => {
    if (!maintAsset) return;
    setBusy(true);
    try {
      await assetsApi.addMaintenance(maintAsset.id, {
        type: maintForm.type,
        description: maintForm.description || undefined,
        vendor: maintForm.vendor || undefined,
        cost: maintForm.cost ? Number(maintForm.cost) : undefined,
        scheduledDate: maintForm.scheduledDate || undefined,
      });
      toast({ title: "Maintenance logged" });
      setShowMaintenance(false);
      load();
    } catch (e: any) {
      toast({
        title: "Could not log maintenance",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (a: Asset) => {
    try {
      const d = await assetsApi.detail(a.id);
      setDetail(d);
      setShowDetail(true);
    } catch {
      toast({ title: "Could not load asset detail", variant: "destructive" });
    }
  };

  const saveCategory = async () => {
    if (!newCategory.name.trim()) return;
    try {
      await assetsApi.createCategory(newCategory);
      toast({ title: "Category created" });
      setNewCategory({ name: "", description: "" });
      setShowCategory(false);
      load();
    } catch (e: any) {
      toast({
        title: "Could not create category",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const saveCategoryEdit = async () => {
    if (!editCat || !editCat.name.trim()) return;
    try {
      await assetsApi.updateCategory(editCat.id, {
        name: editCat.name,
        description: editCat.description || undefined,
      });
      toast({ title: "Category updated" });
      setEditCat(null);
      load();
    } catch (e: any) {
      toast({
        title: "Could not update category",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const deleteCategory = async (c: AssetCategory) => {
    if (!confirm(`Delete category "${c.name}"? Categories still in use are blocked by the server.`)) return;
    try {
      await assetsApi.deleteCategory(c.id);
      toast({ title: "Category deleted" });
      load();
    } catch (e: any) {
      toast({
        title: "Could not delete category",
        description:
          e?.response?.data?.message ?? e?.message ?? "It may still be assigned to assets.",
        variant: "destructive",
      });
    }
  };

  const submitMaintenanceAction = async () => {
    if (!maintAction) return;
    setBusy(true);
    try {
      await assetsApi.completeMaintenance(maintAction.id, {
        completedDate: maintDone.date || undefined,
        cost: maintDone.cost ? Number(maintDone.cost) : undefined,
        outcome: maintDone.outcome || undefined,
      });
      toast({ title: "Maintenance completed" });
      setMaintAction(null);
      load();
      if (detail) {
        try {
          setDetail(await assetsApi.detail(detail.id));
        } catch {
          /* keep the current detail view */
        }
      }
    } catch (e: any) {
      toast({
        title: "Could not complete maintenance",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const cancelMaintenance = async (m: MaintenanceLog) => {
    if (!confirm("Cancel this maintenance record?")) return;
    try {
      await assetsApi.cancelMaintenance(m.id);
      toast({ title: "Maintenance cancelled" });
      load();
      if (detail) {
        try {
          setDetail(await assetsApi.detail(detail.id));
        } catch {
          /* keep the current detail view */
        }
      }
    } catch (e: any) {
      toast({
        title: "Could not cancel maintenance",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const statusCounts = useMemo(() => {
    const m: Record<string, number> = {};
    (stats?.byStatus || []).forEach((s) => (m[s.status] = s.count));
    return m;
  }, [stats]);

  // v3.14.0: register visuals derived from the already-loaded stats payload
  const assetsByStatus = useMemo(
    () =>
      (stats?.byStatus || []).map((s) => ({
        label: s.status.replace(/_/g, " ").toLowerCase(),
        value: s.count,
      })),
    [stats],
  );

  const assetsByCategory = useMemo(
    () =>
      (stats?.byCategory || []).map((c) => ({
        label: c.category || "Uncategorised",
        value: c.count,
      })),
    [stats],
  );

  return (
    <ModuleGate moduleKey="assets">
      <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
        <PageHeader
          icon={Boxes}
          title="Asset Management"
          description={
            <>
              Company asset register, assignments and maintenance
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted border border-border text-[10px] font-semibold text-foreground"
                title="Branch scope — change it from the navbar selector"
              >
                <Building2 className="h-3 w-3 text-indigo-600" />
                {selectedBranchId === "all" ? "All Branches" : selectedBranchName}
              </span>
            </>
          }
          actions={
            isAdmin && (
              <>
                <button type="button" className={EXPORT_EXCEL_OUTLINE_BTN} onClick={exportCsv} title="Download the full asset register as CSV">
                  <Download className="h-4 w-4" /> Export CSV
                </button>
                <button className={btn.outline} onClick={() => setShowCategory(true)}>
                  <Tag className="h-4 w-4" /> Categories
                </button>
                <button className={btn.primary} onClick={openCreate}>
                  <Plus className="h-4 w-4" /> Add asset
                </button>
              </>
            )
          }
        />

        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : isAdmin ? (
          <>
            {/* Stats */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <StatCard icon={<Package className="h-4 w-4 text-blue-600" />} label="Total assets" value={String(stats?.total ?? 0)} />
              <StatCard icon={<PackageCheck className="h-4 w-4 text-emerald-600" />} label="Available" value={String(statusCounts.AVAILABLE ?? 0)} />
              <StatCard icon={<ArrowRight className="h-4 w-4 text-blue-600" />} label="Assigned" value={String(statusCounts.ASSIGNED ?? 0)} />
              <StatCard icon={<Wrench className="h-4 w-4 text-amber-600" />} label="In maintenance" value={String((statusCounts.MAINTENANCE ?? 0) + (stats?.openMaintenance ?? 0))} />
              <StatCard
                icon={<Wallet className="h-4 w-4 text-purple-600" />}
                label="Total value"
                value={money(stats?.totalValue ?? 0)}
              />
            </div>

            {/* Register visuals (v3.14.0) — derived from the loaded stats payload */}
            {stats && (assetsByStatus.length > 0 || assetsByCategory.length > 0) && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {assetsByStatus.length > 0 && (
                  <SectionCard title="Assets by status" subtitle={`${stats.total} asset(s) in the register`}>
                    <DonutChart
                      data={assetsByStatus}
                      centerValue={String(stats.total)}
                      centerLabel="assets"
                    />
                  </SectionCard>
                )}
                {assetsByCategory.length > 0 && (
                  <SectionCard title="Assets by category" subtitle="Distribution across categories">
                    <HBars data={assetsByCategory} />
                  </SectionCard>
                )}
              </div>
            )}

            {stats && stats.overdueReturns > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-600">
                <AlertTriangle className="h-4 w-4" />
                {stats.overdueReturns} asset assignment{stats.overdueReturns > 1 ? "s" : ""} past
                the due return date — chase returns.
              </div>
            )}

            {/* Filters */}
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2 p-3">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search tag, name, serial…"
                    className="pl-8"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  className="h-9 rounded-md border bg-transparent px-2.5 text-sm"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="AVAILABLE">Available</option>
                  <option value="ASSIGNED">Assigned</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="RETIRED">Retired</option>
                </select>
                <select
                  className="h-9 rounded-md border bg-transparent px-2.5 text-sm"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </CardContent>
            </Card>

            {/* Asset table */}
            <Card>
              <CardContent className="p-0">
                {branchVisibleAssets.length === 0 ? (
                  <div className="py-16 text-center text-sm text-muted-foreground">
                    {selectedBranchId === "all"
                      ? "No assets in the register yet. Click \"Add asset\" to create the first one."
                      : "No assets assigned in this branch. Switch to \"All Branches\" to see company-level assets."}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-4 py-3">Asset</th>
                          <th className="px-4 py-3">Category</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">Assigned to</th>
                          <th className="px-4 py-3 hidden md:table-cell">Cost</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {branchVisibleAssets.map((a) => (
                          <tr key={a.id} className="border-b last:border-0 hover:bg-muted/40">
                            <td className="px-4 py-3">
                              <button
                                className="text-left font-medium hover:underline"
                                onClick={() => openDetail(a)}
                              >
                                {a.name}
                              </button>
                              <div className="text-xs text-muted-foreground">
                                {a.assetTag}
                                {a.serialNumber ? ` · SN ${a.serialNumber}` : ""}
                              </div>
                            </td>
                            <td className="px-4 py-3">{a.category?.name || "—"}</td>
                            <td className="px-4 py-3">
                              <Badge variant="outline" className={STATUS_STYLES[a.status]}>
                                {a.status}
                              </Badge>
                            </td>
                            <td className="px-4 py-3">
                              {a.currentAssignee
                                ? `${a.currentAssignee.firstName} ${a.currentAssignee.lastName}`
                                : "—"}
                            </td>
                            <td className="hidden px-4 py-3 md:table-cell">{money(a.purchaseCost)}</td>
                            <td className="px-4 py-3">
                              <div className="flex justify-end gap-1">
                                {a.status === "AVAILABLE" && (
                                  <Button variant="outline" size="sm" onClick={() => openAssign(a)}>
                                    <ArrowRight className="mr-1 h-3.5 w-3.5" /> Assign
                                  </Button>
                                )}
                                {a.status === "ASSIGNED" && (
                                  <Button variant="outline" size="sm" onClick={() => openReturn(a)}>
                                    <Undo2 className="mr-1 h-3.5 w-3.5" /> Return
                                  </Button>
                                )}
                                {a.status !== "RETIRED" && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="Log maintenance"
                                    onClick={() => openMaintenance(a)}
                                  >
                                    <Wrench className="h-4 w-4" />
                                  </Button>
                                )}
                                <Button variant="ghost" size="icon" onClick={() => openEdit(a)} title="Edit">
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => deleteAsset(a)}
                                  title="Delete"
                                >
                                  <Trash2 className="h-4 w-4 text-red-500" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : (
          <>
            {/* Employee self-service */}
            <h2 className="text-base font-semibold">Assets currently with me</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {(myAssets?.current || []).map((a) => (
                <Card key={a.id}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">{a.asset.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {a.asset.assetTag} · {a.asset.category?.name || "Uncategorized"}
                        </div>
                      </div>
                      <Badge variant="outline" className={STATUS_STYLES[a.status]}>
                        {a.status === "OVERDUE" ? "RETURN OVERDUE" : a.status}
                      </Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                      <div>
                        Assigned: <span className="text-foreground">{dateFmt(a.assignedAt)}</span>
                      </div>
                      <div>
                        Return due:{" "}
                        <span className="text-foreground">{dateFmt(a.dueReturnDate)}</span>
                      </div>
                    </div>
                    {a.notes && <p className="mt-2 text-xs text-muted-foreground">{a.notes}</p>}
                  </CardContent>
                </Card>
              ))}
              {(myAssets?.current || []).length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No assets currently assigned to you.
                </p>
              )}
            </div>

            <h2 className="flex items-center gap-2 pt-2 text-base font-semibold">
              <History className="h-4 w-4" /> Assignment history
            </h2>
            <Card>
              <CardContent className="p-0">
                {(myAssets?.history || []).length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    No past assignments.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2.5">Asset</th>
                          <th className="px-4 py-2.5">Assigned</th>
                          <th className="px-4 py-2.5">Returned</th>
                          <th className="px-4 py-2.5">Condition on return</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(myAssets?.history || []).map((a) => (
                          <tr key={a.id} className="border-b last:border-0">
                            <td className="px-4 py-2.5">
                              {a.asset.name} <span className="text-xs text-muted-foreground">({a.asset.assetTag})</span>
                            </td>
                            <td className="px-4 py-2.5">{dateFmt(a.assignedAt)}</td>
                            <td className="px-4 py-2.5">{dateFmt(a.returnedAt)}</td>
                            <td className="px-4 py-2.5">{a.returnCondition || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Create / edit dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editAsset ? "Edit asset" : "Add asset"}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Asset tag *</Label>
              <Input
                placeholder="LAP-0007"
                value={form.assetTag}
                disabled={!!editAsset}
                onChange={(e) => setForm({ ...form, assetTag: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Name *</Label>
              <Input
                placeholder="MacBook Pro 14"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Category</Label>
              <select
                className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              >
                <option value="">None</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Condition</Label>
              <select
                className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                value={form.condition}
                onChange={(e) => setForm({ ...form, condition: e.target.value })}
              >
                <option value="NEW">New</option>
                <option value="GOOD">Good</option>
                <option value="FAIR">Fair</option>
                <option value="DAMAGED">Damaged</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Brand</Label>
              <Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Model</Label>
              <Input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Serial number</Label>
              <Input
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Location</Label>
              <Input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Purchase date</Label>
              <Input
                type="date"
                value={form.purchaseDate}
                onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Purchase cost (₹)</Label>
              <Input
                type="number"
                min="0"
                value={form.purchaseCost}
                onChange={(e) => setForm({ ...form, purchaseCost: e.target.value })}
              />
            </div>
            <div className="col-span-2 space-y-1">
              <Label>Notes</Label>
              <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button onClick={saveAsset} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {editAsset ? "Save changes" : "Add asset"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign dialog */}
      <AssignDialog
        open={showAssign}
        onOpenChange={setShowAssign}
        onPick={setAssignTo}
        employeeId={assignTo}
        due={assignDue}
        onDue={setAssignDue}
        notes={assignNotes}
        onNotes={setAssignNotes}
        onSubmit={submitAssign}
        busy={busy}
        assetName={assignAsset ? `${assignAsset.name} (${assignAsset.assetTag})` : ""}
      />

      {/* Return dialog */}
      <Dialog open={showReturn} onOpenChange={setShowReturn}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Return asset</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {returnAsset?.name} ({returnAsset?.assetTag}) — confirm condition on return.
          </p>
          <div className="space-y-1">
            <Label>Condition</Label>
            <select
              className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
              value={returnCondition}
              onChange={(e) => setReturnCondition(e.target.value)}
            >
              <option value="NEW">New</option>
              <option value="GOOD">Good</option>
              <option value="FAIR">Fair</option>
              <option value="DAMAGED">Damaged (sends to maintenance)</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label>Notes</Label>
            <Input value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowReturn(false)}>
              Cancel
            </Button>
            <Button onClick={submitReturn} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Confirm return
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Maintenance dialog */}
      <Dialog open={showMaintenance} onOpenChange={setShowMaintenance}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log maintenance</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {maintAsset?.name} ({maintAsset?.assetTag})
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Type</Label>
              <select
                className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                value={maintForm.type}
                onChange={(e) => setMaintForm({ ...maintForm, type: e.target.value })}
              >
                <option value="SERVICE">Service</option>
                <option value="REPAIR">Repair</option>
                <option value="INSPECTION">Inspection</option>
                <option value="CALIBRATION">Calibration</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Vendor</Label>
              <Input
                value={maintForm.vendor}
                onChange={(e) => setMaintForm({ ...maintForm, vendor: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Cost (₹)</Label>
              <Input
                type="number"
                min="0"
                value={maintForm.cost}
                onChange={(e) => setMaintForm({ ...maintForm, cost: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Scheduled date</Label>
              <Input
                type="date"
                value={maintForm.scheduledDate}
                onChange={(e) => setMaintForm({ ...maintForm, scheduledDate: e.target.value })}
              />
            </div>
            <div className="col-span-2 space-y-1">
              <Label>Description</Label>
              <Input
                value={maintForm.description}
                onChange={(e) => setMaintForm({ ...maintForm, description: e.target.value })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowMaintenance(false)}>
              Cancel
            </Button>
            <Button onClick={submitMaintenance} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Log maintenance
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={showDetail} onOpenChange={setShowDetail}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {detail?.name} <span className="text-muted-foreground">({detail?.assetTag})</span>
            </DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  Status:{" "}
                  <Badge variant="outline" className={STATUS_STYLES[detail.status]}>
                    {detail.status}
                  </Badge>
                </div>
                <div>
                  Category: {detail.category?.name || "—"}
                </div>
                <div>Brand/model: {detail.brand || detail.model ? `${detail.brand || ""} ${detail.model || ""}`.trim() : "—"}</div>
                <div>Serial: {detail.serialNumber || "—"}</div>
                <div>Purchase: {dateFmt(detail.purchaseDate)} · {money(detail.purchaseCost)}</div>
                <div>Location: {detail.location || "—"}</div>
              </div>
              <div>
                <h3 className="mb-1.5 font-medium">Assignment history</h3>
                {detail.assignments.length === 0 ? (
                  <p className="text-muted-foreground">Never assigned.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {detail.assignments.map((a) => (
                      <li key={a.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                        <span>
                          {a.employee.firstName} {a.employee.lastName}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {dateFmt(a.assignedAt)} → {dateFmt(a.returnedAt)} ·{" "}
                          {a.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {detail.maintenanceLogs.length > 0 && (
                <div>
                  <h3 className="mb-1.5 font-medium">Maintenance log</h3>
                  <ul className="space-y-1.5">
                    {detail.maintenanceLogs.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
                        <span className="min-w-0">
                          {m.type}
                          {m.vendor ? ` · ${m.vendor}` : ""} {m.cost != null ? `· ${money(m.cost)}` : ""}
                          <span className="block text-xs text-muted-foreground">
                            {m.status}
                            {m.completedDate ? ` · done ${dateFmt(m.completedDate)}` : ""}
                          </span>
                        </span>
                        {["SCHEDULED", "IN_PROGRESS"].includes(m.status) && (
                          <span className="flex shrink-0 gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setMaintAction(m);
                                setMaintDone({
                                  date: new Date().toISOString().slice(0, 10),
                                  cost: m.cost != null ? String(m.cost) : "",
                                  outcome: "",
                                });
                              }}
                            >
                              Complete
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-red-600"
                              onClick={() => cancelMaintenance(m)}
                            >
                              Cancel
                            </Button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Category dialog */}
      <Dialog open={showCategory} onOpenChange={setShowCategory}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Asset categories</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span className="min-w-0">
                  <span>
                    {c.name}
                    {c._count ? <span className="ml-1.5 text-xs text-muted-foreground">({c._count.assets})</span> : null}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{c.description || ""}</span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="icon" title="Edit category" onClick={() => setEditCat({ ...c })}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" title="Delete category" onClick={() => deleteCategory(c)}>
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </span>
              </div>
            ))}
            {categories.length === 0 && (
              <p className="py-3 text-center text-sm text-muted-foreground">No categories yet.</p>
            )}
          </div>
          <div className="flex gap-2 border-t pt-3">
            <Input
              placeholder="New category name"
              value={newCategory.name}
              onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
            />
            <Input
              placeholder="Description (optional)"
              value={newCategory.description}
              onChange={(e) => setNewCategory({ ...newCategory, description: e.target.value })}
            />
            <Button onClick={saveCategory}>Add</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Category edit dialog (updateCategory) */}
      <Dialog open={!!editCat} onOpenChange={(v) => !v && setEditCat(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit category</DialogTitle>
          </DialogHeader>
          {editCat && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Name</Label>
                <Input value={editCat.name} onChange={(e) => setEditCat({ ...editCat, name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Description</Label>
                <Input
                  value={editCat.description || ""}
                  onChange={(e) => setEditCat({ ...editCat, description: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditCat(null)}>
              Cancel
            </Button>
            <Button onClick={saveCategoryEdit} disabled={busy || !editCat?.name.trim()}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Complete maintenance dialog (completeMaintenance) */}
      <Dialog open={!!maintAction} onOpenChange={(v) => !v && setMaintAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Complete maintenance</DialogTitle>
          </DialogHeader>
          {maintAction && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Completed date</Label>
                <Input
                  type="date"
                  value={maintDone.date}
                  onChange={(e) => setMaintDone({ ...maintDone, date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Final cost (₹)</Label>
                <Input
                  type="number"
                  min="0"
                  value={maintDone.cost}
                  onChange={(e) => setMaintDone({ ...maintDone, cost: e.target.value })}
                />
              </div>
              <div className="col-span-2 space-y-1">
                <Label>Outcome / remarks</Label>
                <Input
                  value={maintDone.outcome}
                  onChange={(e) => setMaintDone({ ...maintDone, outcome: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMaintAction(null)}>
              Cancel
            </Button>
            <Button onClick={submitMaintenanceAction} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Mark completed
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </ModuleGate>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-3.5">
        <div className="rounded-lg bg-muted p-2">{icon}</div>
        <div>
          <div className="text-lg font-semibold leading-none">{value}</div>
          <div className="mt-1 text-xs text-muted-foreground">{label}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function AssignDialog({
  open,
  onOpenChange,
  onPick,
  employeeId,
  due,
  onDue,
  notes,
  onNotes,
  onSubmit,
  busy,
  assetName,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPick: (id: string) => void;
  employeeId: string;
  due: string;
  onDue: (v: string) => void;
  notes: string;
  onNotes: (v: string) => void;
  onSubmit: () => void;
  busy: boolean;
  assetName: string;
}) {
  const [people, setPeople] = useState<AssetEmployee[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    if (open) {
      assetsApi.directory().then(setPeople).catch(() => setPeople([]));
    }
  }, [open]);

  const filtered = people.filter(
    (p) =>
      !q.trim() ||
      `${p.firstName} ${p.lastName}`.toLowerCase().includes(q.toLowerCase()) ||
      (p.email || "").toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign asset</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{assetName}</p>
        <Input placeholder="Search employee" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-48 space-y-1 overflow-y-auto">
          {filtered.map((p) => (
            <button
              key={p.id}
              onClick={() => onPick(p.id)}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted ${
                employeeId === p.id ? "bg-muted" : ""
              }`}
            >
              <span>
                {p.firstName} {p.lastName}
              </span>
              <span className="text-xs text-muted-foreground">
                {p.designation?.name || p.employeeCode || p.email}
              </span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>Return due date</Label>
            <Input type="date" value={due} onChange={(e) => onDue(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Notes</Label>
            <Input value={notes} onChange={(e) => onNotes(e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={busy || !employeeId}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Assign
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AssetsPage() {
  return <AssetsPageInner />;
}
