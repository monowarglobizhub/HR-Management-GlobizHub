"use client";

// User Access — branch-first permission control for admins.
// Grant each user access to specific branches BEFORE their module
// permissions apply: an empty branchAccess list means unrestricted
// (admins); a non-empty list limits every branch-scoped API to those
// branches. Server-side enforcement lives in branch-access.util.ts.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Loader2, Save, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useViewMode } from "@/context/ViewModeContext";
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
  branchId?: string | null;
  branch?: { id: string; name: string; isHeadquarters?: boolean } | null;
  department?: { name?: string } | null;
  branchAccess?: string[];
  employmentStatus?: string;
}

function UserAccessPageInner() {
  const { user } = useViewMode();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Emp | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [copyFrom, setCopyFrom] = useState("");
  const [search, setSearch] = useState("");

  const isAdmin = ADMIN_ROLES.includes(user?.role);

  const empsQ = useQuery({
    queryKey: ["userAccessEmployees"],
    queryFn: async () => {
      const d = await employeesApi.getAll({ status: "ALL" });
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
                        {!e.branchAccess || e.branchAccess.length === 0 ? (
                          <Badge variant="outline" className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30">All branches</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">{e.branchAccess.map((id) => branchName(id)).join(", ")}</span>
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
    </div>
  );
}

export default function UserAccessPage() {
  return <UserAccessPageInner />;
}
