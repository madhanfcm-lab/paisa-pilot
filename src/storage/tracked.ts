import type { Dataset, StoreName, StoreRecordMap } from '../domain/types';
import { STORE_NAMES } from '../domain/types';
import { loadDataset, loadPreferences, PREFERENCES_KEY } from './dataset';
import type { Database, Tx } from './types';

interface Journal {
  /** ids written or deleted per store since the last drain */
  touched: Record<StoreName, Set<string>>;
  prefs: boolean;
  /** something we cannot patch record by record (a store was cleared): reload everything */
  full: boolean;
}

const emptyJournal = (): Journal => ({
  touched: Object.fromEntries(STORE_NAMES.map((s) => [s, new Set<string>()])) as Journal['touched'],
  prefs: false,
  full: false,
});

/**
 * Wraps a Database and remembers which records each committed transaction wrote, so the UI can
 * patch its in-memory dataset instead of re-reading every record after every save. Anything it
 * cannot describe precisely falls back to a full reload, so the result is always identical to one.
 */
export class TrackedDatabase implements Database {
  private journal = emptyJournal();

  constructor(private readonly inner: Database) {}

  async transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    const local = emptyJournal();
    const result = await this.inner.transaction((tx) => fn(this.watch(tx, local)));
    // only reached when the transaction committed; a rolled-back one throws above
    for (const s of STORE_NAMES) for (const id of local.touched[s]) this.journal.touched[s].add(id);
    this.journal.prefs ||= local.prefs;
    this.journal.full ||= local.full;
    return result;
  }

  close(): void {
    this.inner.close();
  }

  private watch(tx: Tx, j: Journal): Tx {
    return {
      getAll: (s) => tx.getAll(s),
      get: (s, id) => tx.get(s, id),
      put: (s, record) => { j.touched[s].add((record as { id: string }).id); return tx.put(s, record); },
      delete: (s, id) => { j.touched[s].add(id); return tx.delete(s, id); },
      clear: (s) => { j.full = true; return tx.clear(s); },
      getMeta: (k) => tx.getMeta(k),
      putMeta: (k, v) => { if (k === PREFERENCES_KEY) j.prefs = true; return tx.putMeta(k, v); },
      deleteMeta: (k) => { if (k === PREFERENCES_KEY) j.prefs = true; return tx.deleteMeta(k); },
      metaKeys: () => tx.metaKeys(),
    };
  }

  /** Bring `current` up to date with everything committed since the last call. */
  async sync(current: Dataset | null): Promise<Dataset> {
    const j = this.journal;
    this.journal = emptyJournal();
    if (!current || j.full) return this.inner.transaction((tx) => loadDataset(tx));
    const stores = STORE_NAMES.filter((s) => j.touched[s].size);
    if (!stores.length && !j.prefs) return current;
    return this.inner.transaction(async (tx) => {
      const next: Dataset = { ...current };
      for (const s of stores) {
        const byId = new Map<string, StoreRecordMap[typeof s]>((current[s] as { id: string }[]).map((r) => [r.id, r as never]));
        let added = false;
        for (const id of j.touched[s]) {
          const rec = await tx.get(s, id);
          if (!rec) byId.delete(id);
          else { if (!byId.has(id)) added = true; byId.set(id, rec as never); }
        }
        const list = [...byId.values()] as { id: string }[];
        // a full read returns records in key order; keep that when something was inserted
        if (added) list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        (next as unknown as Record<string, unknown>)[s] = list;
      }
      if (j.prefs) next.preferences = await loadPreferences(tx);
      return next;
    });
  }
}
