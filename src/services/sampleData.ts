import { addMonths, parts, toDate, todayLocal } from '../domain/dates';
import type { ISODate } from '../domain/dates';
import { calculateEmi } from '../domain/money';
import { budgetSchema } from '../domain/schemas';
import type { Budget, PaymentMethod, StoreName } from '../domain/types';
import { STORE_NAMES } from '../domain/types';
import { loadDataset } from '../storage/dataset';
import { ValidationError } from '../storage/types';
import type { Database } from '../storage/types';
import { createAccount, createTransaction, payCardBill, recordLending, refundTransaction, saveTemplate, applyTemplate } from './ledgerService';
import { createLoan, recordPayment } from './emiService';
import { nowIso } from './util';

/**
 * Demo data so every screen (dashboard, charts, EMI, cards, money lent, budgets, reports) can be tried without typing
 * anything. Every record id contains SAMPLE_MARK, which is how "Remove sample data" finds exactly these records and
 * nothing the user entered. Loading is refused when the user already has their own accounts.
 */
export const SAMPLE_MARK = 'sample-';

const rs = (rupees: number): number => Math.round(rupees * 100);
const BANK = 'sample-acc-bank';
const CASH = 'sample-acc-cash';
const CARD = 'sample-acc-card';

export async function hasSampleData(db: Database): Promise<boolean> {
  const ds = await db.transaction((tx) => loadDataset(tx));
  return ds.accounts.some((a) => a.id.startsWith(SAMPLE_MARK));
}

type Step = { date: ISODate; order: number; run: () => Promise<unknown> };

export async function loadSampleData(db: Database, today: ISODate = todayLocal()): Promise<void> {
  const existing = await db.transaction((tx) => loadDataset(tx));
  if (existing.accounts.length > 0) {
    throw new ValidationError(['Sample data can only be loaded into an empty app, so it never mixes with your own records.']);
  }

  const t = parts(today);
  const firstOfThisMonth = toDate(t.y, t.m, 1);
  const monthStart = (offset: number): ISODate => addMonths(firstOfThisMonth, offset, 1);
  const on = (offset: number, day: number): ISODate => {
    const { y, m } = parts(monthStart(offset));
    return toDate(y, m, day);
  };
  const openDate = monthStart(-3);

  await createAccount(db, { id: BANK, name: 'HDFC Savings (sample)', type: 'savings', openingBalance: rs(85000), openingDate: openDate, allowOverdraft: false, notes: 'Sample data', });
  await createAccount(db, { id: CASH, name: 'Cash in hand (sample)', type: 'cash', openingBalance: rs(4000), openingDate: openDate, allowOverdraft: false, notes: 'Sample data' });
  await createAccount(db, {
    id: CARD, name: 'Visa Credit Card (sample)', type: 'credit_card', openingBalance: 0, openingDate: openDate, allowOverdraft: false,
    creditLimit: rs(100000), statementDay: 5, dueDay: 25, notes: 'Sample data',
  });

  const steps: Step[] = [];
  let seq = 0;
  const add = (date: ISODate, run: () => Promise<unknown>) => {
    if (date <= today && date >= openDate) steps.push({ date, order: seq++, run });
  };
  const methodFor = (accountId: string, forced?: PaymentMethod): PaymentMethod => forced ?? (accountId === CARD ? 'credit_card' : accountId === CASH ? 'cash' : 'net_banking');
  const spend = (id: string, date: ISODate, accountId: string, categoryId: string, merchant: string, description: string, rupees: number, tags: string[] = [], method?: PaymentMethod) =>
    add(date, () =>
      createTransaction(db, { id: `${SAMPLE_MARK}${id}`, type: 'expense', amount: rs(rupees), date, time: '13:15', accountId, categoryId, merchant, description, notes: '', tags, paymentMethod: methodFor(accountId, method) }, { acknowledgeDuplicates: true }),
    );

  // three months of everyday money, oldest first
  const groceries = [3420, 2980, 3650];
  const food = [640, 520, 780];
  const fuel = [1800, 2100, 1950];
  [-2, -1, 0].forEach((off, i) => {
    const ym = `${parts(monthStart(off)).y}${parts(monthStart(off)).m}`;
    add(on(off, 1), () =>
      createTransaction(db, { id: `${SAMPLE_MARK}salary-${ym}`, type: 'income', amount: rs(65000), date: on(off, 1), time: '09:30', accountId: BANK, categoryId: 'cat-salary', paymentMethod: 'net_banking', merchant: 'Acme Pvt Ltd', description: 'Monthly salary', notes: '', tags: [] }, { acknowledgeDuplicates: true }),
    );
    add(on(off, 2), () =>
      createTransaction(db, { id: `${SAMPLE_MARK}atm-${ym}`, type: 'transfer', amount: rs(8000), date: on(off, 2), time: '18:00', accountId: BANK, toAccountId: CASH, merchant: 'ATM withdrawal', description: 'Cash for the month', notes: '', tags: [] }, { acknowledgeDuplicates: true }),
    );
    spend(`rent-${ym}`, on(off, 5), BANK, 'cat-rent', 'Landlord', 'House rent', 18000);
    spend(`power-${ym}`, on(off, 8), BANK, 'cat-utilities', 'State Electricity Board', 'Electricity bill', 1240 + i * 160);
    spend(`groc1-${ym}`, on(off, 6), CASH, 'cat-groceries', 'Fresh Mart', 'Weekly groceries', groceries[i]! / 2);
    spend(`groc2-${ym}`, on(off, 17), CASH, 'cat-groceries', 'Fresh Mart', 'Weekly groceries', groceries[i]! / 2);
    spend(`fuel-${ym}`, on(off, 12), CASH, 'cat-fuel', 'Indian Oil', 'Petrol', fuel[i]!);
    spend(`food1-${ym}`, on(off, 9), CARD, 'cat-food', 'Cafe Mocha', 'Dinner with friends', food[i]!, ['friends']);
    spend(`food2-${ym}`, on(off, 21), CARD, 'cat-food', 'Swiggy', 'Online food order', food[i]! - 120);
    spend(`shop-${ym}`, on(off, 14), CARD, 'cat-shopping', 'Amazon', i === 1 ? 'Headphones' : 'Household items', i === 1 ? 4299 : 1850);
    spend(`ent-${ym}`, on(off, 19), CARD, 'cat-entertainment', 'PVR Cinemas', 'Movie tickets', 780);
    spend(`cab-${ym}`, on(off, 23), CASH, 'cat-transport', 'Uber', 'Cab to airport', 640 + i * 110);
    [4, 11, 18, 25].forEach((d, k) => spend(`upi-${ym}-${d}`, on(off, d), BANK, 'cat-food', k % 2 ? 'Chai Point' : 'Local Cafe', 'Tea and snacks', 60 + k * 35 + i * 10, [], 'upi'));
    add(on(off, 27), () =>
      createTransaction(db, { id: `${SAMPLE_MARK}interest-${ym}`, type: 'income', amount: rs(312 + i * 9), date: on(off, 27), time: '06:00', accountId: BANK, categoryId: 'cat-interest', merchant: 'HDFC Bank', description: 'Savings interest', notes: '', tags: [] }, { acknowledgeDuplicates: true }),
    );
  });

  // credit card bill for the previous month is paid on the 25th (this month's bill stays outstanding on purpose)
  const cardSpendByMonth = (i: number) => food[i]! + (food[i]! - 120) + (i === 1 ? 4299 : 1850) + 780;
  [-1, 0].forEach((off) => {
    const prev = off === -1 ? 0 : 1; // index of the month whose purchases are being paid
    add(on(off, 25), () => payCardBill(db, { id: `${SAMPLE_MARK}cardbill-${parts(monthStart(off)).m}`, cardId: CARD, fromAccountId: BANK, amount: rs(cardSpendByMonth(prev)), date: on(off, 25), time: '10:00' }));
  });

  // recurring subscription template, applied for each month
  const tpl = await saveTemplate(db, { id: `${SAMPLE_MARK}tpl-netflix`, name: 'Netflix', amount: rs(649), accountId: CARD, categoryId: 'cat-subscriptions', merchant: 'Netflix', description: 'Netflix subscription', dayOfMonth: 11, active: true });
  [-2, -1, 0].forEach((off) => {
    const month = `${parts(monthStart(off)).y}-${String(parts(monthStart(off)).m).padStart(2, '0')}`;
    if (on(off, 11) <= today && on(off, 11) >= openDate) add(on(off, 11), () => applyTemplate(db, tpl.id, month));
  });

  // refunds: part of the headphones order and half of a cinema booking come back to the card
  add(on(-1, 28), () => refundTransaction(db, `${SAMPLE_MARK}shop-${parts(monthStart(-1)).y}${parts(monthStart(-1)).m}`, rs(1299), on(-1, 28), '11:20', `${SAMPLE_MARK}refund-headphones`));
  add(on(-2, 22), () => refundTransaction(db, `${SAMPLE_MARK}ent-${parts(monthStart(-2)).y}${parts(monthStart(-2)).m}`, rs(390), on(-2, 22), '16:05', `${SAMPLE_MARK}refund-cinema`));
  // money moving between own accounts in the other direction, and a UPI payment received
  add(on(-1, 20), () => createTransaction(db, { id: `${SAMPLE_MARK}deposit-cash`, type: 'transfer', amount: rs(2000), date: on(-1, 20), time: '12:00', accountId: CASH, toAccountId: BANK, merchant: 'Cash deposit', description: 'Deposited spare cash', notes: '', tags: [] }, { acknowledgeDuplicates: true }));
  add(on(-1, 12), () => createTransaction(db, { id: `${SAMPLE_MARK}freelance`, type: 'income', amount: rs(3500), date: on(-1, 12), time: '17:40', accountId: BANK, categoryId: 'cat-salary', merchant: 'Freelance client', description: 'Logo design payment', notes: '', tags: ['freelance'], paymentMethod: 'upi', reference: 'UPI/4482910331' }, { acknowledgeDuplicates: true }));

  // money lent to friends
  add(on(-2, 15), () => recordLending(db, { id: `${SAMPLE_MARK}lend-rahul`, kind: 'lend', person: 'Rahul', accountId: CASH, amount: rs(2500), date: on(-2, 15), note: 'Lent for bike repair' }));
  add(on(-1, 20), () => recordLending(db, { id: `${SAMPLE_MARK}return-rahul`, kind: 'lend_return', person: 'Rahul', accountId: CASH, amount: rs(1000), date: on(-1, 20), note: 'Part payment' }));
  add(on(-1, 3), () => recordLending(db, { id: `${SAMPLE_MARK}lend-anita`, kind: 'lend', person: 'Anita', accountId: BANK, amount: rs(5000), date: on(-1, 3), note: 'Lent for course fee' }));

  // loans: a reducing-balance bike loan and a flat consumer loan, with the instalments already due paid from the bank
  const bikeEmi = calculateEmi(rs(120000), 1000, 12, 12);
  const bike = await createLoan(db, {
    id: `${SAMPLE_MARK}loan-bike`, name: 'Bike loan (sample)', lender: 'Sample Finance Ltd', type: 'vehicle', model: 'reducing',
    principal: rs(120000), rateBp: 1000, emiAmount: bikeEmi, frequency: 'monthly', startDate: on(-3, 10), firstDueDate: on(-2, 10),
    installmentCount: 12, notes: 'Sample data', reminderDaysBefore: 2,
  });
  const phone = await createLoan(db, {
    id: `${SAMPLE_MARK}loan-phone`, name: 'Phone EMI (sample)', lender: 'Sample Bank', type: 'consumer', model: 'flat',
    principal: rs(36000), rateBp: 0, emiAmount: rs(3300), frequency: 'monthly', startDate: on(-3, 18), firstDueDate: on(-2, 18),
    installmentCount: 12, notes: 'Sample data', reminderDaysBefore: 3,
  });
  for (const loan of [bike, phone]) {
    loan.schedule.forEach((row) => {
      add(row.dueDate, () =>
        recordPayment(db, { id: `${SAMPLE_MARK}pay-${loan.id}-${row.number}`, loanId: loan.id, kind: 'installment', installmentNumber: row.number, amount: row.amount, date: row.dueDate, accountId: BANK }, today),
      );
    });
  }

  steps.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  for (const s of steps) await s.run();

  // budgets for this and last month
  const ts = nowIso();
  await db.transaction(async (tx) => {
    const rows: [number, string | undefined, number, string][] = [
      [0, undefined, 45000, 'total'], [0, 'cat-groceries', 7000, 'groceries'], [0, 'cat-food', 4000, 'food'], [0, 'cat-entertainment', 1500, 'ent'],
      [-1, undefined, 45000, 'total'], [-1, 'cat-groceries', 7000, 'groceries'],
    ];
    for (const [off, categoryId, rupees, key] of rows) {
      const { y, m } = parts(monthStart(off));
      const month = `${y}-${String(m).padStart(2, '0')}`;
      const b: Budget = { id: `${SAMPLE_MARK}bud-${key}-${month}`, month, categoryId, amount: rs(rupees), createdAt: ts, updatedAt: ts };
      const parsed = budgetSchema.safeParse(b);
      if (!parsed.success) throw new ValidationError(parsed.error.issues.map((i) => i.message));
      await tx.put('budgets', b);
    }
  });
}

/** Delete exactly the records created by loadSampleData (matched by id), leaving anything the user added untouched. */
export async function removeSampleData(db: Database): Promise<number> {
  return db.transaction(async (tx) => {
    const own = (await tx.getAll('transactions')).filter(
      (t) => !t.id.includes(SAMPLE_MARK) && (t.accountId.includes(SAMPLE_MARK) || t.toAccountId?.includes(SAMPLE_MARK)),
    );
    if (own.length) {
      throw new ValidationError([`You added ${own.length} of your own transaction(s) to the sample accounts. Move or delete them first, so nothing of yours is lost.`]);
    }
    let removed = 0;
    for (const store of STORE_NAMES as readonly StoreName[]) {
      for (const rec of await tx.getAll(store)) {
        if (rec.id.includes(SAMPLE_MARK)) {
          await tx.delete(store, rec.id);
          removed++;
        }
      }
    }
    return removed;
  });
}
