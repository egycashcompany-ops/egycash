// When an ATM crew plan goes out (docs/12-planning/atm-crew-board.md §25): the branch's Cairo clock.
import { describe, expect, it } from 'vitest';
import {
  ATM_CREW_RELEASE_NONE,
  AtmCrewReleaseSettingSchema,
  SetAtmCrewReleaseSchema,
  atmCrewReleaseAt,
} from './atm-crew-release.js';

const BRANCH = '65b0000000000000000000ff';

describe('atmCrewReleaseAt', () => {
  it.each([
    // Winter in Cairo is UTC+2, summer UTC+3.
    ['the evening before', '20:30', true, '2026-12-24', '2026-12-23T18:30:00.000Z'],
    ['the day itself', '05:05', false, '2026-12-24', '2026-12-24T03:05:00.000Z'],
    ['summer time', '20:30', true, '2026-07-02', '2026-07-01T17:30:00.000Z'],
    ['across a new year', '23:59', true, '2027-01-01', '2026-12-31T21:59:00.000Z'],
    // The clock goes forward on the last Friday of April: 20:00 on Thursday the 23rd is still +2.
    ['the night the clock moves', '20:00', true, '2026-04-24', '2026-04-23T18:00:00.000Z'],
    ['the day it moved', '08:00', false, '2026-04-24', '2026-04-24T05:00:00.000Z'],
  ])('%s', (_what, time, dayBefore, date, at) => {
    expect(atmCrewReleaseAt({ time, dayBefore }, date)?.toISOString()).toBe(at);
  });

  it('is never due while no time is chosen', () => {
    expect(atmCrewReleaseAt(ATM_CREW_RELEASE_NONE, '2026-12-24')).toBeNull();
  });
});

describe('the time on the wire', () => {
  it.each(['24:00', '8:00', '20:60', '', '20:00:00', 'evening'])('refuses %j', (time) => {
    expect(AtmCrewReleaseSettingSchema.safeParse({ time, dayBefore: true }).success).toBe(false);
  });
  it('takes a branch, a time or none, and nothing else', () => {
    const body = { branchId: BRANCH, time: '20:00', dayBefore: true };
    expect(SetAtmCrewReleaseSchema.parse(body)).toEqual(body);
    expect(SetAtmCrewReleaseSchema.parse({ ...body, time: null }).time).toBeNull();
    expect(SetAtmCrewReleaseSchema.safeParse({ ...body, date: '2026-12-24' }).success).toBe(false);
    expect(SetAtmCrewReleaseSchema.safeParse({ time: '20:00', dayBefore: true }).success).toBe(
      false,
    );
  });
});
