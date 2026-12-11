import { calculateEmi, formatINR, mulDivRound, parseRupees, periodInterest, tryParseRupees, MoneyError } from '../src/domain/money';
import { addDays, addMonths, daysInMonth, diffDays, isValidDate, monthRange } from '../src/domain/dates';

describe('money', () => {
  it('parses rupee strings into paise without floating point error', () => {
    expect(parseRupees('0.10')).toBe(10);
    expect(parseRupees('1,23,456.7')).toBe(12345670);
    expect(parseRupees('19.99')).toBe(1999);
    expect(parseRupees('₹ 5')).toBe(500);
  });
  it('rejects invalid amounts, too many decimals and overflow', () => {
    for (const bad of ['', 'abc', '1.234', '1e5', '--1', '99999999999999999999']) {
      expect(() => parseRupees(bad)).toThrow(MoneyError);
    }
    expect(tryParseRupees('12.5.1')).toBeNull();
  });
  it('formats with Indian grouping', () => {
    expect(formatINR(12345678)).toBe('₹1,23,456.78');
    expect(formatINR(-50)).toBe('-₹0.50');
  });
  it('rounds half up using integers', () => {
    expect(mulDivRound(5, 1, 2)).toBe(3);
    expect(mulDivRound(1, 1, 3)).toBe(0);
    expect(periodInterest(10_000_000, 1200, 12)).toBe(100_000); // 1,00,000 @12% monthly 1%
  });
  it('computes EMI for reducing balance', () => {
    expect(calculateEmi(rupees(1_000_000), 1000, 12, 12)).toBe(rupees(87915.89));
    expect(calculateEmi(120000, 0, 12, 12)).toBe(10000);
  });
});
const rupees = (n: number) => Math.round(n * 100);

describe('dates', () => {
  it('validates calendar dates including leap years', () => {
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2025-02-29')).toBe(false);
    expect(isValidDate('2025-13-01')).toBe(false);
    expect(isValidDate('2025-1-1')).toBe(false);
  });
  it('clamps month-end when adding months', () => {
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-01-31', 2, 31)).toBe('2025-03-31');
    expect(addMonths('2025-11-15', 3)).toBe('2026-02-15');
    expect(addMonths('2025-01-15', -2)).toBe('2024-11-15');
  });
  it('handles month and year boundaries', () => {
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(diffDays('2025-03-01', '2025-02-01')).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(monthRange(2025, 12)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });
});
