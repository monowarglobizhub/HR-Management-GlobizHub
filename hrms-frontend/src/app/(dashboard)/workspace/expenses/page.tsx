"use client";

// ============================================================
// Expenses — employee expense claims & approvals
// Tabs: My Expenses (claim form + history), Pending Approvals
// (current user's approval level), All Claims (admin/HR).
// ============================================================

import { Fragment, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Receipt,
  Loader2,
  PlusCircle,
  ChevronDown,
  ChevronRight,
  Check,
  X,
  IndianRupee,
  ExternalLink,
  Clock,
  CheckCircle2,
  PieChart,
  Wallet,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { ComingSoonStrip } from "@/components/common/ComingSoon";
import {
  btn,
  PageHeader,
  StatCard,
  StatusChip,
  SectionCard,
  DataTableShell,
  th,
  td,
  statsGrid,
  twoCol,
} from "@/components/ui/kit";
import { HBars, DonutChart } from "@/components/ui/charts";
import api from "@/lib/api";
import { organizationApi } from "@/lib/api";
import { useViewMode } from "@/context/ViewModeContext";
import { useBranchStore } from "@/store/useBranchStore";
import { useCurrency } from "@/lib/currency";

// ----- Types (API contract) -----

interface ExpenseApproval {
  level: number;
  levelName?: string;
  approverName?: string;
  action: "APPROVED" | "REJECTED" | "SKIPPED";
  comment?: string;
  at?: string;
}

interface ExpenseClaim {
  id: string;
  title: string;
  category: string;
  amount: number;
  currency?: string;
  expenseDate: string;
  description?: string;
  billUrl?: string;
  status: string;
  currentLevel?: number;
  approvals?: ExpenseApproval[];
  employee?: {
    id: string;
    firstName: string;
    lastName: string;
    employeeCode?: string;
    department?: { name?: string; branch?: { name?: string } };
  };
}

// ----- Constants -----

const CATEGORIES = ["TRAVEL", "FOOD", "TELEPHONE", "OTHER"] as const;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const LEVEL_NAMES: Record<number, string> = {
  1: "HR",
  2: "Accounts",
  3: "Branch Manager",
  4: "Management",
};

const STATUS_OPTIONS = [
  "PENDING", "HR_APPROVED", "ACCOUNTS_APPROVED", "BRANCH_APPROVED", "APPROVED", "REIMBURSED", "REJECTED",
];

// Status chip tones — REJECTED red, REIMBURSED/APPROVED green, in-flight shades.
function statusTone(status: string): string {
  switch (status) {
    case "REJECTED":
      return "danger";
    case "REIMBURSED":
    case "APPROVED":
      return "success";
    case "BRANCH_APPROVED":
      return "warning";
    case "ACCOUNTS_APPROVED":
      return "violet";
    case "HR_APPROVED":
      return "info";
    case "PENDING":
    default:
      return "warning";
  }
}

function actionTone(action: string): string {
  switch (action) {
    case "APPROVED":
      return "success";
    case "REJECTED":
      return "danger";
    case "SKIPPED":
    default:
      return "neutral";
  }
}

const prettyStatus = (s: string) => s.replace(/_/g, " ");
const prettyCategory = (c: string) => c.charAt(0) + c.slice(1).toLowerCase();
const fmtDate = (d?: string) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

export default function ExpensesPage() {
  const queryClient = useQueryClient();
  const { activeRole, user } = useViewMode();
  const { selectedBranchId, selectedBranchName } = useBranchStore();
  const { format } = useCurrency();

  const isAdminRole = ["HR_HEAD", "OWNER", "SUPER_ADMIN", "MANAGER"].includes(activeRole || "");
  const canReimburse = ["OWNER", "SUPER_ADMIN"].includes(activeRole || "");

  const now = new Date();
  const [activeTab, setActiveTab] = useState("my");

  // ----- Branch filter (admin tab) — defaults to the global branch selector -----
  const [branchId, setBranchId] = useState<string>(selectedBranchId || "all");
  const { data: branches } = useQuery({
    queryKey: ["branches"],
    queryFn: () => organizationApi.getBranches(),
    staleTime: 5 * 60 * 1000,
  });

  // ----- Filters (admin tab) -----
  const [filterMonth, setFilterMonth] = useState(String(now.getMonth() + 1));
  const [filterYear, setFilterYear] = useState(String(now.getFullYear()));
  const [filterStatus, setFilterStatus] = useState("all");

  // ----- Claim form state -----
  const [form, setForm] = useState({
    title: "",
    category: "TRAVEL" as (typeof CATEGORIES)[number],
    amount: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    description: "",
  });
  const [billFile, setBillFile] = useState<File | null>(null);

  // ----- Expanded rows (approval timeline) -----
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // ----- Pending tab actions -----
  const [actionComments, setActionComments] = useState<Record<string, string>>({});

  // ===== Queries =====

  const { data: myClaims, isLoading: myLoading } = useQuery({
    queryKey: ["expenses", "my"],
    queryFn: async () => {
      const res = await api.get("/expenses/my");
      return res.data as ExpenseClaim[];
    },
  });

  const { data: pendingClaims, isLoading: pendingLoading } = useQuery({
    queryKey: ["expenses", "pending"],
    queryFn: async () => {
      const res = await api.get("/expenses/pending");
      return res.data as ExpenseClaim[];
    },
  });

  const adminFilters = useMemo(() => {
    const params: Record<string, string | number> = {
      month: parseInt(filterMonth, 10),
      year: parseInt(filterYear, 10),
    };
    if (filterStatus !== "all") params.status = filterStatus;
    if (branchId !== "all") params.branchId = branchId;
    return params;
  }, [filterMonth, filterYear, filterStatus, branchId]);

  const { data: allClaims, isLoading: allLoading } = useQuery({
    queryKey: ["expenses", "all", adminFilters],
    queryFn: async () => {
      const res = await api.get("/expenses", { params: adminFilters });
      return res.data as ExpenseClaim[];
    },
    enabled: isAdminRole,
  });

  // ===== Mutations =====

  const createMutation = useMutation({
    mutationFn: async () => {
      let billUrl: string | undefined = undefined;
      if (billFile) {
        const fd = new FormData();
        fd.append("file", billFile);
        const up = await api.post("/expenses/upload", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        billUrl = up.data?.url;
      }
      const res = await api.post("/expenses", {
        title: form.title.trim(),
        category: form.category,
        amount: parseFloat(form.amount),
        expenseDate: new Date(form.expenseDate).toISOString(),
        description: form.description.trim() || undefined,
        billUrl,
      });
      return res.data;
    },
    onSuccess: () => {
      setForm({ title: "", category: "TRAVEL", amount: "", expenseDate: new Date().toISOString().slice(0, 10), description: "" });
      setBillFile(null);
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
    },
    onError: (err: any) => {
      alert(err.response?.data?.message || "Failed to submit expense claim.");
    },
  });

  const approveMutation = useMutation({
    mutationFn: ({ id, comment }: { id: string; comment?: string }) =>
      api.post(`/expenses/${id}/approve`, { comment: comment || undefined }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to approve claim."),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, comment }: { id: string; comment?: string }) =>
      api.post(`/expenses/${id}/reject`, { comment: comment || "" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to reject claim."),
  });

  const reimburseMutation = useMutation({
    mutationFn: (id: string) => api.post(`/expenses/${id}/reimburse`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to mark as reimbursed."),
  });

  // ===== Derived (summary chips for admin tab, computed from the fetched list) =====

  const summary = useMemo(() => {
    const claims = allClaims || [];
    let totalClaimed = 0;
    let totalReimbursed = 0;
    let pendingCount = 0;
    let approvedCount = 0;
    for (const c of claims) {
      totalClaimed += Number(c.amount || 0);
      if (c.status === "REIMBURSED") totalReimbursed += Number(c.amount || 0);
      if (c.status === "APPROVED" || c.status === "REIMBURSED") approvedCount += 1;
      if (!["APPROVED", "REIMBURSED", "REJECTED"].includes(c.status)) pendingCount += 1;
    }
    return { totalClaimed, totalReimbursed, pendingCount, approvedCount };
  }, [allClaims]);

  // ----- Chart data (admin tab, computed from the fetched claims) -----
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of allClaims || []) {
      const label = prettyCategory(c.category);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
  }, [allClaims]);

  const statusMix = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of allClaims || []) {
      const label = prettyStatus(c.status);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
  }, [allClaims]);

  const yearOptions = Array.from({ length: 5 }, (_, i) => now.getFullYear() - 2 + i);

  // ----- Shared cell renderers -----

  const renderCategoryBadge = (c: string) => (
    <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 font-semibold">
      {prettyCategory(c)}
    </Badge>
  );

  const renderStatusBadge = (s: string) => (
    <StatusChip tone={statusTone(s)}>{prettyStatus(s)}</StatusChip>
  );

  const renderTimeline = (claim: ExpenseClaim) => {
    const approvals = claim.approvals || [];
    return (
      <tr key={`${claim.id}-timeline`}>
        <td colSpan={7} className="border-b border-slate-100 bg-slate-50/70 px-3 py-2.5 text-slate-700 border-l-2 border-l-indigo-400/40">
          <div className="py-2 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Approval trail — current level {claim.currentLevel ?? "-"} ({LEVEL_NAMES[claim.currentLevel ?? 0] || "—"})
            </p>
            {approvals.length === 0 ? (
              <p className="text-xs text-slate-500">No approval actions recorded yet.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {approvals.map((a, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 text-xs">
                    <StatusChip tone={actionTone(a.action)}>
                      {a.action}
                    </StatusChip>
                    <span className="font-semibold text-slate-700">
                      {a.levelName || LEVEL_NAMES[a.level] || `Level ${a.level}`}
                    </span>
                    {a.approverName && <span className="text-slate-500">by {a.approverName}</span>}
                    {a.at && <span className="text-slate-400">{fmtDate(a.at)}</span>}
                    {a.comment && <span className="text-slate-600 italic">&ldquo;{a.comment}&rdquo;</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
      {/* HEADER */}
      <PageHeader
        icon={Receipt}
        title="Expense Management"
        description="Submit expense claims with bills, track multi-level approvals, and monitor reimbursements."
      />

      {/* OCR Assistant cross-link: receipt scanning preview (v3.9.6) */}
      <ComingSoonStrip
        title="OCR receipt scanning"
        description="Snap a receipt — vendor, amount, date and GST breakup auto-fill your claim. Preview the extraction flow in the OCR Assistant."
        href="/workspace/ocr"
        hrefLabel="Open OCR Assistant"
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-slate-100 p-1 rounded-xl flex-wrap h-auto">
          <TabsTrigger value="my" className="rounded-lg text-sm font-medium">
            <Wallet className="w-4 h-4 mr-2" /> My Expenses
          </TabsTrigger>
          {/* v3.31.0 — the approvals queue is an approver view: management
              roles always see it; a plain employee only gets it when they
              are an actual approver (custom approval chain / granted level),
              i.e. when the queue is non-empty. */}
          {(isAdminRole || (pendingClaims?.length ?? 0) > 0) && (
          <TabsTrigger value="pending" className="rounded-lg text-sm font-medium">
            <Clock className="w-4 h-4 mr-2" /> Pending Approvals
            {(pendingClaims?.length ?? 0) > 0 && (
              <Badge className="ml-2 bg-primary text-primary-foreground px-1.5 py-0 text-[10px]">
                {pendingClaims?.length}
              </Badge>
            )}
          </TabsTrigger>
          )}
          {isAdminRole && (
            <TabsTrigger value="all" className="rounded-lg text-sm font-medium">
              <IndianRupee className="w-4 h-4 mr-2" /> All Claims
            </TabsTrigger>
          )}
        </TabsList>

        {/* ==================== TAB 1: MY EXPENSES ==================== */}
        <TabsContent value="my" className="space-y-6 pt-4">
          {/* Claim form */}
          <Card className="bg-white border-slate-200">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-primary" /> New Expense Claim
              </CardTitle>
              <CardDescription>
                Claims go through HR → Accounts → Branch Manager → Management approval, then are reimbursed.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!form.title.trim() || !form.amount || !form.expenseDate) {
                    alert("Title, amount and expense date are required.");
                    return;
                  }
                  createMutation.mutate();
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-1.5 lg:col-span-2">
                    <label className="text-xs font-semibold text-slate-600">Title *</label>
                    <Input
                      placeholder="e.g. Client site visit — Mumbai"
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600">Category *</label>
                    <Select
                      value={form.category}
                      onValueChange={(val) => setForm({ ...form, category: (val || "TRAVEL") as (typeof CATEGORIES)[number] })}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Category" />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>{prettyCategory(c)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600">Amount *</label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="e.g. 2500"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600">Expense Date *</label>
                    <Input
                      type="date"
                      value={form.expenseDate}
                      onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5 lg:col-span-2">
                    <label className="text-xs font-semibold text-slate-600">Description</label>
                    <Input
                      placeholder="Optional details (purpose, mode of travel, etc.)"
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600">Bill / Receipt (optional)</label>
                    <Input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                    />
                    {billFile && (
                      <p className="text-[11px] text-slate-400 truncate">{billFile.name}</p>
                    )}
                  </div>
                </div>
                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button type="submit" className={btn.primary} disabled={createMutation.isPending}>
                    {createMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting…
                      </>
                    ) : (
                      "Submit Claim"
                    )}
                  </button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* My claims list */}
          <Card className="bg-white border-slate-200">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-lg font-bold text-slate-900">My Claims</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {myLoading ? (
                <div className="py-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
              ) : !myClaims || myClaims.length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="No expense claims yet"
                  description="Submit your first claim using the form above — attach a bill for faster approval."
                />
              ) : (
                <DataTableShell>
                  <thead>
                    <tr>
                      <th className={`${th} w-8`}></th>
                      <th className={th}>Title</th>
                      <th className={th}>Category</th>
                      <th className={`${th} text-right`}>Amount</th>
                      <th className={th}>Date</th>
                      <th className={th}>Status</th>
                      <th className={th}>Bill</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myClaims.map((claim) => (
                      <Fragment key={claim.id}>
                        <tr
                          className="cursor-pointer transition-colors hover:bg-slate-50/70"
                          onClick={() => setExpandedId(expandedId === claim.id ? null : claim.id)}
                        >
                          <td className={td}>
                            {expandedId === claim.id ? (
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400" />
                            )}
                          </td>
                          <td className={td}>
                            <p className="font-semibold text-slate-800">{claim.title}</p>
                            {claim.description && (
                              <p className="text-xs text-slate-500 truncate max-w-[240px]">{claim.description}</p>
                            )}
                          </td>
                          <td className={td}>{renderCategoryBadge(claim.category)}</td>
                          <td className={`${td} text-right font-bold text-slate-800 tabular-nums`}>
                            {format(claim.amount, { decimals: 2 })}
                          </td>
                          <td className={`${td} text-slate-600 whitespace-nowrap`}>{fmtDate(claim.expenseDate)}</td>
                          <td className={td}>{renderStatusBadge(claim.status)}</td>
                          <td className={td}>
                            {claim.billUrl ? (
                              <a
                                href={claim.billUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center text-xs font-semibold text-indigo-600 hover:underline"
                              >
                                View <ExternalLink className="w-3 h-3 ml-1" />
                              </a>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                        {expandedId === claim.id && renderTimeline(claim)}
                      </Fragment>
                    ))}
                  </tbody>
                </DataTableShell>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ==================== TAB 2: PENDING APPROVALS ==================== */}
        <TabsContent value="pending" className="space-y-6 pt-4">
          <Card className="bg-white border-slate-200">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-lg font-bold text-slate-900">Claims Awaiting Your Approval</CardTitle>
              <CardDescription>Claims currently parked at your approval level.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {pendingLoading ? (
                <div className="py-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
              ) : !pendingClaims || pendingClaims.length === 0 ? (
                <EmptyState
                  icon={Check}
                  title="Nothing to approve"
                  description="No expense claims are waiting at your approval level right now."
                />
              ) : (
                <DataTableShell>
                  <thead>
                    <tr>
                      <th className={th}>Claimant</th>
                      <th className={th}>Category</th>
                      <th className={th}>Title</th>
                      <th className={`${th} text-right`}>Amount</th>
                      <th className={th}>Date</th>
                      <th className={th}>Bill</th>
                      <th className={`${th} min-w-[280px]`}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingClaims.map((claim) => {
                      const emp = claim.employee;
                      return (
                        <tr key={claim.id} className="transition-colors hover:bg-slate-50/70">
                          <td className={td}>
                            <p className="font-semibold text-slate-800">
                              {emp ? `${emp.firstName} ${emp.lastName}` : "Employee"}
                            </p>
                            <p className="text-xs text-slate-500">
                              {emp?.employeeCode || ""}
                              {emp?.department?.name ? ` · ${emp.department.name}` : ""}
                              {emp?.department?.branch?.name ? ` · ${emp.department.branch.name}` : ""}
                            </p>
                          </td>
                          <td className={td}>{renderCategoryBadge(claim.category)}</td>
                          <td className={td}>
                            <p className="font-medium text-slate-800">{claim.title}</p>
                            {claim.description && (
                              <p className="text-xs text-slate-500 truncate max-w-[220px]">{claim.description}</p>
                            )}
                          </td>
                          <td className={`${td} text-right font-bold text-slate-800 tabular-nums`}>
                            {format(claim.amount, { decimals: 2 })}
                          </td>
                          <td className={`${td} text-slate-600 whitespace-nowrap`}>{fmtDate(claim.expenseDate)}</td>
                          <td className={td}>
                            {claim.billUrl ? (
                              <a
                                href={claim.billUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center text-xs font-semibold text-indigo-600 hover:underline"
                              >
                                Bill <ExternalLink className="w-3 h-3 ml-1" />
                              </a>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className={td} onClick={(e) => e.stopPropagation()}>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <Input
                                placeholder="Comment (optional)"
                                className="h-8 text-xs"
                                value={actionComments[claim.id] || ""}
                                onChange={(e) =>
                                  setActionComments((prev) => ({ ...prev, [claim.id]: e.target.value }))
                                }
                              />
                              {(claim as any).employeeId === (user as any)?.id ? (
                                <p className="text-[11px] text-amber-600" title="Self-approval is not allowed: your own claim goes to the next approval level (higher authority) for approval or rejection with a reason.">
                                  Escalated — your higher authority will approve/reject this claim.
                                </p>
                              ) : (
                              <div className="flex gap-2">
                                <button
                                  className={btn.success}
                                  disabled={approveMutation.isPending}
                                  onClick={() =>
                                    approveMutation.mutate({ id: claim.id, comment: actionComments[claim.id] })
                                  }
                                >
                                  <Check className="h-3.5 w-3.5" /> Approve
                                </button>
                                <button
                                  className={btn.danger}
                                  disabled={rejectMutation.isPending || !(actionComments[claim.id] || "").trim()}
                                  title="A rejection reason (comment) is required"
                                  onClick={() =>
                                    rejectMutation.mutate({ id: claim.id, comment: (actionComments[claim.id] || "").trim() })
                                  }
                                >
                                  <X className="h-3.5 w-3.5" /> Reject
                                </button>
                              </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTableShell>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ==================== TAB 3: ALL CLAIMS (ADMIN) ==================== */}
        {isAdminRole && (
          <TabsContent value="all" className="space-y-6 pt-4">
            {/* Summary stat cards */}
            <div className={statsGrid}>
              <StatCard label="Submitted Claims" value={allClaims?.length ?? 0} icon={Receipt} tone="indigo" hint="In the selected month" />
              <StatCard label="Approved" value={summary.approvedCount} icon={CheckCircle2} tone="emerald" hint="Approved or reimbursed" />
              <StatCard label="Pending Claims" value={summary.pendingCount} icon={Clock} tone="amber" hint="Awaiting approval" />
              <StatCard
                label="Total Amount"
                value={format(summary.totalClaimed)}
                icon={IndianRupee}
                tone="violet"
                hint={`${format(summary.totalReimbursed)} reimbursed`}
              />
            </div>

            {/* Chart row — computed from the loaded claims */}
            {(categoryCounts.length > 0 || statusMix.length > 0) && (
              <div className={twoCol}>
                <SectionCard
                  title="Claims by Category"
                  subtitle="Where expense spend is claimed most"
                  icon={Receipt}
                >
                  <HBars data={categoryCounts} />
                </SectionCard>
                <SectionCard
                  title="Status Mix"
                  subtitle="Claim statuses for the selected period"
                  icon={PieChart}
                >
                  <DonutChart
                    data={statusMix}
                    centerValue={allClaims?.length ?? 0}
                    centerLabel="claims"
                  />
                </SectionCard>
              </div>
            )}

            {/* Filters */}
            <Card className="bg-white border-slate-200">
              <CardContent className="pt-5 pb-5 px-5 flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">Month</label>
                  <Select value={filterMonth} onValueChange={(val) => setFilterMonth(val || "1")}>
                    <SelectTrigger className="w-[140px]">
                      <SelectValue placeholder="Month" />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTHS.map((m, i) => (
                        <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">Year</label>
                  <Select value={filterYear} onValueChange={(val) => setFilterYear(val || String(now.getFullYear()))}>
                    <SelectTrigger className="w-[110px]">
                      <SelectValue placeholder="Year" />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((y) => (
                        <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">Status</label>
                  <Select value={filterStatus} onValueChange={(val) => setFilterStatus(val || "all")}>
                    <SelectTrigger className="w-[190px]">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All statuses</SelectItem>
                      {STATUS_OPTIONS.map((s) => (
                        <SelectItem key={s} value={s}>{prettyStatus(s)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">Branch</label>
                  <Select value={branchId} onValueChange={(val) => setBranchId(val || "all")}>
                    <SelectTrigger className="w-[180px]">
                      <SelectValue placeholder="Branch" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Branches</SelectItem>
                      {(branches || []).map((b: any) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>

            {/* Claims table */}
            <Card className="bg-white border-slate-200">
              <CardContent className="p-0">
                {allLoading ? (
                  <div className="py-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
                ) : !allClaims || allClaims.length === 0 ? (
                  <EmptyState
                    icon={Receipt}
                    title="No claims found"
                    description="No expense claims match the selected month / filters."
                  />
                ) : (
                  <DataTableShell>
                    <thead>
                      <tr>
                        <th className={`${th} w-8`}></th>
                        <th className={th}>Employee</th>
                        <th className={th}>Category</th>
                        <th className={th}>Title</th>
                        <th className={`${th} text-right`}>Amount</th>
                        <th className={th}>Date</th>
                        <th className={th}>Status</th>
                        <th className={th}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allClaims.map((claim) => {
                        const emp = claim.employee;
                        return (
                          <Fragment key={claim.id}>
                            <tr
                              className="cursor-pointer transition-colors hover:bg-slate-50/70"
                              onClick={() => setExpandedId(expandedId === claim.id ? null : claim.id)}
                            >
                              <td className={td}>
                                {expandedId === claim.id ? (
                                  <ChevronDown className="w-4 h-4 text-slate-400" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-slate-400" />
                                )}
                              </td>
                              <td className={td}>
                                <p className="font-semibold text-slate-800">
                                  {emp ? `${emp.firstName} ${emp.lastName}` : "Employee"}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {emp?.employeeCode || ""}
                                  {emp?.department?.branch?.name ? ` · ${emp.department.branch.name}` : ""}
                                </p>
                              </td>
                              <td className={td}>{renderCategoryBadge(claim.category)}</td>
                              <td className={td}>
                                <p className="font-medium text-slate-800">{claim.title}</p>
                                {claim.billUrl && (
                                  <a
                                    href={claim.billUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-xs text-indigo-600 hover:underline inline-flex items-center"
                                  >
                                    Bill <ExternalLink className="w-3 h-3 ml-0.5" />
                                  </a>
                                )}
                              </td>
                              <td className={`${td} text-right font-bold text-slate-800 tabular-nums`}>
                                {format(claim.amount, { decimals: 2 })}
                              </td>
                              <td className={`${td} text-slate-600 whitespace-nowrap`}>{fmtDate(claim.expenseDate)}</td>
                              <td className={td}>{renderStatusBadge(claim.status)}</td>
                              <td className={td}>
                                {canReimburse && claim.status === "APPROVED" && (
                                  <button
                                    className={btn.primary}
                                    disabled={reimburseMutation.isPending}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      reimburseMutation.mutate(claim.id);
                                    }}
                                  >
                                    <IndianRupee className="h-3.5 w-3.5" /> Mark Reimbursed
                                  </button>
                                )}
                              </td>
                            </tr>
                            {expandedId === claim.id && renderTimeline(claim)}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </DataTableShell>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
