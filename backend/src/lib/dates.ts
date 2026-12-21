/** Helpers for calendar dates written as "YYYY-MM-DD". No time zones involved. */

function parts(date: string): { y: number; m: number; d: number } {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return { y, m, d };
}

export function isoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function startOfMonth(date: string): string {
  const { y, m } = parts(date);
  return isoDate(y, m, 1);
}

export function endOfMonth(date: string): string {
  const { y, m } = parts(date);
  return isoDate(y, m, daysInMonth(y, m));
}

/** Moves by whole months, keeping the day where the target month allows it. */
export function addMonths(date: string, months: number): string {
  const { y, m, d } = parts(date);
  const index = y * 12 + (m - 1) + months;
  const ny = Math.floor(index / 12);
  const nm = (index % 12) + 1;
  return isoDate(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** Same month, given day (clamped to the month's length). */
export function withDay(date: string, day: number): string {
  const { y, m } = parts(date);
  return isoDate(y, m, Math.min(day, daysInMonth(y, m)));
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  const pa = parts(a);
  const pb = parts(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86_400_000);
}

/** Indian financial year (April-March): "2026-12-21" -> "2026-27". */
export function financialYear(date: string): string {
  const { y, m } = parts(date);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Start of a calendar day in India, as a Date. */
export function istDayStart(date: string): Date {
  return new Date(`${date}T00:00:00+05:30`);
}

/**
 * Share of a monthly amount for the days left in the month from `from` (inclusive),
 * rounded to whole rupees. The full amount when `from` is the 1st.
 */
export function prorateFromDate(monthlyAmount: number, from: string): number {
  const { y, m, d } = parts(from);
  const total = daysInMonth(y, m);
  const days = total - d + 1;
  if (days === total) return monthlyAmount;
  return Math.round((monthlyAmount * days) / total / 100) * 100;
}
