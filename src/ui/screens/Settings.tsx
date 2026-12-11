import { useEffect, useState } from 'react';
import { checkIntegrity, repairDataset } from '../../domain/integrity';
import { buildBackup, backupFileName, getRecoveryBackupText, listRecoveryBackups, mergeDatasets, parseBackup, previewRestore, recordBackupMade, restoreMerge, restoreReplace, createRecoverySnapshot, MAX_BACKUP_BYTES } from '../../services/backup';
import type { ParsedBackup, RecoveryEntry, RestorePreview } from '../../services/backup';
import { applyCsvImport, previewCsvImport, readCsvTable, suggestMapping, CSV_FIELDS, REQUIRED_FIELDS, MAX_CSV_BYTES } from '../../services/csvTransactions';
import type { CsvField, CsvTable, ImportPreview } from '../../services/csvTransactions';
import { loadDataset, writeDataset } from '../../storage/dataset';
import { hasSampleData, loadSampleData, removeSampleData } from '../../services/sampleData';
import { authenticateDevice, deviceAuthAvailable, hashPin, PIN_PATTERN, verifyPin } from '../../platform/lock';
import { getPermission, requestPermission, setQuickAddNotification, syncEmiReminders } from '../../platform/notifications';
import type { PermissionState } from '../../platform/notifications';
import { readFileText, saveTextFile } from '../../platform/files';
import { isNative, platformLabel } from '../../platform/runtime';
import { useAction, useApp, errorMessage } from '../AppContext';
import { AccountSelect, Field } from '../components/Form';
import { PageHead } from '../components/Misc';
import { Modal } from '../components/Modal';

export function Settings() {
  return (
    <div className="stack">
      <PageHead title="Settings & backup" />
      <Appearance />
      <Notifications />
      <AppLock />
      <Backup />
      <CsvImport />
      <SampleData />
      <DataHealth />
      <About />
    </div>
  );
}

function SampleData() {
  const { db, ds, today, confirm } = useApp();
  const { busy, run } = useAction();
  const [has, setHas] = useState(false);
  useEffect(() => { void hasSampleData(db).then(setHas); }, [db, ds]);
  const empty = ds.accounts.length === 0;
  return (
    <div className="card">
      <h2>Sample data</h2>
      <p className="small muted">Fills the app with demo accounts, a credit card, three months of transactions, two loans, money lent and budgets so you can try every screen. Sample records are marked "(sample)" and can be removed without touching anything you entered.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy || !empty} onClick={() => void run(() => loadSampleData(db, today), { success: 'Sample data loaded' })}>Load sample data</button>
        {has && (
          <button className="btn danger" disabled={busy} onClick={async () => {
            if (await confirm({ title: 'Remove sample data?', message: 'Only the demo records are deleted. Your own data is not touched.', confirmLabel: 'Remove', danger: true })) {
              void run(() => removeSampleData(db), { success: 'Sample data removed' });
            }
          }}>Remove sample data</button>
        )}
      </div>
      {!empty && !has && <p className="small muted">Loading is only offered when the app has no accounts yet.</p>}
    </div>
  );
}

function Appearance() {
  const { ds, setPrefs } = useApp();
  return (
    <div className="card">
      <h2>Appearance & defaults</h2>
      <div className="form-grid">
        <Field label="Theme" htmlFor="st-theme">
          <select id="st-theme" className="input" value={ds.preferences.theme} onChange={(e) => void setPrefs({ theme: e.target.value as 'system' | 'light' | 'dark' })}>
            <option value="system">Follow device</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </Field>
        <Field label="Default account for quick entry" htmlFor="st-acc">
          <AccountSelect id="st-acc" value={ds.preferences.defaultAccountId ?? ''} onChange={(v) => void setPrefs({ defaultAccountId: v || undefined })} />
        </Field>
      </div>
    </div>
  );
}

function Notifications() {
  const { ds, setPrefs, toast } = useApp();
  const [perm, setPerm] = useState<PermissionState>('prompt');
  const [msg, setMsg] = useState<string | null>(null);
  const native = isNative();
  useEffect(() => { void getPermission().then(setPerm); }, []);
  const apply = async (patch: Partial<typeof ds.preferences>) => {
    await setPrefs(patch);
    const next = { ...ds, preferences: { ...ds.preferences, ...patch } };
    const r = await syncEmiReminders(next);
    if (patch.emiReminders && r.scheduled === 0 && perm !== 'granted') setMsg('Allow notifications first to schedule reminders.');
    else setMsg(next.preferences.emiReminders ? `${r.scheduled} reminder${r.scheduled === 1 ? '' : 's'} scheduled.` : 'EMI reminders off.');
  };
  const allow = async () => {
    const p = await requestPermission();
    setPerm(p);
    if (p === 'granted') { await syncEmiReminders(ds); toast('Notifications enabled'); } else toast('Notification permission was not granted', { kind: 'error' });
  };
  const quick = async (on: boolean) => {
    try {
      if (on && perm !== 'granted') { const p = await requestPermission(); setPerm(p); if (p !== 'granted') return toast('Notification permission is needed', { kind: 'error' }); }
      await setQuickAddNotification(on);
      await setPrefs({ quickAddNotification: on });
    } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };
  return (
    <div className="card">
      <h2>Notifications</h2>
      {native ? (
        <p className="small muted">Android system notifications. EMI reminders are scheduled with the OS alarm service and survive app restarts and reboots; they are rebuilt whenever you open the app or change data.</p>
      ) : (
        <p className="small muted">Browser notifications work only while this page is open in a browser tab. They are not Android system notifications, and a persistent quick-add notification is available only in the Android app. Use the + button or the <a href="#/quick-add">quick-add page</a> instead.</p>
      )}
      <div className="stack" style={{ gap: 10 }}>
        <div className="row"><span>Permission: <strong>{perm === 'unsupported' ? 'not supported here' : perm}</strong></span>{perm !== 'granted' && perm !== 'unsupported' && <button className="btn sm primary" onClick={() => void allow()}>Allow notifications</button>}</div>
        <label className="row"><input type="checkbox" checked={ds.preferences.emiReminders} onChange={(e) => void apply({ emiReminders: e.target.checked })} /> EMI due reminders</label>
        <Field label="Reminder time of day" htmlFor="st-rtime">
          <input id="st-rtime" type="time" className="input" style={{ maxWidth: 160 }} value={ds.preferences.reminderTime} onChange={(e) => e.target.value && void apply({ reminderTime: e.target.value })} />
        </Field>
        <p className="small muted">Lead time (days before due) is set per loan. Overdue installments get a reminder at the next reminder time. Times use your device's current timezone.</p>
        {native && (
          <>
            <label className="row"><input type="checkbox" checked={ds.preferences.quickAddNotification} onChange={(e) => void quick(e.target.checked)} /> Quick-add notification (tap to add an expense)</label>
            <p className="small muted">A quiet, always-visible notification with an “Add expense” action. It stays pinned: if you swipe it away it comes straight back, and it returns after a reboot or app update. Turn this switch off to remove it. It is a normal notification, not a background service.</p>
          </>
        )}
        {msg && <div className="banner" role="status">{msg}</div>}
      </div>
    </div>
  );
}

function AppLock() {
  const { ds, setPrefs, toast } = useApp();
  const { busy, run } = useAction();
  const lock = ds.preferences.lock;
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [deviceOk, setDeviceOk] = useState(false);
  useEffect(() => { void deviceAuthAvailable().then(setDeviceOk); }, []);
  const enablePin = async () => {
    setErr(null);
    if (!PIN_PATTERN.test(pin)) return setErr('PIN must be 4–8 digits');
    if (pin !== pin2) return setErr('PINs do not match');
    await run(async () => { const h = await hashPin(pin); await setPrefs({ lock: { enabled: true, method: 'pin', ...h } }); setPin(''); setPin2(''); }, { success: 'App lock enabled' });
  };
  const enableDevice = async () => {
    if (!(await authenticateDevice())) return toast('Device authentication failed or was cancelled', { kind: 'error' });
    await setPrefs({ lock: { enabled: true, method: 'device' } });
    toast('App lock enabled');
  };
  const disable = async () => {
    if (lock?.method === 'device' && !(await authenticateDevice())) return toast('Authentication required to turn the lock off', { kind: 'error' });
    if (lock?.method === 'pin' && lock.salt && lock.hash) {
      const entered = window.prompt('Enter your PIN to turn off the lock');
      if (entered === null) return;
      if (!(await verifyPin(entered, lock.salt, lock.hash))) return toast('Wrong PIN', { kind: 'error' });
    }
    await setPrefs({ lock: undefined });
    toast('App lock disabled');
  };
  return (
    <div className="card">
      <h2>App lock</h2>
      <p className="small muted">Locks the app screen when you leave it for a minute. {isNative() ? 'On Android you can use your fingerprint, face or device PIN/pattern.' : 'In a browser this is only a screen lock: your data is stored unencrypted in the browser profile, so a PIN does not protect against someone with access to your computer account.'}</p>
      {lock?.enabled ? (
        <div className="row"><span className="chip ok">Enabled ({lock.method === 'pin' ? 'PIN' : 'device credential'})</span><button className="btn sm danger" onClick={() => void disable()}>Turn off</button></div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {deviceOk && <div><button className="btn" onClick={() => void enableDevice()}>Use fingerprint / device PIN</button></div>}
          <div className="form-grid">
            <Field label="Set a PIN (4–8 digits)" htmlFor="lk-pin"><input id="lk-pin" className="input" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
            <Field label="Repeat PIN" htmlFor="lk-pin2"><input id="lk-pin2" className="input" type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value)} /></Field>
          </div>
          {err && <div className="banner bad" role="alert">{err}</div>}
          <div><button className="btn primary" disabled={busy} onClick={() => void enablePin()}>Enable PIN lock</button></div>
          <p className="small muted">If you forget the PIN, the only way back in is to clear the app's data, which deletes everything not backed up.</p>
        </div>
      )}
    </div>
  );
}

function Backup() {
  const { ds, db, refresh, toast, confirm } = useApp();
  const { busy, run } = useAction();
  const [parsed, setParsed] = useState<{ result: ParsedBackup; name: string } | null>(null);
  const [recovery, setRecovery] = useState<RecoveryEntry[]>([]);
  useEffect(() => { void listRecoveryBackups(db).then(setRecovery); }, [db, ds]);

  const exportBackup = async () => {
    try {
      const file = await buildBackup(ds);
      const name = backupFileName();
      const out = await saveTextFile(name, JSON.stringify(file, null, 2), 'application/json');
      if (out === 'cancelled') return;
      await recordBackupMade(db, name);
      await refresh();
      toast(isNative() ? 'Backup ready — choose where to save it in the share sheet' : 'Backup downloaded');
    } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await readFileText(file, MAX_BACKUP_BYTES);
      setParsed({ result: await parseBackup(text), name: file.name });
    } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };
  const days = ds.preferences.lastBackupAt ? Math.floor((Date.now() - Date.parse(ds.preferences.lastBackupAt)) / 86_400_000) : null;
  return (
    <div className="card">
      <h2>Backup & restore</h2>
      <p className="small muted">All data lives only on this device. Clearing app data, uninstalling, or losing the device or browser profile destroys it unless you have exported a backup. Browser and Android installations do not sync with each other — restore a backup file to move data.</p>
      <div className={`banner ${ds.preferences.lastBackupAt ? (days !== null && days > 30 ? 'warn' : 'ok') : 'warn'}`} role="status">
        {ds.preferences.lastBackupAt ? <>Last backup: <strong>{new Date(ds.preferences.lastBackupAt).toLocaleString()}</strong> ({ds.preferences.lastBackupFile}){days !== null && days > 30 ? ' — over 30 days ago' : ''}</> : <strong>No backup has been made yet.</strong>}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={() => void exportBackup()}>Export full backup (JSON)</button>
        <label className="btn" style={{ cursor: 'pointer' }}>Restore from file…<input type="file" accept="application/json,.json" className="sr-only" aria-label="Choose backup file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </div>
      {recovery.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary>Automatic recovery snapshots ({recovery.length})</summary>
          <p className="small muted">Created automatically before each restore or repair. Download one and restore it like any backup.</p>
          {recovery.map((r) => (
            <div className="row between small" key={r.key}><span>{new Date(r.createdAt).toLocaleString()} · {r.counts.transactions} transactions</span>
              <button className="btn sm" onClick={async () => { try { await saveTextFile(`recovery-${r.createdAt.slice(0, 19).replace(/[:T]/g, '')}.json`, await getRecoveryBackupText(db, r.key), 'application/json'); } catch (e) { toast(errorMessage(e), { kind: 'error' }); } }}>Download</button></div>
          ))}
        </details>
      )}
      {parsed && (
        <RestoreDialog
          parsed={parsed.result} fileName={parsed.name} busy={busy} onClose={() => setParsed(null)}
          onApply={async (mode) => {
            if (!parsed.result.dataset) return;
            const incoming = parsed.result.dataset;
            const ok = await confirm(mode === 'replace'
              ? { title: 'Replace all data?', message: 'Everything currently in the app will be replaced by the backup. A recovery snapshot of the current data is saved first.', confirmLabel: 'Replace everything', danger: true }
              : { title: 'Merge backup into current data?', message: 'Only records that do not already exist are added. Existing records are never overwritten. A recovery snapshot is saved first.', confirmLabel: 'Merge' });
            if (!ok) return;
            const r = await run(async () => (mode === 'replace' ? (await restoreReplace(db, incoming), null) : await restoreMerge(db, incoming)), { onError: (m) => toast(m, { kind: 'error' }) });
            if (r) { toast(mode === 'replace' ? 'Backup restored' : `Merged: ${Object.values(r.value?.added ?? {}).reduce((a, b) => a + b, 0)} records added`); setParsed(null); }
          }}
        />
      )}
    </div>
  );
}

function RestoreDialog({ parsed, fileName, busy, onClose, onApply }: { parsed: ParsedBackup; fileName: string; busy: boolean; onClose: () => void; onApply: (m: 'replace' | 'merge') => void }) {
  const { ds } = useApp();
  const preview: RestorePreview | null = parsed.dataset ? previewRestore(ds, parsed.dataset) : null;
  const merge = parsed.dataset ? mergeDatasets(ds, parsed.dataset).report : null;
  const labels: Record<string, string> = { accounts: 'Accounts', transactions: 'Transactions', categories: 'Categories', budgets: 'Budgets', loans: 'Loans', emiPayments: 'EMI payments', templates: 'Templates' };
  return (
    <Modal title="Restore preview" onClose={onClose}>
      <p className="small muted">{fileName}{parsed.exportedAt ? ` · exported ${new Date(parsed.exportedAt).toLocaleString()}` : ''}{parsed.version !== undefined ? ` · schema v${parsed.version}` : ''}</p>
      {parsed.errors.length > 0 && <div className="banner bad" role="alert"><strong>This file cannot be restored. Nothing was changed.</strong><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{parsed.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {parsed.warnings.length > 0 && <div className="banner warn" style={{ marginTop: 8 }}><ul style={{ margin: 0, paddingLeft: 18 }}>{parsed.warnings.slice(0, 8).map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {preview && (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="table"><thead><tr><th>Records</th><th className="r">In app now</th><th className="r">In backup</th><th className="r">New</th><th className="r">Identical</th><th className="r">Conflicting</th><th className="r">Possible dupes</th></tr></thead>
            <tbody>{Object.keys(labels).map((k) => { const p = preview[k as keyof typeof labels as 'accounts']; return <tr key={k}><td>{labels[k]}</td><td className="r">{preview.current[k]}</td><td className="r">{p.incoming}</td><td className="r">{p.newRecords}</td><td className="r">{p.identical}</td><td className="r">{p.conflicting}</td><td className="r">{p.possibleDuplicates}</td></tr>; })}</tbody></table>
        </div>
      )}
      {merge && <p className="small muted">Merge would add {Object.values(merge.added).reduce((a, b) => a + b, 0)} records, keep {merge.skippedConflicts.length} existing record(s) that differ from the backup, and skip {merge.skippedDuplicates} probable duplicate transaction(s).</p>}
      <div className="dialog-foot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={!parsed.ok || busy} onClick={() => onApply('merge')}>Merge into current data</button>
        <button className="btn danger" disabled={!parsed.ok || busy} onClick={() => onApply('replace')}>Replace all data…</button>
      </div>
    </Modal>
  );
}

function CsvImport() {
  const { ds, db, toast, confirm } = useApp();
  const { busy, run } = useAction();
  const [table, setTable] = useState<CsvTable | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<CsvField, string>>>({});
  const [defaultAccountId, setDefaultAccountId] = useState('');
  const [defaultType, setDefaultType] = useState<'expense' | 'income'>('expense');
  const [createCats, setCreateCats] = useState(false);
  const [includeDupes, setIncludeDupes] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const t = readCsvTable(await readFileText(file, MAX_CSV_BYTES));
      setTable(t); setMapping(suggestMapping(t.headers));
    } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };
  const preview: ImportPreview | null = table ? previewCsvImport(table, ds, { mapping, defaultAccountId, defaultType, createMissingCategories: createCats }) : null;
  const missing = REQUIRED_FIELDS.filter((f) => f !== 'type' && !mapping[f]);
  const doImport = async () => {
    if (!preview) return;
    const n = preview.okCount + (includeDupes ? preview.duplicateCount : 0);
    if (!(await confirm({ title: `Import ${n} transactions?`, message: `${preview.errorCount} row(s) with errors will be skipped${preview.duplicateCount && !includeDupes ? `, ${preview.duplicateCount} probable duplicate(s) skipped` : ''}. The import is all-or-nothing for valid rows.`, confirmLabel: 'Import' }))) return;
    const r = await run(() => applyCsvImport(db, preview, { includeDuplicates: includeDupes }), { onError: (m) => toast(m, { kind: 'error' }) });
    if (r) { toast(`Imported ${r.value} transactions`); setTable(null); }
  };
  return (
    <div className="card">
      <h2>Import transactions from CSV</h2>
      <p className="small muted">Expected columns: date (YYYY-MM-DD), amount, type (expense/income/transfer/refund) and ideally account, category, merchant, description. Export a CSV from the Transactions screen to see the exact format.</p>
      <input type="file" accept=".csv,text/csv" aria-label="Choose CSV file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      {table && (
        <Modal title="Import preview" onClose={() => setTable(null)}>
          <div className="form-grid">
            {CSV_FIELDS.map((f) => (
              <Field key={f} label={`${f}${REQUIRED_FIELDS.includes(f) ? ' *' : ''}`} htmlFor={`map-${f}`}>
                <select id={`map-${f}`} className="input" value={mapping[f] ?? ''} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value || undefined })}>
                  <option value="">— not in file —</option>{table.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </Field>
            ))}
            <Field label="Default account (if none in file)" htmlFor="imp-acc"><AccountSelect id="imp-acc" value={defaultAccountId} onChange={setDefaultAccountId} /></Field>
            <Field label="Default type (if none in file)" htmlFor="imp-type"><select id="imp-type" className="input" value={defaultType} onChange={(e) => setDefaultType(e.target.value as 'expense' | 'income')}><option value="expense">Expense</option><option value="income">Income</option></select></Field>
          </div>
          <label className="row small" style={{ marginTop: 8 }}><input type="checkbox" checked={createCats} onChange={(e) => setCreateCats(e.target.checked)} /> Create categories that do not exist yet</label>
          <label className="row small"><input type="checkbox" checked={includeDupes} onChange={(e) => setIncludeDupes(e.target.checked)} /> Import probable duplicates too</label>
          {missing.length > 0 && <div className="banner warn" style={{ marginTop: 8 }}>Map the required column(s): {missing.join(', ')}</div>}
          {preview && (
            <>
              <p style={{ marginTop: 10 }}><span className="chip ok">{preview.okCount} ready</span> <span className="chip warn">{preview.duplicateCount} duplicates</span> <span className="chip bad">{preview.errorCount} errors</span>{preview.newCategories.length > 0 && <span className="small muted"> · new categories: {preview.newCategories.join(', ')}</span>}</p>
              <div className="table-wrap" style={{ maxHeight: 220, overflow: 'auto' }}>
                <table className="table"><thead><tr><th>Line</th><th>Status</th><th>Details</th></tr></thead>
                  <tbody>{preview.rows.filter((r) => r.status !== 'ok').slice(0, 100).map((r) => <tr key={r.line}><td>{r.line}</td><td>{r.status}</td><td className="small">{r.messages.join('; ')}</td></tr>)}</tbody></table>
              </div>
            </>
          )}
          <div className="dialog-foot"><button className="btn" onClick={() => setTable(null)}>Cancel</button><button className="btn primary" disabled={busy || !preview || missing.length > 0 || (preview.okCount + (includeDupes ? preview.duplicateCount : 0)) === 0} onClick={() => void doImport()}>Import valid rows</button></div>
        </Modal>
      )}
    </div>
  );
}

function DataHealth() {
  const { ds, db, today, refresh, toast, confirm } = useApp();
  const { run } = useAction();
  const issues = checkIntegrity(ds, today);
  const repair = async () => {
    if (!(await confirm({ title: 'Repair data?', message: 'Safe repairs only: broken links are removed or payments marked reversed. No transaction is deleted. A recovery snapshot is saved first.', confirmLabel: 'Repair' }))) return;
    const r = await run(async () => {
      await createRecoverySnapshot(db, 'before-repair');
      return db.transaction(async (tx) => { const { dataset, actions } = repairDataset(await loadDataset(tx)); await writeDataset(tx, dataset); return actions; });
    });
    if (r) { toast(r.value.length ? `${r.value.length} repair(s) applied` : 'Nothing to repair'); await refresh(); }
  };
  return (
    <div className="card">
      <h2>Data health</h2>
      {issues.length === 0 ? <div className="banner ok">All accounts, transactions, loans and EMI payments are consistent.</div> : (
        <>
          <div className="banner bad" role="alert"><strong>{issues.length} problem(s) found</strong><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{issues.slice(0, 10).map((i, k) => <li key={k}>{i.message}</li>)}</ul></div>
          <div style={{ marginTop: 10 }}><button className="btn primary" onClick={() => void repair()}>Repair automatically</button></div>
        </>
      )}
    </div>
  );
}

function About() {
  const { ds } = useApp();
  return (
    <div className="card">
      <h2>About this install</h2>
      <dl className="kv small">
        <dt>Platform</dt><dd>{platformLabel()}</dd>
        <dt>Storage</dt><dd>On-device IndexedDB, no server, no account, no analytics</dd>
        <dt>Records</dt><dd>{ds.accounts.length} accounts · {ds.transactions.length} transactions · {ds.loans.length} loans · {ds.emiPayments.length} EMI payments</dd>
      </dl>
    </div>
  );
}
