// What the attendance card is, for every combination it can meet.
//
// The owner's rules: from the phone, «كل الموظفين», «اى موظف من اى منطقة», the location on, one
// check-in and one check-out a day — and the first of each counts («لأ الاولى لان لو حسبت التانية
// هيتحسب متأخر ! بس هنسجلها عادى»). Each case below names the day, the phone and the location, and
// pins the one card that follows — no phone, no fingerprint and no GPS needed.
import { describe, expect, it } from 'vitest';
import {
  type MobilePunchPlaceDto,
  type MyMobileAttendanceDto,
  type MyPunchDto,
} from '@ecms/contracts';
import { type FixResult } from '../lib/geolocation';
import {
  cairoClock,
  checkOutOpensAt,
  derivePunchCard,
  locationOf,
  locationStepsAfter,
  punchKindOf,
  retapHoldOf,
  workDayText,
  type LocationSteps,
  type PunchCardInput,
  type PunchCardView,
  type PunchLocation,
} from './punch-card-view';

const KEY = 'k-this-phone-0000000001';
const OTHER_KEY = 'k-other-phone-000000002';
const NOW = new Date('2026-11-29T06:40:00Z'); // 08:40 in Cairo

const inAt = (at: string, over: Partial<MyPunchDto> = {}): MyPunchDto => ({
  at,
  origin: 'mobile',
  areaName: 'المقر الرئيسي',
  direction: 'in',
  ...over,
});

/** A counted check-out: a departure whose scan said `out`. */
const outAt = (at: string, over: Partial<MyPunchDto> = {}): MyPunchDto =>
  inAt(at, { direction: 'out', ...over });

const day = (over: Partial<MyMobileAttendanceDto> = {}): MyMobileAttendanceDto => ({
  workDate: '2026-11-29',
  shift: { name: 'وردية الصباح', startTime: '09:00', endTime: '17:00', crossesMidnight: false },
  checkIn: null,
  checkOut: null,
  dayOpensAt: null,
  // The organization's `hr.attendance.minPunchGapMinutes` at its default.
  minPunchGapMinutes: 10,
  retapOpensAt: null,
  phoneRecorded: { in: false, out: false },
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
  canAskFingerprint: true,
  isTooOld: false,
  localKeyId: KEY,
  permission: 'granted',
  locationRequested: false,
  fixResult: fix(12),
  place: null,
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
      checkOut: outAt('2026-11-29T15:05:00Z'),
    });
    expect(derivePunchCard(input({ isPhone: false, data })).state).toBe('done');
  });
});

describe('the expectation the day is read against', () => {
  it('carries the hours of a department’s or branch’s pattern, with no shift name', () => {
    // A pattern is not a shift document: the server sends its real hours and `name: null`, and
    // the card passes that on as it came — the view words the missing name, nothing invents one.
    const pattern = { name: null, startTime: '08:00', endTime: '16:00', crossesMidnight: false };
    expect(ready(derivePunchCard(input({ data: day({ shift: pattern }) }))).shift).toEqual(pattern);
    expect(ready(derivePunchCard(input({ data: day({ shift: null }) }))).shift).toBeNull();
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

  it('a browser without the registered phone’s key: names the phone, and what is under way', () => {
    expect(derivePunchCard(input({ localKeyId: OTHER_KEY }))).toEqual({
      state: 'otherPhone',
      workDate: '2026-11-29',
      shift: day().shift,
      checkIn: null,
      checkOut: null,
      next: 'in',
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
      busy: null,
      problem: null,
    });
    expect(
      derivePunchCard(
        input({ localKeyId: OTHER_KEY, busy: 'confirming', errorText: 'تعذّر الاتصال' }),
      ),
    ).toMatchObject({
      state: 'otherPhone',
      busy: 'confirming',
      problem: { kind: 'message', text: 'تعذّر الاتصال' },
    });
  });

  it('is the same for a phone that lost its key: only its fingerprint can tell', () => {
    expect(derivePunchCard(input({ localKeyId: null })).state).toBe('otherPhone');
  });

  it('keeps the phone binding in front even after the day is done', () => {
    const punched = {
      checkIn: inAt('2026-11-29T06:42:00Z', { origin: 'device', areaName: null }),
      checkOut: outAt('2026-11-29T15:05:00Z', { origin: 'device', areaName: null }),
    };
    expect(
      derivePunchCard(input({ data: day({ ...punched, device: { status: 'none' } }) })).state,
    ).toBe('unregistered');
    expect(derivePunchCard(input({ data: day(punched), localKeyId: OTHER_KEY })).state).toBe(
      'otherPhone',
    );
  });
});

describe('a phone whose browser cannot ask for a fingerprint', () => {
  const none = day({ device: { status: 'none' } });

  it('is told to open another browser, never offered a registration that cannot work', () => {
    // Decided before this browser's key is read: it has none to compare.
    expect(
      derivePunchCard(input({ canAskFingerprint: false, data: none, localKeyId: undefined })),
    ).toEqual({
      state: 'otherBrowser',
      workDate: '2026-11-29',
      shift: day().shift,
      checkIn: null,
      checkOut: null,
      next: 'in',
      registeredLabel: null,
    });
  });

  it('names the registered phone, whichever key this browser holds', () => {
    for (const localKeyId of [KEY, OTHER_KEY, null]) {
      expect(derivePunchCard(input({ canAskFingerprint: false, localKeyId }))).toMatchObject({
        state: 'otherBrowser',
        registeredLabel: 'Samsung SM-A546E · Chrome 131',
      });
    }
  });

  it('a finished day is done for a registered person; one not registered still has that to do', () => {
    const punched = {
      checkIn: inAt('2026-11-29T06:42:00Z'),
      checkOut: outAt('2026-11-29T15:05:00Z'),
    };
    expect(derivePunchCard(input({ canAskFingerprint: false, data: day(punched) })).state).toBe(
      'done',
    );
    expect(
      derivePunchCard(input({ canAskFingerprint: false, data: { ...none, ...punched } })).state,
    ).toBe('otherBrowser');
  });

  it('on a phone too old for any browser to do it, does not send the person to another one', () => {
    const old = { canAskFingerprint: false, isTooOld: true };
    expect(derivePunchCard(input({ ...old, data: none }))).toMatchObject({
      state: 'oldPhone',
      registeredLabel: null,
    });
    expect(derivePunchCard(input(old))).toMatchObject({
      state: 'oldPhone',
      registeredLabel: 'Samsung SM-A546E · Chrome 131',
    });
    // The browser's word comes first: one that can ask is offered the punch, whatever the phone.
    expect(derivePunchCard(input({ isTooOld: true }))).toEqual(derivePunchCard(input()));
  });

  it('a computer is still told to use a phone, not another browser', () => {
    expect(derivePunchCard(input({ isPhone: false, canAskFingerprint: false })).state).toBe(
      'desktop',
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
      checkOut: outAt('2026-11-29T15:05:00Z', { origin: 'device', areaName: null }),
    });
    expect(punchKindOf(data)).toBeNull();
    expect(derivePunchCard(input({ data })).state).toBe('done');
  });

  it('a last scan that is not a check-out leaves the check-out open', () => {
    // 09:00–17:00. The reader's check-in at 08:40 and a lunch-break code at 13:00, which the
    // branch maps to `unknown`: the day row reports 13:00 as the departure — four hours of early
    // leave — until somebody checks out, and a check-out at 17:00 replaces it (the first check-out
    // after the arrival). Read as done, the card hid the one button that fixes the day.
    const lunch = day({
      checkIn: inAt('2026-11-29T06:40:00Z', { origin: 'device', areaName: null }),
      checkOut: inAt('2026-11-29T11:00:00Z', {
        origin: 'device',
        areaName: null,
        direction: 'unknown',
      }),
    });
    expect(punchKindOf(lunch)).toBe('out');
    const now = new Date('2026-11-29T15:00:00Z');
    const view = ready(derivePunchCard(input({ data: lunch, now, fixResult: fix(12, now) })));
    expect(view).toMatchObject({
      kind: 'out',
      canPunch: true,
      checkOut: { at: '2026-11-29T11:00:00Z' },
    });
    // A reader's check-in pressed on the way out is no check-out either; on a computer too.
    const pressedIn = day({
      checkIn: inAt('2026-11-29T06:40:00Z', { origin: 'device', areaName: null }),
      checkOut: inAt('2026-11-29T15:00:00Z', { origin: 'device', areaName: null }),
    });
    expect(punchKindOf(pressedIn)).toBe('out');
    expect(derivePunchCard(input({ isPhone: false, data: pressedIn })).state).toBe('desktop');
  });
});

describe('a work date whose punches have not opened yet — the button waits for it', () => {
  // The first night of a 22:00–06:00 shift, opened at noon: no day's window holds a punch yet,
  // and the server would write none (it would count nowhere, and spend the date's one check-in).
  const notYet = day({
    workDate: '2026-11-29',
    shift: { name: 'الوردية الليلية', startTime: '22:00', endTime: '06:00', crossesMidnight: true },
    dayOpensAt: '2026-11-29T14:00:00.000Z', // 16:00 in Cairo
  });

  it('holds the check-in until the window opens, and says from when', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    const view = ready(derivePunchCard(input({ data: notYet, now, fixResult: fix(12, now) })));
    expect(view).toMatchObject({
      kind: 'in',
      opensAt: '2026-11-29T14:00:00.000Z',
      opensFor: 'day',
      canPunch: false,
    });
  });

  it('opens on the server’s clock at the instant it named', () => {
    const now = new Date('2026-11-29T14:00:00Z');
    const view = ready(derivePunchCard(input({ data: notYet, now, fixResult: fix(12, now) })));
    expect(view).toMatchObject({ opensAt: null, opensFor: null, canPunch: true });
    // A phone a minute slow opens with it: the server's clock decides, not the phone's.
    const slow = ready(
      derivePunchCard(
        input({
          data: notYet,
          now: new Date('2026-11-29T13:59:00Z'),
          fixResult: fix(12, new Date('2026-11-29T13:59:00Z')),
          serverOffsetMs: 60_000,
        }),
      ),
    );
    expect(slow.canPunch).toBe(true);
  });

  it('holds nothing back for a server that does not send it', () => {
    const old = { ...notYet, dayOpensAt: undefined } as unknown as MyMobileAttendanceDto;
    const now = new Date('2026-11-29T10:00:00Z');
    expect(
      ready(derivePunchCard(input({ data: old, now, fixResult: fix(12, now) }))).opensFor,
    ).toBeNull();
  });
});

describe('a check-out right after the check-in is the same punch — the button waits', () => {
  // Checked in at 08:30 Cairo (06:30 UTC). The gap is the organization's setting, sent with the
  // day (`minPunchGapMinutes`, 10 here as by default) — no longer a number of the card's own — and
  // the server holds back a check-out STRICTLY less than it after the check-in: exactly the gap
  // apart is written and counts, so the button opens at 06:40:00, not a millisecond later.
  const checkedIn = day({ checkIn: inAt('2026-11-29T06:30:00Z') });

  /** The card at `now`, with a fresh fix taken then. */
  const at = (now: Date, over: Partial<PunchCardInput> = {}) =>
    ready(derivePunchCard(input({ data: checkedIn, now, fixResult: fix(12, now), ...over })));

  it('holds the check-out until the gap has passed, and says from when and by how much', () => {
    const view = at(new Date('2026-11-29T06:35:00Z'));
    expect(view.kind).toBe('out');
    expect(view.location.state).toBe('ok');
    expect(view.opensAt).toBe('2026-11-29T06:40:00.000Z');
    expect(view.opensFor).toBe('checkOut');
    expect(view.minPunchGapMinutes).toBe(10);
    expect(view.canPunch).toBe(false);
  });

  it('offers it at exactly the gap after the check-in — the server writes that one', () => {
    const view = at(new Date('2026-11-29T06:40:00Z'));
    expect(view.opensAt).toBeNull();
    expect(view.canPunch).toBe(true);
  });

  it('measures on the server’s clock, not the phone’s', () => {
    // The phone runs two minutes ahead of the server: on the server it is 06:39 — still closed.
    const ahead = at(new Date('2026-11-29T06:41:00Z'), { serverOffsetMs: -120_000 });
    expect(ahead.canPunch).toBe(false);
    expect(ahead.opensAt).toBe('2026-11-29T06:40:00.000Z');
  });

  it('follows the organization’s gap, whatever it is set to', () => {
    const longer = day({ checkIn: inAt('2026-11-29T06:30:00Z'), minPunchGapMinutes: 15 });
    const now = new Date('2026-11-29T06:42:00Z');
    const view = ready(derivePunchCard(input({ data: longer, now, fixResult: fix(12, now) })));
    expect(view.opensAt).toBe('2026-11-29T06:45:00.000Z');
    expect(view.minPunchGapMinutes).toBe(15);
    expect(view.canPunch).toBe(false);
  });

  it('holds nothing back when the gap is switched off (0)', () => {
    // 0 turns re-tap collapsing off on the server: a check-out a second after the check-in is
    // written. Rounding to the minute would hold the button for time the server never asked for.
    const off = day({ checkIn: inAt('2026-11-29T06:30:20Z'), minPunchGapMinutes: 0 });
    const now = new Date('2026-11-29T06:30:21Z');
    const view = ready(derivePunchCard(input({ data: off, now, fixResult: fix(12, now) })));
    expect(view.opensAt).toBeNull();
    expect(view.canPunch).toBe(true);
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:20Z'), 0)).toBeNull();
  });

  it('holds nothing back for a check-in', () => {
    const view = ready(derivePunchCard(input()));
    expect(view.opensAt).toBeNull();
    expect(view.canPunch).toBe(true);
  });

  it('opens at the check-in plus the gap, rounded up to the minute the card shows', () => {
    // On the minute: exactly the gap after it (the server's rule is strictly less).
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:00.000Z'), 10)?.toISOString()).toBe(
      '2026-11-29T06:40:00.000Z',
    );
    // Between minutes: up to the next one, so the button never wakes before the time it said.
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:20.000Z'), 10)?.toISOString()).toBe(
      '2026-11-29T06:41:00.000Z',
    );
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:00.000Z'), 1)?.toISOString()).toBe(
      '2026-11-29T06:31:00.000Z',
    );
  });

  it('holds nothing back on a gap that is not a number (a server older than the setting)', () => {
    expect(checkOutOpensAt(inAt('2026-11-29T06:30:00.000Z'), Number.NaN)).toBeNull();
    const old = { ...checkedIn, minPunchGapMinutes: undefined } as unknown as MyMobileAttendanceDto;
    const now = new Date('2026-11-29T06:31:00Z');
    expect(
      ready(derivePunchCard(input({ data: old, now, fixResult: fix(12, now) }))).opensAt,
    ).toBeNull();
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

describe('inside an area or not, said before the press', () => {
  const outside = (distanceMeters: number): MobilePunchPlaceDto => ({
    inside: false,
    area: { name: 'فرع المعادي', distanceMeters },
  });
  const inside: MobilePunchPlaceDto = {
    inside: true,
    area: { name: 'فرع المعادي', distanceMeters: 0 },
  };

  it('claims nothing until the server has said, and never holds the button for it', () => {
    const view = ready(derivePunchCard(input()));
    expect(view.place).toBeNull();
    expect(view.canPunch).toBe(true);
  });

  it('says inside, or how far outside — and a press from outside stays possible: HR keeps it', () => {
    expect(ready(derivePunchCard(input({ place: inside }))).place).toEqual({
      state: 'inside',
      area: 'فرع المعادي',
    });
    const view = ready(derivePunchCard(input({ place: outside(340) })));
    expect(view.place).toEqual({
      state: 'outside',
      area: 'فرع المعادي',
      meters: 340,
      mayBeInside: false,
    });
    expect(view.canPunch).toBe(true);
  });

  it('knows when the phone’s own error reaches the area: waiting may do, walking may not', () => {
    const rough = (place: MobilePunchPlaceDto) =>
      ready(derivePunchCard(input({ fixResult: fix(80), place }))).place;
    expect(rough(outside(60))).toMatchObject({ mayBeInside: true });
    expect(rough(outside(80))).toMatchObject({ mayBeInside: true });
    expect(rough(outside(81))).toMatchObject({ mayBeInside: false });
  });

  it('says when there is no area to be inside of', () => {
    const place: MobilePunchPlaceDto = { inside: false, area: null };
    expect(ready(derivePunchCard(input({ place }))).place).toEqual({ state: 'noArea' });
  });

  it('says nothing over a position that is old or too rough: the location speaks first', () => {
    for (const fixResult of [fix(900), fix(12, new Date(NOW.getTime() - 30 * 60_000)), null]) {
      expect(ready(derivePunchCard(input({ fixResult, place: inside }))).place).toBeNull();
    }
  });

  it('goes on saying that a press recorded nothing, inside or not, until the next one', () => {
    // Somebody who walks in while the fingerprint is asked for is refused for where they pressed:
    // a green card alone would send them away believing they had checked in.
    for (const place of [outside(30), null, inside]) {
      expect(ready(derivePunchCard(input({ refusal: 'outsideAreas', place }))).problem).toEqual({
        kind: 'refusal',
        reason: 'outsideAreas',
      });
    }
  });
});

describe('the steps under the location — there while they are needed', () => {
  /** What the card offers after each state in turn. */
  const through = (...states: PunchLocation['state'][]): (LocationSteps | null)[] => {
    let offered: LocationSteps | null = null;
    return states.map((state) => (offered = locationStepsAfter(offered, state)));
  };

  it('come with a location that is blocked or too rough, and with nothing else', () => {
    expect(through('denied')).toEqual(['allow']);
    expect(through('imprecise')).toEqual(['precise']);
    for (const state of ['needsPermission', 'locating', 'unavailable', 'ok'] as const) {
      expect(through(state)).toEqual([null]);
    }
  });

  it.each([
    ['denied', 'allow'],
    ['imprecise', 'precise'],
  ] as const)(
    'stay while the next position is looked for, and when none comes — %s',
    (state, steps) => {
      expect(through(state, 'locating', 'unavailable', 'locating', state)).toEqual([
        steps,
        steps,
        steps,
        steps,
        steps,
      ]);
    },
  );

  it('go once the position is good or can be asked for, and do not come back by waiting', () => {
    expect(through('imprecise', 'ok', 'locating')).toEqual(['precise', null, null]);
    expect(through('denied', 'ok', 'locating')).toEqual(['allow', null, null]);
    expect(through('denied', 'needsPermission', 'locating')).toEqual(['allow', null, null]);
  });

  it('are the ones for what is wrong now', () => {
    expect(through('imprecise', 'denied', 'locating')).toEqual(['precise', 'allow', 'allow']);
    expect(through('denied', 'locating', 'imprecise')).toEqual(['allow', 'allow', 'precise']);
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

describe('a phone punch the day row would not count — the card does not offer it', () => {
  it('offers nothing of a kind whose one phone punch is already spent', () => {
    // Checked out from the phone at 17:00, then the branch synced a reader scan with no direction
    // from 16:58: the engine folds the phone's check-out into it, and the departure is that scan.
    // The work date's one phone check-out is spent, so a press could only be «already recorded».
    const swallowed = day({
      checkIn: inAt('2026-11-29T06:42:00Z'),
      checkOut: inAt('2026-11-29T14:58:00Z', {
        origin: 'device',
        areaName: null,
        direction: 'unknown',
      }),
      phoneRecorded: { in: true, out: true },
    });
    expect(punchKindOf(swallowed)).toBeNull();
    const view = derivePunchCard(input({ data: swallowed }));
    expect(view).toMatchObject({ state: 'done', next: null });
    // A check-in spent with no arrival counted (folded into a reader's check-out synced later):
    // nothing the phone can add either — a check-out with no check-in is never written.
    expect(
      punchKindOf({ checkIn: null, checkOut: null, phoneRecorded: { in: true, out: false } }),
    ).toBeNull();
    // A server from before the field: nothing is taken to be spent.
    expect(punchKindOf({ checkIn: inAt('2026-11-29T06:42:00Z'), checkOut: null })).toBe('out');
  });

  it('carries the punch the day still waits for, for the tiles to read', () => {
    const lunch = day({
      checkIn: inAt('2026-11-29T06:40:00Z', { origin: 'device', areaName: null }),
      checkOut: inAt('2026-11-29T11:00:00Z', { origin: 'device', direction: 'unknown' }),
    });
    expect(derivePunchCard(input({ isPhone: false, data: lunch }))).toMatchObject({
      state: 'desktop',
      next: 'out',
    });
  });
});

describe('a punch the engine would fold into a later scan — the button waits for that one', () => {
  it('a reader’s check-out pressed on arrival holds the phone’s check-in', () => {
    // The reader's 08:50 «انصراف» (the wrong key, on the way in): a check-in at 08:55 would be
    // folded into it. The card knew only the check-in to measure from, so it offered one.
    const wrongKey = day({
      checkOut: outAt('2026-11-29T06:50:00Z', { origin: 'device', areaName: null }),
      retapOpensAt: '2026-11-29T07:00:00.000Z',
    });
    const now = new Date('2026-11-29T06:55:00Z');
    expect(
      ready(derivePunchCard(input({ data: wrongKey, now, fixResult: fix(12, now) }))),
    ).toMatchObject({
      kind: 'in',
      opensAt: '2026-11-29T07:00:00.000Z',
      opensFor: 'retap',
      canPunch: false,
    });
    const later = new Date('2026-11-29T07:00:00Z');
    expect(
      ready(derivePunchCard(input({ data: wrongKey, now: later, fixResult: fix(12, later) }))),
    ).toMatchObject({ opensAt: null, canPunch: true });
  });

  it('a later scan than the check-in holds the check-out past the check-in’s own gap', () => {
    // Phone in at 08:30, a reader «حضور» repeated at 14:00: a check-out at 14:05 is folded into it.
    const repeat = day({
      checkIn: inAt('2026-11-29T06:30:00Z'),
      retapOpensAt: '2026-11-29T12:10:00.000Z',
    });
    const now = new Date('2026-11-29T12:05:00Z');
    expect(
      ready(derivePunchCard(input({ data: repeat, now, fixResult: fix(12, now) }))),
    ).toMatchObject({
      kind: 'out',
      opensAt: '2026-11-29T12:10:00.000Z',
      opensFor: 'retap',
    });
  });

  it('says the check-in’s own words when both holds end at once', () => {
    const both = day({
      checkIn: inAt('2026-11-29T06:30:00Z'),
      retapOpensAt: '2026-11-29T06:40:00.000Z',
    });
    const now = new Date('2026-11-29T06:35:00Z');
    expect(
      ready(derivePunchCard(input({ data: both, now, fixResult: fix(12, now) }))),
    ).toMatchObject({
      opensAt: '2026-11-29T06:40:00.000Z',
      opensFor: 'checkOut',
    });
  });

  it('rounds up to the minute the card shows, and reads nothing from a server without it', () => {
    expect(retapHoldOf({ retapOpensAt: '2026-11-29T06:58:20.000Z' })?.toISOString()).toBe(
      '2026-11-29T06:59:00.000Z',
    );
    expect(retapHoldOf({ retapOpensAt: null })).toBeNull();
    expect(retapHoldOf({} as MyMobileAttendanceDto)).toBeNull();
    expect(retapHoldOf({ retapOpensAt: 'not a time' })).toBeNull();
  });
});
