import { EMI_CATEGORY_ID } from '../domain/types';
import type { Account, Budget, Category, RecurringTemplate, Transaction } from '../domain/types';
import { accountBalances, accountFloor, findDuplicates, overdraftErrors, validateTransaction } from '../domain/ledger';
import { lentErrors } from '../domain/lent';
import { accountSchema, budgetSchema, categorySchema, templateSchema } from '../domain/schemas';
import { loadDataset } from '../storage/dataset';
import { ValidationError } from '../storage/types';
import type { Database } from '../storage/types';
import { newId, nowIso } from './util';

type NewTxn = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

function issues(r: { error: { issues: { path: PropertyKey[]; message: string }[] } }): string[] {
  return r.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
}

/* ---------------- Accounts ---------------- */

export async function createAccount(
  db: Database,
  input: Omit<Account, 'id' | 'createdAt' | 'updatedAt' | 'archived'> & { id?: string },
): Promise<Account> {
  const ts = nowIso();
  const account: Account = { ...input, id: input.id ?? newId('acc'), archived: false, createdAt: ts, updatedAt: ts };
  const parsed = accountSchema.safeParse(account);
  if (!parsed.success) throw new ValidationError(issues(parsed));
  await db.transaction(async (tx) => {
    const all = await tx.getAll('accounts');
    if (all.some((a) => a.id === account.id)) throw new ValidationError(['Account already exists']);
    if (all.some((a) => !a.archived && a.name.trim().toLowerCase() === account.name.trim().toLowerCase())) {
      throw new ValidationError(['An account with this name already exists']);
    }
    await tx.put('accounts', account);
  });
  return account;
}

export async function updateAccount(db: Database, account: Account): Promise<void> {
  await db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const old = ds.accounts.find((a) => a.id === account.id);
    if (!old) throw new ValidationError(['Account not found']);
    const next: Account = { ...account, createdAt: old.createdAt, updatedAt: nowIso() };
    const parsed = accountSchema.safeParse(next);
    if (!parsed.success) throw new ValidationError(issues(parsed));
    const bad = ds.transactions.filter(
      (t) => (t.accountId === next.id || t.toAccountId === next.id) && t.date < next.openingDate,
    );
    if (bad.length) throw new ValidationError(['Opening date is after existing transactions on this account']);
    const probe = { ...ds, accounts: ds.accounts.map((a) => (a.id === next.id ? next : a)) };
    const balanceAfter = accountBalances(probe).get(next.id) ?? 0;
    const balanceBefore = accountBalances(ds).get(next.id) ?? 0;
    if (balanceAfter < accountFloor(next) && balanceAfter < balanceBefore) {
      throw new ValidationError([next.type === 'credit_card' ? 'These changes would put the card over its credit limit' : 'These changes would make the balance negative']);
    }
    await tx.put('accounts', next);
  });
}

export async function setAccountArchived(db: Database, id: string, archived: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const a = await tx.get('accounts', id);
    if (!a) throw new ValidationError(['Account not found']);
    await tx.put('accounts', { ...a, archived, updatedAt: nowIso() });
  });
}

/* ---------------- Transactions ---------------- */

export interface CreateResult {
  transaction: Transaction;
  duplicates: Transaction[];
}

/**
 * Create a transaction. Re-submitting the same `id` is rejected, so a double tap can never apply it twice.
 * If possible duplicates exist and `acknowledgeDuplicates` is false, nothing is written and they are returned.
 */
export async function createTransaction(
  db: Database,
  input: NewTxn,
  opts: { acknowledgeDuplicates?: boolean } = {},
): Promise<CreateResult> {
  const ts = nowIso();
  const txn: Transaction = { ...input, id: input.id ?? newId('txn'), createdAt: ts, updatedAt: ts };
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    if (ds.transactions.some((t) => t.id === txn.id)) throw new ValidationError(['This transaction was already saved']);
    const errors = validateTransaction(txn, ds);
    if (errors.length) throw new ValidationError(errors);
    const duplicates = findDuplicates(txn, ds.transactions);
    if (duplicates.length && !opts.acknowledgeDuplicates) return { transaction: txn, duplicates };
    await tx.put('transactions', txn);
    return { transaction: txn, duplicates: [] };
  });
}

export async function updateTransaction(db: Database, txn: Transaction): Promise<Transaction> {
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const existing = ds.transactions.find((t) => t.id === txn.id);
    if (!existing) throw new ValidationError(['Transaction not found']);
    if (existing.emiPaymentId) {
      throw new ValidationError(['This transaction belongs to an EMI payment. Edit the payment from the EMI screen.']);
    }
    if (existing.type === 'lend' || existing.type === 'lend_return') {
      throw new ValidationError(['Money lent entries are managed from the Money lent screen. Delete and re-add to correct one.']);
    }
    const next: Transaction = {
      ...txn,
      linkedEmiId: existing.linkedEmiId,
      emiPaymentId: existing.emiPaymentId,
      createdAt: existing.createdAt,
      updatedAt: nowIso(),
    };
    const errors = validateTransaction(next, ds, { existing });
    if (errors.length) throw new ValidationError(errors);
    await tx.put('transactions', next);
    return next;
  });
}

/** Delete a transaction; returns the removed record so the UI can offer Undo. */
export async function deleteTransaction(db: Database, id: string): Promise<Transaction> {
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const existing = ds.transactions.find((t) => t.id === id);
    if (!existing) throw new ValidationError(['Transaction not found']);
    if (existing.emiPaymentId) {
      throw new ValidationError(['This transaction belongs to an EMI payment. Reverse the payment from the EMI screen.']);
    }
    if (ds.transactions.some((t) => t.reversalOf === id)) {
      throw new ValidationError(['Other transactions (refunds) refer to this one. Delete them first.']);
    }
    const errors = [...overdraftErrors(undefined, ds, existing), ...lentErrors(ds.transactions.filter((t) => t.id !== id))];
    if (errors.length) throw new ValidationError(errors);
    await tx.delete('transactions', id);
    return existing;
  });
}

/** Undo a delete by re-inserting the exact record. */
export async function restoreTransaction(db: Database, txn: Transaction): Promise<void> {
  await db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    if (ds.transactions.some((t) => t.id === txn.id)) return;
    const errors = validateTransaction(txn, ds);
    if (errors.length) throw new ValidationError(errors);
    await tx.put('transactions', txn);
  });
}

/** Create a refund that reverses (part of) an expense. */
export async function refundTransaction(db: Database, originalId: string, amount: number, date: string, time: string, id?: string): Promise<Transaction> {
  const ts = nowIso();
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const orig = ds.transactions.find((t) => t.id === originalId);
    if (!orig || orig.type !== 'expense') throw new ValidationError(['Only expenses can be refunded']);
    const refund: Transaction = {
      id: id ?? newId('txn'),
      type: 'refund',
      amount,
      date,
      time,
      accountId: orig.accountId,
      categoryId: orig.categoryId,
      merchant: orig.merchant,
      description: `Refund: ${orig.description || orig.merchant}`.slice(0, 200),
      notes: '',
      tags: orig.tags,
      reversalOf: orig.id,
      paymentMethod: orig.paymentMethod,
      createdAt: ts,
      updatedAt: ts,
    };
    const errors = validateTransaction(refund, ds);
    if (errors.length) throw new ValidationError(errors);
    await tx.put('transactions', refund);
    return refund;
  });
}

/* ---------------- Categories ---------------- */

export async function saveCategory(db: Database, input: Pick<Category, 'name' | 'kind'> & { id?: string }): Promise<Category> {
  const ts = nowIso();
  return db.transaction(async (tx) => {
    const all = await tx.getAll('categories');
    const old = input.id ? all.find((c) => c.id === input.id) : undefined;
    const cat: Category = old
      ? { ...old, name: input.name, updatedAt: ts }
      : { id: newId('cat'), name: input.name, kind: input.kind, system: false, archived: false, createdAt: ts, updatedAt: ts };
    const parsed = categorySchema.safeParse(cat);
    if (!parsed.success) throw new ValidationError(issues(parsed));
    if (all.some((c) => c.id !== cat.id && c.kind === cat.kind && c.name.trim().toLowerCase() === cat.name.trim().toLowerCase())) {
      throw new ValidationError(['A category with this name already exists']);
    }
    await tx.put('categories', cat);
    return cat;
  });
}

/** Categories in use are archived (hidden from pickers); unused custom ones are deleted. System categories can only be archived. */
export async function removeCategory(db: Database, id: string): Promise<'deleted' | 'archived'> {
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const cat = ds.categories.find((c) => c.id === id);
    if (!cat) throw new ValidationError(['Category not found']);
    if (id === EMI_CATEGORY_ID) throw new ValidationError(['The EMI Payments category is required by the EMI module']);
    const used =
      ds.transactions.some((t) => t.categoryId === id) ||
      ds.budgets.some((b) => b.categoryId === id) ||
      ds.templates.some((t) => t.categoryId === id);
    if (cat.system || used) {
      await tx.put('categories', { ...cat, archived: true, updatedAt: nowIso() });
      return 'archived';
    }
    await tx.delete('categories', id);
    return 'deleted';
  });
}

export async function unarchiveCategory(db: Database, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await tx.get('categories', id);
    if (c) await tx.put('categories', { ...c, archived: false, updatedAt: nowIso() });
  });
}

/* ---------------- Budgets ---------------- */

/** One budget per (month, category|total). Setting again replaces the amount. */
export async function setBudget(db: Database, month: string, categoryId: string | undefined, amount: number): Promise<Budget> {
  const ts = nowIso();
  return db.transaction(async (tx) => {
    const all = await tx.getAll('budgets');
    const old = all.find((b) => b.month === month && b.categoryId === categoryId);
    const budget: Budget = old
      ? { ...old, amount, updatedAt: ts }
      : { id: newId('bud'), month, categoryId, amount, createdAt: ts, updatedAt: ts };
    const parsed = budgetSchema.safeParse(budget);
    if (!parsed.success) throw new ValidationError(issues(parsed));
    if (categoryId && !(await tx.get('categories', categoryId))) throw new ValidationError(['Category not found']);
    await tx.put('budgets', budget);
    return budget;
  });
}

export async function deleteBudget(db: Database, id: string): Promise<void> {
  await db.transaction((tx) => tx.delete('budgets', id));
}

/* ---------------- Recurring templates ---------------- */

export async function saveTemplate(db: Database, input: Omit<RecurringTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<RecurringTemplate> {
  const ts = nowIso();
  return db.transaction(async (tx) => {
    const old = input.id ? await tx.get('templates', input.id) : undefined;
    const t: RecurringTemplate = { ...input, id: input.id ?? newId('tpl'), createdAt: old?.createdAt ?? ts, updatedAt: ts };
    const parsed = templateSchema.safeParse(t);
    if (!parsed.success) throw new ValidationError(issues(parsed));
    await tx.put('templates', t);
    return t;
  });
}

export async function deleteTemplate(db: Database, id: string): Promise<void> {
  await db.transaction((tx) => tx.delete('templates', id));
}

/** Deterministic id per (template, month) means a template can never be applied twice for the same month. */
export function templateTxnId(templateId: string, month: string): string {
  return `txn-${templateId}-${month}`;
}

export async function applyTemplate(db: Database, templateId: string, month: string): Promise<Transaction> {
  const ts = nowIso();
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const tpl = ds.templates.find((t) => t.id === templateId);
    if (!tpl) throw new ValidationError(['Template not found']);
    const id = templateTxnId(tpl.id, month);
    if (ds.transactions.some((t) => t.id === id)) throw new ValidationError([`Already applied for ${month}`]);
    const [y, m] = month.split('-').map(Number) as [number, number];
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const txn: Transaction = {
      id,
      type: 'expense',
      amount: tpl.amount,
      date: `${month}-${String(Math.min(tpl.dayOfMonth, last)).padStart(2, '0')}`,
      time: '09:00',
      accountId: tpl.accountId,
      categoryId: tpl.categoryId,
      merchant: tpl.merchant,
      description: tpl.description || tpl.name,
      notes: '',
      tags: [],
      recurringTemplateId: tpl.id,
      createdAt: ts,
      updatedAt: ts,
    };
    const errors = validateTransaction(txn, ds);
    if (errors.length) throw new ValidationError(errors);
    await tx.put('transactions', txn);
    return txn;
  });
}

/**
 * Pay a credit card bill. Recorded as a TRANSFER from a bank/cash account to the card, so the payment is
 * never counted as spending (the purchases already were). Overpaying leaves a credit balance on the card.
 */
export async function payCardBill(
  db: Database,
  input: { id?: string; cardId: string; fromAccountId: string; amount: number; date: string; time?: string },
): Promise<Transaction> {
  const card = (await db.transaction((tx) => tx.get('accounts', input.cardId)));
  if (!card || card.type !== 'credit_card') throw new ValidationError(['Choose a credit card account']);
  const r = await createTransaction(db, {
    id: input.id,
    type: 'transfer',
    amount: input.amount,
    date: input.date,
    time: input.time ?? '12:00',
    accountId: input.fromAccountId,
    toAccountId: input.cardId,
    merchant: card.name,
    description: `Credit card bill payment – ${card.name}`,
    notes: '',
    tags: ['card-bill'],
  }, { acknowledgeDuplicates: false });
  if (r.duplicates.length) throw new ValidationError(['A payment with the same amount to this card on this date already exists']);
  return r.transaction;
}

/**
 * Lend money to a person (reduces the chosen account; NOT counted as spending) or record a repayment received
 * (increases the account; NOT counted as income). Repayments cannot exceed what the person still owes.
 */
export async function recordLending(
  db: Database,
  input: { id?: string; kind: 'lend' | 'lend_return'; person: string; accountId: string; amount: number; date: string; note?: string },
): Promise<Transaction> {
  const person = input.person.trim().replace(/\s+/g, ' ');
  if (!person) throw new ValidationError(['Enter the person’s name']);
  const r = await createTransaction(
    db,
    {
      id: input.id,
      type: input.kind,
      amount: input.amount,
      date: input.date,
      time: '12:00',
      accountId: input.accountId,
      counterparty: person,
      merchant: person,
      description: input.note?.trim() || (input.kind === 'lend' ? `Lent to ${person}` : `Received from ${person}`),
      notes: '',
      tags: ['lent'],
    },
    { acknowledgeDuplicates: true },
  );
  return r.transaction;
}
