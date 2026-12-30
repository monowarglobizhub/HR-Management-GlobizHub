"use client";

import { useState, useEffect, useRef } from "react";
import { PunchMap } from "@/components/attendance/PunchLocation";
import Link from "next/link";
import { attendanceApi, organizationApi } from "@/lib/api";
import { formatHM } from "@/lib/hours";
import { istDayKey } from "@/lib/ist";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, MapPin, Loader2, LogIn, LogOut, AlertCircle, CheckCircle, Building2, Clock3, ShieldAlert, Coffee , Wifi, MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Best-effort reverse geocode (OpenStreetMap Nominatim). Fails silently. */
async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`,
      { signal: controller.signal, headers: { Accept: "application/json" } }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.display_name || null;
  } catch {
    return null;
  }
}

/** Haversine distance in meters (v3.44.0 movement geofence checks). */
function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/** One-shot GPS fix (fresh position for break start/end). */
function getPositionOnce(timeoutMs = 8000): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 20000 }
    );
  });
}

/** 75 → "1h 15m", 45 → "45m", 180 → "3h" — break usage counters display. */
function formatBreakDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

/** Break-type quick picker options. POST /attendance/break-start takes no
 *  payload yet (no note param), so the selection only tags the confirmation
 *  message — it is forwarded as a note the moment the API accepts one. */
const BREAK_TYPES = ["Tea", "Lunch", "Personal"] as const;
type BreakType = (typeof BREAK_TYPES)[number];
// v3.44.0 — server-side break type enum for the movement report
const BREAK_TYPE_ENUM: Record<BreakType, string> = {
  Tea: "TEA",
  Lunch: "LUNCH",
  Personal: "PERSONAL",
};

export function AttendanceWidget() {
  const queryClient = useQueryClient();
  const [locationError, setLocationError] = useState("");
  const [locationNotice, setLocationNotice] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  // v3.25.1 — clock-out map system: keep the coordinates of the punch that
  // just happened so the widget can show the location on a map right after
  // clock-in / clock-out.
  const [punchMap, setPunchMap] = useState<{
    lat: number;
    lng: number;
    kind: "in" | "out";
  } | null>(null);
  // Live wall-clock time (ticking) so the widget doubles as an office clock
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  // Branch-wise attendance: which office/location this session is marked at
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  // FIELD / DEPUTATION: the outsource client (deputation point) this field
  // clock-in is being marked against.
  const [selectedDeputationPoint, setSelectedDeputationPoint] = useState<string>("");
  // Break-type quick picker selection (Tea / Lunch / Personal)
  const [breakType, setBreakType] = useState<BreakType>("Tea");
  // v3.24.0 — the Wi-Fi network the device reports for branch verification
  const [wifiSsid, setWifiSsid] = useState("");

  // Branches for branch-wise location marking
  const { data: branches = [] } = useQuery({
    queryKey: ["attendanceBranches"],
    queryFn: organizationApi.getBranches,
    staleTime: 5 * 60 * 1000,
  });

  // Default to the Headquarters (or first) branch once loaded
  useEffect(() => {
    if (!selectedBranchId && branches.length > 0) {
      const hq = branches.find((b: any) => b.isHeadquarters);
      setSelectedBranchId(hq?.id || branches[0].id);
    }
  }, [branches, selectedBranchId]);

  const selectedBranch = branches.find((b: any) => b.id === selectedBranchId);

  // 1. Fetch today's attendance stats for the logged-in user.
  //    60s refetchInterval resyncs the local worked/break timers with the server.
  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["myDashboardStats"],
    queryFn: attendanceApi.getMyStats,
    refetchInterval: 60_000,
  });

  // BREAK USAGE (contract: stats.break) — onBreak state + live counters.
  const breakInfo = stats?.break;
  const onBreak = !!breakInfo?.onBreak;
  const breakStartedAt = breakInfo?.breakStartedAt ?? null;

  // Effective worked seconds: the backend returns clock-in→now minus closed +
  // open break seconds (`effectiveWorkedSeconds`); we tick +1s locally from
  // that base and resync on every refetch (clock in/out, break end, 60s poll).
  // This no longer counts break/multi-punch gaps as work.
  const [secondsWorked, setSecondsWorked] = useState(0);
  const statsFetchedAtRef = useRef<number>(Date.now());
  useEffect(() => {
    statsFetchedAtRef.current = Date.now();
    let base = 0;
    if (breakInfo && typeof breakInfo.effectiveWorkedSeconds === "number") {
      base = Math.max(0, breakInfo.effectiveWorkedSeconds);
    } else if (stats?.checkInTime) {
      // Fallback if the break block is absent: raw wall-clock span
      const start = new Date(stats.checkInTime).getTime();
      const end = stats.checkOutTime
        ? new Date(stats.checkOutTime).getTime()
        : Date.now();
      base = Math.max(0, Math.floor((end - start) / 1000));
    }
    const clockedIn = !!stats?.checkInTime && !stats?.checkOutTime;
    // While on break the worked timer freezes (the open break is already
    // excluded from effectiveWorkedSeconds) — the break timer shows elapsed.
    setSecondsWorked(base);
    if (!clockedIn || onBreak) return;

    const interval = setInterval(() => {
      const drift = Math.floor(
        (Date.now() - statsFetchedAtRef.current) / 1000
      );
      setSecondsWorked(Math.max(0, base + drift));
    }, 1000);
    return () => clearInterval(interval);
  }, [stats, onBreak]);

  // Live break elapsed while onBreak (driven by the ticking `now` clock)
  const breakElapsedSeconds =
    onBreak && breakStartedAt && now
      ? Math.max(
          0,
          Math.floor(
            (now.getTime() - new Date(breakStartedAt).getTime()) / 1000
          )
        )
      : 0;

  // Usage segments for the line under the break button + worst severity
  const breakUsageSegments: Array<{
    label: string;
    used: number;
    cap: number | null;
  }> = [
    { label: "Today", used: breakInfo?.todayBreakMinutes ?? 0, cap: breakInfo?.todayBreakAllowanceMinutes ?? null },
    { label: "Week", used: breakInfo?.weekBreakMinutes ?? 0, cap: breakInfo?.weekBreakAllowanceMinutes ?? null },
    { label: "Month", used: breakInfo?.monthBreakMinutes ?? 0, cap: breakInfo?.monthBreakAllowanceMinutes ?? null },
  ];
  const breakUsageSeverity: "ok" | "warn" | "over" = breakUsageSegments.reduce(
    (acc, s) => {
      if (s.cap == null) return acc;
      if (s.used > s.cap) return "over";
      return acc === "over" ? acc : s.used / s.cap >= 0.8 ? "warn" : acc;
    },
    "ok" as "ok" | "warn" | "over"
  );

  // ── v3.44.0 BREAK MOVEMENT GEOFENCE (50 m default) ────────────────────
  // While the employee is clocked in, the widget polls GPS against the work
  // reference point (clock-in branch / office). Inside the radius is fine;
  // beyond it a prompt asks the employee to mark a break so the movement is
  // recorded OUT and IN — cutting silent off-site “work” time.
  const breakMovementCfg: {
    enabled: boolean;
    radiusMeters: number;
    ref: { lat: number; lng: number } | null;
    refLabel?: string;
  } | null = (stats as any)?.breakMovement ?? null;
  const lastPositionRef = useRef<{ lat: number; lng: number } | null>(null);
  const [movement, setMovement] = useState<{
    distance: number;
    outside: boolean;
  } | null>(null);
  const [movementPromptOpen, setMovementPromptOpen] = useState(false);
  const [backPromptOpen, setBackPromptOpen] = useState(false);
  const movementSnoozeRef = useRef(0);
  const wasOutsideRef = useRef(false);

  // Mutation for Clocking In
  const clockInMutation = useMutation({
    mutationFn: (payload: {
      latitude: number | null;
      longitude: number | null;
      accuracy?: number;
      address?: string;
      deputationPoint?: string;
      branchId?: string;
      wifiSsid?: string;
    }) => attendanceApi.clockIn(payload),
    onSuccess: (data) => {
      setSuccessMessage(data.message || "Successfully clocked in!");
      setLocationError("");
      setBreakWarning("");
      setBreakError("");
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
      queryClient.invalidateQueries({ queryKey: ["adminDashboardStats"] });
    },
    onError: (error: any) => {
      setLocationError(error.response?.data?.message || "Failed to clock in. Please try again.");
      setSuccessMessage("");
    },
  });

  // Mutation for Clocking Out
  const clockOutMutation = useMutation({
    mutationFn: (coords: { latitude?: number | null; longitude?: number | null; wifiSsid?: string }) =>
      attendanceApi.clockOut({ ...(wifiSsid ? { wifiSsid } : {}), ...coords }),
    onSuccess: (data) => {
      setSuccessMessage(data.message || "Successfully clocked out!");
      setLocationError("");
      setBreakWarning("");
      setBreakError("");
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
      queryClient.invalidateQueries({ queryKey: ["adminDashboardStats"] });
    },
    onError: (error: any) => {
      setLocationError(error.response?.data?.message || "Failed to clock out.");
      setSuccessMessage("");
    },
  });

  // BREAK: warning/error feedback ("WARN" enforcement surfaces a warning from
  // break-start instead of rejecting) — shown as a small alert under the timer.
  const [breakWarning, setBreakWarning] = useState("");
  const [breakError, setBreakError] = useState("");

  // Mutation for starting a break (POST /attendance/break-start)
  // v3.44.0 — carries the fresh GPS fix + the TEA/LUNCH/PERSONAL enum so
  // the break records WHERE it started (movement geofence report).
  const startBreakMutation = useMutation({
    mutationFn: async (opts: { movement?: boolean } = {}) => {
      const pos = await getPositionOnce();
      if (pos) lastPositionRef.current = pos;
      return attendanceApi.startBreak(
        `${breakType} break${opts.movement ? " (movement)" : ""}`,
        {
          latitude: pos?.lat,
          longitude: pos?.lng,
          breakType: BREAK_TYPE_ENUM[breakType],
        },
      );
    },
    onSuccess: (data, opts) => {
      setBreakError("");
      setBreakWarning(data.warning || "");
      setSuccessMessage(
        data.movementNotice ||
          `${breakType} break started — timer running.`,
      );
      setMovementPromptOpen(false); // the out-of-area prompt is resolved
      void opts;
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
    },
    onError: (error: any) => {
      setBreakWarning("");
      setBreakError(
        error.response?.data?.message || "Could not start break. Please try again."
      );
    },
  });

  // Mutation for ending a break (POST /attendance/break-end)
  // v3.44.0 — carries the fresh GPS fix (the return-to-work point).
  const endBreakMutation = useMutation({
    mutationFn: async () => {
      const pos = await getPositionOnce();
      if (pos) lastPositionRef.current = pos;
      return attendanceApi.endBreak({ latitude: pos?.lat, longitude: pos?.lng });
    },
    onSuccess: (data) => {
      setBreakError("");
      setBreakWarning(data.warning || "");
      setSuccessMessage(
        `Break ended — ${data.minutes} min${
          data.distanceMeters != null
            ? ` · back at ${data.distanceMeters} m from base`
            : ""
        }.`,
      );
      setBackPromptOpen(false);
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
    },
    onError: (error: any) => {
      setBreakWarning("");
      setBreakError(
        error.response?.data?.message || "Could not end break. Please try again."
      );
    },
  });

  const handleStartBreak = () => {
    setBreakError("");
    setBreakWarning("");
    startBreakMutation.mutate({});
  };

  const handleEndBreak = () => {
    setBreakError("");
    setBreakWarning("");
    endBreakMutation.mutate();
  };

  const handleClockIn = () => {
    setLocationError("");
    setSuccessMessage("");
    setLocationNotice("");

    const branchId = selectedBranchId || undefined;
    const deputationPoint = selectedDeputationPoint || undefined;

    const finishClockIn = (coords: {
      latitude: number | null;
      longitude: number | null;
      accuracy?: number;
      address?: string;
    }) => {
      // v3.25.1 — remember the punch spot for the post-punch map panel
      if (coords.latitude != null && coords.longitude != null) {
        setPunchMap({ lat: coords.latitude, lng: coords.longitude, kind: "in" });
      }
      clockInMutation.mutate({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        address: coords.address,
        deputationPoint,
        branchId,
        ...(wifiSsid ? { wifiSsid } : {}),
      });
    };

    if (!navigator.geolocation) {
      setLocationNotice("Location is unavailable in this browser. Your organization may verify this check-in using IP address instead.");
      finishClockIn({ latitude: null, longitude: null });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        // Field punches capture GPS + accuracy + best-effort address so HR /
        // Dept Head can correlate the location before accepting attendance.
        const address = await reverseGeocode(
          position.coords.latitude,
          position.coords.longitude
        );
        finishClockIn({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy ?? undefined,
          address: address || undefined,
        });
      },
      (error) => {
        console.warn("Geolocation error:", error);
        setLocationNotice("Location permission was not granted. Your organization may verify this check-in using IP address instead.");
        finishClockIn({ latitude: null, longitude: null });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // v3.40.6 — "Continue overtime" on the shift-end prompt
  const acknowledgeOvertimeMutation = useMutation({
    mutationFn: () => attendanceApi.acknowledgeOvertime(),
    onSuccess: () => {
      setSuccessMessage("Overtime acknowledged — continue working and clock out when you finish.");
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
    },
    onError: (error: any) => {
      setLocationError(error.response?.data?.message || "Failed to acknowledge overtime.");
    },
  });

  const handleClockOut = () => {
    setLocationError("");
    setSuccessMessage("");

    if (!navigator.geolocation) {
      clockOutMutation.mutate({});
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        // v3.25.1 — remember the clock-out spot for the post-punch map panel
        setPunchMap({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          kind: "out",
        });
        clockOutMutation.mutate({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      () => {
        clockOutMutation.mutate({});
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const formatTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // v3.24.0 — the backend now reports ANY unclosed session in the last 28h
  // (openSession), including one left open on a previous day. Clock Out is
  // enabled exactly when a session is open, so the backend's "already clocked
  // in — please clock out" rejection can never meet a disabled Clock Out
  // button again.
  const openSession = (stats as any)?.openSession ?? null;
  const isClockedIn = !!openSession;
  const hasClockedOut = !openSession && !!stats?.checkInTime && !!stats?.checkOutTime;
  const hasNotClockedIn = !openSession && !stats?.checkInTime;
  const todayStr = istDayKey();
  const openSessionIsStale =
    !!openSession && String(openSession.date).slice(0, 10) !== todayStr;

  // v3.44.0 — movement watcher: GPS check every 60s while clocked in.
  // Outside radius + working → “mark a break?” prompt (snoozable 10 min);
  // back inside while on break → “end break?” prompt. Declared AFTER
  // isClockedIn exists (hook order + TDZ safety).
  useEffect(() => {
    const cfg = breakMovementCfg;
    if (!isClockedIn || !cfg?.enabled || !cfg?.ref) {
      // Clear stale movement pill immediately after clock-out or toggle-off
      setMovement(null);
      wasOutsideRef.current = false;
      return;
    }
    let cancelled = false;
    const check = () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const { latitude, longitude } = pos.coords;
          lastPositionRef.current = { lat: latitude, lng: longitude };
          const distance = haversineMeters(
            cfg.ref!.lat,
            cfg.ref!.lng,
            latitude,
            longitude,
          );
          const outside = distance > (cfg.radiusMeters ?? 50);
          setMovement({ distance, outside });
          if (outside && !onBreak && Date.now() > movementSnoozeRef.current) {
            setMovementPromptOpen(true);
          }
          if (!outside && wasOutsideRef.current && onBreak) {
            setBackPromptOpen(true);
          }
          wasOutsideRef.current = outside;
        },
        () => {
          /* GPS denied/unavailable — movement checks simply pause */
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
      );
    };
    check();
    const timer = setInterval(check, 60000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isClockedIn,
    onBreak,
    breakMovementCfg?.enabled,
    breakMovementCfg?.radiusMeters,
    breakMovementCfg?.ref?.lat,
    breakMovementCfg?.ref?.lng,
  ]);
  // v3.24.0 — branch Wi-Fi SSIDs (with HQ inheritance applied server-side)
  const branchWifiSsids: string[] =
    ((selectedBranch as any)?.effective?.wifiSsids?.length
      ? (selectedBranch as any).effective.wifiSsids
      : (selectedBranch?.wifiSsids ?? [])) as string[];

  // FIELD / DEPUTATION ATTENDANCE: field staff and employees on an active
  // outsource placement clock in with GPS + deputation point, and their
  // attendance counts as present only after HR / Dept Head approval.
  const fieldStats = stats as any;
  const activePlacements: Array<{
    id: string;
    clientName: string;
    clientAddress?: string | null;
    roleAtClient?: string | null;
  }> = fieldStats?.activePlacements || [];
  const isFieldStaff = !!fieldStats?.isFieldStaff;
  const isFieldMode = isFieldStaff || activePlacements.length > 0;
  const fieldApprovalStatus: string | null =
    fieldStats?.todayFieldApprovalStatus ?? null;

  // SVG configurations for time tracker circle (Radius 50 -> Circumference 314.159)
  const radius = 50;
  const stroke = 6;
  const normalizedRadius = radius - stroke * 2;
  const circumference = normalizedRadius * 2 * Math.PI;
  
  // Progress is relative to an 8-hour workday (28,800 seconds)
  const workGoalSeconds = 8 * 3600;
  const progressPercent = Math.min(100, (secondsWorked / workGoalSeconds) * 100);
  const strokeDashoffset = circumference - (progressPercent / 100) * circumference;

  return (
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg font-bold text-foreground flex items-center">
          <Clock className="w-5 h-5 mr-2 text-primary" />
          Time &amp; Attendance
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          {/* Current time + today's punch state, auto-enabled for every employee */}
          {now
            ? now.toLocaleTimeString("en-US", {
              timeZone: "Asia/Kolkata",
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
                hour12: true,
              })
            : "--:--"}
          {stats?.checkInTime
            ? ` · In ${new Date(stats.checkInTime).toLocaleTimeString("en-US", {
              timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })}`
            : " · Not clocked in yet"}
          {stats?.checkOutTime
            ? ` · Out ${new Date(stats.checkOutTime).toLocaleTimeString("en-US", {
              timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })}`
            : ""}
        </CardDescription>
      </CardHeader>
      
      <CardContent className="space-y-6 flex flex-col items-center">
        
        {/* CIRCULAR TIMER DISPLAY */}
        <div className="relative flex items-center justify-center w-36 h-36 max-w-full my-2 select-none">
          <svg viewBox="0 0 144 144" className="w-full h-full max-w-full transform -rotate-90">
            {/* Background track circle */}
            <circle
              className="text-muted/40 stroke-current"
              strokeWidth={stroke}
              fill="transparent"
              r={normalizedRadius}
              cx={72}
              cy={72}
            />
            {/* Active yellow progress circle */}
            <circle
              className="text-primary stroke-current transition-all duration-500 ease-out"
              strokeWidth={stroke}
              strokeDasharray={circumference + " " + circumference}
              style={{ strokeDashoffset }}
              strokeLinecap="round"
              fill="transparent"
              r={normalizedRadius}
              cx={72}
              cy={72}
            />
          </svg>
          
          {/* Central digital clock values — while on break, the break elapsed
              timer is shown prominently in amber (worked timer is frozen) */}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <span className={`text-lg sm:text-xl font-bold tracking-tighter font-mono whitespace-nowrap ${onBreak ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
              {statsLoading
                ? "00:00:00"
                : onBreak
                  ? formatTime(breakElapsedSeconds)
                  : formatTime(secondsWorked)}
            </span>
            <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
              {statsLoading ? (
                "Loading..."
              ) : onBreak ? (
                "On Break"
              ) : isClockedIn ? (
                "Working Today"
              ) : hasClockedOut ? (
                "Shift Ended"
              ) : (
                "Work Time"
              )}
            </span>
          </div>
        </div>

        {/* Status Messages */}
        <div className="w-full space-y-2">
          {locationError && (
            <Alert variant="destructive" className="py-2">
              <AlertCircle className="h-4 w-4 animate-bounce" />
              <AlertDescription className="text-xs ml-2">{locationError}</AlertDescription>
            </Alert>
          )}
          {successMessage && (
            <Alert className="py-2 bg-primary/20 text-secondary border-primary/30">
              <MapPin className="h-4 w-4 text-primary" />
              <AlertDescription className="text-xs ml-2 font-medium">{successMessage}</AlertDescription>
            </Alert>
          )}
          {/* v3.25.1 — CLOCK-OUT MAP SYSTEM: the punch just captured is
              shown on a map (clock-in AND clock-out), with the total worked
              time when the shift closes. */}
          {punchMap && (
            <div className="w-full rounded-lg border border-border bg-muted/30 p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-foreground">
                <span className="inline-flex items-center gap-1">
                  {punchMap.kind === "in" ? "Clock-in location" : "Clock-out location"}
                </span>
                {punchMap.kind === "out" && stats?.workingHours ? (
                  <span className="text-muted-foreground font-normal">
                    Total worked: {formatHM(stats.workingHours)}
                  </span>
                ) : null}
              </div>
              <PunchMap
                lat={punchMap.lat}
                lng={punchMap.lng}
                label={punchMap.kind === "in" ? "You clocked in here" : "You clocked out here"}
                height={120}
              />
            </div>
          )}
          {locationNotice && (
            <Alert className="py-2 bg-muted text-muted-foreground border-border">
              <MapPin className="h-4 w-4" />
              <AlertDescription className="text-xs ml-2">{locationNotice}</AlertDescription>
            </Alert>
          )}
          {breakWarning && (
            <Alert className="py-2 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200">
              <Coffee className="h-4 w-4 text-amber-600" />
              <AlertDescription className="text-xs ml-2 font-medium">{breakWarning}</AlertDescription>
            </Alert>
          )}
          {breakError && (
            <Alert variant="destructive" className="py-2">
              <AlertCircle className="h-4 w-4 animate-bounce" />
              <AlertDescription className="text-xs ml-2">{breakError}</AlertDescription>
            </Alert>
          )}
          {hasClockedOut && (
            <Alert className="py-2 bg-muted text-muted-foreground border-border">
              <CheckCircle className="h-4 w-4 text-muted-foreground" />
              <AlertDescription className="text-xs ml-2 font-medium">Your work record for today is complete.</AlertDescription>
            </Alert>
          )}
          {fieldApprovalStatus === "PENDING" && (
            <Alert className="py-2 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200">
              <Clock3 className="h-4 w-4 text-amber-600" />
              <AlertDescription className="text-xs ml-2 font-medium">
                Pending approval — your field clock-in is awaiting HR / Dept Head acceptance and does not count as present yet.
                {fieldStats?.todayDeputationPoint ? ` Deputation point: ${fieldStats.todayDeputationPoint}.` : ""}
              </AlertDescription>
            </Alert>
          )}
          {fieldApprovalStatus === "REJECTED" && (
            <Alert variant="destructive" className="py-2">
              <ShieldAlert className="h-4 w-4" />
              <AlertDescription className="text-xs ml-2 font-medium">
                Your field clock-in was rejected by HR / Dept Head — it does not count as present. Please contact your approver.
              </AlertDescription>
            </Alert>
          )}
        </div>

        {/* FIELD / DEPUTATION: deputation point + approval notice */}
        {isFieldMode && (
          <div className="w-full space-y-2">
            {activePlacements.length > 0 && !hasClockedOut && (
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  <Building2 className="h-3 w-3" /> Deputation point (client site)
                </label>
                <select
                  value={selectedDeputationPoint}
                  onChange={(e) => setSelectedDeputationPoint(e.target.value)}
                  disabled={isClockedIn || statsLoading}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary disabled:opacity-60"
                >
                  <option value="">No deputation — office / other site</option>
                  {activePlacements.map((p) => (
                    <option key={p.id} value={p.clientName}>
                      {p.clientName}
                      {p.roleAtClient ? ` — ${p.roleAtClient}` : ""}
                    </option>
                  ))}
                </select>
                {selectedDeputationPoint && (
                  <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                    <MapPin className="h-2.5 w-2.5" /> Attendance will be correlated with this client location
                  </p>
                )}
              </div>
            )}
            <Alert className="py-2 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 border-blue-200">
              <MapPin className="h-4 w-4 text-blue-600" />
              <AlertDescription className="text-xs ml-2 font-medium">
                Field attendance requires HR / Dept Head approval — it only counts as present after they accept it.
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* BRANCH-WISE LOCATION SELECTOR */}
        {branches.length > 0 && (
          <div className="w-full">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              <Building2 className="h-3 w-3" /> Marking attendance at
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              disabled={isClockedIn || statsLoading}
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary disabled:opacity-60"
            >
              {branches.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.isHeadquarters ? " (HQ)" : ""}
                </option>
              ))}
            </select>
            {selectedBranch?.latitude != null && selectedBranch?.longitude != null && (
              <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                <MapPin className="h-2.5 w-2.5" /> Location verified against this branch's geofence
                {selectedBranch.allowedRadiusMeters ? ` (${selectedBranch.allowedRadiusMeters}m)` : ""}
              </p>
            )}
          </div>
        )}

        {/* v3.24.0 — Branch Wi-Fi verification: pick the network the device
            is on; the backend matches it against the branch's (or HQ's)
            configured SSIDs for a WIFI-verified punch. */}
        {branchWifiSsids.length > 0 && !openSession && (
          <div className="w-full mt-1">
            <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
              <Wifi className="h-3 w-3" /> Office Wi-Fi
            </label>
            <select
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
            >
              <option value="">Not on office Wi-Fi / detect later</option>
              {branchWifiSsids.map((ssid) => (
                <option key={ssid} value={ssid}>
                  {ssid}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* v3.40.6 — shift-end overtime prompt: the shift has ended and the
            session is still open. Continue (acknowledged) or end the shift
            now — otherwise the shift auto-ends at the shift-end time when
            the 10-minute deadline passes. */}
        {(stats as any)?.overtimePrompt && isClockedIn && (
          <div className="w-full rounded-lg border border-amber-300 bg-amber-50 text-amber-900 p-3 mt-1">
            <p className="text-xs font-bold flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Your shift ended
              {` ${new Date((stats as any).overtimePrompt.shiftEndAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
              — still working?
            </p>
            <p className="text-[11px] mt-1">
              Choose "Continue overtime" to keep working, or end your shift.
              With no answer by{" "}
              {new Date((stats as any).overtimePrompt.autoEndAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              , the shift closes automatically at the shift-end time (no
              unapproved overtime is counted).
            </p>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <Button
                size="sm"
                onClick={() => acknowledgeOvertimeMutation.mutate()}
                disabled={acknowledgeOvertimeMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white h-8 text-xs"
              >
                {acknowledgeOvertimeMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  "Continue overtime"
                )}
              </Button>
              <Button
                size="sm"
                onClick={handleClockOut}
                disabled={clockOutMutation.isPending}
                variant="outline"
                className="h-8 text-xs border-amber-500 text-amber-900 hover:bg-amber-100"
              >
                End shift now
              </Button>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-3 w-full pt-2">
          <Button
            onClick={handleClockIn}
            disabled={statsLoading || clockInMutation.isPending || clockOutMutation.isPending || isClockedIn || (hasClockedOut && !stats?.allowMultiPunch)}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm h-11"
          >
            {clockInMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin text-white" />
            ) : (
              <>
                <LogIn className="mr-2 h-4 w-4" /> Clock In
              </>
            )}
          </Button>

          <Button
            onClick={handleClockOut}
            disabled={statsLoading || clockInMutation.isPending || clockOutMutation.isPending || hasNotClockedIn || hasClockedOut}
            variant="outline"
            className="w-full text-destructive border-destructive/40 hover:bg-destructive/10 h-11"
          >
            {clockOutMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin text-destructive" />
            ) : (
              <>
                <LogOut className="mr-2 h-4 w-4" /> Clock Out
              </>
            )}
          </Button>
        </div>

        {/* v3.24.0 — stale open session: tell the employee what Clock Out
            will close (e.g. yesterday's forgotten session). */}
        {openSessionIsStale && (
          <p className="w-full text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-md px-2 py-1.5">
            You have an open session from{" "}
            {String(openSession.date).slice(0, 10)} — Clock Out will close it
            now.
          </p>
        )}

        {/* BREAKS — isolated sub-section: allowance caption, break-type
            picker, Start/End break with live elapsed timer + usage caps */}
        {/* v3.44.0 — live movement status (distance to the work area) */}
        {movement && breakMovementCfg?.enabled && (
          <div
            className={`w-full flex items-center justify-center gap-1.5 text-[11px] rounded-md border px-2 py-1 ${
              movement.outside
                ? "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-500/30"
                : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-500/30"
            }`}
          >
            <MapPinned className="h-3 w-3" />
            {movement.distance} m from {breakMovementCfg?.refLabel || "your work location"}
            {movement.outside ? " — outside the work area" : " — inside the work area"}
          </div>
        )}
        <div className="w-full rounded-xl border border-border bg-muted/20 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold uppercase tracking-wide text-foreground flex items-center gap-1.5">
              <Coffee className="h-3.5 w-3.5 text-amber-600" /> Breaks
            </span>
            {/* Allowance caption — "Used X of Y min today" (null cap = no cap) */}
            {breakInfo && (
              <span className="text-[10px] text-muted-foreground tabular-nums">
                Used {breakInfo.todayBreakMinutes ?? 0}
                {breakInfo.todayBreakAllowanceMinutes != null
                  ? ` of ${breakInfo.todayBreakAllowanceMinutes}`
                  : ""}{" "}
                min today
              </span>
            )}
          </div>

          {/* Break-type quick picker — hidden while a break is running */}
          {!onBreak && (
            <div className="flex flex-wrap items-center gap-1.5">
              {BREAK_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setBreakType(t)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    breakType === t
                      ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-400"
                      : "border-border text-muted-foreground hover:border-amber-400/60"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}

          <Button
            onClick={onBreak ? handleEndBreak : handleStartBreak}
            disabled={
              statsLoading ||
              clockInMutation.isPending ||
              clockOutMutation.isPending ||
              startBreakMutation.isPending ||
              endBreakMutation.isPending ||
              hasNotClockedIn ||
              hasClockedOut
            }
            variant={onBreak ? "default" : "outline"}
            className={
              onBreak
                ? "w-full bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-sm h-11"
                : "w-full text-foreground border-border hover:bg-muted/10 h-11"
            }
          >
            {startBreakMutation.isPending || endBreakMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Coffee className="mr-2 h-4 w-4" />
                {onBreak
                  ? `End Break · ${formatTime(breakElapsedSeconds)}`
                  : `Start ${breakType} Break`}
              </>
            )}
          </Button>
          {/* Usage line: Today / Week / Month break allowance consumption.
              Amber at ≥80% of a cap, red once exceeded; a null cap shows the
              used minutes only (no cap). */}
          {breakInfo && (
            <p
              className={`text-center text-[11px] tabular-nums ${
                breakUsageSeverity === "over"
                  ? "text-red-600 dark:text-red-400 font-semibold"
                  : breakUsageSeverity === "warn"
                    ? "text-amber-600 dark:text-amber-400 font-semibold"
                    : "text-muted-foreground"
              }`}
            >
              {breakUsageSegments.map((s, i) => (
                <span key={s.label}>
                  {i > 0 && " · "}
                  {s.label} {formatBreakDuration(s.used)}
                  {s.cap != null && s.cap > 0
                    ? `/${formatBreakDuration(s.cap)}`
                    : ""}
                </span>
              ))}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end w-full text-xs px-1">
          <Link
            href="/workspace/attendance"
            className="text-primary hover:underline font-medium text-[11px]"
            title="View muster roll, clock-in/out history, and submit leave or attendance regularization requests"
          >
            History &amp; Regularize →
          </Link>
        </div>

        {/* v3.44.0 — OUT-OF-AREA PROMPT: the employee moved beyond the
            movement radius while clocked in. Prompt to mark a break so the
            movement is recorded (like a biometric device would). */}
        <Dialog
          open={movementPromptOpen}
          onOpenChange={(o) => {
            if (!o) {
              // “I'm at my post” → snooze 10 minutes before re-prompting
              movementSnoozeRef.current = Date.now() + 10 * 60 * 1000;
              setMovementPromptOpen(false);
            }
          }}
        >
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <MapPinned className="h-5 w-5" /> You have moved away from your
                work location
              </DialogTitle>
              <DialogDescription>
                {movement
                  ? `You are ${movement.distance} m from ${
                      breakMovementCfg?.refLabel || "your work location"
                    } (allowed ${breakMovementCfg?.radiusMeters ?? 50} m).`
                  : ""}{" "}
                If you are stepping out, mark a break — your movement out and
                back in will be recorded for management.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button
                onClick={() => startBreakMutation.mutate({ movement: true })}
                disabled={startBreakMutation.isPending}
                className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                {startBreakMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Coffee className="mr-2 h-4 w-4" />
                )}
                Mark {breakType} break (out)
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  movementSnoozeRef.current = Date.now() + 10 * 60 * 1000;
                  setMovementPromptOpen(false);
                }}
              >
                I'm at my post — remind me in 10 min
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* v3.44.0 — BACK-TO-WORK PROMPT: the employee returned inside the
            work area while on break — record the break IN punch. */}
        <Dialog open={backPromptOpen} onOpenChange={setBackPromptOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle className="h-5 w-5" /> Welcome back to your work
                area
              </DialogTitle>
              <DialogDescription>
                You are back within the work radius. End your break so the
                return is recorded and work time resumes.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button
                onClick={() => endBreakMutation.mutate()}
                disabled={endBreakMutation.isPending}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {endBreakMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle className="mr-2 h-4 w-4" />
                )}
                End break (back in)
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setBackPromptOpen(false)}
              >
                Stay on break
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <p className="text-[11px] text-muted-foreground/60 text-center">
          Your location or IP address will be securely recorded for verification.
        </p>
      </CardContent>
    </Card>
  );
}
