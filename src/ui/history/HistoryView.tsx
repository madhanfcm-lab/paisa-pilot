import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Transaction } from '../../domain/types';
import { PAYMENT_METHOD_LABEL } from '../../domain/types';
import { DATE_PRESET_LABEL, FLAG_LABEL, activeFilterKeys, clearFilter, emptyQuery, presetRange, runQuery } from '../../domain/history';
import type { FilterKey, HistoryRow } from '../../domain/history';
import { formatDate } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { TXN_LABEL } from '../../domain/labels';
import { createTransaction, deleteTransaction, restoreTransaction } from '../../services/ledgerService';
import { exportTransactionsCsv } from '../../services/csvTransactions';
import { saveTextFile } from '../../platform/files';
import { useAction, useApp } from '../AppContext';
import { Modal } from '../components/Modal';
import { RefundDialog } from '../components/RefundDialog';
import { TxnForm } from '../components/TxnForm';
import { EmptyState } from '../components/Misc';
import { FilterSheet } from './FilterSheet';
import { HistoryList } from './HistoryList';
import { TxnDetail } from './TxnDetail';
import { useHistory, usePersistedQuery } from './useHistory';
import { IconFilter, IconSearch } from '../icons';

interface Props {
  /** "all" for the global list, otherwise the account id; the filters are remembered per scope */
  scope: string;
  /** when set the list is that one account's history, with true running balances */
  accountId?: string;
  initialAccountFilter?: string;
}

/** Search + filter + date-grouped history + details, shared by the Transactions screen and the account screen. */
export function HistoryView({ scope, accountId, initialAccountFilter }: Props) {
  const { ds, db, today, toast, confirm } = useApp();
  const { run } = useAction();
  const { ledgers, ctx } = useHistory();
  const [stored, setQuery] = usePersistedQuery(scope);
  const query = useMemo(() => (initialAccountFilter && !accountId && !stored.accountIds.length ? { ...stored, accountIds: [initialAccountFilter] } : stored), [stored, initialAccountFilter, accountId]);
  const [sheet, setSheet] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ initial?: Transaction; template?: Partial<Transaction> } | null>(null);
  const [refund, setRefund] = useState<Transaction | null>(null);

  const result = useMemo(() => runQuery(ds, ledgers, query, ctx, today, accountId), [ds, ledgers, query, ctx, today, accountId]);
  const account = accountId ? ds.accounts.find((a) => a.id === accountId) : undefined;
  const isCard = account?.type === 'credit_card';
  const keys = activeFilterKeys(query, Boolean(accountId));
  // the detail is looked up from the live result so it follows edits; if the row is gone (deleted) it closes itself
  const openRow: HistoryRow | undefined = open ? result.rows.find((r) => r.txn.id === open) ?? undefined : undefined;

  const chipLabel = (k: FilterKey): string => {
    switch (k) {
      case 'search': return `“${query.search.trim()}”`;
      case 'date': { if (query.datePreset !== 'custom') return DATE_PRESET_LABEL[query.datePreset]; const r = presetRange(query, today); return `${r.from ? formatDate(r.from) : 'Start'} – ${r.to ? formatDate(r.to) : 'Today'}`; }
      case 'accounts': return query.accountIds.map((id) => ctx.accountName(id)).join(', ');
      case 'types': return query.types.map((t) => TXN_LABEL[t]).join(', ');
      case 'categories': return query.categoryIds.length > 2 ? `${query.categoryIds.length} categories` : query.categoryIds.map((id) => ctx.categoryName(id)).join(', ');
      case 'merchant': return `Merchant: ${query.merchant}`;
      case 'methods': return query.paymentMethods.map((m) => PAYMENT_METHOD_LABEL[m]).join(', ');
      case 'amount': return `${query.minAmount !== undefined ? formatINR(query.minAmount) : '₹0'} – ${query.maxAmount !== undefined ? formatINR(query.maxAmount) : 'any'}`;
      case 'tags': return query.tags.map((t) => `#${t}`).join(' ');
      case 'receipt': return query.receipt === 'with' ? 'With receipt' : 'No receipt';
      case 'flags': return query.flags.map((f) => FLAG_LABEL[f]).join(', ');
    }
  };
  const filterCount = keys.filter((k) => k !== 'search').length + (query.sort !== 'date-desc' ? 1 : 0);

  const onDelete = async (t: Transaction) => {
    const ok = await confirm({ title: 'Delete transaction?', message: `${t.merchant || t.description || TXN_LABEL[t.type]} · ${formatINR(t.amount)} will be removed and account balances recalculated. You can undo right after.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    setOpen(null);
    const res = await run(() => deleteTransaction(db, t.id));
    if (res) toast('Transaction deleted', { action: { label: 'Undo', onClick: () => void run(() => restoreTransaction(db, res.value), { success: 'Restored' }) } });
  };
  const onReverse = async (t: Transaction) => {
    if (!t.toAccountId) return;
    const ok = await confirm({ title: 'Reverse this transfer?', message: `${formatINR(t.amount)} will be moved back from ${ctx.accountName(t.toAccountId)} to ${ctx.accountName(t.accountId)} as a new, linked transaction dated today. The original stays in the history.`, confirmLabel: 'Reverse transfer' });
    if (!ok) return;
    const now = new Date();
    const res = await run(() => createTransaction(db, {
      type: 'transfer', amount: t.amount, date: today, time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      accountId: t.toAccountId!, toAccountId: t.accountId, merchant: '', description: `Reversal of transfer on ${formatDate(t.date)}`, notes: '', tags: ['reversal', ...t.tags.filter((g) => g === 'card-bill')], reversalOf: t.id,
    }, { acknowledgeDuplicates: true }), { success: 'Transfer reversed' });
    if (res) setOpen(null);
  };
  const exportCsv = async () => {
    try {
      const out = await saveTextFile('transactions.csv', exportTransactionsCsv(ds, result.rows.map((r) => r.txn)), 'text/csv');
      if (out !== 'cancelled') toast(`Exported ${result.count} transactions`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Export failed', { kind: 'error' }); }
  };

  const nothing = ds.transactions.length === 0 || (accountId && !(ledgers.get(accountId)?.length));
  let body: ReactNode;
  if (result.count) body = <HistoryList rows={result.rows} sort={query.sort} today={today} isCard={Boolean(isCard)} ctx={ctx} onOpen={(r) => setOpen(r.txn.id)} />;
  else if (nothing) body = <EmptyState title="No transactions yet">{accountId ? 'Transactions on this account will appear here, with a running balance.' : 'Add your first expense or income with the + button.'}</EmptyState>;
  else body = <EmptyState title="No matching transactions" action={<button className="btn" onClick={() => setQuery(emptyQuery())}>Reset all filters</button>}>Nothing matches these filters. Try removing one, or reset them all.</EmptyState>;

  return (
    <div className="history-view">
      <div className="sticky-bar">
        <div className="filter-bar">
          <div className="search">
            <IconSearch />
            <input className="input" type="search" aria-label="Search transactions" placeholder="Search transactions" enterKeyHint="search" value={query.search} onChange={(e) => setQuery({ ...query, search: e.target.value })} />
          </div>
          <button className="btn filter-btn" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-label={`Filters${filterCount ? `, ${filterCount} active` : ''}`}>
            <IconFilter />
            Filter{filterCount > 0 && <span className="badge">{filterCount}</span>}
          </button>
        </div>
        {keys.length > 0 && (
          <div className="chips" aria-label="Active filters">
            {keys.map((k) => <button key={k} className="chip-x" onClick={() => setQuery(clearFilter(query, k))} aria-label={`Remove filter ${chipLabel(k)}`}>{chipLabel(k)} <span aria-hidden="true">✕</span></button>)}
            <button className="btn sm ghost" onClick={() => setQuery({ ...emptyQuery(), sort: query.sort })}>Clear all</button>
          </div>
        )}
      </div>
      <div className="summary-line" aria-live="polite">
        <span><strong>{result.count}</strong> transaction{result.count === 1 ? '' : 's'}</span>
        <button className="btn sm ghost" onClick={() => void exportCsv()} disabled={!result.count} aria-label="Export these transactions as CSV">Export CSV</button>
      </div>
      <div className="in-out" aria-label="Totals for these transactions">
        <div><span className="l">Money in</span><strong className="num pos">{formatINR(result.incoming)}</strong></div>
        <div><span className="l">Money out</span><strong className="num">{formatINR(result.outgoing)}</strong></div>
      </div>
      {body}
      {sheet && <FilterSheet query={query} fixedAccountId={accountId} ledgers={ledgers} ctx={ctx} onApply={setQuery} onClose={() => setSheet(false)} />}
      {openRow && (
        <TxnDetail row={openRow} ledgers={ledgers} refunded={ctx.refunded.has(openRow.txn.id)} onClose={() => setOpen(null)}
          actions={{
            onEdit: (t) => { setOpen(null); setEditor({ initial: t }); },
            onDuplicate: (t) => { setOpen(null); setEditor({ template: { ...t, id: undefined, receipt: undefined, reversalOf: undefined } }); },
            onDelete: (t) => void onDelete(t),
            onRefund: (t) => { setOpen(null); setRefund(t); },
            onReverse: (t) => void onReverse(t),
          }} />
      )}
      {editor && (
        <Modal title={editor.initial ? 'Edit transaction' : 'New transaction'} onClose={() => setEditor(null)}>
          <TxnForm initial={editor.initial} template={editor.template} onDone={() => setEditor(null)} />
        </Modal>
      )}
      {refund && <RefundDialog txn={refund} onClose={() => setRefund(null)} />}
    </div>
  );
}
