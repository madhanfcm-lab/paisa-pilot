import { useMemo, useState } from 'react';
import type { TxnType } from '../../domain/types';
import { accountReport, annualReport, categoryReport, emiReport, incomeExpenseReport, monthComparisonReport, netCashFlowSeries, reportCsvRows } from '../../domain/reports';
import type { ReportTable } from '../../domain/reports';
import { toCsv } from '../../domain/csv';
import { formatDate, parts } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { saveTextFile } from '../../platform/files';
import { useApp } from '../AppContext';
import { ChartCard, GroupedBars, RankedBars } from '../components/Charts';
import { AccountSelect, CategorySelect, Field, TXN_TYPE_LABEL } from '../components/Form';
import { PageHead } from '../components/Misc';
import { Modal } from '../components/Modal';
import { MonthPicker } from '../components/MonthPicker';

type Kind = 'category' | 'account' | 'incexp' | 'cashflow' | 'monthly' | 'annual' | 'emi';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'category', label: 'By category' }, { value: 'account', label: 'By account' }, { value: 'incexp', label: 'Income vs expense' },
  { value: 'cashflow', label: 'Net cash flow' }, { value: 'monthly', label: 'Month comparison' }, { value: 'annual', label: 'Annual summary' }, { value: 'emi', label: 'EMI summary' },
];
const isMoneyCol = (c: string) => !/%|count/i.test(c);

export function Reports() {
  const { ds, today, toast } = useApp();
  const t = parts(today);
  const [kind, setKind] = useState<Kind>('category');
  const [from, setFrom] = useState(`${t.y}-01-01`);
  const [to, setTo] = useState(today);
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [type, setType] = useState<TxnType | ''>('');
  const [ym, setYm] = useState({ y: t.y, m: t.m });
  const [year, setYear] = useState(t.y);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const defaults = { from: `${t.y}-01-01`, to: today };
  const accName = (id: string) => ds.accounts.find((x) => x.id === id)?.name ?? 'Account';
  const catName = (id: string) => ds.categories.find((x) => x.id === id)?.name ?? 'Category';
  const clearAll = () => { setFrom(defaults.from); setTo(defaults.to); setAccount(''); setCategory(''); setType(''); };
  const chips: { key: string; label: string; clear: () => void }[] = [
    ...(from !== defaults.from || to !== defaults.to ? [{ key: 'date', label: 'Custom dates', clear: () => { setFrom(defaults.from); setTo(defaults.to); } }] : []),
    ...(account ? [{ key: 'account', label: accName(account), clear: () => setAccount('') }] : []),
    ...(category ? [{ key: 'category', label: catName(category), clear: () => setCategory('') }] : []),
    ...(type ? [{ key: 'type', label: TXN_TYPE_LABEL[type], clear: () => setType('') }] : []),
  ];
  const f = useMemo(() => ({ from, to, accountIds: account ? [account] : undefined, categoryIds: category ? [category] : undefined, types: type ? [type] : undefined }), [from, to, account, category, type]);
  const table: ReportTable = useMemo(() => {
    switch (kind) {
      case 'category': return categoryReport(ds, f);
      case 'account': return accountReport(ds, f);
      case 'incexp': return incomeExpenseReport(ds, f);
      case 'cashflow': { const s = netCashFlowSeries(ds, f); return { title: 'Net cash flow trend', columns: ['Month', 'Net cash flow', 'Cumulative'], rows: s.map((x) => [x.month, x.net, x.cumulative]) }; }
      case 'monthly': return monthComparisonReport(ds, ym.y, ym.m);
      case 'annual': return annualReport(ds, year);
      case 'emi': return emiReport(ds, f, today);
    }
  }, [kind, ds, f, ym, year, today]);

  const exportCsv = async () => {
    try {
      const out = await saveTextFile(`${table.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`, toCsv(reportCsvRows(table)), 'text/csv');
      if (out !== 'cancelled') toast('Report exported');
    } catch (e) { toast(e instanceof Error ? e.message : 'Export failed', { kind: 'error' }); }
  };
  const showRange = kind !== 'monthly' && kind !== 'annual';
  const chart = (() => {
    if (kind === 'category' || kind === 'account') return <RankedBars data={table.rows.map((r) => ({ name: String(r[0]), value: Number(r[1]) }))} />;
    if (kind === 'incexp' || kind === 'annual') {
      const rows = table.rows.filter((r) => r[0] !== 'Total').map((r) => ({ label: String(r[0]).slice(0, 3), income: Number(r[1]), spending: Number(r[2]) }));
      return <GroupedBars data={rows} series={[{ key: 'income', name: 'Income', color: 'var(--viz-1)' }, { key: 'spending', name: 'Spending', color: 'var(--viz-2)' }]} />;
    }
    if (kind === 'cashflow') return <GroupedBars data={table.rows.map((r) => ({ label: String(r[0]).slice(0, 3), net: Number(r[1]) }))} series={[{ key: 'net', name: 'Net cash flow', color: 'var(--viz-1)' }]} />;
    if (kind === 'monthly') return <GroupedBars data={table.rows.slice(0, 8).map((r) => ({ label: String(r[0]).slice(0, 8), cur: Number(r[1]), prev: Number(r[2]) }))} series={[{ key: 'cur', name: table.columns[1] ?? 'This month', color: 'var(--viz-1)' }, { key: 'prev', name: table.columns[2] ?? 'Last month', color: 'var(--viz-2)' }]} />;
    return null;
  })();

  return (
    <div className="stack">
      <PageHead title="Reports"><button className="btn" onClick={() => void exportCsv()} disabled={!table.rows.length}>Export CSV</button></PageHead>
      <div className="tabs" role="tablist" aria-label="Report type">
        {KINDS.map((k) => <button key={k.value} role="tab" aria-selected={kind === k.value} className={`btn sm ${kind === k.value ? 'primary' : ''}`} onClick={() => setKind(k.value)}>{k.label}</button>)}
      </div>
      {kind === 'monthly' && <div className="row"><MonthPicker year={ym.y} month={ym.m} onChange={(y, m) => setYm({ y, m })} /></div>}
      {kind === 'annual' && (
        <div className="row"><label className="small muted" htmlFor="rp-year">Year</label><input id="rp-year" type="number" className="input" style={{ width: 110, minHeight: 38 }} value={year} min={2000} max={2100} onChange={(e) => setYear(Number(e.target.value))} /></div>
      )}
      {showRange && (
        <>
          <div className="filter-bar">
            <div className="range-summary">{formatDate(from)} – {formatDate(to)}</div>
            <button className="btn filter-btn" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
              Filters{chips.length > 0 && <span className="badge">{chips.length}</span>}
            </button>
          </div>
          {chips.length > 0 && (
            <div className="chips" aria-label="Active filters">
              {chips.map((c) => <button key={c.key} className="chip-x" onClick={c.clear} aria-label={`Remove filter ${c.label}`}>{c.label} <span aria-hidden="true">✕</span></button>)}
              <button className="btn sm ghost" onClick={clearAll}>Clear all</button>
            </div>
          )}
        </>
      )}
      {kind === 'cashflow' && <p className="small muted" style={{ margin: 0 }}>Net cash flow = income − spending per month. Transfers, lending and adjustments are excluded.</p>}
      {filtersOpen && (
        <Modal title="Report filters" onClose={() => setFiltersOpen(false)} narrow>
          <div className="sheet-form">
            <div className="two-col">
              <Field label="From" htmlFor="rp-from"><input id="rp-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="To" htmlFor="rp-to"><input id="rp-to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            </div>
            <Field label="Account" htmlFor="rp-acc"><AccountSelect id="rp-acc" value={account} onChange={setAccount} includeArchived /></Field>
            {kind !== 'emi' && <Field label="Category" htmlFor="rp-cat"><CategorySelect id="rp-cat" value={category} onChange={setCategory} all /></Field>}
            {(kind === 'incexp' || kind === 'cashflow') && (
              <Field label="Type" htmlFor="rp-type"><select id="rp-type" className="input" value={type} onChange={(e) => setType(e.target.value as TxnType | '')}><option value="">All types</option>{(['expense', 'income', 'refund'] as TxnType[]).map((k) => <option key={k} value={k}>{TXN_TYPE_LABEL[k]}</option>)}</select></Field>
            )}
          </div>
          <div className="dialog-foot">
            <button className="btn" onClick={clearAll}>Reset</button>
            <button className="btn primary" onClick={() => setFiltersOpen(false)}>Apply</button>
          </div>
        </Modal>
      )}
      {table.rows.length === 0 ? <div className="card"><p className="muted">No data for these filters.</p></div> : (
        <ChartCard title={table.title}>
          {chart}
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="table">
              <thead><tr>{table.columns.map((c, i) => <th key={c} className={i ? 'r' : ''}>{c}</th>)}</tr></thead>
              <tbody>{table.rows.map((r, i) => (
                <tr key={i} style={r[0] === 'Total' ? { fontWeight: 700 } : undefined}>{r.map((c, j) => <td key={j} className={j ? 'r num' : ''}>{typeof c === 'number' ? (isMoneyCol(table.columns[j] ?? '') ? formatINR(c) : c) : c}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </ChartCard>
      )}
    </div>
  );
}
