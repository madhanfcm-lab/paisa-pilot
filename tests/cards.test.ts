import { accountBalances } from '../src/domain/ledger';
import { nextDayOfMonth } from '../src/domain/cards';
import { buildDashboard, totals } from '../src/domain/metrics';
import { checkIntegrity } from '../src/domain/integrity';
import { recordPayment } from '../src/services/emiService';
import { createAccount, createTransaction, payCardBill, refundTransaction, updateAccount } from '../src/services/ledgerService';
import { buildBackup, parseBackup } from '../src/services/backup';
import { addTxn, makeDb, rupees, seedAccounts, seedLoan, snapshot } from './helpers';

async function setup() {
  const db = await makeDb();
  const accts = await seedAccounts(db);
  const card = await createAccount(db, { name: 'HDFC Card', type: 'credit_card', openingBalance: -rupees(2000), openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(50000), statementDay: 15, dueDay: 5, notes: '' });
  return { db, ...accts, card };
}

describe('credit cards', () => {
  it('purchases raise the amount owed, count as spending once, and the bill payment (transfer) does not', async () => {
    const { db, hdfc, card } = await setup();
    await addTxn(db, card.id, rupees(8000), '2025-06-10', { categoryId: 'cat-shopping' });
    let ds = await snapshot(db);
    expect(accountBalances(ds).get(card.id)).toBe(-rupees(10000));
    expect(totals(ds.transactions).spending).toBe(rupees(8000));
    await payCardBill(db, { cardId: card.id, fromAccountId: hdfc.id, amount: rupees(10000), date: '2025-06-20' });
    ds = await snapshot(db);
    const b = accountBalances(ds);
    expect(b.get(card.id)).toBe(0);
    expect(b.get(hdfc.id)).toBe(rupees(90000));
    expect(totals(ds.transactions).spending).toBe(rupees(8000)); // unchanged: no double count
    expect(ds.transactions.find((t) => t.tags.includes('card-bill'))?.type).toBe('transfer');
  });

  it('enforces the credit limit, refunds reduce the owed amount, overpaying leaves a credit', async () => {
    const { db, hdfc, card } = await setup();
    await expect(createTransaction(db, { type: 'expense', amount: rupees(49000), date: '2025-06-10', time: '10:00', accountId: card.id, categoryId: 'cat-shopping', merchant: 'X', description: '', notes: '', tags: [] })).rejects.toThrow(/credit limit/);
    const t = await addTxn(db, card.id, rupees(5000), '2025-06-10');
    await refundTransaction(db, t.id, rupees(1000), '2025-06-12', '10:00');
    expect(accountBalances(await snapshot(db)).get(card.id)).toBe(-rupees(6000));
    await payCardBill(db, { cardId: card.id, fromAccountId: hdfc.id, amount: rupees(7000), date: '2025-06-20' });
    expect(accountBalances(await snapshot(db)).get(card.id)).toBe(rupees(1000));
  });

  it('keeps card debt out of available balance and reports card figures separately', async () => {
    const { db, cash, hdfc, sbi, card } = await setup();
    await addTxn(db, card.id, rupees(3000), '2025-06-05', { categoryId: 'cat-travel' });
    await addTxn(db, cash.id, rupees(500), '2025-06-06');
    const loan = await seedLoan(db);
    const ds = await snapshot(db);
    const d = buildDashboard(ds, 2025, 6, '2025-06-15');
    expect(d.totalAvailable).toBe(rupees(5000 + 100000 + 20000) - rupees(500)); // banks + cash only
    expect(d.cardOutstandingTotal).toBe(rupees(5000));
    expect(d.cardAvailableCreditTotal).toBe(rupees(45000));
    expect(d.cardSpend).toBe(rupees(3000));
    expect(d.totals.spending).toBe(rupees(3500));
    expect(d.cards[0]).toMatchObject({ outstanding: rupees(5000), limit: rupees(50000), utilisationPct: 10 });
    expect(d.cards[0]?.cycle).toMatch(/Statement 15 Jun 2025 · due 05 Jul 2025/);
    expect(d.balances.map((b) => b.accountId).sort()).toEqual([cash.id, hdfc.id, sbi.id].sort());
    expect(loan.id).toBeTruthy();
  });

  it('shows pending EMI totals and the spend split with/without EMI', async () => {
    const { db, hdfc } = await setup();
    const car = await seedLoan(db);
    await seedLoan(db, { name: 'Phone', principal: 120000, rateBp: 0, emiAmount: 40000, installmentCount: 3 });
    await recordPayment(db, { id: 'p1', loanId: car.id, kind: 'installment', installmentNumber: 1, amount: car.schedule[0]!.amount, date: '2025-02-05', accountId: hdfc.id }, '2025-02-06');
    await addTxn(db, hdfc.id, rupees(700), '2025-02-10');
    const ds = await snapshot(db);
    const d = buildDashboard(ds, 2025, 2, '2025-02-15');
    expect(d.pendingInstallments).toBe(11 + 3);
    expect(d.pendingContractual).toBe(car.schedule.slice(1).reduce((s, r) => s + r.amount, 0) + 120000);
    expect(d.totals.spending).toBe(car.schedule[0]!.amount + rupees(700));
    expect(d.spendingExclEmi).toBe(rupees(700));
    expect(d.totals.emiPaid).toBe(car.schedule[0]!.amount);
  });

  it('validates card fields, survives backup/restore, and passes integrity', async () => {
    const { db, card } = await setup();
    await expect(createAccount(db, { name: 'Bad', type: 'credit_card', openingBalance: 0, openingDate: '2025-01-01', allowOverdraft: false, notes: '' })).rejects.toThrow(/credit limit/);
    await expect(createAccount(db, { name: 'Bad2', type: 'credit_card', openingBalance: rupees(10), openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(100), notes: '' })).rejects.toThrow(/owed/);
    await expect(createAccount(db, { name: 'Bad3', type: 'savings', openingBalance: 0, openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(100), notes: '' })).rejects.toThrow(/Only credit cards/);
    await addTxn(db, card.id, rupees(1000), '2025-06-05');
    await updateAccount(db, { ...card, creditLimit: rupees(2500) }); // lowering the limit below what is owed is allowed...
    await expect(createTransaction(db, { type: 'expense', amount: rupees(1), date: '2025-06-06', time: '10:00', accountId: card.id, categoryId: 'cat-food', merchant: 'Y', description: '', notes: '', tags: [] })).rejects.toThrow(/credit limit/); // ...but further purchases are blocked
    const ds = await snapshot(db);
    expect(checkIntegrity(ds)).toEqual([]);
    const parsed = await parseBackup(JSON.stringify(await buildBackup(ds)));
    expect(parsed.ok).toBe(true);
    expect(parsed.dataset?.accounts.find((a) => a.id === card.id)).toMatchObject({ creditLimit: rupees(2500), statementDay: 15, dueDay: 5 });
  });

  it('computes statement/due dates across month ends', () => {
    expect(nextDayOfMonth(31, '2025-02-10')).toBe('2025-02-28');
    expect(nextDayOfMonth(5, '2025-12-20')).toBe('2026-01-05');
    expect(nextDayOfMonth(15, '2025-06-15')).toBe('2025-06-15');
  });
});
