import { DEFAULT_CATEGORIES } from '../domain/categories';
import { STORE_NAMES } from '../domain/types';
import type { Dataset, Preferences } from '../domain/types';
import { preferencesSchema } from '../domain/schemas';
import { defaultPreferences } from './types';
import type { Database, Tx } from './types';

const PREFS_KEY = 'preferences';

export async function loadPreferences(tx: Tx): Promise<Preferences> {
  const parsed = preferencesSchema.safeParse(await tx.getMeta(PREFS_KEY));
  return parsed.success ? parsed.data : defaultPreferences();
}

export const PREFERENCES_KEY = PREFS_KEY;

export async function loadDataset(tx: Tx): Promise<Dataset> {
  const [accounts, transactions, categories, budgets, loans, emiPayments, templates, prefs] = await Promise.all([
    tx.getAll('accounts'),
    tx.getAll('transactions'),
    tx.getAll('categories'),
    tx.getAll('budgets'),
    tx.getAll('loans'),
    tx.getAll('emiPayments'),
    tx.getAll('templates'),
    tx.getMeta(PREFS_KEY),
  ]);
  const parsed = preferencesSchema.safeParse(prefs);
  return {
    accounts,
    transactions,
    categories,
    budgets,
    loans,
    emiPayments,
    templates,
    preferences: parsed.success ? parsed.data : defaultPreferences(),
  };
}

export async function savePreferences(tx: Tx, prefs: Preferences): Promise<void> {
  await tx.putMeta(PREFS_KEY, prefs);
}

/** Replace the whole database content inside the caller's transaction. */
export async function writeDataset(tx: Tx, ds: Dataset, preservePrefs?: Partial<Preferences>): Promise<void> {
  for (const s of STORE_NAMES) await tx.clear(s);
  for (const a of ds.accounts) await tx.put('accounts', a);
  for (const t of ds.transactions) await tx.put('transactions', t);
  for (const c of ds.categories) await tx.put('categories', c);
  for (const b of ds.budgets) await tx.put('budgets', b);
  for (const l of ds.loans) await tx.put('loans', l);
  for (const p of ds.emiPayments) await tx.put('emiPayments', p);
  for (const t of ds.templates) await tx.put('templates', t);
  await savePreferences(tx, { ...ds.preferences, ...preservePrefs });
}

export function readDataset(db: Database): Promise<Dataset> {
  return db.transaction((tx) => loadDataset(tx));
}

/** Seed the system categories on first launch. Idempotent. */
export async function ensureSeed(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    const existing = new Set((await tx.getAll('categories')).map((c) => c.id));
    for (const c of DEFAULT_CATEGORIES) if (!existing.has(c.id)) await tx.put('categories', c);
    if ((await tx.getMeta(PREFS_KEY)) === undefined) {
      await savePreferences(tx, { ...defaultPreferences(), updatedAt: new Date().toISOString() });
    }
  });
}
