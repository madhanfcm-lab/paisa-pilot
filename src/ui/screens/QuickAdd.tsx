import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../AppContext';
import { PageHead } from '../components/Misc';
import { TxnForm } from '../components/TxnForm';
import { Link } from 'react-router-dom';

/** Full-screen fast entry. Reached from the + button, and from the Android quick-add notification. */
export function QuickAdd() {
  const { ds } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const t = params.get('type');
  const defaultType = t === 'income' || t === 'transfer' || t === 'expense' ? t : 'expense';
  const accParam = params.get('account');
  const accountId = accParam && ds.accounts.some((a) => a.id === accParam && !a.archived) ? accParam : undefined;
  if (!ds.accounts.some((a) => !a.archived)) {
    return (
      <div className="card"><h2>Add an account first</h2><p className="muted">Every transaction needs a source account.</p><Link className="btn primary" to="/accounts">Go to accounts</Link></div>
    );
  }
  return (
    <>
      <PageHead title="Quick add" />
      <div className="card" style={{ maxWidth: 640 }}>
        <TxnForm compact keepOpen defaultType={defaultType} template={accountId ? { accountId, type: defaultType, ...(defaultType === 'expense' || defaultType === 'income' ? { paymentMethod: 'cash' as const } : {}) } : undefined} onDone={() => nav(-1)} />
      </div>
    </>
  );
}
