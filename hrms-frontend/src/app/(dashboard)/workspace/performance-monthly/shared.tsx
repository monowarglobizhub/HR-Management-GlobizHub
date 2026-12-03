// Shared helpers for the Monthly Targets & Performance Review page
"use client";

export const CYCLE_STATUS_STYLES: Record<string, string> = {
  DRAFT: "bg-gray-500/15 text-gray-600 border-gray-500/30",
  ACTIVE: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  CLOSED: "bg-blue-500/15 text-blue-600 border-blue-500/30",
  CANCELLED: "bg-red-500/15 text-red-600 border-red-500/30",
};

export const EC_STATUS_STYLES: Record<string, string> = {
  PENDING_ACKNOWLEDGEMENT: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  SELF_ASSESSMENT_PENDING: "bg-yellow-500/15 text-yellow-600 border-yellow-500/30",
  SELF_ASSESSED: "bg-violet-500/15 text-violet-600 border-violet-500/30",
  UNDER_REVIEW: "bg-orange-500/15 text-orange-600 border-orange-500/30",
  REVIEWED: "bg-sky-500/15 text-sky-600 border-sky-500/30",
  APPROVED: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  LOCKED: "bg-blue-500/15 text-blue-600 border-blue-500/30",
};

export const TARGET_STATUS_STYLES: Record<string, string> = {
  ASSIGNED: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  ACKNOWLEDGED: "bg-sky-500/15 text-sky-600 border-sky-500/30",
  SELF_ASSESSED: "bg-violet-500/15 text-violet-600 border-violet-500/30",
  REVIEWED: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
};

export const QUERY_STATUS_STYLES: Record<string, string> = {
  OPEN: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  RESOLVED: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  ESCALATED: "bg-red-500/15 text-red-600 border-red-500/30",
};

export const QUERY_STATUS_LABELS: Record<string, string> = {
  OPEN: "Open",
  RESOLVED: "Resolved",
  ESCALATED: "Escalated",
};

export const EC_STATUS_LABELS: Record<string, string> = {
  PENDING_ACKNOWLEDGEMENT: "Awaiting acknowledgement",
  SELF_ASSESSMENT_PENDING: "Self-assessment due",
  SELF_ASSESSED: "Self-assessed",
  UNDER_REVIEW: "Returned for re-review",
  REVIEWED: "Awaiting approvals",
  APPROVED: "Approved",
  LOCKED: "Locked",
};

export function fmtDate(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d.getTime())
    ? "—"
    : `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
}

/** ISO string → value usable in <input type="datetime-local"> */
export function toLocalInput(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function scoreColor(score: number | null | undefined) {
  if (score === null || score === undefined) return "text-muted-foreground";
  if (score >= 85) return "text-emerald-600";
  if (score >= 70) return "text-sky-600";
  if (score >= 50) return "text-amber-600";
  return "text-red-600";
}

export async function downloadTextFile(content: string, filename: string, mime = "text/csv") {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const OPERATION_DATE_FIELDS = [
  { key: "assignmentStart", label: "Assignment opens", hint: "Officers can start assigning targets" },
  { key: "assignmentDeadline", label: "Assignment deadline", hint: "Last date to assign targets" },
  { key: "acknowledgementDeadline", label: "Acknowledgement deadline", hint: "Employees acknowledge by this date" },
  { key: "selfAssessmentStart", label: "Self-assessment opens", hint: "Employees can start self-assessing" },
  { key: "selfAssessmentDeadline", label: "Self-assessment deadline", hint: "Self-assessments due" },
  { key: "officerReviewDeadline", label: "Officer review deadline", hint: "Reporting Officer scores due" },
  { key: "queryWindowStart", label: "Query window opens", hint: "Employees can raise disputes" },
  { key: "queryWindowEnd", label: "Query window closes", hint: "Last date to raise queries" },
  { key: "approvalDeadline", label: "Approval deadline", hint: "Approval chain to be complete" },
  { key: "closureDate", label: "Closure date", hint: "Cycle locks and reports go to Accounts" },
] as const;
