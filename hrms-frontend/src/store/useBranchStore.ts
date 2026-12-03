"use client";

// src/store/useBranchStore.ts
// Branch selection for branch-wise dashboard/admin views ("all" = company-wide).

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface BranchFilterState {
  selectedBranchId: string; // "all" | Branch id
  selectedBranchName: string; // display name ("All Branches")
  setSelectedBranch: (id: string, name: string) => void;
  reset: () => void;
}

export const useBranchStore = create<BranchFilterState>()(
  persist(
    (set) => ({
      selectedBranchId: "all",
      selectedBranchName: "All Branches",
      setSelectedBranch: (selectedBranchId, selectedBranchName) =>
        set({ selectedBranchId, selectedBranchName }),
      reset: () => set({ selectedBranchId: "all", selectedBranchName: "All Branches" }),
    }),
    { name: "globizhr-branch-filter", storage: createJSONStorage(() => localStorage) },
  ),
);
