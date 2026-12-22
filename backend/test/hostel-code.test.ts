import { describe, expect, it } from 'vitest';
import { hostelCodeFromName } from '../src/modules/hostels/hostel-code';

describe('hostel codes', () => {
  it.each([
    ['Aashiyana Hostel', 'ASYN'],
    ['Sunrise Boys Hostel', 'SNRS'],
    ['Aayam Boys Hostel', 'AYMA'],
    ['Shree Krishna PG', 'SRKR'],
    ['PG', 'PGXX'],
    ['Om', 'OMXX'],
    ['आयम हॉस्टल', 'HSTL'],
  ])('%s -> %s', (name, code) => {
    expect(hostelCodeFromName(name)).toBe(code);
  });

  it('always gives four letters or digits', () => {
    for (const name of ['A', 'Hostel', '123 Residency', 'Zeal Girls PG', 'The Nest']) {
      expect(hostelCodeFromName(name)).toMatch(/^[A-Z0-9]{4}$/);
    }
  });
});
