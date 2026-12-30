"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { usePlatformAuth } from "@/context/PlatformAuthContext";
import {
  Menu,
  ExternalLink,
  User,
  LogOut,
  Search,
  Building2,
  BookOpen,
  FileText,
  Loader2,
} from "lucide-react";
import Link from "next/link";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { PlatformSidebar } from "./PlatformSidebar";
import { searchPlatform, openPlatformGuide } from "@/lib/platform-search";
import platformApi from "@/lib/platform-api";

interface OrgHit {
  id: string;
  name: string;
  activePlan?: string;
}

export function PlatformHeader() {
  const { user, logout } = usePlatformAuth();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // v3.34.0 — platform search bar: curated pages + setup-guide topics +
  // live organization lookup. Previously the console had no search at all,
  // so queries like "new setup guide" surfaced nothing.
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [orgHits, setOrgHits] = useState<OrgHit[]>([]);
  const [orgLoading, setOrgLoading] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const desktopWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileWrapRef = useRef<HTMLDivElement | null>(null);

  const { guideTopics, pages } = searchPlatform(query);

  // Live organization search (debounced 250ms)
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setOrgHits([]);
      setOrgLoading(false);
      return;
    }
    setOrgLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await platformApi.get("/platform/organizations", {
          params: { search: term, limit: 4 },
        });
        setOrgHits(res.data?.data || []);
      } catch {
        setOrgHits([]);
      } finally {
        setOrgLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  // Close on outside click / Esc / route change
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const inDesktop = desktopWrapRef.current?.contains(e.target as Node);
      const inMobile = mobileWrapRef.current?.contains(e.target as Node);
      if (!inDesktop && !inMobile) setSearchOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    setSearchOpen(false);
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
  }, [pathname]);

  const closeSearch = () => {
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setQuery("");
  };

  const openGuideTopic = (topicId?: string) => {
    closeSearch();
    openPlatformGuide(topicId);
  };

  const hasResults = guideTopics.length > 0 || pages.length > 0 || orgHits.length > 0 || query.trim().length > 0;

  const searchInput = (id: string) => (
    <input
      id={id}
      value={query}
      onChange={(e) => {
        setQuery(e.target.value);
        setSearchOpen(true);
      }}
      onFocus={() => setSearchOpen(true)}
      placeholder='Search platform, companies or "setup guide"…'
      className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
      aria-label="Search the platform console"
    />
  );

  const resultsPanel = hasResults && searchOpen && (
    <div className="absolute left-0 right-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
      {guideTopics.length > 0 && (
        <div className="p-2">
          <p className="px-2 pb-1 pt-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Setup guide</p>
          {guideTopics.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => openGuideTopic(t.id)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted transition-colors cursor-pointer"
            >
              <BookOpen className="size-4 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">
                  <span className="font-mono text-[10px] text-primary mr-1.5">S{t.step}</span>
                  {t.title}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{t.summary}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {orgHits.length > 0 && (
        <div className="border-t border-border p-2">
          <p className="px-2 pb-1 pt-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Organizations</p>
          {orgHits.map((o) => (
            <Link
              key={o.id}
              href={`/platform-admin/organizations/${o.id}`}
              onClick={closeSearch}
              className="flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-muted transition-colors"
            >
              <Building2 className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">{o.name}</span>
                {o.activePlan && (
                  <span className="block truncate text-xs text-muted-foreground">Plan: {o.activePlan}</span>
                )}
              </span>
            </Link>
          ))}
        </div>
      )}

      {pages.length > 0 && (
        <div className="border-t border-border p-2">
          <p className="px-2 pb-1 pt-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Pages</p>
          {pages.map((p) => (
            <Link
              key={p.href}
              href={p.href}
              onClick={closeSearch}
              className="flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-muted transition-colors"
            >
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">{p.label}</span>
                {p.sub && <span className="block truncate text-xs text-muted-foreground">{p.sub}</span>}
              </span>
            </Link>
          ))}
        </div>
      )}

      {query.trim() && guideTopics.length === 0 && pages.length === 0 && orgHits.length === 0 && !orgLoading && (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
          No matches. Try &quot;setup guide&quot;, a company name, or a page like &quot;coupons&quot;.
        </p>
      )}
      {orgLoading && (
        <p className="flex items-center justify-center gap-2 px-4 py-3 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Searching organizations…
        </p>
      )}
    </div>
  );

  return (
    <header className="relative h-16 flex items-center justify-between gap-3 px-3 sm:px-6 bg-card border-b border-border text-foreground flex-shrink-0 z-20 transition-all">
      {/* Left: Hamburger button for small screens & Environment breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Mobile Hamburger Drawer Trigger */}
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetTrigger
            className="lg:hidden inline-flex items-center justify-center size-9 rounded-xl border border-border bg-muted/40 hover:bg-muted text-foreground transition-colors cursor-pointer shrink-0"
            aria-label="Open Platform Navigation Menu"
          >
            <Menu className="size-4.5" />
          </SheetTrigger>
          <SheetContent
            side="left"
            className="p-0 w-[272px] data-[side=left]:w-[272px] data-[side=left]:sm:max-w-[272px] border-r border-border bg-card overflow-hidden"
          >
            <PlatformSidebar
              className="flex h-full w-[272px] border-0"
              onNavigate={() => setMobileMenuOpen(false)}
            />
          </SheetContent>
        </Sheet>

        {/* Live Status Indicator */}
        <div className="flex items-center gap-2">
          <div className="size-2 rounded-full bg-status-green animate-pulse" />
          <span className="text-xs font-bold tracking-wide text-foreground uppercase truncate">
            Platform Production
          </span>
        </div>
        <span className="hidden md:inline text-muted-foreground/40">/</span>
        <span className="hidden md:inline text-xs text-muted-foreground font-medium">SaaS Operations</span>
      </div>

      {/* Center: Search (desktop) */}
      <div ref={desktopWrapRef} className="relative hidden md:block flex-1 max-w-xl">
        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 focus-within:border-primary/50 transition-colors">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          {searchInput("platform-search-desktop")}
        </div>
        {resultsPanel}
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Mobile search trigger */}
        <button
          type="button"
          onClick={() => setMobileSearchOpen((v) => !v)}
          className="md:hidden inline-flex items-center justify-center size-9 rounded-xl border border-border bg-muted/40 hover:bg-muted transition-colors cursor-pointer"
          aria-label="Search"
        >
          <Search className="size-4" />
        </button>

        {/* Setup guide trigger */}
        <button
          type="button"
          onClick={() => openPlatformGuide()}
          title="Open the Platform Setup Guide"
          className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer shrink-0"
        >
          <BookOpen className="size-3.5" />
          <span className="hidden sm:inline">Setup Guide</span>
        </button>

        {/* Switch to Organization HRMS preview */}
        <Link
          href="/workspace/dashboard"
          target="_blank"
          rel="noreferrer"
          className="hidden sm:inline-flex h-9 items-center gap-1.5 px-3 rounded-lg text-xs font-semibold text-foreground bg-background hover:bg-muted border border-border transition-colors shadow-xs"
        >
          <span>Open Tenant Workspace</span>
          <ExternalLink className="size-3.5 text-muted-foreground" />
        </Link>

        {/* Admin Badge */}
        <div className="hidden sm:flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-muted/60 border border-border">
          <User className="size-3.5 text-primary shrink-0" />
          <span className="text-xs font-medium text-foreground max-w-[130px] sm:max-w-[200px] truncate">
            {user?.email || "superadmin@globizhr.com"}
          </span>
        </div>

        {/* Sign Out Button */}
        <button
          type="button"
          onClick={logout}
          title="Sign out of Platform Admin"
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold text-destructive bg-destructive/10 hover:bg-destructive/20 border border-destructive/20 transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="size-3.5" />
          <span className="hidden sm:inline">Exit</span>
        </button>
      </div>

      {/* Mobile search row */}
      {mobileSearchOpen && (
        <div className="absolute inset-x-0 top-16 z-30 border-b border-border bg-card p-3 md:hidden">
          <div ref={mobileWrapRef} className="relative">
            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              {searchInput("platform-search-mobile")}
            </div>
            {resultsPanel}
          </div>
        </div>
      )}
    </header>
  );
}
