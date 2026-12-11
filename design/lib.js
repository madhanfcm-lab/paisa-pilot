/* Shared, static sample data and helpers for the design concepts. Isolated from the production app: no storage, no network. */
export const ACCOUNTS = [
  { id: 'bank', name: 'HDFC Savings', kind: 'Savings', balance: 15575827, hue: 'bank', last4: '4821' },
  { id: 'cash', name: 'Cash in hand', kind: 'Cash', balance: 1098500, hue: 'cash', last4: '' },
  { id: 'wallet', name: 'Paytm wallet', kind: 'Wallet', balance: 124000, hue: 'wallet', last4: '' },
  { id: 'card', name: 'Visa Credit Card', kind: 'Credit card', balance: -703700, limit: 10000000, hue: 'card', last4: '9012' },
];
export const MONTH = { label: 'Dec 2026', income: 6500000, spent: 3355891, spentExclEmi: 2300000, net: 3144109 };
export const UPCOMING = [
  { name: 'Phone EMI', due: 'Fri 18 Dec', amount: 330000, tag: 'EMI' },
  { name: 'Visa bill', due: 'Fri 25 Dec', amount: 703700, tag: 'Card' },
  { name: 'Bike loan', due: 'Sun 10 Jan', amount: 1054991, tag: 'EMI' },
];
export const CATS = {
  food: { name: 'Food & Dining', glyph: 'M7 3v8M5 3v5a2 2 0 004 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10', color: '#e0702b' },
  groceries: { name: 'Groceries', glyph: 'M4 7h16l-1.5 11a2 2 0 01-2 1.7H7.5a2 2 0 01-2-1.7L4 7zM8 7a4 4 0 018 0', color: '#3a9a5a' },
  transport: { name: 'Transport', glyph: 'M5 16V8a2 2 0 012-2h10a2 2 0 012 2v8M5 16h14M7 19v-3M17 19v-3M8 11h8', color: '#4a74c9' },
  utilities: { name: 'Utilities', glyph: 'M13 3L5 14h6l-1 7 8-11h-6l1-7z', color: '#c79210' },
  shopping: { name: 'Shopping', glyph: 'M5 8h14l-1 12H6L5 8zM9 8a3 3 0 016 0', color: '#c4457a' },
  subs: { name: 'Subscriptions', glyph: 'M4 12a8 8 0 0114-5l2-2v6h-6l2-2a5 5 0 00-9 1M20 12a8 8 0 01-14 5l-2 2v-6h6l-2 2a5 5 0 009-1', color: '#6b5bd6' },
  emi: { name: 'EMI Payments', glyph: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18', color: '#52627a' },
  salary: { name: 'Salary', glyph: 'M12 4v16M16 8c0-1.5-1.8-2.5-4-2.5S8 6.5 8 8s1.8 2.3 4 3 4 1.5 4 3-1.8 2.5-4 2.5-4-1-4-2.5', color: '#2f9e5b' },
  fuel: { name: 'Fuel', glyph: 'M6 20V6a2 2 0 012-2h5a2 2 0 012 2v14M5 20h11M15 9h2a2 2 0 012 2v6a1.5 1.5 0 01-3 0v-3', color: '#a8610b' },
};
/* amounts are in paise; dir -1 = money out, +1 = money in; bal = account balance after */
export const TXNS = [
  { id: 1, day: 'Today', date: '11 Dec', time: '13:15', name: 'Chai Point', cat: 'food', acc: 'bank', via: 'UPI', amt: 11500, dir: -1, bal: 15575827 },
  { id: 2, day: 'Today', date: '11 Dec', time: '09:00', name: 'Netflix', cat: 'subs', acc: 'card', via: 'Card', amt: 64900, dir: -1, bal: -703700, tag: 'Recurring' },
  { id: 3, day: 'Yesterday', date: '10 Dec', time: '09:00', name: 'Sample Finance Ltd', cat: 'emi', acc: 'bank', via: 'Net banking', amt: 1054991, dir: -1, bal: 15587327, tag: 'EMI' },
  { id: 4, day: 'Yesterday', date: '10 Dec', time: '08:30', name: 'Cash withdrawal', cat: null, acc: 'cash', via: 'ATM', amt: 500000, dir: 1, bal: 1098500, transfer: true },
  { id: 5, day: 'Wed 9 Dec', date: '9 Dec', time: '13:15', name: 'Cafe Mocha', cat: 'food', acc: 'card', via: 'Card', amt: 78000, dir: -1, bal: -638800 },
  { id: 6, day: 'Wed 9 Dec', date: '9 Dec', time: '11:20', name: 'Amazon', cat: 'shopping', acc: 'card', via: 'Card', amt: 129900, dir: 1, bal: -560800, tag: 'Refund' },
  { id: 7, day: 'Tue 8 Dec', date: '8 Dec', time: '13:15', name: 'State Electricity Board', cat: 'utilities', acc: 'bank', via: 'Net banking', amt: 156000, dir: -1, bal: 16642318 },
  { id: 8, day: 'Tue 8 Dec', date: '8 Dec', time: '09:40', name: 'Reliance Fresh', cat: 'groceries', acc: 'cash', via: 'Cash', amt: 182500, dir: -1, bal: 598500 },
  { id: 9, day: 'Sun 6 Dec', date: '6 Dec', time: '18:05', name: 'Indian Oil', cat: 'fuel', acc: 'bank', via: 'UPI', amt: 200000, dir: -1, bal: 16798318 },
  { id: 10, day: 'Wed 2 Dec', date: '2 Dec', time: '09:30', name: 'Acme Pvt Ltd', cat: 'salary', acc: 'bank', via: 'Net banking', amt: 6500000, dir: 1, bal: 16998318, tag: 'Salary' },
];
export const RECENT = [
  { name: 'Chai Point', cat: 'food', amt: 11500 }, { name: 'Auto', cat: 'transport', amt: 8000 }, { name: 'Reliance Fresh', cat: 'groceries', amt: 182500 }, { name: 'Indian Oil', cat: 'fuel', amt: 200000 },
];
/* 90-day balance for a sparkline (deterministic) */
export const SERIES = (() => { let v = 14200000; const a = []; for (let i = 0; i < 90; i++) { v += Math.round(Math.sin(i / 5) * 90000 - 20000 + (i % 30 === 1 ? 6500000 : 0) - (i % 30 === 8 ? 1054991 : 0)); a.push(v); } a[89] = 15575827; return a; })();

const nf = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const rupee = (p) => '₹' + nf.format(Math.abs(p) / 100);
export const split = (p) => { const s = nf.format(Math.abs(p) / 100); const i = s.lastIndexOf('.'); return { int: '₹' + s.slice(0, i), dec: s.slice(i) }; };
export const money = (p, cls = '') => { const { int, dec } = split(p); return `<span class="m ${cls}"><span class="mi">${int}</span><span class="md">${dec}</span></span>`; };
export const icon = (d, size = 20, stroke = 1.8) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICONS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 01-1 1h-4v-6h-6v6H5a1 1 0 01-1-1v-8z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', wallet: 'M3 7a2 2 0 012-2h13v4M3 7v11a2 2 0 002 2h14a1 1 0 001-1V10a1 1 0 00-1-1H5a2 2 0 01-2-2z', more: 'M5 12h.01M12 12h.01M19 12h.01',
  plus: 'M12 5v14M5 12h14', back: 'M15 6l-6 6 6 6', chev: 'M9 6l6 6-6 6', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12l5 5 9-10', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4', filter: 'M4 7h16M7 12h10M10 17h4', swap: 'M7 8h12M16 5l3 3-3 3M17 16H5M8 13l-3 3 3 3', del: 'M21 5H9l-6 7 6 7h12V5zM15 9l-4 6M11 9l4 6', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', scale: 'M12 4v16M5 20h14M5 8l-2.5 6a3 3 0 005 0L5 8zM19 8l-2.5 6a3 3 0 005 0L19 8z', file: 'M7 3h7l5 5v13H7zM14 3v5h5',
};
export const catGlyph = (k, size = 20) => icon(k && CATS[k] ? CATS[k].glyph : ICONS.swap, size);
export function spark(series, w, h, { stroke = 'currentColor', fill = 'none', width = 2 } = {}) {
  const min = Math.min(...series), max = Math.max(...series), n = series.length;
  const pts = series.map((v, i) => `${(i / (n - 1) * w).toFixed(1)},${(h - 4 - (v - min) / (max - min || 1) * (h - 8)).toFixed(1)}`);
  const d = 'M' + pts.join('L');
  return `<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${fill !== 'none' ? `<path d="${d}L${w},${h}L0,${h}Z" fill="${fill}"/>` : ''}<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
export const groupByDay = (txns) => { const m = new Map(); for (const t of txns) { if (!m.has(t.day)) m.set(t.day, []); m.get(t.day).push(t); } return [...m]; };
export const acc = (id) => ACCOUNTS.find((a) => a.id === id);
export const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
/* amount typed as a string; at most 2 decimals */
export function typeKey(cur, k) { if (k === 'del') return cur.slice(0, -1); if (k === '.') return cur.includes('.') ? cur : (cur || '0') + '.'; if (cur.includes('.') && cur.split('.')[1].length >= 2) return cur; if (cur === '0') return k; if (cur.replace('.', '').length >= 9) return cur; return cur + k; }
export const typed = (s) => { if (!s) return { int: '₹0', dec: '' }; const [i, d] = s.split('.'); return { int: '₹' + new Intl.NumberFormat('en-IN').format(Number(i || 0)), dec: d === undefined ? '' : '.' + d }; };
/* shared shell behaviour: hash routing between screens, reduced motion respected via CSS */
export function route(screens, onChange) { const go = () => { const h = location.hash.slice(1); const s = screens.includes(h) ? h : screens[0]; onChange(s); }; addEventListener('hashchange', go); go(); }
export function haptic() { try { navigator.vibrate?.(8); } catch { /* not available */ } }
