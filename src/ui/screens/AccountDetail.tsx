import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { Account } from '../../domain/types';
import { formatDate, monthRange } from '../../domain/dates';
import { formatINR } from '../../domain/money';
import { setAccountArchived } from '../../services/ledgerService';
import { useAction, useApp } from '../AppContext';
import { CardPanel } from '../components/CardPanel';
import { IconTile } from '../components/CatIcon';
import { Money } from '../components/Money';
import { IconArrowDown, IconArrowUp, IconBack, IconCard, IconEdit, IconFile, IconPlus, IconScale, IconSwap, IconWallet } from '../icons';
import { EmptyState } from '../components/Misc';
import { Modal } from '../components/Modal';
import { ReconcileDialog } from '../components/ReconcileDialog';
import { TransferDialog } from '../components/TransferDialog';
import { PayBillDialog } from '../components/PayBillDialog';
import { StatementDialog } from '../components/StatementDialog';
import { TxnForm } from '../components/TxnForm';
import { HistoryView } from '../history/HistoryView';
import { useHistory } from '../history/useHistory';
import { ACCOUNT_LABEL, AccountForm } from './Accounts';

type Dlg = null | 'add' | 'income' | 'transfer' | 'edit' | 'statement' | 'reconcile' | 'pay';

export function AccountDetail() {
  const { id = '' } = useParams();
  const { ds, balances, today, db, confirm } = useApp();
  const { run } = useAction();
  const { ledgers } = useHistory();
  const [params] = useSearchParams();
  const [dlg, setDlg] = useState<Dlg>(() => (params.get('action') === 'count' ? 'reconcile' : null));
  const account = ds.accounts.find((a) => a.id === id);
  const ledger = useMemo(() => ledgers.get(id) ?? [], [ledgers, id]);

  const stats = useMemo(() => {
    let received = 0;
    let sent = 0;
    let mReceived = 0;
    let mSent = 0;
    const m = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
    for (const e of ledger) {
      if (e.effect > 0) received += e.effect; else sent += -e.effect;
      if (e.txn.date >= m.from && e.txn.date <= m.to) { if (e.effect > 0) mReceived += e.effect; else mSent += -e.effect; }
    }
    return { received, sent, mReceived, mSent };
  }, [ledger, today]);

  if (!account) {
    return <div className="card"><EmptyState title="Account not found" action={<Link className="btn primary" to="/accounts">Back to accounts</Link>}>It may have been removed or the link is old.</EmptyState></div>;
  }
  const isCard = account.type === 'credit_card';
  const isCash = account.type === 'cash';
  const balance = balances.get(account.id) ?? 0;
  const owed = Math.max(0, -balance);
  const archive = async () => {
    const ok = await confirm({ title: account.archived ? 'Restore account?' : 'Archive account?', message: account.archived ? `${account.name} will be available for new transactions again.` : `${account.name} will be hidden from pickers and excluded from totals. Its history is kept.`, confirmLabel: account.archived ? 'Restore' : 'Archive' });
    if (ok) await run(() => setAccountArchived(db, account.id, !account.archived), { success: account.archived ? 'Account restored' : 'Account archived' });
  };
  const showOpening = isCard ? `owed ${formatINR(-account.openingBalance)}` : formatINR(account.openingBalance);

  return (
    <div className="stack">
      <div className="back-row"><Link to="/accounts" className="back-link" aria-label="Back to accounts"><IconBack /> Accounts</Link></div>
      <section className="hero acct-hero card-theme-switch" aria-label="Account summary" data-card={isCard ? 'true' : undefined}>
        <div className="hero-top">
          <IconTile icon={isCard ? IconCard : IconWallet} color="#ffffff" size="sm" />
          <div className="grow"><h1>{account.name}</h1><div className="sub">{ACCOUNT_LABEL[account.type]} {account.archived && '· Archived'}</div></div>
        </div>
        <div>
          <div className="hero-label">{isCard ? 'Outstanding' : isCash ? 'Available cash' : 'Current balance'}</div>
          <div className="num hero-bal">{isCard ? (balance > 0 ? <>Credit <Money value={balance} /></> : <Money value={owed} />) : <Money value={balance} />}</div>
        </div>
        <div className="period-line">
          <span>This month</span>
          <span className="pl-in num">In {formatINR(stats.mReceived)}</span>
          <span className="pl-out num">Out {formatINR(stats.mSent)}</span>
          <span className="num">Net {stats.mReceived - stats.mSent >= 0 ? '+' : '−'}{formatINR(Math.abs(stats.mReceived - stats.mSent))}</span>
        </div>
        <div className="stat-grid">
          <div><span className="l">Opening {isCard ? 'owed' : 'balance'}</span><strong className="num">{isCard ? formatINR(-account.openingBalance) : formatINR(account.openingBalance)}</strong><span className="sub">{formatDate(account.openingDate)}</span></div>
          <div><span className="l">{isCard ? 'Repaid / refunded' : isCash ? 'Cash received' : 'Total received'}</span><strong className="num">{formatINR(stats.received)}</strong></div>
          <div><span className="l">{isCard ? 'Total charged' : isCash ? 'Cash spent' : 'Total sent'}</span><strong className="num">{formatINR(stats.sent)}</strong></div>
        </div>
      </section>

      <div className="action-row" role="group" aria-label="Account actions">
        {isCash ? (
          <>
            <button onClick={() => setDlg('income')} disabled={account.archived}><span className="qa-ico"><IconArrowDown /></span>Cash in</button>
            <button onClick={() => setDlg('add')} disabled={account.archived}><span className="qa-ico"><IconArrowUp /></span>Cash out</button>
            <button onClick={() => setDlg('transfer')} disabled={account.archived}><span className="qa-ico"><IconSwap /></span>Transfer</button>
            <button onClick={() => setDlg('reconcile')} disabled={account.archived} aria-label="Count cash"><span className="qa-ico"><IconScale /></span>Count</button>
            <button onClick={() => setDlg('statement')}><span className="qa-ico"><IconFile /></span>Statement</button>
          </>
        ) : (
          <>
            <button onClick={() => setDlg('add')} disabled={account.archived}><span className="qa-ico"><IconPlus /></span>Add</button>
            <button onClick={() => setDlg('transfer')} disabled={account.archived}><span className="qa-ico"><IconSwap /></span>Transfer</button>
            <button onClick={() => setDlg('statement')}><span className="qa-ico"><IconFile /></span>Statement</button>
            <button onClick={() => setDlg('reconcile')} disabled={account.archived}><span className="qa-ico"><IconScale /></span>Reconcile</button>
            <button onClick={() => setDlg('edit')}><span className="qa-ico"><IconEdit /></span>Edit</button>
          </>
        )}
      </div>

      {isCard && <CardPanel account={account} ledger={ledger} today={today} onPay={() => setDlg('pay')} />}

      <details className="card acct-info">
        <summary>Account info</summary>
        <dl className="kv" style={{ marginTop: 8 }}>
          <dt>Type</dt><dd>{ACCOUNT_LABEL[account.type]}</dd>
          <dt>Opened</dt><dd>{formatDate(account.openingDate)} with {showOpening}</dd>
          {!isCard && <><dt>Overdraft</dt><dd>{account.allowOverdraft ? 'Allowed' : 'Not allowed'}</dd></>}
          <dt>Transactions</dt><dd>{ledger.length}</dd>
          {account.notes && <><dt>Notes</dt><dd>{account.notes}</dd></>}
          <dt>Created</dt><dd className="small">{new Date(account.createdAt).toLocaleString()}</dd>
        </dl>
        {isCash && <button className="btn sm" onClick={() => setDlg('edit')} style={{ marginRight: 8 }}>Edit account</button>}
        <button className="btn sm" onClick={() => void archive()}>{account.archived ? 'Restore account' : 'Archive account'}</button>
      </details>

      <div className="sec-head"><h2>Transaction history</h2></div>
      <HistoryView scope={account.id} accountId={account.id} />

      {dlg === 'add' && <Modal title={isCash ? 'Cash expense' : 'Add transaction'} onClose={() => setDlg(null)}><TxnForm template={{ accountId: account.id, ...(isCash ? { paymentMethod: 'cash' as const } : {}) }} onDone={() => setDlg(null)} /></Modal>}
      {dlg === 'income' && <Modal title="Cash income" onClose={() => setDlg(null)}><TxnForm defaultType="income" template={{ accountId: account.id, type: 'income', paymentMethod: 'cash' }} onDone={() => setDlg(null)} /></Modal>}
      {dlg === 'transfer' && <TransferDialog account={account} onClose={() => setDlg(null)} />}
      {dlg === 'edit' && <Modal title="Edit account" onClose={() => setDlg(null)}><AccountForm initial={account} onDone={() => setDlg(null)} /></Modal>}
      {dlg === 'statement' && <StatementDialog account={account} onClose={() => setDlg(null)} />}
      {dlg === 'reconcile' && <ReconcileDialog account={account} startCounting={params.get('action') === 'count' || isCash} onClose={() => setDlg(null)} />}
      {dlg === 'pay' && <PayBillDialog card={account as Account} onClose={() => setDlg(null)} />}
    </div>
  );
}
