import { DENOMINATIONS, countTotal, flowBetween, groupBalances, parseCount, transferKindOf, TRANSFER_TAG } from '../src/domain/cash';
import { accountBalances } from '../src/domain/ledger';
import { buildLedgers } from '../src/domain/history';
import { buildDashboard } from '../src/domain/metrics';
import { createAccount, createTransaction } from '../src/services/ledgerService';
import { makeDb, rupees, snapshot } from './helpers';

async function world() {
  const db = await makeDb();
  const bank = await createAccount(db, { name: 'HDFC Savings', type: 'savings', openingBalance: rupees(50000), openingDate: '2025-01-01', allowOverdraft: false, notes: '' });
  const home = await createAccount(db, { name: 'Cash at home', type: 'cash', openingBalance: rupees(2000), openingDate: '2025-01-01', allowOverdraft: false, notes: '' });
  const office = await createAccount(db, { name: 'Office cash', type: 'cash', openingBalance: rupees(500), openingDate: '2025-01-01', allowOverdraft: false, notes: '' });
  const wallet = await createAccount(db, { name: 'Paytm wallet', type: 'wallet', openingBalance: rupees(300), openingDate: '2025-01-01', allowOverdraft: false, notes: '' });
  const card = await createAccount(db, { name: 'Visa', type: 'credit_card', openingBalance: rupees(-1500), openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(50000), notes: '' });
  return { db, bank, home, office, wallet, card };
}
const base = { time: '10:00', merchant: '', description: '', notes: '', tags: [] as string[] };

describe('denomination counter', () => {
  it('adds up notes and coins exactly, in paise', () => {
    expect(countTotal({ n500: 3, n200: 1, n100: 2, n50: 1, n20: 2, n10: 1, c10: 3, c5: 2, c2: 1, c1: 4 })).toBe(rupees(1500 + 200 + 200 + 50 + 40 + 10 + 30 + 10 + 2 + 4));
    expect(countTotal({})).toBe(0);
  });
  it('treats a note 20 and a coin 20 as different rows', () => {
    expect(countTotal({ n20: 1, c20: 1 })).toBe(rupees(40));
    expect(new Set(DENOMINATIONS.map((d) => d.id)).size).toBe(DENOMINATIONS.length);
  });
  it('ignores negative, fractional and non-numeric counts', () => {
    expect(countTotal({ n500: -2, n200: 1.5, n100: Number.NaN, n50: 2 })).toBe(rupees(100));
  });
  it('parses what a person types: blank is 0, only whole numbers are valid', () => {
    expect(parseCount('')).toBe(0);
    expect(parseCount(' 12 ')).toBe(12);
    for (const bad of ['1.5', '-3', 'abc', '1e3', '9999999']) expect(parseCount(bad)).toBeNaN();
  });
});

describe('cash, bank, wallets and card debt stay separate', () => {
  it('groups balances once each; card debt is never added to cash or bank', async () => {
    const { db, bank, home, office } = await world();
    const ds = await snapshot(db);
    const g = groupBalances(ds.accounts, accountBalances(ds));
    expect(g).toMatchObject({ cash: rupees(2500), wallets: rupees(300), bank: rupees(50000), cardDebt: rupees(1500) });
    expect(g.cashAccounts.map((a) => a.id).sort()).toEqual([home.id, office.id].sort());
    expect(bank.type).toBe('savings');
    const d = buildDashboard(ds, 2025, 6, '2025-06-15');
    expect(d.totalAvailable).toBe(g.cash + g.wallets + g.bank); // card debt excluded from available money
  });
  it('archived accounts drop out of every group', async () => {
    const { db, home } = await world();
    const ds = await snapshot(db);
    const g = groupBalances(ds.accounts.map((a) => (a.id === home.id ? { ...a, archived: true } : a)), accountBalances(ds));
    expect(g.cash).toBe(rupees(500));
  });
});

describe('ATM withdrawals and cash deposits are transfers, not income or expense', () => {
  it('moves money between accounts without changing total money, income or spending', async () => {
    const { db, bank, home } = await world();
    const before = await snapshot(db);
    const totalBefore = [...accountBalances(before).values()].reduce((s, b) => s + b, 0);
    const dBefore = buildDashboard(before, 2025, 6, '2025-06-30');
    await createTransaction(db, { type: 'transfer', amount: rupees(5000), date: '2025-06-10', accountId: bank.id, toAccountId: home.id, ...base, description: 'ATM withdrawal', tags: [TRANSFER_TAG.atm] });
    await createTransaction(db, { type: 'transfer', amount: rupees(1200), date: '2025-06-12', accountId: home.id, toAccountId: bank.id, ...base, description: 'Cash deposit', tags: [TRANSFER_TAG.deposit] });
    const after = await snapshot(db);
    const bal = accountBalances(after);
    expect(bal.get(bank.id)).toBe(rupees(50000 - 5000 + 1200));
    expect(bal.get(home.id)).toBe(rupees(2000 + 5000 - 1200));
    expect([...bal.values()].reduce((s, b) => s + b, 0)).toBe(totalBefore);
    const d = buildDashboard(after, 2025, 6, '2025-06-30');
    expect(d.totals.income).toBe(dBefore.totals.income);
    expect(d.totals.spending).toBe(dBefore.totals.spending);
    expect(d.totalAvailable).toBe(dBefore.totalAvailable);
  });
  it('recognises the purpose from tags and reports cash in and out per account', async () => {
    const { db, bank, home } = await world();
    await createTransaction(db, { type: 'transfer', amount: rupees(3000), date: '2025-06-10', accountId: bank.id, toAccountId: home.id, ...base, tags: [TRANSFER_TAG.atm] });
    const stored = (await snapshot(db)).transactions[0]!;
    expect(transferKindOf(stored.tags)).toBe('atm');
    expect(transferKindOf([TRANSFER_TAG.deposit])).toBe('deposit');
    expect(transferKindOf(['x'])).toBeNull();
    await createTransaction(db, { type: 'expense', amount: rupees(250), date: '2025-06-11', accountId: home.id, categoryId: 'cat-food', paymentMethod: 'cash', ...base });
    const ds = await snapshot(db);
    const ledgers = buildLedgers(ds);
    expect(flowBetween(ledgers, [home.id], '2025-06-01', '2025-06-30')).toEqual({ received: rupees(3000), spent: rupees(250) });
    expect(flowBetween(ledgers, [home.id], '2025-07-01', '2025-07-31')).toEqual({ received: 0, spent: 0 });
  });
  it('cannot withdraw more than the bank holds (no overdraft) and nothing is recorded', async () => {
    const { db, bank, home } = await world();
    await expect(createTransaction(db, { type: 'transfer', amount: rupees(60000), date: '2025-06-10', accountId: bank.id, toAccountId: home.id, ...base })).rejects.toThrow();
    expect((await snapshot(db)).transactions).toHaveLength(0);
  });
});

describe('adjustments', () => {
  it('a cash count shortfall posts one dated adjustment that makes the balance equal the count, and is not spending', async () => {
    const { db, home } = await world();
    const counted = countTotal({ n500: 3 }); // ₹1,500 counted, ₹2,000 recorded
    const ds0 = await snapshot(db);
    const diff = counted - (accountBalances(ds0).get(home.id) ?? 0);
    expect(diff).toBe(rupees(-500));
    await createTransaction(db, { type: 'adjustment', direction: 'out', amount: Math.abs(diff), date: '2025-06-15', accountId: home.id, ...base, description: 'Reconciliation adjustment: Lost or misplaced', tags: ['reconciliation', 'cash-count'] });
    const ds = await snapshot(db);
    expect(accountBalances(ds).get(home.id)).toBe(counted);
    expect(buildDashboard(ds, 2025, 6, '2025-06-30').totals.spending).toBe(0);
  });
});
