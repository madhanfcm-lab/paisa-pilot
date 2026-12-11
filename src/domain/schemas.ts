import { z } from 'zod';
import { isValidDate } from './dates';
import { MAX_PAISE } from './money';

const id = z.string().min(1).max(80);
const isoDate = z.string().refine(isValidDate, 'Enter a valid date (YYYY-MM-DD)');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time (HH:mm)');
const timestamp = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid timestamp');
const paise = z.number().int('Amount must be whole paise').min(-MAX_PAISE).max(MAX_PAISE);
const positivePaise = paise.refine((n) => n > 0, 'Amount must be greater than zero');
const text = (max: number) => z.string().max(max);

export const accountSchema = z
  .object({
    id,
    name: z.string().trim().min(1, 'Name is required').max(60),
    type: z.enum(['cash', 'wallet', 'savings', 'current', 'credit_card', 'other']),
    openingBalance: paise,
    openingDate: isoDate,
    allowOverdraft: z.boolean(),
    creditLimit: positivePaise.optional(),
    statementDay: z.number().int().min(1).max(31).optional(),
    dueDay: z.number().int().min(1).max(31).optional(),
    notes: text(500),
    archived: z.boolean(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .superRefine((a, ctx) => {
    if (a.type === 'credit_card') {
      if (!a.creditLimit) ctx.addIssue({ code: 'custom', path: ['creditLimit'], message: 'Enter the credit limit' });
      else if (a.openingBalance < -a.creditLimit) {
        ctx.addIssue({ code: 'custom', path: ['openingBalance'], message: 'Outstanding amount is above the credit limit' });
      }
      if (a.openingBalance > 0) ctx.addIssue({ code: 'custom', path: ['openingBalance'], message: 'A card opening balance is the amount owed (zero or negative)' });
    } else if (a.creditLimit !== undefined || a.statementDay !== undefined || a.dueDay !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['creditLimit'], message: 'Only credit cards have a limit, statement day or due day' });
    }
  });

export const RECEIPT_MAX_BYTES = 1_500_000;
export const receiptSchema = z.object({
  name: text(120),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  dataUrl: z
    .string()
    .startsWith('data:')
    .max(Math.ceil(RECEIPT_MAX_BYTES * 1.4), 'Receipt is too large (max 1.5 MB)'),
});

export const transactionSchema = z
  .object({
    id,
    type: z.enum(['expense', 'income', 'transfer', 'refund', 'adjustment', 'lend', 'lend_return']),
    amount: positivePaise,
    date: isoDate,
    time,
    accountId: id,
    toAccountId: id.optional(),
    direction: z.enum(['in', 'out']).optional(),
    counterparty: z.string().trim().min(1).max(60).optional(),
    categoryId: id.optional(),
    merchant: text(100),
    description: text(200),
    notes: text(1000),
    tags: z.array(z.string().trim().min(1).max(30)).max(10),
    receipt: receiptSchema.optional(),
    linkedEmiId: id.optional(),
    emiPaymentId: id.optional(),
    reference: text(60).optional(),
    paymentMethod: z.enum(['cash', 'upi', 'debit_card', 'credit_card', 'net_banking', 'cheque', 'wallet', 'other']).optional(),
    reversalOf: id.optional(),
    recurringTemplateId: id.optional(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .superRefine((t, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (t.type === 'transfer') {
      if (!t.toAccountId) bad('toAccountId', 'Choose a destination account');
      else if (t.toAccountId === t.accountId) bad('toAccountId', 'Source and destination must differ');
      if (t.categoryId) bad('categoryId', 'Transfers cannot have a category');
    } else if (t.toAccountId) bad('toAccountId', 'Only transfers have a destination account');
    if (t.type === 'adjustment' && !t.direction) bad('direction', 'Adjustment needs a direction');
    if (t.type !== 'adjustment' && t.direction) bad('direction', 'Only adjustments have a direction');
    if ((t.type === 'expense' || t.type === 'income' || t.type === 'refund') && !t.categoryId) {
      bad('categoryId', 'Choose a category');
    }
    if (t.type === 'lend' || t.type === 'lend_return') {
      if (!t.counterparty) bad('counterparty', 'Enter the person’s name');
      if (t.categoryId) bad('categoryId', 'Lending has no category');
      if (t.toAccountId) bad('toAccountId', 'Lending has no destination account');
    }
    if (t.linkedEmiId && t.type !== 'expense') bad('linkedEmiId', 'Only expenses can be linked to an EMI');
  });

export const categorySchema = z.object({
  id,
  name: z.string().trim().min(1, 'Name is required').max(40),
  kind: z.enum(['expense', 'income']),
  system: z.boolean(),
  archived: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const budgetSchema = z.object({
  id,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Invalid month'),
  categoryId: id.optional(),
  amount: positivePaise,
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const FREQUENCIES = ['weekly', 'fortnightly', 'monthly', 'quarterly', 'half-yearly', 'yearly'] as const;

export const installmentSchema = z
  .object({
    number: z.number().int().min(1),
    dueDate: isoDate,
    amount: positivePaise,
    principal: paise.min(0),
    interest: paise.min(0),
  })
  .refine((i) => i.principal + i.interest === i.amount, 'Principal + interest must equal the installment amount');

export const loanSchema = z
  .object({
    id,
    name: z.string().trim().min(1, 'Name is required').max(80),
    lender: text(80),
    type: z.enum(['home', 'personal', 'vehicle', 'education', 'consumer', 'credit-card', 'other']),
    model: z.enum(['reducing', 'flat', 'manual']),
    principal: positivePaise,
    rateBp: z.number().int().min(0).max(10_000),
    emiAmount: positivePaise,
    frequency: z.enum(FREQUENCIES),
    startDate: isoDate,
    firstDueDate: isoDate,
    installmentCount: z.number().int().min(1).max(1200),
    schedule: z.array(installmentSchema).min(1).max(1200),
    confirmations: z.array(
      z.object({ id, date: isoDate, amount: paise.min(0), note: text(200) }),
    ),
    cancelled: z.boolean(),
    archived: z.boolean(),
    notes: text(1000),
    reminderDaysBefore: z.number().int().min(0).max(30),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .superRefine((l, ctx) => {
    if (l.firstDueDate < l.startDate) {
      ctx.addIssue({ code: 'custom', path: ['firstDueDate'], message: 'First due date cannot be before the start date' });
    }
    l.schedule.forEach((row, i) => {
      if (row.number !== i + 1) ctx.addIssue({ code: 'custom', path: ['schedule', i], message: 'Installments must be numbered 1..n' });
      const prev = l.schedule[i - 1];
      if (prev && row.dueDate <= prev.dueDate) {
        ctx.addIssue({ code: 'custom', path: ['schedule', i, 'dueDate'], message: 'Due dates must be increasing' });
      }
    });
    if (l.schedule.length !== l.installmentCount) {
      ctx.addIssue({ code: 'custom', path: ['installmentCount'], message: 'Schedule length does not match installment count' });
    }
  });

export const emiPaymentSchema = z.object({
  id,
  loanId: id,
  kind: z.enum(['installment', 'prepayment']),
  installmentNumber: z.number().int().min(1).optional(),
  amount: positivePaise,
  date: isoDate,
  accountId: id,
  transactionId: id,
  status: z.enum(['active', 'reversed']),
  notes: text(500),
  createdAt: timestamp,
  updatedAt: timestamp,
  reversedAt: timestamp.optional(),
});

export const templateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  amount: positivePaise,
  accountId: id,
  categoryId: id,
  merchant: text(100),
  description: text(200),
  dayOfMonth: z.number().int().min(1).max(31),
  active: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const preferencesSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']),
  defaultAccountId: id.optional(),
  emiReminders: z.boolean(),
  reminderTime: time,
  quickAddNotification: z.boolean(),
  lastBackupAt: timestamp.optional(),
  lastBackupFile: text(200).optional(),
  lock: z
    .object({
      enabled: z.boolean(),
      method: z.enum(['pin', 'device']),
      salt: z.string().optional(),
      hash: z.string().optional(),
    })
    .optional(),
  updatedAt: timestamp,
});
