import { describe, expect, it } from 'vitest';
import { dayVerdict } from './day-verdict';
import type { ViewStatus } from './view-types';

const words = {
  t: (key: string, vars?: Record<string, unknown>) =>
    vars === undefined ? key : `${key} ${String(vars.time)}`,
  status: (status: string) => status,
} as unknown as Parameters<typeof dayVerdict>[1];
const say = (
  status: ViewStatus,
  figures: { lateMinutes?: number; earlyLeave?: number; shortfall?: number; expected?: null } = {},
  live = false,
) =>
  dayVerdict(
    {
      status,
      lateMinutes: null,
      completedShift: false,
      earlyLeave: null,
      shortfall: null,
      expected: { start: 540, end: 1020 },
      ...figures,
    },
    words,
    live,
  );

describe('what a day of the record says', () => {
  it('is on time when nothing went wrong, and while somebody is still at work', () => {
    expect(say('present')).toEqual({ text: 'onTime', colour: 'onTime' });
    expect(say('incomplete', {}, true)).toEqual({ text: 'onTime', colour: 'onTime' });
  });
  it('says they came where there were no hours to be on time for', () => {
    expect(say('present', { expected: null })).toEqual({ text: 'present', colour: 'onTime' });
  });
  it('says everything that did go wrong, late first', () => {
    expect(say('lateAndEarly', { lateMinutes: 39, earlyLeave: 20 })).toEqual({
      text: 'lateBy 0:39 · earlyBy 0:20',
      colour: 'late',
    });
    expect(say('incomplete', { lateMinutes: 39 })).toEqual({
      text: 'lateBy 0:39 · noCheckOut',
      colour: 'late',
    });
    // Came, whether or not they checked out.
    expect(say('incomplete')).toEqual({ text: 'onTime · noCheckOut', colour: 'onTime' });
    expect(say('incomplete', { expected: null }).text).toBe('present · noCheckOut');
  });
  it('does not hide hours that came out short', () => {
    expect(say('present', { shortfall: 15 }).text).toBe('shortBy 0:15');
  });
  it('names a day nobody came by its state', () => {
    expect(say('absent')).toEqual({ text: 'absent', colour: 'absent' });
    expect(say('dayOff').colour).toBe('offDay');
  });
});
