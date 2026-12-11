import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dateHeading, groupByDate } from '../../domain/history';
import type { HistoryRow, QueryContext, SortKey } from '../../domain/history';
import { TxnRow } from './TxnRow';

export const PAGE_SIZE = 50;
/** Rows per window block. Blocks scrolled far out of view are swapped for a spacer of the same height. */
const BLOCK_ROWS = 30;

/**
 * Keeps the DOM small in long histories: a block more than ~1500px off screen renders as an empty spacer with its
 * last measured height, so scroll length, anchors and position are unchanged while memory and layout cost stay flat.
 */
function Win({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const [near, setNear] = useState(true);
  useLayoutEffect(() => { if (near && ref.current) height.current = ref.current.offsetHeight; });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => { const e = entries[entries.length - 1]; if (e) setNear(e.isIntersecting); }, { rootMargin: '1500px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className="chunk" style={near ? undefined : { height: height.current }} aria-hidden={near ? undefined : true}>{near ? children : null}</div>;
}

function blocks<T>(items: T[], size: (t: T) => number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let n = 0;
  for (const it of items) {
    cur.push(it);
    n += size(it);
    if (n >= BLOCK_ROWS) { out.push(cur); cur = []; n = 0; }
  }
  if (cur.length) out.push(cur);
  return out;
}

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
        ? blocks(groups, (g) => g.rows.length).map((bg) => (
            <Win key={bg[0]!.date}>
              {bg.map((g) => (
                <section key={g.date} className="day" aria-label={dateHeading(g.date, today)}>
                  <h3 className="day-head">{dateHeading(g.date, today)}</h3>
                  <div className="day-card">{g.rows.map((r) => row(r, false))}</div>
                </section>
              ))}
            </Win>
          ))
        : <div className="day-card">{blocks(shown, () => 1).map((br) => <Win key={br[0]!.txn.id}>{br.map((r) => row(r, true))}</Win>)}</div>}
      {more && (
        <div ref={sentinel} className="load-more">
          <button className="btn" onClick={() => setVisible((v) => v + PAGE_SIZE)}>Load more ({rows.length - visible} left)</button>
        </div>
      )}
      {!more && rows.length > PAGE_SIZE && <p className="muted small" style={{ textAlign: 'center' }}>End of history · {rows.length} transactions</p>}
    </div>
  );
}
