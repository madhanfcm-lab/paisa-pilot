import { computeLoanState, generateSchedule, parseManualSchedule, validatePayment, LoanError, dueDateAt } from '../src/domain/loans';
import type { EmiPayment, Loan } from '../src/domain/types';

const rupees = (n: number) => Math.round(n * 100);

function loanFrom(over: Partial<Loan> = {}): Loan {
  const base = {
    model: 'reducing' as const, principal: rupees(120000), rateBp: 1200, emiAmount: rupees(10661.85),
    frequency: 'monthly' as const, firstDueDate: '2025-02-05', installmentCount: 12,
  };
  const schedule = generateSchedule({ ...base, ...over });
  return {
    id: 'loan1', name: 'L', lender: 'Bank', type: 'personal', ...base, startDate: '2025-01-05', schedule, confirmations: [],
    cancelled: false, archived: false, notes: '', reminderDaysBefore: 1, createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', ...over,
  };
}
let n = 0;
const pay = (loan: Loan, number: number | undefined, amount: number, date: string, kind: EmiPayment['kind'] = 'installment'): EmiPayment => ({
  id: `p${++n}`, loanId: loan.id, kind, installmentNumber: number, amount, date, accountId: 'a', transactionId: `t${n}`,
  status: 'active', notes: '', createdAt: `2025-01-01T00:00:${String(n).padStart(2, '0')}Z`, updatedAt: '2025-01-01T00:00:00Z',
});

describe('schedule generation', () => {
  it('amortises a reducing-balance loan to exactly zero', () => {
    const s = generateSchedule({ model: 'reducing', principal: rupees(120000), rateBp: 1200, emiAmount: rupees(10661.85), frequency: 'monthly', firstDueDate: '2025-02-05', installmentCount: 12 });
    expect(s).toHaveLength(12);
    expect(s.reduce((a, r) => a + r.principal, 0)).toBe(rupees(120000));
    expect(s[0]?.interest).toBe(rupees(1200)); // 1% of 1,20,000
    expect(s.every((r) => r.principal + r.interest === r.amount)).toBe(true);
    expect(s[11]?.dueDate).toBe('2026-01-05');
  });
  it('anchors month-end due dates', () => {
    expect(dueDateAt('2025-01-31', 'monthly', 1)).toBe('2025-02-28');
    expect(dueDateAt('2025-01-31', 'monthly', 2)).toBe('2025-03-31');
    expect(dueDateAt('2025-01-01', 'quarterly', 2)).toBe('2025-07-01');
    expect(dueDateAt('2025-01-01', 'fortnightly', 2)).toBe('2025-01-29');
  });
  it('supports zero-interest loans and flat-rate loans', () => {
    const z = generateSchedule({ model: 'reducing', principal: 120000, rateBp: 0, emiAmount: 10000, frequency: 'monthly', firstDueDate: '2025-02-01', installmentCount: 12 });
    expect(z.every((r) => r.interest === 0)).toBe(true);
    const f = generateSchedule({ model: 'flat', principal: rupees(100000), rateBp: 1000, emiAmount: rupees(9500), frequency: 'monthly', firstDueDate: '2025-02-01', installmentCount: 12 });
    expect(f.every((r) => r.amount === rupees(9500))).toBe(true);
    expect(f.reduce((a, r) => a + r.principal, 0)).toBe(rupees(100000));
  });
  it('rejects inconsistent inputs', () => {
    expect(() => generateSchedule({ model: 'reducing', principal: rupees(120000), rateBp: 1200, emiAmount: rupees(1000), frequency: 'monthly', firstDueDate: '2025-02-01', installmentCount: 12 })).toThrow(LoanError);
    expect(() => generateSchedule({ model: 'reducing', principal: rupees(120000), rateBp: 1200, emiAmount: rupees(50000), frequency: 'monthly', firstDueDate: '2025-02-01', installmentCount: 12 })).toThrow(LoanError);
    expect(() => generateSchedule({ model: 'flat', principal: rupees(100000), rateBp: 0, emiAmount: rupees(1000), frequency: 'monthly', firstDueDate: '2025-02-01', installmentCount: 12 })).toThrow(LoanError);
  });
  it('parses and validates manual schedules', () => {
    const rows = parseManualSchedule('2025-02-01, 1000, 800, 200\n2025-03-01, 1000, 850, 150');
    expect(rows).toHaveLength(2);
    expect(() => parseManualSchedule('2025-02-01, 1000, 900, 200')).toThrow(LoanError);
    expect(() => parseManualSchedule('2025-03-01, 1000, 800, 200\n2025-02-01, 1000, 800, 200')).toThrow(LoanError);
    expect(() => parseManualSchedule('2025-02-30, 1000, 800, 200')).toThrow(LoanError);
  });
});

describe('loan state', () => {
  it('derives counts, next due and estimated principal from payments', () => {
    const loan = loanFrom();
    const first = loan.schedule[0]!;
    const st0 = computeLoanState(loan, [], '2025-01-20');
    expect(st0.status).toBe('upcoming');
    expect(st0.pendingCount).toBe(12);
    expect(st0.estimatedPrincipal).toBe(rupees(120000));
    const st1 = computeLoanState(loan, [pay(loan, 1, first.amount, '2025-02-05')], '2025-02-10');
    expect(st1.paidCount).toBe(1);
    expect(st1.pendingCount).toBe(11);
    expect(st1.nextDue?.number).toBe(2);
    expect(st1.estimatedPrincipal).toBe(rupees(120000) - first.principal);
    // contractual remaining differs from estimated principal (interest is included)
    expect(st1.remainingContractual).toBeGreaterThan(st1.estimatedPrincipal);
    expect(st1.status).toBe('active');
  });
  it('flags overdue installments', () => {
    const loan = loanFrom();
    expect(computeLoanState(loan, [], '2025-03-10').status).toBe('overdue');
  });
  it('handles partial payments', () => {
    const loan = loanFrom();
    const first = loan.schedule[0]!;
    const half = Math.floor(first.amount / 2);
    const st = computeLoanState(loan, [pay(loan, 1, half, '2025-02-05')], '2025-02-05');
    expect(st.paidCount).toBe(0);
    expect(st.rows[0]?.status).toBe('partial');
    expect(st.rows[0]?.remaining).toBe(first.amount - half);
    expect(st.nextDue?.number).toBe(1);
    const st2 = computeLoanState(loan, [pay(loan, 1, half, '2025-02-05'), pay(loan, 1, first.amount - half, '2025-02-20')], '2025-02-21');
    expect(st2.paidCount).toBe(1);
    expect(st2.estimatedPrincipal).toBe(rupees(120000) - first.principal);
  });
  it('completes when all installments are paid and reaches zero principal', () => {
    const loan = loanFrom();
    const payments = loan.schedule.map((r) => pay(loan, r.number, r.amount, r.dueDate));
    const st = computeLoanState(loan, payments, '2026-02-01');
    expect(st.status).toBe('completed');
    expect(st.estimatedPrincipal).toBe(0);
    expect(st.remainingContractual).toBe(0);
  });
  it('ignores reversed payments', () => {
    const loan = loanFrom();
    const p = { ...pay(loan, 1, loan.schedule[0]!.amount, '2025-02-05'), status: 'reversed' as const };
    expect(computeLoanState(loan, [p], '2025-02-06').paidCount).toBe(0);
  });
  it('shortens a reducing loan after a prepayment and keeps principal accounting exact', () => {
    const loan = loanFrom();
    const first = loan.schedule[0]!;
    const pre = pay(loan, undefined, rupees(40000), '2025-02-06', 'prepayment');
    const st = computeLoanState(loan, [pay(loan, 1, first.amount, '2025-02-05'), pre], '2025-02-07');
    expect(st.estimatedPrincipal).toBe(rupees(120000) - first.principal - rupees(40000));
    expect(st.pendingCount).toBeLessThan(11);
    expect(st.rows.filter((r) => r.number > 1).reduce((a, r) => a + r.principal, 0)).toBe(st.estimatedPrincipal);
    expect(st.prepaidTotal).toBe(rupees(40000));
  });
  it('completes a flat loan when prepayment clears the principal', () => {
    const loan = loanFrom({ model: 'flat', principal: rupees(100000), rateBp: 1000, emiAmount: rupees(9500) });
    const st = computeLoanState(loan, [pay(loan, undefined, rupees(100000), '2025-02-06', 'prepayment')], '2025-02-07');
    expect(st.status).toBe('completed');
  });
  it('keeps confirmed lender balance separate from the estimate', () => {
    const loan = loanFrom({ confirmations: [{ id: 'c1', date: '2025-03-01', amount: rupees(99000), note: '' }] });
    const st = computeLoanState(loan, [], '2025-03-02');
    expect(st.confirmed?.amount).toBe(rupees(99000));
    expect(st.estimatedPrincipal).toBe(rupees(120000));
  });
  it('validates new payments: order, overpayment, prepayment size', () => {
    const loan = loanFrom();
    const r1 = loan.schedule[0]!;
    expect(validatePayment(loan, [], pay(loan, 2, r1.amount, '2025-02-05'), '2025-03-01')[0]).toMatch(/must be paid first/);
    expect(validatePayment(loan, [], pay(loan, 1, r1.amount + 1, '2025-02-05'), '2025-03-01')[0]).toMatch(/exceeds/);
    expect(validatePayment(loan, [], pay(loan, undefined, rupees(999999), '2025-02-05', 'prepayment'), '2025-03-01')[0]).toMatch(/exceeds/);
    expect(validatePayment(loan, [], pay(loan, 1, r1.amount, '2025-02-05'), '2025-03-01')).toEqual([]);
  });
});
