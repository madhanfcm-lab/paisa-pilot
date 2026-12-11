import type { Account } from './types';
import { addMonths, daysInMonth, formatDate, parts, toDate } from './dates';
import type { ISODate } from './dates';
import { balanceAt } from './history';
import type { LedgerEntry } from './history';
import type { Paise } from './money';

/** Next calendar occurrence (today counts) of a day-of-month, clamped to short months. */
export function nextDayOfMonth(day: number, today: ISODate): ISODate {
  const { y, m } = parts(today);
  const thisMonth = toDate(y, m, Math.min(day, daysInMonth(y, m)));
  if (thisMonth >= today) return thisMonth;
  const next = addMonths(toDate(y, m, 1), 1);
  const np = parts(next);
  return toDate(np.y, np.m, Math.min(day, daysInMonth(np.y, np.m)));
}

/** "Statement 15 Nov · due 5 Dec" style summary for a card, or '' when no days are configured. */
export function formatCardCycle(a: Account, today: ISODate): string {
  const bits: string[] = [];
  if (a.statementDay) bits.push(`Statement ${formatDate(nextDayOfMonth(a.statementDay, today))}`);
  if (a.dueDay) bits.push(`due ${formatDate(nextDayOfMonth(a.dueDay, today))}`);
  return bits.join(' · ');
}

/* ---------------- Credit card summary (statement / unbilled / due) ---------------- */


/** The bank's real minimum due is not recorded in the app, so it is ESTIMATED: 5% of what is still due, at least ₹200. */
export const MIN_DUE_PERCENT = 5;
export const MIN_DUE_FLOOR: Paise = 20_000;

/** Most recent calendar occurrence (today counts) of a day-of-month. */
export function prevDayOfMonth(day: number, today: ISODate): ISODate {
  const { y, m } = parts(today);
  const thisMonth = toDate(y, m, Math.min(day, daysInMonth(y, m)));
  if (thisMonth <= today) return thisMonth;
  const prev = parts(addMonths(toDate(y, m, 1), -1));
  return toDate(prev.y, prev.m, Math.min(day, daysInMonth(prev.y, prev.m)));
}

export interface CardSummary {
  limit: Paise;
  outstanding: Paise;
  availableCredit: Paise;
  utilisationPct: number;
  /** card is in credit (overpaid) by this much */
  creditBalance: Paise;
  /** null when the account has no statement day configured */
  statementDate: ISODate | null;
  /** owed at the last statement date */
  statementBalance: Paise | null;
  /** payments (transfers in) received after the statement date */
  paidSinceStatement: Paise;
  /** part of the statement balance still unpaid */
  statementDue: Paise;
  /** purchases and charges since the statement date (net of refunds) */
  unbilled: Paise;
  dueDate: ISODate | null;
  /** estimate, see MIN_DUE_PERCENT */
  minimumDue: Paise;
}

export function cardSummary(account: Account, ledger: LedgerEntry[], today: ISODate): CardSummary {
  const limit = account.creditLimit ?? 0;
  const balance = balanceAt(account, ledger, today);
  const outstanding = Math.max(0, -balance);
  const utilisationPct = limit ? Math.min(100, Math.round((outstanding / limit) * 100)) : 0;
  const base = {
    limit, outstanding, availableCredit: Math.max(0, limit - outstanding), utilisationPct, creditBalance: Math.max(0, balance),
  };
  if (!account.statementDay) {
    return { ...base, statementDate: null, statementBalance: null, paidSinceStatement: 0, statementDue: 0, unbilled: outstanding, dueDate: null, minimumDue: 0 };
  }
  const statementDate = prevDayOfMonth(account.statementDay, today);
  const statementBalance = Math.max(0, -balanceAt(account, ledger, statementDate));
  let paid = 0;
  for (const e of ledger) if (e.txn.date > statementDate && e.txn.type === 'transfer' && e.effect > 0) paid += e.effect;
  const statementDue = Math.max(0, statementBalance - paid);
  let dueDate: ISODate | null = null;
  if (account.dueDay) {
    const sp = parts(statementDate);
    const sameMonth = toDate(sp.y, sp.m, Math.min(account.dueDay, daysInMonth(sp.y, sp.m)));
    if (sameMonth > statementDate) dueDate = sameMonth;
    else {
      const n = parts(addMonths(toDate(sp.y, sp.m, 1), 1));
      dueDate = toDate(n.y, n.m, Math.min(account.dueDay, daysInMonth(n.y, n.m)));
    }
  }
  const minimumDue = statementDue > 0 ? Math.min(statementDue, Math.max(MIN_DUE_FLOOR, Math.round((statementDue * MIN_DUE_PERCENT) / 100))) : 0;
  return {
    ...base, statementDate, statementBalance, paidSinceStatement: paid, statementDue, unbilled: Math.max(0, outstanding - statementDue), dueDate, minimumDue,
  };
}
