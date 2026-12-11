import { useState } from 'react';
import type { Account } from '../../domain/types';
import { TRANSFER_TAG } from '../../domain/cash';
import { useApp } from '../AppContext';
import { Modal } from './Modal';
import { TxnForm } from './TxnForm';

type Mode = 'atm' | 'deposit' | 'other';

/**
 * Transfer sheet. For cash and bank accounts it offers "ATM withdrawal" and "Cash deposit" first. Both are plain
 * transfers between two of your own accounts (tagged only so history can label them), so they never count as
 * income or spending and the same money is never counted twice.
 */
export function TransferDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { ds } = useApp();
  const active = ds.accounts.filter((a) => !a.archived);
  const isCash = account.type === 'cash';
  const cashAcc = isCash ? account : active.find((a) => a.type === 'cash');
  const bankAcc = isCash ? active.find((a) => a.type === 'savings' || a.type === 'current' || a.type === 'other') : (account.type === 'credit_card' ? undefined : account);
  const canCashMoves = Boolean(cashAcc && bankAcc && cashAcc.id !== bankAcc.id);
  const [mode, setMode] = useState<Mode>(canCashMoves ? (isCash ? 'atm' : 'atm') : 'other');

  const template =
    mode === 'atm' && cashAcc && bankAcc ? { type: 'transfer' as const, accountId: bankAcc.id, toAccountId: cashAcc.id, description: 'ATM withdrawal', tags: [TRANSFER_TAG.atm] }
    : mode === 'deposit' && cashAcc && bankAcc ? { type: 'transfer' as const, accountId: cashAcc.id, toAccountId: bankAcc.id, description: 'Cash deposit', tags: [TRANSFER_TAG.deposit] }
    : { type: 'transfer' as const, accountId: account.id };

  return (
    <Modal title="Transfer" onClose={onClose}>
      {canCashMoves && (
        <div className="segmented" role="group" aria-label="Transfer purpose" style={{ marginBottom: 12 }}>
          <button type="button" className={mode === 'atm' ? 'on' : ''} aria-pressed={mode === 'atm'} aria-label="ATM withdrawal" onClick={() => setMode('atm')}>ATM</button>
          <button type="button" className={mode === 'deposit' ? 'on' : ''} aria-pressed={mode === 'deposit'} aria-label="Cash deposit" onClick={() => setMode('deposit')}>Deposit</button>
          <button type="button" className={mode === 'other' ? 'on' : ''} aria-pressed={mode === 'other'} onClick={() => setMode('other')}>Other</button>
        </div>
      )}
      {mode !== 'other' && <p className="small muted" style={{ marginTop: 0 }}>{mode === 'atm' ? 'Moves money from your bank account into cash.' : 'Moves cash from your wallet into your bank account.'} It is a transfer, not income or spending.</p>}
      <TxnForm key={mode} lockType defaultType="transfer" template={template} onDone={onClose} />
    </Modal>
  );
}
