// «مسؤولو المواقف» — the groups settings tab, against a real mongo and real RBAC
// (docs/12-planning/attendance-status-officers-design.md §4.1, §4.2, §6).
//
// What a source-reading test cannot see: the go-live step hands the settings key to every role
// holding `attendance.decideApprove` and to nobody else, once; the screen opens only on an
// organization-wide grant; a group counts and previews exactly (filter ∪ include) − exclude, employed
// people only; nobody can add themselves as an officer, yet a group that already names them stays
// theirs to edit; an officer must be an active employee login; a stale edit is refused; a delete
// is final. The list counts each active group's unsettled days and members with no working hours,
// and naming a person hands them the officer key, which a delete takes back. Every name the screen
// shows — officer, manager, included or excluded employee, preview sample — carries the job title
// the catalogue gives it, a retired one included («عايز أزود المسمي الوظيفى لكل أسم بيظهر»).
//
// Every role, account and employee below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  HrAttendanceSettingKeys,
  SettingKeys,
  platformPermissions,
  type StatusOfficerGroupDto,
  type StatusOfficerGroupPreviewDto,
  type StatusOfficerJobHoldingDto,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import { RoleModel, type RoleDoc } from '../../src/platform/rbac/role.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import { SettingValueModel } from '../../src/platform/settings/setting-value.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  addDays,
  cairoToday,
  dateOnlyIso,
  isoWeekday,
} from '../../src/modules/hr/shared/business-date';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { JobTitleModel } from '../../src/platform/organization/job-titles/job-title.model';
import {
  STATUS_OFFICER_ROLE,
  listingFromOf,
  migrateStatusOfficersToEmployees,
} from '../../src/modules/hr/attendance/status-officers';
import { StatusOfficerGroupModel } from '../../src/modules/hr/attendance/status-officers/group.model';
import { employeeService } from '../../src/modules/hr/employee-management/employees/employee.service';
import { HrGoLiveRunModel } from '../../src/modules/hr/go-live/go-live-run.model';
import {
  HR_STATUS_OFFICER_GRANTS_MARK,
  copyHrStatusOfficerGrants,
} from '../../src/modules/hr/go-live/status-officer-grants';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const KEY = 'attendance.manageStatusOfficers';
const APPROVE = 'attendance.decideApprove';
const BASE = '/hr/attendance/status-officers';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let approverRoleId: string; // attendance.decideApprove + attendance.view — HR's attendance managers
let deciderRoleId: string; // attendance.decide alone — a manager, not HR
let branchAId: string;
let branchBId: string;
let adminId: string;
let hrOrgId: string; // the approver role at organization scope; an employee login
let hrOrgEmployeeId: string; // …and the employee it belongs to
let officerId: string; // an employee login, whose employee is named as an officer
let officerEmployeeId: string;
let systemLoginId: string; // a login with no employee behind it
const employeeOfLogin = new Map<string, string>();
const employeesA: string[] = []; // three employed in branch A
let exitedInA: string; // left the company, still filed in branch A
let employeeInB: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-status-officer-groups-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

let seq = 0;

/** An HR employee file in `branchId`; employed unless `exited`. */
const mkEmployee = async (
  branchId: string,
  options: { exited?: boolean; userId?: string } = {},
): Promise<string> => {
  seq += 1;
  const hiredAt = new Date('2024-01-01T00:00:00.000Z');
  const exitedAt = new Date('2026-06-30T00:00:00.000Z');
  const branch = new Types.ObjectId(branchId);
  const departmentId = new Types.ObjectId();
  const exited = options.exited === true;
  const fullNameAr = `موظف ${seq}`;
  const [doc] = await EmployeeModel.create([
    {
      employeeNumber: String(7000 + seq),
      code: `SO${seq}`,
      status: exited ? 'exited' : 'active',
      personal: {
        fullNameAr,
        searchName: fullNameAr,
        nationality: 'Egyptian',
        nationalId: null,
        contact: { primaryPhone: '01000000000', email: null },
      },
      employment: {
        jobTitleId: new Types.ObjectId(),
        departmentId,
        sectionId: null,
        branchId: branch,
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId: branch,
      departmentId,
      sectionId: null,
      userId: options.userId === undefined ? null : new Types.ObjectId(options.userId),
      exit: exited
        ? { type: 'resignation', reason: null, effectiveDate: exitedAt, eligibleForRehire: true }
        : null,
      hiredAt,
      employmentPeriods: [
        { hiredAt, exitedAt: exited ? exitedAt : null, exitType: exited ? 'resignation' : null },
      ],
    },
  ]);
  return String((doc as { _id: Types.ObjectId })._id);
};

/** A login; with `employeeIn`, an employee login filed in that branch. */
const mkUser = async (email: string, employeeIn: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: employeeIn, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const id = String(user._id);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  if (employeeIn !== null) {
    const employeeId = await mkEmployee(employeeIn, { userId: id });
    await UserModel.updateOne(
      { _id: user._id },
      { $set: { employeeId: new Types.ObjectId(employeeId) } },
    ).exec();
    employeeOfLogin.set(id, employeeId);
  }
  return id;
};

/** HR at work on an employee file: who links, unlinks and creates logins below. */
const hrAt = (): { ctx: AuthContext; everywhere: ScopeSelector } => ({
  ctx: {
    userId: adminId,
    sessionId: 'hr',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'ar',
    permissions: {},
    permissionVersion: 1,
    isPrivileged: true,
  },
  everywhere: {
    scope: 'organization',
    userId: adminId,
    branchId: null,
    departmentId: null,
    sectionId: null,
  },
});

/** Until `held` says what the event should have made true, or a second has passed. */
const settle = async (held: () => Promise<boolean>): Promise<boolean> => {
  for (let tries = 0; tries < 50 && !(await held()); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return held();
};

/** An employee's code, to find them in a picker. */
const codeOf = async (employeeId: string): Promise<string> => {
  const row = await EmployeeModel.findById(employeeId).lean<{ code: string }>().exec();
  if (row === null) throw new Error(`no employee ${employeeId}`);
  return row.code;
};

/** The employee a login made by `mkUser` belongs to. */
const employeeOf = (userId: string): string => {
  const employeeId = employeeOfLogin.get(userId);
  if (employeeId === undefined) throw new Error(`no employee behind login ${userId}`);
  return employeeId;
};

let titleSeq = 0;

/** A job title in the organization catalogue; `retired` soft-deletes it, as retiring one does. */
const mkJobTitle = async (
  name: { ar: string; en: string },
  options: { retired?: boolean } = {},
): Promise<string> => {
  titleSeq += 1;
  const [doc] = await JobTitleModel.create([
    {
      code: `SO-TITLE-${titleSeq}`,
      name,
      jobGrade: 'G3',
      ...(options.retired === true ? { isDeleted: true, deletedAt: new Date() } : {}),
    },
  ]);
  return String((doc as { _id: Types.ObjectId })._id);
};

/**
 * Files `employeeId` under the catalogue's `jobTitleId`. A file `mkEmployee` made and nobody placed
 * holds a title the catalogue does not have: no title on file.
 */
const holdTitle = async (employeeId: string, jobTitleId: string): Promise<void> => {
  await EmployeeModel.updateOne(
    { _id: new Types.ObjectId(employeeId) },
    { $set: { 'employment.jobTitleId': new Types.ObjectId(jobTitleId) } },
  ).exec();
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const call = (
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  token: string,
): request.Test =>
  request(app)[method](`/api/v1${BASE}${path}`).set('Authorization', `Bearer ${token}`);

const roleDoc = async (id: string): Promise<RoleDoc> => {
  const doc = await RoleModel.findById(id).lean<RoleDoc>().exec();
  expect(doc).not.toBeNull();
  return doc as RoleDoc;
};

/** Does this login hold the officer key, through the managed role the groups hand out (§4.2)? */
const officerGrantHeldBy = async (userId: string): Promise<boolean> => {
  const role = await RoleModel.findOne({ key: STATUS_OFFICER_ROLE.key }).lean().exec();
  if (role === null) return false;
  return (
    (await RoleAssignmentModel.exists({
      userId: new Types.ObjectId(userId),
      roleId: role._id,
      scope: 'own',
      isDeleted: false,
    }).exec()) !== null
  );
};

const codesOf = (body: unknown): string[] =>
  ((body as { error?: { details?: { code?: string }[] } }).error?.details ?? []).map(
    (detail) => detail.code ?? '',
  );

const groupBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'فرع أ',
  officerEmployeeIds: [officerEmployeeId],
  filter: { branchIds: [branchAId] },
  includeEmployeeIds: [],
  excludeEmployeeIds: [],
  isActive: true,
  ...overrides,
});

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const adminKeys = [...platformPermissions, ...hrPermissions].map((permission) => permission.key);
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    adminKeys,
  );
  await RoleModel.updateOne(
    { _id: superAdmin._id },
    { $set: { permissionKeys: adminKeys } },
  ).exec();

  adminId = await mkUser('so-admin@ecms.local');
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
  adminToken = await login('so-admin@ecms.local');

  const branch = async (code: string, en: string, ar: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar, en } });
    expect(res.status).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  branchAId = await branch('81', 'Branch A', 'فرع أ');
  branchBId = await branch('82', 'Branch B', 'فرع ب');

  const role = async (en: string, ar: string, permissionKeys: string[]): Promise<string> =>
    String((await rbacService.createRole({ name: { en, ar }, permissionKeys }, adminId))._id);
  approverRoleId = await role('Attendance approvers', 'معتمدو الحضور', [
    APPROVE,
    'attendance.view',
  ]);
  deciderRoleId = await role('Attendance deciders', 'متخذو قرارات الحضور', ['attendance.decide']);

  // The officer and the HR approver are employee logins in branch B, so they are not members of a
  // branch-A group and every count below is the employees created for it.
  hrOrgId = await mkUser('so-hr-org@ecms.local', branchBId);
  await rbacService.ensureAssignment(hrOrgId, approverRoleId, 'organization');
  const hrBranchId = await mkUser('so-hr-branch@ecms.local', branchBId);
  await rbacService.ensureAssignment(hrBranchId, approverRoleId, 'branch');
  officerId = await mkUser('so-officer@ecms.local', branchBId);
  hrOrgEmployeeId = employeeOf(hrOrgId);
  officerEmployeeId = employeeOf(officerId);
  systemLoginId = await mkUser('so-system@ecms.local');

  for (let i = 0; i < 3; i += 1) employeesA.push(await mkEmployee(branchAId));
  exitedInA = await mkEmployee(branchAId, { exited: true });
  employeeInB = await mkEmployee(branchBId);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('handing the settings key to HR’s attendance managers', () => {
  it('before the copy, approving decisions does not open the screen', async () => {
    const token = await login('so-hr-org@ecms.local');
    expect((await call('get', '/groups', token)).status).toBe(403);
  });

  it('adds the key to every role holding decideApprove — and to nothing else — once', async () => {
    const deciderBefore = await roleDoc(deciderRoleId);
    expect((await copyHrStatusOfficerGrants()).status).toBe('done');

    expect([...(await roleDoc(approverRoleId)).permissionKeys].sort()).toEqual(
      [APPROVE, KEY, 'attendance.view'].sort(),
    );
    const decider = await roleDoc(deciderRoleId);
    expect(decider.permissionKeys).toEqual(deciderBefore.permissionKeys);
    expect(decider.__v).toBe(deciderBefore.__v);

    expect((await copyHrStatusOfficerGrants()).status).toBe('alreadyDone');
    expect(
      await HrGoLiveRunModel.countDocuments({ key: HR_STATUS_OFFICER_GRANTS_MARK }).exec(),
    ).toBe(1);
  });

  it('opens the screen on an organization-wide grant only', async () => {
    expect((await call('get', '/groups', await login('so-hr-org@ecms.local'))).status).toBe(200);
    const branchToken = await login('so-hr-branch@ecms.local');
    expect((await call('get', '/groups', branchToken)).status).toBe(403);
    expect((await call('get', '/people', branchToken)).status).toBe(403);
    expect((await call('get', '/officers', branchToken)).status).toBe(403);
    expect((await call('get', '/employees', branchToken)).status).toBe(403);
    expect((await call('get', '/job-holdings', branchToken)).status).toBe(403);
    expect(
      (
        await call('post', '/groups/preview', branchToken).send({
          filter: { branchIds: [branchAId] },
        })
      ).status,
    ).toBe(403);
  });
});

describe('the include and exclude pickers', () => {
  it('find employed staff company-wide without the employee register’s own key', async () => {
    const token = await login('so-hr-org@ecms.local');
    // The approvers' role holds no `employee.view`: the register itself refuses them.
    const register = await request(app)
      .get('/api/v1/hr/employees')
      .set('Authorization', `Bearer ${token}`);
    expect(register.status).toBe(403);

    const res = await call('get', '/employees?search=SO&pageSize=50', token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ids = (res.body as { data: StatusOfficerNamedEmployeeDto[] }).data.map((e) => e.id);
    // Both branches, though the caller's own file is in branch B; nobody who has left.
    expect(ids).toEqual(expect.arrayContaining([...employeesA, employeeInB]));
    expect(ids).not.toContain(exitedInA);
  });

  it('name each employee’s job title as the catalogue has it — a retired one included', async () => {
    // «عايز أزود المسمي الوظيفى لكل أسم بيظهر».
    const current = await mkJobTitle({ ar: 'محاسب', en: 'Accountant' });
    const retired = await mkJobTitle({ ar: 'أمين مخزن', en: 'Storekeeper' }, { retired: true });
    // Filed in branch B, so no branch-A group below counts them.
    const titled = await mkEmployee(branchBId);
    const retiredHolder = await mkEmployee(branchBId);
    const untitled = await mkEmployee(branchBId);
    await holdTitle(titled, current);
    await holdTitle(retiredHolder, retired);
    const token = await login('so-hr-org@ecms.local');
    const titleOf = async (
      employeeId: string,
    ): Promise<StatusOfficerNamedEmployeeDto['jobTitle'] | undefined> => {
      const res = await call('get', `/employees?search=${await codeOf(employeeId)}`, token);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const rows = (res.body as { data: StatusOfficerNamedEmployeeDto[] }).data;
      const row = rows.find((employee) => employee.id === employeeId);
      expect(row, employeeId).toBeDefined();
      return row?.jobTitle;
    };
    expect(await titleOf(titled)).toEqual({ ar: 'محاسب', en: 'Accountant' });
    // Retired from the catalogue since: still the title HR placed them in.
    expect(await titleOf(retiredHolder)).toEqual({ ar: 'أمين مخزن', en: 'Storekeeper' });
    // A title the catalogue does not hold is none on file: null, not left out.
    expect(await titleOf(untitled)).toBeNull();
  });
});

describe('where jobs are held', () => {
  it('lists each branch, department, section and job employed people hold, once each', async () => {
    // «كل حاجه تكون موجوده للفرع المختار بس»: the editor offers a branch the jobs held there too.
    // A branch of its own, so no other test's count meets these people.
    const created = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '83', name: { ar: 'فرع ج', en: 'Branch C' } });
    expect(created.status).toBe(201);
    const branchCId = (created.body as { data: { id: string } }).data.id;
    const guard = await mkJobTitle({ ar: 'فرد أمن', en: 'Security guard' });
    const first = await mkEmployee(branchCId);
    const second = await mkEmployee(branchCId);
    const left = await mkEmployee(branchCId, { exited: true });
    for (const id of [first, second, left]) await holdTitle(id, guard);
    const firstDoc = await EmployeeModel.findById(first).lean<{ departmentId: Types.ObjectId }>();
    // The two employed sit in one department: one row for both.
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(second) },
      { $set: { departmentId: firstDoc?.departmentId } },
    ).exec();

    const res = await call('get', '/job-holdings', await login('so-hr-org@ecms.local'));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = (res.body as { data: StatusOfficerJobHoldingDto[] }).data;
    // Nobody who has left: the third holder is not read.
    expect(rows.filter((row) => row.jobTitleId === guard)).toEqual([
      {
        branchId: branchCId,
        departmentId: String(firstDoc?.departmentId),
        sectionId: null,
        jobTitleId: guard,
      },
    ]);
  });
});

describe('the managers picker', () => {
  it('names each login by the job title on the employee file it is linked to', async () => {
    const title = await mkJobTitle({ ar: 'مدير فرع', en: 'Branch manager' });
    const titledLogin = await mkUser('so-mgr-titled@ecms.local', branchBId);
    const untitledLogin = await mkUser('so-mgr-untitled@ecms.local', branchBId);
    await holdTitle(employeeOf(titledLogin), title);

    const res = await call('get', '/people?search=so-mgr-&pageSize=50', adminToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const byId = new Map(
      (res.body as { data: StatusOfficerPersonDto[] }).data.map((person) => [
        person.userId,
        person,
      ]),
    );
    expect(byId.get(titledLogin)).toMatchObject({
      isActive: true,
      jobTitle: { ar: 'مدير فرع', en: 'Branch manager' },
    });
    // Offered all the same, with no title beside the name.
    expect(byId.get(untitledLogin)).toBeDefined();
    expect(byId.get(untitledLogin)?.jobTitle).toBeNull();
  });
});

describe('the officers picker', () => {
  it('lists every serving employee, with an account or without one, and says which', async () => {
    const res = await call('get', '/officers?search=SO&pageSize=50', adminToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = (res.body as { data: StatusOfficerOfficerDto[] }).data;
    const byId = new Map(rows.map((row) => [row.employeeId, row]));
    expect(byId.get(officerEmployeeId)).toMatchObject({ hasActiveAccount: true, isServing: true });
    // Branch A's staff have no login at all, and are offered all the same.
    for (const id of employeesA) {
      expect(byId.get(id)).toMatchObject({ hasActiveAccount: false, isServing: true });
    }
    expect(byId.has(exitedInA)).toBe(false);
  });

  it('marks an employee whose login is switched off as having no active account', async () => {
    const userId = await mkUser('so-off@ecms.local', branchBId);
    await UserModel.updateOne(
      { _id: new Types.ObjectId(userId) },
      { $set: { status: 'disabled' } },
    );
    const code = await codeOf(employeeOf(userId));
    const res = await call('get', `/officers?search=${code}`, adminToken);
    expect(res.status).toBe(200);
    const rows = (res.body as { data: StatusOfficerOfficerDto[] }).data;
    expect(rows.find((row) => row.employeeId === employeeOf(userId))).toMatchObject({
      hasActiveAccount: false,
      isServing: true,
    });
  });

  it('names each officer’s job title as the catalogue has it — a retired one included', async () => {
    // «عايز أزود المسمي الوظيفى لكل أسم بيظهر».
    const [current, retired] = await JobTitleModel.create([
      { code: 'SO-SUPER', name: { ar: 'مشرف وردية', en: 'Shift supervisor' }, jobGrade: 'G3' },
      {
        code: 'SO-OLD',
        name: { ar: 'رئيس قسم', en: 'Head of section' },
        jobGrade: 'G4',
        isDeleted: true,
        deletedAt: new Date(),
      },
    ]);
    const titled = await mkEmployee(branchBId);
    const retiredHolder = await mkEmployee(branchBId);
    const untitled = await mkEmployee(branchBId);
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(titled) },
      { $set: { 'employment.jobTitleId': current?._id } },
    );
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(retiredHolder) },
      { $set: { 'employment.jobTitleId': retired?._id } },
    );
    const titleOf = async (employeeId: string): Promise<StatusOfficerOfficerDto['jobTitle']> => {
      const res = await call('get', `/officers?search=${await codeOf(employeeId)}`, adminToken);
      expect(res.status).toBe(200);
      const rows = (res.body as { data: StatusOfficerOfficerDto[] }).data;
      const row = rows.find((officer) => officer.employeeId === employeeId);
      expect(row, employeeId).toBeDefined();
      return row?.jobTitle ?? null;
    };
    expect(await titleOf(titled)).toEqual({ ar: 'مشرف وردية', en: 'Shift supervisor' });
    // Retired from the catalogue since: still the title HR placed them in.
    expect(await titleOf(retiredHolder)).toEqual({ ar: 'رئيس قسم', en: 'Head of section' });
    // A title the catalogue does not hold is none on file.
    expect(await titleOf(untitled)).toBeNull();

    // A group's officers are named the same way.
    const created = await call('post', '/groups', adminToken).send(
      groupBody({ name: 'مسميات المسؤولين', officerEmployeeIds: [titled, untitled] }),
    );
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const dto = (created.body as { data: StatusOfficerGroupDto }).data;
    const titleIn = (group: StatusOfficerGroupDto, id: string) =>
      group.officers.find((officer) => officer.employeeId === id)?.jobTitle;
    expect(titleIn(dto, titled)).toEqual({ ar: 'مشرف وردية', en: 'Shift supervisor' });
    expect(titleIn(dto, untitled)).toBeNull();
    const read = (
      (await call('get', `/groups/${dto.id}`, adminToken)).body as { data: StatusOfficerGroupDto }
    ).data;
    expect(titleIn(read, titled)).toEqual({ ar: 'مشرف وردية', en: 'Shift supervisor' });
    expect((await call('delete', `/groups/${dto.id}`, adminToken)).status).toBe(204);
  });
});

describe('a group', () => {
  let groupId: string;
  let version: number;
  let latecomerUserId: string;
  let pendingUserId: string;

  it('previews and counts (filter ∪ include) − exclude, employed people only', async () => {
    const draft = {
      filter: { branchIds: [branchAId] },
      includeEmployeeIds: [employeeInB, exitedInA],
      excludeEmployeeIds: [employeesA[0]],
    };
    const preview = await call('post', '/groups/preview', adminToken).send(draft);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const result = (preview.body as { data: StatusOfficerGroupPreviewDto }).data;
    // Branch A's three employed, less the one excluded, plus the one named from branch B; the
    // person who left is named and still not a member.
    expect(result.memberCount).toBe(3);
    expect(result.sample.map((employee) => employee.id).sort()).toEqual(
      [employeesA[1], employeesA[2], employeeInB].sort(),
    );

    const created = await call('post', '/groups', adminToken).send(groupBody(draft));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const dto = (created.body as { data: StatusOfficerGroupDto }).data;
    expect(dto.memberCount).toBe(3);
    expect(dto.officers.map((officer) => officer.employeeId)).toEqual([officerEmployeeId]);
    expect(dto.officers[0]).toMatchObject({ hasActiveAccount: true, isServing: true });
    // An active group's save answers without the counts too: only the list pays for the range scan.
    expect(dto).toMatchObject({ unsettledDayCount: null, noWorkingHoursCount: null });
    groupId = dto.id;
    version = dto.version;
  });

  it('refuses a name another group has', async () => {
    const res = await call('post', '/groups', adminToken).send(groupBody({ name: 'فرع  أ' }));
    expect(res.status).toBe(400);
    expect(codesOf(res.body)).toContain('STATUS_OFFICER_GROUP_NAME_TAKEN');
  });

  it('refuses an officer who is not a serving employee', async () => {
    for (const officer of [exitedInA, new Types.ObjectId().toString()]) {
      const res = await call('post', '/groups', adminToken).send(
        groupBody({ name: 'ليس موظفاً', officerEmployeeIds: [officer] }),
      );
      expect(res.status).toBe(400);
      expect(codesOf(res.body)).toContain('STATUS_OFFICER_NOT_SERVING_EMPLOYEE');
    }
  });

  it('refuses, and does not offer, an employee who is suspended', async () => {
    // A suspension may keep the login (`disableLogin: false`): the account is active, the
    // employee is not serving, and E-4 says such a person settles nobody's days.
    const suspended = employeeOf(await mkUser('so-suspended@ecms.local', branchBId));
    const code = await codeOf(suspended);
    const offered = async (): Promise<string[]> => {
      const picker = await call('get', `/officers?search=${code}`, adminToken);
      expect(picker.status).toBe(200);
      return (picker.body as { data: StatusOfficerOfficerDto[] }).data.map((p) => p.employeeId);
    };
    expect(await offered()).toContain(suspended);
    await EmployeeModel.updateOne({ _id: suspended }, { $set: { status: 'suspended' } });

    const res = await call('post', '/groups', adminToken).send(
      groupBody({ name: 'موقوف', officerEmployeeIds: [suspended] }),
    );
    expect(res.status).toBe(400);
    expect(codesOf(res.body)).toContain('STATUS_OFFICER_NOT_SERVING_EMPLOYEE');

    expect(await offered()).not.toContain(suspended);
    // Left out by the query itself: the page's count does not hold them either, so a page of
    // suspended people never reaches the picker as a short or empty list.
    const page = await call('get', `/officers?search=${code}`, adminToken);
    expect((page.body as { meta: { totalItems: number } }).meta.totalItems).toBe(0);
  });

  it('refuses a caller adding themselves as an officer', async () => {
    const token = await login('so-hr-org@ecms.local');
    const created = await call('post', '/groups', token).send(
      groupBody({ name: 'مجموعتي', officerEmployeeIds: [officerEmployeeId, hrOrgEmployeeId] }),
    );
    expect(created.status).toBe(400);
    expect(codesOf(created.body)).toContain('STATUS_OFFICER_SELF_APPOINTMENT');

    const updated = await call('patch', `/groups/${groupId}`, token).send(
      groupBody({ officerEmployeeIds: [officerEmployeeId, hrOrgEmployeeId], version }),
    );
    expect(updated.status).toBe(400);
    expect(codesOf(updated.body)).toContain('STATUS_OFFICER_SELF_APPOINTMENT');
  });

  it('stays editable by an officer another holder named', async () => {
    const named = await call('patch', `/groups/${groupId}`, adminToken).send(
      groupBody({ officerEmployeeIds: [officerEmployeeId, hrOrgEmployeeId], version }),
    );
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    version = (named.body as { data: StatusOfficerGroupDto }).data.version;

    const renamed = await call(
      'patch',
      `/groups/${groupId}`,
      await login('so-hr-org@ecms.local'),
    ).send(
      groupBody({
        name: 'فرع أ — الوردية',
        officerEmployeeIds: [officerEmployeeId, hrOrgEmployeeId],
        version,
      }),
    );
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    const dto = (renamed.body as { data: StatusOfficerGroupDto }).data;
    expect(dto.name).toBe('فرع أ — الوردية');
    expect(dto.version).toBe(version + 1);
  });

  it('refuses an edit made from a version somebody else has since changed', async () => {
    const res = await call('patch', `/groups/${groupId}`, adminToken).send(
      groupBody({ name: 'قديم', version }),
    );
    expect(res.status).toBe(409);
  });

  it('hands the officer key to the people it names, and to nobody else', async () => {
    expect(await officerGrantHeldBy(officerId)).toBe(true);
    expect(await officerGrantHeldBy(hrOrgId)).toBe(true);
    // Refused above, so never named.
    expect(await officerGrantHeldBy(systemLoginId)).toBe(false);
  });

  it('names an employee with no account, who gets the key once a login is linked to them', async () => {
    const latecomer = await mkEmployee(branchBId);
    const current = (
      (await call('get', `/groups/${groupId}`, adminToken)).body as { data: StatusOfficerGroupDto }
    ).data;
    const named = await call('patch', `/groups/${groupId}`, adminToken).send(
      groupBody({
        name: current.name,
        officerEmployeeIds: [...current.officerEmployeeIds, latecomer],
        version: current.version,
      }),
    );
    expect(named.status, JSON.stringify(named.body)).toBe(200);
    const dto = (named.body as { data: StatusOfficerGroupDto }).data;
    expect(dto.officers.find((officer) => officer.employeeId === latecomer)).toMatchObject({
      hasActiveAccount: false,
      isServing: true,
    });

    latecomerUserId = await mkUser('so-latecomer@ecms.local');
    expect(await officerGrantHeldBy(latecomerUserId)).toBe(false);
    const hrCtx: AuthContext = {
      userId: adminId,
      sessionId: 'hr',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'ar',
      permissions: {},
      permissionVersion: 1,
      isPrivileged: true,
    };
    const everywhere = {
      scope: 'organization' as const,
      userId: adminId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };
    await employeeService.linkUser(hrCtx, latecomer, latecomerUserId, everywhere, everywhere);
    // The grant follows the link's event, delivered in-process a moment after it.
    for (let tries = 0; tries < 50 && !(await officerGrantHeldBy(latecomerUserId)); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await officerGrantHeldBy(latecomerUserId)).toBe(true);
    const again = (
      (await call('get', `/groups/${groupId}`, adminToken)).body as { data: StatusOfficerGroupDto }
    ).data;
    expect(again.officers.find((officer) => officer.employeeId === latecomer)).toMatchObject({
      hasActiveAccount: true,
    });

    // Unlinked again: the login acts for nobody, and the key goes with the event — not at the next
    // boot. The group still names the employee, for whichever login HR links next.
    await employeeService.unlinkUser(hrCtx, latecomer, everywhere, everywhere);
    for (let tries = 0; tries < 50 && (await officerGrantHeldBy(latecomerUserId)); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await officerGrantHeldBy(latecomerUserId)).toBe(false);
    const unlinked = (
      (await call('get', `/groups/${groupId}`, adminToken)).body as { data: StatusOfficerGroupDto }
    ).data;
    expect(unlinked.officers.find((officer) => officer.employeeId === latecomer)).toMatchObject({
      hasActiveAccount: false,
      isServing: true,
    });
  });

  it('names an employee with no account, who gets the key when the login HR creates is activated', async () => {
    // «لما الشخص يفعل حسابه أو يتم إنشاء حساب ليه»: HR creates the login (invited, a setup link),
    // and the person activates it themselves.
    const pending = await mkEmployee(branchBId);
    const current = (
      (await call('get', `/groups/${groupId}`, adminToken)).body as { data: StatusOfficerGroupDto }
    ).data;
    const named = await call('patch', `/groups/${groupId}`, adminToken).send(
      groupBody({
        name: current.name,
        officerEmployeeIds: [...current.officerEmployeeIds, pending],
        version: current.version,
      }),
    );
    expect(named.status, JSON.stringify(named.body)).toBe(200);

    // The fixture files employees under a department no org tree holds; a login placed there is
    // refused, so this one is filed straight under its branch.
    await EmployeeModel.updateOne({ _id: pending }, { $set: { departmentId: null } });
    const { ctx, everywhere } = hrAt();
    const { user, activationToken } = await employeeService.createLogin(
      ctx,
      pending,
      {
        email: 'so-pending@ecms.local',
        firstName: { ar: 'م', en: 'P' },
        lastName: { ar: 'م', en: 'P' },
        locale: 'ar',
      },
      everywhere,
    );
    pendingUserId = String(user._id);
    // Linked, not yet activated: nobody can sign in with it, and the key waits for it.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await officerGrantHeldBy(pendingUserId)).toBe(false);

    const activated = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: activationToken, password: PASSWORD });
    expect(activated.status, JSON.stringify(activated.body)).toBe(204);
    // The activation's own event gives it, with nobody saving the group again.
    expect(await settle(() => officerGrantHeldBy(pendingUserId))).toBe(true);
    const after = (
      (await call('get', `/groups/${groupId}`, adminToken)).body as { data: StatusOfficerGroupDto }
    ).data;
    expect(after.officers.find((officer) => officer.employeeId === pending)).toMatchObject({
      hasActiveAccount: true,
    });
  });

  it('counts, on the list only, an active group’s unsettled days and members with no working hours', async () => {
    // Branch B's default pattern switched off: a member filed there has no working hours today,
    // and no unsettled day either — nobody said when they were due.
    const pattern = HrAttendanceSettingKeys.DefaultPatternEnabled;
    const workingTimes = HrAttendanceSettingKeys.WorkingTimesEnabled;
    const ctx: AuthContext = {
      userId: new Types.ObjectId().toString(),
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
      key: pattern,
      scope: 'branch',
      scopeRef: branchBId,
      value: false,
    });
    const inactive = await call('post', '/groups', adminToken).send(
      groupBody({ name: 'متوقفة', isActive: false }),
    );
    expect(inactive.status, JSON.stringify(inactive.body)).toBe(201);
    const inactiveDto = (inactive.body as { data: StatusOfficerGroupDto }).data;
    try {
      // A single read and a save answer without the counts: they do not pay for a range scan.
      expect(inactiveDto).toMatchObject({ unsettledDayCount: null, noWorkingHoursCount: null });
      const one = await call('get', `/groups/${groupId}`, adminToken);
      expect(one.status).toBe(200);
      const current = (one.body as { data: StatusOfficerGroupDto }).data;
      expect(current).toMatchObject({ unsettledDayCount: null, noWorkingHoursCount: null });
      // The save puts back the draft the group was made with — the edits above sent no names —
      // so its members are two from branch A and the one named from branch B.
      const saved = await call('patch', `/groups/${groupId}`, adminToken).send(
        groupBody({
          name: current.name,
          officerEmployeeIds: current.officerEmployeeIds,
          includeEmployeeIds: [employeeInB],
          excludeEmployeeIds: [employeesA[0]],
          version: current.version,
        }),
      );
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect((saved.body as { data: StatusOfficerGroupDto }).data).toMatchObject({
        memberCount: 3,
        unsettledDayCount: null,
        noWorkingHoursCount: null,
      });

      // The listing range up to yesterday: today's hours may not be over.
      const today = cairoToday();
      const from = listingFromOf(today);
      const calendarRes = await request(app)
        .get(`/api/v1/hr/work-calendar?from=${dateOnlyIso(from)}&to=${dateOnlyIso(today)}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(calendarRes.status).toBe(200);
      const calendar = calendarRes.body.data as WorkCalendarDto;
      const holidays = new Set(calendar.holidays.map((holiday) => holiday.date.slice(0, 10)));
      let workdays = 0;
      for (let day = from; day < today; day = addDays(day, 1)) {
        const off =
          calendar.weekendDays.includes(isoWeekday(day)) || holidays.has(dateOnlyIso(day));
        if (!off) workdays += 1;
      }

      const listed = async (): Promise<Map<string, StatusOfficerGroupDto>> => {
        const list = await call('get', '/groups', adminToken);
        expect(list.status).toBe(200);
        return new Map(
          (list.body as { data: StatusOfficerGroupDto[] }).data.map((group) => [group.id, group]),
        );
      };
      // Working times off, as they ship: all three owe a scan every workday, whatever hours their
      // branch has, and nobody is without hours to work by.
      expect((await listed()).get(groupId)).toMatchObject({
        memberCount: 3,
        unsettledDayCount: 3 * workdays,
        noWorkingHoursCount: 0,
      });
      await settingsService.set(ctx, { key: workingTimes, scope: 'organization', value: true });
      const byId = await listed();
      // Branch A's two were due every workday, and nobody punched or decided anything.
      expect(byId.get(groupId)).toMatchObject({
        memberCount: 3,
        unsettledDayCount: 2 * workdays,
        noWorkingHoursCount: 1,
      });
      expect(byId.get(inactiveDto.id)).toMatchObject({
        unsettledDayCount: null,
        noWorkingHoursCount: null,
      });
    } finally {
      for (const key of [pattern, workingTimes]) {
        await SettingValueModel.deleteMany({ key }).exec();
        await getCache().delByPrefix(`settings:${key}:`);
      }
      expect((await call('delete', `/groups/${inactiveDto.id}`, adminToken)).status).toBe(204);
    }
  });

  it('is gone once deleted', async () => {
    expect((await call('delete', `/groups/${groupId}`, adminToken)).status).toBe(204);
    expect((await call('get', `/groups/${groupId}`, adminToken)).status).toBe(404);
    const list = await call('get', '/groups', adminToken);
    expect((list.body as { data: StatusOfficerGroupDto[] }).data).toEqual([]);
  });

  it('takes the officer key back from everybody it named', async () => {
    expect(await officerGrantHeldBy(officerId)).toBe(false);
    expect(await officerGrantHeldBy(hrOrgId)).toBe(false);
    expect(await officerGrantHeldBy(latecomerUserId)).toBe(false);
    expect(await officerGrantHeldBy(pendingUserId)).toBe(false);
  });
});

describe('a group’s names, each with the job title on file', () => {
  const DRIVER = { ar: 'سائق', en: 'Driver' };
  const CLERK = { ar: 'كاتب', en: 'Clerk' };
  const SUPERVISOR = { ar: 'مشرف مبيعات', en: 'Sales supervisor' };
  let officer: string; // an employee with no login: naming them hands nobody the key
  let titled: string;
  let retiredHolder: string; // their title retired from the catalogue since
  let untitled: string;
  let titledManager: string; // a login, linked to an employee file holding a title
  let untitledManager: string; // …linked to one holding none
  let goneManager: string; // …linked to an employee record removed since

  beforeAll(async () => {
    const driver = await mkJobTitle(DRIVER);
    const clerk = await mkJobTitle(CLERK, { retired: true });
    const supervisor = await mkJobTitle(SUPERVISOR);
    officer = await mkEmployee(branchBId);
    titled = await mkEmployee(branchBId);
    retiredHolder = await mkEmployee(branchBId);
    untitled = await mkEmployee(branchBId);
    await holdTitle(titled, driver);
    await holdTitle(retiredHolder, clerk);
    titledManager = await mkUser('so-group-mgr-titled@ecms.local', branchBId);
    untitledManager = await mkUser('so-group-mgr-untitled@ecms.local', branchBId);
    goneManager = await mkUser('so-group-mgr-gone@ecms.local', branchBId);
    await holdTitle(employeeOf(titledManager), supervisor);
    await holdTitle(employeeOf(goneManager), supervisor);
    await EmployeeModel.deleteOne({ _id: new Types.ObjectId(employeeOf(goneManager)) }).exec();
  });

  it('previews its sample with each employee’s job title', async () => {
    const preview = await call('post', '/groups/preview', adminToken).send({
      filter: {},
      includeEmployeeIds: [titled, retiredHolder, untitled],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const { sample } = (preview.body as { data: StatusOfficerGroupPreviewDto }).data;
    const titleIn = (id: string) => sample.find((employee) => employee.id === id)?.jobTitle;
    expect(sample.map((employee) => employee.id).sort()).toEqual(
      [titled, retiredHolder, untitled].sort(),
    );
    expect(titleIn(titled)).toEqual(DRIVER);
    expect(titleIn(retiredHolder)).toEqual(CLERK);
    expect(titleIn(untitled)).toBeNull();
  });

  it('names its included and excluded employees and its managers with their job titles', async () => {
    const created = await call('post', '/groups', adminToken).send(
      groupBody({
        name: 'مسميات المجموعة',
        officerEmployeeIds: [officer],
        filter: { managerIds: [titledManager, untitledManager, goneManager, systemLoginId] },
        includeEmployeeIds: [titled, untitled],
        excludeEmployeeIds: [retiredHolder],
      }),
    );
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const saved = (created.body as { data: StatusOfficerGroupDto }).data;
    try {
      const read = await call('get', `/groups/${saved.id}`, adminToken);
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      // The save's answer and a later read name everybody alike.
      for (const group of [saved, (read.body as { data: StatusOfficerGroupDto }).data]) {
        const included = (id: string) =>
          group.includeEmployees.find((employee) => employee.id === id);
        expect(included(titled)?.jobTitle).toEqual(DRIVER);
        expect(included(untitled)).toBeDefined();
        expect(included(untitled)?.jobTitle).toBeNull();
        expect(group.excludeEmployees).toEqual([
          expect.objectContaining({ id: retiredHolder, jobTitle: CLERK }),
        ]);

        const manager = (id: string) => group.managers.find((person) => person.userId === id);
        expect(manager(titledManager)?.jobTitle).toEqual(SUPERVISOR);
        // A file with no title, a record removed since and a login of nobody's: no title, and
        // still listed so HR can see them — read from the login itself, its name and its state,
        // not the stand-in the group writes for a login deleted since (its id as its name).
        for (const id of [untitledManager, goneManager, systemLoginId]) {
          expect(manager(id), id).toMatchObject({
            name: { ar: 'م م', en: 'T T' },
            isActive: true,
            jobTitle: null,
          });
        }
      }
    } finally {
      expect((await call('delete', `/groups/${saved.id}`, adminToken)).status).toBe(204);
    }
  });
});

describe('a group saved when officers were logins', () => {
  it('is moved to the employees those logins belong to, and the old index goes', async () => {
    const created = await call('post', '/groups', adminToken).send(groupBody({ name: 'قديمة' }));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = (created.body as { data: StatusOfficerGroupDto }).data.id;
    const _id = new Types.ObjectId(id);
    // As the group was stored before: logins, one of them nobody's employee.
    await StatusOfficerGroupModel.collection.updateOne(
      { _id },
      {
        $set: {
          officerUserIds: [new Types.ObjectId(officerId), new Types.ObjectId(systemLoginId)],
        },
        $unset: { officerEmployeeIds: '' },
      },
    );
    await StatusOfficerGroupModel.collection.createIndex(
      { officerUserIds: 1, isActive: 1, isDeleted: 1 },
      { name: 'ix_officer_active' },
    );

    // Not moved yet (a boot that failed part-way, or the previous deployment writing while this one
    // boots): the list still answers, the group naming no officer until it is moved.
    const before = await call('get', '/groups', adminToken);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    const listed = (before.body as { data: StatusOfficerGroupDto[] }).data.find((g) => g.id === id);
    expect(listed?.officers).toEqual([]);

    // A move that fails part-way says so, and the seed leaves the grants alone that boot.
    const failing = vi
      .spyOn(StatusOfficerGroupModel.collection, 'updateOne')
      .mockRejectedValueOnce(new Error('not primary'));
    try {
      expect(await migrateStatusOfficersToEmployees()).toBe(false);
    } finally {
      failing.mockRestore();
    }
    expect(await migrateStatusOfficersToEmployees()).toBe(true);
    expect(await migrateStatusOfficersToEmployees()).toBe(true); // idempotent

    const row = await StatusOfficerGroupModel.collection.findOne({ _id });
    expect(row).not.toBeNull();
    expect(row).not.toHaveProperty('officerUserIds');
    expect((row?.officerEmployeeIds as Types.ObjectId[]).map(String)).toEqual([officerEmployeeId]);
    const indexes = await StatusOfficerGroupModel.collection.indexes();
    expect(indexes.map((index) => index.name)).not.toContain('ix_officer_active');

    const read = await call('get', `/groups/${id}`, adminToken);
    expect((read.body as { data: StatusOfficerGroupDto }).data.officerEmployeeIds).toEqual([
      officerEmployeeId,
    ]);
    expect((await call('delete', `/groups/${id}`, adminToken)).status).toBe(204);
  });
});
