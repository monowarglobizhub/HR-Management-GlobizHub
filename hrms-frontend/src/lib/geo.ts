// ============================================================
// Geo helpers (v3.36.0)
// ============================================================
// Parse a pasted Google Maps link into coordinates (+ optional place
// name), and best-effort reverse-geocode coordinates into an address
// via OpenStreetMap Nominatim (free, no API key). Everything degrades
// gracefully: if parsing or geocoding fails the caller keeps whatever
// the user typed manually.
// ============================================================

export interface MapsParseResult {
  lat: number;
  lng: number;
  /** Human-readable place label extracted from the URL, if any. */
  place?: string;
}

/**
 * Extract coordinates from the URL shapes Google Maps produces:
 *  - https://www.google.com/maps/@12.9716,77.5946,17z        (@lat,lng)
 *  - https://.../maps/place/Foo/!3d12.9716!4d77.5946...      (!3dlat!4dlng)
 *  - https://.../maps?q=12.9716,77.5946                       (q=lat,lng)
 *  - https://.../maps/search/?api=1&query=12.9716,77.5946     (query=lat,lng)
 *  - https://.../maps?ll=12.9716,77.5946                      (legacy ll=)
 *  - https://.../maps/place/Foo+Bar/...                       (place name only)
 *  - "12.9716,77.5946"                                        (raw pair)
 */
export function parseGoogleMapsUrl(input: string): MapsParseResult | null {
  const raw = (input || "").trim();
  if (!raw) return null;

  const tryPair = (a: string | undefined, b: string | undefined): MapsParseResult | null => {
    const lat = Number.parseFloat(a ?? "");
    const lng = Number.parseFloat(b ?? "");
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  };

  // 1) Place URLs carry exact coords in !3dlat!4dlng tokens.
  const dMatch = raw.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (dMatch) {
    const pair = tryPair(dMatch[1], dMatch[2]);
    if (pair) return { ...pair, ...extractPlace(raw, pair) };
  }

  // 2) /maps/@lat,lng[,zoom][,opts]
  const atMatch = raw.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[,\d.]*)?/);
  if (atMatch) {
    const pair = tryPair(atMatch[1], atMatch[2]);
    if (pair) return { ...pair, ...extractPlace(raw, pair) };
  }

  // 3) query params: q= / query= / ll= / destination= / center= — first
  //    value that looks like "lat,lng" wins.
  let q: URLSearchParams | null = null;
  try {
    q = new URL(raw).searchParams;
  } catch {
    // Not an absolute URL — try treating it as query soup anyway below.
  }
  const keys = ["q", "query", "ll", "destination", "center"];
  for (const k of keys) {
    const v = q?.get(k) ?? (raw.match(new RegExp(`[?&]${k}=([^&]+)`))?.[1] ?? null);
    if (!v) continue;
    const decoded = decodeURIComponent(v);
    const m = decoded.match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
    if (m) {
      const pair = tryPair(m[1], m[2]);
      if (pair) return pair;
    }
    // A textual query (e.g. "Victoria Memorial, Kolkata") — return place only.
    if (k === "q" || k === "query" || k === "destination") {
      if (decoded && !decoded.startsWith("http") && decoded.length > 2 && !/^[\d.,\s-]+$/.test(decoded)) {
        return { lat: NaN, lng: NaN, place: decoded } as MapsParseResult;
      }
    }
  }

  // 4) /maps/place/<Name>/... — place name without coords.
  const placePath = raw.match(/\/maps\/place\/([^/@!?]+)/);
  if (placePath) {
    const place = decodeURIComponent(placePath[1])
      .replace(/\+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (place) return { lat: NaN, lng: NaN, place } as MapsParseResult;
  }

  // 5) Raw "lat,lng" paste.
  const rawPair = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (rawPair) return tryPair(rawPair[1], rawPair[2]);

  return null;
}

function extractPlace(raw: string, pair: MapsParseResult): { place?: string } {
  const placePath = raw.match(/\/maps\/place\/([^/@!?]+)/);
  if (!placePath) return {};
  const place = decodeURIComponent(placePath[1]).replace(/\+/g, " ").replace(/\s+/g, " ").trim();
  return place ? { place } : {};
}

/** Stable Google Maps link for coordinates (used across the app). */
export function googleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

/**
 * Best-effort reverse geocode via OpenStreetMap Nominatim (no API key).
 * Returns null on any failure (offline, rate-limited, blocked) — callers
 * should keep the user's manual address in that case.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) return null;
    const data = await res.json();
    const name: string | undefined = data?.display_name;
    return name && typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}

/**
 * Best-effort forward geocode of a place label (for /place/ links that
 * carry no coordinates). Returns { lat, lng, address } or null.
 */
export async function geocodePlace(place: string): Promise<{ lat: number; lng: number; address: string } | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(place)}`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) return null;
    const rows = await res.json();
    const hit = Array.isArray(rows) ? rows[0] : null;
    const lat = Number.parseFloat(hit?.lat ?? "");
    const lng = Number.parseFloat(hit?.lon ?? "");
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng, address: hit.display_name || place };
  } catch {
    return null;
  }
}
