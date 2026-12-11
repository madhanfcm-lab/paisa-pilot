import type { Dataset } from './types';
import { addDays, parts } from './dates';
import { formatDate } from './dates';
import { formatINR } from './money';
import { computeLoanState } from './loans';
import { accountBalances } from './ledger';
import { nextDayOfMonth } from './cards';

export interface Reminder {
  /** stable positive 31-bit id derived from loan + installment, so re-planning replaces rather than duplicates */
  id: number;
  at: Date;
  title: string;
  body: string;
  loanId: string;
}

export function reminderId(loanId: string, installment: number, kind: 'due' | 'overdue'): number {
  let h = 2166136261;
  for (const c of `${loanId}|${installment}|${kind}`) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2_000_000_000 + 1000; // ids < 1000 are reserved for fixed notifications
}

/** Build a local-time Date from calendar parts. Using local components keeps the wall-clock time correct across DST changes. */
export function localAt(date: string, time: string): Date {
  const { y, m, d } = parts(date);
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

/**
 * Plan upcoming EMI reminders. Pure function of the data and the clock, so it is re-run (and the old
 * schedule replaced) on app start, resume, timezone change and every data edit.
 * Overdue installments get one reminder at the next reminder time.
 */
export function planEmiReminders(ds: Dataset, now: Date, today: string, horizonDays = 120, max = 60): Reminder[] {
  const time = ds.preferences.reminderTime;
  const out: Reminder[] = [];
  const horizon = addDays(today, horizonDays);
  for (const loan of ds.loans) {
    if (loan.archived || loan.cancelled) continue;
    const st = computeLoanState(loan, ds.emiPayments, today);
    for (const row of st.rows) {
      if (row.remaining <= 0) continue;
      const label = `${loan.name}${loan.lender ? ` (${loan.lender})` : ''}`;
      if (row.dueDate < today) {
        let at = localAt(today, time);
        if (at <= now) at = localAt(addDays(today, 1), time);
        out.push({ id: reminderId(loan.id, row.number, 'overdue'), at, loanId: loan.id, title: `EMI overdue: ${loan.name}`, body: `${formatINR(row.remaining)} was due on ${formatDate(row.dueDate)} — ${label}` });
        continue;
      }
      if (row.dueDate > horizon) break;
      const remindOn = addDays(row.dueDate, -loan.reminderDaysBefore);
      let at = localAt(remindOn, time);
      if (at <= now) {
        // lead time already passed: still remind on the due date itself if that is in the future
        at = localAt(row.dueDate, time);
        if (at <= now) continue;
      }
      const when = row.dueDate === today ? 'today' : loan.reminderDaysBefore === 1 ? 'tomorrow' : `on ${formatDate(row.dueDate)}`;
      out.push({ id: reminderId(loan.id, row.number, 'due'), at, loanId: loan.id, title: `EMI due ${when}: ${loan.name}`, body: `${formatINR(row.remaining)} due ${formatDate(row.dueDate)} — ${label}` });
    }
  }
  // Credit card bills: one reminder the day before the next due day, only while something is owed.
  const bal = accountBalances(ds);
  for (const card of ds.accounts) {
    const owed = Math.max(0, -(bal.get(card.id) ?? 0));
    if (card.type !== 'credit_card' || card.archived || !card.dueDay || owed <= 0) continue;
    const due = nextDayOfMonth(card.dueDay, today);
    let at = localAt(addDays(due, -1), time);
    if (at <= now) at = localAt(due, time);
    if (at <= now) continue;
    out.push({ id: reminderId(card.id, 0, 'due'), at, loanId: 'cards', title: `Credit card bill due ${due === today ? 'today' : 'on ' + formatDate(due)}: ${card.name}`, body: `${formatINR(owed)} outstanding — pay before ${formatDate(due)}` });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, max);
}
