/** Minimal RFC 4180 CSV parser/serializer. */
export class CsvError extends Error {}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') {
      if (cell !== '') throw new CsvError('Malformed CSV: unexpected quote inside a field');
      quoted = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
    i++;
  }
  if (quoted) throw new CsvError('Malformed CSV: unterminated quoted field');
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

/** Spreadsheet formula injection guard: prefix cells starting with = + - @ (text only). */
function guard(s: string): string {
  return /^[=+@]/.test(s) || /^-(?!\d)/.test(s) ? `'${s}` : s;
}

export function toCsv(rows: (string | number | undefined | null)[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = typeof v === 'number' ? String(v) : guard(v ?? '');
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(','),
    )
    .join('\r\n');
}
