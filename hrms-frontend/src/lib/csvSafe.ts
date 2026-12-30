/**
 * Client-side CSV cell sanitizer preventing spreadsheet formula injection
 * (CWE-1236) while preserving numeric values and RFC-4180 quoting.
 */
export function csvSafeCell(val: unknown): string {
  if (val === null || val === undefined) return '""';
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}
