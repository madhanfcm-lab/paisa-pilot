import { parseCsv, toCsv } from '../domain/csv';
import { isValidDate } from '../domain/dates';
import { accountBalances, findDuplicates, validateTransaction } from '../domain/ledger';
import { paiseToInput, tryParseRupees } from '../domain/money';
import type { Dataset, Transaction, TxnType } from '../domain/types';
import { loadDataset } from '../storage/dataset';
import { ValidationError } from '../storage/types';
import type { Database } from '../storage/types';
import { newId, nowIso } from './util';

export const MAX_CSV_BYTES = 10 * 1024 * 1024;
export const MAX_CSV_ROWS = 20000;

export const CSV_FIELDS = ['date', 'time', 'type', 'amount', 'account', 'toAccount', 'category', 'merchant', 'description', 'notes', 'tags', 'reference'] as const;
export type CsvField = (typeof CSV_FIELDS)[number];
export const REQUIRED_FIELDS: CsvField[] = ['date', 'amount', 'type'];

export function exportTransactionsCsv(ds: Pick<Dataset, 'accounts' | 'categories' | 'transactions'>, txns: Transaction[] = ds.transactions): string {
  const acc = new Map(ds.accounts.map((a) => [a.id, a.name]));
  const cat = new Map(ds.categories.map((c) => [c.id, c.name]));
  const rows = [
    [...CSV_FIELDS, 'id'],
    ...txns.map((t) => [
      t.date, t.time, t.type, paiseToInput(t.amount) + (t.type === 'adjustment' ? '' : ''),
      acc.get(t.accountId) ?? '', t.toAccountId ? (acc.get(t.toAccountId) ?? '') : '',
      t.categoryId ? (cat.get(t.categoryId) ?? '') : '', t.merchant, t.description, t.notes, t.tags.join('|'), t.reference ?? '', t.id,
    ]),
  ];
  return toCsv(rows);
}

export interface CsvTable {
  headers: string[];
  rows: string[][];
}

export function readCsvTable(text: string): CsvTable {
  if (text.length > MAX_CSV_BYTES) throw new ValidationError(['CSV file is too large (limit 10 MB)']);
  const all = parseCsv(text);
  const [headers, ...rows] = all;
  if (!headers) throw new ValidationError(['CSV is empty']);
  if (rows.length > MAX_CSV_ROWS) throw new ValidationError([`CSV has more than ${MAX_CSV_ROWS} rows`]);
  return { headers: headers.map((h) => h.trim()), rows };
}

const ALIASES: Record<CsvField, string[]> = {
  date: ['date', 'transaction date', 'txn date', 'value date'],
  time: ['time'],
  type: ['type', 'transaction type'],
  amount: ['amount', 'value', 'amt'],
  account: ['account', 'account name', 'source account'],
  toAccount: ['toaccount', 'to account', 'destination account', 'destination'],
  category: ['category'],
  merchant: ['merchant', 'payee', 'vendor'],
  description: ['description', 'narration', 'details', 'memo'],
  notes: ['notes', 'note', 'remarks'],
  tags: ['tags', 'tag', 'labels'],
  reference: ['reference', 'ref', 'ref no', 'reference number'],
};

export function suggestMapping(headers: string[]): Partial<Record<CsvField, string>> {
  const out: Partial<Record<CsvField, string>> = {};
  for (const f of CSV_FIELDS) {
    const hit = headers.find((h) => ALIASES[f].includes(h.trim().toLowerCase()));
    if (hit) out[f] = hit;
  }
  return out;
}

export interface ImportOptions {
  mapping: Partial<Record<CsvField, string>>;
  /** used when the file has no account column or an empty account cell */
  defaultAccountId?: string;
  /** used when the file has no type column */
  defaultType?: TxnType;
  createMissingCategories: boolean;
}

export interface RowResult {
  line: number; // 1-based line in file (header = 1)
  status: 'ok' | 'error' | 'duplicate';
  messages: string[];
  transaction?: Transaction;
}

export interface ImportPreview {
  rows: RowResult[];
  okCount: number;
  errorCount: number;
  duplicateCount: number;
  newCategories: string[];
}

const unguard = (s: string) => s.replace(/^'(?=[=+\-@])/, '');

/** Validate every row against the existing dataset. Writes nothing. */
export function previewCsvImport(table: CsvTable, ds: Dataset, opts: ImportOptions): ImportPreview {
  const idx = (f: CsvField) => {
    const h = opts.mapping[f];
    return h ? table.headers.indexOf(h) : -1;
  };
  const cell = (row: string[], f: CsvField) => {
    const i = idx(f);
    return i >= 0 ? unguard((row[i] ?? '').trim()) : '';
  };
  const accByName = new Map(ds.accounts.filter((a) => !a.archived).map((a) => [a.name.trim().toLowerCase(), a]));
  const catByKey = new Map(ds.categories.map((c) => [`${c.kind}:${c.name.trim().toLowerCase()}`, c]));
  const newCats = new Set<string>();
  const accepted: Transaction[] = [];
  const results: RowResult[] = [];
  const ts = nowIso();

  table.rows.forEach((row, r) => {
    const line = r + 2;
    const messages: string[] = [];
    const date = cell(row, 'date');
    if (!isValidDate(date)) messages.push(`Invalid date "${date}" (use YYYY-MM-DD)`);
    const amount = tryParseRupees(cell(row, 'amount').replace(/^-/, ''));
    if (amount === null || amount <= 0) messages.push(`Invalid amount "${cell(row, 'amount')}"`);
    const typeRaw = (cell(row, 'type') || opts.defaultType || '').toLowerCase();
    const type = (['expense', 'income', 'transfer', 'refund', 'adjustment'] as const).find((t) => t === typeRaw);
    if (!type) messages.push(`Invalid type "${typeRaw}"`);
    const accName = cell(row, 'account');
    const account = accName ? accByName.get(accName.toLowerCase()) : ds.accounts.find((a) => a.id === opts.defaultAccountId);
    if (!account) messages.push(accName ? `Unknown account "${accName}"` : 'No account in file and no default account chosen');
    const toName = cell(row, 'toAccount');
    const toAccount = toName ? accByName.get(toName.toLowerCase()) : undefined;
    if (type === 'transfer' && !toAccount) messages.push(`Unknown destination account "${toName}"`);
    if (type === 'adjustment') messages.push('Adjustments cannot be imported');

    let categoryId: string | undefined;
    if (type && type !== 'transfer' && type !== 'adjustment') {
      const kind = type === 'income' ? 'income' : 'expense';
      const name = cell(row, 'category') || (kind === 'income' ? 'Other Income' : 'Miscellaneous');
      const found = catByKey.get(`${kind}:${name.toLowerCase()}`);
      if (found) categoryId = found.id;
      else if (opts.createMissingCategories) {
        const id = `cat-import-${kind}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 70);
        newCats.add(`${kind}:${name}`);
        categoryId = id;
      } else messages.push(`Unknown category "${name}"`);
    }
    const time = cell(row, 'time') || '00:00';
    const txn: Transaction | undefined =
      messages.length === 0 && type && account && amount
        ? {
            id: newId('txn'), type, amount, date, time, accountId: account.id,
            toAccountId: type === 'transfer' ? toAccount?.id : undefined,
            categoryId, merchant: cell(row, 'merchant').slice(0, 100), description: cell(row, 'description').slice(0, 200),
            notes: cell(row, 'notes').slice(0, 1000),
            tags: cell(row, 'tags').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 10),
            reference: cell(row, 'reference') || undefined, createdAt: ts, updatedAt: ts,
          }
        : undefined;
    if (txn) {
      // validate against the dataset augmented with categories we will create
      const probe: Dataset = {
        ...ds,
        categories: [
          ...ds.categories,
          ...[...newCats].map((k) => {
            const [kind, ...n] = k.split(':');
            return { id: `cat-import-${kind}-${n.join(':').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 70), name: n.join(':'), kind: kind as 'expense' | 'income', system: false, archived: false, createdAt: ts, updatedAt: ts };
          }),
        ],
      };
      messages.push(...validateTransaction(txn, probe, { skipOverdraft: true }));
    }
    if (!txn || messages.length) {
      results.push({ line, status: 'error', messages });
      return;
    }
    const dup = findDuplicates(txn, [...ds.transactions, ...accepted]);
    if (dup.length) {
      results.push({ line, status: 'duplicate', messages: ['Looks like an existing transaction (same date, amount, account, merchant)'], transaction: txn });
      return;
    }
    accepted.push(txn);
    results.push({ line, status: 'ok', messages: [], transaction: txn });
  });
  return {
    rows: results,
    okCount: results.filter((x) => x.status === 'ok').length,
    errorCount: results.filter((x) => x.status === 'error').length,
    duplicateCount: results.filter((x) => x.status === 'duplicate').length,
    newCategories: [...newCats].map((k) => k.split(':').slice(1).join(':')),
  };
}

/** Atomically import the previewed rows. Duplicates are imported only if `includeDuplicates`. Account balances may not go negative (unless overdraft is enabled). */
export async function applyCsvImport(db: Database, preview: ImportPreview, opts: { includeDuplicates: boolean }): Promise<number> {
  const toAdd = preview.rows
    .filter((r) => r.transaction && (r.status === 'ok' || (r.status === 'duplicate' && opts.includeDuplicates)))
    .map((r) => r.transaction as Transaction);
  return db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    const ts = nowIso();
    const catIds = new Set(ds.categories.map((c) => c.id));
    for (const t of toAdd) {
      if (t.categoryId && !catIds.has(t.categoryId)) {
        const m = /^cat-import-(expense|income)-/.exec(t.categoryId);
        const display = preview.newCategories.find((n) => `cat-import-${m?.[1]}-${n.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 70) === t.categoryId);
        await tx.put('categories', { id: t.categoryId, name: display ?? 'Imported', kind: (m?.[1] as 'expense' | 'income') ?? 'expense', system: false, archived: false, createdAt: ts, updatedAt: ts });
        catIds.add(t.categoryId);
      }
      await tx.put('transactions', t);
    }
    const before = accountBalances(ds);
    const after = accountBalances({ accounts: ds.accounts, transactions: [...ds.transactions, ...toAdd] });
    const bad = ds.accounts.filter((a) => (after.get(a.id) ?? 0) < 0 && (after.get(a.id) ?? 0) < (before.get(a.id) ?? 0) && !a.allowOverdraft);
    if (bad.length) throw new ValidationError([`Import would make these accounts negative: ${bad.map((a) => a.name).join(', ')}. Nothing was imported.`]);
    return toAdd.length;
  });
}
