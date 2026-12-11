import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { buildDashboard } from '../../domain/metrics';
import { formatDate, monthLabel, parts } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { loadSampleData } from '../../services/sampleData';
import { useAction, useApp } from '../AppContext';
import { ChartCard, DailyBars, RankedBars } from '../components/Charts';
import { EmptyState, PageHead } from '../components/Misc';
import { MonthPicker } from '../components/MonthPicker';
import { AccountTile } from '../components/AccountCard';
import { IconTile } from '../components/CatIcon';
import { Money } from '../components/Money';
import { TxnRow } from '../history/TxnRow';
import { globalEffect } from '../../domain/history';
import { IconArrowDown, IconArrowUp, IconCalendar, IconCard, IconLoan, IconSwap, IconTarget, IconUsers } from '../icons';
import { useHistory } from '../history/useHistory';
import { flowBetween, groupBalances } from '../../domain/cash';
import { monthRange } from '../../domain/dates';
import { IconChevron, IconPlus, IconScale, IconWallet } from '../icons';

export function Dashboard() {
  const { ds, today, db, balances } = useApp();
  const { ledgers, ctx } = useHistory();
  const nav = useNavigate();
  const { busy, run } = useAction();
  const t = parts(today);
  const [ym, setYm] = useState({ y: t.y, m: t.m });
  const d = useMemo(() => buildDashboard(ds, ym.y, ym.m, today), [ds, ym, today]);
  const catName = (id: string) => ds.categories.find((c) => c.id === id)?.name ?? 'Uncategorised';

  if (!ds.accounts.length) {
    return (
      <>
        <PageHead title="Dashboard" />
        <div className="card">
          <EmptyState title="Welcome — let's set up your first account" action={
            <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link className="btn primary" to="/accounts">Add an account</Link>
              <button className="btn" disabled={busy} onClick={() => void run(() => loadSampleData(db, today), { success: 'Sample data loaded. Remove it any time in Settings.' })}>Load sample data</button>
            </div>
          }>
            Create a cash or bank account with its opening balance, then record expenses, income and EMIs. All data stays on this device.
          </EmptyState>
        </div>
      </>
    );
  }

  const alerts = [...d.overdue.map((o) => ({ ...o, overdue: true })), ...d.upcoming.map((o) => ({ ...o, overdue: false }))];
  const hasCards = d.cards.length > 0;
  const overBudget = d.budgets.filter((b) => b.state !== 'ok');
  const groups = groupBalances(ds.accounts, balances);
  const cashIds = groups.cashAccounts.map((a) => a.id);
  const mr = monthRange(ym.y, ym.m);
  const cashFlow = flowBetween(ledgers, cashIds, mr.from, mr.to);
  const cashLink = groups.cashAccounts.length === 1 ? `/accounts/${groups.cashAccounts[0]!.id}` : '/accounts';
  const mainCash = groups.cashAccounts[0];
  const parts2 = [`Bank ${formatINR(groups.bank)}`, ...(groups.wallets ? [`Wallets ${formatINR(groups.wallets)}`] : []), `Cash ${formatINR(groups.cash)}`];
  const activeAccounts = ds.accounts.filter((a) => !a.archived);
  const cardAccounts = activeAccounts.filter((a) => a.type === 'credit_card');
  const cardLink = cardAccounts.length === 1 ? `/accounts/${cardAccounts[0]!.id}` : '/accounts';
  const recentRows = d.recent.slice(0, 5).map((t) => ({ txn: t, effect: globalEffect(t) }));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const hasUpcoming = alerts.length > 0 || overBudget.length > 0;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="overline">{greeting}</div>
          <h1>Dashboard</h1>
        </div>
        <MonthPicker year={ym.y} month={ym.m} onChange={(y, m) => setYm({ y, m })} />
      </div>

      <section className="hero" aria-label="Summary">
        <div className="hero-label">Available balance</div>
        <div className="hero-value num"><Money value={d.totalAvailable} /></div>
        <div className="hero-sub">{parts2.join(' · ')}</div>
        <div className="hero-pills">
          <Link to="/reports" className="hero-pill" aria-label={`Income ${monthLabel(ym.y, ym.m)} ${formatINR(d.totals.income)}`}>
            <span className="dot"><IconArrowDown /></span>
            <span className="grow"><span className="lbl">Income</span><span className="val num"><Money value={d.totals.income} /></span></span>
          </Link>
          <Link to="/reports" className="hero-pill" aria-label={`Spent ${monthLabel(ym.y, ym.m)} ${formatINR(d.totals.spending)}`}>
            <span className="dot"><IconArrowUp /></span>
            <span className="grow"><span className="lbl">Spent</span><span className="val num"><Money value={d.totals.spending} /></span></span>
          </Link>
        </div>
        <div className="hero-sub">Spent excl. EMI <strong className="num">{formatINR(d.spendingExclEmi)}</strong></div>
        <div className="hero-foot">
          <span>{monthLabel(ym.y, ym.m)} · Net {d.totals.net >= 0 ? '+' : '−'}{formatINR(Math.abs(d.totals.net))}</span>
          <Link to="/reports">Reports ›</Link>
        </div>
      </section>

      <nav className="qa" aria-label="Quick actions">
        <Link to="/quick-add?type=expense"><span className="qa-ico"><IconArrowUp /></span>Expense</Link>
        <Link to="/quick-add?type=income"><span className="qa-ico"><IconArrowDown /></span>Income</Link>
        <Link to="/quick-add?type=transfer"><span className="qa-ico"><IconSwap /></span>Transfer</Link>
        <Link to="/emi"><span className="qa-ico"><IconLoan /></span>Loans</Link>
      </nav>

      <section className="cash-card" aria-label="Cash in hand">
        <Link to={cashLink} className="cash-main" aria-label={`Cash in hand ${formatINR(groups.cash)}. Open cash account`}>
          <IconTile icon={IconWallet} color="#2f9e5b" />
          <span className="grow"><span className="cash-l">Cash in hand</span><span className="cash-v num"><Money value={groups.cash} /></span></span>
          <IconChevron />
        </Link>
        {mainCash ? (
          <>
            <div className="cash-flow">
              <div><span className="l">Received · {monthLabel(ym.y, ym.m)}</span><strong className="num pos">{formatINR(cashFlow.received)}</strong></div>
              <div><span className="l">Spent · {monthLabel(ym.y, ym.m)}</span><strong className="num">{formatINR(cashFlow.spent)}</strong></div>
            </div>
            {groups.cashAccounts.length > 1 && (
              <div className="cash-list">
                {groups.cashAccounts.map((a) => <Link key={a.id} to={`/accounts/${a.id}`}><span>{a.name}</span><strong className="num">{formatINR(balances.get(a.id) ?? 0)}</strong></Link>)}
              </div>
            )}
            <div className="cash-actions">
              <Link to={`/quick-add?type=expense&account=${mainCash.id}`}><IconArrowUp />Cash expense</Link>
              <Link to={`/quick-add?type=income&account=${mainCash.id}`}><IconArrowDown />Cash income</Link>
              <Link to={`/accounts/${mainCash.id}?action=count`}><IconScale />Count cash</Link>
            </div>
          </>
        ) : (
          <div className="cash-empty">Track notes and coins separately from your bank.<Link to="/accounts"><IconPlus />Add a cash account</Link></div>
        )}
      </section>

      {hasUpcoming && (
        <>
          <div className="sec-head"><h2>Upcoming &amp; alerts</h2>{alerts.length > 3 && <Link to="/emi">All EMIs</Link>}</div>
          <div className="day-card" aria-label="Upcoming payments and alerts">
            {alerts.slice(0, 3).map((o) => (
              <Link key={`${o.loanId}-${o.number}`} to={`/emi/${o.loanId}`} className="txn-row">
                <IconTile icon={IconCalendar} color={o.overdue ? '#c4321c' : '#4a6fa5'} />
                <span className="txn-main"><span className="txn-title">{o.loanName} · EMI #{o.number}</span><span className="txn-meta">{o.overdue ? 'Overdue since' : 'Due'} {formatDate(o.dueDate)}</span></span>
                <span className="txn-amt"><span className="num txn-amount"><Money value={o.due} /></span><span className={`chip ${o.overdue ? 'bad' : ''}`}>{o.overdue ? 'Overdue' : 'Upcoming'}</span></span>
              </Link>
            ))}
            {overBudget.map((b) => (
              <Link key={b.budgetId} to="/budgets" className="txn-row">
                <IconTile icon={IconTarget} color={b.state === 'over' ? '#c4321c' : '#a8610b'} />
                <span className="txn-main"><span className="txn-title">{b.categoryId ? catName(b.categoryId) : 'Total spending'} budget</span><span className="txn-meta">{formatINR(b.actual)} of {formatINR(b.planned)}</span></span>
                <span className="txn-amt"><span className={`chip ${b.state === 'over' ? 'bad' : 'warn'}`}>{b.state === 'over' ? 'Over budget' : `${b.pct}% used`}</span></span>
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="sec-head"><h2>Accounts</h2><Link to="/accounts">View all accounts</Link></div>
      <div className="scroller" aria-label="Accounts">
        {activeAccounts.map((a) => <AccountTile key={a.id} account={a} balance={balances.get(a.id) ?? 0} ledger={ledgers.get(a.id)} today={today} />)}
      </div>

      <div className="sec-head"><h2>Loans &amp; credit</h2></div>
      <div className="tiles">
        <Link to="/emi" className="tile">
          <span className="tile-ico"><IconLoan /></span>
          <span className="tile-l">Pending EMIs</span>
          <span className="tile-v num">{d.pendingInstallments}</span>
          <span className="tile-s">{formatINR(d.pendingContractual)} left across {d.activeLoanCount} loan{d.activeLoanCount === 1 ? '' : 's'}</span>
        </Link>
        <Link to="/emi" className="tile">
          <span className="tile-ico"><IconCalendar /></span>
          <span className="tile-l">EMI due this month</span>
          <span className="tile-v num"><Money value={d.monthlyEmiCommitment} /></span>
          <span className="tile-s">Principal left ~{formatINR(d.outstandingEstimate)}</span>
        </Link>
        {hasCards && (
          <Link to={cardLink} className="tile">
            <span className="tile-ico"><IconCard /></span>
            <span className="tile-l">Credit card dues</span>
            <span className={`tile-v num ${d.cardOutstandingTotal ? 'neg' : ''}`}><Money value={d.cardOutstandingTotal} /></span>
            <span className="tile-s">{formatINR(d.cardAvailableCreditTotal)} credit available</span>
            <span className="tile-s">Card spend this month {formatINR(d.cardSpend)}</span>
          </Link>
        )}
        <Link to="/lent" className="tile">
          <span className="tile-ico"><IconUsers /></span>
          <span className="tile-l">Friends owe you</span>
          <span className={`tile-v num ${d.lentOutstanding ? 'pos' : ''}`}><Money value={d.lentOutstanding} /></span>
          <span className="tile-s">{d.lentPeople ? `${d.lentPeople} ${d.lentPeople === 1 ? 'person' : 'people'}` : 'Nobody right now'}</span>
        </Link>
      </div>

      <ChartCard title="Where it went" table={{ columns: ['Category', 'Amount'], rows: d.byCategory.map((c) => [catName(c.id), c.amount]) }}>
        <RankedBars data={d.byCategory.map((c) => ({ name: catName(c.id), value: c.amount }))} />
      </ChartCard>
      <ChartCard title="Daily spending" table={{ columns: ['Date', 'Amount'], rows: d.daily.filter((x) => x.amount).map((x) => [formatDate(x.date), x.amount]) }}>
        <DailyBars data={d.daily.map((x) => ({ label: String(Number(x.date.slice(8))), value: x.amount }))} />
      </ChartCard>

      {d.budgets.length > 0 && (
        <section className="card" aria-label="Budgets">
          <div className="row between"><h2 style={{ margin: 0 }}>Budgets</h2><Link to="/budgets" className="small">Manage</Link></div>
          <div className="stack" style={{ gap: 14, marginTop: 12 }}>
            {d.budgets.map((b) => (
              <div key={b.budgetId}>
                <div className="row between small" style={{ marginBottom: 6 }}><span>{b.categoryId ? catName(b.categoryId) : 'Total spending'}</span><span className="num muted">{formatINR(b.actual)} / {formatINR(b.planned)}</span></div>
                <div className={`progress ${b.state === 'over' ? 'over' : b.state === 'warning' ? 'warn' : ''}`} role="progressbar" aria-valuenow={Math.min(b.pct, 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.categoryId ? catName(b.categoryId) : 'Total'} budget used`}><div style={{ width: `${Math.min(b.pct, 100)}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="sec-head"><h2>Recent transactions</h2><Link to="/transactions">View all</Link></div>
      {recentRows.length ? (
        <div className="day-card" aria-label="Recent transactions">
          {recentRows.map((r) => (
            <TxnRow key={r.txn.id} row={r} refunded={ctx.refunded.has(r.txn.id)} isCard={false} showDate accountName={ctx.accountName} categoryName={ctx.categoryName} onOpen={(row) => nav(`/accounts/${row.txn.accountId}`)} />
          ))}
        </div>
      ) : <div className="card"><EmptyState title="No transactions this month">Tap the + button to add one.</EmptyState></div>}
    </div>
  );
}
