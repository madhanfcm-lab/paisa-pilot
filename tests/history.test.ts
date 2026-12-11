import { accountBalances } from '../src/domain/ledger';
import { accountLedger, balanceAt, buildLedgers, compareChrono, emptyQuery, entriesByTxn, groupByDate, makeContext, presetRange, runQuery, clearFilter, activeFilterKeys, dateHeading } from '../src/domain/history';
import type { TxnQuery } from '../src/domain/history';
import { cardSummary, prevDayOfMonth } from '../src/domain/cards';
import { buildStatement, statementToCsv } from '../src/domain/statement';
import { statementToPdf } from '../src/services/statementPdf';
import { createAccount, createTransaction, deleteTransaction, payCardBill, recordLending, refundTransaction, updateTransaction } from '../src/services/ledgerService';
import { recordPayment } from '../src/services/emiService';
import { addTxn, makeDb, rupees, seedAccounts, seedLoan, snapshot } from './helpers';

async function world() {
  const db = await makeDb();
  const { cash, hdfc, sbi } = await seedAccounts(db);
  const card = await createAccount(db, { name: 'Visa Card', type: 'credit_card', openingBalance: 0, openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(50000), statementDay: 15, dueDay: 5, notes: '' });
  return { db, cash, hdfc, sbi, card };
}
const names = (ds: Awaited<ReturnType<typeof snapshot>>) => ({
  account: (id?: string) => ds.accounts.find((a) => a.id === id)?.name ?? '',
  category: (id?: string) => ds.categories.find((c) => c.id === id)?.name ?? '',
});

describe('account ledger and running balances', () => {
  it('final running balance equals the domain engine balance for every account (incl. transfers, refunds, lending)', async () => {
    const { db, cash, hdfc, sbi, card } = await world();
    await createTransaction(db, { type: 'income', amount: rupees(50000), date: '2025-02-01', time: '09:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: 'Acme', description: '', notes: '', tags: [] });
    const e = await addTxn(db, hdfc.id, rupees(1200), '2025-02-03');
    await refundTransaction(db, e.id, rupees(200), '2025-02-05', '10:00');
    await createTransaction(db, { type: 'transfer', amount: rupees(4000), date: '2025-02-06', time: '10:00', accountId: hdfc.id, toAccountId: cash.id, merchant: '', description: 'ATM', notes: '', tags: [] });
    await createTransaction(db, { type: 'adjustment', amount: rupees(50), direction: 'out', date: '2025-02-07', time: '10:00', accountId: cash.id, merchant: '', description: 'fix', notes: '', tags: [] });
    await recordLending(db, { kind: 'lend', person: 'Ravi', accountId: sbi.id, amount: rupees(3000), date: '2025-02-08' });
    await addTxn(db, card.id, rupees(7000), '2025-02-09');
    await payCardBill(db, { cardId: card.id, fromAccountId: hdfc.id, amount: rupees(3000), date: '2025-02-20' });
    const ds = await snapshot(db);
    const bal = accountBalances(ds);
    const ledgers = buildLedgers(ds);
    for (const a of ds.accounts) {
      const l = ledgers.get(a.id)!;
      expect(l.length ? l[l.length - 1]!.after : a.openingBalance).toBe(bal.get(a.id));
      // chain is continuous: each row starts where the previous ended, and the first starts at the opening balance
      l.forEach((row, i) => expect(row.before).toBe(i === 0 ? a.openingBalance : l[i - 1]!.after));
      expect(accountLedger(a, ds.transactions)).toEqual(l);
    }
  });

  it('transfers show direction and counterparty on both accounts', async () => {
    const { db, cash, hdfc } = await world();
    await createTransaction(db, { type: 'transfer', amount: rupees(1000), date: '2025-03-01', time: '10:00', accountId: hdfc.id, toAccountId: cash.id, merchant: '', description: '', notes: '', tags: [] });
    const ds = await snapshot(db);
    const L = buildLedgers(ds);
    const out = L.get(hdfc.id)![0]!;
    const inn = L.get(cash.id)![0]!;
    expect(out.effect).toBe(-rupees(1000));
    expect(out.counterAccountId).toBe(cash.id);
    expect(inn.effect).toBe(rupees(1000));
    expect(inn.counterAccountId).toBe(hdfc.id);
    expect(entriesByTxn(L).get(out.txn.id)).toHaveLength(2);
  });

  it('same-day transactions have a deterministic order (time, then creation, then id) regardless of input order', async () => {
    const { db, hdfc } = await world();
    await addTxn(db, hdfc.id, rupees(100), '2025-04-01', { time: '09:00', description: 'a' });
    await addTxn(db, hdfc.id, rupees(200), '2025-04-01', { time: '09:00', description: 'b' });
    await addTxn(db, hdfc.id, rupees(300), '2025-04-01', { time: '08:00', description: 'c' });
    const ds = await snapshot(db);
    const a = accountLedger(ds.accounts.find((x) => x.id === hdfc.id)!, ds.transactions);
    const b = accountLedger(ds.accounts.find((x) => x.id === hdfc.id)!, [...ds.transactions].reverse());
    expect(a.map((e) => e.txn.id)).toEqual(b.map((e) => e.txn.id));
    expect(a[0]!.txn.time).toBe('08:00');
    expect([...ds.transactions].sort(compareChrono).map((t) => t.id)).toEqual([...ds.transactions].reverse().sort(compareChrono).map((t) => t.id));
  });

  it('a backdated transaction changes the running balance of every later row (not earlier ones)', async () => {
    const { db, hdfc } = await world();
    await addTxn(db, hdfc.id, rupees(1000), '2025-05-10', { description: 'later' });
    const before = buildLedgers(await snapshot(db)).get(hdfc.id)![0]!;
    expect(before.before).toBe(rupees(100000));
    await addTxn(db, hdfc.id, rupees(5000), '2025-05-01', { description: 'backdated' });
    const l = buildLedgers(await snapshot(db)).get(hdfc.id)!;
    expect(l.map((e) => e.txn.description)).toEqual(['backdated', 'later']);
    expect(l[0]!.after).toBe(rupees(95000));
    expect(l[1]!.before).toBe(rupees(95000));
    expect(l[1]!.after).toBe(rupees(94000));
  });

  it('editing and deleting a transaction updates all following balances', async () => {
    const { db, hdfc } = await world();
    const t1 = await addTxn(db, hdfc.id, rupees(1000), '2025-05-01');
    await addTxn(db, hdfc.id, rupees(500), '2025-05-02');
    await updateTransaction(db, { ...t1, amount: rupees(2500) });
    let l = buildLedgers(await snapshot(db)).get(hdfc.id)!;
    expect(l.map((e) => e.after)).toEqual([rupees(97500), rupees(97000)]);
    await deleteTransaction(db, t1.id);
    l = buildLedgers(await snapshot(db)).get(hdfc.id)!;
    expect(l.map((e) => e.after)).toEqual([rupees(99500)]);
  });

  it('balanceAt returns the opening balance before any activity and the end-of-day balance after', async () => {
    const { db, hdfc } = await world();
    await addTxn(db, hdfc.id, rupees(1000), '2025-05-10');
    await addTxn(db, hdfc.id, rupees(500), '2025-05-10', { time: '18:00' });
    const ds = await snapshot(db);
    const a = ds.accounts.find((x) => x.id === hdfc.id)!;
    const l = buildLedgers(ds).get(hdfc.id)!;
    expect(balanceAt(a, l, '2025-05-09')).toBe(rupees(100000));
    expect(balanceAt(a, l, '2025-05-10')).toBe(rupees(98500));
    expect(balanceAt(a, l, '2030-01-01')).toBe(rupees(98500));
  });
});

describe('queries keep real historical balances', () => {
  async function busy() {
    const w = await world();
    for (let i = 1; i <= 30; i++) {
      await addTxn(w.db, w.hdfc.id, rupees(100 + i), `2025-06-${String(i).padStart(2, '0')}`, { merchant: i % 2 ? 'Swiggy' : 'Uber', categoryId: i % 2 ? 'cat-food' : 'cat-transport', tags: i % 5 === 0 ? ['trip'] : [], paymentMethod: i % 3 === 0 ? 'upi' : 'debit_card', description: `item ${i}` });
    }
    return w;
  }
  const today = '2025-06-30';

  it('filtered rows show the balance of the full account, not a balance recomputed from the filtered subset', async () => {
    const { db, hdfc } = await busy();
    const ds = await snapshot(db);
    const ledgers = buildLedgers(ds);
    const full = ledgers.get(hdfc.id)!;
    const q: TxnQuery = { ...emptyQuery(), merchant: 'swiggy', sort: 'date-asc' };
    const res = runQuery(ds, ledgers, q, makeContext(ds), today, hdfc.id);
    expect(res.count).toBe(15);
    for (const r of res.rows) {
      const real = full.find((e) => e.txn.id === r.txn.id)!;
      expect(r.before).toBe(real.before);
      expect(r.after).toBe(real.after);
    }
    // the first filtered row (1 June) comes after no other spend, but the 3rd (5 June) already includes the skipped Uber rows
    expect(res.rows[0]!.before).toBe(rupees(100000));
    expect(res.rows[1]!.before).toBe(rupees(100000) - rupees(101) - rupees(102));
  });

  it('running balance is independent of sorting, search and "pagination" (slicing)', async () => {
    const { db, hdfc } = await busy();
    const ds = await snapshot(db);
    const ledgers = buildLedgers(ds);
    const ctx = makeContext(ds);
    const asc = runQuery(ds, ledgers, { ...emptyQuery(), sort: 'date-asc' }, ctx, today, hdfc.id);
    const desc = runQuery(ds, ledgers, { ...emptyQuery(), sort: 'date-desc' }, ctx, today, hdfc.id);
    const amt = runQuery(ds, ledgers, { ...emptyQuery(), sort: 'amount-desc', search: 'item' }, ctx, today, hdfc.id);
    const byId = (rs: typeof asc.rows) => new Map(rs.map((r) => [r.txn.id, r.after]));
    const a = byId(asc.rows);
    for (const [id, after] of byId(desc.rows)) expect(a.get(id)).toBe(after);
    for (const [id, after] of byId(amt.rows.slice(5, 9))) expect(a.get(id)).toBe(after);
    expect(amt.rows[0]!.txn.amount).toBe(rupees(130));
    expect(desc.rows[0]!.txn.date).toBe('2025-06-30');
  });

  it('combines facets with AND, values inside a facet with OR, and search with both', async () => {
    const { db, hdfc } = await busy();
    const ds = await snapshot(db);
    const L = buildLedgers(ds);
    const ctx = makeContext(ds);
    const run = (q: Partial<TxnQuery>) => runQuery(ds, L, { ...emptyQuery(), ...q }, ctx, today, hdfc.id);
    expect(run({ categoryIds: ['cat-food'] }).count).toBe(15);
    expect(run({ categoryIds: ['cat-food', 'cat-transport'] }).count).toBe(30);
    expect(run({ categoryIds: ['cat-food'], paymentMethods: ['upi'] }).count).toBe(5); // odd days that are multiples of 3: 3,9,15,21,27
    expect(run({ tags: ['trip'] }).count).toBe(6);
    expect(run({ tags: ['trip'], search: 'uber' }).count).toBe(3); // 10, 20, 30
    expect(run({ minAmount: rupees(125), maxAmount: rupees(128) }).count).toBe(4);
    expect(run({ receipt: 'with' }).count).toBe(0);
    expect(run({ receipt: 'without' }).count).toBe(30);
    expect(run({ search: '115' }).count).toBe(1); // exact amount ₹115
    expect(run({ search: '₹1,15' }).count).toBe(1); // rupee sign and commas are ignored, so this is the amount 115
    expect(run({ search: '1,150' }).count).toBe(0);
    expect(run({ search: 'hdfc savings' }).count).toBe(30); // account name
    expect(run({ search: 'food' }).count).toBe(15); // category name
    expect(run({ search: 'swiggy upi' }).count).toBe(5);
    expect(run({ search: 'nothing-like-this' }).count).toBe(0);
  });

  it('date presets resolve correctly', () => {
    const t = '2025-03-15';
    const r = (datePreset: TxnQuery['datePreset'], extra: Partial<TxnQuery> = {}) => presetRange({ datePreset, from: extra.from, to: extra.to }, t);
    expect(r('all')).toEqual({});
    expect(r('today')).toEqual({ from: t, to: t });
    expect(r('yesterday')).toEqual({ from: '2025-03-14', to: '2025-03-14' });
    expect(r('last7')).toEqual({ from: '2025-03-09', to: t });
    expect(r('last30')).toEqual({ from: '2025-02-14', to: t });
    expect(r('thisMonth')).toEqual({ from: '2025-03-01', to: '2025-03-31' });
    expect(r('lastMonth')).toEqual({ from: '2025-02-01', to: '2025-02-28' });
    expect(r('last3Months')).toEqual({ from: '2024-12-15', to: t });
    expect(r('last6Months')).toEqual({ from: '2024-09-15', to: t });
    expect(r('thisYear')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(r('prevYear')).toEqual({ from: '2024-01-01', to: '2024-12-31' });
    expect(r('custom', { from: '2025-01-05', to: '2025-01-09' })).toEqual({ from: '2025-01-05', to: '2025-01-09' });
    expect(presetRange({ datePreset: 'lastMonth' }, '2025-01-10')).toEqual({ from: '2024-12-01', to: '2024-12-31' });
    expect(presetRange({ datePreset: 'last3Months' }, '2025-05-31')).toEqual({ from: '2025-02-28', to: '2025-05-31' });
  });

  it('totals count money in/out for the scope; a transfer between two selected accounts is neither', async () => {
    const { db, cash, hdfc, sbi } = await world();
    await createTransaction(db, { type: 'income', amount: rupees(1000), date: '2025-07-01', time: '09:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: 'A', description: '', notes: '', tags: [] });
    await addTxn(db, hdfc.id, rupees(300), '2025-07-02');
    await createTransaction(db, { type: 'transfer', amount: rupees(500), date: '2025-07-03', time: '09:00', accountId: hdfc.id, toAccountId: cash.id, merchant: '', description: '', notes: '', tags: [] });
    await createTransaction(db, { type: 'transfer', amount: rupees(200), date: '2025-07-04', time: '09:00', accountId: sbi.id, toAccountId: hdfc.id, merchant: '', description: '', notes: '', tags: [] });
    const ds = await snapshot(db);
    const L = buildLedgers(ds);
    const ctx = makeContext(ds);
    const one = runQuery(ds, L, emptyQuery(), ctx, '2025-07-31', hdfc.id);
    expect(one.incoming).toBe(rupees(1000) + rupees(200));
    expect(one.outgoing).toBe(rupees(300) + rupees(500));
    const two = runQuery(ds, L, { ...emptyQuery(), accountIds: [hdfc.id, cash.id] }, ctx, '2025-07-31');
    expect(two.incoming).toBe(rupees(1000) + rupees(200)); // 500 moved hdfc->cash is internal
    expect(two.outgoing).toBe(rupees(300));
    expect(two.rows.every((r) => r.before === undefined)).toBe(true); // no single account, so no running balance
    const all = runQuery(ds, L, emptyQuery(), ctx, '2025-07-31');
    expect(all.incoming).toBe(rupees(1000));
    expect(all.outgoing).toBe(rupees(300));
  });

  it('filter chips: active keys and individual removal', () => {
    const q: TxnQuery = { ...emptyQuery(), search: 'x', datePreset: 'last7', types: ['expense'], minAmount: 100 };
    expect(activeFilterKeys(q, false)).toEqual(['search', 'date', 'types', 'amount']);
    expect(activeFilterKeys({ ...q, accountIds: ['a'] }, true)).toEqual(['search', 'date', 'types', 'amount']); // fixed account is not a removable filter
    const c = clearFilter(clearFilter(q, 'amount'), 'date');
    expect(activeFilterKeys(c, false)).toEqual(['search', 'types']);
  });

  it('groups consecutive rows by date and labels Today / Yesterday', async () => {
    const { db, hdfc } = await busy();
    const ds = await snapshot(db);
    const res = runQuery(ds, buildLedgers(ds), emptyQuery(), makeContext(ds), today, hdfc.id);
    const g = groupByDate(res.rows);
    expect(g).toHaveLength(30);
    expect(g[0]!.date).toBe('2025-06-30');
    expect(dateHeading('2025-06-30', today)).toBe('Today');
    expect(dateHeading('2025-06-29', today)).toBe('Yesterday');
    expect(dateHeading('2025-06-10', today)).toMatch(/^Tue,? 10 Jun$/); // same year: no year
    expect(dateHeading('2024-06-10', today)).toMatch(/10 Jun.*2024/);
  });
});

describe('credit card summary', () => {
  it('computes statement balance, unbilled spend, dues and utilisation without treating card debt as cash', async () => {
    const { db, hdfc, card } = await world();
    await addTxn(db, card.id, rupees(4000), '2025-06-02'); // before the 15 Jun statement
    await addTxn(db, card.id, rupees(1000), '2025-06-10');
    await addTxn(db, card.id, rupees(700), '2025-06-20'); // unbilled
    await payCardBill(db, { cardId: card.id, fromAccountId: hdfc.id, amount: rupees(2000), date: '2025-06-22' });
    const ds = await snapshot(db);
    const a = ds.accounts.find((x) => x.id === card.id)!;
    const L = buildLedgers(ds).get(card.id)!;
    expect(prevDayOfMonth(15, '2025-06-25')).toBe('2025-06-15');
    expect(prevDayOfMonth(15, '2025-06-10')).toBe('2025-05-15');
    const s = cardSummary(a, L, '2025-06-25');
    expect(s.statementDate).toBe('2025-06-15');
    expect(s.statementBalance).toBe(rupees(5000));
    expect(s.paidSinceStatement).toBe(rupees(2000));
    expect(s.statementDue).toBe(rupees(3000));
    expect(s.outstanding).toBe(rupees(3700));
    expect(s.unbilled).toBe(rupees(700));
    expect(s.availableCredit).toBe(rupees(46300));
    expect(s.utilisationPct).toBe(7);
    expect(s.dueDate).toBe('2025-07-05');
    expect(s.minimumDue).toBe(rupees(200)); // 5% of 3000 = 150 -> floor 200
    expect(accountBalances(ds).get(card.id)).toBe(-rupees(3700));
  });

  it('works for a card without a statement day, and a card in credit', async () => {
    const { db, hdfc } = await world();
    const c2 = await createAccount(db, { name: 'Plain card', type: 'credit_card', openingBalance: 0, openingDate: '2025-01-01', allowOverdraft: false, creditLimit: rupees(10000), notes: '' });
    await payCardBill(db, { cardId: c2.id, fromAccountId: hdfc.id, amount: rupees(500), date: '2025-02-01' });
    const ds = await snapshot(db);
    const s = cardSummary(ds.accounts.find((x) => x.id === c2.id)!, buildLedgers(ds).get(c2.id)!, '2025-02-10');
    expect(s.statementDate).toBeNull();
    expect(s.creditBalance).toBe(rupees(500));
    expect(s.outstanding).toBe(0);
  });
});

describe('statements', () => {
  async function stmtWorld() {
    const w = await world();
    await createTransaction(w.db, { type: 'income', amount: rupees(50000), date: '2025-02-01', time: '09:00', accountId: w.hdfc.id, categoryId: 'cat-salary', merchant: 'Acme', description: 'Salary', notes: '', tags: [], reference: 'REF1' });
    await addTxn(w.db, w.hdfc.id, rupees(1200), '2025-02-10', { merchant: '=Big Store', description: 'Quoted "x"' });
    await createTransaction(w.db, { type: 'transfer', amount: rupees(4000), date: '2025-03-02', time: '10:00', accountId: w.hdfc.id, toAccountId: w.cash.id, merchant: '', description: 'ATM', notes: '', tags: [] });
    await addTxn(w.db, w.hdfc.id, rupees(800), '2025-03-05');
    await addTxn(w.db, w.card.id, rupees(2500), '2025-03-06');
    await payCardBill(w.db, { cardId: w.card.id, fromAccountId: w.hdfc.id, amount: rupees(1000), date: '2025-03-20' });
    return w;
  }

  it('opening + credits - debits = closing for all, monthly, yearly and custom periods', async () => {
    const { db, hdfc } = await stmtWorld();
    const ds = await snapshot(db);
    const a = ds.accounts.find((x) => x.id === hdfc.id)!;
    const L = buildLedgers(ds).get(hdfc.id)!;
    for (const r of [{}, { from: '2025-03-01', to: '2025-03-31' }, { from: '2025-01-01', to: '2025-12-31' }, { from: '2025-02-05', to: '2025-03-02' }, { from: '2026-01-01', to: '2026-12-31' }]) {
      const s = buildStatement(a, L, r, names(ds));
      expect(s.opening + s.totalCredits - s.totalDebits).toBe(s.closing);
      if (s.rows.length) expect(s.rows[s.rows.length - 1]!.balance).toBe(s.closing);
    }
    const march = buildStatement(a, L, { from: '2025-03-01', to: '2025-03-31' }, names(ds));
    expect(march.opening).toBe(rupees(100000) + rupees(50000) - rupees(1200)); // balance at end of 28 Feb
    expect(march.rows.map((r) => r.description)).toEqual(['Transfer to Wallet – ATM', 'Cafe – Lunch', 'Transfer to Visa Card – Credit card bill payment – Visa Card']);
    const all = buildStatement(a, L, {}, names(ds));
    expect(all.opening).toBe(rupees(100000));
    expect(all.closing).toBe(accountBalancesOf(ds, hdfc.id));
    const future = buildStatement(a, L, { from: '2026-01-01', to: '2026-12-31' }, names(ds));
    expect(future.rows).toHaveLength(0);
    expect(future.opening).toBe(future.closing);
  });

  it('credit card statements show the amount owed, with purchases as debits and payments as credits', async () => {
    const { db, card } = await stmtWorld();
    const ds = await snapshot(db);
    const a = ds.accounts.find((x) => x.id === card.id)!;
    const s = buildStatement(a, buildLedgers(ds).get(card.id)!, {}, names(ds));
    expect(s.balanceLabel).toBe('Outstanding');
    expect(s.opening).toBe(0);
    expect(s.totalDebits).toBe(rupees(2500));
    expect(s.totalCredits).toBe(rupees(1000));
    expect(s.closing).toBe(rupees(1500));
    expect(s.rows.map((r) => r.balance)).toEqual([rupees(2500), rupees(1500)]);
  });

  it('CSV has the summary block, one row per transaction, and neutralises formulas / quotes', async () => {
    const { db, hdfc } = await stmtWorld();
    const ds = await snapshot(db);
    const a = ds.accounts.find((x) => x.id === hdfc.id)!;
    const csv = statementToCsv(buildStatement(a, buildLedgers(ds).get(hdfc.id)!, { from: '2025-02-01', to: '2025-02-28' }, names(ds)));
    expect(csv).toContain('not an official bank statement');
    expect(csv).toContain('Date,Time,Description,Category,Reference,Credit,Debit,Balance');
    expect(csv).toContain('2025-02-01,09:00,Acme – Salary,Salary,REF1,50000,,150000');
    expect(csv).toContain(`"'=Big Store – Quoted ""x"""`); // a cell starting with = gets a leading apostrophe; quotes are doubled
  });

  it('PDF is a structurally valid multi-page document with correct xref offsets', async () => {
    const { db, hdfc } = await world();
    for (let i = 0; i < 160; i++) await addTxn(db, hdfc.id, rupees(10 + i), `2025-03-${String((i % 28) + 1).padStart(2, '0')}`, { description: `Entry number ${i} with a fairly long description (paren) \\ slash ₹ ünï` });
    const ds = await snapshot(db);
    const a = ds.accounts.find((x) => x.id === hdfc.id)!;
    const st = buildStatement(a, buildLedgers(ds).get(hdfc.id)!, {}, names(ds));
    const bytes = statementToPdf(st, '2025-04-01');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const pages = (text.match(/\/Type \/Page /g) ?? []).length;
    expect(pages).toBeGreaterThan(2);
    expect(text).toContain(`/Count ${pages}`);
    expect(text).toContain('Page 1 of ' + pages);
    expect(text).toContain('not an official bank-issued statement');
    // every xref offset points at "<n> 0 obj"
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1]);
    const lines = text.slice(xrefAt).split('\n');
    const count = Number(lines[1]!.split(' ')[1]);
    for (let n = 1; n < count; n++) {
      const off = Number(lines[2 + n]!.slice(0, 10));
      expect(text.slice(off, off + `${n} 0 obj`.length)).toBe(`${n} 0 obj`);
    }
    // stream /Length values are exact
    for (const m of text.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
      const start = m.index! + m[0].length;
      expect(text.slice(start + Number(m[1]), start + Number(m[1]) + 10)).toBe('\nendstream');
    }
    // empty statement still renders
    const empty = statementToPdf(buildStatement(a, [], {}, names(ds)), '2025-04-01');
    expect(new TextDecoder('latin1').decode(empty)).toContain('No transactions in this period.');
  });
});

function accountBalancesOf(ds: Awaited<ReturnType<typeof snapshot>>, id: string) {
  return accountBalances(ds).get(id);
}

describe('EMI payments appear in the account history with their loan link', () => {
  it('EMI and extra-principal payments are ordinary debits on the paying account', async () => {
    const { db, hdfc } = await world();
    const loan = await seedLoan(db);
    await recordPayment(db, { id: 'pay-1', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: loan.schedule[0]!.amount, date: '2025-02-05', accountId: hdfc.id }, '2025-03-01');
    await recordPayment(db, { id: 'pay-2', loanId: loan.id, kind: 'prepayment', amount: rupees(5000), date: '2025-02-20', accountId: hdfc.id }, '2025-03-01');
    const ds = await snapshot(db);
    const rows = runQuery(ds, buildLedgers(ds), { ...emptyQuery(), flags: ['emi'], sort: 'date-asc' }, makeContext(ds), '2025-03-01', hdfc.id).rows;
    expect(rows).toHaveLength(2);
    expect(rows[0]!.effect).toBe(-loan.schedule[0]!.amount);
    expect(rows[1]!.txn.linkedEmiId).toBe(loan.id);
    expect(rows[1]!.after).toBe(rupees(100000) - loan.schedule[0]!.amount - rupees(5000));
  });
});

describe('scale', () => {
  it('builds ledgers, queries and a statement for 6,000 transactions quickly and keeps balances consistent', async () => {
    const { hdfc, cash } = await seedAccounts(await makeDb());
    const mk = (i: number) => ({
      id: `t${String(i).padStart(5, '0')}`, type: (i % 7 === 0 ? 'income' : i % 11 === 0 ? 'transfer' : 'expense') as 'income' | 'transfer' | 'expense', amount: 100 + (i % 500), date: `2025-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      time: `${String(i % 24).padStart(2, '0')}:00`, accountId: i % 2 ? hdfc.id : cash.id, toAccountId: i % 11 === 0 ? (i % 2 ? cash.id : hdfc.id) : undefined, categoryId: 'cat-food', merchant: `M${i % 40}`, description: '', notes: '', tags: [],
      createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
    });
    const ds = { accounts: [hdfc, cash], categories: [], transactions: Array.from({ length: 6000 }, (_, i) => mk(i)) };
    const t0 = performance.now();
    const L = buildLedgers(ds);
    const res = runQuery(ds, L, { ...emptyQuery(), search: 'm7', sort: 'date-asc' }, makeContext(ds as never), '2025-12-31', hdfc.id);
    const st = buildStatement(hdfc, L.get(hdfc.id)!, { from: '2025-03-01', to: '2025-09-30' }, { account: () => '', category: () => '' });
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2000);
    expect(res.count).toBeGreaterThan(0);
    expect(st.opening + st.totalCredits - st.totalDebits).toBe(st.closing);
    for (const a of [hdfc, cash]) {
      const l = L.get(a.id)!;
      l.forEach((e, i) => expect(e.before).toBe(i ? l[i - 1]!.after : a.openingBalance));
    }
  });
});

describe('reversing a transfer', () => {
  it('a linked opposite transfer restores both balances, keeps the original, and the original cannot then be deleted', async () => {
    const { db, hdfc, cash } = await world();
    const r = await createTransaction(db, { type: 'transfer', amount: rupees(700), date: '2025-08-01', time: '10:00', accountId: hdfc.id, toAccountId: cash.id, merchant: '', description: '', notes: '', tags: [] });
    await createTransaction(db, { type: 'transfer', amount: rupees(700), date: '2025-08-02', time: '10:00', accountId: cash.id, toAccountId: hdfc.id, merchant: '', description: 'Reversal', notes: '', tags: ['reversal'], reversalOf: r.transaction.id });
    const ds = await snapshot(db);
    const bal = accountBalances(ds);
    expect(bal.get(hdfc.id)).toBe(rupees(100000));
    expect(bal.get(cash.id)).toBe(rupees(5000));
    expect(ds.transactions).toHaveLength(2);
    await expect(deleteTransaction(db, r.transaction.id)).rejects.toThrow();
  });
});
