import type { Dataset } from './types';
import { computeLoanState } from './loans';
import { loanSchema } from './schemas';
import { EMI_CATEGORY_ID } from './types';
import { lentSummary } from './lent';

export interface IntegrityIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** record this refers to, "store:id" */
  ref?: string;
}

/** Cross-record consistency checks across accounts, transactions, loans and EMI payments. */
export function checkIntegrity(ds: Dataset, today = '9999-12-31'): IntegrityIssue[] {
  const out: IntegrityIssue[] = [];
  const err = (code: string, message: string, ref?: string) => out.push({ severity: 'error', code, message, ref });
  const warn = (code: string, message: string, ref?: string) => out.push({ severity: 'warning', code, message, ref });

  const dupes = (store: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) err('duplicate-id', `Duplicate id in ${store}: ${id}`, `${store}:${id}`);
      seen.add(id);
    }
  };
  dupes('accounts', ds.accounts.map((x) => x.id));
  dupes('transactions', ds.transactions.map((x) => x.id));
  dupes('categories', ds.categories.map((x) => x.id));
  dupes('budgets', ds.budgets.map((x) => x.id));
  dupes('loans', ds.loans.map((x) => x.id));
  dupes('emiPayments', ds.emiPayments.map((x) => x.id));
  dupes('templates', ds.templates.map((x) => x.id));

  const accounts = new Map(ds.accounts.map((a) => [a.id, a]));
  const categories = new Map(ds.categories.map((c) => [c.id, c]));
  const loans = new Map(ds.loans.map((l) => [l.id, l]));
  const txns = new Map(ds.transactions.map((t) => [t.id, t]));
  const payments = new Map(ds.emiPayments.map((p) => [p.id, p]));

  for (const t of ds.transactions) {
    const ref = `transactions:${t.id}`;
    if (!accounts.has(t.accountId)) err('missing-account', `Transaction ${t.id} refers to a missing account`, ref);
    if (t.toAccountId && !accounts.has(t.toAccountId)) err('missing-account', `Transfer ${t.id} refers to a missing destination account`, ref);
    if (t.categoryId && !categories.has(t.categoryId)) err('missing-category', `Transaction ${t.id} refers to a missing category`, ref);
    if (t.linkedEmiId && !loans.has(t.linkedEmiId)) err('missing-loan', `Transaction ${t.id} is linked to a missing loan`, ref);
    if (t.reversalOf && !txns.has(t.reversalOf)) err('missing-reversal-target', `Transaction ${t.id} reverses a missing transaction`, ref);
    if (t.emiPaymentId) {
      const p = payments.get(t.emiPaymentId);
      if (!p) err('orphan-emi-transaction', `Transaction ${t.id} refers to a missing EMI payment`, ref);
      else if (p.status === 'reversed') err('reversed-payment-has-transaction', `Reversed payment ${p.id} still has a transaction`, ref);
    }
  }
  for (const p of lentSummary(ds.transactions)) {
    if (p.outstanding < 0) err('lent-negative', `${p.name} has returned more than was lent`, `lent:${p.key}`);
  }
  for (const b of ds.budgets) {
    if (b.categoryId && !categories.has(b.categoryId)) err('missing-category', `Budget ${b.id} refers to a missing category`, `budgets:${b.id}`);
  }
  for (const tpl of ds.templates) {
    if (!accounts.has(tpl.accountId)) err('missing-account', `Template ${tpl.id} refers to a missing account`, `templates:${tpl.id}`);
    if (!categories.has(tpl.categoryId)) err('missing-category', `Template ${tpl.id} refers to a missing category`, `templates:${tpl.id}`);
  }
  if (ds.emiPayments.length && !categories.has(EMI_CATEGORY_ID)) warn('no-emi-category', 'EMI Payments category is missing');

  for (const l of ds.loans) {
    const ref = `loans:${l.id}`;
    const parsed = loanSchema.safeParse(l);
    if (!parsed.success) err('invalid-loan', `Loan "${l.name}" has an invalid schedule: ${parsed.error.issues[0]?.message ?? ''}`, ref);
  }
  for (const p of ds.emiPayments) {
    const ref = `emiPayments:${p.id}`;
    const loan = loans.get(p.loanId);
    if (!loan) {
      err('missing-loan', `Payment ${p.id} refers to a missing loan`, ref);
      continue;
    }
    if (!accounts.has(p.accountId)) err('missing-account', `Payment ${p.id} refers to a missing account`, ref);
    const txn = txns.get(p.transactionId);
    if (p.status === 'active') {
      if (!txn) err('payment-without-transaction', `Payment ${p.id} has no linked transaction`, ref);
      else {
        if (txn.amount !== p.amount || txn.date !== p.date || txn.accountId !== p.accountId) {
          err('payment-transaction-mismatch', `Payment ${p.id} does not match its transaction`, ref);
        }
        if (txn.linkedEmiId !== p.loanId || txn.emiPaymentId !== p.id) {
          err('payment-transaction-mismatch', `Transaction ${txn.id} is not linked back to payment ${p.id}`, ref);
        }
      }
    }
  }
  for (const l of ds.loans) {
    const state = computeLoanState(l, ds.emiPayments, today);
    for (const e of state.errors) err('loan-state', `Loan "${l.name}": ${e}`, `loans:${l.id}`);
  }
  return out;
}

export interface RepairResult {
  dataset: Dataset;
  actions: string[];
}

/** Apply safe, conservative repairs. Never deletes a financial record; only unlinks or marks state. */
export function repairDataset(ds: Dataset): RepairResult {
  const actions: string[] = [];
  const payments = new Map(ds.emiPayments.map((p) => [p.id, p]));
  const txnIds = new Set(ds.transactions.map((t) => t.id));
  const categoryIds = new Set(ds.categories.map((c) => c.id));
  const loanIds = new Set(ds.loans.map((l) => l.id));
  const fallbackCat = ds.categories.find((c) => c.id === 'cat-misc') ?? ds.categories.find((c) => c.kind === 'expense');

  const transactions = ds.transactions.map((t) => {
    let next = t;
    if (t.emiPaymentId && payments.get(t.emiPaymentId)?.status !== 'active') {
      next = { ...next, emiPaymentId: undefined, linkedEmiId: undefined };
      actions.push(`Unlinked transaction ${t.id} from a missing/reversed EMI payment (kept as a normal expense)`);
    }
    if (next.linkedEmiId && !loanIds.has(next.linkedEmiId)) {
      next = { ...next, linkedEmiId: undefined, emiPaymentId: undefined };
      actions.push(`Removed link to missing loan from transaction ${t.id}`);
    }
    if (next.categoryId && !categoryIds.has(next.categoryId) && fallbackCat && fallbackCat.kind === (t.type === 'income' ? 'income' : 'expense')) {
      next = { ...next, categoryId: fallbackCat.id };
      actions.push(`Moved transaction ${t.id} to "${fallbackCat.name}" (its category was missing)`);
    }
    return next;
  });
  const emiPayments = ds.emiPayments.map((p) => {
    if (p.status === 'active' && !txnIds.has(p.transactionId)) {
      actions.push(`Marked payment ${p.id} as reversed (its transaction was missing)`);
      const ts = new Date().toISOString();
      return { ...p, status: 'reversed' as const, reversedAt: ts, updatedAt: ts };
    }
    return p;
  });
  return { dataset: { ...ds, transactions, emiPayments }, actions };
}
