import { accountBalances } from '../src/domain/ledger';
import { buildDashboard, totals, filterTxns, budgetStatuses } from '../src/domain/metrics';
import {
  applyTemplate, createAccount, createTransaction, deleteTransaction, refundTransaction, restoreTransaction, saveTemplate,
  setAccountArchived, setBudget, updateAccount, updateTransaction, saveCategory, removeCategory,
} from '../src/services/ledgerService';
import { ValidationError } from '../src/storage/types';
import { addTxn, expenseInput, makeDb, rupees, seedAccounts, snapshot } from './helpers';

describe('accounts and balances', () => {
  it('starts empty on first launch with seeded categories only', async () => {
    const db = await makeDb();
    const ds = await snapshot(db);
    expect(ds.accounts).toHaveLength(0);
    expect(ds.transactions).toHaveLength(0);
    expect(ds.categories.length).toBeGreaterThan(10);
    const d = buildDashboard(ds, 2025, 6, '2025-06-15');
    expect(d.totals).toEqual({ income: 0, spending: 0, net: 0, emiPaid: 0 });
    expect(d.totalAvailable).toBe(0);
  });

  it('cash expense reduces only the cash account; bank expense only the bank account', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    await addTxn(db, cash.id, rupees(300), '2025-06-01');
    await addTxn(db, hdfc.id, rupees(1000), '2025-06-02');
    const b = accountBalances(await snapshot(db));
    expect(b.get(cash.id)).toBe(rupees(4700));
    expect(b.get(hdfc.id)).toBe(rupees(99000));
  });

  it('income adds, transfers move money without affecting income/spending', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    await createTransaction(db, { type: 'income', amount: rupees(50000), date: '2025-06-01', time: '10:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: 'Acme', description: 'Salary', notes: '', tags: [] });
    await createTransaction(db, { type: 'transfer', amount: rupees(2000), date: '2025-06-02', time: '10:00', accountId: hdfc.id, toAccountId: cash.id, merchant: '', description: 'ATM', notes: '', tags: [] });
    const ds = await snapshot(db);
    const b = accountBalances(ds);
    expect(b.get(hdfc.id)).toBe(rupees(148000));
    expect(b.get(cash.id)).toBe(rupees(7000));
    const t = totals(ds.transactions);
    expect(t.income).toBe(rupees(50000));
    expect(t.spending).toBe(0);
  });

  it('blocks overdraft unless the account allows it', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    await expect(createTransaction(db, expenseInput(cash.id, rupees(6000)))).rejects.toThrow(/Insufficient balance/);
    await updateAccount(db, { ...cash, allowOverdraft: true });
    await expect(createTransaction(db, expenseInput(cash.id, rupees(6000)))).resolves.toBeTruthy();
    expect(accountBalances(await snapshot(db)).get(cash.id)).toBe(rupees(-1000));
  });

  it('rejects a duplicate submission of the same transaction id', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    const input = { ...expenseInput(cash.id, rupees(100)), id: 'txn-fixed' };
    await createTransaction(db, input);
    await expect(createTransaction(db, input, { acknowledgeDuplicates: true })).rejects.toThrow(/already saved/);
    expect((await snapshot(db)).transactions).toHaveLength(1);
  });

  it('warns about probable duplicates without writing until acknowledged', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    await createTransaction(db, expenseInput(cash.id, rupees(100)));
    const r = await createTransaction(db, expenseInput(cash.id, rupees(100)));
    expect(r.duplicates).toHaveLength(1);
    expect((await snapshot(db)).transactions).toHaveLength(1);
    await createTransaction(db, expenseInput(cash.id, rupees(100)), { acknowledgeDuplicates: true });
    expect((await snapshot(db)).transactions).toHaveLength(2);
  });

  it('validates amounts, dates, accounts, categories and archived accounts', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    await expect(createTransaction(db, expenseInput(cash.id, 0))).rejects.toThrow(ValidationError);
    await expect(createTransaction(db, expenseInput(cash.id, 100.5))).rejects.toThrow(ValidationError);
    await expect(createTransaction(db, expenseInput(cash.id, 100, '2025-02-30'))).rejects.toThrow(ValidationError);
    await expect(createTransaction(db, expenseInput(cash.id, 100, '2024-12-31'))).rejects.toThrow(/opening date/);
    await expect(createTransaction(db, expenseInput('nope', 100))).rejects.toThrow(/account does not exist/);
    await expect(createTransaction(db, expenseInput(cash.id, 100, '2025-06-10', { categoryId: 'cat-salary' }))).rejects.toThrow(/expense category/);
    await expect(createTransaction(db, { ...expenseInput(cash.id, 100), type: 'transfer', toAccountId: cash.id, categoryId: undefined })).rejects.toThrow(/differ/);
    await setAccountArchived(db, hdfc.id, true);
    await expect(createTransaction(db, expenseInput(hdfc.id, 100))).rejects.toThrow(/archived/);
  });

  it('edits and deletes recompute balances; undo restores exactly', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    const t = await addTxn(db, cash.id, rupees(500), '2025-06-03');
    await updateTransaction(db, { ...t, amount: rupees(800), accountId: hdfc.id });
    let b = accountBalances(await snapshot(db));
    expect(b.get(cash.id)).toBe(rupees(5000));
    expect(b.get(hdfc.id)).toBe(rupees(99200));
    const removed = await deleteTransaction(db, t.id);
    b = accountBalances(await snapshot(db));
    expect(b.get(hdfc.id)).toBe(rupees(100000));
    await restoreTransaction(db, removed);
    expect(accountBalances(await snapshot(db)).get(hdfc.id)).toBe(rupees(99200));
    await restoreTransaction(db, removed); // idempotent
    expect((await snapshot(db)).transactions).toHaveLength(1);
  });

  it('refunds reverse spending, are capped at the original amount, and cannot be orphaned', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    const t = await addTxn(db, cash.id, rupees(1000), '2025-06-05', { categoryId: 'cat-shopping' });
    await refundTransaction(db, t.id, rupees(400), '2025-06-08', '10:00');
    let ds = await snapshot(db);
    expect(totals(ds.transactions).spending).toBe(rupees(600));
    expect(accountBalances(ds).get(cash.id)).toBe(rupees(4400));
    await expect(refundTransaction(db, t.id, rupees(700), '2025-06-09', '10:00')).rejects.toThrow(/exceed/);
    await expect(deleteTransaction(db, t.id)).rejects.toThrow(/refunds/);
    ds = await snapshot(db);
    expect(ds.transactions).toHaveLength(2);
  });

  it('applies recurring templates at most once per month', async () => {
    const db = await makeDb();
    const { hdfc } = await seedAccounts(db);
    const tpl = await saveTemplate(db, { name: 'Rent', amount: rupees(15000), accountId: hdfc.id, categoryId: 'cat-rent', merchant: 'Landlord', description: '', dayOfMonth: 31, active: true });
    const t = await applyTemplate(db, tpl.id, '2025-02');
    expect(t.date).toBe('2025-02-28');
    await expect(applyTemplate(db, tpl.id, '2025-02')).rejects.toThrow(/Already applied/);
    await applyTemplate(db, tpl.id, '2025-03');
    expect((await snapshot(db)).transactions).toHaveLength(2);
  });

  it('manages custom categories', async () => {
    const db = await makeDb();
    const c = await saveCategory(db, { name: 'Pets', kind: 'expense' });
    await expect(saveCategory(db, { name: 'pets', kind: 'expense' })).rejects.toThrow(/already exists/);
    expect(await removeCategory(db, c.id)).toBe('deleted');
    expect(await removeCategory(db, 'cat-food')).toBe('archived');
    await expect(removeCategory(db, 'cat-emi-payments')).rejects.toThrow();
  });

  it('filters by month boundaries, account, type and computes budgets', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    await addTxn(db, cash.id, rupees(100), '2025-05-31');
    await addTxn(db, cash.id, rupees(200), '2025-06-01');
    await addTxn(db, hdfc.id, rupees(300), '2025-06-30', { categoryId: 'cat-fuel' });
    await addTxn(db, hdfc.id, rupees(400), '2025-07-01');
    const ds = await snapshot(db);
    expect(totals(filterTxns(ds.transactions, { from: '2025-06-01', to: '2025-06-30' })).spending).toBe(rupees(500));
    expect(filterTxns(ds.transactions, { accountIds: [cash.id] })).toHaveLength(2);
    expect(filterTxns(ds.transactions, { types: ['income'] })).toHaveLength(0);
    await setBudget(db, '2025-06', undefined, rupees(400));
    await setBudget(db, '2025-06', 'cat-fuel', rupees(1000));
    await setBudget(db, '2025-06', undefined, rupees(450)); // replaces
    const st = budgetStatuses(await snapshot(db), 2025, 6);
    expect(st).toHaveLength(2);
    const total = st.find((s) => !s.categoryId)!;
    expect(total.planned).toBe(rupees(450));
    expect(total.state).toBe('over');
    expect(total.remaining).toBe(rupees(-50));
    expect(st.find((s) => s.categoryId === 'cat-fuel')!.state).toBe('ok');
  });

  it('dashboard metrics are derived and consistent', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    await createTransaction(db, { type: 'income', amount: rupees(30000), date: '2025-06-01', time: '10:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: '', description: '', notes: '', tags: [] });
    await addTxn(db, cash.id, rupees(250), '2025-06-02');
    await createTransaction(db, { type: 'transfer', amount: rupees(1000), date: '2025-06-03', time: '10:00', accountId: hdfc.id, toAccountId: cash.id, merchant: '', description: '', notes: '', tags: [] });
    const ds = await snapshot(db);
    const d = buildDashboard(ds, 2025, 6, '2025-06-15');
    expect(d.totals.income).toBe(rupees(30000));
    expect(d.totals.spending).toBe(rupees(250));
    expect(d.totals.net).toBe(rupees(29750));
    expect(d.totalAvailable).toBe(rupees(125000) + rupees(30000) - rupees(250));
    expect(d.daily.reduce((s, x) => s + x.amount, 0)).toBe(d.totals.spending);
    expect(d.byCategory.reduce((s, x) => s + x.amount, 0)).toBe(d.totals.spending);
  });

  it('account update cannot move opening date after existing transactions', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    await addTxn(db, cash.id, rupees(10), '2025-02-01');
    await expect(updateAccount(db, { ...cash, openingDate: '2025-03-01' })).rejects.toThrow(/Opening date/);
    await expect(createAccount(db, { name: 'wallet', type: 'cash', openingBalance: 0, openingDate: '2025-01-01', allowOverdraft: false, notes: '' })).rejects.toThrow(/already exists/);
  });
});
