import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../AppContext';
import { PageHead } from '../components/Misc';
import { Modal } from '../components/Modal';
import { TxnForm } from '../components/TxnForm';
import { HistoryView } from '../history/HistoryView';

export function Transactions() {
  const { ds } = useApp();
  const [params] = useSearchParams();
  const [adding, setAdding] = useState(false);
  return (
    <div className="stack">
      <PageHead title="Transactions">
        <button className="btn primary" onClick={() => setAdding(true)} disabled={!ds.accounts.some((a) => !a.archived)}>Add transaction</button>
      </PageHead>
      <HistoryView scope="all" initialAccountFilter={params.get('account') ?? undefined} />
      {adding && <Modal title="New transaction" onClose={() => setAdding(false)}><TxnForm onDone={() => setAdding(false)} /></Modal>}
    </div>
  );
}
