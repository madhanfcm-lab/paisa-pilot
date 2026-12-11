import type { Transaction } from '../../domain/types';
import { formatDate } from '../../domain/dates';
import { useApp } from '../AppContext';
import { Amount } from './Misc';
import { TXN_TYPE_LABEL } from './Form';
import { useIsDesktop } from './useMedia';

export function signedAmount(t: Transaction, accountId?: string): number {
  switch (t.type) {
    case 'expense':
    case 'lend': return -t.amount;
    case 'income':
    case 'lend_return':
    case 'refund': return t.amount;
    case 'adjustment': return t.direction === 'in' ? t.amount : -t.amount;
    case 'transfer': return accountId ? (t.toAccountId === accountId ? t.amount : -t.amount) : t.amount;
  }
}

export interface TxnActions {
  onEdit?: (t: Transaction) => void;
  onDelete?: (t: Transaction) => void;
  onRefund?: (t: Transaction) => void;
  onCopy?: (t: Transaction) => void;
}

function useNames() {
  const { ds } = useApp();
  const acc = new Map(ds.accounts.map((a) => [a.id, a.name]));
  const cat = new Map(ds.categories.map((c) => [c.id, c.name]));
  return { account: (id?: string) => (id ? (acc.get(id) ?? 'Unknown') : ''), category: (id?: string) => (id ? (cat.get(id) ?? 'Unknown') : '') };
}

function Label({ t }: { t: Transaction }) {
  const n = useNames();
  const title = t.type === 'transfer' ? `${n.account(t.accountId)} → ${n.account(t.toAccountId)}` : t.merchant || t.description || TXN_TYPE_LABEL[t.type];
  return <>{title}</>;
}

function RowActions({ t, a }: { t: Transaction; a: TxnActions }) {
  const lent = t.type === 'lend' || t.type === 'lend_return';
  const linked = Boolean(t.emiPaymentId) || lent;
  return (
    <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
      {a.onEdit && <button className="btn sm" onClick={() => a.onEdit?.(t)} disabled={linked} title={linked ? 'Managed from its own screen (EMI / Money lent)' : undefined}>Edit</button>}
      {a.onRefund && t.type === 'expense' && <button className="btn sm" onClick={() => a.onRefund?.(t)}>Refund</button>}
      {a.onCopy && !linked && <button className="btn sm" onClick={() => a.onCopy?.(t)}>Copy</button>}
      {a.onDelete && <button className="btn sm danger" onClick={() => a.onDelete?.(t)} disabled={Boolean(t.emiPaymentId)} title={t.emiPaymentId ? 'Reverse the EMI payment instead' : undefined}>Delete</button>}
    </div>
  );
}

export function TxnList({ txns, accountId, ...actions }: { txns: Transaction[]; accountId?: string } & TxnActions) {
  const desktop = useIsDesktop();
  const n = useNames();
  const hasActions = Boolean(actions.onEdit || actions.onDelete || actions.onRefund || actions.onCopy);
  if (desktop) {
    return (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Date</th><th>Details</th><th>Category</th><th>Account</th><th className="r">Amount</th>{hasActions && <th className="r">Actions</th>}</tr>
          </thead>
          <tbody>
            {txns.map((t) => (
              <tr key={t.id}>
                <td className="num">{formatDate(t.date)}<div className="muted small">{t.time}</div></td>
                <td>
                  <strong><Label t={t} /></strong>
                  {t.description && t.merchant && <div className="muted small">{t.description}</div>}
                  <div className="row" style={{ gap: 4 }}>
                    <span className="chip">{TXN_TYPE_LABEL[t.type]}</span>
                    {t.linkedEmiId && <span className="chip ok">EMI</span>}
                    {t.receipt && <span className="chip">Receipt</span>}
                    {t.tags.map((g) => <span className="chip" key={g}>#{g}</span>)}
                  </div>
                </td>
                <td>{n.category(t.categoryId) || <span className="muted">—</span>}</td>
                <td>{n.account(t.accountId)}</td>
                <td className="r"><Amount value={signedAmount(t, accountId)} signed /></td>
                {hasActions && <td><RowActions t={t} a={actions} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="list">
      {txns.map((t) => (
        <div className="list-item" key={t.id} style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 6 }}>
          <div className="row between" style={{ width: '100%', flexWrap: 'nowrap' }}>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="title"><Label t={t} /></div>
              <div className="muted small">{formatDate(t.date)} · {n.category(t.categoryId) || TXN_TYPE_LABEL[t.type]} · {n.account(t.accountId)}</div>
            </div>
            <Amount value={signedAmount(t, accountId)} signed />
          </div>
          {(t.linkedEmiId || hasActions) && (
            <div className="row between" style={{ width: '100%' }}>
              <span>{t.linkedEmiId && <span className="chip ok">EMI</span>}</span>
              {hasActions && <RowActions t={t} a={actions} />}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
