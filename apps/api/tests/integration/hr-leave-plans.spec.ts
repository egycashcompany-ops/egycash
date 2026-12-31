// «مقترح الإجازات السنوية» (docs/12-planning/leave-management-design.md §19): the days of the leave year
// an employee proposes, which take nothing from the balance and file nothing, and what whoever decides
// their leave reads: their manager, or the officers of a group that covers their leave.
//
// «Today» is Sunday 10 January 2027 for the whole file, so the days ahead do not run out as the real
// leave year ends. Only HR's own reading of today is pinned: sessions and the database keep the clock.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type EmployeeDto,
  type LeaveBalanceDto,
  type LeavePlanDto,
  type LeaveRequestDto,
  type LeaveTypeDto,
  type TeamLeavePlanDto,
  type TeamLeavePlansDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { LeavePlanModel } from '../../src/modules/hr/leave-management/leave-plans/leave-plan.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { type AuthContext } from '../../src/shared/types';

vi.mock('../../src/modules/hr/shared/business-date', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  cairoToday: () => new Date('2027-01-10T00:00:00.000Z'),
}));

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let BRANCH_ID = '';
let DEPARTMENT_ID = '';
let JOB_ID = '';
let OFFICER_JOB_ID = '';
let TYPES: LeaveTypeDto[] = [];
let serial = 100;

interface Person {
  employee: EmployeeDto;
  token: string;
  userId: string;
}

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-leave-plans-${String(Date.now())}`;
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
  method: 'get' | 'post' | 'put' | 'patch',
  path: string,
  token = adminToken,
  body?: Record<string, unknown>,
) => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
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
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password: PASSWORD });
  expect(res.status, `login ${identifier}`).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

/** Registers an employee and signs them in with their own self-service account. */
const person = async (fullNameAr: string, over: Record<string, unknown> = {}): Promise<Person> => {
  serial += 1;
  const res = await call('post', '/hr/employees/direct', adminToken, {
    personal: {
      identity: { fullNameAr, nationalId: `290010101${String(serial)}10`, nationality: 'Egyptian' },
      contact: { primaryPhone: `010${String(80_000_000 + serial)}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId: JOB_ID,
      departmentId: DEPARTMENT_ID,
      branchId: BRANCH_ID,
      employmentType: 'fullTime',
      probationMonths: 3,
      startDate: '2024-01-01T00:00:00.000Z',
      ...over,
    },
    hiringDate: '2024-01-01T00:00:00.000Z',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const { id } = data<EmployeeDto>(res);
  // The balance of the hire is granted by an event handler: wait for it.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rows = data<{ typeCode: string; granted: number }[]>(
      await call('get', `/hr/employees/${id}/leave-balances`),
    );
    if (rows.some((b) => b.typeCode === 'ANNUAL' && b.granted > 0)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const employee = data<EmployeeDto>(await call('get', `/hr/employees/${id}`));
  const userId = String(employee.userId);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  return { employee, token: await login(employee.code), userId };
};

const typeId = (code: string): string => (TYPES.find((t) => t.code === code) as LeaveTypeDto).id;

const plan = async (who: Person): Promise<LeavePlanDto> => {
  const res = await call('get', '/hr/leave-plans/me', who.token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<LeavePlanDto>(res);
};

const propose = (who: Person, dates: string[]) =>
  call('put', '/hr/leave-plans/me', who.token, { dates });

const proposed = async (who: Person, dates: string[]): Promise<LeavePlanDto> => {
  const res = await propose(who, dates);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<LeavePlanDto>(res);
};

const team = async (token: string): Promise<TeamLeavePlanDto[]> => {
  const res = await call('get', '/hr/leave-plans/team', token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<TeamLeavePlansDto>(res).people;
};

const names = async (who: Person): Promise<string[]> =>
  (await team(who.token)).map((person) => person.employeeName);

const annual = async (who: Person): Promise<LeaveBalanceDto> =>
  data<LeaveBalanceDto[]>(
    await call('get', `/hr/employees/${who.employee.id}/leave-balances`, who.token),
  ).find((balance) => balance.typeCode === 'ANNUAL') as LeaveBalanceDto;

const refusal = (res: request.Response): { code: string; days: string[] } => {
  const { code, details } = (
    res.body as { error: { code: string; details?: { message: string }[] } }
  ).error;
  return { code, days: (details ?? []).map((detail) => detail.message) };
};

let manager: Person;
let officer: Person;
let mona: Person;
let samir: Person;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('plans-admin@ecms.local');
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
  adminToken = await login('plans-admin@ecms.local');

  const made = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await call('post', path, adminToken, body);
    expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  BRANCH_ID = await made('/platform/branches', { code: '001', name: { ar: 'الرئيسي', en: 'HQ' } });
  const catalogId = await made('/platform/department-catalog', {
    code: 'CAT-ACC',
    name: { ar: 'الحسابات', en: 'Accounts' },
  });
  DEPARTMENT_ID = await made('/platform/departments', {
    code: 'DEP-ACC-1',
    name: { ar: 'الحسابات', en: 'Accounts' },
    branchId: BRANCH_ID,
    catalogId,
  });
  JOB_ID = await made('/platform/job-titles', {
    code: 'JT-ACC',
    name: { ar: 'محاسب', en: 'Accountant' },
    jobGrade: 'G5',
  });
  OFFICER_JOB_ID = await made('/platform/job-titles', {
    code: 'JT-HR',
    name: { ar: 'أخصائي شؤون عاملين', en: 'Personnel specialist' },
    jobGrade: 'G5',
  });
  await made('/hr/holidays', {
    date: '2027-01-25',
    name: { ar: 'عيد الثورة وعيد الشرطة', en: 'Revolution & Police Day' },
  });
  TYPES = data<LeaveTypeDto[]>(await call('get', '/hr/leave-types'));

  manager = await person('المدير');
  officer = await person('المسؤول', { jobTitleId: OFFICER_JOB_ID });
  mona = await person('منى', { managerId: manager.userId });
  samir = await person('سمير', { managerId: manager.userId });
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
  await LeavePlanModel.deleteMany({}).exec();
});

describe('the employee’s own proposal', () => {
  it('starts empty, over the leave year and what is left of the annual balance', async () => {
    expect(await plan(mona)).toEqual({
      from: '2026-12-25',
      to: '2027-12-24',
      available: 21,
      dates: [],
      taken: [],
    });
  });

  it('is kept whole, each day once and in order, and takes nothing and files nothing', async () => {
    const before = await annual(mona);
    const saved = await proposed(mona, ['2027-02-15', '2027-02-14', '2027-02-15', '2027-07-04']);
    expect(saved.dates).toEqual(['2027-02-14', '2027-02-15', '2027-07-04']);
    expect(saved.available).toBe(21);
    expect(await plan(mona)).toEqual(saved);
    expect(await annual(mona)).toEqual(before);
    expect(data<LeaveRequestDto[]>(await call('get', '/hr/leave-requests', mona.token))).toEqual(
      [],
    );

    expect((await proposed(mona, ['2027-03-01'])).dates).toEqual(['2027-03-01']);
    expect(await LeavePlanModel.countDocuments({})).toBe(1);
  });

  it('is written to the audit log when it changes, and not when it does not', async () => {
    const rows = () =>
      AuditLogModel.find({
        'entityRef.entityType': 'leavePlan',
        'entityRef.entityId': samir.employee.id,
      })
        .sort({ at: 1 })
        .lean();
    await proposed(samir, ['2027-03-01']);
    await proposed(samir, ['2027-03-01']);
    await proposed(samir, []);
    await vi.waitFor(async () => expect(await rows()).toHaveLength(2));
    expect((await rows()).map((row) => row.changes)).toEqual([
      [{ field: 'dates', old: [], new: ['2027-03-01'] }],
      [{ field: 'dates', old: ['2027-03-01'], new: [] }],
    ]);
  });

  it('refuses the days that cannot be taken, by name, and keeps the one before', async () => {
    await proposed(mona, ['2027-03-01']);
    const res = await propose(mona, [
      '2027-01-07', // passed
      '2027-01-15', // a Friday
      '2027-01-25', // the holiday
      '2027-03-02',
      '2027-12-26', // the next leave year
    ]);
    expect(res.status).toBe(422);
    expect(refusal(res)).toEqual({
      code: 'LEAVE_PLAN_DAY_CLOSED',
      days: ['2027-01-07', '2027-01-15', '2027-01-25', '2027-12-26'],
    });
    expect((await propose(mona, ['2027-02-30'])).status).toBe(400);
    expect((await plan(mona)).dates).toEqual(['2027-03-01']);
  });

  it('holds no more days than are left', async () => {
    const days: string[] = [];
    for (let day = new Date('2027-02-01'); days.length < 22; day = new Date(+day + 86_400_000)) {
      if (day.getUTCDay() !== 5 && day.getUTCDay() !== 6) days.push(day.toISOString().slice(0, 10));
    }
    const res = await propose(mona, days);
    expect(res.status).toBe(422);
    expect(refusal(res).code).toBe('LEAVE_PLAN_OVER_BALANCE');
    expect((await proposed(mona, days.slice(0, 21))).dates).toHaveLength(21);
  });

  it('drops a day once a leave is filed on it or it becomes a holiday, and never counts it twice', async () => {
    await proposed(samir, ['2027-04-05', '2027-04-06', '2027-04-07']);
    const filed = await call('post', '/hr/leave-requests', samir.token, {
      typeId: typeId('REGULAR'),
      startDate: '2027-04-05',
      endDate: '2027-04-05',
    });
    expect(filed.status, JSON.stringify(filed.body)).toBe(201);
    const holiday = await call('post', '/hr/holidays', adminToken, {
      date: '2027-04-06',
      name: { ar: 'عطلة', en: 'Holiday' },
    });
    expect(holiday.status, JSON.stringify(holiday.body)).toBe(201);

    expect(await plan(samir)).toMatchObject({
      available: 20,
      dates: ['2027-04-07'],
      taken: ['2027-04-05'],
    });
    const again = await propose(samir, ['2027-04-05']);
    expect(refusal(again)).toEqual({ code: 'LEAVE_PLAN_DAY_CLOSED', days: ['2027-04-05'] });
  });

  it('is for an account with an employee behind it, on the key that asks for leave', async () => {
    expect((await call('get', '/hr/leave-plans/me', adminToken)).status).toBe(422);
    const plain = await mkUser('no-leave@ecms.local');
    expect(plain).not.toBe('');
    const token = await login('no-leave@ecms.local');
    expect((await call('get', '/hr/leave-plans/me', token)).status).toBe(403);
    expect((await call('put', '/hr/leave-plans/me', token, { dates: [] })).status).toBe(403);
    expect(await team(token)).toEqual([]);
  });
});

describe('somebody who leaves', () => {
  it('takes their proposal with them', async () => {
    const hoda = await person('هدى');
    await proposed(hoda, ['2027-06-01']);
    await proposed(mona, ['2027-06-01']);
    const { version } = data<EmployeeDto>(await call('get', `/hr/employees/${hoda.employee.id}`));
    const exited = await call(
      'post',
      `/hr/employees/${hoda.employee.id}/actions/exit`,
      adminToken,
      { type: 'resignation', eligibleForRehire: true, version },
    );
    expect(exited.status, JSON.stringify(exited.body)).toBe(201);
    // The exit is settled by an event handler.
    await vi.waitFor(async () => expect(await LeavePlanModel.countDocuments({})).toBe(1), {
      timeout: 5000,
      interval: 100,
    });
    expect((await plan(mona)).dates).toEqual(['2027-06-01']);
  });
});

describe('what whoever decides their leave reads', () => {
  it('is the manager’s own people, the ones with no proposal too, and nobody else’s', async () => {
    await proposed(mona, ['2027-05-02', '2027-05-03']);
    const people = await team(manager.token);
    expect(people.map((one) => one.employeeName)).toEqual(['سمير', 'منى']);
    expect(people[1]).toEqual({
      employeeId: mona.employee.id,
      employeeCode: mona.employee.code,
      employeeName: 'منى',
      jobTitle: { ar: 'محاسب', en: 'Accountant' },
      branch: { ar: 'الرئيسي', en: 'HQ' },
      available: 21,
      dates: ['2027-05-02', '2027-05-03'],
      taken: [],
      proposedAt: expect.any(String) as string,
    });
    expect(people[0]).toMatchObject({ dates: [], proposedAt: null });
    expect(await names(mona)).toEqual([]);
    expect(await names(officer)).toEqual([]);

    await proposed(mona, []);
    expect((await team(manager.token))[1]).toMatchObject({ dates: [], proposedAt: null });
  });

  it('goes to the officers of a group that covers leave, in the manager’s place', async () => {
    const group = (over: Record<string, unknown>) =>
      call('post', '/hr/attendance/status-officers/groups', adminToken, {
        name: 'مجموعة الحسابات',
        filter: {},
        officerJobTitleIds: [OFFICER_JOB_ID],
        includeEmployeeIds: [mona.employee.id],
        ...over,
      });
    // A group for absences alone leaves the leave with the manager.
    expect((await group({ coversLeave: false })).status).toBe(201);
    expect(await names(manager)).toEqual(['سمير', 'منى']);
    expect(await names(officer)).toEqual([]);

    expect((await group({ name: 'مجموعة الإجازات', coversLeave: true })).status).toBe(201);
    expect(await names(manager)).toEqual(['سمير']);
    expect(await names(officer)).toEqual(['منى']);
  });
});
