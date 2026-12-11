import { useMemo, useRef, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { PaymentMethod, Transaction } from '../../domain/types';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from '../../domain/types';
import { isValidDate, nowTimeLocal } from '../../domain/dates';
import { paiseToInput, parseRupees, tryParseRupees } from '../../domain/money';
import { RECEIPT_MAX_BYTES } from '../../domain/schemas';
import { createTransaction, updateTransaction } from '../../services/ledgerService';
import { newId } from '../../services/util';
import { useAction, useApp } from '../AppContext';
import { Modal } from './Modal';
import { Money } from './Money';
import { AccountSelect, CategorySelect, Field, MoneyInput, Segmented, TXN_TYPE_LABEL } from './Form';

const schema = z
  .object({
    type: z.enum(['expense', 'income', 'transfer', 'refund', 'adjustment']),
    amount: z.string().refine((v) => {
      const p = tryParseRupees(v);
      return p !== null && p > 0;
    }, 'Enter an amount greater than zero (max 2 decimals)'),
    date: z.string().refine(isValidDate, 'Enter a valid date'),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time'),
    accountId: z.string().min(1, 'Choose an account'),
    toAccountId: z.string(),
    direction: z.enum(['in', 'out']),
    categoryId: z.string(),
    merchant: z.string().max(100),
    description: z.string().max(200),
    notes: z.string().max(1000),
    tags: z.string().max(200),
    reference: z.string().max(60),
    paymentMethod: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'transfer') {
      if (!v.toAccountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Choose a destination account' });
      else if (v.toAccountId === v.accountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Source and destination must differ' });
    } else if (v.type !== 'adjustment' && !v.categoryId) {
      ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose a category' });
    }
  });
type Values = z.infer<typeof schema>;

export interface TxnFormProps {
  initial?: Transaction;
  /** prefill for a new transaction (used by "Copy") */
  template?: Partial<Transaction>;
  defaultType?: FormType;
  /** keep the form open after saving so several entries can be made quickly */
  keepOpen?: boolean;
  compact?: boolean;
  /** hide the type switch (the caller has already decided what kind of entry this is) */
  lockType?: boolean;
  onDone: () => void;
}

type FormType = 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
const TYPES: FormType[] = ['expense', 'income', 'transfer', 'refund', 'adjustment'];

export function TxnForm({ initial, template, defaultType = 'expense', keepOpen, compact, lockType, onDone }: TxnFormProps) {
  const { ds, db, confirm } = useApp();
  const { busy, run } = useAction();
  const idRef = useRef(newId('txn')); // generated once per form instance: a second submit of the same form cannot duplicate
  const [formError, setFormError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState(initial?.receipt);
  const [saved, setSaved] = useState<{ amount: number; type: string; merchant: string } | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const src = initial ?? template;
  const defaultAccount = src?.accountId ?? ds.preferences.defaultAccountId ?? ds.accounts.find((a) => !a.archived)?.id ?? '';

  const defaults = useMemo<Values>(
    () => ({
      type: src?.type === 'lend' || src?.type === 'lend_return' ? defaultType : (src?.type ?? defaultType),
      amount: src?.amount ? paiseToInput(src.amount) : '',
      date: initial?.date ?? new Date().toLocaleDateString('en-CA'),
      time: initial?.time ?? nowTimeLocal(),
      accountId: defaultAccount,
      toAccountId: src?.toAccountId ?? '',
      direction: src?.direction ?? 'in',
      categoryId: src?.categoryId ?? '',
      merchant: src?.merchant ?? '',
      description: src?.description ?? '',
      notes: src?.notes ?? '',
      tags: src?.tags?.join(', ') ?? '',
      reference: src?.reference ?? '',
      paymentMethod: src?.paymentMethod ?? '',
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const { register, handleSubmit, control, watch, reset, setValue, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults });
  const type = watch('type');
  const editingLinked = Boolean(initial?.emiPaymentId);

  const onReceipt = async (file: File | undefined) => {
    setReceiptError(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) return setReceiptError('Receipt must be a JPEG, PNG, WebP or PDF file');
    if (file.size > RECEIPT_MAX_BYTES) return setReceiptError('Receipt is too large (max 1.5 MB)');
    const dataUrl = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(file);
    });
    setReceipt({ name: file.name.slice(0, 120), mime: file.type as 'image/png', dataUrl });
  };

  const submit = handleSubmit(async (v) => {
    setFormError(null);
    const base = {
      type: v.type,
      amount: parseRupees(v.amount),
      date: v.date,
      time: v.time,
      accountId: v.accountId,
      toAccountId: v.type === 'transfer' ? v.toAccountId : undefined,
      direction: v.type === 'adjustment' ? v.direction : undefined,
      categoryId: v.type === 'transfer' || v.type === 'adjustment' ? undefined : v.categoryId,
      merchant: v.merchant.trim(),
      description: v.description.trim(),
      notes: v.notes.trim(),
      tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean),
      reference: v.reference.trim() || undefined,
      paymentMethod: (PAYMENT_METHODS as readonly string[]).includes(v.paymentMethod) ? (v.paymentMethod as PaymentMethod) : undefined,
      receipt,
      reversalOf: initial?.reversalOf ?? template?.reversalOf,
    };
    const res = await run(
      async () => {
        if (initial) {
          await updateTransaction(db, { ...initial, ...base });
          return 'saved' as const;
        }
        const r = await createTransaction(db, { ...base, id: idRef.current });
        if (r.duplicates.length) {
          const d = r.duplicates[0];
          const ok = await confirm({
            title: 'Possible duplicate',
            message: `You already have a similar ${v.type} on ${d?.date} for the same amount and account${d?.merchant ? ` (${d.merchant})` : ''}. Save anyway?`,
            confirmLabel: 'Save anyway',
          });
          if (!ok) return 'cancelled' as const;
          await createTransaction(db, { ...base, id: idRef.current }, { acknowledgeDuplicates: true });
        }
        return 'saved' as const;
      },
      { success: initial ? 'Transaction updated' : keepOpen ? undefined : 'Transaction saved', onError: setFormError },
    );
    if (res?.value === 'saved') {
      if (keepOpen && !initial) {
        idRef.current = newId('txn');
        reset({ ...defaults, type: v.type, accountId: v.accountId, date: v.date, time: nowTimeLocal(), amount: '', merchant: '', description: '', notes: '', tags: '', reference: '', paymentMethod: '', categoryId: v.categoryId });
        setReceipt(undefined);
        setSaved({ amount: base.amount, type: v.type, merchant: base.merchant });
      } else onDone();
    }
  });

  return (
    <form onSubmit={submit} noValidate aria-label={initial ? 'Edit transaction' : 'New transaction'}>
      {editingLinked && <div className="banner warn" style={{ marginBottom: 12 }}>This transaction belongs to an EMI payment and is managed from the EMI screen.</div>}
      <div className="form-grid">
        {!lockType && <div className="field wide">
          <span className="label">Type</span>
          <Controller control={control} name="type" render={({ field }) => (
            <Segmented label="Transaction type" value={field.value} onChange={(t) => { field.onChange(t); setValue('categoryId', ''); }} options={(compact ? TYPES.slice(0, 3) : TYPES).map((t) => ({ value: t, label: TXN_TYPE_LABEL[t] }))} />
          )} />
        </div>}
        <Field label="Amount" htmlFor="tx-amount" error={errors.amount?.message}>
          <MoneyInput id="tx-amount" {...register('amount')} invalid={!!errors.amount} autoFocus={!initial && Boolean(compact)} />
        </Field>
        <Field label={type === 'income' || type === 'refund' ? 'Deposit to account' : type === 'transfer' ? 'From account' : 'Account'} htmlFor="tx-account" error={errors.accountId?.message}>
          <Controller control={control} name="accountId" render={({ field }) => <AccountSelect id="tx-account" value={field.value} onChange={field.onChange} />} />
        </Field>
        {type === 'transfer' && (
          <Field label="To account" htmlFor="tx-to" error={errors.toAccountId?.message}>
            <Controller control={control} name="toAccountId" render={({ field }) => <AccountSelect id="tx-to" value={field.value} onChange={field.onChange} exclude={watch('accountId')} />} />
          </Field>
        )}
        {type === 'adjustment' && (
          <Field label="Direction" htmlFor="tx-dir">
            <select id="tx-dir" className="input" {...register('direction')}>
              <option value="in">Increase balance</option>
              <option value="out">Decrease balance</option>
            </select>
          </Field>
        )}
        {type !== 'transfer' && type !== 'adjustment' && (
          <Field label="Category" htmlFor="tx-cat" error={errors.categoryId?.message}>
            <Controller control={control} name="categoryId" render={({ field }) => <CategorySelect id="tx-cat" value={field.value} onChange={field.onChange} kind={type === 'income' ? 'income' : 'expense'} />} />
          </Field>
        )}
        <Field label="Date" htmlFor="tx-date" error={errors.date?.message}>
          <input id="tx-date" type="date" className="input" {...register('date')} aria-invalid={!!errors.date} />
        </Field>
        {!compact && (
          <Field label="Time" htmlFor="tx-time" error={errors.time?.message}>
            <input id="tx-time" type="time" className="input" {...register('time')} />
          </Field>
        )}
        {type !== 'transfer' && type !== 'adjustment' && (
          <Field label={type === 'income' ? 'Payer' : 'Merchant / payee'} htmlFor="tx-merchant">
            <input id="tx-merchant" className="input" {...register('merchant')} maxLength={100} />
          </Field>
        )}
        <Field label="Description" htmlFor="tx-desc" wide={compact}>
          <input id="tx-desc" className="input" {...register('description')} maxLength={200} />
        </Field>
        {!compact && (
          <>
            <Field label="Tags (comma separated)" htmlFor="tx-tags"><input id="tx-tags" className="input" {...register('tags')} /></Field>
            <Field label="Reference number" htmlFor="tx-ref"><input id="tx-ref" className="input" {...register('reference')} maxLength={60} /></Field>
            <Field label="Payment method" htmlFor="tx-pm"><select id="tx-pm" className="input" {...register('paymentMethod')}><option value="">Not specified</option>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}</select></Field>
            <Field label="Notes" htmlFor="tx-notes" wide><textarea id="tx-notes" className="input" rows={2} {...register('notes')} /></Field>
            <div className="field wide">
              <label htmlFor="tx-receipt">Receipt (optional, JPEG/PNG/WebP/PDF up to 1.5 MB)</label>
              <input id="tx-receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => void onReceipt(e.target.files?.[0])} />
              {receipt && (
                <div className="row small">
                  <span>{receipt.name}</span>
                  <button type="button" className="btn sm ghost" onClick={() => setReceipt(undefined)}>Remove</button>
                </div>
              )}
              {receiptError && <span className="err" role="alert">{receiptError}</span>}
            </div>
          </>
        )}
      </div>
      {formError && <div className="banner bad" role="alert" style={{ marginTop: 12, whiteSpace: 'pre-line' }}>{formError}</div>}
      <div className="dialog-foot">
        <button type="button" className="btn" onClick={onDone}>{keepOpen ? 'Done' : 'Cancel'}</button>
        <button type="submit" className="btn primary" disabled={busy || editingLinked}>{busy ? 'Saving…' : keepOpen ? 'Save & add another' : 'Save'}</button>
      </div>
      {saved && (
        <Modal title="Transaction saved" onClose={() => setSaved(null)} narrow>
          <div style={{ textAlign: 'center' }} role="status">
            <div style={{ fontSize: '2.4rem', color: 'var(--in)', lineHeight: 1 }} aria-hidden="true">✓</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700, margin: '8px 0 2px' }}><Money value={saved.amount} /></div>
            <div className="muted">{TXN_TYPE_LABEL[saved.type as keyof typeof TXN_TYPE_LABEL] ?? saved.type}{saved.merchant ? ` · ${saved.merchant}` : ''}</div>
          </div>
          <div className="dialog-foot">
            <button type="button" className="btn" onClick={onDone}>Done</button>
            <button type="button" className="btn primary" onClick={() => setSaved(null)}>Add another</button>
          </div>
        </Modal>
      )}
    </form>
  );
}
