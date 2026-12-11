import { describe, expect, it } from 'vitest';
import { MemoryDatabase } from '../src/storage/memory';
import { TrackedDatabase } from '../src/storage/tracked';
import { loadDataset } from '../src/storage/dataset';

const rec = (id: string, n = 0): never => {
  const r: unknown = { id, name: `n${n}`, n };
  return r as never;
};
// IndexedDB returns records in key order (the in-memory test adapter in insertion order), so compare in key order
const byId = <T extends { id: string }>(l: T[]) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
const full = async (db: MemoryDatabase) => {
  const d = await db.transaction((tx) => loadDataset(tx));
  return { ...d, accounts: byId(d.accounts), transactions: byId(d.transactions) };
};

describe('TrackedDatabase.sync', () => {
  it('patches inserts, updates and deletes so the result equals a full reload (including order)', async () => {
    const mem = new MemoryDatabase();
    const db = new TrackedDatabase(mem);
    await db.transaction(async (tx) => { for (const id of ['b', 'd', 'f']) await tx.put('transactions', rec(id)); await tx.put('accounts', rec('a1')); });
    let ds = await db.sync(null);
    await db.transaction(async (tx) => { await tx.put('transactions', rec('c', 1)); await tx.put('transactions', rec('b', 9)); await tx.delete('transactions', 'f'); });
    await db.transaction(async (tx) => { await tx.put('transactions', rec('a', 2)); await tx.put('accounts', rec('a2')); });
    ds = await db.sync(ds);
    expect(ds).toEqual(await full(mem));
    expect(ds.transactions.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores a rolled-back transaction', async () => {
    const mem = new MemoryDatabase();
    const db = new TrackedDatabase(mem);
    await db.transaction((tx) => tx.put('transactions', rec('x')));
    let ds = await db.sync(null);
    await expect(db.transaction(async (tx) => { await tx.put('transactions', rec('y')); throw new Error('nope'); })).rejects.toThrow();
    ds = await db.sync(ds);
    expect(ds.transactions.map((t) => t.id)).toEqual(['x']);
    expect(ds).toEqual(await full(mem));
  });

  it('reloads everything after a store was cleared, and picks up preference changes', async () => {
    const mem = new MemoryDatabase();
    const db = new TrackedDatabase(mem);
    await db.transaction(async (tx) => { await tx.put('transactions', rec('x')); await tx.put('transactions', rec('y')); });
    let ds = await db.sync(null);
    await db.transaction(async (tx) => { await tx.clear('transactions'); await tx.put('transactions', rec('z')); });
    ds = await db.sync(ds);
    expect(ds.transactions.map((t) => t.id)).toEqual(['z']);
    await db.transaction((tx) => tx.putMeta('preferences', { theme: 'dark', emiReminders: true, reminderTime: '09:00', quickAddNotification: false, updatedAt: '2026-01-01T00:00:00.000Z' }));
    ds = await db.sync(ds);
    expect(ds.preferences.theme).toBe('dark');
    expect(ds).toEqual(await full(mem));
  });

  it('returns the same object when nothing changed', async () => {
    const db = new TrackedDatabase(new MemoryDatabase());
    const ds = await db.sync(null);
    expect(await db.sync(ds)).toBe(ds);
  });
});
