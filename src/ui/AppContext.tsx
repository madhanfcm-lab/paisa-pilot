import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { accountBalances } from '../domain/ledger';
import type { Dataset, Preferences } from '../domain/types';
import { todayLocal } from '../domain/dates';
import type { Paise } from '../domain/money';
import { ensureSeed, loadDataset, savePreferences } from '../storage/dataset';
import { TrackedDatabase } from '../storage/tracked';
import { ValidationError } from '../storage/types';
import type { Database } from '../storage/types';
import { ConfirmDialog } from './components/Modal';
import type { ConfirmOptions } from './components/Modal';
import { IconWarn } from './icons';
import { Skeleton } from './components/Misc';
import { Toasts } from './components/Toasts';
import type { ToastItem, ToastOptions } from './components/Toasts';

export interface AppCtx {
  db: Database;
  ds: Dataset;
  today: string;
  balances: Map<string, Paise>;
  refresh: () => Promise<void>;
  toast: (message: string, opts?: ToastOptions) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  setPrefs: (patch: Partial<Preferences>) => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp must be used inside AppProvider');
  return c;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ValidationError) return e.errors.join('\n');
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}

/**
 * Runs one async action at a time. A second tap while the first is running is ignored, which is the UI half of
 * double-submit protection (the storage layer also rejects repeated ids).
 */
export function useAction() {
  const { toast, refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, o: { success?: string; onError?: (message: string) => void } = {}): Promise<{ value: T } | undefined> => {
      if (lock.current) return undefined;
      lock.current = true;
      setBusy(true);
      try {
        const value = await fn();
        await refresh();
        if (o.success) toast(o.success);
        return { value };
      } catch (e) {
        const m = errorMessage(e);
        if (o.onError) o.onError(m);
        else toast(m, { kind: 'error' });
        return undefined;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [refresh, toast],
  );
  return { busy, run };
}

export function AppProvider({ db: rawDb, children }: { db: Database; children: ReactNode }) {
  const db = useMemo(() => new TrackedDatabase(rawDb), [rawDb]);
  const dsRef = useRef<Dataset | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [ds, setDs] = useState<Dataset | null>(null);
  const [today, setToday] = useState(todayLocal());
  const [fatal, setFatal] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const nextId = useRef(1);

  // Patch the in-memory dataset with what the last saves wrote instead of re-reading every record.
  // Refreshes run one after another so each one starts from the previous result.
  const refresh = useCallback((): Promise<void> => {
    const run = chain.current.then(async () => {
      const next = await db.sync(dsRef.current);
      dsRef.current = next;
      setDs(next);
      setToday(todayLocal());
    });
    chain.current = run.catch(() => undefined);
    return run;
  }, [db]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await ensureSeed(db);
        const data = await db.sync(null);
        dsRef.current = data;
        if (!cancelled) setDs(data);
      } catch (e) {
        if (!cancelled) setFatal(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  // re-evaluate "today" when the app returns to the foreground (e.g. after midnight)
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') setToday(todayLocal());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const toast = useCallback((message: string, opts: ToastOptions = {}) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message, kind: opts.kind ?? 'info', action: opts.action }].slice(-3));
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts.action ? 8000 : 4500);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })),
    [],
  );

  const setPrefs = useCallback(
    async (patch: Partial<Preferences>) => {
      await db.transaction(async (tx) => {
        const current = (await loadDataset(tx)).preferences;
        await savePreferences(tx, { ...current, ...patch, updatedAt: new Date().toISOString() });
      });
      await refresh();
    },
    [db, refresh],
  );

  const value = useMemo<AppCtx | null>(
    () => (ds ? { db, ds, today, balances: accountBalances(ds), refresh, toast, confirm, setPrefs } : null),
    [db, ds, today, refresh, toast, confirm, setPrefs],
  );

  if (fatal) {
    return (
      <div className="lock">
        <div className="card" role="alert">
          <div className="empty-ico" style={{ margin: '0 auto 12px' }} aria-hidden="true"><IconWarn /></div>
          <h2>Could not open local storage</h2>
          <p className="muted">{fatal}</p>
          <p className="small muted">Private/incognito windows and some restricted browsers block IndexedDB. Open the app in a normal window.</p>
        </div>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="boot" role="status" aria-label="Loading">
        <Skeleton h={28} w="40%" />
        <Skeleton h={190} r={26} />
        <Skeleton h={72} />
        <Skeleton h={72} />
      </div>
    );
  }
  return (
    <Ctx.Provider value={value}>
      {children}
      <Toasts items={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
      {confirmState && (
        <ConfirmDialog
          {...confirmState}
          onClose={(ok) => {
            confirmState.resolve(ok);
            setConfirmState(null);
          }}
        />
      )}
    </Ctx.Provider>
  );
}
