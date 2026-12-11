/**
 * Persistent PIN-attempt throttling. The state lives in localStorage (not in component state), so closing and
 * reopening the app does not reset the failed-attempt counter or the wait time.
 * It is deliberately kept out of the IndexedDB dataset so that restoring a backup cannot clear it.
 */
const KEY = 'paisa-pilot.pin-lockout';
export const FREE_ATTEMPTS = 5;
export const MAX_WAIT_SECONDS = 300;

export interface LockoutState {
  fails: number;
  /** epoch ms until which attempts are refused (0 = not locked) */
  until: number;
}

export interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const defaultStore = (): KV | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function waitSecondsFor(fails: number): number {
  return fails < FREE_ATTEMPTS ? 0 : Math.min(MAX_WAIT_SECONDS, 5 * 2 ** (fails - FREE_ATTEMPTS));
}

export function readLockout(store: KV | null = defaultStore()): LockoutState {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return { fails: 0, until: 0 };
    const v = JSON.parse(raw) as Partial<LockoutState>;
    const fails = Number.isInteger(v.fails) && (v.fails as number) > 0 ? (v.fails as number) : 0;
    const until = Number.isFinite(v.until) && (v.until as number) > 0 ? (v.until as number) : 0;
    return { fails, until };
  } catch {
    return { fails: 0, until: 0 };
  }
}

/** Seconds still to wait (0 when attempts are allowed). */
export function remainingWait(now: number = Date.now(), store: KV | null = defaultStore()): number {
  const { until } = readLockout(store);
  // a clock set far into the past must not extend the wait beyond the maximum
  return Math.min(MAX_WAIT_SECONDS, Math.max(0, Math.ceil((until - now) / 1000)));
}

/** Record a wrong PIN. Returns the new state and the wait in seconds. */
export function recordFailure(now: number = Date.now(), store: KV | null = defaultStore()): { state: LockoutState; wait: number } {
  const prev = readLockout(store);
  const fails = prev.fails + 1;
  const wait = waitSecondsFor(fails);
  const state: LockoutState = { fails, until: wait > 0 ? now + wait * 1000 : 0 };
  try {
    store?.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: throttling then only lasts for this session */
  }
  return { state, wait };
}

export function clearLockout(store: KV | null = defaultStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
