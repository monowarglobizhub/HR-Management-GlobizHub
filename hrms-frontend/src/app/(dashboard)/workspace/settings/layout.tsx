"use client";

// ============================================================
// Settings second sidebar (v3.36.0)
// ============================================================
// Wraps every page under /workspace/settings with a persistent
// secondary navigation rail, replacing the old in-page tile grid that
// made the settings area hard to move around. In-page sections switch
// via the ?tab= query param; dedicated sub-pages (branches, holidays,
// user access…) navigate directly. Collapses to a horizontally
// scrollable chip bar on small screens.
// ============================================================

import React, { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, Settings } from "lucide-react";
import { getSettingsNavGroups } from "@/components/settings/settingsNav";
import { useViewMode } from "@/context/ViewModeContext";

function SettingsSecondSidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useViewMode();
  const activeTab = searchParams?.get("tab") ?? "general";
  const isRoot = pathname === "/workspace/settings";
  const groups = getSettingsNavGroups(user?.role);

  const itemCls = (active: boolean) =>
    `flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
      active
        ? "bg-primary/10 text-primary font-semibold"
        : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
    }`;

  return (
    <aside className="hidden lg:flex w-[248px] shrink-0 flex-col gap-4 border-r border-border/70 bg-muted/20 px-3 py-4 lg:sticky lg:top-14 lg:self-start lg:max-h-[calc(100vh-4.5rem)] lg:overflow-y-auto">
      <div className="flex items-center gap-2 px-1.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Settings className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold leading-tight text-foreground">Settings</p>
          <p className="text-[11px] leading-tight text-muted-foreground">
            Company configuration
          </p>
        </div>
      </div>

      {!isRoot && (
        <Link
          href="/workspace/settings"
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All settings
        </Link>
      )}

      {groups.map((group) => (
        <div key={group.title} className="space-y-0.5">
          <p className="px-2.5 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground/70">
            {group.title}
          </p>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = item.tab
              ? isRoot && activeTab === item.tab
              : pathname === item.href;
            return (
              <Link
                key={item.label}
                href={item.tab ? `/workspace/settings?tab=${item.tab}` : item.href!}
                className={itemCls(active)}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block leading-tight">{item.label}</span>
                  {item.desc ? (
                    <span className="mt-0.5 block truncate text-[11px] font-normal leading-tight opacity-80">
                      {item.desc}
                    </span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </div>
      ))}
    </aside>
  );
}

function MobileSettingsChips() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useViewMode();
  const activeTab = searchParams?.get("tab") ?? "general";
  const isRoot = pathname === "/workspace/settings";
  const groups = getSettingsNavGroups(user?.role);

  return (
    <div className="lg:hidden border-b border-border/70 bg-muted/20 px-3 py-2">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {!isRoot && (
          <Link
            href="/workspace/settings"
            className="flex-none inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground"
          >
            <ArrowLeft className="h-3 w-3" /> All settings
          </Link>
        )}
        {groups.flatMap((g) => g.items).map((item) => {
          const Icon = item.icon;
          const active = item.tab
            ? isRoot && activeTab === item.tab
            : pathname === item.href;
          return (
            <Link
              key={item.label}
              href={item.tab ? `/workspace/settings?tab=${item.tab}` : item.href!}
              className={`flex-none inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                active
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 w-full flex-col lg:flex-row">
      {/* v3.36.0 — useSearchParams inside client nav needs a Suspense
          boundary for prerendering. */}
      <Suspense fallback={null}>
        <SettingsSecondSidebar />
        <MobileSettingsChips />
      </Suspense>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
