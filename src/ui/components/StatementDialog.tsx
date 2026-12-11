import { useMemo, useState } from 'react';
import type { Account } from '../../domain/types';
import { monthRange } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { STATEMENT_DISCLAIMER, buildStatement, statementFileName, statementToCsv } from '../../domain/statement';
import { statementToPdf } from '../../services/statementPdf';
import { saveBinaryFile, saveTextFile } from '../../platform/files';
import { useApp } from '../AppContext';
import { useHistory } from '../history/useHistory';
import { Modal } from './Modal';

type Mode = 'all' | 'month' | 'year' | 'custom';

export function StatementDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { today, toast } = useApp();
  const { ledgers, ctx } = useHistory();
  const [mode, setMode] = useState<Mode>('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(today.slice(0, 4));
  const [from, setFrom] = useState(account.openingDate);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);

  const range = useMemo(() => {
    if (mode === 'all') return {};
    if (mode === 'month' && /^\d{4}-\d{2}$/.test(month)) return monthRange(Number(month.slice(0, 4)), Number(month.slice(5)));
    if (mode === 'year' && /^\d{4}$/.test(year)) return { from: `${year}-01-01`, to: `${year}-12-31` };
    return { from: from || undefined, to: to || undefined };
  }, [mode, month, year, from, to]);
  const bad = Boolean(range.from && range.to && range.from > range.to);
  const statement = useMemo(() => buildStatement(account, ledgers.get(account.id) ?? [], range, { account: ctx.accountName, category: ctx.categoryName }), [account, ledgers, range, ctx]);
  const years = useMemo(() => { const y0 = Number(account.openingDate.slice(0, 4)); const y1 = Number(today.slice(0, 4)); return Array.from({ length: y1 - y0 + 1 }, (_, i) => String(y1 - i)); }, [account.openingDate, today]);

  const save = async (kind: 'csv' | 'pdf') => {
    setBusy(true);
    try {
      const name = statementFileName(statement, kind);
      const out = kind === 'csv' ? await saveTextFile(name, statementToCsv(statement), 'text/csv') : await saveBinaryFile(name, statementToPdf(statement, today), 'application/pdf');
      if (out !== 'cancelled') toast(`Statement ${kind.toUpperCase()} ${out === 'saved' ? 'downloaded' : 'ready to share'}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Export failed', { kind: 'error' }); } finally { setBusy(false); }
  };
  const lbl = statement.balanceLabel.toLowerCase();
  return (
    <Modal title={`Statement · ${account.name}`} onClose={onClose}>
      <div className="chip-grid" role="group" aria-label="Statement period">
        {([['all', 'All'], ['month', 'Monthly'], ['year', 'Yearly'], ['custom', 'Custom']] as [Mode, string][]).map(([m, l]) => <button key={m} type="button" className={`chip-toggle${mode === m ? ' on' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{l}</button>)}
      </div>
      <div style={{ marginTop: 10 }}>
        {mode === 'month' && <label className="field"><span className="label">Month</span><input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>}
        {mode === 'year' && <label className="field"><span className="label">Year</span><select className="input" value={year} onChange={(e) => setYear(e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>}
        {mode === 'custom' && (
          <div className="two-col">
            <label className="field"><span className="label">From</span><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="field"><span className="label">To</span><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
        )}
      </div>
      {bad ? <div className="banner bad" role="alert">The start date is after the end date.</div> : (
        <dl className="kv" style={{ marginTop: 10 }} aria-label="Statement summary">
          <dt>Opening {lbl}</dt><dd className="num">{formatINR(statement.opening)}</dd>
          <dt>Total credits</dt><dd className="num pos">{formatINR(statement.totalCredits)}</dd>
          <dt>Total debits</dt><dd className="num neg">{formatINR(statement.totalDebits)}</dd>
          <dt>Closing {lbl}</dt><dd className="num"><strong>{formatINR(statement.closing)}</strong></dd>
          <dt>Transactions</dt><dd>{statement.rows.length}</dd>
        </dl>
      )}
      <p className="small muted">{STATEMENT_DISCLAIMER}</p>
      <div className="dialog-foot">
        <button className="btn" disabled={busy || bad} onClick={() => void save('csv')}>Download CSV</button>
        <button className="btn primary" disabled={busy || bad} onClick={() => void save('pdf')}>Download PDF</button>
      </div>
    </Modal>
  );
}
