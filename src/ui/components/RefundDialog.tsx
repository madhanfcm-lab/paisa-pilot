import { useState } from 'react';
import type { Transaction } from '../../domain/types';
import { formatINR, parseRupees } from '../../domain/money';
import { refundTransaction } from '../../services/ledgerService';
import { useAction, useApp } from '../AppContext';
import { Field, MoneyInput } from './Form';
import { Modal } from './Modal';

export function RefundDialog({ txn, onClose }: { txn: Transaction; onClose: () => void }) {
  const { db } = useApp();
  const { busy, run } = useAction();
  const [amount, setAmount] = useState((txn.amount / 100).toFixed(2));
  const [date, setDate] = useState(new Date().toLocaleDateString('en-CA'));
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    let p: number;
    try { p = parseRupees(amount); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid amount'); }
    if (p <= 0) return setErr('Amount must be greater than zero');
    const r = await run(() => refundTransaction(db, txn.id, p, date, '12:00'), { success: 'Refund recorded', onError: setErr });
    if (r) onClose();
  };
  return (
    <Modal title="Record refund" onClose={onClose} narrow>
      <p className="muted small">Refund for {txn.merchant || txn.description} ({formatINR(txn.amount)}). It is credited to the same account and reduces that category's spending.</p>
      <div className="form-grid">
        <Field label="Refund amount" htmlFor="rf-a"><MoneyInput id="rf-a" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Date" htmlFor="rf-d"><input id="rf-d" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {err && <div className="banner bad" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      <div className="dialog-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => void submit()}>Record refund</button></div>
    </Modal>
  );
}
