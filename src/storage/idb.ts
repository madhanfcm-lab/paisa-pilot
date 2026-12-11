import { openDB } from 'idb';
import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { STORE_NAMES } from '../domain/types';
import type { StoreName, StoreRecordMap } from '../domain/types';
import type { Database, Tx } from './types';

export const DB_NAME = 'finance-manager';
export const DB_VERSION = 1;
const META = 'meta';

type Upgrade = (db: IDBPDatabase, tx: IDBPTransaction<unknown, string[], 'versionchange'>) => void;

/** Ordered schema migrations. Index i upgrades the database from version i to i+1. */
export const IDB_MIGRATIONS: Upgrade[] = [
  (db) => {
    for (const s of STORE_NAMES) {
      const store = db.createObjectStore(s, { keyPath: 'id' });
      if (s === 'transactions') {
        store.createIndex('date', 'date');
        store.createIndex('accountId', 'accountId');
      }
      if (s === 'emiPayments') store.createIndex('loanId', 'loanId');
    }
    db.createObjectStore(META);
  },
];

export class IdbDatabase implements Database {
  private constructor(private readonly db: IDBPDatabase) {}

  static async open(name = DB_NAME): Promise<IdbDatabase> {
    const db = await openDB(name, DB_VERSION, {
      upgrade(database, oldVersion, _newVersion, tx) {
        for (let v = oldVersion; v < DB_VERSION; v++) IDB_MIGRATIONS[v]?.(database, tx);
      },
    });
    return new IdbDatabase(db);
  }

  async transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    const t = this.db.transaction([...STORE_NAMES, META], 'readwrite');
    const handle: Tx = {
      getAll: <S extends StoreName>(s: S) => t.objectStore(s).getAll() as Promise<StoreRecordMap[S][]>,
      get: <S extends StoreName>(s: S, id: string) => t.objectStore(s).get(id) as Promise<StoreRecordMap[S] | undefined>,
      put: async (s, rec) => {
        await t.objectStore(s).put(rec);
      },
      delete: async (s, id) => {
        await t.objectStore(s).delete(id);
      },
      clear: async (s) => {
        await t.objectStore(s).clear();
      },
      getMeta: (k) => t.objectStore(META).get(k),
      putMeta: async (k, v) => {
        await t.objectStore(META).put(v, k);
      },
      deleteMeta: async (k) => {
        await t.objectStore(META).delete(k);
      },
      metaKeys: async () => (await t.objectStore(META).getAllKeys()).map(String),
    };
    try {
      const result = await fn(handle);
      await t.done;
      return result;
    } catch (e) {
      try {
        t.abort();
      } catch {
        /* already finished */
      }
      await t.done.catch(() => undefined);
      throw e;
    }
  }

  close(): void {
    this.db.close();
  }
}
