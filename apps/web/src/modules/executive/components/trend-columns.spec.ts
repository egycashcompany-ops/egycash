import { describe, expect, it } from 'vitest';
import { trendColumns } from './ShipmentTrendChart';

const day = (name: string, cairo: number, none = 0) => ({
  day: name,
  byBranch: [
    { branchId: 'cairo', value: cairo },
    { branchId: null, value: none },
  ],
});

describe('trendColumns', () => {
  const days = [
    day('2026-12-20', 5, 1),
    day('2026-12-21', 9),
    day('2026-12-22', 2),
    day('2026-12-23', 4),
  ];

  it('adds every branch up, those with no branch included, and one branch alone when chosen', () => {
    expect(trendColumns(days, '').map((c) => c.value)).toEqual([6, 9, 2, 4]);
    expect(trendColumns(days, 'cairo').map((c) => c.value)).toEqual([5, 9, 2, 4]);
  });

  it('writes out the highest, the lowest and today only', () => {
    expect(trendColumns(days, '').map((c) => c.labelled)).toEqual([false, true, true, true]);
  });
});
