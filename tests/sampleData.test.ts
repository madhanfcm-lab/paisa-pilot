import { MemoryDatabase } from '../src/storage/memory';
import { ensureSeed, readDataset } from '../src/storage/dataset';
import { loadSampleData, removeSampleData, hasSampleData } from '../src/services/sampleData';
import { createAccount, createTransaction } from '../src/services/ledgerService';
import { accountBalances } from '../src/domain/ledger';
import { checkIntegrity } from '../src/domain/integrity';
import { buildLedgers } from '../src/domain/history';

async function fresh() {
  const db = new MemoryDatabase();
  await ensureSeed(db);
  return db;
}

describe('sample data', () => {
  it.each(['2026-12-10', '2026-03-03', '2026-01-31', '2026-02-28'])('loads a consistent dataset on %s', async (today) => {
    const db = await fresh();
    await loadSampleData(db, today);
    const ds = await readDataset(db);
    expect(ds.accounts).toHaveLength(3);
    expect(ds.transactions.length).toBeGreaterThan(30);
    expect(ds.loans).toHaveLength(2);
    expect(ds.emiPayments.length).toBeGreaterThan(0);
    expect(ds.budgets.length).toBeGreaterThan(0);
    expect(ds.transactions.some((t) => t.type === 'lend')).toBe(true);
    expect(ds.transactions.every((t) => t.date <= today)).toBe(true);
    expect(checkIntegrity(ds).filter((i) => i.severity === 'error')).toEqual([]);
    const bal = accountBalances(ds);
    expect([...bal.values()].every((v) => Number.isFinite(v))).toBe(true);
    expect(await hasSampleData(db)).toBe(true);
  });

  it('refuses to load when the user already has accounts', async () => {
    const db = await fresh();
    await createAccount(db, { name: 'Mine', type: 'cash', openingBalance: 0, openingDate: '2026-01-01', allowOverdraft: false, notes: '' });
    await expect(loadSampleData(db, '2026-12-10')).rejects.toThrow(/empty app/);
  });

  it('removes only the sample records', async () => {
    const db = await fresh();
    await loadSampleData(db, '2026-12-10');
    const removed = await removeSampleData(db);
    expect(removed).toBeGreaterThan(40);
    const ds = await readDataset(db);
    expect(ds.accounts).toHaveLength(0);
    expect(ds.transactions).toHaveLength(0);
    expect(ds.loans).toHaveLength(0);
    expect(ds.categories.length).toBeGreaterThan(10); // seeded categories stay
  });

  it('refuses to remove if the user put their own transaction on a sample account', async () => {
    const db = await fresh();
    await loadSampleData(db, '2026-12-10');
    await createTransaction(db, { type: 'expense', amount: 5000, date: '2026-12-09', time: '10:00', accountId: 'sample-acc-bank', categoryId: 'cat-misc', merchant: 'Mine', description: 'own', notes: '', tags: [] }, { acknowledgeDuplicates: true });
    await expect(removeSampleData(db)).rejects.toThrow(/your own/);
    expect((await readDataset(db)).accounts).toHaveLength(3);
  });

  it('contains the variety the banking-style history needs: both transfer directions, refunds, card purchases and repayments, EMI payments, payment methods', async () => {
    const db = await fresh();
    await loadSampleData(db, '2026-12-10');
    const ds = await readDataset(db);
    const bank = ds.accounts.find((a) => a.id === 'sample-acc-bank')!;
    const cash = ds.accounts.find((a) => a.id === 'sample-acc-cash')!;
    const card = ds.accounts.find((a) => a.id === 'sample-acc-card')!;
    const L = buildLedgers(ds);
    const kinds = (id: string) => new Set(L.get(id)!.map((e) => (e.txn.type === 'transfer' ? (e.effect > 0 ? 'transfer-in' : 'transfer-out') : e.txn.emiPaymentId ? 'emi' : e.txn.type)));
    expect([...kinds(bank.id)]).toEqual(expect.arrayContaining(['income', 'expense', 'transfer-out', 'transfer-in', 'emi', 'lend']));
    expect([...kinds(cash.id)]).toEqual(expect.arrayContaining(['transfer-in', 'transfer-out', 'lend_return']));
    expect([...kinds(card.id)]).toEqual(expect.arrayContaining(['expense', 'refund', 'transfer-in']));
    expect(new Set(ds.transactions.map((x) => x.paymentMethod).filter(Boolean)).size).toBeGreaterThanOrEqual(4);
    expect(ds.transactions.filter((x) => x.type === 'refund').every((x) => x.id.startsWith('sample-'))).toBe(true);
    // running balances agree with the engine for every sample account
    const bal = accountBalances(ds);
    for (const a of ds.accounts) expect(L.get(a.id)!.at(-1)!.after).toBe(bal.get(a.id));
    expect(await removeSampleData(db)).toBeGreaterThan(0);
    expect((await readDataset(db)).transactions).toHaveLength(0);
  });
});
