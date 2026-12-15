// The register search pattern, pinned where it now lives: a shared rule two modules match on, so a
// change to it changes what IT's custody register and Security's weapon register both find.
import { describe, expect, it } from 'vitest';
import { registerSearchPattern } from './register-search';

describe('registerSearchPattern', () => {
  it('is null when nothing is left to match', () => {
    expect(registerSearchPattern('')).toBeNull();
    expect(registerSearchPattern('   ')).toBeNull();
    // Direction marks alone are not a search: a reader who pasted an empty RTL run typed nothing.
    expect(registerSearchPattern('‏‎')).toBeNull();
  });

  it('matches a digit in every set it may be typed in, both ways', () => {
    // ASCII typed, Arabic-Indic stored.
    expect(registerSearchPattern('24')?.test('شاشة ٢٤ بوصة')).toBe(true);
    // Arabic-Indic typed, ASCII stored.
    expect(registerSearchPattern('٢٤')?.test('شاشة 24 بوصة')).toBe(true);
    // Extended Arabic-Indic typed.
    expect(registerSearchPattern('۲۴')?.test('شاشة 24 بوصة')).toBe(true);
    // And it is still a digit, not a wildcard: 24 does not find 25.
    expect(registerSearchPattern('24')?.test('شاشة ٢٥ بوصة')).toBe(false);
  });

  it('takes everything else literally and ignores letter case', () => {
    expect(registerSearchPattern('a.b')?.test('axb')).toBe(false);
    expect(registerSearchPattern('a.b')?.test('a.b')).toBe(true);
    expect(registerSearchPattern('dell')?.test('DELL Latitude')).toBe(true);
  });

  it('builds a pattern from a bracket, a star or a dot and finds only that character', () => {
    // As a pattern, «(», «[» and «*» made mongod refuse the query (500), and «.*» matched every
    // row. «المواقف الأمنية» and both gate logs now read their search through this rule (DB review
    // 2026-12).
    expect(registerSearchPattern('(')?.test('a(b')).toBe(true);
    expect(registerSearchPattern('(')?.test('ab')).toBe(false);
    expect(registerSearchPattern('[')?.test('a[b')).toBe(true);
    expect(registerSearchPattern('[')?.test('ab')).toBe(false);
    expect(registerSearchPattern('*')?.test('a*b')).toBe(true);
    expect(registerSearchPattern('*')?.test('ab')).toBe(false);
    expect(registerSearchPattern('.*')?.test('anything')).toBe(false);
    expect(registerSearchPattern('.*')?.test('a.*b')).toBe(true);
    expect(registerSearchPattern('Mall (East)')?.test('Mall East')).toBe(false);
    expect(registerSearchPattern('Mall (East)')?.test('ATM Mall (East)')).toBe(true);
  });

  it('matches an employee code typed with its leading zeros', () => {
    // What Security's weapon register keys on — the code a guard is known by outside the system.
    expect(registerSearchPattern('9910026')?.test('9910026')).toBe(true);
    expect(registerSearchPattern('9910026')?.test('٩٩١٠٠٢٦')).toBe(true);
  });
});
