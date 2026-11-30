// What the attendance card is, for every combination it can meet.
//
// The owner's rules: from the phone, «كل الموظفين», «اى موظف من اى منطقة», the location on, one
// check-in and one check-out a day — and the first of each counts («لأ الاولى لان لو حسبت التانية
// هيتحسب متأخر ! بس هنسجلها عادى»). Each case below names the day, the phone and the location, and
// pins the one card that follows — no phone, no fingerprint and no GPS needed.
import { describe, expect, it } from 'vitest';
import { type MyMobileAttendanceDto, type MyPunchDto } from '@ecms/contracts';
import { type FixResult } from '../lib/geolocation';
import {
  cairoClock,
  checkOutOpensAt,
  derivePunchCard,
  locationOf,
  punchKindOf,
  workDayText,
  type PunchCardInput,
  type PunchCardView,
} from './punch-card-view';

const KEY = 'k-this-phone-0000000001';
const OTHER_KEY = 'k-other-phone-000000002';
const NOW = new Date('2026-11-29T06:40:00Z'); // 08:40 in Cairo

const inAt = (at: string, over: Partial<MyPunchDto> = {}): MyPunchDto => ({
  at,
  origin: 'mobile',
  areaName: 'المقر الرئيسي',
  ...over,
});

const day = (over: Partial<MyMobileAttendanceDto> = {}): MyMobileAttendanceDto => ({
  workDate: '2026-11-29',
  shift: { name: 'وردية الصباح', startTime: '09:00', endTime: '17:00', crossesMidnight: false },
  checkIn: null,
  checkOut: null,
  device: {
    status: 'active',
    deviceId: 'd-1',
    keyId: KEY,
    label: 'Samsung SM-A546E · Chrome 131',
    registeredAt: '2026-11-01T08:00:00Z',
  },
  serverTime: NOW.toISOString(),
  ...over,
});

const fix = (accuracyMeters: number, fixedAt: Date = NOW): FixResult => ({
  ok: true,
  fix: { lat: 30.0444, lng: 31.2357, accuracyMeters, fixedAt },
});

const input = (over: Partial<PunchCardInput> = {}): PunchCardInput => ({
  data: day(),
  loadError: null,
  isPhone: true,
  localKeyId: KEY,
  permission: 'granted',
  locationRequested: false,
  fixResult: fix(12),
  now: NOW,
  busy: null,
  refusal: null,
  errorText: null,
  ...over,
});

const ready = (view: PunchCardView): Extract<PunchCardView, { state: 'ready' }> => {
  if (view.state !== 'ready') throw new Error(`expected ready, got ${view.state}`);
  return view;
};

describe('before there is anything to say', () => {
  it('waits for the server’s answer', () => {
    expect(derivePunchCard(input({ data: undefined })).state).toBe('loading');
  });

  it('says the day could not be read only when there is no answer to show', () => {
    const failure = new Error('down');
    expect(derivePunchCard(input({ data: undefined, loadError: failure }))).toEqual({
      state: 'error',
      error: failure,
    });
    // A refresh that failed behind an answer already on screen leaves the answer there.
    expect(derivePunchCard(input({ loadError: failure })).state).toBe('ready');
  });

  it('waits until the browser has said whether it is a phone', () => {
    expect(derivePunchCard(input({ isPhone: null })).state).toBe('loading');
  });

  it('waits for this phone’s key before comparing it with the registered one', () => {
    expect(derivePunchCard(input({ localKeyId: undefined })).state).toBe('loading');
  });
});

describe('not a phone — the day, read-only', () => {
  it('shows the day and where a punch can be made from', () => {
    const view = derivePunchCard(
      input({
        isPhone: false,
        data: day({ checkIn: inAt(NOW.toISOString(), { origin: 'device', areaName: null }) }),
      }),
    );
    expect(view).toMatchObject({
      state: 'desktop',
      device: 'active',
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
      checkIn: { origin: 'device' },
      checkOut: null,
    });
  });

  it('tells a person with no phone yet to register it from the phone', () => {
    expect(
      derivePunchCard(input({ isPhone: false, data: day({ device: { status: 'none' } }) })),
    ).toMatchObject({ state: 'desktop', device: 'none', registeredLabel: null });
  });

  it('says the day is done when both are counted, on any screen', () => {
    const data = day({
      checkIn: inAt('2026-11-29T06:42:00Z'),
      checkOut: inAt('2026-11-29T15:05:00Z'),
    });
    expect(derivePunchCard(input({ isPhone: false, data })).state).toBe('done');
  });
});

describe('the phone binding', () => {
  it('offers the one-time registration when no phone is bound', () => {
    const view = derivePunchCard(
      input({ data: day({ device: { status: 'none' } }), localKeyId: undefined }),
    );
    expect(view.state).toBe('unregistered');
  });

  it('carries what the registration is doing, and what went wrong with it', () => {
    const data = day({ device: { status: 'none' } });
    expect(
      derivePunchCard(input({ data, busy: 'registering', errorText: 'تعذّر الاتصال' })),
    ).toMatchObject({
      state: 'unregistered',
      busy: 'registering',
      problem: { kind: 'message', text: 'تعذّر الاتصال' },
    });
  });

  it('goes straight to the punch once this phone is registered — no waiting for anyone', () => {
    expect(ready(derivePunchCard(input())).kind).toBe('in');
  });

  it('says this phone is not the registered one, and names the one that is', () => {
    expect(derivePunchCard(input({ localKeyId: OTHER_KEY }))).toEqual({
      state: 'otherPhone',
      workDate: '2026-11-29',
      shift: day().shift,
      checkIn: null,
      checkOut: null,
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
    });
  });

  it('treats a phone that lost its key as another phone', () => {
    expect(derivePunchCard(input({ localKeyId: null })).state).toBe('otherPhone');
  });

  it('keeps the phone binding in front even after the day is done', () => {
    const punched = {
      checkIn: inAt('2026-11-29T06:42:00Z', { origin: 'device', areaName: null }),
      checkOut: inAt('2026-11-29T15:05:00Z', { origin: 'device', areaName: null }),
    };
    expect(
      derivePunchCard(input({ data: day({ ...punched, device: { status: 'none' } }) })).state,
    ).toBe('unregistered');
    expect(derivePunchCard(input({ data: day(punched), localKeyId: OTHER_KEY })).state).toBe(
      'otherPhone',
    );
  });
});

describe('one check-in and one check-out a day — the first of each counts', () => {
  it('asks for the check-in first', () => {
    expect(punchKindOf(day())).toBe('in');
    expect(ready(derivePunchCard(input())).kind).toBe('in');
  });

  it('asks for the check-out once a check-in is counted, from the phone or the device', () => {
    const fromDevice = day({
      checkIn: inAt('2026-11-29T06:30:00Z', { origin: 'device', areaName: null }),
    });
    expect(ready(derivePunchCard(input({ data: fromDevice })))).toMatchObject({
      kind: 'out',
      checkIn: { origin: 'device' },
    });
  });

  it('is done when both are counted', () => {
    const data = day({
      checkIn: inAt('2026-11-29T06:42:00Z'),
      checkOut: inAt('2026-11-29T15:05:00Z', { origin: 'device', areaName: null }),
    });
    expect(punchKindOf(data)).toBeNull();
    expect(derivePunchCard(input({ data })).state).toBe('done');
  });
});

describe('a check-out right after the check-in is the same punch — the button waits', () => {
  // Checked in at 08:30 Cairo (06:30 UTC); the window is 15 minutes, inclusive.
  const checkedIn = day({ checkIn: inAt('2026-11-29T06:30:00Z') });

  /** The card at `now`, with a fresh fix taken then. */
  const at = (now: Date, over: Partial<PunchCardInput> = {}) =>
    ready(derivePunchCard(input({ data: checkedIn, now, fixResult: fix(12, now), ...over })));

  it('holds the check-out until the window has passed, and says from when', () => {
    const view = at(new Date('2026-11-29T06:40:00Z'));
    expect(view.kind).toBe('out');
    expect(view.location.state).toBe('ok');
    expect(view.opensAt).toBe('2026-11-29T06:46:00.000Z');
    expect(view.canPunch).toBe(false);
  });

  it('offers it once the window has passed', () => {
    const view = at(new Date('2026-11-29T06:46:00Z'));
    expect(view.opensAt).toBeNull();
    expect(view.canPunch).toBe(true);
  });

  it('measures on the server’s clock, not the phone’s', () => {
    // The phone runs two minutes ahead of the server: on the server it is 06:45 — still closed.
    const ahead = at(new Date('2026-11-29T06:47:00Z'), { serverOffsetMs: -120_000 });
    expect(ahead.canPunch).toBe(false);
    expect(ahead.opensAt).toBe('2026-11-29T06:46:00.000Z');
  });

  it('holds nothing back for a check-in', () => {
    const view = ready(derivePunchCard(input()));
    expect(view.opensAt).toBeNull();
    expect(view.canPunch).toBe(true);
  });

  it('opens strictly after the window, on the minute the card shows', () => {
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:00.000Z')).toISOString()).toBe(
      '2026-11-29T06:46:00.000Z',
    );
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:20.000Z')).toISOString()).toBe(
      '2026-11-29T06:46:00.000Z',
    );
  });
});

describe('the location — the button lives only when it is good', () => {
  it('asks for the permission with a tap, not out of nowhere', () => {
    const view = ready(derivePunchCard(input({ permission: 'prompt', fixResult: null })));
    expect(view.location).toEqual({ state: 'needsPermission' });
    expect(view.canPunch).toBe(false);
  });

  it('waits for a position once asked, or while the permission is still being read', () => {
    expect(locationOf('prompt', true, null, NOW)).toEqual({ state: 'locating' });
    expect(locationOf('granted', false, null, NOW)).toEqual({ state: 'locating' });
    expect(locationOf(null, false, null, NOW)).toEqual({ state: 'locating' });
    expect(locationOf('unsupported', false, null, NOW)).toEqual({ state: 'locating' });
  });

  it('says the location is blocked, and offers to try again', () => {
    const view = ready(derivePunchCard(input({ permission: 'denied', fixResult: null })));
    expect(view.location).toEqual({ state: 'denied' });
    expect(view.canPunch).toBe(false);
    expect(view.canRetryLocation).toBe(true);
    expect(locationOf('granted', true, { ok: false, reason: 'locationDenied' }, NOW).state).toBe(
      'denied',
    );
  });

  it('says to turn the GPS on when the phone cannot find itself', () => {
    const view = ready(
      derivePunchCard(input({ fixResult: { ok: false, reason: 'locationUnavailable' } })),
    );
    expect(view.location).toEqual({ state: 'unavailable' });
    expect(view.canRetryLocation).toBe(true);
  });

  it('refuses a fix too rough to say inside or outside', () => {
    const view = ready(derivePunchCard(input({ fixResult: fix(900) })));
    expect(view.location).toEqual({ state: 'imprecise', meters: 900 });
    expect(view.canPunch).toBe(false);
    expect(view.canRetryLocation).toBe(false);
  });

  it('lives with a fresh, precise fix, and says how precise', () => {
    const view = ready(derivePunchCard(input({ fixResult: fix(11.6) })));
    expect(view.location).toEqual({ state: 'ok', meters: 12 });
    expect(view.canPunch).toBe(true);
  });

  it('waits for a new fix when the last one is old', () => {
    const old = fix(12, new Date(NOW.getTime() - 30 * 60_000));
    expect(ready(derivePunchCard(input({ fixResult: old }))).location).toEqual({
      state: 'locating',
    });
  });

  it('believes the position over a permission read before the person answered', () => {
    expect(locationOf('prompt', true, fix(12), NOW)).toEqual({ state: 'ok', meters: 12 });
  });
});

describe('what the card is doing, and what went wrong', () => {
  it('holds the button while a punch is in flight', () => {
    const view = ready(derivePunchCard(input({ busy: 'verifying' })));
    expect(view.busy).toBe('verifying');
    expect(view.canPunch).toBe(false);
  });

  it('carries a refusal in its own words, before any other message', () => {
    expect(
      ready(derivePunchCard(input({ refusal: 'outsideAreas', errorText: 'x' }))).problem,
    ).toEqual({ kind: 'refusal', reason: 'outsideAreas' });
    expect(ready(derivePunchCard(input({ errorText: 'تعذّر الاتصال' }))).problem).toEqual({
      kind: 'message',
      text: 'تعذّر الاتصال',
    });
    expect(ready(derivePunchCard(input())).problem).toBeNull();
  });
});

describe('times and dates — Cairo’s, in Western digits', () => {
  it('reads a punch on Cairo’s clock, whatever the phone’s zone', () => {
    expect(cairoClock('2026-11-29T06:42:00Z', 'ar')).toBe('08:42');
    expect(cairoClock('2026-11-29T06:42:00Z', 'en')).toBe('08:42');
    expect(cairoClock('2026-11-29T15:05:00Z', 'ar')).toBe('17:05');
  });

  it('names the server’s work date', () => {
    expect(workDayText('2026-11-29', 'ar')).toBe('الأحد، 29 نوفمبر 2026');
    expect(workDayText('2026-11-29T00:00:00.000Z', 'en')).toBe('Sunday, 29 November 2026');
  });
});
