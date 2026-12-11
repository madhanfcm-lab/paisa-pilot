import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

export function Modal({ title, onClose, children, narrow }: { title: string; onClose: () => void; children: ReactNode; narrow?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    // focus the sheet itself (not the first field) so the on-screen keyboard does not pop up uninvited
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea')];
        const a = f[0];
        const z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z?.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${narrow ? ' narrow' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1} style={{ outline: 'none' }}>
        <div className="dialog-head">
          <h2 id={titleId} style={{ margin: 0 }}>{title}</h2>
          <button className="icon-btn" data-close onClick={onClose} aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  );
}

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger, onClose }: ConfirmOptions & { onClose: (ok: boolean) => void }) {
  return (
    <Modal title={title} onClose={() => onClose(false)} narrow>
      <div>{message}</div>
      <div className="dialog-foot">
        <button className="btn" onClick={() => onClose(false)}>Cancel</button>
        <button className={`btn ${danger ? 'danger solid' : 'primary'}`} onClick={() => onClose(true)}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
