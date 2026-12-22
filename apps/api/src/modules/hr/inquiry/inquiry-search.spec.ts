// What the one search box means. Every number is synthetic.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { applicantSearch, employeeSearch, parseSearch, pastSearch } from './inquiry-search';

const finds = (raw: string, name: string): boolean =>
  parseSearch(raw)?.names.every((word) => word.test(name)) ?? false;

describe('a name', () => {
  it('matches word by word, whatever way the letters were typed', () => {
    expect(finds('أحمد حسن', 'احمد محمد حسن')).toBe(true);
    expect(finds('احمد على', 'احمد محمد حسن')).toBe(false);
  });

  it('is taken as text, never as a pattern', () => {
    expect(finds('.*', 'احمد')).toBe(false);
    expect(() => parseSearch('((')).not.toThrow();
  });
});

describe('a number', () => {
  it('is read in Arabic digits, and with the country code, as the local number', () => {
    for (const typed of ['01000000123', '٠١٠٠٠٠٠٠١٢٣', '+20 100 000 0123', '00201000000123']) {
      expect(parseSearch(typed)?.phone?.source).toBe('01000000123');
    }
  });

  it('searches phones from four digits', () => {
    expect(parseSearch('012')?.phone).toBeNull();
    expect(parseSearch('0123')?.phone).not.toBeNull();
  });

  it('searches the national ID only when all fourteen digits are given', () => {
    const whole = '0'.repeat(14);
    expect(parseSearch(whole)?.nationalId).toBe(whole);
    expect(parseSearch(whole.slice(1))?.nationalId).toBeNull();
    expect(JSON.stringify(applicantSearch(whole.slice(1)))).not.toContain('nationalId');
  });

  it('finds nobody in the old sheets, which hold no numbers', () => {
    expect(pastSearch('0123')).toEqual({ _id: { $in: [] } });
  });
});

describe('the filters', () => {
  it('are open when nothing is typed', () => {
    expect(applicantSearch('  ')).toEqual({});
    expect(employeeSearch(undefined, [])).toEqual({});
    expect(pastSearch('')).toEqual({});
  });

  it('find an employee by the application they came from', () => {
    const id = new Types.ObjectId();
    expect(employeeSearch('0123', [id]).$or).toContainEqual({ applicantId: { $in: [id] } });
    expect(JSON.stringify(employeeSearch('0123', []))).not.toContain('applicantId');
  });
});
