import { describe, expect, it } from 'vitest';
import { dayVerdict } from './day-verdict';
import { shiftDone } from './stamps';

const words = {
  t: (key: string, vars?: Record<string, unknown>) => [key, ...Object.values(vars ?? {})].join(' '),
  status: (key: string) => key,
} as unknown as Parameters<typeof dayVerdict>[1];
/** In at 9:20 for a day of nine to five, and out at 5:20. */
const day = {
  status: 'late' as const,
  lateMinutes: 20,
  completedShift: true,
  outAt: 17 * 60 + 20,
  expected: { start: 9 * 60, end: 17 * 60 },
  earlyLeave: 0,
  shortfall: 0,
};

describe('somebody late who completed the shift', () => {
  it('is said to have, with when they left and when they were due to', () => {
    expect(dayVerdict(day, words, false)).toEqual({ text: 'lateDoneBy 0:20', colour: 'lateDone' });
    expect(shiftDone(day, words)).toMatch(/^shiftDone 5:20\D+5:00/);
  });
  it('is simply late when the hours were not completed', () => {
    const left = { ...day, completedShift: false, outAt: 17 * 60 };
    expect(dayVerdict(left, words, false)).toEqual({ text: 'lateBy 0:20', colour: 'late' });
    expect(shiftDone(left, words)).toBeNull();
  });
  it('is said of nobody who came on time', () => {
    expect(shiftDone({ ...day, lateMinutes: 0 }, words)).toBeNull();
  });
});
