"use client";

// ============================================================
// v3.44.0 — FACE ID KIOSK (biometric attendance)
// ============================================================
// A shared kiosk page (tablet at the gate / factory floor) where any
// employee marks attendance with their FACE — built for staff who cannot
// type or remember credentials. The supervisor's tablet stays logged in;
// every punch authenticates by face match on the server, and all the
// normal geofence / network rules still apply.
//
// Layout:
//   1. KIOSK — live camera + big CLOCK button + result overlay (auto reset)
//   2. MY FACE ID — self-enrollment (3 samples) / removal
//   3. ENROLL FOR EMPLOYEE (HR / management) — pick an employee and enroll
//      them right at the kiosk camera
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ScanFace,
  Camera,
  CameraOff,
  Loader2,
  CheckCircle2,
  XCircle,
  UserRoundPlus,
  ShieldAlert,
  WifiOff,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ToastProvider";
import { attendanceApi } from "@/lib/api/attendance";
import { useEmployeesForPicker, fullName, PickerEmployee } from "@/components/ui/employee-search-select";
import EmployeeSearchSelect from "@/components/ui/employee-search-select";
import {
  detectFaceDescriptor,
  isFaceIdRuntimeReady,
  isFaceIdSupported,
  loadFaceIdRuntime,
  startCamera,
  stopCamera,
} from "@/lib/faceSdk";
import { playNotificationSound } from "@/lib/sound";

type KioskPhase =
  | "booting" // models + camera warming up
  | "ready" // watching, waiting for the button
  | "processing" // capture + server roundtrip
  | "result" // showing the punch result
  | "error"; // runtime problem (no camera / CDN blocked)

interface PunchResult {
  ok: boolean;
  title: string;
  detail: string;
}

export function FaceIdKioskPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [phase, setPhase] = useState<KioskPhase>("booting");
  const [bootMessage, setBootMessage] = useState(
    "Loading Face ID engine (first load downloads ~2 MB of models)…"
  );
  const [facePresent, setFacePresent] = useState(false);
  const [result, setResult] = useState<PunchResult | null>(null);
  const [selfEnrolling, setSelfEnrolling] = useState(false);
  const [enrollProgress, setEnrollProgress] = useState(0);
  const [forEmployeeId, setForEmployeeId] = useState<string | null>(null);
  const [forEnrolling, setForEnrolling] = useState(false);
  const [enrollForProgress, setEnrollForProgress] = useState(0);

  const supported = isFaceIdSupported();

  // Face enrollment status of the logged-in user + kiosk roster (admin)
  const { data: faceStatus, refetch: refetchStatus } = useQuery({
    queryKey: ["faceIdStatus"],
    queryFn: attendanceApi.faceStatus,
  });
  const { data: roster, refetch: refetchRoster } = useQuery({
    queryKey: ["faceIdEnrollments"],
    queryFn: attendanceApi.faceEnrollments,
    retry: false, // 403 for non-managers → hide the HR card
  });
  const { data: pickerEmployees = [] } = useEmployeesForPicker();

  // ---- boot: models + camera -------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const boot = async () => {
      if (!supported) {
        setPhase("error");
        setBootMessage(
          "This device has no camera support in the browser. Use the normal Clock In / Clock Out buttons instead."
        );
        return;
      }
      try {
        await loadFaceIdRuntime();
        if (cancelled) return;
        setBootMessage("Starting camera…");
        if (videoRef.current) {
          streamRef.current = await startCamera(videoRef.current, "user");
        }
        if (cancelled) {
          stopCamera(streamRef.current);
          return;
        }
        setPhase("ready");
      } catch (err: any) {
        if (cancelled) return;
        setPhase("error");
        const msg = String(err?.message || err || "");
        if (/permission|NotAllowed/i.test(msg)) {
          setBootMessage(
            "Camera permission was denied. Allow camera access for this page and reload, or use the normal clock buttons."
          );
        } else {
          setBootMessage(
            "Face ID engine could not be loaded (offline or CDN blocked). Attendance via the normal Clock In / Clock Out buttons still works."
          );
        }
      }
    };
    boot();

    // Boot watchdog: if models+camera are not ready in 30s, surface a hint.
    watchdog = setTimeout(() => {
      if (!cancelled && !isFaceIdRuntimeReady()) {
        setBootMessage((m) =>
          m.includes("could not be loaded")
            ? m
            : "Still loading the Face ID engine — slow network. The normal clock buttons remain available."
        );
      }
    }, 30000);

    return () => {
      cancelled = true;
      if (watchdog) clearTimeout(watchdog);
      stopCamera(streamRef.current);
      streamRef.current = null;
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, [supported]);

  // ---- face presence indicator (drives the frame glow) ------------------
  useEffect(() => {
    if (phase !== "ready") return;
    let cancelled = false;
    const tick = async () => {
      try {
        if (videoRef.current && videoRef.current.readyState >= 2) {
          const hit = await detectFaceDescriptor(videoRef.current);
          if (!cancelled) setFacePresent(!!hit);
        }
      } catch {
        /* probe failures are non-fatal */
      }
      if (!cancelled) setTimeout(tick, 900);
    };
    tick();
    return () => {
      cancelled = true;
    };
  }, [phase]);

  const flashResult = useCallback((r: PunchResult) => {
    setResult(r);
    setPhase("result");
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      setResult(null);
      setPhase("ready");
    }, 4500);
  }, []);

  const getDescriptor = useCallback(async (): Promise<number[]> => {
    if (!videoRef.current) throw new Error("Camera is not running.");
    const hit = await detectFaceDescriptor(videoRef.current);
    if (!hit) {
      throw new Error(
        "No face detected — look straight at the camera in good light and try again."
      );
    }
    return hit.descriptor;
  }, []);

  // ---- kiosk punch ------------------------------------------------------
  const clockMutation = useMutation({
    mutationFn: async () => {
      const descriptor = await getDescriptor();
      return attendanceApi.faceClock({ descriptor });
    },
    onSuccess: (res) => {
      playNotificationSound("default");
      flashResult({
        ok: true,
        title:
          res.action === "CLOCK_IN"
            ? `Welcome, ${res.employee.name}!`
            : `Goodbye, ${res.employee.name}!`,
        detail: `${res.action === "CLOCK_IN" ? "Clocked IN" : "Clocked OUT"} at ${res.time} · match ${Math.round(
          res.confidence * 100
        )}%`,
      });
      queryClient.invalidateQueries({ queryKey: ["myDashboardStats"] });
      queryClient.invalidateQueries({ queryKey: ["adminDashboardStats"] });
    },
    onError: (err: any) => {
      playNotificationSound("alert");
      flashResult({
        ok: false,
        title: "Face not recognized",
        detail:
          err?.response?.data?.message ||
          err?.message ||
          "Please try again, or ask HR to enroll your face.",
      });
    },
  });

  const handleKioskClock = () => {
    if (phase !== "ready") return;
    setPhase("processing");
    clockMutation.mutate();
  };

  // ---- shared multi-sample capture for enrollment -----------------------
  const captureSamples = async (
    count: number,
    onProgress: (done: number) => void
  ): Promise<number[][]> => {
    const samples: number[][] = [];
    for (let i = 0; i < count; i++) {
      onProgress(i);
      // small nudge between samples so the enrollment spans angles/positions
      await new Promise((r) => setTimeout(r, 700));
      samples.push(await getDescriptor());
      onProgress(i + 1);
    }
    return samples;
  };

  // ---- self enrollment --------------------------------------------------
  const selfEnroll = useMutation({
    mutationFn: async () => {
      setSelfEnrolling(true);
      const samples = await captureSamples(3, setEnrollProgress);
      return attendanceApi.faceEnroll({ descriptors: samples });
    },
    onSuccess: (res: any) => {
      toast({ title: res.message || "Face ID enrolled." });
      refetchStatus();
      refetchRoster();
    },
    onError: (err: any) => {
      toast({
        title: "Enrollment failed",
        description: err?.response?.data?.message || err?.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setSelfEnrolling(false);
      setEnrollProgress(0);
    },
  });

  // ---- enroll for another employee (HR / management) --------------------
  const enrollFor = useMutation({
    mutationFn: async () => {
      if (!forEmployeeId) throw new Error("Select an employee first.");
      setForEnrolling(true);
      const samples = await captureSamples(3, setEnrollForProgress);
      return attendanceApi.faceEnroll({
        descriptors: samples,
        employeeId: forEmployeeId,
      });
    },
    onSuccess: (res: any) => {
      toast({ title: res.message || "Face ID enrolled." });
      setForEmployeeId(null);
      refetchRoster();
      refetchStatus();
    },
    onError: (err: any) => {
      toast({
        title: "Enrollment failed",
        description: err?.response?.data?.message || err?.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setForEnrolling(false);
      setEnrollForProgress(0);
    },
  });

  const removeSelf = useMutation({
    mutationFn: attendanceApi.faceRemove,
    onSuccess: () => {
      toast({ title: "Face ID removed." });
      refetchStatus();
      refetchRoster();
    },
    onError: (err: any) => {
      toast({
        title: "Could not remove Face ID",
        description: err?.response?.data?.message || err?.message,
        variant: "destructive",
      });
    },
  });

  const canManageRoster = !!roster; // 200 → manager-level permissions

  const selectedEmployee: PickerEmployee | undefined = pickerEmployees.find(
    (e) => e.id === forEmployeeId
  );

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      {/* ---------- KIOSK ---------- */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-lg font-bold">
              <ScanFace className="h-5 w-5 text-primary" /> Face ID Kiosk
            </CardTitle>
            <Badge
              variant="outline"
              className={
                phase === "ready"
                  ? "border-emerald-300 text-emerald-700 dark:text-emerald-400"
                  : phase === "error"
                    ? "border-rose-300 text-rose-700 dark:text-rose-400"
                    : "border-amber-300 text-amber-700 dark:text-amber-400"
              }
            >
              {phase === "booting" && "Starting…"}
              {phase === "ready" && "Ready"}
              {phase === "processing" && "Reading face…"}
              {phase === "result" && "Done"}
              {phase === "error" && "Unavailable"}
            </Badge>
          </div>
          <CardDescription>
            Stand in front of the camera and press the big button — attendance
            is marked by your face. Geofence rules still apply.{" "}
            <Link href="/workspace/attendance" className="underline text-primary">
              Back to attendance
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-border bg-black/90">
            <video
              ref={videoRef}
              playsInline
              muted
              className="aspect-[4/3] w-full object-cover"
              style={{ transform: "scaleX(-1)" }}
            />
            {/* scan frame glow */}
            {phase === "ready" && (
              <div
                className={`pointer-events-none absolute inset-3 rounded-xl border-4 transition-colors ${
                  facePresent
                    ? "border-emerald-400/80 shadow-[0_0_18px_rgba(52,211,153,0.5)_inset]"
                    : "border-white/25"
                }`}
              />
            )}
            {/* boot / error overlay */}
            {(phase === "booting" || phase === "error") && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center">
                {phase === "booting" ? (
                  <Loader2 className="h-8 w-8 animate-spin text-white/80" />
                ) : (
                  <CameraOff className="h-8 w-8 text-rose-300" />
                )}
                <p className="text-xs leading-relaxed text-white/85">{bootMessage}</p>
              </div>
            )}
            {/* result overlay */}
            {phase === "result" && result && (
              <div
                className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center ${
                  result.ok ? "bg-emerald-600/95" : "bg-rose-600/95"
                }`}
              >
                {result.ok ? (
                  <CheckCircle2 className="h-14 w-14 text-white" />
                ) : (
                  <XCircle className="h-14 w-14 text-white" />
                )}
                <p className="text-xl font-bold text-white">{result.title}</p>
                <p className="text-xs text-white/90">{result.detail}</p>
              </div>
            )}
            {phase === "processing" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                <Loader2 className="h-10 w-10 animate-spin text-white" />
              </div>
            )}
          </div>

          <div className="mt-4 flex justify-center">
            <Button
              onClick={handleKioskClock}
              disabled={phase !== "ready" || clockMutation.isPending}
              className="h-20 w-full max-w-md rounded-2xl text-xl font-bold shadow-lg"
              size="lg"
            >
              {clockMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-6 w-6 animate-spin" /> Reading face…
                </>
              ) : (
                <>
                  <Camera className="mr-2 h-6 w-6" /> CLOCK IN / OUT
                </>
              )}
            </Button>
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Illiterate-friendly: one button, the face does the rest. The result
            shows the name and IN/OUT loudly for 4 seconds.
          </p>
        </CardContent>
      </Card>

      {/* ---------- MY FACE ID ---------- */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-4 w-4 text-primary" /> My Face ID
          </CardTitle>
          <CardDescription>
            Enroll once from this camera — then clock in/out by face on any
            kiosk device.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2 text-sm">
            {faceStatus?.enrolled ? (
              <Badge className="bg-emerald-600 text-white">
                Enrolled{" "}
                {faceStatus.enrolledAt
                  ? `· ${new Date(faceStatus.enrolledAt).toLocaleDateString()}`
                  : ""}
              </Badge>
            ) : (
              <Badge variant="outline">Not enrolled</Badge>
            )}
            {faceStatus && !faceStatus.faceIdEnabled && (
              <Badge variant="destructive">Disabled by company settings</Badge>
            )}
          </div>

          {selfEnrolling ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Capturing sample {Math.min(enrollProgress + 1, 3)} of 3 — keep
              looking at the camera…
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => selfEnroll.mutate()}
              disabled={
                phase !== "ready" ||
                selfEnrolling ||
                (faceStatus ? !faceStatus.faceIdEnabled : false)
              }
              className="gap-1.5"
            >
              {selfEnrolling ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ScanFace className="h-4 w-4" />
              )}
              {faceStatus?.enrolled ? "Re-enroll my face" : "Enroll my face"}
            </Button>
            {faceStatus?.enrolled && (
              <Button
                variant="outline"
                onClick={() => removeSelf.mutate()}
                disabled={removeSelf.isPending}
              >
                Remove
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ---------- ENROLL FOR EMPLOYEE (HR) ---------- */}
      {canManageRoster && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <UserRoundPlus className="h-4 w-4 text-primary" /> Enroll an
              employee (HR / management)
            </CardTitle>
            <CardDescription>
              Seat the employee in front of this kiosk camera, pick their name
              and capture 3 samples. Useful for staff who cannot operate the
              app themselves.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <EmployeeSearchSelect
              employees={pickerEmployees}
              value={forEmployeeId}
              onChange={setForEmployeeId}
              placeholder="Search employee by name or code…"
            />
            {forEnrolling ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Capturing sample {Math.min(enrollForProgress + 1, 3)} of 3 for{" "}
                {selectedEmployee ? fullName(selectedEmployee) : "employee"}…
              </div>
            ) : null}
            <Button
              onClick={() => enrollFor.mutate()}
              disabled={
                phase !== "ready" ||
                forEnrolling ||
                !forEmployeeId ||
                (faceStatus ? !faceStatus.faceIdEnabled : false)
              }
              className="gap-1.5"
            >
              {forEnrolling ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserRoundPlus className="h-4 w-4" />
              )}
              Capture face samples
            </Button>

            {/* roster */}
            <div className="mt-2 rounded-lg border border-border">
              <div className="border-b border-border bg-muted/30 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Enrollment roster ({roster?.filter((r) => r.enrolled).length ?? 0}{" "}
                enrolled)
              </div>
              <div className="max-h-48 overflow-y-auto">
                {(roster ?? []).map((r) => (
                  <div
                    key={r.employeeId}
                    className="flex items-center justify-between px-3 py-1.5 text-xs"
                  >
                    <span className="truncate">
                      {r.employeeName}
                      {r.employeeCode ? (
                        <span className="text-muted-foreground"> · {r.employeeCode}</span>
                      ) : null}
                    </span>
                    {r.enrolled ? (
                      <Badge className="bg-emerald-600 text-white">Face ID</Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground">
                        Not enrolled
                      </Badge>
                    )}
                  </div>
                ))}
                {(roster ?? []).length === 0 && (
                  <p className="px-3 py-3 text-xs text-muted-foreground">
                    No employees found.
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ---------- troubleshooting ---------- */}
      <div className="flex flex-wrap gap-4 px-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <WifiOff className="h-3 w-3" /> Offline? Face models load from CDN —
          the normal clock buttons always work.
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldAlert className="h-3 w-3" /> Face matching happens on the
          server; photos are never stored — only math vectors.
        </span>
      </div>
    </div>
  );
}

function FaceIdComingSoonPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <Card className="border-amber-200/70 bg-gradient-to-br from-amber-50 via-white to-orange-50/60 dark:border-amber-900/50 dark:from-amber-950/30 dark:via-slate-900 dark:to-orange-950/20">
        <CardHeader className="space-y-3 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 shadow-sm dark:bg-amber-900/40 dark:text-amber-300">
            <ScanFace className="h-9 w-9" />
          </div>
          <div className="flex justify-center">
            <Badge className="bg-amber-600 text-white hover:bg-amber-600">
              Coming Soon — In Development
            </Badge>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">
            Face ID Biometric Attendance
          </CardTitle>
          <CardDescription className="mx-auto max-w-xl text-sm">
            We are actively developing and testing Face ID attendance so every
            employee — including staff who cannot read, type, or remember login
            credentials — can mark attendance effortlessly with a single glance
            at the kiosk camera.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border bg-background/80 p-3 text-center">
              <p className="text-xs font-semibold">One-Tap Gate Kiosk</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                No typing or passwords required at entry.
              </p>
            </div>
            <div className="rounded-lg border bg-background/80 p-3 text-center">
              <p className="text-xs font-semibold">Anti-Spoof &amp; Geofence</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Server-verified matching with branch location rules.
              </p>
            </div>
            <div className="rounded-lg border bg-background/80 p-3 text-center">
              <p className="text-xs font-semibold">Next: Wages System</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Built to power automated daily/shift wages next.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button asChild variant="default">
              <Link href="/workspace/attendance">Go to Attendance</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/workspace/dashboard">Back to Dashboard</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

const FACE_ID_LIVE = process.env.NEXT_PUBLIC_FACE_ID_ENABLED === "true";

export default function FaceIdPageEntry() {
  return FACE_ID_LIVE ? <FaceIdKioskPage /> : <FaceIdComingSoonPage />;
}
