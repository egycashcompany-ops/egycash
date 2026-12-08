// «إضافي السائقين» — the day, and the period the list and the summary take, pinned in CAIRO days.
//
// The service stores and counts the Cairo calendar day a value names (`cairoCalendarDate`), so the
// schema reduces both ends to that day before its rules run: the end not before the start, and the
// summary's cap of `FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS`, are counted in the days the service sums
// over — never in the hours between two raw instants.
import { describe, expect, it } from 'vitest';
import { cairoCalendarDate, cairoYmd } from '../common/cairo-date.js';
import {
  CreateFleetDriverExtraSchema,
  FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS,
  FleetDriverExtraSummaryQuerySchema,
  ListFleetDriverExtrasQuerySchema,
  UpdateFleetDriverExtraSchema,
  isFleetDriverExtraYmd,
} from './fleet-driver-extras.js';

const DRIVER = '64b1f0dddddddddddddddd21';
const DUTY = '64b1f0cccccccccccccccc21';

const summary = (from: unknown, to: unknown) =>
  FleetDriverExtraSummaryQuerySchema.safeParse({ from, to });

/** The Cairo calendar day a parsed end names, `YYYY-MM-DD`. */
const dayOf = (value: Date): string => value.toISOString().slice(0, 10);

describe('the day: the Cairo calendar day it names, at UTC midnight', () => {
  it('keeps a typed day as it is — UTC midnight is 02:00 or 03:00 the same day in Cairo', () => {
    const parsed = CreateFleetDriverExtraSchema.parse({
      employeeId: DRIVER,
      date: '2026-12-08',
      dutyId: DUTY,
    });
    expect(parsed.date.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    // Summer time too: 00:00 UTC on a July day is 03:00 that day in Cairo.
    const july = UpdateFleetDriverExtraSchema.parse({ date: '2027-07-15', version: 0 });
    expect(july.date?.toISOString()).toBe('2027-07-15T00:00:00.000Z');
  });

  it('reads an instant with a time as the day it is in Cairo', () => {
    // 21:30 UTC on 8 December is 23:30 that day in Cairo (winter, +2) …
    const late = UpdateFleetDriverExtraSchema.parse({
      date: '2026-12-08T21:30:00.000Z',
      version: 0,
    });
    expect(late.date?.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    // … and 22:30 UTC is 00:30 on the 9th.
    const past = UpdateFleetDriverExtraSchema.parse({
      date: '2026-12-08T22:30:00.000Z',
      version: 0,
    });
    expect(past.date?.toISOString()).toBe('2026-12-09T00:00:00.000Z');
  });

  it('is idempotent — the service’s `cairoDay` on what the schema hands it changes nothing', () => {
    for (const raw of [
      '2026-12-08',
      '2026-12-08T21:30:00.000Z',
      '2026-12-08T22:30:00.000Z',
      '2027-04-30T00:00:00.000Z',
      '2027-10-29T00:00:00.000Z',
    ]) {
      const once = UpdateFleetDriverExtraSchema.parse({ date: raw, version: 0 }).date as Date;
      expect(cairoCalendarDate(once).toISOString(), raw).toBe(once.toISOString());
      expect(UpdateFleetDriverExtraSchema.parse({ date: once, version: 0 }).date).toEqual(once);
    }
  });

  it('still refuses null, 0 and true — never the epoch — and a year past four digits', () => {
    for (const date of [null, 0, true, 'yesterday', '', '12026-01-01']) {
      expect(
        CreateFleetDriverExtraSchema.safeParse({ employeeId: DRIVER, date, dutyId: DUTY }).success,
        JSON.stringify(date),
      ).toBe(false);
      expect(
        UpdateFleetDriverExtraSchema.safeParse({ date, version: 0 }).success,
        JSON.stringify(date),
      ).toBe(false);
    }
    expect(summary(null, '2026-12-08').success).toBe(false);
    expect(summary('2026-12-08', 0).success).toBe(false);
    expect(summary(true, '2026-12-08').success).toBe(false);
  });
});

describe('the day: only what is written as one', () => {
  const takes = (date: unknown): boolean =>
    CreateFleetDriverExtraSchema.safeParse({ employeeId: DRIVER, date, dutyId: DUTY }).success &&
    UpdateFleetDriverExtraSchema.safeParse({ date, version: 0 }).success;

  it('refuses a text `new Date()` would only guess at, rather than book another day (400)', () => {
    for (const date of [
      // Rolled into March by `new Date()` — the 2nd and the 3rd.
      '2027-02-30',
      '2027-02-31',
      '2027-02-30T10:00:00.000Z',
      // Read as 2001-01-01, 2027-01-01 and 2027-12-31.
      '1',
      '2027',
      '12/31/2027',
      // No zone: read in the server's own, whichever that is.
      '2027-03-01T10:00',
      '2027-03-01T10:00:00',
      '2027-03-01 10:00:00Z',
      '2027-3-1',
    ]) {
      expect(takes(date), date).toBe(false);
      expect(summary(date, '2027-12-31').success, date).toBe(false);
      expect(ListFleetDriverExtrasQuerySchema.safeParse({ to: date }).success, date).toBe(false);
    }
  });

  it('says why, on the field itself', () => {
    const refused = CreateFleetDriverExtraSchema.safeParse({
      employeeId: DRIVER,
      date: '2027-02-30',
      dutyId: DUTY,
    });
    expect(refused.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['date', 'a calendar day, YYYY-MM-DD'],
    ]);
  });

  it('takes a day, and a full ISO instant with its zone', () => {
    for (const date of [
      '2027-03-01',
      '2027-03-01T10:00Z',
      '2027-03-01T10:00:00Z',
      '2027-03-01T10:00:00.123Z',
      '2027-03-01T10:00:00+02:00',
      '2027-03-01T23:30:00-05:00',
      new Date('2027-03-01T10:00:00.000Z'),
    ]) {
      expect(takes(date), String(date)).toBe(true);
    }
  });

  it('`isFleetDriverExtraYmd` takes exactly the `YYYY-MM-DD` the schema takes', () => {
    const cases: [string, boolean][] = [
      ['1000-01-01', true],
      ['2026-12-08', true],
      ['9998-12-31', true],
      // `isYmd` passes these three; the server does not.
      ['0202-12-08', false],
      ['0999-12-31', false],
      ['9999-12-31', false],
      ['2027-02-30', false],
      ['0099-01-01', false],
      ['', false],
    ];
    for (const [ymd, ok] of cases) {
      expect(isFleetDriverExtraYmd(ymd), ymd).toBe(ok);
      expect(ListFleetDriverExtrasQuerySchema.safeParse({ from: ymd }).success, ymd).toBe(ok);
    }
  });
});

describe('the period, counted in Cairo days', () => {
  it('takes two instants of the SAME Cairo day, the later one first, as a one-day period', () => {
    // 21:30 UTC on the 8th is 23:30 on the 8th in Cairo; 22:30 UTC on the 7th is 00:30 on the 8th.
    // As instants the period ends before it starts; as days it is the 8th alone.
    const from = '2026-12-08T21:30:00.000Z';
    const to = '2026-12-07T22:30:00.000Z';
    expect(new Date(to).getTime()).toBeLessThan(new Date(from).getTime());
    expect(cairoYmd(new Date(from))).toBe(cairoYmd(new Date(to)));

    const parsed = FleetDriverExtraSummaryQuerySchema.parse({ from, to });
    expect(dayOf(parsed.from)).toBe('2026-12-08');
    expect(dayOf(parsed.to)).toBe('2026-12-08');
    const listed = ListFleetDriverExtrasQuerySchema.parse({ from, to });
    expect(listed.from).toEqual(parsed.from);
    expect(listed.to).toEqual(parsed.to);
  });

  it('still refuses a period whose last Cairo day comes before its first', () => {
    expect(summary('2026-12-09', '2026-12-08').success).toBe(false);
    expect(
      ListFleetDriverExtrasQuerySchema.safeParse({ from: '2026-12-09', to: '2026-12-08' }).success,
    ).toBe(false);
    // 00:30 on the 9th in Cairo (22:30 UTC on the 8th) to 23:30 on the 8th (21:30 UTC on the 8th).
    expect(summary('2026-12-08T22:30:00.000Z', '2026-12-08T21:30:00.000Z').success).toBe(false);
  });

  it(`summarises ${String(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS)} days, both ends counted`, () => {
    expect(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS).toBe(366);
    // 2028 is a leap year: its 1 January to its 31 December is 366 days.
    expect(summary('2028-01-01', '2028-12-31').success).toBe(true);
    // 2027-10-28 00:30 in Cairo (summer, +3) to 2028-10-27 23:30 (winter, +2): 366 Cairo days —
    // though the two instants are exactly 366 × 24 hours apart, which counted as raw time and
    // both ends included would be 367.
    const from = '2027-10-27T21:30:00.000Z';
    const to = '2028-10-27T21:30:00.000Z';
    expect(cairoYmd(new Date(from))).toBe('2027-10-28');
    expect(cairoYmd(new Date(to))).toBe('2028-10-27');
    const parsed = summary(from, to);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it(`refuses ${String(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS + 1)} days, on the end`, () => {
    const refused = summary('2027-12-31', '2028-12-31');
    expect(refused.success).toBe(false);
    expect(refused.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['to']);
    // 2027-12-31 23:30 in Cairo to 2028-12-31 00:30: 367 Cairo days — though the two instants are
    // only 365 days and an hour apart, which counted as raw time would have passed as 366.
    const from = '2027-12-31T21:30:00.000Z';
    const to = '2028-12-30T22:30:00.000Z';
    expect(cairoYmd(new Date(from))).toBe('2027-12-31');
    expect(cairoYmd(new Date(to))).toBe('2028-12-31');
    expect(summary(from, to).success).toBe(false);
  });

  it('requires both ends of a summary, and neither of a list', () => {
    expect(FleetDriverExtraSummaryQuerySchema.safeParse({ from: '2026-12-01' }).success).toBe(
      false,
    );
    expect(ListFleetDriverExtrasQuerySchema.safeParse({}).success).toBe(true);
    expect(ListFleetDriverExtrasQuerySchema.safeParse({ to: '2026-12-08' }).success).toBe(true);
  });
});
