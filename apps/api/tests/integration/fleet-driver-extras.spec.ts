// «إضافي السائقين» against a real mongo, through HTTP: a driver and a day and «التمام»; only a
// driving seat and an active duty of its own catalog; ONE extra shift per driver per day, refused
// by the database (409) whether the second one is typed or edited into place; a deleted record
// frees its day; edits are versioned; the list filters by driver, duty and inclusive days; and
// the period summary counts per driver and per duty, over at most a year. Each of the four keys
// guards exactly its own verb; the view key reads «التمام», and the drivers roster stays behind
// the drivers registry's own grant, as it does for «التمامات».
//
// Every person here is invented, with a national ID and a mobile in the reserved synthetic shapes.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS,
  platformPermissions,
  type FleetCatalogItemDto,
  type FleetDriverExtraDto,
  type FleetDriverExtraSummaryDto,
  type FleetPersonDto,
  type PageMeta,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { FleetDriverExtraModel } from '../../src/modules/fleet/driver-extras/driver-extra.model';
import { FleetCatalogItemModel } from '../../src/modules/fleet/catalogs/catalog-item.model';
import {
  EXTRA_SHIFT_DUTIES,
  seedExtraShiftDuties,
} from '../../src/modules/fleet/driver-extras/extra-shift-duties';
import { ONE_EXTRA_PER_DAY } from '../../src/modules/fleet/driver-extras/driver-extra.repository';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

let replset: MongoMemoryReplSet | undefined;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env['MONGO_TEST_URI'];
  const dbName = `ecms-fleet-driver-extras-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return replset.getUri(dbName);
};

const BASE = '/api/v1/fleet/driver-extras';

let app: Express;
let adminId: string;
let adminToken: string;
let branchId: string;
let departmentId: string;
let drivingTitleId: string;
let officeTitleId: string;

/** A token for a user, signed directly — the permissions are resolved live from their roles. */
const tokenFor = (userId: string): string =>
  authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const refusal = (
  res: request.Response,
): { code: string; message: string; details?: { field: string }[] } =>
  (res.body as { error: { code: string; message: string; details?: { field: string }[] } }).error;

let users = 0;
const mkUser = async (): Promise<string> => {
  users += 1;
  const { user } = await userService.create(
    {
      email: `driver-extras-${users}@ecms.local`,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

/** A user holding exactly `permissionKeys`, organization-wide, with a token signed for them. */
const tokenWith = async (permissionKeys: string[]): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `Extras role ${users}`, ar: `دور الإضافي ${users}` }, permissionKeys },
    adminId,
  );
  const userId = await mkUser();
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  return tokenFor(userId);
};

// The reserved synthetic shapes (scripts/check-secrets.mjs): a national ID born 1990-01-01 with a
// serial of 000S, and a mobile of 0100000 + four digits.
let people = 0;
const nextNid = (): string => `290010101000${String(people).padStart(2, '0')}`;
const nextPhone = (): string => `0100000${String(7100 + people).padStart(4, '0')}`;

/** An HR employee through the real direct registration — Fleet never fabricates one. */
const mkEmployee = async (fullNameAr: string, jobTitleId = drivingTitleId): Promise<string> => {
  people += 1;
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
        jobTitleId,
        departmentId,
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

const catalog = async (kind: string): Promise<FleetCatalogItemDto[]> => {
  const res = await request(app)
    .get('/api/v1/fleet/catalog-items')
    .query({ kind, pageSize: 100 })
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  return data<FleetCatalogItemDto[]>(res);
};

const mkDuty = async (ar: string): Promise<FleetCatalogItemDto> => {
  const res = await request(app)
    .post('/api/v1/fleet/catalog-items')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ kind: 'extraShiftDuty', name: { ar, en: ar } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetCatalogItemDto>(res);
};

const archive = async (item: FleetCatalogItemDto): Promise<void> => {
  const res = await request(app)
    .patch(`/api/v1/fleet/catalog-items/${item.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isActive: false, version: item.version });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const post = (body: Record<string, unknown>, token = adminToken) =>
  request(app).post(BASE).set('Authorization', `Bearer ${token}`).send(body);
const patch = (id: string, body: Record<string, unknown>, token = adminToken) =>
  request(app).patch(`${BASE}/${id}`).set('Authorization', `Bearer ${token}`).send(body);
const remove = (id: string, token = adminToken) =>
  request(app).delete(`${BASE}/${id}`).set('Authorization', `Bearer ${token}`);
const list = (query: Record<string, unknown>, token = adminToken) =>
  request(app).get(BASE).query(query).set('Authorization', `Bearer ${token}`);
const summary = (query: Record<string, unknown>, token = adminToken) =>
  request(app).get(`${BASE}/summary`).query(query).set('Authorization', `Bearer ${token}`);

const recorded = async (body: Record<string, unknown>): Promise<FleetDriverExtraDto> => {
  const res = await post(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetDriverExtraDto>(res);
};

const waitFor = async (predicate: () => Promise<boolean>, ms = 2000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!(await predicate()) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

let driverA: string;
let driverB: string;
let driverC: string;
let office: string;
let atm: FleetCatalogItemDto;
let operations: FleetCatalogItemDto;
let standby: FleetCatalogItemDto;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions].map((p) => p.key),
  );
  adminId = await mkUser();
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  adminToken = tokenFor(adminId);

  const branch = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '92', name: { ar: 'فرع الاختبار', en: 'Test branch' } });
  expect(branch.status, JSON.stringify(branch.body)).toBe(201);
  branchId = data<{ id: string }>(branch).id;
  const department = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'FL-EXT', name: { ar: 'إدارة الحركة', en: 'Fleet' }, branchId });
  expect(department.status, JSON.stringify(department.body)).toBe(201);
  departmentId = data<{ id: string }>(department).id;
  // WHO IS A DRIVER IS THE ORG CHART: a job title that requires a driving test.
  const mkTitle = async (code: string, ar: string, requiresDrivingTest: boolean) => {
    const res = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar, en: code }, jobGrade: 'G1', requiresDrivingTest });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<{ id: string }>(res).id;
  };
  drivingTitleId = await mkTitle('FL-EXT-DRV', 'سائق', true);
  officeTitleId = await mkTitle('FL-EXT-OFF', 'موظف مكتب', false);

  // Arabic alphabetical order is A, B, C — the driver-name sort below reads it.
  driverA = await mkEmployee('أنور تجربة الإضافي');
  driverB = await mkEmployee('بهاء تجربة الإضافي');
  driverC = await mkEmployee('جلال تجربة الإضافي');
  office = await mkEmployee('موظف مكتب تجربة', officeTitleId);

  const duties = await catalog('extraShiftDuty');
  const seeded = (ar: string): FleetCatalogItemDto => {
    const item = duties.find((duty) => duty.name.ar === ar);
    expect(item, `«${ar}» is seeded`).toBeDefined();
    return item as FleetCatalogItemDto;
  };
  atm = seeded('ATM');
  operations = seeded('عمليات');
  standby = seeded('احتياطي');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replset?.stop();
});

describe('«تمام الإضافي» — the catalog the duty is picked from', () => {
  it('is seeded with the three the owner named, in both languages, and they are built in', () => {
    expect([atm, operations, standby].map((item) => [item.name.ar, item.name.en])).toEqual([
      ['ATM', 'ATM'],
      ['عمليات', 'Operations'],
      ['احتياطي', 'Standby'],
    ]);
    expect([atm, operations, standby].every((item) => item.builtIn && item.isActive)).toBe(true);
  });
});

describe('recording an extra shift', () => {
  it('saves a driving seat’s day and «التمام» (201), as the day’s UTC midnight, and audits it', async () => {
    const dto = await recorded({
      employeeId: driverA,
      date: '2026-10-05',
      dutyId: atm.id,
      notes: 'وردية مسائية',
    });
    expect(dto).toMatchObject({
      employeeId: driverA,
      date: '2026-10-05T00:00:00.000Z',
      dutyId: atm.id,
      notes: 'وردية مسائية',
      version: 0,
    });
    const audited = async () =>
      (await AuditLogModel.countDocuments({
        'entityRef.moduleId': 'fleet',
        'entityRef.entityType': 'driverExtra',
        'entityRef.entityId': dto.id,
        action: 'create',
      }).exec()) === 1;
    await waitFor(audited);
    expect(await audited(), 'one create in the audit trail').toBe(true);
  });

  it('keeps the CAIRO day of an instant with a time, so the one-a-day rule checks that day', async () => {
    // 21:30 UTC on 6 October is 00:30 on the 7th in Cairo (summer time, UTC+3).
    const dto = await recorded({
      employeeId: driverA,
      date: '2026-10-06T21:30:00.000Z',
      dutyId: operations.id,
    });
    expect(dto.date).toBe('2026-10-07T00:00:00.000Z');
    expect(dto.notes).toBeNull();
    const again = await post({ employeeId: driverA, date: '2026-10-07', dutyId: atm.id });
    expect(again.status).toBe(409);
    // The 6th, which that instant is not in Cairo, stays free for him.
    await recorded({ employeeId: driverA, date: '2026-10-06', dutyId: atm.id });
    // Winter too (UTC+2): 22:30 UTC on 1 December is 00:30 on the 2nd.
    const winter = await recorded({
      employeeId: driverA,
      date: '2026-12-01T22:30:00.000Z',
      dutyId: atm.id,
    });
    expect(winter.date).toBe('2026-12-02T00:00:00.000Z');
    // The table's bounds read an instant the same way: that evening is the 7th, never the 6th.
    const evening = '2026-10-06T21:30:00.000Z';
    const listed = await list({ driverEmployeeIds: driverA, from: evening, to: evening });
    expect(data<FleetDriverExtraDto[]>(listed).map((row) => row.date)).toEqual([
      '2026-10-07T00:00:00.000Z',
    ]);
  });

  it('refuses a date that is no day at all — null, a number, true — rather than book 1970-01-01 (400)', async () => {
    for (const date of [null, 0, true]) {
      const res = await post({ employeeId: driverB, date, dutyId: atm.id });
      expect(res.status, JSON.stringify(date)).toBe(400);
      expect(refusal(res).details?.map((detail) => detail.field)).toEqual(['body.date']);
    }
    expect(await FleetDriverExtraModel.countDocuments({ date: new Date(0) }).exec()).toBe(0);
  });

  it('refuses somebody who does not hold a driving seat (400)', async () => {
    const res = await post({ employeeId: office, date: '2026-10-05', dutyId: atm.id });
    expect(res.status).toBe(400);
    expect(refusal(res).details?.map((detail) => detail.field)).toEqual(['body.employeeId']);
  });

  it('refuses a duty that is archived, of another catalog, or no item at all (400)', async () => {
    const retired = await mkDuty('مهمة مؤرشفة');
    await archive(retired);
    const [maintenance] = (await catalog('workType')).filter((item) => item.name.ar === 'صيانة');
    expect(maintenance, 'the seeded work type').toBeDefined();
    for (const dutyId of [retired.id, maintenance?.id, new Types.ObjectId().toString()]) {
      const res = await post({ employeeId: driverB, date: '2026-10-05', dutyId });
      expect(res.status, String(dutyId)).toBe(400);
      expect(refusal(res).details?.map((detail) => detail.field)).toEqual(['body.dutyId']);
    }
  });

  it('refuses a second extra shift for the same driver on the same day (409), naming the rule', async () => {
    const res = await post({ employeeId: driverA, date: '2026-10-05', dutyId: standby.id });
    expect(res.status).toBe(409);
    expect(refusal(res)).toMatchObject({ code: 'DUPLICATE', message: ONE_EXTRA_PER_DAY });
    // The rule is per driver: another driver's extra shift on that day is not a duplicate.
    await recorded({ employeeId: driverB, date: '2026-10-05', dutyId: standby.id });
  });
});

describe('editing and deleting', () => {
  it('moves a record onto a day the driver already has — refused (409), by day or by driver', async () => {
    const taken = await recorded({ employeeId: driverC, date: '2026-10-10', dutyId: atm.id });
    const moving = await recorded({ employeeId: driverC, date: '2026-10-11', dutyId: atm.id });
    const byDay = await patch(moving.id, { date: '2026-10-10', version: moving.version });
    expect(byDay.status).toBe(409);
    expect(refusal(byDay)).toMatchObject({ code: 'DUPLICATE', message: ONE_EXTRA_PER_DAY });

    const other = await recorded({ employeeId: driverB, date: '2026-10-10', dutyId: atm.id });
    const byDriver = await patch(other.id, { employeeId: driverC, version: other.version });
    expect(byDriver.status).toBe(409);
    expect(refusal(byDriver).message).toBe(ONE_EXTRA_PER_DAY);
    // Nothing moved.
    const stored = await FleetDriverExtraModel.findById(taken.id).lean().exec();
    expect(stored?.__v).toBe(0);
  });

  it('edits every field under its version, and refuses a stale one (409 STALE_DOCUMENT)', async () => {
    const dto = await recorded({ employeeId: driverC, date: '2026-10-12', dutyId: atm.id });
    const edited = await patch(dto.id, {
      employeeId: driverB,
      date: '2026-10-13',
      dutyId: operations.id,
      notes: 'تصحيح',
      version: dto.version,
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(data<FleetDriverExtraDto>(edited)).toMatchObject({
      employeeId: driverB,
      date: '2026-10-13T00:00:00.000Z',
      dutyId: operations.id,
      notes: 'تصحيح',
      version: 1,
    });
    const stale = await patch(dto.id, { notes: 'متأخر', version: dto.version });
    expect(stale.status).toBe(409);
    expect(refusal(stale).code).toBe('STALE_DOCUMENT');
    // A null clears the note.
    const cleared = await patch(dto.id, { notes: null, version: 1 });
    expect(data<FleetDriverExtraDto>(cleared).notes).toBeNull();
  });

  it('refuses a PATCH that clears the date (400) — the record stays on its day', async () => {
    const dto = await recorded({ employeeId: driverC, date: '2026-10-16', dutyId: atm.id });
    for (const date of [null, 0, true]) {
      const res = await patch(dto.id, { date, version: dto.version });
      expect(res.status, JSON.stringify(date)).toBe(400);
      expect(refusal(res).details?.map((detail) => detail.field)).toEqual(['body.date']);
    }
    const stored = await FleetDriverExtraModel.findById(dto.id).lean().exec();
    expect(stored?.date.toISOString()).toBe('2026-10-16T00:00:00.000Z');
    expect(stored?.__v).toBe(0);
  });

  it('re-checks the driver and the duty only when they CHANGE', async () => {
    const duty = await mkDuty('مهمة تؤرشف لاحقا');
    const dto = await recorded({ employeeId: driverC, date: '2026-10-14', dutyId: duty.id });
    // Archived after the record was made: the record keeps it, and its notes can still be fixed.
    await archive(duty);
    const notes = await patch(dto.id, { dutyId: duty.id, notes: 'ملاحظة', version: 0 });
    expect(notes.status, JSON.stringify(notes.body)).toBe(200);
    // …but no OTHER record may be moved onto it.
    const other = await recorded({ employeeId: driverC, date: '2026-10-15', dutyId: atm.id });
    const onto = await patch(other.id, { dutyId: duty.id, version: 0 });
    expect(onto.status).toBe(400);
    expect(refusal(onto).details?.map((detail) => detail.field)).toEqual(['body.dutyId']);
    const toOffice = await patch(other.id, { employeeId: office, version: 0 });
    expect(toOffice.status).toBe(400);
    expect(refusal(toOffice).details?.map((detail) => detail.field)).toEqual(['body.employeeId']);
  });

  it('deletes softly (204), and the day is free again for that driver', async () => {
    const dto = await recorded({ employeeId: driverC, date: '2026-10-20', dutyId: atm.id });
    expect((await remove(dto.id)).status).toBe(204);
    const raw = await FleetDriverExtraModel.findById(dto.id).lean().exec();
    expect(raw?.isDeleted, 'still in the database, marked deleted').toBe(true);
    const listed = await list({ driverEmployeeIds: driverC, from: '2026-10-20', to: '2026-10-20' });
    expect(data<FleetDriverExtraDto[]>(listed)).toEqual([]);
    await recorded({ employeeId: driverC, date: '2026-10-20', dutyId: standby.id });
    expect((await remove(dto.id)).status, 'a deleted record is gone').toBe(404);
    expect((await patch(dto.id, { notes: 'x', version: 1 })).status).toBe(404);
  });
});

describe('the table and the period summary', () => {
  // A month of its own, so nothing the other blocks write is in it.
  const MONTH = { from: '2025-03-01', to: '2025-03-31' };
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const rows: [string, string, string, FleetCatalogItemDto][] = [
      ['a1', driverA, '2025-03-01', atm],
      ['a10', driverA, '2025-03-10', operations],
      ['b10', driverB, '2025-03-10', atm],
      ['b15', driverB, '2025-03-15', standby],
      ['a31', driverA, '2025-03-31', atm],
      ['cBefore', driverC, '2025-02-28', atm],
      ['cAfter', driverC, '2025-04-01', operations],
    ];
    for (const [key, employeeId, date, duty] of rows) {
      ids[key] = (await recorded({ employeeId, date, dutyId: duty.id })).id;
    }
    // Recorded and deleted: neither the table nor the summary counts it.
    const gone = await recorded({ employeeId: driverB, date: '2025-03-20', dutyId: atm.id });
    expect((await remove(gone.id)).status).toBe(204);
  });

  const listed = async (query: Record<string, unknown>): Promise<string[]> => {
    const res = await list(query);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<FleetDriverExtraDto[]>(res).map((row) => row.id);
  };

  it('opens newest day first, the later record first within a day', async () => {
    const res = await list(MONTH);
    expect((res.body as { meta: PageMeta }).meta.totalItems).toBe(5);
    expect(await listed(MONTH)).toEqual([
      ids['a31'],
      ids['b15'],
      ids['b10'],
      ids['a10'],
      ids['a1'],
    ]);
  });

  it('counts both ends of the period, whole days', async () => {
    expect(await listed({ from: '2025-03-31', to: '2025-03-31' })).toEqual([ids['a31']]);
    expect(await listed({ from: '2025-03-01', to: '2025-03-01' })).toEqual([ids['a1']]);
    expect(await listed({ from: '2025-02-28', to: '2025-03-01' })).toEqual([
      ids['a1'],
      ids['cBefore'],
    ]);
    // Either end alone.
    expect(await listed({ to: '2025-02-28', driverEmployeeIds: driverC })).toEqual([
      ids['cBefore'],
    ]);
    expect(await listed({ from: '2025-04-01', to: '2025-04-01' })).toEqual([ids['cAfter']]);
  });

  it('filters by drivers and by duties, together', async () => {
    expect(await listed({ ...MONTH, driverEmployeeIds: driverB })).toEqual([
      ids['b15'],
      ids['b10'],
    ]);
    expect(await listed({ ...MONTH, driverEmployeeIds: `${driverB},${driverC}` })).toEqual([
      ids['b15'],
      ids['b10'],
    ]);
    expect(await listed({ ...MONTH, dutyIds: atm.id })).toEqual([
      ids['a31'],
      ids['b10'],
      ids['a1'],
    ]);
    expect(await listed({ ...MONTH, dutyIds: `${operations.id},${standby.id}` })).toEqual([
      ids['b15'],
      ids['a10'],
    ]);
    expect(await listed({ ...MONTH, driverEmployeeIds: driverA, dutyIds: atm.id })).toEqual([
      ids['a31'],
      ids['a1'],
    ]);
  });

  it('sorts by the day ascending, and by the driver’s name', async () => {
    expect(await listed({ ...MONTH, sort: 'date:asc' })).toEqual([
      ids['a1'],
      ids['a10'],
      ids['b10'],
      ids['b15'],
      ids['a31'],
    ]);
    // أنور before بهاء; within a driver, the newest day.
    expect(await listed({ ...MONTH, sort: 'driverName:asc,date:desc' })).toEqual([
      ids['a31'],
      ids['a10'],
      ids['a1'],
      ids['b15'],
      ids['b10'],
    ]);
  });

  it('refuses a period that ends before it starts (400)', async () => {
    expect((await list({ from: '2025-03-02', to: '2025-03-01' })).status).toBe(400);
  });

  it('summarises the period: one line per driver, the most first, with the split by duty', async () => {
    const res = await summary(MONTH);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dto = data<FleetDriverExtraSummaryDto>(res);
    expect(dto.from).toBe('2025-03-01');
    expect(dto.to).toBe('2025-03-31');
    expect(dto.total).toBe(5);
    expect(dto.rows.map((row) => [row.employeeId, row.count])).toEqual([
      [driverA, 3],
      [driverB, 2],
    ]);
    expect(dto.rows[0]?.byDuty).toEqual([
      { dutyId: atm.id, count: 2 },
      { dutyId: operations.id, count: 1 },
    ]);
    expect(dto.rows[1]?.byDuty).toHaveLength(2);
    expect(dto.rows[1]?.byDuty).toEqual(
      expect.arrayContaining([
        { dutyId: atm.id, count: 1 },
        { dutyId: standby.id, count: 1 },
      ]),
    );
  });

  it('narrows the summary by the same filters as the table', async () => {
    const atmOnly = data<FleetDriverExtraSummaryDto>(await summary({ ...MONTH, dutyIds: atm.id }));
    expect(atmOnly.total).toBe(3);
    expect(atmOnly.rows.map((row) => [row.employeeId, row.count])).toEqual([
      [driverA, 2],
      [driverB, 1],
    ]);
    const year = data<FleetDriverExtraSummaryDto>(
      await summary({ from: '2025-01-01', to: '2025-12-31', driverEmployeeIds: driverC }),
    );
    expect(year).toMatchObject({ total: 2, rows: [{ employeeId: driverC, count: 2 }] });
    const empty = data<FleetDriverExtraSummaryDto>(
      await summary({ from: '2024-01-01', to: '2024-01-31' }),
    );
    expect(empty).toEqual({ from: '2024-01-01', to: '2024-01-31', total: 0, rows: [] });
  });

  it(`covers at most ${String(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS)} days, and always a whole period (400 otherwise)`, async () => {
    // 2025-01-01 … 2026-01-01 is 366 days counting both ends; one more day is too many.
    expect((await summary({ from: '2025-01-01', to: '2026-01-01' })).status).toBe(200);
    const tooLong = await summary({ from: '2025-01-01', to: '2026-01-02' });
    expect(tooLong.status).toBe(400);
    expect((await summary({ from: '2025-03-02', to: '2025-03-01' })).status).toBe(400);
    expect((await summary({ from: '2025-03-01' })).status, 'both ends are required').toBe(400);
  });

  it('counts the period in CAIRO days: two instants of one Cairo day are that day, the later first', async () => {
    // 21:30 UTC on 31 March is 23:30 on the 31st in Cairo (UTC+2); 22:30 UTC on the 30th is 00:30
    // on the 31st. As instants the period ends before it starts; as Cairo days it is the 31st.
    const window = { from: '2025-03-31T21:30:00.000Z', to: '2025-03-30T22:30:00.000Z' };
    const res = await summary(window);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<FleetDriverExtraSummaryDto>(res)).toMatchObject({
      from: '2025-03-31',
      to: '2025-03-31',
      total: 1,
      rows: [{ employeeId: driverA, count: 1 }],
    });
    expect(await listed(window)).toEqual([ids['a31']]);
    // The cap counts the same days. 2024-03-31 23:30 in Cairo to 2025-03-31 00:30 is 366 days,
    // both ends counted; from the 30th it is 367 — though those two instants are only 365 days and
    // an hour apart, which counted as raw time would have passed.
    const year = await summary({
      from: '2024-03-31T21:30:00.000Z',
      to: '2025-03-30T22:30:00.000Z',
    });
    expect(year.status, JSON.stringify(year.body)).toBe(200);
    expect(data<FleetDriverExtraSummaryDto>(year)).toMatchObject({
      from: '2024-03-31',
      to: '2025-03-31',
    });
    const tooLong = await summary({
      from: '2024-03-30T21:30:00.000Z',
      to: '2025-03-30T22:30:00.000Z',
    });
    expect(tooLong.status, '2024-03-30 … 2025-03-31 is 367 Cairo days').toBe(400);
  });
});

describe('the four keys', () => {
  let viewer: string;
  let creator: string;
  let editor: string;
  let deleter: string;
  let outsider: string;
  let target: FleetDriverExtraDto;

  beforeAll(async () => {
    viewer = await tokenWith(['fleetDriverExtra.view']);
    creator = await tokenWith(['fleetDriverExtra.view', 'fleetDriverExtra.create']);
    editor = await tokenWith(['fleetDriverExtra.view', 'fleetDriverExtra.edit']);
    deleter = await tokenWith(['fleetDriverExtra.view', 'fleetDriverExtra.delete']);
    // Another Fleet screen's reader: it holds nothing of this one.
    outsider = await tokenWith(['fleetVehicle.view']);
    target = await recorded({ employeeId: driverA, date: '2026-11-01', dutyId: atm.id });
  });

  it('reads the table and the summary with `view` alone, and nothing without it (403)', async () => {
    expect((await list({}, viewer)).status).toBe(200);
    expect((await summary({ from: '2026-11-01', to: '2026-11-30' }, viewer)).status).toBe(200);
    expect((await list({}, outsider)).status).toBe(403);
    expect((await summary({ from: '2026-11-01', to: '2026-11-30' }, outsider)).status).toBe(403);
  });

  it('records with `create` only (403 without it)', async () => {
    const body = { employeeId: driverB, date: '2026-11-02', dutyId: atm.id };
    expect((await post(body, viewer)).status).toBe(403);
    expect((await post(body, editor)).status).toBe(403);
    expect((await post(body, creator)).status).toBe(201);
  });

  it('edits with `edit` only (403 without it)', async () => {
    const body = { notes: 'تعديل', version: target.version };
    expect((await patch(target.id, body, viewer)).status).toBe(403);
    expect((await patch(target.id, body, creator)).status).toBe(403);
    expect((await patch(target.id, body, deleter)).status).toBe(403);
    expect((await patch(target.id, body, editor)).status).toBe(200);
  });

  it('deletes with `delete` only (403 without it)', async () => {
    expect((await remove(target.id, viewer)).status).toBe(403);
    expect((await remove(target.id, editor)).status).toBe(403);
    expect((await remove(target.id, deleter)).status).toBe(204);
  });

  it('fills «التمام» with `view` alone; the drivers roster stays the registry’s grant', async () => {
    const duties = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'extraShiftDuty' })
      .set('Authorization', `Bearer ${viewer}`);
    expect(duties.status).toBe(200);
    expect(data<FleetCatalogItemDto[]>(duties).map((item) => item.id)).toEqual(
      expect.arrayContaining([atm.id, operations.id, standby.id]),
    );
    // The roster carries more than names (phone, address, hire date), so this screen's key does
    // not open it: the picker is the drivers registry's, under `fleetDriver.view`, as on
    // «التمامات», and the page says so rather than offering an empty list.
    const denied = await request(app)
      .get('/api/v1/fleet/people')
      .set('Authorization', `Bearer ${viewer}`);
    expect(denied.status).toBe(403);
    const clerk = await tokenWith([
      'fleetDriverExtra.view',
      'fleetDriverExtra.create',
      'fleetDriver.view',
    ]);
    const roster = await request(app)
      .get('/api/v1/fleet/people')
      .set('Authorization', `Bearer ${clerk}`);
    expect(roster.status).toBe(200);
    const listedIds = data<FleetPersonDto[]>(roster).map((person) => person.employeeId);
    // The same population the server's driver check accepts, so whom the picker offers is whom
    // a save accepts.
    expect(listedIds).toEqual(expect.arrayContaining([driverA, driverB, driverC]));
    expect(listedIds, 'the roster is drivers only').not.toContain(office);
  });
});

// Last in the file: the second case empties the kind, which no case after it could survive.
describe('the boot plants «تمام الإضافي» once, and never again', () => {
  it('leaves a seeded duty an admin renamed as he named it — the old name does not come back', async () => {
    const before = await catalog('extraShiftDuty');
    const current = before.find((item) => item.id === standby.id) as FleetCatalogItemDto;
    const renamed = await request(app)
      .patch(`/api/v1/fleet/catalog-items/${standby.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'احتياطى', en: 'Standby' }, version: current.version });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);

    // The next boot's step — what `seedFleet` runs on every deploy.
    await seedExtraShiftDuties();

    const after = await catalog('extraShiftDuty');
    expect(after.map((item) => item.id).sort(), 'no item added').toEqual(
      before.map((item) => item.id).sort(),
    );
    expect(after.map((item) => item.name.ar)).not.toContain('احتياطي');
    expect(after.find((item) => item.id === standby.id)?.name.ar).toBe('احتياطى');
  });

  it('plants the three on a database whose kind is empty — as after the go-live reset — once', async () => {
    await FleetCatalogItemModel.deleteMany({ kind: 'extraShiftDuty' }).exec();
    await seedExtraShiftDuties();
    await seedExtraShiftDuties();
    const planted = await catalog('extraShiftDuty');
    const pairs = (list: readonly { ar: string; en: string }[]): string[] =>
      list.map((name) => `${name.ar}|${name.en}`).sort();
    expect(pairs(planted.map((item) => item.name))).toEqual(pairs(EXTRA_SHIFT_DUTIES));
    expect(planted.every((item) => item.builtIn && item.isActive)).toBe(true);
  });
});
