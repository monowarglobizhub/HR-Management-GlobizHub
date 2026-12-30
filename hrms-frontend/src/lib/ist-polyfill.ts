// v3.42.4 — GLOBAL IST DEFAULT for date/time rendering.
//
// GlobizHR is India-based software: the company operates in Asia/Kolkata.
// Before this module, 280+ `toLocaleString` / `toLocaleDateString` /
// `toLocaleTimeString` calls rendered in the VIEWER's device timezone, so
// phones set to a non-IST zone (or browsers with a wrong locale) displayed
// shifted times — the recurring "time is wrong" class of bugs.
//
// This patch makes IST the default render timezone for every Date.toLocale*
// call that does NOT explicitly pass a `timeZone` option. Callers that pass
// their own timeZone (e.g. an interview scheduled in another zone) keep
// working unchanged. Applied on BOTH server (SSR) and client so hydration
// is consistent.
//
// Imported first in src/app/layout.tsx — must run before any component.

const IST_DEFAULT_TIMEZONE = "Asia/Kolkata";

const METHODS = [
  "toLocaleString",
  "toLocaleDateString",
  "toLocaleTimeString",
] as const;

type AnyFn = (...args: unknown[]) => string;

function applyISTDefaults(): void {
  const g = globalThis as Record<string, unknown>;
  if (g.__globizhrISTPatched) return;
  g.__globizhrISTPatched = true;

  for (const method of METHODS) {
    const original = Date.prototype[method] as unknown as AnyFn;
    if (!original) continue;
    const patched: AnyFn = function (this: Date, ...args: unknown[]) {
      const locale = args[0];
      const options = args[1];
      const hasExplicitTZ =
        options &&
        typeof options === "object" &&
        !Array.isArray(options) &&
        (options as { timeZone?: string }).timeZone;
      if (hasExplicitTZ) {
        return original.apply(this, args);
      }
      const mergedOptions = {
        ...(typeof options === "object" && options ? options : {}),
        timeZone: IST_DEFAULT_TIMEZONE,
      };
      return original.call(this, locale as never, mergedOptions as never);
    };
    Date.prototype[method] = patched as unknown as typeof Date.prototype[
      typeof method
    ];
  }
}

applyISTDefaults();
