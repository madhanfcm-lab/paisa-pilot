import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { EmiPayment, Loan } from '../../domain/types';
import { computeLoanState } from '../../domain/loans';
import { formatDate } from '../../domain/dates';
import { formatINR, parseRupees } from '../../domain/money';
import { addLenderConfirmation, deleteLoan, reversePayment, setLoanFlags } from '../../services/emiService';
import { useAction, useApp } from '../AppContext';
import { Field, MoneyInput } from '../components/Form';
import { Amount, EmptyState, LoanStatusChip, PageHead } from '../components/Misc';
import { Modal } from '../components/Modal';
import { FREQ_LABEL, LoanForm } from './LoanForm';
import { PayBillDialog } from '../components/PayBillDialog';
import { formatCardCycle } from '../../domain/cards';
import type { Account } from '../../domain/types';
import { PaymentDialog } from './PaymentDialog';

function StatRow({ label, hint, value, tone }: { label: string; hint?: string; value: string; tone?: 'neg' }) {
  return (
    <div className="row-link static">
      <div className="grow"><div className="row-label">{label}</div>{hint && <div className="row-hint">{hint}</div>}</div>
      <div className={`row-value num ${tone ?? ''}`}>{value}</div>
    </div>
  );
}

export function EmiList() {
  const { ds, today, balances } = useApp();
  const [adding, setAdding] = useState(false);
  const [payCard, setPayCard] = useState<Account | null>(null);
  const cards = ds.accounts.filter((a) => a.type === 'credit_card' && !a.archived);
  const cardDue = cards.reduce((sum, c) => sum + Math.max(0, -(balances.get(c.id) ?? 0)), 0);
  const [showAll, setShowAll] = useState(false);
  const nav = useNavigate();
  const loans = ds.loans.filter((l) => showAll || !l.archived);
  const states = loans.map((l) => ({ loan: l, st: computeLoanState(l, ds.emiPayments, today) }));
  const live = states.filter((s) => !s.loan.archived && s.st.status !== 'completed' && s.st.status !== 'cancelled');
  const thisMonth = today.slice(0, 7);
  const commitment = live.reduce((s, x) => s + x.st.rows.filter((r) => r.remaining > 0 && r.dueDate.slice(0, 7) === thisMonth).reduce((a, r) => a + r.remaining, 0), 0);
  return (
    <div className="stack">
      <PageHead title="EMI & Loans">
        <label className="row small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show archived</label>
        <button className="btn primary" onClick={() => setAdding(true)}>Add loan</button>
      </PageHead>
      <section className="card rows" aria-label="Summary">
        <StatRow label="Credit card dues" hint={cards.length ? `${cards.length} card${cards.length === 1 ? '' : 's'} · updates with every card purchase` : 'No credit cards added'} value={formatINR(cardDue)} tone={cardDue ? 'neg' : undefined} />
        <StatRow label="EMI due this month" hint="Unpaid installments due this month" value={formatINR(commitment)} />
        <StatRow label="Pending installments" hint={`${formatINR(live.reduce((s, x) => s + x.st.remainingContractual, 0))} still to pay (incl. future interest)`} value={String(live.reduce((s, x) => s + x.st.pendingCount, 0))} />
        <StatRow label="Loan principal left (est.)" hint="Estimate from schedule and payments" value={formatINR(live.reduce((s, x) => s + x.st.estimatedPrincipal, 0))} />
      </section>
      {cards.length > 0 && (
        <>
          <div className="section-title">Credit cards to repay</div>
          <div className="grid cols-2">
            {cards.map((c) => {
              const owed = Math.max(0, -(balances.get(c.id) ?? 0));
              const limit = c.creditLimit ?? 0;
              const pct = limit ? Math.min(100, Math.round((owed / limit) * 100)) : 0;
              const cycle = formatCardCycle(c, today);
              return (
                <div className="card" key={c.id}>
                  <div className="row between" style={{ flexWrap: 'nowrap' }}>
                    <div style={{ minWidth: 0 }}><div className="title" style={{ fontWeight: 600 }}>{c.name}</div><div className="muted small">{cycle || 'Credit card'}</div></div>
                    <div style={{ textAlign: 'right' }}><Amount value={owed} className={owed ? 'neg' : ''} /><div className="muted small">{owed ? 'to repay' : 'nothing due'}</div></div>
                  </div>
                  <div className={`progress ${pct >= 100 ? 'over' : pct >= 80 ? 'warn' : ''}`} style={{ marginTop: 10 }} aria-hidden="true"><div style={{ width: `${pct}%` }} /></div>
                  <div className="row between small muted" style={{ marginTop: 4 }}><span>{pct}% of {formatINR(limit)} used</span><span>Available {formatINR(Math.max(0, limit - owed))}</span></div>
                  <div className="row" style={{ marginTop: 10 }}>
                    <button className="btn sm primary" disabled={!owed} onClick={() => setPayCard(c)}>Pay bill</button>
                    <Link className="btn sm" to={`/accounts/${c.id}`}>View purchases</Link>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="section-title">Loans &amp; EMIs</div>
        </>
      )}
      {loans.length === 0 ? (
        <div className="card"><EmptyState title="No loans yet" action={<button className="btn primary" onClick={() => setAdding(true)}>Add your first loan</button>}>Track EMIs, installment schedules and prepayments.</EmptyState></div>
      ) : (
        <div className="grid cols-2">
          {states.map(({ loan, st }) => (
            <Link key={loan.id} to={`/emi/${loan.id}`} className="card" style={{ color: 'inherit', textDecoration: 'none' }}>
              <div className="row between"><strong>{loan.name}</strong><span className="row"><LoanStatusChip status={st.status} />{loan.archived && <span className="chip">archived</span>}</span></div>
              <div className="muted small">{loan.lender || loan.type} · EMI {formatINR(loan.emiAmount)} {FREQ_LABEL[loan.frequency].toLowerCase()}</div>
              <div className="row between small" style={{ marginTop: 10 }}>
                <span>{st.paidCount} paid · {st.pendingCount} pending</span>
                <span>{st.nextDue ? `Next: ${formatDate(st.nextDue.dueDate)} · ${formatINR(st.nextDue.remaining)}` : 'No pending installments'}</span>
              </div>
              <div className="progress" style={{ marginTop: 8 }} aria-hidden="true"><div style={{ width: `${st.totalInstallments ? (st.paidCount / st.totalInstallments) * 100 : 0}%` }} /></div>
              <div className="row between small muted" style={{ marginTop: 8 }}>
                <span>Est. principal {formatINR(st.estimatedPrincipal)}</span>
                {st.confirmed && <span>Lender-confirmed {formatINR(st.confirmed.amount)} ({formatDate(st.confirmed.date)})</span>}
              </div>
            </Link>
          ))}
        </div>
      )}
      {payCard && <PayBillDialog card={payCard} onClose={() => setPayCard(null)} />}
      {adding && <Modal title="New loan / EMI" onClose={() => setAdding(false)}><LoanForm onDone={(id) => { setAdding(false); if (id) nav(`/emi/${id}`); }} /></Modal>}
    </div>
  );
}

export function LoanDetail() {
  const { id } = useParams();
  const { ds, today, db, confirm } = useApp();
  const { run } = useAction();
  const nav = useNavigate();
  const [dialog, setDialog] = useState<null | { kind: 'installment' | 'prepayment'; editing?: EmiPayment }>(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [showRows, setShowRows] = useState<'pending' | 'all'>('pending');
  const loan = ds.loans.find((l) => l.id === id);
  if (!loan) return <div className="card"><EmptyState title="Loan not found" action={<Link className="btn" to="/emi">Back to loans</Link>} /></div>;
  const st = computeLoanState(loan, ds.emiPayments, today);
  const payments = ds.emiPayments.filter((p) => p.loanId === loan.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const acc = (aid: string) => ds.accounts.find((a) => a.id === aid)?.name ?? 'Unknown';
  const locked = ds.emiPayments.some((p) => p.loanId === loan.id);
  const rows = showRows === 'all' ? st.rows : st.rows.filter((r) => r.remaining > 0);

  const reverse = async (p: EmiPayment) => {
    const ok = await confirm({ title: 'Reverse this payment?', message: `${formatINR(p.amount)} paid on ${formatDate(p.date)} will be marked reversed, the linked expense removed and ${acc(p.accountId)} credited back. The loan's paid count and balances are recalculated.`, confirmLabel: 'Reverse payment', danger: true });
    if (ok) await run(() => reversePayment(db, p.id, today), { success: 'Payment reversed' });
  };
  const flag = async (f: 'cancelled' | 'archived', value: boolean) => {
    const label = f === 'cancelled' ? (value ? 'Cancel this loan?' : 'Reactivate this loan?') : value ? 'Archive this loan?' : 'Restore this loan?';
    const ok = await confirm({ title: label, message: f === 'cancelled' ? 'A cancelled loan accepts no new payments and drops out of dashboards and reminders. History is kept.' : 'Archived loans are hidden from lists, dashboard and reminders. History is kept.', confirmLabel: 'Yes' });
    if (ok) await run(() => setLoanFlags(db, loan.id, { [f]: value }), { success: 'Updated' });
  };
  const remove = async () => {
    const ok = await confirm({ title: 'Delete this loan?', message: 'The loan and its reversed-payment history are permanently removed. This cannot be undone. (Loans with active payments cannot be deleted.)', confirmLabel: 'Delete loan', danger: true });
    if (ok) { const r = await run(() => deleteLoan(db, loan.id), { success: 'Loan deleted' }); if (r) nav('/emi'); }
  };

  return (
    <div className="stack">
      <PageHead title={loan.name}>
        <Link className="btn" to="/emi">‹ All loans</Link>
        <button className="btn primary" disabled={!st.nextDue || loan.cancelled} onClick={() => setDialog({ kind: 'installment' })}>Record payment</button>
        <button className="btn" disabled={st.status === 'completed' || loan.cancelled} onClick={() => setDialog({ kind: 'prepayment' })}>Extra principal payment</button>
      </PageHead>
      {st.errors.length > 0 && <div className="banner bad" role="alert">This loan's payment records are inconsistent: {st.errors.join('; ')}. See Settings → Data health.</div>}
      <div className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>{loan.lender || 'Loan'} · {loan.type}</h2><LoanStatusChip status={st.status} /></div>
        <div className="grid cols-2" style={{ marginTop: 12 }}>
          <dl className="kv">
            <dt>EMI</dt><dd><Amount value={loan.emiAmount} /> {FREQ_LABEL[loan.frequency].toLowerCase()}</dd>
            <dt>Original principal</dt><dd><Amount value={loan.principal} /></dd>
            <dt>Interest rate</dt><dd>{(loan.rateBp / 100).toFixed(2)}% p.a. ({loan.model === 'reducing' ? 'reducing balance' : loan.model === 'flat' ? 'flat' : "lender's schedule"})</dd>
            <dt>Start · first due · end</dt><dd>{formatDate(loan.startDate)} · {formatDate(loan.firstDueDate)} · {formatDate(st.endDate)}</dd>
            <dt>Next due</dt><dd>{st.nextDue ? <>{formatDate(st.nextDue.dueDate)} — <Amount value={st.nextDue.remaining} /></> : '—'}</dd>
          </dl>
          <dl className="kv">
            <dt>Installments</dt><dd>{st.totalInstallments} scheduled · {st.paidCount} paid · {st.pendingCount} pending ({st.futureScheduledCount} not yet due)</dd>
            <dt>Total paid</dt><dd><Amount value={st.totalPaid} />{st.prepaidTotal ? ` (incl. ${formatINR(st.prepaidTotal)} extra principal)` : ''}</dd>
            <dt>Remaining contractual payments</dt><dd><Amount value={st.remainingContractual} /> <span className="muted small">principal + future interest</span></dd>
            <dt>Estimated remaining principal</dt><dd><Amount value={st.estimatedPrincipal} /> <span className="chip">estimate</span></dd>
            <dt>Lender-confirmed balance</dt><dd>{st.confirmed ? <><Amount value={st.confirmed.amount} /> <span className="chip ok">confirmed {formatDate(st.confirmed.date)}</span></> : <span className="muted">not entered</span>}</dd>
          </dl>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn sm" onClick={() => setConfirming(true)}>Enter lender-confirmed balance</button>
          <button className="btn sm" onClick={() => setEditing(true)}>Edit loan</button>
          <button className="btn sm" onClick={() => void flag('cancelled', !loan.cancelled)}>{loan.cancelled ? 'Reactivate' : 'Cancel loan'}</button>
          <button className="btn sm" onClick={() => void flag('archived', !loan.archived)}>{loan.archived ? 'Restore' : 'Archive'}</button>
          <button className="btn sm danger" onClick={() => void remove()}>Delete</button>
        </div>
        {loan.notes && <p className="small">{loan.notes}</p>}
      </div>
      <div className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>Installment schedule</h2>
          <div className="segmented" role="group" aria-label="Rows"><button aria-pressed={showRows === 'pending'} onClick={() => setShowRows('pending')}>Pending</button><button aria-pressed={showRows === 'all'} onClick={() => setShowRows('all')}>All</button></div></div>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="table">
            <thead><tr><th>#</th><th>Due</th><th className="r">Amount</th><th className="r">Principal</th><th className="r">Interest</th><th className="r">Paid</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.number}>
                  <td>{r.number}</td><td className="num">{formatDate(r.dueDate)}</td>
                  <td className="r"><Amount value={r.amount} /></td><td className="r"><Amount value={r.principal} /></td><td className="r"><Amount value={r.interest} /></td><td className="r"><Amount value={r.paid} /></td>
                  <td><span className={`chip ${r.status === 'paid' ? 'ok' : r.status === 'overdue' ? 'bad' : r.status === 'partial' ? 'warn' : ''}`}>{r.status}</span></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="muted">No pending installments.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h2>Payment history</h2>
        {payments.length === 0 ? <p className="muted">No payments recorded yet.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Date</th><th>For</th><th className="r">Amount</th><th>Account</th><th>Status</th><th className="r">Actions</th></tr></thead>
            <tbody>
              {payments.map((p) => {
                const row = st.rows.find((r) => r.number === p.installmentNumber);
                const label = p.kind === 'prepayment' ? 'Extra principal' : `Installment ${p.installmentNumber}`;
                const partial = p.kind === 'installment' && row && row.status !== 'paid' && p.amount < row.amount;
                return (
                  <tr key={p.id}>
                    <td className="num">{formatDate(p.date)}</td><td>{label}</td><td className="r"><Amount value={p.amount} /></td><td>{acc(p.accountId)}</td>
                    <td>{p.status === 'reversed' ? <span className="chip bad">reversed</span> : <span className={`chip ${partial ? 'warn' : 'ok'}`}>{p.kind === 'prepayment' ? 'prepayment' : partial ? 'partial' : 'paid'}</span>}
                      {p.status === 'active' && <div className="muted small">txn {p.transactionId.slice(-8)}</div>}</td>
                    <td className="r">{p.status === 'active' && <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}><button className="btn sm" onClick={() => setDialog({ kind: p.kind, editing: p })}>Edit</button><button className="btn sm danger" onClick={() => void reverse(p)}>Reverse</button></div>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </div>
      {dialog && <PaymentDialog loan={loan} kind={dialog.kind} editing={dialog.editing} onClose={() => setDialog(null)} />}
      {editing && <Modal title="Edit loan" onClose={() => setEditing(false)}><LoanForm initial={loan} locked={locked} onDone={() => setEditing(false)} /></Modal>}
      {confirming && <ConfirmBalance loan={loan} onClose={() => setConfirming(false)} />}
    </div>
  );
}

function ConfirmBalance({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const { db, today } = useApp();
  const { busy, run } = useAction();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    let p: number;
    try { p = parseRupees(amount); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid'); }
    const r = await run(() => addLenderConfirmation(db, loan.id, date, p, note), { success: 'Lender-confirmed balance saved', onError: setErr });
    if (r) onClose();
  };
  return (
    <Modal title="Lender-confirmed balance" onClose={onClose} narrow>
      <p className="small muted">Enter the outstanding principal exactly as reported by your lender (statement, app or letter). It is shown separately from the app's estimate and never mixed with it.</p>
      <div className="form-grid">
        <Field label="Outstanding principal" htmlFor="cb-a"><MoneyInput id="cb-a" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="As of date" htmlFor="cb-d"><input id="cb-d" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Source / note" htmlFor="cb-n" wide><input id="cb-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Statement dated 1 Mar" /></Field>
      </div>
      {err && <div className="banner bad" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      <div className="dialog-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => void submit()}>Save</button></div>
    </Modal>
  );
}
