import { accountBalances } from '../src/domain/ledger';
import { buildDashboard, totals } from '../src/domain/metrics';
import { checkIntegrity } from '../src/domain/integrity';
import { lentSummary } from '../src/domain/lent';
import { planEmiReminders, localAt } from '../src/domain/reminders';
import { buildBackup, parseBackup } from '../src/services/backup';
import { createAccount, deleteTransaction, recordLending, updateTransaction } from '../src/services/ledgerService';
import { addTxn, makeDb, rupees, seedAccounts, snapshot } from './helpers';

describe('money lent to friends', () => {
  it('reduces the account, is not spending, and repayments restore it without counting as income', async () => {
    const db = await makeDb();
    const { hdfc } = await seedAccounts(db);
    await recordLending(db, { kind: 'lend', person: 'Ravi', accountId: hdfc.id, amount: rupees(5000), date: '2025-06-01', note: 'for rent' });
    let ds = await snapshot(db);
    expect(accountBalances(ds).get(hdfc.id)).toBe(rupees(95000));
    expect(totals(ds.transactions)).toEqual({ income: 0, spending: 0, net: 0, emiPaid: 0 });
    expect(lentSummary(ds.transactions)[0]).toMatchObject({ name: 'Ravi', lent: rupees(5000), returned: 0, outstanding: rupees(5000) });
    await recordLending(db, { kind: 'lend_return', person: '  ravi ', accountId: hdfc.id, amount: rupees(2000), date: '2025-06-10' });
    ds = await snapshot(db);
    expect(accountBalances(ds).get(hdfc.id)).toBe(rupees(97000));
    expect(totals(ds.transactions).income).toBe(0);
    expect(lentSummary(ds.transactions)).toHaveLength(1); // same person despite spacing/case
    expect(lentSummary(ds.transactions)[0]?.outstanding).toBe(rupees(3000));
    const d = buildDashboard(ds, 2025, 6, '2025-06-30');
    expect(d.lentOutstanding).toBe(rupees(3000));
    expect(d.lentPeople).toBe(1);
    expect(checkIntegrity(ds)).toEqual([]);
  });

  it('enforces balance, repayment caps and name; blocks deleting a loan that has repayments', async () => {
    const db = await makeDb();
    const { cash, hdfc } = await seedAccounts(db);
    await expect(recordLending(db, { kind: 'lend', person: 'Ravi', accountId: cash.id, amount: rupees(9000), date: '2025-06-01' })).rejects.toThrow(/Insufficient balance/);
    await expect(recordLending(db, { kind: 'lend', person: '  ', accountId: hdfc.id, amount: rupees(10), date: '2025-06-01' })).rejects.toThrow(/name/);
    const lend = await recordLending(db, { kind: 'lend', person: 'Asha', accountId: hdfc.id, amount: rupees(1000), date: '2025-06-01' });
    await expect(recordLending(db, { kind: 'lend_return', person: 'Asha', accountId: hdfc.id, amount: rupees(1500), date: '2025-06-02' })).rejects.toThrow(/only owes you/);
    await expect(recordLending(db, { kind: 'lend_return', person: 'Nobody', accountId: hdfc.id, amount: rupees(1), date: '2025-06-02' })).rejects.toThrow(/does not owe/);
    await recordLending(db, { kind: 'lend_return', person: 'Asha', accountId: hdfc.id, amount: rupees(400), date: '2025-06-03' });
    await expect(deleteTransaction(db, lend.id)).rejects.toThrow(/returned more than was lent/);
    await expect(updateTransaction(db, { ...lend, amount: rupees(1) })).rejects.toThrow(/Money lent screen/);
  });

  it('lending is excluded from spending reports but visible in the transaction list; survives backup', async () => {
    const db = await makeDb();
    const { hdfc } = await seedAccounts(db);
    await addTxn(db, hdfc.id, rupees(200), '2025-06-02');
    await recordLending(db, { kind: 'lend', person: 'Ravi', accountId: hdfc.id, amount: rupees(5000), date: '2025-06-03' });
    const ds = await snapshot(db);
    expect(buildDashboard(ds, 2025, 6, '2025-06-30').totals.spending).toBe(rupees(200));
    const parsed = await parseBackup(JSON.stringify(await buildBackup(ds)));
    expect(parsed.ok).toBe(true);
    expect(lentSummary(parsed.dataset!.transactions)[0]?.outstanding).toBe(rupees(5000));
  });

  it('lets lending be undone by deleting an entry with no repayments', async () => {
    const db = await makeDb();
    const { hdfc } = await seedAccounts(db);
    const t = await recordLending(db, { kind: 'lend', person: 'Ravi', accountId: hdfc.id, amount: rupees(100), date: '2025-06-03' });
    await deleteTransaction(db, t.id);
    expect(accountBalances(await snapshot(db)).get(hdfc.id)).toBe(rupees(100000));
  });
});

describe('credit card bill reminders', () => {
  it('reminds the day before the due day only while something is owed', async () => {
    const db = await makeDb();
    await seedAccounts(db);
    const card = await createAccount(db, { name: 'Axis', type: 'credit_card', openingBalance: 0, openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(50000), dueDay: 20, statementDay: 1, notes: '' });
    const now = new Date(2025, 5, 10, 8, 0);
    expect(planEmiReminders(await snapshot(db), now, '2025-06-10')).toEqual([]); // nothing owed
    await addTxn(db, card.id, rupees(3000), '2025-06-05');
    const plan = planEmiReminders(await snapshot(db), now, '2025-06-10');
    expect(plan).toHaveLength(1);
    expect(plan[0]!.at).toEqual(localAt('2025-06-19', '09:00'));
    expect(plan[0]!.title).toMatch(/Credit card bill due on 20 Jun 2025: Axis/);
    expect(plan[0]!.loanId).toBe('cards');
  });
});
