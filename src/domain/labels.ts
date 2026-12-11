import type { TxnType } from './types';

/** Plain-text labels (no UI imports) so domain code and the PDF/CSV exporters can use them. */
export const TXN_LABEL: Record<TxnType, string> = {
  expense: 'Expense', income: 'Income', transfer: 'Transfer', refund: 'Refund', adjustment: 'Adjustment', lend: 'Money lent', lend_return: 'Repayment received',
};
