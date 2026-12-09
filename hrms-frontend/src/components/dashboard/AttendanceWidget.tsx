"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { attendanceApi, organizationApi } from "@/lib/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, MapPin, Loader2, LogIn, LogOut, AlertCircle, CheckCircle, Building2, Clock3, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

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

export function AttendanceWidget() {
  const queryClient = useQueryClient();
  const [locationError, setLocationError] = useState("");
  const [locationNotice, setLocationNotice] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [secondsWorked, setSecondsWorked] = useState(0);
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

  // 1. Fetch today's attendance stats for the logged-in user
  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["myDashboardStats"],
    queryFn: attendanceApi.getMyStats,
  });

  // Calculate work duration in seconds and manage ticking clock interval
  useEffect(() => {
    let interval: NodeJS.Timeout;

    const updateTimer = () => {
      if (stats?.checkInTime) {
        const start = new Date(stats.checkInTime).getTime();
        const end = stats.checkOutTime ? new Date(stats.checkOutTime).getTime() : Date.now();
        const diff = Math.max(0, Math.floor((end - start) / 1000));
        setSecondsWorked(diff);
      } else {
        setSecondsWorked(0);
      }
    };

    updateTimer();

    // Only tick when clocked in and not clocked out yet
    if (stats?.checkInTime && !stats?.checkOutTime) {
      interval = setInterval(updateTimer, 1000);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [stats?.checkInTime, stats?.checkOutTime]);

  // Mutation for Clocking In
  const clockInMutation = useMutation({
    mutationFn: (payload: {
      latitude: number | null;
      longitude: number | null;
      accuracy?: number;
      address?: string;
      deputationPoint?: string;
      branchId?: string;
    }) => attendanceApi.clockIn(payload),
    onSuccess: (data) => {
      setSuccessMessage(data.message || "Successfully clocked in!");
      setLocationError("");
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
    mutationFn: (coords: { latitude?: number | null; longitude?: number | null }) =>
      attendanceApi.clockOut(coords),
    onSuccess: (data) => {
      setSuccessMessage(data.message || "Successfully clocked out!");
      setLocationError("");
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
      queryClient.invalidateQueries({ queryKey: ["adminDashboardStats"] });
    },
    onError: (error: any) => {
      setLocationError(error.response?.data?.message || "Failed to clock out.");
      setSuccessMessage("");
    },
  });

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
      clockInMutation.mutate({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        address: coords.address,
        deputationPoint,
        branchId,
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

  const handleClockOut = () => {
    setLocationError("");
    setSuccessMessage("");

    if (!navigator.geolocation) {
      clockOutMutation.mutate({});
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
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

  const isClockedIn = !!stats?.checkInTime && !stats?.checkOutTime;
  const hasClockedOut = !!stats?.checkInTime && !!stats?.checkOutTime;
  const hasNotClockedIn = !stats?.checkInTime;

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
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
                hour12: true,
              })
            : "--:--"}
          {stats?.checkInTime
            ? ` · In ${new Date(stats.checkInTime).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })}`
            : " · Not clocked in yet"}
          {stats?.checkOutTime
            ? ` · Out ${new Date(stats.checkOutTime).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })}`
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
          
          {/* Central digital clock values */}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <span className="text-lg sm:text-xl font-bold tracking-tighter text-foreground font-mono whitespace-nowrap">
              {statsLoading ? "00:00:00" : formatTime(secondsWorked)}
            </span>
            <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
              {statsLoading ? (
                "Loading..."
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
          {locationNotice && (
            <Alert className="py-2 bg-muted text-muted-foreground border-border">
              <MapPin className="h-4 w-4" />
              <AlertDescription className="text-xs ml-2">{locationNotice}</AlertDescription>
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

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-3 w-full pt-2">
          <Button
            onClick={handleClockIn}
            disabled={statsLoading || clockInMutation.isPending || clockOutMutation.isPending || isClockedIn || (hasClockedOut && !(stats as any)?.allowMultiPunch)}
            className="w-full bg-primary hover:bg-primary/90 text-secondary font-bold shadow-sm h-12"
          >
            {clockInMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin text-secondary" />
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
            className="w-full text-foreground border-border hover:bg-muted/10 h-12"
          >
            {clockOutMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground/60" />
            ) : (
              <>
                <LogOut className="mr-2 h-4 w-4" /> Clock Out
              </>
            )}
          </Button>
        </div>

        <div className="flex items-center justify-between w-full text-xs px-1">
          <Link
            href="/workspace/attendance"
            className="text-primary hover:underline font-medium text-[11px]"
          >
            Muster Roll & History →
          </Link>
          <Link
            href="/workspace/attendance"
            className="text-muted-foreground hover:text-foreground text-[11px]"
          >
            Regularize
          </Link>
        </div>

        <p className="text-[11px] text-muted-foreground/60 text-center">
          Your location or IP address will be securely recorded for verification.
        </p>
      </CardContent>
    </Card>
  );
}
