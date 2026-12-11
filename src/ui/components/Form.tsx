import { forwardRef } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { useApp } from '../AppContext';
import type { TxnType } from '../../domain/types';

export function Field({ label, error, children, wide, htmlFor, hint }: { label: string; error?: string; children: ReactNode; wide?: boolean; htmlFor?: string; hint?: string }) {
  return (
    <div className={`field${wide ? ' wide' : ''}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="err" role="alert">{error}</span>}
    </div>
  );
}

/** Currency text input. The value stays a string; convert with parseRupees() on submit. */
export const MoneyInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function MoneyInput(
  { invalid, ...rest },
  ref,
) {
  return (
    <div className="prefix">
      <span aria-hidden="true">₹</span>
      <input ref={ref} className="input" inputMode="decimal" autoComplete="off" placeholder="0.00" aria-invalid={invalid || undefined} {...rest} />
    </div>
  );
});

export function AccountSelect({ id, value, onChange, includeArchived, exclude, hideCards }: { id?: string; value: string; onChange: (v: string) => void; includeArchived?: boolean; exclude?: string; hideCards?: boolean }) {
  const { ds, balances } = useApp();
  const list = ds.accounts.filter((a) => (includeArchived || !a.archived || a.id === value) && a.id !== exclude && !(hideCards && a.type === 'credit_card'));
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Select account…</option>
      {list.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}{a.archived ? ' (archived)' : ''} — {a.type === 'credit_card' ? `owed ${formatBal(Math.max(0, -(balances.get(a.id) ?? 0)))}` : formatBal(balances.get(a.id) ?? 0)}
        </option>
      ))}
    </select>
  );
}

import { formatINR } from '../../domain/money';
const formatBal = formatINR;

export function CategorySelect({ id, value, onChange, kind, all }: { id?: string; value: string; onChange: (v: string) => void; kind?: 'expense' | 'income'; all?: boolean }) {
  const { ds } = useApp();
  const list = ds.categories.filter((c) => (all || !c.archived || c.id === value) && (!kind || c.kind === kind));
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{all ? 'All categories' : 'Select category…'}</option>
      {list.map((c) => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export const TXN_TYPE_LABEL: Record<TxnType, string> = { expense: 'Expense', income: 'Income', transfer: 'Transfer', refund: 'Refund', adjustment: 'Adjustment', lend: 'Money lent', lend_return: 'Repayment received' };
