import type { Dataset } from './types';
import type { Paise } from './money';
import { filterTxns, spendingBy, totals } from './metrics';
import type { TxnFilter } from './metrics';
import { computeLoanState } from './loans';
import { monthLabel, monthRange } from './dates';

export interface ReportTable {
  title: string;
  columns: string[];
  /** numeric cells are paise unless the column name ends with "%" or is "Count" */
  rows: (string | number)[][];
  /** parallel to rows: raw data for charts */
}

const catName = (ds: Dataset, id: string) => (id === 'uncategorised' ? 'Uncategorised' : (ds.categories.find((c) => c.id === id)?.name ?? id));
const accName = (ds: Dataset, id: string) => ds.accounts.find((a) => a.id === id)?.name ?? id;

export function categoryReport(ds: Dataset, f: TxnFilter): ReportTable {
  const txns = filterTxns(ds.transactions, f);
  const map = spendingBy(txns, (t) => t.categoryId);
  const rows = [...map].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((s, [, v]) => s + Math.max(v, 0), 0);
  return {
    title: 'Spending by category',
    columns: ['Category', 'Amount', 'Share %'],
    rows: rows.map(([id, v]) => [catName(ds, id), v, total ? Math.round((v / total) * 1000) / 10 : 0]),
  };
}

export function accountReport(ds: Dataset, f: TxnFilter): ReportTable {
  const txns = filterTxns(ds.transactions, { ...f, accountIds: undefined });
  const scoped = f.accountIds?.length ? txns.filter((t) => f.accountIds?.includes(t.accountId)) : txns;
  const map = spendingBy(scoped, (t) => t.accountId);
  const rows = [...map].sort((a, b) => b[1] - a[1]);
  return { title: 'Account-wise spending', columns: ['Account', 'Spending'], rows: rows.map(([id, v]) => [accName(ds, id), v]) };
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4));
  const em = Number(to.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function incomeExpenseReport(ds: Dataset, f: TxnFilter & { from: string; to: string }): ReportTable {
  const txns = filterTxns(ds.transactions, f);
  const rows = monthsBetween(f.from, f.to).map((mk) => {
    const y = Number(mk.slice(0, 4));
    const m = Number(mk.slice(5, 7));
    const { from, to } = monthRange(y, m);
    const t = totals(txns.filter((x) => x.date >= from && x.date <= to));
    return [monthLabel(y, m), t.income, t.spending, t.net];
  });
  return { title: 'Income vs expense', columns: ['Month', 'Income', 'Spending', 'Net cash flow'], rows };
}

export function annualReport(ds: Dataset, year: number): ReportTable {
  const rep = incomeExpenseReport(ds, { from: `${year}-01-01`, to: `${year}-12-31` });
  const sum = (i: number) => rep.rows.reduce((s, r) => s + (r[i] as number), 0);
  return {
    title: `Annual summary ${year}`,
    columns: rep.columns,
    rows: [...rep.rows, ['Total', sum(1), sum(2), sum(3)]],
  };
}

export function monthComparisonReport(ds: Dataset, year: number, month: number): ReportTable {
  const pm = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
  const cur = monthRange(year, month);
  const prev = monthRange(pm.y, pm.m);
  const a = spendingBy(filterTxns(ds.transactions, cur), (t) => t.categoryId);
  const b = spendingBy(filterTxns(ds.transactions, prev), (t) => t.categoryId);
  const ids = new Set([...a.keys(), ...b.keys()]);
  const rows = [...ids]
    .map((id): (string | number)[] => [catName(ds, id), a.get(id) ?? 0, b.get(id) ?? 0, (a.get(id) ?? 0) - (b.get(id) ?? 0)])
    .filter((r) => r[1] !== 0 || r[2] !== 0)
    .sort((x, y) => (y[1] as number) - (x[1] as number));
  return { title: `${monthLabel(year, month)} vs ${monthLabel(pm.y, pm.m)}`, columns: ['Category', monthLabel(year, month), monthLabel(pm.y, pm.m), 'Change'], rows };
}

export function emiReport(ds: Dataset, f: { from?: string; to?: string; accountIds?: string[] }, today: string): ReportTable {
  const rows = ds.loans.map((l) => {
    const pays = ds.emiPayments.filter(
      (p) => p.loanId === l.id && p.status === 'active' && (!f.from || p.date >= f.from) && (!f.to || p.date <= f.to) && (!f.accountIds?.length || f.accountIds.includes(p.accountId)),
    );
    const st = computeLoanState(l, ds.emiPayments, today);
    return [l.name, pays.length, pays.reduce((s, p) => s + p.amount, 0), st.remainingContractual, st.estimatedPrincipal] as (string | number)[];
  });
  return { title: 'EMI payment summary', columns: ['Loan', 'Count', 'Paid in period', 'Remaining contractual', 'Est. principal'], rows };
}

export function netCashFlowSeries(ds: Dataset, f: TxnFilter & { from: string; to: string }): { month: string; net: Paise; cumulative: Paise }[] {
  const rep = incomeExpenseReport(ds, f);
  let cum = 0;
  return rep.rows.map((r) => {
    cum += r[3] as number;
    return { month: r[0] as string, net: r[3] as number, cumulative: cum };
  });
}

/** Format a report cell for CSV: paise columns become decimal rupees. */
export function reportCsvRows(t: ReportTable): (string | number)[][] {
  const isMoney = (c: string) => !/%|count/i.test(c);
  return [
    t.columns,
    ...t.rows.map((r) => r.map((cell, i) => (typeof cell === 'number' && isMoney(t.columns[i] ?? '') && i > 0 ? (cell / 100).toFixed(2) : cell))),
  ];
}
