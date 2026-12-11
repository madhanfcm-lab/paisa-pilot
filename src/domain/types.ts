import type { ISODate } from './dates';
import type { Paise } from './money';

export const SCHEMA_VERSION = 1;

export type AccountType = 'cash' | 'wallet' | 'savings' | 'current' | 'credit_card' | 'other';
export interface Account {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: Paise;
  openingDate: ISODate;
  allowOverdraft: boolean;
  /** credit_card only. openingBalance is then ≤ 0 (the amount already owed), and balance = −outstanding. */
  creditLimit?: Paise;
  /** credit_card only: day of month the statement is generated / payment is due (1–31) */
  statementDay?: number;
  dueDay?: number;
  notes: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * lend / lend_return: money lent to a person and repayments received. Neither is spending nor income: money moves
 * between your account and a receivable ("someone owes me"), tracked per `counterparty`.
 */
export type TxnType = 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment' | 'lend' | 'lend_return';
export const PAYMENT_METHODS = ['cash', 'upi', 'debit_card', 'credit_card', 'net_banking', 'cheque', 'wallet', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash', upi: 'UPI', debit_card: 'Debit card', credit_card: 'Credit card', net_banking: 'Net banking', cheque: 'Cheque', wallet: 'Wallet', other: 'Other',
};

export interface Receipt {
  name: string;
  mime: string;
  /** base64 data URL, size-limited at validation time */
  dataUrl: string;
}
export interface Transaction {
  id: string;
  type: TxnType;
  amount: Paise; // always > 0; direction comes from `type` (+ `direction` for adjustments)
  date: ISODate;
  time: string; // HH:mm
  /** expense: source. income/refund/adjustment: the affected account. transfer: source. */
  accountId: string;
  toAccountId?: string; // transfer destination
  direction?: 'in' | 'out'; // adjustment only
  /** lend / lend_return: the person the money was lent to / received from */
  counterparty?: string;
  categoryId?: string;
  merchant: string;
  description: string;
  notes: string;
  tags: string[];
  receipt?: Receipt;
  linkedEmiId?: string;
  emiPaymentId?: string;
  reference?: string;
  /** how it was paid / received (optional; older records have none) */
  paymentMethod?: PaymentMethod;
  /** refund -> original expense id; correction -> the transaction it corrects */
  reversalOf?: string;
  recurringTemplateId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  kind: 'expense' | 'income';
  system: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  /** "YYYY-MM" */
  month: string;
  /** undefined = total spending budget */
  categoryId?: string;
  amount: Paise;
  createdAt: string;
  updatedAt: string;
}

export type Frequency = 'weekly' | 'fortnightly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
export type LoanModel = 'reducing' | 'flat' | 'manual';
export type LoanType = 'home' | 'personal' | 'vehicle' | 'education' | 'consumer' | 'credit-card' | 'other';

export interface Installment {
  number: number;
  dueDate: ISODate;
  amount: Paise; // total contractual payment (principal + interest + fees)
  principal: Paise;
  interest: Paise; // interest and any fees
}

export interface LenderConfirmation {
  id: string;
  date: ISODate;
  amount: Paise;
  note: string;
}

export interface Loan {
  id: string;
  name: string;
  lender: string;
  type: LoanType;
  model: LoanModel;
  principal: Paise;
  /** annual rate in basis points; 1050 = 10.50% */
  rateBp: number;
  emiAmount: Paise;
  frequency: Frequency;
  startDate: ISODate;
  firstDueDate: ISODate;
  installmentCount: number;
  /** The contractual schedule as originally configured. Actual state is derived from payments. */
  schedule: Installment[];
  confirmations: LenderConfirmation[];
  cancelled: boolean;
  archived: boolean;
  notes: string;
  reminderDaysBefore: number;
  createdAt: string;
  updatedAt: string;
}

export type EmiPaymentKind = 'installment' | 'prepayment';
export interface EmiPayment {
  id: string;
  loanId: string;
  kind: EmiPaymentKind;
  /** installment number paid (installment kind only) */
  installmentNumber?: number;
  amount: Paise;
  date: ISODate;
  accountId: string;
  transactionId: string;
  status: 'active' | 'reversed';
  notes: string;
  createdAt: string;
  updatedAt: string;
  reversedAt?: string;
}

export interface RecurringTemplate {
  id: string;
  name: string;
  amount: Paise;
  accountId: string;
  categoryId: string;
  merchant: string;
  description: string;
  dayOfMonth: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Preferences {
  theme: 'system' | 'light' | 'dark';
  /** account used to prefill quick entry */
  defaultAccountId?: string;
  emiReminders: boolean;
  reminderTime: string; // HH:mm
  quickAddNotification: boolean;
  lastBackupAt?: string;
  lastBackupFile?: string;
  lock?: { enabled: boolean; method: 'pin' | 'device'; salt?: string; hash?: string };
  updatedAt: string;
}

export const STORE_NAMES = [
  'accounts',
  'transactions',
  'categories',
  'budgets',
  'loans',
  'emiPayments',
  'templates',
] as const;
export type StoreName = (typeof STORE_NAMES)[number];

export interface StoreRecordMap {
  accounts: Account;
  transactions: Transaction;
  categories: Category;
  budgets: Budget;
  loans: Loan;
  emiPayments: EmiPayment;
  templates: RecurringTemplate;
}

/** Everything the app persists, as one in-memory snapshot. */
export interface Dataset {
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  loans: Loan[];
  emiPayments: EmiPayment[];
  templates: RecurringTemplate[];
  preferences: Preferences;
}

export const EMI_CATEGORY_ID = 'cat-emi-payments';
