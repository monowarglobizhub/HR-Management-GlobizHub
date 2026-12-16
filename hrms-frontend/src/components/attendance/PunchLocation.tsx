"use client";

// ============================================================
// PunchLocation (v3.36.0) — exact field-punch location for HR/Admin.
// ============================================================
// Renders the GPS coordinates captured at clock-in: a compact pin with
// the deputation point label (or distance from the expected branch
// point), the coordinate pair, the captured address and a one-click
// Google Maps link so HR/Admin can see exactly where a field employee
// punched from. Renders an em-dash when no GPS was captured (Wi-Fi /
// IP punches).
// ============================================================

import { MapPin, ExternalLink } from "lucide-react";
import { googleMapsLink } from "@/lib/geo";

export function PunchLocation({ record }: { record: any }) {
  const lat = record?.clockInLatitude;
  const lng = record?.clockInLongitude;
  if (lat == null || lng == null) {
    return <span className="text-xs text-muted-foreground/70">—</span>;
  }

  const coords = `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
  const distance = record?.distanceFromExpected;
  const label: string =
    record?.deputationPoint ||
    (distance != null ? `${distance} m from base` : "GPS punch");
  const address: string = record?.clockInAddress || "";
  const title = address ? `${label} — ${address}` : label;

  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span
        className="inline-flex items-center gap-1 text-xs font-medium text-foreground min-w-0"
        title={title}
      >
        <MapPin className="w-3.5 h-3.5 shrink-0 text-sky-600" />
        <span className="truncate max-w-[140px]">{label}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 min-w-0">
        <span className="font-mono text-[10px] text-muted-foreground">
          {coords}
        </span>
        <a
          href={googleMapsLink(lat, lng)}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-400 hover:underline"
          title="Open the exact punch location in Google Maps"
        >
          Map <ExternalLink className="w-2.5 h-2.5" />
        </a>
      </span>
      {address ? (
        <span
          className="text-[10px] text-muted-foreground truncate max-w-[180px]"
          title={address}
        >
          {address}
        </span>
      ) : null}
    </div>
  );
}
