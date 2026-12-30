"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Inbox,
  LifeBuoy,
  Loader2,
  MessageSquarePlus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import api from "@/lib/api";
import { useViewMode } from "@/context/ViewModeContext";
import { useToast } from "@/components/ToastProvider";
import {
  PRIMARY_ACTION_BTN,
  SECONDARY_ACTION_BTN,
  TAB_BAR_CONTAINER,
  TAB_ITEM_ACTIVE,
  TAB_ITEM_BASE,
  TAB_ITEM_IDLE,
} from "@/lib/ui-styles";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/kit";

interface SupportTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  category: "HR" | "IT" | "PAYROLL" | "FACILITIES" | "GENERAL" | string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT" | string;
  description: string | null;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED" | string;
  slaDueDate?: string | null;
  isOverdue?: boolean;
  createdAt: string;
  updatedAt: string;
  creator?: {
    name: string;
    email?: string | null;
    employeeCode?: string | null;
    department?: string | null;
  } | null;
}

interface TicketStats {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  closed: number;
  overdueSla: number;
}

const CATEGORIES = ["HR", "IT", "PAYROLL", "FACILITIES", "GENERAL"] as const;
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
const STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;

function priorityBadgeClass(priority: string) {
  switch (priority) {
    case "URGENT":
      return "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30";
    case "HIGH":
      return "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30";
    case "MEDIUM":
      return "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

function statusBadgeClass(status: string) {
  switch (status) {
    case "RESOLVED":
    case "CLOSED":
      return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
    case "IN_PROGRESS":
      return "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30";
    default:
      return "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30";
  }
}

export default function SupportPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useViewMode();

  const roleStr = String(user?.role || "").toUpperCase();
  const extraRoles: string[] = Array.isArray(user?.extraRoles) ? user.extraRoles.map((r: string) => String(r).toUpperCase()) : [];
  const isSupportAdmin = ["SUPER_ADMIN", "OWNER", "HR_HEAD", "ADMIN"].some(
    (r) => roleStr === r || extraRoles.includes(r),
  );

  const [tab, setTab] = useState<"my" | "queue">(isSupportAdmin ? "queue" : "my");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Create Ticket modal
  const [newOpen, setNewOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>("HR");
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [description, setDescription] = useState("");

  // Manage / Resolve Ticket modal (Admin/HR)
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [nextStatus, setNextStatus] = useState<string>("IN_PROGRESS");
  const [resolutionNotes, setResolutionNotes] = useState("");

  const myTicketsQ = useQuery<SupportTicket[]>({
    queryKey: ["supportMyTickets"],
    queryFn: async () => (await api.get("/support/my-tickets")).data,
  });

  const allTicketsQ = useQuery<SupportTicket[]>({
    queryKey: ["supportAllTickets"],
    queryFn: async () => (await api.get("/support/tickets")).data,
    enabled: isSupportAdmin,
  });

  const statsQ = useQuery<TicketStats>({
    queryKey: ["supportTicketStats"],
    queryFn: async () => (await api.get("/support/stats")).data,
    enabled: isSupportAdmin,
  });

  const createM = useMutation({
    mutationFn: async () =>
      (
        await api.post("/support/tickets", {
          title: title.trim(),
          category,
          priority,
          description: description.trim(),
        })
      ).data,
    onSuccess: () => {
      toast({ title: "Support ticket submitted", variant: "success" });
      setNewOpen(false);
      setTitle("");
      setCategory("HR");
      setPriority("MEDIUM");
      setDescription("");
      setTab("my");
      void qc.invalidateQueries({ queryKey: ["supportMyTickets"] });
      void qc.invalidateQueries({ queryKey: ["supportAllTickets"] });
      void qc.invalidateQueries({ queryKey: ["supportTicketStats"] });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to submit ticket",
        variant: "error",
      }),
  });

  const updateM = useMutation({
    mutationFn: async () => {
      if (!activeTicket) return;
      return (
        await api.patch(`/support/tickets/${activeTicket.id}/status`, {
          status: nextStatus,
          ...(resolutionNotes.trim() ? { resolutionNotes: resolutionNotes.trim() } : {}),
        })
      ).data;
    },
    onSuccess: () => {
      toast({ title: "Ticket status updated", variant: "success" });
      setActiveTicket(null);
      setResolutionNotes("");
      void qc.invalidateQueries({ queryKey: ["supportMyTickets"] });
      void qc.invalidateQueries({ queryKey: ["supportAllTickets"] });
      void qc.invalidateQueries({ queryKey: ["supportTicketStats"] });
    },
    onError: (err: any) =>
      toast({
        title: err?.response?.data?.message || "Failed to update ticket status",
        variant: "error",
      }),
  });

  const list = tab === "queue" && isSupportAdmin ? allTicketsQ.data || [] : myTicketsQ.data || [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((t) => {
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.ticketNumber.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.creator?.name || "").toLowerCase().includes(q)
      );
    });
  }, [list, search, statusFilter]);

  const loading = tab === "queue" ? allTicketsQ.isLoading : myTicketsQ.isLoading;
  const stats = statsQ.data;

  const openManage = (t: SupportTicket) => {
    setActiveTicket(t);
    setNextStatus(t.status === "OPEN" ? "IN_PROGRESS" : t.status);
    setResolutionNotes("");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          icon={LifeBuoy}
          title="Employee Helpdesk"
          description="Submit HR, IT, payroll, or facilities tickets with live SLA tracking and resolution updates."
        />
        <div className="flex flex-wrap items-center gap-2">
          <a href="/workspace/profile#sessions" className={SECONDARY_ACTION_BTN}>
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            Security Settings
          </a>
          <button type="button" onClick={() => setNewOpen(true)} className={PRIMARY_ACTION_BTN}>
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New Ticket
          </button>
        </div>
      </div>

      {/* SLA Metrics Row (Admin / HR) */}
      {isSupportAdmin && stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total", value: stats.total, color: "text-foreground" },
            { label: "Open", value: stats.open, color: "text-amber-600 dark:text-amber-400" },
            { label: "In Progress", value: stats.inProgress, color: "text-indigo-600 dark:text-indigo-400" },
            { label: "Resolved", value: stats.resolved, color: "text-emerald-600 dark:text-emerald-400" },
            { label: "Closed", value: stats.closed, color: "text-muted-foreground" },
            { label: "Overdue SLA", value: stats.overdueSla, color: stats.overdueSla > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400" },
          ].map((k) => (
            <Card key={k.label} className="border-border bg-card">
              <CardContent className="p-3.5">
                <p className="text-[11px] font-medium text-muted-foreground">{k.label}</p>
                <p className={`mt-1 text-2xl font-bold tabular-nums ${k.color}`}>{k.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Tabs & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className={`${TAB_BAR_CONTAINER} sm:w-fit`}>
          <button
            type="button"
            onClick={() => setTab("my")}
            className={`${TAB_ITEM_BASE} ${tab === "my" ? TAB_ITEM_ACTIVE : TAB_ITEM_IDLE} gap-1.5`}
          >
            <Ticket className="h-3.5 w-3.5" />
            My Tickets ({myTicketsQ.data?.length ?? 0})
          </button>
          {isSupportAdmin && (
            <button
              type="button"
              onClick={() => setTab("queue")}
              className={`${TAB_ITEM_BASE} ${tab === "queue" ? TAB_ITEM_ACTIVE : TAB_ITEM_IDLE} gap-1.5`}
            >
              <Inbox className="h-3.5 w-3.5" />
              Company Queue ({allTicketsQ.data?.length ?? 0})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64 sm:flex-initial">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search ticket, subject, employee..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground"
          >
            <option value="ALL">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ticket List */}
      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading tickets...
        </div>
      ) : filtered.length === 0 ? (
        <Card className="border-dashed border-border bg-card">
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <HelpCircle className="h-10 w-10 text-muted-foreground/50" />
            <h3 className="mt-3 text-sm font-semibold text-foreground">No support tickets found</h3>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              {tab === "my"
                ? "Need help with payroll, attendance, IT access, or policies? Create your first ticket and track it right here."
                : "No company tickets match the current filter."}
            </p>
            <button type="button" onClick={() => setNewOpen(true)} className={`${PRIMARY_ACTION_BTN} mt-4`}>
              <MessageSquarePlus className="h-3.5 w-3.5" /> Submit a Ticket
            </button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((t) => (
            <Card key={t.id} className="border-border bg-card transition-shadow hover:shadow-sm">
              <CardHeader className="pb-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                        {t.ticketNumber}
                      </span>
                      <Badge variant="outline" className="text-[10px] font-semibold">
                        {t.category}
                      </Badge>
                      <Badge variant="outline" className={`text-[10px] font-semibold ${priorityBadgeClass(t.priority)}`}>
                        {t.priority}
                      </Badge>
                      <Badge variant="outline" className={`text-[10px] font-semibold ${statusBadgeClass(t.status)}`}>
                        {t.status.replace("_", " ")}
                      </Badge>
                      {t.isOverdue && (
                        <Badge variant="outline" className="border-rose-500/40 bg-rose-500/10 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="mr-1 h-3 w-3" /> SLA Overdue
                        </Badge>
                      )}
                    </div>
                    <CardTitle className="text-sm font-semibold text-foreground">{t.subject}</CardTitle>
                    {t.creator && tab === "queue" && (
                      <CardDescription className="text-xs">
                        {t.creator.name}
                        {t.creator.employeeCode ? ` (${t.creator.employeeCode})` : ""}
                        {t.creator.department ? ` · ${t.creator.department}` : ""}
                      </CardDescription>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      {t.slaDueDate
                        ? `SLA ${new Date(t.slaDueDate).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                        : new Date(t.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </span>
                    {isSupportAdmin && (
                      <button type="button" onClick={() => openManage(t)} className={SECONDARY_ACTION_BTN}>
                        <Sparkles className="h-3.5 w-3.5 text-primary" /> Manage
                      </button>
                    )}
                  </div>
                </div>
              </CardHeader>
              {t.description && (
                <CardContent className="pt-0">
                  <p className="whitespace-pre-wrap rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-foreground/90">
                    {t.description}
                  </p>
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* New Ticket Dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-lg border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessageSquarePlus className="h-4 w-4 text-primary" />
              Submit Support Ticket
            </DialogTitle>
            <DialogDescription className="text-xs">
              Tickets are automatically assigned an SLA target (Urgent: 4h, High: 24h, Medium: 48h, Low: 72h).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-foreground">Subject *</span>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                placeholder="e.g. Incorrect HRA deduction on December payslip"
                className="h-9 text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-foreground">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-foreground">Priority</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-foreground">Details *</span>
              <textarea
                rows={4}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the issue, the page or month affected, and any steps to reproduce."
                className="w-full rounded-lg border border-border bg-background p-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
          </div>
          <DialogFooter className="gap-2">
            <button type="button" onClick={() => setNewOpen(false)} className={SECONDARY_ACTION_BTN}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!title.trim() || !description.trim() || createM.isPending}
              onClick={() => createM.mutate()}
              className={PRIMARY_ACTION_BTN}
            >
              {createM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Submit Ticket
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Ticket Dialog (Admin / HR) */}
      <Dialog open={!!activeTicket} onOpenChange={(open) => !open && setActiveTicket(null)}>
        <DialogContent className="max-w-lg border-border bg-card">
          <DialogHeader>
            <DialogTitle className="text-base">
              Manage {activeTicket?.ticketNumber}
            </DialogTitle>
            <DialogDescription className="text-xs">{activeTicket?.subject}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-foreground">Update Status</span>
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value)}
                className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-foreground">Resolution / Progress Note</span>
              <textarea
                rows={4}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Optional note appended to the ticket description for the employee."
                className="w-full rounded-lg border border-border bg-background p-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
          </div>
          <DialogFooter className="gap-2">
            <button type="button" onClick={() => setActiveTicket(null)} className={SECONDARY_ACTION_BTN}>
              Cancel
            </button>
            <button
              type="button"
              disabled={updateM.isPending}
              onClick={() => updateM.mutate()}
              className={PRIMARY_ACTION_BTN}
            >
              {updateM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Save Update
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
