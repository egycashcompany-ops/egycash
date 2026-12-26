// «البديل» on regular and casual leave (docs/12-planning/leave-management-design.md §17): HR
// chooses the departments and jobs whose people name one, the employee chooses a colleague of their
// department in their branch, the colleague answers, and the manager may name or change them. The
// leave itself is decided as it always was.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  HrLeaveTemplates,
  platformPermissions,
  SettingKeys,
  type EmployeeDto,
  type LeaveEligibilityDto,
  type LeaveRequestDto,
  type LeaveSubstituteCandidateDto,
  type LeaveSubstituteDepartmentsDto,
  type LeaveSubstituteState,
  type LeaveTypeDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { addDays, cairoToday } from '../../src/modules/hr/shared/business-date';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { DepartmentCatalogModel } from '../../src/platform/organization/department-catalog/department-catalog.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken = '';
let BRANCH_ID = '';
let OTHER_BRANCH_ID = '';
let CATALOG_ID = '';
let DEPARTMENT_ID = '';
let OTHER_BRANCH_DEPARTMENT_ID = '';
let OTHER_DEPARTMENT_ID = '';
let JOB_ID = '';
let OTHER_JOB_ID = '';
let TYPES: LeaveTypeDto[] = [];
let serial = 100;

interface Person {
  employee: EmployeeDto;
  token: string;
  userId: string;
}

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-leave-substitute-${String(Date.now())}`;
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

/** The rules a refusal names in its details, which a client words as `leave.rule.<rule>`. */
const refusedRules = (res: request.Response): string[] =>
  ((res.body as { error: { details?: { code: string }[] } }).error.details ?? []).map(
    (d) => d.code,
  );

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

/** A day before today that the leave counts, `back` of them ago: every case takes its own. */
const workday = (back: number): string => {
  let day = cairoToday();
  for (let left = back; left > 0;) {
    day = addDays(day, -1);
    if (day.getUTCDay() !== 5 && day.getUTCDay() !== 6) left -= 1;
  }
  return day.toISOString().slice(0, 10);
};

const eligibility = async (
  who: Person,
  code: string,
  day: string,
): Promise<LeaveEligibilityDto> => {
  const query = new URLSearchParams({ typeId: typeId(code), start: day, end: day }).toString();
  const res = await call(
    'get',
    `/hr/employees/${who.employee.id}/leave-eligibility?${query}`,
    who.token,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<LeaveEligibilityDto>(res);
};

const offered = async (who: Person, day: string): Promise<string[] | null> =>
  (await eligibility(who, 'REGULAR', day)).substitute?.candidates.map((c) => c.name) ?? null;

const file = (who: Person, day: string, over: Record<string, unknown> = {}, token = who.token) =>
  call('post', '/hr/leave-requests', token, {
    typeId: typeId('REGULAR'),
    startDate: day,
    endDate: day,
    ...over,
  });

const filed = async (
  who: Person,
  day: string,
  over: Record<string, unknown> = {},
  token = who.token,
): Promise<LeaveRequestDto> => {
  const res = await file(who, day, over, token);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<LeaveRequestDto>(res);
};

const open = (id: string, token: string) => call('get', `/hr/leave-requests/${id}`, token);
const opened = async (id: string, token = adminToken): Promise<LeaveRequestDto> => {
  const res = await open(id, token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<LeaveRequestDto>(res);
};

const answer = (id: string, who: Person, accept: boolean, comment?: string) =>
  call('post', `/hr/leave-requests/${id}/substitute/answer`, who.token, {
    accept,
    ...(comment === undefined ? {} : { comment }),
  });

/** Names a substitute from a page that showed the last one in `state`; one just filed waits. */
const assign = (
  id: string,
  employeeId: string,
  version: number,
  token: string,
  state: LeaveSubstituteState = 'pending',
) => call('put', `/hr/leave-requests/${id}/substitute`, token, { employeeId, state, version });

const errorCode = (res: request.Response): string =>
  (res.body as { error: { code: string } }).error.code;

const approve = (id: string, version: number, token: string) =>
  call('post', `/hr/leave-requests/${id}/approve`, token, { version });

const candidatesOf = async (id: string, token: string): Promise<LeaveSubstituteCandidateDto[]> => {
  const res = await call('get', `/hr/leave-requests/${id}/substitute-candidates`, token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<LeaveSubstituteCandidateDto[]>(res);
};

const choose = (body: Record<string, unknown>, token = adminToken, catalogId = CATALOG_ID) =>
  call('put', `/hr/leave-substitute-departments/${catalogId}`, token, body);

/** Who was told what about a request, by the substitute's own notices. */
const told = async (requestId: string, template: string): Promise<string[]> =>
  (await NotificationModel.find({ templateKey: template, 'entityRef.entityId': requestId }).lean())
    .map((n) => String(n.recipientUserId))
    .sort();

let manager: Person;
let mona: Person;
let samir: Person;
let hoda: Person;
let alexandrian: Person;
let operator: Person;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('substitute-admin@ecms.local');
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
  adminToken = await login('substitute-admin@ecms.local');

  const made = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await call('post', path, adminToken, body);
    expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  BRANCH_ID = await made('/platform/branches', { code: '001', name: { ar: 'الرئيسي', en: 'HQ' } });
  OTHER_BRANCH_ID = await made('/platform/branches', {
    code: '002',
    name: { ar: 'الإسكندرية', en: 'Alexandria' },
  });
  CATALOG_ID = await made('/platform/department-catalog', {
    code: 'CAT-ACC',
    name: { ar: 'الحسابات', en: 'Accounts' },
  });
  const otherCatalogId = await made('/platform/department-catalog', {
    code: 'CAT-OPS',
    name: { ar: 'التشغيل', en: 'Operations' },
  });
  DEPARTMENT_ID = await made('/platform/departments', {
    code: 'DEP-ACC-1',
    name: { ar: 'الحسابات', en: 'Accounts' },
    branchId: BRANCH_ID,
    catalogId: CATALOG_ID,
  });
  OTHER_BRANCH_DEPARTMENT_ID = await made('/platform/departments', {
    code: 'DEP-ACC-2',
    name: { ar: 'الحسابات', en: 'Accounts' },
    branchId: OTHER_BRANCH_ID,
    catalogId: CATALOG_ID,
  });
  OTHER_DEPARTMENT_ID = await made('/platform/departments', {
    code: 'DEP-OPS-1',
    name: { ar: 'التشغيل', en: 'Operations' },
    branchId: BRANCH_ID,
    catalogId: otherCatalogId,
  });
  JOB_ID = await made('/platform/job-titles', {
    code: 'JT-ACC',
    name: { ar: 'محاسب', en: 'Accountant' },
    jobGrade: 'G5',
  });
  OTHER_JOB_ID = await made('/platform/job-titles', {
    code: 'JT-CASH',
    name: { ar: 'أمين خزينة', en: 'Cashier' },
    jobGrade: 'G5',
  });
  TYPES = data<LeaveTypeDto[]>(await call('get', '/hr/leave-types'));

  manager = await person('المدير', { departmentId: OTHER_DEPARTMENT_ID });
  const managerId = manager.userId;
  mona = await person('منى', { managerId });
  samir = await person('سمير', { managerId });
  hoda = await person('هدى', { managerId, jobTitleId: OTHER_JOB_ID });
  alexandrian = await person('زميل من فرع آخر', {
    branchId: OTHER_BRANCH_ID,
    departmentId: OTHER_BRANCH_DEPARTMENT_ID,
  });
  operator = await person('زميل من إدارة أخرى', { departmentId: OTHER_DEPARTMENT_ID });
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('«البديل في الإجازات» — the departments and jobs HR chooses', () => {
  const list = async (): Promise<LeaveSubstituteDepartmentsDto['rows']> =>
    data<LeaveSubstituteDepartmentsDto>(await call('get', '/hr/leave-substitute-departments')).rows;

  it('starts with nobody choosing, and the leave form asks for nobody', async () => {
    const rows = await list();
    expect(rows.map((r) => [r.name.ar, r.choosers])).toEqual([
      ['التشغيل', 'nobody'],
      ['الحسابات', 'nobody'],
    ]);
    // The jobs held in the department, in every branch, though none is placed there.
    const accounts = rows.find((r) => r.departmentCatalogId === CATALOG_ID);
    expect(accounts?.jobs.map((j) => j.name.ar)).toEqual(['أمين خزينة', 'محاسب']);

    expect(await offered(mona, workday(1))).toBeNull();
    // A name sent anyway is left out rather than kept where HR asks for none.
    const sent = await filed(mona, workday(1), { substituteEmployeeId: samir.employee.id });
    expect(sent.substitute).toBeNull();
  });

  it('is opened and changed only by whoever manages the leave types', async () => {
    expect((await call('get', '/hr/leave-substitute-departments', mona.token)).status).toBe(403);
    expect((await choose({ choosers: 'everybody' }, mona.token)).status).toBe(403);
  });

  it('refuses jobs without a list, a list without «jobs», and what does not exist', async () => {
    expect((await choose({ choosers: 'jobs', jobTitleIds: [] })).status).toBe(400);
    expect((await choose({ choosers: 'everybody', jobTitleIds: [JOB_ID] })).status).toBe(400);
    const nowhere = '0'.repeat(24);
    expect((await choose({ choosers: 'jobs', jobTitleIds: [nowhere] })).status).toBe(422);
    expect((await choose({ choosers: 'everybody' }, adminToken, nowhere)).status).toBe(404);
  });

  it('asks the chosen jobs alone, then the whole department, then nobody again', async () => {
    const jobs = await choose({ choosers: 'jobs', jobTitleIds: [JOB_ID] });
    expect(jobs.status, JSON.stringify(jobs.body)).toBe(200);
    expect((await list()).find((r) => r.departmentCatalogId === CATALOG_ID)).toMatchObject({
      choosers: 'jobs',
      jobTitleIds: [JOB_ID],
    });
    expect(await offered(mona, workday(2))).not.toBeNull();
    // هدى holds another job of the same department.
    expect(await offered(hoda, workday(2))).toBeNull();

    expect((await choose({ choosers: 'everybody' })).status).toBe(200);
    expect(await offered(hoda, workday(2))).not.toBeNull();

    expect((await choose({ choosers: 'nobody' })).status).toBe(200);
    expect(await offered(mona, workday(2))).toBeNull();
    expect((await choose({ choosers: 'everybody' })).status).toBe(200);
  });

  it('asks in every branch that has the department', async () => {
    // The two departments are one entry of the company list; nobody else works in this copy of it.
    expect(await offered(alexandrian, workday(2))).toEqual([]);
  });

  it('asks nobody on account of a job that was stopped', async () => {
    const stop = async (status: 'active' | 'inactive'): Promise<void> => {
      const path = `/platform/job-titles/${OTHER_JOB_ID}`;
      const { version } = data<{ version: number }>(await call('get', path));
      const res = await call('patch', path, adminToken, { status, version });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    const accounts = async () => (await list()).find((r) => r.departmentCatalogId === CATALOG_ID);
    expect((await choose({ choosers: 'jobs', jobTitleIds: [JOB_ID, OTHER_JOB_ID] })).status).toBe(
      200,
    );
    expect(await offered(hoda, workday(2))).not.toBeNull();
    await stop('inactive');
    try {
      expect((await accounts())?.jobTitleIds).toEqual([JOB_ID]);
      expect(await offered(hoda, workday(2))).toBeNull();
      expect(await offered(mona, workday(2))).not.toBeNull();
    } finally {
      await stop('active');
    }
    expect((await choose({ choosers: 'everybody' })).status).toBe(200);
  });

  it('asks nobody of a department that the company list has stopped', async () => {
    const mark = (status: 'active' | 'inactive') =>
      DepartmentCatalogModel.updateOne({ _id: CATALOG_ID }, { $set: { status } });
    await mark('inactive');
    try {
      expect(await offered(mona, workday(2))).toBeNull();
    } finally {
      await mark('active');
    }
    expect(await offered(mona, workday(2))).not.toBeNull();
  });

  it('writes a change to the audit log, and a save that changes nothing does not', async () => {
    const written = () =>
      AuditLogModel.countDocuments({ 'entityRef.entityType': 'leaveSubstituteDepartment' });
    const before = await written();
    expect((await choose({ choosers: 'everybody' })).status).toBe(200);
    expect(await written()).toBe(before);
    expect((await choose({ choosers: 'jobs', jobTitleIds: [OTHER_JOB_ID, JOB_ID] })).status).toBe(
      200,
    );
    expect((await choose({ choosers: 'jobs', jobTitleIds: [JOB_ID, OTHER_JOB_ID] })).status).toBe(
      200,
    );
    expect(await written()).toBe(before + 1);
    expect((await choose({ choosers: 'everybody' })).status).toBe(200);
  });
});

describe('the employee chooses, and the colleague answers', () => {
  it('offers the colleagues of the same department and branch who are there on those days', async () => {
    const day = workday(3);
    // Neither the other branch, nor the other department, nor the employee.
    expect(await offered(mona, day)).toEqual(['سمير', 'هدى']);
    await filed(hoda, day, { substituteEmployeeId: samir.employee.id });
    expect(await offered(mona, day)).toEqual(['سمير']);
    await EmployeeModel.updateOne({ _id: samir.employee.id }, { $set: { status: 'suspended' } });
    expect(await offered(mona, day)).toEqual([]);
    await EmployeeModel.updateOne({ _id: samir.employee.id }, { $set: { status: 'active' } });
  });

  it('offers no external person, whom the company does not employ', async () => {
    const res = await call('post', '/hr/employees/external', adminToken, {
      code: 'GUARD-1',
      fullNameAr: 'موظف خارجي',
      branchId: BRANCH_ID,
      departmentId: DEPARTMENT_ID,
      jobTitleId: JOB_ID,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const day = workday(4);
    expect(await offered(mona, day)).toEqual(['سمير', 'هدى']);
    const outsider = data<EmployeeDto>(res).id;
    expect(refusedRules(await file(mona, day, { substituteEmployeeId: outsider }))).toEqual([
      'substituteUnavailable',
    ]);
  });

  it('asks on regular and casual leave, and on no other', async () => {
    const day = workday(4);
    expect((await eligibility(mona, 'CASUAL', day)).substitute).not.toBeNull();
    for (const code of ['SICK', 'UMRAH', 'DEATH', 'UNPAID']) {
      expect((await eligibility(mona, code, day)).substitute, code).toBeNull();
    }
  });

  it('refuses a request without one, and one who is not available', async () => {
    const day = workday(4);
    const none = await file(mona, day);
    expect(none.status).toBe(422);
    expect(refusedRules(none)).toEqual(['substituteRequired']);
    for (const wrong of [manager, mona]) {
      const res = await file(mona, day, { substituteEmployeeId: wrong.employee.id });
      expect(res.status).toBe(422);
      expect(refusedRules(res)).toEqual(['substituteUnavailable']);
    }
  });

  it('opens the request to the substitute alone, with what they need and no more', async () => {
    const sent = await filed(mona, workday(4), {
      substituteEmployeeId: samir.employee.id,
      reason: 'سبب خاص',
    });
    expect(sent.substitute).toMatchObject({
      state: 'pending',
      employeeName: 'سمير',
      answeredAt: null,
    });
    expect(await told(sent.id, HrLeaveTemplates.SubstituteRequested)).toEqual([samir.userId]);

    const asks = data<LeaveRequestDto[]>(
      await call('get', '/hr/leave-requests/substitute-asks', samir.token),
    );
    expect(asks.map((r) => r.id)).toContain(sent.id);
    expect(asks.find((r) => r.id === sent.id)?.reason).toBeNull();

    const seen = await opened(sent.id, samir.token);
    expect(seen).toMatchObject({
      employeeName: 'منى',
      reason: null,
      attachments: [],
      approvals: [],
      viewer: {
        as: 'substitute',
        mayDecide: false,
        mayAnswerSubstitute: true,
        mayAssignSubstitute: false,
      },
    });
    // The files, the decision and the cancellation stay out of their reach; a stranger sees nothing.
    expect(
      (await call('get', `/hr/leave-requests/${sent.id}/attachments`, samir.token)).status,
    ).toBe(404);
    for (const act of ['approve', 'reject', 'cancel']) {
      const res = await call('post', `/hr/leave-requests/${sent.id}/${act}`, samir.token, {
        version: sent.version,
      });
      expect(res.status, act).toBeGreaterThanOrEqual(400);
    }
    expect((await open(sent.id, hoda.token)).status).toBe(404);
    expect((await answer(sent.id, hoda, true)).status).toBe(404);
    // The employee does not answer for them, nor choose again after filing.
    expect((await answer(sent.id, mona, true)).status).toBe(404);
    expect((await assign(sent.id, hoda.employee.id, sent.version, mona.token)).status).toBe(403);

    const yes = await answer(sent.id, samir, true, 'تمام');
    expect(yes.status, JSON.stringify(yes.body)).toBe(200);
    expect(data<LeaveRequestDto>(yes)).toMatchObject({
      status: 'pendingManager',
      substitute: { state: 'accepted', comment: 'تمام' },
      viewer: { mayAnswerSubstitute: false },
    });
    expect(refusedRules(await answer(sent.id, samir, false))).toEqual(['substituteClosed']);

    // Their acceptance does not decide the leave: the manager still does.
    const now = await opened(sent.id, manager.token);
    expect(now).toMatchObject({
      reason: 'سبب خاص',
      viewer: {
        as: 'reader',
        mayDecide: true,
        mayAnswerSubstitute: false,
        mayAssignSubstitute: true,
      },
    });
    // The page he opened before the answer still decides the leave.
    expect(now.version).toBe(sent.version);
    const approved = await approve(sent.id, sent.version, manager.token);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(await told(sent.id, HrLeaveTemplates.SubstituteConfirmed)).toEqual([samir.userId]);
  });
});

describe('the manager names or changes the substitute', () => {
  it('names another when the colleague refuses, and the first can open the request no longer', async () => {
    const day = workday(5);
    const sent = await filed(mona, day, { substituteEmployeeId: samir.employee.id });
    const no = await answer(sent.id, samir, false, 'عندي مأمورية');
    expect(no.status, JSON.stringify(no.body)).toBe(200);
    // The request still waits: the refusal is told to the manager, who names another, and to منى.
    expect(await told(sent.id, HrLeaveTemplates.SubstituteDeclined)).toEqual(
      [manager.userId, mona.userId].sort(),
    );
    const refused = await opened(sent.id, manager.token);
    expect(refused).toMatchObject({
      status: 'pendingManager',
      substitute: { state: 'declined', employeeName: 'سمير', comment: 'عندي مأمورية' },
    });

    // The whole branch, the employee's own department first, and never the employee.
    const candidates = await candidatesOf(sent.id, manager.token);
    expect(candidates.map((c) => [c.name, c.department?.ar])).toEqual([
      ['سمير', 'الحسابات'],
      ['هدى', 'الحسابات'],
      ['المدير', 'التشغيل'],
      ['زميل من إدارة أخرى', 'التشغيل'],
    ]);
    expect(
      (await call('get', `/hr/leave-requests/${sent.id}/substitute-candidates`, samir.token))
        .status,
    ).toBe(403);

    const name = (who: Person, state: LeaveSubstituteState) =>
      assign(sent.id, who.employee.id, refused.version, manager.token, state);
    // The answer left the version as it was; a page that never showed it does not write over it.
    expect(refused.version).toBe(sent.version);
    const unseen = await name(samir, 'pending');
    expect([unseen.status, errorCode(unseen)]).toEqual([409, 'STALE_DOCUMENT']);
    // Somebody of another branch is not on that list.
    expect(refusedRules(await name(alexandrian, 'declined'))).toEqual(['substituteUnavailable']);
    const named = await name(hoda, 'declined');
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    expect(data<LeaveRequestDto>(named).substitute).toMatchObject({
      state: 'assigned',
      employeeName: 'هدى',
      comment: null,
    });
    expect(await told(sent.id, HrLeaveTemplates.SubstituteAssigned)).toEqual([hoda.userId]);
    // A page opened before that name does not write over it unseen.
    expect((await name(samir, 'assigned')).status).toBe(409);
    // سمير had already refused: there is nothing to tell him.
    expect(await told(sent.id, HrLeaveTemplates.SubstituteReleased)).toEqual([]);
    expect((await open(sent.id, samir.token)).status).toBe(404);
    // Named by the manager, هدى has nothing to answer.
    expect((await opened(sent.id, hoda.token)).viewer?.mayAnswerSubstitute).toBe(false);
    expect((await answer(sent.id, hoda, false)).status).toBe(422);
  });

  it('changes one who had not answered, and tells the first that they are released', async () => {
    const sent = await filed(mona, workday(6), { substituteEmployeeId: samir.employee.id });
    const named = await assign(sent.id, hoda.employee.id, sent.version, manager.token);
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    expect(await told(sent.id, HrLeaveTemplates.SubstituteReleased)).toEqual([samir.userId]);
    // The notice of a name opens the request; somebody released can open it no longer.
    const opens = async (template: string): Promise<string | undefined> =>
      (
        await NotificationModel.findOne({
          templateKey: template,
          'entityRef.entityId': sent.id,
        }).lean()
      )?.entityRef?.entityType;
    expect(await opens(HrLeaveTemplates.SubstituteAssigned)).toBe('leaveSubstitute');
    expect(await opens(HrLeaveTemplates.SubstituteReleased)).toBe('leaveSubstituteReleased');

    const cancelled = await call('post', `/hr/leave-requests/${sent.id}/cancel`, mona.token, {
      version: data<LeaveRequestDto>(named).version,
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(await told(sent.id, HrLeaveTemplates.SubstituteReleased)).toEqual(
      [samir.userId, hoda.userId].sort(),
    );
    // Nothing is named on a request that is no longer waiting.
    expect(
      (
        await assign(
          sent.id,
          samir.employee.id,
          data<LeaveRequestDto>(cancelled).version,
          manager.token,
        )
      ).status,
    ).toBe(422);
  });

  it('approves without waiting for the colleague, whose answer is then not taken', async () => {
    const sent = await filed(mona, workday(7), { substituteEmployeeId: samir.employee.id });
    const approved = await call('post', `/hr/leave-requests/${sent.id}/approve`, manager.token, {
      version: sent.version,
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(await told(sent.id, HrLeaveTemplates.SubstituteConfirmed)).toEqual([samir.userId]);
    // The leave keeps that nobody answered.
    expect(data<LeaveRequestDto>(approved).substitute).toMatchObject({ state: 'pending' });
    expect((await answer(sent.id, samir, false)).status).toBe(422);
    const asks = await call('get', '/hr/leave-requests/substitute-asks', samir.token);
    expect(data<LeaveRequestDto[]>(asks).map((r) => r.id)).not.toContain(sent.id);
  });

  it('takes the request with nobody named when no colleague is available, or HR files it so', async () => {
    const day = workday(8);
    // HR files for هدى without a name; the manager names one.
    const forHoda = await filed(hoda, day, { employeeId: hoda.employee.id }, adminToken);
    expect(forHoda.substitute).toMatchObject({ state: 'missing', employeeId: null });
    await filed(samir, day, { substituteEmployeeId: mona.employee.id });
    // Both are away: منى files, and nobody is asked of her.
    expect(await offered(mona, day)).toEqual([]);
    const alone = await filed(mona, day);
    expect(alone.substitute).toMatchObject({ state: 'missing', employeeId: null });
    expect((await opened(alone.id, manager.token)).viewer?.mayAssignSubstitute).toBe(true);
    // The department has nobody to give, so the manager names from the rest of the branch.
    expect((await candidatesOf(alone.id, manager.token)).map((c) => c.name)).toEqual([
      'المدير',
      'زميل من إدارة أخرى',
    ]);
    const named = await assign(
      alone.id,
      operator.employee.id,
      alone.version,
      manager.token,
      'missing',
    );
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    expect(await told(alone.id, HrLeaveTemplates.SubstituteAssigned)).toEqual([operator.userId]);
    // With nobody named at all, the leave is approved as it is (its day is over: so is the leave).
    const as = await approve(forHoda.id, forHoda.version, manager.token);
    expect(as.status, JSON.stringify(as.body)).toBe(200);
    expect(data<LeaveRequestDto>(as)).toMatchObject({
      status: 'completed',
      substitute: { state: 'missing' },
    });
    expect(await told(forHoda.id, HrLeaveTemplates.SubstituteConfirmed)).toEqual([]);
  });

  it('approves after a refusal too, and tells nobody that they cover', async () => {
    const sent = await filed(mona, workday(10), { substituteEmployeeId: samir.employee.id });
    expect((await answer(sent.id, samir, false)).status).toBe(200);
    const approved = await approve(sent.id, sent.version, manager.token);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(data<LeaveRequestDto>(approved).substitute).toMatchObject({ state: 'declined' });
    expect(await told(sent.id, HrLeaveTemplates.SubstituteConfirmed)).toEqual([]);
  });

  it('releases the colleague when the leave is refused', async () => {
    const sent = await filed(mona, workday(11), { substituteEmployeeId: samir.employee.id });
    const refused = await call('post', `/hr/leave-requests/${sent.id}/reject`, manager.token, {
      version: sent.version,
      comment: 'ضغط شغل',
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(200);
    expect(await told(sent.id, HrLeaveTemplates.SubstituteReleased)).toEqual([samir.userId]);
    // Named on it still, they read neither why nor by whom.
    expect(await opened(sent.id, samir.token)).toMatchObject({
      status: 'rejected',
      approvals: [],
      approvalTrail: null,
      viewer: { as: 'substitute', mayAnswerSubstitute: false },
    });
  });

  it('is open to whoever approves leave there, beside the manager', async () => {
    const sent = await filed(mona, workday(12), { substituteEmployeeId: samir.employee.id });
    expect((await opened(sent.id)).viewer?.mayAssignSubstitute).toBe(true);
    expect((await assign(sent.id, hoda.employee.id, sent.version, adminToken)).status).toBe(200);
  });

  it('keeps what a request was filed with when HR takes the department off', async () => {
    const sent = await filed(mona, workday(13), { substituteEmployeeId: samir.employee.id });
    expect((await choose({ choosers: 'nobody' })).status).toBe(200);
    try {
      expect((await opened(sent.id, manager.token)).substitute).toMatchObject({
        state: 'pending',
        employeeName: 'سمير',
      });
      expect((await answer(sent.id, samir, true)).status).toBe(200);
    } finally {
      expect((await choose({ choosers: 'everybody' })).status).toBe(200);
    }
  });

  it('names nobody where HR asks for no substitute', async () => {
    const leave = await filed(mona, workday(9), { typeId: typeId('DEATH') });
    expect(leave.substitute).toBeNull();
    expect((await opened(leave.id, manager.token)).viewer?.mayAssignSubstitute).toBe(false);
    expect((await assign(leave.id, samir.employee.id, leave.version, manager.token)).status).toBe(
      422,
    );
  });

  it('works the same on an approval chain, whose approver names one and decides', async () => {
    const approver = await mkUser('substitute-approver@ecms.local');
    const role = await rbacService.createRole(
      {
        name: { en: 'Leave approver', ar: 'معتمد الإجازات' },
        permissionKeys: ['leave.approve', 'leave.view'],
      },
      approver,
    );
    await rbacService.ensureAssignment(approver, String(role._id), 'organization');
    const token = await login('substitute-approver@ecms.local');
    const chain = await call('put', '/platform/approvals', adminToken, {
      requestType: 'hr.leave',
      departmentCatalogId: null,
      branchId: null,
      steps: [
        {
          permissionKey: 'leave.approve',
          level: 'organization',
          label: { ar: 'الموارد البشرية', en: 'Human resources' },
        },
      ],
      isActive: true,
      basedOn: null,
    });
    expect(chain.status, JSON.stringify(chain.body)).toBe(200);

    const sent = await filed(mona, workday(14), { substituteEmployeeId: samir.employee.id });
    expect(sent.status).toBe('pendingApproval');
    expect((await answer(sent.id, samir, false)).status).toBe(200);
    // The refusal reaches whoever holds the rung, and the direct manager may still name one.
    expect(await told(sent.id, HrLeaveTemplates.SubstituteDeclined)).toContain(approver);
    expect((await opened(sent.id, manager.token)).viewer?.mayAssignSubstitute).toBe(true);
    const named = await assign(sent.id, hoda.employee.id, sent.version, token, 'declined');
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    const approved = await approve(sent.id, data<LeaveRequestDto>(named).version, token);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(data<LeaveRequestDto>(approved)).toMatchObject({
      status: 'completed',
      substitute: { state: 'assigned', employeeName: 'هدى' },
    });
    expect(await told(sent.id, HrLeaveTemplates.SubstituteConfirmed)).toEqual([hoda.userId]);
  });

  it('releases the colleague when the employee leaves the company', async () => {
    const sent = await filed(hoda, workday(15), { substituteEmployeeId: samir.employee.id });
    const { version } = data<EmployeeDto>(await call('get', `/hr/employees/${hoda.employee.id}`));
    const exited = await call(
      'post',
      `/hr/employees/${hoda.employee.id}/actions/exit`,
      adminToken,
      {
        type: 'resignation',
        eligibleForRehire: true,
        version,
      },
    );
    expect(exited.status, JSON.stringify(exited.body)).toBe(201);
    // The exit is settled by an event handler: wait for its notice.
    let released: string[] = [];
    for (let attempt = 0; attempt < 40 && released.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      released = await told(sent.id, HrLeaveTemplates.SubstituteReleased);
    }
    expect(released).toEqual([samir.userId]);
  });
});
