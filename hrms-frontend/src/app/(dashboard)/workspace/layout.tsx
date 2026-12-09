"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { MobileTabBar } from "@/components/MobileTabBar";
import { CopilotWidget } from "@/components/copilot/CopilotWidget";
import { MarqueeBar } from "@/components/MarqueeBar";
import RouteGuard from "@/components/RouteGuard";
import { Loader2 } from "lucide-react";
import { ViewModeProvider, useViewMode } from "@/context/ViewModeContext";
import { PermissionProvider } from "@/context/PermissionContext";
import { PlanModulesProvider } from "@/context/PlanModulesContext";

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, activeRole, isLoading } = useViewMode();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted && !isLoading) {
      const token = typeof window !== "undefined" ? localStorage.getItem("hrms_token") : null;
      if (!token || !user) {
        router.replace("/login");
        return;
      }
      // Two-phase registration gate: an organization that has not completed
      // its onboarding wizard cannot access the HRMS. /auth/me includes the
      // company with onboardingCompleted.
      const company: any = (user as any)?.company;
      if (company && company.onboardingCompleted === false) {
        router.replace("/register/wizard?phase=onboarding");
      }
    }
  }, [mounted, isLoading, user, router]);

  if (!mounted || isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-background overflow-hidden safe-area-top safe-area-left safe-area-right">
      {/* Desktop 260px translucent sidebar */}
      <Sidebar role={activeRole} className="hidden lg:flex" />

      <div className="flex flex-col flex-1 h-full min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto bg-background pb-20 lg:pb-6 momentum-scroll">
          {/* v3.16.0 — Announcements ticker above the page content for every
              employee; renders nothing on error / empty / dismissed */}
          <MarqueeBar />
          {/* Common access guard: shows the Unauthorized screen for any page
              the effective user's role/designation/plan does not include */}
          <RouteGuard>{children}</RouteGuard>
        </main>
        {/* Mobile / Capacitor bottom tab bar */}
        <MobileTabBar />
      </div>

      {/* Gpilot AI Assistant for User Guidance */}
      <CopilotWidget />
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <ViewModeProvider>
      <PermissionProvider>
        <PlanModulesProvider>
          <WorkspaceShell>{children}</WorkspaceShell>
        </PlanModulesProvider>
      </PermissionProvider>
    </ViewModeProvider>
  );
}
