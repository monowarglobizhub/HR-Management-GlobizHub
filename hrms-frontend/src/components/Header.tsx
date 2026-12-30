"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api, { resolveAssetUrl } from "@/lib/api";
import { useRouter, usePathname } from "next/navigation";
import {
  Search,
  Bell,
  LogOut,
  Loader2,
  User,
  Shield,
  Menu,
  Check,
  Trash,
  Sun,
  Moon,
  Megaphone,
  AlertTriangle,
  Calendar,
  CalendarDays,
  Clock,
  FileText,
  Trash2,
  BookOpen,
  Building2,
  Network,
  BadgeCheck,
  Volume2,
  VolumeX,
} from "lucide-react";

import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import HeaderBranchControl from "@/components/HeaderBranchControl";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "./ui/sheet";
import Sidebar from "./Sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { NotificationListSkeleton } from "@/components/skeletons";
import { useToast } from "@/components/ToastProvider";
import { useViewMode } from "@/context/ViewModeContext";
import { useTheme } from "@/context/ThemeContext";
import { usePermissions } from "@/context/PermissionContext";
import {
  isNotificationSoundEnabled,
  notificationSoundKind,
  playNotificationSound,
  setNotificationSoundEnabled,
} from "@/lib/sound";

export default function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [prevPathname, setPrevPathname] = useState(pathname);

  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setOpen(false);
  }

  const { user, activeRole, isViewAsUser, setIsViewAsUser, isLoading } = useViewMode();
  const { theme, toggleTheme } = useTheme();
  // v3.35.3 — the navbar identity pill shows the user's designation once one
  // is set; "EMPLOYEE" (raw system role) remains the fallback until then.
  const { designation } = usePermissions();

  const handleLogout = async () => {
    try {
      await api.post("/auth/logout", {});
    } catch (err) {
      console.error("Failed to log logout action on backend", err);
    }
    localStorage.removeItem("hrms_token");
    queryClient.clear();
    router.push("/login");
  };

  const getInitials = (firstName?: string, lastName?: string) => {
    if (!firstName) return "U";
    return `${firstName.charAt(0)}${lastName?.charAt(0) || ""}`.toUpperCase();
  };

  // v3.26.0 — global search across people, org structure, pages and the
  // platform guide (debounced; Enter opens the top hit, else employees list)
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [guideEntry, setGuideEntry] = useState<any>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const searchFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const term = search.trim();
    if (term.length === 1) return; // wait for 0 (launcher) or 2+ chars
    const t = setTimeout(async () => {
      try {
        setSearchLoading(true);
        const res: any = await api.get("/search", { params: { q: term } });
        setSearchResults(res.data?.results || []);
        setGuideEntry(res.data?.guide || null);
        setSearchOpen(true);
      } catch {
        setSearchResults([]);
        setGuideEntry(null);
      } finally {
        setSearchLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (searchFormRef.current && !searchFormRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const goResult = (href: string) => {
    setSearchOpen(false);
    setSearch("");
    // The guide modal lives on the dashboard — if it is already mounted,
    // tell it to open instead of relying on a remount.
    if (href.includes("openGuide=1")) {
      window.dispatchEvent(new CustomEvent("open-getting-started"));
    }
    router.push(href);
  };

  const submitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = search.trim();
    const first = guideEntry || searchResults[0];
    if (first?.href) {
      goResult(first.href);
    } else if (term) {
      router.push(`/workspace/employees?search=${encodeURIComponent(term)}`);
    }
  };

  // v3.26.0 — navbar clock-in counter (live, opens the dedicated board)
  const clockinQ = useQuery({
    queryKey: ["clockinCount"],
    queryFn: async () => (await api.get("/attendance/clockin-count")).data,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  const formatBreadcrumb = () => {
    const LABEL_MAP: Record<string, string> = {
      "user-access": "User Access & Logins",
      "access-grants": "Access Grants",
      "approval-hierarchy": "Approval Hierarchy",
      "audit-logs": "Audit Logs",
      "salary-sheet": "Salary Sheet",
      "my-payslips": "My Payslips",
      "my-profile": "My Profile",
      "org-chart": "Org Chart",
      "shift-swaps": "Shift Swaps",
    };
    const isUuid = (s: string) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
    const paths = pathname.split("/").filter((seg) => Boolean(seg) && !isUuid(seg));
    if (paths.length < 2) return "Dashboard";
    const current = paths[paths.length - 1];
    if (LABEL_MAP[current]) return LABEL_MAP[current];
    return current
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  };

  const isManagerMode = user?.role === "MANAGER" && !isViewAsUser;

  return (
    <header
      className={`flex items-center justify-between h-14 sm:h-16 px-4 sm:px-6 material-translucent border-b border-hairline border-separator sticky top-0 z-30 transition-all ${
        isManagerMode ? "border-t-2 border-t-primary" : ""
      }`}
    >
      <div className="flex items-center space-x-3">
        {/* Small and medium screens: open the sidebar as a drawer */}
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            className="inline-flex items-center justify-center size-9 rounded-[8px] transition-colors hover:bg-fill/60 lg:hidden text-foreground"
            aria-label="Open navigation menu"
          >
            <Menu className="size-5 stroke-[1.5]" />
          </SheetTrigger>
          <SheetContent
            side="left"
            className="p-0 w-[260px] data-[side=left]:w-[260px] data-[side=left]:sm:max-w-[260px]"
          >
            <Sidebar role={activeRole} className="flex h-full w-[260px]" />
          </SheetContent>
        </Sheet>

        {/* Mobile Centered Title */}
        <div className="lg:hidden text-[16px] font-semibold text-foreground tracking-tight">
          {formatBreadcrumb()}
        </div>

        {/* Desktop Breadcrumb — organization name always visible in the navbar */}
        <div className="hidden lg:flex items-center min-w-0 whitespace-nowrap text-[13px] font-medium text-label-secondary">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary font-semibold border border-primary/20 truncate max-w-[180px]">
            {user?.company?.name || (user as any)?.companyName || "Workspace"}
          </span>
          {/* Branch chip (employees) / branch selector (admins) */}
          <span className="ml-2 shrink-0">
            <HeaderBranchControl />
          </span>
          <span className="mx-2 text-label-tertiary shrink-0">/</span>
          <span className="text-foreground font-semibold truncate max-w-[200px]">
            {formatBreadcrumb()}
          </span>
        </div>
      </div>

      {/* Right Side */}
      <div className="flex items-center space-x-2 sm:space-x-3">
        {/* Search */}
        <form
          onSubmit={submitSearch}
          ref={searchFormRef}
          className="hidden md:block relative w-64 lg:w-72"
          role="search"
        >
          <Search className="absolute left-3 top-2.5 size-4 text-label-tertiary stroke-[1.5]" />
          <Input
            ref={searchInputRef}
            placeholder="Search everything… people, pages, help (Ctrl + K)"
            aria-label="Search everything"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onFocus={() => setSearchOpen(true)}
            className="h-9 pl-9 rounded-[10px] bg-fill text-[13px] border-0 focus:bg-surface focus:ring-1 focus:ring-primary"
          />

          {/* Global search results */}
          {searchOpen && (
            <div className="absolute left-0 right-0 top-11 max-h-80 overflow-y-auto rounded-[14px] border border-hairline border-separator bg-surface material-translucent apple-shadow-card z-50 p-1.5">
              {searchLoading && searchResults.length === 0 && (
                <div className="flex items-center gap-2 px-3 py-2.5 text-[12px] text-label-tertiary">
                  <Loader2 className="size-3.5 animate-spin" /> Searching…
                </div>
              )}
              {guideEntry && (
                <button
                  key="guide-entry"
                  type="button"
                  onClick={() => goResult(guideEntry.href)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] hover:bg-emerald-50 dark:hover:bg-emerald-900/30 text-left"
                >
                  <span className="flex items-center justify-center size-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 shrink-0">
                    <BookOpen className="size-3.5 stroke-[1.5]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                      {guideEntry.label}
                    </span>
                    <span className="block text-[11px] text-label-tertiary truncate">
                      {guideEntry.sub}
                    </span>
                  </span>
                </button>
              )}
              {searchResults.map((r) => {
                const Icon =
                  r.kind === "EMPLOYEE" ? User :
                  r.kind === "PAGE" ? FileText :
                  r.kind === "DEPARTMENT" ? Network :
                  r.kind === "DESIGNATION" ? BadgeCheck :
                  r.kind === "BRANCH" ? Building2 :
                  r.kind === "SHIFT" ? Clock :
                  r.kind === "LEAVE_POLICY" ? CalendarDays :
                  BookOpen;
                const kindLabel =
                  r.kind === "EMPLOYEE" ? "Person" :
                  r.kind === "PAGE" ? "Page" :
                  r.kind === "DEPARTMENT" ? "Department" :
                  r.kind === "DESIGNATION" ? "Designation" :
                  r.kind === "BRANCH" ? "Branch" :
                  r.kind === "SHIFT" ? "Shift" :
                  r.kind === "LEAVE_POLICY" ? "Leave policy" : "Guide";
                return (
                  <button
                    key={`${r.kind}-${r.href}-${r.label}`}
                    type="button"
                    onClick={() => goResult(r.href)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] hover:bg-fill/70 text-left"
                  >
                    <span className="flex items-center justify-center size-7 rounded-lg bg-primary/10 text-primary shrink-0">
                      <Icon className="size-3.5 stroke-[1.5]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-foreground truncate">
                        {r.label}
                      </span>
                      <span className="block text-[11px] text-label-tertiary truncate">
                        {r.sub || kindLabel}
                      </span>
                    </span>
                  </button>
                );
              })}
              {!searchLoading && searchResults.length === 0 && !guideEntry && (
                <div className="px-3 py-2.5 text-[12px] text-label-tertiary">
                  No matches — press Enter to search the employees directory
                </div>
              )}
            </div>
          )}
        </form>

        {/* v3.26.0 — live clock-in counter → dedicated board (Managers/HR/Admins only) */}
        {!isViewAsUser &&
          ["SUPER_ADMIN", "OWNER", "HR_HEAD", "MANAGER"].includes(
            String(activeRole || user?.role || ""),
          ) && (
            <Link
              href="/workspace/attendance/live"
              className="relative hidden sm:flex items-center gap-1.5 h-9 px-2.5 rounded-[10px] hover:bg-fill/60 text-label-secondary hover:text-foreground transition-all duration-150 active:scale-[0.98]"
              aria-label="Live clock-in board"
              title={`${clockinQ.data?.currentlyClockedIn ?? 0} clocked in now · ${clockinQ.data?.presentToday ?? 0} present today — click to open the live board`}
            >
              <Clock className="size-4.5 stroke-[1.5]" />
              <span className="text-[13px] font-semibold tabular-nums">
                {clockinQ.isLoading ? "…" : (clockinQ.data?.currentlyClockedIn ?? 0)}
              </span>
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-emerald-500 animate-pulse" />
            </Link>
          )}

        {/* View As User Toggle (for Managers only) */}
        {!isLoading && user?.role === "MANAGER" && (
          <div className="flex items-center space-x-3 bg-muted/40 border border-border px-3 py-1.5 rounded-full select-none shadow-sm transition-all duration-200">
            {isViewAsUser ? (
              <span className="flex items-center text-[11px] font-bold text-secondary bg-primary/20 px-2.5 py-0.5 rounded-full border border-primary/30">
                <span className="h-1.5 w-1.5 mr-1.5 rounded-full bg-primary animate-pulse" />
                User View
              </span>
            ) : (
              <span className="flex items-center text-[11px] font-bold text-muted-foreground bg-border/80 px-2.5 py-0.5 rounded-full border border-border">
                <span className="h-1.5 w-1.5 mr-1.5 rounded-full bg-muted-foreground" />
                Manager Mode
              </span>
            )}

            <button
              onClick={() => setIsViewAsUser(!isViewAsUser)}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                isViewAsUser ? "bg-primary" : "bg-border hover:bg-border/80"
              }`}
              aria-label="Toggle user view mode"
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  isViewAsUser ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        )}

        {/* Theme Toggle Button */}
        <button
          onClick={toggleTheme}
          className="flex items-center justify-center size-9 rounded-[10px] hover:bg-fill/60 text-label-secondary hover:text-foreground transition-all duration-150 active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
          aria-label="Toggle dark/light theme"
        >
          {theme === "dark" ? (
            <Sun className="size-4.5 text-status-yellow transition-transform duration-200 hover:rotate-45 stroke-[1.5]" />
          ) : (
            <Moon className="size-4.5 text-label-secondary hover:text-foreground transition-transform duration-200 hover:-rotate-12 stroke-[1.5]" />
          )}
        </button>

        {/* Notifications Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger className="relative flex items-center justify-center size-9 rounded-[10px] hover:bg-fill/60 text-label-secondary hover:text-foreground transition-all duration-150 active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer">
            <Bell className="size-4.5 stroke-[1.5]" />
            <NotificationDot />
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-[min(360px,calc(100vw-2rem))] p-0 material-translucent border border-hairline border-separator rounded-[16px] apple-shadow-card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-hairline border-separator">
              <span className="font-semibold text-[14px] text-foreground">Notifications</span>
              <MarkAllReadButton />
            </div>

            <NotificationList />
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Profile Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={buttonVariants({
              variant: "ghost",
              className:
                "flex items-center gap-2 hover:bg-transparent cursor-pointer border-0 outline-none",
            })}
          >
            {isLoading ? (
              <div className="flex items-center gap-2">
                <div className="hidden lg:flex flex-col items-end space-y-1">
                  <Skeleton className="h-3.5 w-24 rounded" />
                  <Skeleton className="h-3 w-16 rounded-full" />
                </div>
                <Skeleton className="h-9 w-9 rounded-full" />
              </div>
            ) : (
              <>
                <div className="hidden lg:flex flex-col items-end">
                  <span className="text-sm font-semibold text-foreground">
                    {user?.firstName} {user?.lastName}
                  </span>
                  <span className="mt-1 max-w-[180px] truncate rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground" title={user?.role === "EMPLOYEE" && designation?.name ? designation.name : undefined}>
                    {user?.role === "OWNER" || user?.role === "SUPER_ADMIN"
                      ? "CEO / Admin"
                      : user?.role === "HR_HEAD"
                      ? "HR Manager"
                      : user?.role === "EMPLOYEE" && designation?.name
                      ? designation.name
                      : user?.role}
                  </span>
                </div>

                <Avatar className="h-9 w-9 border border-border">
                  <AvatarImage
                  src={resolveAssetUrl(user?.profileImage) || ""}
                  alt={user?.firstName}
                />
                  <AvatarFallback className="bg-primary/20 text-secondary font-bold">
                    {getInitials(user?.firstName, user?.lastName)}
                  </AvatarFallback>
                </Avatar>
              </>
            )}
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>My Account</DropdownMenuLabel>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() => router.push("/workspace/profile")}
                className="flex items-center cursor-pointer"
              >
                <User className="mr-2 h-4 w-4" />
                <span>Profile Settings</span>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => router.push("/workspace/profile?tab=security#sessions")}
                className="flex items-center cursor-pointer"
              >
                <Shield className="mr-2 h-4 w-4" />
                <span>Manage Sessions</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <DropdownMenuItem
              onClick={handleLogout}
              className="text-rose-600 focus:text-rose-600 cursor-pointer"
            >
              <LogOut className="mr-2 h-4 w-4" />
              <span>Log out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

// ==========================================
// NOTIFICATION SUBCOMPONENTS
// ==========================================
const fetchNotifications = async (filter: "unread" | "all" = "unread") => {
  const endpoint = filter === "all" ? "/notifications?limit=40" : "/notifications/unread";
  try {
    const res = await api.get(endpoint);
    return Array.isArray(res.data) ? res.data : [];
  } catch {
    return [];
  }
};

function NotificationDot() {
  const { data: notifications } = useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: () => fetchNotifications("unread"),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });
  // v3.25.1 — POPUP SYSTEM: a toast pops up whenever a NEW notification
  // arrives (auto clock-out, holiday-work decision, leave approval, …)
  // instead of the user only noticing the badge. The highest id acts as the
  // cursor; it is remembered per tab so a page reload does not re-fire the
  // whole backlog — only notifications newer than the newest one already
  // seen fire exactly once.
  const { toast } = useToast();
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  useEffect(() => {
    const list = Array.isArray(notifications) ? notifications : [];
    if (list.length === 0) return;
    if (!initializedRef.current) {
      // First load after mount: adopt the current backlog silently.
      initializedRef.current = true;
      for (const n of list) {
        if (n?.id) seenIdsRef.current.add(n.id);
      }
      return;
    }
    const fresh = list.filter((n: any) => n?.id && !seenIdsRef.current.has(n.id));
    if (fresh.length === 0) return;
    for (const n of fresh) seenIdsRef.current.add(n.id);
    // Play the highest-priority sound among all new notifications arrived
    // in this poll cycle (so an [After-hours] / [URGENT] alert is never masked).
    const hasAlert = fresh.some(
      (n: any) => notificationSoundKind(n.title, n.type) === "alert",
    );
    playNotificationSound(hasAlert ? "alert" : "default");
    // Pop up toasts for up to 3 newest items so bursts stay readable.
    fresh.slice(0, 3).forEach((n: any) => {
      toast({
        title: n.title || "New notification",
        description: n.message || "",
        variant: "default",
      });
    });
  }, [notifications, toast]);

  if (!notifications || notifications.length === 0) return null;

  return (
    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white font-bold text-[10px] flex items-center justify-center border-2 border-background animate-in zoom-in-50">
      {notifications.length > 9 ? "9+" : notifications.length}
    </span>
  );
}

function MarkAllReadButton() {
  const queryClient = useQueryClient();
  const markAllMutation = useMutation({
    mutationFn: () => api.patch("/notifications/read-all", {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  return (
    <button
      onClick={() => markAllMutation.mutate()}
      className="text-xs text-primary hover:underline font-medium flex items-center gap-1 cursor-pointer"
      title="Mark all as read"
    >
      <Check className="w-3.5 h-3.5" /> Mark all read
    </button>
  );
}

function getNotificationIcon(type?: string, title?: string) {
  if (title?.toUpperCase().includes("[URGENT]")) {
    return <AlertTriangle className="w-4 h-4 text-rose-500" />;
  }
  switch (type?.toUpperCase()) {
    case "ANNOUNCEMENT":
      return <Megaphone className="w-4 h-4 text-amber-500" />;
    case "ALERT":
      return <AlertTriangle className="w-4 h-4 text-rose-500" />;
    case "POLICY":
      return <FileText className="w-4 h-4 text-blue-500" />;
    case "LEAVE":
      return <Calendar className="w-4 h-4 text-emerald-500" />;
    case "ATTENDANCE":
      return <Clock className="w-4 h-4 text-purple-500" />;
    default:
      return <Bell className="w-4 h-4 text-primary" />;
  }
}

// v3.9.7: notification deep links — every notification opens its respective
// module page. Server-sent `link` wins; otherwise fall back by type so older
// notifications navigate somewhere sensible too.
const NOTIF_LINK_BY_TYPE: Record<string, string> = {
  EXPENSE: "/workspace/expenses",
  LEAVE: "/workspace/leave",
  PAYROLL: "/workspace/my-payslips",
  MESSAGE: "/workspace/messages",
  ANNOUNCEMENT: "/workspace/messages",
  ATTENDANCE: "/workspace/attendance",
  APPRAISAL: "/workspace/performance-monthly",
  SYSTEM: "/workspace/dashboard",
};

function notificationLink(notif: any): string {
  if (notif?.link && String(notif.link).startsWith("/")) return notif.link;
  return NOTIF_LINK_BY_TYPE[String(notif?.type || "").toUpperCase()] || "/workspace/dashboard";
}

function NotificationList() {
  const [filter, setFilter] = useState<"unread" | "all">("unread");
  const [selectedNotif, setSelectedNotif] = useState<any>(null);
  const queryClient = useQueryClient();
  const router = useRouter();
  // v3.44.0 — notification sound on/off (Dept Heads can silence the chime
  // during meetings; default ON so alerts are noticed).
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => {
    setSoundOn(isNotificationSoundEnabled());
  }, []);
  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setNotificationSoundEnabled(next);
    if (next) playNotificationSound("default");
  };

  const { data: notifications, isLoading } = useQuery({
    queryKey: ["notifications", filter],
    queryFn: () => fetchNotifications(filter),
  });

  const readMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/${id}/read`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/notifications/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (selectedNotif) setSelectedNotif(null);
    },
  });

  const handleNotificationClick = (notif: any) => {
    setSelectedNotif(notif);
    if (!notif.isRead) {
      readMutation.mutate(notif.id);
    }
  };

  // v3.9.7: open the respective detail page (expense claim, peer talk
  // conversation, leave, payslips…), mark read and close the dropdown.
  const openDetails = (notif: any) => {
    if (!notif.isRead) readMutation.mutate(notif.id);
    setSelectedNotif(null);
    // radix DropdownMenu closes on Escape
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    router.push(notificationLink(notif));
  };

  return (
    <>
      {/* Filter Tabs + sound toggle */}
      <div className="flex items-center px-4 py-2 border-b border-border bg-muted/20 gap-2 text-xs">
        <button
          onClick={() => setFilter("unread")}
          className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
            filter === "unread"
              ? "bg-primary text-primary-foreground font-semibold"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Unread
        </button>
        <button
          onClick={() => setFilter("all")}
          className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
            filter === "all"
              ? "bg-primary text-primary-foreground font-semibold"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          All Activity
        </button>
        {/* v3.44.0 — chime on/off toggle */}
        <button
          onClick={toggleSound}
          title={soundOn ? "Notification sound on — click to mute" : "Notification sound muted — click to enable"}
          className={`ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
            soundOn
              ? "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          }`}
        >
          {soundOn ? (
            <>
              <Volume2 className="w-3.5 h-3.5" /> Sound on
            </>
          ) : (
            <>
              <VolumeX className="w-3.5 h-3.5" /> Muted
            </>
          )}
        </button>
      </div>

      {isLoading ? (
        <NotificationListSkeleton count={4} />
      ) : !notifications || notifications.length === 0 ? (
        <div className="p-8 text-center text-xs text-muted-foreground">
          {filter === "unread" ? "You're all caught up! 🎉" : "No notification history yet."}
        </div>
      ) : (
        <div className="max-h-[340px] overflow-y-auto divide-y divide-border/60">
          {notifications.map((notif: any) => {
            const isUrgent = notif.title?.toUpperCase().includes("[URGENT]");
            return (
              <div
                key={notif.id}
                className={`p-3.5 transition-colors flex items-start gap-3 group cursor-pointer ${
                  notif.isRead
                    ? "bg-background/40 hover:bg-muted/40 opacity-75"
                    : "bg-primary/5 hover:bg-primary/10 border-l-2 border-primary"
                }`}
                onClick={() => handleNotificationClick(notif)}
              >
                <div className="p-2 rounded-lg bg-background border border-border shadow-xs shrink-0 mt-0.5">
                  {getNotificationIcon(notif.type, notif.title)}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isUrgent && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/15 text-rose-600 border border-rose-500/30">
                        URGENT
                      </span>
                    )}
                    <p
                      className={`text-xs text-foreground truncate ${
                        notif.isRead ? "font-medium" : "font-bold"
                      }`}
                    >
                      {notif.title.replace("[URGENT] ", "")}
                    </p>
                  </div>
                  <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                    {notif.message}
                  </p>
                  <p className="text-[10px] text-muted-foreground/60">
                    {new Date(notif.createdAt).toLocaleDateString()} at{" "}
                    {new Date(notif.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openDetails(notif);
                    }}
                    className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    View details →
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!notif.isRead && <span className="w-2 h-2 rounded-full bg-primary" />}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteMutation.mutate(notif.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground/50 hover:text-rose-500 transition-opacity"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail Dialog for reading full notification */}
      {selectedNotif && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in"
          onClick={() => setSelectedNotif(null)}
        >
          <div
            className="bg-card border border-border rounded-xl shadow-2xl max-w-md w-full p-5 space-y-4 text-left animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0">
                {getNotificationIcon(selectedNotif.type, selectedNotif.title)}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-foreground">{selectedNotif.title}</h3>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  Received on {new Date(selectedNotif.createdAt).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-muted/30 border border-border text-xs text-foreground leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">
              {selectedNotif.message}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                onClick={() => deleteMutation.mutate(selectedNotif.id)}
                className="text-xs text-rose-500 hover:text-rose-600 flex items-center gap-1 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => openDetails(selectedNotif)}
                  className="text-xs h-8"
                >
                  View details
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedNotif(null)}
                  className="text-xs h-8"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
