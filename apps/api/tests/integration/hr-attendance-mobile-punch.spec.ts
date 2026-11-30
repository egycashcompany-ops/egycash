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
// no rest day and no public holiday, and the one shift (00:00–23:59, same day) attributes every
// instant of the Cairo day to that day. Whatever the hour, a punch made now is today's work date
// and today's day row is a working day the engine computes.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  HrLeaveSettingKeys,
  platformPermissions,
  SettingKeys,
  type AttendanceAreaDto,
  type AttendanceDayDto,
  type DevicePublicKey,
  type EmployeeDto,
  type MobileAttendanceDeviceDto,
  type MobileDeviceCreationOptionsDto,
  type MobilePosition,
  type MobilePunchKind,
  type MobilePunchOptionsDto,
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
let ALL_DAY: ShiftDto;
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

/** An employee on the all-day shift, with the login HR's hiring provisions, signed in. */
const staff = async (): Promise<Staff> => {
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
      shiftId: ALL_DAY.id,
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

/** An employee whose phone is registered — the card's day says which. */
const staffWithPhone = async (): Promise<Staff & { phone: Phone; deviceId: string }> => {
  const person = await staff();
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
  return call('post', `${MOBILE}/me/punch`, token, PHONE).send(
    punchBody(phone, kind, options, bend.position ?? fixAt(HQ)),
  );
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

/** Today's day row for one employee, as HR's daily sheet reads it. */
const todayRow = async (employeeId: string): Promise<AttendanceDayDto> => {
  const today = dateOnlyIso(cairoToday());
  const rows = ok<AttendanceDayDto[]>(
    await call(
      'get',
      `/hr/attendance/days?from=${today}&to=${today}&employeeId=${employeeId}`,
      adminToken,
    ),
  );
  expect(rows).toHaveLength(1);
  return rows[0] as AttendanceDayDto;
};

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
  ALL_DAY = created<ShiftDto>(
    await call('post', '/hr/attendance/shifts', adminToken).send({
      code: 'MOBILE-ALL-DAY',
      name: { ar: 'وردية اليوم كله', en: 'All day' },
      startTime: '00:00',
      endTime: '23:59',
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
      shift: { startTime: '00:00', endTime: '23:59', crossesMidnight: false },
      checkIn: null,
      checkOut: null,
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

    // The day row followed at once: a check-in and no check-out yet is `incomplete` (D6).
    const row = await todayRow(worker.emp.id);
    expect(row).toMatchObject({ status: 'incomplete', firstInAt: checkInAt, lastOutAt: null });
    expect(row.shiftId).toBe(ALL_DAY.id);

    // The phone's last punch, as HR's list shows it.
    const [listed] = await hrDevices(`employeeId=${worker.emp.id}`);
    expect(listed?.lastPunchAt).toBe(checkInAt);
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
    // check-out within 15 minutes of the check-in is one punch with it — recorded, not counted —
    // and the suite cannot wait two hours.)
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
    expect(row.status).not.toBe('incomplete');
    expect(row.workedMinutes).toBeGreaterThanOrEqual(120);
    expect(await myDay(worker.token)).toMatchObject({
      checkIn: { at: checkInAt },
      checkOut: { at: checkOutAt },
    });
  });
});

// ── Refused, and kept ───────────────────────────────────────────────────────

describe('a refused punch is kept for HR — «محاولات الحضور المرفوضة»', () => {
  let worker: Awaited<ReturnType<typeof staffWithPhone>>;

  beforeAll(async () => {
    worker = await staffWithPhone();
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
    // Recorded against the person's registered phone — the one this was not.
    expect(String(kept?.deviceId)).toBe(worker.deviceId);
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
