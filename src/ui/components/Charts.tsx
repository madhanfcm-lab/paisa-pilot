import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react';
import { formatINR } from '../../domain/money';

// Recharts is about two thirds of the app bundle, so the bar charts load on demand.
// The placeholder reserves the chart's height so nothing jumps when it arrives.
const load = () => import('./ChartsImpl');
const RankedLazy = lazy(() => load().then((m) => ({ default: m.RankedBars })));
const DailyLazy = lazy(() => load().then((m) => ({ default: m.DailyBars })));
const GroupedLazy = lazy(() => load().then((m) => ({ default: m.GroupedBars })));
const hold = (h: number) => <div className="chart" style={{ height: h }} aria-hidden="true" />;

export function RankedBars(p: ComponentProps<typeof RankedLazy>) {
  const h = p.data.length ? Math.max(120, Math.min(p.data.length, 8) * 34 + 20) : 24;
  return <Suspense fallback={hold(h)}><RankedLazy {...p} /></Suspense>;
}
export function DailyBars(p: ComponentProps<typeof DailyLazy>) {
  return <Suspense fallback={hold(220)}><DailyLazy {...p} /></Suspense>;
}
export function GroupedBars(p: ComponentProps<typeof GroupedLazy>) {
  return <Suspense fallback={hold(220)}><GroupedLazy {...p} /></Suspense>;
}

/** Wrapper giving every chart a title, an accessible description and a table alternative. */
export function ChartCard({ title, children, table }: { title: string; children: ReactNode; table?: { columns: string[]; rows: (string | number)[][] } }) {
  return (
    <div className="card viz">
      <h2>{title}</h2>
      {children}
      {table && (
        <details>
          <summary>View as table</summary>
          <div className="table-wrap">
            <table className="table">
              <thead><tr>{table.columns.map((c, i) => <th key={c} className={i ? 'r' : ''}>{c}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'r num' : ''}>{typeof c === 'number' ? formatINR(c) : c}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
