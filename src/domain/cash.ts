import type { Account } from './types';
import type { LedgerEntry } from './history';
import type { Paise } from './money';

/** Indian currency notes and coins, in rupees. Ids are stable so counts can be remembered. */
export interface Denomination { id: string; rupees: number; kind: 'note' | 'coin' }
export const DENOMINATIONS: readonly Denomination[] = [
  { id: 'n2000', rupees: 2000, kind: 'note' },
  { id: 'n500', rupees: 500, kind: 'note' },
  { id: 'n200', rupees: 200, kind: 'note' },
  { id: 'n100', rupees: 100, kind: 'note' },
  { id: 'n50', rupees: 50, kind: 'note' },
  { id: 'n20', rupees: 20, kind: 'note' },
  { id: 'n10', rupees: 10, kind: 'note' },
  { id: 'c20', rupees: 20, kind: 'coin' },
  { id: 'c10', rupees: 10, kind: 'coin' },
  { id: 'c5', rupees: 5, kind: 'coin' },
  { id: 'c2', rupees: 2, kind: 'coin' },
  { id: 'c1', rupees: 1, kind: 'coin' },
];

/** Total of a physical cash count in paise. Counts must be whole, non-negative numbers; anything else counts as zero. */
export function countTotal(counts: Record<string, number>): Paise {
  let total = 0;
  for (const d of DENOMINATIONS) {
    const n = counts[d.id];
    if (n !== undefined && Number.isInteger(n) && n > 0) total += n * d.rupees * 100;
  }
  return total;
}

/** Parse what a person typed in a count box: empty is 0, anything not a whole number is rejected (NaN). */
export function parseCount(text: string): number {
  const t = text.trim();
  if (t === '') return 0;
  return /^\d{1,6}$/.test(t) ? Number(t) : Number.NaN;
}

export interface BalanceGroups {
  cash: Paise;
  wallets: Paise;
  bank: Paise;
  /** money owed on credit cards, a positive number; never part of the other three */
  cardDebt: Paise;
  cashAccounts: Account[];
}

/** Splits balances so cash, wallets, bank money and card debt are shown separately and never added together twice. */
export function groupBalances(accounts: Account[], balances: ReadonlyMap<string, Paise>): BalanceGroups {
  const g: BalanceGroups = { cash: 0, wallets: 0, bank: 0, cardDebt: 0, cashAccounts: [] };
  for (const a of accounts) {
    if (a.archived) continue;
    const b = balances.get(a.id) ?? 0;
    if (a.type === 'cash') { g.cash += b; g.cashAccounts.push(a); }
    else if (a.type === 'wallet') g.wallets += b;
    else if (a.type === 'credit_card') g.cardDebt += Math.max(0, -b);
    else g.bank += b;
  }
  return g;
}

/** Money in and out of the given accounts between two dates (inclusive), straight from their ledgers. */
export function flowBetween(ledgers: ReadonlyMap<string, LedgerEntry[]>, accountIds: string[], from: string, to: string): { received: Paise; spent: Paise } {
  let received = 0;
  let spent = 0;
  for (const id of accountIds) {
    for (const e of ledgers.get(id) ?? []) {
      if (e.txn.date < from || e.txn.date > to) continue;
      if (e.effect > 0) received += e.effect; else spent += -e.effect;
    }
  }
  return { received, spent };
}

/** Transfer purposes the app knows how to label. Both are plain account transfers, never income or expense. */
export type TransferKind = 'atm' | 'deposit';
export const TRANSFER_TAG: Record<TransferKind, string> = { atm: 'atm-withdrawal', deposit: 'cash-deposit' };
export function transferKindOf(tags: readonly string[]): TransferKind | null {
  if (tags.includes(TRANSFER_TAG.atm)) return 'atm';
  if (tags.includes(TRANSFER_TAG.deposit)) return 'deposit';
  return null;
}
