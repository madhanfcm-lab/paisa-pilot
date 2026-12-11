import type { Account, Dataset, Transaction } from './types';
import type { Paise } from './money';
import { formatINR } from './money';
import { transactionSchema } from './schemas';
import { personKey, lentOutstanding } from './lent';

/** Signed effect of a transaction on one account's balance (0 if the account is not involved). */
export function txnEffect(t: Transaction, accountId: string): Paise {
  switch (t.type) {
    case 'expense':
    case 'lend':
      return t.accountId === accountId ? -t.amount : 0;
    case 'income':
    case 'refund':
    case 'lend_return':
      return t.accountId === accountId ? t.amount : 0;
    case 'adjustment':
      return t.accountId === accountId ? (t.direction === 'in' ? t.amount : -t.amount) : 0;
    case 'transfer':
      return (t.accountId === accountId ? -t.amount : 0) + (t.toAccountId === accountId ? t.amount : 0);
  }
}

/** Current balance = opening balance + effects of every transaction. Single source of truth. */
export function accountBalance(account: Account, txns: Transaction[]): Paise {
  let b = account.openingBalance;
  for (const t of txns) b += txnEffect(t, account.id);
  return b;
}

/** Lowest balance an account may reach. Cards may go down to −limit; others to 0 unless overdraft is allowed. */
export function accountFloor(a: Account): number {
  if (a.type === 'credit_card') return -(a.creditLimit ?? 0);
  return a.allowOverdraft ? Number.NEGATIVE_INFINITY : 0;
}

export function accountBalances(ds: Pick<Dataset, 'accounts' | 'transactions'>): Map<string, Paise> {
  const m = new Map<string, Paise>();
  for (const a of ds.accounts) m.set(a.id, a.openingBalance);
  for (const t of ds.transactions) {
    const ids = t.type === 'transfer' && t.toAccountId ? [t.accountId, t.toAccountId] : [t.accountId];
    for (const id of ids) if (m.has(id)) m.set(id, (m.get(id) ?? 0) + txnEffect(t, id));
  }
  return m;
}

export interface ValidationOptions {
  /** the stored version of the transaction being edited (undefined when creating) */
  existing?: Transaction;
  /** skip the overdraft check, e.g. while deleting or reversing */
  skipOverdraft?: boolean;
}

/** All business-rule errors for adding/replacing `t` in `ds`. Empty array = valid. */
export function validateTransaction(t: Transaction, ds: Dataset, opts: ValidationOptions = {}): string[] {
  const errors: string[] = [];
  const parsed = transactionSchema.safeParse(t);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
  }
  const acct = (id: string) => ds.accounts.find((a) => a.id === id);
  const involved = [t.accountId, ...(t.toAccountId ? [t.toAccountId] : [])];
  for (const id of involved) {
    const a = acct(id);
    if (!a) {
      errors.push('Selected account does not exist');
      continue;
    }
    const unchangedAccount = opts.existing && (opts.existing.accountId === id || opts.existing.toAccountId === id);
    if (a.archived && !unchangedAccount) errors.push(`Account "${a.name}" is archived`);
    if (t.date < a.openingDate) errors.push(`Date is before the opening date of "${a.name}"`);
  }
  if (t.categoryId) {
    const c = ds.categories.find((x) => x.id === t.categoryId);
    if (!c) errors.push('Selected category does not exist');
    else {
      const want = t.type === 'income' ? 'income' : 'expense';
      if (c.kind !== want) errors.push(`A ${t.type} needs a${want === 'income' ? 'n income' : 'n expense'} category`);
    }
  }
  if (t.linkedEmiId && !ds.loans.some((l) => l.id === t.linkedEmiId)) errors.push('Linked EMI does not exist');
  if (t.type === 'refund' && t.reversalOf) {
    const orig = ds.transactions.find((x) => x.id === t.reversalOf);
    if (!orig || orig.type !== 'expense') errors.push('A refund can only reverse an expense');
    else {
      const already = ds.transactions
        .filter((x) => x.type === 'refund' && x.reversalOf === orig.id && x.id !== t.id)
        .reduce((s, x) => s + x.amount, 0);
      if (already + t.amount > orig.amount) {
        errors.push(`Refunds would exceed the original expense of ${formatINR(orig.amount)}`);
      }
    }
  }
  if (t.type === 'lend_return' && t.counterparty) {
    const owed = lentOutstanding(ds.transactions.filter((x) => x.id !== t.id), personKey(t.counterparty));
    if (t.amount > owed) errors.push(owed > 0 ? `${t.counterparty} only owes you ${formatINR(owed)}` : `${t.counterparty} does not owe you anything`);
  }
  if (!opts.skipOverdraft && errors.length === 0) errors.push(...overdraftErrors(t, ds, opts.existing));
  return errors;
}

/** A change may not push an account below zero unless that account allows overdraft. */
export function overdraftErrors(next: Transaction | undefined, ds: Dataset, previous?: Transaction): string[] {
  const before = accountBalances(ds);
  const rest = ds.transactions.filter((x) => x.id !== (next?.id ?? previous?.id));
  const after = accountBalances({ accounts: ds.accounts, transactions: next ? [...rest, next] : rest });
  const out: string[] = [];
  for (const a of ds.accounts) {
    const b = after.get(a.id) ?? 0;
    const was = before.get(a.id) ?? 0;
    if (b < accountFloor(a) && b < was) {
      out.push(
        a.type === 'credit_card'
          ? `This would exceed the credit limit of "${a.name}" (outstanding would be ${formatINR(-b)} against a limit of ${formatINR(a.creditLimit ?? 0)}).`
          : `Insufficient balance in "${a.name}" (would become ${formatINR(b)}). Enable overdraft for this account to allow it.`,
      );
    }
  }
  return out;
}

/** Possible duplicates: same type/amount/account on the same day with a matching merchant. */
export function findDuplicates(t: Transaction, all: Transaction[]): Transaction[] {
  const m = t.merchant.trim().toLowerCase();
  return all.filter(
    (x) =>
      x.id !== t.id &&
      x.type === t.type &&
      x.amount === t.amount &&
      x.date === t.date &&
      x.accountId === t.accountId &&
      x.merchant.trim().toLowerCase() === m,
  );
}
