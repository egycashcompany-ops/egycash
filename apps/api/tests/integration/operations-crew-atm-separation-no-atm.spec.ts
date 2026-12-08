// S8 with the ATM module NOT loaded (docs/12-planning/atm-crew-board.md §16): ATM's setting
// `atm.maintenanceLeaderDepartmentIds` is then not declared on this server, so the cash-transfer
// crew screens cannot read it — and do not try (`isSettingDeclared`, never a thrown
// `SETTING_UNKNOWN_KEY`). ATM's staff list is then the name rule alone: every active department named
// for ATM, as ATM itself reads it with nothing ticked. The owner: «ميبقاش ف اوبشن ان نقل اموال تظهرلها
// اى حاجة منatm».
//
// This file boots HR, Fleet and Operations only, and imports nothing of ATM or of the module list
// (`src/modules/index.ts` imports ATM, whose settings are declared when its manifest is imported).
// Synthetic data only; every day is relative and in the future, and this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  AtmSettingKeys,
  ErrorCodes,
  SettingKeys,
  addDaysYmd,
  cairoYmd,
  platformPermissions,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsCrewAttendanceDayDto,
  type OperationsCrewBranchDirectoryDto,
  type OperationsCrewDirectoryDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { hrModule, hrPermissions } from '../../src/modules/hr/hr.module';
import { fleetModule, fleetPermissions } from '../../src/modules/fleet/fleet.module';
import {
  operationsModule,
  operationsPermissions,
} from '../../src/modules/operations/operations.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { isSettingDeclared, settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { OperationsCrewRequirementsModel } from '../../src/modules/operations/crew/crew-requirements.model';
import { SettingValueModel } from '../../src/platform/settings/setting-value.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const DAY = addDaysYmd(cairoYmd(new Date()), 95);

let A = '';
let cashDeptA = '';
let atmDeptA = '';
let techDeptA = '';
let jobTitleId = '';
let vCash = '';
let capA = '';
let atmEmp = '';
let techEmp = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-ops-crew-no-atm-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response) =>
  (
    res.body as {
      error: { code: string; details?: { field?: string; code: string; message: string }[] };
    }
  ).error;

const orgCtx = (): AuthContext => ({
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

const call = (method: 'get' | 'post' | 'put', path: string, body?: object): request.Test => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`);
  return body === undefined ? req : req.send(body);
};
const post = async (path: string, body: object): Promise<string> => {
  const res = await call('post', path, body);
  expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
  return data<{ id: string }>(res).id;
};

let nid = 0;
const mkEmployee = async (fullNameAr: string, departmentId: string) => {
  nid += 1;
  const res = await call('post', '/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr,
        nationalId: `290010101${String(70_000 + nid).padStart(5, '0')}`,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `011${String(65_000_000 + nid).padStart(8, '0')}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId,
      departmentId,
      branchId: A,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2026-07-01T00:00:00.000Z',
    },
    entryStatus: 'active',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<{ id: string }>(res).id;
};

beforeAll(async () => {
  await bootPlatform({
    mongoUri: await resolveMongoUri(),
    modules: [hrModule, fleetModule, operationsModule],
  });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions, ...operationsPermissions].map(
      (p) => p.key,
    ),
  );
  const { user } = await userService.create(
    {
      email: 'ops-noatm-admin@ecms.local',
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
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  const loggedIn = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'ops-noatm-admin@ecms.local', password: PASSWORD });
  expect(loggedIn.status, JSON.stringify(loggedIn.body)).toBe(200);
  adminToken = data<{ accessToken: string }>(loggedIn).accessToken;

  A = await post('/platform/branches', {
    code: '97',
    name: { ar: 'فرع بلا صراف', en: 'SYN NO-ATM' },
  });
  cashDeptA = await post('/platform/departments', {
    code: 'NOATM-CASH-A',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId: A,
  });
  atmDeptA = await post('/platform/departments', {
    code: 'NOATM-ATM-A',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: A,
  });
  techDeptA = await post('/platform/departments', {
    code: 'NOATM-TECH-A',
    name: { ar: 'فنيو الصيانة', en: 'Maintenance technicians' },
    branchId: A,
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'NOATM-CREW',
    name: { ar: 'أخصائي تجريبي بلا صراف', en: 'SYN No-ATM Specialist' },
    jobGrade: 'G1',
  });
  const type = await call('post', '/fleet/vehicle-types', {
    name: { ar: 'مصفحة بلا صراف', en: 'SYN No-ATM Armored' },
    maintenanceIntervalKm: 10_000,
  });
  expect(type.status).toBe(201);
  const cashOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'نقل أموال', en: 'Cash transfer' },
  });
  const van = await call('post', '/fleet/vehicles', {
    code: 'NOATM-C01',
    typeId: data<FleetVehicleTypeDto>(type).id,
    plateNumber: 'ن ص 1',
    chassisNumber: 'NOATM-C01-CH',
    motorNumber: 'NOATM-C01-MO',
    joinedAt: '2024-01-01T00:00:00.000Z',
    licenseExpiresAt: '2027-01-01T00:00:00.000Z',
    branchId: A,
    operationId: cashOp,
  });
  expect(van.status, JSON.stringify(van.body)).toBe(201);
  vCash = data<FleetVehicleDto>(van).id;

  capA = await mkEmployee('قائد بلا صراف', cashDeptA);
  atmEmp = await mkEmployee('موظف صراف بلا وحدة', atmDeptA);
  techEmp = await mkEmployee('فني بلا صراف', techDeptA);
  for (const employeeId of [capA, techEmp]) {
    const res = await call('put', `/operations/crew-board/requirements/${employeeId}`, {
      isCaptain: true,
      isSpecialist: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  await OperationsCrewRequirementsModel.create({
    employeeId: new Types.ObjectId(atmEmp),
    isCaptain: true,
    isSpecialist: true,
  });
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('ATM not loaded — the name rule alone', () => {
  it('ATM’s setting is not declared here', () => {
    expect(isSettingDeclared(AtmSettingKeys.MaintenanceLeaderDepartmentIds)).toBe(false);
  });

  it('the branch pool and the crew list leave out the ATM-named department, nobody else', async () => {
    const pool = await call('get', `/operations/crew-board/directory?date=${DAY}&branchId=${A}`);
    expect(pool.status, JSON.stringify(pool.body)).toBe(200);
    const members = data<OperationsCrewBranchDirectoryDto>(pool).members.map((m) => m.employeeId);
    expect(members).toEqual(expect.arrayContaining([capA, techEmp]));
    expect(members).not.toContain(atmEmp);

    // The unbranched pool: «كشف الأطقم»'s crew list (no day), the dialogs' and «توزيع المحصنات»'s
    // (a day) — every reader of the pool, with no opt-in.
    for (const path of [
      '/operations/crew-board/directory',
      `/operations/crew-board/directory?date=${DAY}`,
    ]) {
      const list = await call('get', path);
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      const listed = data<OperationsCrewDirectoryDto>(list).members.map((m) => m.employeeId);
      expect(listed, path).toEqual(expect.arrayContaining([capA, techEmp]));
      expect(listed, path).not.toContain(atmEmp);
    }
  });

  it('«حضور الطاقم» lists and counts nobody of the ATM-named department', async () => {
    const res = await call('get', `/operations/crew-board/attendance?date=${DAY}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const day = data<OperationsCrewAttendanceDayDto>(res);
    const listed = day.members.map((m) => m.employeeId);
    expect(listed).toEqual(expect.arrayContaining([capA, techEmp]));
    expect(listed).not.toContain(atmEmp);
    expect(day.summary.total).toBe(day.members.length);
  });

  it('the board’s save and the flag write refuse the ATM-named department’s people', async () => {
    const save = await call('post', '/operations/crew-board', {
      date: DAY,
      branchId: A,
      rows: [{ vehicleId: vCash, specialist1EmployeeIds: [atmEmp] }],
    });
    expect(save.status, JSON.stringify(save.body)).toBe(422);
    expect(errorOf(save).code).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_ATM);
    const write = await call('put', `/operations/crew-board/requirements/${atmEmp}`, {
      isCaptain: true,
    });
    expect(write.status, JSON.stringify(write.body)).toBe(422);
    expect(errorOf(write).code).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_ATM);
    // Somebody else saves as before.
    const fine = await call('post', '/operations/crew-board', {
      date: DAY,
      branchId: A,
      rows: [{ vehicleId: vCash, captainEmployeeIds: [capA], specialist1EmployeeIds: [techEmp] }],
    });
    expect(fine.status, JSON.stringify(fine.body)).toBe(200);
  });

  // §21 (RT-15): the titles key is ATM's too — undeclared here, so never read. A value stored while
  // ATM was loaded (written straight in: this server refuses the key) names nobody: a cash person
  // holding that title is offered as before.
  it('the titles key is not declared, never read — a cash holder of a would-be ATM title is offered', async () => {
    expect(isSettingDeclared(AtmSettingKeys.CrewJobTitleIds)).toBe(false);
    await SettingValueModel.create({
      key: AtmSettingKeys.CrewJobTitleIds,
      scope: 'organization',
      scopeRef: null,
      value: [jobTitleId],
    });
    try {
      const pool = await call('get', `/operations/crew-board/directory?date=${DAY}&branchId=${A}`);
      expect(pool.status, JSON.stringify(pool.body)).toBe(200);
      const members = data<OperationsCrewBranchDirectoryDto>(pool).members.map((m) => m.employeeId);
      expect(members).toEqual(expect.arrayContaining([capA, techEmp]));
      const list = await call('get', '/operations/crew-board/directory');
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(data<OperationsCrewDirectoryDto>(list).members.map((m) => m.employeeId)).toContain(
        capA,
      );
      const write = await call('put', `/operations/crew-board/requirements/${capA}`, {
        isCaptain: true,
        isSpecialist: true,
      });
      expect(write.status, JSON.stringify(write.body)).toBe(200);
    } finally {
      await SettingValueModel.deleteOne({ key: AtmSettingKeys.CrewJobTitleIds }).exec();
    }
  });
});
