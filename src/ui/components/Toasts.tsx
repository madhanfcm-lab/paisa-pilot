export interface ToastOptions {
  kind?: 'info' | 'error';
  action?: { label: string; onClick: () => void };
}
export interface ToastItem extends ToastOptions {
  id: number;
  message: string;
  kind: 'info' | 'error';
}

export function Toasts({ items, dismiss }: { items: ToastItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : undefined} onClick={() => dismiss(t.id)} title="Tap to dismiss">
          <span style={{ whiteSpace: 'pre-line' }}>{t.message}</span>
          {t.action && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                t.action?.onClick();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
