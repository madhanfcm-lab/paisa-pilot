import { allowedActions } from '../src/ui/history/TxnDetail';
import { transactionSchema } from '../src/domain/schemas';
import type { Transaction } from '../src/domain/types';

const base: Transaction = {
  id: 't1', type: 'expense', amount: 100, date: '2025-01-01', time: '10:00', accountId: 'a', categoryId: 'cat-food', merchant: 'x', description: '', notes: '', tags: [],
  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
};

describe('transaction detail actions respect financial integrity', () => {
  it('ordinary expense: edit, duplicate, delete and refund; no reverse', () => {
    expect(allowedActions(base)).toMatchObject({ edit: true, duplicate: true, delete: true, refund: true, reverse: false, managedBy: null });
  });
  it('linked EMI payment: no direct edit/delete/duplicate/refund, managed by the EMI screen', () => {
    expect(allowedActions({ ...base, linkedEmiId: 'l1', emiPaymentId: 'p1' })).toMatchObject({ edit: false, duplicate: false, delete: false, refund: false, managedBy: 'emi' });
  });
  it('money lent / received: managed by the Money lent screen', () => {
    for (const type of ['lend', 'lend_return'] as const) expect(allowedActions({ ...base, type })).toMatchObject({ edit: false, delete: false, managedBy: 'lent' });
  });
  it('transfers can be reversed once; a reversal itself cannot be reversed again', () => {
    expect(allowedActions({ ...base, type: 'transfer', toAccountId: 'b' }).reverse).toBe(true);
    expect(allowedActions({ ...base, type: 'transfer', toAccountId: 'b', reversalOf: 't0' }).reverse).toBe(false);
  });
  it('payment method is an optional, validated field', () => {
    const ok = transactionSchema.safeParse({ ...base, paymentMethod: 'upi' });
    expect(ok.success).toBe(true);
    expect(transactionSchema.safeParse({ ...base, paymentMethod: 'bitcoin' }).success).toBe(false);
    expect(transactionSchema.safeParse(base).success).toBe(true);
  });
});
