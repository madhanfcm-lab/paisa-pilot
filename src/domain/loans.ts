import type { EmiPayment, Frequency, Installment, LenderConfirmation, Loan, LoanModel } from './types';
import type { Paise } from './money';
import { mulDivRound, parseRupees, periodInterest } from './money';
import type { ISODate } from './dates';
import { addDays, addMonths, isValidDate, parts } from './dates';

export class LoanError extends Error {}

const FREQ: Record<Frequency, { perYear: number; months?: number; days?: number }> = {
  weekly: { perYear: 52, days: 7 },
  fortnightly: { perYear: 26, days: 14 },
  monthly: { perYear: 12, months: 1 },
  quarterly: { perYear: 4, months: 3 },
  'half-yearly': { perYear: 2, months: 6 },
  yearly: { perYear: 1, months: 12 },
};

export function periodsPerYear(f: Frequency): number {
  return FREQ[f].perYear;
}

/** Due date of the 0-based `index`-th installment. Month steps keep the first due day as anchor (31st -> month end). */
export function dueDateAt(first: ISODate, frequency: Frequency, index: number): ISODate {
  const f = FREQ[frequency];
  if (f.months) return addMonths(first, f.months * index, parts(first).d);
  return addDays(first, (f.days ?? 0) * index);
}

export interface ScheduleInput {
  model: LoanModel;
  principal: Paise;
  rateBp: number;
  emiAmount: Paise;
  frequency: Frequency;
  firstDueDate: ISODate;
  installmentCount: number;
}

/** Amortise `balance` starting at installment `startNumber` using the loan's EMI and rate. */
function amortise(
  balance: Paise,
  startNumber: number,
  input: Pick<ScheduleInput, 'rateBp' | 'emiAmount' | 'frequency' | 'firstDueDate'>,
  maxRows: number,
  exactCount?: number,
): Installment[] {
  const ppy = periodsPerYear(input.frequency);
  const rows: Installment[] = [];
  let bal = balance;
  while (bal > 0) {
    if (rows.length >= maxRows) throw new LoanError('EMI is too small to repay the loan within 1200 installments');
    const interest = periodInterest(bal, input.rateBp, ppy);
    const isLastPlanned = exactCount !== undefined && rows.length === exactCount - 1;
    let principal = input.emiAmount - interest;
    if (principal <= 0) throw new LoanError('EMI does not cover the interest; check amount, rate and installments');
    if (isLastPlanned || principal >= bal) principal = bal;
    rows.push({
      number: startNumber + rows.length,
      dueDate: dueDateAt(input.firstDueDate, input.frequency, startNumber + rows.length - 1),
      amount: principal + interest,
      principal,
      interest,
    });
    bal -= principal;
  }
  return rows;
}

/** Generate the contractual schedule. Throws LoanError with a user-readable message when inputs are inconsistent. */
export function generateSchedule(input: ScheduleInput): Installment[] {
  const { model, principal, emiAmount, installmentCount: n } = input;
  if (model === 'manual') throw new LoanError('Manual schedules must be entered, not generated');
  if (!isValidDate(input.firstDueDate)) throw new LoanError('First due date is invalid');
  if (n < 1 || n > 1200) throw new LoanError('Installments must be between 1 and 1200');
  if (model === 'reducing') {
    const rows = amortise(principal, 1, input, 1200, n);
    if (rows.length !== n) {
      throw new LoanError(`With this EMI the loan is repaid in ${rows.length} installments, not ${n}`);
    }
    const last = rows[n - 1];
    if (last && n > 1 && last.amount > emiAmount * 2) {
      throw new LoanError('EMI and installment count are inconsistent: the final installment would exceed twice the EMI');
    }
    return rows;
  }
  // flat: every installment equals the EMI; interest is whatever EMI*n exceeds the principal by
  if (emiAmount * n < principal) throw new LoanError('EMI × installments is less than the principal');
  const rows: Installment[] = [];
  let prevCum = 0;
  for (let i = 1; i <= n; i++) {
    const cum = i === n ? principal : mulDivRound(principal, i, n);
    const p = cum - prevCum;
    prevCum = cum;
    rows.push({
      number: i,
      dueDate: dueDateAt(input.firstDueDate, input.frequency, i - 1),
      amount: emiAmount,
      principal: p,
      interest: emiAmount - p,
    });
  }
  return rows;
}

/** Parse lender schedule text: one installment per line — "YYYY-MM-DD, amount, principal, interest" (rupees). */
export function parseManualSchedule(text: string): Installment[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!lines.length) throw new LoanError('Enter at least one installment');
  const rows = lines.map((line, i): Installment => {
    const cells = line.split(/[,\t;]/).map((c) => c.trim());
    const [date, amt, pr, int] = cells;
    if (cells.length !== 4 || !date || !amt || !pr || !int) {
      throw new LoanError(`Line ${i + 1}: expected "date, amount, principal, interest"`);
    }
    if (!isValidDate(date)) throw new LoanError(`Line ${i + 1}: invalid date "${date}"`);
    try {
      const amount = parseRupees(amt);
      const principal = parseRupees(pr);
      const interest = parseRupees(int);
      if (amount <= 0 || principal < 0 || interest < 0) throw new LoanError('amounts must be positive');
      if (principal + interest !== amount) throw new LoanError('principal + interest must equal the amount');
      return { number: i + 1, dueDate: date, amount, principal, interest };
    } catch (e) {
      throw new LoanError(`Line ${i + 1}: ${e instanceof Error ? e.message : 'invalid'}`);
    }
  });
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (prev && r.dueDate <= prev.dueDate) throw new LoanError(`Line ${i + 1}: due dates must be increasing`);
  });
  return rows;
}

export function scheduleToText(rows: Installment[]): string {
  const f = (p: number) => (p / 100).toFixed(2);
  return rows.map((r) => `${r.dueDate}, ${f(r.amount)}, ${f(r.principal)}, ${f(r.interest)}`).join('\n');
}

export type RowStatus = 'paid' | 'partial' | 'overdue' | 'upcoming' | 'waived';
export interface EffectiveRow extends Installment {
  paid: Paise;
  principalPaid: Paise;
  remaining: Paise;
  status: RowStatus;
}

export type LoanStatus = 'upcoming' | 'active' | 'overdue' | 'completed' | 'cancelled';

export interface LoanState {
  rows: EffectiveRow[];
  status: LoanStatus;
  /** installments fully paid */
  paidCount: number;
  /** installments not yet fully paid (partial ones count as pending) */
  pendingCount: number;
  totalInstallments: number;
  /** pending installments whose due date is still in the future */
  futureScheduledCount: number;
  nextDue?: EffectiveRow;
  totalPaid: Paise;
  prepaidTotal: Paise;
  /** Σ remaining contractual payments (principal + interest) — NOT the principal balance */
  remainingContractual: Paise;
  /** Derived from the schedule and recorded payments. An estimate, never lender-confirmed. */
  estimatedPrincipal: Paise;
  confirmed?: LenderConfirmation;
  endDate: ISODate;
  /** inconsistencies found while replaying payments; empty when valid */
  errors: string[];
}

const principalShare = (r: { principal: Paise; amount: Paise }, paid: Paise): Paise =>
  paid >= r.amount ? r.principal : mulDivRound(r.principal, paid, r.amount);

export function computeLoanState(loan: Loan, payments: EmiPayment[], today: ISODate): LoanState {
  type Row = Installment & { paid: Paise; principalPaid: Paise; waived: boolean };
  let rows: Row[] = loan.schedule.map((r) => ({ ...r, paid: 0, principalPaid: 0, waived: false }));
  const errors: string[] = [];
  const active = payments
    .filter((p) => p.loanId === loan.id && p.status === 'active')
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  let extra = 0;
  const principalPaidTotal = () => rows.reduce((s, r) => s + r.principalPaid, 0) + extra;

  for (const p of active) {
    if (p.kind === 'installment') {
      const row = rows.find((r) => r.number === p.installmentNumber);
      if (!row) {
        errors.push(`Payment ${p.id} refers to a missing installment ${p.installmentNumber ?? '?'}`);
        continue;
      }
      if (row.paid + p.amount > row.amount) errors.push(`Installment ${row.number} is overpaid`);
      row.paid += p.amount;
      row.principalPaid = principalShare(row, Math.min(row.paid, row.amount));
    } else {
      extra += p.amount;
      const balance = loan.principal - principalPaidTotal();
      if (balance < 0) {
        errors.push('Prepayments exceed the outstanding principal');
        continue;
      }
      if (loan.model === 'reducing') {
        let k = -1;
        rows.forEach((r, i) => {
          if (r.paid > 0) k = i;
        });
        const head = rows.slice(0, k + 1);
        try {
          const tail = amortise(
            balance - head.reduce((s, r) => s + (r.principal - r.principalPaid), 0),
            (head[k]?.number ?? 0) + 1,
            loan,
            1200,
          );
          rows = [...head, ...tail.map((r) => ({ ...r, paid: 0, principalPaid: 0, waived: false }))];
        } catch (e) {
          errors.push(e instanceof LoanError ? e.message : 'Cannot recompute schedule');
        }
      } else if (balance === 0) {
        rows = rows.map((r) => (r.paid >= r.amount ? r : { ...r, waived: true }));
      }
    }
  }

  const effective: EffectiveRow[] = rows.map((r) => {
    const remaining = r.waived ? 0 : Math.max(0, r.amount - r.paid);
    const status: RowStatus = r.waived
      ? 'waived'
      : remaining === 0
        ? 'paid'
        : r.dueDate < today
          ? 'overdue'
          : r.paid > 0
            ? 'partial'
            : 'upcoming';
    return { number: r.number, dueDate: r.dueDate, amount: r.amount, principal: r.principal, interest: r.interest, paid: r.paid, principalPaid: r.principalPaid, remaining, status };
  });

  const pending = effective.filter((r) => r.remaining > 0);
  const confirmed = [...loan.confirmations].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).pop();
  const estimated = Math.max(0, loan.principal - principalPaidTotal());
  const done = pending.length === 0;
  const anyPaid = active.length > 0;
  let status: LoanStatus;
  if (loan.cancelled) status = 'cancelled';
  else if (done) status = 'completed';
  else if (pending.some((r) => r.dueDate < today)) status = 'overdue';
  else if (!anyPaid && loan.firstDueDate > today) status = 'upcoming';
  else status = 'active';

  return {
    rows: effective,
    status,
    paidCount: effective.filter((r) => r.status === 'paid').length,
    pendingCount: pending.length,
    totalInstallments: effective.filter((r) => r.status !== 'waived').length,
    futureScheduledCount: pending.filter((r) => r.dueDate >= today).length,
    nextDue: pending[0],
    totalPaid: active.reduce((s, p) => s + p.amount, 0),
    prepaidTotal: extra,
    remainingContractual: pending.reduce((s, r) => s + r.remaining, 0),
    estimatedPrincipal: done ? 0 : estimated,
    confirmed,
    endDate: effective[effective.length - 1]?.dueDate ?? loan.firstDueDate,
    errors,
  };
}

/** Business-rule errors for adding `next` (or replacing an existing payment with the same id). */
export function validatePayment(loan: Loan, existing: EmiPayment[], next: EmiPayment, today: ISODate): string[] {
  if (loan.cancelled) return ['This loan is cancelled'];
  const others = existing.filter((p) => p.id !== next.id);
  const before = computeLoanState(loan, others, today);
  const errors: string[] = [];
  if (before.errors.length) return before.errors;
  if (next.kind === 'installment') {
    const target = before.rows.find((r) => r.number === next.installmentNumber);
    if (!target) return ['Choose a valid installment'];
    if (target.remaining <= 0) return [`Installment ${target.number} is already fully paid`];
    if (before.nextDue && before.nextDue.number !== target.number) {
      errors.push(`Installment ${before.nextDue.number} must be paid first`);
    }
    if (next.amount > target.remaining) {
      errors.push('Payment exceeds the amount due. Use "Extra principal payment" to pay more than the installment.');
    }
  } else {
    if (before.status === 'completed') errors.push('This loan is already completed');
    if (next.amount > before.estimatedPrincipal) errors.push('Extra payment exceeds the estimated outstanding principal');
  }
  if (errors.length) return errors;
  return computeLoanState(loan, [...others, next], today).errors;
}

/** Errors that would result from removing a payment (used before reversal). */
export function validateReversal(loan: Loan, payments: EmiPayment[], paymentId: string, today: ISODate): string[] {
  return computeLoanState(loan, payments.filter((p) => p.id !== paymentId), today).errors.map(
    (e) => `${e}. Reverse later payments first.`,
  );
}
