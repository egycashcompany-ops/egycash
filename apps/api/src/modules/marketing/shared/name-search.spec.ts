import { describe, expect, it } from 'vitest';
import { foldName } from '@ecms/contracts';
import { searchClause, searchMatcher } from './name-search';

describe('a search of the module’s registers', () => {
  it('looks for what was typed in each path, and folded in the folded name', () => {
    const clause = searchClause('أكتوبر', foldName, ['name.ar', 'code']);
    expect(clause?.map((entry) => Object.keys(entry)[0])).toEqual(['name.ar', 'code', 'nameKey']);
    expect(clause?.[2]?.nameKey?.test('السادسمناكتوبر')).toBe(true);
  });

  it('asks nothing when nothing is typed', () => {
    expect(searchClause(undefined, foldName, ['code'])).toBeNull();
    expect(searchClause('  ', foldName, ['code'])).toBeNull();
    expect(searchMatcher(' ')([null])).toBe(true);
  });

  it('finds a row read whole by any of its texts, however it is spelled or numbered', () => {
    const matches = searchMatcher('اكتوبر ٢');
    expect(matches(['فرع أكتوبر 2', '014', null])).toBe(false);
    expect(searchMatcher('اكتوبر')(['فرع أكتوبر 2', '014', null])).toBe(true);
    expect(searchMatcher('٠١٤')(['فرع أكتوبر 2', '014', null])).toBe(true);
    expect(searchMatcher('المعادي')(['فرع أكتوبر 2', '014', null])).toBe(false);
  });
});
