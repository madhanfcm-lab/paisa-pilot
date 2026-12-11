import { useRef, useState } from 'react';
import type { Transaction } from '../../domain/types';
import { formatDate } from '../../domain/dates';
import { lentSummary } from '../../domain/lent';
import type { PersonLent } from '../../domain/lent';
import { formatINR, paiseToInput, parseRupees } from '../../domain/money';
import { deleteTransaction, recordLending } from '../../services/ledgerService';
import { newId } from '../../services/util';
import { useAction, useApp } from '../AppContext';
import { AccountSelect, Field, MoneyInput } from '../components/Form';
import { Amount, EmptyState, PageHead } from '../components/Misc';
import { Modal } from '../components/Modal';

type Dialog = { kind: 'lend'; person?: string } | { kind: 'lend_return'; person: PersonLent };

export function Lent() {
  const { ds, db, confirm } = useApp();
  const { run } = useAction();
  const people = lentSummary(ds.transactions);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const totalOut = people.reduce((s, p) => s + Math.max(0, p.outstanding), 0);
  const owing = people.filter((p) => p.outstanding > 0);
  const settled = people.filter((p) => p.outstanding <= 0);
  const canLend = ds.accounts.some((a) => !a.archived && a.type !== 'credit_card');

  const removeEntry = async (t: Transaction) => {
    const ok = await confirm({ title: 'Delete this entry?', message: `${t.type === 'lend' ? 'Lent' : 'Received'} ${formatINR(t.amount)} on ${formatDate(t.date)}. The account balance is recalculated.`, confirmLabel: 'Delete', danger: true });
    if (ok) await run(() => deleteTransaction(db, t.id), { success: 'Entry deleted' });
  };

  return (
    <div className="stack">
      <PageHead title="Money lent">
        <button className="btn primary" disabled={!canLend} onClick={() => setDialog({ kind: 'lend' })}>Lend money</button>
      </PageHead>

      <div className="hero hero-sm">
        <div className="hero-label">Friends owe you</div>
        <div className="hero-value num">{formatINR(totalOut)}</div>
        <div className="hero-sub">{owing.length ? `${owing.length} ${owing.length === 1 ? 'person' : 'people'} · not counted as spending or income` : 'Nobody owes you right now'}</div>
      </div>

      {people.length === 0 ? (
        <div className="card">
          <EmptyState title="No money lent yet" action={<button className="btn primary" disabled={!canLend} onClick={() => setDialog({ kind: 'lend' })}>Lend money</button>}>
            Record money you give to a friend or someone else from your savings. It leaves the account but is not an expense — you can mark it returned later.
          </EmptyState>
        </div>
      ) : (
        <>
          {owing.length > 0 && <div className="section-title">Still to receive</div>}
          <div className="stack" style={{ gap: 10 }}>
            {owing.map((p) => <PersonCard key={p.key} p={p} open={open === p.key} onToggle={() => setOpen(open === p.key ? null : p.key)} onReturn={() => setDialog({ kind: 'lend_return', person: p })} onLend={() => setDialog({ kind: 'lend', person: p.name })} onDelete={(t) => void removeEntry(t)} />)}
          </div>
          {settled.length > 0 && <div className="section-title">Settled</div>}
          <div className="stack" style={{ gap: 10 }}>
            {settled.map((p) => <PersonCard key={p.key} p={p} open={open === p.key} onToggle={() => setOpen(open === p.key ? null : p.key)} onLend={() => setDialog({ kind: 'lend', person: p.name })} onDelete={(t) => void removeEntry(t)} />)}
          </div>
        </>
      )}
      {dialog && <LendDialog dialog={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

function PersonCard({ p, open, onToggle, onReturn, onLend, onDelete }: { p: PersonLent; open: boolean; onToggle: () => void; onReturn?: () => void; onLend: () => void; onDelete: (t: Transaction) => void }) {
  const { ds } = useApp();
  const acc = (id: string) => ds.accounts.find((a) => a.id === id)?.name ?? 'Unknown';
  const entries = [...p.entries].sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
  return (
    <div className="card person">
      <div className="person-top">
        <div className="avatar" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</div>
        <div className="grow">
          <div className="title">{p.name}</div>
          <div className="muted small">Lent {formatINR(p.lent)} · received {formatINR(p.returned)}</div>
        </div>
        <div className="person-amt">
          <Amount value={Math.max(0, p.outstanding)} />
          <div className="muted small">{p.outstanding > 0 ? 'owes you' : 'settled'}</div>
        </div>
      </div>
      <div className="person-actions">
        {onReturn && <button className="btn sm primary" onClick={onReturn}>Received</button>}
        <button className="btn sm" onClick={onLend}>Lend more</button>
        <button className="btn sm ghost" onClick={onToggle} aria-expanded={open}>{open ? 'Hide history' : `History (${entries.length})`}</button>
      </div>
      {open && (
        <div className="list" style={{ marginTop: 8 }}>
          {entries.map((t) => (
            <div className="list-item" key={t.id}>
              <div className="grow">
                <div className="title">{t.type === 'lend' ? 'Lent' : 'Received'}{t.description && !/^(Lent to|Received from)/.test(t.description) ? ` · ${t.description}` : ''}</div>
                <div className="muted small">{formatDate(t.date)} · {acc(t.accountId)}</div>
              </div>
              <Amount value={t.type === 'lend' ? -t.amount : t.amount} signed />
              <button className="btn sm ghost danger" aria-label={`Delete entry of ${formatINR(t.amount)}`} onClick={() => onDelete(t)}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LendDialog({ dialog, onClose }: { dialog: Dialog; onClose: () => void }) {
  const { ds, db, today, balances } = useApp();
  const { busy, run } = useAction();
  const idRef = useRef(newId('txn'));
  const isReturn = dialog.kind === 'lend_return';
  const fixedPerson = dialog.kind === 'lend_return' ? dialog.person.name : (dialog.person ?? '');
  const [person, setPerson] = useState(fixedPerson);
  const [amount, setAmount] = useState(dialog.kind === 'lend_return' ? paiseToInput(Math.max(0, dialog.person.outstanding)) : '');
  const [accountId, setAccountId] = useState(ds.preferences.defaultAccountId && ds.accounts.find((a) => a.id === ds.preferences.defaultAccountId)?.type !== 'credit_card' ? (ds.preferences.defaultAccountId ?? '') : (ds.accounts.find((a) => !a.archived && a.type !== 'credit_card')?.id ?? ''));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const acct = ds.accounts.find((a) => a.id === accountId);
  const known = lentSummary(ds.transactions).map((p) => p.name);

  const submit = async () => {
    setErr(null);
    let p: number;
    try { p = parseRupees(amount); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid amount'); }
    if (p <= 0) return setErr('Amount must be greater than zero');
    if (!person.trim()) return setErr('Enter the person’s name');
    if (!accountId) return setErr('Choose an account');
    const r = await run(() => recordLending(db, { id: idRef.current, kind: dialog.kind, person, accountId, amount: p, date, note }), { success: isReturn ? 'Repayment recorded' : 'Recorded', onError: setErr });
    if (r) onClose();
  };

  return (
    <Modal title={isReturn ? `Received from ${fixedPerson}` : 'Lend money'} onClose={onClose} narrow>
      <div className="sheet-form">
        {!isReturn && (
          <Field label="Who is it for?" htmlFor="ln-person">
            <input id="ln-person" className="input" list="known-people" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Friend’s name" maxLength={60} autoComplete="off" />
            <datalist id="known-people">{known.map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
        )}
        {isReturn && dialog.kind === 'lend_return' && <p className="muted small" style={{ margin: 0 }}>{fixedPerson} still owes you <strong>{formatINR(dialog.person.outstanding)}</strong>.</p>}
        <Field label="Amount" htmlFor="ln-amt"><MoneyInput id="ln-amt" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label={isReturn ? 'Received into' : 'Given from'} htmlFor="ln-acc"><AccountSelect id="ln-acc" value={accountId} onChange={setAccountId} hideCards /></Field>
        {acct && !isReturn && <p className="small muted" style={{ margin: 0 }}>Balance in {acct.name}: {formatINR(balances.get(acct.id) ?? 0)}</p>}
        <Field label="Date" htmlFor="ln-date"><input id="ln-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Note (optional)" htmlFor="ln-note"><input id="ln-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={isReturn ? 'e.g. UPI' : 'e.g. for rent, medical…'} maxLength={200} /></Field>
        {!isReturn && <p className="small muted" style={{ margin: 0 }}>This reduces the account balance but is <strong>not</strong> counted as spending. Mark it returned later with “Received”.</p>}
        {err && <div className="banner bad" role="alert" style={{ whiteSpace: 'pre-line' }}>{err}</div>}
      </div>
      <div className="dialog-foot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : isReturn ? 'Record repayment' : 'Lend money'}</button>
      </div>
    </Modal>
  );
}
