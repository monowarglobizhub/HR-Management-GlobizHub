"use client";

// ============================================================
// PunchLocation (v3.36.0) — exact field-punch location for HR/Admin.
// v3.25.1 — CLOCK-OUT MAP SYSTEM: the component now shows BOTH punches
// (clock-in and clock-out coordinates) with an embedded map preview,
// matching the register's "also map the clock-out" requirement. The map
// embeds Google Maps (no API key needed) and opens in a full tab on click.
// ============================================================
// Renders the GPS coordinates captured at clock-in/out: a compact pin with
// the deputation point label (or distance from the expected branch point),
// the coordinate pair, the captured address and a one-click Google Maps
// link so HR/Admin can see exactly where a field employee punched from.
// Renders an em-dash when no GPS was captured (Wi-Fi / IP punches).
// ============================================================

import { useState } from "react";
import { MapPin, ExternalLink, LogIn, LogOut } from "lucide-react";
import { googleMapsLink } from "@/lib/geo";

/** Inline map preview (Google Maps embed, keyless) with a toggle. */
export function PunchMap({
  lat,
  lng,
  label,
  height = 140,
}: {
  lat: number;
  lng: number;
  label?: string;
  height?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-border overflow-hidden bg-muted/40">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <MapPin className="w-3.5 h-3.5 shrink-0 text-sky-600" />
          <span className="truncate">{label || "Punch location"}</span>
        </span>
        <span className="text-[10px] text-muted-foreground shrink-0">
          {open ? "Hide map" : "Show map"}
        </span>
      </button>
      {open ? (
        <iframe
          title={`Map of ${lat.toFixed(5)}, ${lng.toFixed(5)}`}
          src={`https://maps.google.com/maps?q=${lat},${lng}&z=15&output=embed`}
          className="w-full border-0"
          style={{ height }}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      ) : null}
    </div>
  );
}

export function PunchLocation({ record }: { record: any }) {
  const lat = record?.clockInLatitude;
  const lng = record?.clockInLongitude;
  const outLat = record?.checkOutLatitude ?? record?.clockOutLatitude;
  const outLng = record?.checkOutLongitude ?? record?.clockOutLongitude;
  if (lat == null && outLat == null) {
    return <span className="text-xs text-muted-foreground/70">—</span>;
  }

  const distance = record?.distanceFromExpected;
  const label: string =
    record?.deputationPoint ||
    (distance != null ? `${distance} m from base` : "GPS punch");
  const address: string = record?.clockInAddress || "";

  return (
    <div className="flex flex-col gap-1 min-w-0">
      {lat != null ? (
        <div className="flex flex-col gap-0.5 min-w-0">
          <span
            className="inline-flex items-center gap-1 text-xs font-medium text-foreground min-w-0"
            title={address ? `${label} — ${address}` : label}
          >
            <LogIn className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
            <span className="truncate max-w-[140px]">{label}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span className="font-mono text-[10px] text-muted-foreground">
              {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}
            </span>
            <a
              href={googleMapsLink(lat, lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-400 hover:underline"
              title="Open the clock-in location in Google Maps"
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
      ) : null}

      {/* v3.25.1 — clock-out coordinates with its own map link */}
      {outLat != null && outLng != null ? (
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground min-w-0">
            <LogOut className="w-3.5 h-3.5 shrink-0 text-orange-600" />
            <span className="truncate max-w-[140px]">Clock-out spot</span>
          </span>
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span className="font-mono text-[10px] text-muted-foreground">
              {Number(outLat).toFixed(5)}, {Number(outLng).toFixed(5)}
            </span>
            <a
              href={googleMapsLink(outLat, outLng)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-400 hover:underline"
              title="Open the clock-out location in Google Maps"
            >
              Map <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </span>
          {record?.checkOutDistanceMeters != null ? (
            <span className="text-[10px] text-muted-foreground">
              {record.checkOutDistanceMeters} m from branch at clock-out
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
