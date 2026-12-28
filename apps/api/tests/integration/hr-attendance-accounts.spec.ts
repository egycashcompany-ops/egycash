// «الحسابات والبصمة» over HTTP (owner, 2026-12-24): who activated their login, who punched, and that
// the page can do nothing about either.
//
// What needs a database and the real middleware: the logins as the product makes them (a hire's,
// waiting for a password) or does not (the roster upload's people), the punches as the reader and HR's hand write them, a night shift's
// check-out, the reach of a branch reader, and that no secret leaves with an account.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  platformPermissions,
  SettingKeys,
  type EmployeeAccountRowDto,
  type EmployeeAccountsDto,
  type EmployeeDto,
  type ImportPunchesResultDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  addDays,
  cairoCalendarDate,
  cairoToday,
  dateOnlyIso,
} from '../../src/modules/hr/shared/business-date';
import { AttendancePunchModel, cairoInstant } from '../../src/modules/hr/attendance';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const DEVICE = 'accounts-gate';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let essToken = '';
let alexToken = '';
let HQ = '';
let ALEX = '';
let HQ_DEPARTMENT = '';
let ALEX_DEPARTMENT = '';
let JOB_TITLE = '';
let phoneCounter = 64_000_000;
let nidCounter = 0;

/** Two whole days ago: over whatever the clock says, and inside the import's window. */
const DAY = addDays(cairoToday(), -2);
const NEXT = addDays(DAY, 1);

/** Waiting for a password, and never punched. */
let waiting: EmployeeDto;
/** Waiting, and punched at the reader: a login is not needed to scan a finger. */
let waitingPunched: EmployeeDto;
/** Activated, and worked the night: in on `DAY`, out the next morning. */
let activeNight: EmployeeDto;
/** Activated, and HR typed the time in: not a punch of theirs. */
let activeTyped: EmployeeDto;
/** Activated, then HR reset the password: waiting again. */
let resetAgain: EmployeeDto;
/** In the other branch, activated and suspended. */
let alexSuspended: EmployeeDto;
/** Employed, with no login at all, and punched at the reader. */
let noLogin: EmployeeDto;
/** Had a login somebody deleted; the employee's file still carries its id. */
let deletedLogin: EmployeeDto;
/** Had a login, and left. */
let leaver: EmployeeDto;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-attendance-accounts-${Date.now()}`;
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
  await getCache().delByPrefix('rl:');
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const post = async <T>(path: string, body: Record<string, unknown>, status = 201): Promise<T> => {
  const res = await request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(status);
  return (res.body as { data: T }).data;
};

const board = async (
  query: Record<string, string> = {},
  token = adminToken,
): Promise<EmployeeAccountsDto> => {
  const res = await request(app)
    .get('/api/v1/hr/attendance/accounts')
    .query({ day: dateOnlyIso(DAY), pageSize: 100, ...query })
    .set('Authorization', `Bearer ${token}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: EmployeeAccountsDto }).data;
};
const codes = (dto: EmployeeAccountsDto): string[] => dto.rows.map((row) => row.code).sort();
const rowOf = async (who: EmployeeDto, query = {}): Promise<EmployeeAccountRowDto | undefined> =>
  (await board(query)).rows.find((row) => row.employeeId === who.id);

const hire = async (name: string, branch = HQ, department = HQ_DEPARTMENT): Promise<EmployeeDto> =>
  post<EmployeeDto>('/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr: name,
        nationalId: `290010101${String(100 + nidCounter++)}10`,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `011${String(phoneCounter++).padStart(8, '0')}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId: JOB_TITLE,
      departmentId: department,
      branchId: branch,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2024-01-01T00:00:00.000Z',
    },
    hiringDate: '2024-01-01T00:00:00.000Z',
  });
const loginIdOf = async (who: EmployeeDto): Promise<string> => {
  const doc = await EmployeeModel.findById(who.id).lean().exec();
  expect(doc?.userId, `${who.code} has a login`).not.toBeNull();
  return String(doc?.userId);
};
/** What the link does: the person chooses a password. */
const activate = async (who: EmployeeDto): Promise<string> => {
  const id = await loginIdOf(who);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  return id;
};
const scan = async (
  who: EmployeeDto,
  on: Date,
  time: string,
  direction: 'in' | 'out',
): Promise<void> => {
  const result = await post<ImportPunchesResultDto>(
    '/hr/attendance/punches/import',
    {
      rows: [
        {
          employeeNumber: who.employeeNumber,
          at: cairoInstant(on, time).toISOString(),
          direction,
          deviceId: DEVICE,
        },
      ],
    },
    200,
  );
  // A scan the import holds back is no punch, and would pass for «did not punch».
  expect(result.imported, JSON.stringify(result)).toBe(1);
};

/** HR's direct edit: the same `apply` an approved request reaches, in one call. */
const correct = async (who: EmployeeDto, from: Date, to: Date): Promise<void> => {
  await post('/hr/attendance/regularizations', {
    employeeId: who.id,
    workDate: dateOnlyIso(cairoCalendarDate(from)),
    proposedInAt: from.toISOString(),
    proposedOutAt: to.toISOString(),
    reason: 'نسي البصمة',
  });
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('accounts-admin@ecms.local');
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
  adminToken = await login('accounts-admin@ecms.local');

  const make = async (path: string, body: Record<string, unknown>): Promise<string> =>
    (await post<{ id: string }>(path, body)).id;
  HQ = await make('/platform/branches', { code: '021', name: { ar: 'المركز', en: 'HQ' } });
  ALEX = await make('/platform/branches', { code: '022', name: { ar: 'الإسكندرية', en: 'Alex' } });
  HQ_DEPARTMENT = await make('/platform/departments', {
    code: 'DEP-AC-1',
    name: { ar: 'الأمن', en: 'Security' },
    branchId: HQ,
  });
  ALEX_DEPARTMENT = await make('/platform/departments', {
    code: 'DEP-AC-2',
    name: { ar: 'العمليات', en: 'Operations' },
    branchId: ALEX,
  });
  JOB_TITLE = await make('/platform/job-titles', {
    code: 'JT-AC-1',
    name: { ar: 'أخصائي', en: 'Specialist' },
    jobGrade: 'G5',
  });

  await post('/hr/attendance/devices', { code: DEVICE, name: 'Gate', branchId: HQ });

  waiting = await hire('منتظر التفعيل');
  waitingPunched = await hire('منتظر وبصم');
  activeNight = await hire('مفعل ليلي');
  activeTyped = await hire('مفعل يدوي');
  resetAgain = await hire('أعيد ضبطه');
  alexSuspended = await hire('موقوف الإسكندرية', ALEX, ALEX_DEPARTMENT);
  noLogin = await hire('بلا حساب');
  deletedLogin = await hire('حذف حسابه');
  leaver = await hire('ترك العمل');

  for (const who of [activeNight, activeTyped, leaver]) await activate(who);
  await userService.resetViaSetupLink(await activate(resetAgain));
  const suspendedId = await activate(alexSuspended);
  const { __v: version } = await userService.getById(suspendedId);
  await userService.changeStatus(suspendedId, { status: 'suspended', version }, adminId);
  // As the roster upload leaves the people it adds, and as a leaver's file reads afterwards.
  await EmployeeModel.updateOne({ _id: noLogin.id }, { $set: { userId: null } }).exec();
  await UserModel.updateOne(
    { _id: await loginIdOf(deletedLogin) },
    { $set: { isDeleted: true } },
  ).exec();
  await EmployeeModel.updateOne(
    { _id: leaver.id },
    { $set: { status: 'exited', exitedAt: new Date() } },
  ).exec();

  await scan(waitingPunched, DAY, '08:55', 'in');
  await scan(waitingPunched, DAY, '17:05', 'out');
  await scan(activeNight, DAY, '21:00', 'in');
  await scan(activeNight, NEXT, '06:00', 'out');
  await scan(noLogin, DAY, '09:00', 'in');
  await post('/hr/attendance/punches', {
    employeeId: activeTyped.id,
    at: cairoInstant(DAY, '09:00').toISOString(),
    direction: 'in',
  });

  const role = async (en: string, permissionKeys: string[]): Promise<string> =>
    String((await rbacService.createRole({ name: { en, ar: en }, permissionKeys }, adminId))._id);
  const ess = await role('Self-service', ['attendance.view']);
  await rbacService.ensureAssignment(await mkUser('accounts-ess@ecms.local', HQ), ess, 'own');
  essToken = await login('accounts-ess@ecms.local');
  const alexHr = await role('Alexandria accounts', ['attendanceAccount.view']);
  await rbacService.ensureAssignment(
    await mkUser('accounts-alex@ecms.local', ALEX),
    alexHr,
    'branch',
  );
  alexToken = await login('accounts-alex@ecms.local');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('who the page counts', () => {
  it('counts the employed once each, with a login or without one', async () => {
    const dto = await board();
    expect(codes(dto)).toEqual(
      [
        waiting,
        waitingPunched,
        activeNight,
        activeTyped,
        resetAgain,
        alexSuspended,
        noLogin,
        deletedLogin,
      ]
        .map((who) => who.code)
        .sort(),
    );
    expect(dto.totals).toEqual({
      accounts: 6,
      notActivated: 3,
      activated: 3,
      noAccount: 2,
      punched: 3,
      notPunched: 5,
    });
    expect(dto).toMatchObject({ day: dateOnlyIso(DAY), today: false });
  });

  it('says what became of each login', async () => {
    expect(await rowOf(waiting)).toMatchObject({
      state: 'notActivated',
      accountStatus: 'invitationSent',
      username: waiting.code,
      activatedAt: null,
      lastLoginAt: null,
    });
    const active = await rowOf(activeNight);
    expect(active).toMatchObject({ state: 'activated', accountStatus: 'activated' });
    expect(active?.activatedAt).not.toBeNull();
    // A reset login waits for a password again; the day it was first activated is not shown.
    expect(await rowOf(resetAgain)).toMatchObject({ state: 'notActivated', activatedAt: null });
    // Suspended is not «never activated»: the person did choose a password.
    expect(await rowOf(alexSuspended)).toMatchObject({
      state: 'activated',
      accountStatus: 'locked',
    });
  });

  it('says who has no login, and shows their punch all the same', async () => {
    const nothing = {
      state: 'noAccount',
      accountStatus: null,
      username: null,
      phone: null,
      createdAt: null,
      activatedAt: null,
      lastLoginAt: null,
    };
    const row = await rowOf(noLogin);
    expect(row).toMatchObject(nothing);
    expect(row?.punches).toMatchObject({ count: 1, sources: ['device'] });
    // An id that finds no login is not an account.
    expect(await rowOf(deletedLogin)).toMatchObject(nothing);
    expect(codes(await board({ account: 'noAccount' }))).toEqual(
      [noLogin.code, deletedLogin.code].sort(),
    );
  });

  it('agrees with the employees list about every one of them', async () => {
    const res = await request(app)
      .get('/api/v1/hr/employees')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const listed = new Map(
      (res.body as { data: EmployeeDto[] }).data.map((e) => [e.id, e.account]),
    );
    const { rows } = await board();
    for (const { employeeId, code, state, accountStatus } of rows) {
      expect(listed.get(employeeId), code).toEqual({ state, accountStatus });
    }
    // The list also shows whoever left, with what became of their login.
    expect(listed.get(leaver.id)).toEqual({ state: 'activated', accountStatus: 'activated' });
    expect(JSON.stringify([...listed.values()])).not.toMatch(/hash|token|username|phone/i);
  });

  it('lets the employees list and its Excel file be filtered by the two columns', async () => {
    const list = async (query: Record<string, string>, path = ''): Promise<EmployeeDto[]> => {
      const res = await request(app)
        .get(`/api/v1/hr/employees${path}`)
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const { data } = res.body as { data: EmployeeDto[] | { rows: EmployeeDto[] } };
      return Array.isArray(data) ? data : data.rows;
    };
    const everybody = await list({ pageSize: '100' });
    const says = (states: readonly string[]): string[] =>
      everybody
        .filter((e) => states.includes(e.account?.state ?? ''))
        .map((e) => e.code)
        .sort();
    // Nobody is missing from one side or on both, whoever left and the deleted login included.
    for (const [query, states] of [
      [{ account: 'noAccount' }, ['noAccount']],
      [{ account: 'hasAccount' }, ['activated', 'notActivated']],
      [{ account: 'hasAccount,noAccount' }, ['activated', 'notActivated', 'noAccount']],
      [{ activation: 'activated' }, ['activated']],
      [{ activation: 'notActivated' }, ['notActivated']],
      [{ activation: 'activated,notActivated' }, ['activated', 'notActivated']],
      [{ account: 'hasAccount', activation: 'notActivated' }, ['notActivated']],
      [{ account: 'noAccount', activation: 'activated' }, []],
    ] as [Record<string, string>, string[]][]) {
      const expected = says(states);
      const asked = JSON.stringify(query);
      expect((await list({ ...query, pageSize: '100' })).map((e) => e.code).sort(), asked).toEqual(
        expected,
      );
      expect((await list(query, '/export')).map((e) => e.code).sort(), asked).toEqual(expected);
    }
    expect(says(['noAccount'])).toEqual([noLogin.code, deletedLogin.code].sort());
    // Together with another filter, and the count and the pages follow.
    expect((await list({ activation: 'activated', employed: 'false' })).map((e) => e.code)).toEqual(
      [leaver.code],
    );
    const paged = await request(app)
      .get('/api/v1/hr/employees')
      .query({ account: 'noAccount', pageSize: '1' })
      .set('Authorization', `Bearer ${adminToken}`);
    const page = paged.body as { data: EmployeeDto[]; meta: { totalItems: number } };
    expect([page.data.length, page.meta.totalItems]).toEqual([1, 2]);
  });

  it('leaves the password, the token and the link out of every row', async () => {
    const text = JSON.stringify(await board());
    expect(text).not.toMatch(/hash|token|argon|activationUrl|setup/i);
  });
});

describe('who punched', () => {
  it('reads the reader’s scans, whether or not the login was activated', async () => {
    expect((await rowOf(waitingPunched))?.punches).toEqual({
      count: 2,
      firstAt: cairoInstant(DAY, '08:55').toISOString(),
      lastAt: cairoInstant(DAY, '17:05').toISOString(),
      sources: ['device'],
    });
  });

  it('gives a night shift’s check-out to the day it closes, as the daily sheet does', async () => {
    expect((await rowOf(activeNight))?.punches).toMatchObject({
      count: 2,
      lastAt: cairoInstant(NEXT, '06:00').toISOString(),
    });
    expect((await rowOf(activeNight, { day: dateOnlyIso(NEXT) }))?.punches).toBeNull();
  });

  it('does not count a time HR typed in', async () => {
    expect((await rowOf(activeTyped))?.punches).toBeNull();
  });

  it('still counts a scan that an approved correction replaced', async () => {
    const on = addDays(DAY, -1);
    await scan(activeTyped, on, '09:04', 'in');
    await correct(activeTyped, cairoInstant(on, '09:00'), cairoInstant(on, '17:00'));
    expect((await rowOf(activeTyped, { day: dateOnlyIso(on) }))?.punches).toEqual({
      count: 1,
      firstAt: cairoInstant(on, '09:04').toISOString(),
      lastAt: cairoInstant(on, '09:04').toISOString(),
      sources: ['device'],
    });
    // The day after is HR's typed time alone, as before.
    expect((await rowOf(activeTyped))?.punches).toBeNull();
  });

  it('gives a replaced scan to the day the correction is for, whatever the clock said', async () => {
    const on = addDays(DAY, -2);
    await scan(activeNight, on, '21:00', 'in');
    await scan(activeNight, addDays(on, 1), '03:00', 'out');
    await correct(activeNight, cairoInstant(on, '21:00'), cairoInstant(addDays(on, 1), '06:00'));
    expect((await rowOf(activeNight, { day: dateOnlyIso(on) }))?.punches).toMatchObject({
      count: 2,
      lastAt: cairoInstant(addDays(on, 1), '03:00').toISOString(),
    });
    expect((await rowOf(activeNight, { day: dateOnlyIso(addDays(on, 1)) }))?.punches).toBeNull();
  });

  it('follows a scan HR replaced by hand and then corrected', async () => {
    const on = addDays(DAY, -3);
    await scan(waitingPunched, on, '09:10', 'in');
    const scanned = await AttendancePunchModel.findOne({
      employeeId: waitingPunched.id,
      at: cairoInstant(on, '09:10'),
    })
      .lean()
      .exec();
    await post('/hr/attendance/punches', {
      employeeId: waitingPunched.id,
      at: cairoInstant(on, '08:50').toISOString(),
      direction: 'in',
      supersedesId: String(scanned?._id),
    });
    const seen = { count: 1, firstAt: cairoInstant(on, '09:10').toISOString() };
    expect((await rowOf(waitingPunched, { day: dateOnlyIso(on) }))?.punches).toMatchObject(seen);
    await correct(waitingPunched, cairoInstant(on, '08:50'), cairoInstant(on, '17:00'));
    expect((await rowOf(waitingPunched, { day: dateOnlyIso(on) }))?.punches).toMatchObject(seen);
  });

  it('is asked of today when no day is named', async () => {
    const res = await request(app)
      .get('/api/v1/hr/attendance/accounts')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ day: dateOnlyIso(cairoToday()), today: true });
    expect(res.body.data.totals).toMatchObject({ accounts: 6, punched: 0 });
  });
});

describe('the list', () => {
  it('narrows the rows and leaves the figures whole, so each one can be pressed in turn', async () => {
    const both = await board({ account: 'activated', punch: 'notPunched' });
    expect(codes(both)).toEqual([activeTyped.code, alexSuspended.code].sort());
    expect(both.totals).toMatchObject({ accounts: 6, noAccount: 2 });
    expect(both.meta).toEqual({ page: 1, pageSize: 100, totalItems: 2, totalPages: 1 });
  });

  it('moves the figures with the branch and the search', async () => {
    expect((await board({ branchId: ALEX })).totals).toMatchObject({ accounts: 1, activated: 1 });
    expect(codes(await board({ search: waiting.code }))).toEqual([waiting.code]);
  });

  it('pages', async () => {
    const page = await board({ pageSize: '5', page: '2', sortBy: 'employee', sortDir: 'asc' });
    expect(page.rows).toHaveLength(3);
    expect(page.meta).toEqual({ page: 2, pageSize: 5, totalItems: 8, totalPages: 2 });
  });

  it('refuses a date that is not one, and a filter it does not know', async () => {
    for (const query of [{ day: '2026-02-30' }, { day: 'today' }, { account: 'x' }, { odd: '1' }]) {
      const res = await request(app)
        .get('/api/v1/hr/attendance/accounts')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(query)).toBe(400);
    }
  });
});

describe('who may read it, and what they may do', () => {
  it('is closed to a self-service employee, and to nobody signed in', async () => {
    const path = '/api/v1/hr/attendance/accounts';
    expect((await request(app).get(path)).status).toBe(401);
    const res = await request(app).get(path).set('Authorization', `Bearer ${essToken}`);
    expect(res.status).toBe(403);
  });

  it('shows a branch reader the people of that branch, in the figures too', async () => {
    const dto = await board({}, alexToken);
    expect(codes(dto)).toEqual([alexSuspended.code]);
    expect(dto.totals.accounts).toBe(1);
    // Asking for the other branch by name does not open it.
    expect((await board({ branchId: HQ }, alexToken)).totals).toMatchObject({
      accounts: 0,
      noAccount: 0,
    });
  });

  it('has nothing to write to', async () => {
    const id = new Types.ObjectId().toString();
    for (const [method, path] of [
      ['post', ''],
      ['patch', `/${id}`],
      ['delete', `/${id}`],
    ] as const) {
      const send = request(app)[method](`/api/v1/hr/attendance/accounts${path}`);
      const res = await send.set('Authorization', `Bearer ${adminToken}`).send({});
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
});
