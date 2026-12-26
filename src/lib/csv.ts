/**
 * Safe CSV serializer with formula-injection neutralization for spreadsheet apps.
 */
export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const headLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((r) => r.map(escapeCsvCell).join(','));
  return [headLine, ...dataLines].join('\r\n');
}
