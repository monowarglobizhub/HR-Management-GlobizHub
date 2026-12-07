"use client";

// src/components/HeaderBranchControl.tsx
// Navbar branch control: admins/HR get a branch selector (company-wide or a
// single branch drives branch-wise dashboards); regular employees see their
// own branch name.

import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronDown, Network } from "lucide-react";
import { organizationApi } from "@/lib/api/organization";
import { useBranchStore } from "@/store/useBranchStore";
import { useViewMode } from "@/context/ViewModeContext";

const ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD", "MANAGER"];

export default function HeaderBranchControl() {
  const { user, activeRole } = useViewMode();
  const { selectedBranchId, setSelectedBranch } = useBranchStore();

  const isAdminish = ADMIN_ROLES.includes(activeRole || "");
  const myBranch = (user as any)?.department?.branch as
    | { id: string; name: string; isHeadquarters?: boolean }
    | undefined;

  const { data: allBranches = [] } = useQuery({
    queryKey: ["headerBranches"],
    queryFn: () => organizationApi.getBranches(),
    staleTime: 5 * 60 * 1000,
    enabled: isAdminish,
  });

  // Branch-first permissions: a user with branchAccess set may only see (and
  // therefore select) those branches. [] = unrestricted (admins).
  const branchAccess: string[] = (user as any)?.branchAccess ?? [];
  const unrestricted =
    ["SUPER_ADMIN", "OWNER", "HR_HEAD"].includes((user as any)?.role) ||
    branchAccess.length === 0;
  const branches = unrestricted
    ? allBranches
    : allBranches.filter((b: any) => branchAccess.includes(b.id));

  // EMPLOYEE (and other non-admin roles): show own branch chip
  if (!isAdminish) {
    if (!myBranch) return null;
    return (
      <span
        className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-[11px] font-medium border border-border max-w-[180px]"
        title={`Branch: ${myBranch.name}`}
      >
        <Building2 className="h-3 w-3 shrink-0" />
        <span className="truncate">{myBranch.name}</span>
      </span>
    );
  }

  // ADMIN / HR / MANAGER: branch selector driving branch-wise views
  return (
    <span className="hidden lg:inline-flex items-center rounded-md bg-muted border border-border text-[11px] font-medium overflow-hidden">
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-primary">
        <Network className="h-3 w-3" />
      </span>
      <select
        aria-label="Branch selector"
        value={selectedBranchId}
        onChange={(e) => {
          const id = e.target.value;
          const b = branches.find((x: any) => x.id === id);
          setSelectedBranch(id, id === "all" ? "All Branches" : b?.name || "Branch");
        }}
        // appearance-none: the native <select> chevron rendered a SECOND arrow
        // next to our ChevronDown icon — hide the native one, keep ours.
        className="appearance-none bg-transparent text-muted-foreground font-medium text-[11px] py-0.5 pr-1 max-w-[170px] focus:outline-none cursor-pointer"
      >
        <option value="all">All Branches</option>
        {branches.map((b: any) => (
          <option key={b.id} value={b.id}>
            {b.name}
            {b.isHeadquarters ? " (HQ)" : ""}
          </option>
        ))}
      </select>
      <ChevronDown className="h-3 w-3 text-muted-foreground mr-1.5" />
    </span>
  );
}
