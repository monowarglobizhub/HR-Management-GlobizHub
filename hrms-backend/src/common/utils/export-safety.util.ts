/**
 * v3.48.0 — Shared export security & formatting helpers.
 */

/**
 * Neutralize spreadsheet formula injection (CWE-1236) and apply RFC-4180
 * CSV quoting. Any cell value starting with =, +, -, @, \t, or \r is
 * prefixed with a single quote so Excel / Sheets treats it as literal text.
 * Pure numeric values (e.g. -125.50) are left intact so sums still work.
 */
export function csvSafeCell(val: unknown): string {
  if (val === null || val === undefined) return '""';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Sanitize dynamic values interpolated into HTTP Content-Disposition filenames
 * to prevent CRLF header injection, quotes, or path traversal characters.
 */
export function sanitizeFilename(raw: unknown, fallback = 'export'): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}
