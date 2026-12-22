import { describe, expect, it } from 'vitest';
import { dealt, order } from './inquiry-mix';

describe('the mixed list', () => {
  it('deals a row from each group in turn, and goes on with those that still have some', () => {
    expect(order([4, 1, 2], 0, 100)).toEqual([0, 1, 2, 0, 2, 0, 0]);
  });

  it('puts the same row in the same place however it is paged', () => {
    const counts = [23, 0, 5, 9];
    const whole = order(counts, 0, 37);
    for (const size of [1, 4, 7, 24]) {
      const paged: number[] = [];
      for (let at = 0; at < 37; at += size) paged.push(...order(counts, at, at + size));
      expect(paged).toEqual(whole);
    }
    expect(whole).toHaveLength(37);
  });

  it('never takes more than a group holds', () => {
    expect(dealt([3, 1], 99)).toEqual([3, 1]);
    expect(dealt([], 5)).toEqual([]);
  });
});
