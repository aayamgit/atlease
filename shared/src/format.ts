import { DEFAULT_TIMEZONE } from './constants';

/**
 * Money is always stored and sent as integer paise (1 rupee = 100 paise),
 * so totals never pick up floating point errors.
 */
export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const inrExact = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 250000 -> "₹2,500", 250050 -> "₹2,500.50" */
export function formatINR(paise: number): string {
  return paise % 100 === 0 ? inrWhole.format(paise / 100) : inrExact.format(paise / 100);
}

const INDIAN_MOBILE = /^[6-9]\d{9}$/;

/**
 * Normalises a phone number to E.164. Indian numbers may be typed with or
 * without +91 / 0 / spaces; other countries must start with "+".
 * Returns null when the number is not valid.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim().replace(/[\s\-().]/g, '');
  if (raw.startsWith('+')) {
    const digits = raw.slice(1);
    if (!/^\d{8,15}$/.test(digits)) return null;
    if (digits.startsWith('91')) return INDIAN_MOBILE.test(digits.slice(2)) ? `+${digits}` : null;
    return `+${digits}`;
  }
  let digits = raw;
  if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);
  if (/^91\d{10}$/.test(digits)) digits = digits.slice(2);
  return INDIAN_MOBILE.test(digits) ? `+91${digits}` : null;
}

/** "+919876543210" -> "+91 98765 43210" */
export function formatPhone(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** "+919876543210" -> "+91 98•••••210" */
export function maskPhone(e164: string): string {
  if (e164.length < 7) return e164;
  const visibleEnd = e164.slice(-3);
  const start = e164.startsWith('+91') ? `+91 ${e164.slice(3, 5)}` : e164.slice(0, 4);
  return `${start}•••••${visibleEnd}`;
}

/** Today's calendar date ("YYYY-MM-DD") in the given time zone (India by default). */
export function todayISO(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Adds days to a "YYYY-MM-DD" date and returns a "YYYY-MM-DD" date. */
export function addDaysISO(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 -> "A", 25 -> "Z", 26 -> "AA" */
export function bedCodeForIndex(index: number): string {
  let n = index;
  let code = '';
  do {
    code = String.fromCharCode(65 + (n % 26)) + code;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return code;
}

/** Room numbers for a range, e.g. (201, 205) -> ["201", ..., "205"]. */
export function roomNumberRange(from: number, to: number, prefix = ''): string[] {
  const out: string[] = [];
  for (let n = from; n <= to; n++) out.push(`${prefix}${n}`);
  return out;
}
