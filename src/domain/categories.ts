import type { Category } from './types';

const EPOCH = '2024-01-01T00:00:00.000Z';
const mk = (id: string, name: string, kind: 'expense' | 'income'): Category => ({
  id,
  name,
  kind,
  system: true,
  archived: false,
  createdAt: EPOCH,
  updatedAt: EPOCH,
});

export const DEFAULT_CATEGORIES: Category[] = [
  mk('cat-food', 'Food & Dining', 'expense'),
  mk('cat-groceries', 'Groceries', 'expense'),
  mk('cat-transport', 'Transport', 'expense'),
  mk('cat-fuel', 'Fuel', 'expense'),
  mk('cat-rent', 'Rent', 'expense'),
  mk('cat-utilities', 'Utilities', 'expense'),
  mk('cat-shopping', 'Shopping', 'expense'),
  mk('cat-healthcare', 'Healthcare', 'expense'),
  mk('cat-education', 'Education', 'expense'),
  mk('cat-entertainment', 'Entertainment', 'expense'),
  mk('cat-subscriptions', 'Subscriptions', 'expense'),
  mk('cat-travel', 'Travel', 'expense'),
  mk('cat-emi-payments', 'EMI Payments', 'expense'),
  mk('cat-misc', 'Miscellaneous', 'expense'),
  mk('cat-salary', 'Salary', 'income'),
  mk('cat-interest', 'Interest', 'income'),
  mk('cat-other-income', 'Other Income', 'income'),
];
