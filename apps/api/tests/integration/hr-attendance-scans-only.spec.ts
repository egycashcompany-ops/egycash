// Attendance as it ships since 23 December: a check-in and a check-out, and nothing else.
//
// «مش عايز مواعيد حضور وانصراف تبقى فعالة .. المهم إن الشخص يبصم حضور وانصراف فقط .. مش عايزها
// مرتبطة بالدوريات والشيفتات» — `hr.attendance.workingTimesEnabled` is off, and this suite changes
// nothing about it until its last block. Every employee here HAS hours to be measured against (a
// shift, or the company's nine-to-five), because the point is that nobody is.
//
// What needs a database and could not be pinned by the unit specs: rows written while working times
// were in force, the import re-deriving the evening a morning check-out closes, and one answer
// across the sheet, the month and the record.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  HrAttendanceSettingKeys,
  HrLeaveSettingKeys,
  platformPermissions,
  SettingKeys,
  type AttendanceDayDto,
  type AttendanceDecisionDto,
  type AttendanceEmployeeSummaryDto,
  type AttendanceRegularizationDto,
  type AttendanceSheetRowDto,
  type AttendanceSheetSummaryDto,
  type EmployeeDto,
  type ShiftDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getDirectoryAttendanceDay } from '../../src/platform/directory';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import {
  addDays,
  cairoToday,
  dateOnlyIso,
  isoWeekday,
} from '../../src/modules/hr/shared/business-date';
import { HolidayModel } from '../../src/modules/hr/work-calendar/holiday.model';
import { AttendanceDayModel, cairoInstant } from '../../src/modules/hr/attendance';
import { AttendanceRegularizationModel } from '../../src/modules/hr/attendance/regularizations/regularization.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const DEVICE = 'scans-only-gate';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let plainToken: string;
let settingCtx: AuthContext;
let BRANCH_ID = '';
let DEPARTMENT_ID = '';
let JOB_TITLE_ID = '';
let GENERAL: ShiftDto;
let phoneCounter = 63_000_000;
let nidCounter = 0;

/** Two whole days ago: over whatever the clock says, and inside the import's recompute window. */
const DAY = addDays(cairoToday(), -2);
const NEXT = addDays(DAY, 1);

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-scans-only-test-${Date.now()}`;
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

const login = async (identifier: string): Promise<string> => {
  await getCache().delByPrefix('rl:');
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password: PASSWORD });
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const get = async <T>(path: string): Promise<T> => {
  const res = await request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: T }).data;
};
const post = async <T>(path: string, body: Record<string, unknown>, status = 201): Promise<T> => {
  const res = await request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return (res.body as { data: T }).data;
};

const workingTimes = async (enabled: boolean): Promise<void> => {
  await settingsService.set(settingCtx, {
    key: HrAttendanceSettingKeys.WorkingTimesEnabled,
    scope: 'organization',
    value: enabled,
  });
};

/** An employee on the 09:00–17:00 shift, or — `shift: false` — on the company's nine-to-five. */
const employee = async (options: { shift: boolean } = { shift: true }): Promise<EmployeeDto> => {
  const made = await post<EmployeeDto>('/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr: 'موظف البصمة',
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
      jobTitleId: JOB_TITLE_ID,
      departmentId: DEPARTMENT_ID,
      branchId: BRANCH_ID,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2024-01-01T00:00:00.000Z',
    },
    hiringDate: '2024-01-01T00:00:00.000Z',
  });
  if (options.shift) {
    await post('/hr/attendance/assignments', {
      employeeId: made.id,
      shiftId: GENERAL.id,
      fromDate: '2024-01-02',
    });
  }
  return made;
};

/** A reader's scans, through the relay's own endpoint — which re-derives the days they touch. */
const scan = (
  who: EmployeeDto,
  ...scans: { on: Date; time: string; direction: 'in' | 'out' }[]
): Promise<unknown> =>
  post(
    '/hr/attendance/punches/import',
    {
      rows: scans.map((s) => ({
        employeeNumber: who.employeeNumber,
        at: cairoInstant(s.on, s.time).toISOString(),
        direction: s.direction,
        deviceId: DEVICE,
      })),
    },
    200,
  );
const recompute = (who: EmployeeDto, from: Date, to = from): Promise<unknown> =>
  post(
    '/hr/attendance/days/recompute',
    { employeeId: who.id, from: dateOnlyIso(from), to: dateOnlyIso(to) },
    200,
  );

const sheetRow = async (who: EmployeeDto, date: Date): Promise<AttendanceSheetRowDto> => {
  const rows = await get<AttendanceSheetRowDto[]>(
    `/hr/attendance/days/sheet?date=${dateOnlyIso(date)}&branchId=${BRANCH_ID}&search=${who.code}`,
  );
  expect(rows).toHaveLength(1);
  return rows[0] as AttendanceSheetRowDto;
};
const storedDay = async (who: EmployeeDto, date: Date): Promise<AttendanceDayDto | null> => {
  const iso = dateOnlyIso(date);
  const rows = await get<AttendanceDayDto[]>(
    `/hr/attendance/days?from=${iso}&to=${iso}&employeeId=${who.id}`,
  );
  return rows[0] ?? null;
};
/** Approves `minutes` of a stored day's overtime, at its own version; answers the HTTP status. */
const approve = async (day: AttendanceDayDto | null, minutes: number): Promise<number> =>
  (
    await request(app)
      .post(`/api/v1/hr/attendance/overtime/${day?.id ?? ''}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ approvedMinutes: minutes, version: day?.version ?? 0 })
  ).status;
/** The exported file's header row for one person and date. */
const exportedHeaders = async (who: EmployeeDto, date: Date): Promise<string> => {
  const iso = dateOnlyIso(date);
  const res = await request(app)
    .get(`/api/v1/hr/attendance/export?from=${iso}&to=${iso}&search=${who.code}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, res.text).toBe(200);
  expect(res.text).toContain(who.code);
  return res.text.split('\n')[0] ?? '';
};
const summaryOf = (who: EmployeeDto, date: Date): Promise<AttendanceEmployeeSummaryDto> =>
  get(
    `/hr/attendance/days/employee-summary?employeeId=${who.id}&from=${dateOnlyIso(date)}&to=${dateOnlyIso(date)}`,
  );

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
  settingCtx = {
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
  await settingsService.set(settingCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  // Every date a working day, whatever the calendar says on the day the suite runs.
  await settingsService.set(settingCtx, {
    key: HrLeaveSettingKeys.WeekendDays,
    scope: 'organization',
    value: [],
  });
  await HolidayModel.deleteMany({});
  adminToken = await login('admin@ecms.local');
  await mkUser('plain@ecms.local');
  plainToken = await login('plain@ecms.local');

  BRANCH_ID = (
    await post<{ id: string }>('/platform/branches', {
      code: '071',
      name: { ar: 'فرع البصمة', en: 'Scans' },
    })
  ).id;
  DEPARTMENT_ID = (
    await post<{ id: string }>('/platform/departments', {
      code: 'DEP-SCAN-1',
      name: { ar: 'إدارة البصمة', en: 'Scans' },
      branchId: BRANCH_ID,
    })
  ).id;
  JOB_TITLE_ID = (
    await post<{ id: string }>('/platform/job-titles', {
      code: 'JT-SCAN-1',
      name: { ar: 'أخصائي', en: 'Specialist' },
      jobGrade: 'G5',
    })
  ).id;
  await post('/hr/attendance/devices', { code: DEVICE, name: 'Gate', branchId: BRANCH_ID });
  const shifts = await get<ShiftDto[]>('/hr/attendance/shifts');
  GENERAL = shifts.find((s) => s.code === 'GENERAL') as ShiftDto;
  expect(GENERAL).toBeDefined();
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('a day is its check-in and its check-out', () => {
  it('says so to anybody signed in, without a permission', async () => {
    const res = await request(app)
      .get('/api/v1/hr/attendance/working-times')
      .set('Authorization', `Bearer ${plainToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ enabled: false });
    expect((await request(app).get('/api/v1/hr/attendance/working-times')).status).toBe(401);
  });

  it('in at 11:00 and out at 15:00 is present — no lateness, no shortfall, no expected hours', async () => {
    for (const shift of [true, false]) {
      const emp = await employee({ shift });
      await scan(
        emp,
        { on: DAY, time: '11:00', direction: 'in' },
        { on: DAY, time: '15:00', direction: 'out' },
      );
      const row = await sheetRow(emp, DAY);
      expect(row, `shift: ${String(shift)}`).toMatchObject({
        status: 'present',
        expectedStartAt: null,
        expectedEndAt: null,
      });
      expect(row.day).toMatchObject({
        shiftId: null,
        workedMinutes: 240,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        shortfallMinutes: 0,
        overtimeMinutes: 0,
        requiredMinutes: null,
      });
      expect(await storedDay(emp, DAY)).toMatchObject({ status: 'present', workedMinutes: 240 });
      expect(await summaryOf(emp, DAY)).toMatchObject({
        daysPresent: 1,
        lateDays: 0,
        shortfallMinutesTotal: 0,
      });
    }
  });

  it('twelve hours is twelve hours worked, and no overtime', async () => {
    const emp = await employee();
    await scan(
      emp,
      { on: DAY, time: '08:00', direction: 'in' },
      { on: DAY, time: '20:00', direction: 'out' },
    );
    expect(await storedDay(emp, DAY)).toMatchObject({ workedMinutes: 720, overtimeMinutes: 0 });
  });

  it('nobody scanned: «غائب» on the sheet, and stored as «لا يوجد تسجيل», which payroll does not deduct', async () => {
    for (const shift of [true, false]) {
      const emp = await employee({ shift });
      await recompute(emp, DAY);
      expect((await sheetRow(emp, DAY)).status).toBe('absent');
      expect((await storedDay(emp, DAY))?.status).toBe('noRecord');
    }
  });
});

describe('somebody absent, and what changes it', () => {
  it('is absent today before any scan, and a manager’s decision answers for the day', async () => {
    const emp = await employee();
    expect((await sheetRow(emp, DAY)).status).toBe('absent');
    const decided = await request(app)
      .post('/api/v1/hr/attendance/decisions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: emp.id,
        workDate: dateOnlyIso(DAY),
        type: 'markPresent',
        inAt: cairoInstant(DAY, '09:00').toISOString(),
        reason: 'كان في الفرع والجهاز معطل',
      });
    expect(decided.status, JSON.stringify(decided.body)).toBe(201);
    expect((await sheetRow(emp, DAY)).status).toBe('checkedIn');
  });
});

describe('the weekly rest day', () => {
  const restOn = (...days: Date[]): Promise<unknown> =>
    settingsService.set(settingCtx, {
      key: HrLeaveSettingKeys.WeekendDays,
      scope: 'organization',
      value: days.map(isoWeekday),
    });
  beforeAll(() => restOn(DAY, NEXT));
  afterAll(() => restOn());

  it('is a day at work for whoever scanned on it, everywhere it is read', async () => {
    const emp = await employee();
    await scan(emp, { on: DAY, time: '11:00', direction: 'in' });
    expect(await storedDay(emp, DAY)).toMatchObject({
      status: 'checkedIn',
      firstInAt: cairoInstant(DAY, '11:00').toISOString(),
    });
    await scan(emp, { on: DAY, time: '15:00', direction: 'out' });
    expect(await storedDay(emp, DAY)).toMatchObject({ status: 'present', workedMinutes: 240 });
    const row = await sheetRow(emp, DAY);
    expect(row).toMatchObject({
      status: 'present',
      arrivedLateMinutes: null,
      expectedStartAt: null,
    });
    expect(row.day?.lastOutAt).toBe(cairoInstant(DAY, '15:00').toISOString());
    expect(await summaryOf(emp, DAY)).toMatchObject({ daysPresent: 1, daysExpected: 1 });
  });

  it('stays a rest day for whoever did not, and no decision changes that', async () => {
    const emp = await employee();
    await recompute(emp, DAY);
    expect((await storedDay(emp, DAY))?.status).toBe('weekend');
    expect((await sheetRow(emp, DAY)).status).toBe('weekend');
    await post('/hr/attendance/decisions', {
      employeeId: emp.id,
      workDate: dateOnlyIso(DAY),
      type: 'markAbsent',
      reason: 'لم يكن على رأس العمل في هذا اليوم',
    });
    expect((await storedDay(emp, DAY))?.status).toBe('weekend');
    expect(await summaryOf(emp, DAY)).toMatchObject({
      daysPresent: 0,
      daysExpected: 0,
      absentDays: 0,
    });
  });

  it('a night that starts on it is that day’s; the morning after is still a rest day', async () => {
    const emp = await employee();
    await scan(emp, { on: DAY, time: '20:00', direction: 'in' });
    await scan(emp, { on: NEXT, time: '08:00', direction: 'out' });
    expect(await storedDay(emp, DAY)).toMatchObject({ status: 'present', workedMinutes: 720 });
    expect((await sheetRow(emp, NEXT)).status).toBe('weekend');
  });

  it('a day stored as a rest day before this reads as worked, without waiting for a recompute', async () => {
    const emp = await employee();
    await scan(
      emp,
      { on: DAY, time: '09:00', direction: 'in' },
      { on: DAY, time: '17:00', direction: 'out' },
    );
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(emp.id), workDate: DAY },
      { $set: { status: 'weekend', firstInAt: null, lastOutAt: null, workedMinutes: 0 } },
    ).exec();
    // Whether or not anybody is being measured against hours.
    for (const enabled of [false, true]) {
      await workingTimes(enabled);
      try {
        const row = await sheetRow(emp, DAY);
        expect(row, `working times: ${String(enabled)}`).toMatchObject({ status: 'present' });
        expect(row.day?.firstInAt).toBe(cairoInstant(DAY, '09:00').toISOString());
        expect(await summaryOf(emp, DAY)).toMatchObject({
          daysPresent: 1,
          totalWorkedMinutes: 480,
        });
        const operations = await getDirectoryAttendanceDay([emp.id], DAY);
        expect(operations.get(emp.id)?.status).toBe('present');
      } finally {
        await workingTimes(false);
      }
    }
    // A month payroll has closed keeps what it was paid on.
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(emp.id), workDate: DAY },
      { $set: { frozenAt: new Date() } },
    ).exec();
    expect((await sheetRow(emp, DAY)).status).toBe('weekend');
  });

  it('and with working times in force, nobody is late for it', async () => {
    const emp = await employee();
    await workingTimes(true);
    try {
      await scan(
        emp,
        { on: DAY, time: '11:00', direction: 'in' },
        { on: DAY, time: '15:00', direction: 'out' },
      );
      expect(await sheetRow(emp, DAY)).toMatchObject({
        status: 'present',
        arrivedLateMinutes: null,
        expectedStartAt: null,
      });
      expect(await storedDay(emp, DAY)).toMatchObject({
        workedMinutes: 240,
        lateMinutes: 0,
        shortfallMinutes: 0,
        overtimeMinutes: 0,
      });
      expect(await summaryOf(emp, DAY)).toMatchObject({ lateDays: 0, shortfallMinutesTotal: 0 });
    } finally {
      await workingTimes(false);
    }
  });
});

describe('a night, with nobody having said it is one', () => {
  it('the morning check-out closes the evening — on the record too, the moment it is imported', async () => {
    const emp = await employee();
    await scan(emp, { on: DAY, time: '20:00', direction: 'in' });
    expect((await storedDay(emp, DAY))?.status).toBe('checkedIn');

    await scan(emp, { on: NEXT, time: '08:00', direction: 'out' });
    const evening = await storedDay(emp, DAY);
    expect(evening).toMatchObject({ status: 'present', workedMinutes: 720 });
    expect(evening?.lastOutAt).toBe(cairoInstant(NEXT, '08:00').toISOString());
    expect((await sheetRow(emp, DAY)).status).toBe('present');
    // …and is not the next day's scan as well.
    expect((await sheetRow(emp, NEXT)).status).toBe('absent');
  });

  it('and so it does over a check-in pressed at the reader after midnight', async () => {
    const emp = await employee();
    await scan(emp, { on: DAY, time: '20:00', direction: 'in' });
    await scan(emp, { on: NEXT, time: '00:30', direction: 'in' });
    // Until they check out, the last scan is the evening's leaving, as one before midnight would be.
    expect(await storedDay(emp, DAY)).toMatchObject({ status: 'present', workedMinutes: 270 });
    await scan(emp, { on: NEXT, time: '08:00', direction: 'out' });
    expect(await storedDay(emp, DAY)).toMatchObject({ status: 'present', workedMinutes: 720 });
    expect((await sheetRow(emp, NEXT)).status).toBe('absent');
  });

  it('and gives a check-out back when the day it was made on turns out to be worked', async () => {
    const emp = await employee();
    await scan(emp, { on: DAY, time: '20:00', direction: 'in' });
    await scan(emp, { on: NEXT, time: '07:55', direction: 'in' });
    await scan(emp, { on: NEXT, time: '08:00', direction: 'out' });
    expect((await storedDay(emp, DAY))?.status).toBe('present');
    await scan(emp, { on: NEXT, time: '17:00', direction: 'out' });
    expect((await storedDay(emp, DAY))?.status).toBe('checkedIn');
    expect(await storedDay(emp, NEXT)).toMatchObject({ status: 'present', workedMinutes: 545 });
  });

  it('a rest day given after it is no decision against the reader', async () => {
    const emp = await employee();
    await scan(emp, { on: DAY, time: '20:00', direction: 'in' });
    await scan(emp, { on: NEXT, time: '08:00', direction: 'out' });
    const decide = (workDate: Date) =>
      post<AttendanceDecisionDto>('/hr/attendance/decisions', {
        employeeId: emp.id,
        workDate: dateOnlyIso(workDate),
        type: 'markAbsent',
        reason: 'لم يكن على رأس العمل في هذا اليوم',
      });
    expect((await decide(NEXT)).overrodePunch).toBe(false);
    expect((await decide(DAY)).overrodePunch).toBe(true);
  });
});

describe('a correction is its own day’s, and its neighbours keep their scans', () => {
  const [A, B, C] = [addDays(DAY, -2), addDays(DAY, -1), DAY] as [Date, Date, Date];
  /** HR's direct edit: the same `apply` an approved request reaches, in one call. */
  const correct = async (who: EmployeeDto, date: Date, from: Date, to: Date): Promise<void> => {
    await post('/hr/attendance/regularizations', {
      employeeId: who.id,
      workDate: dateOnlyIso(date),
      proposedInAt: from.toISOString(),
      proposedOutAt: to.toISOString(),
      reason: 'نسي البصمة',
    });
  };
  /** What a date says on the sheet, which reads the scans, and on the record, which was written. */
  const reads = async (who: EmployeeDto, date: Date): Promise<Record<string, unknown>[]> => {
    const row = await sheetRow(who, date);
    const stored = await storedDay(who, date);
    return [{ ...row.day, status: row.status }, { ...stored }];
  };
  /** 20:00 to 08:00, on both. */
  const night = (date: Date): unknown[] => {
    const whole = {
      status: 'present',
      firstInAt: cairoInstant(date, '20:00').toISOString(),
      lastOutAt: cairoInstant(addDays(date, 1), '08:00').toISOString(),
      workedMinutes: 720,
    };
    return [expect.objectContaining(whole), expect.objectContaining(whole)];
  };

  it('three nights, the middle one with no check-out: correcting it leaves the other two as they were', async () => {
    const who = await employee();
    await scan(
      who,
      { on: A, time: '20:00', direction: 'in' },
      { on: B, time: '08:00', direction: 'out' },
      { on: B, time: '20:00', direction: 'in' },
      { on: C, time: '20:00', direction: 'in' },
      { on: addDays(C, 1), time: '08:00', direction: 'out' },
    );
    await recompute(who, A, C);
    expect(await reads(who, A)).toEqual(night(A));
    expect((await sheetRow(who, B)).status).toBe('checkedIn');
    expect(await reads(who, C)).toEqual(night(C));

    await correct(who, B, cairoInstant(B, '20:00'), cairoInstant(C, '08:00'));
    for (const date of [A, B, C]) expect(await reads(who, date)).toEqual(night(date));
    await recompute(who, A, C);
    for (const date of [A, B, C]) expect(await reads(who, date)).toEqual(night(date));
  });

  it('a night left on Check-in: the morning’s press goes with it, and that date is derived again', async () => {
    const who = await employee();
    await scan(
      who,
      { on: B, time: '20:00', direction: 'in' },
      { on: C, time: '08:05', direction: 'in' },
    );
    await recompute(who, B, C);
    expect((await sheetRow(who, C)).status).toBe('checkedIn');

    await correct(who, B, cairoInstant(B, '20:00'), cairoInstant(C, '08:00'));
    expect(await reads(who, B)).toEqual(night(B));
    expect((await sheetRow(who, C)).status).toBe('absent');
    expect((await storedDay(who, C))?.status).toBe('noRecord');
  });

  it('but a next date payroll froze stays as it was paid', async () => {
    const who = await employee();
    await scan(
      who,
      { on: B, time: '20:00', direction: 'in' },
      { on: C, time: '08:05', direction: 'in' },
    );
    await recompute(who, B, C);
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(who.id), workDate: C },
      { $set: { frozenAt: new Date() } },
    ).exec();
    await correct(who, B, cairoInstant(B, '20:00'), cairoInstant(C, '08:00'));
    expect(await reads(who, B)).toEqual(night(B));
    expect((await storedDay(who, C))?.status).toBe('checkedIn');
  });

  it('corrected twice: the second is what the day says, and the neighbours still stand', async () => {
    const who = await employee();
    await scan(
      who,
      { on: A, time: '20:00', direction: 'in' },
      { on: B, time: '08:00', direction: 'out' },
      { on: C, time: '20:00', direction: 'in' },
      { on: addDays(C, 1), time: '08:00', direction: 'out' },
    );
    await recompute(who, A, C);
    await correct(who, B, cairoInstant(B, '18:00'), cairoInstant(C, '01:00'));
    await correct(who, B, cairoInstant(B, '20:00'), cairoInstant(C, '08:00'));
    for (const date of [A, B, C]) expect(await reads(who, date)).toEqual(night(date));
  });

  it('a check-out the branch sends after the approval does not move the day', async () => {
    const who = await employee();
    await scan(who, { on: DAY, time: '09:00', direction: 'in' });
    await correct(who, DAY, cairoInstant(DAY, '09:00'), cairoInstant(DAY, '17:00'));
    await scan(who, { on: DAY, time: '13:00', direction: 'out' });
    await recompute(who, DAY);
    const whole = {
      firstInAt: cairoInstant(DAY, '09:00').toISOString(),
      lastOutAt: cairoInstant(DAY, '17:00').toISOString(),
    };
    expect(await reads(who, DAY)).toEqual([
      expect.objectContaining(whole),
      expect.objectContaining(whole),
    ]);
  });

  it('typed for another date than the one it was opened on: it is that date’s, and the other stands', async () => {
    const who = await employee();
    await scan(
      who,
      { on: A, time: '09:03', direction: 'in' },
      { on: C, time: '08:55', direction: 'in' },
      { on: C, time: '17:02', direction: 'out' },
    );
    await recompute(who, A, C);
    const filed = await post<AttendanceRegularizationDto>('/hr/attendance/regularizations', {
      employeeId: who.id,
      workDate: dateOnlyIso(C),
      proposedInAt: cairoInstant(A, '09:00').toISOString(),
      proposedOutAt: cairoInstant(A, '17:00').toISOString(),
      reason: 'نسي البصمة',
    });
    expect(filed.workDate).toBe(dateOnlyIso(A));
    expect(await storedDay(who, A)).toMatchObject({
      status: 'present',
      lastOutAt: cairoInstant(A, '17:00').toISOString(),
    });
    expect(await storedDay(who, C)).toMatchObject({
      status: 'present',
      firstInAt: cairoInstant(C, '08:55').toISOString(),
      lastOutAt: cairoInstant(C, '17:02').toISOString(),
    });
  });

  it('and so is one filed before the date was checked, at its approval', async () => {
    const who = await employee();
    await scan(
      who,
      { on: C, time: '09:00', direction: 'in' },
      { on: C, time: '17:00', direction: 'out' },
    );
    await recompute(who, A, C);
    const pending = await AttendanceRegularizationModel.create({
      employeeId: new Types.ObjectId(who.id),
      workDate: C,
      proposedInAt: cairoInstant(A, '09:00'),
      proposedOutAt: cairoInstant(A, '17:00'),
      reason: 'نسي البصمة',
      status: 'pendingHr',
      direct: false,
      branchId: new Types.ObjectId(BRANCH_ID),
      createdBy: new Types.ObjectId(who.id),
      updatedBy: new Types.ObjectId(who.id),
    });
    const decided = await post<AttendanceRegularizationDto>(
      `/hr/attendance/regularizations/${String(pending._id)}/decide`,
      { verdict: 'approve', version: pending.__v },
      200,
    );
    expect(decided).toMatchObject({ status: 'approved', workDate: dateOnlyIso(A) });
    expect((await storedDay(who, A))?.status).toBe('present');
    expect(await storedDay(who, C)).toMatchObject({ status: 'present', workedMinutes: 480 });
  });

  it('a night begun just before midnight is not written over the one before it', async () => {
    const who = await employee();
    await scan(
      who,
      { on: B, time: '00:02', direction: 'in' },
      { on: B, time: '08:00', direction: 'out' },
      { on: C, time: '08:01', direction: 'out' },
    );
    await recompute(who, B, C);
    const before = await reads(who, B);
    // The form sends the check-in's own date: it has no box for another.
    await correct(who, B, cairoInstant(B, '23:50'), cairoInstant(C, '08:00'));
    expect(await reads(who, B)).toEqual(before);
    const night = {
      firstInAt: cairoInstant(B, '23:50').toISOString(),
      lastOutAt: cairoInstant(C, '08:00').toISOString(),
    };
    expect(await reads(who, C)).toEqual([
      expect.objectContaining(night),
      expect.objectContaining(night),
    ]);
  });

  it('and is refused, with nothing lost, once the night after it has begun too', async () => {
    const who = await employee();
    await scan(
      who,
      { on: B, time: '00:02', direction: 'in' },
      { on: B, time: '08:00', direction: 'out' },
      { on: C, time: '08:01', direction: 'out' },
      { on: C, time: '23:55', direction: 'in' },
    );
    await recompute(who, B, C);
    const before = [await reads(who, B), await reads(who, C)];
    await post(
      '/hr/attendance/regularizations',
      {
        employeeId: who.id,
        workDate: dateOnlyIso(B),
        proposedInAt: cairoInstant(B, '23:50').toISOString(),
        proposedOutAt: cairoInstant(C, '08:00').toISOString(),
        reason: 'نسي البصمة',
      },
      422,
    );
    expect([await reads(who, B), await reads(who, C)]).toEqual(before);
  });

  it('a second request for a duty is refused while the first is pending on the date beside it', async () => {
    const who = await employee();
    await AttendanceRegularizationModel.create({
      employeeId: new Types.ObjectId(who.id),
      workDate: C,
      proposedInAt: cairoInstant(B, '23:50'),
      proposedOutAt: cairoInstant(C, '08:00'),
      reason: 'نسي البصمة',
      status: 'pendingHr',
      direct: false,
      branchId: new Types.ObjectId(BRANCH_ID),
      createdBy: new Types.ObjectId(who.id),
      updatedBy: new Types.ObjectId(who.id),
    });
    await post(
      '/hr/attendance/regularizations',
      {
        employeeId: who.id,
        workDate: dateOnlyIso(B),
        proposedInAt: cairoInstant(B, '23:45').toISOString(),
        proposedOutAt: cairoInstant(C, '08:00').toISOString(),
        reason: 'نسي البصمة',
      },
      422,
    );
  });

  it('a check-out two dates later is refused, and nothing is written', async () => {
    const who = await employee();
    await scan(
      who,
      { on: B, time: '09:00', direction: 'in' },
      { on: B, time: '17:00', direction: 'out' },
    );
    await post(
      '/hr/attendance/regularizations',
      {
        employeeId: who.id,
        workDate: dateOnlyIso(A),
        proposedInAt: cairoInstant(A, '09:00').toISOString(),
        proposedOutAt: cairoInstant(C, '17:00').toISOString(),
        reason: 'نسي البصمة',
      },
      422,
    );
    expect(
      await AttendanceRegularizationModel.countDocuments({
        employeeId: new Types.ObjectId(who.id),
      }).exec(),
    ).toBe(0);
    expect(await sheetRow(who, B)).toMatchObject({ status: 'present' });
  });

  it('with working times in force, on a night shift, the same', async () => {
    const shift = await post<ShiftDto>('/hr/attendance/shifts', {
      code: 'NIGHT-SCAN',
      name: { ar: 'ليلي', en: 'Night' },
      startTime: '20:00',
      endTime: '08:00',
      crossesMidnight: true,
      breakMinutes: 0,
      graceInMinutes: 0,
      graceOutMinutes: 0,
    });
    const who = await employee({ shift: false });
    await post('/hr/attendance/assignments', {
      employeeId: who.id,
      shiftId: shift.id,
      fromDate: '2024-01-02',
    });
    await workingTimes(true);
    try {
      await scan(
        who,
        { on: A, time: '20:00', direction: 'in' },
        { on: B, time: '08:00', direction: 'out' },
        { on: B, time: '20:00', direction: 'in' },
        { on: C, time: '20:00', direction: 'in' },
        { on: addDays(C, 1), time: '08:00', direction: 'out' },
      );
      await recompute(who, A, C);
      await correct(who, B, cairoInstant(B, '20:00'), cairoInstant(C, '08:00'));
      await recompute(who, A, C);
      for (const date of [A, B, C]) expect(await reads(who, date)).toEqual(night(date));

      // Worked by day for once: twelve hours from the shift, and still what the date shows.
      await correct(who, B, cairoInstant(B, '07:00'), cairoInstant(B, '15:00'));
      const byDay = {
        firstInAt: cairoInstant(B, '07:00').toISOString(),
        lastOutAt: cairoInstant(B, '15:00').toISOString(),
      };
      expect(await reads(who, B)).toEqual([
        expect.objectContaining(byDay),
        expect.objectContaining(byDay),
      ]);
    } finally {
      await workingTimes(false);
    }
  });
});

describe('rows written while working times were in force', () => {
  /** In at 11:00 with the shift enforced: a stored «متأخر» two hours long. */
  const lateBefore = async (): Promise<EmployeeDto> => {
    const emp = await employee();
    await workingTimes(true);
    try {
      await scan(
        emp,
        { on: DAY, time: '11:00', direction: 'in' },
        { on: DAY, time: '17:00', direction: 'out' },
      );
      expect(await sheetRow(emp, DAY)).toMatchObject({ status: 'late' });
      expect((await storedDay(emp, DAY))?.lateMinutes).toBeGreaterThan(0);
    } finally {
      await workingTimes(false);
    }
    return emp;
  };

  it('stop showing lateness at once, before anything recomputes them', async () => {
    const emp = await lateBefore();
    const row = await sheetRow(emp, DAY);
    expect(row.status).toBe('present');
    expect(row.day).toMatchObject({ status: 'present', lateMinutes: 0, requiredMinutes: null });
    expect(row.figures.workedMinutes).toBe(360);
    expect(await summaryOf(emp, DAY)).toMatchObject({
      daysPresent: 1,
      lateDays: 0,
      shortfallMinutesTotal: 0,
    });
    const summary = await get<AttendanceSheetSummaryDto>(
      `/hr/attendance/days/sheet/summary?date=${dateOnlyIso(DAY)}&branchId=${BRANCH_ID}&search=${emp.code}`,
    );
    expect(summary.byStatus.late ?? 0).toBe(0);
  });

  it('nor does Operations’ crew list, which asks through the directory', async () => {
    const emp = await lateBefore();
    const nobody = await employee();
    const answer = await getDirectoryAttendanceDay([emp.id, nobody.id], DAY);
    expect(answer.get(emp.id)).toMatchObject({ status: 'present', onLeave: false });
    // Somebody with no row is still «no record» there: absent from the answer, never invented.
    expect(answer.has(nobody.id)).toBe(false);
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(emp.id), workDate: DAY },
      { $set: { frozenAt: new Date() } },
    ).exec();
    expect((await getDirectoryAttendanceDay([emp.id], DAY)).get(emp.id)?.status).toBe('late');
  });

  it('and a night the hours had cut in two is one night there too', async () => {
    const emp = await employee({ shift: false });
    await workingTimes(true);
    try {
      await scan(emp, { on: DAY, time: '20:00', direction: 'in' });
      await scan(emp, { on: NEXT, time: '08:00', direction: 'out' });
      expect((await getDirectoryAttendanceDay([emp.id], DAY)).get(emp.id)?.status).toBe(
        'checkedIn',
      );
    } finally {
      await workingTimes(false);
    }
    expect((await getDirectoryAttendanceDay([emp.id], DAY)).get(emp.id)?.status).toBe('present');
    expect((await getDirectoryAttendanceDay([emp.id], NEXT)).get(emp.id)?.status).toBe('noRecord');
  });

  it('overtime approved before can be lowered, and never raised', async () => {
    const emp = await employee();
    await workingTimes(true);
    try {
      await scan(
        emp,
        { on: DAY, time: '09:00', direction: 'in' },
        { on: DAY, time: '19:00', direction: 'out' },
      );
      const derived = await storedDay(emp, DAY);
      expect(derived?.overtimeMinutes).toBe(120);
      expect(await approve(derived, 90)).toBe(200);
    } finally {
      await workingTimes(false);
    }
    // Not recomputed yet: the row still says 120 were derived, and nothing is derived any more.
    const stale = await storedDay(emp, DAY);
    expect(stale).toMatchObject({ overtimeMinutes: 120, approvedOvertimeMinutes: 90 });
    expect(await approve(stale, 120)).toBe(422);
    await recompute(emp, DAY);
    const kept = await storedDay(emp, DAY);
    expect(kept).toMatchObject({ overtimeMinutes: 0, approvedOvertimeMinutes: 90 });
    expect(await approve(kept, 91)).toBe(422);
    expect(await approve(kept, 60)).toBe(200);
    expect(await storedDay(emp, DAY)).toMatchObject({ approvedOvertimeMinutes: 60 });
  });

  it('the file has no lateness column, unless a closed day in it carries one', async () => {
    const emp = await lateBefore();
    // Payroll closes a month for everybody, so any closed row of the date counts: reopen the others'.
    await AttendanceDayModel.updateMany({ workDate: DAY }, { $set: { frozenAt: null } }).exec();
    const open = await exportedHeaders(emp, DAY);
    for (const column of ['Late', 'Shortfall', 'Required', 'التأخير', 'النقص', 'المطلوب'])
      expect(open, column).not.toContain(column);
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(emp.id), workDate: DAY },
      { $set: { frozenAt: new Date() } },
    ).exec();
    expect(await exportedHeaders(emp, DAY)).toMatch(/Late|التأخير/);
  });

  it('a day payroll froze is shown as it was paid', async () => {
    const emp = await lateBefore();
    await AttendanceDayModel.updateOne(
      { employeeId: new Types.ObjectId(emp.id), workDate: DAY },
      { $set: { frozenAt: new Date() } },
    ).exec();
    expect(await sheetRow(emp, DAY)).toMatchObject({ status: 'late' });
  });
});

describe('the switch', () => {
  it('brings the hours back as they were left, and takes them away again', async () => {
    const emp = await employee();
    await scan(
      emp,
      { on: DAY, time: '11:00', direction: 'in' },
      { on: DAY, time: '17:00', direction: 'out' },
    );
    await workingTimes(true);
    try {
      await recompute(emp, DAY);
      const on = await sheetRow(emp, DAY);
      expect(on.status).toBe('late');
      expect(on.expectedStartAt).toBe(cairoInstant(DAY, GENERAL.startTime).toISOString());
    } finally {
      await workingTimes(false);
    }
    await recompute(emp, DAY);
    expect(await storedDay(emp, DAY)).toMatchObject({ status: 'present', lateMinutes: 0 });
  });

  it('measures the days worked while it was off at once, before anything recomputes them', async () => {
    const short = await employee();
    const full = await employee({ shift: false });
    await scan(
      short,
      { on: DAY, time: '11:00', direction: 'in' },
      { on: DAY, time: '17:00', direction: 'out' },
    );
    await scan(
      full,
      { on: DAY, time: '11:00', direction: 'in' },
      { on: DAY, time: '20:00', direction: 'out' },
    );
    expect(await storedDay(short, DAY)).toMatchObject({ status: 'present', lateMinutes: 0 });
    await workingTimes(true);
    try {
      expect(await sheetRow(short, DAY)).toMatchObject({
        status: 'late',
        arrivedLateMinutes: 120,
        completedShift: false,
        figures: { shortfallMinutes: 120 },
      });
      expect(await sheetRow(full, DAY)).toMatchObject({
        status: 'present',
        arrivedLateMinutes: 120,
        completedShift: true,
      });
      expect(await summaryOf(short, DAY)).toMatchObject({
        lateDays: 1,
        lateDoneDays: 0,
        shortfallMinutesTotal: 120,
      });
      expect((await getDirectoryAttendanceDay([short.id], DAY)).get(short.id)?.status).toBe('late');
    } finally {
      await workingTimes(false);
    }
  });
});
