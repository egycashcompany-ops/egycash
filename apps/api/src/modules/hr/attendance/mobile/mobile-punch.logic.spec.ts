// The phone check-in's pure rules (D13), pinned: the text the phone's key signs and its check, the
// phone test, the position's freshness, the areas with their edge tolerance, the work date of a
// night shift's check-out, and the origin a counted punch shows on the card.
import { generateKeyPairSync, sign, webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  MOBILE_PUNCH_EDGE_TOLERANCE_M,
  type AttendancePunchSource,
  type DevicePublicKey,
  type GeoPoint,
} from '@ecms/contracts';
import {
  areaForPunch,
  areaIdsOf,
  bindingRefusal,
  dayOpensAt,
  devicePublicKeyObject,
  distanceToAreaMeters,
  edgeToleranceMeters,
  haversineMeters,
  insideAreaWithTolerance,
  isPhoneUserAgent,
  nearestArea,
  originOf,
  phoneRecordedOf,
  placeAgainstAreas,
  positionRefusal,
  punchCountsOn,
  punchHeldBack,
  punchPurpose,
  punchSigningPayload,
  retapOpensAt,
  toMyPunch,
  verifyDeviceSignature,
  workDateFor,
  yesterdayCheckOutUntil,
  yesterdayStillOpen,
  type WorkDateInput,
  type AreaGeometry,
  type WorkDateShift,
} from './mobile-punch.logic';
import { punchWindowFor, shiftWindow } from '../day-records/derive-day';

// ── The signed text ─────────────────────────────────────────────────────────

/** The fixture the browser's own spec signs (apps/web/.../lib/punch-flow.spec.ts). */
const FIX = {
  lat: 30.04441961,
  lng: 31.235712349,
  accuracyMeters: 12.345,
  fixedAt: new Date('2026-11-29T07:58:03.120Z'),
};

describe('punchSigningPayload — byte for byte the browser’s', () => {
  it('is challenge|kind|lat|lng|accuracy|fixedAt, rounded as the position is sent', () => {
    expect(punchSigningPayload('abc', 'in', FIX)).toBe(
      'abc|in|30.04442|31.235712|12.3|2026-11-29T07:58:03.120Z',
    );
  });

  it('writes numbers in their shortest form (and -0 as 0)', () => {
    const fix = { lat: 30, lng: -0.0000001, accuracyMeters: 5, fixedAt: FIX.fixedAt };
    expect(punchSigningPayload('abc', 'out', fix)).toBe('abc|out|30|0|5|2026-11-29T07:58:03.120Z');
  });

  it('rebuilds the same text from the rounded numbers the phone sends', () => {
    const sent = { lat: 30.04442, lng: 31.235712, accuracyMeters: 12.3, fixedAt: FIX.fixedAt };
    expect(punchSigningPayload('abc', 'in', sent)).toBe(punchSigningPayload('abc', 'in', FIX));
  });
});

// ── The phone's own key ─────────────────────────────────────────────────────

const nodeKeyPair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const devicePublicKey: DevicePublicKey = {
    kty: 'EC',
    crv: 'P-256',
    x: String(jwk.x),
    y: String(jwk.y),
  };
  const signP1363 = (payload: string): string =>
    sign('sha256', Buffer.from(payload, 'utf8'), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    }).toString('base64url');
  const signDer = (payload: string): string =>
    sign('sha256', Buffer.from(payload, 'utf8'), privateKey).toString('base64url');
  return { devicePublicKey, signP1363, signDer };
};

describe('verifyDeviceSignature — ECDSA P-256 / SHA-256, IEEE P1363', () => {
  const payload = punchSigningPayload('Y2hhbGxlbmdl', 'in', FIX);

  it('accepts the key’s own signature over the exact text', () => {
    const key = nodeKeyPair();
    expect(verifyDeviceSignature(key.devicePublicKey, payload, key.signP1363(payload))).toBe(true);
  });

  /** The browser's side, run in node's own WebCrypto exactly as device-key.ts runs it. */
  it('accepts what WebCrypto signs with a non-extractable key, as the phone does', async () => {
    const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'sign',
      'verify',
    ]);
    const jwk = await webcrypto.subtle.exportKey('jwk', pair.publicKey);
    const signature = await webcrypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.privateKey,
      new TextEncoder().encode(payload),
    );
    const publicKey: DevicePublicKey = {
      kty: 'EC',
      crv: 'P-256',
      x: String(jwk.x),
      y: String(jwk.y),
    };
    expect(
      verifyDeviceSignature(publicKey, payload, Buffer.from(signature).toString('base64url')),
    ).toBe(true);
  });

  it('refuses the same signature over any other text — another position, kind or challenge', () => {
    const key = nodeKeyPair();
    const signature = key.signP1363(payload);
    for (const other of [
      punchSigningPayload('Y2hhbGxlbmdl', 'out', FIX),
      punchSigningPayload('Y2hhbGxlbmdm', 'in', FIX),
      punchSigningPayload('Y2hhbGxlbmdl', 'in', { ...FIX, lat: FIX.lat + 0.001 }),
    ]) {
      expect(verifyDeviceSignature(key.devicePublicKey, other, signature)).toBe(false);
    }
  });

  it('refuses another phone’s key', () => {
    const mine = nodeKeyPair();
    const theirs = nodeKeyPair();
    expect(verifyDeviceSignature(mine.devicePublicKey, payload, theirs.signP1363(payload))).toBe(
      false,
    );
  });

  it('refuses a DER signature, a truncated one and junk — and never throws', () => {
    const key = nodeKeyPair();
    const good = key.signP1363(payload);
    expect(verifyDeviceSignature(key.devicePublicKey, payload, key.signDer(payload))).toBe(false);
    expect(verifyDeviceSignature(key.devicePublicKey, payload, good.slice(0, 40))).toBe(false);
    expect(verifyDeviceSignature(key.devicePublicKey, payload, 'not base64url!')).toBe(false);
    expect(verifyDeviceSignature(key.devicePublicKey, payload, '')).toBe(false);
  });
});

describe('devicePublicKeyObject — only a P-256 public key is a phone key', () => {
  it('reads a P-256 JWK', () => {
    expect(devicePublicKeyObject(nodeKeyPair().devicePublicKey)).not.toBeNull();
  });

  it('refuses another curve, a point off the curve and junk', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey.export({
      format: 'jwk',
    });
    const asP256: DevicePublicKey = {
      kty: 'EC',
      crv: 'P-256',
      x: String(p384.x),
      y: String(p384.y),
    };
    expect(devicePublicKeyObject(asP256)).toBeNull();

    const { devicePublicKey } = nodeKeyPair();
    const offCurve: DevicePublicKey = { ...devicePublicKey, y: devicePublicKey.x };
    expect(devicePublicKeyObject(offCurve)).toBeNull();
    expect(devicePublicKeyObject({ kty: 'EC', crv: 'P-256', x: 'AAAA', y: 'BBBB' })).toBeNull();
  });
});

// ── From the phone only ─────────────────────────────────────────────────────

/** The user agents the browser's own `isPhone` spec is held to (this-device.spec.ts). */
const UA = {
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  chromeAndroidTablet:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  samsungInternet:
    'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneHomeScreen:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  ipadDesktopMode:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

describe('isPhoneUserAgent — the browser’s isPhone, on the server', () => {
  it.each([
    ['Chrome on an Android phone', UA.chromeAndroid],
    ['Samsung Internet', UA.samsungInternet],
    ['Firefox on Android', UA.firefoxAndroid],
    ['Safari on an iPhone', UA.iphoneSafari],
    ['an iPhone home-screen app', UA.iphoneHomeScreen],
  ])('%s is a phone', (_name, userAgent) => {
    expect(isPhoneUserAgent(userAgent)).toBe(true);
  });

  it.each([
    ['an Android tablet', UA.chromeAndroidTablet],
    ['an iPad', UA.ipad],
    ['an iPad asking for the desktop site', UA.ipadDesktopMode],
    ['a Windows computer', UA.windowsChrome],
  ])('%s is not', (_name, userAgent) => {
    expect(isPhoneUserAgent(userAgent)).toBe(false);
  });

  it('believes the client hint when it says «mobile» (Sec-CH-UA-Mobile: ?1)', () => {
    expect(isPhoneUserAgent(UA.chromeAndroidTablet, '?1')).toBe(true);
    expect(isPhoneUserAgent(UA.windowsChrome, '?0')).toBe(false);
  });

  it('believes a phone asking for the desktop site, of the names such a phone gives only', () => {
    const android =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
    expect(isPhoneUserAgent(UA.ipadDesktopMode, null, '1')).toBe(true);
    expect(isPhoneUserAgent(android, '?0', '1')).toBe(true);
    expect(isPhoneUserAgent(android, '?0')).toBe(false);
    for (const said of [undefined, null, '', '0', 'true']) {
      expect(isPhoneUserAgent(UA.ipadDesktopMode, null, said)).toBe(false);
    }
    for (const other of [UA.windowsChrome, UA.ipad, UA.chromeAndroidTablet, '', null]) {
      expect(isPhoneUserAgent(other, null, '1')).toBe(false);
    }
  });

  it('no user agent at all is not a phone', () => {
    expect(isPhoneUserAgent(undefined)).toBe(false);
    expect(isPhoneUserAgent(null, null)).toBe(false);
    expect(isPhoneUserAgent('')).toBe(false);
  });
});

// ── The position ────────────────────────────────────────────────────────────

describe('positionRefusal — a fresh, fine fix or none', () => {
  const now = new Date('2026-11-30T07:00:00.000Z');
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);

  it('takes a fresh fix inside the accuracy limit', () => {
    expect(positionRefusal({ accuracyMeters: 12, fixedAt: ago(5) }, now)).toBeNull();
    expect(positionRefusal({ accuracyMeters: 100, fixedAt: ago(120) }, now)).toBeNull();
    expect(positionRefusal({ accuracyMeters: 0, fixedAt: ago(-30) }, now)).toBeNull();
  });

  it('refuses a stale fix, or one from the future, as no location', () => {
    expect(positionRefusal({ accuracyMeters: 12, fixedAt: ago(121) }, now)).toBe(
      'locationUnavailable',
    );
    expect(positionRefusal({ accuracyMeters: 12, fixedAt: ago(-31) }, now)).toBe(
      'locationUnavailable',
    );
    expect(positionRefusal({ accuracyMeters: 12, fixedAt: new Date(Number.NaN) }, now)).toBe(
      'locationUnavailable',
    );
  });

  it('refuses a fix too rough to say inside or outside', () => {
    expect(positionRefusal({ accuracyMeters: 100.1, fixedAt: ago(5) }, now)).toBe('lowAccuracy');
    expect(positionRefusal({ accuracyMeters: Number.NaN, fixedAt: ago(5) }, now)).toBe(
      'lowAccuracy',
    );
  });
});

// ── The areas ───────────────────────────────────────────────────────────────

const CENTER: GeoPoint = { lat: 30.0444, lng: 31.2357 };
/** Metres per degree of latitude on the contracts' sphere. */
const M_PER_DEG = (Math.PI / 180) * 6_371_008.8;
const north = (p: GeoPoint, meters: number): GeoPoint => ({
  lat: p.lat + meters / M_PER_DEG,
  lng: p.lng,
});
const east = (p: GeoPoint, meters: number): GeoPoint => ({
  lat: p.lat,
  lng: p.lng + meters / (M_PER_DEG * Math.cos((p.lat * Math.PI) / 180)),
});

/** A 100 m square around the centre. */
const SQUARE: AreaGeometry = {
  shape: 'polygon',
  points: [
    north(east(CENTER, -50), 50),
    north(east(CENTER, 50), 50),
    north(east(CENTER, 50), -50),
    north(east(CENTER, -50), -50),
  ],
  center: null,
  radiusMeters: null,
};

const CIRCLE: AreaGeometry = { shape: 'circle', points: [], center: CENTER, radiusMeters: 100 };

describe('the areas — inside, with the edge tolerance the GPS needs', () => {
  it('measures on the ground', () => {
    expect(haversineMeters(CENTER, north(CENTER, 1000))).toBeCloseTo(1000, 3);
  });

  it('a point inside is at distance 0, on any accuracy', () => {
    expect(distanceToAreaMeters(CENTER, SQUARE)).toBe(0);
    expect(insideAreaWithTolerance(CENTER, SQUARE, 0)).toBe(true);
    expect(distanceToAreaMeters(north(CENTER, 99), CIRCLE)).toBe(0);
  });

  it('measures a polygon from its nearest edge', () => {
    expect(distanceToAreaMeters(north(CENTER, 60), SQUARE)).toBeCloseTo(10, 0);
    expect(distanceToAreaMeters(east(CENTER, -80), SQUARE)).toBeCloseTo(30, 0);
  });

  it('caps the tolerance by the fix’s own accuracy, and by 25 m', () => {
    expect(edgeToleranceMeters(5)).toBe(5);
    expect(edgeToleranceMeters(80)).toBe(MOBILE_PUNCH_EDGE_TOLERANCE_M);
    expect(edgeToleranceMeters(Number.NaN)).toBe(0);
    const tenOutside = north(CENTER, 60);
    expect(insideAreaWithTolerance(tenOutside, SQUARE, 20)).toBe(true);
    expect(insideAreaWithTolerance(tenOutside, SQUARE, 5)).toBe(false);
    expect(insideAreaWithTolerance(north(CENTER, 80), SQUARE, 100)).toBe(false);
  });

  it('a circle is radius + tolerance from its centre', () => {
    expect(insideAreaWithTolerance(north(CENTER, 110), CIRCLE, 15)).toBe(true);
    expect(insideAreaWithTolerance(north(CENTER, 110), CIRCLE, 5)).toBe(false);
    expect(insideAreaWithTolerance(north(CENTER, 130), CIRCLE, 100)).toBe(false);
    expect(distanceToAreaMeters(north(CENTER, 130), CIRCLE)).toBeCloseTo(30, 3);
  });

  it('a shape with nothing to measure contains nothing', () => {
    const noCentre: AreaGeometry = { ...CIRCLE, center: null };
    const twoPoints: AreaGeometry = { ...SQUARE, points: SQUARE.points.slice(0, 2) };
    expect(distanceToAreaMeters(CENTER, noCentre)).toBe(Infinity);
    expect(distanceToAreaMeters(CENTER, twoPoints)).toBe(Infinity);
    expect(insideAreaWithTolerance(CENTER, noCentre, 25)).toBe(false);
  });

  it('nearestArea answers the closest shape and skips the broken ones', () => {
    const far = { ...CIRCLE, center: north(CENTER, 2000), name: 'far' };
    const near = { ...CIRCLE, center: north(CENTER, 500), name: 'near' };
    const broken = { ...CIRCLE, center: null, name: 'broken' };
    const found = nearestArea(CENTER, [far, broken, near]);
    expect(found?.area.name).toBe('near');
    expect(found?.distanceMeters).toBeCloseTo(400, 3);
    expect(nearestArea(CENTER, [broken])).toBeNull();
    expect(nearestArea(CENTER, [])).toBeNull();
  });

  it('areaForPunch is the nearest area when it is near enough, else none', () => {
    const square = { ...SQUARE, name: 'square' };
    const circle = { ...CIRCLE, center: east(CENTER, 1000), name: 'circle' };
    expect(areaForPunch(CENTER, 10, [circle, square])?.area.name).toBe('square');
    expect(areaForPunch(north(CENTER, 60), 20, [circle, square])?.area.name).toBe('square');
    expect(areaForPunch(north(CENTER, 60), 5, [circle, square])).toBeNull();
    expect(areaForPunch(CENTER, 10, [])).toBeNull();
  });

  it('says before the press exactly what the punch would find, at every distance and accuracy', () => {
    const areas = [
      { ...CIRCLE, name: 'circle' },
      { ...SQUARE, name: 'square', points: SQUARE.points.map((p) => east(p, 600)) },
    ];
    for (let meters = 0; meters <= 400; meters += 5) {
      for (const accuracy of [1, 5, 10, 24, 25, 26, 60, 100]) {
        const point = north(CENTER, meters);
        const place = placeAgainstAreas(point, accuracy, areas);
        const accepted = areaForPunch(point, accuracy, areas);
        expect(place.inside).toBe(accepted !== null);
        expect(place.area?.name).toBe(nearestArea(point, areas)?.area.name);
      }
    }
  });

  it('names the nearest area with whole metres, and none when none is active', () => {
    const areas = [{ ...CIRCLE, name: 'المقر الرئيسي' }];
    expect(placeAgainstAreas(north(CENTER, 340.4), 10, areas)).toEqual({
      inside: false,
      area: { name: 'المقر الرئيسي', distanceMeters: 240 },
    });
    // Past the rim, within what the server forgives: inside, and still so many metres from it.
    expect(placeAgainstAreas(north(CENTER, 110), 15, areas)).toEqual({
      inside: true,
      area: { name: 'المقر الرئيسي', distanceMeters: 10 },
    });
    expect(placeAgainstAreas(CENTER, 10, [])).toEqual({ inside: false, area: null });
  });

  it('the first of two areas that both contain the point wins (stable order, stable answer)', () => {
    const a = { ...CIRCLE, name: 'a' };
    const b = { ...SQUARE, name: 'b' };
    expect(areaForPunch(CENTER, 10, [a, b])?.area.name).toBe('a');
    expect(areaForPunch(CENTER, 10, [b, a])?.area.name).toBe('b');
  });
});

// ── The work date ───────────────────────────────────────────────────────────

const NIGHT: WorkDateShift = { startTime: '22:00', endTime: '06:00', crossesMidnight: true };
const DAY_SHIFT: WorkDateShift = { startTime: '09:00', endTime: '17:00', crossesMidnight: false };
/** A 24-hour security day (a department's working hours), 08:00 to 08:00. */
const GUARD: WorkDateShift = { startTime: '08:00', endTime: '08:00', crossesMidnight: true };

// 2026-11-30 is Cairo standard time (UTC+2): Cairo hh:mm on the 30th is (hh-2):mm UTC.
const cairo = (day: number, hour: number, minute = 0): Date =>
  new Date(Date.UTC(2026, 10, day, hour - 2, minute));
const date = (day: number): Date => new Date(Date.UTC(2026, 10, day));
const ms = (instant: Date, plus: number): Date => new Date(instant.getTime() + plus);
/** `countedPair` over yesterday: a counted check-in, and no check-out. */
const OPEN = { arrival: { at: cairo(29, 22, 0) }, departure: null };
/** …a check-in and a check-out — a departure whose scan said `out`. */
const CLOSED = { arrival: { at: cairo(29, 22, 0) }, departure: { direction: 'out' as const } };
/**
 * …a check-in and only a LAST SCAN after it — a presence reader's, or a lunch-break code mapped to
 * `unknown`. The engine reports it as the departure until somebody checks out; it is not one.
 */
const LAST_SCAN = {
  arrival: { at: cairo(29, 22, 0) },
  departure: { direction: 'unknown' as const },
};
const NONE = { arrival: null, departure: null };

describe('workDateFor — the date whose window holds the punch: today, last night, or tomorrow', () => {
  /** No shift today: today's window is the whole calendar day, which never cuts a night short. */
  const free = { todayShift: null };

  it('is Cairo’s today, not UTC’s', () => {
    // 23:30 UTC on the 29th is 01:30 on the 30th in Cairo.
    const now = new Date(Date.UTC(2026, 10, 29, 23, 30));
    expect(workDateFor({ now, yesterdayShift: null, ...free, yesterdayCounted: null })).toEqual(
      date(30),
    );
  });

  it('a night shift checked in and not out: its check-out belongs to the night’s start date', () => {
    const now = cairo(30, 6, 5);
    expect(yesterdayStillOpen(now, NIGHT, null)).toBe(true);
    expect(yesterdayStillOpen(now, NIGHT, NIGHT)).toBe(true);
    expect(workDateFor({ now, yesterdayShift: NIGHT, ...free, yesterdayCounted: OPEN })).toEqual(
      date(29),
    );
    expect(
      workDateFor({ now, yesterdayShift: NIGHT, todayShift: NIGHT, yesterdayCounted: OPEN }),
    ).toEqual(date(29));
  });

  it('is today once the night has its check-out, or ended without a check-in', () => {
    const now = cairo(30, 6, 5);
    // A check-out with no check-in before it is counted as a departure too (the engine's
    // «انصراف فقط»): the night has its check-out.
    const checkedOutOnly = { arrival: null, departure: { direction: 'out' as const } };
    const input = { now, yesterdayShift: NIGHT, ...free };
    expect(workDateFor({ ...input, yesterdayCounted: CLOSED })).toEqual(date(30));
    expect(workDateFor({ ...input, yesterdayCounted: checkedOutOnly })).toEqual(date(30));
    expect(workDateFor({ ...input, yesterdayCounted: NONE })).toEqual(date(30));
    expect(workDateFor({ ...input, yesterdayCounted: null })).toEqual(date(30));
  });

  it('a late check-in after midnight, while the night is under way, is that night’s', () => {
    // 23:30–07:30; the person arrives at 00:05 with nothing punched yet.
    const late: WorkDateShift = { startTime: '23:30', endTime: '07:30', crossesMidnight: true };
    const now = cairo(30, 0, 5);
    expect(
      workDateFor({ now, yesterdayShift: late, todayShift: late, yesterdayCounted: NONE }),
    ).toEqual(date(29));
    // Until the shift's end: past it, a check-in is today's — once today can take one.
    expect(
      workDateFor({
        now: cairo(30, 7, 29),
        yesterdayShift: late,
        todayShift: late,
        yesterdayCounted: NONE,
      }),
    ).toEqual(date(29));
    expect(
      workDateFor({
        now: cairo(30, 7, 31),
        yesterdayShift: late,
        todayShift: null,
        yesterdayCounted: NONE,
      }),
    ).toEqual(date(30));
    // With tonight's 23:30 shift as well, 07:31 is STILL the 29th's. This expected the 30th until
    // review showed the punch was lost there: the 30th's window opens at 17:30 (23:30 − 6 h), so a
    // check-in written for the 30th at 07:31 was loaded by neither day, and tonight's real check-in
    // was refused as already recorded. The 29th is the date that can count it — as it counts a
    // reader's check-in at 07:31, eight hours after its 23:30 start.
    expect(
      workDateFor({
        now: cairo(30, 7, 31),
        yesterdayShift: late,
        todayShift: late,
        yesterdayCounted: NONE,
      }),
    ).toEqual(date(29));
    expect(punchCountsOn(cairo(30, 7, 31), date(30), late)).toBe(false);
    expect(
      workDateFor({
        now: cairo(30, 17, 30),
        yesterdayShift: late,
        todayShift: late,
        yesterdayCounted: NONE,
      }),
    ).toEqual(date(30));
    // The next night's check-in, at 23:25, is the 30th's own — not a second check-in of the 29th.
    const nextNight = cairo(30, 23, 25);
    expect(yesterdayStillOpen(nextNight, late, late)).toBe(false);
    expect(
      workDateFor({
        now: nextNight,
        yesterdayShift: late,
        todayShift: late,
        yesterdayCounted: null,
      }),
    ).toEqual(date(30));
  });

  it('is today once the night’s window closed — its end + 12 h — however it was left', () => {
    expect(yesterdayStillOpen(cairo(30, 17, 59), NIGHT, null)).toBe(true);
    // The window is the engine's, inclusive at both ends as the repository reads it: a punch at
    // 18:00 exactly is still in the 29th's window, so the 29th can still take it. (The card's own
    // window, before it read the engine's, closed one millisecond earlier.)
    expect(yesterdayStillOpen(cairo(30, 18, 0), NIGHT, null)).toBe(true);
    expect(yesterdayStillOpen(ms(cairo(30, 18, 0), 1), NIGHT, null)).toBe(false);
    const now = cairo(30, 18, 30);
    expect(workDateFor({ now, yesterdayShift: NIGHT, ...free, yesterdayCounted: OPEN })).toEqual(
      date(30),
    );
  });

  it('is today once today’s own window has begun, even with last night’s check-out missing', () => {
    // A 12-hour night, 19:00–07:00: yesterday's window would run to 19:00 today, tonight's start.
    const long: WorkDateShift = { startTime: '19:00', endTime: '07:00', crossesMidnight: true };
    // Today's window opens at 13:00 (19:00 − 6 h).
    expect(yesterdayStillOpen(cairo(30, 12, 59), long, long)).toBe(true);
    expect(yesterdayStillOpen(cairo(30, 13, 0), long, long)).toBe(false);
    // Arriving at 18:45 for tonight, the check-out of last night forgotten: tonight's check-in.
    const now = cairo(30, 18, 45);
    expect(
      workDateFor({ now, yesterdayShift: long, todayShift: long, yesterdayCounted: OPEN }),
    ).toEqual(date(30));
    // In the morning the forgotten check-out is still last night's.
    expect(
      workDateFor({
        now: cairo(30, 7, 30),
        yesterdayShift: long,
        todayShift: long,
        yesterdayCounted: OPEN,
      }),
    ).toEqual(date(29));
  });

  it('a day shift reaches back only inside its own window — the late exit after midnight', () => {
    // The engine keeps a 09:00–17:00 day's tail to the small hours (until the next day's window
    // opens at 03:00): a check-out at 01:30 after a long day is that day's. Written for the 30th, it
    // would lie outside the 30th's window and count nowhere.
    const late = cairo(30, 1, 30);
    expect(yesterdayStillOpen(late, DAY_SHIFT, DAY_SHIFT)).toBe(true);
    expect(
      workDateFor({
        now: late,
        yesterdayShift: DAY_SHIFT,
        todayShift: DAY_SHIFT,
        yesterdayCounted: OPEN,
      }),
    ).toEqual(date(29));
    // Gone home already: STILL the 29th, shown done. This expected the 30th until review showed
    // where a punch made then went: 01:30 is before the 30th's window opens (03:00), so a punch
    // written for the 30th was loaded by neither day — `computeDay` reads the window, and the 29th
    // will not take a phone punch named for the 30th — while it used up the 30th's one phone
    // check-in, and the real one at nine was refused as already recorded.
    const closedDay = { now: late, yesterdayShift: DAY_SHIFT, todayShift: DAY_SHIFT };
    expect(workDateFor({ ...closedDay, yesterdayCounted: CLOSED })).toEqual(date(29));
    expect(punchCountsOn(late, date(30), DAY_SHIFT)).toBe(false);
    expect(punchCountsOn(late, date(29), DAY_SHIFT)).toBe(true);
    // Never came: a check-in at 01:30 is sixteen and a half hours after the 29th's start, which
    // the engine gives to no day (a reader's would be dropped too). So it is nobody's yet — not
    // the 29th's arrival — and the card speaks for the 30th, held until its window opens.
    expect(workDateFor({ ...closedDay, yesterdayCounted: NONE })).toEqual(date(30));
    expect(dayOpensAt(late, date(30), DAY_SHIFT)).toEqual(cairo(30, 3, 0));
    // From 03:00 the punch is the 30th's, as the engine reads it, and at 06:05 the day shift is
    // long over.
    expect(yesterdayStillOpen(ms(cairo(30, 3, 0), -1), DAY_SHIFT, DAY_SHIFT)).toBe(true);
    expect(yesterdayStillOpen(cairo(30, 3, 0), DAY_SHIFT, DAY_SHIFT)).toBe(false);
    const now = cairo(30, 6, 5);
    expect(yesterdayStillOpen(now, DAY_SHIFT, null)).toBe(false);
    expect(
      workDateFor({ now, yesterdayShift: DAY_SHIFT, ...free, yesterdayCounted: OPEN }),
    ).toEqual(date(30));
  });

  it('a 24-hour security day: the guard’s morning check-out is the shift that is ending', () => {
    // 08:00 on the 29th to 08:00 on the 30th. The 30th's own window opens at 02:00, six hours
    // BEFORE the 29th's shift ends — the one case where that cut would fall inside a shift that is
    // still being worked. A shift that has not ended is open.
    expect(yesterdayStillOpen(cairo(30, 7, 50), GUARD, GUARD)).toBe(true);
    expect(
      workDateFor({
        now: cairo(30, 7, 50),
        yesterdayShift: GUARD,
        todayShift: GUARD,
        yesterdayCounted: OPEN,
      }),
    ).toEqual(date(29));
    // From 08:00 the 29th's shift is over — but its check-out may still come. This expected the
    // 29th closed at 08:00 sharp until review showed where the usual handover check-out went: at
    // 08:10 the card spoke for the 30th and offered only its check-in, so the 29th could not be
    // checked out from the phone, while a reader's 08:10 check-out is the 29th's (an `out` within
    // half a day of its end). The 30th's shift starts as the 29th's ends, so the guard has to
    // leave first: the 29th takes its check-out for six hours after its end, to 14:00.
    expect(yesterdayStillOpen(cairo(30, 8, 0), GUARD, GUARD)).toBe(true);
    expect(yesterdayCheckOutUntil(cairo(30, 8, 0), GUARD, GUARD)).toEqual(cairo(30, 14, 0));
    const handover = { yesterdayShift: GUARD, todayShift: GUARD };
    expect(workDateFor({ now: cairo(30, 8, 10), ...handover, yesterdayCounted: OPEN })).toEqual(
      date(29),
    );
    expect(
      workDateFor({ now: cairo(30, 8, 10), ...handover, yesterdayCounted: LAST_SCAN }),
    ).toEqual(date(29));
    // Checked out, or never checked in: the 30th's, at once.
    expect(workDateFor({ now: cairo(30, 8, 10), ...handover, yesterdayCounted: CLOSED })).toEqual(
      date(30),
    );
    expect(workDateFor({ now: cairo(30, 8, 10), ...handover, yesterdayCounted: NONE })).toEqual(
      date(30),
    );
    // Six hours after the end the forgotten check-out lets go: the 30th's.
    expect(yesterdayStillOpen(ms(cairo(30, 14, 0), -1), GUARD, GUARD)).toBe(true);
    expect(yesterdayStillOpen(cairo(30, 14, 0), GUARD, GUARD)).toBe(false);
    expect(workDateFor({ now: cairo(30, 14, 0), ...handover, yesterdayCounted: null })).toEqual(
      date(30),
    );
  });

  it('a shift whose one phone check-out is spent keeps the card for nothing', () => {
    // The guard's phone check-out at 08:00, then a reader scan with no direction from 07:58 synced:
    // the engine folds the phone's check-out into the scan, so the 29th's departure is a last scan
    // and not an `out`. The phone can make no other check-out for the 29th, so the card goes on to
    // the 30th rather than holding a check-out it could never make until 14:00.
    const spent = { ...LAST_SCAN, phoneRecorded: { in: true, out: true } };
    const handover = { now: cairo(30, 8, 10), yesterdayShift: GUARD, todayShift: GUARD };
    expect(workDateFor({ ...handover, yesterdayCounted: LAST_SCAN })).toEqual(date(29));
    expect(workDateFor({ ...handover, yesterdayCounted: spent })).toEqual(date(30));
    // The same for a check-in: a night under way whose phone check-in is spent (folded into a
    // reader's check-out) takes no other — the card does not keep it for one.
    const late: WorkDateShift = { startTime: '23:30', endTime: '07:30', crossesMidnight: true };
    const inSpent = { ...NONE, phoneRecorded: { in: true, out: false } };
    const nightUnderWay = { now: cairo(30, 0, 30), yesterdayShift: late, todayShift: null };
    expect(workDateFor({ ...nightUnderWay, yesterdayCounted: NONE })).toEqual(date(29));
    expect(workDateFor({ ...nightUnderWay, yesterdayCounted: inSpent })).toEqual(date(30));
  });

  it('a check-out a little after the shift ended is still that shift’s, until the next starts', () => {
    // 22:00–06:00 on the 29th, then the 09:00–17:00 pattern on the 30th (a rota ending). The 30th's
    // window opens at 03:00, so the night's 06:00 end fell after it — and the 06:05 check-out went
    // to the 30th as a check-out with no arrival, the 29th left with none. A reader's 06:05
    // check-out is the 29th's.
    const nightThenDay = { yesterdayShift: NIGHT, todayShift: DAY_SHIFT };
    expect(yesterdayCheckOutUntil(cairo(30, 6, 5), NIGHT, DAY_SHIFT)).toEqual(cairo(30, 9, 0));
    for (const minutes of [1, 5, 15, 30, 60, 174]) {
      const now = ms(cairo(30, 6, 0), minutes * 60_000);
      expect(yesterdayStillOpen(now, NIGHT, DAY_SHIFT)).toBe(true);
      expect(workDateFor({ now, ...nightThenDay, yesterdayCounted: OPEN })).toEqual(date(29));
    }
    // From the day shift's 09:00 start a press is the person arriving for it, the night's check-out
    // forgotten: the 30th's check-in.
    expect(yesterdayStillOpen(cairo(30, 9, 0), NIGHT, DAY_SHIFT)).toBe(false);
    expect(workDateFor({ now: cairo(30, 9, 0), ...nightThenDay, yesterdayCounted: null })).toEqual(
      date(30),
    );
    // Nothing counted on the night: a check-in after its end is the 30th's, as before.
    expect(workDateFor({ now: cairo(30, 6, 5), ...nightThenDay, yesterdayCounted: NONE })).toEqual(
      date(30),
    );
    // The next shift six hours or more away: the six hours are the limit (19:00–07:00 twice, the
    // 30th's window opening at 13:00 — the same instant).
    const LONG: WorkDateShift = { startTime: '19:00', endTime: '07:00', crossesMidnight: true };
    expect(yesterdayCheckOutUntil(cairo(30, 8, 0), LONG, LONG)).toEqual(cairo(30, 13, 0));
    // A 24-hour guard's last day before a 09:00 day: until 09:00.
    expect(yesterdayCheckOutUntil(cairo(30, 8, 30), GUARD, DAY_SHIFT)).toEqual(cairo(30, 9, 0));
    expect(
      workDateFor({
        now: cairo(30, 8, 30),
        yesterdayShift: GUARD,
        todayShift: DAY_SHIFT,
        yesterdayCounted: OPEN,
      }),
    ).toEqual(date(29));
  });

  it('a 24-hour security day: a check-in near the end of a shift not worked opens the next', () => {
    // The guard was off on the 29th and arrives at 07:47 on the 30th for the 30th's 08:00 start.
    // The 29th's shift is formally still running, but a check-in 23 h 47 min after its start is
    // not that shift's late arrival: the engine gives a check-in to the day whose start it is
    // within half a day of, and so does the card.
    expect(
      workDateFor({
        now: cairo(30, 7, 47),
        yesterdayShift: GUARD,
        todayShift: GUARD,
        yesterdayCounted: NONE,
      }),
    ).toEqual(date(30));
  });
  it('before today’s window opens, a punch can only be last night’s — however it was left', () => {
    // 22:00–06:00 on both nights. At 06:05 on the 30th the 30th's window has not opened (16:00):
    // `computeDay` would never load a punch written for the 30th now, and the 29th takes no phone
    // punch named for another date. Until 16:00 the 29th is the only date that can count it.
    const now = cairo(30, 6, 5);
    expect(punchCountsOn(now, date(30), NIGHT)).toBe(false);
    expect(punchCountsOn(now, date(29), NIGHT)).toBe(true);
    const night = { now, yesterdayShift: NIGHT, todayShift: NIGHT };
    // Checked out: the night is shown done, and the 30th's check-in waits for its window. (With
    // the 30th written here, the punch was counted by nobody.)
    expect(workDateFor({ ...night, yesterdayCounted: CLOSED })).toEqual(date(29));
    // Forgot to check in last night: «تسجيل حضور» now is the 29th's — a reader's check-in at 06:05
    // is the 29th's too (within half a day of 22:00) — and does not use up tonight's check-in.
    expect(workDateFor({ ...night, yesterdayCounted: NONE })).toEqual(date(29));
    // At 11:00 a check-in is thirteen hours after last night's start: the engine gives it to no
    // day, so neither does the card — it speaks for the 30th, held until its window opens.
    const late = { ...night, now: cairo(30, 11, 0) };
    expect(workDateFor({ ...late, yesterdayCounted: NONE })).toEqual(date(30));
    expect(dayOpensAt(late.now, date(30), NIGHT)).toEqual(cairo(30, 16, 0));
    // …while a night with its check-in still takes the check-out then.
    expect(workDateFor({ ...late, yesterdayCounted: OPEN })).toEqual(date(29));
    const tonight = cairo(30, 22, 0);
    expect(yesterdayStillOpen(tonight, NIGHT, NIGHT)).toBe(false);
    expect(
      workDateFor({
        now: tonight,
        yesterdayShift: NIGHT,
        todayShift: NIGHT,
        yesterdayCounted: null,
      }),
    ).toEqual(date(30));
    // With no expectation today, the 30th is the calendar day, open since midnight: the 30th's.
    expect(workDateFor({ ...night, todayShift: null, yesterdayCounted: CLOSED })).toEqual(date(30));
  });

  it('a night whose only departure is a last scan, not a check-out, still waits for one', () => {
    // Phone check-in at 22:00, a presence reader's scan at 02:00: the engine reports that scan as
    // the departure until a check-out comes. It closed nothing, so the morning check-out is the
    // night's — even with no hours today, when the 30th's calendar day is already open.
    const now = cairo(30, 6, 30);
    expect(
      workDateFor({ now, yesterdayShift: NIGHT, todayShift: null, yesterdayCounted: LAST_SCAN }),
    ).toEqual(date(29));
    // A 24-hour guard: in at 08:00 on the 29th, a presence scan at 20:00. At 07:50 on the 30th —
    // the 30th's window open since 02:00 — the check-out is still the 29th's. Written for the
    // 30th, it took the 30th's check-out and left the 29th twelve hours short.
    const guard = { now: cairo(30, 7, 50), yesterdayShift: GUARD, todayShift: GUARD };
    expect(workDateFor({ ...guard, yesterdayCounted: LAST_SCAN })).toEqual(date(29));
    expect(workDateFor({ ...guard, yesterdayCounted: CLOSED })).toEqual(date(30));
  });

  it('once an early-morning shift’s window is over, the punch is tomorrow’s shift starting', () => {
    // 00:00–08:00, not crossing midnight: the engine hands everything from 18:00 to the next day
    // (that day's start − 6 h), so a check-in at 23:50 is the next day's. Written for today, it
    // would be counted by nobody — every night.
    const EARLY: WorkDateShift = { startTime: '00:00', endTime: '08:00', crossesMidnight: false };
    const now = cairo(29, 23, 50);
    expect(punchCountsOn(now, date(29), EARLY)).toBe(false);
    expect(punchCountsOn(now, date(30), EARLY)).toBe(true);
    const early = { yesterdayShift: EARLY, todayShift: EARLY, yesterdayCounted: null };
    expect(workDateFor({ now, ...early })).toEqual(date(30));
    expect(workDateFor({ now: cairo(29, 17, 59), ...early })).toEqual(date(29));
  });

  it('between two expectations that leave a gap, no date takes a punch until today’s opens', () => {
    // No hours anywhere yesterday, and a 22:00–06:00 assignment beginning tonight. At 10:00 no
    // date's window holds a punch: yesterday was the calendar day, over at midnight, and tonight's
    // opens at 16:00. The card speaks for today and holds its button until then.
    const now = cairo(30, 10, 0);
    const chosen = workDateFor({
      now,
      yesterdayShift: null,
      todayShift: NIGHT,
      yesterdayCounted: null,
    });
    expect(chosen).toEqual(date(30));
    expect(punchCountsOn(now, chosen, NIGHT)).toBe(false);
    expect(dayOpensAt(now, chosen, NIGHT)).toEqual(cairo(30, 16, 0));
    expect(dayOpensAt(cairo(30, 16, 0), chosen, NIGHT)).toBeNull();
    // A day with no expectation is the calendar day: open from its first instant.
    expect(dayOpensAt(cairo(30, 0, 0), date(30), null)).toBeNull();
  });

  it('never names a date whose window does not hold the punch — unless no date’s does yet', () => {
    // The property every rule above serves, swept: an instant every 25 minutes of the 30th, every
    // pair of expectations (tomorrow expecting what today does), and every state the 29th can be
    // in — read only while the 29th can still be open, as the service reads it.
    const EARLY: WorkDateShift = { startTime: '00:00', endTime: '08:00', crossesMidnight: false };
    const LONG: WorkDateShift = { startTime: '19:00', endTime: '07:00', crossesMidnight: true };
    const shifts = [null, NIGHT, DAY_SHIFT, GUARD, EARLY, LONG];
    const states = [OPEN, CLOSED, LAST_SCAN, NONE];
    const misses: string[] = [];
    for (let minute = 0; minute < 24 * 60; minute += 25) {
      const now = cairo(30, 0, minute);
      for (const yesterdayShift of shifts) {
        for (const todayShift of shifts) {
          const read = yesterdayStillOpen(now, yesterdayShift, todayShift);
          for (const counted of states) {
            const chosen = workDateFor({
              now,
              yesterdayShift,
              todayShift,
              yesterdayCounted: read ? counted : null,
            });
            const shiftOf = (d: Date): WorkDateShift | null =>
              d.getTime() === date(29).getTime() ? yesterdayShift : todayShift;
            const holds = punchCountsOn(now, chosen, shiftOf(chosen));
            const waits = dayOpensAt(now, chosen, shiftOf(chosen)) !== null;
            // Waiting is right only when no date can count what the card would offer: no window
            // holds the punch — or only the 29th's, for a check-in the engine would not give it
            // (nothing counted there, more than half a day after its start).
            const yesterdayTakesIt =
              yesterdayShift !== null &&
              punchCountsOn(now, date(29), yesterdayShift) &&
              !(
                read &&
                counted === NONE &&
                now.getTime() - shiftWindow(date(29), yesterdayShift).start.getTime() >
                  12 * 60 * 60 * 1000
              );
            const otherTakesIt = [date(30), date(31)].some(
              (d) => d.getTime() !== chosen.getTime() && punchCountsOn(now, d, todayShift),
            );
            if (!holds && (!waits || yesterdayTakesIt || otherTakesIt)) {
              misses.push(
                `${now.toISOString()} ${JSON.stringify([yesterdayShift, todayShift, counted])} → ${chosen.toISOString()}`,
              );
            }
          }
        }
      }
    }
    expect(misses).toEqual([]);
  });
});

describe('a punch the engine would fold into the last scan is not written — punchHeldBack', () => {
  // 09:00–17:00 on the 30th, the organization's gap at its default of 10 minutes.
  const scan = (
    at: Date,
    direction: 'in' | 'out' | 'unknown',
    source: 'device' | 'mobile' = 'device',
  ) => ({
    at,
    direction,
    source,
    branchIdAtPunch: null,
    workDate: source === 'mobile' ? date(30) : null,
  });
  const held = (kind: 'in' | 'out', now: Date, punches: ReturnType<typeof scan>[], gap = 10) =>
    punchHeldBack({ kind, now, punches, minPunchGapMinutes: gap });

  it('a reader check-out pressed by mistake on arrival swallows a phone check-in after it', () => {
    // The review's case: the engine folds the 08:55 check-in into the reader's 08:50 scan, so the
    // day read «انصراف فقط» 08:50 all day while the check-in held the date's one phone check-in.
    const punches = [scan(cairo(30, 8, 50), 'out')];
    expect(held('in', cairo(30, 8, 55), punches)).toBe('held');
    expect(retapOpensAt(cairo(30, 8, 55), punches, 10)).toEqual(cairo(30, 9, 0));
    expect(held('in', cairo(30, 9, 0), punches)).toBeNull();
    expect(retapOpensAt(cairo(30, 9, 0), punches, 10)).toBeNull();
  });

  it('a reader scan with no direction at the exit swallows a phone check-out after it', () => {
    const punches = [scan(cairo(30, 8, 0), 'in'), scan(cairo(30, 16, 58), 'unknown')];
    expect(held('out', cairo(30, 17, 3), punches)).toBe('held');
    expect(retapOpensAt(cairo(30, 17, 3), punches, 10)).toEqual(cairo(30, 17, 8));
    expect(held('out', cairo(30, 17, 8), punches)).toBeNull();
    // A lunch-break scan at 13:00 and a check-out pressed at 13:05: folded, so not written — the
    // real one at 17:00 is then the day's.
    const lunch = [scan(cairo(30, 8, 55), 'in', 'mobile'), scan(cairo(30, 13, 0), 'unknown')];
    expect(held('out', cairo(30, 13, 5), lunch)).toBe('held');
    expect(held('out', cairo(30, 17, 0), lunch)).toBeNull();
  });

  it('a check-out right after the check-in is the check-in again — measured from the last scan', () => {
    const punches = [scan(cairo(30, 9, 0), 'in', 'mobile')];
    expect(held('out', cairo(30, 9, 5), punches)).toBe('held');
    // Exactly the gap apart is two visits to the engine: written, and counted.
    expect(held('out', cairo(30, 9, 10), punches)).toBeNull();
    // The gap switched off holds nothing back.
    expect(held('out', cairo(30, 9, 1), punches, 0)).toBeNull();
    expect(retapOpensAt(cairo(30, 9, 1), punches, 0)).toBeNull();
    // Measured from the LAST kept scan, not the check-in: a reader's «حضور» at 12:00 is a repeat,
    // and a check-out at 12:05 would be folded into it.
    const repeat = [...punches, scan(cairo(30, 12, 0), 'in')];
    expect(held('out', cairo(30, 12, 5), repeat)).toBe('held');
    expect(retapOpensAt(cairo(30, 12, 5), repeat, 10)).toEqual(cairo(30, 12, 10));
  });

  it('a punch the day does not lack is written — recorded, as the owner ruled', () => {
    // «بس هنسجلها عادى»: a phone check-in after the reader's, a check-out after one — from a card
    // read before the reader's scan arrived — is kept as a repeat, even inside the gap.
    const checkedIn = [scan(cairo(30, 8, 40), 'in')];
    expect(held('in', cairo(30, 8, 45), checkedIn)).toBeNull();
    const checkedOut = [...checkedIn, scan(cairo(30, 17, 0), 'out')];
    expect(held('out', cairo(30, 17, 5), checkedOut)).toBeNull();
    // Nothing scanned yet: nothing to fold into.
    expect(held('in', cairo(30, 9, 0), [])).toBeNull();
    expect(retapOpensAt(cairo(30, 9, 0), [], 10)).toBeNull();
  });

  it('a check-out for a day with no check-in comes from a card that is out of date', () => {
    // The card offers a check-out only over a check-in. Written, it would spend the date's one
    // phone check-out on a punch before the arrival, which the engine never counts as the departure.
    expect(held('out', cairo(30, 3, 1), [])).toBe('stale');
    expect(held('out', cairo(30, 9, 30), [scan(cairo(30, 8, 50), 'out')])).toBe('stale');
  });

  it('says which of the date’s phone punches are already recorded, counted or not', () => {
    expect(phoneRecordedOf([])).toEqual({ in: false, out: false });
    expect(
      phoneRecordedOf([
        scan(cairo(30, 9, 0), 'in', 'mobile'),
        scan(cairo(30, 17, 0), 'unknown'),
        scan(cairo(30, 17, 5), 'out', 'mobile'),
      ]),
    ).toEqual({ in: true, out: true });
    expect(phoneRecordedOf([scan(cairo(30, 9, 0), 'in'), scan(cairo(30, 17, 0), 'out')])).toEqual({
      in: false,
      out: false,
    });
  });
});

describe('the window the card reads is the engine’s — punchWindowFor', () => {
  it('a day shift: start − 6 h, to the last instant before the next day’s window', () => {
    // Not «end + 12 h» (05:00 the next morning) as the card's own window once read it: from 03:00
    // the next day has a better claim, and a punch belongs to one day.
    const window = punchWindowFor(date(30), DAY_SHIFT);
    expect(window.from.toISOString()).toBe('2026-11-30T01:00:00.000Z'); // 03:00 Cairo
    expect(window.to.toISOString()).toBe('2026-12-01T00:59:59.999Z'); // 02:59:59.999 next day
  });

  it('runs to the next day for a night shift', () => {
    const window = punchWindowFor(date(29), NIGHT);
    expect(window.from.toISOString()).toBe('2026-11-29T14:00:00.000Z'); // 16:00 Cairo
    expect(window.to.toISOString()).toBe('2026-11-30T16:00:00.000Z'); // 18:00 Cairo next day
  });

  it('is the Cairo calendar day when there is no expectation', () => {
    const window = punchWindowFor(date(30), null);
    expect(window.from.toISOString()).toBe('2026-11-29T22:00:00.000Z');
    expect(window.to.toISOString()).toBe('2026-11-30T21:59:59.999Z');
  });
});

describe('no expectation at all — working times switched off, the scans say which day it is', () => {
  /** What the card is asked at `now`, nobody having any hours. */
  const asked = (
    now: Date,
    yesterdayCounted: WorkDateInput['yesterdayCounted'],
    more: Pick<WorkDateInput, 'departmentHours' | 'arrivedTodayAt'> = {},
  ) => workDateFor({ now, yesterdayShift: null, todayShift: null, yesterdayCounted, ...more });
  const inAt = (at: Date) => ({ arrival: { at }, departure: null });
  const inAndOut = (at: Date, out: Date) => ({
    arrival: { at },
    departure: { direction: 'out' as const, at: out },
  });

  it('reads yesterday’s punches, there being no hours to say it is over', () => {
    expect(yesterdayStillOpen(cairo(30, 8, 0), null, null)).toBe(true);
  });

  it('a night worker checks out of last night in the morning', () => {
    expect(asked(cairo(30, 8, 0), inAt(cairo(29, 20, 0)))).toEqual(date(29));
    expect(punchCountsOn(cairo(30, 8, 0), date(29), null)).toBe(true);
  });

  it('somebody in at nine and out after midnight checks out of the day they worked', () => {
    expect(asked(cairo(30, 0, 30), inAt(cairo(29, 9, 0)))).toEqual(date(29));
  });

  it('a check-out forgotten yesterday never blocks this morning’s check-in', () => {
    expect(asked(cairo(30, 8, 55), inAt(cairo(29, 9, 0)))).toEqual(date(30));
  });

  it('nor one forgotten in the afternoon or the evening', () => {
    expect(asked(cairo(30, 7, 55), inAt(cairo(29, 14, 30)))).toEqual(date(30));
    expect(asked(cairo(30, 8, 0), inAt(cairo(29, 16, 0)))).toEqual(date(30));
    // Fourteen hours is still a duty; and until three in the morning nobody is arriving.
    expect(asked(cairo(30, 6, 0), inAt(cairo(29, 16, 0)))).toEqual(date(29));
    expect(asked(cairo(30, 2, 59), inAt(cairo(29, 9, 0)))).toEqual(date(29));
    expect(asked(cairo(30, 3, 0), inAt(cairo(29, 9, 0)))).toEqual(date(30));
  });

  it('a check-in at the reader this morning does not take last night’s check-out off the card', () => {
    // The reader at the exit left on «حضور»: the night is still to be closed.
    const night = inAt(cairo(29, 20, 0));
    const arrivedTodayAt = cairo(30, 7, 55);
    expect(asked(cairo(30, 8, 0), night, { arrivedTodayAt })).toEqual(date(29));
    expect(asked(cairo(30, 10, 1), night, { arrivedTodayAt })).toEqual(date(30));
  });

  it('a guard in for the new duty has half an hour to check out of the old one', () => {
    const duty = inAt(cairo(29, 8, 0));
    const more = { departmentHours: 24, arrivedTodayAt: cairo(30, 7, 58) };
    expect(asked(cairo(30, 8, 5), duty, more)).toEqual(date(29));
    expect(asked(cairo(30, 8, 28), duty, more)).toEqual(date(30));
  });

  it('a night closed, and today already arrived at: the card is today’s at once', () => {
    const night = inAndOut(cairo(29, 20, 0), cairo(30, 8, 0));
    expect(asked(cairo(30, 8, 20), night, { arrivedTodayAt: cairo(30, 8, 15) })).toEqual(date(30));
  });

  it('yesterday already checked out, or with nothing on it, leaves the card on today', () => {
    expect(asked(cairo(30, 0, 5), inAndOut(cairo(29, 9, 0), cairo(29, 23, 58)))).toEqual(date(30));
    expect(asked(cairo(30, 8, 10), NONE)).toEqual(date(30));
  });

  it('a night just checked out of is shown as done for half an hour, then the card is today’s', () => {
    const night = inAndOut(cairo(29, 20, 0), cairo(30, 8, 0));
    expect(asked(cairo(30, 8, 29), night)).toEqual(date(29));
    expect(asked(cairo(30, 8, 30), night)).toEqual(date(30));
  });

  it('a guard whose department works 24 hours checks out after all of them', () => {
    const guard = { departmentHours: 24 };
    expect(asked(cairo(30, 8, 10), inAt(cairo(29, 8, 0)), guard)).toEqual(date(29));
    expect(asked(cairo(30, 10, 10), inAt(cairo(29, 8, 0)), guard)).toEqual(date(30));
  });

  it('and is offered the next duty’s check-in at once, with no half hour of «done»', () => {
    const duty = inAndOut(cairo(29, 8, 0), cairo(30, 8, 0));
    expect(asked(cairo(30, 8, 1), duty, { departmentHours: 24 })).toEqual(date(30));
    expect(asked(cairo(30, 8, 1), duty, { departmentHours: 8 })).toEqual(date(29));
  });

  it('holds no button: the day is open from its first minute', () => {
    expect(dayOpensAt(cairo(30, 1, 30), date(30), null)).toBeNull();
    expect(punchCountsOn(cairo(30, 1, 30), date(30), null)).toBe(true);
  });
});

// ── The card's words ────────────────────────────────────────────────────────

describe('originOf — where a counted punch came from, as the employee reads it', () => {
  it.each<[AttendancePunchSource, string]>([
    ['mobile', 'mobile'],
    ['device', 'device'],
    ['regularization', 'correction'],
    ['manual', 'manual'],
    ['web', 'manual'],
  ])('%s → %s', (source, origin) => {
    expect(originOf(source)).toBe(origin);
  });
});

describe('toMyPunch — a counted punch on the card', () => {
  const AREA = '0123456789abcdef01234567';
  const names = new Map([[AREA, 'المقر الرئيسي']]);
  const at = new Date('2026-11-30T06:58:00.000Z');

  it('names the area of a phone punch', () => {
    expect(toMyPunch({ at, direction: 'in', source: 'mobile', areaId: AREA }, names)).toEqual({
      at: '2026-11-30T06:58:00.000Z',
      origin: 'mobile',
      areaName: 'المقر الرئيسي',
      direction: 'in',
    });
  });

  it('names no area for any other origin, and none it cannot find', () => {
    expect(
      toMyPunch({ at, direction: 'in', source: 'device', areaId: AREA }, names)?.areaName,
    ).toBeNull();
    expect(
      toMyPunch(
        { at, direction: 'out', source: 'mobile', areaId: 'ffffffffffffffffffffffff' },
        names,
      ),
    ).toEqual({
      at: '2026-11-30T06:58:00.000Z',
      origin: 'mobile',
      areaName: null,
      direction: 'out',
    });
    expect(
      toMyPunch({ at, direction: 'in', source: 'mobile', areaId: null }, names)?.areaName,
    ).toBeNull();
  });

  it('carries what the scan said, so the card can tell a check-out from a last scan', () => {
    // A lunch-break code at 13:00 is the engine's departure until somebody checks out — and the
    // card keeps the check-out open while it is (`MyPunchDto.direction`).
    expect(
      toMyPunch({ at, direction: 'unknown', source: 'device', areaId: null }, names)?.direction,
    ).toBe('unknown');
  });

  it('no punch is no punch', () => {
    expect(toMyPunch(null, names)).toBeNull();
  });

  it('asks only for the areas of counted phone punches, once each', () => {
    expect(
      areaIdsOf([
        { at, direction: 'in', source: 'mobile', areaId: AREA },
        { at, direction: 'out', source: 'mobile', areaId: AREA },
        { at, direction: 'unknown', source: 'device', areaId: 'ffffffffffffffffffffffff' },
        null,
      ]),
    ).toEqual([AREA]);
  });
});

// ── The punch's own checks ──────────────────────────────────────────────────

describe('bindingRefusal — a phone, a registered phone, that phone', () => {
  const device = { keyId: 'key-of-the-registered-phone', credentialId: 'credential-A' };
  const sent = {
    phone: true,
    device,
    keyId: device.keyId,
    credentialId: device.credentialId,
    rawCredentialId: device.credentialId,
  };

  it('lets the registered phone through to the fingerprint', () => {
    expect(bindingRefusal(sent)).toBeNull();
  });

  it('refuses a computer before anything else — even one naming the right phone', () => {
    expect(bindingRefusal({ ...sent, phone: false })).toBe('notAPhone');
    expect(bindingRefusal({ ...sent, phone: false, device: null })).toBe('notAPhone');
  });

  it('refuses a person with no registered phone', () => {
    expect(bindingRefusal({ ...sent, device: null })).toBe('deviceNotRegistered');
  });

  it('refuses another phone’s key, or another credential, as another phone', () => {
    expect(bindingRefusal({ ...sent, keyId: 'key-of-some-other-phone' })).toBe('deviceMismatch');
    expect(bindingRefusal({ ...sent, credentialId: 'credential-B' })).toBe('deviceMismatch');
    expect(bindingRefusal({ ...sent, rawCredentialId: 'credential-B' })).toBe('deviceMismatch');
  });

  it('binds a challenge to its kind', () => {
    expect(punchPurpose('in')).toBe('punch-in');
    expect(punchPurpose('out')).toBe('punch-out');
  });
});
