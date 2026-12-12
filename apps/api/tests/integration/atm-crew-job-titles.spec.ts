// /atm/crew-job-titles — the /atm/settings card «طاقم الصراف الآلي — الوظائف», over real HTTP, real
// RBAC and a real HR catalogue (docs/12-planning/atm-crew-board.md §21, RT-1–RT-3).
//
// The owner (2026-12-08): «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع
// يظهر فى شاشة», the titles «أعلّم عليها في الإعدادات». Pinned here: the card is `atmSettings.manage`
// company-wide; a title that is not active is a 400 at its index, but one already stored may stay; a
// stored title retired since is answered `retired` (inactive, or missing — deleted, or no record);
// the ids are stored and answered lower-cased, each once; `[]` returns to the departments; the count
// is the employed holders; and the save is a `platform.setting` audit row.
//
// Every name, code and id below is synthetic.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  AtmSettingKeys,
  SettingKeys,
  platformPermissions,
  type AtmCrewJobTitlesDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { rbacService } from '../../src/platform/rbac';
import { settingsService } from '../../src/platform/settings';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminCtx: AuthContext;
let adminToken: string;
let viewerToken: string; // atmCrew.view only — no card
let branchHolderToken: string; // atmSettings.manage at BRANCH scope — refused the card
let branchId: string;
let cashDepartmentId: string;
let driverTitleId: string; // ticked
let leaderTitleId: string; // ticked
let otherTitleId: string; // never ticked

let nidCounter = 0;
let phoneCounter = 0;
const nextNid = (): string => `290010101${String(83_000 + nidCounter++).padStart(5, '0')}`;
const nextPhone = (): string => `012${String(70_000_000 + phoneCounter++).padStart(8, '0')}`;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-crew-job-titles-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, homeBranchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: {
        branchId: homeBranchId,
        departmentId: null,
        sectionId: null,
        jobTitleId: null,
      },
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

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const call = (
  method: 'get' | 'put' | 'post' | 'patch' | 'delete',
  path: string,
  token: string,
  body?: Record<string, unknown>,
) => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
};

const mkTitle = async (code: string, ar: string, en: string): Promise<string> => {
  const res = await call('post', '/platform/job-titles', adminToken, {
    code,
    name: { ar, en },
    jobGrade: 'G1',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<{ id: string }>(res).id;
};

const mkEmployee = async (fullNameAr: string, jobTitleId: string): Promise<string> => {
  const res = await call('post', '/hr/employees/direct', adminToken, {
    personal: {
      identity: { fullNameAr, nationalId: nextNid(), nationality: 'Egyptian' },
      contact: { primaryPhone: nextPhone() },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId,
      departmentId: cashDepartmentId,
      branchId,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2026-07-01T00:00:00.000Z',
    },
    entryStatus: 'active',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<{ id: string }>(res).id;
};

const card = async (): Promise<AtmCrewJobTitlesDto> => {
  const res = await call('get', '/atm/crew-job-titles', adminToken);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewJobTitlesDto>(res);
};

const save = (jobTitleIds: string[], token = adminToken) =>
  call('put', '/atm/crew-job-titles', token, { jobTitleIds });

/** A raw write, as System settings («الإعدادات») makes it. */
const writeRaw = async (value: string[]): Promise<void> => {
  await settingsService.set(adminCtx, {
    key: AtmSettingKeys.CrewJobTitleIds,
    scope: 'organization',
    value,
  });
};

const ids = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `7${i.toString(16).padStart(23, '0')}`);

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...atmPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('atm-crew-titles-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  adminCtx = {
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
  await settingsService.set(adminCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('atm-crew-titles-admin@ecms.local');

  const branch = await call('post', '/platform/branches', adminToken, {
    code: '91',
    name: { ar: 'فرع تجريبي', en: 'SYN Branch' },
  });
  expect(branch.status).toBe(201);
  branchId = data<{ id: string }>(branch).id;
  const department = await call('post', '/platform/departments', adminToken, {
    code: 'CIT-9',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId,
  });
  expect(department.status, JSON.stringify(department.body)).toBe(201);
  cashDepartmentId = data<{ id: string }>(department).id;

  driverTitleId = await mkTitle('SYN-T1', 'وظيفة تجريبية أولى', 'SYN title one');
  leaderTitleId = await mkTitle('SYN-T2', 'وظيفة تجريبية ثانية', 'SYN title two');
  otherTitleId = await mkTitle('SYN-T3', 'وظيفة تجريبية ثالثة', 'SYN title three');
  await mkEmployee('موظف تجريبي أول', driverTitleId);
  await mkEmployee('موظف تجريبي ثان', driverTitleId);
  await mkEmployee('موظف تجريبي ثالث', leaderTitleId);
  await mkEmployee('موظف تجريبي رابع', otherTitleId);

  const viewerRole = await rbacService.createRole(
    { name: { en: 'Crew viewer', ar: 'مشاهد' }, permissionKeys: ['atmCrew.view'] },
    adminId,
  );
  const viewer = await mkUser('atm-crew-titles-viewer@ecms.local', branchId);
  await rbacService.ensureAssignment(viewer, String(viewerRole._id), 'organization');
  viewerToken = await login('atm-crew-titles-viewer@ecms.local');

  const settingsRole = await rbacService.createRole(
    { name: { en: 'ATM settings', ar: 'إعدادات' }, permissionKeys: ['atmSettings.manage'] },
    adminId,
  );
  const holder = await mkUser('atm-crew-titles-holder@ecms.local', branchId);
  await rbacService.ensureAssignment(holder, String(settingsRole._id), 'branch');
  branchHolderToken = await login('atm-crew-titles-holder@ecms.local');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('who may read and change it', () => {
  it('refuses a caller without atmSettings.manage, and a branch-scoped holder', async () => {
    for (const token of [viewerToken, branchHolderToken]) {
      expect((await call('get', '/atm/crew-job-titles', token)).status).toBe(403);
      expect((await save([driverTitleId], token)).status).toBe(403);
    }
    expect((await card()).jobTitleIds).toEqual([]);
  });
});

describe('nothing ticked', () => {
  it('answers none, nobody retired, nobody counted', async () => {
    expect(await card()).toEqual({ jobTitleIds: [], retired: [], employees: 0 });
  });
});

describe('the card ticks titles', () => {
  it('stores them lower-cased, each once, counts the employed holders, and audits the save', async () => {
    const saved = await save([driverTitleId.toUpperCase(), leaderTitleId, driverTitleId]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(data<AtmCrewJobTitlesDto>(saved)).toEqual({
      jobTitleIds: [driverTitleId, leaderTitleId],
      retired: [],
      employees: 3,
    });
    expect(await settingsService.resolve(AtmSettingKeys.CrewJobTitleIds, adminCtx)).toEqual([
      driverTitleId,
      leaderTitleId,
    ]);
    const audits = await AuditLogModel.find({
      'entityRef.moduleId': 'platform',
      'entityRef.entityType': 'setting',
      'entityRef.entityId': AtmSettingKeys.CrewJobTitleIds,
      action: 'settingChanged',
    })
      .lean()
      .exec();
    expect(audits.length).toBeGreaterThan(0);
  });

  it('`[]` returns to the departments', async () => {
    const reset = await save([]);
    expect(reset.status).toBe(200);
    expect(data<AtmCrewJobTitlesDto>(reset)).toEqual({
      jobTitleIds: [],
      retired: [],
      employees: 0,
    });
  });

  it('refuses an id that is no job title, naming the body’s own index, and stores nothing', async () => {
    const res = await save([driverTitleId, driverTitleId, '64b7f9c2e13b4a00123456ff']);
    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).toContain('body.jobTitleIds.2');
    expect(body).toContain('JOB_TITLE_NOT_ACTIVE');
    expect((await card()).jobTitleIds).toEqual([]);
  });

  it('refuses more than a hundred ids, an extra key and a word', async () => {
    expect((await save(ids(101))).status).toBe(400);
    expect(
      (await call('put', '/atm/crew-job-titles', adminToken, { jobTitleIds: [], extra: 1 })).status,
    ).toBe(400);
    expect((await save(['driver'])).status).toBe(400);
  });
});

describe('a title retired in HR', () => {
  it('an inactive title is refused newly ticked; one already stored stays, answered `inactive`', async () => {
    const stored = await save([driverTitleId, otherTitleId]);
    expect(stored.status).toBe(200);
    const current = await call('get', `/platform/job-titles/${otherTitleId}`, adminToken);
    expect(current.status, JSON.stringify(current.body)).toBe(200);
    const patched = await call('patch', `/platform/job-titles/${otherTitleId}`, adminToken, {
      status: 'inactive',
      version: data<{ version: number }>(current).version,
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);

    // Stored before: it may stay, and the card names it so it can be unticked.
    const kept = await save([driverTitleId, otherTitleId]);
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    expect(data<AtmCrewJobTitlesDto>(kept).retired).toEqual([
      {
        id: otherTitleId,
        name: { ar: 'وظيفة تجريبية ثالثة', en: 'SYN title three' },
        status: 'inactive',
      },
    ]);
    // Its holder still counts: a title retired in HR does not move its holders.
    expect(data<AtmCrewJobTitlesDto>(kept).employees).toBe(3);

    // Not stored: refused at its index.
    await save([]);
    const refused = await save([leaderTitleId, otherTitleId]);
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('body.jobTitleIds.1');
    expect(JSON.stringify(refused.body)).toContain('JOB_TITLE_NOT_ACTIVE');
  });

  it('a stored title deleted since is `missing` with its name; an id with no record, nameless', async () => {
    const gone = await mkTitle('SYN-T4', 'وظيفة تجريبية رابعة', 'SYN title four');
    expect((await save([gone])).status).toBe(200);
    expect((await call('delete', `/platform/job-titles/${gone}`, adminToken)).status).toBe(204);
    const nobody = '64b7f9c2e13b4a00123456ee';
    await writeRaw([gone, nobody]);
    const dto = await card();
    expect(dto.jobTitleIds).toEqual([gone, nobody]);
    expect(dto.retired).toEqual([
      { id: gone, name: { ar: 'وظيفة تجريبية رابعة', en: 'SYN title four' }, status: 'missing' },
      { id: nobody, name: null, status: 'missing' },
    ]);
    await save([]);
  });
});

describe('a raw write through System settings', () => {
  it('in capitals: answered lower-cased', async () => {
    await writeRaw([leaderTitleId.toUpperCase()]);
    const dto = await card();
    expect(dto.jobTitleIds).toEqual([leaderTitleId]);
    expect(dto.retired).toEqual([]);
    expect(dto.employees).toBe(1);
    await save([]);
  });
});
