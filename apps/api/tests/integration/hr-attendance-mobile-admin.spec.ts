// D13 — HR's three phone check-in screens over HTTP: the areas («مناطق الحضور»), the registered
// phones («موبايلات الحضور») and the refused attempts («محاولات الحضور المرفوضة»).
//
// What only a database and the real middleware can prove: each route's key and scope, the area
// rules as the API answers them, a removal that frees the person to register the next phone (the
// partial unique index), and the reach of a branch reader. The phones and the attempts are written
// straight through their models here — registering a phone and a refused punch are the employee
// endpoints' to prove, with the fingerprint ceremony; this suite is about what HR sees and does.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  type MobilePunchRefusal,
  platformPermissions,
  SettingKeys,
  type AttendanceAreaDto,
  type EmployeeDto,
  type MobileAttendanceDeviceDto,
  type RefusedAttemptsByAreaDto,
  type RefusedPunchAttemptDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  AttendancePunchModel,
  MobileDeviceModel,
  PunchAttemptModel,
  mobileAttendanceIndexesReady,
} from '../../src/modules/hr/attendance';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let outsiderToken = '';
let essToken = '';
let areaReaderToken = '';
let alexReaderToken = '';
let HQ = '';
let ALEX = '';
let HQ_DEPARTMENT = '';
let ALEX_DEPARTMENT = '';
let JOB_TITLE = '';
let hqEmployee: EmployeeDto;
let alexEmployee: EmployeeDto;
let phoneCounter = 61_000_000;
let nidCounter = 0;
let keyCounter = 0;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-attendance-mobile-admin-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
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
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const nextPhone = (): string => `011${String(phoneCounter++).padStart(8, '0')}`;
const nextNid = (): string => `290010101${String(100 + nidCounter++)}10`;
/** A phone key id / credential id of the shapes the contracts accept, unique per call. */
const nextKey = (prefix: string): string => `${prefix}${String(keyCounter++).padStart(20, '0')}`;

const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token: string) =>
  request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);

const regEmployee = async (branchId: string, departmentId: string): Promise<EmployeeDto> => {
  const res = await call('post', '/hr/employees/direct', adminToken).send({
    personal: {
      identity: { fullNameAr: 'موظف الموبايل', nationalId: nextNid(), nationality: 'Egyptian' },
      contact: { primaryPhone: nextPhone() },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId: JOB_TITLE,
      departmentId,
      branchId,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2024-01-01T00:00:00.000Z',
    },
    hiringDate: '2024-01-01T00:00:00.000Z',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as EmployeeDto;
};

/** A registered phone, as the employee's own registration leaves it. */
const registerPhone = async (employee: EmployeeDto, branchId: string): Promise<string> => {
  const doc = await MobileDeviceModel.create({
    employeeId: new Types.ObjectId(employee.id),
    userId: new Types.ObjectId(),
    employeeBranchId: new Types.ObjectId(branchId),
    status: 'active',
    keyId: nextKey('k'),
    publicKey: { kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) },
    credentialId: nextKey('c'),
    credentialPublicKey: 'pQECAyYgASFYIA',
    counter: 0,
    transports: ['internal'],
    label: 'Samsung SM-A546E · Chrome 131',
    platform: 'android',
    registeredAt: new Date(),
  });
  return String(doc._id);
};

const POLYGON = [
  { lat: 30.0444, lng: 31.2357 },
  { lat: 30.0444, lng: 31.2369 },
  { lat: 30.0454, lng: 31.2369 },
  { lat: 30.0454, lng: 31.2357 },
];
const BOW_TIE = [
  { lat: 30.0444, lng: 31.2357 },
  { lat: 30.0454, lng: 31.2369 },
  { lat: 30.0444, lng: 31.2369 },
  { lat: 30.0454, lng: 31.2357 },
];

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  await mobileAttendanceIndexesReady();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('mobile-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  const ctx: AuthContext = {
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
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('mobile-admin@ecms.local');

  const post = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await call('post', path, adminToken).send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  HQ = await post('/platform/branches', { code: '021', name: { ar: 'المركز', en: 'HQ' } });
  ALEX = await post('/platform/branches', { code: '022', name: { ar: 'الإسكندرية', en: 'Alex' } });
  HQ_DEPARTMENT = await post('/platform/departments', {
    code: 'DEP-MB-1',
    name: { ar: 'الأمن', en: 'Security' },
    branchId: HQ,
  });
  ALEX_DEPARTMENT = await post('/platform/departments', {
    code: 'DEP-MB-2',
    name: { ar: 'العمليات', en: 'Operations' },
    branchId: ALEX,
  });
  JOB_TITLE = await post('/platform/job-titles', {
    code: 'JT-MB-1',
    name: { ar: 'أخصائي', en: 'Specialist' },
    jobGrade: 'G5',
  });
  hqEmployee = await regEmployee(HQ, HQ_DEPARTMENT);
  alexEmployee = await regEmployee(ALEX, ALEX_DEPARTMENT);

  const role = async (en: string, permissionKeys: string[]): Promise<string> =>
    String((await rbacService.createRole({ name: { en, ar: en }, permissionKeys }, adminId))._id);

  await mkUser('mobile-outsider@ecms.local');
  outsiderToken = await login('mobile-outsider@ecms.local');

  // The self-service bundle's attendance keys, at `own` — what every employee holds.
  const ess = await role('Self-service attendance', [
    'attendance.view',
    'attendance.requestRegularization',
  ]);
  const essId = await mkUser('mobile-ess@ecms.local', HQ);
  await rbacService.ensureAssignment(essId, ess, 'own');
  essToken = await login('mobile-ess@ecms.local');

  const areaReader = await role('Areas reader', ['attendanceArea.view']);
  const areaReaderId = await mkUser('mobile-area-reader@ecms.local');
  await rbacService.ensureAssignment(areaReaderId, areaReader, 'organization');
  areaReaderToken = await login('mobile-area-reader@ecms.local');

  const alexHr = await role('Alexandria phones', [
    'attendanceMobileDevice.view',
    'attendanceMobileDevice.revoke',
    'attendanceAttempt.view',
  ]);
  const alexHrId = await mkUser('mobile-alex-hr@ecms.local', ALEX);
  await rbacService.ensureAssignment(alexHrId, alexHr, 'branch');
  alexReaderToken = await login('mobile-alex-hr@ecms.local');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the HR routes refuse whoever does not hold their key', () => {
  const HR_ROUTES: ['get' | 'post' | 'patch' | 'delete', string][] = [
    ['get', '/hr/attendance/areas'],
    ['post', '/hr/attendance/areas'],
    ['patch', `/hr/attendance/areas/${new Types.ObjectId().toString()}`],
    ['delete', `/hr/attendance/areas/${new Types.ObjectId().toString()}`],
    ['get', '/hr/attendance/mobile-devices'],
    ['post', `/hr/attendance/mobile-devices/${new Types.ObjectId().toString()}/revoke`],
    ['get', '/hr/attendance/punch-attempts'],
  ];

  it('answers 403 to an account with no key at all', async () => {
    for (const [method, path] of HR_ROUTES) {
      const res = await call(method, path, outsiderToken).send({});
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('answers 403 to the self-service keys — an employee reaches only their own card', async () => {
    for (const [method, path] of HR_ROUTES) {
      const res = await call(method, path, essToken).send({});
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('lets an areas reader read the map, and draw nothing', async () => {
    expect((await call('get', '/hr/attendance/areas', areaReaderToken)).status).toBe(200);
    const res = await call('post', '/hr/attendance/areas', areaReaderToken).send({
      shape: 'polygon',
      name: 'x',
      points: POLYGON,
    });
    expect(res.status).toBe(403);
  });
});

describe('«مناطق الحضور» — the areas', () => {
  let polygonId = '';
  let circleId = '';

  it('draws an outline and a circle, both active', async () => {
    const polygon = await call('post', '/hr/attendance/areas', adminToken).send({
      shape: 'polygon',
      name: 'المقر الرئيسي',
      points: POLYGON,
      note: 'البوابة الشمالية',
    });
    expect(polygon.status, JSON.stringify(polygon.body)).toBe(201);
    const area = polygon.body.data as AttendanceAreaDto;
    expect(area).toMatchObject({
      shape: 'polygon',
      points: POLYGON,
      center: null,
      radiusMeters: null,
      isActive: true,
      note: 'البوابة الشمالية',
      punchesLast30Days: 0,
    });
    expect(area.updatedByName).not.toBeNull();
    polygonId = area.id;

    const circle = await call('post', '/hr/attendance/areas', adminToken).send({
      shape: 'circle',
      name: 'فرع الإسكندرية',
      center: { lat: 31.2001, lng: 29.9187 },
      radiusMeters: 120,
    });
    expect(circle.status, JSON.stringify(circle.body)).toBe(201);
    circleId = (circle.body.data as AttendanceAreaDto).id;
  });

  it('refuses an outline that crosses itself, naming why', async () => {
    const res = await call('post', '/hr/attendance/areas', adminToken).send({
      shape: 'polygon',
      name: 'خطأ',
      points: BOW_TIE,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(
      (res.body.error.details as { field: string; code: string }[]).map((d) => [d.field, d.code]),
    ).toEqual([['body.points', 'SELF_INTERSECTION']]);
  });

  it('refuses a circle smaller than the range', async () => {
    const res = await call('post', '/hr/attendance/areas', adminToken).send({
      shape: 'circle',
      name: 'صغيرة',
      center: { lat: 30, lng: 31 },
      radiusMeters: 5,
    });
    expect(res.status).toBe(400);
  });

  it('refuses an outline on a circle — a shape is chosen once', async () => {
    const res = await call('patch', `/hr/attendance/areas/${circleId}`, adminToken).send({
      points: POLYGON,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].code).toBe('NOT_A_POLYGON');
  });

  it('counts the phone punches accepted in each area over the last 30 days', async () => {
    const at = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await AttendancePunchModel.create({
      employeeId: new Types.ObjectId(hqEmployee.id),
      at,
      direction: 'in',
      source: 'mobile',
      employeeBranchId: new Types.ObjectId(HQ),
      branchIdAtPunch: new Types.ObjectId(HQ),
      workDate: new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())),
      areaId: new Types.ObjectId(polygonId),
    });
    // Older than the window: not counted.
    await AttendancePunchModel.create({
      employeeId: new Types.ObjectId(hqEmployee.id),
      at: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
      direction: 'in',
      source: 'mobile',
      employeeBranchId: new Types.ObjectId(HQ),
      workDate: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
      areaId: new Types.ObjectId(polygonId),
    });
    const res = await call('get', '/hr/attendance/areas', adminToken);
    expect(res.status).toBe(200);
    const byId = new Map((res.body.data as AttendanceAreaDto[]).map((a) => [a.id, a]));
    expect(byId.get(polygonId)?.punchesLast30Days).toBe(1);
    expect(byId.get(circleId)?.punchesLast30Days).toBe(0);
  });

  it('pauses an area and edits its name', async () => {
    const res = await call('patch', `/hr/attendance/areas/${polygonId}`, adminToken).send({
      isActive: false,
      name: 'المقر الرئيسي — المبنى أ',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({ isActive: false, name: 'المقر الرئيسي — المبنى أ' });
  });

  it('removes an area: gone from the list, its punches untouched', async () => {
    expect((await call('delete', `/hr/attendance/areas/${circleId}`, adminToken)).status).toBe(204);
    const res = await call('get', '/hr/attendance/areas', adminToken);
    expect((res.body.data as AttendanceAreaDto[]).map((a) => a.id)).not.toContain(circleId);
    expect((await call('delete', `/hr/attendance/areas/${circleId}`, adminToken)).status).toBe(404);
  });
});

describe('«موبايلات الحضور» — the registered phones', () => {
  let hqPhone = '';
  let alexPhone = '';

  beforeAll(async () => {
    hqPhone = await registerPhone(hqEmployee, HQ);
    alexPhone = await registerPhone(alexEmployee, ALEX);
  });

  it('lists the active phones with each person, and finds one by employee code', async () => {
    const all = await call('get', '/hr/attendance/mobile-devices?status=active', adminToken);
    expect(all.status).toBe(200);
    const rows = all.body.data as MobileAttendanceDeviceDto[];
    expect(rows.map((d) => d.id).sort()).toEqual([hqPhone, alexPhone].sort());
    const hq = rows.find((d) => d.id === hqPhone);
    expect(hq?.employee).toMatchObject({ id: hqEmployee.id, code: hqEmployee.code });
    expect(hq?.employee.department).not.toBeNull();

    const found = await call(
      'get',
      `/hr/attendance/mobile-devices?q=${encodeURIComponent(alexEmployee.code)}`,
      adminToken,
    );
    expect((found.body.data as MobileAttendanceDeviceDto[]).map((d) => d.id)).toEqual([alexPhone]);
  });

  it('keeps one active phone a person — a second is the database’s to refuse', async () => {
    await expect(registerPhone(hqEmployee, HQ)).rejects.toMatchObject({ code: 11000 });
  });

  it('shows a branch reader only the phones of the people in their branch', async () => {
    const res = await call('get', '/hr/attendance/mobile-devices', alexReaderToken);
    expect(res.status).toBe(200);
    expect((res.body.data as MobileAttendanceDeviceDto[]).map((d) => d.id)).toEqual([alexPhone]);
    // …and cannot remove one outside it.
    const out = await call(
      'post',
      `/hr/attendance/mobile-devices/${hqPhone}/revoke`,
      alexReaderToken,
    ).send({ reason: 'ليس من فرعي' });
    expect(out.status).toBe(404);
  });

  it('requires a reason to remove a phone', async () => {
    const res = await call(
      'post',
      `/hr/attendance/mobile-devices/${hqPhone}/revoke`,
      adminToken,
    ).send({
      reason: '  ',
    });
    expect(res.status).toBe(400);
  });

  it('removes a phone with HR’s reason; the person may then register the next one', async () => {
    const res = await call(
      'post',
      `/hr/attendance/mobile-devices/${hqPhone}/revoke`,
      adminToken,
    ).send({
      reason: 'موبايل جديد',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const removed = res.body.data as MobileAttendanceDeviceDto;
    expect(removed).toMatchObject({ id: hqPhone, status: 'revoked', reason: 'موبايل جديد' });
    expect(removed.revokedAt).not.toBeNull();
    expect(removed.revokedByName).not.toBeNull();

    // Removed twice: told so.
    const again = await call(
      'post',
      `/hr/attendance/mobile-devices/${hqPhone}/revoke`,
      adminToken,
    ).send({
      reason: 'مرة أخرى',
    });
    expect(again.status).toBe(409);

    // The one-active rule no longer holds the person: the next phone registers.
    const next = await registerPhone(hqEmployee, HQ);
    const revokedTab = await call(
      'get',
      '/hr/attendance/mobile-devices?status=revoked',
      adminToken,
    );
    expect((revokedTab.body.data as MobileAttendanceDeviceDto[]).map((d) => d.id)).toEqual([
      hqPhone,
    ]);
    const activeTab = await call('get', '/hr/attendance/mobile-devices?status=active', adminToken);
    expect((activeTab.body.data as MobileAttendanceDeviceDto[]).map((d) => d.id)).toContain(next);
  });
});

describe('«محاولات الحضور المرفوضة» — the refused attempts', () => {
  beforeAll(async () => {
    const attempt = (
      employee: EmployeeDto,
      branchId: string,
      minutesAgo: number,
      reason: MobilePunchRefusal,
    ) =>
      PunchAttemptModel.create({
        employeeId: new Types.ObjectId(employee.id),
        userId: new Types.ObjectId(),
        employeeBranchId: new Types.ObjectId(branchId),
        at: new Date(Date.now() - minutesAgo * 60_000),
        kind: 'in',
        reason,
        position:
          reason === 'locationDenied'
            ? null
            : { lat: 30.06, lng: 31.25, accuracyMeters: 15, fixedAt: new Date() },
        nearestArea: null,
        deviceId: null,
        deviceLabel: 'iPhone · Safari 18',
        keyId: null,
        ip: '41.1.2.3',
        userAgent: 'Mozilla/5.0 (iPhone)',
      });
    await attempt(hqEmployee, HQ, 30, 'outsideAreas');
    await attempt(alexEmployee, ALEX, 20, 'lowAccuracy');
    await attempt(hqEmployee, HQ, 10, 'locationDenied');
  });

  it('lists every refusal newest first, with the person and without the key or user-agent', async () => {
    const res = await call('get', '/hr/attendance/punch-attempts', adminToken);
    expect(res.status).toBe(200);
    const rows = res.body.data as RefusedPunchAttemptDto[];
    expect(rows.map((r) => r.reason)).toEqual(['locationDenied', 'lowAccuracy', 'outsideAreas']);
    expect(rows[0]?.employee.code).toBe(hqEmployee.code);
    expect(rows[0]?.position).toBeNull();
    expect(rows[2]?.position).toEqual({ lat: 30.06, lng: 31.25, accuracyMeters: 15 });
    expect(Object.keys(rows[0] ?? {})).not.toContain('userAgent');
    expect(Object.keys(rows[0] ?? {})).not.toContain('keyId');
  });

  it('narrows by reason and by person', async () => {
    const byReason = await call(
      'get',
      '/hr/attendance/punch-attempts?reason=outsideAreas',
      adminToken,
    );
    expect((byReason.body.data as RefusedPunchAttemptDto[]).map((r) => r.reason)).toEqual([
      'outsideAreas',
    ]);
    const byPerson = await call(
      'get',
      `/hr/attendance/punch-attempts?employeeId=${alexEmployee.id}`,
      adminToken,
    );
    expect((byPerson.body.data as RefusedPunchAttemptDto[]).map((r) => r.employee.id)).toEqual([
      alexEmployee.id,
    ]);
  });

  it('shows a branch reader only the refusals of the people in their branch', async () => {
    const res = await call('get', '/hr/attendance/punch-attempts', alexReaderToken);
    expect(res.status).toBe(200);
    expect((res.body.data as RefusedPunchAttemptDto[]).map((r) => r.reason)).toEqual([
      'lowAccuracy',
    ]);
  });
});

describe('the refused attempts, gathered by area', () => {
  const MAADI = new Types.ObjectId();
  const PERIOD = 'from=2026-10-01T00:00:00.000Z&to=2026-10-31T23:59:59.999Z';
  const byArea = async (token: string, query = PERIOD) => {
    const res = await call('get', `/hr/attendance/punch-attempts/by-area?${query}`, token);
    expect(res.status).toBe(200);
    return res.body.data as RefusedAttemptsByAreaDto[];
  };

  beforeAll(async () => {
    const outside = (
      employee: EmployeeDto,
      branchId: string,
      at: string,
      distanceMeters: number | null,
      reason: MobilePunchRefusal = 'outsideAreas',
    ) =>
      PunchAttemptModel.create({
        employeeId: new Types.ObjectId(employee.id),
        userId: new Types.ObjectId(),
        employeeBranchId: new Types.ObjectId(branchId),
        at: new Date(at),
        kind: 'in',
        reason,
        position: { lat: 30.06, lng: 31.25, accuracyMeters: 14, fixedAt: new Date(at) },
        nearestArea:
          distanceMeters === null ? null : { id: MAADI, name: 'فرع المعادي', distanceMeters },
        deviceId: null,
        deviceLabel: null,
        keyId: null,
        ip: null,
        userAgent: null,
      });
    // One morning, written out of order: the first press at 06:55 is the day's, not the last one.
    await outside(hqEmployee, HQ, '2026-10-05T05:10:00.000Z', 45);
    await outside(hqEmployee, HQ, '2026-10-05T04:55:00.000Z', 260);
    // 23:50 and 00:10 in Cairo are two days, whatever the date is in London.
    await outside(alexEmployee, ALEX, '2026-10-06T20:50:00.000Z', 900);
    await outside(alexEmployee, ALEX, '2026-10-06T21:10:00.000Z', 30);
    await outside(alexEmployee, ALEX, '2026-10-07T05:00:00.000Z', 30);
    await outside(hqEmployee, HQ, '2026-10-08T05:00:00.000Z', null);
    // Neither of these is about an area.
    await outside(hqEmployee, HQ, '2026-10-05T05:11:00.000Z', null, 'fingerprintFailed');
    await outside(hqEmployee, HQ, '2026-11-01T05:00:00.000Z', 5);
  });

  it('counts each person once, at the first press of their Cairo days', async () => {
    expect(await byArea(adminToken)).toEqual([
      {
        // No area of that id was ever stored: it is named by the attempts, and is not there now.
        area: { id: String(MAADI), name: 'فرع المعادي', state: 'removed', changedAt: null },
        attempts: 5,
        employees: 2,
        // 260 for one; 900 and 30 for the other, whose middle day (the lower of two) is 30.
        byDistance: { near: 1, middle: 1, far: 0 },
        typicalDistanceMeters: 30,
        typicalAccuracyMeters: 14,
        tight: false,
      },
      {
        area: null,
        attempts: 1,
        employees: 1,
        byDistance: { near: 0, middle: 0, far: 0 },
        typicalDistanceMeters: null,
        typicalAccuracyMeters: 14,
        tight: false,
      },
    ]);
  });

  it('says how each area stands now: changed since, paused, removed', async () => {
    const drawn = await call('post', '/hr/attendance/areas', adminToken).send({
      name: 'منطقة الملخص',
      shape: 'circle',
      center: { lat: 30.2, lng: 31.4 },
      radiusMeters: 60,
    });
    expect(drawn.status).toBe(201);
    const { id, updatedAt } = drawn.body.data as AttendanceAreaDto;
    await PunchAttemptModel.create({
      employeeId: new Types.ObjectId(hqEmployee.id),
      userId: new Types.ObjectId(),
      employeeBranchId: new Types.ObjectId(HQ),
      at: new Date('2026-09-05T05:00:00.000Z'),
      kind: 'in',
      reason: 'outsideAreas',
      position: { lat: 30.2, lng: 31.4, accuracyMeters: 9, fixedAt: new Date() },
      nearestArea: { id: new Types.ObjectId(id), name: 'الاسم القديم', distanceMeters: 44 },
      deviceId: null,
      deviceLabel: null,
      keyId: null,
      ip: null,
      userAgent: null,
    });
    const now = async () =>
      (await byArea(adminToken, 'from=2026-09-01T00:00:00.000Z&to=2026-09-30T00:00:00.000Z'))[0]
        ?.area;
    expect(await now()).toEqual({
      id,
      name: 'منطقة الملخص',
      state: 'active',
      changedAt: updatedAt,
    });
    await call('patch', `/hr/attendance/areas/${id}`, adminToken).send({ isActive: false });
    expect((await now())?.state).toBe('paused');
    await call('delete', `/hr/attendance/areas/${id}`, adminToken);
    expect((await now())?.state).toBe('removed');
  });

  it('counts for a branch reader only the people of their branch', async () => {
    expect(await byArea(alexReaderToken)).toMatchObject([{ attempts: 3, employees: 1 }]);
  });

  it('narrows the list to the attempts nearest to one area', async () => {
    const res = await call(
      'get',
      `/hr/attendance/punch-attempts?${PERIOD}&areaId=${String(MAADI)}`,
      adminToken,
    );
    const rows = res.body.data as RefusedPunchAttemptDto[];
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((r) => r.nearestArea?.id))).toEqual(new Set([String(MAADI)]));
  });

  it('takes a period and nothing else', async () => {
    const res = await call('get', '/hr/attendance/punch-attempts/by-area?reason=x', adminToken);
    expect(res.status).toBe(400);
  });
});
