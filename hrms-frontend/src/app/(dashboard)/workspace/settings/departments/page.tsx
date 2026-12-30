"use client";

/**
 * v3.41.0 — full Departments management page.
 *
 * Replaces the v3.35.0 create/delete-only list with complete department
 * management:
 *  • create / edit (name, branch, department head) — the head picker is a
 *    SEARCH-BY-NAME box (EmployeeSearchSelect), not a bare dropdown
 *  • manage members of a department (add by name search, remove)
 *  • per-branch department heads (v3.40.2 model): same department can have
 *    a different head per branch
 *  • delete with the usual confirmation
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { organizationApi } from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus, Trash2, Loader2, Building2, Network, Search, Pencil,
  Users, GitBranch, UserCog, X,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import EmployeeSearchSelect, {
  fullName, useEmployeesForPicker,
} from "@/components/ui/employee-search-select";

interface DeptRow {
  id: string;
  name: string;
  branchId?: string | null;
  branch?: { id: string; name: string } | null;
  headId?: string | null;
  head?: { id: string; firstName: string; lastName: string } | null;
  branchHeads?: {
    branchId: string;
    branch?: { id: string; name: string } | null;
    head: { id: string; firstName: string; lastName: string } | null;
  }[];
  _count?: { employees: number };
}

export default function DepartmentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");

  // dialog state
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DeptRow | null>(null);
  const [formName, setFormName] = useState("");
  const [formBranchId, setFormBranchId] = useState<string | null>(null);
  const [formHeadId, setFormHeadId] = useState<string | null>(null);

  const [membersDept, setMembersDept] = useState<DeptRow | null>(null);
  const [newMemberId, setNewMemberId] = useState<string | null>(null);

  const [branchHeadsDeptState, setBranchHeadsDept] = useState<DeptRow | null>(null);
  const [branchHeadTarget, setBranchHeadTarget] = useState<string | null>(null);
  const [branchHeadPick, setBranchHeadPick] = useState<string | null>(null);

  const { data: departments, isLoading } = useQuery({
    queryKey: ["departments"],
    queryFn: () => organizationApi.getDepartments(),
  });
  // Always derive the open dialog's department from the live query so
  // add/remove branch head updates appear instantly without reopening.
  const branchHeadsDept = useMemo(() => {
    if (!branchHeadsDeptState) return null;
    const list = (departments || []) as DeptRow[];
    return list.find((d) => d.id === branchHeadsDeptState.id) ?? branchHeadsDeptState;
  }, [branchHeadsDeptState, departments]);
  const { data: branches } = useQuery({
    queryKey: ["branches"],
    queryFn: () => organizationApi.getBranches(),
  });
  const { data: employees } = useEmployeesForPicker();

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["departments"] });
    queryClient.invalidateQueries({ queryKey: ["hierarchy"] });
  };

  const createMutation = useMutation({
    mutationFn: (data: { name: string; branchId?: string | null; headId?: string | null }) =>
      organizationApi.createDepartment(data),
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      setFormName(""); setFormBranchId(null); setFormHeadId(null);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to add department"),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: { name?: string; branchId?: string | null; headId?: string | null } }) =>
      organizationApi.updateDepartment(id, data),
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      setEditing(null);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to update department"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteDepartment(id),
    onSuccess: invalidate,
    onError: (err: any) => alert(err.response?.data?.message || "Failed to delete department"),
  });

  const { data: members } = useQuery({
    queryKey: ["department-members", membersDept?.id],
    queryFn: () => organizationApi.getDepartmentMembers(membersDept!.id),
    enabled: !!membersDept,
  });

  const addMemberMutation = useMutation({
    mutationFn: ({ id, employeeIds }: { id: string; employeeIds: string[] }) =>
      organizationApi.addDepartmentMembers(id, employeeIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["department-members", membersDept?.id] });
      invalidate();
      setNewMemberId(null);
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to add member"),
  });

  const removeMemberMutation = useMutation({
    mutationFn: ({ id, employeeId }: { id: string; employeeId: string }) =>
      organizationApi.removeDepartmentMember(id, employeeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["department-members", membersDept?.id] });
      invalidate();
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to remove member"),
  });

  const setBranchHeadMutation = useMutation({
    mutationFn: ({ id, branchId, headId }: { id: string; branchId: string; headId: string | null }) =>
      organizationApi.setDepartmentBranchHead(id, branchId, headId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      invalidate();
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to set branch head"),
  });

  const removeBranchHeadMutation = useMutation({
    mutationFn: ({ id, branchId }: { id: string; branchId: string }) =>
      organizationApi.removeDepartmentBranchHead(id, branchId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["departments"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to remove branch head"),
  });

  const filtered = useMemo(() => {
    const list = (departments || []) as DeptRow[];
    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter((d) => {
      const hay = [
        d.name,
        d.branch?.name ?? "",
        d.head ? fullName(d.head as any) : "",
      ].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [departments, search]);

  const openCreate = () => {
    setEditing(null);
    setFormName(""); setFormBranchId(null); setFormHeadId(null);
    setFormOpen(true);
  };

  const openEdit = (d: DeptRow) => {
    setEditing(d);
    setFormName(d.name);
    setFormBranchId(d.branchId ?? null);
    setFormHeadId(d.headId ?? null);
    setFormOpen(true);
  };

  const submitForm = () => {
    if (!formName.trim()) return;
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        data: {
          name: formName.trim(),
          branchId: formBranchId,
          headId: formHeadId,
        },
      });
    } else {
      createMutation.mutate({
        name: formName.trim(),
        branchId: formBranchId,
        headId: formHeadId,
      });
    }
  };

  const memberIds = useMemo(
    () => new Set(((members as any[]) || []).map((m) => m.id)),
    [members],
  );

  const memberName = (id?: string | null) => {
    const e = (employees || []).find((x: any) => x.id === id);
    return e ? fullName(e) : id;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Departments</h1>
          <p className="text-xs text-muted-foreground mt-1">
            Heads, members and per-branch leads — searchable by name everywhere. Used for the org hierarchy, roster supervision and approval chains.
          </p>
          <p className="text-[11px] text-sky-700 bg-sky-50 border border-sky-200 rounded-md px-2 py-1 mt-2 inline-block">
            Approval chain: employee&apos;s primary manager → additional reporting managers (on the employee) → department head / per-branch head → branch head.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/workspace/employees/org-chart" className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
            Org chart →
          </Link>
          <Button onClick={openCreate} size="sm">
            <Plus className="size-4 mr-1" /> Add department
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search departments, branches or heads…"
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Network className="size-8 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground mt-2">
              {(departments || []).length === 0 ? "No departments yet" : "No departments match your search"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {(departments || []).length === 0
                ? "Add your first department above — e.g. Engineering, Finance, Human Resources."
                : "Try a different search term."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filtered.map((dept) => (
            <Card key={dept.id} className="group">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-3">
                    <div className="size-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <Building2 className="size-4.5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{dept.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {dept.branch ? `Branch: ${dept.branch.name}` : "Company-wide"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="icon" variant="ghost" title="Edit department" onClick={() => openEdit(dept)}>
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      size="icon" variant="ghost" title="Delete department"
                      className="text-destructive hover:bg-destructive/10"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Delete department "${dept.name}"?`)) deleteMutation.mutate(dept.id);
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Head + members */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="secondary" className="gap-1">
                    <UserCog className="size-3" />
                    {dept.head ? fullName(dept.head as any) : "No head assigned"}
                  </Badge>
                  <Badge variant="outline" className="gap-1">
                    <Users className="size-3" />
                    {dept._count?.employees ?? 0} member{(dept._count?.employees ?? 0) === 1 ? "" : "s"}
                  </Badge>
                </div>

                {/* per-branch heads summary */}
                {(dept.branchHeads?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {dept.branchHeads!.map((bh) => (
                      <Badge key={bh.branchId} variant="outline" className="text-[10px] gap-1">
                        <GitBranch className="size-2.5" />
                        {bh.branch?.name}: {bh.head ? fullName(bh.head) : "—"}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setMembersDept(dept); setNewMemberId(null); }}>
                    <Users className="size-3 mr-1" /> Members
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setBranchHeadsDept(dept); setBranchHeadTarget(null); setBranchHeadPick(null); }}>
                    <GitBranch className="size-3 mr-1" /> Branch heads
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit department — ${editing.name}` : "Add department"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Department name</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Human Resources"
                onKeyDown={(e) => { if (e.key === "Enter") submitForm(); }}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Branch</Label>
              <select
                value={formBranchId ?? ""}
                onChange={(e) => setFormBranchId(e.target.value || null)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
              >
                <option value="">Company-wide (all branches)</option>
                {(branches || []).map((b: any) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Department head (reporting manager)
              </Label>
              <EmployeeSearchSelect
                employees={employees || []}
                value={formHeadId}
                onChange={setFormHeadId}
                placeholder="Search employee by name…"
                emptyLabel="No head (clear selection)"
              />
              <p className="text-[10px] text-muted-foreground">
                The head is the department's default reporting manager and anchors the org chart.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button
              onClick={submitForm}
              disabled={!formName.trim() || createMutation.isPending || updateMutation.isPending}
            >
              {(createMutation.isPending || updateMutation.isPending) ? (
                <Loader2 className="size-4 animate-spin" />
              ) : editing ? "Save changes" : "Add department"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Members dialog */}
      <Dialog open={!!membersDept} onOpenChange={(o) => !o && setMembersDept(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Members — {membersDept?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Add employee (search by name)
              </Label>
              <EmployeeSearchSelect
                employees={(employees || []).filter((e: any) => !memberIds.has(e.id))}
                value={newMemberId}
                onChange={setNewMemberId}
                placeholder="Search employee by name…"
                emptyLabel={undefined}
              />
              <Button
                size="sm" className="w-full"
                disabled={!newMemberId || addMemberMutation.isPending}
                onClick={() => newMemberId && membersDept && addMemberMutation.mutate({ id: membersDept.id, employeeIds: [newMemberId] })}
              >
                {addMemberMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4 mr-1" />}
                Add to department
              </Button>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-border divide-y divide-border">
              {((members as any[]) || []).length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">No members yet.</p>
              ) : (
                ((members as any[]) || []).map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="truncate">{fullName(m)}</span>
                    <button
                      className="text-muted-foreground hover:text-destructive shrink-0"
                      title="Remove from department"
                      onClick={() =>
                        membersDept && removeMemberMutation.mutate({ id: membersDept.id, employeeId: m.id })
                      }
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Branch heads dialog */}
      <Dialog open={!!branchHeadsDept} onOpenChange={(o) => !o && setBranchHeadsDept(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Per-branch heads — {branchHeadsDept?.name}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            The same department can have a different head in each branch — e.g. the Delhi HR lead and the Mumbai HR lead.
          </p>
          <div className="space-y-3 py-2 max-h-80 overflow-y-auto">
            {(branches || []).map((b: any) => {
              const mapping = branchHeadsDept?.branchHeads?.find((x) => x.branchId === b.id);
              return (
                <div key={b.id} className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium flex items-center gap-1.5">
                      <GitBranch className="size-3.5 text-muted-foreground" /> {b.name}
                    </span>
                    {mapping && (
                      <button
                        className="text-muted-foreground hover:text-destructive"
                        title="Remove branch head"
                        onClick={() =>
                          branchHeadsDept && removeBranchHeadMutation.mutate({ id: branchHeadsDept.id, branchId: b.id })
                        }
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                  {mapping?.head && (
                    <p className="text-xs text-muted-foreground">
                      Current: <span className="font-medium text-foreground">{fullName(mapping.head)}</span>
                    </p>
                  )}
                  {branchHeadTarget === b.id ? (
                    <div className="space-y-2">
                      <EmployeeSearchSelect
                        employees={employees || []}
                        value={branchHeadPick}
                        onChange={setBranchHeadPick}
                        placeholder="Search employee by name…"
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm" className="flex-1"
                          disabled={!branchHeadPick || setBranchHeadMutation.isPending}
                          onClick={() =>
                            branchHeadsDept && branchHeadPick &&
                            setBranchHeadMutation.mutate({ id: branchHeadsDept.id, branchId: b.id, headId: branchHeadPick })
                          }
                        >
                          {setBranchHeadMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : "Save"}
                        </Button>
                        <Button size="sm" variant="outline" className="flex-1" onClick={() => setBranchHeadTarget(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button size="sm" variant="outline" className="w-full h-7 text-xs" onClick={() => { setBranchHeadTarget(b.id); setBranchHeadPick(null); }}>
                      <UserCog className="size-3 mr-1" /> {mapping ? "Change head" : "Set head"}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
