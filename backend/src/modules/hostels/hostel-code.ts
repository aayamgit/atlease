import { Hostel } from '../../models/property';

/** Words that say what kind of place it is, not which one: left out of the code. */
const GENERIC_WORDS = new Set([
  'HOSTEL', 'HOSTELS', 'PG', 'PGS', 'BOYS', 'GIRLS', 'LADIES', 'GENTS', 'MENS', 'WOMENS', 'THE', 'AND', 'OF',
  'HOME', 'HOMES', 'STAY', 'STAYS', 'RESIDENCY', 'RESIDENCE', 'LIVING', 'COLIVING', 'CO', 'HOUSE',
]);
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

/**
 * A four-letter code from a hostel's name: the first letter, then the next consonants ("H" is
 * skipped, it is mostly silent in transliterated names). "Aashiyana Hostel" -> "ASYN",
 * "Sunrise Boys Hostel" -> "SNRS". Short names are filled with their vowels, then "X".
 */
export function hostelCodeFromName(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const meaningful = words.filter((w) => !GENERIC_WORDS.has(w));
  const letters = (meaningful.length > 0 ? meaningful : words).join('');
  if (!letters) return 'HSTL';

  const code = [letters[0] as string];
  for (const ch of letters.slice(1)) {
    if (code.length === 4) break;
    if (VOWELS.has(ch) || ch === 'H' || ch === code[code.length - 1]) continue;
    code.push(ch);
  }
  for (const ch of letters.slice(1)) {
    if (code.length === 4) break;
    if (VOWELS.has(ch)) code.push(ch);
  }
  while (code.length < 4) code.push('X');
  return code.join('');
}

/**
 * The name's code, or the nearest free one ("ASYN" -> "ASY2", "ASY3", ... "ASYA", ...).
 * Codes are kept unique across all of Atlease, because people's IDs start with them.
 */
export async function freeHostelCode(name: string): Promise<string> {
  const base = hostelCodeFromName(name);
  const stem = base.slice(0, 3);
  const candidates = [base, ...'23456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `${stem}${c}`)];
  const taken = new Set(
    (await Hostel.find({ code: { $in: candidates } }).select('code').lean()).map((h) => h.code),
  );
  const free = candidates.find((c) => !taken.has(c));
  if (free) return free;
  // All 35 taken: fall back to a longer code, still letters and digits only.
  for (let n = 10; n < 1000; n += 1) {
    const candidate = `${stem}${n}`;
    if (!(await Hostel.exists({ code: candidate }))) return candidate;
  }
  return `${stem}${Date.now() % 1_000_000}`;
}
