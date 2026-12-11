import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Frequency, Loan, LoanModel, LoanType } from '../../domain/types';
import { isValidDate } from '../../domain/dates';
import { calculateEmi, formatINR, paiseToInput, parseRupees, tryParseRupees } from '../../domain/money';
import { generateSchedule, parseManualSchedule, periodsPerYear, scheduleToText } from '../../domain/loans';
import { FREQUENCIES } from '../../domain/schemas';
import { createLoan, updateLoan } from '../../services/emiService';
import type { LoanInput } from '../../services/emiService';
import { useAction, useApp } from '../AppContext';
import { Field, MoneyInput } from '../components/Form';

const bpText = (bp: number) => (bp / 100).toString();
const parseRateBp = (s: string): number | null => (/^\d{1,3}(\.\d{1,2})?$/.test(s.trim()) ? Math.round(Number(s) * 100) : null);

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  lender: z.string().max(80),
  type: z.enum(['home', 'personal', 'vehicle', 'education', 'consumer', 'credit-card', 'other']),
  model: z.enum(['reducing', 'flat', 'manual']),
  principal: z.string().refine((v) => (tryParseRupees(v) ?? 0) > 0, 'Enter the original principal'),
  rate: z.string().refine((v) => parseRateBp(v) !== null && (parseRateBp(v) ?? 0) <= 10000, 'Enter a rate like 10.5 (0 if none)'),
  emi: z.string().refine((v) => (tryParseRupees(v) ?? 0) > 0, 'Enter the EMI amount'),
  frequency: z.enum(FREQUENCIES),
  startDate: z.string().refine(isValidDate, 'Enter a valid date'),
  firstDueDate: z.string().refine(isValidDate, 'Enter a valid date'),
  count: z.string().regex(/^\d{1,4}$/, 'Enter a whole number').refine((v) => Number(v) >= 1 && Number(v) <= 1200, 'Between 1 and 1200'),
  reminder: z.string().regex(/^\d{1,2}$/, 'Days (0–30)').refine((v) => Number(v) <= 30, 'Days (0–30)'),
  notes: z.string().max(1000),
  manual: z.string(),
}).refine((v) => v.firstDueDate >= v.startDate, { path: ['firstDueDate'], message: 'First due date cannot be before the start date' });
type Values = z.infer<typeof schema>;

const LOAN_TYPES: LoanType[] = ['home', 'personal', 'vehicle', 'education', 'consumer', 'credit-card', 'other'];
export const FREQ_LABEL: Record<Frequency, string> = { weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly', quarterly: 'Quarterly', 'half-yearly': 'Half-yearly', yearly: 'Yearly' };

export function LoanForm({ initial, locked, onDone }: { initial?: Loan; locked?: boolean; onDone: (id?: string) => void }) {
  const { db } = useApp();
  const { busy, run } = useAction();
  const [err, setErr] = useState<string | null>(null);
  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: initial?.name ?? '', lender: initial?.lender ?? '', type: initial?.type ?? 'personal', model: initial?.model ?? 'reducing',
      principal: initial ? paiseToInput(initial.principal) : '', rate: initial ? bpText(initial.rateBp) : '0', emi: initial ? paiseToInput(initial.emiAmount) : '',
      frequency: initial?.frequency ?? 'monthly', startDate: initial?.startDate ?? new Date().toLocaleDateString('en-CA'), firstDueDate: initial?.firstDueDate ?? '',
      count: initial ? String(initial.installmentCount) : '', reminder: String(initial?.reminderDaysBefore ?? 1), notes: initial?.notes ?? '',
      manual: initial?.model === 'manual' ? scheduleToText(initial.schedule) : '',
    },
  });
  const v = watch();
  const dis = locked;

  const toInput = (x: Values): LoanInput | null => {
    const principal = tryParseRupees(x.principal);
    const emi = tryParseRupees(x.emi);
    const rateBp = parseRateBp(x.rate);
    if (!principal || !emi || rateBp === null) return null;
    const base = { name: x.name.trim(), lender: x.lender.trim(), type: x.type as LoanType, model: x.model as LoanModel, principal, rateBp, emiAmount: emi, frequency: x.frequency as Frequency, startDate: x.startDate, firstDueDate: x.firstDueDate, installmentCount: Number(x.count) || 1, notes: x.notes, reminderDaysBefore: Number(x.reminder) || 0 };
    return x.model === 'manual' ? { ...base, manualSchedule: parseManualSchedule(x.manual) } : base;
  };

  // Live summary / early feedback on schedule consistency
  const summary = useMemo(() => {
    try {
      const principal = tryParseRupees(v.principal);
      const emi = tryParseRupees(v.emi);
      const rateBp = parseRateBp(v.rate);
      if (!principal || !isValidDate(v.firstDueDate)) return null;
      let rows;
      if (v.model === 'manual') rows = v.manual.trim() ? parseManualSchedule(v.manual) : null;
      else {
        if (!emi || rateBp === null || !Number(v.count)) return null;
        rows = generateSchedule({ model: v.model, principal, rateBp, emiAmount: emi, frequency: v.frequency, firstDueDate: v.firstDueDate, installmentCount: Number(v.count) });
      }
      if (!rows) return null;
      const interest = rows.reduce((s, r) => s + r.interest, 0);
      return { ok: true as const, text: `${rows.length} installments, last due ${rows[rows.length - 1]?.dueDate}. Total interest/fees in schedule ${formatINR(interest)}; total payable ${formatINR(rows.reduce((s, r) => s + r.amount, 0))}.` };
    } catch (e) {
      return { ok: false as const, text: e instanceof Error ? e.message : 'Invalid schedule' };
    }
  }, [v.principal, v.emi, v.rate, v.firstDueDate, v.count, v.frequency, v.model, v.manual]);

  const suggestEmi = () => {
    const p = tryParseRupees(v.principal);
    const r = parseRateBp(v.rate);
    const n = Number(v.count);
    if (p && r !== null && n >= 1) setValue('emi', paiseToInput(calculateEmi(p, r, n, periodsPerYear(v.frequency))), { shouldValidate: true });
  };

  const submit = handleSubmit(async (x) => {
    setErr(null);
    let input: LoanInput | null;
    try { input = toInput(x); } catch (e) { return setErr(e instanceof Error ? e.message : 'Invalid schedule'); }
    if (!input) return setErr('Check the amounts and rate');
    const res = await run(() => (initial ? updateLoan(db, initial.id, input) : createLoan(db, input)), { success: initial ? 'Loan updated' : 'Loan created', onError: setErr });
    if (res) onDone(res.value.id);
  });

  return (
    <form onSubmit={submit} noValidate aria-label="Loan form">
      {locked && <div className="banner warn" style={{ marginBottom: 12 }}>Payments exist, so schedule fields are locked. Reverse the payments to change them.</div>}
      <div className="form-grid">
        <Field label="Loan name" htmlFor="ln-name" error={errors.name?.message}><input id="ln-name" className="input" {...register('name')} autoFocus /></Field>
        <Field label="Lender" htmlFor="ln-lender"><input id="ln-lender" className="input" {...register('lender')} /></Field>
        <Field label="Loan type" htmlFor="ln-type"><select id="ln-type" className="input" {...register('type')}>{LOAN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
        <Field label="Schedule model" htmlFor="ln-model">
          <select id="ln-model" className="input" disabled={dis} {...register('model')}>
            <option value="reducing">Reducing balance (standard EMI)</option>
            <option value="flat">Flat rate (equal installments)</option>
            <option value="manual">Enter lender's schedule</option>
          </select>
        </Field>
        <Field label="Original principal" htmlFor="ln-principal" error={errors.principal?.message}><MoneyInput id="ln-principal" disabled={dis} {...register('principal')} invalid={!!errors.principal} /></Field>
        <Field label="Interest rate % p.a." htmlFor="ln-rate" error={errors.rate?.message}><input id="ln-rate" className="input" inputMode="decimal" disabled={dis} {...register('rate')} /></Field>
        <Field label="EMI amount" htmlFor="ln-emi" error={errors.emi?.message}>
          <MoneyInput id="ln-emi" disabled={dis} {...register('emi')} invalid={!!errors.emi} />
          {!dis && v.model === 'reducing' && <button type="button" className="btn sm ghost" onClick={suggestEmi}>Calculate from principal, rate and installments</button>}
        </Field>
        <Field label="Frequency" htmlFor="ln-freq"><select id="ln-freq" className="input" disabled={dis} {...register('frequency')}>{FREQUENCIES.map((f) => <option key={f} value={f}>{FREQ_LABEL[f]}</option>)}</select></Field>
        <Field label="Start date" htmlFor="ln-start" error={errors.startDate?.message}><input id="ln-start" type="date" className="input" disabled={dis} {...register('startDate')} /></Field>
        <Field label="First due date" htmlFor="ln-first" error={errors.firstDueDate?.message}><input id="ln-first" type="date" className="input" disabled={dis} {...register('firstDueDate')} /></Field>
        {v.model !== 'manual' && <Field label="Total installments" htmlFor="ln-count" error={errors.count?.message}><input id="ln-count" className="input" inputMode="numeric" disabled={dis} {...register('count')} /></Field>}
        <Field label="Remind me (days before due)" htmlFor="ln-rem" error={errors.reminder?.message}><input id="ln-rem" className="input" inputMode="numeric" {...register('reminder')} /></Field>
        {v.model === 'manual' && (
          <Field label="Lender schedule — one line per installment: date, amount, principal, interest" htmlFor="ln-manual" wide>
            <textarea id="ln-manual" className="input" rows={6} disabled={dis} placeholder={'2025-02-05, 10661.85, 9461.85, 1200.00\n2025-03-05, 10661.85, 9556.47, 1105.38'} {...register('manual')} />
          </Field>
        )}
        <Field label="Notes" htmlFor="ln-notes" wide><textarea id="ln-notes" className="input" rows={2} {...register('notes')} /></Field>
      </div>
      {summary && <div className={`banner ${summary.ok ? 'ok' : 'bad'}`} style={{ marginTop: 12 }} role="status">{summary.text}</div>}
      <p className="small muted">Installments derive from the schedule above. Remaining principal is always shown as an estimate unless you enter a lender-confirmed balance.</p>
      {err && <div className="banner bad" role="alert" style={{ whiteSpace: 'pre-line' }}>{err}</div>}
      <div className="dialog-foot"><button type="button" className="btn" onClick={() => onDone()}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>{initial ? 'Save changes' : 'Create loan'}</button></div>
    </form>
  );
}

export { parseRupees };
