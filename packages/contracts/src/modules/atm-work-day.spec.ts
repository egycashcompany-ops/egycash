// «يوم العمل» pinned: 06:00 Cairo to 06:00 the next morning (owner, 2026-12-09), on ordinary days
// in both offsets and on the two DST change days (2026: Friday 24 April, clock 00:00 → 01:00;
// Thursday 29 October, clock 24:00 → 23:00).
import { describe, expect, it } from 'vitest';
import { cairoWallClockInstant } from '../common/cairo-date.js';
import {
  ATM_WORK_DAY_START_HOUR,
  atmCurrentWorkDayStart,
  atmWorkDayOf,
  atmWorkDayStart,
  isPastAtmWorkDay,
} from './atm-work-day.js';

const at = (iso: string): Date => new Date(iso);

describe('cairoWallClockInstant', () => {
  it('names the instant of a Cairo wall-clock hour in winter (UTC+2) and summer (UTC+3)', () => {
    expect(cairoWallClockInstant('2026-12-09', 6).toISOString()).toBe('2026-12-09T04:00:00.000Z');
    expect(cairoWallClockInstant('2026-07-01', 6).toISOString()).toBe('2026-07-01T03:00:00.000Z');
    expect(cairoWallClockInstant('2026-12-09', 0).toISOString()).toBe('2026-12-08T22:00:00.000Z');
  });

  it('lands on the named wall clock on both DST change days', () => {
    // 24 April: the day starts at 01:00 (UTC+3 from then on).
    expect(cairoWallClockInstant('2026-04-24', 6).toISOString()).toBe('2026-04-24T03:00:00.000Z');
    // 29 October: still UTC+3 until 24:00.
    expect(cairoWallClockInstant('2026-10-29', 6).toISOString()).toBe('2026-10-29T03:00:00.000Z');
    // 30 October: UTC+2.
    expect(cairoWallClockInstant('2026-10-30', 6).toISOString()).toBe('2026-10-30T04:00:00.000Z');
  });

  it('refuses an hour that is not a whole hour of the day, and a date that is not real', () => {
    expect(() => cairoWallClockInstant('2026-12-09', 24)).toThrow(RangeError);
    expect(() => cairoWallClockInstant('2026-12-09', -1)).toThrow(RangeError);
    expect(() => cairoWallClockInstant('2026-12-09', 6.5)).toThrow(RangeError);
    expect(() => cairoWallClockInstant('2026-02-30', 6)).toThrow(RangeError);
  });
});

describe('atmWorkDayOf — the work day runs 06:00 → 06:00 Cairo', () => {
  it('starts at 06:00', () => {
    expect(ATM_WORK_DAY_START_HOUR).toBe(6);
    expect(atmWorkDayStart('2026-12-09').toISOString()).toBe('2026-12-09T04:00:00.000Z');
  });

  it('puts the hours before 06:00 on the previous day (winter)', () => {
    // 2026-12-09 05:59:59.999 Cairo = 03:59:59.999Z
    expect(atmWorkDayOf(at('2026-12-09T03:59:59.999Z'))).toBe('2026-12-08');
    expect(atmWorkDayOf(at('2026-12-09T04:00:00.000Z'))).toBe('2026-12-09');
    // 00:30 Cairo on the 9th is the night shift of the 8th.
    expect(atmWorkDayOf(at('2026-12-08T22:30:00.000Z'))).toBe('2026-12-08');
    // 23:59 Cairo on the 9th is still the 9th.
    expect(atmWorkDayOf(at('2026-12-09T21:59:00.000Z'))).toBe('2026-12-09');
  });

  it('does the same in summer (UTC+3)', () => {
    expect(atmWorkDayOf(at('2026-07-01T02:59:59.999Z'))).toBe('2026-06-30');
    expect(atmWorkDayOf(at('2026-07-01T03:00:00.000Z'))).toBe('2026-07-01');
  });

  it('holds on the DST change days', () => {
    expect(atmWorkDayOf(at('2026-04-24T02:59:59.999Z'))).toBe('2026-04-23');
    expect(atmWorkDayOf(at('2026-04-24T03:00:00.000Z'))).toBe('2026-04-24');
    // 30 October 05:00 Cairo (UTC+2) = 03:00Z: still the night of the 29th.
    expect(atmWorkDayOf(at('2026-10-30T03:00:00.000Z'))).toBe('2026-10-29');
    expect(atmWorkDayOf(at('2026-10-30T04:00:00.000Z'))).toBe('2026-10-30');
  });
});

describe('isPastAtmWorkDay — what an open board no longer shows', () => {
  const now = at('2026-12-09T10:00:00.000Z'); // 12:00 Cairo on the 9th

  it('keeps today from 06:00, and drops everything before', () => {
    expect(atmCurrentWorkDayStart(now).toISOString()).toBe('2026-12-09T04:00:00.000Z');
    expect(isPastAtmWorkDay(at('2026-12-09T04:00:00.000Z'), now)).toBe(false);
    expect(isPastAtmWorkDay(at('2026-12-09T03:59:59.999Z'), now)).toBe(true);
    expect(isPastAtmWorkDay(at('2026-12-01T08:00:00.000Z'), now)).toBe(true);
  });

  it('keeps last night’s work on the board until 06:00, then drops it', () => {
    const opened = at('2026-12-08T18:00:00.000Z'); // 20:00 Cairo on the 8th
    expect(isPastAtmWorkDay(opened, at('2026-12-09T00:30:00.000Z'))).toBe(false); // 02:30 Cairo
    expect(isPastAtmWorkDay(opened, at('2026-12-09T03:59:00.000Z'))).toBe(false); // 05:59 Cairo
    expect(isPastAtmWorkDay(opened, at('2026-12-09T04:00:00.000Z'))).toBe(true); // 06:00 Cairo
  });

  it('never drops a future-dated operation', () => {
    expect(isPastAtmWorkDay(at('2026-12-10T04:00:00.000Z'), now)).toBe(false);
  });
});
