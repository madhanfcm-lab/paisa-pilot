import type { Account, Dataset, PaymentMethod, Transaction, TxnType } from './types';
import { PAYMENT_METHOD_LABEL } from './types';
import type { Paise } from './money';
import { tryParseRupees } from './money';
import { txnEffect } from './ledger';
import { addDays, addMonths, daysInMonth, parts, toDate } from './dates';
import type { ISODate } from './dates';

/* ------------------------------------------------------------------------------------------------
 * Account ledger: the single place where running balances are computed. UI components never add up
 * balances themselves; they read `before` / `after` from here.
 * ---------------------------------------------------------------------------------------------- */

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Deterministic chronological order (oldest first): date, time, creation time, then id as the final tiebreaker. */
export function compareChrono(a: Transaction, b: Transaction): number {
  return cmp(a.date, b.date) || cmp(a.time, b.time) || cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id);
}

export interface LedgerEntry {
  txn: Transaction;
  accountId: string;
  /** signed effect on this account's balance */
  effect: Paise;
  /** balance of this account immediately before / after this transaction */
  before: Paise;
  after: Paise;
  /** transfers only: the account on the other side */
  counterAccountId?: string;
}

function entryFor(t: Transaction, accountId: string, before: Paise): LedgerEntry {
  const effect = txnEffect(t, accountId);
  return {
    txn: t,
    accountId,
    effect,
    before,
    after: before + effect,
    counterAccountId: t.type === 'transfer' ? (t.accountId === accountId ? t.toAccountId : t.accountId) : undefined,
  };
}

/** Chronological ledger (oldest first) of one account with running balances. Includes the opening balance as the start. */
export function accountLedger(account: Account, txns: Transaction[]): LedgerEntry[] {
  const mine = txns.filter((t) => t.accountId === account.id || t.toAccountId === account.id).sort(compareChrono);
  const out: LedgerEntry[] = [];
  let bal = account.openingBalance;
  for (const t of mine) {
    const e = entryFor(t, account.id, bal);
    out.push(e);
    bal = e.after;
  }
  return out;
}

/** Ledgers for every account in one pass (sorts the transactions once). */
export function buildLedgers(ds: Pick<Dataset, 'accounts' | 'transactions'>): Map<string, LedgerEntry[]> {
  const ledgers = new Map<string, LedgerEntry[]>();
  const bal = new Map<string, Paise>();
  for (const a of ds.accounts) {
    ledgers.set(a.id, []);
    bal.set(a.id, a.openingBalance);
  }
  for (const t of [...ds.transactions].sort(compareChrono)) {
    const ids = t.type === 'transfer' && t.toAccountId ? [t.accountId, t.toAccountId] : [t.accountId];
    for (const id of ids) {
      const list = ledgers.get(id);
      if (!list) continue;
      const e = entryFor(t, id, bal.get(id) ?? 0);
      list.push(e);
      bal.set(id, e.after);
    }
  }
  return ledgers;
}

/** Balance at the END of `date` (every transaction dated on or before it). Before any activity: the opening balance. */
export function balanceAt(account: Account, ledger: LedgerEntry[], date: ISODate): Paise {
  let b = account.openingBalance;
  for (const e of ledger) {
    if (e.txn.date > date) break;
    b = e.after;
  }
  return b;
}

/** Transaction id -> its ledger entries (one per account it touches). Built lazily by the UI for the details screen. */
export function entriesByTxn(ledgers: Map<string, LedgerEntry[]>): Map<string, LedgerEntry[]> {
  const m = new Map<string, LedgerEntry[]>();
  for (const list of ledgers.values()) for (const e of list) (m.get(e.txn.id) ?? m.set(e.txn.id, []).get(e.txn.id)!).push(e);
  return m;
}

/* ------------------------------------------------------------------------------------------------
 * History rows
 * ---------------------------------------------------------------------------------------------- */

export interface HistoryRow {
  txn: Transaction;
  /** set when the list is scoped to exactly one account: all balances below belong to that account */
  accountId?: string;
  /** signed effect from the list's point of view (0 for an account-less transfer) */
  effect: Paise;
  /** actual historical balance of the scoped account around this transaction; never recalculated from filtered rows */
  before?: Paise;
  after?: Paise;
  counterAccountId?: string;
}

/** Signed effect when no account scope is applied: transfers move money between own accounts, so they are neutral. */
export function globalEffect(t: Transaction): Paise {
  return t.type === 'transfer' ? 0 : txnEffect(t, t.accountId);
}

export function historyRows(ds: Pick<Dataset, 'transactions'>, ledgers: Map<string, LedgerEntry[]>, scope: string[]): HistoryRow[] {
  if (scope.length === 1) {
    const only = scope[0]!;
    return (ledgers.get(only) ?? []).map((e) => ({
      txn: e.txn, accountId: only, effect: e.effect, before: e.before, after: e.after, counterAccountId: e.counterAccountId,
    }));
  }
  const set = new Set(scope);
  const rows: HistoryRow[] = [];
  for (const t of ds.transactions) {
    if (set.size) {
      const touches = set.has(t.accountId) || (t.toAccountId ? set.has(t.toAccountId) : false);
      if (!touches) continue;
      let effect = 0;
      for (const id of set) effect += txnEffect(t, id);
      rows.push({ txn: t, effect });
    } else rows.push({ txn: t, effect: globalEffect(t) });
  }
  return rows;
}

/* ------------------------------------------------------------------------------------------------
 * Query: filters, search, sort, totals
 * ---------------------------------------------------------------------------------------------- */

export type DatePreset =
  | 'all' | 'today' | 'yesterday' | 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'last3Months' | 'last6Months' | 'thisYear' | 'prevYear' | 'custom';
export type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';
export type TxnFlag = 'refunded' | 'emi' | 'recurring' | 'lent';
export type ReceiptFilter = 'any' | 'with' | 'without';

export interface TxnQuery {
  search: string;
  datePreset: DatePreset;
  from?: ISODate;
  to?: ISODate;
  accountIds: string[];
  types: TxnType[];
  categoryIds: string[];
  merchant: string;
  paymentMethods: PaymentMethod[];
  minAmount?: Paise;
  maxAmount?: Paise;
  tags: string[];
  receipt: ReceiptFilter;
  flags: TxnFlag[];
  sort: SortKey;
}

export const emptyQuery = (): TxnQuery => ({
  search: '', datePreset: 'all', accountIds: [], types: [], categoryIds: [], merchant: '', paymentMethods: [], tags: [], receipt: 'any', flags: [], sort: 'date-desc',
});

export const DATE_PRESET_LABEL: Record<DatePreset, string> = {
  all: 'All time', today: 'Today', yesterday: 'Yesterday', last7: 'Last 7 days', last30: 'Last 30 days', thisMonth: 'This month', lastMonth: 'Last month',
  last3Months: 'Last 3 months', last6Months: 'Last 6 months', thisYear: 'This year', prevYear: 'Previous year', custom: 'Custom range',
};
export const FLAG_LABEL: Record<TxnFlag, string> = { refunded: 'Refunded', emi: 'EMI payment', recurring: 'Recurring', lent: 'Money lent / repaid' };

/** Date range of a preset relative to `today`. Rolling presets include today. */
export function presetRange(q: Pick<TxnQuery, 'datePreset' | 'from' | 'to'>, today: ISODate): { from?: ISODate; to?: ISODate } {
  const { y, m } = parts(today);
  switch (q.datePreset) {
    case 'all': return {};
    case 'today': return { from: today, to: today };
    case 'yesterday': { const d = addDays(today, -1); return { from: d, to: d }; }
    case 'last7': return { from: addDays(today, -6), to: today };
    case 'last30': return { from: addDays(today, -29), to: today };
    case 'thisMonth': return { from: toDate(y, m, 1), to: toDate(y, m, daysInMonth(y, m)) };
    case 'lastMonth': {
      const f = addMonths(toDate(y, m, 1), -1, 1);
      const p = parts(f);
      return { from: f, to: toDate(p.y, p.m, daysInMonth(p.y, p.m)) };
    }
    case 'last3Months': return { from: addMonths(today, -3), to: today };
    case 'last6Months': return { from: addMonths(today, -6), to: today };
    case 'thisYear': return { from: toDate(y, 1, 1), to: toDate(y, 12, 31) };
    case 'prevYear': return { from: toDate(y - 1, 1, 1), to: toDate(y - 1, 12, 31) };
    case 'custom': return { from: q.from || undefined, to: q.to || undefined };
  }
}

export interface QueryContext {
  accountName: (id?: string) => string;
  categoryName: (id?: string) => string;
  /** expense ids that have at least one refund recorded against them */
  refunded: Set<string>;
}

export function makeContext(ds: Pick<Dataset, 'accounts' | 'categories' | 'transactions'>): QueryContext {
  const acc = new Map(ds.accounts.map((a) => [a.id, a.name]));
  const cat = new Map(ds.categories.map((c) => [c.id, c.name]));
  const refunded = new Set<string>();
  for (const t of ds.transactions) if (t.type === 'refund' && t.reversalOf) refunded.add(t.reversalOf);
  return { accountName: (id) => (id ? (acc.get(id) ?? '') : ''), categoryName: (id) => (id ? (cat.get(id) ?? '') : ''), refunded };
}

const TYPE_WORDS: Record<TxnType, string> = {
  expense: 'expense', income: 'income', transfer: 'transfer', refund: 'refund', adjustment: 'adjustment', lend: 'lent money lend', lend_return: 'repayment received lend return',
};

function haystack(t: Transaction, ctx: QueryContext): string {
  return [
    t.merchant, t.description, t.notes, t.reference ?? '', t.counterparty ?? '', t.tags.join(' '), ctx.categoryName(t.categoryId),
    ctx.accountName(t.accountId), ctx.accountName(t.toAccountId), t.paymentMethod ? PAYMENT_METHOD_LABEL[t.paymentMethod] : '', TYPE_WORDS[t.type],
  ].join(' ').toLowerCase();
}

/** Every word must match: as text anywhere in the record, or as an exact amount (₹ and commas ignored). */
export function matchesSearch(t: Transaction, search: string, ctx: QueryContext): boolean {
  const tokens = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const hay = haystack(t, ctx);
  return tokens.every((tok) => {
    if (hay.includes(tok)) return true;
    const cleaned = tok.replace(/[₹,]/g, '');
    if (/^\d+(\.\d{1,2})?$/.test(cleaned)) return tryParseRupees(cleaned) === t.amount;
    return false;
  });
}

function matchesFlags(t: Transaction, flags: TxnFlag[], ctx: QueryContext): boolean {
  if (!flags.length) return true;
  return flags.some((f) => {
    switch (f) {
      case 'refunded': return ctx.refunded.has(t.id);
      case 'emi': return Boolean(t.linkedEmiId || t.emiPaymentId);
      case 'recurring': return Boolean(t.recurringTemplateId);
      case 'lent': return t.type === 'lend' || t.type === 'lend_return';
    }
  });
}

export function matchesQuery(t: Transaction, q: TxnQuery, ctx: QueryContext, today: ISODate): boolean {
  const r = presetRange(q, today);
  if (r.from && t.date < r.from) return false;
  if (r.to && t.date > r.to) return false;
  if (q.types.length && !q.types.includes(t.type)) return false;
  if (q.categoryIds.length && !(t.categoryId && q.categoryIds.includes(t.categoryId))) return false;
  if (q.paymentMethods.length && !(t.paymentMethod && q.paymentMethods.includes(t.paymentMethod))) return false;
  if (q.minAmount !== undefined && t.amount < q.minAmount) return false;
  if (q.maxAmount !== undefined && t.amount > q.maxAmount) return false;
  if (q.tags.length && !t.tags.some((g) => q.tags.includes(g))) return false;
  if (q.receipt === 'with' && !t.receipt) return false;
  if (q.receipt === 'without' && t.receipt) return false;
  const mer = q.merchant.trim().toLowerCase();
  if (mer && !`${t.merchant} ${t.counterparty ?? ''}`.toLowerCase().includes(mer)) return false;
  if (!matchesFlags(t, q.flags, ctx)) return false;
  return matchesSearch(t, q.search, ctx);
}

export interface QueryResult {
  rows: HistoryRow[];
  count: number;
  /** money that increased / decreased the scoped balance(s); a transfer between two selected accounts counts as neither */
  incoming: Paise;
  outgoing: Paise;
}

const SORTERS: Record<SortKey, (a: HistoryRow, b: HistoryRow) => number> = {
  'date-desc': (a, b) => compareChrono(b.txn, a.txn),
  'date-asc': (a, b) => compareChrono(a.txn, b.txn),
  'amount-desc': (a, b) => b.txn.amount - a.txn.amount || compareChrono(b.txn, a.txn),
  'amount-asc': (a, b) => a.txn.amount - b.txn.amount || compareChrono(b.txn, a.txn),
};

/**
 * Run a query. Rows are taken from the FULL ledger first and only then filtered, so a filtered row keeps the real
 * historical balance of its account. `fixedAccountId` scopes the list to one account (account details screen).
 */
export function runQuery(
  ds: Pick<Dataset, 'transactions'>,
  ledgers: Map<string, LedgerEntry[]>,
  q: TxnQuery,
  ctx: QueryContext,
  today: ISODate,
  fixedAccountId?: string,
): QueryResult {
  const scope = fixedAccountId ? [fixedAccountId] : q.accountIds;
  const rows = historyRows(ds, ledgers, scope).filter((r) => matchesQuery(r.txn, q, ctx, today));
  rows.sort(SORTERS[q.sort]);
  let incoming = 0;
  let outgoing = 0;
  for (const r of rows) {
    if (r.effect > 0) incoming += r.effect;
    else if (r.effect < 0) outgoing += -r.effect;
  }
  return { rows, count: rows.length, incoming, outgoing };
}

/* ------------------------------------------------------------------------------------------------
 * Active filter description (for removable chips and the filter count)
 * ---------------------------------------------------------------------------------------------- */

export type FilterKey = 'search' | 'date' | 'accounts' | 'types' | 'categories' | 'merchant' | 'methods' | 'amount' | 'tags' | 'receipt' | 'flags';

export function activeFilterKeys(q: TxnQuery, fixedAccount: boolean): FilterKey[] {
  const k: FilterKey[] = [];
  if (q.search.trim()) k.push('search');
  if (q.datePreset !== 'all') k.push('date');
  if (!fixedAccount && q.accountIds.length) k.push('accounts');
  if (q.types.length) k.push('types');
  if (q.categoryIds.length) k.push('categories');
  if (q.merchant.trim()) k.push('merchant');
  if (q.paymentMethods.length) k.push('methods');
  if (q.minAmount !== undefined || q.maxAmount !== undefined) k.push('amount');
  if (q.tags.length) k.push('tags');
  if (q.receipt !== 'any') k.push('receipt');
  if (q.flags.length) k.push('flags');
  return k;
}

export function clearFilter(q: TxnQuery, key: FilterKey): TxnQuery {
  const e = emptyQuery();
  switch (key) {
    case 'search': return { ...q, search: '' };
    case 'date': return { ...q, datePreset: 'all', from: undefined, to: undefined };
    case 'accounts': return { ...q, accountIds: e.accountIds };
    case 'types': return { ...q, types: e.types };
    case 'categories': return { ...q, categoryIds: e.categoryIds };
    case 'merchant': return { ...q, merchant: '' };
    case 'methods': return { ...q, paymentMethods: e.paymentMethods };
    case 'amount': return { ...q, minAmount: undefined, maxAmount: undefined };
    case 'tags': return { ...q, tags: e.tags };
    case 'receipt': return { ...q, receipt: 'any' };
    case 'flags': return { ...q, flags: e.flags };
  }
}

/* ------------------------------------------------------------------------------------------------
 * Grouping by date
 * ---------------------------------------------------------------------------------------------- */

export interface DateGroup {
  date: ISODate;
  rows: HistoryRow[];
}

/** Consecutive rows with the same date. Only meaningful for date-sorted lists. */
export function groupByDate(rows: HistoryRow[]): DateGroup[] {
  const groups: DateGroup[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === r.txn.date) last.rows.push(r);
    else groups.push({ date: r.txn.date, rows: [r] });
  }
  return groups;
}

export function dateHeading(date: ISODate, today: ISODate): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  const { y, m, d } = parts(date);
  const sameYear = y === parts(today).y;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}
