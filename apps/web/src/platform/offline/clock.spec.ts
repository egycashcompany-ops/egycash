// The 72 hours and the phone's clock (offline-mode design §3.9, §6), by table: expired; back by
// more than 5 minutes; forward then back; a clock wrong at the last contact cancelling out; a
// time-zone change that is not a jump; and each answer, check or renew, setting
// `highWaterDeviceAt = lastContactDeviceAt`.
import { describe, expect, it } from 'vitest';
import { OFFLINE_MAX_HOURS } from '@ecms/contracts';
import {
  CLOCK_SUSPECT_MS,
  EXPIRY_LAST_MS,
  EXPIRY_SOON_MS,
  WIPE_AFTER_EXPIRY_MS,
  effectiveServerNow,
  isClockSuspect,
  raiseHighWater,
  readClock,
  timingAtContact,
  type CopyTiming,
} from './clock';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WINDOW = OFFLINE_MAX_HOURS * HOUR;

/** A renew answered at 08:00 UTC, on a phone whose clock agreed with the server's. */
const CONTACT = Date.parse('2026-12-01T08:00:00.000Z');
const atContact = (overrides: Partial<CopyTiming> = {}): CopyTiming => ({
  lastContactServerAt: CONTACT,
  lastContactDeviceAt: CONTACT,
  expiresAt: CONTACT + WINDOW,
  highWaterDeviceAt: CONTACT,
  expired: false,
  ...overrides,
});

describe('readClock', () => {
  const rows: Array<[string, CopyTiming, number, ReturnType<typeof readClock>['verdict'], string]> =
    [
      ['just after the contact', atContact(), CONTACT + MINUTE, 'open', 'plain'],
      ['a day before the end', atContact(), CONTACT + WINDOW - EXPIRY_SOON_MS - 1, 'open', 'plain'],
      ['in the last 24 hours', atContact(), CONTACT + WINDOW - EXPIRY_SOON_MS, 'open', 'amber'],
      [
        'before the last 6 hours',
        atContact(),
        CONTACT + WINDOW - EXPIRY_LAST_MS - 1,
        'open',
        'amber',
      ],
      ['in the last 6 hours', atContact(), CONTACT + WINDOW - EXPIRY_LAST_MS, 'open', 'red'],
      ['a millisecond before the end', atContact(), CONTACT + WINDOW - 1, 'open', 'red'],
      ['at the end: expired', atContact(), CONTACT + WINDOW, 'expired', 'red'],
      [
        '7 days after the end: still expired',
        atContact(),
        CONTACT + WINDOW + WIPE_AFTER_EXPIRY_MS,
        'expired',
        'red',
      ],
      [
        'more than 7 days after: wiped',
        atContact(),
        CONTACT + WINDOW + WIPE_AFTER_EXPIRY_MS + 1,
        'wipe',
        'red',
      ],
      [
        'back by exactly 5 minutes from the high water: not suspect',
        atContact({ highWaterDeviceAt: CONTACT + HOUR }),
        CONTACT + HOUR - CLOCK_SUSPECT_MS,
        'open',
        'plain',
      ],
      [
        'back by more than 5 minutes from the high water: suspect',
        atContact({ highWaterDeviceAt: CONTACT + HOUR }),
        CONTACT + HOUR - CLOCK_SUSPECT_MS - 1,
        'clock',
        'plain',
      ],
      [
        'back by more than 5 minutes before the contact itself: suspect',
        atContact(),
        CONTACT - CLOCK_SUSPECT_MS - 1,
        'clock',
        'plain',
      ],
      [
        'marked expired: a clock set back never brings it back',
        atContact({ expired: true }),
        CONTACT + MINUTE,
        'expired',
        'red',
      ],
      [
        'back by more than 5 minutes and past the end anyway: expired',
        atContact({ highWaterDeviceAt: CONTACT + WINDOW + DAY }),
        CONTACT + WINDOW + HOUR,
        'expired',
        'red',
      ],
    ];

  it.each(rows)('%s', (_name, timing, deviceNow, verdict, tone) => {
    const reading = readClock(timing, deviceNow);
    expect(reading.verdict).toBe(verdict);
    expect(reading.tone).toBe(tone);
  });

  it('suspects a clock more than 5 minutes before the contact, whatever the high water says', () => {
    // A high water left behind the contact (one not reset there), so only the contact decides.
    const behind = atContact({ highWaterDeviceAt: CONTACT - HOUR });
    expect(isClockSuspect(behind, CONTACT - CLOCK_SUSPECT_MS)).toBe(false);
    expect(readClock(behind, CONTACT - CLOCK_SUSPECT_MS).verdict).toBe('open');
    expect(isClockSuspect(behind, CONTACT - CLOCK_SUSPECT_MS - 1)).toBe(true);
    expect(readClock(behind, CONTACT - CLOCK_SUSPECT_MS - 1).verdict).toBe('clock');
  });

  it('counts the time left from the server time at the contact', () => {
    const reading = readClock(atContact(), CONTACT + 10 * HOUR);
    expect(reading.effectiveServerNow).toBe(CONTACT + 10 * HOUR);
    expect(reading.remainingMs).toBe(WINDOW - 10 * HOUR);
    expect(readClock(atContact(), CONTACT + WINDOW + HOUR).remainingMs).toBe(0);
  });

  it('a clock moved forward then back is suspect, and refuses the unlock without expiring', () => {
    let timing = atContact();
    // Moved forward an hour while the copy was open: the high water follows it.
    timing = { ...timing, highWaterDeviceAt: raiseHighWater(timing, CONTACT + 2 * HOUR) };
    expect(readClock(timing, CONTACT + 2 * HOUR).verdict).toBe('open');
    // Then back to where it was, an hour earlier.
    const reading = readClock(timing, CONTACT + HOUR);
    expect(reading.verdict).toBe('clock');
    expect(timing.expired).toBe(false);
  });

  it('a clock wrong at the last contact cancels out', () => {
    // The phone's clock read three hours behind the server's at the contact, and still does.
    const behind = 3 * HOUR;
    const timing = atContact({
      lastContactDeviceAt: CONTACT - behind,
      highWaterDeviceAt: CONTACT - behind,
    });
    const deviceNow = CONTACT - behind + 10 * HOUR;
    const reading = readClock(timing, deviceNow);
    expect(reading.effectiveServerNow).toBe(CONTACT + 10 * HOUR);
    expect(reading.verdict).toBe('open');
    expect(reading.remainingMs).toBe(WINDOW - 10 * HOUR);
    expect(readClock(timing, CONTACT - behind + WINDOW).verdict).toBe('expired');
    // `unlock.until` is shown on the phone's own clock: three hours earlier than the server's.
    expect(reading.untilDeviceAt).toBe(CONTACT + WINDOW - behind);
  });

  it('a time-zone change is not a jump: epoch time has no zone', () => {
    const before = Date.parse('2026-12-01T10:00:00+02:00');
    const after = Date.parse('2026-12-01T11:00:00+03:00');
    expect(after).toBe(before);
    const timing = { ...atContact(), highWaterDeviceAt: raiseHighWater(atContact(), before) };
    expect(isClockSuspect(timing, after)).toBe(false);
    expect(readClock(timing, after).verdict).toBe('open');
    expect(effectiveServerNow(timing, after)).toBe(effectiveServerNow(timing, before));
  });
});

describe('raiseHighWater', () => {
  it('keeps the largest time seen', () => {
    expect(raiseHighWater(atContact({ highWaterDeviceAt: CONTACT + HOUR }), CONTACT)).toBe(
      CONTACT + HOUR,
    );
    expect(raiseHighWater(atContact(), CONTACT + HOUR)).toBe(CONTACT + HOUR);
  });
});

describe('timingAtContact', () => {
  const renew = { serverTime: '2026-12-02T09:00:00.000Z', expiresAt: '2026-12-05T09:00:00.000Z' };
  const check = { serverTime: '2026-12-02T09:30:00.000Z', expiresAt: '2026-12-04T08:00:00.000Z' };

  it.each([
    ['a renew', renew],
    ['a check', check],
  ])('%s anchors the clock and resets the high water to the contact', (_name, answer) => {
    const deviceNow = Date.parse('2026-12-02T09:00:05.000Z');
    const timing = timingAtContact(answer, deviceNow);
    expect(timing.lastContactServerAt).toBe(Date.parse(answer.serverTime));
    expect(timing.lastContactDeviceAt).toBe(deviceNow);
    expect(timing.highWaterDeviceAt).toBe(timing.lastContactDeviceAt);
    expect(timing.expiresAt).toBe(Date.parse(answer.expiresAt));
  });

  it('a clock put right at a contact is not then read as one set back', () => {
    // The phone ran two days fast, so the high water is two days ahead; then its clock is put
    // right and it reaches the server.
    const fast = atContact({ highWaterDeviceAt: CONTACT + 2 * DAY });
    const deviceNow = CONTACT + HOUR;
    expect(isClockSuspect(fast, deviceNow)).toBe(true);
    const anchored: CopyTiming = {
      ...timingAtContact(
        {
          serverTime: new Date(deviceNow).toISOString(),
          expiresAt: new Date(deviceNow + WINDOW).toISOString(),
        },
        deviceNow,
      ),
      expired: false,
    };
    expect(readClock(anchored, deviceNow + MINUTE).verdict).toBe('open');
  });

  it('refuses an answer whose times are not times', () => {
    expect(() =>
      timingAtContact({ serverTime: 'soon', expiresAt: renew.expiresAt }, CONTACT),
    ).toThrow(RangeError);
    expect(() => timingAtContact({ serverTime: renew.serverTime, expiresAt: '' }, CONTACT)).toThrow(
      RangeError,
    );
  });
});
