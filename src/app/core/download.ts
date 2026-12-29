/** Rows as CSV (RFC 4180). */
export function csv(rows: string[][]): string {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return rows.map((r) => r.map(esc).join(',') + '\r\n').join('');
}

/** For a file meant for a spreadsheet: a text that starts like a formula stays a text there. */
export function plainCell(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** Hands a file to the browser's downloads. */
export function saveFile(name: string, body: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name.replace(/[\\/:*?"<>|\s]+/g, '-');
  a.click();
  URL.revokeObjectURL(a.href);
}
