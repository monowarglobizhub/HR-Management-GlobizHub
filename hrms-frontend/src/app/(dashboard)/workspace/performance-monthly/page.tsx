"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ModuleGate from "@/components/ModuleGate";
import { useViewMode } from "@/context/ViewModeContext";
import { performanceApi } from "@/lib/api/performance";
import { OverviewTab, TargetsTab } from "./tabs-overview-targets";
import { ApprovalsTab, QueriesTab, ReportsTab, ReviewTab } from "./tabs-flow";

const ADMIN_ROLES = ["SUPER_ADMIN", "OWNER", "HR_HEAD"];

function PageInner() {
  const { user, activeRole } = useViewMode();
  const isAdmin = ADMIN_ROLES.includes(user?.role) && activeRole !== "EMPLOYEE";
  const isManagerOrAbove = isAdmin || user?.role === "MANAGER";

  const cyclesQ = useQuery({ queryKey: ["performanceCycles"], queryFn: performanceApi.cycles });
  const [cycleId, setCycleId] = useState<string>("");

  if (cyclesQ.isLoading) {
    return (
      <ModuleGate moduleKey="performance_monthly">
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </ModuleGate>
    );
  }

  const cycles = cyclesQ.data ?? [];
  const selected = cycles.find((c) => c.id === cycleId) ?? cycles[0];

  return (
    // v3.9.7: gate on the self-service key, NOT "appraisal" — employees submit
    // their own monthly targets here even without the full performance module.
    <ModuleGate moduleKey="performance_monthly">
      <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <span className="p-2 rounded-lg bg-primary/10">
              <CalendarCheck className="h-5 w-5 text-primary" />
            </span>
            <div>
              <h1 className="type-title-2 font-semibold">Monthly Targets &amp; Performance Review</h1>
              <p className="text-sm text-label-secondary">
                Assign targets, acknowledge, self-assess, review, approve, close — one date per operation.
              </p>
            </div>
          </div>
          {cycles.length > 0 && (
            <select
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={selected?.id ?? ""}
              onChange={(e) => setCycleId(e.target.value)}
            >
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.status}
                </option>
              ))}
            </select>
          )}
        </div>

        {cycles.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center space-y-3">
              <p className="font-medium">No performance cycles yet</p>
              <p className="text-sm text-label-secondary">
                {isAdmin
                  ? "Create your first monthly cycle below — every operation gets its own date window."
                  : "Your HR/Admin has not set up a monthly target cycle yet. Check back soon."}
              </p>
            </CardContent>
          </Card>
        ) : selected ? (
          <Tabs defaultValue="overview" className="space-y-4">
            <TabsList className="flex-wrap h-auto">
              <TabsTrigger value="overview">Cycle</TabsTrigger>
              <TabsTrigger value="targets">Targets</TabsTrigger>
              <TabsTrigger value="review">Review</TabsTrigger>
              <TabsTrigger value="approvals">Approvals</TabsTrigger>
              <TabsTrigger value="queries">Queries</TabsTrigger>
              <TabsTrigger value="reports">Reports &amp; Analytics</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">
              <OverviewTab selected={selected} cycles={cycles} isAdmin={isAdmin} />
            </TabsContent>
            <TabsContent value="targets">
              <TargetsTab selected={selected} isAdmin={isAdmin} isManagerOrAbove={isManagerOrAbove} user={user} />
            </TabsContent>
            <TabsContent value="review">
              <ReviewTab selected={selected} isAdmin={isAdmin} isManagerOrAbove={isManagerOrAbove} user={user} />
            </TabsContent>
            <TabsContent value="approvals">
              <ApprovalsTab selected={selected} isAdmin={isAdmin} />
            </TabsContent>
            <TabsContent value="queries">
              <QueriesTab selected={selected} isAdmin={isAdmin} isManagerOrAbove={isManagerOrAbove} user={user} />
            </TabsContent>
            <TabsContent value="reports">
              <ReportsTab selected={selected} isAdmin={isAdmin} user={user} />
            </TabsContent>
          </Tabs>
        ) : null}
      </div>
    </ModuleGate>
  );
}

export default function PerformanceMonthlyPage() {
  return <PageInner />;
}
