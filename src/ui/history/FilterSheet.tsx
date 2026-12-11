import { useMemo, useState } from 'react';
import type { PaymentMethod, TxnType } from '../../domain/types';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from '../../domain/types';
import { DATE_PRESET_LABEL, FLAG_LABEL, emptyQuery, runQuery } from '../../domain/history';
import type { DatePreset, LedgerEntry, QueryContext, ReceiptFilter, SortKey, TxnFlag, TxnQuery } from '../../domain/history';
import { formatINR, paiseToInput, tryParseRupees } from '../../domain/money';
import { TXN_LABEL } from '../../domain/labels';
import { useApp } from '../AppContext';
import { Modal } from '../components/Modal';

const PRESETS: DatePreset[] = ['today', 'yesterday', 'last7', 'last30', 'thisMonth', 'lastMonth', 'last3Months', 'last6Months', 'thisYear', 'prevYear', 'all', 'custom'];
const SORTS: { v: SortKey; l: string }[] = [
  { v: 'date-desc', l: 'Newest first' }, { v: 'date-asc', l: 'Oldest first' }, { v: 'amount-desc', l: 'Highest amount' }, { v: 'amount-asc', l: 'Lowest amount' },
];

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: { v: T; l: string }[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset className="fs">
      <legend>{label}{value.length > 0 && <span className="badge">{value.length}</span>}</legend>
      <div className="chip-grid">
        {options.map((o) => (
          <button key={o.v} type="button" className={`chip-toggle${value.includes(o.v) ? ' on' : ''}`} aria-pressed={value.includes(o.v)} onClick={() => onChange(toggle(value, o.v))}>{o.l}</button>
        ))}
      </div>
    </fieldset>
  );
}

interface Props {
  query: TxnQuery;
  fixedAccountId?: string;
  ledgers: Map<string, LedgerEntry[]>;
  ctx: QueryContext;
  onApply: (q: TxnQuery) => void;
  onClose: () => void;
}

/** Bottom sheet (the shared Modal is a bottom sheet on phones). Edits a draft; nothing changes until Apply. */
export function FilterSheet({ query, fixedAccountId, ledgers, ctx, onApply, onClose }: Props) {
  const { ds, today } = useApp();
  const [q, setQ] = useState<TxnQuery>(query);
  const [min, setMin] = useState(query.minAmount !== undefined ? paiseToInput(query.minAmount) : '');
  const [max, setMax] = useState(query.maxAmount !== undefined ? paiseToInput(query.maxAmount) : '');
  const set = (patch: Partial<TxnQuery>) => setQ((p) => ({ ...p, ...patch }));
  const draft = useMemo<TxnQuery>(() => ({ ...q, minAmount: tryParseRupees(min) ?? undefined, maxAmount: tryParseRupees(max) ?? undefined }), [q, min, max]);
  const preview = useMemo(() => runQuery(ds, ledgers, draft, ctx, today, fixedAccountId), [ds, ledgers, draft, ctx, today, fixedAccountId]);
  const tags = useMemo(() => [...new Set(ds.transactions.flatMap((t) => t.tags))].sort(), [ds.transactions]);
  const cats = useMemo(() => [...ds.categories].sort((a, b) => a.name.localeCompare(b.name)), [ds.categories]);
  const reset = () => { setQ({ ...emptyQuery(), search: q.search }); setMin(''); setMax(''); };
  const badAmount = (min !== '' && tryParseRupees(min) === null) || (max !== '' && tryParseRupees(max) === null) || (draft.minAmount !== undefined && draft.maxAmount !== undefined && draft.minAmount > draft.maxAmount);

  return (
    <Modal title="Filter & sort" onClose={onClose}>
      <div className="sheet-form filter-sheet">
        <fieldset className="fs">
          <legend>Sort by</legend>
          <div className="chip-grid">
            {SORTS.map((s) => <button key={s.v} type="button" className={`chip-toggle${q.sort === s.v ? ' on' : ''}`} aria-pressed={q.sort === s.v} onClick={() => set({ sort: s.v })}>{s.l}</button>)}
          </div>
        </fieldset>
        <fieldset className="fs">
          <legend>Date</legend>
          <div className="chip-grid">
            {PRESETS.map((p) => <button key={p} type="button" className={`chip-toggle${q.datePreset === p ? ' on' : ''}`} aria-pressed={q.datePreset === p} onClick={() => set({ datePreset: p })}>{DATE_PRESET_LABEL[p]}</button>)}
          </div>
          {q.datePreset === 'custom' && (
            <div className="two-col" style={{ marginTop: 8 }}>
              <label className="field"><span className="label">From</span><input className="input" type="date" value={q.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
              <label className="field"><span className="label">To</span><input className="input" type="date" value={q.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
            </div>
          )}
        </fieldset>
        {!fixedAccountId && <Chips label="Accounts" options={ds.accounts.map((a) => ({ v: a.id, l: a.name }))} value={q.accountIds} onChange={(accountIds) => set({ accountIds })} />}
        <Chips<TxnType> label="Transaction type" options={(Object.keys(TXN_LABEL) as TxnType[]).map((v) => ({ v, l: TXN_LABEL[v] }))} value={q.types} onChange={(types) => set({ types })} />
        <Chips label="Categories" options={cats.map((c) => ({ v: c.id, l: c.name }))} value={q.categoryIds} onChange={(categoryIds) => set({ categoryIds })} />
        <label className="field"><span className="label">Merchant contains</span><input className="input" value={q.merchant} onChange={(e) => set({ merchant: e.target.value })} placeholder="e.g. Swiggy" /></label>
        <Chips<PaymentMethod> label="Payment method" options={PAYMENT_METHODS.map((v) => ({ v, l: PAYMENT_METHOD_LABEL[v] }))} value={q.paymentMethods} onChange={(paymentMethods) => set({ paymentMethods })} />
        <div className="two-col">
          <label className="field"><span className="label">Min amount (₹)</span><input className="input" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} aria-invalid={badAmount} /></label>
          <label className="field"><span className="label">Max amount (₹)</span><input className="input" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} aria-invalid={badAmount} /></label>
        </div>
        {badAmount && <div className="banner bad" role="alert">Enter valid amounts, with minimum not above maximum.</div>}
        {tags.length > 0 && <Chips label="Tags" options={tags.map((v) => ({ v, l: `#${v}` }))} value={q.tags} onChange={(t) => set({ tags: t })} />}
        <fieldset className="fs">
          <legend>Receipt</legend>
          <div className="chip-grid">
            {([['any', 'Any'], ['with', 'With receipt'], ['without', 'No receipt']] as [ReceiptFilter, string][]).map(([v, l]) => <button key={v} type="button" className={`chip-toggle${q.receipt === v ? ' on' : ''}`} aria-pressed={q.receipt === v} onClick={() => set({ receipt: v })}>{l}</button>)}
          </div>
        </fieldset>
        <Chips<TxnFlag> label="Status" options={(Object.keys(FLAG_LABEL) as TxnFlag[]).map((v) => ({ v, l: FLAG_LABEL[v] }))} value={q.flags} onChange={(flags) => set({ flags })} />
      </div>
      <div className="sheet-foot">
        <div className="small muted" aria-live="polite">{preview.count} match{preview.count === 1 ? '' : 'es'} · in {formatINR(preview.incoming)} · out {formatINR(preview.outgoing)}</div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={reset}>Reset all</button>
          <button className="btn primary" disabled={badAmount} onClick={() => { onApply(draft); onClose(); }}>Apply</button>
        </div>
      </div>
    </Modal>
  );
}
