import { EMI_CATEGORY_ID } from '../domain/types';
import type { EmiPayment, EmiPaymentKind, Loan, Transaction } from '../domain/types';
import { overdraftErrors, validateTransaction } from '../domain/ledger';
import { computeLoanState, generateSchedule, validatePayment, validateReversal } from '../domain/loans';
import type { ScheduleInput } from '../domain/loans';
import type { Installment } from '../domain/types';
import { loanSchema } from '../domain/schemas';
import { loadDataset } from '../storage/dataset';
import { ValidationError } from '../storage/types';
import type { Database } from '../storage/types';
import { newId, nowIso } from './util';
import { todayLocal } from '../domain/dates';

export type LoanInput = Omit<Loan, 'id' | 'createdAt' | 'updatedAt' | 'schedule' | 'confirmations' | 'cancelled' | 'archived'> & {
  id?: string;
  /** required for model "manual"; ignored otherwise */
  manualSchedule?: Installment[];
};

function buildSchedule(input: LoanInput): Installment[] {
  if (input.model === 'manual') {
    const rows = input.manualSchedule;
    if (!rows?.length) throw new ValidationError(['Enter the lender schedule']);
    const sumP = rows.reduce((s, r) => s + r.principal, 0);
    if (sumP !== input.principal) throw new ValidationError(['Principal column must add up to the loan principal']);
    return rows;
  }
  const si: ScheduleInput = input;
  return generateSchedule(si);
}

function issues(r: { error: { issues: { path: PropertyKey[]; message: string }[] } }): string[] {
  return r.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
}

function toLoan(input: LoanInput, base?: Loan): Loan {
  const ts = nowIso();
  const schedule = buildSchedule(input);
  const { manualSchedule: _ignored, ...rest } = input;
  void _ignored;
  const loan: Loan = {
    ...rest,
    id: base?.id ?? input.id ?? newId('loan'),
    installmentCount: schedule.length,
    schedule,
    confirmations: base?.confirmations ?? [],
    cancelled: base?.cancelled ?? false,
    archived: base?.archived ?? false,
    createdAt: base?.createdAt ?? ts,
    updatedAt: ts,
  };
  const parsed = loanSchema.safeParse(loan);
  if (!parsed.success) throw new ValidationError(issues(parsed));
  return loan;
}

export async function createLoan(db: Database, input: LoanInput): Promise<Loan> {
  let loan: Loan;
  try {
    loan = toLoan(input);
  } catch (e) {
    if (e instanceof ValidationError) throw e;
    throw new ValidationError([e instanceof Error ? e.message : 'Invalid loan']);
  }
  await db.transaction(async (tx) => {
    if (await tx.get('loans', loan.id)) throw new ValidationError(['Loan already exists']);
    await tx.put('loans', loan);
  });
  return loan;
}

const SCHEDULE_FIELDS = ['model', 'principal', 'rateBp', 'emiAmount', 'frequency', 'firstDueDate', 'installmentCount', 'startDate'] as const;

/** Edit a loan. Schedule-defining fields are locked once any payment (even a reversed one) exists. */
export async function updateLoan(db: Database, id: string, input: LoanInput): Promise<Loan> {
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const old = ds.loans.find((l) => l.id === id);
    if (!old) throw new ValidationError(['Loan not found']);
    const hasPayments = ds.emiPayments.some((p) => p.loanId === id);
    let loan: Loan;
    try {
      loan = toLoan({ ...input, id }, old);
    } catch (e) {
      throw e instanceof ValidationError ? e : new ValidationError([e instanceof Error ? e.message : 'Invalid loan']);
    }
    if (hasPayments) {
      const changed = SCHEDULE_FIELDS.filter((f) => old[f] !== loan[f]);
      const scheduleChanged = JSON.stringify(old.schedule) !== JSON.stringify(loan.schedule);
      if (changed.length || scheduleChanged) {
        throw new ValidationError([
          'The schedule cannot be changed after payments were recorded. Reverse the payments first, or create a new loan.',
        ]);
      }
    }
    await tx.put('loans', loan);
    return loan;
  });
}

export async function setLoanFlags(db: Database, id: string, flags: Partial<Pick<Loan, 'archived' | 'cancelled'>>): Promise<void> {
  await db.transaction(async (tx) => {
    const l = await tx.get('loans', id);
    if (!l) throw new ValidationError(['Loan not found']);
    await tx.put('loans', { ...l, ...flags, updatedAt: nowIso() });
  });
}

export async function addLenderConfirmation(db: Database, id: string, date: string, amount: number, note: string): Promise<void> {
  await db.transaction(async (tx) => {
    const l = await tx.get('loans', id);
    if (!l) throw new ValidationError(['Loan not found']);
    if (amount < 0) throw new ValidationError(['Amount cannot be negative']);
    await tx.put('loans', {
      ...l,
      confirmations: [...l.confirmations, { id: newId('conf'), date, amount, note }],
      updatedAt: nowIso(),
    });
  });
}

export async function deleteLoan(db: Database, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const payments = (await tx.getAll('emiPayments')).filter((p) => p.loanId === id);
    if (payments.some((p) => p.status === 'active')) {
      throw new ValidationError(['This loan has recorded payments. Reverse them first, or archive the loan instead.']);
    }
    for (const p of payments) await tx.delete('emiPayments', p.id);
    await tx.delete('loans', id);
  });
}

export interface PaymentInput {
  /** Generate once when the form opens; re-submitting the same id can never create a second payment. */
  id: string;
  loanId: string;
  kind: EmiPaymentKind;
  installmentNumber?: number;
  amount: number;
  date: string;
  accountId: string;
  notes?: string;
}

function paymentTxn(loan: Loan, p: EmiPayment, label: string, base?: Transaction): Transaction {
  const ts = nowIso();
  return {
    id: base?.id ?? `txn-${p.id}`,
    type: 'expense',
    amount: p.amount,
    date: p.date,
    time: base?.time ?? '09:00',
    accountId: p.accountId,
    categoryId: EMI_CATEGORY_ID,
    merchant: loan.lender || loan.name,
    description: `${loan.name} – ${label}`,
    notes: p.notes,
    tags: ['emi'],
    linkedEmiId: loan.id,
    emiPaymentId: p.id,
    createdAt: base?.createdAt ?? ts,
    updatedAt: ts,
  };
}

const label = (p: Pick<EmiPayment, 'kind' | 'installmentNumber'>) =>
  p.kind === 'prepayment' ? 'extra principal payment' : `installment ${p.installmentNumber ?? ''}`.trim();

/**
 * Record an EMI payment: creates the payment record AND the linked expense in one storage transaction.
 * Either both exist afterwards or neither does.
 */
export async function recordPayment(db: Database, input: PaymentInput, today: string = todayLocal()): Promise<EmiPayment> {
  const ts = nowIso();
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    if (ds.emiPayments.some((p) => p.id === input.id)) throw new ValidationError(['This payment was already recorded']);
    const loan = ds.loans.find((l) => l.id === input.loanId);
    if (!loan) throw new ValidationError(['Loan not found']);
    const payment: EmiPayment = {
      id: input.id,
      loanId: loan.id,
      kind: input.kind,
      installmentNumber: input.kind === 'installment' ? input.installmentNumber : undefined,
      amount: input.amount,
      date: input.date,
      accountId: input.accountId,
      transactionId: `txn-${input.id}`,
      status: 'active',
      notes: input.notes ?? '',
      createdAt: ts,
      updatedAt: ts,
    };
    const errors: string[] = [];
    if (input.amount <= 0 || !Number.isInteger(input.amount)) errors.push('Enter a valid payment amount');
    if (input.date > today) errors.push('Payment date cannot be in the future');
    if (input.date < loan.startDate) errors.push('Payment date is before the loan start date');
    if (!errors.length) errors.push(...validatePayment(loan, ds.emiPayments, payment, today));
    const txn = paymentTxn(loan, payment, label(payment));
    if (!errors.length) errors.push(...validateTransaction(txn, ds));
    if (errors.length) throw new ValidationError(errors);
    await tx.put('transactions', txn);
    await tx.put('emiPayments', payment);
    return payment;
  });
}

/** Edit amount, date, account or notes of an active payment; the linked expense follows atomically. */
export async function editPayment(
  db: Database,
  id: string,
  changes: Partial<Pick<EmiPayment, 'amount' | 'date' | 'accountId' | 'notes'>>,
  today: string = todayLocal(),
): Promise<EmiPayment> {
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const old = ds.emiPayments.find((p) => p.id === id);
    if (!old) throw new ValidationError(['Payment not found']);
    if (old.status !== 'active') throw new ValidationError(['Reversed payments cannot be edited']);
    const loan = ds.loans.find((l) => l.id === old.loanId);
    const oldTxn = ds.transactions.find((t) => t.id === old.transactionId);
    if (!loan || !oldTxn) throw new ValidationError(['Payment is inconsistent; run a data health check']);
    const next: EmiPayment = { ...old, ...changes, updatedAt: nowIso() };
    const errors: string[] = [];
    if (next.date > today) errors.push('Payment date cannot be in the future');
    if (next.date < loan.startDate) errors.push('Payment date is before the loan start date');
    if (!errors.length) errors.push(...validatePayment(loan, ds.emiPayments, next, today));
    const nextTxn = paymentTxn(loan, next, label(next), oldTxn);
    if (!errors.length) errors.push(...validateTransaction(nextTxn, ds, { existing: oldTxn }));
    if (errors.length) throw new ValidationError(errors);
    await tx.put('emiPayments', next);
    await tx.put('transactions', nextTxn);
    return next;
  });
}

/** Reverse a payment: marks it reversed and removes its linked expense, restoring the account balance. */
export async function reversePayment(db: Database, id: string, today: string = todayLocal()): Promise<void> {
  await db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const p = ds.emiPayments.find((x) => x.id === id);
    if (!p) throw new ValidationError(['Payment not found']);
    if (p.status === 'reversed') throw new ValidationError(['Payment is already reversed']);
    const loan = ds.loans.find((l) => l.id === p.loanId);
    if (!loan) throw new ValidationError(['Loan not found']);
    const errors = validateReversal(loan, ds.emiPayments, id, today);
    const txn = ds.transactions.find((t) => t.id === p.transactionId);
    if (txn && !errors.length) errors.push(...overdraftErrors(undefined, ds, txn));
    if (errors.length) throw new ValidationError(errors);
    if (txn) await tx.delete('transactions', txn.id);
    const ts = nowIso();
    await tx.put('emiPayments', { ...p, status: 'reversed', reversedAt: ts, updatedAt: ts });
  });
}

export function loanStateFor(loan: Loan, payments: EmiPayment[], today: string = todayLocal()) {
  return computeLoanState(loan, payments, today);
}
