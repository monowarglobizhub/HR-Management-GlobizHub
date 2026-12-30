// ============================================================
// v3.44.0 — Notification sound system (WebAudio, no asset files)
// ============================================================
// Why: "Notifications received are not noticed due to this" — the bell
// popup alone was too easy to miss, so every NEW notification now plays a
// short chime. Two tones:
//   • default  — soft two-note chime for regular notifications
//   • alert    — louder three-note rising tone for urgent markers
//                 ([URGENT] broadcasts, [After-hours] clock-outs)
// A speaker toggle lives in the notification dropdown; the preference is
// stored in localStorage ("notifSoundEnabled", default ON).
// WebAudio requires a user gesture on first use in a tab; the AudioContext
// is created lazily and resumed on the first play attempt — by the time a
// notification arrives the user has normally interacted with the app
// (login click, navigation), which unlocks audio.
// ============================================================

const STORAGE_KEY = "notifSoundEnabled";

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // private mode etc. — preference just won't persist
  }
}

let ctx: AudioContext | null = null;
let unlockBound = false;

function bindUserGestureUnlock() {
  if (typeof window === "undefined" || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    try {
      const AC =
        (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      if (!ctx) ctx = new AC();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      if (ctx && ctx.state === "running") {
        window.removeEventListener("pointerdown", unlock);
        window.removeEventListener("keydown", unlock);
        window.removeEventListener("touchstart", unlock);
      }
    } catch {
      // ignore
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
}

if (typeof window !== "undefined") {
  bindUserGestureUnlock();
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  bindUserGestureUnlock();
  try {
    const AC =
      (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx && ctx.state === "suspended") {
      // Fire-and-forget resume; allowed after any user gesture in the tab.
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  } catch {
    return null;
  }
}

/** Play one short tone. freq in Hz, startTime offset in seconds. */
function tone(
  audio: AudioContext,
  freq: number,
  startAt: number,
  duration: number,
  volume: number,
) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, audio.currentTime + startAt);
  gain.gain.linearRampToValueAtTime(
    volume,
    audio.currentTime + startAt + 0.02,
  );
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    audio.currentTime + startAt + duration,
  );
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(audio.currentTime + startAt);
  osc.stop(audio.currentTime + startAt + duration + 0.05);
}

/**
 * Play the notification chime.
 * kind = "default" → two-note chime; "alert" → louder rising triple tone.
 */
export function playNotificationSound(kind: "default" | "alert" = "default") {
  if (!isNotificationSoundEnabled()) return;
  const audio = getAudioContext();
  if (!audio) return;
  try {
    if (audio.state === "suspended") {
      void audio.resume().catch(() => undefined);
      return; // this attempt is unlocked for the next one
    }
    if (kind === "alert") {
      // Urgent / after-hours: rising E5 → A5 → C#6, slightly louder
      tone(audio, 659.25, 0, 0.16, 0.22);
      tone(audio, 880.0, 0.18, 0.16, 0.24);
      tone(audio, 1108.73, 0.36, 0.26, 0.26);
    } else {
      // Regular: gentle E5 → G5
      tone(audio, 659.25, 0, 0.14, 0.14);
      tone(audio, 783.99, 0.16, 0.2, 0.16);
    }
  } catch {
    // Audio is best-effort — never break the UI over a chime.
  }
}

/**
 * Map a notification to its sound kind. Titles that carry the broadcast
 * engine's [URGENT] marker or the attendance engine's [After-hours]
 * escalation get the louder alert tone; everything else chimes softly.
 */
export function notificationSoundKind(
  title?: string | null,
  type?: string | null,
): "default" | "alert" {
  const t = String(title || "").toUpperCase();
  if (t.includes("[URGENT]") || t.includes("[AFTER-HOURS]")) return "alert";
  if (String(type || "").toUpperCase() === "ALERT") return "alert";
  return "default";
}
