import { loadDataset, savePreferences } from '../src/storage/dataset';
import type { Preferences } from '../src/domain/types';
import type { Database } from '../src/storage/types';

export async function setPrefs(db: Database, patch: Partial<Preferences>) {
  await db.transaction(async (tx) => {
    const cur = (await loadDataset(tx)).preferences;
    await savePreferences(tx, { ...cur, ...patch, updatedAt: new Date().toISOString() });
  });
}
