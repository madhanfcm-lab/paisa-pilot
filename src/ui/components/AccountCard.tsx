import { Link } from 'react-router-dom';
import type { Account, AccountType } from '../../domain/types';
import { formatINR } from '../../domain/money';
import { cardSummary } from '../../domain/cards';
import type { LedgerEntry } from '../../domain/history';
import { ACCOUNT_LABEL } from '../screens/Accounts';
import { IconCard, IconHouse, IconWallet, IconLoan } from '../icons';
import { IconTile } from './CatIcon';
import { Money } from './Money';

const LOOK: Record<AccountType, { icon: () => React.ReactElement; color: string }> = {
  cash: { icon: IconWallet, color: '#2f9e5b' },
  wallet: { icon: IconWallet, color: '#d9822b' },
  savings: { icon: IconLoan, color: '#3b6fe0' },
  current: { icon: IconHouse, color: '#7b5cd6' },
  credit_card: { icon: IconCard, color: '#1a8a7a' },
  other: { icon: IconWallet, color: '#7a8699' },
};

export function accountStatus(account: Account, balance: number, today: string, ledger?: LedgerEntry[]): { label: string; tone: '' | 'warn' | 'bad' | 'ok' } {
  if (account.archived) return { label: 'Archived', tone: '' };
  if (account.type === 'credit_card') {
    const s = ledger ? cardSummary(account, ledger, today) : null;
    if (s && s.utilisationPct >= 90) return { label: 'Near limit', tone: 'bad' };
    if (s && s.statementDue > 0 && s.dueDate) return s.dueDate < today ? { label: 'Payment overdue', tone: 'bad' } : { label: `Due ${s.dueDate.slice(8)}/${s.dueDate.slice(5, 7)}`, tone: 'warn' };
    return { label: 'Active', tone: 'ok' };
  }
  return balance < 0 ? { label: 'Overdrawn', tone: 'bad' } : { label: 'Active', tone: 'ok' };
}

export function AccountCard({ account, balance, ledger, today }: { account: Account; balance: number; ledger?: LedgerEntry[]; today: string }) {
  const card = account.type === 'credit_card';
  const owed = Math.max(0, -balance);
  const s = card && ledger ? cardSummary(account, ledger, today) : null;
  const st = accountStatus(account, balance, today, ledger);
  const look = LOOK[account.type];
  const amountText = card ? (balance > 0 ? `Credit ${formatINR(balance)}` : `Owed ${formatINR(owed)}`) : formatINR(balance);
  return (
    <Link to={`/accounts/${account.id}`} className={`acct-card${card ? ' card-type' : ''}`} aria-label={`${account.name}, ${ACCOUNT_LABEL[account.type]}, ${card ? 'outstanding' : 'balance'} ${amountText}. Open account`}>
      <IconTile icon={look.icon} color={look.color} />
      <span className="acct-main">
        <span className="acct-name">{account.name}</span>
        <span className="acct-sub">{ACCOUNT_LABEL[account.type]}{card && s ? ` · ${s.utilisationPct}% used` : ''} <span className={`chip ${st.tone}`}>{st.label}</span></span>
      </span>
      <span className="acct-bal">
        <span className={`num acct-amount ${card ? '' : balance < 0 ? 'neg' : ''}`}>{card ? (balance > 0 ? <>Credit <Money value={balance} /></> : <Money value={owed} />) : <Money value={balance} />}</span>
        <span className="acct-sub">{card ? 'Outstanding' : 'Balance'}</span>
      </span>
      <span className="acct-chev" aria-hidden="true">›</span>
    </Link>
  );
}

/** Compact tile for the dashboard's horizontal account strip. */
export function AccountTile({ account, balance, ledger, today }: { account: Account; balance: number; ledger?: LedgerEntry[]; today: string }) {
  const card = account.type === 'credit_card';
  const s = card && ledger ? cardSummary(account, ledger, today) : null;
  const look = LOOK[account.type];
  return (
    <Link to={`/accounts/${account.id}`} className={`acct-tile${card ? ' card-type' : ''}`} aria-label={`${account.name}. Open account`}>
      <span className="at-top">
        <IconTile icon={look.icon} color={card ? '#ffffff' : look.color} size="sm" />
        <span className="chev" aria-hidden="true">›</span>
      </span>
      <span className="at-name">{account.name.replace(/ \(sample\)$/, '')}</span>
      <span className="at-type">{ACCOUNT_LABEL[account.type]}</span>
      <span className={`num at-bal ${!card && balance < 0 ? 'neg' : ''}`}>{card ? <Money value={Math.max(0, -balance)} /> : <Money value={balance} />}</span>
      {card && s && (
        <>
          <span className="at-type">Outstanding · {s.utilisationPct}% of limit</span>
          <span className="progress" role="progressbar" aria-valuenow={s.utilisationPct} aria-valuemin={0} aria-valuemax={100} aria-label="Credit used"><div style={{ width: `${s.utilisationPct}%` }} /></span>
        </>
      )}
    </Link>
  );
}
