import { monthLabel } from '../../domain/dates';
import { IconBack, IconChevron } from '../icons';

/** Compact month stepper. The label is a native month input, so phones show their own month picker. */
export function MonthPicker({ year, month, onChange }: { year: number; month: number; onChange: (y: number, m: number) => void }) {
  const shift = (d: number) => {
    const idx = year * 12 + (month - 1) + d;
    onChange(Math.floor(idx / 12), (idx % 12) + 1);
  };
  const value = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  return (
    <div className="month-pill" role="group" aria-label="Select month">
      <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><IconBack /></button>
      <label className="month-label">
        <span>{monthLabel(year, month)}</span>
        <input type="month" aria-label="Month and year" value={value} min="2000-01" max="2100-12" onChange={(e) => { const m = /^(\d{4})-(\d{2})$/.exec(e.target.value); if (m) onChange(Number(m[1]), Number(m[2])); }} />
      </label>
      <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><IconChevron /></button>
    </div>
  );
}
