import { useRef, useState } from 'react';
import type { EmiPayment, EmiPaymentKind, Loan } from '../../domain/types';
import { computeLoanState } from '../../domain/loans';
import { formatDate } from '../../domain/dates';
import { formatINR, paiseToInput, parseRupees } from '../../domain/money';
import { editPayment, recordPayment } from '../../services/emiService';
import { newId } from '../../services/util';
import { useAction, useApp } from '../AppContext';
import { AccountSelect, Field, MoneyInput } from '../components/Form';
import { Modal } from '../components/Modal';

export function PaymentDialog({ loan, kind, editing, onClose }: { loan: Loan; kind: EmiPaymentKind; editing?: EmiPayment; onClose: () => void }) {
  const { ds, db, today, balances } = useApp();
  const { busy, run } = useAction();
  const idRef = useRef(newId('pay')); // fixed per dialog instance: re-submitting cannot create a second payment
  const state = computeLoanState(loan, ds.emiPayments, today);
  const row = editing ? state.rows.find((r) => r.number === editing.installmentNumber) : state.nextDue;
  const isExtra = (editing?.kind ?? kind) === 'prepayment';
  const dueNow = row ? (editing ? row.remaining + editing.amount : row.remaining) : 0;
  const [amount, setAmount] = useState(editing ? paiseToInput(editing.amount) : isExtra ? '' : paiseToInput(dueNow));
  const [date, setDate] = useState(editing?.date ?? today);
  const [accountId, setAccountId] = useState(editing?.accountId ?? ds.preferences.defaultAccountId ?? ds.accounts.find((a) => !a.archived)?.id ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  const acct = ds.accounts.find((a) => a.id === accountId);
  const bal = acct ? (balances.get(acct.id) ?? 0) + (editing && editing.accountId === acct.id ? editing.amount : 0) : undefined;

  const submit = async () => {
    setErr(null);
    let p: number;
    try { p = parseRupees(amount); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid amount'); }
    if (p <= 0) return setErr('Amount must be greater than zero');
    if (!accountId) return setErr('Choose the account used for payment');
    const r = await run(
      async () => {
        if (editing) await editPayment(db, editing.id, { amount: p, date, accountId, notes }, today);
        else await recordPayment(db, { id: idRef.current, loanId: loan.id, kind: isExtra ? 'prepayment' : 'installment', installmentNumber: isExtra ? undefined : row?.number, amount: p, date, accountId, notes }, today);
      },
      { success: editing ? 'Payment updated' : 'Payment recorded', onError: setErr },
    );
    if (r) onClose();
  };

  if (!editing && !isExtra && !row) return <Modal title="Record payment" onClose={onClose} narrow><p>This loan has no pending installments.</p></Modal>;
  const partial = !isExtra && row && Number(amount) > 0 && parseFloat(amount) * 100 < dueNow;
  return (
    <Modal title={editing ? 'Edit payment' : isExtra ? 'Extra principal payment' : 'Record EMI payment'} onClose={onClose}>
      <dl className="kv" style={{ marginBottom: 12 }}>
        <dt>Loan</dt><dd>{loan.name}{loan.lender ? ` · ${loan.lender}` : ''}</dd>
        {!isExtra && row && <><dt>Installment</dt><dd>#{row.number} of {state.totalInstallments}</dd><dt>Amount due</dt><dd className="num"><strong>{formatINR(dueNow)}</strong> of {formatINR(row.amount)}</dd><dt>Due date</dt><dd>{formatDate(row.dueDate)}{row.dueDate < today && <span className="chip bad" style={{ marginLeft: 8 }}>overdue</span>}</dd></>}
        {isExtra && <><dt>Est. principal</dt><dd className="num">{formatINR(state.estimatedPrincipal + (editing?.amount ?? 0))}</dd></>}
      </dl>
      {isExtra && <div className="banner" style={{ marginBottom: 12 }}>An extra payment goes entirely to principal. For standard reducing-balance loans the remaining schedule is shortened (same EMI, fewer installments). If your lender handles it differently, record the lender's balance under "Lender-confirmed balance".</div>}
      <div className="form-grid">
        <Field label="Paid from account" htmlFor="pm-acc"><AccountSelect id="pm-acc" value={accountId} onChange={setAccountId} /></Field>
        <Field label="Amount paid" htmlFor="pm-amt"><MoneyInput id="pm-amt" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Payment date" htmlFor="pm-date"><input id="pm-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Notes" htmlFor="pm-notes"><input id="pm-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {bal !== undefined && acct && <p className="small muted">Balance in {acct.name}: {formatINR(bal)}{acct.allowOverdraft ? ' (overdraft allowed)' : ''}</p>}
      {partial && <div className="banner warn">Partial payment: the installment stays pending until the rest ({formatINR(dueNow - Math.round(parseFloat(amount) * 100))}) is paid.</div>}
      {err && <div className="banner bad" role="alert" style={{ marginTop: 10, whiteSpace: 'pre-line' }}>{err}</div>}
      <div className="dialog-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Record payment'}</button></div>
    </Modal>
  );
}
