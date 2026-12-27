import { normalizePhone } from '@atlease/shared';

export type Recipient = { phone: string; params: string[]; linkParam?: string };
export type Problem = { line: number; text: string; why: string };

/** One line of a CSV file ("a","b"), or of cells copied from Excel (split by tabs). */
function cells(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') cell += line[++i];
      else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

/**
 * Reads the list, one person per line: number, then a value for each variable, then the end of the
 * button link. A value left out is taken from `common`. A number that comes twice is used once.
 */
export function readRecipients(text: string, common: { params: string[]; linkParam: string | null }) {
  const people: Recipient[] = [];
  const problems: Problem[] = [];
  const seen = new Set<string>();
  let repeated = 0;
  const most = 1 + common.params.length + (common.linkParam === null ? 0 : 1);

  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const row = cells(line);
    while (row.length > 1 && !row.at(-1)) row.pop();
    const first = row[0] ?? '';
    // A heading such as "Mobile, Name".
    if (people.length === 0 && problems.length === 0 && !/\d/.test(first)) return;
    const bad = (why: string) => problems.push({ line: i + 1, text: line.trim().slice(0, 80), why });

    const phone = normalizePhone(first);
    if (!phone) return bad('Not a valid mobile number');
    if (row.length > most) return bad(`Too many values (${row.length - 1}, this template takes ${most - 1}). Put a value with a comma in quotes: "6,000"`);
    const params = common.params.map((c, j) => (row[j + 1] || c).replace(/\s+/g, ' ').trim());
    const missing = params.findIndex((p) => !p);
    if (missing >= 0) return bad(`No value for {{${missing + 1}}}`);
    const linkParam = common.linkParam === null ? undefined : row[common.params.length + 1] || common.linkParam;
    if (linkParam === '') return bad('No end for the button link');
    if (seen.has(phone)) {
      repeated++;
      return;
    }
    seen.add(phone);
    people.push({ phone, params, linkParam });
  });
  return { people, problems, repeated };
}
