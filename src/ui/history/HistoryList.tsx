import { useEffect, useMemo, useRef, useState } from 'react';
import { dateHeading, groupByDate } from '../../domain/history';
import type { HistoryRow, QueryContext, SortKey } from '../../domain/history';
import { TxnRow } from './TxnRow';

export const PAGE_SIZE = 50;

interface Props {
  rows: HistoryRow[];
  sort: SortKey;
  today: string;
  isCard: boolean;
  ctx: QueryContext;
  onOpen: (row: HistoryRow) => void;
}

/**
 * Incrementally rendered, date-grouped list. Only PAGE_SIZE rows are in the DOM at first; more are added when the
 * sentinel scrolls into view (or when "Load more" is used). Thousands of rows therefore stay smooth.
 */
export function HistoryList({ rows, sort, today, isCard, ctx, onOpen }: Props) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => setVisible(PAGE_SIZE), [rows]);
  const shown = useMemo(() => rows.slice(0, visible), [rows, visible]);
  const byDate = sort === 'date-desc' || sort === 'date-asc';
  const groups = useMemo(() => (byDate ? groupByDate(shown) : null), [byDate, shown]);
  const more = visible < rows.length;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setVisible((v) => v + PAGE_SIZE); }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [more, visible]);

  const row = (r: HistoryRow, showDate: boolean) => (
    <TxnRow key={r.txn.id} row={r} refunded={ctx.refunded.has(r.txn.id)} isCard={isCard} showDate={showDate} accountName={ctx.accountName} categoryName={ctx.categoryName} onOpen={onOpen} />
  );
  return (
    <div className="history" role="list" aria-label="Transactions">
      {groups
        ? groups.map((g) => (
            <section key={g.date} className="day" aria-label={dateHeading(g.date, today)}>
              <h3 className="day-head">{dateHeading(g.date, today)}</h3>
              <div className="day-card">{g.rows.map((r) => row(r, false))}</div>
            </section>
          ))
        : <div className="day-card">{shown.map((r) => row(r, true))}</div>}
      {more && (
        <div ref={sentinel} className="load-more">
          <button className="btn" onClick={() => setVisible((v) => v + PAGE_SIZE)}>Load more ({rows.length - visible} left)</button>
        </div>
      )}
      {!more && rows.length > PAGE_SIZE && <p className="muted small" style={{ textAlign: 'center' }}>End of history · {rows.length} transactions</p>}
    </div>
  );
}
