/**
 * Minimal RFC-4180 CSV serializer. Pure and UI-independent (ADR-0014) so the
 * same code runs in the browser, in a server function and in tests.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  // Guard against spreadsheet formula injection in exported data.
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}

export function toCsv(headers: readonly string[], rows: readonly unknown[][]): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) lines.push(row.map(escapeCsvCell).join(","));
  return lines.join("\r\n");
}

export function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
