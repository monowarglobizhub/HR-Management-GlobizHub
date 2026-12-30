"use client";

// ============================================================
// MapsLinkField (v3.36.0) — paste a Google Maps link, auto-fill
// latitude / longitude / address on a branch form.
// ============================================================
// Parses the link client-side (no key, no server round-trip). When the
// link carries coordinates the address is reverse-geocoded via
// OpenStreetMap Nominatim; a place-name link (/maps/place/... or a text
// query) is forward-geocoded the same way. Both lookups are best-effort:
// on failure the parent keeps whatever was typed manually and a message
// explains it.
// ============================================================

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link2, Loader2, MapPin } from "lucide-react";
import {
  parseGoogleMapsUrl,
  reverseGeocode,
  geocodePlace,
} from "@/lib/geo";

export interface MapsApplyResult {
  lat: number;
  lng: number;
  address?: string;
  place?: string;
}

export function MapsLinkField({
  onApply,
}: {
  onApply: (result: MapsApplyResult) => void;
}) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleFetch = async () => {
    const parsed = parseGoogleMapsUrl(link);
    if (!parsed || (!Number.isFinite(parsed.lat) && !parsed.place)) {
      setMsg({
        ok: false,
        text: "Couldn't find a location in that link — paste a Google Maps URL (share link, pin link or @lat,lng) or a plain \"lat,lng\" pair.",
      });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      let { lat, lng, place } = parsed;
      let address: string | undefined;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        address = (await reverseGeocode(lat, lng)) ?? undefined;
        setMsg({
          ok: true,
          text: address
            ? "Coordinates and address filled from the link."
            : "Coordinates filled from the link (address lookup unavailable — you can type it manually).",
        });
      } else if (place) {
        const geo = await geocodePlace(place);
        if (!geo) {
          setMsg({
            ok: false,
            text: "Couldn't resolve that place name — try a Maps link that contains pin coordinates (the @lat,lng or !3d..!4d kind).",
          });
          return;
        }
        lat = geo.lat;
        lng = geo.lng;
        address = geo.address;
        setMsg({ ok: true, text: "Location resolved from the place name." });
      } else {
        return;
      }
      onApply({ lat, lng, address, place });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-sky-300 bg-sky-50/40 dark:bg-sky-500/5 p-2 space-y-1.5">
      <div className="flex gap-2 items-center">
        <Input
          placeholder="Google Maps link (https://maps.app.goo.gl/… or /maps/@lat,lng)"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            if (msg) setMsg(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleFetch();
            }
          }}
          className="h-8 text-sm bg-background"
        />
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={handleFetch}
          disabled={busy || !link.trim()}
          className="h-8 shrink-0 text-xs"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
          ) : (
            <Link2 className="w-3.5 h-3.5 mr-1" />
          )}
          {busy ? "Fetching…" : "Fetch"}
        </Button>
      </div>
      {msg ? (
        <p
          className={`text-[11px] leading-snug flex items-start gap-1 ${
            msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
          }`}
        >
          <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
          {msg.text}
        </p>
      ) : (
        <p className="text-[10px] text-slate-500 leading-snug">
          Paste a Google Maps link to auto-fill coordinates &amp; address — works with
          share links, pin links, place links or a raw "lat,lng" pair.
        </p>
      )}
    </div>
  );
}
