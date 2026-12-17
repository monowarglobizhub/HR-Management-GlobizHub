"use client";

/**
 * v3.35.0 — dedicated Branches page (direct Core HR sidebar item).
 *
 * Branches (office locations with attendance geofences) were previously only
 * editable inside the Company Settings tab. This page gives Core HR a direct
 * list with inline create/delete; geofence/Wi-Fi/IP policy editing stays in
 * the full settings page.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { organizationApi } from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Trash2,
  Loader2,
  MapPin,
  Building2,
  Search,
  Star,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export default function BranchesPage() {
  const queryClient = useQueryClient();

  // v3.38.1 — per-branch clock-out policy: within geofence radius vs any location
  const toggleClockOutRadius = (branch: any) =>
    organizationApi
      .updateBranch(branch.id, {
        clockOutRadiusEnforced: branch.clockOutRadiusEnforced === false,
      })
      .then(() => queryClient.invalidateQueries({ queryKey: ["branches"] }));
  const [newName, setNewName] = useState("");
  const [newCity, setNewCity] = useState("");
  const [search, setSearch] = useState("");

  const { data: branches, isLoading } = useQuery({
    queryKey: ["branches"],
    queryFn: () => organizationApi.getBranches(),
  });

  const createMutation = useMutation({
    mutationFn: (data: { name: string; city?: string }) =>
      organizationApi.createBranch({ name: data.name, city: data.city }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      setNewName("");
      setNewCity("");
    },
    onError: (err: any) => alert(err.response?.data?.message || "Failed to add branch"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => organizationApi.deleteBranch(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["branches"] }),
    onError: (err: any) => alert(err.response?.data?.message || "Failed to delete branch"),
  });

  const filtered = useMemo(() => {
    const list = branches || [];
    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter(
      (b: any) =>
        (b.name || "").toLowerCase().includes(q) ||
        (b.city || "").toLowerCase().includes(q),
    );
  }, [branches, search]);

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Branches
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Office locations used for attendance geofences, holidays and employee assignment. Geofence / Wi-Fi policies are edited in Company Settings.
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
      <Card>
        <CardContent className="p-4">
          <p className="text-xs font-semibold text-foreground mb-2.5">Add a branch</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Branch name (e.g. Mumbai HQ)"
              className="flex-1"
            />
            <Input
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              placeholder="City (optional)"
              className="sm:w-44"
            />
            <Button
              onClick={() =>
                newName.trim() && createMutation.mutate({ name: newName.trim(), city: newCity.trim() || undefined })
              }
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
        </CardContent>
      </Card>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search branches by name or city…"
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Building2 className="size-8 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground mt-2">
              {(branches || []).length === 0 ? "No branches yet" : "No branches match your search"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {(branches || []).length === 0
                ? "Add your first office location above."
                : "Try a different search term."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filtered.map((branch: any) => (
            <Card key={branch.id} className="group">
              <CardContent className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 flex items-start gap-3">
                  <div className="size-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                    <MapPin className="size-4.5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate flex items-center gap-1.5">
                      {branch.name}
                      {branch.isHeadquarters && (
                        <Badge variant="secondary" className="text-[10px] gap-0.5">
                          <Star className="size-2.5" /> HQ
                        </Badge>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">
                      {[branch.city, branch.address].filter(Boolean).join(" · ") || "No address set"}
                    </p>
                    {branch.allowedRadiusMeters != null && (
                      <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                        Geofence radius: {branch.allowedRadiusMeters} m
                      </p>
                    )}
                    <div className="mt-1.5">
                      <Badge
                        variant={branch.clockOutRadiusEnforced === false ? "secondary" : "default"}
                        className="text-[10px] cursor-pointer"
                        title="Click to switch this branch's clock-out policy"
                        onClick={() => toggleClockOutRadius(branch)}
                      >
                        {branch.clockOutRadiusEnforced === false
                          ? "Clock-out: any location"
                          : "Clock-out: within radius"}
                      </Badge>
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 shrink-0"
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete branch "${branch.name}"? Departments linked to it will be unassigned.`)) {
                      deleteMutation.mutate(branch.id);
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

      {(branches || []).length > 0 && (
        <p className="text-xs text-muted-foreground">
          <Badge variant="secondary">{(branches || []).length}</Badge>{" "}
          branch{(branches || []).length === 1 ? "" : "es"} in total.
        </p>
      )}
    </div>
  );
}
