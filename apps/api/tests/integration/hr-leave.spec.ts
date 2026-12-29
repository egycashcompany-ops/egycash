// Leave Management integration suite (frozen design docs/12-planning/leave-management-design.md).
// Employees enter via Direct Registration (D4) with back-dated hire dates so entitlement
// steps are deterministic year-round. Exercises: seeded catalog + calendar, hire-time
// pro-rated grants, the eligibility preflight, the request lifecycle (self-service submit →
// relationship-based manager approval → HR override), the atomic reservation gate + release
// on reject/cancel, casual-deducts-annual accounting (R11), the sick certificate gate +
// tiered paidBreakdown on backdated completion (R4/R7), the leave year from 25 December (L12), a
// request for a past period (L13), the own scope (C1-R), status-affecting unpaid leave driving
// onLeave and back (R5/§1.2), holiday-aware day counting, and exit settlement (R12).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  HrLeaveTemplates,
  platformPermissions,
  SettingKeys,
  type EmployeeDto,
  type HolidayDto,
  type LeaveAttachmentDto,
  type LeaveBalanceDto,
  type LeaveEligibilityDto,
  type LeaveLedgerEntryDto,
  type LeaveRequestDto,
  type LeaveTypeDto,
  type SettlementLeaveBalanceDto,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { UserModel } from '../../src/platform/users/user.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import {
  addDays,
  cairoToday,
  dateOnlyIso,
  leaveYearEnd,
  leaveYearOf,
  leaveYearStart,
} from '../../src/modules/hr/shared/business-date';
import { migrateLeaveModule } from '../../src/modules/hr/leave-management/leave.migration';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { LEAVE_REQUEST_TYPE } from '../../src/modules/hr/leave-management/leave-requests/leave-request.service';
import { ApprovalWorkflowModel } from '../../src/platform/approvals/workflow.model';
import { LeaveTypeModel } from '../../src/modules/hr/leave-management/leave-types/leave-type.model';
import { HolidayModel } from '../../src/modules/hr/work-calendar/holiday.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let BRANCH_ID = '';
let DEPARTMENT_ID = '';
let JOB_TITLE_ID = '';
let TYPES: LeaveTypeDto[] = [];
let phoneCounter = 70_000_000;
let nidCounter = 0;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-leave-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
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

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const nextPhone = (): string => `010${String(phoneCounter++).padStart(8, '0')}`;

/** Structurally-valid Egyptian NID; the serial's last digit encodes gender (odd = male). */
const nextNid = (male: boolean): string => {
  const serial3 = String(100 + nidCounter++);
  return `290010101${serial3}${male ? '1' : '2'}0`;
};

// Offsets from the CAIRO business "today", the day the engine reads: between 21:00 and 24:00 UTC a
// UTC-based "today" is already yesterday in Cairo.
const dayOffsetIso = (n: number): string => addDays(cairoToday(), n).toISOString().slice(0, 10);
/** The leave year (from 25 December, L12) the day at an offset is taken from. */
const leaveYearAt = (n: number): number => leaveYearOf(addDays(cairoToday(), n));

/** In-process event handlers (grant-on-hire) are fire-and-forget — let them land. */
const settle = async (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 200));

const typeId = (code: string): string => {
  const t = TYPES.find((x) => x.code === code);
  expect(t).toBeDefined();
  return (t as LeaveTypeDto).id;
};

/** Direct-register an employee hired well in the past (entitlement steps deterministic). */
const regEmployee = async (over: Record<string, unknown> = {}, male = true): Promise<EmployeeDto> => {
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: { fullNameAr: 'موظف الإجازات', nationalId: nextNid(male), nationality: 'Egyptian' },
        contact: { primaryPhone: nextPhone() },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId: JOB_TITLE_ID,
        departmentId: DEPARTMENT_ID,
        branchId: BRANCH_ID,
        employmentType: 'fullTime',
        probationMonths: 3,
        startDate: '2024-01-01T00:00:00.000Z',
        ...over,
      },
      // The REAL hire date (defaults to now when omitted): entitlement steps and minService
      // read the employment period, so the suite back-dates it for determinism.
      hiringDate: '2024-01-01T00:00:00.000Z',
    });
  expect(res.status).toBe(201);
  const emp = res.body.data as EmployeeDto;
  // The grant-on-hire event handler is fire-and-forget in-process — poll until the ANNUAL
  // grant lands instead of sleeping a fixed amount (CI runners vary).
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const rows = await balances(emp.id);
    if (rows.some((b) => b.typeCode === 'ANNUAL' && b.granted > 0)) return emp;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`hire-time grant never landed for ${emp.code}`);
};

/**
 * Get a working self-service SESSION for an auto-provisioned employee account (auth design
 * D1/D2 + §14): the account exists (born invited, awaiting its setup link) with the ESS
 * role at own scope. The suite establishes the password at the service level — the same
 * state activation reaches — and signs in by employee code.
 */
const activateEssLogin = async (emp: EmployeeDto): Promise<{ userId: string; token: string }> => {
  const reread = await request(app)
    .get(`/api/v1/hr/employees/${emp.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  const userId = (reread.body.data as EmployeeDto).userId;
  expect(userId).not.toBeNull();
  await userService.setPassword(String(userId), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(userId));
  const full = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: emp.code, password: PASSWORD });
  expect(full.status).toBe(200);
  return { userId: String(userId), token: (full.body.data as { accessToken: string }).accessToken };
};

const balances = async (employeeId: string, year?: number): Promise<LeaveBalanceDto[]> => {
  const res = await request(app)
    .get(`/api/v1/hr/employees/${employeeId}/leave-balances${year === undefined ? '' : `?year=${String(year)}`}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return res.body.data as LeaveBalanceDto[];
};

const annualBalance = async (employeeId: string, year?: number): Promise<LeaveBalanceDto> => {
  const rows = await balances(employeeId, year);
  const row = rows.find((b) => b.typeCode === 'ANNUAL');
  expect(row).toBeDefined();
  return row as LeaveBalanceDto;
};

const eligibility = async (
  employeeId: string,
  params: Record<string, string>,
  token = adminToken,
): Promise<LeaveEligibilityDto> => {
  const qs = new URLSearchParams(params).toString();
  const res = await request(app)
    .get(`/api/v1/hr/employees/${employeeId}/leave-eligibility?${qs}`)
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body.data as LeaveEligibilityDto;
};

const submit = (body: Record<string, unknown>, token = adminToken) =>
  request(app).post('/api/v1/hr/leave-requests').set('Authorization', `Bearer ${token}`).send(body);

/** The rules a refusal names in its details, which a client words as `leave.rule.<rule>`. */
const refusedRules = (res: request.Response): string[] =>
  ((res.body as { error: { details?: { code: string }[] } }).error.details ?? []).map((d) => d.code);

const decide = (id: string, verdict: 'approve' | 'reject', version: number, token: string) =>
  request(app)
    .post(`/api/v1/hr/leave-requests/${id}/${verdict}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ version });

const rereadRequest = async (id: string): Promise<LeaveRequestDto> => {
  const res = await request(app)
    .get(`/api/v1/hr/leave-requests/${id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return res.body.data as LeaveRequestDto;
};

const rereadEmployee = async (id: string): Promise<EmployeeDto> =>
  (await request(app).get(`/api/v1/hr/employees/${id}`).set('Authorization', `Bearer ${adminToken}`)).body
    .data as EmployeeDto;

/** First day-offset ≥ `from` that is COUNTABLE for the type (skips weekends/holidays — fixed
 *  offsets land on Fri/Sat depending on the run date). */
const countableOffset = async (employeeId: string, tId: string, from: number): Promise<number> => {
  for (let off = from; off < from + 10; off += 1) {
    const day = dayOffsetIso(off);
    const probe = await eligibility(employeeId, { typeId: tId, start: day, end: day });
    if (probe.days > 0) return off;
  }
  throw new Error(`no countable day within 10 days of offset ${String(from)}`);
};

/** Year-boundary guard: give the NEXT leave-year some annual headroom so spans that spill past
 *  24 December (when CI runs late in the year) can still reserve their split portions. */
const grantNextYearHeadroom = async (employeeId: string): Promise<void> => {
  const res = await request(app)
    .post(`/api/v1/hr/employees/${employeeId}/leave-balances/adjust`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      typeId: typeId('ANNUAL'),
      year: leaveYearOf(cairoToday()) + 1,
      days: 15,
      reason: 'test headroom across the year boundary',
    });
  expect(res.status).toBe(200);
};

let manager: EmployeeDto;
let managerAuth: { userId: string; token: string };

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('admin@ecms.local');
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
  await settingsService.set(ctx, { key: SettingKeys.TotpEnforcedForPrivileged, scope: 'organization', value: false });
  adminToken = await login('admin@ecms.local');

  const branchRes = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '001', name: { ar: 'المركز', en: 'HQ' } });
  expect(branchRes.status).toBe(201);
  BRANCH_ID = (branchRes.body as { data: { id: string } }).data.id;
  const depRes = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'DEP-LV-1', name: { ar: 'إدارة', en: 'Ops' }, branchId: BRANCH_ID });
  expect(depRes.status).toBe(201);
  DEPARTMENT_ID = (depRes.body as { data: { id: string } }).data.id;
  const titleRes = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'JT-LV-1', name: { ar: 'أخصائي', en: 'Specialist' }, jobGrade: 'G5' });
  expect(titleRes.status).toBe(201);
  JOB_TITLE_ID = (titleRes.body as { data: { id: string } }).data.id;

  const typesRes = await request(app)
    .get('/api/v1/hr/leave-types')
    .set('Authorization', `Bearer ${adminToken}`);
  expect(typesRes.status).toBe(200);
  TYPES = typesRes.body.data as LeaveTypeDto[];

  manager = await regEmployee();
  managerAuth = await activateEssLogin(manager);
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('seeded catalog + work calendar (§2/§5, L4)', () => {
  it('seeds the Egyptian-law defaults and «إجازة اعتيادي» as editable configuration', () => {
    const codes = TYPES.map((t) => t.code);
    for (const code of ['ANNUAL', 'REGULAR', 'CASUAL', 'SICK', 'MATERNITY', 'HAJJ', 'UNPAID']) {
      expect(codes).toContain(code);
    }
    // The owner's four (L11), 2026-12-23: fully paid, the manager approves, off the annual balance.
    for (const [code, ar] of [
      ['UMRAH', 'إجازة عمرة'],
      ['EXAMS', 'إجازة امتحانات'],
      ['MARRIAGE', 'إجازة زواج'],
      ['DEATH', 'إجازة وفاة'],
    ]) {
      expect(TYPES.find((t) => t.code === code)).toMatchObject({
        name: { ar },
        balanceSource: 'none',
        payModel: 'paid',
        approvalShape: 'managerOnly',
        requiresAttachment: false,
        active: true,
      });
    }
    const casual = TYPES.find((t) => t.code === 'CASUAL');
    expect(casual?.balanceSource).toBe('otherType');
    expect(casual?.balanceTypeId).toBe(typeId('ANNUAL'));
    // «إجازة اعتيادي»: drawn from the annual balance, fully paid, the manager approves.
    const regular = TYPES.find((t) => t.code === 'REGULAR');
    expect(regular).toMatchObject({
      name: { ar: 'إجازة اعتيادي', en: 'Regular leave' },
      balanceSource: 'otherType',
      balanceTypeId: typeId('ANNUAL'),
      payModel: 'paid',
      approvalShape: 'managerOnly',
      requiresAttachment: false,
    });
    const sick = TYPES.find((t) => t.code === 'SICK');
    expect(sick?.payModel).toBe('tiered');
    expect(sick?.requiresAttachment).toBe(true);
  });

  it('keeps «سنوية» as the balance alone: nobody files it, and it cannot be switched off (L11)', async () => {
    const day = dayOffsetIso(0);
    const filed = await submit({
      typeId: typeId('ANNUAL'),
      startDate: day,
      endDate: day,
      employeeId: manager.id,
    });
    expect(filed.status, JSON.stringify(filed.body)).toBe(422);
    const probe = await request(app)
      .get(`/api/v1/hr/employees/${manager.id}/leave-eligibility`)
      .query({ typeId: typeId('ANNUAL'), start: day, end: day })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(probe.status).toBe(422);
    const annual = TYPES.find((t) => t.code === 'ANNUAL') as LeaveTypeDto;
    const off = await request(app)
      .patch(`/api/v1/hr/leave-types/${annual.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false, version: annual.version });
    expect(off.status, JSON.stringify(off.body)).toBe(422);
  });

  it('switches «سنوية» back on at start-up where it was switched off before (L11)', async () => {
    await LeaveTypeModel.updateOne({ code: 'ANNUAL' }, { $set: { active: false } }).exec();
    await migrateLeaveModule();
    expect((await LeaveTypeModel.findOne({ code: 'ANNUAL' }).lean().exec())?.active).toBe(true);
  });

  it('serves the merged work calendar (Fri+Sat weekend + seeded holidays)', async () => {
    const year = new Date().getUTCFullYear();
    const res = await request(app)
      .get(`/api/v1/hr/work-calendar?from=${String(year)}-01-01&to=${String(year)}-12-31`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const cal = res.body.data as WorkCalendarDto;
    expect(cal.weekendDays).toEqual([5, 6]);
  });
});

describe('grants (§4, L3) + eligibility preflight', () => {
  it('grants the current year pro-rata at hire time (service ≥ 1y → 21 days)', async () => {
    const bal = await annualBalance(manager.id);
    expect(bal.granted).toBe(21);
    expect(bal.available).toBe(21);
  });

  it('previews days, balance-after and violations without writing', async () => {
    // Seven days, two weeks out — but inside THIS leave year, whose balance the hire granted. Next
    // year's is granted on 25 December, so from mid-December the span ends on the year's last day
    // instead, and reaches back into the days before today when that is near.
    const today = cairoToday();
    const daysLeft = Math.round(
      (leaveYearEnd(leaveYearOf(today)).getTime() - today.getTime()) / 86_400_000,
    );
    const end = Math.min(20, daysLeft);
    const start = end - 6;
    const res = await eligibility(manager.id, {
      typeId: typeId('REGULAR'),
      start: dayOffsetIso(start),
      end: dayOffsetIso(end),
    });
    // A 7-calendar-day span holds at most 5 workdays (Fri+Sat excluded; holidays may trim more).
    expect(res.days).toBeGreaterThan(0);
    expect(res.days).toBeLessThanOrEqual(5);
    expect(res.available).toBe(21);
    expect(res.balanceAfter).toBe(21 - res.days);
    expect(res.violations).toEqual([]);
    // The request form sends both half-day flags, false included: `false` is not a half day.
    const flagged = await eligibility(manager.id, {
      typeId: typeId('REGULAR'),
      start: dayOffsetIso(start),
      end: dayOffsetIso(end),
      halfDayStart: 'false',
      halfDayEnd: 'false',
    });
    expect(flagged.days).toBe(res.days);
    expect(flagged.violations).toEqual([]);
  });

  it('counts a freshly-added holiday out of the span (workdays mode)', async () => {
    // Find a non-weekend day inside a far-future window and declare it a holiday. The weekday
    // must be derived from the SAME Cairo-based date dayOffsetIso sends — probing via UTC
    // "now" is one day behind between Cairo midnight and UTC midnight (21:00–24:00 UTC).
    const weekdayOf = (offset: number): number =>
      ((addDays(cairoToday(), offset).getUTCDay() + 6) % 7) + 1;
    let probe = 60;
    while ([5, 6].includes(weekdayOf(probe))) {
      probe += 1;
    }
    const day = dayOffsetIso(probe);
    const before = await eligibility(manager.id, { typeId: typeId('REGULAR'), start: day, end: day });
    expect(before.days).toBe(1);
    const created = await request(app)
      .post('/api/v1/hr/holidays')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: day, name: { ar: 'عطلة اختبار', en: 'Test holiday' } });
    expect(created.status).toBe(201);
    const after = await eligibility(manager.id, { typeId: typeId('REGULAR'), start: day, end: day });
    expect(after.days).toBe(0);
    await request(app)
      .delete(`/api/v1/hr/holidays/${(created.body as { data: { id: string } }).data.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });
});

describe('the holidays page: editing one, and switching it on and off (§5)', () => {
  // A year no other test reads. 7 and 8 June 2033 are a Tuesday and a Wednesday.
  const range = 'from=2033-01-01&to=2033-12-31';
  const send = (
    method: 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
    token = adminToken,
  ) => {
    const agent = request(app);
    return agent[method](`/api/v1/hr/holidays${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  };
  const read = async (path: string): Promise<unknown> => {
    const res = await request(app)
      .get(`/api/v1/hr/${path}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return (res.body as { data: unknown }).data;
  };
  const listed = async (): Promise<HolidayDto[]> =>
    (await read(`holidays?${range}`)) as HolidayDto[];
  const inForce = async (): Promise<string[]> =>
    ((await read(`work-calendar?${range}`)) as WorkCalendarDto).holidays.map((h) => h.date);
  const add = async (date: string, en: string): Promise<HolidayDto> => {
    const res = await send('post', '', { date, name: { ar: `عطلة ${en}`, en } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as { data: HolidayDto }).data;
  };

  afterEach(async () => {
    await HolidayModel.deleteMany({ date: { $gte: new Date('2033-01-01') } }).exec();
  });

  it('moves the date and rewrites both names, and audits each', async () => {
    const holiday = await add('2033-06-07', 'First');
    expect(holiday.active).toBe(true);
    const res = await send('patch', `/${holiday.id}`, {
      date: '2033-06-08',
      name: { ar: 'العيد', en: 'Feast' },
      version: holiday.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body as { data: HolidayDto }).data).toMatchObject({
      date: '2033-06-08',
      name: { ar: 'العيد', en: 'Feast' },
      active: true,
    });
    expect(await inForce()).toEqual(['2033-06-08']);
    const entry = await AuditLogModel.findOne({
      'entityRef.entityId': holiday.id,
      action: 'update',
    })
      .lean<{ changes: { field: string }[] }>()
      .exec();
    expect(entry?.changes.map((c) => c.field)).toEqual(['date', 'name.ar', 'name.en']);
  });

  it('keeps a switched-off holiday on the list and off every calendar, until it is switched on', async () => {
    const holiday = await add('2033-06-07', 'First');
    const off = await send('patch', `/${holiday.id}`, { active: false, version: holiday.version });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(await listed()).toMatchObject([{ id: holiday.id, active: false }]);
    expect(await inForce()).toEqual([]);
    const span = { typeId: typeId('REGULAR'), start: '2033-06-07', end: '2033-06-07' };
    expect((await eligibility(manager.id, span)).days).toBe(1);

    const version = (off.body as { data: HolidayDto }).data.version;
    const on = await send('patch', `/${holiday.id}`, { active: true, version });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(await inForce()).toEqual(['2033-06-07']);
    expect((await eligibility(manager.id, span)).days).toBe(0);
  });

  it('reads a holiday written before the switch existed as in force', async () => {
    const holiday = await add('2033-06-07', 'First');
    await HolidayModel.collection.updateOne(
      { date: new Date(holiday.date) },
      { $unset: { active: '' } },
    );
    expect(await listed()).toMatchObject([{ id: holiday.id, active: true }]);
    expect(await inForce()).toEqual(['2033-06-07']);
  });

  it('refuses a date another holiday holds, switched off included, and a stale version', async () => {
    const first = await add('2033-06-07', 'First');
    const second = await add('2033-06-08', 'Second');
    await send('patch', `/${first.id}`, { active: false, version: first.version });
    const moved = await send('patch', `/${second.id}`, {
      date: first.date,
      version: second.version,
    });
    expect(moved.status).toBe(409);
    expect((moved.body as { error: { code: string } }).error.code).toBe('HOLIDAY_DATE_TAKEN');
    const again = await send('post', '', { date: first.date, name: { ar: 'أ', en: 'A' } });
    expect((again.body as { error: { code: string } }).error.code).toBe('HOLIDAY_DATE_TAKEN');
    // Saved with its own date unchanged, it does not collide with itself.
    const same = await send('patch', `/${second.id}`, {
      date: second.date,
      name: { ar: 'ب', en: 'B' },
      version: second.version,
    });
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    const stale = await send('patch', `/${second.id}`, { active: false, version: second.version });
    expect((stale.body as { error: { code: string } }).error.code).toBe('STALE_DOCUMENT');
  });

  it('lets one of two people moving a holiday to the same date at once through', async () => {
    const both = [await add('2033-06-07', 'First'), await add('2033-06-08', 'Second')];
    const answers = await Promise.all(
      both.map((h) => send('patch', `/${h.id}`, { date: '2033-06-09', version: h.version })),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    const refused = answers.find((res) => res.status === 409);
    expect((refused?.body as { error: { code: string } }).error.code).toBe('HOLIDAY_DATE_TAKEN');
  });

  it('is refused to somebody without «workCalendar.manage»', async () => {
    const holiday = await add('2033-06-07', 'First');
    const body = { active: false, version: holiday.version };
    expect((await send('patch', `/${holiday.id}`, body, managerAuth.token)).status).toBe(403);
    expect(await inForce()).toEqual(['2033-06-07']);
  });
});

describe('request lifecycle — self-service + relationship approvals (§3, R9, C1-R)', () => {
  let emp: EmployeeDto;
  let ess: { userId: string; token: string };

  beforeAll(async () => {
    emp = await regEmployee({ managerId: managerAuth.userId });
    ess = await activateEssLogin(emp);
    await grantNextYearHeadroom(emp.id);
  });

  it('walks submit → pendingManager → manager approves by RELATIONSHIP (no leave permission)', async () => {
    const day = await countableOffset(emp.id, typeId('REGULAR'), 14);
    // Reserved in the leave year of the day asked: late in the year, today + 14 is next year's
    // (as in «releases the reservation on rejection» below).
    const year = leaveYearAt(day);
    const probe = await eligibility(emp.id, {
      typeId: typeId('REGULAR'),
      start: dayOffsetIso(day),
      end: dayOffsetIso(day),
    }, ess.token);
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(day), endDate: dayOffsetIso(day) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;
    expect(created.status).toBe('pendingManager');
    expect(created.days).toBe(probe.days);

    // The reservation went through the atomic gate (R1).
    const reserved = await annualBalance(emp.id, year);
    expect(reserved.reserved).toBe(created.days);

    // The manager holds NO leave permission — the relationship authorizes the step (R9).
    const inbox = await request(app)
      .get('/api/v1/hr/leave-requests/pending-approvals')
      .set('Authorization', `Bearer ${managerAuth.token}`);
    expect(inbox.status).toBe(200);
    expect((inbox.body.data as LeaveRequestDto[]).map((r) => r.id)).toContain(created.id);

    const approved = await decide(created.id, 'approve', created.version, managerAuth.token);
    expect(approved.status).toBe(200);
    expect((approved.body.data as LeaveRequestDto).status).toBe('approved');
    // Reservation stays until the leave completes.
    expect((await annualBalance(emp.id, year)).reserved).toBe(created.days);
  });

  it('rejects overlapping submissions (R2)', async () => {
    // The first test's request occupies its probed day — any span crossing it must 422.
    const day = await countableOffset(emp.id, typeId('REGULAR'), 14);
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(day - 1), endDate: dayOffsetIso(day + 1) },
      ess.token,
    );
    expect(res.status).toBe(422);
    expect(refusedRules(res)).toContain('overlap');
  });

  it('blocks the subject from deciding their own request (C7)', async () => {
    const day = await countableOffset(emp.id, typeId('REGULAR'), 30);
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(day), endDate: dayOffsetIso(day) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;
    const own = await decide(created.id, 'approve', created.version, ess.token);
    expect(own.status).toBe(403);
    // HR override decides any pending step (deadlock prevention).
    const hr = await decide(created.id, 'reject', created.version, adminToken);
    expect(hr.status).toBe(200);
  });

  it('releases the reservation on rejection (§4)', async () => {
    const day = await countableOffset(emp.id, typeId('REGULAR'), 45);
    // The days are reserved in the leave year of the day asked — from mid-November on, today + 45
    // is next year's, so the balance read is that year's, never the current one's.
    const year = leaveYearAt(day);
    const before = await annualBalance(emp.id, year);
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(day), endDate: dayOffsetIso(day) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;
    expect((await annualBalance(emp.id, year)).reserved).toBeGreaterThan(before.reserved);
    const rejected = await decide(created.id, 'reject', created.version, managerAuth.token);
    expect(rejected.status).toBe(200);
    expect((await annualBalance(emp.id, year)).reserved).toBe(before.reserved);
  });

  it('lets the requester cancel a pending request, releasing days', async () => {
    const day = await countableOffset(emp.id, typeId('REGULAR'), 60);
    // As above: the balance of the leave year the day falls in.
    const year = leaveYearAt(day);
    const before = await annualBalance(emp.id, year);
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(day), endDate: dayOffsetIso(day) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;
    const cancelled = await request(app)
      .post(`/api/v1/hr/leave-requests/${created.id}/cancel`)
      .set('Authorization', `Bearer ${ess.token}`)
      .send({ version: created.version });
    expect(cancelled.status).toBe(200);
    expect((cancelled.body.data as LeaveRequestDto).status).toBe('cancelled');
    expect((await annualBalance(emp.id, year)).reserved).toBe(before.reserved);
  });

  it('scopes self-service reads to OWN requests and balances (C1-R)', async () => {
    const mine = await request(app)
      .get('/api/v1/hr/leave-requests')
      .set('Authorization', `Bearer ${ess.token}`);
    expect(mine.status).toBe(200);
    const rows = (mine.body.data as LeaveRequestDto[]) ?? [];
    for (const row of rows) expect(row.employeeId).toBe(emp.id);
    // Another employee's balances are invisible to the own scope.
    const foreign = await request(app)
      .get(`/api/v1/hr/employees/${manager.id}/leave-balances`)
      .set('Authorization', `Bearer ${ess.token}`);
    expect(foreign.status).toBe(404);
  });

  it('blocks an over-balance request through the atomic gate (L5)', async () => {
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(-220), endDate: dayOffsetIso(-80), employeeId: emp.id },
      adminToken,
    );
    expect(res.status).toBe(422);
    expect(refusedRules(res)).toContain('balance');
  });
});

describe('HR hands a waiting request to the manager there is now (§18)', () => {
  let emp: EmployeeDto;
  let ess: { userId: string; token: string };

  beforeAll(async () => {
    // Nobody is their manager, as for the owner's employee of 2026-12-29.
    emp = await regEmployee();
    ess = await activateEssLogin(emp);
    await grantNextYearHeadroom(emp.id);
  });

  const setManager = (userId: string | null): Promise<unknown> =>
    EmployeeModel.updateOne(
      { _id: emp.id },
      { $set: { 'employment.managerId': userId === null ? null : new Types.ObjectId(userId) } },
    ).exec();
  const file = async (from: number): Promise<LeaveRequestDto> => {
    const day = dayOffsetIso(await countableOffset(emp.id, typeId('REGULAR'), from));
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: day, endDate: day },
      ess.token,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data as LeaveRequestDto;
  };
  const hand = (id: string, version: number, token = adminToken) =>
    request(app)
      .post(`/api/v1/hr/leave-requests/${id}/hand-to-manager`)
      .set('Authorization', `Bearer ${token}`)
      .send({ version });
  const seenBy = async (id: string, token: string): Promise<LeaveRequestDto['viewer']> => {
    const res = await request(app)
      .get(`/api/v1/hr/leave-requests/${id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return (res.body.data as LeaveRequestDto).viewer;
  };

  it('waits at HR with nobody to go to, then goes to the manager, who approves it', async () => {
    const filed = await file(20);
    expect(filed.status).toBe('pendingHr');
    expect((await seenBy(filed.id, adminToken))?.handsTo).toEqual([]);
    const nobody = await hand(filed.id, filed.version);
    expect(nobody.status).toBe(422);
    expect(refusedRules(nobody)).toEqual(['noManager']);

    await setManager(managerAuth.userId);
    // Setting one moves nothing: the path was chosen when the request was filed.
    expect((await rereadRequest(filed.id)).status).toBe('pendingHr');
    const offered = (await seenBy(filed.id, adminToken))?.handsTo;
    expect(offered).toHaveLength(1);
    expect(offered?.[0]?.ar).not.toBe('');
    // The employee is not offered it, and neither they nor the manager may do it.
    expect((await seenBy(filed.id, ess.token))?.handsTo).toBeNull();
    for (const token of [ess.token, managerAuth.token]) {
      expect((await hand(filed.id, filed.version, token)).status).toBe(403);
      expect((await hand(filed.id, filed.version + 1, token)).status).toBe(403);
    }
    expect((await hand(filed.id, filed.version + 1)).status).toBe(409);

    const handed = await hand(filed.id, filed.version);
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    const now = handed.body.data as LeaveRequestDto;
    expect(now).toMatchObject({ status: 'pendingManager', pendingStep: 'manager', approvals: [] });
    // HR still decides it while it waits, and has nothing left to hand over.
    expect(now.viewer).toMatchObject({ mayDecide: true, handsTo: null });
    // Somebody else at HR, whose page still holds the version before: told why, not «changed».
    for (const version of [filed.version, now.version]) {
      expect(refusedRules(await hand(now.id, version))).toEqual(['handOverClosed']);
    }
    expect(
      await NotificationModel.countDocuments({
        templateKey: HrLeaveTemplates.RequestSubmitted,
        'entityRef.entityId': filed.id,
        recipientUserId: new Types.ObjectId(managerAuth.userId),
      }).exec(),
    ).toBe(1);

    const approved = await decide(now.id, 'approve', now.version, managerAuth.token);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.data).toMatchObject({ status: 'approved' });
  });

  /** An account holding `leave.approve` at `scope`, for one check. */
  const asApprover = async (
    userId: string,
    scope: 'organization' | 'branch',
    check: () => Promise<void>,
  ): Promise<void> => {
    const role = await rbacService.createRole(
      {
        name: { en: `Approver ${userId} ${scope}`, ar: `معتمد ${userId} ${scope}` },
        permissionKeys: ['leave.view', 'leave.approve'],
      },
      userId,
    );
    await rbacService.ensureAssignment(userId, String(role._id), scope);
    try {
      await check();
    } finally {
      await rbacService.removeAssignment(userId, String(role._id), scope);
    }
  };

  it('is HR’s over the employees they cover, never their own, nor to themselves', async () => {
    await setManager(null);
    const filed = await file(28);

    // An approver of another branch: placed in none, their grant covers nobody here.
    const elsewhere = await mkUser('approver-elsewhere@ecms.local');
    const elsewhereToken = await login('approver-elsewhere@ecms.local');
    await setManager(managerAuth.userId);
    await asApprover(elsewhere, 'branch', async () => {
      expect((await hand(filed.id, filed.version, elsewhereToken)).status).toBe(403);
    });
    // The employee, who works in HR: nobody moves their own leave (C7).
    await asApprover(ess.userId, 'organization', async () => {
      expect((await seenBy(filed.id, ess.token))?.handsTo).toBeNull();
      expect((await hand(filed.id, filed.version, ess.token)).status).toBe(403);
    });
    // The manager, who works in HR: the decision is theirs already.
    await asApprover(managerAuth.userId, 'organization', async () => {
      const viewer = await seenBy(filed.id, managerAuth.token);
      expect(viewer).toMatchObject({ mayDecide: true, handsTo: null });
      const refused = await hand(filed.id, filed.version, managerAuth.token);
      expect(refusedRules(refused)).toEqual(['handOverClosed']);
    });
    expect((await rereadRequest(filed.id)).status).toBe('pendingHr');
  });

  it('comes back to HR where the type asks for both, and is not handed over again', async () => {
    await setManager(null);
    await LeaveTypeModel.updateOne(
      { code: 'REGULAR' },
      { $set: { approvalShape: 'managerThenHr' } },
    );
    try {
      const filed = await file(35);
      await setManager(managerAuth.userId);
      const handed = (await hand(filed.id, filed.version)).body.data as LeaveRequestDto;
      const back = await decide(handed.id, 'approve', handed.version, managerAuth.token);
      expect(back.body.data).toMatchObject({ status: 'pendingHr' });
      const viewer = await seenBy(filed.id, adminToken);
      expect(viewer).toMatchObject({ mayDecide: true, handsTo: null });
    } finally {
      await LeaveTypeModel.updateOne(
        { code: 'REGULAR' },
        { $set: { approvalShape: 'managerOnly' } },
      );
    }
  });

  it('stays with HR where a configured chain would take a new request', async () => {
    await setManager(null);
    const filed = await file(42);
    await setManager(managerAuth.userId);
    const [chain] = await ApprovalWorkflowModel.create([
      {
        requestType: LEAVE_REQUEST_TYPE,
        steps: [{ permissionKey: 'leave.approve', level: 'organization', label: null }],
      },
    ]);
    try {
      expect((await seenBy(filed.id, adminToken))?.handsTo).toBeNull();
      expect(refusedRules(await hand(filed.id, filed.version))).toEqual(['handOverClosed']);
    } finally {
      await ApprovalWorkflowModel.deleteOne({ _id: String(chain?._id) });
    }
    expect((await seenBy(filed.id, adminToken))?.handsTo).toHaveLength(1);
  });

  it('is not offered for a manager who cannot sign in', async () => {
    await setManager(null);
    const filed = await file(24);
    await setManager(managerAuth.userId);
    await UserModel.updateOne({ _id: managerAuth.userId }, { $set: { status: 'suspended' } });
    try {
      expect((await seenBy(filed.id, adminToken))?.handsTo).toEqual([]);
      expect(refusedRules(await hand(filed.id, filed.version))).toEqual(['noManager']);
    } finally {
      await UserModel.updateOne({ _id: managerAuth.userId }, { $set: { status: 'active' } });
    }
  });
});

describe('policy rules — casual/annual accounting, gender (R11)', () => {
  let emp: EmployeeDto;
  let ess: { userId: string; token: string };

  beforeAll(async () => {
    emp = await regEmployee({ managerId: managerAuth.userId });
    ess = await activateEssLogin(emp);
    await grantNextYearHeadroom(emp.id);
  });

  it('deducts casual leave from the ANNUAL balance (R11), with no cap on a single leave (L13)', async () => {
    // Grow the span until it holds MORE than 2 countable days, whatever the weekend/holiday
    // alignment: «عارضة» was refused past two days a time before the owner took the limits out.
    const start = dayOffsetIso(7);
    let endOffset = 9;
    let days = 0;
    while (days <= 2 && endOffset <= 16) {
      const probe = await eligibility(emp.id, {
        typeId: typeId('CASUAL'),
        start,
        end: dayOffsetIso(endOffset),
      });
      days = probe.days;
      if (days <= 2) endOffset += 1;
    }
    expect(days).toBeGreaterThan(2);
    const filed = await submit(
      { typeId: typeId('CASUAL'), startDate: start, endDate: dayOffsetIso(endOffset) },
      ess.token,
    );
    expect(filed.status, JSON.stringify(filed.body)).toBe(201);
    expect((filed.body.data as LeaveRequestDto).days).toBe(days);
    // R11 — the casual request reserves against the ANNUAL balance, in the leave years its days
    // fall in.
    const year = leaveYearOf(cairoToday());
    const thisYear = await annualBalance(emp.id, year);
    const nextYear = await annualBalance(emp.id, year + 1);
    expect(thisYear.reserved + nextYear.reserved).toBe(days);
  });

  it('enforces the gender restriction from the personal snapshot', async () => {
    const res = await submit(
      { typeId: typeId('MATERNITY'), startDate: dayOffsetIso(30), endDate: dayOffsetIso(45), employeeId: emp.id },
      adminToken,
    );
    expect(res.status).toBe(422);
    expect(refusedRules(res)).toContain('gender');
  });
});

describe('a corrected hire date', () => {
  it('works the running year’s grant out again, beside what HR adjusted by hand', async () => {
    const emp = await regEmployee();
    const year = leaveYearOf(cairoToday());
    const before = await annualBalance(emp.id, year);
    const byHand = await request(app)
      .post(`/api/v1/hr/employees/${emp.id}/leave-balances/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ typeId: typeId('ANNUAL'), year, days: 2, reason: 'رصيد للاختبار' });
    expect(byHand.status, JSON.stringify(byHand.body)).toBe(200);

    const correct = async (hiringDate: string): Promise<void> => {
      const { version } = (
        await request(app)
          .get(`/api/v1/hr/employees/${emp.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).body.data as EmployeeDto;
      const res = await request(app)
        .post(`/api/v1/hr/employees/${emp.id}/actions/employment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'dataCorrection', hiringDate, reason: 'كُتب التاريخ خطأ', version });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    };
    const adjustedBecomes = async (days: number): Promise<void> => {
      await vi.waitFor(
        async () => expect((await annualBalance(emp.id, year)).adjusted).toBe(days),
        {
          timeout: 5_000,
          interval: 100,
        },
      );
    };

    // Ten years of service raise the annual leave from 21 days to 30.
    await correct('2012-01-01');
    await adjustedBecomes(2 + 9);
    // The grant itself is not rewritten: the difference is an entry of its own.
    expect((await annualBalance(emp.id, year)).granted).toBe(before.granted);
    // And back: nothing is left behind.
    await correct('2024-01-01');
    await adjustedBecomes(2);
  });
});

// «رصيد السنة بيبدأ من يوم ٢٥/١٢ ليوم ٢٥/١٢ السنة اللى بعدها» and «يقدر يقدم على أجازة بفترة سابقة
// عادي» (owner, 2026-12-23).
describe('the leave year from 25 December, and a request for a past period (L12, L13)', () => {
  let emp: EmployeeDto;
  let ess: { userId: string; token: string };
  /** The current leave year: today's. The one before it is closed. */
  const year = leaveYearOf(cairoToday());

  const ledger = async (): Promise<LeaveLedgerEntryDto[]> => {
    const res = await request(app)
      .get(`/api/v1/hr/employees/${emp.id}/leave-ledger`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.data as LeaveLedgerEntryDto[];
  };
  const adjust = async (inYear: number, days: number): Promise<void> => {
    const res = await request(app)
      .post(`/api/v1/hr/employees/${emp.id}/leave-balances/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ typeId: typeId('ANNUAL'), year: inYear, days, reason: 'رصيد للاختبار' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  /** The `nth` working day before the current leave year began. */
  const closedDay = async (nth: number): Promise<string> => {
    let found = 0;
    for (let back = 1; back < 40; back += 1) {
      const day = dateOnlyIso(addDays(leaveYearStart(year), -back));
      const probe = await eligibility(emp.id, { typeId: typeId('REGULAR'), start: day, end: day });
      if (probe.days > 0) found += 1;
      if (found === nth) return day;
    }
    throw new Error('no working day before the leave year');
  };
  const fileDay = async (day: string): Promise<LeaveRequestDto> => {
    const res = await submit({ typeId: typeId('REGULAR'), startDate: day, endDate: day }, ess.token);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data as LeaveRequestDto;
  };

  beforeAll(async () => {
    // The salary is for the settlement of the exit below, which reads the pay of its month.
    emp = await regEmployee({
      managerId: managerAuth.userId,
      salary: { amount: 10_000, currency: 'EGP' },
    });
    ess = await activateEssLogin(emp);
  });

  it('grants a year from 25 December to 24 December', async () => {
    const grants = (await ledger()).filter((entry) => entry.kind === 'grant');
    expect(grants.map((grant) => [grant.year, grant.effectiveFrom, grant.effectiveTo])).toEqual([
      [year, `${String(year - 1)}-12-25`, `${String(year)}-12-24`],
    ]);
  });

  it('says that the days from 25 December wait for that day, not that the balance ran out', async () => {
    const probe = await eligibility(emp.id, {
      typeId: typeId('REGULAR'),
      start: dateOnlyIso(leaveYearStart(year + 1)),
      end: dateOnlyIso(addDays(leaveYearStart(year + 1), 6)),
    });
    expect(probe.violations).toEqual([{ rule: 'yearNotOpen', severity: 'hard', detail: null }]);
  });

  it('cuts a request that crosses 25 December between the two years’ balances', async () => {
    await adjust(year + 1, 10);
    // A week each side of the boundary holds working days in both, whatever day it falls on.
    const start = dateOnlyIso(addDays(leaveYearStart(year + 1), -7));
    const end = dateOnlyIso(addDays(leaveYearStart(year + 1), 6));
    const res = await submit({ typeId: typeId('REGULAR'), startDate: start, endDate: end }, ess.token);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const filed = res.body.data as LeaveRequestDto;
    const reserved = (await ledger()).filter((entry) => entry.kind === 'reserve');
    expect(
      reserved
        .map((entry) => [entry.year, entry.effectiveFrom, entry.effectiveTo])
        .sort((a, b) => Number(a[0]) - Number(b[0])),
    ).toEqual([
      [year, start, `${String(year)}-12-24`],
      [year + 1, `${String(year)}-12-25`, end],
    ]);
    expect(reserved.reduce((sum, entry) => sum + entry.days, 0)).toBe(filed.days);

    const cancelled = await request(app)
      .post(`/api/v1/hr/leave-requests/${filed.id}/cancel`)
      .set('Authorization', `Bearer ${ess.token}`)
      .send({ version: filed.version });
    expect(cancelled.status).toBe(200);
    expect((await annualBalance(emp.id, year)).reserved).toBe(0);
    expect((await annualBalance(emp.id, year + 1)).reserved).toBe(0);
  });

  it('takes a day of a closed year from the current balance, where what was left moved', async () => {
    const day = await closedDay(1);
    const before = await annualBalance(emp.id, year);
    const probe = await eligibility(
      emp.id,
      { typeId: typeId('REGULAR'), start: day, end: day },
      ess.token,
    );
    expect(probe).toMatchObject({ days: 1, available: before.available, violations: [] });

    const filed = await fileDay(day);
    expect(filed.status).toBe('pendingManager');
    expect((await annualBalance(emp.id, year)).reserved).toBe(1);
    // Fully past: the approval completes it, and the day is spent from the same balance.
    const approved = await decide(filed.id, 'approve', filed.version, managerAuth.token);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect((await rereadRequest(filed.id)).status).toBe('completed');
    const after = await annualBalance(emp.id, year);
    expect([after.reserved, after.consumed]).toEqual([0, 1]);

    // The day is taken: filed again, it would be deducted twice.
    const again = await submit(
      { typeId: typeId('CASUAL'), startDate: day, endDate: day },
      ess.token,
    );
    expect(again.status).toBe(422);
    expect(refusedRules(again)).toEqual(['overlap']);
  });

  it('takes it from its own year while that year still has it, and moves it on when it is refused', async () => {
    await adjust(year - 1, 1);
    const filed = await fileDay(await closedDay(2));
    expect((await annualBalance(emp.id, year - 1)).reserved).toBe(1);

    const before = await annualBalance(emp.id, year);
    const rejected = await decide(filed.id, 'reject', filed.version, managerAuth.token);
    expect(rejected.status).toBe(200);
    // The closed year keeps nothing: its day is carried to the year the employee takes from.
    expect(await annualBalance(emp.id, year - 1)).toMatchObject({ reserved: 0, available: 0 });
    expect((await annualBalance(emp.id, year)).available).toBe(before.available + 1);
  });

  it('moves no more than the carryover cap, whatever was released before', async () => {
    const setCarryover = async (body: Record<string, unknown>): Promise<void> => {
      const { __v: version } = (await LeaveTypeModel.findById(typeId('ANNUAL')).lean().exec()) as {
        __v: number;
      };
      const res = await request(app)
        .patch(`/api/v1/hr/leave-types/${typeId('ANNUAL')}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...body, version });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    await adjust(year - 1, 2);
    const filed = [await fileDay(await closedDay(3)), await fileDay(await closedDay(4))];
    const before = await annualBalance(emp.id, year);
    await setCarryover({ carryoverMode: 'cap', carryoverCapDays: 2 });
    try {
      for (const { id, version } of filed) {
        expect((await decide(id, 'reject', version, managerAuth.token)).status).toBe(200);
      }
    } finally {
      await setCarryover({ carryoverMode: 'carryAll', carryoverCapDays: null });
    }
    // One day moved in the case above, so the cap leaves room for one of these two.
    expect((await annualBalance(emp.id, year)).available).toBe(before.available + 1);
    expect((await annualBalance(emp.id, year - 1)).available).toBe(1);
  });

  it('files any past period back to the hire date, and none before it', async () => {
    const res = await submit(
      { typeId: typeId('UMRAH'), startDate: '2024-03-03', endDate: '2024-03-05' },
      ess.token,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const before = await submit(
      { typeId: typeId('UMRAH'), startDate: '2023-12-27', endDate: '2024-01-02' },
      ess.token,
    );
    expect(before.status).toBe(422);
    expect(refusedRules(before)).toEqual(['beforeHire']);
  });

  it('counts a day that moved to the next year once when the employee exits', async () => {
    const { version } = await rereadEmployee(emp.id);
    const exited = await request(app)
      .post(`/api/v1/hr/employees/${emp.id}/actions/exit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'resignation', eligibleForRehire: true, version });
    expect(exited.status, JSON.stringify(exited.body)).toBe(201);
    await settle();
    const res = await request(app)
      .get(`/api/v1/hr/employees/${emp.id}/settlement`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const lost = (res.body.data as { expiredLeave: SettlementLeaveBalanceDto[] }).expiredLeave;
    // Of the closed year only the day over the cap was lost; the two that moved are in the current.
    expect(lost.find((row) => row.year === year - 1)?.expiredDays).toBe(1);
  });

  it('leaves the days of a leave returned from on its first day free', async () => {
    const other = await regEmployee({ managerId: managerAuth.userId });
    const session = await activateEssLogin(other);
    const file = (start: string, end: string) =>
      submit({ typeId: typeId('UMRAH'), startDate: start, endDate: end }, session.token);
    const res = await file(dayOffsetIso(0), dayOffsetIso(6));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const filed = res.body.data as LeaveRequestDto;
    expect((await decide(filed.id, 'approve', filed.version, managerAuth.token)).status).toBe(200);
    const returned = await request(app)
      .post(`/api/v1/hr/leave-requests/${filed.id}/return`)
      .set('Authorization', `Bearer ${managerAuth.token}`)
      .send({
        actualReturnDate: dayOffsetIso(0),
        version: (await rereadRequest(filed.id)).version,
      });
    expect(returned.status, JSON.stringify(returned.body)).toBe(200);
    // It took no day, so a leave that starts before it is filed over the same days.
    const again = await file(dayOffsetIso(-6), dayOffsetIso(6));
    expect(again.status, JSON.stringify(again.body)).toBe(201);
  });
});

describe('sick leave — certificate gate + tiered pay on backdated completion (R4/R7)', () => {
  it('refuses approval without an attachment, then completes a fully-past span with 75% tiers', async () => {
    const emp = await regEmployee({ managerId: managerAuth.userId });
    const ess = await activateEssLogin(emp);
    const res = await submit(
      { typeId: typeId('SICK'), startDate: dayOffsetIso(-2), endDate: dayOffsetIso(-1) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;

    const blocked = await decide(created.id, 'approve', created.version, managerAuth.token);
    expect(blocked.status).toBe(422);

    const attached = await request(app)
      .post(`/api/v1/hr/leave-requests/${created.id}/attachments`)
      .set('Authorization', `Bearer ${ess.token}`)
      .attach('file', Buffer.from('%PDF-1.4 certificate'), 'certificate.pdf');
    expect(attached.status).toBe(200);

    const approved = await decide(
      created.id,
      'approve',
      (attached.body.data as LeaveRequestDto).version,
      managerAuth.token,
    );
    expect(approved.status).toBe(200);
    // R4 — the span is fully past: catch-up transitions straight through to completed.
    const final = await rereadRequest(created.id);
    expect(final.status).toBe('completed');

    const ledger = await request(app)
      .get(`/api/v1/hr/employees/${emp.id}/leave-ledger?typeId=${typeId('SICK')}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ledger.status).toBe(200);
    const entries = ledger.body.data as LeaveLedgerEntryDto[];
    const consume = entries.filter((e) => e.kind === 'consume');
    expect(consume.length).toBeGreaterThan(0);
    for (const entry of consume) {
      expect(entry.paidBreakdown[0]?.payRate).toBe(75);
    }
  });
});

describe("leave attachments — listed and served by the request's own visibility (R9)", () => {
  /** A file's bytes, read whole: superagent keeps no body of its own for a PDF. */
  const readBytes = (token: string, path: string) =>
    request(app)
      .get(path)
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          done(null, Buffer.concat(chunks));
        });
      });

  it('lists the medical certificate and serves it to the requester and the manager, and to nobody else', async () => {
    const emp = await regEmployee({ managerId: managerAuth.userId });
    const ess = await activateEssLogin(emp);
    const res = await submit(
      { typeId: typeId('SICK'), startDate: dayOffsetIso(-1), endDate: dayOffsetIso(-1) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;
    const base = `/api/v1/hr/leave-requests/${created.id}/attachments`;

    // Nothing attached yet: an empty list, not an error.
    const empty = await request(app).get(base).set('Authorization', `Bearer ${ess.token}`);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);

    const pdf = Buffer.from('%PDF-1.4 medical report');
    const attached = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${ess.token}`)
      .attach('file', pdf, 'medical-report.pdf');
    expect(attached.status).toBe(200);
    const fileId = (attached.body.data as LeaveRequestDto).attachments[0] as string;

    for (const token of [ess.token, managerAuth.token]) {
      const list = await request(app).get(base).set('Authorization', `Bearer ${token}`);
      expect(list.status).toBe(200);
      expect(list.body.data as LeaveAttachmentDto[]).toEqual([
        expect.objectContaining({
          id: fileId,
          name: 'medical-report.pdf',
          mime: 'application/pdf',
          size: pdf.length,
        }),
      ]);
      const bytes = await readBytes(token, `${base}/${fileId}`);
      expect(bytes.status).toBe(200);
      expect(String(bytes.headers['content-type'])).toContain('application/pdf');
      expect(String(bytes.headers['cache-control'])).toContain('no-store');
      expect((bytes.body as Buffer).equals(pdf)).toBe(true);
    }

    // Another employee's self-service login reaches neither the list nor the bytes, and a file id
    // that is not on this request is not served from it.
    const stranger = await activateEssLogin(await regEmployee());
    expect(
      (await request(app).get(base).set('Authorization', `Bearer ${stranger.token}`)).status,
    ).toBe(404);
    expect((await readBytes(stranger.token, `${base}/${fileId}`)).status).toBe(404);
    expect((await readBytes(ess.token, `${base}/${'0'.repeat(24)}`)).status).toBe(404);
  });

  it('keeps a file replaced through the platform listed, and lets a break-glass erase remove a decided request’s file', async () => {
    const emp = await regEmployee({ managerId: managerAuth.userId });
    const ess = await activateEssLogin(emp);
    const res = await submit(
      { typeId: typeId('SICK'), startDate: dayOffsetIso(-1), endDate: dayOffsetIso(-1) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;
    const base = `/api/v1/hr/leave-requests/${created.id}/attachments`;
    const attached = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${ess.token}`)
      .attach('file', Buffer.from('%PDF-1.4 first'), 'first.pdf');
    expect(attached.status).toBe(200);
    const fileId = (attached.body.data as LeaveRequestDto).attachments[0] as string;

    // Replaced through the platform: a new version under a new id. The request still lists, and
    // serves, the file it holds.
    const replaced = await request(app)
      .post(`/api/v1/platform/files/${fileId}/replace`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('%PDF-1.4 second'), {
        filename: 'second.pdf',
        contentType: 'application/pdf',
      });
    expect(replaced.status).toBe(201);
    const list = await request(app).get(base).set('Authorization', `Bearer ${ess.token}`);
    expect((list.body.data as LeaveAttachmentDto[]).map((file) => file.id)).toEqual([fileId]);
    expect((await readBytes(ess.token, `${base}/${fileId}`)).status).toBe(200);

    // Decided, the request takes no file from the requester — but the platform's erase (what
    // «مسح نهائي» of an employee runs for every file they own) still removes this one.
    const rejected = await decide(
      created.id,
      'reject',
      (await rereadRequest(created.id)).version,
      managerAuth.token,
    );
    expect(rejected.status).toBe(200);
    const late = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${ess.token}`)
      .attach('file', Buffer.from('%PDF-1.4 late'), 'late.pdf');
    expect(late.status).toBe(422);
    const erased = await request(app)
      .delete(`/api/v1/platform/files/${fileId}/permanent`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(erased.status).toBe(204);
  });
});

describe('status-affecting leave (L2/R5) + exit settlement (R12)', () => {
  it('drives the employee to onLeave for long unpaid leave and back on early return', async () => {
    const emp = await regEmployee({ managerId: managerAuth.userId });
    const ess = await activateEssLogin(emp);
    // 20 calendar days from today — over the 14-day unpaid threshold (managerThenHr chain).
    const res = await submit(
      { typeId: typeId('UNPAID'), startDate: dayOffsetIso(0), endDate: dayOffsetIso(19) },
      ess.token,
    );
    expect(res.status).toBe(201);
    let reqDto = res.body.data as LeaveRequestDto;
    // The page offers the decision to whoever the step waits on, HR at any step, never the employee.
    const mayDecide = async (token: string): Promise<boolean | undefined> => {
      const page = await request(app)
        .get(`/api/v1/hr/leave-requests/${reqDto.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(page.status).toBe(200);
      return (page.body.data as LeaveRequestDto).viewer?.mayDecide;
    };
    const readers = [ess.token, managerAuth.token, adminToken];
    expect(await Promise.all(readers.map(mayDecide))).toEqual([false, true, true]);

    const managerStep = await decide(reqDto.id, 'approve', reqDto.version, managerAuth.token);
    expect(managerStep.status).toBe(200);
    expect((managerStep.body.data as LeaveRequestDto).status).toBe('pendingHr');
    reqDto = managerStep.body.data as LeaveRequestDto;
    expect(await Promise.all(readers.map(mayDecide))).toEqual([false, false, true]);
    const managerAgain = await decide(reqDto.id, 'approve', reqDto.version, managerAuth.token);
    expect(managerAgain.status).toBe(403);

    const hrStep = await decide(reqDto.id, 'approve', reqDto.version, adminToken);
    expect(hrStep.status).toBe(200);
    expect(await mayDecide(adminToken)).toBe(false);
    // Start = today → immediate activation (R4) + leaveStart drive (§1.2).
    const active = await rereadRequest(reqDto.id);
    expect(active.status).toBe('active');
    expect(active.statusDriveOutcome).toBe('applied');
    expect((await rereadEmployee(emp.id)).status).toBe('onLeave');

    // Early return effective TODAY (a future return date would schedule the leaveEnd action
    // for that date instead — R5 semantics): completed + status projected back immediately.
    const returned = await request(app)
      .post(`/api/v1/hr/leave-requests/${active.id}/return`)
      .set('Authorization', `Bearer ${managerAuth.token}`)
      .send({ actualReturnDate: dayOffsetIso(0), version: active.version });
    expect(returned.status).toBe(200);
    expect((returned.body.data as LeaveRequestDto).status).toBe('completed');
    expect((await rereadEmployee(emp.id)).status).not.toBe('onLeave');
    // The days given back are free to ask for again.
    const day = dayOffsetIso(1);
    const again = await eligibility(emp.id, { typeId: typeId('UNPAID'), start: day, end: day });
    expect(again.violations.map((v) => v.rule)).not.toContain('overlap');
  });

  it('settles open leave and expires balances when the employee exits (R12)', async () => {
    const emp = await regEmployee({ managerId: managerAuth.userId });
    const ess = await activateEssLogin(emp);
    // From late November on, today + 30 falls in next year's leave year, which holds no balance yet.
    await grantNextYearHeadroom(emp.id);
    const day = await countableOffset(emp.id, typeId('REGULAR'), 30);
    const res = await submit(
      { typeId: typeId('REGULAR'), startDate: dayOffsetIso(day), endDate: dayOffsetIso(day) },
      ess.token,
    );
    expect(res.status).toBe(201);
    const created = res.body.data as LeaveRequestDto;

    const fresh = await rereadEmployee(emp.id);
    const exited = await request(app)
      .post(`/api/v1/hr/employees/${emp.id}/actions/exit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'resignation', eligibleForRehire: true, version: fresh.version });
    expect(exited.status).toBe(201);
    await settle();

    expect((await rereadRequest(created.id)).status).toBe('cancelled');
    const rows = await balances(emp.id);
    for (const row of rows) expect(row.available).toBe(0);
  });
});

// «هنخلي كل الفلترز multi زي checkbox كدا اقدر اختار اكتر من حاجه»: all requests' status and type
// take several values, one comma list each, ORed; a single value still parses.
describe('the all-requests list filters take several', () => {
  it('lists by several statuses and several types at once', async () => {
    const emp = await regEmployee({ managerId: managerAuth.userId });
    const ess = await activateEssLogin(emp);
    await grantNextYearHeadroom(emp.id);
    const file = async (type: string, start: string, end: string): Promise<LeaveRequestDto> => {
      const res = await submit({ typeId: typeId(type), startDate: start, endDate: end }, ess.token);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.data as LeaveRequestDto;
    };
    const pendingDay = await countableOffset(emp.id, typeId('REGULAR'), 14);
    const pending = await file('REGULAR', dayOffsetIso(pendingDay), dayOffsetIso(pendingDay));
    const cancelDay = await countableOffset(emp.id, typeId('REGULAR'), 30);
    const toCancel = await file('REGULAR', dayOffsetIso(cancelDay), dayOffsetIso(cancelDay));
    const cancelled = await request(app)
      .post(`/api/v1/hr/leave-requests/${toCancel.id}/cancel`)
      .set('Authorization', `Bearer ${ess.token}`)
      .send({ version: toCancel.version });
    expect(cancelled.status).toBe(200);
    const sick = await file('SICK', dayOffsetIso(-2), dayOffsetIso(-1));
    expect([pending.status, sick.status]).toEqual(['pendingManager', 'pendingManager']);

    const ids = async (query: Record<string, string>): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/hr/leave-requests')
        .query({ pageSize: 100, employeeId: emp.id, ...query })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return (res.body.data as LeaveRequestDto[]).map((r) => r.id);
    };

    expect(await ids({ typeId: `${typeId('REGULAR')},${typeId('SICK')}` })).toEqual(
      expect.arrayContaining([pending.id, toCancel.id, sick.id]),
    );
    const regular = await ids({ typeId: typeId('REGULAR') });
    expect(regular).toEqual(expect.arrayContaining([pending.id, toCancel.id]));
    expect(regular).not.toContain(sick.id);

    expect(await ids({ status: 'pendingManager,cancelled' })).toEqual(
      expect.arrayContaining([pending.id, toCancel.id, sick.id]),
    );
    expect(await ids({ status: 'cancelled' })).toEqual([toCancel.id]);
    expect(await ids({ status: 'pendingManager', typeId: typeId('REGULAR') })).toEqual([pending.id]);

    const bad = await request(app)
      .get('/api/v1/hr/leave-requests')
      .query({ status: 'cancelled,nonsense' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bad.status).toBe(400);
  });
});
