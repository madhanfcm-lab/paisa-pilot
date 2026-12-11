import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Transaction } from '../../domain/types';
import { PAYMENT_METHOD_LABEL } from '../../domain/types';
import type { HistoryRow, LedgerEntry } from '../../domain/history';
import { formatDate } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { TXN_LABEL } from '../../domain/labels';
import { useApp } from '../AppContext';
import { Modal } from '../components/Modal';
import { statusChips } from './TxnRow';
import { CatIcon } from '../components/CatIcon';
import { Money } from '../components/Money';

export interface DetailActions {
  onEdit: (t: Transaction) => void;
  onDuplicate: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
  onRefund: (t: Transaction) => void;
  onReverse: (t: Transaction) => void;
}

/** What may be done to a transaction. Linked EMI payments and lending records are managed from their own screens. */
export function allowedActions(t: Transaction) {
  const lent = t.type === 'lend' || t.type === 'lend_return';
  const emi = Boolean(t.emiPaymentId || t.linkedEmiId);
  const managed = lent || emi;
  return {
    managedBy: emi ? ('emi' as const) : lent ? ('lent' as const) : null,
    edit: !managed,
    duplicate: !managed,
    delete: !managed,
    refund: t.type === 'expense' && !emi,
    reverse: t.type === 'transfer' && !t.reversalOf,
  };
}

function Info({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={`info${wide ? ' wide' : ''}`}><span className="info-l">{label}</span><span className="info-v">{children}</span></div>;
}

function Receipt({ t }: { t: Transaction }) {
  const [open, setOpen] = useState(false);
  if (!t.receipt) return null;
  return (
    <Info label="Receipt" wide>
      <button className="btn sm" onClick={() => setOpen((o) => !o)}>{open ? 'Hide receipt' : 'View receipt'}</button>
      {open && (t.receipt.mime === 'application/pdf'
        ? <div className="small" style={{ marginTop: 6 }}><a href={t.receipt.dataUrl} download={t.receipt.name}>Download {t.receipt.name}</a></div>
        : <img className="receipt-img" src={t.receipt.dataUrl} alt={`Receipt ${t.receipt.name}`} />)}
    </Info>
  );
}

export function TxnDetail({ row, ledgers, refunded, actions, onClose }: { row: HistoryRow; ledgers: Map<string, LedgerEntry[]>; refunded: boolean; actions: DetailActions; onClose: () => void }) {
  const { ds } = useApp();
  const t = row.txn;
  const acc = (id?: string) => ds.accounts.find((a) => a.id === id);
  const cat = ds.categories.find((c) => c.id === t.categoryId)?.name;
  const loan = t.linkedEmiId ? ds.loans.find((l) => l.id === t.linkedEmiId) : undefined;
  const original = t.reversalOf ? ds.transactions.find((x) => x.id === t.reversalOf) : undefined;
  const refunds = useMemo(() => ds.transactions.filter((x) => x.type === 'refund' && x.reversalOf === t.id), [ds.transactions, t.id]);
  const reversedBy = useMemo(() => ds.transactions.find((x) => x.type === 'transfer' && x.reversalOf === t.id), [ds.transactions, t.id]);
  const touched = useMemo(() => [t.accountId, ...(t.type === 'transfer' && t.toAccountId ? [t.toAccountId] : [])].map((id) => ledgers.get(id)?.find((e) => e.txn.id === t.id)).filter((e): e is LedgerEntry => Boolean(e)), [ledgers, t]);
  const allow = allowedActions(t);
  const sign = row.effect > 0 ? '+' : row.effect < 0 ? '−' : '';
  const dirClass = row.effect > 0 ? 'in' : row.effect < 0 ? 'out' : '';
  const isCard = (id: string) => acc(id)?.type === 'credit_card';
  const title = t.type === 'transfer' ? `${acc(t.accountId)?.name ?? '?'} → ${acc(t.toAccountId)?.name ?? '?'}` : t.type === 'lend' || t.type === 'lend_return' ? `${t.type === 'lend' ? 'Lent to' : 'Received from'} ${t.counterparty || 'someone'}` : t.merchant || t.description || TXN_LABEL[t.type];
  const chips = statusChips(t, refunded).filter((c) => c.label !== 'Posted' && c.label !== 'Refunded');

  return (
    <Modal title="Transaction details" onClose={onClose}>
      <div className="rcpt">
        <CatIcon txn={t} size="lg" />
        <div className="rcpt-name">{title}</div>
        <div className={`rcpt-amt num ${dirClass}`} aria-label={`Amount ${sign}${formatINR(t.amount)}`}><Money value={t.amount} sign={sign} /></div>
        <div className="rcpt-when">{formatDate(t.date)} · {t.time}</div>
        <span className={`status-pill${refunded ? ' warn' : ''}`}>{refunded ? 'Refunded' : t.type === 'refund' ? 'Refund received' : 'Posted'}</span>
        {chips.length > 0 && <div className="txn-chips" style={{ justifyContent: 'center', marginTop: 8 }}>{chips.map((c) => <span key={c.label} className={`chip ${c.tone ?? ''}`}>{c.label}</span>)}</div>}
      </div>
      {allow.managedBy && <div className="banner warn">{allow.managedBy === 'emi' ? 'This is an EMI payment. Change or reverse it from the EMI screen so the loan schedule stays correct.' : 'This is a money lent / received record. Manage it from the Money lent screen.'}</div>}

      <div className="sect">
        <div className="sect-t">Details</div>
        <div className="info-grid">
          <Info label="Type">{TXN_LABEL[t.type]}</Info>
          {cat && <Info label="Category">{cat}</Info>}
          {t.paymentMethod && <Info label="Payment method">{PAYMENT_METHOD_LABEL[t.paymentMethod]}</Info>}
          {t.merchant && t.type !== 'transfer' && <Info label="Merchant" wide>{t.merchant}</Info>}
          {t.counterparty && <Info label="Person" wide>{t.counterparty}</Info>}
          {t.description && <Info label="Description" wide>{t.description}</Info>}
          {t.reference && <Info label="Reference" wide>{t.reference}</Info>}
        </div>
      </div>

      <div className="sect">
        <div className="sect-t">{t.type === 'transfer' ? 'Transfer' : 'Account'}</div>
        {t.type === 'transfer' ? (
          <div className="info-grid">
            <Info label="From"><Link to={`/accounts/${t.accountId}`} onClick={onClose}>{acc(t.accountId)?.name}</Link></Info>
            <Info label="To"><Link to={`/accounts/${t.toAccountId}`} onClick={onClose}>{acc(t.toAccountId)?.name}</Link></Info>
          </div>
        ) : (
          <Info label="Paid from / received in"><Link to={`/accounts/${t.accountId}`} onClick={onClose}>{acc(t.accountId)?.name ?? 'Unknown'}</Link></Info>
        )}
      </div>

      {touched.length > 0 && (
        <div className="sect">
          <div className="sect-t">Balance</div>
          {touched.map((e) => {
            const f = (n: number) => (isCard(e.accountId) ? (n > 0 ? `Credit ${formatINR(n)}` : `Owed ${formatINR(-n)}`) : formatINR(n));
            return (
              <div key={e.accountId}>
                {touched.length > 1 && <div className="bal-name">{acc(e.accountId)?.name}</div>}
                <div className="flow">
                  <div className="fb"><span className="l">Before</span><span className="v num">{f(e.before)}</span></div>
                  <span className="arrow" aria-hidden="true">→</span>
                  <div className="fb"><span className="l">After</span><span className="v num">{f(e.after)}</span></div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(t.notes || t.tags.length > 0 || loan || original || refunds.length > 0 || reversedBy || t.reversalOf || t.receipt || t.type === 'lend' || t.type === 'lend_return') && (
        <div className="sect">
          <div className="sect-t">More</div>
          {t.notes && <Info label="Notes" wide>{t.notes}</Info>}
          {t.tags.length > 0 && <Info label="Tags" wide>{t.tags.map((g) => <span key={g} className="chip" style={{ marginRight: 4 }}>#{g}</span>)}</Info>}
          {loan && <Info label="Linked loan" wide><Link to={`/emi/${loan.id}`} onClick={onClose}>{loan.name}</Link></Info>}
          {original && <Info label="Refund of" wide>{original.merchant || original.description} · {formatINR(original.amount)} on {formatDate(original.date)}</Info>}
          {refunds.length > 0 && <Info label="Refunds" wide>{refunds.map((r) => <div key={r.id}>{formatINR(r.amount)} on {formatDate(r.date)}</div>)}</Info>}
          {reversedBy && <Info label="Reversed" wide>Reversed on {formatDate(reversedBy.date)}</Info>}
          {t.type === 'transfer' && t.reversalOf && <Info label="Reversal" wide>Reverses an earlier transfer</Info>}
          {(t.type === 'lend' || t.type === 'lend_return') && <Info label="Related" wide><Link to="/lent" onClick={onClose}>Money lent</Link></Info>}
          <Receipt t={t} />
        </div>
      )}
      <p className="small muted" style={{ margin: '12px 4px 0' }}>Recorded {new Date(t.createdAt).toLocaleString()}</p>

      <div className="rcpt-actions">
        {allow.edit && <button className="btn" onClick={() => actions.onEdit(t)}>Edit</button>}
        {allow.duplicate && <button className="btn" onClick={() => actions.onDuplicate(t)}>Duplicate</button>}
        {allow.refund && <button className="btn" onClick={() => actions.onRefund(t)}>Refund</button>}
        {allow.reverse && <button className="btn" onClick={() => actions.onReverse(t)}>Reverse</button>}
        {allow.managedBy === 'emi' && loan && <Link className="btn" to={`/emi/${loan.id}`} onClick={onClose}>Open loan</Link>}
        {allow.managedBy === 'lent' && <Link className="btn" to="/lent" onClick={onClose}>Open Money lent</Link>}
        {allow.delete && <button className="btn danger" onClick={() => actions.onDelete(t)}>Delete</button>}
      </div>
    </Modal>
  );
}
