"use client";

// v3.28.0 — Full platform user management over ORGANIZATION users.
// The super admin browses every employee across all organizations with
// filters (search, organization, role, state, joined-timeframe), and can
// edit profiles, reset passwords, inspect activity trails and
// deactivate/reactivate accounts — UI and API level.

import { useCallback, useEffect, useState } from "react";
import { platformApi } from "@/lib/platform-api";
import {
  Users,
  Search,
  Loader2,
  KeyRound,
  Activity,
  Pencil,
  Building2,
  X,
  ChevronLeft,
  ChevronRight,
  ShieldBan,
  ShieldCheck,
} from "lucide-react";

interface OrgUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  role: string;
  employeeCode: string | null;
  loginUsername: string | null;
  isActive: boolean;
  joiningDate: string;
  createdAt: string;
  company: { id: string; name: string; state: string | null } | null;
  branch: { name: string } | null;
  department: { name: string } | null;
}

interface Org {
  id: string;
  name: string;
  state?: string | null;
}

const ROLES = ["ALL", "SUPER_ADMIN", "HR_HEAD", "MANAGER", "EMPLOYEE"];

const inputCls =
  "h-9 px-3 rounded-xl border border-border bg-card text-xs text-foreground";

function fmtDate(v?: string | null) {
  if (!v) return "—";
  try {
    return new Date(v).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export default function PlatformOrgUsersSection() {
  const [rows, setRows] = useState<OrgUser[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // filters
  const [search, setSearch] = useState("");
  const [companyId, setCompanyId] = useState("ALL");
  const [role, setRole] = useState("ALL");
  const [state, setState] = useState("ALL");
  const [joinedAfter, setJoinedAfter] = useState("");
  const [joinedBefore, setJoinedBefore] = useState("");
  const [page, setPage] = useState(1);

  // reference data
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [states, setStates] = useState<string[]>([]);

  // modals
  const [pwUser, setPwUser] = useState<OrgUser | null>(null);
  const [pw, setPw] = useState({ password: "", confirm: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [editUser, setEditUser] = useState<OrgUser | null>(null);
  const [editForm, setEditForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    role: "EMPLOYEE",
    isActive: true,
  });
  const [editBusy, setEditBusy] = useState(false);
  const [activityUser, setActivityUser] = useState<OrgUser | null>(null);
  const [activity, setActivity] = useState<{
    employee: any;
    activity: any[];
    devices: any[];
  } | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);

  const loadRefs = useCallback(async () => {
    try {
      const [orgsRes, statesRes] = await Promise.all([
        platformApi.get("/platform/organizations", { params: { limit: 200 } }),
        platformApi.get("/platform/users/org-states"),
      ]);
      const list = orgsRes?.data?.data || orgsRes?.data || [];
      setOrgs(Array.isArray(list) ? list : []);
      setStates(statesRes?.data || []);
    } catch {
      // reference filters stay empty — page still works with search only
    }
  }, []);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = { page, limit: 20 };
      if (search.trim()) params.search = search.trim();
      if (companyId !== "ALL") params.companyId = companyId;
      if (role !== "ALL") params.role = role;
      if (state !== "ALL") params.state = state;
      if (joinedAfter) params.joinedAfter = joinedAfter;
      if (joinedBefore) params.joinedBefore = joinedBefore;
      const res = await platformApi.get("/platform/users/employees", { params });
      setRows(res.data?.data || []);
      setMeta(
        res.data?.meta || { total: 0, page: 1, totalPages: 1 }
      );
    } catch (e: any) {
      setError(e?.response?.data?.message || "Failed to load organization users");
    } finally {
      setLoading(false);
    }
  }, [search, companyId, role, state, joinedAfter, joinedBefore, page]);

  useEffect(() => {
    load();
  }, [load]);

  const resetFilters = () => {
    setSearch("");
    setCompanyId("ALL");
    setRole("ALL");
    setState("ALL");
    setJoinedAfter("");
    setJoinedBefore("");
    setPage(1);
  };

  // ── actions ──
  const openPassword = (u: OrgUser) => {
    setPwUser(u);
    setPw({ password: "", confirm: "" });
  };

  const submitPassword = async () => {
    if (!pwUser) return;
    if (pw.password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (pw.password !== pw.confirm) {
      setError("Passwords do not match");
      return;
    }
    setPwBusy(true);
    setError(null);
    try {
      await platformApi.put(`/platform/users/employees/${pwUser.id}/password`, {
        password: pw.password,
      });
      setPwUser(null);
    } catch (e: any) {
      setError(e?.response?.data?.message || "Password reset failed");
    } finally {
      setPwBusy(false);
    }
  };

  const openEdit = (u: OrgUser) => {
    setEditUser(u);
    setEditForm({
      firstName: u.firstName || "",
      lastName: u.lastName || "",
      email: u.email || "",
      phone: u.phone || "",
      role: u.role || "EMPLOYEE",
      isActive: u.isActive,
    });
  };

  const submitEdit = async () => {
    if (!editUser) return;
    setEditBusy(true);
    setError(null);
    try {
      await platformApi.put(`/platform/users/employees/${editUser.id}/profile`, {
        firstName: editForm.firstName,
        lastName: editForm.lastName,
        email: editForm.email || undefined,
        phone: editForm.phone,
        role: editForm.role,
        isActive: editForm.isActive,
      });
      setEditUser(null);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.message || "Profile update failed");
    } finally {
      setEditBusy(false);
    }
  };

  const toggleActive = async (u: OrgUser) => {
    setError(null);
    try {
      await platformApi.put(`/platform/users/employees/${u.id}/profile`, {
        isActive: !u.isActive,
      });
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.message || "Status change failed");
    }
  };

  const openActivity = async (u: OrgUser) => {
    setActivityUser(u);
    setActivityLoading(true);
    setActivity(null);
    try {
      const res = await platformApi.get(`/platform/users/employees/${u.id}/activity`);
      setActivity(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.message || "Failed to load activity");
    } finally {
      setActivityLoading(false);
    }
  };

  const busy = loading;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              className={`${inputCls} w-56 pl-8`}
              placeholder="Name, email, code…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            className={`${inputCls} max-w-52`}
            value={companyId}
            onChange={(e) => {
              setCompanyId(e.target.value);
              setPage(1);
            }}
          >
            <option value="ALL">All organizations</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select
            className={inputCls}
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r === "ALL" ? "All roles" : r}
              </option>
            ))}
          </select>
          <select
            className={inputCls}
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setPage(1);
            }}
          >
            <option value="ALL">All states</option>
            {states.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
            Joined
            <input
              type="date"
              className={inputCls}
              value={joinedAfter}
              onChange={(e) => {
                setJoinedAfter(e.target.value);
                setPage(1);
              }}
            />
            →
            <input
              type="date"
              className={inputCls}
              value={joinedBefore}
              onChange={(e) => {
                setJoinedBefore(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <button
            onClick={resetFilters}
            className="h-9 px-3 rounded-xl border border-border text-xs text-muted-foreground hover:bg-muted"
          >
            Reset
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {meta.total} organization user{meta.total === 1 ? "" : "s"} across the
          platform · page {meta.page}/{meta.totalPages}
        </p>
      </div>

      {error && (
        <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {/* Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-semibold">Name</th>
                <th className="px-3 py-2 font-semibold">Email</th>
                <th className="px-3 py-2 font-semibold">Organization</th>
                <th className="px-3 py-2 font-semibold">Branch / Dept</th>
                <th className="px-3 py-2 font-semibold">Role</th>
                <th className="px-3 py-2 font-semibold">Joined</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {busy ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                    Loading users…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-muted-foreground">
                    No users match these filters
                  </td>
                </tr>
              ) : (
                rows.map((u) => (
                  <tr key={u.id} className="border-t border-hairline">
                    <td className="px-3 py-2 font-medium">
                      {u.firstName} {u.lastName}
                      <span className="block text-[10px] text-muted-foreground font-mono">
                        {u.employeeCode || u.loginUsername || "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                      {u.email || "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-1">
                        <Building2 className="h-3 w-3 text-muted-foreground" />
                        {u.company?.name || "—"}
                        {u.company?.state && (
                          <span className="text-[10px] text-muted-foreground">
                            ({u.company.state})
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {u.branch?.name || "—"}
                      {u.department?.name ? ` / ${u.department.name}` : ""}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full border border-border bg-muted px-2 py-0.5 font-mono text-[10px]">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {fmtDate(u.createdAt)}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          u.isActive
                            ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/25"
                            : "bg-destructive/10 text-destructive border border-destructive/25"
                        }`}
                      >
                        {u.isActive ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <button
                          title="Reset password"
                          onClick={() => openPassword(u)}
                          className="rounded-lg border border-border p-1.5 hover:bg-muted"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          title="View activity"
                          onClick={() => openActivity(u)}
                          className="rounded-lg border border-border p-1.5 hover:bg-muted"
                        >
                          <Activity className="h-3.5 w-3.5" />
                        </button>
                        <button
                          title="Edit profile"
                          onClick={() => openEdit(u)}
                          className="rounded-lg border border-border p-1.5 hover:bg-muted"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          title={u.isActive ? "Deactivate account" : "Reactivate account"}
                          onClick={() => toggleActive(u)}
                          className="rounded-lg border border-border p-1.5 hover:bg-muted"
                        >
                          {u.isActive ? (
                            <ShieldBan className="h-3.5 w-3.5 text-destructive" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {meta.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-hairline px-3 py-2">
            <button
              disabled={meta.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <span className="text-[11px] text-muted-foreground">
              Page {meta.page} of {meta.totalPages}
            </span>
            <button
              disabled={meta.page >= meta.totalPages}
              onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Password modal */}
      {pwUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <KeyRound className="h-4 w-4" /> Reset password —{" "}
                {pwUser.firstName} {pwUser.lastName}
              </h3>
              <button onClick={() => setPwUser(null)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              The user signs in with the new password immediately. The reset
              link (if any) is invalidated and the unified login hub is synced.
            </p>
            <label className="mt-3 block text-xs font-medium">
              New password
              <input
                type="password"
                className={`${inputCls} mt-1 w-full`}
                value={pw.password}
                onChange={(e) => setPw({ ...pw, password: e.target.value })}
                placeholder="At least 8 characters"
              />
            </label>
            <label className="mt-2 block text-xs font-medium">
              Confirm password
              <input
                type="password"
                className={`${inputCls} mt-1 w-full`}
                value={pw.confirm}
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setPwUser(null)}
                className="rounded-xl border border-border px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={submitPassword}
                disabled={pwBusy}
                className="flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
              >
                {pwBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                Reset password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit modal */}
      {editUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Pencil className="h-4 w-4" /> Edit user — {editUser.company?.name}
              </h3>
              <button onClick={() => setEditUser(null)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="text-xs font-medium">
                First name
                <input
                  className={`${inputCls} mt-1 w-full`}
                  value={editForm.firstName}
                  onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Last name
                <input
                  className={`${inputCls} mt-1 w-full`}
                  value={editForm.lastName}
                  onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Email
                <input
                  className={`${inputCls} mt-1 w-full`}
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Phone
                <input
                  className={`${inputCls} mt-1 w-full`}
                  value={editForm.phone || ""}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Role
                <select
                  className={`${inputCls} mt-1 w-full`}
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                >
                  {ROLES.filter((r) => r !== "ALL").map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-end gap-2 pb-1 text-xs font-medium">
                <input
                  type="checkbox"
                  className="accent-primary size-4"
                  checked={editForm.isActive}
                  onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                />
                Account active
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setEditUser(null)}
                className="rounded-xl border border-border px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={submitEdit}
                disabled={editBusy}
                className="flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
              >
                {editBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                Save changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Activity modal */}
      {activityUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between sticky top-0 bg-card pb-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Activity className="h-4 w-4" /> Activity —{" "}
                {activityUser.firstName} {activityUser.lastName} (
                {activityUser.company?.name})
              </h3>
              <button onClick={() => setActivityUser(null)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            {activityLoading ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Loading
                activity…
              </p>
            ) : activity ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-3 text-[11px]">
                  <div className="rounded-xl border border-border p-2">
                    <p className="text-muted-foreground">Role</p>
                    <p className="font-semibold">{activity.employee?.role}</p>
                  </div>
                  <div className="rounded-xl border border-border p-2">
                    <p className="text-muted-foreground">Joined</p>
                    <p className="font-semibold">{fmtDate(activity.employee?.createdAt)}</p>
                  </div>
                  <div className="rounded-xl border border-border p-2">
                    <p className="text-muted-foreground">State</p>
                    <p className="font-semibold">{activity.employee?.company?.state || "—"}</p>
                  </div>
                  <div className="rounded-xl border border-border p-2">
                    <p className="text-muted-foreground">Last device</p>
                    <p className="font-semibold truncate">
                      {activity.devices?.[0]?.deviceName || "—"}
                    </p>
                  </div>
                </div>
                <p className="text-xs font-semibold mt-2">
                  Recent actions ({activity.activity?.length || 0})
                </p>
                <div className="mt-1 divide-y divide-hairline rounded-xl border border-border">
                  {(activity.activity || []).length === 0 && (
                    <p className="px-3 py-4 text-xs text-muted-foreground">
                      No recorded activity for this user yet.
                    </p>
                  )}
                  {(activity.activity || []).map((a: any) => (
                    <div key={a.id} className="flex items-start gap-2 px-3 py-2 text-[11px]">
                      <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono font-semibold shrink-0">
                        {a.action}
                      </span>
                      <span className="text-muted-foreground shrink-0">{a.entity}</span>
                      <span className="ml-auto text-muted-foreground shrink-0">
                        {new Date(a.createdAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
                </div>
                {activity.devices?.length > 0 && (
                  <>
                    <p className="text-xs font-semibold mt-4">Known devices</p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {activity.devices.map((d: any, i: number) => (
                        <span
                          key={i}
                          className="rounded-full border border-border bg-muted px-2.5 py-1 text-[10px]"
                        >
                          {d.deviceName} · {fmtDate(d.lastUsedAt)}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
