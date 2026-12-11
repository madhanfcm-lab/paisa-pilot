import { formatINR } from '../../domain/money';
import type { Paise } from '../../domain/money';

/** Amount with the rupees prominent and the paise smaller and quieter. Pass `sign` to prefix "+" or "−" explicitly. */
export function Money({ value, sign, className = '' }: { value: Paise; sign?: '+' | '−' | ''; className?: string }) {
  const text = formatINR(Math.abs(value));
  const dot = text.lastIndexOf('.');
  const neg = !sign && value < 0 ? '−' : '';
  const whole = dot === -1 ? text : text.slice(0, dot);
  const dec = dot === -1 ? '' : text.slice(dot);
  return (
    <span className={`money ${className}`}>
      {sign ?? ''}{neg}{whole}{dec && <span className="m-dec">{dec}</span>}
    </span>
  );
}
