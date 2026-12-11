import type { Dataset, Preferences, StoreName, StoreRecordMap } from '../domain/types';

/** Handle valid only inside Database.transaction(). All operations commit or roll back together. */
export interface Tx {
  getAll<S extends StoreName>(store: S): Promise<StoreRecordMap[S][]>;
  get<S extends StoreName>(store: S, id: string): Promise<StoreRecordMap[S] | undefined>;
  put<S extends StoreName>(store: S, record: StoreRecordMap[S]): Promise<void>;
  delete(store: StoreName, id: string): Promise<void>;
  clear(store: StoreName): Promise<void>;
  getMeta(key: string): Promise<unknown>;
  putMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;
  metaKeys(): Promise<string[]>;
}

export interface Database {
  /**
   * Run `fn` atomically. `fn` must only await Tx operations (IndexedDB transactions auto-commit
   * if the event loop is yielded to unrelated promises). Throwing rolls everything back.
   */
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R>;
  close(): void;
}

export class ConflictError extends Error {}
export class ValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(errors.join('; '));
  }
}

export function defaultPreferences(): Preferences {
  return {
    theme: 'system',
    emiReminders: true,
    reminderTime: '09:00',
    quickAddNotification: false,
    updatedAt: new Date(0).toISOString(),
  };
}

export type { Dataset };
