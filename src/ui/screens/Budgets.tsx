import { useMemo, useState } from 'react';
import { budgetStatuses } from '../../domain/metrics';
import { parts } from '../../domain/dates';
import { formatINR, parseRupees } from '../../domain/money';
import { deleteBudget, setBudget } from '../../services/ledgerService';
import { useAction, useApp } from '../AppContext';
import { Field, MoneyInput } from '../components/Form';
import { Amount, EmptyState, PageHead } from '../components/Misc';
import { MonthPicker } from '../components/MonthPicker';

export function Budgets() {
  const { ds, today, db } = useApp();
  const { busy, run } = useAction();
  const t = parts(today);
  const [ym, setYm] = useState({ y: t.y, m: t.m });
  const [cat, setCat] = useState('');
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const key = `${ym.y}-${String(ym.m).padStart(2, '0')}`;
  const statuses = useMemo(() => budgetStatuses(ds, ym.y, ym.m), [ds, ym]);
  const name = (id?: string) => (id ? (ds.categories.find((c) => c.id === id)?.name ?? 'Unknown') : 'Total spending');

  const save = async () => {
    setErr(null);
    let p: number;
    try { p = parseRupees(amount); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid amount'); }
    const r = await run(() => setBudget(db, key, cat || undefined, p), { success: 'Budget saved', onError: setErr });
    if (r) setAmount('');
  };
  return (
    <div className="stack">
      <PageHead title="Budgets"><MonthPicker year={ym.y} month={ym.m} onChange={(y, m) => setYm({ y, m })} /></PageHead>
      <div className="card">
        <h2>Set a budget for this month</h2>
        <div className="form-grid">
          <Field label="Applies to" htmlFor="bd-cat">
            <select id="bd-cat" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Total spending</option>
              {ds.categories.filter((c) => c.kind === 'expense' && !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Planned amount" htmlFor="bd-amt"><MoneyInput id="bd-amt" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        </div>
        {err && <div className="banner bad" role="alert" style={{ marginTop: 10 }}>{err}</div>}
        <div className="dialog-foot" style={{ justifyContent: 'flex-start' }}><button className="btn primary" disabled={busy} onClick={() => void save()}>Save budget</button></div>
        <p className="small muted">Setting a budget again for the same target replaces it. Spending is net of refunds and includes EMI payments.</p>
      </div>
      <div className="card">
        {statuses.length === 0 ? <EmptyState title="No budgets for this month">Add a total or per-category budget above.</EmptyState> : (
          <div className="stack">
            {statuses.map((b) => (
              <div key={b.budgetId}>
                <div className="row between">
                  <strong>{name(b.categoryId)}</strong>
                  <span className="row">
                    {b.state === 'over' && <span className="chip bad">Over budget</span>}
                    {b.state === 'warning' && <span className="chip warn">Nearly used</span>}
                    <button className="btn sm danger" onClick={() => void run(() => deleteBudget(db, b.budgetId), { success: 'Budget removed' })}>Remove</button>
                  </span>
                </div>
                <div className={`progress ${b.state === 'over' ? 'over' : b.state === 'warning' ? 'warn' : ''}`} style={{ margin: '6px 0' }} role="progressbar" aria-valuenow={Math.min(b.pct, 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${name(b.categoryId)} budget used`}><div style={{ width: `${Math.min(b.pct, 100)}%` }} /></div>
                <div className="row between small muted">
                  <span>Planned {formatINR(b.planned)} · Actual {formatINR(b.actual)} · {b.pct}% used</span>
                  <span>{b.remaining >= 0 ? 'Remaining' : 'Over by'} <Amount value={Math.abs(b.remaining)} className={b.remaining < 0 ? 'neg' : ''} /></span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
