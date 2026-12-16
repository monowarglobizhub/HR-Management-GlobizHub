"use client";

/**
 * v3.35.0 — dedicated Departments page (direct Core HR sidebar item).
 *
 * Previously departments were only editable deep inside the Company Settings
 * tab, and the list there was reported as not showing. This page gives Core
 * HR a reliable, always-visible departments list with inline create/delete
 * against the same /organization/departments endpoints.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { organizationApi } from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Loader2, Building2, Network, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export default function DepartmentsPage() {
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState("");
  const [search, setSearch] = useState("");

  const { data: departments, isLoading } = useQuery({
    queryKey: ["departments"],
    queryFn: () => organizationApi.getDepartments(),
  });

  const createMutation = useMutation({
    mutationFn: (name: string) => organizationApi.createDepartment({ name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      setNewName("");
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to add department"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteDepartment(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["departments"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to delete department"),
  });

  const filtered = useMemo(() => {
    const list = departments || [];
    if (!search.trim()) return list;
    return list.filter((d: any) =>
      (d.name || "").toLowerCase().includes(search.trim().toLowerCase()),
    );
  }, [departments, search]);

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Departments
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Teams and functions across your organization — used for org chart, access grants and approval chains.
          </p>
        </div>
        <Link
          href="/workspace/settings"
          className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Full organization settings →
        </Link>
      </div>

      {/* Inline create */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search departments…"
            className="pl-9"
          />
        </div>
        <div className="flex gap-2">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newName.trim()) createMutation.mutate(newName.trim());
            }}
            placeholder="New department name…"
            className="sm:w-56"
          />
          <Button
            onClick={() => newName.trim() && createMutation.mutate(newName.trim())}
            disabled={!newName.trim() || createMutation.isPending}
          >
            {createMutation.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plus className="size-4" />
            )}
            Add
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Network className="size-8 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground mt-2">
              {(departments || []).length === 0
                ? "No departments yet"
                : "No departments match your search"}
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
          {filtered.map((dept: any) => (
            <Card key={dept.id} className="group">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-3">
                  <div className="size-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                    <Building2 className="size-4.5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {dept.name}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {dept.branch ? `Branch: ${dept.branch.name}` : "Company-wide"}
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 shrink-0"
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete department "${dept.name}"?`)) {
                      deleteMutation.mutate(dept.id);
                    }
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {(departments || []).length > 0 && (
        <p className="text-xs text-muted-foreground">
          <Badge variant="secondary">{(departments || []).length}</Badge>{" "}
          department{(departments || []).length === 1 ? "" : "s"} in total.
        </p>
      )}
    </div>
  );
}
