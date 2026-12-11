import { SCHEMA_VERSION } from '../domain/types';

type Json = Record<string, unknown>;
type Migration = (data: Json) => Json;

const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

/**
 * Dataset migrations. MIGRATIONS[i] upgrades schema version i to i+1.
 * v0 (pre-release exports) lacked overdraft flags, tags, notes, lender confirmations and reminder lead times.
 */
export const MIGRATIONS: Migration[] = [
  (d) => ({
    ...d,
    accounts: arr(d.accounts).map((a) => ({ allowOverdraft: false, notes: '', archived: false, ...a })),
    transactions: arr(d.transactions).map((t) => ({ tags: [], notes: '', merchant: '', description: '', ...t })),
    loans: arr(d.loans).map((l) => ({ confirmations: [], reminderDaysBefore: 1, cancelled: false, archived: false, notes: '', ...l })),
    emiPayments: arr(d.emiPayments).map((p) => ({ notes: '', status: 'active', ...p })),
    templates: arr(d.templates),
    budgets: arr(d.budgets),
    categories: arr(d.categories),
  }),
];

export function migrateData(data: Json, fromVersion: number): Json {
  if (fromVersion > SCHEMA_VERSION) throw new Error('Data was created by a newer version of the app');
  let cur = data;
  for (let v = fromVersion; v < SCHEMA_VERSION; v++) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`No migration from schema version ${v}`);
    cur = m(cur);
  }
  return cur;
}
