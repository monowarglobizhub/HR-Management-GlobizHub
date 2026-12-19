"use client";

/**
 * v3.18.0 — Insurance admin section (Settings → Insurance tab).
 * Owner / HR_HEAD / SUPER_ADMIN only (gated in settings/page.tsx like the
 * Email & Ticker tabs). Two sections:
 *   1. Schemes      — group insurance catalogue (LIC / HEALTH / NPS / OTHER)
 *                     with type + tax-section chips, default premium,
 *                     create/edit dialog and deactivate/activate.
 *   2. Enrollments  — per-employee enrollments with month/status filters,
 *                     approve → ACTIVE, cancel, edit and total premium.
 *
 * Backend contracts (see src/lib/api/insurance.ts):
 *   GET/POST /insurance/schemes · PATCH/DELETE /insurance/schemes/:id
 *   GET /insurance/enrollments?month&year&status · POST /insurance/enrollments
 *   PATCH /insurance/enrollments/:id
 */
import { istDayKey } from "@/lib/ist";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  HeartPulse,
  Plus,
  Pencil,
  Loader2,
  ShieldOff,
  ShieldCheck,
  BadgeCheck,
  Ban,
  Users,
  IndianRupee,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { SectionCard, StatusChip, DataTableShell, th, td, btn } from "@/components/ui/kit";
import { useToast } from "@/components/ToastProvider";
import { insuranceApi, type InsuranceScheme } from "@/lib/api/insurance";
import { employeesApi } from "@/lib/api";

const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const SCHEME_TYPES: Array<"LIC" | "HEALTH" | "NPS" | "OTHER"> = [
  "LIC",
  "HEALTH",
  "NPS",
  "OTHER",
];

const SCHEME_TYPE_TONES: Record<string, string> = {
  LIC: "info",
  HEALTH: "success",
  NPS: "violet",
  OTHER: "neutral",
};

const STATUS_TONES: Record<string, "warning" | "success" | "neutral"> = {
  REQUESTED: "warning",
  ACTIVE: "success",
  CANCELLED: "neutral",
};

const inr = (n: any) =>
  n === null || n === undefined || n === ""
    ? "—"
    : `₹${Number(n).toLocaleString("en-IN")}`;

const emptySchemeForm = {
  name: "",
  schemeType: "HEALTH" as "LIC" | "HEALTH" | "NPS" | "OTHER",
  provider: "",
  taxSection: "" as "" | "80C" | "80D",
  defaultPremium: 0,
  description: "",
  active: true,
};

const emptyEnrollmentForm = {
  employeeId: "",
  schemeId: "",
  policyNumber: "",
  monthlyPremium: 0,
  startDate: istDayKey(new Date()),
};

export default function InsuranceAdminSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const now = new Date();
  const [enrollMonth, setEnrollMonth] = useState(now.getMonth() + 1);
  const [enrollYear, setEnrollYear] = useState(now.getFullYear());
  const [enrollStatus, setEnrollStatus] = useState("ALL");

  // Scheme dialog state (create + edit)
  const [schemeDialogOpen, setSchemeDialogOpen] = useState(false);
  const [editingSchemeId, setEditingSchemeId] = useState<string | null>(null);
  const [schemeForm, setSchemeForm] = useState({ ...emptySchemeForm });

  // Enrollment dialog state (create + edit)
  const [enrollDialogOpen, setEnrollDialogOpen] = useState(false);
  const [editingEnrollmentId, setEditingEnrollmentId] = useState<string | null>(null);
  const [enrollForm, setEnrollForm] = useState({ ...emptyEnrollmentForm });

  // ── Queries (defensive: a failed fetch renders an empty state, never a crash)
  const { data: schemes, isLoading: schemesLoading } = useQuery({
    queryKey: ["insuranceSchemes"],
    queryFn: async () => {
      try {
        return await insuranceApi.listSchemes();
      } catch {
        return [];
      }
    },
  });

  const { data: enrollments, isLoading: enrollmentsLoading } = useQuery({
    queryKey: ["insuranceEnrollments", String(enrollMonth), String(enrollYear), enrollStatus],
    queryFn: async () => {
      try {
        return await insuranceApi.listEnrollments({
          month: enrollMonth,
          year: enrollYear,
          status: enrollStatus !== "ALL" ? enrollStatus : undefined,
        });
      } catch {
        return [];
      }
    },
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["insuranceEmployees"],
    queryFn: async () => {
      try {
        return await employeesApi.getAll();
      } catch {
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const schemeRows: InsuranceScheme[] = Array.isArray(schemes) ? schemes : [];
  const enrollmentRows: any[] = Array.isArray(enrollments) ? enrollments : [];
  const employeeRows: any[] = Array.isArray(employees) ? employees : [];

  // Total monthly premium for the filtered month (requested + active rows;
  // cancelled enrollments no longer hit payroll).
  const totalPremium = enrollmentRows
    .filter((r) => r.status !== "CANCELLED")
    .reduce((sum, r) => sum + (Number(r.monthlyPremium) || 0), 0);

  // ── Mutations ────────────────────────────────────────────────────────────────
  const saveSchemeMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: schemeForm.name.trim(),
        schemeType: schemeForm.schemeType,
        provider: schemeForm.provider.trim() || undefined,
        taxSection: schemeForm.taxSection === "" ? null : schemeForm.taxSection,
        defaultPremium: Number(schemeForm.defaultPremium) || 0,
        description: schemeForm.description.trim() || undefined,
        active: schemeForm.active,
      };
      if (!payload.name) throw new Error("Scheme name is required.");
      return editingSchemeId
        ? insuranceApi.updateScheme(editingSchemeId, payload)
        : insuranceApi.createScheme(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["insuranceSchemes"] });
      setSchemeDialogOpen(false);
      toast({
        title: editingSchemeId ? "Scheme updated." : "Scheme created.",
      });
    },
    onError: (err: any) => {
      toast(err?.message || err?.response?.data?.message || "Failed to save the scheme.", "error");
    },
  });

  const toggleSchemeMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      insuranceApi.updateScheme(id, { active }),
    onSuccess: (_d, vars) => {
      queryClient.invalidateQueries({ queryKey: ["insuranceSchemes"] });
      toast({
        title: vars.active ? "Scheme activated." : "Scheme deactivated.",
        description: vars.active
          ? "Employees can request enrollment again."
          : "Existing enrollments keep running; new requests are blocked.",
      });
    },
    onError: (err: any) => {
      toast(err?.response?.data?.message || "Failed to change scheme status.", "error");
    },
  });

  const saveEnrollmentMutation = useMutation({
    mutationFn: async () => {
      if (editingEnrollmentId) {
        return insuranceApi.updateEnrollment(editingEnrollmentId, {
          policyNumber: enrollForm.policyNumber.trim() || undefined,
          monthlyPremium: Number(enrollForm.monthlyPremium) || 0,
          startDate: enrollForm.startDate || undefined,
        });
      }
      if (!enrollForm.employeeId) throw new Error("Pick an employee.");
      if (!enrollForm.schemeId) throw new Error("Pick a scheme.");
      return insuranceApi.createEnrollment({
        employeeId: enrollForm.employeeId,
        schemeId: enrollForm.schemeId,
        policyNumber: enrollForm.policyNumber.trim() || undefined,
        monthlyPremium: Number(enrollForm.monthlyPremium) || 0,
        startDate: enrollForm.startDate || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["insuranceEnrollments"] });
      setEnrollDialogOpen(false);
      toast({
        title: editingEnrollmentId ? "Enrollment updated." : "Enrollment created.",
      });
    },
    onError: (err: any) => {
      toast(err?.message || err?.response?.data?.message || "Failed to save the enrollment.", "error");
    },
  });

  const enrollmentStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "CANCELLED" }) =>
      insuranceApi.updateEnrollment(id, { status }),
    onSuccess: (_d, vars) => {
      queryClient.invalidateQueries({ queryKey: ["insuranceEnrollments"] });
      toast({
        title:
          vars.status === "ACTIVE"
            ? "Enrollment approved — now ACTIVE."
            : "Enrollment cancelled.",
        description:
          vars.status === "ACTIVE"
            ? "The premium starts deducting with the next payroll run."
            : "The premium stops deducting from payroll.",
      });
    },
    onError: (err: any) => {
      toast(err?.response?.data?.message || "Failed to update the enrollment.", "error");
    },
  });

  // ── Dialog openers ───────────────────────────────────────────────────────────
  const openSchemeCreate = () => {
    setEditingSchemeId(null);
    setSchemeForm({ ...emptySchemeForm });
    setSchemeDialogOpen(true);
  };

  const openSchemeEdit = (s: InsuranceScheme) => {
    setEditingSchemeId(s.id);
    setSchemeForm({
      name: s.name || "",
      schemeType: (s.schemeType || "OTHER") as any,
      provider: s.provider || "",
      taxSection: (s.taxSection || "") as any,
      defaultPremium: Number(s.defaultPremium) || 0,
      description: s.description || "",
      active: s.active !== false,
    });
    setSchemeDialogOpen(true);
  };

  const openEnrollmentCreate = () => {
    setEditingEnrollmentId(null);
    setEnrollForm({ ...emptyEnrollmentForm });
    setEnrollDialogOpen(true);
  };

  const openEnrollmentEdit = (row: any) => {
    setEditingEnrollmentId(row.id);
    setEnrollForm({
      employeeId: row.employee?.id || row.employeeId || "",
      schemeId: row.scheme?.id || row.schemeId || "",
      policyNumber: row.policyNumber || "",
      monthlyPremium: Number(row.monthlyPremium) || 0,
      startDate: (row.startDate || "").split("T")[0] || istDayKey(new Date()),
    });
    setEnrollDialogOpen(true);
  };

  const enrollmentName = (row: any) => {
    const emp = row.employee || {};
    return (
      `${emp.firstName || ""} ${emp.lastName || ""}`.trim() ||
      row.employeeName ||
      emp.employeeCode ||
      "—"
    );
  };

  return (
    <div className="space-y-6">
      {/* ── SECTION 1: SCHEMES ──────────────────────────────────────────────── */}
      <SectionCard
        title="Insurance schemes"
        subtitle="Group policy catalogue — premiums are employee-paid and deducted from payroll"
        icon={HeartPulse}
        actions={
          <button className={btn.primary} onClick={openSchemeCreate}>
            <Plus className="h-4 w-4" /> New scheme
          </button>
        }
      >
        {schemesLoading ? (
          <div className="flex items-center justify-center py-8 text-sm text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading schemes…
          </div>
        ) : schemeRows.length === 0 ? (
          <div className="py-8 text-center">
            <HeartPulse className="mx-auto mb-2 h-9 w-9 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">No insurance schemes yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Add your group policies (LIC, health cover, NPS…) so employees can request enrollment.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {schemeRows.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{s.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {s.provider || "—"}
                    {s.description ? ` · ${s.description}` : ""}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusChip tone={SCHEME_TYPE_TONES[s.schemeType] || "neutral"}>
                      {s.schemeType}
                    </StatusChip>
                    <StatusChip tone={s.taxSection ? "violet" : "neutral"}>
                      {s.taxSection ? `Tax ${s.taxSection}` : "No tax section"}
                    </StatusChip>
                    <span className="text-[11px] font-semibold tabular-nums text-slate-600">
                      Default premium {inr(s.defaultPremium)}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusChip tone={s.active === false ? "danger" : "success"}>
                    {s.active === false ? "Inactive" : "Active"}
                  </StatusChip>
                  <button className={btn.ghost} onClick={() => openSchemeEdit(s)} title="Edit scheme">
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    className={s.active === false ? btn.success : btn.danger}
                    onClick={() =>
                      toggleSchemeMutation.mutate({ id: s.id, active: s.active === false })
                    }
                    disabled={toggleSchemeMutation.isPending}
                    title={s.active === false ? "Re-activate scheme" : "Deactivate scheme"}
                  >
                    {s.active === false ? (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" /> Activate
                      </>
                    ) : (
                      <>
                        <ShieldOff className="h-3.5 w-3.5" /> Deactivate
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* ── SECTION 2: ENROLLMENTS ──────────────────────────────────────────── */}
      <SectionCard
        title="Enrollments"
        subtitle="Employee-wise group insurance enrollment and its monthly payroll deduction"
        icon={Users}
        actions={
          <button className={btn.primary} onClick={openEnrollmentCreate}>
            <Plus className="h-4 w-4" /> Add enrollment
          </button>
        }
      >
        {/* Month / status filters + total premium */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
              value={enrollMonth}
              onChange={(e) => setEnrollMonth(Number(e.target.value))}
              aria-label="Enrollment month"
            >
              {MONTH_LABELS.map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </select>
            <Input
              type="number"
              className="h-9 w-24"
              value={enrollYear}
              onChange={(e) => setEnrollYear(Number(e.target.value))}
              aria-label="Enrollment year"
            />
            <select
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700"
              value={enrollStatus}
              onChange={(e) => setEnrollStatus(e.target.value)}
              aria-label="Filter enrollments by status"
            >
              <option value="ALL">All statuses</option>
              <option value="REQUESTED">Requested</option>
              <option value="ACTIVE">Active</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <StatusChip tone="violet" className="tabular-nums">
            <IndianRupee className="h-3 w-3" />
            Total premium ({MONTH_LABELS[enrollMonth - 1]} {enrollYear}): {inr(totalPremium)}
          </StatusChip>
        </div>

        <div className="mt-3">
          {enrollmentsLoading ? (
            <div className="flex items-center justify-center py-8 text-sm text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading enrollments…
            </div>
          ) : enrollmentRows.length === 0 ? (
            <div className="py-8 text-center">
              <Users className="mx-auto mb-2 h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No enrollments for {MONTH_LABELS[enrollMonth - 1]} {enrollYear}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Add an enrollment above, or approve the employee requests once they come in.
              </p>
            </div>
          ) : (
            <DataTableShell>
              <thead>
                <tr>
                  <th className={th}>Employee</th>
                  <th className={th}>Scheme</th>
                  <th className={th}>Policy No.</th>
                  <th className={`${th} text-right`}>Premium / month</th>
                  <th className={th}>Start</th>
                  <th className={th}>Status</th>
                  <th className={`${th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {enrollmentRows.map((row: any) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className={`${td} font-semibold text-slate-900`}>
                      {enrollmentName(row)}
                      {(row.employee?.employeeCode || row.employeeCode) && (
                        <div className="font-mono text-[11px] font-normal text-slate-500">
                          {row.employee?.employeeCode || row.employeeCode}
                        </div>
                      )}
                    </td>
                    <td className={td}>
                      <div className="font-medium text-slate-800">
                        {row.scheme?.name || row.schemeName || "—"}
                      </div>
                      {(row.scheme?.schemeType || row.schemeType) && (
                        <StatusChip
                          tone={SCHEME_TYPE_TONES[row.scheme?.schemeType || row.schemeType] || "neutral"}
                          className="mt-1"
                        >
                          {row.scheme?.schemeType || row.schemeType}
                        </StatusChip>
                      )}
                    </td>
                    <td className={`${td} font-mono text-xs`}>{row.policyNumber || "—"}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(row.monthlyPremium)}</td>
                    <td className={`${td} whitespace-nowrap text-xs`}>
                      {row.startDate ? new Date(row.startDate).toLocaleDateString("en-IN") : "—"}
                    </td>
                    <td className={td}>
                      <StatusChip tone={STATUS_TONES[row.status] || "neutral"}>{row.status}</StatusChip>
                    </td>
                    <td className={td}>
                      <div className="flex justify-end gap-1.5">
                        {row.status === "REQUESTED" && (
                          <button
                            className={btn.success}
                            onClick={() =>
                              enrollmentStatusMutation.mutate({ id: row.id, status: "ACTIVE" })
                            }
                            disabled={enrollmentStatusMutation.isPending}
                            title="Approve → ACTIVE (premium starts deducting)"
                          >
                            <BadgeCheck className="h-3.5 w-3.5" /> Approve
                          </button>
                        )}
                        {row.status !== "CANCELLED" && (
                          <button
                            className={btn.danger}
                            onClick={() =>
                              enrollmentStatusMutation.mutate({ id: row.id, status: "CANCELLED" })
                            }
                            disabled={enrollmentStatusMutation.isPending}
                            title="Cancel this enrollment"
                          >
                            <Ban className="h-3.5 w-3.5" /> Cancel
                          </button>
                        )}
                        <button className={btn.ghost} onClick={() => openEnrollmentEdit(row)} title="Edit enrollment">
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTableShell>
          )}
        </div>
      </SectionCard>

      {/* ── SCHEME CREATE / EDIT DIALOG ─────────────────────────────────────── */}
      <Dialog open={schemeDialogOpen} onOpenChange={setSchemeDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingSchemeId ? "Edit insurance scheme" : "New insurance scheme"}</DialogTitle>
            <DialogDescription>
              Group policies offered by the company. Premiums are deducted from the employee's salary.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Scheme name *</label>
              <Input
                placeholder="e.g. Group Health Cover — Star Health"
                value={schemeForm.name}
                onChange={(e) => setSchemeForm({ ...schemeForm, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Type</label>
                <select
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
                  value={schemeForm.schemeType}
                  onChange={(e) =>
                    setSchemeForm({ ...schemeForm, schemeType: e.target.value as any })
                  }
                >
                  {SCHEME_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Tax section</label>
                <select
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
                  value={schemeForm.taxSection}
                  onChange={(e) =>
                    setSchemeForm({ ...schemeForm, taxSection: e.target.value as any })
                  }
                >
                  <option value="">None</option>
                  <option value="80C">80C (LIC / life)</option>
                  <option value="80D">80D (health)</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Provider</label>
              <Input
                placeholder="e.g. LIC of India"
                value={schemeForm.provider}
                onChange={(e) => setSchemeForm({ ...schemeForm, provider: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Default premium (₹/month)</label>
                <Input
                  type="number"
                  value={schemeForm.defaultPremium}
                  onChange={(e) =>
                    setSchemeForm({ ...schemeForm, defaultPremium: Number(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Status</label>
                <select
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
                  value={schemeForm.active ? "active" : "inactive"}
                  onChange={(e) =>
                    setSchemeForm({ ...schemeForm, active: e.target.value === "active" })
                  }
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Description</label>
              <Input
                placeholder="Short note shown to employees"
                value={schemeForm.description}
                onChange={(e) => setSchemeForm({ ...schemeForm, description: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSchemeDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-indigo-600 text-white hover:bg-indigo-700"
              onClick={() => saveSchemeMutation.mutate()}
              disabled={saveSchemeMutation.isPending}
            >
              {saveSchemeMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : null}
              {editingSchemeId ? "Save changes" : "Create scheme"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── ENROLLMENT CREATE / EDIT DIALOG ─────────────────────────────────── */}
      <Dialog open={enrollDialogOpen} onOpenChange={setEnrollDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingEnrollmentId ? "Edit enrollment" : "Add enrollment"}
            </DialogTitle>
            <DialogDescription>
              Enroll an employee into a group scheme. The premium deducts monthly once ACTIVE.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            {!editingEnrollmentId && (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Employee *</label>
                  <select
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
                    value={enrollForm.employeeId}
                    onChange={(e) => setEnrollForm({ ...enrollForm, employeeId: e.target.value })}
                  >
                    <option value="">Select employee…</option>
                    {employeeRows.map((emp: any) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.firstName} {emp.lastName}
                        {emp.employeeCode ? ` (${emp.employeeCode})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Scheme *</label>
                  <select
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800"
                    value={enrollForm.schemeId}
                    onChange={(e) => {
                      const picked = schemeRows.find((s) => s.id === e.target.value);
                      setEnrollForm({
                        ...enrollForm,
                        schemeId: e.target.value,
                        monthlyPremium:
                          picked && Number(picked.defaultPremium) > 0
                            ? Number(picked.defaultPremium)
                            : enrollForm.monthlyPremium,
                      });
                    }}
                  >
                    <option value="">Select scheme…</option>
                    {schemeRows.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.active === false ? " (inactive)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Policy number</label>
                <Input
                  placeholder="Policy / member id"
                  value={enrollForm.policyNumber}
                  onChange={(e) => setEnrollForm({ ...enrollForm, policyNumber: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Monthly premium (₹)</label>
                <Input
                  type="number"
                  value={enrollForm.monthlyPremium}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, monthlyPremium: Number(e.target.value) })
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Start date</label>
              <Input
                type="date"
                value={enrollForm.startDate}
                onChange={(e) => setEnrollForm({ ...enrollForm, startDate: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEnrollDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-indigo-600 text-white hover:bg-indigo-700"
              onClick={() => saveEnrollmentMutation.mutate()}
              disabled={saveEnrollmentMutation.isPending}
            >
              {saveEnrollmentMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : null}
              {editingEnrollmentId ? "Save changes" : "Create enrollment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

