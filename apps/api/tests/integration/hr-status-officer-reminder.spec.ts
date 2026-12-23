// «مسؤولو المواقف» — the officer's morning count, against a real mongo, real RBAC and the real
// notification platform (docs/12-planning/attendance-status-officers-design.md §4.7).
//
// What a stubbed read cannot see: the task the manifest declares is the one the scheduler runs; it
// tells each serving officer — an employee, through the login linked to them — how many of their
// employees' days nobody has answered for, up to yesterday, with the template seeded at boot and a
// link to their page; the number is the one their page lists to yesterday; and nothing reaches an
// officer whose groups give them nothing to settle, who is suspended, whose login is not active
// yet, or whose only group is switched off or deleted. A second run the same day sends nothing new.
//
// Every role, account and employee below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  HrAttendanceSettingKeys,
  SettingKeys,
  notificationTargetPath,
  platformPermissions,
  type EmployeeDto,
  type PageMeta,
  type StatusOfficerDayDto,
  type StatusOfficerGroupDto,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  addDays,
  cairoToday,
  dateOnlyIso,
  isoWeekday,
} from '../../src/modules/hr/shared/business-date';
import { AttendanceDayModel } from '../../src/modules/hr/attendance';
import { LeaveRequestModel } from '../../src/modules/hr/leave-management/leave-requests';
import { listingFromOf } from '../../src/modules/hr/attendance/status-officers';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/hr/attendance/status-officers';
const TASK = 'hr.attendance.statusOfficerReminder';
const TEMPLATE = 'hr.attendance.statusOfficerDaysWaiting';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;
let phoneCounter = 63_000_000;
let nidCounter = 0;

interface Place {
  branchId: string;
  departmentId: string;
}
/** An employee with an active login under the suite's password. */
interface Person {
  emp: EmployeeDto;
  userId: string;
}

let JOB_TITLE_ID = '';
let A: Place; // the members' branch
let B: Place; // the officers' branch, which no group covers by its filter

// alpha: groups 1 and 2, which both cover m1. beta: group 1, which names beta's own file too.
// gamma: suspended with the login kept. delta: only an inactive group. epsilon: only a deleted
// group. zeta: a group whose one member joined today. eta: named on group 1, login never activated.
let alpha: Person;
let beta: Person;
let gamma: Person;
let delta: Person;
let epsilon: Person;
let zeta: Person;
let eta: EmployeeDto;
let etaUserId: string;
let m1: EmployeeDto;
let m2: EmployeeDto;
let n1: EmployeeDto; // joined today

let TODAY: Date;
let YESTERDAY: Date;
/** The range's workdays up to yesterday, newest first: what a member nobody answered for leaves. */
const WORKDAYS: Date[] = [];
let DECIDED: Date; // m1's day with an HR decision
let ON_LEAVE: Date; // m2's day on a waiting leave

const iso = (day: Date): string => dateOnlyIso(day);

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-status-officer-reminder-test-${Date.now()}`;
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
const nextNid = (): string => `290010203${String(100 + nidCounter++)}10`;

const regEmployee = async (
  place: Place,
  fullNameAr: string,
  since = '2024-01-01T00:00:00.000Z',
): Promise<EmployeeDto> => {
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: { fullNameAr, nationalId: nextNid(), nationality: 'Egyptian' },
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
        startDate: since,
      },
      hiringDate: since,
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

const createGroup = async (body: {
  name: string;
  officerEmployeeIds: string[];
  branchIds?: string[];
  includeEmployeeIds?: string[];
}): Promise<StatusOfficerGroupDto> => {
  const res = await request(app)
    .post(`${BASE}/groups`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: body.name,
      officerEmployeeIds: body.officerEmployeeIds,
      filter: { branchIds: body.branchIds ?? [] },
      includeEmployeeIds: body.includeEmployeeIds ?? [],
      excludeEmployeeIds: [],
      isActive: true,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { data: StatusOfficerGroupDto }).data;
};

const switchOff = async (group: StatusOfficerGroupDto): Promise<void> => {
  const res = await request(app)
    .patch(`${BASE}/groups/${group.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: group.name,
      officerEmployeeIds: group.officerEmployeeIds,
      filter: group.filter,
      includeEmployeeIds: group.includeEmployeeIds,
      excludeEmployeeIds: group.excludeEmployeeIds,
      isActive: false,
      version: group.version,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const deleteGroup = async (group: StatusOfficerGroupDto): Promise<void> => {
  const res = await request(app)
    .delete(`${BASE}/groups/${group.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(204);
};

/** The officer's page, every page of it read, as `date code`. */
const listed = async (token: string, query: Record<string, string> = {}): Promise<string[]> => {
  const days: string[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const res = await request(app)
      .get(`${BASE}/my-days`)
      .query({ ...query, page, pageSize: 100 })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = res.body as { data: StatusOfficerDayDto[]; meta: PageMeta };
    days.push(...body.data.map((day) => `${day.date} ${day.employeeCode}`));
    totalPages = body.meta.totalPages;
    page += 1;
  } while (page <= totalPages);
  return days;
};

const employeeVersion = async (employee: EmployeeDto): Promise<number> => {
  const res = await request(app)
    .get(`/api/v1/hr/employees/${employee.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return (res.body.data as EmployeeDto).version;
};

/** The task, as the scheduler runs it: the platform's run-now route (inline in tests). */
const runTask = async (): Promise<void> => {
  const res = await request(app)
    .post(`/api/v1/platform/scheduled-tasks/${TASK}/run`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(204);
};

const notices = async () =>
  NotificationModel.find({ templateKey: TEMPLATE }).sort({ createdAt: 1 }).lean().exec();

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
      email: 'sor-admin@ecms.local',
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
  adminToken = await login('sor-admin@ecms.local');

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
      code: `DEP-SOR-${code}`,
      name: { ar: `عمليات ${ar}`, en: `Operations ${en}` },
      branchId,
    });
    return { branchId, departmentId };
  };
  A = await place('71', 'Reminder A', 'فرع التذكير أ');
  B = await place('72', 'Reminder B', 'فرع التذكير ب');
  JOB_TITLE_ID = await post('job-titles', {
    code: 'JT-SOR-1',
    name: { ar: 'أخصائي تذكير', en: 'Reminder specialist' },
    jobGrade: 'G5',
  });

  TODAY = cairoToday();
  YESTERDAY = addDays(TODAY, -1);

  alpha = await employeeLogin(B, 'عاطف مرسي');
  beta = await employeeLogin(B, 'بثينة رشدي');
  gamma = await employeeLogin(B, 'جلال عزمي');
  delta = await employeeLogin(B, 'داليا حسني');
  epsilon = await employeeLogin(B, 'إيهاب نصار');
  zeta = await employeeLogin(B, 'زينب عاشور');
  eta = await regEmployee(B, 'إيناس طلعت');
  // Eta's login is provisioned with the file and left `invited`: named, and not acting yet.
  const etaFile = await request(app)
    .get(`/api/v1/hr/employees/${eta.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  etaUserId = String((etaFile.body.data as EmployeeDto).userId);
  expect((await userService.getById(etaUserId)).status).toBe('invited');
  m1 = await regEmployee(A, 'محمود الشريف');
  m2 = await regEmployee(A, 'منى الحفناوي');
  n1 = await regEmployee(A, 'نبيل الجمال', `${iso(TODAY)}T00:00:00.000Z`);

  await createGroup({
    name: 'تذكير الفرع أ',
    officerEmployeeIds: [alpha.emp.id, beta.emp.id, eta.id],
    // n1 is in branch A too, but joined today: nothing of theirs is counted up to yesterday.
    branchIds: [A.branchId],
    includeEmployeeIds: [beta.emp.id],
  });
  await createGroup({
    name: 'تذكير إضافي',
    officerEmployeeIds: [alpha.emp.id],
    includeEmployeeIds: [m1.id],
  });
  await createGroup({
    name: 'تذكير جلال',
    officerEmployeeIds: [gamma.emp.id],
    includeEmployeeIds: [m1.id],
  });
  await switchOff(
    await createGroup({
      name: 'تذكير موقوف',
      officerEmployeeIds: [delta.emp.id],
      includeEmployeeIds: [m1.id],
    }),
  );
  await deleteGroup(
    await createGroup({
      name: 'تذكير محذوف',
      officerEmployeeIds: [epsilon.emp.id],
      includeEmployeeIds: [m2.id],
    }),
  );
  await createGroup({
    name: 'تذكير اليوم',
    officerEmployeeIds: [zeta.emp.id],
    includeEmployeeIds: [n1.id],
  });

  // Gamma is suspended with the login kept: the account still signs in, and serves nobody.
  const suspended = await request(app)
    .post(`/api/v1/hr/employees/${gamma.emp.id}/actions/employment`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      type: 'suspend',
      reason: 'تحقيق إداري',
      disableLogin: false,
      version: await employeeVersion(gamma.emp),
    });
  expect(suspended.status, JSON.stringify(suspended.body)).toBe(201);

  // The workdays of the range up to yesterday, on the calendar as seeded: a member nobody
  // answered for leaves each of them unsettled.
  const from = listingFromOf(TODAY);
  const calendarRes = await request(app)
    .get(`/api/v1/hr/work-calendar?from=${iso(from)}&to=${iso(TODAY)}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(calendarRes.status).toBe(200);
  const calendar = calendarRes.body.data as WorkCalendarDto;
  const holidays = new Set(calendar.holidays.map((holiday) => holiday.date.slice(0, 10)));
  for (let day = YESTERDAY; day >= from; day = addDays(day, -1)) {
    if (!calendar.weekendDays.includes(isoWeekday(day)) && !holidays.has(iso(day))) {
      WORKDAYS.push(day);
    }
  }
  expect(WORKDAYS.length, 'the calendar leaves too few workdays in the range').toBeGreaterThan(2);
  DECIDED = WORKDAYS[0] as Date;
  ON_LEAVE = WORKDAYS[1] as Date;

  // A decided day of m1 and a waiting leave of m2: each settles one day of the range.
  const decided = await request(app)
    .post('/api/v1/hr/attendance/decisions')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      employeeId: m1.id,
      workDate: iso(DECIDED),
      type: 'markAbsent',
      reason: 'قرار من الموارد البشرية',
    });
  expect(decided.status, JSON.stringify(decided.body)).toBe(201);
  await LeaveRequestModel.create({
    employeeId: new Types.ObjectId(m2.id),
    employeeCode: m2.code,
    employeeName: 'موظف في إجازة',
    typeId: new Types.ObjectId(),
    typeCode: 'ANNUAL',
    status: 'pendingHr',
    startDate: ON_LEAVE,
    endDate: ON_LEAVE,
    days: 1,
  });

  // n1's day today, concluded «لا يوجد تسجيل» as a late branch recompute would leave it: unsettled
  // now on the page, whatever the hour the suite runs at, and still not the reminder's to count.
  await AttendanceDayModel.create({
    employeeId: new Types.ObjectId(n1.id),
    workDate: TODAY,
    status: 'noRecord',
    branchId: new Types.ObjectId(A.branchId),
    computedAt: new Date(),
  });
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the morning count of the days waiting for each status officer', () => {
  it('is declared to the scheduler as the manifest writes it', async () => {
    const res = await request(app)
      .get('/api/v1/platform/scheduled-tasks')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(
      (res.body as { data: { key: string }[] }).data.find((task) => task.key === TASK),
    ).toMatchObject({ cron: '20 6 * * *', ownerService: 'hr', status: 'active' });
  });

  it('tells each serving officer with days waiting, once, through their login, linking their page', async () => {
    expect(await notices()).toHaveLength(0);
    await runTask();

    const sent = await notices();
    // Alpha and beta, nobody else.
    expect(sent.map((notice) => String(notice.recipientUserId)).sort()).toEqual(
      [alpha.userId, beta.userId].sort(),
    );

    const workdays = WORKDAYS.length;
    // Alpha: m1 (one day decided), m2 (one day on a waiting leave) and beta's file. m1 is in both
    // of alpha's groups and still counts once a day.
    const ofAlpha = sent.find((notice) => String(notice.recipientUserId) === alpha.userId);
    expect(ofAlpha).toMatchObject({
      templateKey: TEMPLATE,
      data: { count: String(3 * workdays - 2) },
      entityRef: {
        moduleId: 'hr',
        entityType: 'attendanceStatusDecisions',
        entityId: alpha.emp.id,
      },
      idempotencyKey: `${TEMPLATE}:${alpha.userId}:${iso(TODAY)}`,
    });
    expect(ofAlpha?.title).toEqual({
      ar: 'أيام بانتظار تحديد الموقف',
      en: 'Days waiting for a status',
    });
    expect(ofAlpha?.body.ar).toBe(
      `أيام موظفيك بدون موقف: ${String(3 * workdays - 2)} — حدّد موقفهم.`,
    );
    expect(
      notificationTargetPath(
        ofAlpha?.entityRef as { moduleId: string; entityType: string; entityId: string },
        String(ofAlpha?._id),
      ),
    ).toBe('/attendance/status-decisions');

    // Beta: m1 and m2, never beta's own days, which alpha counted above.
    const ofBeta = sent.find((notice) => String(notice.recipientUserId) === beta.userId);
    expect(ofBeta).toMatchObject({
      data: { count: String(2 * workdays - 2) },
      entityRef: { entityId: beta.emp.id },
      idempotencyKey: `${TEMPLATE}:${beta.userId}:${iso(TODAY)}`,
    });
  });

  it('promises exactly what the officer’s page lists up to yesterday', async () => {
    const sent = await notices();
    for (const officer of [alpha, beta]) {
      const notice = sent.find((row) => String(row.recipientUserId) === officer.userId);
      const days = await listed(await tokenOf(officer), { to: iso(YESTERDAY) });
      expect(notice?.data.count).toBe(String(days.length));
    }
    // The decided day and the waiting leave are on neither.
    const alphaDays = new Set(await listed(await tokenOf(alpha), { to: iso(YESTERDAY) }));
    expect(alphaDays.has(`${iso(DECIDED)} ${m1.code}`)).toBe(false);
    expect(alphaDays.has(`${iso(ON_LEAVE)} ${m2.code}`)).toBe(false);
    expect(alphaDays.has(`${iso(DECIDED)} ${m2.code}`)).toBe(true);
  });

  it('does not count today, though the page lists it', async () => {
    // Zeta's one member joined today. While working times are off, as they ship, today is not over
    // before midnight, so it is not listed at all.
    const workingTimes = (value: boolean): Promise<unknown> =>
      settingsService.set(settingsCtx(), {
        key: HrAttendanceSettingKeys.WorkingTimesEnabled,
        scope: 'organization',
        value,
      });
    expect(await listed(await tokenOf(zeta))).toEqual([]);
    // With them in force, today is concluded unsettled once its hours end: listed, and not counted.
    await workingTimes(true);
    try {
      expect(await listed(await tokenOf(zeta))).toEqual([`${iso(TODAY)} ${n1.code}`]);
    } finally {
      await workingTimes(false);
    }
    const sent = await notices();
    expect(sent.some((notice) => String(notice.recipientUserId) === zeta.userId)).toBe(false);
  });

  it('tells nobody suspended, nobody on an inactive or a deleted group alone, and no login not yet active', async () => {
    const recipients = new Set((await notices()).map((notice) => String(notice.recipientUserId)));
    expect(recipients.has(gamma.userId)).toBe(false);
    expect(recipients.has(delta.userId)).toBe(false);
    expect(recipients.has(epsilon.userId)).toBe(false);
    expect(recipients.has(etaUserId)).toBe(false);
  });

  it('sends nothing new on a second run the same day', async () => {
    const before = await notices();
    await runTask();
    const after = await notices();
    expect(after.map((notice) => String(notice._id))).toEqual(
      before.map((notice) => String(notice._id)),
    );
    expect(after.map((notice) => notice.data)).toEqual(before.map((notice) => notice.data));
  });
});
