import { accountBalances } from '../src/domain/ledger';
import { buildDashboard } from '../src/domain/metrics';
import { checkIntegrity } from '../src/domain/integrity';
import { computeLoanState } from '../src/domain/loans';
import { createLoan, deleteLoan, editPayment, recordPayment, reversePayment, updateLoan, addLenderConfirmation, setLoanFlags } from '../src/services/emiService';
import { deleteTransaction, updateTransaction } from '../src/services/ledgerService';
import { makeDb, rupees, seedAccounts, seedLoan, snapshot } from './helpers';

const TODAY = '2025-06-30';

async function setup() {
  const db = await makeDb();
  const accts = await seedAccounts(db);
  const loan = await seedLoan(db);
  return { db, ...accts, loan, first: loan.schedule[0]! };
}

describe('EMI payments', () => {
  it('creates payment + linked expense atomically and updates balance, state and dashboard', async () => {
    const { db, hdfc, loan, first } = await setup();
    const p = await recordPayment(db, { id: 'pay-1', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    const ds = await snapshot(db);
    const txn = ds.transactions.find((t) => t.id === p.transactionId)!;
    expect(txn).toMatchObject({ type: 'expense', linkedEmiId: loan.id, emiPaymentId: 'pay-1', amount: first.amount, categoryId: 'cat-emi-payments' });
    expect(accountBalances(ds).get(hdfc.id)).toBe(rupees(100000) - first.amount);
    const st = computeLoanState(loan, ds.emiPayments, TODAY);
    expect(st.paidCount).toBe(1);
    expect(checkIntegrity(ds)).toEqual([]);
    const dash = buildDashboard(ds, 2025, 2, '2025-02-06');
    expect(dash.totals.emiPaid).toBe(first.amount);
    expect(dash.totals.spending).toBe(first.amount);
  });

  it('prevents double payment on repeated taps (same id) and on the same installment', async () => {
    const { db, hdfc, loan, first } = await setup();
    const input = { id: 'pay-1', loanId: loan.id, kind: 'installment' as const, installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id };
    const results = await Promise.allSettled([recordPayment(db, input, TODAY), recordPayment(db, input, TODAY)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(recordPayment(db, { ...input, id: 'pay-2' }, TODAY)).rejects.toThrow(/already fully paid/);
    const ds = await snapshot(db);
    expect(ds.emiPayments).toHaveLength(1);
    expect(ds.transactions).toHaveLength(1);
  });

  it('handles partial payments then completion of the installment', async () => {
    const { db, hdfc, loan, first } = await setup();
    const half = Math.floor(first.amount / 2);
    await recordPayment(db, { id: 'a', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: half, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    let st = computeLoanState(loan, (await snapshot(db)).emiPayments, TODAY);
    expect(st.paidCount).toBe(0);
    expect(st.nextDue?.remaining).toBe(first.amount - half);
    await expect(recordPayment(db, { id: 'b', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-10', accountId: hdfc.id }, TODAY)).rejects.toThrow(/exceeds/);
    await recordPayment(db, { id: 'b', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount - half, date: '2025-02-10', accountId: hdfc.id }, TODAY);
    st = computeLoanState(loan, (await snapshot(db)).emiPayments, TODAY);
    expect(st.paidCount).toBe(1);
  });

  it('enforces account balance / overdraft rules and leaves nothing behind on failure', async () => {
    const { db, cash, loan, first } = await setup();
    await expect(recordPayment(db, { id: 'x', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: cash.id }, TODAY)).rejects.toThrow(/Insufficient balance/);
    const ds = await snapshot(db);
    expect(ds.emiPayments).toHaveLength(0);
    expect(ds.transactions).toHaveLength(0);
  });

  it('rolls back both records when the storage write fails midway', async () => {
    const { db, hdfc, loan, first } = await setup();
    db.failAfterWrites = 1; // transaction written, payment write throws
    await expect(recordPayment(db, { id: 'p', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY)).rejects.toThrow(/Simulated/);
    db.failAfterWrites = undefined;
    const ds = await snapshot(db);
    expect(ds.transactions).toHaveLength(0);
    expect(ds.emiPayments).toHaveLength(0);
    expect(accountBalances(ds).get(hdfc.id)).toBe(rupees(100000));
  });

  it('rejects future-dated payments and payments before loan start', async () => {
    const { db, hdfc, loan, first } = await setup();
    const base = { loanId: loan.id, kind: 'installment' as const, installmentNumber: 1, amount: first.amount, accountId: hdfc.id };
    await expect(recordPayment(db, { ...base, id: 'f', date: '2025-07-01' }, TODAY)).rejects.toThrow(/future/);
    await expect(recordPayment(db, { ...base, id: 'g', date: '2024-12-01' }, TODAY)).rejects.toThrow(/before the loan start/);
  });

  it('edits a payment: transaction, balance and loan state follow', async () => {
    const { db, hdfc, sbi, loan, first } = await setup();
    await recordPayment(db, { id: 'p', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    await editPayment(db, 'p', { accountId: sbi.id, date: '2025-02-04', notes: 'moved' }, TODAY);
    let ds = await snapshot(db);
    const b = accountBalances(ds);
    expect(b.get(hdfc.id)).toBe(rupees(100000));
    expect(b.get(sbi.id)).toBe(rupees(20000) - first.amount);
    expect(ds.transactions[0]).toMatchObject({ accountId: sbi.id, date: '2025-02-04', notes: 'moved' });
    await editPayment(db, 'p', { amount: Math.floor(first.amount / 2) }, TODAY);
    ds = await snapshot(db);
    expect(computeLoanState(loan, ds.emiPayments, TODAY).paidCount).toBe(0);
    expect(checkIntegrity(ds)).toEqual([]);
    await expect(editPayment(db, 'p', { amount: first.amount + 1 }, TODAY)).rejects.toThrow(/exceeds/);
  });

  it('reverses a payment: expense removed, balance restored, loan state recalculated, history kept', async () => {
    const { db, hdfc, loan, first } = await setup();
    await recordPayment(db, { id: 'p', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    await reversePayment(db, 'p', TODAY);
    const ds = await snapshot(db);
    expect(ds.transactions).toHaveLength(0);
    expect(ds.emiPayments[0]?.status).toBe('reversed');
    expect(accountBalances(ds).get(hdfc.id)).toBe(rupees(100000));
    expect(computeLoanState(loan, ds.emiPayments, TODAY).paidCount).toBe(0);
    expect(checkIntegrity(ds)).toEqual([]);
    await expect(reversePayment(db, 'p', TODAY)).rejects.toThrow(/already reversed/);
    // the installment can be paid again with a new payment
    await recordPayment(db, { id: 'p2', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-06', accountId: hdfc.id }, TODAY);
  });

  it('blocks direct edits/deletes of EMI-linked transactions', async () => {
    const { db, hdfc, loan, first } = await setup();
    const p = await recordPayment(db, { id: 'p', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    const t = (await snapshot(db)).transactions.find((x) => x.id === p.transactionId)!;
    await expect(deleteTransaction(db, t.id)).rejects.toThrow(/EMI payment/);
    await expect(updateTransaction(db, { ...t, amount: 1 })).rejects.toThrow(/EMI payment/);
  });

  it('records extra principal payments and keeps estimate distinct from lender-confirmed balance', async () => {
    const { db, hdfc, loan, first } = await setup();
    await recordPayment(db, { id: 'p1', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    await recordPayment(db, { id: 'pre', loanId: loan.id, kind: 'prepayment', amount: rupees(20000), date: '2025-02-10', accountId: hdfc.id }, TODAY);
    await addLenderConfirmation(db, loan.id, '2025-03-01', rupees(85000), 'statement');
    const ds = await snapshot(db);
    const st = computeLoanState(ds.loans[0]!, ds.emiPayments, TODAY);
    expect(st.estimatedPrincipal).toBe(rupees(120000) - first.principal - rupees(20000));
    expect(st.confirmed?.amount).toBe(rupees(85000));
    expect(st.prepaidTotal).toBe(rupees(20000));
    // reversing the first installment is refused only if it would invalidate later state; here it is allowed
    await reversePayment(db, 'p1', TODAY);
    expect(checkIntegrity(await snapshot(db))).toEqual([]);
  });

  it('completes a loan after all installments and drops it from outstanding totals', async () => {
    const { db, hdfc, loan } = await setup();
    await createLoan(db, { name: 'Phone', lender: 'Bajaj', type: 'consumer', model: 'reducing', principal: 120000, rateBp: 0, emiAmount: 40000, frequency: 'monthly', startDate: '2025-01-01', firstDueDate: '2025-02-01', installmentCount: 3, notes: '', reminderDaysBefore: 1 });
    const phone = (await snapshot(db)).loans.find((l) => l.name === 'Phone')!;
    for (const r of phone.schedule) {
      await recordPayment(db, { id: `ph${r.number}`, loanId: phone.id, kind: 'installment', installmentNumber: r.number, amount: r.amount, date: r.dueDate, accountId: hdfc.id }, TODAY);
    }
    const ds = await snapshot(db);
    expect(computeLoanState(phone, ds.emiPayments, TODAY).status).toBe('completed');
    const dash = buildDashboard(ds, 2025, 6, TODAY);
    expect(dash.activeLoanCount).toBe(1);
    expect(dash.outstandingEstimate).toBe(computeLoanState(loan, ds.emiPayments, TODAY).estimatedPrincipal);
  });

  it('dashboard lists upcoming and overdue installments and monthly commitment', async () => {
    const { db, hdfc, loan, first } = await setup();
    await recordPayment(db, { id: 'p1', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, '2025-02-06');
    const ds = await snapshot(db);
    const dash = buildDashboard(ds, 2025, 4, '2025-04-10');
    expect(dash.overdue.map((o) => o.number)).toEqual([2, 3]);
    expect(dash.upcoming[0]).toMatchObject({ number: 4, dueDate: '2025-05-05' });
    expect(dash.monthlyEmiCommitment).toBe(loan.schedule[2]!.amount); // installment due in April
  });

  it('locks schedule fields after payments but allows notes; supports cancel, archive and delete rules', async () => {
    const { db, hdfc, loan, first } = await setup();
    const input = { name: loan.name, lender: loan.lender, type: loan.type, model: loan.model, principal: loan.principal, rateBp: loan.rateBp, emiAmount: loan.emiAmount, frequency: loan.frequency, startDate: loan.startDate, firstDueDate: loan.firstDueDate, installmentCount: loan.installmentCount, notes: 'n', reminderDaysBefore: 2 };
    await recordPayment(db, { id: 'p', loanId: loan.id, kind: 'installment', installmentNumber: 1, amount: first.amount, date: '2025-02-05', accountId: hdfc.id }, TODAY);
    await expect(updateLoan(db, loan.id, { ...input, firstDueDate: '2025-02-06' })).rejects.toThrow(/cannot be changed/);
    await expect(updateLoan(db, loan.id, input)).resolves.toMatchObject({ notes: 'n', reminderDaysBefore: 2 });
    await expect(deleteLoan(db, loan.id)).rejects.toThrow(/recorded payments/);
    await setLoanFlags(db, loan.id, { cancelled: true });
    await expect(recordPayment(db, { id: 'q', loanId: loan.id, kind: 'installment', installmentNumber: 2, amount: 1000, date: '2025-03-05', accountId: hdfc.id }, TODAY)).rejects.toThrow(/cancelled/);
  });

  it('validates loan creation inputs', async () => {
    const { db } = await setup();
    const bad = { name: 'X', lender: '', type: 'personal' as const, model: 'reducing' as const, principal: 100000, rateBp: 1000, emiAmount: 1000, frequency: 'monthly' as const, startDate: '2025-01-01', firstDueDate: '2025-02-01', installmentCount: 12, notes: '', reminderDaysBefore: 1 };
    await expect(createLoan(db, bad)).rejects.toThrow();
    await expect(createLoan(db, { ...bad, emiAmount: 9000, firstDueDate: '2024-12-01' })).rejects.toThrow(/before the start/);
    await expect(createLoan(db, { ...bad, name: '' })).rejects.toThrow();
    await expect(createLoan(db, { ...bad, model: 'manual' })).rejects.toThrow(/lender schedule/);
  });
});
