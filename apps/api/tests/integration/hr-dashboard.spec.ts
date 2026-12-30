// The HR manager's home page: every figure is the count of the list it opens, and nobody sees a panel
// or a branch they could not open there. Runs against an in-memory Mongo replica set (MONGO_TEST_URI
// overrides). Every name is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  EMPLOYEE_ATTENTION_FILTERS,
  EMPLOYEE_EXIT_TYPES,
  EMPLOYEE_SERVICE_BANDS,
  HR_DAY_PARTS,
  SettingKeys,
  addDaysYmd,
  cairoDayStart,
  cairoYmd,
  platformPermissions,
  ymdToUtcDate,
  type EmployeeActionType,
  type EmployeeExitType,
  type EmployeeOrigin,
  type HrDashboardMoveDto,
  type HrDashboardPeopleDto,
  type HrDashboardRecruitmentDto,
  type HrDashboardTodayDto,
  type HrDashboardTurnoverDto,
  type HrDashboardWaitingDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { AttendanceEnrollmentModel } from '../../src/modules/hr/attendance/enrollments/attendance-enrollment.model';
import { AttendanceQuarantineModel } from '../../src/modules/hr/attendance/quarantine';
import { EmployeeActionModel } from '../../src/modules/hr/employee-management/employee-actions/employee-action.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { EmployeeLoanModel } from '../../src/modules/hr/employee-loans/employee-loan.model';
import { JobRequisitionModel } from '../../src/modules/hr/recruitment/job-requisitions/job-requisition.model';
import { LeaveRequestModel } from '../../src/modules/hr/leave-management/leave-requests';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { nextNationalId } from './helpers/national-id';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/hr/dashboard';
const OWN = 'origin=recruitment,direct';
const TODAY = cairoYmd(new Date());
const MONTH = `${TODAY.slice(0, 7)}-01`;
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let seq = 0;
const branch = { a: '', b: '' };
const department = { a: '', b: '' };
let jobTitleId: string;
const token = { admin: '', branchReader: '', pageOnly: '', keyless: '' };
const who: Record<string, string> = {};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-dashboard-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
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
const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};
const get = (path: string, as = token.admin) =>
  request(app).get(path).set('Authorization', `Bearer ${as}`);
const data = <T>(res: request.Response, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return (res.body as { data: T }).data;
};
const panel = async <T>(path: string, as = token.admin): Promise<T> =>
  data<T>(await get(`${BASE}/${path}`, as));
/** How many a list holds: what the reader sees after pressing the figure. */
const listed = async (path: string, as = token.admin): Promise<number> => {
  const res = await get(`/api/v1/hr/${path}&page=1&pageSize=1`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { meta: { totalItems: number } }).meta.totalItems;
};
const employees = (query: string, as = token.admin): Promise<number> =>
  listed(`employees?${OWN}&${query}`, as);

interface Period {
  from: string;
  to?: string;
  exit?: EmployeeExitType;
}
interface Person {
  at?: 'a' | 'b';
  periods: Period[];
  personal?: Record<string, unknown>;
  probation?: Record<string, unknown>;
  origin?: EmployeeOrigin;
}
const employ = async (key: string, person: Person): Promise<void> => {
  seq += 1;
  const at = person.at ?? 'a';
  const last = person.periods.at(-1);
  if (last === undefined) throw new Error('a person needs a period');
  const hiredAt = ymdToUtcDate(last.from);
  const doc = await EmployeeModel.create({
    employeeNumber: String(9000 + seq),
    code: `DSH-${String(seq).padStart(3, '0')}`,
    status:
      last.to !== undefined ? 'exited' : person.probation === undefined ? 'active' : 'probation',
    origin: person.origin ?? 'direct',
    personal: {
      fullNameAr: `موظف ${key}`,
      searchName: `موظف ${key}`,
      nationality: 'Egyptian',
      nationalId: nextNationalId(),
      nationalIdExpiry: ymdToUtcDate(addDaysYmd(TODAY, 900)),
      birthDate: ymdToUtcDate('1990-05-05'),
      photoFileId: new Types.ObjectId(),
      contact: { primaryPhone: `0100000${String(seq).padStart(4, '0')}`, email: null },
      ...person.personal,
    },
    employment: {
      jobTitleId,
      departmentId: department[at],
      sectionId: null,
      branchId: branch[at],
      startDate: hiredAt,
      salary: { amount: 7654, currency: 'EGP' },
      employmentType: 'fullTime',
      probationMonths: 3,
    },
    officer: null,
    branchId: branch[at],
    departmentId: department[at],
    sectionId: null,
    hiredAt,
    probation: person.probation ?? null,
    exit:
      last.to === undefined
        ? null
        : {
            type: last.exit ?? 'resignation',
            reason: null,
            effectiveDate: ymdToUtcDate(last.to),
            eligibleForRehire: true,
            by: null,
          },
    employmentPeriods: person.periods.map(({ from, to, exit }) => ({
      hiredAt: ymdToUtcDate(from),
      exitedAt: to === undefined ? null : ymdToUtcDate(to),
      exitType: exit ?? null,
    })),
  });
  who[key] = String(doc._id);
};
/** The same day so many months back: the page's months, whatever day the suite runs on. */
const monthsAgo = (months: number, day = '10'): string => {
  const at = new Date(
    Date.UTC(Number(TODAY.slice(0, 4)), Number(TODAY.slice(5, 7)) - 1 - months, 1),
  );
  return `${at.toISOString().slice(0, 7)}-${day}`;
};
const act = (
  key: string,
  type: EmployeeActionType,
  effectiveDate: string | Date,
  changes: { field: string; from: unknown; to: unknown }[] = [],
  status: 'applied' | 'scheduled' = 'applied',
) =>
  EmployeeActionModel.create({
    employeeId: new Types.ObjectId(who[key]),
    employeeCode: 'X',
    seq: ++seq,
    type,
    status,
    effectiveDate: typeof effectiveDate === 'string' ? ymdToUtcDate(effectiveDate) : effectiveDate,
    changes,
    payload: {},
  });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  adminId = await mkUser('admin@ecms.local', null);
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
  token.admin = await login('admin@ecms.local');

  const create = async (path: string, body: object): Promise<string> =>
    data<{ id: string }>(
      await request(app)
        .post(`/api/v1/platform/${path}`)
        .set('Authorization', `Bearer ${token.admin}`)
        .send(body),
      201,
    ).id;
  jobTitleId = await create('job-titles', {
    code: 'JT-DSH',
    name: { ar: 'حارس', en: 'Guard' },
    jobGrade: 'G5',
  });
  for (const [key, code, name] of [
    ['a', 'DSH-1', { ar: 'المهندسين', en: 'Mohandessin' }],
    ['b', 'DSH-2', { ar: 'أسوان', en: 'Aswan' }],
  ] as const) {
    branch[key] = await create('branches', { code, name });
    department[key] = await create('departments', {
      code: `DEP-${code}`,
      name: { ar: `إدارة ${code}`, en: `Department ${code}` },
      branchId: branch[key],
    });
  }

  const reader = async (
    name: string,
    grants: Record<string, 'branch' | 'organization'>,
  ): Promise<string> => {
    const userId = await mkUser(`${name}@ecms.local`, branch.a);
    for (const [key, scope] of Object.entries(grants)) {
      const role = await rbacService.createRole(
        { name: { en: `${name} ${key}`, ar: `${name} ${key}` }, permissionKeys: [key] },
        adminId,
      );
      await rbacService.ensureAssignment(userId, String(role._id), scope);
    }
    return login(`${name}@ecms.local`);
  };
  token.branchReader = await reader('branch-reader', {
    'hrDashboard.view': 'organization',
    'employee.view': 'branch',
    'attendance.view': 'branch',
    'employeeLoan.view': 'branch',
  });
  token.pageOnly = await reader('page-only', { 'hrDashboard.view': 'organization' });
  token.keyless = await reader('keyless', { 'employee.view': 'organization' });

  const birthday = (inDays: number): Date =>
    ymdToUtcDate(
      `${String(Number(addDaysYmd(TODAY, inDays).slice(0, 4)) - 60)}-${addDaysYmd(TODAY, inDays).slice(5).replace('02-29', '02-28')}`,
    );
  const probation = (endDate: string, over: object = {}): Record<string, unknown> => ({
    endDate: ymdToUtcDate(endDate),
    confirmedAt: null,
    confirmedBy: null,
    extendedTo: null,
    failed: false,
    ...over,
  });
  const old: Period[] = [{ from: '2015-01-01' }];

  await employ('steady', { periods: old });
  await employ('hired today', { periods: [{ from: TODAY }] });
  await employ('hired on the first', { at: 'b', periods: [{ from: MONTH }] });
  await employ('hired last month', { periods: [{ from: monthsAgo(1) }] });
  await employ('a quick leaver', {
    periods: [{ from: monthsAgo(4), to: monthsAgo(2), exit: 'resignation' }],
  });
  await employ('left within the year', {
    at: 'b',
    periods: [{ from: monthsAgo(9), to: monthsAgo(3), exit: 'termination' }],
  });
  await employ('exactly three months', {
    periods: [{ from: monthsAgo(8), to: monthsAgo(5), exit: 'resignation' }],
  });
  await employ('left after years', {
    periods: [{ from: '2015-01-01', to: TODAY, exit: 'retirement' }],
  });
  await employ('left long ago', {
    periods: [{ from: '2015-01-01', to: monthsAgo(12, '28'), exit: 'resignation' }],
  });
  // Resigned, was let go, and is back: two leavings for two reasons, and three hirings.
  await employ('back twice', {
    periods: [
      { from: '2018-01-01', to: monthsAgo(10), exit: 'resignation' },
      { from: monthsAgo(9), to: monthsAgo(8), exit: 'termination' },
      { from: monthsAgo(7) },
    ],
  });
  await employ('expired yesterday', {
    periods: old,
    personal: { nationalIdExpiry: ymdToUtcDate(addDaysYmd(TODAY, -1)) },
  });
  await employ('expires today', {
    periods: old,
    personal: { nationalIdExpiry: ymdToUtcDate(TODAY) },
  });
  await employ('expires on the last day', {
    at: 'b',
    periods: old,
    personal: { nationalIdExpiry: ymdToUtcDate(addDaysYmd(TODAY, 60)) },
  });
  await employ('expires after the window', {
    periods: old,
    personal: { nationalIdExpiry: ymdToUtcDate(addDaysYmd(TODAY, 61)), photoFileId: null },
  });
  await employ('no expiry on file', { periods: old, personal: { nationalIdExpiry: null } });
  await employ('sixty in a month', { periods: old, personal: { birthDate: birthday(30) } });
  await employ('sixty already', { periods: old, personal: { birthDate: birthday(-5) } });
  await employ('probation ends soon', {
    periods: old,
    probation: probation(addDaysYmd(TODAY, 30)),
  });
  await employ('probation extended', {
    periods: old,
    probation: probation(addDaysYmd(TODAY, 5), { extendedTo: ymdToUtcDate(addDaysYmd(TODAY, 90)) }),
  });
  await employ('probation overdue', { periods: old, probation: probation(addDaysYmd(TODAY, -3)) });
  await employ('an exited one with an expired card', {
    periods: [{ from: '2015-01-01', to: monthsAgo(1), exit: 'death' }],
    personal: { nationalIdExpiry: ymdToUtcDate('2020-01-01'), photoFileId: null },
  });
  await employ('somebody else’s guard', {
    periods: [{ from: TODAY }],
    origin: 'external',
    personal: { photoFileId: null },
  });

  await AttendanceEnrollmentModel.create(
    ['steady', 'hired on the first'].map((key, index) => ({
      deviceId: new Types.ObjectId(),
      enrollmentNo: String(index + 1),
      employeeId: new Types.ObjectId(who[key]),
      employeeBranchId: null,
    })),
  );
});

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the headcount and what has to be followed up', () => {
  it('opens each figure as a list of as many', async () => {
    const dto = await panel<HrDashboardPeopleDto>('people');
    expect(dto.month).toEqual({ from: MONTH, to: TODAY });
    expect(dto.employees).toBe(await employees('employed=true'));
    expect(dto.hired).toBe(await employees(`joinedFrom=${MONTH}&joinedTo=${TODAY}`));
    expect(dto.left).toBe(await employees(`leftFrom=${MONTH}&leftTo=${TODAY}`));
    // 21 people of ours, of whom six are gone.
    expect([dto.employees, dto.left]).toEqual([15, 1]);
    for (const row of dto.branches) {
      const at = `branchId=${row.branchId}`;
      expect(row.employees).toBe(await employees(`${at}&employed=true`));
      expect(row.hired).toBe(await employees(`${at}&joinedFrom=${MONTH}&joinedTo=${TODAY}`));
      expect(row.left).toBe(await employees(`${at}&leftFrom=${MONTH}&leftTo=${TODAY}`));
    }
    expect(dto.branches.find((row) => row.branchId === branch.b)?.name?.ar).toBe('أسوان');
    for (const state of EMPLOYEE_ATTENTION_FILTERS)
      expect(dto.attention[state], state).toBe(await employees(`employed=true&attention=${state}`));
  });

  it('counts both ends of each window, and nobody who has left', async () => {
    const { attention } = await panel<HrDashboardPeopleDto>('people');
    expect(attention).toEqual({
      idExpired: 1,
      idEnding: 2,
      probationEnding: 2,
      turning60: 1,
      noPhoto: 1,
    });
    expect(await employees('employed=true&attention=idExpired,noPhoto')).toBe(2);
  });

  it('narrows to a department', async () => {
    const dto = await panel<HrDashboardPeopleDto>(`people?departmentId=${department.b}`);
    expect(dto.branches.map((row) => row.branchId)).toEqual([branch.b]);
    expect(dto.employees).toBe(await employees(`employed=true&departmentId=${department.b}`));
  });
});

describe('twelve months of coming and going', () => {
  it('opens every line as a list of as many', async () => {
    const dto = await panel<HrDashboardTurnoverDto>('turnover');
    const { from, to } = dto.period;
    const left = `leftFrom=${from}&leftTo=${to}`;
    expect(dto.months).toHaveLength(12);
    expect([from, to]).toEqual([`${monthsAgo(11).slice(0, 7)}-01`, TODAY]);
    expect(dto.hired).toBe(await employees(`joinedFrom=${from}&joinedTo=${to}`));
    expect(dto.left).toBe(await employees(left));
    for (const { month, hired, left: gone } of dto.months) {
      const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
      const days = { from: `${month}-01`, to: next.toISOString().slice(0, 10) };
      expect(hired, month).toBe(await employees(`joinedFrom=${days.from}&joinedTo=${days.to}`));
      expect(gone, month).toBe(await employees(`leftFrom=${days.from}&leftTo=${days.to}`));
    }
    for (const type of EMPLOYEE_EXIT_TYPES)
      expect(dto.reasons.find((row) => row.type === type)?.people ?? 0, type).toBe(
        await employees(`${left}&exitType=${type}`),
      );
    for (const band of EMPLOYEE_SERVICE_BANDS)
      expect(dto.service.find((row) => row.band === band)?.people, band).toBe(
        await employees(`${left}&service=${band}`),
      );
    for (const row of dto.departments) {
      const at = `departmentId=${row.departmentId}`;
      expect(row.employees).toBe(await employees(`${at}&employed=true`));
      expect(row.left).toBe(await employees(`${at}&${left}`));
    }
  });

  it('asks the day, the reason and the length of one and the same leaving', async () => {
    const dto = await panel<HrDashboardTurnoverDto>('turnover');
    // Six people, and seven leavings: «back twice» is under both of their reasons.
    expect(dto.left).toBe(6);
    expect(dto.reasons).toEqual([
      { type: 'resignation', people: 3 },
      { type: 'termination', people: 2 },
      { type: 'retirement', people: 1 },
      { type: 'death', people: 1 },
    ]);
    expect(dto.service).toEqual([
      { band: 'under3Months', people: 2 },
      { band: 'under1Year', people: 2 },
      { band: 'over1Year', people: 3 },
    ]);
    // They resigned after years and were let go after a month; never the other way round.
    const back = async (query: string): Promise<number> =>
      employees(`${query}&search=${encodeURIComponent('back twice')}`);
    expect(await back('exitType=resignation&service=over1Year')).toBe(1);
    expect(await back('exitType=resignation&service=under3Months')).toBe(0);
    expect(await back('exitType=termination&service=under3Months')).toBe(1);
  });
});

describe('today', () => {
  it('splits the daily sheet, and opens each part as that sheet narrowed', async () => {
    const dto = await panel<HrDashboardTodayDto>('today');
    const sheet = (query: string): Promise<number> =>
      listed(`attendance/days/sheet?date=${TODAY}&${query}`);
    const parts = {
      came: `status=${HR_DAY_PARTS.came.join(',')}`,
      notCome: `status=${HR_DAY_PARTS.notCome.join(',')}&registered=any`,
      unregistered: `status=${HR_DAY_PARTS.notCome.join(',')}&registered=none`,
      off: `status=${HR_DAY_PARTS.off.join(',')}`,
      noSchedule: `status=${HR_DAY_PARTS.noSchedule.join(',')}`,
    };
    expect(dto.date).toBe(TODAY);
    let everybody = 0;
    for (const [part, query] of Object.entries(parts)) {
      const count = dto.total[part as keyof typeof parts];
      expect(count, part).toBe(await sheet(query));
      everybody += count;
      for (const row of dto.branches)
        expect(row[part as keyof typeof parts], part).toBe(
          await sheet(`${query}&branchId=${row.branchId}`),
        );
    }
    expect(everybody).toBe(await sheet('sortDir=asc'));
    expect(await sheet('registered=any')).toBe(2);
    expect(await sheet('registered=none')).toBe(everybody - 2);

    const counts = data<{ total: number }>(
      await get(`/api/v1/hr/attendance/days/sheet/summary?date=${TODAY}&registered=any`),
    );
    expect(counts.total).toBe(2);
  });
});

describe('the latest movements', () => {
  it('lists what took effect, newest first, with where a transfer went', async () => {
    await act('steady', 'hire', '2015-01-01');
    await act('steady', 'salaryChange', TODAY);
    await act('hired on the first', 'transfer', addDaysYmd(TODAY, -1), [
      { field: 'departmentId', from: department.a, to: department.b },
      { field: 'branchId', from: branch.a, to: branch.b },
    ]);
    // Recorded wrong and corrected since: it is what it was corrected to, on that day.
    await act('left after years', 'resignation', addDaysYmd(TODAY, -400));
    await act('left after years', 'exitCorrection', new Date(), [
      { field: 'exit.type', from: 'resignation', to: 'retirement' },
      {
        field: 'exit.effectiveDate',
        from: ymdToUtcDate(addDaysYmd(TODAY, -400)).toISOString(),
        to: ymdToUtcDate(addDaysYmd(TODAY, -2)).toISOString(),
      },
    ]);
    await act('hired today', 'hire', TODAY);
    await act('steady', 'transfer', addDaysYmd(TODAY, 3), [], 'scheduled');
    await act('somebody else’s guard', 'hire', TODAY);
    const moves = await panel<HrDashboardMoveDto[]>('moves');
    expect(moves.map((move) => [move.type, move.employeeId])).toEqual([
      ['hire', who['hired today']],
      ['transfer', who['hired on the first']],
      ['retirement', who['left after years']],
      ['hire', who.steady],
    ]);
    expect(moves[1]).toMatchObject({
      date: addDaysYmd(TODAY, -1),
      jobTitle: { ar: 'حارس' },
      branch: { ar: 'أسوان' },
      moved: { from: { ar: 'المهندسين' }, to: { ar: 'أسوان' } },
    });
    expect(moves[0]?.moved).toBeNull();
    expect(moves[2]?.date).toBe(addDaysYmd(TODAY, -2));

    const mine = await panel<HrDashboardMoveDto[]>('moves', token.branchReader);
    expect(mine.map((move) => move.employeeId)).not.toContain(who['hired on the first']);
    expect(mine).toHaveLength(3);
  });

  it('lists what was saved today without a date, and whoever did not pass probation', async () => {
    // Left empty, an action's date is the instant it was saved at.
    await act('hired today', 'probationFail', new Date());
    const [latest] = await panel<HrDashboardMoveDto[]>('moves');
    expect(latest).toMatchObject({ type: 'probationFail', employeeId: who['hired today'] });
  });

  it('takes a leaving off the top once its day is corrected to an earlier one', async () => {
    await act('hired today', 'exitCorrection', new Date(), [
      {
        field: 'exit.effectiveDate',
        from: new Date().toISOString(),
        to: ymdToUtcDate(addDaysYmd(TODAY, -300)).toISOString(),
      },
    ]);
    const moves = await panel<HrDashboardMoveDto[]>('moves');
    expect(moves.map((move) => [move.type, move.date])).toEqual([
      ['hire', TODAY],
      ['transfer', addDaysYmd(TODAY, -1)],
      ['retirement', addDaysYmd(TODAY, -2)],
      ['probationFail', addDaysYmd(TODAY, -300)],
      ['hire', '2015-01-01'],
    ]);
  });
});

describe('who waits for a decision', () => {
  it('counts each queue as its own page does, with its oldest', async () => {
    const at = (daysAgo: number): Date => new Date(Date.now() - daysAgo * 86_400_000);
    const loan = (key: 'a' | 'b', status: string, submittedAt: Date | null): object => ({
      employeeId: new Types.ObjectId(who.steady),
      branchId: new Types.ObjectId(branch[key]),
      departmentId: new Types.ObjectId(department[key]),
      type: 'advance',
      principal: 1000,
      installmentCount: 2,
      firstPeriod: '2027-01',
      reason: 'r',
      status,
      submittedAt,
    });
    await EmployeeLoanModel.create([
      loan('a', 'pendingApproval', at(3)),
      loan('b', 'pendingApproval', at(9)),
      loan('a', 'draft', null),
    ]);
    const requisition = (code: string, status: string): object => ({
      code,
      jobTitleId: new Types.ObjectId(jobTitleId),
      departmentId: new Types.ObjectId(department.a),
      branchId: new Types.ObjectId(branch.a),
      quantity: 1,
      reason: 'r',
      status,
      requestedBy: new Types.ObjectId(),
    });
    await JobRequisitionModel.create([
      requisition('R-1', 'pendingManager'),
      requisition('R-2', 'pendingHr'),
      requisition('R-3', 'open'),
    ]);
    await LeaveRequestModel.create({
      employeeId: new Types.ObjectId(who.steady),
      employeeCode: 'DSH-001',
      employeeName: 'موظف',
      branchId: new Types.ObjectId(branch.a),
      departmentId: new Types.ObjectId(department.a),
      typeId: new Types.ObjectId(),
      typeCode: 'annual',
      status: 'pendingHr',
      startDate: ymdToUtcDate(TODAY),
      endDate: ymdToUtcDate(TODAY),
      days: 1,
    });

    const { rows } = await panel<HrDashboardWaitingDto>('waiting');
    const count = Object.fromEntries(rows.map((row) => [row.key, row.count]));
    expect(count).toEqual({
      leaveRequests: 1,
      jobOffers: 0,
      regularizations: 0,
      employeeLoans: 2,
      jobRequisitions: 2,
    });
    expect(data<unknown[]>(await get('/api/v1/hr/leave-requests/pending-approvals'))).toHaveLength(
      1,
    );
    expect(await listed('job-requisitions?status=pendingManager,pendingHr')).toBe(2);
    const oldest = rows.find((row) => row.key === 'employeeLoans')?.oldestAt ?? '';
    expect(Math.round((Date.now() - Date.parse(oldest)) / 86_400_000)).toBe(9);
    expect(rows.find((row) => row.key === 'jobOffers')?.oldestAt).toBeNull();
  });

  it('shows a reader only the queues they have a part in', async () => {
    const { rows } = await panel<HrDashboardWaitingDto>('waiting', token.branchReader);
    expect(rows.map((row) => [row.key, row.count])).toEqual([['employeeLoans', 1]]);
    expect((await panel<HrDashboardWaitingDto>('waiting', token.pageOnly)).rows).toEqual([]);
  });
});

describe('hiring', () => {
  it('says who waits at each stage and since when', async () => {
    const { ApplicantModel } =
      await import('../../src/modules/hr/recruitment/applicants/applicant.model');
    const applicant = (code: string, createdAt: Date, status = 'new') =>
      ApplicantModel.collection.insertOne({
        code,
        status,
        branchId: new Types.ObjectId(branch.a),
        departmentId: new Types.ObjectId(department.a),
        identity: { fullNameAr: code, nationalId: null },
        contact: { primaryPhone: null, whatsapp: null, email: null },
        placement: {},
        attachmentCount: 0,
        isDeleted: false,
        createdAt,
        updatedAt: createdAt,
      } as never);
    const start = cairoDayStart(MONTH);
    await applicant('A-1', start);
    await applicant('A-2', new Date(start.getTime() - 1));
    await applicant('A-3', new Date(), 'rejected');

    const dto = await panel<HrDashboardRecruitmentDto>('recruitment');
    const first = dto.stages.find((stage) => stage.key === 'applicants');
    expect(first).toMatchObject({
      count: 2,
      oldestAt: new Date(start.getTime() - 1).toISOString(),
    });
    expect(dto.newApplicants).toBe(2);
    expect(dto.newApplicants).toBe(
      await listed(`applicants?createdFrom=${encodeURIComponent(start.toISOString())}`),
    );
    const mine = await panel<HrDashboardRecruitmentDto>('recruitment', token.branchReader);
    expect(mine).toMatchObject({ stages: [], newApplicants: null });
  });
});

describe('unknown fingerprints', () => {
  it('counts the lines of the devices page', async () => {
    const held = (enrollmentNo: string, status = 'pending'): object => ({
      deviceId: new Types.ObjectId('64b000000000000000000001'),
      enrollmentNo,
      employeeNumber: null,
      reason: 'unmatchedEnrollment',
      status,
      raw: {},
    });
    await AttendanceQuarantineModel.collection.insertMany(
      [held('7'), held('7'), held('8'), held('9', 'discarded')].map((one, minute) => ({
        ...one,
        at: new Date(Date.UTC(2026, 11, 1, 8, minute)),
        isDeleted: false,
        createdAt: new Date(),
      })) as never[],
    );
    const { count } = await panel<{ count: number }>('unknown-fingerprints');
    expect(count).toBe(2);
    expect(data<unknown[]>(await get('/api/v1/hr/attendance/quarantine/unmatched'))).toHaveLength(
      count,
    );
  });
});

describe('who may read what', () => {
  const PANELS = [
    'today',
    'people',
    'turnover',
    'moves',
    'waiting',
    'recruitment',
    'unknown-fingerprints',
  ];

  it('keeps every panel behind the page’s own key', async () => {
    for (const path of PANELS)
      expect((await get(`${BASE}/${path}`, token.keyless)).status, path).toBe(403);
  });

  it('opens nothing by the page’s key alone', async () => {
    for (const path of ['today', 'people', 'turnover', 'moves', 'unknown-fingerprints'])
      expect((await get(`${BASE}/${path}`, token.pageOnly)).status, path).toBe(403);
    expect(await panel('recruitment', token.pageOnly)).toMatchObject({
      stages: [],
      newApplicants: null,
    });
  });

  it('keeps a branch reader to their branch', async () => {
    const people = await panel<HrDashboardPeopleDto>('people', token.branchReader);
    expect(people.branches.map((row) => row.branchId)).toEqual([branch.a]);
    expect(people.employees).toBe(await employees('employed=true', token.branchReader));
    const turnover = await panel<HrDashboardTurnoverDto>('turnover', token.branchReader);
    expect(turnover.departments.map((row) => row.departmentId)).toEqual([department.a]);
    const today = await panel<HrDashboardTodayDto>('today', token.branchReader);
    expect(today.branches.map((row) => row.branchId)).toEqual([branch.a]);
  });
});
