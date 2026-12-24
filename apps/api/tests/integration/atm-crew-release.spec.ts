// «وقت نزول التشغيلة» — docs/12-planning/atm-crew-board.md §25, over real HTTP, real RBAC and a real
// database. The owner, 2026-12-23: «عاوز لما اعمل التشغيله يبقى فيه زرار فوق بحدد الوقت اللى المفروض
// التشغيلة تروح فيه للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل والوقت دا بختاره مره واحده واقدر
// اعدل عليه بس ادام اخترت يفضل موجود»:
//   · one time a branch, set by whoever plans its board, kept until changed;
//   · a day goes out once its time has come AND it is saved, once, to the people on it;
//   · before that its crew hear only that it is coming; after it, each reads their own rows alone;
//   · a save after it went out tells the people whose own row it changed.
//
// Synthetic data only. Days are RELATIVE, one per case group; the clock of the minute's task and of
// «تشغيلتي» is passed in. This file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  AtmCrewTemplates,
  SettingKeys,
  addDaysYmd,
  cairoWallClockInstant,
  cairoYmd,
  platformPermissions,
  type AtmCrewBoardDto,
  type AtmCrewPlanResultDto,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type MyAtmCrewDto,
  type SaveAtmCrewRow,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { NotificationTemplateModel } from '../../src/platform/notifications/notification-template.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AtmCrewDayModel } from '../../src/modules/atm/crew/crew-day.model';
import { AtmCrewAssignmentModel } from '../../src/modules/atm/crew/crew-assignment.model';
import { atmCrewReleaseService } from '../../src/modules/atm/crew/crew-release.service';
import { myAtmCrewService } from '../../src/modules/atm/crew/my-crew.service';
import { FleetDutyAssignmentModel } from '../../src/modules/fleet/roster/duty-assignment.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const TODAY = cairoYmd(new Date());
const shift = (days: number): string => addDaysYmd(TODAY, days);
const TOMORROW = shift(1);
const words = (date: string): string => date.split('-').reverse().join('/');
const oid = (id: string) => new Types.ObjectId(id);

let A = '';
let B = '';
let deptA = '';
let deptB = '';
let deptOther = '';
let jobTitleId = '';
let typeId = '';
let van1 = '';
let van2 = '';
let sector = '';

interface Person {
  employeeId: string;
  userId: string;
  code: string;
}
let leader: Person;
let spec1: Person;
let spec2: Person;
let idle: Person; // of A's crew, on no plan
let crewB: Person;
let outsider: Person; // an employee of no ATM crew

const token = { planner: '', viewer: '', plannerB: '', spec1: '', admin: '' };
let plannerId = '';
let viewerId = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-crew-release-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const call = (
  method: 'get' | 'post' | 'put',
  path: string,
  as: string | null,
  body?: object,
): request.Test => {
  let req = request(app)[method](`/api/v1${path}`);
  if (as !== null) req = req.set('Authorization', `Bearer ${as}`);
  return body === undefined ? req : req.send(body);
};
const post = async (path: string, body: object): Promise<string> => {
  const res = await call('post', path, adminToken, body);
  expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
  return data<{ id: string }>(res).id;
};
const login = async (identifier: string): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};
const mkUser = async (email: string, branchId: string | null): Promise<string> => {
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
const role = async (name: string, permissionKeys: string[]): Promise<string> =>
  String(
    (await rbacService.createRole({ name: { en: name, ar: name }, permissionKeys }, adminId))._id,
  );

let nid = 0;
const mkEmployee = async (
  fullNameAr: string,
  branchId: string,
  departmentId: string,
): Promise<Person> => {
  nid += 1;
  const res = await call('post', '/hr/employees/direct', adminToken, {
    personal: {
      identity: {
        fullNameAr,
        nationalId: `290010101${String(70_000 + nid).padStart(5, '0')}`,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `0100000${String(7000 + nid)}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId,
      departmentId,
      branchId,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2026-07-01T00:00:00.000Z',
    },
    entryStatus: 'active',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const { id, code, userId } = data<{ id: string; code: string; userId: string | null }>(res);
  // Every hire gets a login of their own (ADR-017); here it is the one «تشغيلتي» is read with.
  expect(userId).not.toBeNull();
  return { employeeId: id, code, userId: String(userId) };
};

const board = async (date: string, branchId: string): Promise<AtmCrewBoardDto> => {
  const res = await call('get', `/atm/crew-board?date=${date}&branchId=${branchId}`, token.admin);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewBoardDto>(res);
};
const row = (over: Partial<SaveAtmCrewRow> = {}): SaveAtmCrewRow => ({
  vehicleId: null,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  ...over,
});
/** Save a branch's day whole: the rows given replace whatever stood. */
const save = async (
  date: string,
  branchId: string,
  rows: SaveAtmCrewRow[],
): Promise<AtmCrewPlanResultDto> => {
  const read = await board(date, branchId);
  const res = await call('post', '/atm/crew-board', token.admin, {
    branchId,
    date,
    version: read.version,
    filedAs: read.filedAs,
    rows,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewPlanResultDto>(res);
};
const setTime = async (
  branchId: string,
  time: string | null,
  dayBefore = true,
  as = token.admin,
): Promise<request.Response> =>
  call('put', '/atm/crew-board/release', as, { branchId, time, dayBefore });

/** The plan's notices of one person: which, and of which day. */
const noticesOf = async (userId: string): Promise<string[]> =>
  (
    await NotificationModel.find({
      recipientUserId: oid(userId),
      templateKey: { $in: Object.values(AtmCrewTemplates) },
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec()
  ).map((one) => `${one.templateKey} ${String((one.data as { date?: string }).date)}`);

const releasedAt = async (branchId: string, date: string): Promise<Date | null> =>
  (
    await AtmCrewDayModel.findOne({ branchId: oid(branchId), date })
      .lean()
      .exec()
  )?.releasedAt ?? null;

const mine = async (as: string): Promise<MyAtmCrewDto> => {
  const res = await call('get', '/atm/my-crew', as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<MyAtmCrewDto>(res);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions, ...atmPermissions].map(
      (p) => p.key,
    ),
  );
  adminId = await mkUser('atm-cr-admin@ecms.local', null);
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  const seed: AuthContext = {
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
  await settingsService.set(seed, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('atm-cr-admin@ecms.local');
  token.admin = adminToken;

  A = await post('/platform/branches', { code: '86', name: { ar: 'فرع نزول أ', en: 'SYN A' } });
  B = await post('/platform/branches', { code: '87', name: { ar: 'فرع نزول ب', en: 'SYN B' } });
  const atm = await post('/platform/department-catalog', {
    code: 'CR-ATM',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
  });
  deptA = await post('/platform/departments', { code: 'CR-A', branchId: A, catalogId: atm });
  deptB = await post('/platform/departments', { code: 'CR-B', branchId: B, catalogId: atm });
  deptOther = await post('/platform/departments', {
    code: 'CR-O',
    branchId: A,
    name: { ar: 'إدارة تجريبية', en: 'SYN Other' },
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'CR-TECH',
    name: { ar: 'فني تجريبي', en: 'SYN Technician' },
    jobGrade: 'G1',
  });

  const type = await call('post', '/fleet/vehicle-types', adminToken, {
    name: { ar: 'فان تجريبي', en: 'SYN Van' },
    maintenanceIntervalKm: 10_000,
  });
  typeId = data<FleetVehicleTypeDto>(type).id;
  const operationId = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'ATM', en: 'ATM' },
  });
  const mkVan = async (code: string, branchId: string): Promise<string> => {
    const res = await call('post', '/fleet/vehicles', adminToken, {
      code,
      typeId,
      plateNumber: `ص ت ${code.slice(-2)}`,
      chassisNumber: `${code}-CH`,
      motorNumber: `${code}-MO`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-12-01T00:00:00.000Z',
      branchId,
      operationId,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<FleetVehicleDto>(res).id;
  };
  van1 = await mkVan('ATM-R01', A);
  van2 = await mkVan('ATM-R02', A);
  sector = await post('/atm/crew-lists/sectors', { branchId: A, name: 'قطاع نزول تجريبي' });

  leader = await mkEmployee('قائد نزول تجريبي', A, deptA);
  spec1 = await mkEmployee('أخصائي نزول أول', A, deptA);
  spec2 = await mkEmployee('أخصائي نزول ثان', A, deptA);
  idle = await mkEmployee('أخصائي نزول بلا مكان', A, deptA);
  crewB = await mkEmployee('أخصائي نزول بائي', B, deptB);
  outsider = await mkEmployee('موظف نزول خارجي', A, deptOther);
  for (const [person, branchId, roleName] of [
    [leader, A, 'leader'],
    [spec1, A, 'specialist'],
    [spec2, A, 'specialist'],
    [idle, A, 'specialist'],
    [crewB, B, 'specialist'],
  ] as const) {
    const res = await call('put', `/atm/crew-roles/${person.employeeId}`, adminToken, {
      branchId,
      role: roleName,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  await userService.setPassword(spec1.userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(spec1.userId);
  token.spec1 = await login(spec1.code);

  const both = ['atmCrew.view', 'atmCrew.plan'];
  plannerId = await mkUser('atm-cr-a@ecms.local', A);
  // Assigned as an administrator does — with its branch, which is how the branch's planners are found.
  await rbacService.assignRole(
    { userId: plannerId, roleId: await role('CR A planner', both), scope: 'branch' },
    adminId,
  );
  token.planner = await login('atm-cr-a@ecms.local');
  viewerId = await mkUser('atm-cr-viewer@ecms.local', A);
  await rbacService.ensureAssignment(viewerId, await role('CR viewer', ['atmCrew.view']), 'branch');
  token.viewer = await login('atm-cr-viewer@ecms.local');
  const bId = await mkUser('atm-cr-b@ecms.local', B);
  await rbacService.ensureAssignment(bId, await role('CR B planner', both), 'branch');
  token.plannerB = await login('atm-cr-b@ecms.local');
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

/** Each case starts with no plan, no notice and no time chosen. */
beforeEach(async () => {
  await getCache().delByPrefix('rl:');
  await Promise.all([
    AtmCrewAssignmentModel.deleteMany({}),
    AtmCrewDayModel.deleteMany({}),
    NotificationModel.deleteMany({}),
  ]);
  for (const branchId of [A, B]) expect((await setTime(branchId, null)).status).toBe(200);
});

/** van1, sector, 07:30: the leader and spec1. */
const firstRow = (over: Partial<SaveAtmCrewRow> = {}) =>
  row({
    vehicleId: van1,
    sectorId: sector,
    plannedTime: '07:30',
    leaderEmployeeId: leader.employeeId,
    specialist1EmployeeId: spec1.employeeId,
    ...over,
  });

describe('the time — one a branch, chosen once and kept', () => {
  it('is set by whoever plans the branch, and by nobody else', async () => {
    expect((await setTime(A, '20:00', true, token.planner)).body).toMatchObject({
      data: { time: '20:00', dayBefore: true },
    });
    expect((await setTime(A, '21:00', true, token.viewer)).status).toBe(403);
    const outside = await setTime(A, '21:00', true, token.plannerB);
    expect(outside.status).toBe(400);
    expect(JSON.stringify(outside.body)).toContain('OUT_OF_REACH');
    expect((await setTime(A, '25:00')).status).toBe(400);
    expect((await call('put', '/atm/crew-board/release', null, {})).status).toBe(401);
    // Kept, for every day of that branch, and for that branch alone.
    for (const date of [TOMORROW, shift(9)]) {
      const { release } = await board(date, A);
      expect(release).toMatchObject({ time: '20:00', dayBefore: true, releasedAt: null });
      expect(release.dueAt).toBe(cairoWallClockInstant(addDaysYmd(date, -1), 20, 0).toISOString());
    }
    expect((await board(TOMORROW, B)).release).toEqual({
      time: null,
      dayBefore: true,
      dueAt: null,
      releasedAt: null,
    });
  });
});

describe('a saved day goes out at its time, once', () => {
  const DAY = shift(40);
  const due = cairoWallClockInstant(shift(39), 20, 0);
  const minutes = (n: number) => new Date(due.getTime() + n * 60_000);

  it('to the people on it, with nothing but the day in the words, and never twice', async () => {
    await setTime(A, '20:00');
    await save(DAY, A, [
      firstRow(),
      row({ vehicleId: van2, specialist1EmployeeId: spec2.employeeId }),
    ]);

    expect(await atmCrewReleaseService.releaseDue(minutes(-1))).toEqual({ released: 0, failed: 0 });
    expect(await releasedAt(A, DAY)).toBeNull();

    expect(await atmCrewReleaseService.releaseDue(due)).toEqual({ released: 1, failed: 0 });
    expect(await releasedAt(A, DAY)).toEqual(due);
    for (const person of [leader, spec1, spec2]) {
      expect(await noticesOf(person.userId)).toEqual([`${AtmCrewTemplates.Out} ${words(DAY)}`]);
    }
    for (const person of [idle, crewB, outsider])
      expect(await noticesOf(person.userId)).toEqual([]);
    const notice = await NotificationModel.findOne({ recipientUserId: oid(spec1.userId) }).lean();
    const text = `${notice?.title.ar} ${notice?.body.ar} ${notice?.body.en}`;
    for (const secret of ['ATM-R01', 'قطاع نزول تجريبي', '07:30', 'قائد نزول تجريبي']) {
      expect(text).not.toContain(secret);
    }
    expect(notice?.entityRef).toMatchObject({ moduleId: 'atm', entityType: 'myCrew' });

    expect(await atmCrewReleaseService.releaseDue(minutes(1))).toEqual({ released: 0, failed: 0 });
    expect(await noticesOf(spec1.userId)).toHaveLength(1);
    // Everybody told, and so marked: the next minute has nothing to finish.
    expect(
      (await AtmCrewDayModel.findOne({ branchId: oid(A), date: DAY }).lean())?.crewToldAt,
    ).toEqual(due);
    // The board says when it went out; the trail does too.
    expect((await board(DAY, A)).release.releasedAt).toBe(due.toISOString());
    const head = await AtmCrewDayModel.findOne({ branchId: oid(A), date: DAY }).lean();
    await expect
      .poll(async () =>
        AuditLogModel.countDocuments({
          'entityRef.entityType': 'crewBoard',
          'entityRef.entityId': String(head?._id),
        }),
      )
      .toBe(1);
  });

  it('on the day itself when the branch chose that', async () => {
    await setTime(A, '06:00', false);
    await save(DAY, A, [firstRow()]);
    expect(await atmCrewReleaseService.releaseDue(minutes(5))).toEqual({ released: 0, failed: 0 });
    const morning = cairoWallClockInstant(DAY, 6, 0);
    expect(await atmCrewReleaseService.releaseDue(morning)).toEqual({ released: 1, failed: 0 });
  });

  it('though a notice cannot be sent', async () => {
    await setTime(A, '20:00');
    await save(DAY, A, [firstRow()]);
    await NotificationTemplateModel.updateMany(
      { key: AtmCrewTemplates.Out },
      { $set: { status: 'inactive' } },
    );
    try {
      expect(await atmCrewReleaseService.releaseDue(due)).toEqual({ released: 1, failed: 0 });
      expect(await releasedAt(A, DAY)).toEqual(due);
    } finally {
      await NotificationTemplateModel.updateMany(
        { key: AtmCrewTemplates.Out },
        { $set: { status: 'active' } },
      );
    }
  });

  it('and a telling cut short is finished the next minute, to whoever was not told', async () => {
    await setTime(A, '20:00');
    await save(DAY, A, [firstRow()]);
    await atmCrewReleaseService.releaseDue(due);
    // As a crash after the leader's notice leaves it.
    await NotificationModel.deleteMany({ recipientUserId: oid(spec1.userId) });
    await AtmCrewDayModel.updateOne(
      { branchId: oid(A), date: DAY },
      { $set: { crewToldAt: null } },
    );
    expect(await atmCrewReleaseService.releaseDue(minutes(1))).toEqual({ released: 0, failed: 0 });
    for (const person of [leader, spec1]) expect(await noticesOf(person.userId)).toHaveLength(1);
    expect(await releasedAt(A, DAY)).toEqual(due);
  });

  it('beside a save at the same moment: each person’s last word is what the plan says', async () => {
    await setTime(A, '20:00');
    const out = `${AtmCrewTemplates.Out} ${words(DAY)}`;
    for (const wait of [0, 2, 5, 10, 20]) {
      await Promise.all([
        AtmCrewAssignmentModel.deleteMany({}),
        AtmCrewDayModel.deleteMany({}),
        NotificationModel.deleteMany({}),
      ]);
      const first = await save(DAY, A, [firstRow()]);
      const id = first.vans.flatMap((van) => van.main ?? [])[0]?.id ?? '';
      const read = await board(DAY, A);
      // The leader comes off and spec2 goes on, as the day goes out.
      const swap = call('post', '/atm/crew-board', token.admin, {
        branchId: A,
        date: DAY,
        version: read.version,
        filedAs: read.filedAs,
        rows: [
          { ...firstRow({ leaderEmployeeId: null, specialist2EmployeeId: spec2.employeeId }), id },
        ],
      });
      await Promise.all([
        swap.then((res) => expect(res.status, JSON.stringify(res.body)).toBe(200)),
        new Promise((resolve) => setTimeout(resolve, wait)).then(() =>
          atmCrewReleaseService.releaseDue(due),
        ),
      ]);
      expect(await noticesOf(spec1.userId)).toEqual([out]);
      expect(await noticesOf(spec2.userId)).toEqual([out]);
      const off = await noticesOf(leader.userId);
      // Either the save came first and he was never on what went out, or he heard both.
      if (off.length > 0) expect(off).toEqual([out, `${AtmCrewTemplates.Off} ${words(DAY)}`]);
    }
  });

  it('nobody but the branch’s planners hear of a day not saved in time, and once', async () => {
    await setTime(A, '20:00');
    await atmCrewReleaseService.releaseDue(due);
    await atmCrewReleaseService.releaseDue(minutes(3));
    expect(await noticesOf(plannerId)).toEqual([`${AtmCrewTemplates.NotSaved} ${words(DAY)}`]);
    for (const userId of [viewerId, leader.userId, spec1.userId]) {
      expect(await noticesOf(userId)).toEqual([]);
    }
    // A worker back an hour late says nothing of it.
    await NotificationModel.deleteMany({});
    await atmCrewReleaseService.releaseDue(minutes(60));
    expect(await noticesOf(plannerId)).toEqual([]);
    expect(await releasedAt(A, DAY)).toBeNull();
  });
});

describe('a save after the time', () => {
  it('sends the day at once, then only what each save changes, to whom it changes', async () => {
    // Today at 00:00 for tomorrow's plan: the time has come.
    await setTime(A, '00:00');
    const first = await save(TOMORROW, A, [firstRow()]);
    expect(first.release.releasedAt).not.toBeNull();
    const out = `${AtmCrewTemplates.Out} ${words(TOMORROW)}`;
    expect(await noticesOf(leader.userId)).toEqual([out]);
    expect(await noticesOf(spec1.userId)).toEqual([out]);

    const [saved] = first.vans.flatMap((van) => van.main ?? []);
    if (saved === undefined) throw new Error('the row is not on the board');
    // spec2 joins the van: news to spec2 alone.
    await save(TOMORROW, A, [
      { ...firstRow({ specialist2EmployeeId: spec2.employeeId }), id: saved.id },
    ]);
    expect(await noticesOf(spec2.userId)).toEqual([out]);
    expect(await noticesOf(leader.userId)).toEqual([out]);
    // The time moves and the leader leaves: a change to the two who stay, and the leader is told.
    await save(TOMORROW, A, [
      {
        ...firstRow({
          plannedTime: '09:00',
          leaderEmployeeId: null,
          specialist2EmployeeId: spec2.employeeId,
        }),
        id: saved.id,
      },
    ]);
    const changed = `${AtmCrewTemplates.Changed} ${words(TOMORROW)}`;
    expect(await noticesOf(spec1.userId)).toEqual([out, changed]);
    expect(await noticesOf(spec2.userId)).toEqual([out, changed]);
    expect(await noticesOf(leader.userId)).toEqual([
      out,
      `${AtmCrewTemplates.Off} ${words(TOMORROW)}`,
    ]);
    // Saved again as it stands: nobody hears of it.
    const before = await NotificationModel.countDocuments({});
    await save(TOMORROW, A, [
      {
        ...firstRow({
          plannedTime: '09:00',
          leaderEmployeeId: null,
          specialist2EmployeeId: spec2.employeeId,
        }),
        id: saved.id,
      },
    ]);
    expect(await NotificationModel.countDocuments({})).toBe(before);
  });
});

describe('a branch choosing its first time', () => {
  it.each([
    ['an hour already past', '00:00'],
    ['an hour still to come', '23:59'],
  ])('%s: today’s plan is not sent, and its crew may read it', async (_what, time) => {
    await save(TODAY, A, [firstRow()]);
    await setTime(A, time, false);
    expect(await releasedAt(A, TODAY)).not.toBeNull();
    await atmCrewReleaseService.releaseDue();
    await atmCrewReleaseService.releaseDue(cairoWallClockInstant(TODAY, 23, 59));
    expect(await noticesOf(spec1.userId)).toEqual([]);
    expect((await mine(token.spec1)).days[0]).toMatchObject({ date: TODAY, state: 'out' });
  });
});

describe('«تشغيلتي» — GET /atm/my-crew', () => {
  it('says a day is coming, and when — never that the reader is on it', async () => {
    await setTime(A, '23:59', false);
    await save(TOMORROW, A, [firstRow()]);
    const waiting = { state: 'waiting', rows: [] };
    const answer = await mine(token.spec1);
    expect(answer).toEqual({
      today: TODAY,
      days: [
        { ...waiting, date: TODAY, dueAt: cairoWallClockInstant(TODAY, 23, 59).toISOString() },
        {
          ...waiting,
          date: TOMORROW,
          dueAt: cairoWallClockInstant(TOMORROW, 23, 59).toISOString(),
        },
      ],
    });
    // The same words to somebody the plan does not seat.
    expect(await myAtmCrewService.mine(idle.userId)).toEqual(answer);
  });

  it('answers the reader’s own rows once it is out: names, never codes or phones', async () => {
    await setTime(A, '00:00');
    // Fleet rosters a driver on the first van that day.
    await FleetDutyAssignmentModel.create({
      vehicleId: oid(van1),
      date: new Date(`${TOMORROW}T00:00:00.000Z`),
      driver1EmployeeId: oid(outsider.employeeId),
    });
    await save(TOMORROW, A, [
      firstRow(),
      row({ vehicleId: van2, plannedTime: '10:00', specialist1EmployeeId: spec2.employeeId }),
      row({ vehicleId: van2, shift: 'evening', specialist1EmployeeId: spec1.employeeId }),
    ]);
    const answer = await mine(token.spec1);
    const day = answer.days.find((one) => one.date === TOMORROW);
    expect(day).toEqual({
      date: TOMORROW,
      state: 'out',
      dueAt: null,
      rows: [
        {
          shift: 'morning',
          plannedTime: '07:30',
          vehicle: { vehicleCode: 'ATM-R01', uncoded: null },
          sector: { ar: 'قطاع نزول تجريبي', en: 'قطاع نزول تجريبي' },
          direction: null,
          type: null,
          seats: [
            { slot: 'leader', fullNameAr: 'قائد نزول تجريبي', self: false },
            { slot: 'specialist1', fullNameAr: 'أخصائي نزول أول', self: true },
          ],
          drivers: ['موظف نزول خارجي'],
        },
        {
          shift: 'evening',
          plannedTime: null,
          vehicle: { vehicleCode: 'ATM-R02', uncoded: null },
          sector: null,
          direction: null,
          type: null,
          seats: [{ slot: 'specialist1', fullNameAr: 'أخصائي نزول أول', self: true }],
          drivers: [],
        },
      ],
    });
    // Another's row on the same van that day is not theirs to read; no code and no phone anywhere.
    const wire = JSON.stringify(answer);
    for (const secret of [
      'أخصائي نزول ثان',
      leader.code,
      spec1.code,
      '01000007',
      leader.employeeId,
    ]) {
      expect(wire).not.toContain(secret);
    }
    // Of the crew and on no row: told so. Of no crew, or of no employee: nothing at all.
    expect((await myAtmCrewService.mine(idle.userId)).days).toContainEqual({
      date: TOMORROW,
      state: 'off',
      dueAt: null,
      rows: [],
    });
    expect((await myAtmCrewService.mine(outsider.userId)).days).toEqual([]);
    expect((await mine(token.admin)).days).toEqual([]);
    expect((await call('get', '/atm/my-crew', null)).status).toBe(401);
  });

  it('shows nothing of a day whose time came and that has not gone out: a wrong time can be put right', async () => {
    await save(TOMORROW, A, [firstRow()]);
    await setTime(A, '00:00');
    const tomorrow = async () =>
      (await mine(token.spec1)).days.find((one) => one.date === TOMORROW);
    expect(await tomorrow()).toMatchObject({ state: 'waiting', rows: [] });
    await setTime(A, '23:59', false);
    await atmCrewReleaseService.releaseDue();
    expect(await tomorrow()).toMatchObject({ state: 'waiting', rows: [] });
    expect(await noticesOf(spec1.userId)).toEqual([]);
  });

  it('keeps a day that went out when the time is moved or taken away', async () => {
    await setTime(A, '00:00');
    await save(TOMORROW, A, [firstRow()]);
    for (const [time, dayBefore] of [
      ['23:59', false],
      [null, true],
    ] as const) {
      await setTime(A, time, dayBefore);
      expect((await mine(token.spec1)).days.find((one) => one.date === TOMORROW)?.state).toBe(
        'out',
      );
    }
  });

  it('keeps last night’s evening rows until six in the morning', async () => {
    await setTime(A, '00:00');
    const DAY = shift(50);
    await save(DAY, A, [
      firstRow(),
      row({ vehicleId: van2, shift: 'evening', specialist1EmployeeId: spec1.employeeId }),
    ]);
    await atmCrewReleaseService.releaseDue(cairoWallClockInstant(shift(49), 0, 0));
    const next = shift(51);
    const night = await myAtmCrewService.mine(spec1.userId, cairoWallClockInstant(next, 5, 59));
    expect(night.today).toBe(next);
    expect(night.days[0]).toMatchObject({ date: DAY, state: 'out' });
    expect(night.days[0]?.rows.map((one) => one.shift)).toEqual(['evening']);
    const morning = await myAtmCrewService.mine(spec1.userId, cairoWallClockInstant(next, 6, 0));
    expect(morning.days.map((one) => one.date)).not.toContain(DAY);
  });

  it('answers nothing of a branch that chose no time', async () => {
    await save(TOMORROW, A, [firstRow()]);
    expect((await mine(token.spec1)).days).toEqual([]);
  });

  it('answers nothing to a role on file whose holder HR moved out of ATM', async () => {
    await setTime(A, '23:59', false);
    expect((await myAtmCrewService.mine(idle.userId)).days).toHaveLength(2);
    const place = (departmentId: string) =>
      EmployeeModel.collection.updateOne(
        { _id: oid(idle.employeeId) },
        { $set: { departmentId: oid(departmentId) } },
      );
    await place(deptOther);
    try {
      expect((await myAtmCrewService.mine(idle.userId)).days).toEqual([]);
    } finally {
      await place(deptA);
    }
  });

  // §26 — «ليس ضمن التشغيلة»: of no crew, so the card is not theirs.
  it('answers nothing to somebody not in the crew, until they are brought back', async () => {
    await setTime(A, '23:59', false);
    const put = async (role: string) => {
      const res = await call('put', `/atm/crew-roles/${idle.employeeId}`, adminToken, {
        branchId: A,
        role,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    await put('notInCrew');
    try {
      expect((await myAtmCrewService.mine(idle.userId)).days).toEqual([]);
    } finally {
      await put('specialist');
    }
    expect((await myAtmCrewService.mine(idle.userId)).days).toHaveLength(2);
  });

  it('answers nothing to somebody who has left', async () => {
    await setTime(A, '00:00');
    await save(TOMORROW, A, [firstRow()]);
    await EmployeeModel.collection.updateOne(
      { _id: oid(spec2.employeeId) },
      { $set: { status: 'exited' } },
    );
    try {
      expect((await myAtmCrewService.mine(spec2.userId)).days).toEqual([]);
    } finally {
      await EmployeeModel.collection.updateOne(
        { _id: oid(spec2.employeeId) },
        { $set: { status: 'active' } },
      );
    }
  });
});
