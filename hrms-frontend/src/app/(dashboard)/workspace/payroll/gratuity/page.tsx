"use client";

import ModuleGate from "@/components/ModuleGate";
import { PiggyBank } from "lucide-react";
import GratuityCard from "@/components/payroll/GratuityCard";
import { PageHeader } from "@/components/ui/kit";

function GratuityPageInner() {
  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <PageHeader
        icon={PiggyBank}
        title="Gratuity (India)"
        badge={
          <span className="rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold px-2.5 py-1 border border-emerald-200">
            🇮🇳 India
          </span>
        }
        description="Payment of Gratuity Act 1972 — 15/26 estimate, ₹20L cap, 4.81% provision"
      />

      {/* v3.12.0 estimator card — moved here from Payroll Management (v3.15.0) */}
      <GratuityCard />
    </div>
  );
}

// Plan gate: gratuity rides on the "payroll" module (mirrors the route rule in
// src/lib/routes.ts and the sidebar entry).
export default function GratuityPage() {
  return (
    <ModuleGate moduleKey="payroll">
      <GratuityPageInner />
    </ModuleGate>
  );
}
