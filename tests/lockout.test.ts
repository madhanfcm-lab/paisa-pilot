import { clearLockout, readLockout, recordFailure, remainingWait, waitSecondsFor } from '../src/platform/lockout';
import type { KV } from '../src/platform/lockout';

function memStore(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe('PIN lockout', () => {
  it('allows 5 free attempts, then doubles the wait up to 5 minutes', () => {
    expect([1, 4, 5, 6, 7, 10, 11, 20].map(waitSecondsFor)).toEqual([0, 0, 5, 10, 20, 160, 300, 300]);
  });

  it('keeps the counter and wait after the app is reopened (state read back from storage)', () => {
    const store = memStore();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) recordFailure(t0, store);
    // "restart": nothing in memory, only the stored value remains
    expect(readLockout(store).fails).toBe(5);
    expect(remainingWait(t0 + 1000, store)).toBe(4);
    expect(remainingWait(t0 + 5000, store)).toBe(0);
    // next wrong PIN after the wait is longer, not reset to 5s
    expect(recordFailure(t0 + 6000, store).wait).toBe(10);
  });

  it('clears on a successful unlock', () => {
    const store = memStore();
    for (let i = 0; i < 6; i++) recordFailure(0, store);
    clearLockout(store);
    expect(readLockout(store)).toEqual({ fails: 0, until: 0 });
    expect(remainingWait(0, store)).toBe(0);
  });

  it('caps the wait if the stored time is absurdly far in the future', () => {
    const store = memStore();
    store.setItem('paisa-pilot.pin-lockout', JSON.stringify({ fails: 9, until: 9e15 }));
    expect(remainingWait(0, store)).toBe(300);
  });

  it('ignores corrupt stored data and works without storage', () => {
    const store = memStore();
    store.setItem('paisa-pilot.pin-lockout', '{not json');
    expect(readLockout(store)).toEqual({ fails: 0, until: 0 });
    expect(recordFailure(0, null).state.fails).toBe(1);
  });
});
