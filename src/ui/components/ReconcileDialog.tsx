import { useMemo, useState } from 'react';
import type { Account } from '../../domain/types';
import { DENOMINATIONS, countTotal, parseCount } from '../../domain/cash';
import { formatDate } from '../../domain/dates';
import { balanceAt } from '../../domain/history';
import { formatINR, tryParseRupees } from '../../domain/money';
import { createTransaction } from '../../services/ledgerService';
import { useAction, useApp } from '../AppContext';
import { useHistory } from '../history/useHistory';
import { Field, MoneyInput } from './Form';
import { Modal } from './Modal';

const REASONS = ['Forgot to record an expense', 'Forgot to record income', 'Counting or typing mistake', 'Lost or misplaced', 'Other'];

/**
 * Compare the money you actually have (a counted pile of notes and coins, or a balance printed by your bank) with the
 * app's own balance, and optionally record the difference as an adjustment. An adjustment always needs a reason and an
 * explicit confirmation, and is dated and listed like any other transaction, so nothing is ever changed silently.
 */
export function ReconcileDialog({ account, startCounting, onClose }: { account: Account; startCounting?: boolean; onClose: () => void }) {
  const { db, today, confirm } = useApp();
  const { ledgers } = useHistory();
  const { busy, run } = useAction();
  const isCard = account.type === 'credit_card';
  const isCash = account.type === 'cash';
  const [mode, setMode] = useState<'count' | 'amount'>(isCash && startCounting !== false ? 'count' : 'amount');
  const [date, setDate] = useState(today);
  const [value, setValue] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const when = mode === 'count' ? today : date;
  const book = balanceAt(account, ledgers.get(account.id) ?? [], when);
  const parsed = useMemo(() => Object.fromEntries(DENOMINATIONS.map((d) => [d.id, parseCount(counts[d.id] ?? '')])), [counts]);
  const badCount = Object.values(parsed).some((n) => Number.isNaN(n));
  const counted = countTotal(parsed);
  const entered = mode === 'count' ? (badCount ? null : counted) : tryParseRupees(value);
  const target = entered === null ? null : isCard ? -entered : entered;
  const diff = target === null ? null : target - book;
  const reasonOk = reason.trim().length >= 3;
  const noun = mode === 'count' ? 'counted cash' : isCard ? 'amount owed per statement' : 'balance per statement';

  const post = async () => {
    if (diff === null || diff === 0 || !reasonOk || entered === null) return;
    const direction = diff > 0 ? 'in' : 'out';
    const ok = await confirm({
      title: 'Record balance adjustment?',
      message: `The app will ${direction === 'in' ? 'add' : 'remove'} ${formatINR(Math.abs(diff))} ${direction === 'in' ? 'to' : 'from'} ${account.name} on ${formatDate(when)} so it matches ${formatINR(entered)}. Reason: ${reason.trim()}. The adjustment stays in your history and is not income or spending.`,
      confirmLabel: 'Record adjustment',
    });
    if (!ok) return;
    const breakdown = mode === 'count' ? DENOMINATIONS.filter((d) => (parsed[d.id] ?? 0) > 0).map((d) => `${parsed[d.id]} × ₹${d.rupees} ${d.kind}`).join(', ') : '';
    const r = await run(() => createTransaction(db, {
      type: 'adjustment', direction, amount: Math.abs(diff), date: when, time: '23:59', accountId: account.id, merchant: '',
      description: `Reconciliation adjustment: ${reason.trim()}`,
      notes: mode === 'count' ? `Physical cash count ${formatINR(entered)}${breakdown ? ` (${breakdown})` : ''}` : `Statement balance ${formatINR(entered)} on ${when}`,
      tags: mode === 'count' ? ['reconciliation', 'cash-count'] : ['reconciliation'],
    }, { acknowledgeDuplicates: true }), { success: 'Adjustment recorded', onError: setErr });
    if (r) onClose();
  };

  return (
    <Modal title={isCash ? `Count cash · ${account.name}` : `Reconcile · ${account.name}`} onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        {isCash && (
          <div className="segmented" role="group" aria-label="How to compare">
            <button type="button" aria-pressed={mode === 'count'} onClick={() => setMode('count')}>Count notes &amp; coins</button>
            <button type="button" aria-pressed={mode === 'amount'} onClick={() => setMode('amount')}>Enter total</button>
          </div>
        )}
        {mode === 'count' ? (
          <>
            <p className="muted small" style={{ margin: 0 }}>Enter how many of each note and coin you have. The total is added up for you.</p>
            <div className="denoms" role="group" aria-label="Notes and coins">
              {DENOMINATIONS.map((d) => {
                const n = parsed[d.id] ?? 0;
                const bad = Number.isNaN(n);
                return (
                  <label key={d.id} className="denom">
                    <span className="d-name">₹{d.rupees}<small>{d.kind}</small></span>
                    <input className="input" inputMode="numeric" placeholder="0" aria-label={`Number of ₹${d.rupees} ${d.kind}s`} aria-invalid={bad} value={counts[d.id] ?? ''} onChange={(e) => setCounts({ ...counts, [d.id]: e.target.value })} />
                    <span className="d-sub num">{bad ? '—' : formatINR(n * d.rupees * 100)}</span>
                  </label>
                );
              })}
            </div>
            {badCount && <div className="banner bad" role="alert">Use whole numbers only in the count boxes.</div>}
          </>
        ) : (
          <>
            <p className="muted small" style={{ margin: 0 }}>Enter the {isCard ? 'amount owed' : 'balance'} shown on your {isCash ? 'count' : 'bank or card statement'} for a date. The app compares it with its own records.</p>
            <div className="form-grid">
              {!isCash && <Field label="Statement date" htmlFor="rc-d"><input id="rc-d" type="date" className="input" value={date} max={today} min={account.openingDate} onChange={(e) => setDate(e.target.value)} /></Field>}
              <Field label={isCard ? 'Amount owed per statement' : isCash ? 'Cash you have' : 'Balance per statement'} htmlFor="rc-v"><MoneyInput id="rc-v" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
            </div>
          </>
        )}

        <dl className="kv recon-sum">
          <dt>App {isCard ? 'owed' : 'balance'} on {formatDate(when)}</dt><dd className="num">{formatINR(isCard ? -book : book)}</dd>
          <dt>{mode === 'count' ? 'Counted cash' : isCard ? 'Owed per statement' : 'Balance per statement'}</dt><dd className="num">{entered === null ? '—' : formatINR(entered)}</dd>
          {diff !== null && <><dt>{diff === 0 ? 'Result' : isCash ? (diff < 0 ? 'Cash short by' : 'Cash extra by') : 'Difference'}</dt><dd className={`num ${diff === 0 ? 'pos' : 'neg'}`}>{diff === 0 ? 'Matches' : formatINR(Math.abs(diff))}</dd></>}
        </dl>

        {diff !== null && diff !== 0 && (
          <>
            <p className="small muted" style={{ margin: 0 }}>Records may be missing or wrong. You can add the missing transactions, or record an adjustment of {formatINR(Math.abs(diff))} ({diff > 0 ? 'in' : 'out'}) for your {noun}.</p>
            <Field label="Reason for the adjustment (required)" htmlFor="rc-reason">
              <input id="rc-reason" className="input" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="Why does the balance differ?" />
            </Field>
            <div className="chip-grid" role="group" aria-label="Common reasons">
              {REASONS.map((r) => <button key={r} type="button" className={`chip-toggle${reason === r ? ' on' : ''}`} aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}
            </div>
          </>
        )}
        {err && <div className="banner bad" role="alert">{err}</div>}
      </div>
      <div className="dialog-foot">
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn primary" disabled={busy || diff === null || diff === 0 || !reasonOk} onClick={() => void post()}>Record adjustment</button>
      </div>
    </Modal>
  );
}
