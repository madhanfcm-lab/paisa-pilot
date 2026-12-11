import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Account, AccountType } from '../../domain/types';
import { isValidDate } from '../../domain/dates';
import { paiseToInput, parseRupees, tryParseRupees } from '../../domain/money';
import { createAccount, updateAccount } from '../../services/ledgerService';
import { useAction, useApp } from '../AppContext';
import { Field, MoneyInput } from '../components/Form';
import { AccountCard } from '../components/AccountCard';
import { Money } from '../components/Money';
import { useHistory } from '../history/useHistory';
import { EmptyState, PageHead } from '../components/Misc';
import { Modal } from '../components/Modal';

export const ACCOUNT_LABEL: Record<AccountType, string> = { cash: 'Cash in hand', wallet: 'Digital wallet', savings: 'Savings account', current: 'Current account', credit_card: 'Credit card', other: 'Other / custom' };

const dayField = z.string().refine((v) => v === '' || (/^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= 31), 'Day 1–31');
const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  type: z.enum(['cash', 'wallet', 'savings', 'current', 'credit_card', 'other']),
  openingBalance: z.string().refine((v) => tryParseRupees(v) !== null, 'Enter a valid amount'),
  openingDate: z.string().refine(isValidDate, 'Enter a valid date'),
  allowOverdraft: z.boolean(),
  creditLimit: z.string(),
  statementDay: dayField,
  dueDay: dayField,
  notes: z.string().max(500),
}).superRefine((v, ctx) => {
  if (v.type !== 'credit_card') return;
  const lim = tryParseRupees(v.creditLimit);
  if (!lim || lim <= 0) ctx.addIssue({ code: 'custom', path: ['creditLimit'], message: 'Enter the credit limit' });
  else if ((tryParseRupees(v.openingBalance) ?? 0) > lim) ctx.addIssue({ code: 'custom', path: ['openingBalance'], message: 'Amount owed is above the credit limit' });
  if ((tryParseRupees(v.openingBalance) ?? 0) < 0) ctx.addIssue({ code: 'custom', path: ['openingBalance'], message: 'Enter the amount owed as a positive number' });
});
type Values = z.infer<typeof schema>;

export function AccountForm({ initial, onDone }: { initial?: Account; onDone: () => void }) {
  const { db } = useApp();
  const { busy, run } = useAction();
  const [err, setErr] = useState<string | null>(null);
  const { register, handleSubmit, watch, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: initial?.name ?? '', type: initial?.type ?? 'savings', openingBalance: initial ? paiseToInput(initial.type === 'credit_card' ? -initial.openingBalance : initial.openingBalance) : '0', creditLimit: initial?.creditLimit ? paiseToInput(initial.creditLimit) : '', statementDay: initial?.statementDay ? String(initial.statementDay) : '', dueDay: initial?.dueDay ? String(initial.dueDay) : '', openingDate: initial?.openingDate ?? new Date().toLocaleDateString('en-CA'), allowOverdraft: initial?.allowOverdraft ?? false, notes: initial?.notes ?? '' },
  });
  const isCard = watch('type') === 'credit_card';
  const submit = handleSubmit(async (v) => {
    const card = v.type === 'credit_card';
    const data = {
      name: v.name.trim(), type: v.type, openingBalance: card ? -parseRupees(v.openingBalance) : parseRupees(v.openingBalance), openingDate: v.openingDate,
      allowOverdraft: card ? false : v.allowOverdraft, notes: v.notes,
      creditLimit: card ? parseRupees(v.creditLimit) : undefined, statementDay: card && v.statementDay ? Number(v.statementDay) : undefined, dueDay: card && v.dueDay ? Number(v.dueDay) : undefined,
    };
    const r = await run(async () => { if (initial) await updateAccount(db, { ...initial, ...data }); else await createAccount(db, data); }, { success: initial ? 'Account updated' : 'Account created', onError: setErr });
    if (r) onDone();
  });
  return (
    <form onSubmit={submit} noValidate aria-label="Account form">
      <div className="form-grid">
        <Field label="Account name" htmlFor="ac-name" error={errors.name?.message} hint="e.g. Cash at home, Wallet (Paytm), Office cash, HDFC Savings"><input id="ac-name" className="input" {...register('name')} aria-invalid={!!errors.name} autoFocus /></Field>
        <Field label="Type" htmlFor="ac-type"><select id="ac-type" className="input" {...register('type')}>{(Object.keys(ACCOUNT_LABEL) as AccountType[]).map((t) => <option key={t} value={t}>{ACCOUNT_LABEL[t]}</option>)}</select></Field>
        <Field label={isCard ? 'Amount currently owed on the card' : 'Opening balance'} htmlFor="ac-bal" error={errors.openingBalance?.message}><MoneyInput id="ac-bal" {...register('openingBalance')} invalid={!!errors.openingBalance} /></Field>
        {isCard && (
          <>
            <Field label="Credit limit" htmlFor="ac-limit" error={errors.creditLimit?.message}><MoneyInput id="ac-limit" {...register('creditLimit')} invalid={!!errors.creditLimit} /></Field>
            <Field label="Statement day of month (optional)" htmlFor="ac-stmt" error={errors.statementDay?.message}><input id="ac-stmt" className="input" inputMode="numeric" {...register('statementDay')} /></Field>
            <Field label="Payment due day of month (optional)" htmlFor="ac-due" error={errors.dueDay?.message}><input id="ac-due" className="input" inputMode="numeric" {...register('dueDay')} /></Field>
          </>
        )}
        <Field label="Opening date" htmlFor="ac-date" error={errors.openingDate?.message}><input id="ac-date" type="date" className="input" {...register('openingDate')} /></Field>
        {!isCard && (
          <div className="field wide">
            <label className="row" style={{ fontWeight: 400, color: 'inherit' }}><input type="checkbox" {...register('allowOverdraft')} /> Allow this account to go below zero (overdraft)</label>
          </div>
        )}
        <Field label="Notes" htmlFor="ac-notes" wide><textarea id="ac-notes" className="input" rows={2} {...register('notes')} /></Field>
      </div>
      {isCard && <p className="small muted">Purchases on the card count as spending when you make them and add to the amount owed (up to the limit). Paying the bill is a transfer from a bank/cash account, so it is never counted as spending again.</p>}
      <p className="small muted">The opening balance is counted once, as of the opening date. Transactions cannot be dated before it. Fix mistakes with an adjustment transaction rather than changing history.</p>
      {err && <div className="banner bad" role="alert">{err}</div>}
      <div className="dialog-foot"><button type="button" className="btn" onClick={onDone}>Cancel</button><button className="btn primary" type="submit" disabled={busy}>Save</button></div>
    </form>
  );
}

export function Accounts() {
  const { ds, balances, today } = useApp();
  const { ledgers } = useHistory();
  const [edit, setEdit] = useState<'new' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const list = ds.accounts.filter((a) => showArchived || !a.archived);
  const cash = list.filter((a) => a.type !== 'credit_card' && !a.archived).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  return (
    <div className="stack">
      <PageHead title="Accounts">
        <label className="row small"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
        <button className="btn primary" onClick={() => setEdit('new')}>Add account</button>
      </PageHead>
      {list.length === 0 ? (
        <div className="card"><EmptyState title="No accounts yet" action={<button className="btn primary" onClick={() => setEdit('new')}>Add your first account</button>}>Add cash in hand and each bank account you use.</EmptyState></div>
      ) : (
        <>
          <section className="hero" aria-label="Available balance">
            <div className="hero-label">Available balance</div>
            <div className="num hero-value"><Money value={cash} /></div>
            <div className="hero-sub">Cash and bank accounts. Credit card debt is shown separately and never counted as cash.</div>
          </section>
          <div className="acct-list">
            {list.map((a) => <AccountCard key={a.id} account={a} balance={balances.get(a.id) ?? 0} ledger={ledgers.get(a.id)} today={today} />)}
          </div>
        </>
      )}
      {edit && <Modal title="New account" onClose={() => setEdit(null)}><AccountForm onDone={() => setEdit(null)} /></Modal>}
    </div>
  );
}
