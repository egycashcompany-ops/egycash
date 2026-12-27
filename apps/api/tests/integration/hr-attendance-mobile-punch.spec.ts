// D13 — the employee's own phone check-in over HTTP: «الحضور بالبصمة من الموبايل», end to end.
//
// A phone here is what the browser makes on one: a software authenticator answering real WebAuthn
// ceremonies (tests/integration/helpers/soft-authenticator.ts) and a node P-256 key standing in for
// the non-extractable WebCrypto key, signing exactly the text the card signs (ECDSA P-256/SHA-256,
// r‖s). Everything else is real: Express and its middleware, the single-use challenges in the
// cache, the partial unique indexes in MongoDB, the engine's day row, and HR's own routes.
//
// What only this suite can prove: the first phone is the person's at once (no approval, owner
// 2026-11-30) and a second is refused; one check-in and one check-out a work date is the
// DATABASE's rule, so a double tap is the same punch; every refusal is kept where HR reads it;
// HR's removal frees the person to register the next phone; and the routes are own by
// construction — nobody punches for anybody else.
//
// THE CALENDAR IS HELD STILL. The suite runs on whatever day CI does, so this suite's database has
// no rest day and no public holiday, and the one shift runs round the clock — 00:01 to 00:00 the
// next day — so every instant of the Cairo day lies in that day's punch window. Whatever the hour,
// a punch made now is today's work date and today's day row is a working day the engine computes.
//
// Why a NIGHT shift, and not 00:00–23:59 on one day as this suite once had: the engine caps a
// same-day shift's window before the next day's window opens (start − 6 h), so a 00:00 start hands
// everything after 18:00 to tomorrow, and a phone punch written for today after six in the evening
// would have been counted by nobody. A shift that crosses midnight keeps its full window, and
// yesterday's closes at midnight with its shift, so neither day can claim today's punches.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  HrAttendanceSettingKeys,
  HrLeaveSettingKeys,
  platformPermissions,
  SettingKeys,
  type AttendanceAreaDto,
  type AttendanceDayDto,
  type AttendanceEmployeeDayDto,
  type DevicePublicKey,
  type EmployeeDto,
  type MobileAttendanceDeviceDto,
  type MobileDeviceCreationOptionsDto,
  type MobilePosition,
  type MobilePunchKind,
  type MobilePunchOptionsDto,
  type MobilePunchPlaceDto,
  type MobilePunchResultDto,
  type MyMobileAttendanceDto,
  type RefusedPunchAttemptDto,
  type ShiftDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { relyingParty } from '../../src/platform/auth/webauthn-shared';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import { cairoToday, dateOnlyIso } from '../../src/modules/hr/shared/business-date';
import { HolidayModel } from '../../src/modules/hr/work-calendar/holiday.model';
import {
  AttendancePunchModel,
  MobileDeviceModel,
  PunchAttemptModel,
  punchSigningPayload,
} from '../../src/modules/hr/attendance';
import { mobileDeviceRepository } from '../../src/modules/hr/attendance/mobile/mobile-device.repository';
import { type AuthContext } from '../../src/shared/types';
import { SoftAuthenticator } from './helpers/soft-authenticator';

const PASSWORD = 'Str0ng#Pass!';
const MOBILE = '/hr/attendance/mobile';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let hrToken = '';
let BRANCH = '';
let DEPARTMENT = '';
let JOB_TITLE = '';
let ROUND_THE_CLOCK: ShiftDto;
let HQ_AREA: AttendanceAreaDto;
let phoneCounter = 62_000_000;
let nidCounter = 0;
const { origin } = relyingParty();

// ── The places ──────────────────────────────────────────────────────────────

const HQ = { lat: 30.0444, lng: 31.2357 };
/** About 1.1 km north of HQ — inside only an area HR has paused. */
const FAR = { lat: 30.0544, lng: 31.2357 };

/** A fresh 10 m fix taken a few seconds ago, at `where`. */
const fixAt = (where: { lat: number; lng: number }): MobilePosition => ({
  ...where,
  accuracyMeters: 10,
  fixedAt: new Date(Date.now() - 5_000),
});

// ── The browsers ────────────────────────────────────────────────────────────

interface Browser {
  userAgent: string;
  /** The `Sec-CH-UA-Mobile` client hint. */
  mobileHint: '?0' | '?1';
}

const PHONE: Browser = {
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  mobileHint: '?1',
};
const COMPUTER: Browser = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  mobileHint: '?0',
};

/**
 * A phone: the fingerprint credential made on it and the key its browser keeps. A device-bound
 * credential (its counter moves), as a platform authenticator's is. The browser keeps ONE key a
 * phone, whoever signs in on it (web device-key.ts): registering on the same phone again — its
 * owner after HR removed it, or somebody else signed in there — sends the same key with a new
 * credential (`again`).
 */
class Phone {
  readonly authenticator = new SoftAuthenticator(false);

  constructor(
    readonly label = 'Samsung SM-A546E · Chrome 131',
    readonly keyId = randomBytes(16).toString('base64url'),
    private readonly keys = generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  ) {}

  /** The same phone, registered again: its one key, a new fingerprint credential. */
  again(): Phone {
    return new Phone(this.label, this.keyId, this.keys);
  }

  /** The same phone in another browser: that browser's own key, the phone's one credential. */
  inAnotherBrowser(label = 'Samsung SM-A546E · Samsung Internet 27'): Phone {
    const there = new Phone(label);
    Object.assign(there, { authenticator: this.authenticator });
    return there;
  }

  get publicKey(): DevicePublicKey {
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: String(jwk.x), y: String(jwk.y) };
  }

  /** What WebCrypto's `sign` answers: ECDSA P-256 / SHA-256, r‖s (IEEE P1363), base64url. */
  sign(payload: string): string {
    return sign('sha256', Buffer.from(payload, 'utf8'), {
      key: this.keys.privateKey,
      dsaEncoding: 'ieee-p1363',
    }).toString('base64url');
  }
}

// ── Plumbing ────────────────────────────────────────────────────────────────

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-attendance-mobile-punch-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (identifier: string): Promise<string> => {
  await getCache().delByPrefix('rl:'); // keep strict auth rate-limits out of the way
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

type Method = 'get' | 'post' | 'patch' | 'delete';

/** A request with a token, from `browser` when one is named (the employee's own routes). */
const call = (method: Method, path: string, token: string, browser?: Browser) => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  return browser === undefined
    ? req
    : req.set('User-Agent', browser.userAgent).set('Sec-CH-UA-Mobile', browser.mobileHint);
};

const created = <T>(res: request.Response): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { data: T }).data;
};
const ok = <T>(res: request.Response): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: T }).data;
};

/** How a request was refused: the status, the error code and — for a refused punch — the reason. */
const refusal = (res: request.Response) => ({
  status: res.status,
  code: (res.body as { error?: { code?: string } }).error?.code ?? null,
  reason:
    (res.body as { error?: { details?: { code: string }[] } }).error?.details?.[0]?.code ?? null,
});

const nextPhone = (): string => `011${String(phoneCounter++).padStart(8, '0')}`;
const nextNid = (): string => `290010101${String(100 + nidCounter++)}10`;

// ── People ──────────────────────────────────────────────────────────────────

interface Staff {
  emp: EmployeeDto;
  userId: string;
  token: string;
}

/**
 * An employee on the round-the-clock shift (or on `shiftId`), with the login HR's hiring
 * provisions, signed in.
 */
const staff = async (shiftId: string = ROUND_THE_CLOCK.id): Promise<Staff> => {
  const emp = created<EmployeeDto>(
    await call('post', '/hr/employees/direct', adminToken).send({
      personal: {
        identity: {
          fullNameAr: 'موظف الحضور بالموبايل',
          nationalId: nextNid(),
          nationality: 'Egyptian',
        },
        contact: { primaryPhone: nextPhone() },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId: JOB_TITLE,
        departmentId: DEPARTMENT,
        branchId: BRANCH,
        employmentType: 'fullTime',
        probationMonths: 0,
        startDate: '2024-01-01T00:00:00.000Z',
      },
      hiringDate: '2024-01-01T00:00:00.000Z',
    }),
  );
  created(
    await call('post', '/hr/attendance/assignments', adminToken).send({
      employeeId: emp.id,
      shiftId,
      fromDate: '2024-01-02',
    }),
  );
  const reread = ok<EmployeeDto>(await call('get', `/hr/employees/${emp.id}`, adminToken));
  expect(reread.userId).not.toBeNull();
  const userId = String(reread.userId);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  return { emp, userId, token: await login(emp.code) };
};

// ── The employee's own routes ───────────────────────────────────────────────

const myDay = async (token: string): Promise<MyMobileAttendanceDto> =>
  ok<MyMobileAttendanceDto>(await call('get', `${MOBILE}/me`, token, PHONE));

const deviceOptions = (token: string, browser: Browser = PHONE) =>
  call('post', `${MOBILE}/me/device/options`, token, browser).send({});

/** «تسجيل هذا الموبايل» with challenge `options`: the key, the credential made there, the label. */
const registerWith = (token: string, phone: Phone, options: MobileDeviceCreationOptionsDto) =>
  call('post', `${MOBILE}/me/device`, token, PHONE).send({
    keyId: phone.keyId,
    publicKey: phone.publicKey,
    credential: phone.authenticator.register(options, origin),
    label: phone.label,
    platform: 'android',
  });

const register = async (token: string, phone: Phone) =>
  registerWith(token, phone, ok<MobileDeviceCreationOptionsDto>(await deviceOptions(token)));

const confirmOptions = (token: string, browser: Browser = PHONE) =>
  call('post', `${MOBILE}/me/device/confirm/options`, token, browser).send({});

/** «هذا موبايلي المسجّل», from `phone`: its fingerprint answers, and its browser's key is sent. */
const confirm = async (token: string, phone: Phone) =>
  call('post', `${MOBILE}/me/device/confirm`, token, PHONE).send({
    keyId: phone.keyId,
    publicKey: phone.publicKey,
    assertion: phone.authenticator.authenticate(
      ok<MobilePunchOptionsDto>(await confirmOptions(token)),
      origin,
    ),
    label: phone.label,
  });

/** An employee whose phone is registered — the card's day says which. */
const staffWithPhone = async (
  shiftId?: string,
): Promise<Staff & { phone: Phone; deviceId: string }> => {
  const person = await staff(shiftId);
  const phone = new Phone();
  const day = ok<MyMobileAttendanceDto>(await register(person.token, phone));
  if (day.device.status !== 'active') throw new Error('the phone was not registered');
  return { ...person, phone, deviceId: day.device.deviceId };
};

const punchOptions = async (token: string, kind: MobilePunchKind): Promise<MobilePunchOptionsDto> =>
  ok<MobilePunchOptionsDto>(
    await call('post', `${MOBILE}/me/punch/options`, token, PHONE).send({ kind }),
  );

interface PunchBend {
  /** The challenge answered (default: a new one asked for this kind, in this session). */
  options?: MobilePunchOptionsDto;
  position?: MobilePosition;
  /** The work date the card offered the punch for. */
  workDate?: string;
}

/** What the card sends for one punch from `phone`: its fingerprint, its key's signature, the fix. */
const punchBody = (
  phone: Phone,
  kind: MobilePunchKind,
  options: MobilePunchOptionsDto,
  position: MobilePosition,
) => ({
  kind,
  position: { ...position, fixedAt: position.fixedAt.toISOString() },
  keyId: phone.keyId,
  deviceSignature: phone.sign(punchSigningPayload(options.challenge, kind, position)),
  assertion: phone.authenticator.authenticate(options, origin),
});

const punch = async (token: string, phone: Phone, kind: MobilePunchKind, bend: PunchBend = {}) => {
  const options = bend.options ?? (await punchOptions(token, kind));
  return call('post', `${MOBILE}/me/punch`, token, PHONE).send({
    ...punchBody(phone, kind, options, bend.position ?? fixAt(HQ)),
    ...(bend.workDate === undefined ? {} : { workDate: bend.workDate }),
  });
};

// ── What the database and HR hold ───────────────────────────────────────────

const punchesOf = (employeeId: string) =>
  AttendancePunchModel.find({ employeeId: new Types.ObjectId(employeeId) })
    .sort({ at: 1 })
    .lean()
    .exec();

const attemptsOf = (employeeId: string) =>
  PunchAttemptModel.find({ employeeId: new Types.ObjectId(employeeId) })
    .sort({ at: 1 })
    .lean()
    .exec();

const devicesOf = (employeeId: string) =>
  MobileDeviceModel.find({ employeeId: new Types.ObjectId(employeeId) })
    .sort({ registeredAt: 1 })
    .lean()
    .exec();

/** One work date's day row for one employee, as HR's daily sheet reads it. */
const rowOn = async (
  employeeId: string,
  workDate: string,
  token = adminToken,
): Promise<AttendanceDayDto> => {
  const rows = ok<AttendanceDayDto[]>(
    await call(
      'get',
      `/hr/attendance/days?from=${workDate}&to=${workDate}&employeeId=${employeeId}`,
      token,
    ),
  );
  expect(rows).toHaveLength(1);
  return rows[0] as AttendanceDayDto;
};

/** Today's day row for one employee, as HR's daily sheet reads it. */
const todayRow = (employeeId: string): Promise<AttendanceDayDto> =>
  rowOn(employeeId, dateOnlyIso(cairoToday()));

/** HR's «موبايلات الحضور», read by the officer. */
const hrDevices = async (query: string) =>
  ok<MobileAttendanceDeviceDto[]>(
    await call('get', `/hr/attendance/mobile-devices?${query}`, hrToken),
  );

/** HR's «محاولات الحضور المرفوضة» for one person, read by the officer. */
const hrAttempts = async (employeeId: string) =>
  ok<RefusedPunchAttemptDto[]>(
    await call('get', `/hr/attendance/punch-attempts?employeeId=${employeeId}`, hrToken),
  );

// ── The world ───────────────────────────────────────────────────────────────

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('mobile-punch-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  const settingCtx: AuthContext = {
    userId: adminId,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(settingCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  // Working times in force: the nights and the hand-overs below are shifts. They ship switched off
  // (`hr-attendance-scans-only.spec.ts`).
  await settingsService.set(settingCtx, {
    key: HrAttendanceSettingKeys.WorkingTimesEnabled,
    scope: 'organization',
    value: true,
  });
  // Every day a working day (see the note at the top): no rest day, no public holiday.
  await settingsService.set(settingCtx, {
    key: HrLeaveSettingKeys.WeekendDays,
    scope: 'organization',
    value: [],
  });
  await HolidayModel.deleteMany({});
  adminToken = await login('mobile-punch-admin@ecms.local');

  BRANCH = created<{ id: string }>(
    await call('post', '/platform/branches', adminToken).send({
      code: '031',
      name: { ar: 'المركز', en: 'HQ' },
    }),
  ).id;
  DEPARTMENT = created<{ id: string }>(
    await call('post', '/platform/departments', adminToken).send({
      code: 'DEP-MP-1',
      name: { ar: 'العمليات', en: 'Operations' },
      branchId: BRANCH,
    }),
  ).id;
  JOB_TITLE = created<{ id: string }>(
    await call('post', '/platform/job-titles', adminToken).send({
      code: 'JT-MP-1',
      name: { ar: 'أخصائي', en: 'Specialist' },
      jobGrade: 'G5',
    }),
  ).id;
  ROUND_THE_CLOCK = created<ShiftDto>(
    await call('post', '/hr/attendance/shifts', adminToken).send({
      code: 'MOBILE-ROUND-THE-CLOCK',
      name: { ar: 'وردية اليوم كله', en: 'Round the clock' },
      startTime: '00:01',
      endTime: '00:00',
      crossesMidnight: true,
    }),
  );

  // The areas HR draws: the head office, active; and a paused one around FAR.
  HQ_AREA = created<AttendanceAreaDto>(
    await call('post', '/hr/attendance/areas', adminToken).send({
      shape: 'circle',
      name: 'المقر الرئيسي',
      center: HQ,
      radiusMeters: 100,
    }),
  );
  const paused = created<AttendanceAreaDto>(
    await call('post', '/hr/attendance/areas', adminToken).send({
      shape: 'circle',
      name: 'المخزن — متوقف',
      center: FAR,
      radiusMeters: 200,
    }),
  );
  ok(
    await call('patch', `/hr/attendance/areas/${paused.id}`, adminToken).send({ isActive: false }),
  );

  // HR's officer for the phones: exactly the three reading/removing keys, organization-wide.
  const officerRole = await rbacService.createRole(
    {
      name: { en: 'Attendance phones officer', ar: 'مسؤول موبايلات الحضور' },
      permissionKeys: [
        'attendanceMobileDevice.view',
        'attendanceMobileDevice.revoke',
        'attendanceAttempt.view',
      ],
    },
    adminId,
  );
  const officerId = await mkUser('mobile-punch-hr@ecms.local');
  await rbacService.ensureAssignment(officerId, String(officerRole._id), 'organization');
  hrToken = await login('mobile-punch-hr@ecms.local');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

// ── Registering this phone ──────────────────────────────────────────────────

describe('«تسجيل هذا الموبايل» — the first phone is the person’s at once', () => {
  it('starts with no phone, and refuses to register a computer', async () => {
    const person = await staff();
    const day = await myDay(person.token);
    expect(day).toMatchObject({
      workDate: dateOnlyIso(cairoToday()),
      shift: {
        // The employee reads the card in Arabic (their login's language).
        name: 'وردية اليوم كله',
        startTime: '00:01',
        endTime: '00:00',
        crossesMidnight: true,
      },
      checkIn: null,
      checkOut: null,
      // The organization's re-tap gap, at its default: the card holds a check-out by it.
      minPunchGapMinutes: 10,
      device: { status: 'none' },
    });

    expect(refusal(await deviceOptions(person.token, COMPUTER))).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'notAPhone',
    });
    expect(await devicesOf(person.emp.id)).toEqual([]);
  });

  it('registers the phone with its fingerprint and its key: active, no approval, on HR’s list', async () => {
    const person = await staff();
    const phone = new Phone();
    const options = ok<MobileDeviceCreationOptionsDto>(await deviceOptions(person.token));
    // A platform credential that is not discoverable, the fingerprint required, no attestation.
    expect(options.authenticatorSelection).toEqual({
      authenticatorAttachment: 'platform',
      residentKey: 'discouraged',
      requireResidentKey: false,
      userVerification: 'required',
    });
    expect(options.attestation).toBe('none');

    const day = ok<MyMobileAttendanceDto>(await registerWith(person.token, phone, options));
    expect(day.device).toMatchObject({ status: 'active', keyId: phone.keyId, label: phone.label });

    const [stored, ...others] = await devicesOf(person.emp.id);
    expect(others).toEqual([]);
    expect(stored).toMatchObject({
      status: 'active',
      keyId: phone.keyId,
      publicKey: phone.publicKey,
      credentialId: phone.authenticator.id,
      platform: 'android',
    });
    expect(String(stored?.userId)).toBe(person.userId);
    expect(String(stored?.employeeBranchId)).toBe(BRANCH);
    // The one-active rule is the database's, and it exists before the first registration needed it.
    expect((await MobileDeviceModel.collection.indexes()).map((i) => i.name)).toEqual(
      expect.arrayContaining(['ux_active_employee', 'ux_credentialId', 'ux_active_keyId']),
    );

    // The card reads it back; HR sees it registered — there is nothing for HR to approve.
    expect((await myDay(person.token)).device).toMatchObject({
      status: 'active',
      keyId: phone.keyId,
    });
    const listed = await hrDevices(`employeeId=${person.emp.id}`);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      status: 'active',
      label: phone.label,
      platform: 'android',
      lastPunchAt: null,
      revokedAt: null,
      employee: { id: person.emp.id, code: person.emp.code },
    });
  });

  it('refuses a second phone while one is registered — at the challenge and at the answer', async () => {
    const person = await staff();
    // A second phone, signed in on its own, asked for its challenge before the first registered…
    const secondPhone = new Phone('iPhone · Safari 18');
    const secondSession = await login(person.emp.code);
    const earlyOptions = ok<MobileDeviceCreationOptionsDto>(await deviceOptions(secondSession));

    ok(await register(person.token, new Phone()));

    // …so its answer is refused: the person has a phone. HR removes it before another registers.
    expect(refusal(await registerWith(secondSession, secondPhone, earlyOptions))).toEqual({
      status: 409,
      code: ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED,
      reason: null,
    });
    // And from now on no challenge is even issued, in either session.
    for (const token of [person.token, secondSession]) {
      expect(refusal(await deviceOptions(token))).toEqual({
        status: 409,
        code: ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED,
        reason: null,
      });
    }
    const devices = await devicesOf(person.emp.id);
    expect(devices.map((d) => d.status)).toEqual(['active']);
    expect(devices[0]?.keyId).not.toBe(secondPhone.keyId);
  });
});

// ── A day of punches ────────────────────────────────────────────────────────

describe('a day from the phone — one check-in and one check-out, the day row computed', () => {
  let worker: Awaited<ReturnType<typeof staffWithPhone>>;
  let checkInAt = '';

  beforeAll(async () => {
    worker = await staffWithPhone();
  });

  it('checks in inside an area: accepted, written with its evidence, the day row computed', async () => {
    const position = fixAt(HQ);
    const res = await punch(worker.token, worker.phone, 'in', { position });
    const day = ok<MyMobileAttendanceDto>(res);
    expect(day.workDate).toBe(dateOnlyIso(cairoToday()));
    expect(day.checkIn).toMatchObject({ origin: 'mobile', areaName: 'المقر الرئيسي' });
    expect(day.checkOut).toBeNull();
    checkInAt = String(day.checkIn?.at);

    // The punch at the SERVER's time, with what proves where and from which phone.
    const punches = await punchesOf(worker.emp.id);
    expect(punches).toHaveLength(1);
    const written = punches[0];
    expect(written).toMatchObject({
      source: 'mobile',
      direction: 'in',
      deviceId: null,
      supersededBy: null,
      geo: {
        lat: HQ.lat,
        lng: HQ.lng,
        accuracyMeters: 10,
        fixedAt: position.fixedAt,
      },
    });
    expect(written?.at.toISOString()).toBe(checkInAt);
    expect(dateOnlyIso(written?.workDate as Date)).toBe(dateOnlyIso(cairoToday()));
    expect(String(written?.areaId)).toBe(HQ_AREA.id);
    expect(String(written?.mobileDeviceId)).toBe(worker.deviceId);
    expect(String(written?.branchIdAtPunch)).toBe(BRANCH);
    expect(String(written?.employeeBranchId)).toBe(BRANCH);
    expect(String(written?.recordedBy)).toBe(worker.userId);

    // The day row followed at once: a check-in and no check-out yet is `checkedIn` — «حضر فقط»,
    // the ordinary working day (it read `incomplete` before the owner's ruling of 17 November).
    const row = await todayRow(worker.emp.id);
    expect(row).toMatchObject({ status: 'checkedIn', firstInAt: checkInAt, lastOutAt: null });
    expect(row.shiftId).toBe(ROUND_THE_CLOCK.id);

    // The phone's last punch, as HR's list shows it.
    const [listed] = await hrDevices(`employeeId=${worker.emp.id}`);
    expect(listed?.lastPunchAt).toBe(checkInAt);
  });

  it('shows where it was made, in the scan log a manager reads and in the employee’s own', async () => {
    const today = dateOnlyIso(cairoToday());
    const period = `from=${today}&to=${today}`;
    const place = {
      areaId: HQ_AREA.id,
      areaName: 'المقر الرئيسي',
      lat: HQ.lat,
      lng: HQ.lng,
      accuracyMeters: 10,
    };
    const read = ok<AttendanceEmployeeDayDto[]>(
      await call(
        'get',
        `/hr/attendance/days/employee-period?${period}&employeeId=${worker.emp.id}`,
        adminToken,
      ),
    );
    expect(read[0]?.punches).toEqual([
      expect.objectContaining({ at: checkInAt, source: 'mobile', role: 'arrival', place }),
    ]);
    const own = ok<AttendanceEmployeeDayDto[]>(
      await call('get', `/hr/attendance/days/me/period?${period}`, worker.token),
    );
    expect(own[0]?.punches[0]?.place).toEqual(place);
  });

  it('a second check-in is the same check-in — the database holds one a work date', async () => {
    const day = ok<MyMobileAttendanceDto>(await punch(worker.token, worker.phone, 'in'));
    expect(day.checkIn?.at).toBe(checkInAt);
    expect(day.checkOut).toBeNull();
    expect(await punchesOf(worker.emp.id)).toHaveLength(1);
    expect(await attemptsOf(worker.emp.id)).toEqual([]);
    expect((await AttendancePunchModel.collection.indexes()).map((i) => i.name)).toContain(
      'ux_mobile_employee_workDate_direction',
    );
  });

  it('checks out; a second check-out is the same check-out', async () => {
    // The working day passes: the check-in is moved two hours back, as if made this morning. (A
    // check-out within the organization's re-tap gap of the check-in — ten minutes by default — is
    // the check-in again and is not written, and the suite cannot wait two hours.)
    const earlier = new Date(new Date(checkInAt).getTime() - 2 * 60 * 60 * 1000);
    await AttendancePunchModel.updateOne(
      { employeeId: new Types.ObjectId(worker.emp.id), direction: 'in' },
      { $set: { at: earlier } },
    ).exec();
    checkInAt = earlier.toISOString();

    const day = ok<MyMobileAttendanceDto>(await punch(worker.token, worker.phone, 'out'));
    expect(day.checkIn).toMatchObject({ at: checkInAt, origin: 'mobile' });
    expect(day.checkOut).toMatchObject({ origin: 'mobile', areaName: 'المقر الرئيسي' });
    const checkOutAt = String(day.checkOut?.at);

    const again = ok<MyMobileAttendanceDto>(await punch(worker.token, worker.phone, 'out'));
    expect(again.checkOut?.at).toBe(checkOutAt);
    const punches = await punchesOf(worker.emp.id);
    expect(punches.map((p) => [p.source, p.direction])).toEqual([
      ['mobile', 'in'],
      ['mobile', 'out'],
    ]);

    // The card and the day row agree: the same first-in and last-out, a computed day.
    const row = await todayRow(worker.emp.id);
    expect(row).toMatchObject({ firstInAt: checkInAt, lastOutAt: checkOutAt });
    // Both ends counted: not a day with one end missing. (Which word it is — late, early — turns
    // on the hour the suite runs at against a round-the-clock shift, so it is not pinned here.)
    expect(['checkedIn', 'checkedOut', 'incomplete', 'pending']).not.toContain(row.status);
    expect(row.workedMinutes).toBeGreaterThanOrEqual(120);
    expect(await myDay(worker.token)).toMatchObject({
      checkIn: { at: checkInAt },
      checkOut: { at: checkOutAt },
    });
  });
});

describe('the reader and the phone — the first counts, on the card and on the day row alike', () => {
  it('a reader scan half an hour before the phone’s check-in is the check-in', async () => {
    const worker = await staffWithPhone();
    // A presence-only reader at the branch logs no direction (owner: «لو بصم على الموبايل وبصم على
    // البصمة احسب الاولى»). Half an hour back is in today's window whatever the hour: the round-the-
    // clock shift's window opens at 18:01 the evening before.
    const scannedAt = new Date(Date.now() - 30 * 60 * 1000);
    await AttendancePunchModel.create({
      employeeId: new Types.ObjectId(worker.emp.id),
      at: scannedAt,
      direction: 'unknown',
      source: 'device',
      deviceId: 'K40-MOBILE-SUITE',
      branchIdAtPunch: new Types.ObjectId(BRANCH),
      employeeBranchId: new Types.ObjectId(BRANCH),
      importBatchId: null,
      supersededBy: null,
      note: null,
      recordedBy: null,
    });

    const day = ok<MyMobileAttendanceDto>(await punch(worker.token, worker.phone, 'in'));
    // The phone's check-in is recorded — and neither the check-in nor a check-out.
    expect(day.checkIn).toEqual({
      at: scannedAt.toISOString(),
      origin: 'device',
      areaName: null,
      direction: 'unknown',
    });
    expect(day.checkOut).toBeNull();
    expect((await punchesOf(worker.emp.id)).map((p) => p.source)).toEqual(['device', 'mobile']);

    // The day row the phone punch recomputed reads the same two scans the same way.
    const row = await todayRow(worker.emp.id);
    expect(row).toMatchObject({
      status: 'checkedIn',
      firstInAt: scannedAt.toISOString(),
      lastOutAt: null,
    });
    expect(row.flags).toContain('repeatedPunches');
    expect(await myDay(worker.token)).toMatchObject({ checkIn: { at: scannedAt.toISOString() } });
  });
});

// ── The work date of a night ────────────────────────────────────────────────

describe('a night shift — a punch is written for a date whose window holds it', () => {
  // 22:00–06:00. The clock is set rather than waited for: a Monday in February, Cairo on UTC+2,
  // every instant chosen so a night's windows decide it (the 14th's runs 16:00 → 18:00 the next
  // day; the 15th's opens at 16:00). Each step signs in afresh, so the session and its token are
  // minted on the clock they are used under.
  let NIGHT: ShiftDto;

  beforeAll(async () => {
    NIGHT = created<ShiftDto>(
      await call('post', '/hr/attendance/shifts', adminToken).send({
        code: 'MOBILE-NIGHT',
        name: { ar: 'الوردية الليلية', en: 'Night shift' },
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a check-in forgotten last night, pressed at 06:05, leaves tonight’s check-in its own', async () => {
    const worker = await staffWithPhone(NIGHT.id);
    vi.useFakeTimers({ toFake: ['Date'] });

    // 06:05 on Monday the 15th. The 15th's window has not opened (16:00), so a punch written for
    // the 15th now was counted by neither day — and it held the 15th's one phone check-in.
    vi.setSystemTime(new Date('2027-02-15T04:05:00.000Z'));
    let token = await login(worker.emp.code);
    expect((await myDay(token)).workDate).toBe('2027-02-14');
    const morning = ok<MyMobileAttendanceDto>(await punch(token, worker.phone, 'in'));
    expect(morning.workDate).toBe('2027-02-14');
    expect(morning.checkIn).toMatchObject({ at: '2027-02-15T04:05:00.000Z', origin: 'mobile' });
    // Counted where it was written: the 14th's day row has it, as it would a reader's 06:05.
    const admin = await login('mobile-punch-admin@ecms.local');
    expect(await rowOn(worker.emp.id, '2027-02-14', admin)).toMatchObject({
      status: 'checkedIn',
      firstInAt: '2027-02-15T04:05:00.000Z',
    });

    // 22:00 the same Monday: the 15th's own check-in — written, counted, not «already recorded».
    vi.setSystemTime(new Date('2027-02-15T20:00:00.000Z'));
    token = await login(worker.emp.code);
    const before = await myDay(token);
    expect(before).toMatchObject({ workDate: '2027-02-15', checkIn: null, dayOpensAt: null });
    const tonight = ok<MyMobileAttendanceDto>(await punch(token, worker.phone, 'in'));
    expect(tonight.workDate).toBe('2027-02-15');
    expect(tonight.checkIn).toMatchObject({ at: '2027-02-15T20:00:00.000Z', origin: 'mobile' });
    expect(
      (await punchesOf(worker.emp.id)).map((p) => [dateOnlyIso(p.workDate as Date), p.direction]),
    ).toEqual([
      ['2027-02-14', 'in'],
      ['2027-02-15', 'in'],
    ]);
    const evening = await login('mobile-punch-admin@ecms.local');
    expect(await rowOn(worker.emp.id, '2027-02-15', evening)).toMatchObject({
      status: 'checkedIn',
      firstInAt: '2027-02-15T20:00:00.000Z',
    });
  });

  it('a night whose only departure is a reader’s last scan takes the morning check-out', async () => {
    const worker = await staffWithPhone(NIGHT.id);
    vi.useFakeTimers({ toFake: ['Date'] });

    // 22:00 on the 16th, checked in from the phone; a presence-only reader logs 02:00.
    vi.setSystemTime(new Date('2027-02-16T20:00:00.000Z'));
    let token = await login(worker.emp.code);
    ok(await punch(token, worker.phone, 'in'));
    await AttendancePunchModel.create({
      employeeId: new Types.ObjectId(worker.emp.id),
      at: new Date('2027-02-17T00:00:00.000Z'),
      direction: 'unknown',
      source: 'device',
      deviceId: 'K40-MOBILE-SUITE',
      branchIdAtPunch: new Types.ObjectId(BRANCH),
      employeeBranchId: new Types.ObjectId(BRANCH),
      importBatchId: null,
      supersededBy: null,
      note: null,
      recordedBy: null,
    });

    // 06:30 on the 17th: the 02:00 scan is the engine's departure for now, not a check-out — the
    // card keeps the check-out open, for the 16th.
    vi.setSystemTime(new Date('2027-02-17T04:30:00.000Z'));
    token = await login(worker.emp.code);
    expect(await myDay(token)).toMatchObject({
      workDate: '2027-02-16',
      checkOut: { at: '2027-02-17T00:00:00.000Z', direction: 'unknown' },
    });
    const closed = ok<MyMobileAttendanceDto>(await punch(token, worker.phone, 'out'));
    expect(closed.workDate).toBe('2027-02-16');
    expect(closed.checkOut).toMatchObject({
      at: '2027-02-17T04:30:00.000Z',
      origin: 'mobile',
      direction: 'out',
    });
    const admin = await login('mobile-punch-admin@ecms.local');
    expect(await rowOn(worker.emp.id, '2027-02-16', admin)).toMatchObject({
      firstInAt: '2027-02-16T20:00:00.000Z',
      lastOutAt: '2027-02-17T04:30:00.000Z',
    });
  });
});

describe('the cut-overs — a late check-out, a punch the engine would fold, a card out of date', () => {
  // A day shift 09:00–17:00 and a night 22:00–06:00, on a clock that is set (Cairo on UTC+2).
  let DAY: ShiftDto;
  let NIGHT: ShiftDto;

  beforeAll(async () => {
    DAY = created<ShiftDto>(
      await call('post', '/hr/attendance/shifts', adminToken).send({
        code: 'MOBILE-CUTOVER-DAY',
        name: { ar: 'الوردية الصباحية', en: 'Day shift' },
        startTime: '09:00',
        endTime: '17:00',
        crossesMidnight: false,
      }),
    );
    NIGHT = created<ShiftDto>(
      await call('post', '/hr/attendance/shifts', adminToken).send({
        code: 'MOBILE-CUTOVER-NIGHT',
        name: { ar: 'الوردية الليلية', en: 'Night shift' },
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const readerScan = (employeeId: string, at: string, direction: 'in' | 'out' | 'unknown') =>
    AttendancePunchModel.create({
      employeeId: new Types.ObjectId(employeeId),
      at: new Date(at),
      direction,
      source: 'device',
      deviceId: 'K40-MOBILE-SUITE',
      branchIdAtPunch: new Types.ObjectId(BRANCH),
      employeeBranchId: new Types.ObjectId(BRANCH),
      importBatchId: null,
      supersededBy: null,
      note: null,
      recordedBy: null,
    });

  const phoneRows = async (employeeId: string) =>
    (await punchesOf(employeeId))
      .filter((p) => p.source === 'mobile')
      .map((p) => [dateOnlyIso(p.workDate as Date), p.direction]);

  it('a night’s 06:05 check-out before a 09:00 day is the night’s', async () => {
    // The 20th is a night (a one-day assignment over the standing day shift); the 21st a day,
    // whose window opens at 03:00 — before the night ends. The 06:05 check-out went to the 21st as
    // a check-out with no arrival, and the 20th kept none.
    const worker = await staffWithPhone(DAY.id);
    created(
      await call('post', '/hr/attendance/assignments', adminToken).send({
        employeeId: worker.emp.id,
        shiftId: NIGHT.id,
        fromDate: '2027-02-20',
        toDate: '2027-02-20',
      }),
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-20T20:00:00.000Z'));
    let token = await login(worker.emp.code);
    ok(await punch(token, worker.phone, 'in'));
    vi.setSystemTime(new Date('2027-02-21T04:05:00.000Z'));
    token = await login(worker.emp.code);
    const card = await myDay(token);
    expect(card).toMatchObject({ workDate: '2027-02-20', checkIn: { origin: 'mobile' } });
    const day = ok<MobilePunchResultDto>(
      await punch(token, worker.phone, 'out', { workDate: card.workDate }),
    );
    expect(day).toMatchObject({
      outcome: 'recorded',
      workDate: '2027-02-20',
      checkOut: { at: '2027-02-21T04:05:00.000Z', direction: 'out' },
    });
    expect(await phoneRows(worker.emp.id)).toEqual([
      ['2027-02-20', 'in'],
      ['2027-02-20', 'out'],
    ]);
    const admin = await login('mobile-punch-admin@ecms.local');
    expect(await rowOn(worker.emp.id, '2027-02-20', admin)).toMatchObject({
      firstInAt: '2027-02-20T20:00:00.000Z',
      lastOutAt: '2027-02-21T04:05:00.000Z',
    });
  });

  it('a reader check-out pressed on arrival: the phone check-in waits out the gap', async () => {
    const worker = await staffWithPhone(DAY.id);
    vi.useFakeTimers({ toFake: ['Date'] });
    await readerScan(worker.emp.id, '2027-02-24T06:50:00.000Z', 'out');
    vi.setSystemTime(new Date('2027-02-24T06:55:00.000Z'));
    let token = await login(worker.emp.code);
    expect((await myDay(token)).retapOpensAt).toBe('2027-02-24T07:00:00.000Z');
    const early = ok<MobilePunchResultDto>(await punch(token, worker.phone, 'in'));
    expect(early).toMatchObject({ outcome: 'held', checkIn: null });
    expect(await phoneRows(worker.emp.id)).toEqual([]);
    // At 09:00 the reader's 08:50 is the gap behind: the check-in is written and counted.
    vi.setSystemTime(new Date('2027-02-24T07:00:00.000Z'));
    token = await login(worker.emp.code);
    const day = ok<MobilePunchResultDto>(await punch(token, worker.phone, 'in'));
    expect(day).toMatchObject({
      outcome: 'recorded',
      checkIn: { at: '2027-02-24T07:00:00.000Z', origin: 'mobile' },
      phoneRecorded: { in: true, out: false },
    });
    const admin = await login('mobile-punch-admin@ecms.local');
    expect(await rowOn(worker.emp.id, '2027-02-24', admin)).toMatchObject({
      firstInAt: '2027-02-24T07:00:00.000Z',
    });
  });

  it('a card read before tonight’s window opened, pressed after it, writes nothing', async () => {
    const worker = await staffWithPhone(NIGHT.id);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-22T20:00:00.000Z'));
    let token = await login(worker.emp.code);
    ok(await punch(token, worker.phone, 'in'));
    // 15:58 on the 23rd: last night's check-out is still offered. Pressed at 16:01, once the 23rd's
    // window has opened.
    vi.setSystemTime(new Date('2027-02-23T13:58:00.000Z'));
    token = await login(worker.emp.code);
    const card = await myDay(token);
    expect(card.workDate).toBe('2027-02-22');
    vi.setSystemTime(new Date('2027-02-23T14:01:00.000Z'));
    const stale = ok<MobilePunchResultDto>(
      await punch(token, worker.phone, 'out', { workDate: card.workDate }),
    );
    expect(stale).toMatchObject({ outcome: 'stale', workDate: '2027-02-23', checkIn: null });
    expect(await phoneRows(worker.emp.id)).toEqual([['2027-02-22', 'in']]);
    // A work date that is not a real day is refused before anything is read.
    const bad = await punch(token, worker.phone, 'out', { workDate: '2027-02-30' });
    expect(bad.status).toBe(400);
  });
});

// ── Refused, and kept ───────────────────────────────────────────────────────

describe('a refused punch is kept for HR — «محاولات الحضور المرفوضة»', () => {
  let worker: Awaited<ReturnType<typeof staffWithPhone>>;

  beforeAll(async () => {
    worker = await staffWithPhone();
  });

  it('says where the phone is before the press, and keeps nothing of having asked', async () => {
    const place = (position: { lat: number; lng: number }, more: object = {}) =>
      call('post', `${MOBILE}/me/place`, worker.token, PHONE).send({
        ...position,
        accuracyMeters: 10,
        ...more,
      });
    expect(ok<MobilePunchPlaceDto>(await place(HQ))).toMatchObject({
      inside: true,
      area: { name: 'المقر الرئيسي', distanceMeters: 0 },
    });
    const far = ok<MobilePunchPlaceDto>(await place(FAR));
    // FAR lies inside an area HR paused: a paused area is not named either.
    expect(far).toMatchObject({ inside: false, area: { name: 'المقر الرئيسي' } });
    expect(far.area?.distanceMeters).toBeGreaterThan(950);
    expect(await attemptsOf(worker.emp.id)).toEqual([]);
    expect(await punchesOf(worker.emp.id)).toEqual([]);
    // Neither a stranger's question nor one about somebody else.
    expect((await call('post', `${MOBILE}/me/place`, 'nobody', PHONE).send(HQ)).status).toBe(401);
    expect((await place(HQ, { employeeId: worker.emp.id })).status).toBe(400);
  });

  it('outside every active area: 422 outsideAreas, kept with the nearest area, nothing punched', async () => {
    // FAR lies inside an area HR paused: a paused area accepts nothing.
    const position = fixAt(FAR);
    const res = await punch(worker.token, worker.phone, 'in', { position });
    expect(refusal(res)).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'outsideAreas',
    });
    expect(await punchesOf(worker.emp.id)).toEqual([]);

    const [kept, ...more] = await attemptsOf(worker.emp.id);
    expect(more).toEqual([]);
    expect(kept).toMatchObject({
      kind: 'in',
      reason: 'outsideAreas',
      position: { lat: FAR.lat, lng: FAR.lng, accuracyMeters: 10, fixedAt: position.fixedAt },
      nearestArea: { name: 'المقر الرئيسي' },
      keyId: worker.phone.keyId,
      deviceLabel: worker.phone.label,
      userAgent: PHONE.userAgent,
    });
    expect(String(kept?.nearestArea?.id)).toBe(HQ_AREA.id);
    // About 1.1 km from the centre, so about a kilometre from the 100 m edge.
    expect(kept?.nearestArea?.distanceMeters).toBeGreaterThan(950);
    expect(kept?.nearestArea?.distanceMeters).toBeLessThan(1_050);
    expect(String(kept?.deviceId)).toBe(worker.deviceId);
    expect(String(kept?.employeeBranchId)).toBe(BRANCH);
    expect(kept?.ip).not.toBeNull();
  });

  it('another phone’s key: 422 deviceMismatch, kept with the key it named', async () => {
    const other = new Phone('Xiaomi 23129RAA4G · Chrome 131');
    const res = await punch(worker.token, other, 'in');
    expect(refusal(res)).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'deviceMismatch',
    });
    expect(await punchesOf(worker.emp.id)).toEqual([]);
    const kept = (await attemptsOf(worker.emp.id)).find((a) => a.reason === 'deviceMismatch');
    expect(kept).toMatchObject({ kind: 'in', keyId: other.keyId });
    // NOT recorded against the person's registered phone — the one this was not. An attempt names
    // the registered phone only when it came from it (the service's `keep`, fixed in review): HR
    // reads «unknown phone» here, and the key this phone sent stays on the attempt as the evidence.
    // This suite still expected the registered phone's id, which named the wrong phone.
    expect(kept?.deviceId ?? null).toBeNull();
    expect(kept?.deviceLabel ?? null).toBeNull();
  });

  it('HR reads the phone and the refusals with its keys', async () => {
    const attempts = await hrAttempts(worker.emp.id);
    expect(attempts.map((a) => a.reason).sort()).toEqual(['deviceMismatch', 'outsideAreas']);
    expect(attempts.every((a) => a.employee.id === worker.emp.id)).toBe(true);
    const outside = attempts.find((a) => a.reason === 'outsideAreas');
    expect(outside).toMatchObject({
      kind: 'in',
      position: { lat: FAR.lat, lng: FAR.lng, accuracyMeters: 10 },
      nearestArea: { id: HQ_AREA.id, name: 'المقر الرئيسي' },
      deviceLabel: worker.phone.label,
    });
    // Evidence HR has no use for stays out of the screen.
    expect(Object.keys(outside ?? {})).not.toContain('keyId');
    expect(Object.keys(outside ?? {})).not.toContain('userAgent');

    expect((await hrDevices(`employeeId=${worker.emp.id}`)).map((d) => d.id)).toEqual([
      worker.deviceId,
    ]);
    // Only the refusals are listed — a refused punch never reached the punches the engine reads.
    expect(await punchesOf(worker.emp.id)).toEqual([]);
  });

  it('the employee’s own login reaches none of HR’s routes (403), only their own card', async () => {
    // The login hiring provisioned: the self-service keys at `own`, and none of HR's five.
    const { permissions } = ok<{ permissions: Record<string, string> }>(
      await call('get', '/auth/me', worker.token),
    );
    expect(permissions['attendance.view']).toBe('own');
    for (const key of [
      'attendanceArea.view',
      'attendanceArea.manage',
      'attendanceMobileDevice.view',
      'attendanceMobileDevice.revoke',
      'attendanceAttempt.view',
    ]) {
      expect(permissions[key], key).toBeUndefined();
    }

    const someId = new Types.ObjectId().toString();
    const hrRoutes: [Method, string][] = [
      ['get', '/hr/attendance/areas'],
      ['post', '/hr/attendance/areas'],
      ['patch', `/hr/attendance/areas/${HQ_AREA.id}`],
      ['delete', `/hr/attendance/areas/${HQ_AREA.id}`],
      ['get', '/hr/attendance/mobile-devices'],
      ['post', `/hr/attendance/mobile-devices/${worker.deviceId}/revoke`],
      ['post', `/hr/attendance/mobile-devices/${someId}/revoke`],
      ['get', '/hr/attendance/punch-attempts'],
    ];
    for (const [method, path] of hrRoutes) {
      const res = await call(method, path, worker.token, PHONE).send({ reason: 'x' });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    // Nothing moved: the phone is still theirs and the area still HR's.
    expect((await myDay(worker.token)).device).toMatchObject({ status: 'active' });
    const areas = ok<AttendanceAreaDto[]>(await call('get', '/hr/attendance/areas', adminToken));
    expect(areas.map((a) => a.id)).toContain(HQ_AREA.id);
  });
});

// ── HR removes the phone ────────────────────────────────────────────────────

describe('«حذف الموبايل» — HR removes the phone, and the person registers the next one', () => {
  it('stops the removed phone at once and lets the next one register, active at once', async () => {
    const worker = await staffWithPhone();
    // A challenge the old phone asked for before the removal.
    const early = await punchOptions(worker.token, 'in');

    // Only HR's key removes a phone: the employee cannot remove their own, the officer can.
    const revokePath = `/hr/attendance/mobile-devices/${worker.deviceId}/revoke`;
    const own = await call('post', revokePath, worker.token).send({ reason: 'موبايل جديد' });
    expect(own.status).toBe(403);
    const removed = ok<MobileAttendanceDeviceDto>(
      await call('post', revokePath, hrToken).send({ reason: 'موبايل جديد' }),
    );
    expect(removed).toMatchObject({
      id: worker.deviceId,
      status: 'revoked',
      reason: 'موبايل جديد',
    });
    expect(removed.revokedAt).not.toBeNull();
    expect(removed.revokedByName).not.toBeNull();
    expect((await myDay(worker.token)).device).toEqual({ status: 'none' });

    // No challenge for a person with no phone — and nothing kept: nothing was attempted yet.
    expect(
      refusal(
        await call('post', `${MOBILE}/me/punch/options`, worker.token, PHONE).send({ kind: 'in' }),
      ),
    ).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'deviceNotRegistered',
    });
    expect(await attemptsOf(worker.emp.id)).toEqual([]);
    // The challenge asked before the removal is answered — refused, and kept.
    expect(refusal(await punch(worker.token, worker.phone, 'in', { options: early }))).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'deviceNotRegistered',
    });
    const [notRegistered] = await attemptsOf(worker.emp.id);
    expect(notRegistered).toMatchObject({ reason: 'deviceNotRegistered', deviceId: null });

    // The next phone registers the way the first did: no code, no approval, active at once.
    const next = new Phone('Samsung SM-S921B · Chrome 131');
    const day = ok<MyMobileAttendanceDto>(await register(worker.token, next));
    expect(day.device).toMatchObject({ status: 'active', keyId: next.keyId, label: next.label });

    // The removed phone is now another phone.
    expect(refusal(await punch(worker.token, worker.phone, 'in'))).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'deviceMismatch',
    });
    // The new one punches.
    const punched = ok<MyMobileAttendanceDto>(await punch(worker.token, next, 'in'));
    expect(punched.checkIn).toMatchObject({ origin: 'mobile', areaName: 'المقر الرئيسي' });
    const punches = await punchesOf(worker.emp.id);
    expect(punches).toHaveLength(1);
    expect(String(punches[0]?.mobileDeviceId)).toBe(
      day.device.status === 'active' ? day.device.deviceId : 'none',
    );

    // HR's two tabs: the removed phone with who and why, the new one registered.
    const revokedTab = await hrDevices(`status=revoked&employeeId=${worker.emp.id}`);
    expect(revokedTab.map((d) => [d.id, d.reason])).toEqual([[worker.deviceId, 'موبايل جديد']]);
    const activeTab = await hrDevices(`status=active&employeeId=${worker.emp.id}`);
    expect(activeTab.map((d) => d.label)).toEqual([next.label]);

    // Removed twice: told so.
    const again = await call('post', revokePath, hrToken).send({ reason: 'مرة أخرى' });
    expect(again.status).toBe(409);
  });
});

describe('one phone serves one employee at a time', () => {
  it('a colleague signed in on my phone cannot register it — until HR removes mine', async () => {
    const owner = await staffWithPhone();
    const colleague = await staff();
    // The colleague signs in on the owner's phone: the browser's one key, a new credential.
    expect(refusal(await register(colleague.token, owner.phone.again()))).toEqual({
      status: 409,
      code: ErrorCodes.MOBILE_DEVICE_TAKEN,
      reason: null,
    });
    expect(await devicesOf(colleague.emp.id)).toEqual([]);
    expect((await myDay(colleague.token)).device).toEqual({ status: 'none' });

    // HR removes the owner's registration: the same phone is free, and registers again.
    ok(
      await call('post', `/hr/attendance/mobile-devices/${owner.deviceId}/revoke`, hrToken).send({
        reason: 'سُلِّم الموبايل لزميل',
      }),
    );
    const day = ok<MyMobileAttendanceDto>(await register(colleague.token, owner.phone.again()));
    expect(day.device).toMatchObject({ status: 'active', keyId: owner.phone.keyId });
  });
});

// ── The registered phone, in a browser without its key ──────────────────────

describe('«هذا موبايلي المسجّل» — the registered phone opened in another browser', () => {
  it('confirms itself with its fingerprint and punches, with nothing for HR to do', async () => {
    const worker = await staffWithPhone();
    const there = worker.phone.inAnotherBrowser();
    expect(refusal(await punch(worker.token, there, 'in')).reason).toBe('deviceMismatch');

    const day = ok<MyMobileAttendanceDto>(await confirm(worker.token, there));
    expect(day.device).toMatchObject({
      status: 'active',
      deviceId: worker.deviceId,
      keyId: there.keyId,
      label: there.label,
    });
    // The same registration, its key replaced: nothing removed, nothing added.
    const devices = await devicesOf(worker.emp.id);
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      status: 'active',
      keyId: there.keyId,
      publicKey: there.publicKey,
      credentialId: worker.phone.authenticator.id,
    });

    const punched = ok<MyMobileAttendanceDto>(await punch(worker.token, there, 'in'));
    expect(punched.checkIn).toMatchObject({ origin: 'mobile', areaName: 'المقر الرئيسي' });
    // One key at a time: the browser it was registered in confirms itself the same way.
    expect(refusal(await punch(worker.token, worker.phone, 'out')).reason).toBe('deviceMismatch');
    ok(await confirm(worker.token, worker.phone));
  });

  it('refuses another phone, a computer, and a person with no registered phone', async () => {
    const worker = await staffWithPhone();
    expect(refusal(await confirm(worker.token, new Phone()))).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'fingerprintFailed',
    });
    expect(refusal(await confirmOptions(worker.token, COMPUTER)).reason).toBe('notAPhone');
    expect((await devicesOf(worker.emp.id)).map((d) => d.keyId)).toEqual([worker.phone.keyId]);

    const newcomer = await staff();
    expect(refusal(await confirmOptions(newcomer.token)).reason).toBe('deviceNotRegistered');
  });

  it('never brings back a phone HR removed while the prompt was open', async () => {
    const worker = await staffWithPhone();
    ok(
      await call('post', `/hr/attendance/mobile-devices/${worker.deviceId}/revoke`, hrToken).send({
        reason: 'موبايل جديد',
      }),
    );
    const there = worker.phone.inAnotherBrowser();
    // The write itself, past every check before it: the removal landed in between.
    const { keyId, publicKey, label } = there;
    expect(
      await mobileDeviceRepository.rebindKey(
        worker.deviceId,
        { keyId, publicKey, label },
        worker.userId,
      ),
    ).toBeNull();
    expect((await devicesOf(worker.emp.id)).map((d) => [d.status, d.keyId])).toEqual([
      ['revoked', worker.phone.keyId],
    ]);
  });

  it('refuses a browser whose key is another employee’s registered phone', async () => {
    const owner = await staffWithPhone();
    const colleague = await staffWithPhone();
    // My phone's credential, answering in the browser where my colleague's registration lives.
    const there = colleague.phone.again();
    Object.assign(there, { authenticator: owner.phone.authenticator });
    expect(refusal(await confirm(owner.token, there))).toEqual({
      status: 409,
      code: ErrorCodes.MOBILE_DEVICE_TAKEN,
      reason: null,
    });
    expect((await devicesOf(owner.emp.id)).map((d) => d.keyId)).toEqual([owner.phone.keyId]);
  });
});

// ── Own by construction ─────────────────────────────────────────────────────

describe('nobody punches for somebody else', () => {
  let alice: Awaited<ReturnType<typeof staffWithPhone>>;
  let bob: Awaited<ReturnType<typeof staffWithPhone>>;

  beforeAll(async () => {
    alice = await staffWithPhone();
    bob = await staffWithPhone();
  });

  it('a request naming another person is refused before anything is read', async () => {
    const options = await punchOptions(alice.token, 'in');
    const named = await call('post', `${MOBILE}/me/punch`, alice.token, PHONE).send({
      ...punchBody(alice.phone, 'in', options, fixAt(HQ)),
      employeeId: bob.emp.id,
    });
    expect(named.status).toBe(400);
    expect(refusal(named).code).toBe(ErrorCodes.VALIDATION_FAILED);
    const namedOptions = await call('post', `${MOBILE}/me/punch/options`, alice.token, PHONE).send({
      kind: 'in',
      employeeId: bob.emp.id,
    });
    expect(namedOptions.status).toBe(400);

    // The card is the caller's, whatever the query says.
    const card = ok<MyMobileAttendanceDto>(
      await call('get', `${MOBILE}/me?employeeId=${bob.emp.id}`, alice.token, PHONE),
    );
    expect(card.device).toMatchObject({ status: 'active', keyId: alice.phone.keyId });
    expect(await punchesOf(bob.emp.id)).toEqual([]);
  });

  it('another person’s phone in my session is another phone: refused, kept under MY name', async () => {
    const res = await punch(alice.token, bob.phone, 'in');
    expect(refusal(res)).toEqual({
      status: 422,
      code: ErrorCodes.MOBILE_PUNCH_REFUSED,
      reason: 'deviceMismatch',
    });
    const kept = await attemptsOf(alice.emp.id);
    expect(kept.map((a) => [a.reason, a.keyId])).toEqual([['deviceMismatch', bob.phone.keyId]]);
    expect(await punchesOf(alice.emp.id)).toEqual([]);
    expect(await punchesOf(bob.emp.id)).toEqual([]);
    expect(await attemptsOf(bob.emp.id)).toEqual([]);
  });

  it('another person’s challenge cannot be answered from my session — and stays theirs', async () => {
    const bobsOptions = await punchOptions(bob.token, 'in');
    // Bob's own phone, Bob's challenge — but sent with Alice's login: Alice has no challenge left.
    const res = await call('post', `${MOBILE}/me/punch`, alice.token, PHONE).send(
      punchBody(bob.phone, 'in', bobsOptions, fixAt(HQ)),
    );
    expect(refusal(res)).toEqual({
      status: 409,
      code: ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED,
      reason: null,
    });
    expect(await punchesOf(alice.emp.id)).toEqual([]);
    expect(await punchesOf(bob.emp.id)).toEqual([]);

    // Bob's challenge was never touched: Bob answers it himself, and the punch is Bob's.
    const day = ok<MyMobileAttendanceDto>(
      await punch(bob.token, bob.phone, 'in', { options: bobsOptions }),
    );
    expect(day.checkIn).toMatchObject({ origin: 'mobile' });
    expect((await punchesOf(bob.emp.id)).map((p) => String(p.mobileDeviceId))).toEqual([
      bob.deviceId,
    ]);
    expect(await punchesOf(alice.emp.id)).toEqual([]);
    // A refused challenge is not a refused punch: nothing more was kept for either.
    expect((await attemptsOf(alice.emp.id)).map((a) => a.reason)).toEqual(['deviceMismatch']);
    expect(await attemptsOf(bob.emp.id)).toEqual([]);
  });
});
