import { transferKindOf } from '../../domain/cash';
import { memo } from 'react';
import type { Transaction } from '../../domain/types';
import { PAYMENT_METHOD_LABEL } from '../../domain/types';
import type { HistoryRow } from '../../domain/history';
import { formatDate } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { CatIcon } from '../components/CatIcon';
import { Money } from '../components/Money';
import { TXN_LABEL } from '../../domain/labels';


export function statusChips(t: Transaction, refunded: boolean): { label: string; tone?: 'ok' | 'warn' }[] {
  const c: { label: string; tone?: 'ok' | 'warn' }[] = [];
  if (refunded) c.push({ label: 'Refunded', tone: 'warn' });
  if (t.type === 'refund') c.push({ label: 'Refund', tone: 'ok' });
  if (t.emiPaymentId || t.linkedEmiId) c.push({ label: t.tags.includes('prepayment') ? 'Extra principal' : 'EMI', tone: 'ok' });
  if (t.tags.includes('card-bill')) c.push({ label: 'Card bill' });
  if (t.recurringTemplateId) c.push({ label: 'Recurring' });
  if (t.receipt) c.push({ label: 'Receipt' });
  c.push({ label: 'Posted', tone: 'ok' });
  return c;
}

function title(t: Transaction, accountName: (id?: string) => string, counter?: string): string {
  if (t.type === 'transfer') {
    const other = accountName(counter);
    const kind = transferKindOf(t.tags);
    if (kind === 'atm') return `ATM withdrawal · ${other}`;
    if (kind === 'deposit') return `Cash deposit · ${other}`;
    return t.tags.includes('card-bill') ? `Card bill payment · ${other}` : `Transfer ${counter === t.toAccountId ? 'to' : 'from'} ${other}`;
  }
  if (t.type === 'lend' || t.type === 'lend_return') return `${t.type === 'lend' ? 'Lent to' : 'Received from'} ${t.counterparty || t.merchant || 'someone'}`;
  return t.merchant || t.description || TXN_LABEL[t.type];
}

interface Props {
  row: HistoryRow;
  refunded: boolean;
  isCard: boolean;
  showDate: boolean;
  accountName: (id?: string) => string;
  categoryName: (id?: string) => string;
  onOpen: (row: HistoryRow) => void;
}

/** One compact history row. Whole row is the tap target (min 56px high). Only a boolean about the receipt is read here. */
export const TxnRow = memo(function TxnRow({ row, refunded, isCard, showDate, accountName, categoryName, onOpen }: Props) {
  const t = row.txn;
  const dir = row.effect > 0 ? 'in' : row.effect < 0 ? 'out' : 'flat';
  const cat = t.type === 'transfer' || t.type === 'adjustment' ? TXN_LABEL[t.type] : categoryName(t.categoryId) || TXN_LABEL[t.type];
  const sameYear = t.date.slice(0, 4) === String(new Date().getFullYear());
  const shortDate = formatDate(t.date).replace(sameYear ? / \d{4}$/ : /$^/, '');
  const note = t.merchant && t.description && t.description !== t.merchant && t.type !== 'transfer' ? t.description : null;
  const method = t.paymentMethod ? PAYMENT_METHOD_LABEL[t.paymentMethod] : null;
  const meta = (showDate ? [shortDate, note ?? cat] : [t.time, note ?? cat, note ? null : method]).filter(Boolean).join(' · ');
  const chips = statusChips(t, refunded).filter((c) => c.label !== 'Posted');
  const amountText = `${dir === 'in' ? '+' : dir === 'out' ? '−' : ''}${formatINR(Math.abs(row.effect || t.amount))}`;
  const sign = dir === 'in' ? '+' : dir === 'out' ? '−' : '';
  const balText = row.after === undefined ? undefined : isCard ? (row.after > 0 ? `Credit ${formatINR(row.after)}` : `Owed ${formatINR(-row.after)}`) : formatINR(row.after);
  const name = title(t, accountName, row.counterAccountId);
  return (
    <button type="button" className="txn-row" onClick={() => onOpen(row)} aria-label={`${name}, ${dir === 'in' ? 'credit' : dir === 'out' ? 'debit' : 'transfer'} ${amountText}, ${t.date}. Open details`}>
      <CatIcon txn={t} />
      <span className="txn-main">
        <span className="txn-title">{name}</span>
        <span className="txn-meta">{meta}</span>
        {chips.length > 0 && <span className="txn-chips">{chips.slice(0, 3).map((c) => <span key={c.label} className={`chip ${c.tone ?? ''}`}>{c.label}</span>)}</span>}
      </span>
      <span className="txn-amt">
        <span className={`num txn-amount ${dir}`}><Money value={Math.abs(row.effect || t.amount)} sign={sign} /></span>
        {balText && <span className="txn-bal num">{isCard ? '' : 'Balance '}{balText}</span>}
      </span>
    </button>
  );
});
