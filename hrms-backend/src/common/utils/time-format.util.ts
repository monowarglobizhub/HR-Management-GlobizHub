/**
 * State/City driven time-format detection (registration + company settings).
 * The company-wide clock format (12h / 24h) is auto-detected from the
 * registered country/state — the HQ branch location wins when present.
 * Admins can always override it in Company Settings.
 */

// Countries that conventionally use the 12-hour clock (ISO-2 codes)
const TWELVE_HOUR_COUNTRIES = new Set([
  'in', 'us', 'ca', 'au', 'nz', 'ph', 'pk', 'bd', 'lk', 'np',
  'sa', 'ae', 'qa', 'kw', 'bh', 'om', 'eg', 'my', 'id', 'ng', 'ke',
]);

const COUNTRY_ALIASES: Record<string, string> = {
  india: 'in',
  'united states': 'us',
  usa: 'us',
  'united states of america': 'us',
  canada: 'ca',
  australia: 'au',
  'new zealand': 'nz',
  philippines: 'ph',
  pakistan: 'pk',
  bangladesh: 'bd',
  'sri lanka': 'lk',
  nepal: 'np',
  'saudi arabia': 'sa',
  'united arab emirates': 'ae',
  uae: 'ae',
  qatar: 'qa',
  kuwait: 'kw',
  bahrain: 'bh',
  oman: 'om',
  egypt: 'eg',
  malaysia: 'my',
  indonesia: 'id',
  nigeria: 'ng',
  kenya: 'ke',
};

export type TimeFormat = '12h' | '24h';

export function detectTimeFormat(
  country?: string | null,
  _state?: string | null,
): TimeFormat {
  // India-first product default when no country is captured yet
  if (!country) return '12h';
  const normalized = String(country).trim().toLowerCase();
  const code = COUNTRY_ALIASES[normalized] ?? normalized;
  return TWELVE_HOUR_COUNTRIES.has(code) ? '12h' : '24h';
}
