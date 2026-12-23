import { describe, expect, it } from 'vitest';
import {
  COMPANY_DEPARTMENTS,
  COMPANY_FIGURE_KEYS,
  companyFigure,
  companyFiguresOf,
  figureLevel,
  figureRate,
  isGuardedFigure,
} from './company-figures.js';

describe('the figures', () => {
  it('files every figure under one department, and no department is empty', () => {
    const filed = COMPANY_DEPARTMENTS.flatMap((department) => companyFiguresOf(department));
    expect([...filed].sort()).toEqual([...COMPANY_FIGURE_KEYS].sort());
    for (const department of COMPANY_DEPARTMENTS) {
      expect(companyFiguresOf(department).length, department).toBeGreaterThan(0);
    }
  });

  it('guards exactly what the vaults hold', () => {
    expect(COMPANY_FIGURE_KEYS.filter(isGuardedFigure)).toEqual([
      'vaultHeld',
      'goldHeld',
      'goldReceived',
      'goldDelivered',
    ]);
  });

  it('never sets a critical limit softer than its warning', () => {
    for (const key of COMPANY_FIGURE_KEYS) {
      const { alert } = companyFigure(key);
      if (alert === undefined || alert.critical === null) continue;
      if (alert.when === 'below') expect(alert.critical, key).toBeLessThan(alert.warn);
      else expect(alert.critical, key).toBeGreaterThan(alert.warn);
    }
  });
});

describe('figureRate', () => {
  it('is a whole percentage, and nothing at all while there is nothing to be a share of', () => {
    expect(figureRate({ value: 2, of: 3 })).toBe(67);
    expect(figureRate({ value: 0, of: 0 })).toBeNull();
    expect(figureRate({ value: 4, of: null })).toBeNull();
  });
});

describe('figureLevel', () => {
  it('reads a rate against its two limits', () => {
    const level = (value: number) => figureLevel('shipmentsDelivered', { value, of: 100 }, null);
    expect([level(70), level(69), level(60), level(59)]).toEqual([
      'ok',
      'warn',
      'warn',
      'critical',
    ]);
  });

  it('reads a count from its limit up', () => {
    const level = (value: number) => figureLevel('itTicketsOpen', { value, of: null }, null);
    expect([level(5), level(6)]).toEqual(['ok', 'warn']);
  });

  it('says nothing of a figure with no limits, or with nothing to judge', () => {
    expect(figureLevel('employees', { value: 0, of: null }, null)).toBeNull();
    expect(figureLevel('attendance', { value: 0, of: 0 }, null)).toBeNull();
  });

  it('does not judge a day that is still being worked', () => {
    const early = { value: 1, of: 20 };
    expect(figureLevel('shipmentsDelivered', early, 9)).toBeNull();
    expect(figureLevel('shipmentsDelivered', early, 16)).toBe('critical');
    expect(figureLevel('attendance', early, 11)).toBe('critical');
    // What stands whatever the hour is judged at any hour.
    expect(figureLevel('vehiclesAvailable', early, 7)).toBe('critical');
  });
});
