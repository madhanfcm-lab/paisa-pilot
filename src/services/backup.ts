import { z } from 'zod';
import { SCHEMA_VERSION } from '../domain/types';
import type { Dataset, Preferences } from '../domain/types';
import {
  accountSchema, budgetSchema, categorySchema, emiPaymentSchema, loanSchema, preferencesSchema, templateSchema, transactionSchema,
} from '../domain/schemas';
import { checkIntegrity } from '../domain/integrity';
import type { IntegrityIssue } from '../domain/integrity';
import { findDuplicates } from '../domain/ledger';
import { loadDataset, savePreferences, writeDataset } from '../storage/dataset';
import { ValidationError } from '../storage/types';
import type { Database } from '../storage/types';
import { migrateData } from './migrations';
import { nowIso } from './util';

export const APP_ID = 'finance-manager';
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

export interface BackupFile {
  app: typeof APP_ID;
  schemaVersion: number;
  exportedAt: string;
  integrity: { counts: Record<string, number>; checksum: string };
  data: Omit<Dataset, 'preferences'> & { preferences: Omit<Preferences, 'lock'> };
}

const COUNT_KEYS = ['accounts', 'transactions', 'categories', 'budgets', 'loans', 'emiPayments', 'templates'] as const;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Deterministic JSON (sorted object keys) so the checksum is stable across engines. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

export async function buildBackup(ds: Dataset): Promise<BackupFile> {
  // The app-lock hash is device-specific and is deliberately never exported.
  const { lock: _lock, ...prefs } = ds.preferences;
  void _lock;
  const data = { ...ds, preferences: prefs };
  return {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(),
    integrity: {
      counts: Object.fromEntries(COUNT_KEYS.map((k) => [k, ds[k].length])),
      checksum: await sha256(canonicalJson(data)),
    },
    data,
  };
}

export const backupFileName = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `finance-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}

export interface ParsedBackup {
  ok: boolean;
  /** problems that block applying the file */
  errors: string[];
  warnings: string[];
  dataset?: Dataset;
  version?: number;
  exportedAt?: string;
  counts?: Record<string, number>;
  checksumOk?: boolean;
}

const rawShape = z.object({
  app: z.literal(APP_ID),
  schemaVersion: z.number().int().min(0),
  exportedAt: z.string(),
  integrity: z.object({ counts: z.record(z.string(), z.number()), checksum: z.string() }).optional(),
  data: z.record(z.string(), z.unknown()),
});

const MAX_ERRORS = 30;

/** Parse and fully validate a backup file's text. Nothing is applied; all problems are reported. */
export async function parseBackup(text: string): Promise<ParsedBackup> {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, errors: ['File is too large to be a backup (limit 50 MB)'], warnings: [] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['File is not valid JSON'], warnings: [] };
  }
  const shape = rawShape.safeParse(json);
  if (!shape.success) return { ok: false, errors: ['This file is not a Paisa Pilot backup'], warnings: [] };
  const file = shape.data;
  if (file.schemaVersion > SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [`Backup uses schema version ${file.schemaVersion}, newer than this app supports (${SCHEMA_VERSION}). Update the app first.`],
      warnings: [],
      version: file.schemaVersion,
    };
  }
  const warnings: string[] = [];
  const errors: string[] = [];
  let checksumOk: boolean | undefined;
  if (file.integrity && file.schemaVersion === SCHEMA_VERSION) {
    checksumOk = (await sha256(canonicalJson(file.data))) === file.integrity.checksum;
    if (!checksumOk) warnings.push('Checksum mismatch: the file was modified after export or is damaged. Review the preview carefully.');
  }
  let data: Record<string, unknown>;
  try {
    data = migrateData(file.data, file.schemaVersion);
    if (file.schemaVersion < SCHEMA_VERSION) warnings.push(`Backup was migrated from schema version ${file.schemaVersion}.`);
  } catch (e) {
    return { ok: false, errors: [e instanceof Error ? e.message : 'Migration failed'], warnings };
  }

  const validate = <T>(name: string, schema: z.ZodType<T>, items: unknown): T[] => {
    if (!Array.isArray(items)) {
      errors.push(`"${name}" is missing or not a list`);
      return [];
    }
    const good: T[] = [];
    items.forEach((it, i) => {
      const r = schema.safeParse(it);
      if (r.success) good.push(r.data);
      else if (errors.length < MAX_ERRORS) {
        const id = it && typeof it === 'object' && 'id' in it ? String((it as { id: unknown }).id) : `#${i + 1}`;
        errors.push(`${name} ${id}: ${r.error.issues[0]?.path.join('.') ?? ''} ${r.error.issues[0]?.message ?? 'invalid'}`.replace(/\s+/g, ' '));
      }
    });
    return good;
  };
  const prefsParsed = preferencesSchema.safeParse(data.preferences);
  if (!prefsParsed.success) errors.push('Preferences are invalid');
  const dataset: Dataset = {
    accounts: validate('account', accountSchema, data.accounts),
    transactions: validate('transaction', transactionSchema, data.transactions),
    categories: validate('category', categorySchema, data.categories),
    budgets: validate('budget', budgetSchema, data.budgets),
    loans: validate('loan', loanSchema, data.loans),
    emiPayments: validate('emiPayment', emiPaymentSchema, data.emiPayments),
    templates: validate('template', templateSchema, data.templates),
    preferences: prefsParsed.success ? prefsParsed.data : (undefined as unknown as Preferences),
  };
  if (!errors.length) {
    const issues: IntegrityIssue[] = checkIntegrity(dataset);
    for (const i of issues) (i.severity === 'error' ? errors : warnings).push(i.message);
  }
  const counts = Object.fromEntries(COUNT_KEYS.map((k) => [k, dataset[k].length]));
  if (file.integrity && !errors.length) {
    for (const k of COUNT_KEYS) {
      if (file.integrity.counts[k] !== undefined && file.integrity.counts[k] !== counts[k]) {
        errors.push(`Record count mismatch for ${k}: file declares ${file.integrity.counts[k]}, found ${counts[k]}`);
      }
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    dataset: errors.length ? undefined : dataset,
    version: file.schemaVersion,
    exportedAt: file.exportedAt,
    counts,
    checksumOk,
  };
}

/* ---------------- Preview & apply ---------------- */

export interface StorePreview {
  incoming: number;
  newRecords: number;
  identical: number;
  conflicting: number;
  possibleDuplicates: number;
}
export type RestorePreview = Record<(typeof COUNT_KEYS)[number], StorePreview> & { current: Record<string, number> };

export function previewRestore(current: Dataset, incoming: Dataset): RestorePreview {
  const stores: Partial<Record<(typeof COUNT_KEYS)[number], StorePreview>> = {};
  for (const k of COUNT_KEYS) {
    const cur = new Map((current[k] as { id: string }[]).map((r) => [r.id, r]));
    const p: StorePreview = { incoming: incoming[k].length, newRecords: 0, identical: 0, conflicting: 0, possibleDuplicates: 0 };
    for (const rec of incoming[k] as { id: string }[]) {
      const existing = cur.get(rec.id);
      if (!existing) {
        p.newRecords++;
        if (k === 'transactions' && findDuplicates(rec as Dataset['transactions'][number], current.transactions).length) p.possibleDuplicates++;
      } else if (canonicalJson(existing) === canonicalJson(rec)) p.identical++;
      else p.conflicting++;
    }
    stores[k] = p;
  }
  const empty: StorePreview = { incoming: 0, newRecords: 0, identical: 0, conflicting: 0, possibleDuplicates: 0 };
  return {
    accounts: stores.accounts ?? empty, transactions: stores.transactions ?? empty, categories: stores.categories ?? empty,
    budgets: stores.budgets ?? empty, loans: stores.loans ?? empty, emiPayments: stores.emiPayments ?? empty, templates: stores.templates ?? empty,
    current: Object.fromEntries(COUNT_KEYS.map((k) => [k, current[k].length])),
  };
}

export interface MergeReport {
  added: Record<string, number>;
  skippedIdentical: number;
  skippedConflicts: string[];
  skippedDuplicates: number;
}

/** Pure merge: existing records always win on id conflicts; probable duplicate transactions are skipped. */
export function mergeDatasets(current: Dataset, incoming: Dataset): { dataset: Dataset; report: MergeReport } {
  const report: MergeReport = { added: {}, skippedIdentical: 0, skippedConflicts: [], skippedDuplicates: 0 };
  const result: Dataset = { ...current };
  for (const k of COUNT_KEYS) {
    const merged = [...current[k]] as { id: string }[];
    const ids = new Map(merged.map((r) => [r.id, r]));
    let added = 0;
    for (const rec of incoming[k] as { id: string }[]) {
      const ex = ids.get(rec.id);
      if (ex) {
        if (canonicalJson(ex) === canonicalJson(rec)) report.skippedIdentical++;
        else report.skippedConflicts.push(`${k}:${rec.id}`);
        continue;
      }
      if (k === 'transactions' && findDuplicates(rec as Dataset['transactions'][number], current.transactions).length) {
        report.skippedDuplicates++;
        continue;
      }
      merged.push(rec);
      ids.set(rec.id, rec);
      added++;
    }
    report.added[k] = added;
    (result as unknown as Record<string, unknown>)[k] = merged;
  }
  return { dataset: result, report };
}

const RECOVERY_PREFIX = 'recovery-';
const KEEP_RECOVERY = 3;

export interface RecoveryEntry {
  key: string;
  createdAt: string;
  counts: Record<string, number>;
}

async function storeRecovery(db: Database, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    await putRecovery(tx, ds, reason);
  });
}

type TxLike = Parameters<Parameters<Database['transaction']>[0]>[0];
async function putRecovery(tx: TxLike, ds: Dataset, reason: string): Promise<void> {
  const file = await buildBackup(ds);
  await tx.putMeta(`${RECOVERY_PREFIX}${file.exportedAt}`, { reason, file });
  const keys = (await tx.metaKeys()).filter((k) => k.startsWith(RECOVERY_PREFIX)).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_RECOVERY))) await tx.deleteMeta(k);
}

export async function listRecoveryBackups(db: Database): Promise<RecoveryEntry[]> {
  return db.transaction(async (tx) => {
    const keys = (await tx.metaKeys()).filter((k) => k.startsWith(RECOVERY_PREFIX)).sort().reverse();
    const out: RecoveryEntry[] = [];
    for (const key of keys) {
      const v = (await tx.getMeta(key)) as { file?: BackupFile } | undefined;
      if (v?.file) out.push({ key, createdAt: v.file.exportedAt, counts: v.file.integrity.counts });
    }
    return out;
  });
}

export async function getRecoveryBackupText(db: Database, key: string): Promise<string> {
  const v = (await db.transaction((tx) => tx.getMeta(key))) as { file?: BackupFile } | undefined;
  if (!v?.file) throw new ValidationError(['Recovery backup not found']);
  return JSON.stringify(v.file);
}

/** Replace everything with `incoming`. A recovery snapshot of the current data is stored in the same transaction. */
export async function restoreReplace(db: Database, incoming: Dataset): Promise<void> {
  await db.transaction(async (tx) => {
    const current = await loadDataset(tx);
    await putRecovery(tx, current, 'before-replace');
    await writeDataset(tx, incoming, { lock: current.preferences.lock, lastBackupAt: current.preferences.lastBackupAt, lastBackupFile: current.preferences.lastBackupFile });
  });
}

export async function restoreMerge(db: Database, incoming: Dataset): Promise<MergeReport> {
  return db.transaction(async (tx) => {
    const current = await loadDataset(tx);
    const { dataset, report } = mergeDatasets(current, incoming);
    const errors = checkIntegrity(dataset).filter((i) => i.severity === 'error');
    if (errors.length) throw new ValidationError(['Merge would create inconsistent data:', ...errors.slice(0, 5).map((e) => e.message)]);
    await putRecovery(tx, current, 'before-merge');
    await writeDataset(tx, dataset, { lock: current.preferences.lock });
    return report;
  });
}

export async function recordBackupMade(db: Database, fileName: string): Promise<void> {
  await db.transaction(async (tx) => {
    const ds = await loadDataset(tx);
    await savePreferences(tx, { ...ds.preferences, lastBackupAt: nowIso(), lastBackupFile: fileName, updatedAt: nowIso() });
  });
}

export async function createRecoverySnapshot(db: Database, reason: string): Promise<void> {
  await storeRecovery(db, reason);
}
