"use client";

// src/components/payroll/BatchPayrollPanel.tsx
// Multi-employee payroll processing: runs the backend batch engine
// (POST /payroll/batch) with department scoping, live progress polling
// (GET /payroll/batch/:jobId) and recent run history (GET /payroll/batch-runs).

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { organizationApi } from "@/lib/api/organization";
import { Loader2, Play, Layers, CheckCircle2, XCircle, Clock } from "lucide-react";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function BatchPayrollPanel({ month, year }: { month: string; year: string }) {
  const [open, setOpen] = useState(false);
  const [deptId, setDeptId] = useState("all");
  const [running, setRunning] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<any>(null);
  const [error, setError] = useState("");

  const { data: departments = [] } = useQuery({
    queryKey: ["batchPanelDepartments"],
    queryFn: () => organizationApi.getDepartments(),
    staleTime: 5 * 60 * 1000,
  });

  // Recent batch runs
  const { data: runs = [], refetch: refetchRuns } = useQuery({
    queryKey: ["payrollBatchRuns"],
    queryFn: async () => (await api.get(`/payroll/batch-runs`)).data,
    refetchInterval: (q: any) =>
      q?.state?.data?.status === "RUNNING" ? 3000 : false,
    refetchIntervalInBackground: false,
  });

  // Poll the active job until it finishes
  useEffect(() => {
    if (!jobId || !running) return;
    const t = setInterval(async () => {
      try {
        const res = await api.get(`/payroll/batch/${jobId}`);
        setProgress(res.data);
        if (["COMPLETED", "FAILED", "CANCELLED"].includes(res.data?.status)) {
          setRunning(false);
          refetchRuns();
        }
      } catch {
        /* keep polling */
      }
    }, 2000);
    return () => clearInterval(t);
  }, [jobId, running, refetchRuns]);

  const startBatch = async () => {
    setError("");
    setRunning(true);
    setProgress(null);
    try {
      const res = await api.post(`/payroll/batch`, {
        month: Number(month),
        year: Number(year),
        departmentId: deptId && deptId !== "all" ? deptId : undefined,
      });
      setJobId(res.data?.jobId || null);
      setProgress(res.data);
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to start batch payroll");
      setRunning(false);
    }
  };

  const statusIcon = (s: string) =>
    s === "COMPLETED" ? (
      <CheckCircle2 className="h-3.5 w-3.5 text-status-green" />
    ) : s === "FAILED" ? (
      <XCircle className="h-3.5 w-3.5 text-destructive" />
    ) : (
      <Clock className="h-3.5 w-3.5 text-status-yellow" />
    );

  return (
    <div className="bg-card rounded-[20px] border-0 dark:border dark:border-hairline dark:border-separator apple-shadow-card p-4 sm:p-5 mb-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-[12px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Batch Payroll — multiple employees at once</h3>
            <p className="text-xs text-muted-foreground">
              Process payroll for every eligible employee for {MONTHS[Number(month) - 1] || month} {year} in one run
              {deptId && deptId !== "all" ? " (department scoped)" : ""}.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={deptId}
            onChange={(e) => setDeptId(e.target.value)}
            disabled={running}
            className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="all">All Departments</option>
            {departments.map((d: any) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button
            onClick={startBatch}
            disabled={running}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold disabled:opacity-60"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            {running ? "Processing…" : "Run Batch Payroll"}
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-3 p-2.5 rounded-lg bg-destructive/10 text-destructive text-xs border border-destructive/25">{error}</div>
      )}

      {(running || progress) && (
        <div className="mt-4 p-3 rounded-xl border border-border bg-muted/30">
          <div className="flex items-center justify-between text-xs font-semibold text-foreground mb-2">
            <span>
              {progress?.status || "QUEUED"}
              {progress?.processedCount != null && progress?.totalEmployees != null
                ? ` — ${progress.processedCount}/${progress.totalEmployees} employees`
                : ""}
            </span>
            <span className="font-mono">{progress?.percentComplete ?? 0}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={{ width: `${progress?.percentComplete ?? 0}%` }}
            />
          </div>
          {progress?.failureCount > 0 && (
            <p className="text-[11px] text-destructive mt-2">{progress.failureCount} employee(s) failed — see batch run log.</p>
          )}
        </div>
      )}

      {runs.length > 0 && (
        <div className="mt-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Recent Batch Runs</p>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {runs.slice(0, 8).map((r: any) => (
              <div key={r.id} className="flex items-center justify-between text-xs p-2 rounded-lg border border-border bg-muted/20">
                <span className="flex items-center gap-1.5 font-medium text-foreground">
                  {statusIcon(r.status)} {MONTHS[(r.month || 1) - 1]} {r.year}
                </span>
                <span className="text-muted-foreground font-mono text-[11px]">
                  {r.successCount ?? 0} ok
                  {r.failureCount ? `, ${r.failureCount} failed` : ""}
                  {r.skippedCount ? `, ${r.skippedCount} skipped` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
