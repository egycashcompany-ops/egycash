// The employee's phone check-in (D13), end to end through the service — with a real phone.
//
// The phone is a software authenticator with a real P-256 credential (tests/integration/helpers)
// plus a real P-256 device key signing exactly what the browser signs, and the challenges live in
// the in-memory cache the test runtime uses: the fingerprint, the device signature and single use
// are the real checks. What is stubbed is the storage around them — employees, shifts, punches,
// phones, attempts, areas — kept in memory with the database's unique rules, plus audit, the event
// bus, the settings and the day recompute, so every decision the service takes is visible here.
// The engine's own pieces the card reads its day with — the window, the attribution, the counting —
// are the real ones, so the card is checked against the very rules the day row is derived by.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  type DevicePublicKey,
  type MobilePosition,
  type MobilePunchKind,
} from '@ecms/contracts';
import { SoftAuthenticator } from '../../../../../tests/integration/helpers/soft-authenticator';
import { type AuthContext } from '../../../../shared/types';
import { relyingParty } from '../../../../platform/auth/webauthn-shared';
import type * as AttendanceCredentialModule from '../../../../platform/auth/attendance-credential';
import type * as DeriveDayModule from '../day-records/derive-day';
import type * as ScanPairingModule from '../day-records/scan-pairing';
import { punchSigningPayload } from './mobile-punch.logic';
import { type MobileClient } from './mobile-punch.service';

type Row = Record<string, unknown> & { _id: Types.ObjectId };

const world = vi.hoisted(() => ({
  employees: new Map<string, Record<string, unknown>>(),
  shifts: new Map<string, Record<string, unknown>>(),
  /** The shift id worked on a date (`YYYY-MM-DD`), or the default for every other date. */
  shiftByDate: new Map<string, string | null>(),
  defaultShiftId: null as string | null,
  /**
   * The department's hours or the branch's default pattern (`defaultPatternFor`), for whoever has
   * no assignment — null, as when the pattern is switched off.
   */
  pattern: null as Record<string, unknown> | null,
  /** `hr.attendance.workingTimesEnabled` — in force here, as every shift below needs it to be. */
  workingTimes: true,
  /** The organization's `hr.attendance.minPunchGapMinutes`. */
  minPunchGapMinutes: 10,
  devices: [] as Record<string, unknown>[],
  punches: [] as Record<string, unknown>[],
  attempts: [] as Record<string, unknown>[],
  areas: [] as Record<string, unknown>[],
  audit: [] as {
    entityRef: { entityType: string };
    action: string;
    changes?: { field: string; old: unknown; new: unknown }[];
  }[],
  events: [] as { name: string; payload: Record<string, unknown> }[],
  computed: [] as { employeeId: string; workDate: string }[],
  computeOutcome: 'row' as 'row' | 'frozen' | 'throw',
  /** Another registration for the same person lands between the check and the write. */
  concurrentRegistration: false,
  /** HR removes the phone between the check and the write. */
  removedMeanwhile: false,
  indexesReady: 0,
}));

const iso = (date: Date): string => date.toISOString().slice(0, 10);

vi.mock('../../employee-management/employees', () => ({
  employeeRepository: {
    findByUserIdSystem: async (userId: string) => world.employees.get(userId) ?? null,
  },
}));
vi.mock('../assignments', () => ({
  shiftAssignmentService: {
    resolveShiftIdForDate: async (_employeeId: string, date: Date) => {
      const key = date.toISOString().slice(0, 10);
      return world.shiftByDate.has(key) ? world.shiftByDate.get(key) : world.defaultShiftId;
    },
  },
}));
vi.mock('../shifts', () => ({
  shiftRepository: { findById: async (id: string) => world.shifts.get(id) ?? null },
}));
vi.mock('../punches', async () => {
  const { Types: T } = await import('mongoose');
  const { ConflictError: Conflict } = await import('../../../../shared/errors');
  return {
    punchRepository: {
      create: async (data: Record<string, unknown>) => {
        // ux_mobile_employee_workDate_direction, partial on source 'mobile', supersededBy null.
        const taken = world.punches.some(
          (p) =>
            p['source'] === 'mobile' &&
            data['source'] === 'mobile' &&
            p['supersededBy'] === null &&
            String(p['employeeId']) === String(data['employeeId']) &&
            String(p['workDate']) === String(data['workDate']) &&
            p['direction'] === data['direction'],
        );
        if (taken) throw new Conflict('Duplicate resource');
        const row = { ...data, _id: new T.ObjectId(), createdAt: new Date() };
        world.punches.push(row);
        return row;
      },
      listForWindow: async (employeeId: unknown, from: Date, to: Date) =>
        world.punches
          .filter(
            (p) =>
              String(p['employeeId']) === String(employeeId) &&
              (p['supersededBy'] ?? null) === null &&
              (p['at'] as Date).getTime() >= from.getTime() &&
              (p['at'] as Date).getTime() <= to.getTime(),
          )
          .sort((a, b) => (a['at'] as Date).getTime() - (b['at'] as Date).getTime()),
    },
  };
});
vi.mock('../day-records', async () => {
  const { attributePunches, countedPair, punchWindowFor } = await vi.importActual<
    typeof DeriveDayModule
  >('../day-records/derive-day');
  const pairing = await vi.importActual<typeof ScanPairingModule>('../day-records/scan-pairing');
  return {
    ...pairing,
    workingTimesEnabled: async () => world.workingTimes,
    departmentHoursMap: async () => ({}),
    attributePunches,
    countedPair,
    punchWindowFor,
    defaultPatternFor: async () => world.pattern,
    dayRecordService: {
      computeDay: async (employeeId: string, workDate: Date) => {
        world.computed.push({ employeeId, workDate: workDate.toISOString().slice(0, 10) });
        if (world.computeOutcome === 'throw') throw new Error('engine down');
        return world.computeOutcome === 'frozen' ? 'frozen' : { employeeId, workDate };
      },
    },
  };
});
vi.mock('./attendance-area.repository', () => ({
  attendanceAreaRepository: {
    listActiveSystem: async () =>
      world.areas.filter((a) => a['isActive'] === true && a['isDeleted'] !== true),
    namesByIdsSystem: async (ids: readonly string[]) =>
      new Map(
        world.areas
          .filter((a) => ids.includes(String(a['_id'])))
          .map((a) => [String(a['_id']), a['name'] as string]),
      ),
  },
}));
vi.mock('./mobile-indexes', () => ({
  mobileAttendanceIndexesReady: async () => {
    world.indexesReady += 1;
  },
}));
vi.mock('./mobile-device.repository', async () => {
  const { Types: T } = await import('mongoose');
  return {
    mobileDeviceRepository: {
      findActiveForEmployeeSystem: async (employeeId: string) =>
        world.devices.find(
          (d) => d['status'] === 'active' && String(d['employeeId']) === String(employeeId),
        ) ?? null,
      createActive: async (doc: Record<string, unknown>) => {
        if (world.concurrentRegistration) {
          world.devices.push({
            ...doc,
            keyId: 'the-other-tab',
            status: 'active',
            _id: new T.ObjectId(),
          });
        }
        if (
          world.devices.some(
            (d) =>
              d['status'] === 'active' && String(d['employeeId']) === String(doc['employeeId']),
          )
        ) {
          return { duplicate: 'activeEmployee' };
        }
        if (world.devices.some((d) => d['credentialId'] === doc['credentialId'])) {
          return { duplicate: 'credential' };
        }
        // ux_active_keyId, partial on 'active': one phone (one key) serves one employee at a time.
        if (world.devices.some((d) => d['status'] === 'active' && d['keyId'] === doc['keyId'])) {
          return { duplicate: 'key' };
        }
        const created = { ...doc, status: 'active', _id: new T.ObjectId() };
        world.devices.push(created);
        return { created };
      },
      rebindKey: async (id: unknown, key: Record<string, unknown>) => {
        if (world.removedMeanwhile) return null;
        const found = world.devices.find(
          (d) => String(d['_id']) === String(id) && d['status'] === 'active',
        );
        if (found === undefined) return null;
        // ux_active_keyId, partial on 'active'.
        if (
          world.devices.some(
            (d) => d !== found && d['status'] === 'active' && d['keyId'] === key['keyId'],
          )
        ) {
          return { duplicate: 'key' };
        }
        // A new row: the one it replaced is what the database answers.
        world.devices.splice(world.devices.indexOf(found), 1, { ...found, ...key });
        return { replaced: found };
      },
      updateCounter: async (id: unknown, counter: number) => {
        const found = world.devices.find((d) => String(d['_id']) === String(id));
        if (found !== undefined) found['counter'] = counter;
      },
      touchLastPunch: async (id: unknown, at: Date) => {
        const found = world.devices.find((d) => String(d['_id']) === String(id));
        if (found !== undefined) found['lastPunchAt'] = at;
      },
    },
  };
});
vi.mock('./punch-attempt.repository', async () => {
  const { Types: T } = await import('mongoose');
  return {
    punchAttemptRepository: {
      create: async (data: Record<string, unknown>) => {
        const row = { ...data, _id: new T.ObjectId() };
        world.attempts.push(row);
        return row;
      },
      storedSinceSystem: async (input: {
        employeeId: string;
        kind: string;
        reason: string;
        since: Date;
      }) =>
        world.attempts.some(
          (a) =>
            String(a['employeeId']) === input.employeeId &&
            a['kind'] === input.kind &&
            a['reason'] === input.reason &&
            (a['at'] as Date).getTime() >= input.since.getTime(),
        ),
    },
  };
});
vi.mock('../../../../platform/settings', async () => {
  const { HrAttendanceSettingKeys: Keys } = await import('@ecms/contracts');
  return {
    settingsService: {
      resolve: async (key: string) => {
        if (key === Keys.MinPunchGapMinutes) return world.minPunchGapMinutes;
        throw new Error(`setting not stubbed: ${key}`);
      },
    },
  };
});
vi.mock('../../../../platform/audit', () => ({
  auditService: {
    record: async (row: { entityRef: { entityType: string }; action: string }) => {
      world.audit.push(row);
    },
  },
}));
vi.mock('../../../../platform/kernel/event-bus', () => ({
  emit: async (name: string, payload: Record<string, unknown>) => {
    world.events.push({ name, payload });
  },
}));
// The ceremonies themselves are real; only the barrel is narrowed to them, so this spec does not
// load the whole sign-in surface.
vi.mock('../../../../platform/auth', async () => {
  const { attendanceCredentials } = await vi.importActual<typeof AttendanceCredentialModule>(
    '../../../../platform/auth/attendance-credential',
  );
  return { attendanceCredentials };
});

const { mobilePunchService } = await import('./mobile-punch.service');

const { origin } = relyingParty();

// ── The people, the places and the phones ───────────────────────────────────

const BRANCH = new Types.ObjectId();
const HQ = { lat: 30.0444, lng: 31.2357 };
const HQ_AREA = new Types.ObjectId();
/** Inside the HQ circle (radius 100 m), a 10 m fix. */
const inside = (fixedAt: Date): MobilePosition => ({ ...HQ, accuracyMeters: 10, fixedAt });
/** About 1.1 km north of HQ. */
const outside = (fixedAt: Date): MobilePosition => ({
  lat: 30.0544,
  lng: 31.2357,
  accuracyMeters: 10,
  fixedAt,
});

const DAY_SHIFT = new Types.ObjectId();
const NIGHT_SHIFT = new Types.ObjectId();
/** A shift's break and graces, which the card never reads but the engine's expectation carries. */
const NO_GRACE = { breakMinutes: 0, graceInMinutes: 0, graceOutMinutes: 0 };

const PHONE: MobileClient = {
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  clientHintMobile: '?1',
  phoneDesktopSite: null,
  ip: '10.0.0.5',
};
const DESKTOP: MobileClient = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  clientHintMobile: '?0',
  phoneDesktopSite: null,
  ip: '10.0.0.6',
};
/** An iPhone whose Safari asks for the desktop site: a Mac by its user agent, a phone by its page. */
const IPHONE_DESKTOP_SITE: MobileClient = {
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3.1 Safari/605.1.15',
  clientHintMobile: null,
  phoneDesktopSite: '1',
  ip: '10.0.0.7',
};

/** A phone: its fingerprint credential and the key the browser keeps on it. */
class Phone {
  readonly authenticator = new SoftAuthenticator(false);

  constructor(
    readonly keyId = randomBytes(16).toString('base64url'),
    private readonly keys = generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  ) {}

  /**
   * The same phone in a browser that does not hold its key — another browser, or this one after its
   * storage was cleared: a new key, and the phone's own fingerprint credential.
   */
  inAnotherBrowser(): Phone {
    const there = new Phone();
    Object.assign(there, { authenticator: this.authenticator });
    return there;
  }

  /**
   * The same phone, registered again — by its owner after HR removed it, or by somebody else signed
   * in on it: the browser's one key, and a new fingerprint credential made for that registration.
   */
  again(): Phone {
    return new Phone(this.keyId, this.keys);
  }

  get publicKey(): DevicePublicKey {
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: String(jwk.x), y: String(jwk.y) };
  }

  /** What WebCrypto's `sign` answers: ECDSA P-256 / SHA-256, r‖s, base64url. */
  sign(payload: string): string {
    return sign('sha256', Buffer.from(payload, 'utf8'), {
      key: this.keys.privateKey,
      dsaEncoding: 'ieee-p1363',
    }).toString('base64url');
  }
}

const person = (fullNameAr = 'أحمد علي'): { ctx: AuthContext; employeeId: string } => {
  const employeeId = new Types.ObjectId();
  const userId = String(new Types.ObjectId());
  world.employees.set(userId, {
    _id: employeeId,
    code: `01${String(world.employees.size).padStart(5, '0')}`,
    personal: { fullNameAr },
    employment: { branchId: BRANCH },
  });
  const ctx = {
    userId,
    sessionId: String(new Types.ObjectId()),
    locale: 'ar',
  } as unknown as AuthContext;
  return { ctx, employeeId: String(employeeId) };
};

const registerPhone = async (ctx: AuthContext, phone = new Phone(), client = PHONE) => {
  const options = await mobilePunchService.deviceOptions(ctx, client);
  const day = await mobilePunchService.registerDevice(ctx, client, {
    keyId: phone.keyId,
    publicKey: phone.publicKey,
    credential: phone.authenticator.register(options, origin),
    label: 'Samsung SM-A546E · Chrome 131',
    platform: 'android',
  });
  return { phone, day };
};

interface PunchBend {
  client?: MobileClient;
  position?: MobilePosition;
  /** Another phone's fingerprint answering. */
  authenticator?: SoftAuthenticator;
  assertion?: Parameters<SoftAuthenticator['authenticate']>[2];
  /** Another key signing — the right key id, the wrong phone. */
  signer?: Phone;
  keyId?: string;
  /** The work date the card offered the punch for (`MobilePunch.workDate`). */
  workDate?: string;
}

const punch = async (
  ctx: AuthContext,
  phone: Phone,
  kind: MobilePunchKind,
  bend: PunchBend = {},
) => {
  const options = await mobilePunchService.punchOptions(ctx, { kind });
  const position = bend.position ?? inside(new Date(Date.now() - 5_000));
  return mobilePunchService.punch(ctx, bend.client ?? PHONE, {
    kind,
    position,
    keyId: bend.keyId ?? phone.keyId,
    deviceSignature: (bend.signer ?? phone).sign(
      punchSigningPayload(options.challenge, kind, position),
    ),
    assertion: (bend.authenticator ?? phone.authenticator).authenticate(
      options,
      origin,
      bend.assertion,
    ),
    ...(bend.workDate === undefined ? {} : { workDate: bend.workDate }),
  });
};

/** A reader's scan, as the branch relay files it: no work date, the engine attributes it. */
const readerScan = (employeeId: string, at: string, direction: 'in' | 'out' | 'unknown') => {
  world.punches.push({
    _id: new Types.ObjectId(),
    employeeId: new Types.ObjectId(employeeId),
    at: new Date(at),
    direction,
    source: 'device',
    supersededBy: null,
  });
};

/** The phone rows written, as [work date, direction]. */
const phoneRows = () =>
  world.punches
    .filter((p) => p['source'] === 'mobile')
    .map((p) => [iso(p['workDate'] as Date), p['direction']]);

/** The error code (and refusal, for 422 MOBILE_PUNCH_REFUSED) a call ends in. */
const refusalOf = async (
  promise: Promise<unknown>,
): Promise<{ code: string; status: number; reason: string | null }> => {
  try {
    await promise;
  } catch (error) {
    const failure = error as {
      code: string;
      httpStatus: number;
      details?: { code: string }[];
    };
    return {
      code: failure.code,
      status: failure.httpStatus,
      reason: failure.details?.[0]?.code ?? null,
    };
  }
  throw new Error('expected a refusal');
};

const at = (instant: string): void => {
  vi.setSystemTime(new Date(instant));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 09:00 in Cairo (UTC+2), Monday 30 November 2026.
  at('2026-11-30T07:00:00.000Z');
  world.employees.clear();
  world.shifts.clear();
  world.shiftByDate.clear();
  world.shifts.set(String(DAY_SHIFT), {
    _id: DAY_SHIFT,
    name: { ar: 'الوردية الصباحية', en: 'Morning shift' },
    startTime: '09:00',
    endTime: '17:00',
    crossesMidnight: false,
    ...NO_GRACE,
  });
  world.shifts.set(String(NIGHT_SHIFT), {
    _id: NIGHT_SHIFT,
    name: { ar: 'الوردية الليلية', en: 'Night shift' },
    startTime: '22:00',
    endTime: '06:00',
    crossesMidnight: true,
    ...NO_GRACE,
  });
  world.defaultShiftId = String(DAY_SHIFT);
  world.pattern = null;
  world.workingTimes = true;
  world.minPunchGapMinutes = 10;
  world.devices = [];
  world.punches = [];
  world.attempts = [];
  world.areas = [
    {
      _id: HQ_AREA,
      name: 'المقر الرئيسي',
      shape: 'circle',
      points: [],
      center: HQ,
      radiusMeters: 100,
      isActive: true,
    },
  ];
  world.audit = [];
  world.events = [];
  world.computed = [];
  world.computeOutcome = 'row';
  world.concurrentRegistration = false;
  world.removedMeanwhile = false;
  world.indexesReady = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

// ── The card ────────────────────────────────────────────────────────────────

describe('the welcome card’s day', () => {
  it('speaks for Cairo’s today, with the shift, nothing punched and no phone', async () => {
    const { ctx } = person();
    expect(await mobilePunchService.me(ctx)).toEqual({
      workDate: '2026-11-30',
      shift: {
        name: 'الوردية الصباحية',
        startTime: '09:00',
        endTime: '17:00',
        crossesMidnight: false,
      },
      checkIn: null,
      checkOut: null,
      dayOpensAt: null,
      minPunchGapMinutes: 10,
      retapOpensAt: null,
      phoneRecorded: { in: false, out: false },
      device: { status: 'none' },
      serverTime: '2026-11-30T07:00:00.000Z',
    });
  });

  it('answers in the reader’s language, and without a shift reads the Cairo day', async () => {
    const { ctx } = person();
    expect((await mobilePunchService.me({ ...ctx, locale: 'en' })).shift?.name).toBe(
      'Morning shift',
    );
    world.defaultShiftId = null;
    expect((await mobilePunchService.me(ctx)).shift).toBeNull();
  });

  it('with no assignment, shows the hours the day row expects — a pattern has no name', async () => {
    const { ctx } = person();
    world.defaultShiftId = null;
    world.pattern = {
      startTime: '08:30',
      endTime: '16:30',
      crossesMidnight: false,
      ...NO_GRACE,
    };
    expect((await mobilePunchService.me(ctx)).shift).toEqual({
      name: null,
      startTime: '08:30',
      endTime: '16:30',
      crossesMidnight: false,
    });
  });

  it('carries the organization’s re-tap gap, the number the day row collapses re-taps by', async () => {
    const { ctx } = person();
    world.minPunchGapMinutes = 25;
    expect((await mobilePunchService.me(ctx)).minPunchGapMinutes).toBe(25);
  });

  it('is nobody’s card when the login is not an employee', async () => {
    const ctx = { userId: String(new Types.ObjectId()), sessionId: 'x' } as unknown as AuthContext;
    expect((await refusalOf(mobilePunchService.me(ctx))).code).toBe(ErrorCodes.NOT_FOUND);
  });

  it('counts the FIRST of the device and the phone — the card and the day agree', async () => {
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    world.punches.push({
      _id: new Types.ObjectId(),
      employeeId: new Types.ObjectId(employeeId),
      at: new Date('2026-11-30T06:50:00.000Z'),
      direction: 'in',
      source: 'device',
      supersededBy: null,
    });
    const day = await punch(ctx, phone, 'in');
    // Recorded, not counted: the device's 08:50 is the check-in — and the phone's check-in is not
    // read as a check-out either («بس هنسجلها عادى»).
    expect(world.punches).toHaveLength(2);
    expect(day.checkIn).toEqual({
      at: '2026-11-30T06:50:00.000Z',
      origin: 'device',
      areaName: null,
      direction: 'in',
    });
    expect(day.checkOut).toBeNull();
  });

  it('a reader scan with no direction, then the phone: the reader’s scan is the check-in', async () => {
    // A presence-only reader logs no direction; «the first check-in» alone would let the phone's
    // check-in at 09:10 outrank the scan at 08:40 and make the person late (owner: «احسب الاولى»).
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    world.punches.push({
      _id: new Types.ObjectId(),
      employeeId: new Types.ObjectId(employeeId),
      at: new Date('2026-11-30T06:40:00.000Z'),
      direction: 'unknown',
      source: 'device',
      supersededBy: null,
    });
    at('2026-11-30T07:10:00.000Z');
    const day = await punch(ctx, phone, 'in');
    expect(day.checkIn).toMatchObject({ at: '2026-11-30T06:40:00.000Z', origin: 'device' });
    expect(day.checkOut).toBeNull();
    // The phone's check-out at 17:00 closes the day the reader opened.
    at('2026-11-30T15:00:00.000Z');
    const closed = await punch(ctx, phone, 'out');
    expect(closed.checkIn?.at).toBe('2026-11-30T06:40:00.000Z');
    expect(closed.checkOut).toMatchObject({ at: '2026-11-30T15:00:00.000Z', origin: 'mobile' });
  });
});

// ── Registering this phone ──────────────────────────────────────────────────

describe('registering this phone — no approval', () => {
  it('makes the first phone the person’s at once, and says so on the card', async () => {
    const { ctx, employeeId } = person();
    const { phone, day } = await registerPhone(ctx);
    expect(day.device).toEqual({
      status: 'active',
      deviceId: String(world.devices[0]?.['_id']),
      keyId: phone.keyId,
      label: 'Samsung SM-A546E · Chrome 131',
      registeredAt: '2026-11-30T07:00:00.000Z',
    });
    const device = world.devices[0] as Row;
    expect(device['employeeId']).toEqual(new Types.ObjectId(employeeId));
    expect(String(device['userId'])).toBe(ctx.userId);
    expect(device['employeeBranchId']).toBe(BRANCH);
    expect(device['credentialId']).toBe(phone.authenticator.id);
    expect(device['publicKey']).toEqual(phone.publicKey);
    expect(device['platform']).toBe('android');
    expect(world.audit.map((row) => [row.entityRef.entityType, row.action])).toEqual([
      ['attendanceMobileDevice', 'create'],
    ]);
    expect(world.indexesReady).toBeGreaterThan(0);
  });

  it('refuses a second phone while one is registered — at the challenge and at the answer', async () => {
    const { ctx } = person();
    await registerPhone(ctx);
    expect(await refusalOf(mobilePunchService.deviceOptions(ctx, PHONE))).toEqual({
      code: ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED,
      status: 409,
      reason: null,
    });
  });

  it('lets the database decide a race: the loser is told a phone is registered', async () => {
    const { ctx } = person();
    world.concurrentRegistration = true;
    const failure = await refusalOf(registerPhone(ctx));
    expect(failure.code).toBe(ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED);
    expect(world.devices.map((d) => d['keyId'])).toEqual(['the-other-tab']);
    expect(world.audit).toEqual([]);
  });

  it('a second phone of the same person, signed in on its own, is refused once the first is in', async () => {
    const { ctx } = person();
    const secondSession = { ...ctx, sessionId: String(new Types.ObjectId()) } as AuthContext;
    const phone = new Phone();
    const options = await mobilePunchService.deviceOptions(secondSession, PHONE);
    await registerPhone(ctx);
    const failure = await refusalOf(
      mobilePunchService.registerDevice(secondSession, PHONE, {
        keyId: phone.keyId,
        publicKey: phone.publicKey,
        credential: phone.authenticator.register(options, origin),
        label: 'phone',
        platform: 'android',
      }),
    );
    expect(failure.code).toBe(ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED);
    expect(world.devices).toHaveLength(1);
  });

  it('refuses a computer, and keeps no attempt for it (there is no punch kind to keep)', async () => {
    const { ctx } = person();
    expect(await refusalOf(mobilePunchService.deviceOptions(ctx, DESKTOP))).toEqual({
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      status: 422,
      reason: 'notAPhone',
    });
    expect(world.attempts).toEqual([]);
  });

  it('refuses an answer with no challenge from this session', async () => {
    const { ctx } = person();
    const phone = new Phone();
    const options = await mobilePunchService.deviceOptions(ctx, PHONE);
    const other = { ...ctx, sessionId: String(new Types.ObjectId()) } as AuthContext;
    const failure = await refusalOf(
      mobilePunchService.registerDevice(other, PHONE, {
        keyId: phone.keyId,
        publicKey: phone.publicKey,
        credential: phone.authenticator.register(options, origin),
        label: 'phone',
        platform: 'android',
      }),
    );
    expect(failure.code).toBe(ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED);
    expect(world.devices).toEqual([]);
  });

  it('refuses a credential made without the fingerprint', async () => {
    const { ctx } = person();
    const phone = new Phone();
    const options = await mobilePunchService.deviceOptions(ctx, PHONE);
    expect(
      await refusalOf(
        mobilePunchService.registerDevice(ctx, PHONE, {
          keyId: phone.keyId,
          publicKey: phone.publicKey,
          credential: phone.authenticator.register(options, origin, { noUserVerification: true }),
          label: 'phone',
          platform: 'android',
        }),
      ),
    ).toEqual({ code: ErrorCodes.MOBILE_PUNCH_REFUSED, status: 422, reason: 'fingerprintFailed' });
    expect(world.devices).toEqual([]);
  });

  it('refuses a phone key that could never verify a punch', async () => {
    const { ctx } = person();
    const phone = new Phone();
    const options = await mobilePunchService.deviceOptions(ctx, PHONE);
    const failure = await refusalOf(
      mobilePunchService.registerDevice(ctx, PHONE, {
        keyId: phone.keyId,
        publicKey: { ...phone.publicKey, x: phone.publicKey.y },
        credential: phone.authenticator.register(options, origin),
        label: 'phone',
        platform: 'android',
      }),
    );
    expect(failure.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(world.devices).toEqual([]);
  });

  it('after HR removes the phone, the person registers again — the same phone included', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    (world.devices[0] as Row)['status'] = 'revoked';
    // The removed phone's credential is not excluded: the phone still holds it, and excluding it
    // would make the platform refuse to make a new one there.
    const options = await mobilePunchService.deviceOptions(ctx, PHONE);
    expect(options.excludeCredentials).toEqual([]);
    // Registering again keeps the phone's key (the browser holds one) with a new credential, as
    // the card does: the removed registration no longer holds the key.
    const again = phone.again();
    const day = await mobilePunchService.registerDevice(ctx, PHONE, {
      keyId: again.keyId,
      publicKey: again.publicKey,
      credential: again.authenticator.register(options, origin),
      label: 'phone',
      platform: 'android',
    });
    expect(day.device).toMatchObject({ status: 'active', keyId: phone.keyId });
    expect(world.devices.map((d) => d['status'])).toEqual(['revoked', 'active']);
  });

  it('one phone serves one employee: a colleague signed in on my phone cannot register it', async () => {
    const mine = person('أحمد علي');
    const colleague = person('بسمة حسن');
    const { phone } = await registerPhone(mine.ctx);
    const failure = await refusalOf(registerPhone(colleague.ctx, phone.again()));
    expect(failure).toEqual({ code: ErrorCodes.MOBILE_DEVICE_TAKEN, status: 409, reason: null });
    expect(world.devices.map((d) => String(d['employeeId']))).toEqual([mine.employeeId]);
    // Once HR removes mine, the phone is free for the colleague.
    (world.devices[0] as Row)['status'] = 'revoked';
    const { day } = await registerPhone(colleague.ctx, phone.again());
    expect(day.device).toMatchObject({ status: 'active', keyId: phone.keyId });
  });
});

// ── The registered phone, in a browser that does not hold its key ───────────

interface ConfirmBend {
  client?: MobileClient;
  assertion?: Parameters<SoftAuthenticator['authenticate']>[2];
  /** Reached on another phone, by a QR code. */
  fromAnotherDevice?: boolean;
  publicKey?: DevicePublicKey;
}

const confirmPhone = async (ctx: AuthContext, phone: Phone, bend: ConfirmBend = {}) => {
  const options = await mobilePunchService.confirmOptions(
    ctx,
    bend.client === IPHONE_DESKTOP_SITE ? bend.client : PHONE,
  );
  const assertion = phone.authenticator.authenticate(options, origin, bend.assertion);
  return mobilePunchService.confirmDevice(ctx, bend.client ?? PHONE, {
    keyId: phone.keyId,
    publicKey: bend.publicKey ?? phone.publicKey,
    assertion:
      bend.fromAnotherDevice === true
        ? { ...assertion, authenticatorAttachment: 'cross-platform' }
        : assertion,
    label: 'Samsung SM-A546E · Samsung Internet 27',
  });
};

describe('«هذا موبايلي المسجّل» — the registered phone, in a browser without its key', () => {
  it('its fingerprint puts this browser’s key in the old one’s place, and it punches at once', async () => {
    const { ctx } = person();
    const { phone, day: registered } = await registerPhone(ctx);
    const there = phone.inAnotherBrowser();
    expect((await refusalOf(punch(ctx, there, 'in'))).reason).toBe('deviceMismatch');

    const day = await confirmPhone(ctx, there);
    // The same registration: its date stands, and it is named as this browser names the phone.
    expect(day.device).toEqual({
      ...registered.device,
      keyId: there.keyId,
      label: 'Samsung SM-A546E · Samsung Internet 27',
    });
    expect(world.devices).toHaveLength(1);
    expect(world.devices[0]).toMatchObject({ status: 'active', publicKey: there.publicKey });
    expect((await punch(ctx, there, 'in')).outcome).toBe('recorded');
    // One key at a time: the browser it was registered in no longer punches, until it confirms too.
    expect((await refusalOf(punch(ctx, phone, 'out'))).reason).toBe('deviceMismatch');
    expect((await confirmPhone(ctx, phone)).device).toMatchObject({ keyId: phone.keyId });
  });

  it('names only the phone’s own credential, and only as the phone’s own', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const options = await mobilePunchService.confirmOptions(ctx, PHONE);
    expect(options.allowCredentials).toEqual([
      { id: phone.authenticator.id, type: 'public-key', transports: ['internal'] },
    ]);
    expect(options.userVerification).toBe('required');
  });

  it('every move of the key is in the audit log; confirming the key it holds writes none', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.audit = [];
    const there = phone.inAnotherBrowser();
    await confirmPhone(ctx, there);
    await confirmPhone(ctx, there);
    expect(world.audit).toEqual([
      {
        entityRef: {
          moduleId: 'hr',
          entityType: 'attendanceMobileDevice',
          entityId: String(world.devices[0]?.['_id']),
        },
        action: 'update',
        changes: [
          { field: 'keyId', old: phone.keyId, new: there.keyId },
          {
            field: 'label',
            old: 'Samsung SM-A546E · Chrome 131',
            new: 'Samsung SM-A546E · Samsung Internet 27',
          },
        ],
      },
    ]);
  });

  it('two browsers confirming at once: each move names the key it replaced', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const other = { ...ctx, sessionId: 'session-2' };
    const [one, two] = [phone.inAnotherBrowser(), phone.inAnotherBrowser()];
    world.audit = [];
    await Promise.all([confirmPhone(ctx, one), confirmPhone(other, two)]);
    const moves = world.audit.map((a) => a.changes?.find((c) => c.field === 'keyId'));
    expect(moves[0]?.old).toBe(phone.keyId);
    expect(moves[1]?.old).toBe(moves[0]?.new);
    expect(world.devices[0]?.['keyId']).toBe(moves[1]?.new);
  });

  it('another phone cannot: its own credential, a forged answer, or no fingerprint', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const other = new Phone();
    const failed = {
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      status: 422,
      reason: 'fingerprintFailed',
    };
    expect(await refusalOf(confirmPhone(ctx, other))).toEqual(failed);
    const there = phone.inAnotherBrowser();
    expect(
      await refusalOf(
        confirmPhone(ctx, there, { assertion: { signWith: other.authenticator.privateKey } }),
      ),
    ).toEqual(failed);
    expect(
      await refusalOf(confirmPhone(ctx, there, { assertion: { noUserVerification: true } })),
    ).toEqual(failed);
    expect(world.devices[0]?.['keyId']).toBe(phone.keyId);
  });

  it('nor the registered phone answering for another one by a QR code', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const failure = await refusalOf(
      confirmPhone(ctx, phone.inAnotherBrowser(), { fromAnotherDevice: true }),
    );
    expect(failure.reason).toBe('deviceMismatch');
    expect(world.devices[0]?.['keyId']).toBe(phone.keyId);
  });

  it('nor a computer, nor a person with no registered phone', async () => {
    const { ctx } = person();
    expect((await refusalOf(mobilePunchService.confirmOptions(ctx, PHONE))).reason).toBe(
      'deviceNotRegistered',
    );
    const { phone } = await registerPhone(ctx);
    expect((await refusalOf(mobilePunchService.confirmOptions(ctx, DESKTOP))).reason).toBe(
      'notAPhone',
    );
    expect((await refusalOf(confirmPhone(ctx, phone, { client: DESKTOP }))).reason).toBe(
      'notAPhone',
    );
  });

  it('a punch’s challenge confirms nothing, and one challenge answers once', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const there = phone.inAnotherBrowser();
    const send = async (options: { challenge: string; rpId: string }) =>
      mobilePunchService.confirmDevice(ctx, PHONE, {
        keyId: there.keyId,
        publicKey: there.publicKey,
        assertion: there.authenticator.authenticate(options, origin),
        label: 'phone',
      });
    const forAPunch = await mobilePunchService.punchOptions(ctx, { kind: 'in' });
    expect((await refusalOf(send(forAPunch))).code).toBe(ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED);
    const options = await mobilePunchService.confirmOptions(ctx, PHONE);
    await send(options);
    expect((await refusalOf(send(options))).code).toBe(ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED);
  });

  it('refuses a key that could never verify a punch, and one another employee’s phone holds', async () => {
    const { ctx } = person('أحمد علي');
    const { phone } = await registerPhone(ctx);
    const there = phone.inAnotherBrowser();
    expect(
      (
        await refusalOf(
          confirmPhone(ctx, there, { publicKey: { ...there.publicKey, x: there.publicKey.y } }),
        )
      ).code,
    ).toBe(ErrorCodes.VALIDATION_FAILED);
    // The browser I opened is where my colleague's registration keeps its key.
    const colleague = person('بسمة حسن');
    await registerPhone(colleague.ctx, there.again());
    expect(await refusalOf(confirmPhone(ctx, there))).toEqual({
      code: ErrorCodes.MOBILE_DEVICE_TAKEN,
      status: 409,
      reason: null,
    });
    expect(world.devices[0]?.['keyId']).toBe(phone.keyId);
  });

  it('a phone HR removes while the prompt is open is not brought back', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.audit = [];
    world.removedMeanwhile = true;
    const failure = await refusalOf(confirmPhone(ctx, phone.inAnotherBrowser()));
    expect(failure.reason).toBe('deviceNotRegistered');
    expect(world.audit).toEqual([]);
  });

  it('another person’s phone and challenge confirm nothing for me', async () => {
    const mine = person('أحمد علي');
    const theirs = person('بسمة حسن');
    const { phone } = await registerPhone(mine.ctx);
    const { phone: theirPhone } = await registerPhone(theirs.ctx);
    expect((await refusalOf(confirmPhone(mine.ctx, theirPhone))).reason).toBe('fingerprintFailed');
    expect(world.devices[0]?.['keyId']).toBe(phone.keyId);
  });
});

// ── The punch ───────────────────────────────────────────────────────────────

describe('a punch inside an area', () => {
  it('writes the phone punch at the server’s time, with its evidence, and recomputes the day', async () => {
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    at('2026-11-30T06:58:00.000Z');
    const day = await punch(ctx, phone, 'in');

    expect(world.punches).toHaveLength(1);
    const row = world.punches[0] as Row;
    const device = world.devices[0] as Row;
    expect(row).toMatchObject({
      at: new Date('2026-11-30T06:58:00.000Z'),
      direction: 'in',
      source: 'mobile',
      deviceId: null,
      workDate: new Date('2026-11-30T00:00:00.000Z'),
      areaId: HQ_AREA,
      mobileDeviceId: device['_id'],
      branchIdAtPunch: BRANCH,
      employeeBranchId: BRANCH,
      supersededBy: null,
    });
    expect(String(row['employeeId'])).toBe(employeeId);
    expect(row['geo']).toEqual({
      lat: HQ.lat,
      lng: HQ.lng,
      accuracyMeters: 10,
      fixedAt: new Date('2026-11-30T06:57:55.000Z'),
    });
    expect(device['lastPunchAt']).toEqual(new Date('2026-11-30T06:58:00.000Z'));
    expect(device['counter']).toBe(1);

    expect(world.events).toEqual([
      {
        name: 'hr.attendance.punchRecorded',
        payload: {
          punchId: String(row._id),
          employeeId,
          at: '2026-11-30T06:58:00.000Z',
          direction: 'in',
          source: 'mobile',
        },
      },
    ]);
    expect(world.audit.at(-1)).toMatchObject({
      entityRef: { moduleId: 'hr', entityType: 'attendancePunch', entityId: String(row._id) },
      action: 'create',
    });
    expect(world.computed).toEqual([{ employeeId, workDate: '2026-11-30' }]);

    expect(day.checkIn).toEqual({
      at: '2026-11-30T06:58:00.000Z',
      origin: 'mobile',
      areaName: 'المقر الرئيسي',
      direction: 'in',
    });
    expect(day.checkOut).toBeNull();
    expect(world.attempts).toEqual([]);
  });

  it('a second check-in the same work date is the first one, recorded once', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const first = await punch(ctx, phone, 'in');
    at('2026-11-30T07:01:00.000Z');
    const again = await punch(ctx, phone, 'in');
    expect(world.punches).toHaveLength(1);
    expect(world.events).toHaveLength(1);
    expect(world.computed).toHaveLength(1);
    expect(again.checkIn).toEqual(first.checkIn);
    // Only the first wrote anything; the answer says so, and the card no longer offers a check-in.
    expect([first.outcome, again.outcome]).toEqual(['recorded', 'alreadyRecorded']);
    expect(again.phoneRecorded).toEqual({ in: true, out: false });
  });

  it('checks out the same day; the card then shows both', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    await punch(ctx, phone, 'in');
    at('2026-11-30T15:02:00.000Z');
    const day = await punch(ctx, phone, 'out');
    expect(day.checkIn?.at).toBe('2026-11-30T07:00:00.000Z');
    expect(day.checkOut).toEqual({
      at: '2026-11-30T15:02:00.000Z',
      origin: 'mobile',
      areaName: 'المقر الرئيسي',
      direction: 'out',
    });
    expect(world.punches.map((p) => p['direction'])).toEqual(['in', 'out']);
  });

  it('a frozen day, or an engine failure, does not take the punch back', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.computeOutcome = 'frozen';
    expect((await punch(ctx, phone, 'in')).checkIn).not.toBeNull();
    world.computeOutcome = 'throw';
    at('2026-11-30T15:00:00.000Z');
    expect((await punch(ctx, phone, 'out')).checkOut).not.toBeNull();
    expect(world.punches).toHaveLength(2);
  });
});

describe('a night shift: the check-out belongs to the night it ends', () => {
  it('writes the morning check-out for the date the night started, then moves the card on', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = String(NIGHT_SHIFT);
    // 21:55 Cairo on Sunday 29 November.
    at('2026-11-29T19:55:00.000Z');
    expect((await punch(ctx, phone, 'in')).workDate).toBe('2026-11-29');
    // 06:05 Cairo on Monday: the night is still open, with a check-in and no check-out.
    at('2026-11-30T04:05:00.000Z');
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-29');
    const day = await punch(ctx, phone, 'out');
    expect(day.workDate).toBe('2026-11-29');
    expect(day.checkOut?.at).toBe('2026-11-30T04:05:00.000Z');
    expect(world.punches.map((p) => iso(p['workDate'] as Date))).toEqual([
      '2026-11-29',
      '2026-11-29',
    ]);
    // The night is complete — and the card STAYS on it until Monday's window opens at 16:00
    // (22:00 − 6 h). This moved to Monday at once until review found where a punch made then went:
    // written for Monday at 06:05, it lay outside Monday's window, so neither day counted it, and it
    // used up Monday's one phone check-in. Before 16:00 only Sunday can count a punch at all.
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-29');
    at('2026-11-30T14:00:00.000Z');
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-30');
  });

  it('a check-in forgotten last night, pressed at 06:05, leaves tonight’s check-in its own', async () => {
    // The review's case: written for Monday, the 06:05 press lay outside Monday's window (16:00
    // on), was counted on neither day and held Monday's one phone check-in — so tonight's real
    // check-in at 22:00 was swallowed as «already recorded» and Monday never got one.
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = String(NIGHT_SHIFT);
    at('2026-11-30T04:05:00.000Z');
    const morning = await punch(ctx, phone, 'in');
    // Sunday's — the date whose window holds 06:05, as it holds a reader's check-in then.
    expect(morning.workDate).toBe('2026-11-29');
    expect(morning.checkIn?.at).toBe('2026-11-30T04:05:00.000Z');
    expect(world.computed.at(-1)).toEqual({
      employeeId: expect.any(String),
      workDate: '2026-11-29',
    });
    // 22:00 Monday: Monday's own check-in, written and counted.
    at('2026-11-30T20:00:00.000Z');
    const tonight = await punch(ctx, phone, 'in');
    expect(tonight.workDate).toBe('2026-11-30');
    expect(tonight.checkIn?.at).toBe('2026-11-30T20:00:00.000Z');
    expect(world.punches.map((p) => [iso(p['workDate'] as Date), p['direction']])).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-30', 'in'],
    ]);
  });

  it('a night whose only departure is a reader’s last scan still takes the morning check-out', async () => {
    // Phone check-in at 22:00; a presence reader logs 02:00 with no direction. The engine reads that
    // scan as the departure until a check-out comes, and it closes nothing: the card keeps the
    // check-out open, and the 06:30 check-out is Sunday's — the first check-out after the arrival.
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = String(NIGHT_SHIFT);
    at('2026-11-29T20:00:00.000Z');
    await punch(ctx, phone, 'in');
    world.punches.push({
      _id: new Types.ObjectId(),
      employeeId: new Types.ObjectId(employeeId),
      at: new Date('2026-11-30T00:00:00.000Z'),
      direction: 'unknown',
      source: 'device',
      supersededBy: null,
    });
    at('2026-11-30T04:30:00.000Z');
    const before = await mobilePunchService.me(ctx);
    expect(before.workDate).toBe('2026-11-29');
    expect(before.checkOut).toMatchObject({ at: '2026-11-30T00:00:00.000Z', direction: 'unknown' });
    const day = await punch(ctx, phone, 'out');
    expect(day.workDate).toBe('2026-11-29');
    expect(day.checkOut).toMatchObject({
      at: '2026-11-30T04:30:00.000Z',
      origin: 'mobile',
      direction: 'out',
    });
  });
});

describe('a punch no date’s window holds yet is not written — the card waits for the window', () => {
  it('the first day of a night shift, for somebody with no hours before it', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    // No assignment and no pattern on Sunday; Monday's 22:00–06:00 assignment begins tonight.
    world.defaultShiftId = null;
    world.pattern = null;
    world.shiftByDate.set('2026-11-30', String(NIGHT_SHIFT));
    // 12:00 Monday: Sunday was the calendar day, over at midnight; Monday's window opens at 16:00.
    at('2026-11-30T10:00:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.workDate).toBe('2026-11-30');
    expect(card.dayOpensAt).toBe('2026-11-30T14:00:00.000Z');
    // Pressed anyway (the card would not offer it): nothing written, nothing kept, the day as is.
    const held = await punch(ctx, phone, 'in');
    expect(held.outcome).toBe('held');
    expect(held.checkIn).toBeNull();
    expect(world.punches).toEqual([]);
    expect(world.attempts).toEqual([]);
    expect(world.computed).toEqual([]);
    // 22:00: the window is open, and the check-in is Monday's — its one phone check-in still free.
    at('2026-11-30T20:00:00.000Z');
    const tonight = await punch(ctx, phone, 'in');
    expect(tonight.dayOpensAt).toBeNull();
    expect(tonight.checkIn?.at).toBe('2026-11-30T20:00:00.000Z');
    expect(world.punches.map((p) => [iso(p['workDate'] as Date), p['direction']])).toEqual([
      ['2026-11-30', 'in'],
    ]);
  });

  it('an early-morning shift’s check-in before midnight is the next day’s shift', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = null;
    world.pattern = { startTime: '00:00', endTime: '08:00', crossesMidnight: false, ...NO_GRACE };
    // 23:50 Sunday: Sunday's window closed at 18:00 (Monday's 00:00 − 6 h); the punch is Monday's.
    at('2026-11-29T21:50:00.000Z');
    const day = await punch(ctx, phone, 'in');
    expect(day.workDate).toBe('2026-11-30');
    expect(day.checkIn?.at).toBe('2026-11-29T21:50:00.000Z');
    expect(world.computed.at(-1)).toMatchObject({ workDate: '2026-11-30' });
  });
});

describe('a check-out within the re-tap gap of the check-in is the same punch — and is not written', () => {
  it('leaves the day’s one phone check-out for the real one', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    await punch(ctx, phone, 'in');
    // A mis-tap five minutes later: within the window, it could never count.
    at('2026-11-30T07:05:00.000Z');
    const early = await punch(ctx, phone, 'out');
    expect(early.checkOut).toBeNull();
    expect(early.outcome).toBe('held');
    expect(early.retapOpensAt).toBe('2026-11-30T07:10:00.000Z');
    expect(world.punches.map((p) => p['direction'])).toEqual(['in']);
    expect(world.attempts).toEqual([]);
    // The real check-out, at 17:00, is written and counted.
    at('2026-11-30T15:00:00.000Z');
    const day = await punch(ctx, phone, 'out');
    expect(day.checkOut?.at).toBe('2026-11-30T15:00:00.000Z');
    expect(world.punches.map((p) => p['direction'])).toEqual(['in', 'out']);
  });

  it('measures from the counted check-in, whichever way it was made', async () => {
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    world.punches.push({
      _id: new Types.ObjectId(),
      employeeId: new Types.ObjectId(employeeId),
      at: new Date('2026-11-30T06:58:00.000Z'),
      direction: 'in',
      source: 'device',
      supersededBy: null,
    });
    at('2026-11-30T07:07:59.999Z');
    expect((await punch(ctx, phone, 'out')).checkOut).toBeNull();
    expect(world.punches).toHaveLength(1);
    // Exactly the gap apart is two visits to the engine (its re-tap collapse is strictly less), so
    // the check-out is written — and counted.
    at('2026-11-30T07:08:00.000Z');
    expect((await punch(ctx, phone, 'out')).checkOut?.at).toBe('2026-11-30T07:08:00.000Z');
    expect(world.punches).toHaveLength(2);
  });

  it('the gap is the organization’s setting, not a number of the phone’s', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.minPunchGapMinutes = 30;
    await punch(ctx, phone, 'in');
    // Twenty minutes is inside a thirty-minute gap: not written.
    at('2026-11-30T07:20:00.000Z');
    const held = await punch(ctx, phone, 'out');
    expect(held.checkOut).toBeNull();
    expect(held.minPunchGapMinutes).toBe(30);
    expect(world.punches.map((p) => p['direction'])).toEqual(['in']);
    // Switched off (0), nothing is held back: a check-out a minute later is written and counted.
    world.minPunchGapMinutes = 0;
    at('2026-11-30T07:21:00.000Z');
    expect((await punch(ctx, phone, 'out')).checkOut?.at).toBe('2026-11-30T07:21:00.000Z');
    expect(world.punches.map((p) => p['direction'])).toEqual(['in', 'out']);
  });
});

describe('the expectation the day row uses decides the work date — a pattern included', () => {
  it('a 24-hour day from the department’s hours: the morning check-out closes the ending shift', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    // No assignment: the department's 24-hour security day, 08:00 to 08:00 the next morning.
    world.defaultShiftId = null;
    world.pattern = { startTime: '08:00', endTime: '08:00', crossesMidnight: true, ...NO_GRACE };
    // 07:55 Cairo on Sunday the 29th, arriving for Sunday's shift.
    at('2026-11-29T05:55:00.000Z');
    expect((await punch(ctx, phone, 'in')).workDate).toBe('2026-11-29');
    // 07:50 on Monday: Sunday's shift is still being worked — Monday's window opened at 02:00, but
    // a shift that has not ended is open.
    at('2026-11-30T05:50:00.000Z');
    const day = await punch(ctx, phone, 'out');
    expect(day.workDate).toBe('2026-11-29');
    expect(day.shift).toEqual({
      name: null,
      startTime: '08:00',
      endTime: '08:00',
      crossesMidnight: true,
    });
    expect(day.checkOut?.at).toBe('2026-11-30T05:50:00.000Z');
    expect(world.punches.map((p) => [iso(p['workDate'] as Date), p['direction']])).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-29', 'out'],
    ]);
  });

  it('a day shift’s late exit after midnight is that day’s check-out', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    // 08:58 Cairo on Sunday, checked in; still at work at 01:30 on Monday (stock-taking).
    at('2026-11-29T06:58:00.000Z');
    await punch(ctx, phone, 'in');
    at('2026-11-29T23:30:00.000Z');
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-29');
    const day = await punch(ctx, phone, 'out');
    // Written for Sunday, inside Sunday's window: Monday's window opens at 03:00, so written for
    // Monday it would have counted nowhere.
    expect(day.workDate).toBe('2026-11-29');
    expect(day.checkOut?.at).toBe('2026-11-29T23:30:00.000Z');
    expect(world.computed.at(-1)).toMatchObject({ workDate: '2026-11-29' });
  });
});

describe('a night shift: a late check-in, and the next night', () => {
  const LATE_NIGHT = new Types.ObjectId();
  const LONG_NIGHT = new Types.ObjectId();

  beforeEach(() => {
    world.shifts.set(String(LATE_NIGHT), {
      _id: LATE_NIGHT,
      name: { ar: 'وردية منتصف الليل', en: 'Late night' },
      startTime: '23:30',
      endTime: '07:30',
      crossesMidnight: true,
      ...NO_GRACE,
    });
    world.shifts.set(String(LONG_NIGHT), {
      _id: LONG_NIGHT,
      name: { ar: 'الوردية الليلية الطويلة', en: 'Long night' },
      startTime: '19:00',
      endTime: '07:00',
      crossesMidnight: true,
      ...NO_GRACE,
    });
  });

  it('a check-in after midnight belongs to the night under way, and tonight’s is accepted', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = String(LATE_NIGHT);
    // 00:05 Cairo on Monday: Sunday's 23:30 night is under way, nothing punched yet.
    at('2026-11-29T22:05:00.000Z');
    const late = await punch(ctx, phone, 'in');
    expect(late.workDate).toBe('2026-11-29');
    expect(late.checkIn?.at).toBe('2026-11-29T22:05:00.000Z');
    // Monday night, 23:25 Cairo: Monday's own check-in, written — not «already recorded».
    at('2026-11-30T21:25:00.000Z');
    const tonight = await punch(ctx, phone, 'in');
    expect(tonight.workDate).toBe('2026-11-30');
    expect(tonight.checkIn?.at).toBe('2026-11-30T21:25:00.000Z');
    expect(world.punches.map((p) => [iso(p['workDate'] as Date), p['direction']])).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-30', 'in'],
    ]);
  });

  it('once tonight’s window opens, a forgotten check-out no longer holds the card on last night', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = String(LONG_NIGHT);
    // Sunday 18:55 Cairo: checked in, and never checked out.
    at('2026-11-29T16:55:00.000Z');
    await punch(ctx, phone, 'in');
    // Monday 18:45 Cairo, arriving for tonight: Monday's check-in, not Sunday's check-out.
    at('2026-11-30T16:45:00.000Z');
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-30');
    const tonight = await punch(ctx, phone, 'in');
    expect(tonight.workDate).toBe('2026-11-30');
    expect(tonight.checkIn?.at).toBe('2026-11-30T16:45:00.000Z');
    expect(tonight.checkOut).toBeNull();
    expect(world.punches.map((p) => [iso(p['workDate'] as Date), p['direction']])).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-30', 'in'],
    ]);
  });

  it('a phone punch counts only on the work date it was written for', async () => {
    const { ctx, employeeId } = person();
    await registerPhone(ctx);
    world.defaultShiftId = String(LONG_NIGHT);
    // A phone check-in written for Monday, inside Sunday's window too (its end + 12 h).
    world.punches.push({
      _id: new Types.ObjectId(),
      employeeId: new Types.ObjectId(employeeId),
      at: new Date('2026-11-30T10:30:00.000Z'),
      direction: 'in',
      source: 'mobile',
      workDate: new Date('2026-11-30T00:00:00.000Z'),
      supersededBy: null,
    });
    // Sunday 19:00 checked in; Monday 12:00 Cairo, Sunday's night still open: Sunday's card.
    world.punches.push({
      _id: new Types.ObjectId(),
      employeeId: new Types.ObjectId(employeeId),
      at: new Date('2026-11-29T17:00:00.000Z'),
      direction: 'in',
      source: 'device',
      supersededBy: null,
    });
    at('2026-11-30T10:40:00.000Z');
    const day = await mobilePunchService.me(ctx);
    expect(day.workDate).toBe('2026-11-29');
    // Monday's phone punch does not become Sunday's check-out.
    expect(day.checkIn?.at).toBe('2026-11-29T17:00:00.000Z');
    expect(day.checkOut).toBeNull();
  });
});

describe('a shift’s check-out a little after it ended is still that shift’s', () => {
  it('a 24-hour guard leaving at the 08:10 handover checks out the ending shift', async () => {
    // The review's case: from 08:00 the card spoke for Monday and offered only its check-in, so
    // Sunday could not be checked out from the phone — while a reader's 08:10 check-out is
    // Sunday's. Monday's shift starts as Sunday's ends, so the guard has to leave first.
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = null;
    world.pattern = { startTime: '08:00', endTime: '08:00', crossesMidnight: true, ...NO_GRACE };
    at('2026-11-29T05:55:00.000Z');
    await punch(ctx, phone, 'in');
    at('2026-11-30T06:10:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.workDate).toBe('2026-11-29');
    expect(card.checkIn?.at).toBe('2026-11-29T05:55:00.000Z');
    const day = await punch(ctx, phone, 'out', { workDate: card.workDate });
    expect(day.outcome).toBe('recorded');
    expect(day.workDate).toBe('2026-11-29');
    expect(day.checkOut).toMatchObject({ at: '2026-11-30T06:10:00.000Z', direction: 'out' });
    expect(phoneRows()).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-29', 'out'],
    ]);
    // Checked out: the card moves on to Monday, its check-in still free.
    const monday = await mobilePunchService.me(ctx);
    expect(monday.workDate).toBe('2026-11-30');
    expect(monday.checkIn).toBeNull();
  });

  it('a night’s 06:05 check-out before a 09:00 day is the night’s, until the day starts', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    // 22:00–06:00 on Sunday, the 09:00–17:00 day shift on Monday: Monday's window opens at 03:00.
    world.shiftByDate.set('2026-11-29', String(NIGHT_SHIFT));
    at('2026-11-29T20:00:00.000Z');
    await punch(ctx, phone, 'in');
    at('2026-11-30T04:05:00.000Z');
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-29');
    const day = await punch(ctx, phone, 'out', { workDate: '2026-11-29' });
    // Written for Sunday — not for Monday as a check-out with no arrival, Sunday left with none.
    expect(day.workDate).toBe('2026-11-29');
    expect(day.checkOut?.at).toBe('2026-11-30T04:05:00.000Z');
    expect(phoneRows()).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-29', 'out'],
    ]);
    expect(world.computed.at(-1)).toMatchObject({ workDate: '2026-11-29' });
  });

  it('from the next shift’s start a forgotten check-out lets go: the press is the arrival', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.shiftByDate.set('2026-11-29', String(NIGHT_SHIFT));
    at('2026-11-29T20:00:00.000Z');
    await punch(ctx, phone, 'in');
    // 09:00 Monday, arriving for the day shift with Sunday's check-out forgotten.
    at('2026-11-30T07:00:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.workDate).toBe('2026-11-30');
    const day = await punch(ctx, phone, 'in', { workDate: card.workDate });
    expect(day.checkIn?.at).toBe('2026-11-30T07:00:00.000Z');
    expect(phoneRows()).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-30', 'in'],
    ]);
  });
});

describe('working times switched off: the card is a check-in and a check-out, tied to no hours', () => {
  beforeEach(() => {
    world.workingTimes = false;
    world.pattern = { startTime: '09:00', endTime: '17:00', crossesMidnight: false, ...NO_GRACE };
  });

  it('shows no working hours, whoever has a shift or a pattern', async () => {
    const { ctx } = person();
    expect((await mobilePunchService.me(ctx)).shift).toBeNull();
    world.defaultShiftId = null;
    expect((await mobilePunchService.me(ctx)).shift).toBeNull();
  });

  it('takes a check-in at any hour — the pattern’s 03:00 opening is gone', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    // 01:30 Cairo on Monday.
    at('2026-11-29T23:30:00.000Z');
    const day = await punch(ctx, phone, 'in');
    expect(day).toMatchObject({ outcome: 'recorded', workDate: '2026-11-30', dayOpensAt: null });
  });

  it('a night: in at 20:00, out at 08:00 on the evening’s date, then tonight’s is free', async () => {
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    at('2026-11-29T18:00:00.000Z');
    expect((await punch(ctx, phone, 'in')).workDate).toBe('2026-11-29');

    at('2026-11-30T06:00:00.000Z');
    expect(await mobilePunchService.me(ctx)).toMatchObject({
      workDate: '2026-11-29',
      checkIn: { at: '2026-11-29T18:00:00.000Z' },
      checkOut: null,
    });
    const out = await punch(ctx, phone, 'out', { workDate: '2026-11-29' });
    expect(out).toMatchObject({
      outcome: 'recorded',
      workDate: '2026-11-29',
      checkOut: { at: '2026-11-30T06:00:00.000Z' },
    });
    expect(world.computed.at(-1)).toEqual({ employeeId, workDate: '2026-11-29' });

    // Opened again on the way out it still says the night is done; later it is Monday's card.
    at('2026-11-30T06:10:00.000Z');
    expect((await mobilePunchService.me(ctx)).workDate).toBe('2026-11-29');
    at('2026-11-30T17:55:00.000Z');
    const tonight = await punch(ctx, phone, 'in');
    expect(tonight).toMatchObject({ outcome: 'recorded', workDate: '2026-11-30' });
    expect(phoneRows()).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-29', 'out'],
      ['2026-11-30', 'in'],
    ]);
  });

  it('a check-out forgotten yesterday does not stand in the way of this morning’s check-in', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    at('2026-11-29T07:00:00.000Z');
    await punch(ctx, phone, 'in');
    at('2026-11-30T06:55:00.000Z');
    expect(await punch(ctx, phone, 'in')).toMatchObject({
      outcome: 'recorded',
      workDate: '2026-11-30',
    });
  });
});

describe('a punch the engine would fold into the last scan is not written — whatever that scan was', () => {
  it('a reader check-out pressed on arrival: the phone check-in waits out the gap', async () => {
    // The review's case: the 08:55 check-in was folded into the reader's 08:50 scan and written —
    // the day read «انصراف فقط» all day, and every later check-in was «already recorded».
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    readerScan(employeeId, '2026-11-30T06:50:00.000Z', 'out');
    at('2026-11-30T06:55:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.retapOpensAt).toBe('2026-11-30T07:00:00.000Z');
    const early = await punch(ctx, phone, 'in');
    expect(early.outcome).toBe('held');
    expect(early.checkIn).toBeNull();
    expect(phoneRows()).toEqual([]);
    expect(world.computed).toEqual([]);
    at('2026-11-30T07:00:00.000Z');
    const day = await punch(ctx, phone, 'in');
    expect(day.outcome).toBe('recorded');
    expect(day.checkIn).toMatchObject({ at: '2026-11-30T07:00:00.000Z', origin: 'mobile' });
    expect(day.retapOpensAt).toBe('2026-11-30T07:10:00.000Z');
  });

  it('a reader scan with no direction at the exit: the phone check-out waits, then counts', async () => {
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    readerScan(employeeId, '2026-11-30T06:00:00.000Z', 'in');
    readerScan(employeeId, '2026-11-30T14:58:00.000Z', 'unknown');
    at('2026-11-30T15:03:00.000Z');
    const early = await punch(ctx, phone, 'out');
    expect(early.outcome).toBe('held');
    expect(early.retapOpensAt).toBe('2026-11-30T15:08:00.000Z');
    expect(early.checkOut).toMatchObject({ at: '2026-11-30T14:58:00.000Z', direction: 'unknown' });
    expect(phoneRows()).toEqual([]);
    at('2026-11-30T15:08:00.000Z');
    const day = await punch(ctx, phone, 'out');
    expect(day.outcome).toBe('recorded');
    expect(day.checkOut).toMatchObject({
      at: '2026-11-30T15:08:00.000Z',
      origin: 'mobile',
      direction: 'out',
    });
  });

  it('a phone check-out a reader scan swallowed afterwards: the card is told the slot is spent', async () => {
    // Written and counted at 17:00 — then the branch syncs a scan with no direction from 16:58,
    // and the engine folds the phone's check-out into it. Nothing can count a second phone
    // check-out: the card is told, and a press answers `alreadyRecorded` with no «recorded».
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    await punch(ctx, phone, 'in');
    at('2026-11-30T15:00:00.000Z');
    expect((await punch(ctx, phone, 'out')).outcome).toBe('recorded');
    readerScan(employeeId, '2026-11-30T14:58:00.000Z', 'unknown');
    at('2026-11-30T15:20:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.checkOut).toMatchObject({ at: '2026-11-30T14:58:00.000Z', direction: 'unknown' });
    expect(card.phoneRecorded).toEqual({ in: true, out: true });
    const again = await punch(ctx, phone, 'out');
    expect(again.outcome).toBe('alreadyRecorded');
    expect(phoneRows()).toEqual([
      ['2026-11-30', 'in'],
      ['2026-11-30', 'out'],
    ]);
  });
});

describe('a card read before a cut-over and pressed after it writes nothing', () => {
  it('last night’s check-out pressed once tonight’s window opened leaves tonight’s its own', async () => {
    // The review's case: the card at 15:58 offered Sunday's check-out; pressed at 16:01 it was
    // written for Monday — before Monday's arrival, so never its departure — and Monday's real
    // check-out at 06:00 on Tuesday was «already recorded».
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    world.defaultShiftId = String(NIGHT_SHIFT);
    at('2026-11-29T20:00:00.000Z');
    await punch(ctx, phone, 'in');
    at('2026-11-30T13:58:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.workDate).toBe('2026-11-29');
    at('2026-11-30T14:01:00.000Z');
    const stale = await punch(ctx, phone, 'out', { workDate: card.workDate });
    expect(stale.outcome).toBe('stale');
    // The answer is the new day, to choose again from.
    expect(stale.workDate).toBe('2026-11-30');
    expect(stale.checkIn).toBeNull();
    // A page from before the field sends no work date: a check-out for a day with no check-in is
    // out of date all the same.
    expect((await punch(ctx, phone, 'out')).outcome).toBe('stale');
    expect(phoneRows()).toEqual([['2026-11-29', 'in']]);
    // Tonight's check-in and tomorrow morning's check-out are Monday's, both written and counted.
    at('2026-11-30T20:00:00.000Z');
    expect((await punch(ctx, phone, 'in', { workDate: '2026-11-30' })).outcome).toBe('recorded');
    at('2026-12-01T04:00:00.000Z');
    const morning = await punch(ctx, phone, 'out', { workDate: '2026-11-30' });
    expect(morning.outcome).toBe('recorded');
    expect(morning.checkOut?.at).toBe('2026-12-01T04:00:00.000Z');
    expect(phoneRows()).toEqual([
      ['2026-11-29', 'in'],
      ['2026-11-30', 'in'],
      ['2026-11-30', 'out'],
    ]);
  });

  it('a day shift’s late check-out pressed as the next day’s window opens', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    at('2026-11-29T07:00:00.000Z');
    await punch(ctx, phone, 'in');
    // 02:58 Monday: still Sunday's. 03:01: Monday's window has opened.
    at('2026-11-30T00:58:00.000Z');
    const card = await mobilePunchService.me(ctx);
    expect(card.workDate).toBe('2026-11-29');
    at('2026-11-30T01:01:00.000Z');
    expect((await punch(ctx, phone, 'out', { workDate: card.workDate })).outcome).toBe('stale');
    at('2026-11-30T07:00:00.000Z');
    expect((await punch(ctx, phone, 'in', { workDate: '2026-11-30' })).outcome).toBe('recorded');
    at('2026-11-30T15:00:00.000Z');
    const day = await punch(ctx, phone, 'out', { workDate: '2026-11-30' });
    expect(day.outcome).toBe('recorded');
    expect(day.checkOut?.at).toBe('2026-11-30T15:00:00.000Z');
  });
});

describe('«am I inside?», before the press', () => {
  const place = (ctx: AuthContext, { lat, lng, accuracyMeters }: MobilePosition) =>
    mobilePunchService.place(ctx, { lat, lng, accuracyMeters });

  it('answers what a punch from there is then told, and keeps nothing', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const there = outside(new Date('2026-11-30T06:59:58.000Z'));
    const here = inside(new Date('2026-11-30T06:59:58.000Z'));

    const far = await place(ctx, there);
    expect(far).toMatchObject({ inside: false, area: { name: 'المقر الرئيسي' } });
    expect(await place(ctx, here)).toMatchObject({ inside: true });
    expect(world.attempts).toEqual([]);
    expect(world.punches).toEqual([]);

    expect((await refusalOf(punch(ctx, phone, 'in', { position: there }))).reason).toBe(
      'outsideAreas',
    );
    const kept = (world.attempts[0] as Row)['nearestArea'] as { distanceMeters: number };
    expect(far.area?.distanceMeters).toBe(kept.distanceMeters);
    expect((await punch(ctx, phone, 'in', { position: here })).outcome).toBe('recorded');
  });

  it('is an employee’s to ask: an account with none behind it is refused', async () => {
    const { ctx } = person();
    const stranger = { ...ctx, userId: new Types.ObjectId().toString() };
    await expect(place(stranger, inside(new Date()))).rejects.toMatchObject({
      code: ErrorCodes.NOT_FOUND,
    });
  });

  it('says so when no area is active anywhere', async () => {
    const { ctx } = person();
    (world.areas[0] as Row)['isActive'] = false;
    expect(await place(ctx, inside(new Date()))).toEqual({ inside: false, area: null });
  });
});

describe('every refusal is kept, with what the phone sent', () => {
  it('outside every area: refused, and kept with the nearest area and its distance', async () => {
    const { ctx, employeeId } = person();
    const { phone } = await registerPhone(ctx);
    const position = outside(new Date('2026-11-30T06:59:58.000Z'));
    expect(await refusalOf(punch(ctx, phone, 'in', { position }))).toEqual({
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      status: 422,
      reason: 'outsideAreas',
    });
    expect(world.punches).toEqual([]);
    expect(world.attempts).toHaveLength(1);
    const attempt = world.attempts[0] as Row;
    expect(attempt).toMatchObject({
      at: new Date('2026-11-30T07:00:00.000Z'),
      kind: 'in',
      reason: 'outsideAreas',
      position,
      deviceId: (world.devices[0] as Row)['_id'],
      deviceLabel: 'Samsung SM-A546E · Chrome 131',
      keyId: phone.keyId,
      ip: '10.0.0.5',
      userAgent: PHONE.userAgent,
      employeeBranchId: BRANCH,
    });
    expect(String(attempt['employeeId'])).toBe(employeeId);
    const nearest = attempt['nearestArea'] as { id: unknown; name: string; distanceMeters: number };
    expect(nearest.id).toBe(HQ_AREA);
    expect(nearest.name).toBe('المقر الرئيسي');
    expect(Number.isInteger(nearest.distanceMeters)).toBe(true);
    expect(nearest.distanceMeters).toBeGreaterThan(900);
    expect(nearest.distanceMeters).toBeLessThan(1_100);
  });

  it('with no active area anywhere, everything is outside — and no area is named', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    (world.areas[0] as Row)['isActive'] = false;
    expect((await refusalOf(punch(ctx, phone, 'in'))).reason).toBe('outsideAreas');
    expect((world.attempts[0] as Row)['nearestArea']).toBeNull();
  });

  it('a stale fix, one from the future, or one too rough is no position', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const cases: [MobilePosition, string][] = [
      [inside(new Date('2026-11-30T06:57:00.000Z')), 'locationUnavailable'],
      [inside(new Date('2026-11-30T07:01:00.000Z')), 'locationUnavailable'],
      [{ ...inside(new Date('2026-11-30T06:59:59.000Z')), accuracyMeters: 150 }, 'lowAccuracy'],
    ];
    for (const [position, reason] of cases) {
      expect((await refusalOf(punch(ctx, phone, 'in', { position }))).reason).toBe(reason);
    }
    expect(world.attempts.map((a) => a['reason'])).toEqual(cases.map(([, reason]) => reason));
    expect(world.punches).toEqual([]);
  });

  it('from a computer: notAPhone, before anything is verified', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    expect((await refusalOf(punch(ctx, phone, 'in', { client: DESKTOP }))).reason).toBe(
      'notAPhone',
    );
    expect((world.attempts[0] as Row)['userAgent']).toBe(DESKTOP.userAgent);
  });

  it('from a phone asking for the desktop site: registered, confirmed and punched like any other', async () => {
    const { ctx } = person();
    const client = IPHONE_DESKTOP_SITE;
    const { phone } = await registerPhone(ctx, new Phone(), client);
    const there = phone.inAnotherBrowser();
    await confirmPhone(ctx, there, { client });
    expect((await punch(ctx, there, 'in', { client })).outcome).toBe('recorded');
    expect(world.attempts).toEqual([]);

    // The same user agent without the page's word is a Mac's.
    const mac = { ...client, phoneDesktopSite: null };
    expect((await refusalOf(punch(ctx, there, 'out', { client: mac }))).reason).toBe('notAPhone');
  });

  it('the fingerprint not checked: fingerprintFailed', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    expect(
      (await refusalOf(punch(ctx, phone, 'in', { assertion: { noUserVerification: true } })))
        .reason,
    ).toBe('fingerprintFailed');
    expect(world.attempts.map((a) => a['reason'])).toEqual(['fingerprintFailed']);
  });

  it('another phone — its key, its credential, or its signature under this key id: deviceMismatch', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const other = new Phone();
    // Another phone's key id.
    expect((await refusalOf(punch(ctx, phone, 'in', { keyId: other.keyId }))).reason).toBe(
      'deviceMismatch',
    );
    // Another phone's fingerprint credential.
    expect(
      (await refusalOf(punch(ctx, phone, 'in', { authenticator: other.authenticator }))).reason,
    ).toBe('deviceMismatch');
    // The right key id and fingerprint, signed by a key this phone does not hold (cleared data,
    // a copied key id).
    expect((await refusalOf(punch(ctx, phone, 'in', { signer: other }))).reason).toBe(
      'deviceMismatch',
    );
    expect(world.attempts).toHaveLength(3);
    expect(world.attempts.map((a) => a['keyId'])).toEqual([other.keyId, phone.keyId, phone.keyId]);
    // Not the registered phone: the attempt does not name it — HR reads «unknown phone».
    expect(world.attempts.map((a) => [a['deviceId'], a['deviceLabel']])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(world.punches).toEqual([]);
  });

  it('keeps the authenticator’s counter even when a later check refuses', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    await refusalOf(punch(ctx, phone, 'in', { position: outside(new Date()) }));
    expect((world.devices[0] as Row)['counter']).toBe(1);
  });
});

describe('what is refused without keeping an attempt', () => {
  it('no registered phone: the punch challenge is refused — nothing was attempted yet', async () => {
    const { ctx } = person();
    expect(await refusalOf(mobilePunchService.punchOptions(ctx, { kind: 'in' }))).toEqual({
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      status: 422,
      reason: 'deviceNotRegistered',
    });
    expect(world.attempts).toEqual([]);
  });

  it('a spent challenge, or one asked for the other kind: ask again (409)', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    const options = await mobilePunchService.punchOptions(ctx, { kind: 'in' });
    const position = inside(new Date(Date.now() - 1_000));
    const body = (kind: MobilePunchKind) => ({
      kind,
      position,
      keyId: phone.keyId,
      deviceSignature: phone.sign(punchSigningPayload(options.challenge, kind, position)),
      assertion: phone.authenticator.authenticate(options, origin),
    });
    expect((await refusalOf(mobilePunchService.punch(ctx, PHONE, body('out')))).code).toBe(
      ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED,
    );
    await mobilePunchService.punch(ctx, PHONE, body('in'));
    expect(await refusalOf(mobilePunchService.punch(ctx, PHONE, body('in')))).toEqual({
      code: ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED,
      status: 409,
      reason: null,
    });
    expect(world.attempts).toEqual([]);
    expect(world.punches).toHaveLength(1);
  });
});

describe('the employee can never punch for somebody else', () => {
  it('another person’s phone and challenge answer nothing for me', async () => {
    const a = person('أحمد علي');
    const b = person('بسمة حسن');
    const { phone: phoneA } = await registerPhone(a.ctx);
    await registerPhone(b.ctx);
    // B holds A's phone: A's key and fingerprint are not B's registered phone.
    expect((await refusalOf(punch(b.ctx, phoneA, 'in'))).reason).toBe('deviceMismatch');
    // A's challenge, answered under B's token: B's session holds no such challenge.
    const optionsA = await mobilePunchService.punchOptions(a.ctx, { kind: 'in' });
    const position = inside(new Date(Date.now() - 1_000));
    const failure = await refusalOf(
      mobilePunchService.punch(b.ctx, PHONE, {
        kind: 'in',
        position,
        keyId: phoneA.keyId,
        deviceSignature: phoneA.sign(punchSigningPayload(optionsA.challenge, 'in', position)),
        assertion: phoneA.authenticator.authenticate(optionsA, origin),
      }),
    );
    expect(failure.code).toBe(ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED);
    expect(world.punches).toEqual([]);
    // Every attempt is filed under the person who made it, never the phone's owner.
    expect(world.attempts.map((x) => String(x['employeeId']))).toEqual([b.employeeId]);
  });
});

describe('what the phone found on its own', () => {
  it('is kept once per kind and reason in ten minutes', async () => {
    const { ctx } = person();
    const report = (
      reason: 'locationDenied' | 'locationUnavailable',
      kind: MobilePunchKind = 'in',
    ) => mobilePunchService.reportClientRefusal(ctx, PHONE, { kind, reason, keyId: null });
    await report('locationDenied');
    at('2026-11-30T07:05:00.000Z');
    await report('locationDenied');
    await report('locationUnavailable');
    await report('locationDenied', 'out');
    at('2026-11-30T07:10:01.000Z');
    await report('locationDenied');
    expect(world.attempts.map((a) => [a['kind'], a['reason']])).toEqual([
      ['in', 'locationDenied'],
      ['in', 'locationUnavailable'],
      ['out', 'locationDenied'],
      ['in', 'locationDenied'],
    ]);
    expect(world.attempts[0]).toMatchObject({ position: null, nearestArea: null, deviceId: null });
  });

  it('names the registered phone when the report came from it', async () => {
    const { ctx } = person();
    const { phone } = await registerPhone(ctx);
    await mobilePunchService.reportClientRefusal(ctx, PHONE, {
      kind: 'in',
      reason: 'locationUnavailable',
      keyId: phone.keyId,
    });
    expect(world.attempts[0]).toMatchObject({
      deviceId: (world.devices[0] as Row)['_id'],
      deviceLabel: 'Samsung SM-A546E · Chrome 131',
      keyId: phone.keyId,
    });
  });

  it('names no phone for a report from another phone, or one that holds no key', async () => {
    const { ctx } = person();
    await registerPhone(ctx);
    const other = new Phone();
    await mobilePunchService.reportClientRefusal(ctx, PHONE, {
      kind: 'in',
      reason: 'locationUnavailable',
      keyId: other.keyId,
    });
    await mobilePunchService.reportClientRefusal(ctx, PHONE, {
      kind: 'out',
      reason: 'locationUnavailable',
      keyId: null,
    });
    expect(world.attempts.map((a) => [a['deviceId'], a['deviceLabel'], a['keyId']])).toEqual([
      [null, null, other.keyId],
      [null, null, null],
    ]);
  });

  it('keeps one report of reports sent at the same moment', async () => {
    const { ctx } = person();
    await Promise.all(
      Array.from({ length: 8 }, () =>
        mobilePunchService.reportClientRefusal(ctx, PHONE, {
          kind: 'in',
          reason: 'locationDenied',
          keyId: null,
        }),
      ),
    );
    expect(world.attempts).toHaveLength(1);
  });
});
