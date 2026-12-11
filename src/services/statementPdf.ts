import type { Statement } from '../domain/statement';
import { STATEMENT_DISCLAIMER, statementPeriodLabel } from '../domain/statement';
import { formatDate } from '../domain/dates';
import type { Paise } from '../domain/money';

/**
 * Tiny dependency-free PDF writer for account statements (A4, Helvetica, text and rules only).
 * Works offline in the browser and in the Android WebView. The ₹ sign is not in the standard PDF font, so amounts
 * are written as "Rs." and any other character outside Latin-1 becomes "?".
 */

const W = 595;
const H = 842;
const M = 40;
const NAVY: [number, number, number] = [0.043, 0.122, 0.227];
const GREEN: [number, number, number] = [0.016, 0.471, 0.341];
const RED: [number, number, number] = [0.725, 0.11, 0.11];
const GREY: [number, number, number] = [0.36, 0.42, 0.51];
const LINE: [number, number, number] = [0.88, 0.9, 0.94];

function clean(s: string): string {
  let out = '';
  for (const ch of s.replace(/₹/g, 'Rs.').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')) {
    const c = ch.charCodeAt(0);
    out += c >= 32 && c <= 255 ? ch : '?';
  }
  return out;
}
const esc = (s: string) => clean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Helvetica advance widths (per 1000 em) for the glyphs that matter for right-aligning numbers. */
function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of clean(s)) {
    if (ch >= '0' && ch <= '9') w += 556;
    else if (ch === '.' || ch === ',' || ch === ' ') w += 278;
    else if (ch === '-' || ch === '(' || ch === ')') w += 333;
    else if (ch === '+') w += 584;
    else if (ch >= 'A' && ch <= 'Z') w += bold ? 722 : 667;
    else if (ch === 'm' || ch === 'w') w += 833;
    else if (ch === 'i' || ch === 'l' || ch === 'j' || ch === 't' || ch === 'f' || ch === 'r') w += 270;
    else w += bold ? 590 : 540;
  }
  return (w / 1000) * size;
}

function fit(s: string, maxWidth: number, size: number): string {
  const t = clean(s);
  if (textWidth(t, size) <= maxWidth) return t;
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(`${t.slice(0, mid)}...`, size) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${t.slice(0, lo).trimEnd()}...`;
}

const rupees = (p: Paise): string => {
  const neg = p < 0;
  const abs = Math.abs(p);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const g = String(whole);
  // Indian digit grouping: last three digits, then pairs
  const head = g.length > 3 ? g.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + g.slice(-3) : g;
  return `${neg ? '-' : ''}Rs. ${head}.${frac}`;
};

class Page {
  ops: string[] = [];
  color(c: [number, number, number], stroke = false) { this.ops.push(`${c[0]} ${c[1]} ${c[2]} ${stroke ? 'RG' : 'rg'}`); }
  text(x: number, y: number, s: string, size = 9, bold = false, c: [number, number, number] = [0.06, 0.09, 0.16]) {
    this.color(c);
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${esc(s)}) Tj ET`);
  }
  right(xRight: number, y: number, s: string, size = 9, bold = false, c: [number, number, number] = [0.06, 0.09, 0.16]) {
    this.text(xRight - textWidth(s, size, bold), y, s, size, bold, c);
  }
  rect(x: number, y: number, w: number, h: number, c: [number, number, number]) { this.color(c); this.ops.push(`${x} ${y} ${w} ${h} re f`); }
  hline(x1: number, x2: number, y: number, c: [number, number, number] = LINE) { this.color(c, true); this.ops.push(`0.6 w ${x1} ${y} m ${x2} ${y} l S`); }
}

const COL = { date: M, desc: M + 62, credit: 380, debit: 448, bal: W - M };

export function statementToPdf(s: Statement, generatedOn: string): Uint8Array {
  const pages: Page[] = [];
  let p = new Page();
  let y = H - M;

  const header = (first: boolean) => {
    if (first) {
      p.rect(0, H - 78, W, 78, NAVY);
      p.text(M, H - 38, 'Account statement', 20, true, [1, 1, 1]);
      p.text(M, H - 58, 'Paisa Pilot - personal records', 9, false, [0.78, 0.85, 0.95]);
      y = H - 100;
      p.text(M, y, s.accountName, 13, true);
      y -= 15;
      const type = { cash: 'Cash in hand', wallet: 'Digital wallet', savings: 'Savings account', current: 'Current account', credit_card: 'Credit card', other: 'Account' }[s.accountType];
      p.text(M, y, `${type}  |  Period: ${statementPeriodLabel(s)}  |  Generated: ${formatDate(generatedOn)}`, 9, false, GREY);
      y -= 18;
      // summary box
      p.rect(M, y - 44, W - 2 * M, 48, [0.95, 0.96, 0.98]);
      const cells: [string, string][] = [
        [`Opening ${s.balanceLabel.toLowerCase()}`, rupees(s.opening)], ['Total credits', rupees(s.totalCredits)],
        ['Total debits', rupees(s.totalDebits)], [`Closing ${s.balanceLabel.toLowerCase()}`, rupees(s.closing)],
      ];
      const cw = (W - 2 * M) / 4;
      cells.forEach(([k, v], i) => {
        p.text(M + 10 + i * cw, y - 12, k, 8, false, GREY);
        p.text(M + 10 + i * cw, y - 30, v, 10.5, true, i === 1 ? GREEN : i === 2 ? RED : [0.06, 0.09, 0.16]);
      });
      y -= 64;
    } else y = H - M - 6;
    p.text(COL.date, y, 'Date', 8, true, GREY);
    p.text(COL.desc, y, 'Description', 8, true, GREY);
    p.right(COL.credit + 60, y, 'Credit', 8, true, GREY);
    p.right(COL.debit + 60, y, 'Debit', 8, true, GREY);
    p.right(COL.bal, y, s.balanceLabel, 8, true, GREY);
    y -= 6;
    p.hline(M, W - M, y);
    y -= 13;
  };

  header(true);
  if (!s.rows.length) p.text(M, y, 'No transactions in this period.', 10, false, GREY);
  for (const r of s.rows) {
    if (y < M + 40) {
      pages.push(p);
      p = new Page();
      header(false);
    }
    p.text(COL.date, y, formatDate(r.date), 8.5);
    p.text(COL.desc, y, fit(r.description, COL.credit - COL.desc - 4, 8.5), 8.5);
    if (r.credit) p.right(COL.credit + 60, y, rupees(r.credit), 8.5, false, GREEN);
    if (r.debit) p.right(COL.debit + 60, y, rupees(r.debit), 8.5, false, RED);
    p.right(COL.bal, y, rupees(r.balance), 8.5, true);
    y -= 5;
    p.hline(M, W - M, y);
    y -= 11;
  }
  pages.push(p);

  const total = pages.length;
  pages.forEach((pg, i) => {
    pg.text(M, 24, fit(STATEMENT_DISCLAIMER, 430, 7), 7, false, GREY);
    pg.right(W - M, 24, `Page ${i + 1} of ${total}`, 7, false, GREY);
  });

  // ---- assemble the file ----
  const objs: string[] = [];
  const add = (body: string): number => objs.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>'); // 1
  add(''); // 2 filled below
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); // 3
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); // 4
  const pageIds: number[] = [];
  for (const pg of pages) {
    const content = pg.ops.join('\n');
    const contentId = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objs[1] = `<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const info = add(`<< /Title (${esc(`Statement - ${s.accountName}`)}) /Producer (Paisa Pilot) >>`);

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
