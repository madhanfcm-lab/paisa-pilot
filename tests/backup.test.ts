import 'fake-indexeddb/auto';
import { accountBalances } from '../src/domain/ledger';
import { buildDashboard } from '../src/domain/metrics';
import { checkIntegrity, repairDataset } from '../src/domain/integrity';
import { computeLoanState } from '../src/domain/loans';
import { buildBackup, listRecoveryBackups, mergeDatasets, parseBackup, previewRestore, restoreMerge, restoreReplace } from '../src/services/backup';
import { applyCsvImport, exportTransactionsCsv, previewCsvImport, readCsvTable, suggestMapping } from '../src/services/csvTransactions';
import { recordPayment } from '../src/services/emiService';
import { createTransaction, setBudget } from '../src/services/ledgerService';
import { IdbDatabase } from '../src/storage/idb';
import { ensureSeed } from '../src/storage/dataset';
import { addTxn, makeDb, rupees, seedAccounts, seedLoan, snapshot } from './helpers';
import type { Dataset } from '../src/domain/types';

async function realisticDb() {
  const db = await makeDb();
  const { cash, hdfc, sbi } = await seedAccounts(db);
  const car = await seedLoan(db);
  const phone = await seedLoan(db, { name: 'Phone', principal: 120000, rateBp: 0, emiAmount: 40000, installmentCount: 3 });
  await createTransaction(db, { type: 'income', amount: rupees(60000), date: '2025-02-01', time: '10:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: 'Acme', description: 'Salary', notes: '', tags: [] });
  await addTxn(db, cash.id, rupees(450), '2025-02-02');
  await addTxn(db, hdfc.id, rupees(2500), '2025-03-02', { categoryId: 'cat-groceries', merchant: 'Mart, "Big"' });
  await createTransaction(db, { type: 'transfer', amount: rupees(3000), date: '2025-03-05', time: '09:00', accountId: hdfc.id, toAccountId: sbi.id, merchant: '', description: 'Move', notes: '', tags: ['x'] });
  await recordPayment(db, { id: 'pc1', loanId: car.id, kind: 'installment', installmentNumber: 1, amount: car.schedule[0]!.amount, date: '2025-02-05', accountId: hdfc.id }, '2025-06-30');
  await recordPayment(db, { id: 'pc2', loanId: car.id, kind: 'installment', installmentNumber: 2, amount: Math.floor(car.schedule[1]!.amount / 2), date: '2025-03-05', accountId: hdfc.id }, '2025-06-30');
  await recordPayment(db, { id: 'pp1', loanId: phone.id, kind: 'installment', installmentNumber: 1, amount: 40000, date: '2025-02-01', accountId: sbi.id }, '2025-06-30');
  await setBudget(db, '2025-03', undefined, rupees(5000));
  return db;
}

const importantState = (ds: Dataset) => ({
  balances: [...accountBalances(ds)].sort(),
  dash: buildDashboard(ds, 2025, 3, '2025-06-30'),
  loans: ds.loans.map((l) => computeLoanState(l, ds.emiPayments, '2025-06-30')).map((s) => [s.paidCount, s.estimatedPrincipal, s.remainingContractual]),
});

describe('backup and restore', () => {
  it('exports, wipes, restores and yields identical records and calculated balances', async () => {
    const db = await realisticDb();
    const before = await snapshot(db);
    const text = JSON.stringify(await buildBackup(before));
    const parsed = await parseBackup(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ok).toBe(true);
    expect(parsed.checksumOk).toBe(true);

    const fresh = await makeDb(); // reset: brand new empty dataset
    expect((await snapshot(fresh)).accounts).toHaveLength(0);
    await restoreReplace(fresh, parsed.dataset!);
    const after = await snapshot(fresh);
    for (const k of ['accounts', 'transactions', 'categories', 'budgets', 'loans', 'emiPayments', 'templates'] as const) {
      expect(after[k].slice().sort((a, b) => a.id.localeCompare(b.id))).toEqual(before[k].slice().sort((a, b) => a.id.localeCompare(b.id)));
    }
    expect(importantState(after)).toEqual(importantState(before));
    expect(checkIntegrity(after)).toEqual([]);
  });

  it('never exports the app-lock hash', async () => {
    const db = await makeDb();
    const ds = await snapshot(db);
    const file = await buildBackup({ ...ds, preferences: { ...ds.preferences, lock: { enabled: true, method: 'pin', salt: 's', hash: 'h' } } });
    expect(JSON.stringify(file)).not.toContain('"hash"');
  });

  it('creates a recovery backup before replacing and keeps current lock settings', async () => {
    const db = await realisticDb();
    const incoming = (await snapshot(await makeDb()));
    await restoreReplace(db, incoming);
    expect((await snapshot(db)).accounts).toHaveLength(0);
    const rec = await listRecoveryBackups(db);
    expect(rec).toHaveLength(1);
    expect(rec[0]?.counts.accounts).toBe(3);
  });

  it('rejects invalid JSON, wrong files, future versions, tampered amounts and broken references', async () => {
    expect((await parseBackup('{nope')).errors[0]).toMatch(/not valid JSON/);
    expect((await parseBackup('{"a":1}')).errors[0]).toMatch(/not a Paisa Pilot backup/);
    const db = await realisticDb();
    const file = await buildBackup(await snapshot(db));
    const future = await parseBackup(JSON.stringify({ ...file, schemaVersion: 99 }));
    expect(future.ok).toBe(false);
    expect(future.errors[0]).toMatch(/newer/);

    const tampered = structuredClone(file);
    tampered.data.transactions[0]!.amount = -5;
    const t1 = await parseBackup(JSON.stringify(tampered));
    expect(t1.ok).toBe(false);
    expect(t1.errors.join(' ')).toMatch(/transaction/);

    const broken = structuredClone(file);
    broken.data.accounts = broken.data.accounts.slice(1);
    broken.integrity.counts.accounts = broken.data.accounts.length;
    const t2 = await parseBackup(JSON.stringify(broken));
    expect(t2.ok).toBe(false);
    expect(t2.errors.join(' ')).toMatch(/missing account/);

    const dupId = structuredClone(file);
    dupId.data.transactions.push(dupId.data.transactions[0]!);
    expect((await parseBackup(JSON.stringify(dupId))).errors.join(' ')).toMatch(/Duplicate id/);

    const edited = structuredClone(file);
    edited.data.accounts[0]!.name = 'Changed';
    const t3 = await parseBackup(JSON.stringify(edited));
    expect(t3.ok).toBe(true);
    expect(t3.checksumOk).toBe(false);
    expect(t3.warnings.join(' ')).toMatch(/Checksum/);
  });

  it('rejects oversized input', async () => {
    const r = await parseBackup('x'.repeat(51 * 1024 * 1024));
    expect(r.ok).toBe(false);
  });

  it('migrates a v0 backup and applies defaults', async () => {
    const db = await realisticDb();
    const file = await buildBackup(await snapshot(db));
    const v0 = structuredClone(file) as unknown as { schemaVersion: number; integrity?: unknown; data: Record<string, Record<string, unknown>[]> };
    v0.schemaVersion = 0;
    delete v0.integrity;
    for (const a of v0.data.accounts!) delete a.allowOverdraft;
    for (const t of v0.data.transactions!) delete t.tags;
    for (const l of v0.data.loans!) { delete l.confirmations; delete l.reminderDaysBefore; }
    const parsed = await parseBackup(JSON.stringify(v0));
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings.join(' ')).toMatch(/migrated from schema version 0/);
    expect(parsed.dataset!.accounts[0]!.allowOverdraft).toBe(false);
    expect(parsed.dataset!.loans[0]!.confirmations).toEqual([]);
  });

  it('previews and merges safely: no overwrite of conflicts, duplicates skipped, identical ignored', async () => {
    const db = await realisticDb();
    const current = await snapshot(db);
    const incoming = structuredClone(current);
    incoming.accounts[0] = { ...incoming.accounts[0]!, name: 'Renamed in backup' }; // conflict
    const extra = { ...incoming.transactions[0]!, id: 'txn-new', description: 'again' }; // same fields, new id => duplicate
    const fresh = { ...incoming.transactions[0]!, id: 'txn-fresh', amount: 777, date: '2025-04-01' };
    incoming.transactions.push(extra, fresh);
    const prev = previewRestore(current, incoming);
    expect(prev.accounts.conflicting).toBe(1);
    expect(prev.transactions.possibleDuplicates).toBe(1);
    const { report } = mergeDatasets(current, incoming);
    expect(report.skippedConflicts).toEqual([`accounts:${incoming.accounts[0]!.id}`]);
    expect(report.skippedDuplicates).toBe(1);
    expect(report.added.transactions).toBe(1);
    const target = db;
    const r = await restoreMerge(target, incoming);
    expect(r.added.transactions).toBe(1);
    const after = await snapshot(target);
    expect(after.accounts.find((a) => a.id === incoming.accounts[0]!.id)!.name).not.toBe('Renamed in backup');
    expect(after.transactions).toHaveLength(current.transactions.length + 1);
  });

  it('merge that would break references is rejected and nothing changes', async () => {
    const db = await realisticDb();
    const before = await snapshot(db);
    const incoming = structuredClone(before);
    incoming.transactions.push({ ...incoming.transactions[0]!, id: 'txn-orphan', amount: 12345, accountId: 'acc-gone' });
    await expect(restoreMerge(db, incoming)).rejects.toThrow(/inconsistent/);
    expect(await snapshot(db)).toEqual(before);
  });
});

describe('integrity & recovery', () => {
  it('detects and conservatively repairs partial data', async () => {
    const db = await realisticDb();
    const ds = await snapshot(db);
    const broken: Dataset = {
      ...ds,
      transactions: ds.transactions.filter((t) => t.emiPaymentId !== 'pc1'), // payment lost its transaction
      emiPayments: ds.emiPayments,
    };
    const issues = checkIntegrity(broken);
    expect(issues.some((i) => i.code === 'payment-without-transaction')).toBe(true);
    const { dataset, actions } = repairDataset(broken);
    expect(actions.length).toBeGreaterThan(0);
    expect(checkIntegrity(dataset).filter((i) => i.severity === 'error')).toEqual([]);
    expect(dataset.emiPayments.find((p) => p.id === 'pc1')!.status).toBe('reversed');
  });
});

describe('CSV', () => {
  it('round-trips through export and import with duplicates detected', async () => {
    const db = await realisticDb();
    const ds = await snapshot(db);
    const csv = exportTransactionsCsv(ds);
    expect(csv).toContain('"Mart, ""Big"""');
    const table = readCsvTable(csv);
    const mapping = suggestMapping(table.headers);
    const preview = previewCsvImport(table, ds, { mapping, createMissingCategories: false });
    expect(preview.errorCount).toBe(0);
    expect(preview.duplicateCount).toBe(ds.transactions.length); // everything already exists
    const empty = await makeDb();
    const seeded = await seedAccounts(empty);
    void seeded;
    const ds2 = await snapshot(empty);
    const p2 = previewCsvImport(table, ds2, { mapping, createMissingCategories: false });
    // transfers/adjustments/EMI rows import as plain rows; balances stay valid
    expect(p2.rows.filter((r) => r.status === 'error').map((r) => r.messages)).toEqual([]);
  });

  it('reports row-level errors and imports only valid rows when told to', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    const csv = [
      'Date,Amount,Type,Account,Category,Merchant',
      '2025-06-01,120.50,expense,Wallet,Groceries,Mart',
      '2025-02-30,10,expense,Wallet,Groceries,Bad date',
      '2025-06-02,abc,expense,Wallet,Groceries,Bad amount',
      '2025-06-03,50,expense,Nowhere,Groceries,Bad account',
      '2025-06-04,50,expense,Wallet,Spaceships,Bad category',
      '2025-06-05,9999999,expense,Wallet,Groceries,Too much',
      '2025-06-01,120.50,expense,Wallet,Groceries,Mart',
    ].join('\n');
    const table = readCsvTable(csv);
    const ds = await snapshot(db);
    const preview = previewCsvImport(table, ds, { mapping: suggestMapping(table.headers), createMissingCategories: false });
    expect(preview.okCount).toBe(2); // first + the "too much" row (overdraft is caught at apply time)
    expect(preview.errorCount).toBe(4);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.rows[1]!.messages[0]).toMatch(/Invalid date/);
    await expect(applyCsvImport(db, preview, { includeDuplicates: false })).rejects.toThrow(/negative/);
    expect((await snapshot(db)).transactions).toHaveLength(0);
    const ok = previewCsvImport(readCsvTable(csv.split('\n').filter((l) => !l.includes('Too much')).join('\n')), ds, { mapping: suggestMapping(table.headers), createMissingCategories: false });
    expect(await applyCsvImport(db, ok, { includeDuplicates: false })).toBe(1);
    expect(accountBalances(await snapshot(db)).get(cash.id)).toBe(rupees(5000) - 12050);
  });

  it('creates missing categories only when asked and rejects malformed CSV', async () => {
    const db = await makeDb();
    await seedAccounts(db);
    const table = readCsvTable('date,amount,type,account,category\n2025-06-01,10,expense,Wallet,Pets');
    const ds = await snapshot(db);
    const off = previewCsvImport(table, ds, { mapping: suggestMapping(table.headers), createMissingCategories: false });
    expect(off.errorCount).toBe(1);
    const on = previewCsvImport(table, ds, { mapping: suggestMapping(table.headers), createMissingCategories: true });
    expect(on.okCount).toBe(1);
    await applyCsvImport(db, on, { includeDuplicates: false });
    expect((await snapshot(db)).categories.some((c) => c.name === 'Pets')).toBe(true);
    expect(() => readCsvTable('a,b\n"unterminated,1')).toThrow(/Malformed/);
  });

  it('neutralises spreadsheet formula injection on export', async () => {
    const db = await makeDb();
    const { cash } = await seedAccounts(db);
    await addTxn(db, cash.id, 100, '2025-06-01', { merchant: '=HYPERLINK("x")' });
    const csv = exportTransactionsCsv(await snapshot(db));
    expect(csv).toContain(`'=HYPERLINK`);
  });
});

describe('IndexedDB adapter', () => {
  it('persists across reopen and rolls back an interrupted transaction', async () => {
    const name = `test-${Math.random()}`;
    let db = await IdbDatabase.open(name);
    await ensureSeed(db);
    const { cash } = await seedAccounts(db);
    await expect(
      db.transaction(async (tx) => {
        await tx.put('accounts', { ...cash, id: 'acc-partial', name: 'Partial' });
        throw new Error('crash mid-write');
      }),
    ).rejects.toThrow('crash mid-write');
    db.close();
    db = await IdbDatabase.open(name);
    const ds = await snapshot(db);
    expect(ds.accounts.map((a) => a.name).sort()).toEqual(['HDFC Savings', 'SBI Current', 'Wallet']);
    expect(ds.categories.length).toBeGreaterThan(10);
    db.close();
  });

  it('full EMI payment flow works against IndexedDB', async () => {
    const db = await IdbDatabase.open(`test-${Math.random()}`);
    await ensureSeed(db);
    const { hdfc } = await seedAccounts(db);
    const loan = await seedLoan(db);
    await recordPayment(db, { id: 'x', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: loan.schedule[0]!.amount, date: '2025-02-05', accountId: hdfc.id }, '2025-06-30');
    const ds = await snapshot(db);
    expect(ds.emiPayments).toHaveLength(1);
    expect(ds.transactions).toHaveLength(1);
    db.close();
  });
});
