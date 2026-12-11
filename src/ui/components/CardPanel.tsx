import type { Account } from '../../domain/types';
import { formatDate } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { cardSummary } from '../../domain/cards';
import type { LedgerEntry } from '../../domain/history';

export function CardPanel({ account, ledger, today, onPay }: { account: Account; ledger: LedgerEntry[]; today: string; onPay?: () => void }) {
  const s = cardSummary(account, ledger, today);
  const tone = s.utilisationPct >= 100 ? 'over' : s.utilisationPct >= 80 ? 'warn' : '';
  return (
    <section className="card" aria-label="Credit card summary">
      <div className="row between"><h2 style={{ margin: 0 }}>Credit card</h2>{onPay && !account.archived && <button className="btn sm primary" onClick={onPay}>Pay bill</button>}</div>
      <div className={`progress ${tone}`} role="progressbar" aria-valuenow={s.utilisationPct} aria-valuemin={0} aria-valuemax={100} aria-label="Credit used" style={{ marginTop: 10 }}><div style={{ width: `${s.utilisationPct}%` }} /></div>
      <div className="row between small muted" style={{ marginTop: 4 }}><span>{s.utilisationPct}% of {formatINR(s.limit)} used</span><span>Utilisation</span></div>
      <dl className="kv" style={{ marginTop: 10 }}>
        <dt>Outstanding</dt><dd className="num neg">{formatINR(s.outstanding)}</dd>
        <dt>Available credit</dt><dd className="num">{formatINR(s.availableCredit)}</dd>
        <dt>Credit limit</dt><dd className="num">{formatINR(s.limit)}</dd>
        {s.creditBalance > 0 && <><dt>In credit</dt><dd className="num pos">{formatINR(s.creditBalance)}</dd></>}
        {s.statementDate && s.statementBalance !== null ? (
          <>
            <dt>Statement balance · {formatDate(s.statementDate)}</dt><dd className="num">{formatINR(s.statementBalance)}</dd>
            <dt>Paid since statement</dt><dd className="num">{formatINR(s.paidSinceStatement)}</dd>
            <dt>Statement amount due</dt><dd className="num">{formatINR(s.statementDue)}</dd>
            <dt>Unbilled transactions</dt><dd className="num">{formatINR(s.unbilled)}</dd>
            {s.dueDate && <><dt>Payment due date</dt><dd>{formatDate(s.dueDate)}</dd></>}
            {s.minimumDue > 0 && <><dt>Minimum due (estimate)</dt><dd className="num">{formatINR(s.minimumDue)}</dd></>}
          </>
        ) : (
          <><dt>Statement day</dt><dd className="muted">Not set. Edit the card to add statement and due days.</dd></>
        )}
      </dl>
      <p className="small muted" style={{ margin: '6px 0 0' }}>Card debt is money you owe, not cash you have, so it is never part of your available balance. Paying the bill is a transfer, not an expense. The minimum due is an estimate (5% of the statement amount, at least ₹200); check your card issuer for the exact figure.</p>
    </section>
  );
}
