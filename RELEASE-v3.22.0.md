# GlobizHR v3.22.0 — Shift Management for Everyone

Feature release built on v3.21.0 (incl. the v3.21.0 QA-round fixes).

## 1. Assign a shift to a whole team — by Department, Branch, Role, or individually
- The **Assign Shift** tab on Schedule Management (`/workspace/schedules/admin`) is now one simple three-step panel: **Step 1 Who** → pick *By Department*, *By Branch*, *By Role*, or *Pick Employees*; **Step 2 Which shift** (or a Day Off); **Step 3 Which days** (date range + weekday chips).
- New backend targeting on `POST /schedules/bulk-assign`: `branchId` and `role` (EMPLOYEE / MANAGER / HR_HEAD / OWNER / SUPER_ADMIN) join the existing `employeeIds` and `departmentId`. **All provided criteria are AND-ed** — e.g. department *Engineering* **in** branch *Bengaluru HQ* hits exactly the overlap. Unknown branch → clear 400.
- **Live preview before you commit**: the panel shows *shift → N active employees · group · M days = K schedule entries* with the first eight names and a warning when nobody matches. The submit button states what it will do ("Assign Morning to 5 employees").
- **Skip-or-overwrite, everywhere**: "Replace existing schedules on those days" is unchecked by default — days that already have a schedule are **kept untouched** (`overwrite:false` → response reports `skippedExisting`). Ticking it replaces them. Same semantics now on the unified bulk endpoint as the old department dialog.
- The old separate "Assign Shift to Department" dialog was **removed** — one panel does departments, branches, roles and individuals, so there is exactly one way to assign.
- Individual picking is searchable (name / employee code / department) with **Select all shown**, Clear and a running "N selected · M shown · T active employees" footer — shared with the Rotation builder.

## 2. The tab bar stays put; switching tabs actually shows the new tab
- Fixed the core UX complaint: the **tab bar is now sticky** at the top of the page (`sticky top-0` with a solid backdrop and border), so Roster / Assign Shift / Shift Templates are reachable from anywhere in a long roster.
- "On Shift Now" and "Attendance by shift — today" (the two always-rendered live sections that used to push every tab's content below the fold) now render **inside the Roster tab only**. Switching to Assign Shift or Shift Templates shows that tab's content immediately at the top.
- The page also **scrolls back to the top on every tab change**, so what you just opened is what you see — no more hunting below the fold to confirm a change.

## 3. Simpler everywhere
- Renamed for humans: tabs are **Roster · Assign Shift · Shift Templates**; the page is **"Shifts & Schedule"** with a plain-language subtitle; the generator is **"Simple Assign"** with the rotation pattern moved under an explicit *Rotation Pattern (advanced)* toggle.
- Success messages now come from the server and read like sentences ("Assigned 28 schedule entries for 4 employees (3 existing entries preserved)").
- After any assignment the live "On Shift Now" roster and the attendance-by-shift summary refresh immediately, alongside the roster grid.

## 4. Compliance guardrails unchanged — now in your flow
- The 11-hour rest rule and the max-6-consecutive-days rule still vet every bulk assignment; when a conflict is found the run **stops and asks for a manager justification** (override with reason lands in the audit trail). Verified end-to-end: night shift followed by a morning shift is blocked until acknowledged.
- Manager RBAC scoping is untouched — managers can only assign within their own department / direct reports.

## 5. Verification (QA round for this release)
- 24-check E2E suite: department / branch / role / combined / individual targeting with exact count assertions, weekday filtering, skip-vs-overwrite semantics, compliance block + override flow, invalid role / unknown branch / empty-target 400s, and DB-level verification of the written Schedule rows — **24/24 passed**.
- Frontend typecheck clean; production build exit 0; sticky-tab behaviour and the new assign panel verified in the browser against the live API.

## Upgrade notes
- `POST /schedules/bulk-assign` accepts the new optional `branchId`, `role` and `overwrite` fields; existing callers (old bulk tab, scripts) keep working unchanged — `overwrite` defaults to `true`, the historical behaviour.
- `POST /schedules/bulk-assign-department` and its UI were superseded by the unified panel; the endpoint still exists for compatibility.
