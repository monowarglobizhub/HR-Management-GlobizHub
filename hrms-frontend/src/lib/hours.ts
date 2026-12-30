/**
 * v3.25.1 — HH:MM duration formatting ("overtime shows long time frame show
 * HH:MM and also total work count also in HH:MM").
 *
 * The backend stores hours as a decimal (8.5 = 8h30m). Every attendance
 * surface now renders that as `08:30` instead of a raw "8.5 hrs" float.
 */
export function formatHM(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) {
    return "--";
  }
  const totalMinutes = Math.round(Number(value) * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** `08:30` → "8h 30m" variant for compact cards where HH:MM needs clarity. */
export function formatHMHrs(value: number | null | undefined): string {
  const hm = formatHM(value);
  if (hm === "--") return hm;
  const [h, m] = hm.split(":");
  return m === "00" ? `${parseInt(h, 10)}h` : `${parseInt(h, 10)}h ${parseInt(m, 10)}m`;
}
