/** Calendar dates are plain "YYYY-MM-DD" strings; no timezone is involved in any calculation. */
export type ISODate = string;

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(s: string): boolean {
  const m = RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parts(s: ISODate): { y: number; m: number; d: number } {
  const m = RE.exec(s);
  if (!m) throw new Error(`Invalid date: ${s}`);
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function toDate(y: number, m: number, d: number): ISODate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Add whole months, clamping the day to the target month's length (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(s: ISODate, n: number, anchorDay?: number): ISODate {
  const { y, m, d } = parts(s);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return toDate(ny, nm, Math.min(anchorDay ?? d, daysInMonth(ny, nm)));
}

export function addDays(s: ISODate, n: number): ISODate {
  const { y, m, d } = parts(s);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return toDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDays(a: ISODate, b: ISODate): number {
  const pa = parts(a);
  const pb = parts(b);
  return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86_400_000);
}

export function monthKey(s: ISODate): string {
  return s.slice(0, 7);
}

export function monthRange(year: number, month: number): { from: ISODate; to: ISODate } {
  return { from: toDate(year, month, 1), to: toDate(year, month, daysInMonth(year, month)) };
}

export function inRange(s: ISODate, from?: ISODate, to?: ISODate): boolean {
  return (!from || s >= from) && (!to || s <= to);
}

/** Today in the device's local timezone as YYYY-MM-DD. */
export function todayLocal(now: Date = new Date()): ISODate {
  return toDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function nowTimeLocal(now: Date = new Date()): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(s: ISODate): string {
  const { y, m, d } = parts(s);
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
}
export function monthLabel(year: number, month: number): string {
  return `${MONTHS[month - 1]} ${year}`;
}
