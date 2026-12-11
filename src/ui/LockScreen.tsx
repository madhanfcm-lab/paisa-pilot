import { useEffect, useRef, useState } from 'react';
import type { Preferences } from '../domain/types';
import { authenticateDevice, verifyPin } from '../platform/lock';
import { clearLockout, recordFailure, remainingWait } from '../platform/lockout';

export function LockScreen({ lock, onUnlock }: { lock: NonNullable<Preferences['lock']>; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  // the wait survives closing and reopening the app (persisted in lockout.ts)
  const [wait, setWait] = useState(() => remainingWait());
  const device = lock.method === 'device';

  const tryDevice = async () => { if (await authenticateDevice()) onUnlock(); else setErr('Authentication failed or was cancelled'); };
  const autoTried = useRef(false);
  useEffect(() => { if (device && !autoTried.current) { autoTried.current = true; void tryDevice(); } });
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const left = remainingWait();
    if (left > 0) { setWait(left); return; }
    if (!lock.salt || !lock.hash) return;
    if (await verifyPin(pin, lock.salt, lock.hash)) { clearLockout(); return onUnlock(); }
    const { wait: w } = recordFailure();
    setPin('');
    setErr('Incorrect PIN');
    if (w > 0) setWait(w);
  };
  return (
    <div className="lock">
      <div className="card">
        <div className="brand-mark" style={{ margin: '0 auto 12px', width: 44, height: 44, fontSize: 22 }}>₹</div>
        <h2>Paisa Pilot is locked</h2>
        {device ? <button className="btn primary" onClick={() => void tryDevice()}>Unlock</button> : (
          <form onSubmit={(e) => void submit(e)}>
            <label className="sr-only" htmlFor="unlock-pin">PIN</label>
            <input id="unlock-pin" className="input" type="password" inputMode="numeric" autoComplete="current-password" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Enter PIN" style={{ textAlign: 'center' }} />
            <button className="btn primary" style={{ width: '100%', marginTop: 10 }} disabled={wait > 0 || pin.length < 4}>{wait > 0 ? `Try again in ${wait}s` : 'Unlock'}</button>
          </form>
        )}
        {err && <p className="err" role="alert">{err}</p>}
      </div>
    </div>
  );
}
