"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  BadgeCheck,
  XCircle,
  Clock,
  Search,
  Loader2,
  Check,
  X,
  ExternalLink,
} from "lucide-react";
import {
  PageHeader,
  StatusChip,
  SectionCard,
  DataTableShell,
  th,
  td,
  btn,
} from "@/components/ui/kit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { credentialsApi, credentialTypeLabels, CredentialRow } from "@/lib/api/credentials";
import { useToast } from "@/components/ToastProvider";

const fmtDate = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const statusChip = (s: string) => {
  switch (s) {
    case "VERIFIED":
      return <StatusChip tone="success">Verified</StatusChip>;
    case "REJECTED":
      return <StatusChip tone="danger">Rejected</StatusChip>;
    default:
      return <StatusChip tone="warning">Pending</StatusChip>;
  }
};

export default function CompanyCredentialsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Filters — sent straight to GET /credentials/company
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  // Reject dialog state
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<CredentialRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["companyCredentials", status, type, query],
    queryFn: () =>
      credentialsApi.getCompanyCredentials({
        verificationStatus: status || undefined,
        credentialType: type || undefined,
        search: query || undefined,
      }),
    onError: (e: any) =>
      toast(e?.response?.data?.message || "Could not load company credentials", "error"),
  });

  const verifyMutation = useMutation({
    mutationFn: ({ id, verdict, reason }: { id: string; verdict: "VERIFIED" | "REJECTED"; reason?: string }) =>
      credentialsApi.verifyCredential(id, { status: verdict, rejectionReason: reason }),
    onSuccess: (_res, vars) => {
      toast(
        vars.verdict === "VERIFIED"
          ? "Credential marked as verified."
          : "Credential rejected — the employee can re-upload.",
        "success"
      );
      queryClient.invalidateQueries({ queryKey: ["companyCredentials"] });
      queryClient.invalidateQueries({ queryKey: ["credentialsComplianceDashboard"] });
      setRejectOpen(false);
      setRejectTarget(null);
      setRejectReason("");
    },
    onError: (e: any) =>
      toast(e?.response?.data?.message || "Verification action failed", "error"),
  });

  const rows: CredentialRow[] = Array.isArray(data) ? data : [];

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        icon={ShieldCheck}
        title="Company Credential Register"
        description="Every professional credential on file — verify, reject and track expiry across all branches."
        badge={
          <a
            href="/workspace/credentials/compliance-dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Compliance Dashboard
          </a>
        }
      />

      {/* FILTER BAR */}
      <SectionCard title="Filters" icon={Search}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Verification status</label>
            <select
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="VERIFIED">Verified</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Credential type</label>
            <select
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">All types</option>
              {Object.entries(credentialTypeLabels).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Search</label>
            <div className="flex gap-2">
              <input
                className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm"
                placeholder="Name, reg. number, authority…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && setQuery(search.trim())}
              />
              <button className={btn.outline} onClick={() => setQuery(search.trim())}>
                <Search className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* CREDENTIAL TABLE */}
      <SectionCard
        title={`Credentials (${rows.length})`}
        subtitle="Verify authentic documents (PATCH /credentials/:id/verify) or reject with a reason."
        icon={ShieldCheck}
        bodyClassName="p-0"
      >
        {isLoading ? (
          <div className="flex justify-center items-center h-40 text-indigo-500">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : error ? (
          <div className="p-6 text-center text-rose-600">Failed to load credentials.</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            No credentials match the current filters.
          </div>
        ) : (
          <DataTableShell>
            <thead>
              <tr>
                <th className={th}>Employee</th>
                <th className={th}>Credential</th>
                <th className={th}>Type</th>
                <th className={th}>Reg. Number</th>
                <th className={th}>Issuing Authority</th>
                <th className={th}>Expiry</th>
                <th className={th}>Status</th>
                <th className={`${th} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className={td}>
                    <Link
                      href={`/workspace/employees/${c.employee?.id}`}
                      className="font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {c.employee?.firstName} {c.employee?.lastName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {c.employee?.employeeCode || ""}
                      {c.employee?.department?.name ? ` · ${c.employee.department.name}` : ""}
                    </span>
                  </td>
                  <td className={`${td} text-xs font-medium text-slate-800`}>{c.title}</td>
                  <td className={`${td} text-xs`}>
                    {credentialTypeLabels[c.credentialType] || c.credentialType.replace(/_/g, " ")}
                  </td>
                  <td className={`${td} text-xs font-mono`}>{c.registrationNumber || "—"}</td>
                  <td className={`${td} text-xs`}>{c.issuingAuthority || "—"}</td>
                  <td className={`${td} text-xs whitespace-nowrap`}>
                    {c.doesNotExpire ? <span className="text-emerald-600">Never expires</span> : fmtDate(c.expiryDate)}
                  </td>
                  <td className={td}>
                    {statusChip(c.verificationStatus)}
                    {c.rejectionReason && (
                      <span className="block text-[11px] text-rose-600 mt-0.5 max-w-[140px] truncate" title={c.rejectionReason}>
                        {c.rejectionReason}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right`}>
                    <div className="inline-flex items-center gap-1.5">
                      {c.verificationStatus !== "VERIFIED" && (
                        <button
                          className={btn.success}
                          title="Mark as verified"
                          onClick={() => verifyMutation.mutate({ id: c.id, verdict: "VERIFIED" })}
                          disabled={verifyMutation.isPending}
                        >
                          <Check className="h-4 w-4" /> Verify
                        </button>
                      )}
                      {c.verificationStatus !== "REJECTED" && (
                        <button
                          className={btn.danger}
                          title="Reject with reason"
                          onClick={() => {
                            setRejectTarget(c);
                            setRejectReason("");
                            setRejectOpen(true);
                          }}
                          disabled={verifyMutation.isPending}
                        >
                          <X className="h-4 w-4" /> Reject
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTableShell>
        )}
      </SectionCard>

      {/* REJECT DIALOG */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <XCircle className="w-5 h-5 text-rose-500" />
              Reject Credential
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {rejectTarget
                ? `${rejectTarget.employee?.firstName} ${rejectTarget.employee?.lastName} — ${rejectTarget.title}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <label className="text-xs font-semibold text-slate-700">Rejection reason</label>
            <textarea
              rows={3}
              placeholder="e.g. Document unreadable, registration number mismatch, expired certificate uploaded…"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full text-sm rounded-md border border-slate-300 p-2.5 focus:outline-none focus:ring-1 focus:ring-rose-500"
            />
          </div>
          <DialogFooter>
            <button className={btn.outline} onClick={() => setRejectOpen(false)}>Cancel</button>
            <button
              className={btn.danger}
              onClick={() =>
                rejectTarget &&
                verifyMutation.mutate({ id: rejectTarget.id, verdict: "REJECTED", reason: rejectReason.trim() || undefined })
              }
              disabled={verifyMutation.isPending}
            >
              {verifyMutation.isPending ? "Rejecting…" : "Confirm Rejection"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
