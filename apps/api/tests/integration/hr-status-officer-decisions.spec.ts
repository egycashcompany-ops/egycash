// «تحديد موقف الموظفين» — the officer's API, against a real mongo and real RBAC
// (docs/12-planning/attendance-status-officers-design.md §4.2, §4.3, §4.5, §6).
//
// What a source-reading test cannot see: the key follows the groups AND the employee file — given
// on naming; taken back on removal, deactivation, delete, a suspension that keeps the login and an
// account switched off; given back on reinstatement, reactivation and a rehire with no reboot; put
// right at boot. The page lists exactly the days nobody has answered for, resolved the way the
// daily sheet resolves them. An outcome is a decision like any other — it lands on the sheet, waits
// for HR on an older day and comes undone by HR's revoke. And every refusal of §4.5 arrives in its
// order, with a code of its own. «إجازة» is a real leave (§4.6): approved by the officer in the
// same call, deducted, final, seen as taken by every reader of leave, and refused by the leave
// rules in their own names.
//
// Every role, account and employee below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  HrAttendanceSettingKeys,
  HrLeaveEvents,
  HrLeaveSettingKeys,
  HrLeaveTemplates,
  SettingKeys,
  platformPermissions,
  type AttendanceDecisionDto,
  type AttendanceDecisionSignalsDto,
  type AttendanceSheetRowDto,
  type EmployeeDto,
  type LeaveBalanceDto,
  type LeaveRequestDto,
  type LeaveTypeDto,
  type PageMeta,
  type StatusOfficerDayDto,
  type StatusOfficerDecisionResultDto,
  type StatusOfficerGroupDto,
  type StatusOfficerLeaveResultDto,
  type StatusOfficerLeaveTypeDto,
  type StatusOfficerMyGroupDto,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { SettingValueModel } from '../../src/platform/settings/setting-value.model';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  addDays,
  cairoToday,
  dateOnlyIso,
  isoWeekday,
  leaveYearOf,
} from '../../src/modules/hr/shared/business-date';
import {
  AttendanceDayModel,
  AttendanceDecisionModel,
  cairoInstant,
} from '../../src/modules/hr/attendance';
import {
  LeaveRequestModel,
  leaveRequestRepository,
} from '../../src/modules/hr/leave-management/leave-requests';
import { HolidayModel } from '../../src/modules/hr/work-calendar';
import { isOnApprovedLeave } from '../../src/platform/directory';
import {
  STATUS_OFFICER_ROLE,
  listingFromOf,
  resetOfficerRoleCache,
  syncOfficerGrants,
} from '../../src/modules/hr/attendance/status-officers';
import { type AuthContext } from '../../src/shared/types';
import { createNamedGroup, nameOfficers } from './helpers/named-officers';

const PASSWORD = 'Str0ng#Pass!';
const KEY = 'attendance.decideAsStatusOfficer';
const BASE = '/api/v1/hr/attendance/status-officers';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;
let phoneCounter = 62_000_000;
let nidCounter = 0;

interface Place {
  branchId: string;
  departmentId: string;
}
/** An employee with an active login under the suite's password: an officer, or one who could be. */
interface Person {
  emp: EmployeeDto;
  userId: string;
}

let JOB_TITLE_ID = '';
let A: Place; // the members' branch — the shipped settings
let B: Place; // the officers' branch, which no group covers by its filter
let C: Place; // the default working pattern switched off: nobody here has working hours
let D: Place; // a direct window of thirty days instead of seven

// Officers: alpha and beta on group 1, alpha alone on group 2, beta alone on group 3; gamma is the
// one whose grant comes and goes; delta is named nowhere.
let alpha: Person;
let beta: Person;
let gamma: Person;
let delta: Person;
// Members: a1–a6 in branch A by the filter; c1, d1 and alpha's own file by name; b1 on group 2.
let a1: EmployeeDto;
let a2: EmployeeDto;
let a3: EmployeeDto;
let a4: EmployeeDto;
let a5: EmployeeDto;
let a6: EmployeeDto;
let c1: EmployeeDto;
let d1: EmployeeDto;
let b1: EmployeeDto;
let e1: EmployeeDto; // in branch B and on no group
let group1: StatusOfficerGroupDto;
let group2: StatusOfficerGroupDto;
let group3: StatusOfficerGroupDto;

// The dates, picked from the calendar as it stands when the suite runs (see `beforeAll`).
let TODAY: Date;
let LISTING_FROM: Date;
let DIRECT: Date; // a workday inside the direct window of seven days
let OLD: Date; // workdays outside it, from here down, each one older than the last
let PROBE: Date;
let HOLIDAY_DAY: Date;
let Q1: Date;
let Q2: Date;
let WEEKEND: Date;

const iso = (day: Date): string => dateOnlyIso(day);

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-status-officer-decisions-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const login = async (identifier: string): Promise<string> => {
  await getCache().delByPrefix('rl:'); // keep strict auth rate-limits out of the way
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const tokenOf = (person: Person): Promise<string> => login(person.emp.code);

const nextPhone = (): string => `011${String(phoneCounter++).padStart(8, '0')}`;
/** The sequence's last digit is the gender the file reads off the national id: odd for a man. */
const nextNid = (female = false): string =>
  `290010202${String(100 + nidCounter++)}${female ? '2' : '1'}0`;

const regEmployee = async (
  place: Place,
  fullNameAr: string,
  female = false,
): Promise<EmployeeDto> => {
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: { fullNameAr, nationalId: nextNid(female), nationality: 'Egyptian' },
        contact: { primaryPhone: nextPhone() },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId: JOB_TITLE_ID,
        departmentId: place.departmentId,
        branchId: place.branchId,
        employmentType: 'fullTime',
        probationMonths: 0,
        startDate: '2024-01-01T00:00:00.000Z',
      },
      hiringDate: '2024-01-01T00:00:00.000Z',
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as EmployeeDto;
};

/** Accounts are provisioned with the employee and born `invited`: activated here, as elsewhere. */
const employeeLogin = async (place: Place, fullNameAr: string): Promise<Person> => {
  const emp = await regEmployee(place, fullNameAr);
  const reread = await request(app)
    .get(`/api/v1/hr/employees/${emp.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  const userId = String((reread.body.data as EmployeeDto).userId);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  return { emp, userId };
};

const settingsCtx = (): AuthContext => ({
  userId: adminId,
  sessionId: 'seed',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'setting.edit': 'organization' },
  permissionVersion: 1,
  isPrivileged: true,
});

/** Back to the declared default — by deleting the rows, and the cache with them. */
const resetSetting = async (key: string): Promise<void> => {
  await SettingValueModel.deleteMany({ key }).exec();
  await getCache().delByPrefix(`settings:${key}:`);
};

const holdsGrant = async (userId: string, scope: 'own' | 'branch' = 'own'): Promise<boolean> => {
  const role = await RoleModel.findOne({ key: STATUS_OFFICER_ROLE.key }).lean().exec();
  if (role === null) return false;
  return (
    (await RoleAssignmentModel.exists({
      userId: new Types.ObjectId(userId),
      roleId: role._id,
      scope,
      isDeleted: false,
    }).exec()) !== null
  );
};

const officerRoleId = async (): Promise<string> => {
  const role = await RoleModel.findOne({ key: STATUS_OFFICER_ROLE.key }).lean().exec();
  expect(role).not.toBeNull();
  return String((role as { _id: Types.ObjectId })._id);
};

/**
 * The event subscriptions run in-process, after the request that set them off has answered: the
 * grant is awaited, not assumed.
 */
const grantBecomes = (userId: string, held: boolean): Promise<void> =>
  vi.waitFor(async () => expect(await holdsGrant(userId)).toBe(held), {
    timeout: 10_000,
    interval: 50,
  });

const groupBody = (
  group: StatusOfficerGroupDto,
  changes: Partial<{ officerEmployeeIds: string[]; isActive: boolean }>,
): Record<string, unknown> => ({
  name: group.name,
  officerEmployeeIds: changes.officerEmployeeIds ?? group.officerEmployeeIds,
  filter: group.filter,
  includeEmployeeIds: group.includeEmployeeIds,
  excludeEmployeeIds: group.excludeEmployeeIds,
  isActive: changes.isActive ?? group.isActive,
  version: group.version,
});

const readGroup = async (id: string): Promise<StatusOfficerGroupDto> => {
  const res = await request(app)
    .get(`${BASE}/groups/${id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: StatusOfficerGroupDto }).data;
};

const createGroup = async (
  group: Parameters<typeof createNamedGroup>[0],
): Promise<StatusOfficerGroupDto> => readGroup(await createNamedGroup(group));

const updateGroup = async (
  group: StatusOfficerGroupDto,
  changes: Partial<{ officerEmployeeIds: string[]; isActive: boolean }>,
): Promise<StatusOfficerGroupDto> => {
  if (changes.officerEmployeeIds !== undefined) {
    await nameOfficers(group.id, changes.officerEmployeeIds);
    return readGroup(group.id);
  }
  const res = await request(app)
    .patch(`${BASE}/groups/${group.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(groupBody(group, changes));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: StatusOfficerGroupDto }).data;
};

const deleteGroup = async (group: StatusOfficerGroupDto): Promise<void> => {
  const res = await request(app)
    .delete(`${BASE}/groups/${group.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(204);
};

const myGroups = (token: string): request.Test =>
  request(app).get(`${BASE}/my-groups`).set('Authorization', `Bearer ${token}`);

const myDays = (token: string, query: Record<string, string | number> = {}): request.Test =>
  request(app).get(`${BASE}/my-days`).query(query).set('Authorization', `Bearer ${token}`);

/** One page of the officer's days, with its meta. */
const daysPage = async (
  token: string,
  query: Record<string, string | number>,
): Promise<{ items: StatusOfficerDayDto[]; meta: PageMeta }> => {
  const res = await myDays(token, query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const body = res.body as { data: StatusOfficerDayDto[]; meta: PageMeta };
  return { items: body.data, meta: body.meta };
};

/** Every listed day the query reaches, every page read, as `date code` — the order the page shows. */
const listed = async (
  token: string,
  query: Record<string, string | number> = {},
): Promise<string[]> => {
  const days: string[] = [];
  let page = 1;
  let totalPages = 1;
  let totalItems = 0;
  do {
    const result = await daysPage(token, { ...query, page, pageSize: 100 });
    days.push(...result.items.map((day) => `${day.date} ${day.employeeCode}`));
    ({ totalPages, totalItems } = result.meta);
    page += 1;
  } while (page <= totalPages);
  expect(days).toHaveLength(totalItems);
  return days;
};

const on = (day: Date, ...employees: EmployeeDto[]): string[] =>
  [...employees]
    .sort((x, y) => x.code.localeCompare(y.code))
    .map((employee) => `${iso(day)} ${employee.code}`);

const record = (token: string, body: Record<string, unknown>): request.Test =>
  request(app).post(`${BASE}/decisions`).set('Authorization', `Bearer ${token}`).send(body);

const outcome = (
  employee: EmployeeDto,
  day: Date,
  extra: Record<string, unknown> = { outcome: 'absent' },
): Record<string, unknown> => ({
  employeeId: employee.id,
  workDate: iso(day),
  reason: 'تحديد الموقف من مسؤول الموقف',
  ...extra,
});

const codeOf = (body: unknown): string => (body as { error?: { code?: string } }).error?.code ?? '';

/** A manager's or HR's decision, through their own route. */
const decide = async (
  employee: EmployeeDto,
  day: Date,
  type: string,
): Promise<AttendanceDecisionDto> => {
  const res = await request(app)
    .post('/api/v1/hr/attendance/decisions')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ employeeId: employee.id, workDate: iso(day), type, reason: 'قرار من الموارد البشرية' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as AttendanceDecisionDto;
};

const recompute = async (employee: EmployeeDto, day: Date): Promise<void> => {
  const res = await request(app)
    .post('/api/v1/hr/attendance/days/recompute')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ employeeId: employee.id, from: iso(day), to: iso(day) });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const sheetStatus = async (employee: EmployeeDto, day: Date, place: Place): Promise<string> => {
  const res = await request(app)
    .get('/api/v1/hr/attendance/days/sheet')
    .query({ date: iso(day), branchId: place.branchId, search: employee.code, pageSize: 100 })
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const line = (res.body.data as AttendanceSheetRowDto[]).find(
    (row) => row.employeeId === employee.id,
  );
  expect(line).toBeDefined();
  return (line as AttendanceSheetRowDto).status;
};

const employeeVersion = async (employee: EmployeeDto): Promise<number> => {
  const res = await request(app)
    .get(`/api/v1/hr/employees/${employee.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return (res.body.data as EmployeeDto).version;
};

const employmentAction = async (
  employee: EmployeeDto,
  body: Record<string, unknown>,
  kind: 'employment' | 'exit' | 'rehire' = 'employment',
): Promise<void> => {
  const res = await request(app)
    .post(`/api/v1/hr/employees/${employee.id}/actions/${kind}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ ...body, version: await employeeVersion(employee) });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
};

const setAccountStatus = async (userId: string, status: 'active' | 'suspended'): Promise<void> => {
  const user = await userService.getById(userId);
  await userService.changeStatus(userId, { status, version: user.__v }, adminId);
};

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
  const { user } = await userService.create(
    {
      email: 'sod-admin@ecms.local',
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  adminId = String(user._id);
  await userService.setPassword(adminId, PASSWORD, 'passwordReset');
  await userService.forceActivate(adminId);
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(settingsCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('sod-admin@ecms.local');

  const post = async (path: string, body: Record<string, unknown>): Promise<string> => {
    const res = await request(app)
      .post(`/api/v1/platform/${path}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  const place = async (code: string, en: string, ar: string): Promise<Place> => {
    const branchId = await post('branches', { code, name: { ar, en } });
    const departmentId = await post('departments', {
      code: `DEP-SO-${code}`,
      name: { ar: `عمليات ${ar}`, en: `Operations ${en}` },
      branchId,
    });
    return { branchId, departmentId };
  };
  A = await place('61', 'Officers A', 'فرع المواقف أ');
  B = await place('62', 'Officers B', 'فرع المواقف ب');
  C = await place('63', 'Officers C', 'فرع المواقف ج');
  D = await place('64', 'Officers D', 'فرع المواقف د');
  JOB_TITLE_ID = await post('job-titles', {
    code: 'JT-SO-1',
    name: { ar: 'أخصائي مواقف', en: 'Status specialist' },
    jobGrade: 'G5',
  });

  // Working times in force: this suite settles today once a one-minute shift is over, and tells a
  // branch with hours from one without. They ship switched off (`hr-attendance-scans-only.spec.ts`).
  await settingsService.set(settingsCtx(), {
    key: HrAttendanceSettingKeys.WorkingTimesEnabled,
    scope: 'organization',
    value: true,
  });

  // Branch C: nobody said when its people work. Branch D: a thirty-day direct window.
  await settingsService.set(settingsCtx(), {
    key: HrAttendanceSettingKeys.DefaultPatternEnabled,
    scope: 'branch',
    scopeRef: C.branchId,
    value: false,
  });
  await settingsService.set(settingsCtx(), {
    key: HrAttendanceSettingKeys.DecisionApprovalAfterDays,
    scope: 'branch',
    scopeRef: D.branchId,
    value: 30,
  });

  alpha = await employeeLogin(B, 'عادل منصور');
  beta = await employeeLogin(B, 'بهاء سليم');
  gamma = await employeeLogin(B, 'جيهان فكري');
  delta = await employeeLogin(B, 'دعاء ناصر');
  a1 = await regEmployee(A, 'أحمد فاروق');
  a2 = await regEmployee(A, 'بسمة علوان');
  a3 = await regEmployee(A, 'جمال رضوان');
  a4 = await regEmployee(A, 'دينا شوقي');
  a5 = await regEmployee(A, 'هاني مختار');
  a6 = await regEmployee(A, 'سميرة القاضي');
  c1 = await regEmployee(C, 'وليد الصاوي');
  d1 = await regEmployee(D, 'نادية حمدي');
  b1 = await regEmployee(B, 'كريم البنا');
  e1 = await regEmployee(B, 'رامي الدسوقي');

  group1 = await createGroup({
    name: 'مواقف الفرع أ',
    officerEmployeeIds: [alpha.emp.id, beta.emp.id],
    branchIds: [A.branchId],
    includeEmployeeIds: [c1.id, d1.id, alpha.emp.id],
  });
  group2 = await createGroup({
    name: 'مواقف الفرع ب',
    officerEmployeeIds: [alpha.emp.id],
    includeEmployeeIds: [b1.id],
  });
  group3 = await createGroup({
    name: 'ليست لعادل',
    officerEmployeeIds: [beta.emp.id],
    includeEmployeeIds: [a1.id],
  });

  // The dates. The listing starts on the 1st of the previous month, so at least 28 days back;
  // everything below sits inside it, on the calendar as seeded.
  TODAY = cairoToday();
  LISTING_FROM = listingFromOf(TODAY);
  const calendarRes = await request(app)
    .get(`/api/v1/hr/work-calendar?from=${iso(LISTING_FROM)}&to=${iso(TODAY)}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(calendarRes.status).toBe(200);
  const calendar = calendarRes.body.data as WorkCalendarDto;
  const holidays = new Set(calendar.holidays.map((holiday) => holiday.date.slice(0, 10)));
  const isHoliday = (day: Date): boolean => holidays.has(iso(day));
  const isWeekend = (day: Date): boolean => calendar.weekendDays.includes(isoWeekday(day));
  const back = (from: number, keep: (day: Date) => boolean): Date[] => {
    const out: Date[] = [];
    for (let day = addDays(TODAY, -from); day >= LISTING_FROM; day = addDays(day, -1)) {
      if (keep(day)) out.push(day);
    }
    return out;
  };
  const workday = (day: Date): boolean => !isWeekend(day) && !isHoliday(day);
  const direct = back(1, workday).find((day) => day >= addDays(TODAY, -6));
  const [old, probe, holidayDay, q1, q2] = back(10, workday);
  const [weekend] = back(1, (day) => isWeekend(day) && !isHoliday(day));
  for (const day of [direct, old, probe, holidayDay, q1, q2, weekend]) {
    expect(day, 'the calendar leaves too few days in the listing range').toBeDefined();
  }
  DIRECT = direct as Date;
  OLD = old as Date;
  PROBE = probe as Date;
  HOLIDAY_DAY = holidayDay as Date;
  Q1 = q1 as Date;
  Q2 = q2 as Date;
  WEEKEND = weekend as Date;
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the officer key follows the groups and the employee file', () => {
  let gammaGroup: StatusOfficerGroupDto;

  it('is nobody’s before a group names them, and nothing opens without it', async () => {
    expect(await holdsGrant(gamma.userId)).toBe(false);
    const token = await tokenOf(gamma);
    expect((await myGroups(token)).status).toBe(403);
    expect((await myDays(token)).status).toBe(403);
    expect((await record(token, outcome(a1, PROBE))).status).toBe(403);
  });

  it('is given on naming — at `own` scope, as the managed role — and opens the reads', async () => {
    // The groups made before the suite began named alpha and beta, and nobody else.
    expect(await holdsGrant(alpha.userId)).toBe(true);
    expect(await holdsGrant(beta.userId)).toBe(true);
    expect(await holdsGrant(delta.userId)).toBe(false);

    gammaGroup = await createGroup({
      name: 'مجموعة جيهان',
      officerEmployeeIds: [gamma.emp.id],
      includeEmployeeIds: [a1.id],
    });
    expect(await holdsGrant(gamma.userId)).toBe(true);
    const role = await RoleModel.findOne({ key: STATUS_OFFICER_ROLE.key }).lean().exec();
    expect(role?.permissionKeys).toEqual([KEY]);

    const res = await myGroups(await tokenOf(gamma));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body as { data: StatusOfficerMyGroupDto[] }).data).toEqual([
      { id: gammaGroup.id, name: 'مجموعة جيهان', memberCount: 1 },
    ]);
  });

  it('is taken back when the group stops naming them', async () => {
    gammaGroup = await updateGroup(gammaGroup, { officerEmployeeIds: [beta.emp.id] });
    expect(await holdsGrant(gamma.userId)).toBe(false);
    expect(await holdsGrant(beta.userId)).toBe(true);
    gammaGroup = await updateGroup(gammaGroup, { officerEmployeeIds: [gamma.emp.id] });
    expect(await holdsGrant(gamma.userId)).toBe(true);
    // Beta is still named on two other groups.
    expect(await holdsGrant(beta.userId)).toBe(true);
  });

  it('is taken back when the group is switched off, and given again when it is switched on', async () => {
    gammaGroup = await updateGroup(gammaGroup, { isActive: false });
    expect(await holdsGrant(gamma.userId)).toBe(false);
    gammaGroup = await updateGroup(gammaGroup, { isActive: true });
    expect(await holdsGrant(gamma.userId)).toBe(true);
  });

  it('stays while another group names them, and goes with the last of them', async () => {
    const second = await createGroup({
      name: 'مجموعة جيهان الثانية',
      officerEmployeeIds: [gamma.emp.id],
      includeEmployeeIds: [a2.id],
    });
    await deleteGroup(gammaGroup);
    expect(await holdsGrant(gamma.userId)).toBe(true);
    await deleteGroup(second);
    expect(await holdsGrant(gamma.userId)).toBe(false);

    gammaGroup = await createGroup({
      name: 'مجموعة جيهان الثالثة',
      officerEmployeeIds: [gamma.emp.id],
      includeEmployeeIds: [a1.id],
    });
    expect(await holdsGrant(gamma.userId)).toBe(true);
  });

  it('is put right at boot: a lost grant comes back, a stray one and an added key go', async () => {
    const roleId = await officerRoleId();
    // A sync that never ran, a grant given by hand, and a key added on the roles screen.
    expect(await rbacService.removeAssignment(gamma.userId, roleId, 'own')).toBe(true);
    await rbacService.ensureAssignment(delta.userId, roleId, 'own');
    await rbacService.ensureAssignment(delta.userId, roleId, 'branch');
    await RoleModel.updateOne(
      { key: STATUS_OFFICER_ROLE.key },
      { $addToSet: { permissionKeys: 'attendance.view' } },
    ).exec();

    // A fresh process: the role id and the key reset are cached per process.
    resetOfficerRoleCache();
    await syncOfficerGrants();

    expect(await holdsGrant(gamma.userId)).toBe(true);
    expect(await holdsGrant(delta.userId)).toBe(false);
    // The same role at another scope is an administrator's, and stays theirs.
    expect(await holdsGrant(delta.userId, 'branch')).toBe(true);
    const role = await RoleModel.findOne({ key: STATUS_OFFICER_ROLE.key }).lean().exec();
    expect(role?.permissionKeys).toEqual([KEY]);

    await rbacService.removeAssignment(delta.userId, roleId, 'branch');
  });

  it('goes with a suspension that keeps the login, and a grant left behind opens nothing', async () => {
    await employmentAction(gamma.emp, {
      type: 'suspend',
      reason: 'تحقيق إداري',
      disableLogin: false,
    });
    await grantBecomes(gamma.userId, false);

    // Put back behind the sync's back: the account still signs in, and every request asks again.
    await rbacService.ensureAssignment(gamma.userId, await officerRoleId(), 'own');
    const token = await tokenOf(gamma);
    const groups = await myGroups(token);
    expect(groups.status).toBe(200);
    expect((groups.body as { data: unknown[] }).data).toEqual([]);
    const page = await daysPage(token, {});
    expect(page.items).toEqual([]);
    expect(page.meta.totalItems).toBe(0);
    const refused = await record(token, outcome(a1, PROBE));
    expect(refused.status).toBe(403);
    expect(codeOf(refused.body)).toBe(ErrorCodes.STATUS_OFFICER_NOT_ELIGIBLE);

    await rbacService.removeAssignment(gamma.userId, await officerRoleId(), 'own');
  });

  it('comes back on reinstatement, with no reboot', async () => {
    await employmentAction(gamma.emp, { type: 'reinstate' });
    await grantBecomes(gamma.userId, true);
  });

  it('goes with the account switched off, and comes back with it switched on', async () => {
    await setAccountStatus(gamma.userId, 'suspended');
    await grantBecomes(gamma.userId, false);
    await setAccountStatus(gamma.userId, 'active');
    await grantBecomes(gamma.userId, true);
  });

  it('goes with an exit, and comes back with a rehire that reactivates the login', async () => {
    // The exit suspends the login; the group still names the officer, as nothing edits it.
    await employmentAction(gamma.emp, { type: 'resignation', eligibleForRehire: true }, 'exit');
    await grantBecomes(gamma.userId, false);
    // The rehire reactivates the login before it saves the employee, so the account's own event
    // still reads an exited employee: the rehire itself has to give the grant back.
    await employmentAction(
      gamma.emp,
      {
        type: 'rehire',
        terms: {
          jobTitleId: JOB_TITLE_ID,
          departmentId: B.departmentId,
          branchId: B.branchId,
          employmentType: 'fullTime',
          // A rehire starts on probation (an exited employee goes nowhere else), which serves.
          probationMonths: 3,
          startDate: new Date().toISOString(),
        },
        reactivateLogin: true,
      },
      'rehire',
    );
    await grantBecomes(gamma.userId, true);
  });
});

describe('the officer’s groups and unsettled days', () => {
  it('lists the reader’s own live, active groups — and none to a reader who is not an employee', async () => {
    const res = await myGroups(await tokenOf(alpha));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const groups = (res.body as { data: StatusOfficerMyGroupDto[] }).data;
    expect([...groups].sort((x, y) => x.name.localeCompare(y.name))).toEqual(
      [
        // a1–a6 by the filter; c1 and d1 by name. Alpha is a member too, and settles no day of their own.
        { id: group1.id, name: 'مواقف الفرع أ', memberCount: 8 },
        { id: group2.id, name: 'مواقف الفرع ب', memberCount: 1 },
      ].sort((x, y) => x.name.localeCompare(y.name)),
    );

    // The super-admin holds every key, the officer's among them, and serves nobody.
    const admin = await myGroups(adminToken);
    expect(admin.status).toBe(200);
    expect((admin.body as { data: unknown[] }).data).toEqual([]);
    expect((await daysPage(adminToken, {})).items).toEqual([]);
  });

  it('lists a day with no stored row, a stored «لا يوجد تسجيل» and a stored «غائب»', async () => {
    const token = await tokenOf(alpha);
    // a6 gets a row, concluded as the shipped setting concludes it.
    await recompute(a6, PROBE);
    const stored = await AttendanceDayModel.findOne({
      employeeId: new Types.ObjectId(a6.id),
      workDate: PROBE,
    })
      .lean()
      .exec();
    expect(stored?.status).toBe('noRecord');

    const probe = { from: iso(PROBE), to: iso(PROBE), pageSize: 100 };
    const byEmployee = async (): Promise<Map<string, StatusOfficerDayDto>> =>
      new Map((await daysPage(token, probe)).items.map((day) => [day.employeeId, day]));
    let days = await byEmployee();
    expect(days.get(a1.id)?.status).toBe('noRecord');
    expect(days.get(a6.id)?.status).toBe('noRecord');

    // The row names who, where they sit and what was expected — nothing from the file (§6).
    const row = days.get(a1.id) as StatusOfficerDayDto;
    expect(Object.keys(row).sort()).toEqual(
      [
        'employeeId',
        'employeeCode',
        'employeeName',
        'employeeBranch',
        'employeeDepartment',
        'employeeSection',
        'employeeJobTitle',
        'date',
        'status',
        'expectedStartAt',
        'expectedEndAt',
        'landsPendingHr',
        'leaveNeedsHr',
      ].sort(),
    );
    expect(row).toEqual({
      employeeId: a1.id,
      employeeCode: a1.code,
      employeeName: 'أحمد فاروق',
      employeeBranch: { ar: 'فرع المواقف أ', en: 'Officers A' },
      employeeDepartment: expect.objectContaining({ ar: 'عمليات فرع المواقف أ' }),
      employeeSection: null,
      employeeJobTitle: expect.objectContaining({ ar: 'أخصائي مواقف' }),
      date: iso(PROBE),
      status: 'noRecord',
      // The shipped working pattern, 09:00–17:00 Cairo.
      expectedStartAt: cairoInstant(PROBE, '09:00').toISOString(),
      expectedEndAt: cairoInstant(PROBE, '17:00').toISOString(),
      landsPendingHr: true,
      leaveNeedsHr: false, // a group's officer has the last word on a leave
    });

    // With absence counted, the same day concluded again reads «غائب» — and is still unsettled.
    await settingsService.set(settingsCtx(), {
      key: HrAttendanceSettingKeys.CountAbsence,
      scope: 'organization',
      value: true,
    });
    try {
      await recompute(a6, PROBE);
      days = await byEmployee();
      expect(days.get(a6.id)?.status).toBe('absent');
      // A day no row ever concluded is not an accusation, whatever the setting.
      expect(days.get(a1.id)?.status).toBe('noRecord');
    } finally {
      await resetSetting(HrAttendanceSettingKeys.CountAbsence);
    }
    expect((await byEmployee()).get(a6.id)?.status).toBe('noRecord');
  });

  it('leaves out a day with an approved or a waiting leave, a decision in force or waiting, and a frozen day', async () => {
    const leave = (employee: EmployeeDto, status: 'approved' | 'pendingHr') => ({
      employeeId: new Types.ObjectId(employee.id),
      employeeCode: employee.code,
      employeeName: 'موظف في إجازة',
      typeId: new Types.ObjectId(),
      typeCode: 'ANNUAL',
      status,
      startDate: PROBE,
      endDate: PROBE,
      days: 1,
    });
    await LeaveRequestModel.create([leave(a2, 'approved'), leave(a3, 'pendingHr')]);
    expect((await decide(a4, PROBE, 'markRest')).status).toBe('pendingHr');
    expect((await decide(d1, PROBE, 'markAbsent')).status).toBe('applied');
    await recompute(a5, PROBE);
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(a5.id), workDate: PROBE },
      { $set: { frozenAt: new Date() } },
    ).exec();

    expect(await listed(await tokenOf(alpha), { from: iso(PROBE), to: iso(PROBE) })).toEqual(
      on(PROBE, a1, a6, b1),
    );
  });

  it('never lists the reader’s own days, an uncovered employee or one with no working hours', async () => {
    const days = await listed(await tokenOf(alpha));
    const codes = new Set(days.map((day) => day.split(' ')[1]));
    expect(codes.has(alpha.emp.code)).toBe(false);
    expect(codes.has(e1.code)).toBe(false);
    expect(codes.has(c1.code)).toBe(false);
    expect(codes.has(a1.code)).toBe(true);
    expect(codes.has(b1.code)).toBe(true);
    // The same group's other officer settles alpha's days.
    const betaCodes = new Set((await listed(await tokenOf(beta))).map((day) => day.split(' ')[1]));
    expect(betaCodes.has(alpha.emp.code)).toBe(true);
  });

  it('leaves out the weekend and a holiday', async () => {
    const token = await tokenOf(alpha);
    expect(await listed(token, { from: iso(WEEKEND), to: iso(WEEKEND) })).toEqual([]);

    const day = { from: iso(HOLIDAY_DAY), to: iso(HOLIDAY_DAY) };
    expect(await listed(token, day)).toEqual(on(HOLIDAY_DAY, a1, a2, a3, a4, a5, a6, d1, b1));
    const res = await request(app)
      .post('/api/v1/hr/holidays')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: iso(HOLIDAY_DAY), name: { ar: 'عطلة اختبار', en: 'Test holiday' } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(await listed(token, day)).toEqual([]);
  });

  it('clamps the dates to the listing range: nothing after today, nothing before its start', async () => {
    const token = await tokenOf(alpha);
    const all = await listed(token, {
      from: iso(addDays(LISTING_FROM, -10)),
      to: iso(addDays(TODAY, 5)),
    });
    expect(all.length).toBeGreaterThan(0);
    const dates = all.map((day) => day.split(' ')[0] as string);
    expect(dates.every((date) => date >= iso(LISTING_FROM) && date <= iso(TODAY))).toBe(true);
    expect(await listed(token, { from: iso(addDays(TODAY, 1)) })).toEqual([]);
    expect(
      await listed(token, {
        from: iso(addDays(LISTING_FROM, -10)),
        to: iso(addDays(LISTING_FROM, -1)),
      }),
    ).toEqual([]);
  });

  it('narrows to the groups asked for, and refuses a group that is not the reader’s', async () => {
    const token = await tokenOf(alpha);
    const q1 = { from: iso(Q1), to: iso(Q1) };
    expect(await listed(token, { ...q1, groupId: group2.id })).toEqual(on(Q1, b1));
    expect(await listed(token, { ...q1, groupId: `${group1.id},${group2.id}` })).toEqual(
      await listed(token, q1),
    );

    for (const groupId of [group3.id, new Types.ObjectId().toString()]) {
      const res = await myDays(token, { ...q1, groupId });
      expect(res.status).toBe(403);
      expect(codeOf(res.body)).toBe(ErrorCodes.STATUS_OFFICER_GROUP_NOT_YOURS);
    }
  });

  it('searches by name and by code, the way the daily sheet does', async () => {
    const token = await tokenOf(alpha);
    const q1 = { from: iso(Q1), to: iso(Q1) };
    expect(await listed(token, { ...q1, search: 'سميرة' })).toEqual(on(Q1, a6));
    const byCode = await listed(token, { ...q1, search: a6.code });
    expect(byCode).toContain(`${iso(Q1)} ${a6.code}`);
    expect(byCode.every((day) => day.includes(a6.code))).toBe(true);
  });

  it('orders by date, newest first, then by code — and pages through that order', async () => {
    const token = await tokenOf(alpha);
    const range = { from: iso(Q2), to: iso(Q1) };
    const everyone = [a1, a2, a3, a4, a5, a6, d1, b1];
    const expected = [...on(Q1, ...everyone), ...on(Q2, ...everyone)];
    expect(await listed(token, range)).toEqual(expected);

    const seen: string[] = [];
    for (let page = 1; page <= 4; page += 1) {
      const { items, meta } = await daysPage(token, { ...range, page, pageSize: 5 });
      expect(meta).toEqual({ page, pageSize: 5, totalItems: 16, totalPages: 4 });
      seen.push(...items.map((day) => `${day.date} ${day.employeeCode}`));
    }
    expect(seen).toEqual(expected);
  });

  it('says, by the employee’s branch, which days an outcome would send to HR', async () => {
    const token = await tokenOf(alpha);
    const pendingHr = async (day: Date): Promise<Map<string, boolean>> =>
      new Map(
        (await daysPage(token, { from: iso(day), to: iso(day), pageSize: 100 })).items.map(
          (row) => [row.employeeId, row.landsPendingHr],
        ),
      );
    const old = await pendingHr(OLD);
    // Outside seven days, inside thirty.
    expect(old.get(a1.id)).toBe(true);
    expect(old.get(b1.id)).toBe(true);
    expect(old.get(d1.id)).toBe(false);
    const recent = await pendingHr(DIRECT);
    expect([...recent.values()].length).toBeGreaterThan(0);
    expect([...recent.values()].every((lands) => !lands)).toBe(true);
  });
});

describe('recording an outcome', () => {
  const decisions = new Map<string, StatusOfficerDecisionResultDto>();

  it('records each outcome as its decision, applied inside the window, and the sheet follows', async () => {
    const token = await tokenOf(alpha);
    const cases = [
      {
        employee: a1,
        extra: {
          outcome: 'present',
          inAt: cairoInstant(DIRECT, '09:00').toISOString(),
          outAt: cairoInstant(DIRECT, '17:00').toISOString(),
        },
        type: 'markPresent',
        status: 'present',
      },
      { employee: a2, extra: { outcome: 'absent' }, type: 'markAbsent', status: 'absent' },
      { employee: a3, extra: { outcome: 'rest' }, type: 'markRest', status: 'dayOff' },
      {
        employee: a4,
        extra: { outcome: 'substitute', substituteFor: iso(WEEKEND) },
        type: 'markSubstitute',
        status: 'substituteDay',
      },
      { employee: a5, extra: { outcome: 'mission' }, type: 'markMission', status: 'mission' },
    ] as const;
    for (const { employee, extra, type, status } of cases) {
      const res = await record(token, outcome(employee, DIRECT, extra));
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const result = (res.body as { data: StatusOfficerDecisionResultDto }).data;
      expect(Object.keys(result).sort()).toEqual(['decision', 'outcome']);
      expect(result.outcome).toBe(extra.outcome);
      expect(result.decision).toMatchObject({
        employeeId: employee.id,
        workDate: iso(DIRECT),
        type,
        status: 'applied',
        source: 'statusOfficer',
        decidedBy: alpha.userId,
      });
      decisions.set(employee.id, result);

      const stored = await AttendanceDecisionModel.findById(result.decision.id).lean().exec();
      expect(stored?.type, type).toBe(type);
      expect(stored?.source, type).toBe('statusOfficer');
      expect(await sheetStatus(employee, DIRECT, A), type).toBe(status);
    }

    const left = await listed(token, { from: iso(DIRECT), to: iso(DIRECT) });
    for (const employee of [a1, a2, a3, a4, a5]) {
      expect(left).not.toContain(`${iso(DIRECT)} ${employee.code}`);
    }
  });

  it('writes the decision’s audit row, with the source', async () => {
    const decision = decisions.get(a1.id)?.decision as AttendanceDecisionDto;
    const trail = () =>
      AuditLogModel.find({
        'entityRef.moduleId': 'hr',
        'entityRef.entityType': 'attendanceDayDecision',
        'entityRef.entityId': decision.id,
      })
        .lean()
        .exec();
    await vi.waitFor(async () => expect(await trail()).toHaveLength(1));
    const rows = await trail();
    expect(rows.map((row) => row.action)).toEqual(['attendanceDecision']);
    const [row] = rows;
    expect(String(row?.actor.userId)).toBe(alpha.userId);
    expect(row?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'source', new: 'statusOfficer' }),
        expect.objectContaining({ field: 'type', new: 'markPresent' }),
      ]),
    );
  });

  it('sends an older day to HR’s queue, and the day leaves the page', async () => {
    const token = await tokenOf(alpha);
    const res = await record(token, outcome(a1, OLD));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { decision } = (res.body as { data: StatusOfficerDecisionResultDto }).data;
    expect(decision.status).toBe('pendingHr');
    expect(decision.source).toBe('statusOfficer');

    const queue = await request(app)
      .get('/api/v1/hr/attendance/decisions')
      .query({ status: 'pendingHr', employeeId: a1.id, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(queue.status, JSON.stringify(queue.body)).toBe(200);
    expect((queue.body.data as AttendanceDecisionDto[]).map((row) => row.id)).toContain(
      decision.id,
    );

    expect(await listed(token, { from: iso(OLD), to: iso(OLD) })).not.toContain(
      `${iso(OLD)} ${a1.code}`,
    );
    // Waiting is not in force: with no scan the sheet still reads the day as absent.
    expect(await sheetStatus(a1, OLD, A)).toBe('absent');
  });

  it('lists the day again once HR revokes the outcome', async () => {
    const decision = decisions.get(a1.id)?.decision as AttendanceDecisionDto;
    const res = await request(app)
      .post(`/api/v1/hr/attendance/decisions/${decision.id}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'تبيّن أن الموظف لم يحضر', version: decision.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await listed(await tokenOf(alpha), { from: iso(DIRECT), to: iso(DIRECT) })).toContain(
      `${iso(DIRECT)} ${a1.code}`,
    );
  });

  it('is left out of the review signals — settling days is the officer’s job', async () => {
    const res = await request(app)
      .get('/api/v1/hr/attendance/decisions/signals')
      .query({ from: iso(LISTING_FROM), to: iso(TODAY) })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const deciders = (res.body.data as AttendanceDecisionSignalsDto).managers.map(
      (manager) => manager.decidedBy,
    );
    expect(deciders).toContain(adminId);
    expect(deciders).not.toContain(alpha.userId);
  });

  it('is not refused for the scope of the key', async () => {
    // Beta holds the key only through a role an administrator gave at branch scope — branch B,
    // where none of the members are. The groups decide; the scope is never read.
    const roleId = await officerRoleId();
    await rbacService.removeAssignment(beta.userId, roleId, 'own');
    const branchRole = await rbacService.createRole(
      {
        name: { en: 'Status officers (branch)', ar: 'مسؤولو المواقف (فرع)' },
        permissionKeys: [KEY],
      },
      adminId,
    );
    await rbacService.ensureAssignment(beta.userId, String(branchRole._id), 'branch');
    const token = await tokenOf(beta);

    expect(await listed(token, { from: iso(DIRECT), to: iso(DIRECT) })).toContain(
      `${iso(DIRECT)} ${a6.code}`,
    );
    const res = await record(token, outcome(a6, DIRECT));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  });

  it('refuses, in the order a caller meets them, each with a code of its own', async () => {
    const token = await tokenOf(alpha);
    const refusal = async (body: Record<string, unknown>, as = token) => {
      const res = await record(as, body);
      return { status: res.status, code: codeOf(res.body) };
    };

    // 1 — a key holder who is not a serving employee.
    expect(await refusal(outcome(a1, PROBE), adminToken)).toEqual({
      status: 403,
      code: ErrorCodes.STATUS_OFFICER_NOT_ELIGIBLE,
    });
    // 2 — nobody the groups cover, an id that names nobody alike; before the date is looked at.
    const notCovered = { status: 403, code: ErrorCodes.STATUS_OFFICER_NOT_COVERED };
    expect(await refusal(outcome(e1, PROBE))).toEqual(notCovered);
    expect(
      await refusal({ ...outcome(e1, PROBE), employeeId: new Types.ObjectId().toString() }),
    ).toEqual(notCovered);
    expect(await refusal(outcome(e1, addDays(TODAY, 1)))).toEqual(notCovered);
    // 3 — their own day.
    expect(await refusal(outcome(alpha.emp, PROBE))).toEqual({
      status: 403,
      code: ErrorCodes.STATUS_OFFICER_OWN_DAY,
    });
    // 4 — a day the page does not list: tomorrow, and the day before the range begins.
    const outOfRange = { status: 422, code: ErrorCodes.STATUS_OFFICER_DAY_OUT_OF_RANGE };
    expect(await refusal(outcome(a1, addDays(TODAY, 1)))).toEqual(outOfRange);
    expect(await refusal(outcome(a1, addDays(LISTING_FROM, -1)))).toEqual(outOfRange);
    // 5 — payroll froze it.
    expect(await refusal(outcome(a5, PROBE))).toEqual({
      status: 422,
      code: ErrorCodes.STATUS_OFFICER_DAY_FROZEN,
    });
    // 6 — settled since the page loaded: another officer answered it...
    const settled = { status: 409, code: ErrorCodes.STATUS_OFFICER_DAY_SETTLED };
    expect(await refusal(outcome(a6, DIRECT))).toEqual(settled);
    // ...or a punch arrived.
    expect(await listed(token, { from: iso(DIRECT), to: iso(DIRECT) })).toContain(
      `${iso(DIRECT)} ${b1.code}`,
    );
    const punch = await request(app)
      .post('/api/v1/hr/attendance/punches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: b1.id, at: cairoInstant(DIRECT, '09:05').toISOString() });
    expect(punch.status, JSON.stringify(punch.body)).toBe(201);
    expect(await refusal(outcome(b1, DIRECT))).toEqual(settled);
    expect(await listed(token, { from: iso(DIRECT), to: iso(DIRECT) })).not.toContain(
      `${iso(DIRECT)} ${b1.code}`,
    );

    // Nothing was written by any of them: alpha's six outcomes above are all there are.
    expect(
      await AttendanceDecisionModel.countDocuments({
        decidedBy: new Types.ObjectId(alpha.userId),
      }).exec(),
    ).toBe(6);
  });

  it('refuses a malformed body or query with a 400', async () => {
    const token = await tokenOf(alpha);
    const bodies: Record<string, unknown>[] = [
      { ...outcome(a2, Q1), reason: '' },
      { ...outcome(a2, Q1), outcome: 'leave' },
      { ...outcome(a2, Q1), leaveTypeId: new Types.ObjectId().toString() },
      { ...outcome(a2, Q1), outcome: 'present' },
      { ...outcome(a2, Q1), inAt: cairoInstant(Q1, '09:00').toISOString() },
      { ...outcome(a2, Q1), outcome: 'substitute' },
      { ...outcome(a2, Q1), substituteFor: iso(WEEKEND) },
      { ...outcome(a2, Q1), type: 'markAbsent' },
      { ...outcome(a2, Q1), employeeId: 'not-an-id' },
    ];
    for (const body of bodies) {
      expect((await record(token, body)).status, JSON.stringify(body)).toBe(400);
    }
    for (const query of [{ groupId: 'not-an-id' }, { pageSize: 1000 }, { sort: 'date' }]) {
      expect((await myDays(token, query)).status, JSON.stringify(query)).toBe(400);
    }
    // None of it reached the day.
    expect(await listed(token, { from: iso(Q1), to: iso(Q1) })).toContain(`${iso(Q1)} ${a2.code}`);
  });

  it('refuses a caller without the key, on every route', async () => {
    const token = await tokenOf(delta);
    expect((await myGroups(token)).status).toBe(403);
    expect((await myDays(token)).status).toBe(403);
    expect((await record(token, outcome(a2, Q1))).status).toBe(403);
  });
});

describe('recording «أخرى»', () => {
  it('settles the day with its comment, which HR reads and the employee does not', async () => {
    const own = await employeeLogin(A, 'هشام الجندي');
    await createGroup({
      name: 'مواقف أخرى',
      officerEmployeeIds: [alpha.emp.id],
      includeEmployeeIds: [own.emp.id],
    });
    const token = await tokenOf(alpha);
    const comment = 'تدريب في البنك المركزي';
    const refused = await record(
      token,
      outcome(own.emp, DIRECT, { outcome: 'other', reason: ' ' }),
    );
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);

    const res = await record(
      token,
      outcome(own.emp, DIRECT, { outcome: 'other', reason: comment }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((res.body as { data: StatusOfficerDecisionResultDto }).data.decision).toMatchObject({
      type: 'markOther',
      status: 'applied',
      reason: comment,
      source: 'statusOfficer',
    });

    const read = async <T>(path: string, as: string): Promise<T[]> => {
      const got = await request(app)
        .get(`/api/v1/hr/attendance/days/${path}`)
        .set('Authorization', `Bearer ${as}`);
      expect(got.status, JSON.stringify(got.body)).toBe(200);
      return (got.body as { data: T[] }).data;
    };
    const date = iso(DIRECT);
    const sheet = `sheet?date=${date}&search=${own.emp.code}&pageSize=100`;
    const period = `from=${date}&to=${date}`;
    const other = { status: 'other' };
    expect(await read<AttendanceSheetRowDto>(sheet, adminToken)).toMatchObject([
      { ...other, comment },
    ]);
    expect(
      await read(`employee-period?${period}&employeeId=${own.emp.id}`, adminToken),
    ).toMatchObject([{ ...other, comment }]);
    // Their own screens say «أخرى», never what an officer wrote about them.
    const theirs = await tokenOf(own);
    for (const path of [
      `me/period?${period}`,
      `employee-period?${period}&employeeId=${own.emp.id}`,
      sheet,
    ]) {
      expect(await read(path, theirs), path).toMatchObject([{ ...other, comment: null }]);
    }

    // Revoked, or still waiting for HR, it is not in force: neither the status nor its comment.
    const { decision } = (res.body as { data: StatusOfficerDecisionResultDto }).data;
    const revoked = await request(app)
      .post(`/api/v1/hr/attendance/decisions/${decision.id}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'سُجّلت على موظف آخر', version: decision.version });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    const waiting = await record(
      token,
      outcome(own.emp, OLD, { outcome: 'other', reason: comment }),
    );
    expect((waiting.body as { data: StatusOfficerDecisionResultDto }).data.decision.status).toBe(
      'pendingHr',
    );
    const silent = [{ status: 'absent', comment: null }];
    expect(await read(sheet, adminToken)).toMatchObject(silent);
    expect(await read(sheet.replace(date, iso(OLD)), adminToken)).toMatchObject(silent);
  });
});

describe('recording «إجازة»', () => {
  // Branch E works 00:00–00:01, so its people's shift is over for all but the first minute of the
  // day: today can be an unsettled day — and recorded as leave — whenever the suite runs.
  let E: Place;
  let TYPES: LeaveTypeDto[] = [];
  const LEAVE_REASON = 'إجازة بعلم مدير الإدارة';
  // l1 and l2 sign in, so the notice that their leave was approved has somebody to reach.
  let l1: Person; // a past day inside the window
  let l2: Person; // today
  let l3: EmployeeDto; // the refusals and the leave-types list, never recorded
  let l4: EmployeeDto; // a woman
  let l5: EmployeeDto; // with too little balance
  let l6: EmployeeDto; // over an approved leave
  let l7: EmployeeDto; // over a completed leave
  let l8: EmployeeDto; // two officers at once
  let l9: EmployeeDto; // a second officer held until the first one's leave completed
  const heard: { name: string; requestId: string; step: string | undefined }[] = [];

  const typeId = (code: string): string => {
    const type = TYPES.find((candidate) => candidate.code === code);
    expect(type, code).toBeDefined();
    return (type as LeaveTypeDto).id;
  };

  const leaveBody = (employee: EmployeeDto, day: Date, code: string): Record<string, unknown> =>
    outcome(employee, day, { outcome: 'leave', leaveTypeId: typeId(code), reason: LEAVE_REASON });

  const leaveTypes = (token: string, employee: EmployeeDto, day: Date): request.Test =>
    request(app)
      .get(`${BASE}/my-days/${employee.id}/leave-types`)
      .query({ date: iso(day) })
      .set('Authorization', `Bearer ${token}`);

  const offeredCodes = async (
    token: string,
    employee: EmployeeDto,
    day: Date,
  ): Promise<string[]> => {
    const res = await leaveTypes(token, employee, day);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { data: StatusOfficerLeaveTypeDto[] }).data.map((type) => type.code).sort();
  };

  /** The refusal's status, code and the rules its details name. */
  const refusal = async (
    body: Record<string, unknown>,
  ): Promise<{ status: number; code: string; rules: string[] }> => {
    const res = await record(await tokenOf(alpha), body);
    const details = (res.body as { error?: { details?: { code: string }[] } }).error?.details;
    return {
      status: res.status,
      code: codeOf(res.body),
      rules: (details ?? []).map((detail) => detail.code),
    };
  };

  /** The employee's ANNUAL balance in the leave-year of `day`. */
  const annualOn = async (employee: EmployeeDto, day: Date): Promise<LeaveBalanceDto> => {
    const res = await request(app)
      .get(`/api/v1/hr/employees/${employee.id}/leave-balances`)
      .query({ year: leaveYearOf(day) })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = (res.body.data as LeaveBalanceDto[]).find(
      (balance) => balance.typeCode === 'ANNUAL',
    );
    expect(row, `${employee.code} has an ANNUAL balance in ${leaveYearOf(day)}`).toBeDefined();
    return row as LeaveBalanceDto;
  };

  const adjustAnnual = async (employee: EmployeeDto, day: Date, days: number): Promise<void> => {
    const res = await request(app)
      .post(`/api/v1/hr/employees/${employee.id}/leave-balances/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        typeId: typeId('ANNUAL'),
        year: leaveYearOf(day),
        days,
        reason: 'ضبط رصيد للاختبار',
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };

  /**
   * A member of branch E with a balance to take leave from: the grant on hire lands after the
   * registration has answered, and in the first days of the leave year (25 December) the direct
   * window reaches into last year, which that grant does not cover.
   */
  const withBalance = async (employee: EmployeeDto): Promise<EmployeeDto> => {
    await vi.waitFor(
      async () => expect((await annualOn(employee, TODAY)).granted).toBeGreaterThan(0),
      { timeout: 10_000, interval: 100 },
    );
    if (leaveYearOf(DIRECT) !== leaveYearOf(TODAY)) await adjustAnnual(employee, DIRECT, 5);
    return employee;
  };

  const leaveType = async (code: string, changes: Partial<LeaveTypeDto>): Promise<LeaveTypeDto> => {
    // A copy of CASUAL — a day off drawn from the ANNUAL balance — with one thing changed.
    const config: Record<string, unknown> = { ...TYPES.find((type) => type.code === 'CASUAL') };
    for (const key of ['id', 'code', 'name', 'active', 'version', 'createdAt', 'updatedAt']) {
      delete config[key];
    }
    const res = await request(app)
      .post('/api/v1/hr/leave-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...config, ...changes, code, name: { ar: `نوع ${code}`, en: `Type ${code}` } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data as LeaveTypeDto;
  };

  const leaveRequest = async (id: string): Promise<LeaveRequestDto> => {
    const res = await request(app)
      .get(`/api/v1/hr/leave-requests/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.data as LeaveRequestDto;
  };

  const storedStatus = async (employee: EmployeeDto, day: Date): Promise<string | undefined> =>
    (
      await AttendanceDayModel.findOne({
        employeeId: new Types.ObjectId(employee.id),
        workDate: day,
      })
        .lean()
        .exec()
    )?.status;

  const told = (template: string, requestId: string, userId?: string): Promise<number> =>
    NotificationModel.countDocuments({
      ...(userId === undefined ? {} : { recipientUserId: new Types.ObjectId(userId) }),
      templateKey: template,
      'entityRef.entityId': requestId,
    }).exec();

  /**
   * Everything a recorded «إجازة» leaves behind (§4.6): the request marked as the officer's, one
   * approval by the officer, the day on leave on the stored row and on the sheet, off the
   * officer's page, the events in their order, and the employee told it was approved — nobody
   * told it awaits them. A past day is completed and taken from the balance at once; today stays
   * `active`, its day reserved, until tonight's job completes it, as any leave approved for today.
   */
  const expectRecorded = async (
    person: Person,
    day: Date,
    result: StatusOfficerLeaveResultDto,
    before: LeaveBalanceDto,
  ): Promise<void> => {
    const { emp } = person;
    const ended = day.getTime() < TODAY.getTime();
    expect(Object.keys(result).sort()).toEqual(['awaitsHr', 'leaveRequestId', 'outcome']);
    expect(result).toMatchObject({ outcome: 'leave', awaitsHr: false });
    const id = result.leaveRequestId;

    const leave = await leaveRequest(id);
    expect(leave).toMatchObject({
      employeeId: emp.id,
      typeCode: 'REGULAR',
      status: ended ? 'completed' : 'active',
      recordedBy: 'statusOfficer',
      substitute: null,
      startDate: iso(day),
      endDate: iso(day),
      days: 1,
      reason: LEAVE_REASON,
      pendingStep: null,
      approvalTrail: null,
      createdBy: alpha.userId,
    });
    expect(leave.approvals).toEqual([
      {
        step: 'officer',
        deciderUserId: alpha.userId,
        decision: 'approved',
        comment: null,
        at: expect.any(String),
      },
    ]);

    const after = await annualOn(emp, day);
    expect(after.consumed - before.consumed).toBe(ended ? 1 : 0);
    expect(after.reserved - before.reserved).toBe(ended ? 0 : 1);

    await vi.waitFor(async () => expect(await storedStatus(emp, day)).toBe('onLeave'), {
      timeout: 10_000,
      interval: 100,
    });
    expect(await sheetStatus(emp, day, E)).toBe('onLeave');
    expect(await listed(await tokenOf(alpha), { from: iso(day), to: iso(day) })).not.toContain(
      `${iso(day)} ${emp.code}`,
    );

    await vi.waitFor(() =>
      expect(
        heard
          .filter((event) => event.requestId === id)
          .map((event) => (event.step === undefined ? event.name : `${event.name}:${event.step}`)),
      ).toEqual([
        HrLeaveEvents.Requested,
        `${HrLeaveEvents.Decided}:officer`,
        HrLeaveEvents.Started,
        ...(ended ? [HrLeaveEvents.Ended] : []),
      ]),
    );
    await vi.waitFor(async () =>
      expect(await told(HrLeaveTemplates.RequestApproved, id, person.userId)).toBe(1),
    );
    expect(await told(HrLeaveTemplates.RequestSubmitted, id)).toBe(0);
  };

  beforeAll(async () => {
    for (const name of [
      HrLeaveEvents.Requested,
      HrLeaveEvents.Decided,
      HrLeaveEvents.Started,
      HrLeaveEvents.Ended,
    ]) {
      subscribe(name, `status-officer-leave-spec:${name}`, (envelope) => {
        const payload = envelope.payload as { requestId: string; step?: string };
        heard.push({ name, requestId: payload.requestId, step: payload.step });
      });
    }

    const post = async (path: string, body: Record<string, unknown>): Promise<string> => {
      const res = await request(app)
        .post(`/api/v1/platform/${path}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return (res.body as { data: { id: string } }).data.id;
    };
    const branchId = await post('branches', {
      code: '65',
      name: { ar: 'فرع المواقف هـ', en: 'Officers E' },
    });
    const departmentId = await post('departments', {
      code: 'DEP-SO-65',
      name: { ar: 'عمليات فرع المواقف هـ', en: 'Operations Officers E' },
      branchId,
    });
    E = { branchId, departmentId };
    for (const [key, value] of [
      [HrAttendanceSettingKeys.DefaultPatternStartTime, '00:00'],
      [HrAttendanceSettingKeys.DefaultPatternEndTime, '00:01'],
    ] as const) {
      await settingsService.set(settingsCtx(), { key, scope: 'branch', scopeRef: branchId, value });
    }

    const typesRes = await request(app)
      .get('/api/v1/hr/leave-types')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(typesRes.status).toBe(200);
    TYPES = typesRes.body.data as LeaveTypeDto[];
    // Banked, like CASUAL, but each outside E-9 in one way of its own.
    TYPES.push(
      await leaveType('SO-CERT', { requiresAttachment: true }),
      await leaveType('SO-STATUS', { affectsEmployeeStatus: true, allowHalfDay: false }),
      await leaveType('SO-FEMALE', { gender: 'female' }),
    );
    const off = await leaveType('SO-OFF', {});
    const deactivated = await request(app)
      .patch(`/api/v1/hr/leave-types/${off.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false, version: off.version });
    expect(deactivated.status, JSON.stringify(deactivated.body)).toBe(200);
    TYPES.push(deactivated.body.data as LeaveTypeDto);

    l1 = await employeeLogin(E, 'ليلى عبد الحميد');
    l2 = await employeeLogin(E, 'لطفي البدري');
    l3 = await regEmployee(E, 'لبيب الشافعي');
    l4 = await regEmployee(E, 'لمياء حسنين', true);
    l5 = await regEmployee(E, 'لؤي السعدني');
    l6 = await regEmployee(E, 'لينا المهدي', true);
    l7 = await regEmployee(E, 'لقمان رشدي');
    l8 = await regEmployee(E, 'لبنى الجارحي', true);
    l9 = await regEmployee(E, 'لطفية الصاوي', true);
    for (const employee of [l1.emp, l2.emp, l3, l4, l5, l6, l7, l8, l9]) {
      await withBalance(employee);
    }

    await createGroup({
      name: 'مواقف الفرع هـ',
      officerEmployeeIds: [alpha.emp.id, beta.emp.id],
      branchIds: [E.branchId],
    });
  }, 240_000);

  it('records a past day inside the window as a leave the officer approved, completed and deducted', async () => {
    const before = await annualOn(l1.emp, DIRECT);
    expect(await listed(await tokenOf(alpha), { from: iso(DIRECT), to: iso(DIRECT) })).toContain(
      `${iso(DIRECT)} ${l1.emp.code}`,
    );
    const res = await record(await tokenOf(alpha), leaveBody(l1.emp, DIRECT, 'REGULAR'));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const result = (res.body as { data: StatusOfficerLeaveResultDto }).data;
    await expectRecorded(l1, DIRECT, result, before);

    // Audited as any leave is, under the request: filed, with who recorded it, and decided at the
    // officer's step.
    const id = result.leaveRequestId;
    const trail = () =>
      AuditLogModel.find({
        'entityRef.moduleId': 'hr',
        'entityRef.entityType': 'leaveRequest',
        'entityRef.entityId': id,
      })
        .lean()
        .exec();
    await vi.waitFor(async () => expect(await trail()).toHaveLength(2));
    const rows = await trail();
    expect(rows.map((row) => row.action).sort()).toEqual(['leaveDecision', 'leaveRequest']);
    for (const row of rows) expect(String(row.actor.userId)).toBe(alpha.userId);
    expect(rows.flatMap((row) => row.changes)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'recordedBy', new: 'statusOfficer' }),
        expect.objectContaining({ field: 'step', new: 'officer' }),
      ]),
    );
  });

  it('records today as any leave for today, active until tonight, which nothing gives back or files again', async () => {
    // Today must be a working day for the leave to count one: off the weekend and no holiday,
    // whatever the calendar says on the day the suite runs, and put back afterwards.
    const calendarRes = await request(app)
      .get(`/api/v1/hr/work-calendar?from=${iso(TODAY)}&to=${iso(TODAY)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(calendarRes.status).toBe(200);
    const calendar = calendarRes.body.data as WorkCalendarDto;
    const holidays = await HolidayModel.find({ date: TODAY, isDeleted: false }).lean().exec();
    try {
      if (calendar.weekendDays.includes(isoWeekday(TODAY))) {
        await settingsService.set(settingsCtx(), {
          key: HrLeaveSettingKeys.WeekendDays,
          scope: 'organization',
          value: calendar.weekendDays.filter((day) => day !== isoWeekday(TODAY)),
        });
      }
      await HolidayModel.updateMany(
        { _id: { $in: holidays.map((holiday) => holiday._id) } },
        { $set: { isDeleted: true } },
      ).exec();

      const before = await annualOn(l2.emp, TODAY);
      const res = await record(await tokenOf(alpha), leaveBody(l2.emp, TODAY, 'REGULAR'));
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const result = (res.body as { data: StatusOfficerLeaveResultDto }).data;
      await expectRecorded(l2, TODAY, result, before);

      // Active until tonight's job, as any leave approved for today, and final all the same
      // (E-8): an early return is refused, and the day stays taken.
      const leave = await leaveRequest(result.leaveRequestId);
      const back = await request(app)
        .post(`/api/v1/hr/leave-requests/${leave.id}/return`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ actualReturnDate: iso(TODAY), version: leave.version });
      expect(back.status, JSON.stringify(back.body)).toBe(422);
      expect(codeOf(back.body)).toBe(ErrorCodes.BUSINESS_RULE_VIOLATION);
      expect((await leaveRequest(leave.id)).status).toBe('active');

      // Taken for every reader of an active leave: the employee's own leave form refuses the day
      // as an overlap, so it is not taken from the balance twice; the team calendar lists the
      // leave; and fleet's driver availability reads him as on leave.
      const own = await request(app)
        .post('/api/v1/hr/leave-requests')
        .set('Authorization', `Bearer ${await tokenOf(l2)}`)
        .send({ typeId: typeId('CASUAL'), startDate: iso(TODAY), endDate: iso(TODAY) });
      expect(own.status, JSON.stringify(own.body)).toBe(422);
      const ownRules = (own.body as { error: { details?: { code: string }[] } }).error.details;
      expect((ownRules ?? []).map((rule) => rule.code)).toContain('overlap');
      expect(
        await LeaveRequestModel.countDocuments({
          employeeId: new Types.ObjectId(l2.emp.id),
        }).exec(),
      ).toBe(1);
      const teamCalendar = await request(app)
        .get('/api/v1/hr/leave-calendar')
        .query({ from: iso(TODAY), to: iso(TODAY) })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(teamCalendar.status, JSON.stringify(teamCalendar.body)).toBe(200);
      const spans = teamCalendar.body.data as LeaveRequestDto[];
      expect(spans.map((span) => span.id)).toContain(leave.id);
      expect(await isOnApprovedLeave(l2.emp.id, TODAY)).toBe(true);
    } finally {
      await resetSetting(HrLeaveSettingKeys.WeekendDays);
      await HolidayModel.updateMany(
        { _id: { $in: holidays.map((holiday) => holiday._id) } },
        { $set: { isDeleted: false } },
      ).exec();
    }
  });

  it('lists the leave types the officer may record, and none where «إجازة» is not offered', async () => {
    const token = await tokenOf(alpha);
    const res = await leaveTypes(token, l3, DIRECT);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const offered = (res.body as { data: StatusOfficerLeaveTypeDto[] }).data;
    // Active, from a balance, not changing the status, no attachment, open to his gender (E-9);
    // only who, never a figure or the gender itself (§6).
    expect(offered.map((type) => type.code).sort()).toEqual(['CASUAL', 'REGULAR']);
    const regular = TYPES.find((type) => type.code === 'REGULAR') as LeaveTypeDto;
    expect(offered.find((type) => type.code === 'REGULAR')).toEqual({
      id: regular.id,
      code: 'REGULAR',
      name: { ar: regular.name.ar, en: regular.name.en },
    });
    // A woman is offered the type kept for women as well.
    expect(await offeredCodes(token, l4, DIRECT)).toEqual(['CASUAL', 'REGULAR', 'SO-FEMALE']);

    // None outside the direct window, none tomorrow and none before the listing range.
    for (const day of [OLD, addDays(TODAY, 1), addDays(LISTING_FROM, -1)]) {
      expect(await offeredCodes(token, l3, day), iso(day)).toEqual([]);
    }
    // The window is the employee's branch's: thirty days in branch D reach the older day.
    expect(await offeredCodes(token, d1, OLD)).toEqual(['CASUAL', 'REGULAR']);

    // Asked as the write asks: an uncovered employee, the reader's own file, a reader who is not
    // a serving employee, and one without the key.
    const refused = async (as: string, employee: EmployeeDto) => {
      const answer = await leaveTypes(as, employee, DIRECT);
      return { status: answer.status, code: codeOf(answer.body) };
    };
    expect(await refused(token, e1)).toEqual({
      status: 403,
      code: ErrorCodes.STATUS_OFFICER_NOT_COVERED,
    });
    expect(await refused(token, alpha.emp)).toEqual({
      status: 403,
      code: ErrorCodes.STATUS_OFFICER_OWN_DAY,
    });
    expect(await refused(adminToken, l3)).toEqual({
      status: 403,
      code: ErrorCodes.STATUS_OFFICER_NOT_ELIGIBLE,
    });
    expect(await refused(await tokenOf(delta), l3)).toEqual({
      status: 403,
      code: ErrorCodes.FORBIDDEN,
    });
    // A query or a path that is not one is a 400.
    const bad = await request(app)
      .get(`${BASE}/my-days/${l3.id}/leave-types`)
      .query({ date: 'today' })
      .set('Authorization', `Bearer ${token}`);
    expect(bad.status).toBe(400);
    const noDate = await request(app)
      .get(`${BASE}/my-days/${l3.id}/leave-types`)
      .set('Authorization', `Bearer ${token}`);
    expect(noDate.status).toBe(400);
    const badId = await request(app)
      .get(`${BASE}/my-days/not-an-id/leave-types`)
      .query({ date: iso(DIRECT) })
      .set('Authorization', `Bearer ${token}`);
    expect(badId.status).toBe(400);
  });

  it('refuses «إجازة» outside the direct window, and a type the officer is not offered', async () => {
    expect(await refusal(leaveBody(l3, OLD, 'REGULAR'))).toEqual({
      status: 422,
      code: ErrorCodes.STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW,
      rules: [],
    });
    // The window is asked before the type (§4.5): an older day is refused for its date, whatever
    // type was chosen.
    expect(await refusal(leaveBody(l3, OLD, 'SICK'))).toEqual({
      status: 422,
      code: ErrorCodes.STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW,
      rules: [],
    });

    // Outside E-9, each with its reason in the details: the seeded certificate and unpaid types,
    // and banked types that need a certificate, change the status, are kept for women or are off.
    const notOffered = (rule: string) => ({
      status: 422,
      code: ErrorCodes.STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED,
      rules: [rule],
    });
    expect(await refusal(leaveBody(l3, DIRECT, 'SICK'))).toEqual(notOffered('requiresAttachment'));
    expect(await refusal(leaveBody(l3, DIRECT, 'UNPAID'))).toEqual(notOffered('noBalance'));
    // «سنوية» is the balance the two are taken from, not a leave to record (leave design L11).
    expect(await refusal(leaveBody(l3, DIRECT, 'ANNUAL'))).toEqual(notOffered('balanceOnly'));
    expect(await refusal(leaveBody(l3, DIRECT, 'SO-CERT'))).toEqual(
      notOffered('requiresAttachment'),
    );
    expect(await refusal(leaveBody(l3, DIRECT, 'SO-STATUS'))).toEqual(notOffered('affectsStatus'));
    expect(await refusal(leaveBody(l3, DIRECT, 'SO-FEMALE'))).toEqual(notOffered('gender'));
    expect(await refusal(leaveBody(l3, DIRECT, 'SO-OFF'))).toEqual(notOffered('inactive'));
    // An id that names no type has no reason to name.
    expect(
      await refusal({
        ...leaveBody(l3, DIRECT, 'REGULAR'),
        leaveTypeId: new Types.ObjectId().toString(),
      }),
    ).toEqual({ status: 422, code: ErrorCodes.STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED, rules: [] });

    // Nothing was written, and the day still waits.
    expect(
      await LeaveRequestModel.countDocuments({ employeeId: new Types.ObjectId(l3.id) }).exec(),
    ).toBe(0);
    expect(await listed(await tokenOf(alpha), { from: iso(DIRECT), to: iso(DIRECT) })).toContain(
      `${iso(DIRECT)} ${l3.code}`,
    );

    // Both come after step 6: a day that already has an outcome is answered as settled before its
    // date or the type is looked at.
    const rest = await record(await tokenOf(alpha), outcome(l3, OLD, { outcome: 'rest' }));
    expect(rest.status, JSON.stringify(rest.body)).toBe(201);
    expect(await refusal(leaveBody(l3, OLD, 'SICK'))).toEqual({
      status: 409,
      code: ErrorCodes.STATUS_OFFICER_DAY_SETTLED,
      rules: [],
    });
  });

  it('refuses what the leave rules refuse, each rule named in the details', async () => {
    // Too little balance: the annual days are gone, and both types draw on them.
    const full = await annualOn(l5, DIRECT);
    await adjustAnnual(l5, DIRECT, -full.available);
    // A day of a closed year is taken from the current one when its own has nothing left (leave
    // design L12), so in the leave year's first days that balance is emptied too.
    if (leaveYearOf(DIRECT) !== leaveYearOf(TODAY)) {
      await adjustAnnual(l5, TODAY, -(await annualOn(l5, TODAY)).available);
    }
    for (const code of ['REGULAR', 'CASUAL']) {
      const refused = await refusal(leaveBody(l5, DIRECT, code));
      expect({ status: refused.status, code: refused.code }, code).toEqual({
        status: 422,
        code: ErrorCodes.BUSINESS_RULE_VIOLATION,
      });
      expect(refused.rules, code).toContain('balance');
    }
    expect((await annualOn(l5, DIRECT)).reserved).toBe(full.reserved);

    // Over another leave of the day — an approved one, and a completed one. Each was approved a moment ago and its recompute has not
    // landed, so the stored row still says nobody answered and the day passes the officer's own
    // re-check: the leave rules are what refuse it.
    for (const [employee, status] of [
      [l6, 'approved'],
      [l7, 'completed'],
    ] as const) {
      await recompute(employee, DIRECT);
      await LeaveRequestModel.create({
        employeeId: new Types.ObjectId(employee.id),
        employeeCode: employee.code,
        employeeName: 'موظف في إجازة',
        typeId: new Types.ObjectId(typeId('CASUAL')),
        typeCode: 'CASUAL',
        status,
        startDate: DIRECT,
        endDate: DIRECT,
        days: 1,
      });
      expect(await listed(await tokenOf(alpha), { from: iso(DIRECT), to: iso(DIRECT) })).toContain(
        `${iso(DIRECT)} ${employee.code}`,
      );
      expect(await refusal(leaveBody(employee, DIRECT, 'REGULAR')), status).toEqual({
        status: 422,
        code: ErrorCodes.BUSINESS_RULE_VIOLATION,
        rules: ['overlap'],
      });
      expect(
        await LeaveRequestModel.countDocuments({
          employeeId: new Types.ObjectId(employee.id),
        }).exec(),
        status,
      ).toBe(1);
    }
  });

  it('leaves one leave completed and one rejected when two officers save the same day at once', async () => {
    const before = await annualOn(l8, DIRECT);
    // Both requests are held at the insert until both have got there, so both have passed every
    // check before either is written — the instant the step-6 re-check cannot close (§3.1).
    const insert = leaveRequestRepository.create.bind(leaveRequestRepository);
    let arrived = 0;
    let bothArrived = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      bothArrived = resolve;
    });
    const held = vi
      .spyOn(leaveRequestRepository, 'create')
      .mockImplementation(async (data, meta) => {
        arrived += 1;
        if (arrived === 2) bothArrived();
        await Promise.race([gate, new Promise((resolve) => setTimeout(resolve, 10_000))]);
        return insert(data, meta);
      });
    let answers: request.Response[];
    try {
      answers = await Promise.all([
        record(await tokenOf(alpha), leaveBody(l8, DIRECT, 'REGULAR')),
        record(await tokenOf(beta), leaveBody(l8, DIRECT, 'REGULAR')),
      ]);
    } finally {
      held.mockRestore();
    }
    expect(arrived).toBe(2);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    const loser = answers.find((answer) => answer.status === 409) as request.Response;
    expect(codeOf(loser.body)).toBe(ErrorCodes.STATUS_OFFICER_DAY_SETTLED);

    // The loser's request stays as a trace for HR, its reservation released; the day is taken once.
    const rows = await LeaveRequestModel.find({ employeeId: new Types.ObjectId(l8.id) })
      .lean()
      .exec();
    expect(rows.map((row) => row.status).sort()).toEqual(['completed', 'rejected']);
    const rejected = rows.find((row) => row.status === 'rejected');
    expect(rejected?.cancelReason).toBe('conflicting concurrent request');
    const winner = answers.find((answer) => answer.status === 201) as request.Response;
    expect(String(rows.find((row) => row.status === 'completed')?._id)).toBe(
      (winner.body as { data: StatusOfficerLeaveResultDto }).data.leaveRequestId,
    );
    const after = await annualOn(l8, DIRECT);
    expect(after.consumed - before.consumed).toBe(1);
    expect(after.reserved).toBe(before.reserved);
  });

  it('refuses the later of two officers when the earlier one’s leave completed while it was held', async () => {
    const before = await annualOn(l9, DIRECT);
    const [alphaToken, betaToken] = [await tokenOf(alpha), await tokenOf(beta)];
    // Beta's request has passed every check and is held at the insert until alpha's leave for the
    // same day is recorded and completed. Its re-check then meets a `completed` leave, which
    // the overlap counts too (§4.6 step 4): the blocking statuses alone would let it through.
    const insert = leaveRequestRepository.create.bind(leaveRequestRepository);
    let calls = 0;
    let reached = (): void => undefined;
    const atInsert = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = vi
      .spyOn(leaveRequestRepository, 'create')
      .mockImplementation(async (data, meta) => {
        calls += 1;
        if (calls === 1) {
          reached();
          await Promise.race([gate, new Promise((resolve) => setTimeout(resolve, 10_000))]);
        }
        return insert(data, meta);
      });
    let first: request.Response;
    let second: request.Response;
    try {
      const later = record(betaToken, leaveBody(l9, DIRECT, 'REGULAR')).then((res) => res);
      await Promise.race([atInsert, later]);
      first = await record(alphaToken, leaveBody(l9, DIRECT, 'REGULAR'));
      release();
      second = await later;
    } finally {
      release();
      held.mockRestore();
    }
    expect(calls).toBe(2);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const winner = (first.body as { data: StatusOfficerLeaveResultDto }).data.leaveRequestId;
    expect((await leaveRequest(winner)).status).toBe('completed');
    expect(second.status, JSON.stringify(second.body)).toBe(409);
    expect(codeOf(second.body)).toBe(ErrorCodes.STATUS_OFFICER_DAY_SETTLED);

    const rows = await LeaveRequestModel.find({ employeeId: new Types.ObjectId(l9.id) })
      .lean()
      .exec();
    expect(rows.map((row) => row.status).sort()).toEqual(['completed', 'rejected']);
    expect(String(rows.find((row) => row.status === 'completed')?._id)).toBe(winner);
    expect(rows.find((row) => row.status === 'rejected')?.cancelReason).toBe(
      'conflicting concurrent request',
    );
    const after = await annualOn(l9, DIRECT);
    expect(after.consumed - before.consumed).toBe(1);
    expect(after.reserved).toBe(before.reserved);
  });
});
