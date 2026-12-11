import type { StoreName, StoreRecordMap } from '../domain/types';
import { STORE_NAMES } from '../domain/types';
import type { Database, Tx } from './types';

type Tables = Record<StoreName, Map<string, unknown>>;

const emptyTables = (): Tables =>
  Object.fromEntries(STORE_NAMES.map((s) => [s, new Map<string, unknown>()])) as Tables;

/** In-memory adapter with real all-or-nothing transactions. Used by unit tests and as a reference implementation. */
export class MemoryDatabase implements Database {
  private tables: Tables = emptyTables();
  private meta = new Map<string, unknown>();
  private queue: Promise<unknown> = Promise.resolve();
  /** test hook: throw once this many writes have happened in a transaction */
  failAfterWrites?: number;

  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    const run = async (): Promise<R> => {
      const tables = Object.fromEntries(
        STORE_NAMES.map((s) => [s, new Map(this.tables[s])]),
      ) as Tables;
      const meta = new Map(this.meta);
      let writes = 0;
      const guard = () => {
        writes++;
        if (this.failAfterWrites !== undefined && writes > this.failAfterWrites) {
          throw new Error('Simulated storage failure');
        }
      };
      const tx: Tx = {
        getAll: async <S extends StoreName>(s: S) => structuredClone([...tables[s].values()]) as StoreRecordMap[S][],
        get: async <S extends StoreName>(s: S, id: string) => {
          const v = tables[s].get(id);
          return v === undefined ? undefined : (structuredClone(v) as StoreRecordMap[S]);
        },
        put: async (s, rec) => {
          guard();
          tables[s].set(rec.id, structuredClone(rec));
        },
        delete: async (s, id) => {
          guard();
          tables[s].delete(id);
        },
        clear: async (s) => {
          guard();
          tables[s].clear();
        },
        getMeta: async (k) => structuredClone(meta.get(k)),
        putMeta: async (k, v) => {
          guard();
          meta.set(k, structuredClone(v));
        },
        deleteMeta: async (k) => {
          guard();
          meta.delete(k);
        },
        metaKeys: async () => [...meta.keys()],
      };
      const result = await fn(tx);
      this.tables = tables;
      this.meta = meta;
      return result;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  close(): void {}
}
