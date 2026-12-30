"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ShieldCheck,
  ShieldAlert,
  BadgeCheck,
  Clock,
  XCircle,
  AlertTriangle,
  Gauge,
  Users,
  FileBadge,
  Loader2,
} from "lucide-react";
import {
  PageHeader,
  StatCard,
  StatusChip,
  SectionCard,
  DataTableShell,
  th,
  td,
  statsGrid,
  twoCol,
  threeCol,
} from "@/components/ui/kit";
import { HBars } from "@/components/ui/charts";
import { credentialsApi, credentialTypeLabels, ComplianceDashboard } from "@/lib/api/credentials";
import { useToast } from "@/components/ToastProvider";

const fmtDate = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

export default function CredentialsComplianceDashboardPage() {
  const { toast } = useToast();

  const { data, isLoading, error } = useQuery({
    queryKey: ["credentialsComplianceDashboard"],
    queryFn: credentialsApi.getComplianceDashboard,
    onError: (e: any) =>
      toast(e?.response?.data?.message || "Could not load compliance dashboard", "error"),
  });

  const summary = data?.summary;
  const typeBars = useMemo(() => {
    if (!data?.typeDistribution) return [];
    return Object.entries(data.typeDistribution)
      .map(([label, value]) => ({
        label: credentialTypeLabels[label] || label.replace(/_/g, " "),
        value,
      }))
      .sort((a, b) => b.value - a.value);
  }, [data]);

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        icon={ShieldCheck}
        title="Credentials Compliance Dashboard"
        description="Company-wide view of professional credential verification, expiry risk and staff compliance."
        badge={
          summary && summary.overallComplianceRate < 100 ? (
            <StatusChip tone="warning">{summary.overallComplianceRate}% compliant</StatusChip>
          ) : (
            summary && <StatusChip tone="success">{summary.overallComplianceRate}% compliant</StatusChip>
          )
        }
      />

      {isLoading ? (
        <div className="flex justify-center items-center h-48 text-indigo-500">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      ) : error ? (
        <div className="p-6 text-center text-rose-600">
          Failed to load the compliance dashboard. Ensure you have HR/admin access.
        </div>
      ) : (
        <>
          {/* SUMMARY STAT CARDS */}
          <div className={statsGrid}>
            <StatCard label="Total Credentials" value={summary?.totalCredentials ?? 0} icon={FileBadge} tone="indigo" />
            <StatCard label="Verified" value={summary?.verifiedCount ?? 0} icon={BadgeCheck} tone="emerald" />
            <StatCard label="Pending Verification" value={summary?.pendingCount ?? 0} icon={Clock} tone="amber" />
            <StatCard label="Rejected" value={summary?.rejectedCount ?? 0} icon={XCircle} tone="rose" />
          </div>
          <div className={statsGrid}>
            <StatCard label="Expired" value={summary?.expiredCount ?? 0} icon={ShieldAlert} tone="rose" hint="Immediate action" />
            <StatCard label="Expiring ≤ 30 days" value={summary?.expiring30DaysCount ?? 0} icon={AlertTriangle} tone="amber" />
            <StatCard label="Expiring ≤ 60 days" value={summary?.expiring60DaysCount ?? 0} icon={Clock} tone="indigo" />
            <StatCard
              label="Non-Compliant Staff"
              value={summary?.nonCompliantStaffCount ?? 0}
              icon={Users}
              tone="rose"
              hint="Staff with pending/rejected/expired credentials"
            />
          </div>

          {/* COMPLIANCE RATE */}
          <SectionCard
            title="Overall Compliance Rate"
            subtitle="Share of credentials with no compliance issue (verified and still valid)"
            icon={Gauge}
          >
            <div className="space-y-3">
              <div className="flex items-end justify-between">
                <span className="text-4xl font-bold text-slate-900 tabular-nums">
                  {summary?.overallComplianceRate ?? 100}%
                </span>
                <span className="text-xs text-slate-500">
                  {summary?.verifiedCount ?? 0} of {summary?.totalCredentials ?? 0} credentials fully compliant
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${(summary?.overallComplianceRate ?? 100) >= 90 ? "bg-emerald-500" : (summary?.overallComplianceRate ?? 100) >= 70 ? "bg-amber-500" : "bg-rose-500"}`}
                  style={{ width: `${Math.min(100, summary?.overallComplianceRate ?? 100)}%` }}
                />
              </div>
            </div>
          </SectionCard>

          <div className={twoCol}>
            {/* TYPE DISTRIBUTION */}
            <SectionCard
              title="Credentials by Type"
              subtitle="Where the company's registrations and certifications sit"
              icon={FileBadge}
            >
              {typeBars.length === 0 ? (
                <p className="text-sm text-slate-500">No credentials recorded yet.</p>
              ) : (
                <HBars data={typeBars} />
              )}
            </SectionCard>

            {/* URGENT ALERTS */}
            <SectionCard
              title="Urgent Expiry Alerts"
              subtitle="Expired first, then the soonest expiring — verify or renew"
              icon={ShieldAlert}
              bodyClassName="p-0"
            >
              {(data?.urgentAlerts || []).length === 0 ? (
                <p className="p-6 text-sm text-slate-500">
                  No expiry alerts — every expiring credential is more than 30 days out.
                </p>
              ) : (
                <DataTableShell>
                  <thead>
                    <tr>
                      <th className={th}>Employee</th>
                      <th className={th}>Credential</th>
                      <th className={th}>Expiry</th>
                      <th className={`${th} text-right`}>Urgency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.urgentAlerts || []).slice(0, 12).map((a: ComplianceDashboard["urgentAlerts"][number]) => (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className={td}>
                          <Link
                            href={`/workspace/employees/${a.employee?.id}`}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {a.employee?.firstName} {a.employee?.lastName}
                          </Link>
                        </td>
                        <td className={`${td} text-xs`}>
                          <span className="font-medium text-slate-800">{a.title}</span>
                          <span className="block text-slate-500">
                            {a.registrationNumber || "—"} · {credentialTypeLabels[a.credentialType] || a.credentialType}
                          </span>
                        </td>
                        <td className={`${td} text-xs whitespace-nowrap`}>{fmtDate(a.expiryDate)}</td>
                        <td className={`${td} text-right`}>
                          {a.urgency === "EXPIRED" ? (
                            <StatusChip tone="danger">Expired</StatusChip>
                          ) : (
                            <StatusChip tone="warning">{a.daysRemaining ?? 0}d left</StatusChip>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTableShell>
              )}
            </SectionCard>
          </div>

          {/* QUICK LINKS */}
          <div className={threeCol}>
            <Link href="/workspace/credentials/company">
              <div className="rounded-xl border border-slate-200 bg-white p-5 hover:shadow-md transition-shadow cursor-pointer">
                <ShieldCheck className="h-6 w-6 text-indigo-600" />
                <h3 className="mt-2 font-semibold text-slate-900">Company Credential Register</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Filter all credentials, verify or reject submissions (PATCH /credentials/:id/verify).
                </p>
              </div>
            </Link>
            <Link href="/workspace/leave/admin">
              <div className="rounded-xl border border-slate-200 bg-white p-5 hover:shadow-md transition-shadow cursor-pointer">
                <BadgeCheck className="h-6 w-6 text-emerald-600" />
                <h3 className="mt-2 font-semibold text-slate-900">Leave Approvals</h3>
                <p className="text-xs text-slate-500 mt-1">Back to the leave approvals desk.</p>
              </div>
            </Link>
            <Link href="/workspace/employees">
              <div className="rounded-xl border border-slate-200 bg-white p-5 hover:shadow-md transition-shadow cursor-pointer">
                <Users className="h-6 w-6 text-violet-600" />
                <h3 className="mt-2 font-semibold text-slate-900">Employee Directory</h3>
                <p className="text-xs text-slate-500 mt-1">Open any employee profile to view their credentials.</p>
              </div>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
