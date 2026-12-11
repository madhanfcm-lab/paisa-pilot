import type { Transaction } from './types';
import type { Paise } from './money';

/** Normalised identity of a person: trimmed, lower-case, single spaces. "Ravi  K" and "ravi k" are the same person. */
export function personKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface PersonLent {
  key: string;
  name: string;
  lent: Paise;
  returned: Paise;
  /** lent − returned (never shown negative in the UI; integrity flags it) */
  outstanding: Paise;
  lastDate: string;
  entries: Transaction[];
}

/** Per-person totals of money lent and repayments received. Sorted: owed first, largest first. */
export function lentSummary(txns: Transaction[]): PersonLent[] {
  const map = new Map<string, PersonLent>();
  for (const t of txns) {
    if ((t.type !== 'lend' && t.type !== 'lend_return') || !t.counterparty) continue;
    const key = personKey(t.counterparty);
    const p = map.get(key) ?? { key, name: t.counterparty.trim(), lent: 0, returned: 0, outstanding: 0, lastDate: '', entries: [] };
    if (t.type === 'lend') p.lent += t.amount;
    else p.returned += t.amount;
    p.outstanding = p.lent - p.returned;
    if (t.date > p.lastDate) p.lastDate = t.date;
    p.entries.push(t);
    map.set(key, p);
  }
  return [...map.values()].sort((a, b) => Number(b.outstanding > 0) - Number(a.outstanding > 0) || b.outstanding - a.outstanding || a.name.localeCompare(b.name));
}

export function lentOutstanding(txns: Transaction[], key: string): Paise {
  return lentSummary(txns).find((p) => p.key === key)?.outstanding ?? 0;
}

/** Errors if the given transactions leave anyone having returned more than they borrowed. */
export function lentErrors(txns: Transaction[]): string[] {
  return lentSummary(txns).filter((p) => p.outstanding < 0).map((p) => `${p.name} would have returned more than was lent. Delete the repayments first.`);
}
