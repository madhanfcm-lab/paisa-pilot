import type { ReactNode } from 'react';
import type { LoanStatus } from '../../domain/loans';
import { IconInbox } from '../icons';
import { Money } from './Money';

export function Skeleton({ h = 16, w = '100%', r }: { h?: number; w?: string | number; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
}

export function Amount({ value, signed, className = '' }: { value: number; signed?: boolean; className?: string }) {
  const cls = signed ? (value > 0 ? 'pos' : value < 0 ? 'neg' : '') : '';
  return <span className={`num ${cls} ${className}`}><Money value={value} sign={signed && value > 0 ? '+' : undefined} /></span>;
}

export function Metric({ label, value, hint, children }: { label: string; value?: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="card metric">
      <div className="label">{label}</div>
      {value !== undefined && <div className="value">{value}</div>}
      {hint && <div className="hint">{hint}</div>}
      {children}
    </div>
  );
}

export function EmptyState({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-ico" aria-hidden="true">{icon ?? <IconInbox />}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      <div className="actions">{children}</div>
    </div>
  );
}

const STATUS_CLASS: Record<LoanStatus, string> = { upcoming: '', active: 'ok', overdue: 'bad', completed: 'ok', cancelled: '' };
export function LoanStatusChip({ status }: { status: LoanStatus }) {
  return <span className={`chip ${STATUS_CLASS[status]}`}>{status}</span>;
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="muted small">Page {page} of {pages}</span>
      <button className="btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}
