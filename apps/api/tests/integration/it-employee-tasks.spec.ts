// «مهمات الموظفين» (FR-23) over real HTTP with real RBAC — docs/12-planning/it-employee-tasks-design.md
// §11, "The integration spec".
//
// What a mocked spec cannot see: the read rule's union of `own`, the view key's scope and the
// assign key's scope over the assignees' placements; coverage and the stand-in rule against real
// grants on real org paths (branches, departments and sections created through the organization
// routes); the six-step assignee classification over the user service, the directory's IT staff
// (§13.1) and RBAC; the retries, the conditional comment update and the conditional image `$push`
// against a real replica set; the Files category, the authorizer on the platform's own file routes;
// a person's photo read from HR through the directory seam (§13.2); the notices as rows; and the
// events in the outbox.
//
// Every person here is invented. Employee logins are linked to an HR employee record filed where the
// login is placed (written straight to the collection, as the security specs file theirs), and hold
// Employee Self-Service at `own`, as HR gives it; the page's key is the module's own role, given by its
// own run (§15), as after each event that asks for one. The fixture's three departments are the ones
// chosen in «إدارات الفنيين» (`it.technicianDepartmentIds`), so their people are IT staff (§13.1);
// a fourth, A3, is not chosen.
import { randomUUID } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  ItEmployeeTaskEvents,
  ItEmployeeTaskTemplates,
  ItSettingKeys,
  SettingKeys,
  platformPermissions,
  type ApiErrorDetail,
  type DataScope,
  type ItEmployeeTaskBoardDto,
  type ItEmployeeTaskDto,
  type ItEmployeeTaskPeoplePageDto,
  type ItEmployeeTaskPersonDto,
  type ItEmployeeTaskReportableStep,
  type ItEmployeeTaskThreadEntryDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { itPermissions } from '../../src/modules/it/it.module';
import {
  EMPLOYEE_TASK_MEMBER_ROLE,
  ItEmployeeTaskEventModel,
  ItEmployeeTaskModel,
  itEmployeeTaskEventRepository,
  itEmployeeTaskRepository,
  seedItEmployeeTasks,
  syncEmployeeTaskGrants,
} from '../../src/modules/it/employee-tasks';
import { ItSoftwareProductModel } from '../../src/modules/it/software/product.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { employeeService } from '../../src/modules/hr/employee-management/employees';
import { FileModel } from '../../src/platform/files/file.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { OutboxModel } from '../../src/platform/kernel/outbox.model';
import { rbacService } from '../../src/platform/rbac';
import { roleAssignmentRepository, roleRepository } from '../../src/platform/rbac/rbac.repository';
import { DelegatedGrantModel } from '../../src/platform/rbac/delegation.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const PATH = '/api/v1/it/employee-tasks';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-it-employee-tasks-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorCode = (res: request.Response): string =>
  (res.body as { error?: { code?: string } }).error?.code ?? '';
const answer = (res: request.Response): string => `${res.status} ${JSON.stringify(res.body)}`;

/** One person of the fixture: their account id and their bearer token (when they act). */
interface Person {
  id: string;
  token: string;
  code: string;
  name: { ar: string; en: string };
}

// ── The organization ────────────────────────────────────────────────────────────────────────

let adminId: string;
let adminToken: string;
let branchA: string;
let branchB: string;
let deptA1: string; // the section head's department, two sections
let deptA2: string;
let deptB1: string;
let deptA3: string; // not one of «إدارات الفنيين»: its people are not IT staff
let sectionX: string; // in A1
let sectionY: string; // in A1

// ── The people ──────────────────────────────────────────────────────────────────────────────

/** Section head of X: assign at `section`. */
let secHead: Person;
/** Department manager of A1: assign at `department`. */
let deptMgr: Person;
/** Branch manager of A: assign at `branch`. */
let branchMgr: Person;
/** A view-only reader across branch A. */
let viewer: Person;
/** Employees in section X, section Y, department A2 and branch B. */
let empX1: Person;
let empX2: Person;
let empX3: Person;
let empY: Person;
let empA2: Person;
let empB: Person;
/** A department manager in branch B — holds the assign key, reaches none of branch A. */
let outsider: Person;
/** Holds assign at `own`: covers nobody. */
let ownAssigner: Person;
/** An employee login `ownAssigner` created — what `own` over users would read (§12, round 2). */
let ownMade: string;
/** In section X but not assignable: suspended, not an employee login, confined to HR. */
let suspendedX: string;
let systemX: string;
let confinedX: string;
/** Organization-wide assigner of the 501-task board, and that board's one assignee. */
let bulkCreator: Person;
let bulkAssignee: string;

let essRoleId: string;
let programId: string;
let retiredProgramId: string;

type Name = { first: { ar: string; en: string }; last: { ar: string; en: string } };

/** Where HR files a login's employee record, when not where the login is placed (§13.1). */
interface HrFile {
  departmentId?: string;
  status?: 'active' | 'exited';
}

let hrSeq = 0;

/**
 * The HR employee record behind an employee login: filed in the login's branch and department (a
 * department nobody chose when the login has none), or where `hr` says; employed unless `hr` says
 * the person left.
 */
const hrEmployee = async (
  userId: string,
  code: string,
  name: Name,
  placement: { branchId: string | null; departmentId: string | null },
  hr: HrFile = {},
): Promise<Types.ObjectId> => {
  hrSeq += 1;
  const hiredAt = new Date('2024-01-01T00:00:00.000Z');
  const exitedAt = new Date('2026-06-30T00:00:00.000Z');
  const branchId = new Types.ObjectId(placement.branchId ?? undefined);
  const departmentId = new Types.ObjectId(hr.departmentId ?? placement.departmentId ?? undefined);
  const exited = hr.status === 'exited';
  const fullNameAr = `${name.first.ar} ${name.last.ar}`;
  const [doc] = await EmployeeModel.create([
    {
      employeeNumber: String(9000 + hrSeq),
      code,
      status: hr.status ?? 'active',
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
        branchId,
        startDate: hiredAt,
        salary: null,
        employmentType: 'fullTime',
        probationMonths: 3,
      },
      officer: null,
      branchId,
      departmentId,
      sectionId: null,
      userId: new Types.ObjectId(userId),
      exit: exited
        ? { type: 'resignation', reason: null, effectiveDate: exitedAt, eligibleForRehire: true }
        : null,
      hiredAt,
      employmentPeriods: [
        {
          hiredAt,
          exitedAt: exited ? exitedAt : null,
          exitType: exited ? 'resignation' : null,
        },
      ],
    },
  ]);
  return (doc as { _id: Types.ObjectId })._id;
};

const mkUser = async (
  email: string,
  options: {
    username: string;
    name: Name;
    branchId: string | null;
    departmentId?: string | null;
    sectionId?: string | null;
    locale?: 'ar' | 'en';
    employee?: boolean;
    hr?: HrFile;
    createdBy?: string;
  },
): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      username: options.username,
      firstName: options.name.first,
      lastName: options.name.last,
      locale: options.locale ?? 'ar',
      organization: {
        branchId: options.branchId,
        departmentId: options.departmentId ?? null,
        sectionId: options.sectionId ?? null,
        jobTitleId: null,
      },
    },
    options.createdBy ?? null,
  );
  const id = String(user._id);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  if (options.employee !== false) {
    // An employee login: linked to its HR employee record, both ways, as HR links them.
    const employeeId = await hrEmployee(
      id,
      options.username,
      options.name,
      { branchId: options.branchId, departmentId: options.departmentId ?? null },
      options.hr,
    );
    await UserModel.updateOne({ _id: user._id }, { $set: { employeeId } });
  }
  return id;
};

/** The HR employee record behind a login. */
const employeeOf = async (userId: string): Promise<string> =>
  String((await UserModel.findById(userId).lean().exec())?.employeeId);

/** «إدارات الفنيين» (`it.technicianDepartmentIds`), as an administrator chooses them. */
const chooseItDepartments = (departmentIds: string[]): Promise<void> =>
  settingsService.set(
    {
      userId: adminId,
      sessionId: 'seed',
      branchId: null,
      departmentId: null,
      sectionId: null,
      locale: 'en',
      permissions: { 'setting.edit': 'organization' },
      permissionVersion: 1,
      isPrivileged: true,
    },
    { key: ItSettingKeys.TechnicianDepartmentIds, scope: 'organization', value: departmentIds },
  );

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, answer(res)).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

let assignerRoleId: string;
let viewerRoleId: string;
let fileKeysRoleId: string;

/** An employee login holding self-service at `own`, plus any roles given; in line, and logged in. */
const person = async (
  handle: string,
  options: {
    first: { ar: string; en: string };
    last: { ar: string; en: string };
    branchId: string | null;
    departmentId?: string | null;
    sectionId?: string | null;
    locale?: 'ar' | 'en';
    assign?: DataScope;
    view?: DataScope;
    fileKeys?: boolean;
    hr?: HrFile;
  },
): Promise<Person> => {
  const email = `et-${handle}@ecms.local`;
  const code = `e-${handle}`;
  const id = await mkUser(email, {
    username: code,
    name: { first: options.first, last: options.last },
    branchId: options.branchId,
    departmentId: options.departmentId ?? null,
    sectionId: options.sectionId ?? null,
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...(options.hr === undefined ? {} : { hr: options.hr }),
  });
  await rbacService.ensureAssignment(id, essRoleId, 'own');
  if (options.assign !== undefined) {
    await rbacService.ensureAssignment(id, assignerRoleId, options.assign);
  }
  if (options.view !== undefined) {
    await rbacService.ensureAssignment(id, viewerRoleId, options.view);
  }
  if (options.fileKeys === true) {
    await rbacService.ensureAssignment(id, fileKeysRoleId, 'organization');
  }
  await syncEmployeeTaskGrants();
  return {
    id,
    token: await login(email),
    code,
    name: {
      ar: `${options.first.ar} ${options.last.ar}`,
      en: `${options.first.en} ${options.last.en}`,
    },
  };
};

// ── The calls ───────────────────────────────────────────────────────────────────────────────

const as = (token: string) => ({
  get: (path: string) => request(app).get(`${PATH}${path}`).set('Authorization', `Bearer ${token}`),
  post: (path: string, body: object = {}) =>
    request(app).post(`${PATH}${path}`).set('Authorization', `Bearer ${token}`).send(body),
  patch: (path: string, body: object) =>
    request(app).patch(`${PATH}${path}`).set('Authorization', `Bearer ${token}`).send(body),
  del: (path: string) =>
    request(app).delete(`${PATH}${path}`).set('Authorization', `Bearer ${token}`),
});

const create = (token: string, body: Record<string, unknown>) =>
  as(token).post('', {
    clientRequestId: randomUUID(),
    title: 'تحديث برنامج الحسابات',
    description: 'تثبيت الإصدار الجديد على أجهزة القسم',
    programId: null,
    dueDate: null,
    ...body,
  });

/** A task `who` gives to `assignees`, answered 201. */
const given = async (
  who: Person,
  assignees: readonly (Person | string)[],
  extra: Record<string, unknown> = {},
): Promise<ItEmployeeTaskDto> => {
  const res = await create(who.token, {
    assigneeUserIds: assignees.map((a) => (typeof a === 'string' ? a : a.id)),
    ...extra,
  });
  expect(res.status, answer(res)).toBe(201);
  return data<ItEmployeeTaskDto>(res);
};

const step = (who: Person, id: string, to: ItEmployeeTaskReportableStep, note?: string) =>
  as(who.token).post(`/${id}/step`, { step: to, ...(note === undefined ? {} : { note }) });

/** Every one of `people` reports `finished`, answered 200 each; the task as the last one left it. */
const finishAll = async (id: string, people: readonly Person[]): Promise<ItEmployeeTaskDto> => {
  let last: ItEmployeeTaskDto | undefined;
  for (const who of people) {
    const res = await step(who, id, 'finished');
    expect(res.status, answer(res)).toBe(200);
    last = data<ItEmployeeTaskDto>(res);
  }
  return last as ItEmployeeTaskDto;
};

const read = async (who: Person, id: string): Promise<ItEmployeeTaskDto> => {
  const res = await as(who.token).get(`/${id}`);
  expect(res.status, answer(res)).toBe(200);
  return data<ItEmployeeTaskDto>(res);
};

const board = async (who: Person, query = ''): Promise<ItEmployeeTaskBoardDto> => {
  const res = await as(who.token).get(query === '' ? '' : `?${query}`);
  expect(res.status, answer(res)).toBe(200);
  return data<ItEmployeeTaskBoardDto>(res);
};

const thread = async (who: Person, id: string): Promise<ItEmployeeTaskThreadEntryDto[]> => {
  const res = await as(who.token).get(`/${id}/thread?pageSize=100`);
  expect(res.status, answer(res)).toBe(200);
  return data<ItEmployeeTaskThreadEntryDto[]>(res);
};

const comment = (who: Person, id: string, body: string, clientRequestId = randomUUID()) =>
  as(who.token).post(`/${id}/comments`, { clientRequestId, body });

// A real 1×1 PNG — the server never decodes an image, but a real one keeps the test honest.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const upload = (
  who: Person,
  id: string,
  options: {
    commentId?: string;
    clientFileId?: string;
    file?: { buffer: Buffer; filename: string; contentType: string };
  } = {},
) => {
  let req = request(app)
    .post(`${PATH}/${id}/images`)
    .set('Authorization', `Bearer ${who.token}`)
    .field('clientFileId', options.clientFileId ?? randomUUID());
  if (options.commentId !== undefined) req = req.field('commentId', options.commentId);
  const file = options.file ?? { buffer: PNG, filename: 'screen.png', contentType: 'image/png' };
  return req.attach('file', file.buffer, {
    filename: file.filename,
    contentType: file.contentType,
  });
};

/** The live files stored against one task. */
const liveFiles = (taskId: string): Promise<number> =>
  FileModel.countDocuments({
    'entityRef.moduleId': 'it',
    'entityRef.entityType': 'employeeTask',
    'entityRef.entityId': taskId,
    isDeleted: false,
  }).exec();

/** The notices of one template about one task, to one person. */
const told = (template: string, taskId: string, userId: string): Promise<number> =>
  NotificationModel.countDocuments({
    templateKey: template,
    'entityRef.entityId': taskId,
    recipientUserId: new Types.ObjectId(userId),
  }).exec();

/** Everybody one template told about one task. */
const recipients = async (template: string, taskId: string): Promise<string[]> =>
  (
    await NotificationModel.find({ templateKey: template, 'entityRef.entityId': taskId })
      .lean()
      .exec()
  )
    .map((notice) => String(notice.recipientUserId))
    .sort();

const outbox = (eventName: string, taskId: string) =>
  OutboxModel.find({ eventName, 'payload.taskId': taskId }).lean().exec();

const ids = (...people: Person[]): string[] => people.map((who) => who.id).sort();

const minutesAgo = (minutes: number): Date => new Date(Date.now() - minutes * 60_000);

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...itPermissions].map((p) => p.key),
  );
  adminId = await mkUser('et-admin@ecms.local', {
    username: 'et-admin',
    name: { first: { ar: 'مدير', en: 'Admin' }, last: { ar: 'النظام', en: 'User' } },
    branchId: null,
    employee: false,
  });
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  const settingsCtx: AuthContext = {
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
  await settingsService.set(settingsCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('et-admin@ecms.local');

  const org = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(app)
      .post(`/api/v1/platform${path}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(res.status, `${path}: ${answer(res)}`).toBe(201);
    return data<{ id: string }>(res).id;
  };
  branchA = await org('/branches', { code: 'ET-A', name: { ar: 'فرع الشروق', en: 'Shorouk' } });
  branchB = await org('/branches', { code: 'ET-B', name: { ar: 'فرع العبور', en: 'Obour' } });
  deptA1 = await org('/departments', {
    code: 'ET-A1',
    branchId: branchA,
    name: { ar: 'الحسابات', en: 'Accounts' },
  });
  deptA2 = await org('/departments', {
    code: 'ET-A2',
    branchId: branchA,
    name: { ar: 'المخازن', en: 'Stores' },
  });
  deptB1 = await org('/departments', {
    code: 'ET-B1',
    branchId: branchB,
    name: { ar: 'الحسابات', en: 'Accounts' },
  });
  sectionX = await org('/sections', {
    code: 'ET-X',
    departmentId: deptA1,
    name: { ar: 'الخزينة', en: 'Treasury' },
  });
  sectionY = await org('/sections', {
    code: 'ET-Y',
    departmentId: deptA1,
    name: { ar: 'المراجعة', en: 'Audit' },
  });
  deptA3 = await org('/departments', {
    code: 'ET-A3',
    branchId: branchA,
    name: { ar: 'الأمن', en: 'Security' },
  });
  // Only IT staff are given tasks (§13.1): the fixture's people work in these three.
  await chooseItDepartments([deptA1, deptA2, deptB1]);

  // Self-service, as HR's seed built it: with no key of IT's.
  const ess = await roleRepository.findByKey('employee-self-service');
  expect(ess, 'the HR seed should have created Employee Self-Service').not.toBeNull();
  essRoleId = String(ess?._id);
  // The assign key alone, as an administrator would build the role; the scope rides each grant.
  assignerRoleId = String(
    (
      await rbacService.createRole(
        {
          name: { en: 'Task assigner', ar: 'مسند المهام' },
          permissionKeys: ['itEmployeeTask.assign'],
        },
        adminId,
      )
    )._id,
  );
  viewerRoleId = String(
    (
      await rbacService.createRole(
        {
          name: { en: 'Task viewer', ar: 'مطالع المهام' },
          permissionKeys: ['itEmployeeTask.view'],
        },
        adminId,
      )
    )._id,
  );
  // The platform's own file keys — an administrator's, never self-service's.
  fileKeysRoleId = String(
    (
      await rbacService.createRole(
        {
          name: { en: 'File keys', ar: 'مفاتيح الملفات' },
          permissionKeys: ['file.view', 'file.delete'],
        },
        adminId,
      )
    )._id,
  );

  const inX = { branchId: branchA, departmentId: deptA1, sectionId: sectionX };
  secHead = await person('sechead', {
    first: { ar: 'سامي', en: 'Sami' },
    last: { ar: 'فؤاد', en: 'Fouad' },
    ...inX,
    assign: 'section',
  });
  deptMgr = await person('deptmgr', {
    first: { ar: 'نادية', en: 'Nadia' },
    last: { ar: 'رمزي', en: 'Ramzy' },
    branchId: branchA,
    departmentId: deptA1,
    assign: 'department',
    locale: 'en',
  });
  branchMgr = await person('branchmgr', {
    first: { ar: 'كريم', en: 'Karim' },
    last: { ar: 'زهران', en: 'Zahran' },
    branchId: branchA,
    assign: 'branch',
  });
  viewer = await person('viewer', {
    first: { ar: 'هالة', en: 'Hala' },
    last: { ar: 'شاكر', en: 'Shaker' },
    branchId: branchA,
    departmentId: deptA2,
    view: 'branch',
    fileKeys: true,
  });
  empX1 = await person('x1', {
    first: { ar: 'عمر', en: 'Omar' },
    last: { ar: 'نصار', en: 'Nassar' },
    ...inX,
  });
  empX2 = await person('x2', {
    first: { ar: 'ليلى', en: 'Laila' },
    last: { ar: 'منصور', en: 'Mansour' },
    ...inX,
    locale: 'en',
    fileKeys: true,
  });
  empX3 = await person('x3', {
    first: { ar: 'يوسف', en: 'Youssef' },
    last: { ar: 'عزمي', en: 'Azmy' },
    ...inX,
  });
  empY = await person('y', {
    first: { ar: 'منى', en: 'Mona' },
    last: { ar: 'سليم', en: 'Selim' },
    branchId: branchA,
    departmentId: deptA1,
    sectionId: sectionY,
  });
  empA2 = await person('a2', {
    first: { ar: 'طارق', en: 'Tarek' },
    last: { ar: 'بدوي', en: 'Badawy' },
    branchId: branchA,
    departmentId: deptA2,
  });
  empB = await person('b', {
    first: { ar: 'رنا', en: 'Rana' },
    last: { ar: 'فهمي', en: 'Fahmy' },
    branchId: branchB,
    departmentId: deptB1,
    fileKeys: true,
  });
  outsider = await person('outsider', {
    first: { ar: 'مجدي', en: 'Magdy' },
    last: { ar: 'عطية', en: 'Attia' },
    branchId: branchB,
    departmentId: deptB1,
    assign: 'department',
  });
  ownAssigner = await person('own', {
    first: { ar: 'سعاد', en: 'Soad' },
    last: { ar: 'حلمي', en: 'Helmy' },
    ...inX,
    assign: 'own',
  });
  // …who created an employee login, placed where no other holder's picker is checked exactly.
  ownMade = await mkUser('et-own-made@ecms.local', {
    username: 'e-own-made',
    name: { first: { ar: 'شادي', en: 'Shady' }, last: { ar: 'مراد', en: 'Morad' } },
    branchId: branchB,
    departmentId: deptB1,
    createdBy: ownAssigner.id,
  });
  await rbacService.ensureAssignment(ownMade, essRoleId, 'own');

  // In section X, and not assignable — each for its own reason.
  suspendedX = await mkUser('et-suspended@ecms.local', {
    username: 'e-suspended',
    name: { first: { ar: 'حسن', en: 'Hassan' }, last: { ar: 'غالي', en: 'Ghaly' } },
    ...inX,
  });
  await rbacService.ensureAssignment(suspendedX, essRoleId, 'own');
  await UserModel.updateOne({ _id: suspendedX }, { $set: { status: 'suspended' } });
  systemX = await mkUser('et-system@ecms.local', {
    username: 'e-system',
    name: { first: { ar: 'حساب', en: 'Service' }, last: { ar: 'خدمة', en: 'Account' } },
    ...inX,
    employee: false,
  });
  // Confined to HR: the HR-only copy of self-service keeps HR's keys and drops IT's.
  const hrOnly = await rbacService.createRole(
    {
      name: { en: 'HR self-service (confined)', ar: 'الخدمة الذاتية (موارد بشرية فقط)' },
      permissionKeys: [
        'leave.view',
        'leave.request',
        'attendance.view',
        'attendance.requestRegularization',
        'employeeLoan.create',
      ],
    },
    adminId,
  );
  confinedX = await mkUser('et-confined@ecms.local', {
    username: 'e-confined',
    name: { first: { ar: 'وفاء', en: 'Wafaa' }, last: { ar: 'عادل', en: 'Adel' } },
    ...inX,
  });
  await rbacService.ensureAssignment(confinedX, String(hrOnly._id), 'own');
  // A run after it: an account without self-service is not given the page (§15).
  await syncEmployeeTaskGrants();

  bulkCreator = await person('bulk', {
    first: { ar: 'جمال', en: 'Gamal' },
    last: { ar: 'سعد', en: 'Saad' },
    branchId: branchB,
    assign: 'organization',
  });
  bulkAssignee = await mkUser('et-bulk-x@ecms.local', {
    username: 'e-bulk-x',
    name: { first: { ar: 'إيمان', en: 'Iman' }, last: { ar: 'خليل', en: 'Khalil' } },
    branchId: branchB,
    departmentId: deptB1,
  });

  programId = String(
    (await ItSoftwareProductModel.create({ name: 'برنامج الحسابات العامة', publisher: 'ECMS' }))
      ._id,
  );
  retiredProgramId = String(
    (await ItSoftwareProductModel.create({ name: 'Legacy Ledger', publisher: null, active: false }))
      ._id,
  );
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

// ── Scope ───────────────────────────────────────────────────────────────────────────────────

describe('scope (design §5.1, §5.2)', () => {
  it('a section head creates for their section → 201', async () => {
    const res = await create(secHead.token, { assigneeUserIds: [empX1.id, empX2.id] });
    expect(res.status, answer(res)).toBe(201);
    const task = data<ItEmployeeTaskDto>(res);
    expect(task.code).toMatch(/^TSK-\d{5,}$/);
    expect(task.status).toBe('new');
    expect(task.creatorScope).toBe('section');
    expect(task.createdBy).toEqual({ userId: secHead.id, name: secHead.name });
    expect(task.assignees.map((a) => [a.userId, a.step, a.code, a.loginActive])).toEqual([
      [empX1.id, 'pending', empX1.code, true],
      [empX2.id, 'pending', empX2.code, true],
    ]);
  });

  it('a section head naming someone in another section → 403 OUT_OF_SCOPE', async () => {
    const res = await create(secHead.token, { assigneeUserIds: [empX1.id, empY.id] });
    expect(res.status, answer(res)).toBe(403);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_OUT_OF_SCOPE);
  });

  it('the department manager reads a section head’s task, and confirms it once everyone finished', async () => {
    const task = await given(secHead, [empX1, empX2]);
    expect((await read(deptMgr, task.id)).abilities.manage).toBe(true);
    await finishAll(task.id, [empX1, empX2]);
    const res = await as(deptMgr.token).post(`/${task.id}/confirm`, { note: 'تمت المراجعة' });
    expect(res.status, answer(res)).toBe(200);
    expect(data<ItEmployeeTaskDto>(res)).toMatchObject({
      status: 'confirmed',
      confirmed: { by: deptMgr.id, name: deptMgr.name, note: 'تمت المراجعة' },
    });
  });

  it('a section head confirming a task their department manager gave → 403 NOT_MANAGER', async () => {
    const task = await given(deptMgr, [empX1]);
    await finishAll(task.id, [empX1]);
    // The section head reads it — its assignee is in their section — but does not manage it.
    expect((await read(secHead, task.id)).abilities.manage).toBe(false);
    const res = await as(secHead.token).post(`/${task.id}/confirm`, {});
    expect(res.status, answer(res)).toBe(403);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_MANAGER);
  });

  it('a branch holder reads every task with an assignee in the branch, and manages a section head’s', async () => {
    const mine = await given(secHead, [empX3]);
    const other = await given(deptMgr, [empY]);
    const cards = (await board(branchMgr)).cards.map((card) => card.id);
    expect(cards).toEqual(expect.arrayContaining([mine.id, other.id]));
    const res = await as(branchMgr.token).post(`/${mine.id}/cancel`, { note: 'أُلغيت للتجربة' });
    expect(res.status, answer(res)).toBe(200);
    expect(data<ItEmployeeTaskDto>(res).status).toBe('cancelled');
  });

  it('a branch view-only reader reads it, and commenting → 403 NOT_PARTICIPANT', async () => {
    const task = await given(secHead, [empX1]);
    const seen = await read(viewer, task.id);
    expect(seen.abilities).toEqual({
      report: false,
      manage: false,
      comment: false,
      confirm: false,
      addPostImages: false,
    });
    const res = await comment(viewer, task.id, 'ملاحظة من خارج المهمة');
    expect(res.status, answer(res)).toBe(403);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_PARTICIPANT);
  });

  it('an employee’s board holds only their own tasks', async () => {
    await given(secHead, [empX1]);
    const theirs = await given(secHead, [empX3]);
    const cards = (await board(empX3)).cards;
    expect(cards.map((card) => card.id)).toContain(theirs.id);
    for (const card of cards) {
      expect(card.assignees.map((a) => a.userId).includes(empX3.id)).toBe(true);
    }
  });

  it('a task outside every rule → 404 on every route', async () => {
    const task = await given(secHead, [empX1]);
    const comments = await comment(empX1, task.id, 'بدأت العمل');
    expect(comments.status).toBe(201);
    const image = await upload(secHead, task.id);
    expect(image.status, answer(image)).toBe(201);
    const fileId = data<ItEmployeeTaskDto>(image).images[0]?.fileId ?? '';
    for (const who of [empB, outsider]) {
      const calls = [
        as(who.token).get(`/${task.id}`),
        as(who.token).get(`/${task.id}/thread`),
        as(who.token).get(`/${task.id}/images/${fileId}`),
        step(who, task.id, 'received'),
        comment(who, task.id, 'من الخارج'),
        upload(who, task.id),
        as(who.token).del(`/${task.id}/images/${fileId}`),
      ];
      if (who === outsider) {
        calls.push(
          as(who.token).patch(`/${task.id}`, { version: 0, title: 'x' }),
          as(who.token).post(`/${task.id}/confirm`, {}),
          as(who.token).post(`/${task.id}/return`, { note: 'x' }),
          as(who.token).post(`/${task.id}/cancel`, { note: 'x' }),
        );
      }
      for (const res of await Promise.all(calls)) {
        expect(res.status, `${who.code}: ${answer(res)}`).toBe(404);
      }
      expect((await board(who)).cards.map((card) => card.id)).not.toContain(task.id);
    }
  });

  it('a removed assignee → 404', async () => {
    const task = await given(secHead, [empX1, empX2]);
    expect((await read(empX2, task.id)).abilities.report).toBe(true);
    const res = await as(secHead.token).patch(`/${task.id}`, {
      version: task.version,
      assigneeUserIds: [empX1.id],
    });
    expect(res.status, answer(res)).toBe(200);
    expect((await as(empX2.token).get(`/${task.id}`)).status).toBe(404);
    const rows = await thread(secHead, task.id);
    expect(rows.find((row) => row.type === 'assigneeRemoved')?.assignee).toEqual({
      userId: empX2.id,
      name: empX2.name,
    });
  });
});

// ── People and assigning ────────────────────────────────────────────────────────────────────

/** One page of the picker, as `who` asks for it. */
const pickerPage = async (who: Person, query = ''): Promise<ItEmployeeTaskPeoplePageDto> => {
  const res = await as(who.token).get(`/people?pageSize=20${query}`);
  expect(res.status, answer(res)).toBe(200);
  return data<ItEmployeeTaskPeoplePageDto>(res);
};

/** The people the picker offers `who`, with IT departments chosen. */
const picker = async (who: Person, query = ''): Promise<ItEmployeeTaskPersonDto[]> => {
  const page = await pickerPage(who, query);
  expect(page.configured).toBe(true);
  return page.items;
};

describe('people and assigning (design §5.2)', () => {
  it('GET /people lists the active employee logins in scope, the caller among them (§14)', async () => {
    const rows = await picker(secHead);
    const listed = rows.map((row) => row.userId).sort();
    // The picker reads no grants (§5.2): an account confined to HR is an active employee login in
    // scope, so it is listed, and refused at the create (step 5, below). The caller is listed too:
    // a creator may give a task to themselves.
    expect(listed).toEqual([...ids(empX1, empX2, empX3, ownAssigner, secHead), confinedX].sort());
    // Left out: a suspended login, a login that is no employee's, another section.
    expect(listed).not.toContain(suspendedX);
    expect(listed).not.toContain(systemX);
    expect(listed).not.toContain(empY.id);
  });

  it('… each row carries only userId, name and code', async () => {
    const [row] = await picker(secHead, `&search=${encodeURIComponent('عمر')}`);
    expect(row).toEqual({ userId: empX1.id, name: empX1.name, code: empX1.code });
  });

  it('… a department and a branch reach further; another branch’s holder reaches none of A', async () => {
    const dept = (await picker(deptMgr)).map((row) => row.userId);
    expect(dept).toEqual(expect.arrayContaining([empX1.id, empY.id]));
    expect(dept).not.toContain(empA2.id);
    expect((await picker(branchMgr)).map((row) => row.userId)).toContain(empA2.id);
    expect((await picker(outsider)).map((row) => row.userId)).not.toContain(empX1.id);
  });

  it('… answers an empty page at own — not the accounts the caller created', async () => {
    const made = await UserModel.findById(ownMade).lean().exec();
    expect(String(made?.createdBy)).toBe(ownAssigner.id);
    const res = await as(ownAssigner.token).get('/people');
    expect(res.status, answer(res)).toBe(200);
    expect(data<ItEmployeeTaskPeoplePageDto>(res)).toEqual({
      configured: true,
      items: [],
      meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
    });
  });

  it('the creator may give the task to themselves, with others or alone (§14)', async () => {
    const res = await create(secHead.token, { assigneeUserIds: [empX1.id, secHead.id] });
    expect(res.status, answer(res)).toBe(201);
    const made = data<ItEmployeeTaskDto>(res);
    expect(made.assignees.map((a) => a.userId).sort()).toEqual(ids(empX1, secHead));
    // Both an assignee, who reports a step, and its creator, who manages it.
    expect(made.abilities.report).toBe(true);
    expect(made.abilities.manage).toBe(true);
    // In «المسندة إليّ» and in «التي أسندتها» alike.
    expect((await board(secHead, 'view=assignedToMe')).cards.map((c) => c.id)).toContain(made.id);
    expect((await board(secHead, 'view=createdByMe')).cards.map((c) => c.id)).toContain(made.id);
    const alone = await create(secHead.token, { assigneeUserIds: [secHead.id] });
    expect(alone.status, answer(alone)).toBe(201);
  });

  it('an edit may add the creator, and take them off again', async () => {
    const task = await given(secHead, [empX1]);
    const add = await as(deptMgr.token).patch(`/${task.id}`, {
      version: task.version,
      assigneeUserIds: [empX1.id, secHead.id],
    });
    expect(add.status, answer(add)).toBe(200);
    const added = data<ItEmployeeTaskDto>(add);
    expect(added.assignees.map((a) => a.userId).sort()).toEqual(ids(empX1, secHead));
    const off = await as(secHead.token).patch(`/${task.id}`, {
      version: added.version,
      assigneeUserIds: [empX1.id],
    });
    expect(off.status, answer(off)).toBe(200);
    expect(data<ItEmployeeTaskDto>(off).assignees.map((a) => a.userId)).toEqual([empX1.id]);
  });

  it('another manager never adds themselves by an edit → 422 SELF_ASSIGN, and still manages it', async () => {
    // deptMgr stands in for secHead; joined, he would no longer manage the task — an assignee never
    // does unless they are its creator — so he could neither undo the edit nor confirm the task.
    const task = await given(secHead, [empX1]);
    const before = await read(deptMgr, task.id);
    expect(before.abilities.manage).toBe(true);
    const join = await as(deptMgr.token).patch(`/${task.id}`, {
      version: task.version,
      assigneeUserIds: [empX1.id, deptMgr.id],
    });
    expect(join.status, answer(join)).toBe(422);
    expect(errorCode(join)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_SELF_ASSIGN);
    const after = await read(deptMgr, task.id);
    expect(after.assignees.map((a) => a.userId)).toEqual([empX1.id]);
    expect(after.version).toBe(task.version);
    expect(after.abilities.manage).toBe(true);
  });

  it('a creator who is not IT staff is refused for themselves as anyone else is → 422 NOT_IT_STAFF', async () => {
    // Placed in section X, so the key reaches the section; filed by HR in a department that is not IT.
    const outsideIt = await person('self-outside-it', {
      first: { ar: 'جمال', en: 'Gamal' },
      last: { ar: 'سرور', en: 'Sorour' },
      branchId: branchA,
      departmentId: deptA1,
      sectionId: sectionX,
      assign: 'section',
      hr: { departmentId: deptA3 },
    });
    const res = await create(outsideIt.token, { assigneeUserIds: [empX1.id, outsideIt.id] });
    expect(res.status, answer(res)).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
    const details = (res.body as { error: { details?: ApiErrorDetail[] } }).error.details ?? [];
    expect(details.map((detail) => detail.message)).toEqual([outsideIt.id]);
    // …and the picker does not offer them to themselves.
    expect((await picker(outsideIt)).map((row) => row.userId)).not.toContain(outsideIt.id);
  });

  it('on a task of one’s own: each step, finished, then confirmed by the same person', async () => {
    const task = await given(secHead, [secHead]);
    expect((await step(secHead, task.id, 'working')).status).toBe(200);
    const done = await finishAll(task.id, [secHead]);
    expect(done.status).toBe('awaitingConfirmation');
    expect(done.abilities.confirm).toBe(true);
    const confirmed = await as(secHead.token).post(`/${task.id}/confirm`, {});
    expect(confirmed.status, answer(confirmed)).toBe(200);
    expect(data<ItEmployeeTaskDto>(confirmed).status).toBe('confirmed');
  });

  it('an inactive login in scope, or a login that is no employee’s → 422 NOT_ASSIGNABLE', async () => {
    for (const userId of [suspendedX, systemX]) {
      const res = await create(secHead.token, { assigneeUserIds: [empX1.id, userId] });
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE);
    }
  });

  it('an employee without the view key (the HR-only copy) → 422 NOT_ASSIGNABLE', async () => {
    const res = await create(secHead.token, { assigneeUserIds: [confinedX] });
    expect(res.status, answer(res)).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE);
  });

  it('21 assignees → 400', async () => {
    const res = await create(secHead.token, {
      assigneeUserIds: Array.from({ length: 21 }, () => String(new Types.ObjectId())),
    });
    expect(res.status, answer(res)).toBe(400);
  });

  it('an unknown or inactive programId → 422 PROGRAM_UNKNOWN', async () => {
    for (const id of [String(new Types.ObjectId()), retiredProgramId]) {
      const res = await create(secHead.token, { assigneeUserIds: [empX1.id], programId: id });
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN);
    }
    const ok = await given(secHead, [empX1], { programId });
    expect(ok.program).toEqual({
      id: programId,
      name: 'برنامج الحسابات العامة',
      publisher: 'ECMS',
    });
  });

  it('a create at own → 403 OUT_OF_SCOPE, even naming an account the caller created', async () => {
    for (const userId of [empX1.id, ownMade]) {
      const res = await create(ownAssigner.token, { assigneeUserIds: [userId] });
      expect(res.status, answer(res)).toBe(403);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_OUT_OF_SCOPE);
    }
  });

  it('the same creator’s repeated clientRequestId → 200 and one task; another user’s → 201', async () => {
    const clientRequestId = randomUUID();
    const first = await create(secHead.token, { clientRequestId, assigneeUserIds: [empX1.id] });
    expect(first.status, answer(first)).toBe(201);
    const again = await create(secHead.token, { clientRequestId, assigneeUserIds: [empX1.id] });
    expect(again.status, answer(again)).toBe(200);
    expect(data<ItEmployeeTaskDto>(again).id).toBe(data<ItEmployeeTaskDto>(first).id);
    const theirs = await create(deptMgr.token, { clientRequestId, assigneeUserIds: [empX1.id] });
    expect(theirs.status, answer(theirs)).toBe(201);
    expect(data<ItEmployeeTaskDto>(theirs).id).not.toBe(data<ItEmployeeTaskDto>(first).id);
    expect(await ItEmployeeTaskModel.countDocuments({ clientRequestId }).exec()).toBe(2);
  });

  it('an edit adds and removes people, the people who stay keep their step', async () => {
    const task = await given(secHead, [empX1, empX2]);
    await step(empX1, task.id, 'working');
    const res = await as(secHead.token).patch(`/${task.id}`, {
      version: (await read(secHead, task.id)).version,
      title: 'تحديث برنامج الحسابات — المرحلة الثانية',
      assigneeUserIds: [empX1.id, empX3.id],
    });
    expect(res.status, answer(res)).toBe(200);
    const edited = data<ItEmployeeTaskDto>(res);
    expect(edited.assignees.map((a) => [a.userId, a.step])).toEqual([
      [empX1.id, 'working'],
      [empX3.id, 'pending'],
    ]);
    expect(edited.status).toBe('inProgress');
    const types = (await thread(secHead, task.id)).map((row) => row.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'created',
        'stepReported',
        'edited',
        'assigneeAdded',
        'assigneeRemoved',
      ]),
    );
  });
});

// ── IT staff only ───────────────────────────────────────────────────────────────────────────

describe('IT staff only (design §13.1)', () => {
  /** In section X — inside the section head's reach — and filed by HR in A3: not IT staff. */
  let nonItX: string;
  /** In section X, filed by HR in A1, and gone: HR says they left. */
  let exitedX: string;
  /** In section X, filed in A1: IT staff until HR moves them to A3 (below). */
  let movedX: string;
  /** Not IT staff, and without the view key: no role at all. */
  let bareNonItX: string;

  const inX = (): { branchId: string; departmentId: string; sectionId: string } => ({
    branchId: branchA,
    departmentId: deptA1,
    sectionId: sectionX,
  });

  beforeAll(async () => {
    nonItX = await mkUser('et-non-it-x@ecms.local', {
      username: 'e-non-it-x',
      name: { first: { ar: 'فريد', en: 'Farid' }, last: { ar: 'سالم', en: 'Salem' } },
      ...inX(),
      hr: { departmentId: deptA3 },
    });
    exitedX = await mkUser('et-exited-x@ecms.local', {
      username: 'e-exited-x',
      name: { first: { ar: 'نبيل', en: 'Nabil' }, last: { ar: 'جاد', en: 'Gad' } },
      ...inX(),
      hr: { status: 'exited' },
    });
    movedX = await mkUser('et-moved-x@ecms.local', {
      username: 'e-moved-x',
      name: { first: { ar: 'شريف', en: 'Sherif' }, last: { ar: 'وهبة', en: 'Wahba' } },
      ...inX(),
    });
    for (const userId of [nonItX, exitedX, movedX]) {
      await rbacService.ensureAssignment(userId, essRoleId, 'own');
    }
    await syncEmployeeTaskGrants();
    bareNonItX = await mkUser('et-bare-non-it@ecms.local', {
      username: 'e-bare-non-it',
      name: { first: { ar: 'عادل', en: 'Adel' }, last: { ar: 'نور', en: 'Nour' } },
      ...inX(),
      hr: { departmentId: deptA3 },
    });
  });

  it('the picker offers IT staff only, and pages over them alone', async () => {
    const page = await pickerPage(secHead);
    const offered = page.items.map((row) => row.userId);
    expect(offered).toEqual(expect.arrayContaining([empX1.id, empX2.id, empX3.id, movedX]));
    // In the reach, active employee logins — and not IT staff: filed in A3, or gone.
    for (const userId of [nonItX, exitedX, bareNonItX]) expect(offered).not.toContain(userId);
    expect(page.meta.totalItems).toBe(offered.length);
    // Two a page: the pages hold exactly the same people, and count only them.
    const walked: string[] = [];
    for (let at = 1; ; at += 1) {
      const res = await as(secHead.token).get(`/people?pageSize=2&page=${at}`);
      expect(res.status, answer(res)).toBe(200);
      const one = data<ItEmployeeTaskPeoplePageDto>(res);
      expect(one.configured).toBe(true);
      expect(one.meta.totalItems).toBe(offered.length);
      expect(one.meta.totalPages).toBe(Math.ceil(offered.length / 2));
      walked.push(...one.items.map((row) => row.userId));
      if (at >= one.meta.totalPages) break;
    }
    expect(walked.sort()).toEqual([...offered].sort());
  });

  it('someone outside the IT departments, or who has left → 422 NOT_IT_STAFF at create', async () => {
    for (const userId of [nonItX, exitedX]) {
      const res = await create(secHead.token, { assigneeUserIds: [empX1.id, userId] });
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
    }
  });

  it('the refusal names each person refused, and only them, so the page can say who', async () => {
    const res = await create(secHead.token, { assigneeUserIds: [empX1.id, nonItX, exitedX] });
    expect(res.status, answer(res)).toBe(422);
    const details = (res.body as { error: { details?: ApiErrorDetail[] } }).error.details ?? [];
    expect(details.map((detail) => detail.message).sort()).toEqual([nonItX, exitedX].sort());
    for (const detail of details) {
      expect(detail).toEqual({
        field: 'assigneeUserIds',
        code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF,
        message: detail.message,
      });
    }
  });

  it('… and at an edit’s addition, which changes nothing', async () => {
    const task = await given(secHead, [empX1]);
    const res = await as(secHead.token).patch(`/${task.id}`, {
      version: task.version,
      assigneeUserIds: [empX1.id, nonItX],
    });
    expect(res.status, answer(res)).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
    const after = await read(secHead, task.id);
    expect(after.version).toBe(task.version);
    expect(after.assignees.map((a) => a.userId)).toEqual([empX1.id]);
  });

  it('the check sits after «an active employee login» and before «holds the view key»', async () => {
    // Not an employee login, so not IT staff either: the earlier step answers.
    const login = await create(secHead.token, { assigneeUserIds: [systemX] });
    expect(login.status, answer(login)).toBe(422);
    expect(errorCode(login)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE);
    // Not IT staff, and without the view key: this step answers.
    const staff = await create(secHead.token, { assigneeUserIds: [bareNonItX] });
    expect(staff.status, answer(staff)).toBe(422);
    expect(errorCode(staff)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
  });

  it('an edit keeps someone already on the task who has since left IT', async () => {
    const task = await given(secHead, [movedX, empX1]);
    // HR moves them to A3: no longer IT staff — not offered, and not given a new task.
    const moved = new Types.ObjectId(deptA3);
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(await employeeOf(movedX)) },
      { $set: { departmentId: moved, 'employment.departmentId': moved } },
    ).exec();
    expect((await picker(secHead)).map((row) => row.userId)).not.toContain(movedX);
    const fresh = await create(secHead.token, { assigneeUserIds: [movedX] });
    expect(fresh.status, answer(fresh)).toBe(422);
    expect(errorCode(fresh)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
    // The edit keeps them, and adds somebody who is IT staff.
    const res = await as(secHead.token).patch(`/${task.id}`, {
      version: task.version,
      title: 'تحديث برنامج الحسابات — بعد النقل',
      assigneeUserIds: [movedX, empX1.id, empX2.id],
    });
    expect(res.status, answer(res)).toBe(200);
    expect(data<ItEmployeeTaskDto>(res).assignees.map((a) => a.userId)).toEqual([
      movedX,
      empX1.id,
      empX2.id,
    ]);
  });

  it('with no department chosen nobody is IT staff: the picker says so, and a new assignee is refused', async () => {
    await chooseItDepartments([]);
    try {
      expect(await pickerPage(secHead)).toEqual({
        configured: false,
        items: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      });
      // At `own` too, which reads nobody either way.
      expect((await pickerPage(ownAssigner)).configured).toBe(false);
      const res = await create(secHead.token, { assigneeUserIds: [empX1.id] });
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
    } finally {
      await chooseItDepartments([deptA1, deptA2, deptB1]);
    }
    expect((await picker(secHead)).map((row) => row.userId)).toContain(empX1.id);
  });
});

// ── Photos ──────────────────────────────────────────────────────────────────────────────────

describe('photos (design §13.2)', () => {
  /** In section X, IT staff, and on no task: only the picker reaches them. */
  let newcomerX: string;
  /** In section X, inside the section head's reach, and not IT staff. */
  let outsideItX: string;

  /** The route's answer as bytes — a photo, or a refusal's JSON. */
  const photo = (who: Person, userId: string) =>
    request(app)
      .get(`${PATH}/people/${userId}/photo`)
      .set('Authorization', `Bearer ${who.token}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const refusal = (res: request.Response): string =>
    (JSON.parse(String(res.body)) as { error?: { code?: string } }).error?.code ?? '';

  /** HR files the photo of the employee behind `userId`, as its own photo route does. */
  const givePhoto = async (userId: string): Promise<void> => {
    await employeeService.setPhoto(
      {
        userId: adminId,
        sessionId: 'seed',
        branchId: null,
        departmentId: null,
        sectionId: null,
        locale: 'en',
        permissions: { 'employee.editPersonal': 'organization' },
        permissionVersion: 1,
        isPrivileged: false,
      },
      await employeeOf(userId),
      { originalName: 'face.png', mime: 'image/png', size: PNG.length, buffer: PNG },
      {
        scope: 'organization',
        userId: adminId,
        branchId: null,
        departmentId: null,
        sectionId: null,
      },
    );
  };

  beforeAll(async () => {
    const inX = { branchId: branchA, departmentId: deptA1, sectionId: sectionX };
    newcomerX = await mkUser('et-newcomer-x@ecms.local', {
      username: 'e-newcomer-x',
      name: { first: { ar: 'هشام', en: 'Hesham' }, last: { ar: 'رضا', en: 'Reda' } },
      ...inX,
    });
    outsideItX = await mkUser('et-outside-it-x@ecms.local', {
      username: 'e-outside-it-x',
      name: { first: { ar: 'سمير', en: 'Samir' }, last: { ar: 'لطفي', en: 'Lotfy' } },
      ...inX,
      hr: { departmentId: deptA3 },
    });
    for (const userId of [newcomerX, outsideItX]) {
      await rbacService.ensureAssignment(userId, essRoleId, 'own');
    }
    await syncEmployeeTaskGrants();
    // Photos for the section head, Omar, and the two above; Laila has none.
    for (const userId of [secHead.id, empX1.id, newcomerX, outsideItX]) await givePhoto(userId);
  });

  it('a co-participant reads it: the bytes, as what they are, never stored by the browser', async () => {
    await given(secHead, [empX1, empX2]);
    const res = await photo(empX2, empX1.id);
    expect(res.status, String(res.body)).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    // The answer depends on who asks; the browser's cache would hand it to the next account.
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(res.body as Buffer, PNG)).toBe(0);
    // The creator of a task the reader can read, too.
    expect((await photo(empX2, secHead.id)).status).toBe(200);
  });

  it('a person the reader may see who has no photo → 204, empty, never stored', async () => {
    // Laila has no photo; Omar reads a task she is on.
    await given(secHead, [empX1, empX2]);
    const res = await photo(empX1, empX2.id);
    expect(res.status).toBe(204);
    expect((res.body as Buffer).length).toBe(0);
    expect(res.headers['content-type']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('a person the reader may NOT see → 404, whether or not they have a photo', async () => {
    // Laila has no photo and Omar has one: neither reader can read a task with them, so both are
    // 404 — the visibility check runs before the photo is read, and a 204 would tell them she is
    // there. An id that names no account is 404 too.
    for (const who of [empB, outsider]) {
      for (const userId of [empX2.id, empX1.id, String(new Types.ObjectId())]) {
        const res = await photo(who, userId);
        expect(res.status, `${who.code} → ${userId}`).toBe(404);
        expect(refusal(res)).toBe(ErrorCodes.NOT_FOUND);
      }
    }
  });

  it('a reader who can read no task with the person → 404; one whose view key reaches one → 200', async () => {
    // Omar is on many tasks in branch A; neither of these can read any of them.
    for (const who of [empB, outsider]) {
      const res = await photo(who, empX1.id);
      expect(res.status, who.code).toBe(404);
      expect(refusal(res)).toBe(ErrorCodes.NOT_FOUND);
    }
    // The branch-wide view reader reads every task with an assignee in branch A.
    expect((await photo(viewer, empX1.id)).status).toBe(200);
  });

  it('an unrelated person → 404, though they have a photo', async () => {
    // On no task at all, asked for by a participant who holds no assign key.
    for (const userId of [newcomerX, outsideItX]) {
      const res = await photo(empX2, userId);
      expect(res.status).toBe(404);
      expect(refusal(res)).toBe(ErrorCodes.NOT_FOUND);
    }
  });

  it('an assigner reads the photo of someone the picker offers them, on no task yet → 200', async () => {
    expect((await photo(secHead, newcomerX)).status).toBe(200);
    expect((await photo(deptMgr, newcomerX)).status).toBe(200);
    // …and of nobody it would not offer: outside IT, outside the reach, at `own`.
    expect((await photo(secHead, outsideItX)).status).toBe(404);
    expect((await photo(outsider, newcomerX)).status).toBe(404);
    expect((await photo(ownAssigner, newcomerX)).status).toBe(404);
  });

  it('a userId that is not an id → 400', async () => {
    expect((await photo(empX1, 'not-an-id')).status).toBe(400);
  });

  it('a commenter who is neither creator nor assignee — a stand-in manager, a removed assignee → 200', async () => {
    // People of their own, so that no earlier task links them to the reader.
    const inX = { branchId: branchA, departmentId: deptA1, sectionId: sectionX };
    const standIn = await person('photo-standin', {
      first: { ar: 'رامي', en: 'Rami' },
      last: { ar: 'حلمي', en: 'Helmy' },
      branchId: branchA,
      departmentId: deptA1,
      assign: 'department',
    });
    const reader = await person('photo-reader', {
      first: { ar: 'دينا', en: 'Dina' },
      last: { ar: 'فهمي', en: 'Fahmy' },
      ...inX,
    });
    const leaver = await person('photo-leaver', {
      first: { ar: 'طارق', en: 'Tarek' },
      last: { ar: 'جلال', en: 'Galal' },
      ...inX,
    });
    for (const who of [standIn, leaver]) await givePhoto(who.id);
    const task = await given(secHead, [reader, leaver]);
    expect((await photo(reader, standIn.id)).status).toBe(404);

    for (const [who, body] of [
      [standIn, 'تمت المتابعة'],
      [leaver, 'بدأت العمل'],
    ] as const) {
      const res = await comment(who, task.id, body);
      expect(res.status, answer(res)).toBe(201);
    }
    const edit = await as(secHead.token).patch(`/${task.id}`, {
      version: task.version,
      assigneeUserIds: [reader.id],
    });
    expect(edit.status, answer(edit)).toBe(200);

    // Their comments stay in the thread the reader reads, and so do their faces.
    expect((await photo(reader, standIn.id)).status).toBe(200);
    expect((await photo(reader, leaver.id)).status).toBe(200);
    // A reader of no task they commented on still learns nothing.
    for (const who of [empB, outsider]) {
      expect((await photo(who, standIn.id)).status, who.code).toBe(404);
    }
  });
});

// ── Steps ───────────────────────────────────────────────────────────────────────────────────

describe('steps (design §2.2, §5.3)', () => {
  it('each of the four steps → 200, with the derived status', async () => {
    const task = await given(secHead, [empX1, empX2]);
    const move = async (who: Person, to: ItEmployeeTaskReportableStep, note?: string) => {
      const res = await step(who, task.id, to, note);
      expect(res.status, answer(res)).toBe(200);
      return data<ItEmployeeTaskDto>(res).status;
    };
    expect(await move(empX1, 'received')).toBe('received');
    expect(await move(empX1, 'working')).toBe('inProgress');
    expect(await move(empX1, 'postponed', 'بانتظار الترخيص')).toBe('postponed');
    expect(await move(empX1, 'finished', 'تم')).toBe('inProgress');
    expect(await move(empX2, 'postponed', 'إجازة')).toBe('postponed');
    expect(await move(empX2, 'finished')).toBe('awaitingConfirmation');
    const stored = await read(secHead, task.id);
    expect(stored.assignees.find((a) => a.userId === empX1.id)).toMatchObject({
      step: 'finished',
      note: 'تم',
    });
    expect(stored.abilities.confirm).toBe(true);
  });

  it('postponed without a note → 422 NOTE_REQUIRED', async () => {
    const task = await given(secHead, [empX1]);
    const res = await step(empX1, task.id, 'postponed');
    expect(res.status, answer(res)).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOTE_REQUIRED);
  });

  it('a non-assignee reporting → 403 NOT_ASSIGNEE', async () => {
    const task = await given(secHead, [empX1]);
    const res = await step(secHead, task.id, 'received');
    expect(res.status, answer(res)).toBe(403);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNEE);
  });

  it('two assignees reporting at once → both 200', async () => {
    const task = await given(secHead, [empX1, empX2, empX3]);
    const answers = await Promise.all([
      step(empX1, task.id, 'finished'),
      step(empX2, task.id, 'finished'),
      step(empX3, task.id, 'working'),
    ]);
    for (const res of answers) expect(res.status, answer(res)).toBe(200);
    const stored = await read(secHead, task.id);
    expect(stored.assignees.map((a) => a.step)).toEqual(['finished', 'finished', 'working']);
    expect(stored.status).toBe('inProgress');
  });

  it('a step that changes no status → no statusChanged in the outbox', async () => {
    const task = await given(secHead, [empX1, empX2]);
    await step(empX1, task.id, 'received');
    const before = (await outbox(ItEmployeeTaskEvents.StatusChanged, task.id)).length;
    expect(before).toBe(1);
    const res = await step(empX2, task.id, 'received');
    expect(data<ItEmployeeTaskDto>(res).status).toBe('received');
    expect(await outbox(ItEmployeeTaskEvents.StatusChanged, task.id)).toHaveLength(before);
  });
});

// ── Manager actions ─────────────────────────────────────────────────────────────────────────

describe('manager actions (design §5.3)', () => {
  it('confirm before everyone finished → 422 NOT_AWAITING', async () => {
    const task = await given(secHead, [empX1, empX2]);
    await step(empX1, task.id, 'finished');
    const res = await as(secHead.token).post(`/${task.id}/confirm`, {});
    expect(res.status, answer(res)).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_AWAITING);
  });

  it('return with assigneeUserIds → only those go back to working, one returned row each', async () => {
    const task = await given(secHead, [empX1, empX2, empX3]);
    await finishAll(task.id, [empX1, empX2, empX3]);
    const res = await as(secHead.token).post(`/${task.id}/return`, {
      note: 'الشاشة الثانية لم تُحدَّث',
      assigneeUserIds: [empX1.id, empX3.id],
    });
    expect(res.status, answer(res)).toBe(200);
    const returned = data<ItEmployeeTaskDto>(res);
    expect(returned.status).toBe('inProgress');
    expect(returned.assignees.map((a) => [a.userId, a.step])).toEqual([
      [empX1.id, 'working'],
      [empX2.id, 'finished'],
      [empX3.id, 'working'],
    ]);
    const rows = (await thread(secHead, task.id)).filter((row) => row.type === 'returned');
    expect(rows.map((row) => row.assignee?.userId).sort()).toEqual(ids(empX1, empX3));
    for (const row of rows) {
      expect(row).toMatchObject({
        fromStep: 'finished',
        toStep: 'working',
        note: 'الشاشة الثانية لم تُحدَّث',
      });
    }
    // An id that is not a finished assignee of this task is a 400.
    await finishAll(task.id, [empX1, empX3]);
    const wrong = await as(secHead.token).post(`/${task.id}/return`, {
      note: 'x',
      assigneeUserIds: [empY.id],
    });
    expect(wrong.status, answer(wrong)).toBe(400);
  });

  it('cancel → 200, cancelled', async () => {
    const task = await given(secHead, [empX1]);
    const res = await as(secHead.token).post(`/${task.id}/cancel`, { note: 'لم تعد مطلوبة' });
    expect(res.status, answer(res)).toBe(200);
    expect(data<ItEmployeeTaskDto>(res)).toMatchObject({
      status: 'cancelled',
      cancelled: { by: secHead.id, note: 'لم تعد مطلوبة' },
    });
  });

  it('a step, an edit, a comment or an image on a closed task → 422 CLOSED', async () => {
    const confirmed = await given(secHead, [empX1]);
    await finishAll(confirmed.id, [empX1]);
    expect((await as(secHead.token).post(`/${confirmed.id}/confirm`, {})).status).toBe(200);
    const cancelled = await given(secHead, [empX1]);
    expect((await as(secHead.token).post(`/${cancelled.id}/cancel`, { note: 'x' })).status).toBe(
      200,
    );
    for (const task of [confirmed, cancelled]) {
      const version = (await read(secHead, task.id)).version;
      const answers = [
        await step(empX1, task.id, 'working'),
        await as(secHead.token).patch(`/${task.id}`, { version, title: 'تعديل' }),
        await comment(empX1, task.id, 'شكرًا'),
        await upload(secHead, task.id),
        await as(secHead.token).post(`/${task.id}/cancel`, { note: 'مرة أخرى' }),
      ];
      for (const res of answers) {
        expect(res.status, answer(res)).toBe(422);
        expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_CLOSED);
      }
    }
    expect(await liveFiles(confirmed.id)).toBe(0);
  });

  it('an edit with an old version → 409 STALE_DOCUMENT', async () => {
    const task = await given(secHead, [empX1]);
    await step(empX1, task.id, 'received');
    const res = await as(secHead.token).patch(`/${task.id}`, { version: task.version, title: 'x' });
    expect(res.status, answer(res)).toBe(409);
    expect(errorCode(res)).toBe(ErrorCodes.STALE_DOCUMENT);
  });
});

// ── Abilities ───────────────────────────────────────────────────────────────────────────────

describe('abilities (design §7.2)', () => {
  it('as the creator, an assignee, a stand-in, a wide view reader and an employee see them', async () => {
    const task = await given(secHead, [empX1]);
    const of = async (who: Person) => (await read(who, task.id)).abilities;
    expect(await of(secHead)).toEqual({
      report: false,
      manage: true,
      comment: true,
      confirm: false,
      addPostImages: true,
    });
    expect(await of(empX1)).toEqual({
      report: true,
      manage: false,
      comment: true,
      confirm: false,
      addPostImages: false,
    });
    expect(await of(deptMgr)).toEqual({
      report: false,
      manage: true,
      comment: true,
      confirm: false,
      addPostImages: false,
    });
    expect(await of(viewer)).toEqual({
      report: false,
      manage: false,
      comment: false,
      confirm: false,
      addPostImages: false,
    });
    // An employee who is not on it does not even open it.
    expect((await as(empX2.token).get(`/${task.id}`)).status).toBe(404);
    // Once everyone finished, the managers may confirm; the card says so too.
    await finishAll(task.id, [empX1]);
    expect((await of(secHead)).confirm).toBe(true);
    expect((await of(deptMgr)).confirm).toBe(true);
    expect((await of(empX1)).report).toBe(true);
    const card = (await board(deptMgr)).cards.find((c) => c.id === task.id);
    expect(card?.abilities.confirm).toBe(true);
  });
});

// ── Comments ────────────────────────────────────────────────────────────────────────────────

describe('comments (design §5.4)', () => {
  it('a participant → 201; an empty body → 400', async () => {
    const task = await given(secHead, [empX1]);
    const res = await comment(empX1, task.id, 'جارٍ تجهيز الأجهزة');
    expect(res.status, answer(res)).toBe(201);
    expect(data<ItEmployeeTaskThreadEntryDto>(res)).toMatchObject({
      type: 'commented',
      body: 'جارٍ تجهيز الأجهزة',
      actor: { userId: empX1.id, name: empX1.name },
    });
    expect((await read(secHead, task.id)).commentCount).toBe(1);
    const empty = await comment(empX1, task.id, '   ');
    expect(empty.status, answer(empty)).toBe(400);
  });

  it('the same author’s repeated clientRequestId → 200, with one row', async () => {
    const task = await given(secHead, [empX1]);
    const clientRequestId = randomUUID();
    expect((await comment(empX1, task.id, 'تم', clientRequestId)).status).toBe(201);
    const again = await comment(empX1, task.id, 'تم', clientRequestId);
    expect(again.status, answer(again)).toBe(200);
    // Another author's same id is another comment.
    expect((await comment(secHead, task.id, 'شكرًا', clientRequestId)).status).toBe(201);
    const rows = (await thread(secHead, task.id)).filter((row) => row.type === 'commented');
    expect(rows).toHaveLength(2);
    expect((await read(secHead, task.id)).commentCount).toBe(2);
  });

  it('a comment while a confirm commits → 422 CLOSED, with no row written', async () => {
    const task = await given(secHead, [empX1]);
    await finishAll(task.id, [empX1]);
    const clientRequestId = randomUUID();
    // The confirmation lands between the comment's check and its write — the race, made exact.
    const original = itEmployeeTaskEventRepository.append.bind(itEmployeeTaskEventRepository);
    const spy = vi
      .spyOn(itEmployeeTaskEventRepository, 'append')
      .mockImplementationOnce(async (entry, options) => {
        await ItEmployeeTaskModel.collection.updateOne(
          { _id: new Types.ObjectId(task.id) },
          { $set: { status: 'confirmed', confirmedAt: new Date() } },
        );
        return original(entry, options);
      });
    try {
      const res = await comment(empX1, task.id, 'سؤال أخير', clientRequestId);
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_CLOSED);
    } finally {
      spy.mockRestore();
    }
    expect(await ItEmployeeTaskEventModel.countDocuments({ clientRequestId }).exec()).toBe(0);
    expect((await read(secHead, task.id)).commentCount).toBe(0);
  });
});

// ── Images ──────────────────────────────────────────────────────────────────────────────────

describe('images (design §7.3)', () => {
  const commentOf = async (who: Person, taskId: string): Promise<string> => {
    const res = await comment(who, taskId, 'لقطة الشاشة');
    expect(res.status, answer(res)).toBe(201);
    return data<ItEmployeeTaskThreadEntryDto>(res).id;
  };

  it('post and comment images inside the window → 201, and read back in place', async () => {
    const task = await given(secHead, [empX1]);
    const post = await upload(secHead, task.id);
    expect(post.status, answer(post)).toBe(201);
    const commentId = await commentOf(empX1, task.id);
    const onComment = await upload(empX1, task.id, { commentId });
    expect(onComment.status, answer(onComment)).toBe(201);
    const images = data<ItEmployeeTaskDto>(onComment).images;
    expect(images.map((image) => [image.commentId, image.uploadedBy, image.removed])).toEqual([
      [null, secHead.id, false],
      [commentId, empX1.id, false],
    ]);
    const card = (await board(secHead, 'view=createdByMe')).cards.find((c) => c.id === task.id);
    expect(card?.imageCount).toBe(2);
    const bytes = await as(viewer.token).get(`/${task.id}/images/${images[0]?.fileId ?? ''}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(bytes.headers['content-type']).toContain('image/png');
    expect(Buffer.compare(bytes.body as Buffer, PNG)).toBe(0);
  });

  it('after 30 minutes → 422 UPLOAD_WINDOW', async () => {
    const task = await given(secHead, [empX1]);
    const commentId = await commentOf(empX1, task.id);
    await ItEmployeeTaskModel.collection.updateOne(
      { _id: new Types.ObjectId(task.id) },
      { $set: { createdAt: minutesAgo(31) } },
    );
    await ItEmployeeTaskEventModel.collection.updateOne(
      { _id: new Types.ObjectId(commentId) },
      { $set: { at: minutesAgo(31) } },
    );
    for (const res of [
      await upload(secHead, task.id),
      await upload(empX1, task.id, { commentId }),
    ]) {
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_UPLOAD_WINDOW);
    }
    expect((await read(secHead, task.id)).abilities.addPostImages).toBe(false);
  });

  it('an 11th post image, or a 7th on a comment → 422 TOO_MANY_FILES, with no live file left', async () => {
    const task = await given(secHead, [empX1]);
    for (let n = 0; n < 10; n += 1) expect((await upload(secHead, task.id)).status).toBe(201);
    const eleventh = await upload(secHead, task.id);
    expect(eleventh.status, answer(eleventh)).toBe(422);
    expect(errorCode(eleventh)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES);
    expect(await liveFiles(task.id)).toBe(10);
    const commentId = await commentOf(empX1, task.id);
    for (let n = 0; n < 6; n += 1) {
      expect((await upload(empX1, task.id, { commentId })).status).toBe(201);
    }
    const seventh = await upload(empX1, task.id, { commentId });
    expect(seventh.status, answer(seventh)).toBe(422);
    expect(errorCode(seventh)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES);
    expect(await liveFiles(task.id)).toBe(16);
  });

  it('twelve concurrent post uploads → exactly ten images, and no live file for the others', async () => {
    const task = await given(secHead, [empX1]);
    const answers = await Promise.all(Array.from({ length: 12 }, () => upload(secHead, task.id)));
    const statuses = answers.map((res) => res.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(10);
    for (const res of answers.filter((r) => r.status !== 201)) {
      expect(res.status, answer(res)).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES);
    }
    expect((await read(secHead, task.id)).images).toHaveLength(10);
    expect(await liveFiles(task.id)).toBe(10);
  });

  it('concurrent uploads on a comment by an author who manages nothing → six, and the rest withdrawn', async () => {
    // The losers' files are withdrawn by their own uploader, who is no manager and has no pending
    // removal: only IT's own withdrawal call may delete them, and it does.
    const task = await given(secHead, [empX1]);
    const commentId = await commentOf(empX1, task.id);
    const answers = await Promise.all(
      Array.from({ length: 9 }, () => upload(empX1, task.id, { commentId })),
    );
    expect(answers.filter((res) => res.status === 201)).toHaveLength(6);
    for (const res of answers.filter((r) => r.status !== 201)) {
      expect(errorCode(res), answer(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_TOO_MANY_FILES);
    }
    expect(await liveFiles(task.id)).toBe(6);
  });

  it('a PDF → 422 FILE_TYPE_NOT_ALLOWED; an 11 MB PNG → 422 FILE_TOO_LARGE', async () => {
    const task = await given(secHead, [empX1]);
    const pdf = await upload(secHead, task.id, {
      file: {
        buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
        filename: 'x.pdf',
        contentType: 'application/pdf',
      },
    });
    expect(pdf.status, answer(pdf)).toBe(422);
    expect(errorCode(pdf)).toBe(ErrorCodes.FILE_TYPE_NOT_ALLOWED);
    const big = Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]);
    const large = await upload(secHead, task.id, {
      file: { buffer: big, filename: 'big.png', contentType: 'image/png' },
    });
    expect(large.status, answer(large)).toBe(422);
    expect(errorCode(large)).toBe(ErrorCodes.FILE_TOO_LARGE);
    expect(await liveFiles(task.id)).toBe(0);
  });

  it('a repeated clientFileId → 200, adding nothing', async () => {
    const task = await given(secHead, [empX1]);
    const clientFileId = randomUUID();
    expect((await upload(secHead, task.id, { clientFileId })).status).toBe(201);
    const again = await upload(secHead, task.id, { clientFileId });
    expect(again.status, answer(again)).toBe(200);
    expect(data<ItEmployeeTaskDto>(again).images).toHaveLength(1);
    expect(await liveFiles(task.id)).toBe(1);
  });

  it('an image on someone else’s comment, or post → 403 NOT_UPLOADER', async () => {
    const task = await given(secHead, [empX1, empX2]);
    const commentId = await commentOf(empX1, task.id);
    for (const res of [await upload(empX2, task.id, { commentId }), await upload(empX2, task.id)]) {
      expect(res.status, answer(res)).toBe(403);
      expect(errorCode(res)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER);
    }
  });

  it('a commentId of another task → 404; another task’s file id read here → 404', async () => {
    const one = await given(secHead, [empX1]);
    const other = await given(secHead, [empX1]);
    const foreignComment = await commentOf(empX1, other.id);
    const res = await upload(empX1, one.id, { commentId: foreignComment });
    expect(res.status, answer(res)).toBe(404);
    const otherImage = data<ItEmployeeTaskDto>(await upload(secHead, other.id)).images[0];
    const read404 = await as(secHead.token).get(`/${one.id}/images/${otherImage?.fileId ?? ''}`);
    expect(read404.status).toBe(404);
  });

  it('removal by its poster → 200 and the image reads 404; by any other participant → 403', async () => {
    const task = await given(secHead, [empX1, empX2]);
    const commentId = await commentOf(empX1, task.id);
    const fileId =
      data<ItEmployeeTaskDto>(await upload(empX1, task.id, { commentId })).images[0]?.fileId ?? '';
    const refused = await as(empX2.token).del(`/${task.id}/images/${fileId}`);
    expect(refused.status, answer(refused)).toBe(403);
    expect(errorCode(refused)).toBe(ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER);
    const removed = await as(empX1.token).del(`/${task.id}/images/${fileId}`);
    expect(removed.status, answer(removed)).toBe(200);
    expect(data<ItEmployeeTaskDto>(removed).images[0]?.removed).toBe(true);
    expect((await as(secHead.token).get(`/${task.id}/images/${fileId}`)).status).toBe(404);
    expect(await liveFiles(task.id)).toBe(0);
    const row = (await thread(secHead, task.id)).find((entry) => entry.type === 'imageRemoved');
    expect(row).toMatchObject({ fileId, actor: { userId: empX1.id } });
    const card = (await board(secHead, 'view=createdByMe')).cards.find((c) => c.id === task.id);
    expect(card?.imageCount).toBe(0);
  });

  it('removal by a manager → 200, also after the task is confirmed', async () => {
    const task = await given(secHead, [empX1]);
    const first = data<ItEmployeeTaskDto>(await upload(secHead, task.id)).images[0]?.fileId ?? '';
    const commentId = await commentOf(empX1, task.id);
    const second =
      data<ItEmployeeTaskDto>(await upload(empX1, task.id, { commentId })).images[1]?.fileId ?? '';
    expect((await as(deptMgr.token).del(`/${task.id}/images/${second}`)).status).toBe(200);
    await finishAll(task.id, [empX1]);
    expect((await as(secHead.token).post(`/${task.id}/confirm`, {})).status).toBe(200);
    // Closed: the poster of the post image is its manager; any poster but a manager is refused.
    const late = await as(secHead.token).del(`/${task.id}/images/${first}`);
    expect(late.status, answer(late)).toBe(200);
    expect(await liveFiles(task.id)).toBe(0);
  });

  it('through the platform’s /files routes: the authorizer reads for a reader, refuses a non-manager’s delete', async () => {
    const task = await given(secHead, [empX2]);
    const fileId = data<ItEmployeeTaskDto>(await upload(secHead, task.id)).images[0]?.fileId ?? '';
    const files = (token: string) => ({
      get: () =>
        request(app)
          .get(`/api/v1/platform/files/${fileId}`)
          .set('Authorization', `Bearer ${token}`),
      del: () =>
        request(app)
          .delete(`/api/v1/platform/files/${fileId}`)
          .set('Authorization', `Bearer ${token}`),
    });
    // The view reader of branch A holds file.view: the authorizer's read lets them see it.
    expect((await files(viewer.token).get()).status).toBe(200);
    // Branch B's employee holds file.view too, and cannot open the task: not found.
    expect((await files(empB.token).get()).status).toBe(404);
    // A participant who does not manage the task holds file.delete — and is refused.
    const res = await files(empX2.token).del();
    expect(res.status, answer(res)).toBe(403);
    expect(await liveFiles(task.id)).toBe(1);
  });
});

// ── The board ───────────────────────────────────────────────────────────────────────────────

describe('the board (design §7.1)', () => {
  it('the three views', async () => {
    const given1 = await given(secHead, [empX1]);
    const given2 = await given(deptMgr, [empX1]);
    // «المسندة إليّ» narrows what a reader may read: branch A's view reader reads the branch's
    // tasks, is on one of them, and sees under this view exactly the ones they are on.
    const theirs = await given(branchMgr, [viewer]);
    const readable = (await board(viewer, 'view=all')).cards;
    expect(readable.map((c) => c.id)).toEqual(
      expect.arrayContaining([theirs.id, given1.id, given2.id]),
    );
    const onIt = readable
      .filter((c) => c.assignees.some((a) => a.userId === viewer.id))
      .map((c) => c.id);
    expect(onIt).toEqual([theirs.id]);
    const mine = (await board(viewer, 'view=assignedToMe')).cards.map((c) => c.id);
    expect(mine).toEqual(onIt);
    expect(mine).not.toContain(given1.id);
    const created = (await board(secHead, 'view=createdByMe')).cards;
    expect(created.map((c) => c.id)).toContain(given1.id);
    expect(created.map((c) => c.id)).not.toContain(given2.id);
    expect(created.every((c) => c.createdBy.userId === secHead.id)).toBe(true);
    const all = (await board(secHead, 'view=all')).cards.map((c) => c.id);
    expect(all).toEqual(expect.arrayContaining([given1.id, given2.id]));
  });

  it('the program and assignee filters', async () => {
    const withProgram = await given(secHead, [empX2], { programId });
    const withY = await given(deptMgr, [empY]);
    const byProgram = (await board(deptMgr, `programId=${programId}`)).cards;
    expect(byProgram.map((c) => c.id)).toContain(withProgram.id);
    expect(byProgram.every((c) => c.program?.id === programId)).toBe(true);
    const byAssignee = (await board(deptMgr, `assigneeUserId=${empY.id}`)).cards;
    expect(byAssignee.map((c) => c.id)).toContain(withY.id);
    expect(byAssignee.every((c) => c.assignees.some((a) => a.userId === empY.id))).toBe(true);
  });

  it('a task confirmed 31 Cairo days ago is absent, and found by a search', async () => {
    const task = await given(secHead, [empX3], { title: 'أرشفة مستندات العام الماضي' });
    await finishAll(task.id, [empX3]);
    expect((await as(secHead.token).post(`/${task.id}/confirm`, {})).status).toBe(200);
    expect((await board(secHead, 'view=createdByMe')).cards.map((c) => c.id)).toContain(task.id);
    await ItEmployeeTaskModel.collection.updateOne(
      { _id: new Types.ObjectId(task.id) },
      { $set: { confirmedAt: new Date(Date.now() - 31 * 24 * 60 * 60_000) } },
    );
    expect((await board(secHead, 'view=createdByMe')).cards.map((c) => c.id)).not.toContain(
      task.id,
    );
    const byCode = await board(secHead, `search=${encodeURIComponent(task.code)}`);
    expect(byCode.cards.map((c) => c.id)).toEqual([task.id]);
    const byTitle = await board(secHead, `search=${encodeURIComponent('أرشفة مستندات')}`);
    expect(byTitle.cards.map((c) => c.id)).toContain(task.id);
    // A search is literal: a pattern character matches itself, not everything.
    expect((await board(secHead, 'search=.*')).cards).toEqual([]);
  });

  it('cancelled tasks appear only with includeCancelled', async () => {
    const task = await given(secHead, [empX3]);
    expect((await as(secHead.token).post(`/${task.id}/cancel`, { note: 'x' })).status).toBe(200);
    const without = await board(secHead, 'view=createdByMe');
    expect(without.cards.map((c) => c.id)).not.toContain(task.id);
    expect(without.counts.cancelled).toBe(0);
    const withCancelled = await board(secHead, 'view=createdByMe&includeCancelled=true');
    expect(withCancelled.cards.map((c) => c.id)).toContain(task.id);
    expect(withCancelled.counts.cancelled).toBeGreaterThan(0);
  });

  it('with 501 open tasks, 500 cards, truncated, and counts over all 501', async () => {
    await itEmployeeTaskRepository.ensureCollection();
    const now = Date.now();
    await ItEmployeeTaskModel.insertMany(
      Array.from({ length: 501 }, (_, n) => ({
        code: `BULK-${String(n).padStart(5, '0')}`,
        clientRequestId: randomUUID(),
        title: `مهمة رقم ${String(n)}`,
        description: null,
        dueDate: null,
        program: null,
        status: n % 2 === 0 ? 'new' : 'received',
        creatorScope: 'organization',
        assignees: [
          {
            userId: new Types.ObjectId(bulkAssignee),
            name: { ar: 'إيمان خليل', en: 'Iman Khalil' },
            code: 'e-bulk-x',
            branchId: new Types.ObjectId(branchB),
            departmentId: new Types.ObjectId(deptB1),
            sectionId: null,
            step: n % 2 === 0 ? 'pending' : 'received',
            note: null,
            stepAt: null,
          },
        ],
        images: [],
        createdByName: { ar: 'جمال سعد', en: 'Gamal Saad' },
        commentCount: 0,
        lastActivityAt: new Date(now - n * 1000),
        createdBy: new Types.ObjectId(bulkCreator.id),
        updatedBy: new Types.ObjectId(bulkCreator.id),
      })),
    );
    const read501 = await board(bulkCreator, 'view=createdByMe');
    expect(read501.cards).toHaveLength(500);
    expect(read501.truncated).toBe(true);
    expect(read501.counts.new + read501.counts.received).toBe(501);
    expect(read501.counts).toMatchObject({ new: 251, received: 250 });
    // Newest activity first: the oldest one is the one left out.
    expect(read501.cards.map((c) => c.code)).not.toContain('BULK-00500');
    expect(read501.cards[0]?.code).toBe('BULK-00000');
  });
});

// ── The software list, self-service ─────────────────────────────────────────────────────────

describe('the software list and self-service (design §5.1, §7.1)', () => {
  it('the software list opens on the assign key alone → 200', async () => {
    const list = await request(app)
      .get('/api/v1/it/software-products')
      .set('Authorization', `Bearer ${deptMgr.token}`);
    expect(list.status, answer(list)).toBe(200);
    const one = await request(app)
      .get(`/api/v1/it/software-products/${programId}`)
      .set('Authorization', `Bearer ${deptMgr.token}`);
    expect(one.status, answer(one)).toBe(200);
    const employee = await request(app)
      .get('/api/v1/it/software-products')
      .set('Authorization', `Bearer ${empX1.token}`);
    expect(employee.status).toBe(403);
  });

  it('after the seed, the self-service role holds no key of the employee tasks', async () => {
    const ess = await roleRepository.findByKey('employee-self-service');
    expect(ess?.permissionKeys).toContain('leave.view');
    expect(ess?.permissionKeys.filter((key) => key.startsWith('itEmployeeTask'))).toEqual([]);
  });
});

// ── Who has the page ────────────────────────────────────────────────────────────────────────

describe('the page’s key, out of self-service (design §15)', () => {
  /** An employee of a department nobody chose, holding self-service and nothing else. */
  let clerk: Person;

  /** Does this login hold the module's own grant? */
  const isMember = async (userId: string): Promise<boolean> => {
    const role = await roleRepository.findByKey(EMPLOYEE_TASK_MEMBER_ROLE.key);
    const live = await roleAssignmentRepository.findActiveForUser(userId);
    return live.some((a) => String(a.roleId) === String(role?._id) && a.scope === 'own');
  };

  beforeAll(async () => {
    clerk = await person('clerk', {
      first: { ar: 'منال', en: 'Manal' },
      last: { ar: 'صبري', en: 'Sabry' },
      branchId: branchA,
      departmentId: deptA3,
    });
  });

  it('an employee outside IT has no page: the board is 403, and no sidebar row leads to it', async () => {
    expect(await isMember(clerk.id)).toBe(false);
    expect((await as(clerk.token).get('')).status).toBe(403);
    const apps = await request(app)
      .get('/api/v1/platform/me/applications')
      .set('Authorization', `Bearer ${clerk.token}`);
    expect(apps.status, answer(apps)).toBe(200);
    expect(JSON.stringify(apps.body)).not.toContain('/it');
  });

  it('IT staff, and whoever gives tasks at whatever scope, have it', async () => {
    for (const who of [empX1, empY, empB, secHead, deptMgr, branchMgr, ownAssigner, bulkCreator]) {
      expect(await isMember(who.id), who.code).toBe(true);
      expect((await as(who.token).get('')).status, who.code).toBe(200);
    }
  });

  it('an account confined to HR and a leaver do not', async () => {
    expect(await isMember(confinedX)).toBe(false);
    const leaver = await mkUser('et-leaver-x@ecms.local', {
      username: 'e-leaver-x',
      name: { first: { ar: 'أمين', en: 'Amin' }, last: { ar: 'زكي', en: 'Zaki' } },
      branchId: branchA,
      departmentId: deptA1,
      hr: { status: 'exited' },
    });
    await rbacService.ensureAssignment(leaver, essRoleId, 'own');
    expect(await syncEmployeeTaskGrants()).toBe(true);
    expect(await isMember(leaver)).toBe(false);
  });

  it('whoever is on an open task keeps it after leaving IT, until the task closes', async () => {
    const mover = await person('mover', {
      first: { ar: 'باسم', en: 'Basem' },
      last: { ar: 'قنديل', en: 'Kandil' },
      branchId: branchA,
      departmentId: deptA1,
      sectionId: sectionX,
    });
    const task = await given(secHead, [mover]);
    await EmployeeModel.updateOne(
      { _id: await employeeOf(mover.id) },
      {
        $set: {
          departmentId: new Types.ObjectId(deptA3),
          'employment.departmentId': new Types.ObjectId(deptA3),
        },
      },
    );
    await syncEmployeeTaskGrants();
    await finishAll(task.id, [mover]);
    expect((await as(secHead.token).post(`/${task.id}/confirm`, {})).status).toBe(200);
    await syncEmployeeTaskGrants();
    expect(await isMember(mover.id)).toBe(false);
    expect((await as(mover.token).get('')).status).toBe(403);
  });

  it('choosing the clerk’s department gives them the page, by the setting’s own event', async () => {
    await chooseItDepartments([deptA1, deptA2, deptB1, deptA3]);
    await vi.waitFor(async () => expect(await isMember(clerk.id)).toBe(true), 5000);
    // The grant is written a moment before the clerk's permissions are read anew.
    await vi.waitFor(async () => expect((await as(clerk.token).get('')).status).toBe(200), 5000);
    await chooseItDepartments([deptA1, deptA2, deptB1]);
    await vi.waitFor(async () => expect(await isMember(clerk.id)).toBe(false), 5000);
  });

  it('a database where every employee held it: the seed gives it to those who need it, then takes it', async () => {
    // As every installed system stood on the day: the key in the role, and no grant of the module's.
    await rbacService.addSystemRoleGrants('employee-self-service', ['itEmployeeTask.view']);
    expect((await as(clerk.token).get('')).status).toBe(200);
    const member = await roleRepository.findByKey(EMPLOYEE_TASK_MEMBER_ROLE.key);
    await rbacService.removeAssignment(empX1.id, String(member?._id), 'own');

    await seedItEmployeeTasks();

    const ess = await roleRepository.findByKey('employee-self-service');
    expect(ess?.permissionKeys).not.toContain('itEmployeeTask.view');
    expect(ess?.permissionKeys).toEqual(
      expect.arrayContaining([
        'leave.view',
        'leave.request',
        'attendance.view',
        'employeeLoan.create',
      ]),
    );
    expect((await as(clerk.token).get('')).status).toBe(403);
    expect((await as(empX1.token).get('')).status).toBe(200);
  });

  it('whoever was delegated the assign key has it, and not before a grant’s window opens', async () => {
    await DelegatedGrantModel.create([
      {
        userId: new Types.ObjectId(clerk.id),
        branchId: new Types.ObjectId(branchA),
        departmentId: new Types.ObjectId(deptA3),
        permissionKeys: ['itEmployeeTask.assign'],
        grantedBy: new Types.ObjectId(adminId),
      },
    ]);
    await syncEmployeeTaskGrants();
    expect(await isMember(clerk.id)).toBe(true);
    await DelegatedGrantModel.updateOne(
      { userId: new Types.ObjectId(clerk.id) },
      { $set: { isDeleted: true } },
    );
    await syncEmployeeTaskGrants();
    expect(await isMember(clerk.id)).toBe(false);

    await rbacService.ensureAssignment(clerk.id, assignerRoleId, 'department');
    const window = (validFrom: Date) =>
      RoleAssignmentModel.updateOne(
        { userId: new Types.ObjectId(clerk.id), roleId: new Types.ObjectId(assignerRoleId) },
        { $set: { validFrom } },
      );
    await window(new Date(Date.now() + 86_400_000));
    await syncEmployeeTaskGrants();
    expect(await isMember(clerk.id)).toBe(false);
    await window(minutesAgo(1));
    await syncEmployeeTaskGrants();
    expect(await isMember(clerk.id)).toBe(true);
    await rbacService.removeAssignment(clerk.id, assignerRoleId, 'department');
    await syncEmployeeTaskGrants();
  });

  it('IT staff whose self-service has lapsed gain nothing', async () => {
    const lapsed = await mkUser('et-lapsed-x@ecms.local', {
      username: 'e-lapsed-x',
      name: { first: { ar: 'سيد', en: 'Sayed' }, last: { ar: 'مراد', en: 'Mourad' } },
      branchId: branchA,
      departmentId: deptA1,
    });
    await rbacService.ensureAssignment(lapsed, essRoleId, 'own');
    await RoleAssignmentModel.updateOne(
      { userId: new Types.ObjectId(lapsed), roleId: new Types.ObjectId(essRoleId) },
      { $set: { validTo: minutesAgo(1) } },
    );
    await syncEmployeeTaskGrants();
    expect(await isMember(lapsed)).toBe(false);
  });

  it('a role an administrator gave with the key keeps it, whatever the module does', async () => {
    await rbacService.ensureAssignment(clerk.id, viewerRoleId, 'branch');
    await syncEmployeeTaskGrants();
    expect((await as(clerk.token).get('')).status).toBe(200);
    await rbacService.removeAssignment(clerk.id, viewerRoleId, 'branch');
  });
});

// ── Notices and events ──────────────────────────────────────────────────────────────────────

describe('notices and events (design §7.5)', () => {
  it('the four notices reach exactly their recipients; the comment’s author gets none', async () => {
    const task = await given(secHead, [empX1, empX2]);
    // A task given: each assignee.
    expect(await recipients(ItEmployeeTaskTemplates.Assigned, task.id)).toEqual(ids(empX1, empX2));
    // An assignee added at edit: that one alone.
    const edit = await as(secHead.token).patch(`/${task.id}`, {
      version: task.version,
      assigneeUserIds: [empX1.id, empX2.id, empX3.id],
    });
    expect(edit.status, answer(edit)).toBe(200);
    expect(await recipients(ItEmployeeTaskTemplates.Assigned, task.id)).toEqual(
      ids(empX1, empX2, empX3),
    );
    // A comment: the creator and every assignee but its author.
    expect((await comment(empX1, task.id, 'هل نبدأ اليوم؟')).status).toBe(201);
    expect(await recipients(ItEmployeeTaskTemplates.Commented, task.id)).toEqual(
      ids(secHead, empX2, empX3),
    );
    expect(await told(ItEmployeeTaskTemplates.Commented, task.id, empX1.id)).toBe(0);
    // Every assignee finished: the creator alone.
    await finishAll(task.id, [empX1, empX2]);
    expect(await recipients(ItEmployeeTaskTemplates.AwaitingConfirmation, task.id)).toEqual([]);
    await finishAll(task.id, [empX3]);
    expect(await recipients(ItEmployeeTaskTemplates.AwaitingConfirmation, task.id)).toEqual(
      ids(secHead),
    );
    // A return: the assignees sent back.
    const back = await as(deptMgr.token).post(`/${task.id}/return`, {
      note: 'ينقص التقرير',
      assigneeUserIds: [empX2.id],
    });
    expect(back.status, answer(back)).toBe(200);
    expect(await recipients(ItEmployeeTaskTemplates.Returned, task.id)).toEqual(ids(empX2));
    // Worded in the recipient's own language, the actor's name in it: an English reader.
    const returned = await NotificationModel.findOne({
      templateKey: ItEmployeeTaskTemplates.Returned,
      'entityRef.entityId': task.id,
    })
      .lean()
      .exec();
    expect(returned?.body.en).toBe(`${deptMgr.name.en} returned «${task.title}»: ينقص التقرير`);
    // …and an Arabic one.
    const assigned = await NotificationModel.findOne({
      templateKey: ItEmployeeTaskTemplates.Assigned,
      'entityRef.entityId': task.id,
      recipientUserId: new Types.ObjectId(empX1.id),
    })
      .lean()
      .exec();
    expect(assigned?.body.ar).toBe(`أسند إليك ${secHead.name.ar} المهمة «${task.title}».`);
    expect(assigned?.title.ar).toBe(`مهمة جديدة: ${task.code}`);
  });

  it('a creator on their own task is told only what someone else did (§14)', async () => {
    const task = await given(secHead, [secHead, empX1]);
    // Assigned: the other assignee, never the creator who assigned themselves.
    expect(await recipients(ItEmployeeTaskTemplates.Assigned, task.id)).toEqual(ids(empX1));
    // A comment by the other assignee: the creator once — not once as creator and again as assignee.
    expect((await comment(empX1, task.id, 'بدأت في تجهيز الجهاز')).status).toBe(201);
    expect(await told(ItEmployeeTaskTemplates.Commented, task.id, secHead.id)).toBe(1);
    // The creator's own comment: the other assignee alone.
    expect((await comment(secHead, task.id, 'تمام، سأراجع الإعدادات')).status).toBe(201);
    expect(await told(ItEmployeeTaskTemplates.Commented, task.id, empX1.id)).toBe(1);
    expect(await told(ItEmployeeTaskTemplates.Commented, task.id, secHead.id)).toBe(1);
    // The creator finishes last: they are not told that everyone has finished.
    await finishAll(task.id, [empX1, secHead]);
    expect(await recipients(ItEmployeeTaskTemplates.AwaitingConfirmation, task.id)).toEqual([]);
    // Returned by the creator to both: the other assignee is told, the creator is not.
    const back = await as(secHead.token).post(`/${task.id}/return`, {
      note: 'نعيد الفحص معًا',
      assigneeUserIds: [empX1.id, secHead.id],
    });
    expect(back.status, answer(back)).toBe(200);
    expect(await recipients(ItEmployeeTaskTemplates.Returned, task.id)).toEqual(ids(empX1));
    // Someone else finishes last: now the creator is told.
    await finishAll(task.id, [secHead, empX1]);
    expect(await recipients(ItEmployeeTaskTemplates.AwaitingConfirmation, task.id)).toEqual(
      ids(secHead),
    );
  });

  it('an assignee who can no longer open the task is told nothing; another one still is', async () => {
    const leaving = await person('x4', {
      first: { ar: 'شريف', en: 'Sherif' },
      last: { ar: 'وهبة', en: 'Wahba' },
      branchId: branchA,
      departmentId: deptA1,
      sectionId: sectionX,
    });
    const task = await given(secHead, [empX2, leaving]);
    // Their self-service goes after they were assigned — as the HR-only confinement replaces it with
    // its HR half (§9) — and the page's key with it (§15), so the page now refuses them.
    await rbacService.removeAssignment(leaving.id, essRoleId, 'own');
    await syncEmployeeTaskGrants();
    expect((await as(leaving.token).get(`/${task.id}`)).status).toBe(403);
    expect((await comment(secHead, task.id, 'رمز الدخول الجديد في الظرف المغلق')).status).toBe(201);
    expect(await recipients(ItEmployeeTaskTemplates.Commented, task.id)).toEqual(ids(empX2));
    expect(await told(ItEmployeeTaskTemplates.Commented, task.id, leaving.id)).toBe(0);
  });

  it('created and statusChanged are in the outbox', async () => {
    const task = await given(secHead, [empX1]);
    const created = await outbox(ItEmployeeTaskEvents.Created, task.id);
    expect(created).toHaveLength(1);
    expect(created[0]?.payload).toEqual({
      taskId: task.id,
      code: task.code,
      assigneeUserIds: [empX1.id],
    });
    await step(empX1, task.id, 'working');
    await finishAll(task.id, [empX1]);
    expect((await as(secHead.token).post(`/${task.id}/confirm`, {})).status).toBe(200);
    const moves = (await outbox(ItEmployeeTaskEvents.StatusChanged, task.id)).map((row) => {
      const payload = row.payload as { from: string; to: string };
      return [payload.from, payload.to];
    });
    expect(moves).toEqual([
      ['new', 'inProgress'],
      ['inProgress', 'awaitingConfirmation'],
      ['awaitingConfirmation', 'confirmed'],
    ]);
  });
});
