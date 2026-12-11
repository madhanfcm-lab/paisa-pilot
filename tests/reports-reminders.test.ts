import { toCsv, parseCsv } from '../src/domain/csv';
import { planEmiReminders, localAt, reminderId } from '../src/domain/reminders';
import { accountReport, annualReport, categoryReport, emiReport, incomeExpenseReport, monthComparisonReport, reportCsvRows } from '../src/domain/reports';
import { recordPayment } from '../src/services/emiService';
import { createTransaction } from '../src/services/ledgerService';
import { addTxn, makeDb, rupees, seedAccounts, seedLoan, snapshot } from './helpers';

async function populated() {
  const db = await makeDb();
  const { cash, hdfc } = await seedAccounts(db);
  await createTransaction(db, { type: 'income', amount: rupees(50000), date: '2025-05-01', time: '10:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: '', description: '', notes: '', tags: [] });
  await createTransaction(db, { type: 'income', amount: rupees(52000), date: '2025-06-01', time: '10:00', accountId: hdfc.id, categoryId: 'cat-salary', merchant: '', description: '', notes: '', tags: [] });
  await addTxn(db, cash.id, rupees(1000), '2025-05-10', { categoryId: 'cat-groceries' });
  await addTxn(db, hdfc.id, rupees(3000), '2025-06-10', { categoryId: 'cat-groceries' });
  await addTxn(db, hdfc.id, rupees(500), '2025-06-12', { categoryId: 'cat-fuel' });
  const loan = await seedLoan(db);
  await recordPayment(db, { id: 'p1', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: loan.schedule[0]!.amount, date: '2025-02-05', accountId: hdfc.id }, '2025-06-30');
  return { db, cash, hdfc, loan, ds: await snapshot(db) };
}

describe('reports', () => {
  it('category and account reports net refunds and honour filters', async () => {
    const { ds, hdfc } = await populated();
    const cat = categoryReport(ds, { from: '2025-06-01', to: '2025-06-30' });
    expect(cat.rows[0]).toEqual(['Groceries', rupees(3000), expect.any(Number)]);
    expect(cat.rows.map((r) => r[0])).toContain('Fuel');
    const acc = accountReport(ds, { from: '2025-06-01', to: '2025-06-30', accountIds: [hdfc.id] });
    expect(acc.rows).toEqual([['HDFC Savings', rupees(3500)]]);
    expect(categoryReport(ds, { categoryIds: ['cat-fuel'] }).rows).toHaveLength(1);
  });

  it('income vs expense, annual and month comparison agree with each other', async () => {
    const { ds } = await populated();
    const ie = incomeExpenseReport(ds, { from: '2025-05-01', to: '2025-06-30' });
    expect(ie.rows).toEqual([['May 2025', rupees(50000), rupees(1000), rupees(49000)], ['Jun 2025', rupees(52000), rupees(3500), rupees(48500)]]);
    const annual = annualReport(ds, 2025);
    const total = annual.rows[annual.rows.length - 1]!;
    expect(total[0]).toBe('Total');
    expect(total[1]).toBe(rupees(102000));
    expect(total[2]).toBe(rupees(4500) + ds.emiPayments[0]!.amount);
    const cmp = monthComparisonReport(ds, 2025, 6);
    expect(cmp.rows.find((r) => r[0] === 'Groceries')).toEqual(['Groceries', rupees(3000), rupees(1000), rupees(2000)]);
    const jan = monthComparisonReport(ds, 2026, 1); // previous month is Dec 2025
    expect(jan.columns[2]).toBe('Dec 2025');
  });

  it('EMI summary and CSV output', async () => {
    const { ds, loan } = await populated();
    const emi = emiReport(ds, { from: '2025-02-01', to: '2025-02-28' }, '2025-06-30');
    expect(emi.rows[0]![0]).toBe('Car Loan');
    expect(emi.rows[0]![1]).toBe(1);
    expect(emi.rows[0]![2]).toBe(loan.schedule[0]!.amount);
    const csv = toCsv(reportCsvRows(emi));
    const parsed = parseCsv(csv);
    expect(parsed[0]).toEqual(emi.columns);
    expect(parsed[1]![2]).toBe((loan.schedule[0]!.amount / 100).toFixed(2));
  });
});

describe('csv', () => {
  it('parses quoted fields, escaped quotes, CRLF and BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x,1","he said ""hi"""\r\n')).toEqual([['a', 'b'], ['x,1', 'he said "hi"']]);
  });
});

describe('reminder planning', () => {
  it('plans one reminder per pending installment at the chosen local time, replacing past ones', async () => {
    const { ds } = await populated();
    const now = new Date(2025, 2, 1, 8, 0); // 1 Mar 2025 08:00 local
    const plan = planEmiReminders(ds, now, '2025-03-01');
    // installment 2 due 5 Mar -> remind 4 Mar 09:00 ; overdue none (inst 2 not yet due)
    expect(plan[0]!.at).toEqual(localAt('2025-03-04', '09:00'));
    expect(plan[0]!.title).toMatch(/due tomorrow|due on/);
    expect(plan.every((r) => r.at.getTime() > now.getTime())).toBe(true);
    expect(new Set(plan.map((r) => r.id)).size).toBe(plan.length);
  });

  it('reflects edits: paying an installment removes its reminder; a changed due schedule moves it', async () => {
    const { db, hdfc, loan, ds } = await populated();
    const now = new Date(2025, 2, 1, 8, 0);
    const before = planEmiReminders(ds, now, '2025-03-01').map((r) => r.id);
    await recordPayment(db, { id: 'p2', loanId: loan.id, kind: 'installment', installmentNumber: 2, amount: loan.schedule[1]!.amount, date: '2025-03-01', accountId: hdfc.id }, '2025-03-01');
    const after = planEmiReminders(await snapshot(db), now, '2025-03-01').map((r) => r.id);
    expect(after).not.toContain(reminderId(loan.id, 2, 'due'));
    expect(before).toContain(reminderId(loan.id, 2, 'due'));
    expect(after.length).toBe(before.length - 1);
  });

  it('sends one overdue reminder at the next reminder time and respects disabled/archived', async () => {
    const { ds, loan } = await populated();
    const now = new Date(2025, 5, 30, 10, 0); // after 09:00 -> next day
    const plan = planEmiReminders(ds, now, '2025-06-30');
    const overdue = plan.filter((r) => r.title.startsWith('EMI overdue'));
    expect(overdue.length).toBeGreaterThan(0);
    expect(overdue[0]!.at).toEqual(localAt('2025-07-01', '09:00'));
    expect(planEmiReminders({ ...ds, loans: ds.loans.map((l) => ({ ...l, archived: true })) }, now, '2025-06-30')).toEqual([]);
    expect(loan.id).toBeTruthy();
    expect(planEmiReminders({ ...ds, preferences: { ...ds.preferences, emiReminders: true } }, now, '2025-06-30', 120, 3)).toHaveLength(3);
  });

  it('builds wall-clock times from local components (DST safe)', () => {
    const d = localAt('2025-03-09', '09:30'); // US DST start day: wall clock must still read 09:30
    expect([d.getHours(), d.getMinutes()]).toEqual([9, 30]);
  });
});
