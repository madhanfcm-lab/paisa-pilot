import { useRef, useState } from 'react';
import type { Account } from '../../domain/types';
import { formatINR, paiseToInput, parseRupees } from '../../domain/money';
import { payCardBill } from '../../services/ledgerService';
import { newId } from '../../services/util';
import { useAction, useApp } from '../AppContext';
import { AccountSelect, Field, MoneyInput } from './Form';
import { Modal } from './Modal';

export function PayBillDialog({ card, onClose }: { card: Account; onClose: () => void }) {
  const { ds, db, today, balances } = useApp();
  const { busy, run } = useAction();
  const owed = Math.max(0, -(balances.get(card.id) ?? 0));
  const idRef = useRef(newId('txn'));
  const [from, setFrom] = useState(ds.preferences.defaultAccountId && ds.preferences.defaultAccountId !== card.id ? ds.preferences.defaultAccountId : (ds.accounts.find((a) => !a.archived && a.type !== 'credit_card')?.id ?? ''));
  const [amount, setAmount] = useState(owed ? paiseToInput(owed) : '');
  const [date, setDate] = useState(today);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setErr(null);
    let p: number;
    try { p = parseRupees(amount); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid amount'); }
    if (p <= 0) return setErr('Amount must be greater than zero');
    if (!from) return setErr('Choose the account you are paying from');
    const r = await run(() => payCardBill(db, { id: idRef.current, cardId: card.id, fromAccountId: from, amount: p, date }), { success: 'Card bill payment recorded', onError: setErr });
    if (r) onClose();
  };
  return (
    <Modal title={`Pay ${card.name} bill`} onClose={onClose} narrow>
      <p className="small muted">Currently owed: <strong>{formatINR(owed)}</strong>. This is recorded as a transfer, so it is <strong>not</strong> counted as spending (the purchases already were).</p>
      <div className="form-grid">
        <Field label="Pay from" htmlFor="pb-from"><AccountSelect id="pb-from" value={from} onChange={setFrom} exclude={card.id} /></Field>
        <Field label="Amount" htmlFor="pb-amt"><MoneyInput id="pb-amt" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Date" htmlFor="pb-date"><input id="pb-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {err && <div className="banner bad" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      <div className="dialog-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => void submit()}>Record payment</button></div>
    </Modal>
  );
}
