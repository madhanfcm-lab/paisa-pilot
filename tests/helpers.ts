import { MemoryDatabase } from '../src/storage/memory';
import { ensureSeed, readDataset } from '../src/storage/dataset';
import { createAccount, createTransaction } from '../src/services/ledgerService';
import { createLoan } from '../src/services/emiService';
import type { Account, Loan, Transaction } from '../src/domain/types';
import type { Database } from '../src/storage/types';
import { EMI_CATEGORY_ID } from '../src/domain/types';

export async function makeDb(): Promise<MemoryDatabase> {
  const db = new MemoryDatabase();
  await ensureSeed(db);
  return db;
}

export const rupees = (n: number) => Math.round(n * 100);

export async function seedAccounts(db: Database): Promise<{ cash: Account; hdfc: Account; sbi: Account }> {
  const base = { openingDate: '2025-01-01', allowOverdraft: false, notes: '' };
  const cash = await createAccount(db, { ...base, name: 'Wallet', type: 'cash', openingBalance: rupees(5000) });
  const hdfc = await createAccount(db, { ...base, name: 'HDFC Savings', type: 'savings', openingBalance: rupees(100000) });
  const sbi = await createAccount(db, { ...base, name: 'SBI Current', type: 'current', openingBalance: rupees(20000) });
  return { cash, hdfc, sbi };
}

export function expenseInput(accountId: string, amount: number, date = '2025-06-10', over: Partial<Transaction> = {}) {
  return {
    type: 'expense' as const, amount, date, time: '12:00', accountId, categoryId: 'cat-food',
    merchant: 'Cafe', description: 'Lunch', notes: '', tags: [], ...over,
  };
}

export async function addTxn(db: Database, accountId: string, amount: number, date: string, over: Partial<Transaction> = {}) {
  const r = await createTransaction(db, expenseInput(accountId, amount, date, over), { acknowledgeDuplicates: true });
  return r.transaction;
}

export async function seedLoan(db: Database, over: Partial<Parameters<typeof createLoan>[1]> = {}): Promise<Loan> {
  return createLoan(db, {
    name: 'Car Loan', lender: 'HDFC Bank', type: 'vehicle', model: 'reducing',
    principal: rupees(120000), rateBp: 1200, emiAmount: rupees(10661.85), frequency: 'monthly',
    startDate: '2025-01-05', firstDueDate: '2025-02-05', installmentCount: 12, notes: '', reminderDaysBefore: 1, ...over,
  });
}

export const snapshot = (db: Database) => readDataset(db);
export { EMI_CATEGORY_ID };
