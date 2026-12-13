// «القطاعات» — the Sectors list on «البيانات المرجعية» (docs/12-planning/atm-crew-board.md §6, cases
// 22–23 of §12.4), over real HTTP, real RBAC and a real database.
//
//   · «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — a catalog of the reference
//     screen, built as «أنواع التشغيل»: a name, an English name, a dragged order, archived never
//     deleted, audited as `operations.sector`, no seed.
//   · Read and written under `operationsCatalog.manage` only: the CIT board reads no sectors, and the
//     ATM board reads them inside its own payload (D5), so `operationsCrew.view` reads nothing here.
//
// Every name and id below is invented; this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  type AuditAction,
  ErrorCodes,
  SettingKeys,
  platformPermissions,
  type OperationsSectorDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { operationsPermissions } from '../../src/modules/operations/operations.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/operations/sectors';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';
let catalogToken = ''; // operationsCatalog.manage only — keeps the catalog
let crewViewerToken = ''; // operationsCrew.view only — the CIT board's readers read no sector
let shipmentViewerToken = ''; // operationsShipment.view only — neither

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-ops-sectors-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response) => (res.body as { error: { code: string } }).error;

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
  return data<{ accessToken: string }>(res).accessToken;
};

const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `Sectors ${email}`, ar: `دور ${email}` }, permissionKeys },
    adminId,
  );
  const userId = await mkUser(email);
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  return login(email);
};

const call = (
  method: 'get' | 'post' | 'patch' | 'put' | 'delete',
  path: string,
  token: string | null,
  body?: Record<string, unknown>,
): request.Test => {
  const req = request(app)[method](`${BASE}${path}`);
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
};

const list = async (query = '', token = catalogToken): Promise<OperationsSectorDto[]> => {
  const res = await call('get', `?page=1&pageSize=100${query}`, token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsSectorDto[]>(res);
};

const create = async (body: Record<string, unknown>): Promise<OperationsSectorDto> => {
  const res = await call('post', '', catalogToken, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<OperationsSectorDto>(res);
};

/** The sector's audit rows, oldest first, waited for — the audit trail is written through its queue. */
const auditsOf = async (entityId: string, action: AuditAction, at_least = 1) => {
  const deadline = Date.now() + 3000;
  for (;;) {
    const rows = await AuditLogModel.find({
      'entityRef.moduleId': 'operations',
      'entityRef.entityType': 'sector',
      'entityRef.entityId': entityId,
      action,
    })
      .sort({ at: 1 })
      .lean()
      .exec();
    if (rows.length >= at_least || Date.now() > deadline) return rows;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...operationsPermissions].map((p) => p.key),
  );
  adminId = await mkUser('ops-sectors-admin@ecms.local');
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
  adminToken = await login('ops-sectors-admin@ecms.local');
  catalogToken = await tokenWith('ops-sectors-catalog@ecms.local', ['operationsCatalog.manage']);
  crewViewerToken = await tokenWith('ops-sectors-crew@ecms.local', ['operationsCrew.view']);
  shipmentViewerToken = await tokenWith('ops-sectors-viewer@ecms.local', [
    'operationsShipment.view',
  ]);
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('«القطاعات» — case 22: kept under operationsCatalog.manage', () => {
  it('starts empty — no seed: the values are the owner’s', async () => {
    expect(await list()).toEqual([]);
  });

  it('creates a sector (201), unplaced on an unarranged list, audited as operations.sector', async () => {
    const north = await create({ name: ' قطاع الشمال ', nameEn: 'North sector' });
    expect(north).toMatchObject({
      name: 'قطاع الشمال',
      nameEn: 'North sector',
      sortOrder: null,
      isActive: true,
      version: 0,
    });
    expect(Types.ObjectId.isValid(north.id)).toBe(true);
    const audits = await auditsOf(north.id, 'create');
    expect(audits).toHaveLength(1);
    expect(audits[0]?.changes.map((change) => change.field).sort()).toEqual(
      ['isActive', 'name', 'nameEn'].sort(),
    );
  });

  it('refuses a taken name with 409, and a key the catalog does not hold with 400', async () => {
    const twice = await call('post', '', catalogToken, { name: 'قطاع الشمال' });
    expect(twice.status).toBe(409);
    expect(errorOf(twice).code).toBe(ErrorCodes.DUPLICATE);
    const coloured = await call('post', '', catalogToken, { name: 'قطاع ملون', colour: 'rose' });
    expect(coloured.status).toBe(400);
    expect((await list()).map((sector) => sector.name)).toEqual(['قطاع الشمال']);
  });

  it('patches by version (200), refuses a stale version (409), and audits the change', async () => {
    const [north] = await list();
    const renamed = await call('patch', `/${north!.id}`, catalogToken, {
      name: 'قطاع الشمال الأول',
      nameEn: null,
      version: north!.version,
    });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    expect(data<OperationsSectorDto>(renamed)).toMatchObject({
      name: 'قطاع الشمال الأول',
      nameEn: null,
      version: north!.version + 1,
    });
    const stale = await call('patch', `/${north!.id}`, catalogToken, {
      name: 'قطاع قديم',
      version: north!.version,
    });
    expect(stale.status).toBe(409);
    expect((await list())[0]?.name).toBe('قطاع الشمال الأول');
    const audits = await auditsOf(north!.id, 'update');
    expect(audits).toHaveLength(1);
    expect(audits[0]?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'name', old: 'قطاع الشمال', new: 'قطاع الشمال الأول' }),
        expect.objectContaining({ field: 'nameEn', old: 'North sector', new: null }),
      ]),
    );
  });

  it('lists by the Arabic name until arranged, then saves the dragged order — the named first, the rest after them', async () => {
    await create({ name: 'قطاع الجنوب' });
    await create({ name: 'قطاع الشرق' });
    const before = await list();
    // Unarranged: the Arabic name decides.
    expect(before.map((sector) => sector.name)).toEqual(
      ['قطاع الشمال الأول', 'قطاع الجنوب', 'قطاع الشرق'].sort((a, b) => a.localeCompare(b, 'ar')),
    );
    const byName = new Map(before.map((sector) => [sector.name, sector]));
    const east = byName.get('قطاع الشرق') as OperationsSectorDto;
    const south = byName.get('قطاع الجنوب') as OperationsSectorDto;
    const res = await call('put', '/order', catalogToken, { ids: [east.id, south.id] });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    const after = await list();
    expect(after.map((sector) => sector.name)).toEqual([
      'قطاع الشرق',
      'قطاع الجنوب',
      'قطاع الشمال الأول',
    ]);
    expect(after.map((sector) => sector.sortOrder)).toEqual([0, 1, 2]);
    // The drag leaves the versions alone (the currencies' and the shift types' `writeOrder`).
    expect(after.find((sector) => sector.id === east.id)?.version).toBe(east.version);
    const audits = await auditsOf(east.id, 'update');
    expect(audits.at(-1)?.changes).toEqual([
      expect.objectContaining({ field: 'order', new: after.map((sector) => sector.name) }),
    ]);

    // A sector that is not of the catalog → 409, nothing written.
    const stranger = await call('put', '/order', catalogToken, {
      ids: [new Types.ObjectId().toString()],
    });
    expect(stranger.status).toBe(409);
    expect((await list()).map((sector) => sector.id)).toEqual(after.map((sector) => sector.id));
    // The same id twice is the schema's refusal.
    const twice = await call('put', '/order', catalogToken, { ids: [east.id, east.id] });
    expect(twice.status).toBe(400);
  });

  it('adds a new sector at the END of the arranged list', async () => {
    const west = await create({ name: 'قطاع الغرب', nameEn: 'West sector' });
    expect(west.sortOrder).toBe(3);
    expect((await list()).at(-1)?.id).toBe(west.id);
  });

  it('archives (isActive: false) and restores — still listed in full, left out under isActive=true', async () => {
    const west = (await list()).find(
      (sector) => sector.name === 'قطاع الغرب',
    ) as OperationsSectorDto;
    const archived = await call('patch', `/${west.id}`, catalogToken, {
      isActive: false,
      version: west.version,
    });
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    expect(data<OperationsSectorDto>(archived).isActive).toBe(false);
    expect((await list('&isActive=true')).some((sector) => sector.id === west.id)).toBe(false);
    // Still listed in full: a row may carry an archived sector, and a board must name it.
    expect((await list()).find((sector) => sector.id === west.id)?.isActive).toBe(false);
    const restored = await call('patch', `/${west.id}`, catalogToken, {
      isActive: true,
      version: data<OperationsSectorDto>(archived).version,
    });
    expect(restored.status).toBe(200);
    expect((await list('&isActive=true')).some((sector) => sector.id === west.id)).toBe(true);
    const audits = await auditsOf(west.id, 'update', 2);
    expect(audits.map((row) => row.changes.find((c) => c.field === 'isActive')?.new)).toEqual([
      false,
      true,
    ]);
  });
});

describe('«القطاعات» — case 23: nobody else reads or writes it, and nothing deletes', () => {
  it('answers 401 without a session, and 403 to a holder of operationsCrew.view or of another key', async () => {
    expect((await call('get', '', null)).status).toBe(401);
    for (const token of [crewViewerToken, shipmentViewerToken]) {
      expect((await call('get', '', token)).status).toBe(403);
      expect((await call('get', '?page=1&pageSize=100', token)).status).toBe(403);
    }
    // The catalog's keeper and the super-admin read it.
    await list('', catalogToken);
    await list('', adminToken);
  });

  it('refuses every write to a holder of operationsCrew.view (403)', async () => {
    const [first] = await list();
    for (const req of [
      call('post', '', crewViewerToken, { name: 'قطاع جديد' }),
      call('put', '/order', crewViewerToken, { ids: [first!.id] }),
      call('patch', `/${first!.id}`, crewViewerToken, { name: 'قطاع', version: first!.version }),
    ]) {
      expect((await req).status).toBe(403);
    }
    expect((await call('post', '', null, { name: 'قطاع جديد' })).status).toBe(401);
    expect((await list()).map((sector) => sector.id)).not.toContain(undefined);
  });

  it('has no DELETE route (404), not even for the super-admin — archiving is the way out', async () => {
    const [first] = await list();
    expect((await call('delete', `/${first!.id}`, adminToken)).status).toBe(404);
    expect((await list()).some((sector) => sector.id === first!.id)).toBe(true);
  });
});
