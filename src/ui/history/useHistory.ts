import { useCallback, useMemo, useState } from 'react';
import { buildLedgers, emptyQuery, makeContext } from '../../domain/history';
import type { TxnQuery } from '../../domain/history';
import { useApp } from '../AppContext';

/** Ledgers (running balances) and search context, rebuilt only when the data changes. */
export function useHistory() {
  const { ds } = useApp();
  return useMemo(() => ({ ledgers: buildLedgers(ds), ctx: makeContext(ds) }), [ds]);
}

const KEY = 'paisa-pilot.filters.';

function load(scope: string): TxnQuery {
  try {
    const raw = sessionStorage.getItem(KEY + scope);
    if (raw) return { ...emptyQuery(), ...(JSON.parse(raw) as Partial<TxnQuery>) };
  } catch { /* storage unavailable or corrupt: start clean */ }
  return emptyQuery();
}

/**
 * Filter state kept per scope ("all" or an account id) in sessionStorage, so filters survive opening a transaction,
 * navigating to another screen and coming back.
 */
export function usePersistedQuery(scope: string): [TxnQuery, (q: TxnQuery) => void] {
  const [state, setState] = useState<{ scope: string; q: TxnQuery }>(() => ({ scope, q: load(scope) }));
  const q = state.scope === scope ? state.q : load(scope);
  const set = useCallback((next: TxnQuery) => {
    setState({ scope, q: next });
    try { sessionStorage.setItem(KEY + scope, JSON.stringify(next)); } catch { /* ignore */ }
  }, [scope]);
  return [q, set];
}
