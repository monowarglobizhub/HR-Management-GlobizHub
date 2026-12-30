"use client";

// User Access — branch-first permission control for admins.
// Grant each user access to specific branches BEFORE their module
// permissions apply: an empty branchAccess list means unrestricted
// (admins); a non-empty list limits every branch-scoped API to those
// branches. Server-side enforcement lives in branch-access.util.ts.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Copy, KeyRound, Loader2, RefreshCw, Save, Send, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useViewMode } from "@/context/ViewModeContext";
import { usePermissions } from "@/context/PermissionContext";
import { useBranchStore } from "@/store/useBranchStore";
import api from "@/lib/api";
import { employeesApi } from "@/lib/api/employees";
import { organizationApi } from "@/lib/api/organization";
import { useToast } from "@/components/ToastProvider";

const ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];
const err = (e: any, fallback: string) => e?.response?.data?.message ?? e?.message ?? fallback;

interface Emp {
  id: string;
  firstName: string;
  lastName: string;
  employeeCode: string | null;
  role: string;
  email?: string | null;
  branchId?: string | null;
  branch?: { id: string; name: string; isHeadquarters?: boolean } | null;
  department?: { name?: string } | null;
  branchAccess?: string[];
  employmentStatus?: string;
}

interface LoginAccessState {
  loginUsername: string | null;
  suggestedUsername: string;
  hasEmail: boolean;
  pendingInvite: boolean;
  employmentStatus: string | null;
}

function UserAccessPageInner() {
  const { user } = useViewMode();
  const { toast } = useToast();
  const qc = useQueryClient();
  // v3.9.8: honour the navbar branch selector — the list only shows people
  // from the selected branch (server-side filter) instead of all branches.
  const { selectedBranchId, selectedBranchName } = useBranchStore();
  const [editing, setEditing] = useState<Emp | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [copyFrom, setCopyFrom] = useState("");
  const [search, setSearch] = useState("");

  const { canAccessModule } = usePermissions();
  const effectiveRoles = Array.from(
    new Set([
      ...(user?.role ? [user.role] : []),
      ...(Array.isArray((user as any)?.extraRoles) ? (user as any).extraRoles : []),
      ...(Array.isArray((user as any)?.effectiveRoles) ? (user as any).effectiveRoles : []),
    ]),
  );
  const isAdmin =
    effectiveRoles.some((r) => ADMIN_ROLES.includes(String(r))) ||
    canAccessModule("user_access");

  const empsQ = useQuery({
    queryKey: ["userAccessEmployees", selectedBranchId],
    queryFn: async () => {
      const d = await employeesApi.getAll({
        status: "ALL",
        ...(selectedBranchId && selectedBranchId !== "all" ? { branchId: selectedBranchId } : {}),
      });
      return (Array.isArray(d) ? d : d?.data ?? []) as Emp[];
    },
    enabled: isAdmin,
  });
  const branchesQ = useQuery({
    queryKey: ["userAccessBranches"],
    queryFn: () => organizationApi.getBranches(),
    enabled: isAdmin,
  });

  const employees = useMemo(() => empsQ.data ?? [], [empsQ.data]);
  const branches: any[] = (branchesQ.data as any[]) ?? [];
  const branchName = (id?: string | null) => {
    const b = branches.find((x) => x.id === id);
    return b ? `${b.name}${b.isHeadquarters ? " (HQ)" : ""}` : "—";
  };
  const filtered = useMemo(() => {
    const t = search.trim().toLowerCase();
    if (!t) return employees;
    return employees.filter((e) =>
      `${e.firstName} ${e.lastName} ${e.employeeCode ?? ""}`.toLowerCase().includes(t),
    );
  }, [employees, search]);

  const saveM = useMutation({
    mutationFn: (p: { id: string; branchAccess: string[] }) => employeesApi.update(p.id, { branchAccess: p.branchAccess }),
    onSuccess: () => {
      toast({ title: "Branch access saved" });
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["userAccessEmployees"] });
      qc.invalidateQueries({ queryKey: ["headerBranches"] });
    },
    onError: (e) => toast({ title: "Could not save", description: err(e, ""), variant: "destructive" }),
  });

  const openEdit = (e: Emp) => {
    setEditing(e);
    setSelected(e.branchAccess ?? []);
    setCopyFrom("");
  };

  // ── Employee logins: issue username + password (admin-issued credentials).
  // Backend: GET/PUT /employees/:id/login-access — password is returned
  // exactly once when auto-generated.
  const [loginEmp, setLoginEmp] = useState<Emp | null>(null);
  const [loginState, setLoginState] = useState<LoginAccessState | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [issuedPassword, setIssuedPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const openLogin = async (e: Emp) => {
    setLoginEmp(e);
    setIssuedPassword(null);
    setCopied(false);
    setLoginPassword("");
    setAutoGenerate(true);
    setLoginLoading(true);
    try {
      const d = await employeesApi.getLoginAccess(e.id);
      const s = d as LoginAccessState;
      setLoginState(s);
      setLoginUsername(s.suggestedUsername || "");
    } catch (e) {
      // `err` is the shared error-message helper — the catch var must not shadow it
      toast({ title: "Could not load login access", description: err(e, ""), variant: "destructive" });
      setLoginEmp(null);
    } finally {
      setLoginLoading(false);
    }
  };

  const saveLogin = useMutation({
    mutationFn: (p: { id: string; loginUsername?: string; password?: string; autoGenerate?: boolean }) =>
      employeesApi.updateLoginAccess(p.id, {
        loginUsername: p.loginUsername || undefined,
        password: p.autoGenerate ? undefined : p.password || undefined,
        autoGenerate: p.autoGenerate,
      }),
    onSuccess: (res: any) => {
      setIssuedPassword(res?.generatedPassword ?? null);
      if (!res?.generatedPassword) {
        toast({ title: "Login updated", description: "The employee can log in with the password you set." });
        setLoginEmp(null);
      } else {
        toast({ title: "Login issued", description: "Copy the password now — it is shown only once." });
      }
      qc.invalidateQueries({ queryKey: ["userAccessEmployees"] });
    },
    onError: (e) => toast({ title: "Could not save login", description: err(e, ""), variant: "destructive" }),
  });

  const copyPassword = async () => {
    if (!issuedPassword) return;
    try {
      await navigator.clipboard.writeText(issuedPassword);
      setCopied(true);
    } catch {
      /* clipboard unavailable — user can select manually */
    }
  };

  if (!isAdmin) {
    return (
      <div className="p-4 md:p-8 max-w-6xl mx-auto">
        <Card>
          <CardContent className="p-10 text-center">
            <ShieldCheck className="h-6 w-6 mx-auto text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">Only Admins/HR can manage user access.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="p-2 rounded-lg bg-primary/10">
          <Building2 className="h-5 w-5 text-primary" />
        </span>
        <div className="min-w-0">
          <h1 className="type-title-2 font-semibold">User Access</h1>
          <p className="text-sm text-label-secondary">
            Branch access comes first — a user only ever sees data for their allowed branches, then their module
            permissions apply. Empty list = unrestricted (all branches).
          </p>
          <p className="text-xs text-label-secondary mt-1 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted border border-border text-[10px] font-semibold text-foreground">
              <Building2 className="h-3 w-3 text-primary" />
              Showing: {selectedBranchId === "all" ? "All Branches" : selectedBranchName}
            </span>
            <span className="hidden sm:inline">— switch branches from the navbar selector.</span>
          </p>
        </div>
        <Input
          placeholder="Search employee…"
          className="ml-auto w-full sm:w-56"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Users &amp; their branch scope</CardTitle></CardHeader>
        <CardContent>
          {empsQ.isLoading ? (
            <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="text-left text-muted-foreground text-xs">
                    <th className="py-2">Employee</th>
                    <th className="py-2">Role</th>
                    <th className="py-2">Own branch</th>
                    <th className="py-2">Allowed branches</th>
                    <th className="py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="py-2">
                        <span className="font-medium">{e.firstName} {e.lastName}</span>
                        <span className="text-xs text-muted-foreground ml-1">({e.employeeCode})</span>
                      </td>
                      <td className="py-2 text-xs">{e.role}</td>
                      <td className="py-2 text-xs">{branchName(e.branchId || e.branch?.id)}</td>
                      <td className="py-2">
                        {["SUPER_ADMIN", "OWNER", "HR_HEAD"].includes(String(e.role)) ? (
                          <Badge
                            variant="outline"
                            className="bg-indigo-500/10 text-indigo-600 border-indigo-500/30"
                            title="System role has unrestricted access unless scoped via HR Branch Access on the employee profile"
                          >
                            All branches (system role)
                          </Badge>
                        ) : !e.branchAccess || e.branchAccess.length === 0 ? (
                          <Badge variant="outline" className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30">
                            All branches
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {e.branchAccess.map((id) => branchName(id)).join(", ")}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <Button size="sm" variant="outline" onClick={() => openEdit(e)}>Manage</Button>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">No employees match.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Employee logins — issue username + password without email */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" /> Employee logins (username &amp; password)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground mb-3">
            Issue or reset the username and password an employee uses to sign in. Employees without an office email
            (e.g. field staff) log in with their username or employee code. Auto-generated passwords are shown once.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-muted-foreground text-xs">
                  <th className="py-2">Employee</th>
                  <th className="py-2">Email</th>
                  <th className="py-2">Status</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e) => (
                  <tr key={e.id} className="border-t">
                    <td className="py-2">
                      <span className="font-medium">{e.firstName} {e.lastName}</span>
                      <span className="text-xs text-muted-foreground ml-1">({e.employeeCode})</span>
                    </td>
                    <td className="py-2 text-xs text-muted-foreground">{e.email || "—"}</td>
                    <td className="py-2">
                      {e.employmentStatus === "INVITED" ? (
                        <Badge variant="outline" className="bg-amber-500/15 text-amber-600 border-amber-500/30">Invite pending</Badge>
                      ) : e.employmentStatus === "ACTIVE" ? (
                        <Badge variant="outline" className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30">Active</Badge>
                      ) : (
                        <Badge variant="outline">{e.employmentStatus || "—"}</Badge>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <Button size="sm" variant="outline" onClick={() => openLogin(e)}>
                        <KeyRound className="h-3.5 w-3.5 mr-1.5" /> Set login
                      </Button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">No employees match.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Branch access — {editing?.firstName} {editing?.lastName}</DialogTitle>
            <DialogDescription>
              Tick the branches this user may see. Leave everything unticked for unrestricted access (admins).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Copy from another user</label>
              <select
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                value={copyFrom}
                onChange={(ev) => {
                  const other = employees.find((x) => x.id === ev.target.value);
                  setSelected(other?.branchAccess ? [...other.branchAccess] : []);
                  setCopyFrom(ev.target.value);
                }}
              >
                <option value="">Select a user to copy from…</option>
                {employees.filter((x) => x.id !== editing?.id).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.firstName} {x.lastName} — {x.branchAccess?.length ? `${x.branchAccess.length} branch(es)` : "all branches"}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {branches.map((b) => (
                <label key={b.id} className="flex items-center gap-2 rounded-md border p-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--primary)]"
                    checked={selected.includes(b.id)}
                    onChange={(ev) =>
                      setSelected(ev.target.checked ? [...selected, b.id] : selected.filter((id) => id !== b.id))
                    }
                  />
                  {b.name}{b.isHeadquarters ? " (HQ)" : ""}
                </label>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={saveM.isPending} onClick={() => saveM.mutate({ id: editing!.id, branchAccess: selected })}>
              {saveM.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
              Save access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Employee login dialog */}
      <Dialog open={!!loginEmp} onOpenChange={(v) => !v && setLoginEmp(null)}>
        <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Login access — {loginEmp?.firstName} {loginEmp?.lastName}</DialogTitle>
            <DialogDescription>
              {loginLoading
                ? "Loading current login access…"
                : issuedPassword
                  ? "Share these credentials securely — the password is shown only once."
                  : "Set the username and password this employee uses to sign in."}
            </DialogDescription>
          </DialogHeader>

          {issuedPassword ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Username</span>
                  <span className="font-mono font-semibold">{loginUsername}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Password</span>
                  <span className="font-mono font-semibold">{issuedPassword}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={copyPassword}>
                  <Copy className="h-3.5 w-3.5 mr-1.5" /> {copied ? "Copied" : "Copy password"}
                </Button>
                {/* v3.37.0 — share the fresh credentials on WhatsApp (staff
                    without email get their login on their mobile number). */}
                {(() => {
                  const digits = String((loginState as any)?.phone || "").replace(/\D/g, "");
                  const target = digits.length === 10 ? `91${digits}` : digits;
                  if (!target) return null;
                  const msg = [
                    `Hi ${loginEmp?.firstName || ""} 👋`,
                    "",
                    `Your HR portal login details:`,
                    `🔗 Login page: ${typeof window !== "undefined" ? window.location.origin : ""}/login`,
                    `👤 Login ID: ${loginUsername || loginEmp?.employeeCode || ""}`,
                    `🔑 Password: ${issuedPassword}`,
                    "",
                    `Please change your password after first login.`,
                  ].join("\n");
                  return (
                    <Button
                      size="sm"
                      className="bg-[#25D366] hover:bg-[#1fbf5b] text-white border-0"
                      onClick={() => window.open(`https://wa.me/${target}?text=${encodeURIComponent(msg)}`, "_blank")}
                    >
                      <Send className="h-3.5 w-3.5 mr-1.5" /> Share on WhatsApp
                    </Button>
                  );
                })()}
                <Button size="sm" onClick={() => setLoginEmp(null)}>Done</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {loginState && (
                <div className="text-xs text-muted-foreground space-y-1">
                  <div>
                    Email: {loginState.hasEmail ? "on file" : "none — username login"}
                    {loginState.pendingInvite && " · invite still pending (issuing a password activates the account)"}
                  </div>
                </div>
              )}
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Login username</label>
                <Input
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="e.g. rahul.k or EMP014"
                />
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--primary)]"
                  checked={autoGenerate}
                  onChange={(ev) => setAutoGenerate(ev.target.checked)}
                />
                Auto-generate a strong password (recommended)
              </label>
              {!autoGenerate && (
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Password (min 6 characters)</label>
                  <Input
                    type="text"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Set a password to share with the employee"
                  />
                </div>
              )}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <RefreshCw className="h-3.5 w-3.5" /> Issuing credentials re-activates any pending invite immediately.
              </div>
            </div>
          )}
          <DialogFooter>
            {!issuedPassword && (
              <>
                <Button variant="outline" onClick={() => setLoginEmp(null)}>Cancel</Button>
                <Button
                  disabled={saveLogin.isPending || loginLoading || (!autoGenerate && loginPassword.length < 6)}
                  onClick={() =>
                    saveLogin.mutate({
                      id: loginEmp!.id,
                      loginUsername,
                      password: loginPassword,
                      autoGenerate,
                    })
                  }
                >
                  {saveLogin.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <KeyRound className="h-4 w-4 mr-1.5" />}
                  Issue login
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function UserAccessPage() {
  return <UserAccessPageInner />;
}
