"use client";

// v3.25.0 — Getting-started guide for newly registered workspaces.
// - GettingStartedModal: the full "what to do next" walkthrough, opened
//   automatically right after registration completes (?welcome=1) and
//   re-openable from the dashboard checklist card at any time.
// - GettingStartedCard: a persistent checklist on the admin dashboard driven
//   by live setup counts (/organization/setup-progress). It disappears once
//   every step is done or the user dismisses it.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { organizationApi } from "@/lib/api/organization";
import {
  CheckCircle2,
  Circle,
  X,
  Sparkles,
  ChevronRight,
  BookOpen,
} from "lucide-react";

interface GuideStep {
  n: number;
  title: string;
  desc: string;
  href: string;
  cta: string;
}

const GUIDE_STEPS: GuideStep[] = [
  {
    n: 1,
    title: "Review your company profile",
    desc: "Check the legal name, CIN / GSTIN / PAN, registered address, pincode and logo captured at registration. Everything on payslips and statutory forms comes from here.",
    href: "/workspace/settings",
    cta: "Open company settings",
  },
  {
    n: 2,
    title: "Set attendance & working rules",
    desc: "Confirm working days, office hours, time zone/format and how attendance is captured (GPS, office Wi-Fi or both). This drives clock-in validity for the whole team.",
    href: "/workspace/settings",
    cta: "Configure attendance",
  },
  {
    n: 3,
    title: "Build departments & designations",
    desc: "Create your departments (Engineering, HR, Sales…) and the designations inside them. Employee IDs are generated as {prefix}-{dept}-{number} from this structure.",
    href: "/workspace/settings",
    cta: "Manage organization",
  },
  {
    n: 4,
    title: "Add branches & locations",
    desc: "Register every office / site as a branch with its location. Employees are assigned to a branch, and Wi-Fi/GPS rules apply per branch.",
    href: "/workspace/settings",
    cta: "Add branches",
  },
  {
    n: 5,
    title: "Configure shifts & holidays",
    desc: "Define shift timings and weekly offs, and upload your holiday calendar so late/absent calculations stay fair.",
    href: "/workspace/shifts",
    cta: "Set up shifts",
  },
  {
    n: 6,
    title: "Define leave policies",
    desc: "Create Casual / Sick / Earned leave quotas with accrual rules and carry-forward. Requests then flow to the right approver automatically.",
    href: "/workspace/settings",
    cta: "Create leave policies",
  },
  {
    n: 7,
    title: "Invite your team",
    desc: "Invite employees by email (they get a secure join link) or bulk-import your directory from Excel/CSV. Assign roles: HR, Managers, Employees.",
    href: "/workspace/employees",
    cta: "Invite employees",
  },
  {
    n: 8,
    title: "Go live: clock in & payroll",
    desc: "Ask one employee to clock in from the dashboard or mobile, then set salary structures and PF/ESIC/UAN details under Payroll. You are fully live!",
    href: "/workspace/payroll",
    cta: "Open payroll",
  },
];

export function GettingStartedModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-6 py-4 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center">
              <Sparkles className="size-5 text-emerald-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Welcome to GlobizHR! 🎉
              </h2>
              <p className="text-xs text-slate-500">
                Your workspace is live — here is the full setup guide.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            aria-label="Close guide"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="px-6 py-5">
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">
            Complete these 8 steps to set up your company end-to-end. Each step
            links straight to the right page — you can come back any time; this
            guide also lives on your dashboard as a checklist until everything
            is done.
          </p>
          <ol className="space-y-4">
            {GUIDE_STEPS.map((s) => (
              <li
                key={s.n}
                className="flex gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40"
              >
                <div className="shrink-0 size-8 rounded-full bg-emerald-600 text-white flex items-center justify-center text-sm font-bold">
                  {s.n}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {s.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {s.desc}
                  </p>
                  <Link
                    href={s.href}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 mt-2 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                  >
                    {s.cta} <ChevronRight className="size-3.5" />
                  </Link>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="sticky bottom-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 px-6 py-4 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            Tip: the dashboard checklist keeps track of what is still pending.
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            Got it — let&apos;s go
          </button>
        </div>
      </div>
    </div>
  );
}

interface SetupProgress {
  departments: number;
  designations: number;
  branches: number;
  shifts: number;
  leavePolicies: number;
  totalEmployees: number;
  activeEmployees: number;
  invitedEmployees: number;
  onboardingCompleted: boolean;
}

export function GettingStartedCard({
  onViewGuide,
}: {
  onViewGuide: () => void;
}) {
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    setDismissed(localStorage.getItem("gettingStartedDismissed") === "1");
  }, []);

  const { data: sp } = useQuery<SetupProgress>({
    queryKey: ["setupProgress"],
    queryFn: organizationApi.getSetupProgress,
    staleTime: 60_000,
  });

  if (dismissed || !sp) return null;

  const items = [
    {
      label: "Company profile completed",
      done: sp.onboardingCompleted,
      href: "/workspace/settings",
    },
    {
      label: `Departments created (${sp.departments})`,
      done: sp.departments > 0,
      href: "/workspace/settings",
    },
    {
      label: `Designations set up (${sp.designations})`,
      done: sp.designations > 0,
      href: "/workspace/settings",
    },
    {
      label: `Branches added (${sp.branches})`,
      done: sp.branches > 0,
      href: "/workspace/settings",
    },
    {
      label: `Shifts configured (${sp.shifts})`,
      done: sp.shifts > 0,
      href: "/workspace/shifts",
    },
    {
      label: `Leave policies defined (${sp.leavePolicies})`,
      done: sp.leavePolicies > 0,
      href: "/workspace/settings",
    },
    {
      label:
        sp.invitedEmployees > 0
          ? `Team invited — ${sp.invitedEmployees} pending activation`
          : "Team members invited",
      done: sp.totalEmployees > 1,
      href: "/workspace/employees",
    },
  ];
  const doneCount = items.filter((i) => i.done).length;
  if (doneCount === items.length) return null;
  const pct = Math.round((doneCount / items.length) * 100);

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-900/20 dark:border-emerald-800 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-emerald-600 flex items-center justify-center">
            <BookOpen className="size-5 text-white" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Getting started — {doneCount}/{items.length} done
            </h3>
            <p className="text-xs text-slate-500">
              Finish these steps to make the most of your workspace.
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            localStorage.setItem("gettingStartedDismissed", "1");
            setDismissed(true);
          }}
          className="p-2 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-slate-500"
          aria-label="Dismiss checklist"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="mt-3 h-1.5 rounded-full bg-emerald-100 dark:bg-emerald-900/50 overflow-hidden">
        <div
          className="h-full bg-emerald-600 rounded-full transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {items.map((i) => (
          <li key={i.label}>
            <Link
              href={i.href}
              className="flex items-center gap-2 text-xs py-1 text-slate-700 dark:text-slate-300 hover:text-emerald-700"
            >
              {i.done ? (
                <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
              ) : (
                <Circle className="size-4 text-slate-300 shrink-0" />
              )}
              <span className={i.done ? "line-through text-slate-400" : ""}>
                {i.label}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <button
        onClick={onViewGuide}
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
      >
        <BookOpen className="size-3.5" /> View the full getting-started guide
      </button>
    </div>
  );
}
