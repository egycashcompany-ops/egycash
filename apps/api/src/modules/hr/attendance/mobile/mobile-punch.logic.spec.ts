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
  attributionWindow,
  bindingRefusal,
  devicePublicKeyObject,
  distanceToAreaMeters,
  edgeToleranceMeters,
  haversineMeters,
  insideAreaWithTolerance,
  isPhoneUserAgent,
  nearestArea,
  originOf,
  positionRefusal,
  punchPurpose,
  punchSigningPayload,
  toMyPunch,
  verifyDeviceSignature,
  workDateFor,
  yesterdayStillOpen,
  type AreaGeometry,
  type WorkDateShift,
} from './mobile-punch.logic';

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

// 2026-11-30 is Cairo standard time (UTC+2): Cairo hh:mm on the 30th is (hh-2):mm UTC.
const cairo = (day: number, hour: number, minute = 0): Date =>
  new Date(Date.UTC(2026, 10, day, hour - 2, minute));
const date = (day: number): Date => new Date(Date.UTC(2026, 10, day));
const OPEN = { checkIn: { at: 'x' }, checkOut: null };

describe('workDateFor — today, unless last night is still open', () => {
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
    const closed = { checkIn: { at: 'x' }, checkOut: { at: 'y' } };
    const none = { checkIn: null, checkOut: null };
    const input = { now, yesterdayShift: NIGHT, ...free };
    expect(workDateFor({ ...input, yesterdayCounted: closed })).toEqual(date(30));
    expect(workDateFor({ ...input, yesterdayCounted: none })).toEqual(date(30));
    expect(workDateFor({ ...input, yesterdayCounted: null })).toEqual(date(30));
  });

  it('a late check-in after midnight, while the night is under way, is that night’s', () => {
    // 23:30–07:30; the person arrives at 00:05 with nothing punched yet.
    const late: WorkDateShift = { startTime: '23:30', endTime: '07:30', crossesMidnight: true };
    const none = { checkIn: null, checkOut: null };
    const now = cairo(30, 0, 5);
    expect(
      workDateFor({ now, yesterdayShift: late, todayShift: late, yesterdayCounted: none }),
    ).toEqual(date(29));
    // Until the shift's end: past it, a check-in is today's.
    expect(
      workDateFor({
        now: cairo(30, 7, 29),
        yesterdayShift: late,
        todayShift: late,
        yesterdayCounted: none,
      }),
    ).toEqual(date(29));
    expect(
      workDateFor({
        now: cairo(30, 7, 31),
        yesterdayShift: late,
        todayShift: late,
        yesterdayCounted: none,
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
    expect(yesterdayStillOpen(cairo(30, 18, 0), NIGHT, null)).toBe(false);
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

  it('a day shift never reaches back to yesterday', () => {
    const now = cairo(30, 6, 5);
    expect(yesterdayStillOpen(now, DAY_SHIFT, null)).toBe(false);
    expect(
      workDateFor({ now, yesterdayShift: DAY_SHIFT, ...free, yesterdayCounted: OPEN }),
    ).toEqual(date(30));
  });
});

describe('attributionWindow — the punches a work date reads', () => {
  it('is the shift window with the engine’s margins: start − 6 h to end + 12 h', () => {
    const window = attributionWindow(date(30), DAY_SHIFT);
    expect(window.from.toISOString()).toBe('2026-11-30T01:00:00.000Z'); // 03:00 Cairo
    expect(window.to.toISOString()).toBe('2026-12-01T03:00:00.000Z'); // 05:00 Cairo next day
  });

  it('runs to the next day for a night shift', () => {
    const window = attributionWindow(date(29), NIGHT);
    expect(window.from.toISOString()).toBe('2026-11-29T14:00:00.000Z'); // 16:00 Cairo
    expect(window.to.toISOString()).toBe('2026-11-30T16:00:00.000Z'); // 18:00 Cairo next day
  });

  it('is the Cairo calendar day when there is no shift', () => {
    const window = attributionWindow(date(30), null);
    expect(window.from.toISOString()).toBe('2026-11-29T22:00:00.000Z');
    expect(window.to.toISOString()).toBe('2026-11-30T21:59:59.999Z');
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
    expect(toMyPunch({ at, source: 'mobile', areaId: AREA }, names)).toEqual({
      at: '2026-11-30T06:58:00.000Z',
      origin: 'mobile',
      areaName: 'المقر الرئيسي',
    });
  });

  it('names no area for any other origin, and none it cannot find', () => {
    expect(toMyPunch({ at, source: 'device', areaId: AREA }, names)?.areaName).toBeNull();
    expect(toMyPunch({ at, source: 'mobile', areaId: 'ffffffffffffffffffffffff' }, names)).toEqual({
      at: '2026-11-30T06:58:00.000Z',
      origin: 'mobile',
      areaName: null,
    });
    expect(toMyPunch({ at, source: 'mobile', areaId: null }, names)?.areaName).toBeNull();
  });

  it('no punch is no punch', () => {
    expect(toMyPunch(null, names)).toBeNull();
  });

  it('asks only for the areas of counted phone punches, once each', () => {
    expect(
      areaIdsOf([
        { at, source: 'mobile', areaId: AREA },
        { at, source: 'mobile', areaId: AREA },
        { at, source: 'device', areaId: 'ffffffffffffffffffffffff' },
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
