import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Seam from './index';

const window = { from: '2026-12-23', to: '2026-12-23', now: new Date('2026-12-23T10:00:00Z') };

vi.mock('../../infrastructure/logging/logger', () => ({ logger: { error: vi.fn() } }));

describe('the company figures’ seam', () => {
  // The registry lives as long as the process: a fresh module per case.
  let seam: typeof Seam;
  beforeEach(async () => {
    vi.resetModules();
    seam = await import('./index');
  });

  it('adds the branches up into the company, the unplaced included', () => {
    const reading = seam.branchReading('shipmentsDelivered', [
      { branchId: 'a', value: 2, of: 3 },
      { branchId: null, value: 0, of: 1 },
    ]);
    expect(reading.total).toEqual({ value: 2, of: 4 });
    expect(seam.branchCounts('accidents', [{ id: 'a', count: 5 }]).total).toEqual({
      value: 5,
      of: null,
    });
  });

  it('asks only the groups whose figures are wanted', async () => {
    const it_ = vi.fn(() => Promise.resolve([seam.companyReading('itTicketsOpen', 4)]));
    const gold = vi.fn(() => Promise.resolve([seam.companyReading('goldBars', 9)]));
    seam.registerCompanyFigures({ moduleId: 'it', keys: ['itTicketsOpen'], read: it_ });
    seam.registerCompanyFigures({ moduleId: 'gold', keys: ['goldBars'], read: gold });
    const { readings, unavailable } = await seam.collectCompanyFigures(window, ['itTicketsOpen']);
    expect(readings.get('itTicketsOpen')?.total.value).toBe(4);
    expect(unavailable).toEqual([]);
    expect(gold).not.toHaveBeenCalled();
  });

  it('says a failed group’s figures are unavailable, never zero, and keeps the others', async () => {
    seam.registerCompanyFigures({
      moduleId: 'it',
      keys: ['itTicketsOpen'],
      read: () => Promise.reject(new Error('down')),
    });
    seam.registerCompanyFigures({
      moduleId: 'gold',
      keys: ['goldBars'],
      read: () => Promise.resolve([seam.companyReading('goldBars', 9)]),
    });
    const { readings, unavailable } = await seam.collectCompanyFigures(window, [
      'itTicketsOpen',
      'goldBars',
      'accidents',
    ]);
    expect([...readings.keys()]).toEqual(['goldBars']);
    expect(unavailable).toEqual(['itTicketsOpen', 'accidents']);
  });

  it('refuses a figure two modules claim', () => {
    const read = () => Promise.resolve([]);
    seam.registerCompanyFigures({ moduleId: 'it', keys: ['itTicketsOpen'], read });
    expect(() =>
      seam.registerCompanyFigures({ moduleId: 'gold', keys: ['itTicketsOpen'], read }),
    ).toThrow(/registered twice/);
  });

  it('answers null for a series that failed or that nobody registered', async () => {
    expect(await seam.collectCompanyFigureSeries('accidents', window)).toBeNull();
    seam.registerCompanyFigureSeries('accidents', () => Promise.reject(new Error('down')));
    expect(await seam.collectCompanyFigureSeries('accidents', window)).toBeNull();
  });
});
