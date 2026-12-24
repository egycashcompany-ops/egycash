// The employees' Excel export over HTTP (`GET /hr/employees/export`), against a running server.
//
//   1. WHO MAY. `employee.export` alone opens it: every other employee key together does not. The
//      scope is the key's own, so a branch's exporter gets that branch and nobody else.
//   2. EVERYBODY THE FILTERS MATCH, past the list's page of 100, in the order asked for.
//   3. THE NATIONAL ID IS WHOLE HERE, still masked in the list, and in no audit row.
//
// Every person here is invented, and lives only in this run's in-memory database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type EmployeeDto,
  type EmployeesExportDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { settingsService } from '../../src/platform/settings';
import { userService } from '../../src/platform/users';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

let ADMIN_ID = '';
let adminToken = '';
/** `employee.view` + `employee.export`, over the whole company. */
let exporterToken = '';
/** Every other employee key, and not `employee.export`. */
let hrToken = '';
/** The same two keys as the exporter, over the SECOND branch only. */
let branchToken = '';

let BRANCH_ID = '';
let OTHER_BRANCH_ID = '';
let DEPARTMENT_ID = '';
let JOB_TITLE_ID = '';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-employee-export-${String(Date.now())}`;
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

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, `login ${email}`).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

/** A role holding exactly these keys, assigned at this scope to a fresh account. */
const accountWith = async (
  email: string,
  keys: string[],
  scope: 'organization' | 'branch' = 'organization',
  branchId: string | null = null,
): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `Role ${email}`, ar: `دور ${email}` }, permissionKeys: keys },
    ADMIN_ID,
  );
  const userId = await mkUser(email, branchId);
  await rbacService.ensureAssignment(userId, String(role._id), scope);
  return login(email);
};

const asAdmin = (method: 'get' | 'post', path: string) =>
  request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`);

/** 2 YY MM DD GG SSS G C — an invented 1990-03-07 Cairo birth; the serial keeps each distinct. */
let serial = 400;
const nationalId = (): string => `2900307011${String(serial++).padStart(3, '0')}1`;

/** A fresh employee, so no test inherits another's counters — with the number as it was typed. */
const register = async (
  fullNameAr: string,
): Promise<{ employee: EmployeeDto; typedNationalId: string }> => {
  const id = nationalId();
  const res = await asAdmin('post', '/hr/employees/direct').send({
    personal: {
      identity: {
        fullNameAr,
        fullNameEn: 'Export Person',
        nationalId: id,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `0102${String(serial).padStart(7, '0')}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId: JOB_TITLE_ID,
      branchId: BRANCH_ID,
      departmentId: DEPARTMENT_ID,
      employmentType: 'fullTime',
      salary: { amount: 12000, currency: 'EGP' },
      probationMonths: 0,
      startDate: '2026-01-01T00:00:00.000Z',
    },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { employee: data<EmployeeDto>(res), typedNationalId: id };
};

const exportAs = (token: string, query = '') =>
  request(app).get(`/api/v1/hr/employees/export${query}`).set('Authorization', `Bearer ${token}`);
const codesOf = (res: request.Response): string[] =>
  data<EmployeesExportDto>(res).rows.map((row) => row.code);

// ── Boot ──────────────────────────────────────────────────────────────────────

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  ADMIN_ID = await mkUser('export-admin@ecms.local');
  await rbacService.ensureAssignment(ADMIN_ID, String(superAdmin._id), 'organization');
  const ctx: AuthContext = {
    userId: ADMIN_ID,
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
  adminToken = await login('export-admin@ecms.local');

  BRANCH_ID = data<{ id: string }>(
    await asAdmin('post', '/platform/branches').send({
      code: '001',
      name: { ar: 'الرئيسي', en: 'HQ' },
    }),
  ).id;
  OTHER_BRANCH_ID = data<{ id: string }>(
    await asAdmin('post', '/platform/branches').send({
      code: '002',
      name: { ar: 'الفرع الثاني', en: 'Second' },
    }),
  ).id;
  DEPARTMENT_ID = data<{ id: string }>(
    await asAdmin('post', '/platform/departments').send({
      code: 'DEP-EXPORT',
      name: { ar: 'التشغيل', en: 'Operations' },
      branchId: BRANCH_ID,
    }),
  ).id;
  JOB_TITLE_ID = data<{ id: string }>(
    await asAdmin('post', '/platform/job-titles').send({
      code: 'JT-EXPORT',
      name: { ar: 'محاسب', en: 'Accountant' },
      jobGrade: 'G5',
    }),
  ).id;

  exporterToken = await accountWith('export-hr@ecms.local', ['employee.view', 'employee.export']);
  hrToken = await accountWith(
    'export-none@ecms.local',
    hrPermissions
      .map((p) => p.key)
      .filter((key) => key.startsWith('employee.') && key !== 'employee.export')
      .filter((key) => key !== 'employee.purge'),
  );
  branchToken = await accountWith(
    'export-branch@ecms.local',
    ['employee.view', 'employee.export'],
    'branch',
    OTHER_BRANCH_ID,
  );
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

describe('GET /hr/employees/export', () => {
  let first: Awaited<ReturnType<typeof register>>;
  let second: Awaited<ReturnType<typeof register>>;

  beforeAll(async () => {
    first = await register('أحمد التصدير الأول');
    second = await register('منى التصدير الثانية');
    // 23:30 UTC on the 7th is already the 8th in Cairo, the day the list shows.
    await EmployeeModel.updateOne(
      { code: first.employee.code },
      { $set: { hiredAt: new Date('2021-11-07T23:30:00.000Z') } },
    ).exec();
    await EmployeeModel.updateOne(
      { code: second.employee.code },
      {
        $set: {
          branchId: OTHER_BRANCH_ID,
          operatingBranchId: OTHER_BRANCH_ID,
          'employment.branchId': OTHER_BRANCH_ID,
          'personal.gender': 'female',
          'personal.officialAddress': { line1: 'شارع ١', city: 'طنطا', governorate: 'الغربية' },
        },
      },
    ).exec();
  });

  it('hands over the national ID whole, while the list still masks it', async () => {
    const res = await exportAs(exporterToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    const row = data<EmployeesExportDto>(res).rows.find((r) => r.code === first.employee.code);
    expect(row).toMatchObject({
      fullNameAr: 'أحمد التصدير الأول',
      nationalId: first.typedNationalId,
      branch: { ar: 'الرئيسي', en: 'HQ' },
      department: { ar: 'التشغيل', en: 'Operations' },
      jobTitle: { ar: 'محاسب', en: 'Accountant' },
      section: null,
      hiredAt: '2021-11-08',
      status: 'active',
      origin: 'direct',
      birthDate: '1990-03-07',
      address: null,
    });
    // No pay, though this very person has a salary.
    expect(JSON.stringify(res.body)).not.toContain('12000');

    const list = await request(app)
      .get('/api/v1/hr/employees')
      .set('Authorization', `Bearer ${exporterToken}`);
    expect(JSON.stringify(list.body)).not.toContain(first.typedNationalId);
  });

  it('gives the official address when there is no current one', async () => {
    const res = await exportAs(exporterToken);
    const row = data<EmployeesExportDto>(res).rows.find((r) => r.code === second.employee.code);
    expect(row?.address).toMatchObject({ city: 'طنطا', governorate: 'الغربية' });
  });

  it('is refused without its key, whatever other employee keys the caller holds', async () => {
    expect((await exportAs(hrToken)).status).toBe(403);
    expect((await request(app).get('/api/v1/hr/employees/export')).status).toBe(401);
  });

  it('gives a branch’s exporter that branch only', async () => {
    const res = await exportAs(branchToken);
    expect(res.status).toBe(200);
    expect(codesOf(res)).toEqual([second.employee.code]);
  });

  it('follows the list’s filters, and takes no page', async () => {
    expect(codesOf(await exportAs(exporterToken, `?branchId=${BRANCH_ID}`))).toEqual([
      first.employee.code,
    ]);
    // The exited view sends the text «false»: nobody has left, so neither read has anybody.
    expect(codesOf(await exportAs(exporterToken, '?employed=false'))).toEqual([]);
    const exited = await request(app)
      .get('/api/v1/hr/employees?employed=false')
      .set('Authorization', `Bearer ${exporterToken}`);
    expect(data<EmployeeDto[]>(exited)).toEqual([]);
    expect(codesOf(await exportAs(exporterToken, '?employed=true'))).toHaveLength(2);
    expect((await exportAs(exporterToken, '?page=1')).status).toBe(400);
  });

  it('leaves one audit row a time: how many people, and nobody’s number', async () => {
    const before = await AuditLogModel.countDocuments({ 'entityRef.entityType': 'employeeExport' });
    await exportAs(exporterToken);
    const rows = await AuditLogModel.find({ 'entityRef.entityType': 'employeeExport' })
      .sort({ _id: -1 })
      .lean()
      .exec();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toMatchObject({ action: 'export' });
    expect(JSON.stringify(rows)).toContain('"rowCount"');
    expect(JSON.stringify(rows)).not.toContain(first.typedNationalId);
  });

  it('holds everybody past the list’s page of 100, in the order asked for', async () => {
    const template = await EmployeeModel.findOne({ code: first.employee.code }).lean().exec();
    if (template === null) throw new Error('no template');
    await EmployeeModel.collection.insertMany(
      Array.from({ length: 130 }, (_unused, i) => ({
        ...template,
        _id: new Types.ObjectId(),
        code: `9990${String(i + 100)}`,
        employeeNumber: `9${String(i + 1000)}`,
        userId: null,
        personal: { ...template.personal, nationalId: null },
        hiredAt: new Date(Date.UTC(2020, 0, 1 + i)),
      })),
    );
    const res = await exportAs(exporterToken, '?sortBy=hiredAt&sortDir=asc');
    const { rows } = data<EmployeesExportDto>(res);
    expect(rows).toHaveLength(132);
    const days = rows.map((row) => row.hiredAt);
    expect(days).toEqual([...days].sort());
    expect(days[0]).toBe('2020-01-01');
  });
});
