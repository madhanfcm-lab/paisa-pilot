import type { Dataset, Transaction, TxnType } from './types';
import type { Paise } from './money';
import { accountBalances } from './ledger';
import { formatCardCycle } from './cards';
import { lentSummary } from './lent';
import { addDays, inRange, monthRange, monthKey, daysInMonth, toDate } from './dates';
import { computeLoanState } from './loans';

/**
 * Metric definitions (documented in docs/FINANCIAL_RULES.md):
 *  - income    = Σ income transactions. Transfers, refunds and adjustments are NOT income.
 *  - spending  = Σ expense − Σ refund. Transfers and adjustments are NOT spending.
 *              EMI payments are expenses (cash left the account) and ARE included in spending.
 *  - net cash flow = income − spending.
 *  - Loan outstanding balance is a liability stock, never mixed into spending.
 */
export interface TxnFilter {
  from?: string;
  to?: string;
  accountIds?: string[];
  categoryIds?: string[];
  types?: TxnType[];
}

export function filterTxns(txns: Transaction[], f: TxnFilter): Transaction[] {
  return txns.filter(
    (t) =>
      inRange(t.date, f.from, f.to) &&
      (!f.accountIds?.length || f.accountIds.includes(t.accountId) || (t.toAccountId && f.accountIds.includes(t.toAccountId))) &&
      (!f.categoryIds?.length || (t.categoryId && f.categoryIds.includes(t.categoryId))) &&
      (!f.types?.length || f.types.includes(t.type)),
  );
}

export interface Totals {
  income: Paise;
  spending: Paise;
  net: Paise;
  emiPaid: Paise;
}

export function totals(txns: Transaction[]): Totals {
  let income = 0;
  let spending = 0;
  let emiPaid = 0;
  for (const t of txns) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') {
      spending += t.amount;
      if (t.linkedEmiId) emiPaid += t.amount;
    } else if (t.type === 'refund') spending -= t.amount;
  }
  return { income, spending, net: income - spending, emiPaid };
}

export function spendingBy(txns: Transaction[], key: (t: Transaction) => string | undefined): Map<string, Paise> {
  const m = new Map<string, Paise>();
  for (const t of txns) {
    const sign = t.type === 'expense' ? 1 : t.type === 'refund' ? -1 : 0;
    if (!sign) continue;
    const k = key(t) ?? 'uncategorised';
    m.set(k, (m.get(k) ?? 0) + sign * t.amount);
  }
  return m;
}

export function dailySpending(txns: Transaction[], year: number, month: number): { date: string; amount: Paise }[] {
  const days = daysInMonth(year, month);
  const byDay = spendingBy(txns, (t) => t.date);
  return Array.from({ length: days }, (_, i) => {
    const date = toDate(year, month, i + 1);
    return { date, amount: byDay.get(date) ?? 0 };
  });
}

export function monthlyTrend(txns: Transaction[], endYear: number, endMonth: number, count: number) {
  const out: { month: string; income: Paise; spending: Paise; net: Paise }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const idx = endYear * 12 + (endMonth - 1) - i;
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    const { from, to } = monthRange(y, m);
    const t = totals(filterTxns(txns, { from, to }));
    out.push({ month: `${y}-${String(m).padStart(2, '0')}`, income: t.income, spending: t.spending, net: t.net });
  }
  return out;
}

export interface BudgetStatus {
  budgetId: string;
  categoryId?: string;
  planned: Paise;
  actual: Paise;
  remaining: Paise;
  pct: number;
  state: 'ok' | 'warning' | 'over';
}

export function budgetStatuses(ds: Dataset, year: number, month: number): BudgetStatus[] {
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const { from, to } = monthRange(year, month);
  const txns = filterTxns(ds.transactions, { from, to });
  const total = totals(txns).spending;
  const byCat = spendingBy(txns, (t) => t.categoryId);
  return ds.budgets
    .filter((b) => b.month === key)
    .map((b) => {
      const actual = b.categoryId ? (byCat.get(b.categoryId) ?? 0) : total;
      const pct = Math.round((actual / b.amount) * 100);
      const status: BudgetStatus = {
        budgetId: b.id,
        categoryId: b.categoryId,
        planned: b.amount,
        actual,
        remaining: b.amount - actual,
        pct,
        state: actual > b.amount ? 'over' : pct >= 80 ? 'warning' : 'ok',
      };
      return status;
    });
}

export interface DashboardData {
  totals: Totals;
  /** non-card accounts only */
  balances: { accountId: string; balance: Paise }[];
  /** cash + bank balances. Credit-card debt is NOT netted off here; see `cards`. */
  totalAvailable: Paise;
  /** spending excluding EMI payments (totals.spending includes them) */
  spendingExclEmi: Paise;
  cards: { accountId: string; outstanding: Paise; limit: Paise; availableCredit: Paise; utilisationPct: number; cycle: string }[];
  cardOutstandingTotal: Paise;
  cardAvailableCreditTotal: Paise;
  /** purchases on credit cards in the selected month, net of refunds */
  cardSpend: Paise;
  /** installments not yet fully paid, across active loans */
  pendingInstallments: number;
  /** Σ unpaid installment amounts (principal + future interest) across active loans */
  pendingContractual: Paise;
  /** money lent to people and not yet returned (a receivable, not part of spending or balance) */
  lentOutstanding: Paise;
  lentPeople: number;
  monthlyEmiCommitment: Paise;
  outstandingEstimate: Paise;
  confirmedCount: number;
  activeLoanCount: number;
  upcoming: { loanId: string; loanName: string; number: number; dueDate: string; due: Paise }[];
  overdue: { loanId: string; loanName: string; number: number; dueDate: string; due: Paise }[];
  byCategory: { id: string; amount: Paise }[];
  byAccount: { id: string; amount: Paise }[];
  daily: { date: string; amount: Paise }[];
  trend: { month: string; income: Paise; spending: Paise; net: Paise }[];
  recent: Transaction[];
  budgets: BudgetStatus[];
}

export function buildDashboard(ds: Dataset, year: number, month: number, today: string): DashboardData {
  const { from, to } = monthRange(year, month);
  const monthTxns = filterTxns(ds.transactions, { from, to });
  const bal = accountBalances(ds);
  const owned = ds.accounts.filter((a) => !a.archived);
  const banks = owned.filter((a) => a.type !== 'credit_card');
  const cardAccts = owned.filter((a) => a.type === 'credit_card');
  const cardIds = new Set(ds.accounts.filter((a) => a.type === 'credit_card').map((a) => a.id));
  const loans = ds.loans.filter((l) => !l.archived && !l.cancelled);
  let commit = 0;
  let outstanding = 0;
  let confirmed = 0;
  let active = 0;
  let pendingInstallments = 0;
  let pendingContractual = 0;
  const upcoming: DashboardData['upcoming'] = [];
  const overdue: DashboardData['overdue'] = [];
  for (const loan of loans) {
    const st = computeLoanState(loan, ds.emiPayments.filter((p) => p.loanId === loan.id), today);
    if (st.status === 'completed') continue;
    active++;
    outstanding += st.estimatedPrincipal;
    pendingInstallments += st.pendingCount;
    pendingContractual += st.remainingContractual;
    if (st.confirmed) confirmed++;
    commit += st.rows
      .filter((r) => r.remaining > 0 && monthKey(r.dueDate) === `${year}-${String(month).padStart(2, '0')}`)
      .reduce((s, r) => s + r.remaining, 0);
    for (const r of st.rows) {
      if (r.remaining <= 0) continue;
      const item = { loanId: loan.id, loanName: loan.name, number: r.number, dueDate: r.dueDate, due: r.remaining };
      if (r.dueDate < today) overdue.push(item);
      else if (upcoming.filter((u) => u.loanId === loan.id).length < 1 && r.dueDate <= addDays(today, 45)) upcoming.push(item);
    }
  }
  upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const cat = [...spendingBy(monthTxns, (t) => t.categoryId)].map(([id, amount]) => ({ id, amount })).filter((x) => x.amount > 0);
  const acc = [...spendingBy(monthTxns, (t) => t.accountId)].map(([id, amount]) => ({ id, amount })).filter((x) => x.amount > 0);
  return {
    totals: totals(monthTxns),
    spendingExclEmi: totals(monthTxns).spending - totals(monthTxns).emiPaid,
    balances: banks.map((a) => ({ accountId: a.id, balance: bal.get(a.id) ?? 0 })),
    totalAvailable: banks.reduce((s, a) => s + (bal.get(a.id) ?? 0), 0),
    cards: cardAccts.map((a) => {
      const outstanding = Math.max(0, -(bal.get(a.id) ?? 0));
      const limit = a.creditLimit ?? 0;
      return { accountId: a.id, outstanding, limit, availableCredit: Math.max(0, limit - outstanding), utilisationPct: limit ? Math.round((outstanding / limit) * 100) : 0, cycle: formatCardCycle(a, today) };
    }),
    cardOutstandingTotal: cardAccts.reduce((s, a) => s + Math.max(0, -(bal.get(a.id) ?? 0)), 0),
    cardAvailableCreditTotal: cardAccts.reduce((s, a) => s + Math.max(0, (a.creditLimit ?? 0) + Math.min(0, bal.get(a.id) ?? 0)), 0),
    cardSpend: spendingBy(monthTxns.filter((t) => cardIds.has(t.accountId)), () => 'all').get('all') ?? 0,
    pendingInstallments,
    pendingContractual,
    lentOutstanding: lentSummary(ds.transactions).reduce((a, p) => a + p.outstanding, 0),
    lentPeople: lentSummary(ds.transactions).filter((p) => p.outstanding > 0).length,
    monthlyEmiCommitment: commit,
    outstandingEstimate: outstanding,
    confirmedCount: confirmed,
    activeLoanCount: active,
    upcoming,
    overdue,
    byCategory: cat.sort((a, b) => b.amount - a.amount),
    byAccount: acc.sort((a, b) => b.amount - a.amount),
    daily: dailySpending(monthTxns, year, month),
    trend: monthlyTrend(ds.transactions, year, month, 6),
    recent: [...monthTxns].sort(compareTxnDesc).slice(0, 8),
    budgets: budgetStatuses(ds, year, month),
  };
}

export function compareTxnDesc(a: Transaction, b: Transaction): number {
  return `${b.date}${b.time}${b.createdAt}${b.id}`.localeCompare(`${a.date}${a.time}${a.createdAt}${a.id}`);
}
