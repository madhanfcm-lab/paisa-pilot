/** Money is always integer paise (1 INR = 100 paise). Never use floats for arithmetic. */
export type Paise = number;

/** Largest amount accepted anywhere: ₹ 1,000,00,00,000 (100 crore) — keeps sums far below 2^53. */
export const MAX_PAISE = 100_000_000_000_00;

export class MoneyError extends Error {}

/** Parse a user-entered rupee string ("1,234.5") into paise. Throws MoneyError on bad input. */
export function parseRupees(input: string): Paise {
  const s = input.trim().replace(/,/g, '').replace(/^₹\s*/, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) {
    throw new MoneyError('Enter a valid amount with at most 2 decimal places');
  }
  const negative = s.startsWith('-');
  const [whole = '0', frac = ''] = s.replace('-', '').split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise > MAX_PAISE) throw new MoneyError('Amount is too large');
  return negative ? -paise : paise;
}

export function tryParseRupees(input: string): Paise | null {
  try {
    return parseRupees(input);
  } catch {
    return null;
  }
}

/** Plain decimal string for editing: 123456 -> "1234.56". */
export function paiseToInput(p: Paise): string {
  const sign = p < 0 ? '-' : '';
  const abs = Math.abs(p);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}${frac === 0 ? '' : '.' + String(frac).padStart(2, '0')}`;
}

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "₹1,23,456.78" using Indian digit grouping. */
export function formatINR(p: Paise): string {
  const sign = p < 0 ? '-' : '';
  const abs = Math.abs(p);
  return `${sign}₹${inr.format(Math.floor(abs / 100) + (abs % 100) / 100)}`;
}

/** Divide with round-half-up for non-negative integers (numerator * multiplier / denominator). */
export function mulDivRound(value: Paise, multiplier: number, denominator: number): Paise {
  if (denominator <= 0) throw new MoneyError('Denominator must be positive');
  const n = BigInt(value) * BigInt(multiplier);
  const d = BigInt(denominator);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const q = (abs * 2n + d) / (2n * d);
  return Number(neg ? -q : q);
}

/** Per-period interest on `balance`, with annual rate in basis points (10.5% = 1050). */
export function periodInterest(balance: Paise, rateBp: number, periodsPerYear: number): Paise {
  return mulDivRound(balance, rateBp, 10_000 * periodsPerYear);
}

/** Standard reducing-balance EMI: P*r*(1+r)^n / ((1+r)^n - 1), rounded half-up to paise. */
export function calculateEmi(principal: Paise, rateBp: number, periods: number, periodsPerYear: number): Paise {
  if (periods <= 0) throw new MoneyError('Installments must be positive');
  if (rateBp === 0) return mulDivRound(principal, 1, periods);
  const r = rateBp / 10_000 / periodsPerYear;
  const f = Math.pow(1 + r, periods);
  return Math.round((principal * r * f) / (f - 1));
}

export function sum(values: Paise[]): Paise {
  return values.reduce((a, b) => a + b, 0);
}
