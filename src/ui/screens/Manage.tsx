import { useState } from 'react';
import { formatINR, parseRupees } from '../../domain/money';
import { applyTemplate, deleteTemplate, removeCategory, saveCategory, saveTemplate, templateTxnId, unarchiveCategory } from '../../services/ledgerService';
import { useAction, useApp } from '../AppContext';
import { AccountSelect, CategorySelect, Field, MoneyInput } from '../components/Form';
import { EmptyState, PageHead } from '../components/Misc';
import { IconTile, lookFor } from '../components/CatIcon';

export function Manage() {
  const { ds, db, today, confirm } = useApp();
  const { busy, run } = useAction();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [tpl, setTpl] = useState({ name: '', amount: '', accountId: '', categoryId: '', merchant: '', day: '1' });
  const [tplErr, setTplErr] = useState<string | null>(null);
  const month = today.slice(0, 7);

  const addCat = async () => { const r = await run(() => saveCategory(db, { name, kind }), { success: 'Category added' }); if (r) setName(''); };
  const delCat = async (id: string, label: string) => {
    if (!(await confirm({ title: 'Remove category?', message: `"${label}" will be deleted if unused, otherwise archived (kept on old transactions, hidden from pickers).`, confirmLabel: 'Remove', danger: true }))) return;
    await run(() => removeCategory(db, id));
  };
  const addTpl = async () => {
    setTplErr(null);
    let amount: number;
    try { amount = parseRupees(tpl.amount); } catch (e) { return setTplErr(e instanceof Error ? e.message : 'Invalid amount'); }
    const r = await run(() => saveTemplate(db, { name: tpl.name || tpl.merchant, amount, accountId: tpl.accountId, categoryId: tpl.categoryId, merchant: tpl.merchant, description: '', dayOfMonth: Number(tpl.day) || 1, active: true }), { success: 'Template saved', onError: setTplErr });
    if (r) setTpl({ name: '', amount: '', accountId: tpl.accountId, categoryId: '', merchant: '', day: '1' });
  };

  return (
    <div className="stack">
      <PageHead title="Categories & recurring" />
      <div className="grid cols-2">
        <div className="card">
          <h2>Categories</h2>
          <div className="add-row">
            <Field label="New category" htmlFor="cat-name"><input id="cat-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></Field>
            <Field label="Kind" htmlFor="cat-kind"><select id="cat-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as 'expense' | 'income')}><option value="expense">Expense</option><option value="income">Income</option></select></Field>
            <button className="btn primary" disabled={busy || !name.trim()} onClick={() => void addCat()}>Add</button>
          </div>
          <div className="list" style={{ marginTop: 10 }}>
            {ds.categories.map((c) => (
              <div className="list-item" key={c.id}>
                <IconTile icon={lookFor({ type: c.kind === 'income' ? 'income' : 'expense', categoryId: c.id, tags: [] }).icon} color={lookFor({ type: c.kind === 'income' ? 'income' : 'expense', categoryId: c.id, tags: [] }).color} size="sm" />
                <span className="grow"><div className="title">{c.name}</div><div className="muted small">{c.kind === 'income' ? 'Income' : 'Expense'}{c.system ? ' · built-in' : ''}{c.archived ? ' · archived' : ''}</div></span>
                {c.archived ? <button className="btn sm" onClick={() => void run(() => unarchiveCategory(db, c.id))}>Restore</button> : c.id !== 'cat-emi-payments' && <button className="btn sm danger" onClick={() => void delCat(c.id, c.name)}>Remove</button>}
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h2>Monthly recurring expenses</h2>
          <p className="small muted">Templates create one expense when you apply them. Each template can be applied only once per month, so you can never double-count rent or subscriptions.</p>
          <div className="form-grid">
            <Field label="Name" htmlFor="tp-name"><input id="tp-name" className="input" value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} /></Field>
            <Field label="Amount" htmlFor="tp-amt"><MoneyInput id="tp-amt" value={tpl.amount} onChange={(e) => setTpl({ ...tpl, amount: e.target.value })} /></Field>
            <Field label="Account" htmlFor="tp-acc"><AccountSelect id="tp-acc" value={tpl.accountId} onChange={(v) => setTpl({ ...tpl, accountId: v })} /></Field>
            <Field label="Category" htmlFor="tp-cat"><CategorySelect id="tp-cat" value={tpl.categoryId} onChange={(v) => setTpl({ ...tpl, categoryId: v })} kind="expense" /></Field>
            <Field label="Merchant" htmlFor="tp-mer"><input id="tp-mer" className="input" value={tpl.merchant} onChange={(e) => setTpl({ ...tpl, merchant: e.target.value })} /></Field>
            <Field label="Day of month" htmlFor="tp-day"><input id="tp-day" className="input" type="number" min={1} max={31} value={tpl.day} onChange={(e) => setTpl({ ...tpl, day: e.target.value })} /></Field>
          </div>
          {tplErr && <div className="banner bad" role="alert" style={{ marginTop: 8 }}>{tplErr}</div>}
          <div className="dialog-foot" style={{ justifyContent: 'flex-start' }}><button className="btn primary" disabled={busy} onClick={() => void addTpl()}>Save template</button></div>
          {ds.templates.length === 0 ? <EmptyState title="No templates yet" /> : (
            <div className="list">
              {ds.templates.map((t) => {
                const applied = ds.transactions.some((x) => x.id === templateTxnId(t.id, month));
                return (
                  <div className="list-item" key={t.id}>
                    <div className="grow"><div className="title">{t.name}</div><div className="muted small">{formatINR(t.amount)} · day {t.dayOfMonth} · {ds.accounts.find((a) => a.id === t.accountId)?.name}</div></div>
                    <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <button className="btn sm" disabled={applied || busy} onClick={() => void run(() => applyTemplate(db, t.id, month), { success: `Applied for ${month}` })}>{applied ? `Applied ${month}` : `Apply for ${month}`}</button>
                    <button className="btn sm danger" onClick={() => void run(() => deleteTemplate(db, t.id), { success: 'Template deleted' })}>Delete</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
