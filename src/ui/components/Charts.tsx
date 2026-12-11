import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatINR } from '../../domain/money';

const compact = (p: number) => {
  const r = p / 100;
  const a = Math.abs(r);
  if (a >= 1e7) return `${(r / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${(r / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${(r / 1e3).toFixed(0)}k`;
  return String(Math.round(r));
};

interface TipProps {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
}
function Tip({ active, payload, label }: TipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="viz-tip">
      <div style={{ fontWeight: 600 }}>{label}</div>
      {payload.map((p) => (
        <div key={p.name}>
          <span style={{ color: p.color }}>■</span> {p.name}: <span className="num">{formatINR(p.value ?? 0)}</span>
        </div>
      ))}
    </div>
  );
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

const axis = { stroke: 'var(--viz-ink)', fontSize: 12, tickLine: false, axisLine: false } as const;

/** Ranked horizontal bars: one hue (magnitude), labels on the axis so no legend is needed. */
export function RankedBars({ data }: { data: { name: string; value: number }[] }) {
  if (!data.length) return <p className="muted">Nothing to show for this period.</p>;
  const shown = data.slice(0, 8);
  return (
    <div className="chart" style={{ height: Math.max(120, shown.length * 34 + 20) }} role="img" aria-label="Ranked bar chart">
      <ResponsiveContainer>
        <BarChart data={shown} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--viz-grid)" />
          <XAxis type="number" tickFormatter={compact} {...axis} />
          <YAxis type="category" dataKey="name" width={110} {...axis} />
          <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-2)' }} />
          <Bar dataKey="value" name="Amount" fill="var(--viz-mag)" radius={[0, 8, 8, 0]} barSize={14} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DailyBars({ data }: { data: { label: string; value: number }[] }) {
  return (
    <div className="chart" role="img" aria-label="Daily spending bar chart">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
          <XAxis dataKey="label" interval={4} {...axis} />
          <YAxis tickFormatter={compact} width={44} {...axis} />
          <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-2)' }} />
          <Bar dataKey="value" name="Spending" fill="var(--viz-mag)" radius={[6, 6, 2, 2]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function GroupedBars({ data, series }: { data: Record<string, string | number>[]; series: { key: string; name: string; color: 'var(--viz-1)' | 'var(--viz-2)' }[] }) {
  return (
    <>
      <div className="viz-legend">
        {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.name}</span>)}
      </div>
      <div className="chart" role="img" aria-label={`Grouped bar chart of ${series.map((s) => s.name).join(' and ')}`}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis dataKey="label" {...axis} />
            <YAxis tickFormatter={compact} width={44} {...axis} />
            <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-2)' }} />
            {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[6, 6, 2, 2]} maxBarSize={18} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
