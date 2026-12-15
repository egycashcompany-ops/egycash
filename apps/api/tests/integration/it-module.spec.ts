// IT-1 integration suite: catalogs, vendors and the asset register over real HTTP with real
// RBAC. Exercises the server-allocated asset code (FR-1), the derived status (FR-2 — no write
// path accepts one), reference guards (active category / active vendor), the scan resolve, the
// FR-5 delete window, branch data-scoping, and the label sheet's print-view fallback (CI has no
// chromium, so the endpoint answers HTML — the same content the PDF driver would print).
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ItEvents,
  SettingKeys,
  joinNameList,
  platformPermissions,
  type ItAssetAssignmentDto,
  type ItAssetDto,
  type ItAssetHistoryEntryDto,
  type ItAssetNamesDto,
  type ItCatalogItemDto,
  type ItCustodyReceiptDocumentDto,
  type ItCustodyReceiptDto,
  type ItHandOverResultDto,
  type ItVendorDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { itPermissions } from '../../src/modules/it/it.module';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { ItAssetAssignmentModel } from '../../src/modules/it/assets/assignment.model';
import { ItCatalogItemModel } from '../../src/modules/it/catalog-items/catalog-item.model';
import { ItCustodyReceiptModel } from '../../src/modules/it/assets/receipt.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let branchAToken: string; // itAsset.view at BRANCH scope, placed in branch A
let catalogManagerToken: string; // itCatalog.manage ONLY — no asset grant at all
let outsiderToken: string; // no IT grant at all
let branchAId: string;
let branchBId: string;
let categoryId: string;
let ticketCategoryId: string;
let vendorId: string;
const seenEvents: { name: string; payload: unknown }[] = [];

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-it-test-${Date.now()}`;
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
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

// In-process events fan out fire-and-forget — poll, never assert immediately (the fleet lesson).
const waitFor = async (predicate: () => boolean, ms = 2000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const createAsset = async (
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<request.Response> =>
  request(app)
    .post('/api/v1/it/assets')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: 'ThinkPad T14',
      categoryId,
      branchId: branchAId,
      ...overrides,
    });

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  subscribe(ItEvents.AssetRegistered, 'spec.itAssetRegistered', (envelope) => {
    seenEvents.push({ name: ItEvents.AssetRegistered, payload: envelope.payload });
  });
  subscribe(ItEvents.AssetAssigned, 'spec.itAssetAssigned', (envelope) => {
    seenEvents.push({ name: ItEvents.AssetAssigned, payload: envelope.payload });
  });

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...itPermissions].map((p) => p.key),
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
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('admin@ecms.local');

  const mkBranch = async (code: string, ar: string, en: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar, en } });
    expect(res.status).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  branchAId = await mkBranch('80', 'فرع أ', 'Branch A');
  branchBId = await mkBranch('81', 'فرع ب', 'Branch B');

  // Branch-scoped viewer: itAsset.view at branch scope, placed in branch A.
  const viewerRole = await rbacService.createRole(
    {
      name: { en: 'IT viewer', ar: 'مطالع أصول' },
      permissionKeys: ['itAsset.view'],
    },
    adminId,
  );
  const viewerId = await mkUser('it-viewer@ecms.local', branchAId);
  await rbacService.ensureAssignment(viewerId, String(viewerRole._id), 'branch');
  branchAToken = await login('it-viewer@ecms.local');

  // Catalog administrator: `itCatalog.manage` and NOTHING else. The point of this principal is
  // that it holds no asset grant, which is exactly the combination the read gate used to lock out.
  const catalogRole = await rbacService.createRole(
    {
      name: { en: 'IT catalog admin', ar: 'مدير قوائم' },
      permissionKeys: ['itCatalog.manage'],
    },
    adminId,
  );
  const catalogAdminId = await mkUser('it-catalog@ecms.local');
  await rbacService.ensureAssignment(catalogAdminId, String(catalogRole._id), 'organization');
  catalogManagerToken = await login('it-catalog@ecms.local');

  // A principal with no IT grant at all — the negative control for both gates below.
  const outsiderRole = await rbacService.createRole(
    { name: { en: 'IT outsider', ar: 'بلا صلاحية' }, permissionKeys: ['user.view'] },
    adminId,
  );
  const outsiderId = await mkUser('it-outsider@ecms.local');
  await rbacService.ensureAssignment(outsiderId, String(outsiderRole._id), 'organization');
  outsiderToken = await login('it-outsider@ecms.local');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('it catalogs', () => {
  it('creates both kinds and rejects a duplicate name within a kind', async () => {
    const create = (kind: string, ar: string, en: string) =>
      request(app)
        .post('/api/v1/it/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind, name: { ar, en } });

    const cat = await create('assetCategory', 'حواسيب محمولة', 'Laptops');
    expect(cat.status).toBe(201);
    categoryId = data<ItCatalogItemDto>(cat).id;

    const tkt = await create('ticketCategory', 'أعطال أجهزة', 'Hardware');
    expect(tkt.status).toBe(201);
    ticketCategoryId = data<ItCatalogItemDto>(tkt).id;

    // Same Arabic name is fine in the OTHER kind, a conflict within the same kind.
    expect((await create('ticketCategory', 'حواسيب محمولة', 'Laptops')).status).toBe(201);
    expect((await create('assetCategory', 'حواسيب محمولة', 'Laptops 2')).status).toBe(409);
  });

  it('archives instead of deleting', async () => {
    const res = await request(app)
      .post('/api/v1/it/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'assetCategory', name: { ar: 'شاشات', en: 'Monitors' } });
    expect(res.status).toBe(201);
    const row = data<ItCatalogItemDto>(res);
    const archived = await request(app)
      .patch(`/api/v1/it/catalog-items/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: row.version });
    expect(archived.status).toBe(200);
    expect(data<ItCatalogItemDto>(archived).isActive).toBe(false);
  });

  // «يتطلب عداد الطباعة» (the owner, 19 November 2026): a consumable type's flag — an item of the
  // type is issued onto a printer with its counter reading. Ticked on «حبارات» by the deploy.
  describe('«يتطلب عداد الطباعة»', () => {
    const post = (body: Record<string, unknown>) =>
      request(app)
        .post('/api/v1/it/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);
    const patch = (id: string, body: Record<string, unknown>) =>
      request(app)
        .patch(`/api/v1/it/catalog-items/${id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);
    const listed = async (kind: string, id: string): Promise<ItCatalogItemDto | undefined> => {
      const res = await request(app)
        .get(`/api/v1/it/catalog-items?kind=${kind}&pageSize=100`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<ItCatalogItemDto[]>(res).find((row) => row.id === id);
    };
    const audits = (id: string) =>
      AuditLogModel.find({
        'entityRef.moduleId': 'it',
        'entityRef.entityType': 'catalogItem',
        'entityRef.entityId': id,
      })
        .sort({ at: 1, _id: 1 })
        .lean()
        .exec();
    const errorCode = (res: request.Response): string =>
      (res.body as { error?: { code?: string } }).error?.code ?? '';

    it('is false unless sent, and a consumable type is created with it ticked', async () => {
      const plain = await post({
        kind: 'assetCategory',
        name: { ar: 'طابعات ليزر', en: 'Lasers' },
      });
      expect(plain.status).toBe(201);
      expect(data<ItCatalogItemDto>(plain).requiresCounterReading).toBe(false);

      const toner = await post({
        kind: 'consumableType',
        name: { ar: 'أحبار ملونة', en: 'Colour toner' },
        requiresCounterReading: true,
      });
      expect(toner.status).toBe(201);
      const row = data<ItCatalogItemDto>(toner);
      expect(row.requiresCounterReading).toBe(true);
      expect((await listed('consumableType', row.id))?.requiresCounterReading).toBe(true);
      const [created] = await audits(row.id);
      expect(created?.action).toBe('create');
      expect(created?.changes).toContainEqual({
        field: 'requiresCounterReading',
        old: null,
        new: true,
      });
    });

    it('is refused on any other kind — the contract on a create, the server on an update', async () => {
      const created = await post({
        kind: 'ticketCategory',
        name: { ar: 'أعطال طابعات', en: 'Printer faults' },
        requiresCounterReading: true,
      });
      expect(created.status).toBe(400);
      expect(
        (created.body as { error: { details: { field: string }[] } }).error.details,
      ).toContainEqual(expect.objectContaining({ field: 'body.requiresCounterReading' }));

      const category = data<ItCatalogItemDto>(
        await post({ kind: 'assetCategory', name: { ar: 'أجهزة عرض', en: 'Projectors' } }),
      );
      const ticked = await patch(category.id, {
        requiresCounterReading: true,
        version: category.version,
      });
      expect(ticked.status).toBe(422);
      expect(errorCode(ticked)).toBe('BUSINESS_RULE_VIOLATION');
      // Nothing written: the version the form holds still saves.
      const unchanged = await listed('assetCategory', category.id);
      expect(unchanged).toMatchObject({ requiresCounterReading: false, version: category.version });

      // Unticking is never refused, whatever the kind.
      const unticked = await patch(category.id, {
        requiresCounterReading: false,
        version: category.version,
      });
      expect(unticked.status).toBe(200);
    });

    it('ticks and unticks a consumable type — a row from before the flag reads false', async () => {
      // Written before 2026-11-19: the row has no key at all.
      const legacyId = new Types.ObjectId();
      const at = new Date('2026-11-17T08:00:00.000Z');
      await ItCatalogItemModel.collection.insertOne({
        _id: legacyId,
        kind: 'consumableType',
        code: null,
        name: { ar: 'تونر قديم', en: 'Old toner' },
        description: null,
        sortOrder: 0,
        isActive: true,
        schemaVersion: 1,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        createdBy: null,
        updatedBy: null,
        createdAt: at,
        updatedAt: at,
        __v: 0,
      });
      const id = String(legacyId);
      expect((await listed('consumableType', id))?.requiresCounterReading).toBe(false);

      const ticked = await patch(id, { requiresCounterReading: true, version: 0 });
      expect(ticked.status).toBe(200);
      expect(data<ItCatalogItemDto>(ticked)).toMatchObject({
        requiresCounterReading: true,
        version: 1,
      });
      const unticked = await patch(id, { requiresCounterReading: false, version: 1 });
      expect(unticked.status).toBe(200);
      expect(data<ItCatalogItemDto>(unticked).requiresCounterReading).toBe(false);

      expect((await audits(id)).map((row) => [row.action, row.changes])).toEqual([
        ['update', [{ field: 'requiresCounterReading', old: false, new: true }]],
        ['update', [{ field: 'requiresCounterReading', old: true, new: false }]],
      ]);
    });
  });

  // The read gate serves two callers with different grants, and getting it wrong breaks one of
  // them silently. `itAsset.view` alone locked the catalog ADMINISTRATOR out of the list on the
  // very screen `itCatalog.manage` gates — managing rows you cannot read is a broken boundary,
  // not a strict one. Both directions are pinned here so neither regresses.
  describe('read authorization', () => {
    it('an asset viewer can read the catalog — the form dropdown must populate', async () => {
      const res = await request(app)
        .get('/api/v1/it/catalog-items?kind=assetCategory')
        .set('Authorization', `Bearer ${branchAToken}`);
      expect(res.status).toBe(200);
      expect(data<ItCatalogItemDto[]>(res).length).toBeGreaterThan(0);
    });

    it('a catalog manager WITHOUT any asset grant can read it too', async () => {
      const res = await request(app)
        .get('/api/v1/it/catalog-items?kind=assetCategory')
        .set('Authorization', `Bearer ${catalogManagerToken}`);
      expect(res.status).toBe(200);
      expect(data<ItCatalogItemDto[]>(res).length).toBeGreaterThan(0);
    });

    it('and can still write, which is the grant it actually holds', async () => {
      const res = await request(app)
        .post('/api/v1/it/catalog-items')
        .set('Authorization', `Bearer ${catalogManagerToken}`)
        .send({ kind: 'ticketCategory', name: { ar: 'شبكات', en: 'Network' } });
      expect(res.status).toBe(201);
    });

    it('an asset viewer may read but NOT write — the widened read grants nothing more', async () => {
      const res = await request(app)
        .post('/api/v1/it/catalog-items')
        .set('Authorization', `Bearer ${branchAToken}`)
        .send({ kind: 'assetCategory', name: { ar: 'طابعات', en: 'Printers' } });
      expect(res.status).toBe(403);
    });

    it('someone holding neither grant is still refused', async () => {
      const res = await request(app)
        .get('/api/v1/it/catalog-items?kind=assetCategory')
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(res.status).toBe(403);
    });
  });
});

describe('it vendors', () => {
  it('creates a vendor with embedded contacts and finds it by search', async () => {
    const res = await request(app)
      .post('/api/v1/it/vendors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'التقنية المتحدة',
        code: 'UTD',
        services: 'laptops, printers',
        contacts: [{ name: 'أحمد', role: 'Sales', phone: '0100000000' }],
      });
    expect(res.status).toBe(201);
    vendorId = data<ItVendorDto>(res).id;
    expect(data<ItVendorDto>(res).contacts).toHaveLength(1);

    const found = await request(app)
      .get('/api/v1/it/vendors?search=printers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(found.status).toBe(200);
    expect(data<ItVendorDto[]>(found).some((v) => v.id === vendorId)).toBe(true);
  });

  it('rejects a duplicate vendor name', async () => {
    const res = await request(app)
      .post('/api/v1/it/vendors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'التقنية المتحدة' });
    expect(res.status).toBe(409);
  });

  // ADR-019 rule 5's other half. A picker searches by TEXT to choose; a form that arrives holding
  // a stored `vendorId` has an id and no text, and still has to render a name. Without this route
  // the only alternatives are showing a raw id or paging the list until the id appears — and the
  // second is the client-side scan the rule exists to forbid.
  describe('resolve by id', () => {
    it('returns the single vendor behind an id', async () => {
      const res = await request(app)
        .get(`/api/v1/it/vendors/${vendorId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const vendor = data<ItVendorDto>(res);
      expect(vendor.id).toBe(vendorId);
      expect(vendor.name).toBe('التقنية المتحدة');
      // The picker renders contacts nowhere, but the DTO is the list's DTO — one shape, one mapper.
      expect(vendor.contacts).toHaveLength(1);
    });

    it('resolves an ARCHIVED vendor — the common case on an older asset (FR-11)', async () => {
      const created = await request(app)
        .post('/api/v1/it/vendors')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'مورد قديم', code: 'OLD' });
      expect(created.status).toBe(201);
      const archivedId = data<ItVendorDto>(created).id;

      const archived = await request(app)
        .patch(`/api/v1/it/vendors/${archivedId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false, version: 0 });
      expect(archived.status).toBe(200);
      expect(data<ItVendorDto>(archived).isActive).toBe(false);

      // Archived rows are hidden from the PICKER's search but must still resolve by id, or every
      // asset referencing a retired supplier would render a blank field.
      const search = await request(app)
        .get('/api/v1/it/vendors?isActive=true&search=قديم')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(data<ItVendorDto[]>(search).some((v) => v.id === archivedId)).toBe(false);

      const resolved = await request(app)
        .get(`/api/v1/it/vendors/${archivedId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resolved.status).toBe(200);
      expect(data<ItVendorDto>(resolved).name).toBe('مورد قديم');
    });

    it('404s an id that does not exist', async () => {
      const res = await request(app)
        .get('/api/v1/it/vendors/000000000000000000000000')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(404);
    });

    it('422s a malformed id rather than reaching the database', async () => {
      const res = await request(app)
        .get('/api/v1/it/vendors/not-an-object-id')
        .set('Authorization', `Bearer ${adminToken}`);
      expect([400, 422]).toContain(res.status);
    });

    it('needs itVendor.view — the same gate as the list, granting nothing new', async () => {
      const res = await request(app)
        .get(`/api/v1/it/vendors/${vendorId}`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(res.status).toBe(403);
    });
  });
});

describe('asset register', () => {
  it('allocates sequential permanent codes and derives status (FR-1, FR-2)', async () => {
    const first = await createAsset(adminToken, {
      serialNumber: 'SN-1001',
      purchase: { vendorId, cost: 25000 },
      warranty: { vendorId, start: '2026-01-01', end: '2028-01-01' },
    });
    expect(first.status).toBe(201);
    const a1 = data<ItAssetDto>(first);
    expect(a1.assetCode).toBe('AST-00001');
    expect(a1.status).toBe('inStock');
    expect(a1.warranty?.vendorId).toBe(vendorId);

    const second = await createAsset(adminToken, { name: 'HP LaserJet' });
    expect(data<ItAssetDto>(second).assetCode).toBe('AST-00002');

    await waitFor(() => seenEvents.length >= 2);
    expect(
      seenEvents.filter((e) => e.name === ItEvents.AssetRegistered).length,
    ).toBeGreaterThanOrEqual(2);
    const payload = seenEvents[0]?.payload as { assetCode?: string };
    expect(payload.assetCode).toBe('AST-00001');
  });

  it('rejects a ticket category as an asset category and an inactive vendor', async () => {
    const wrongKind = await createAsset(adminToken, { categoryId: ticketCategoryId });
    expect(wrongKind.status).toBe(422);
    const ghostVendor = await createAsset(adminToken, {
      purchase: { vendorId: '0123456789ab0123456789ab' },
    });
    expect(ghostVendor.status).toBe(422);
  });

  it('rejects a duplicate serial number', async () => {
    const res = await createAsset(adminToken, { serialNumber: 'SN-1001' });
    expect(res.status).toBe(409);
  });

  it('resolves by code (the scan path) and 404s an unknown code', async () => {
    const res = await request(app)
      .get('/api/v1/it/assets/by-code/AST-00001')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<ItAssetDto>(res).assetCode).toBe('AST-00001');

    const missing = await request(app)
      .get('/api/v1/it/assets/by-code/AST-99999')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
  });

  it('searches by the strings an operator has', async () => {
    const res = await request(app)
      .get('/api/v1/it/assets?search=SN-1001')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = data<ItAssetDto[]>(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.assetCode).toBe('AST-00001');
  });

  it('scopes reads by branch', async () => {
    const inB = await createAsset(adminToken, { name: 'Switch B', branchId: branchBId });
    expect(inB.status).toBe(201);

    const scoped = await request(app)
      .get('/api/v1/it/assets')
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(scoped.status).toBe(200);
    const rows = data<ItAssetDto[]>(scoped);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((a) => a.branchId === branchAId)).toBe(true);
  });

  it('forbids creation without the grant', async () => {
    const res = await createAsset(branchAToken, { name: 'nope' });
    expect(res.status).toBe(403);
  });

  it('updates with optimistic locking and never accepts a status', async () => {
    const reg = await createAsset(adminToken, { name: 'Dell OptiPlex' });
    const asset = data<ItAssetDto>(reg);
    const ok = await request(app)
      .patch(`/api/v1/it/assets/${asset.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ location: 'مكتب 12', version: asset.version });
    expect(ok.status).toBe(200);
    expect(data<ItAssetDto>(ok).location).toBe('مكتب 12');

    const smuggled = await request(app)
      .patch(`/api/v1/it/assets/${asset.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'disposed', version: asset.version + 1 });
    expect(smuggled.status).toBe(400);
  });

  it('deletes only inside the FR-5 registered-in-error window', async () => {
    const reg = await createAsset(adminToken, { name: 'typo asset' });
    const asset = data<ItAssetDto>(reg);
    const del = await request(app)
      .delete(`/api/v1/it/assets/${asset.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(204);
    const gone = await request(app)
      .get(`/api/v1/it/assets/${asset.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(gone.status).toBe(404);
  });

  // The case the old `status === 'inStock'` guard let through, and the reason FR-5 exists: an
  // asset that has been out and come back is `inStock` again while carrying a full custody chain.
  // Deleting it would erase the register row the history points at.
  it('refuses to delete an asset that has been in custody, even once it is back in stock', async () => {
    const asset = data<ItAssetDto>(await createAsset(adminToken, { name: 'used asset' }));
    const employeeId = '000000000000000000000c03';

    const assign = await request(app)
      .post(`/api/v1/it/assets/${asset.id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId });
    expect(assign.status).toBe(200);
    const returned = await request(app)
      .post(`/api/v1/it/assets/${asset.id}/return`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(returned.status).toBe(200);
    // Back in stock — the old guard's entire test — and still undeletable.
    expect(data<ItAssetDto>(returned).status).toBe('inStock');

    const del = await request(app)
      .delete(`/api/v1/it/assets/${asset.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(422);

    const alive = await request(app)
      .get(`/api/v1/it/assets/${asset.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(alive.status).toBe(200);
  });
});

describe('asset labels', () => {
  it('answers with the printable sheet — HTML fallback in CI, where no chromium exists', async () => {
    const list = await request(app)
      .get('/api/v1/it/assets?pageSize=2')
      .set('Authorization', `Bearer ${adminToken}`);
    const ids = data<ItAssetDto[]>(list).map((a) => a.id);
    expect(ids.length).toBeGreaterThan(0);

    const res = await request(app)
      .post('/api/v1/it/assets/labels')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assetIds: ids });
    expect(res.status).toBe(200);
    const type = res.headers['content-type'] ?? '';
    expect(type.includes('text/html') || type.includes('application/pdf')).toBe(true);
    if (type.includes('text/html')) {
      expect(res.text).toContain('AST-');
      expect(res.text).toContain('data:image/png;base64,');
    }
  });
});

// ── IT-2: custody (design §2.5, §4.3, ADR-021) ──────────────────────────────
//
// The state machine is the thing worth testing here, from both sides: every legal transition, and
// every illegal one refused. A custody chain that accepts an impossible move is worse than one
// that refuses a possible one, because the impossible move is what a dispute later rests on.
describe('asset custody', () => {
  const EMPLOYEE_A = '000000000000000000000a01';
  const EMPLOYEE_B = '000000000000000000000b02';

  const custodyAsset = async (): Promise<ItAssetDto> => {
    const res = await createAsset(adminToken, { name: 'Custody subject' });
    expect(res.status).toBe(201);
    return data<ItAssetDto>(res);
  };

  const act = (id: string, action: string, body: Record<string, unknown>, token = adminToken) =>
    request(app)
      .post(`/api/v1/it/assets/${id}/${action}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  it('assign → status assigned, an open interval, and a history entry (FR-2, FR-3)', async () => {
    const asset = await custodyAsset();
    const assigned = await act(asset.id, 'assign', {
      employeeId: EMPLOYEE_A,
      conditionOnIssue: 'new in box',
    });
    expect(assigned.status).toBe(200);
    const after = data<ItAssetDto>(assigned);
    // Status is DERIVED — the caller never sent one and could not have.
    expect(after.status).toBe('assigned');
    expect(after.currentAssignmentId).not.toBeNull();

    const intervals = await request(app)
      .get(`/api/v1/it/assets/${asset.id}/assignments`)
      .set('Authorization', `Bearer ${adminToken}`);
    const open = data<ItAssetAssignmentDto[]>(intervals).filter((a) => a.returnedAt === null);
    expect(open).toHaveLength(1);
    expect(open[0]?.assignedToEmployeeId).toBe(EMPLOYEE_A);
    expect(open[0]?.conditionOnIssue).toBe('new in box');
    expect(open[0]?.id).toBe(after.currentAssignmentId);

    const history = await request(app)
      .get(`/api/v1/it/assets/${asset.id}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    const types = data<ItAssetHistoryEntryDto[]>(history).map((e) => e.type);
    expect(types).toContain('assigned');
  });

  it('refuses a second assign while the asset is out', async () => {
    const asset = await custodyAsset();
    expect((await act(asset.id, 'assign', { employeeId: EMPLOYEE_A })).status).toBe(200);
    const again = await act(asset.id, 'assign', { employeeId: EMPLOYEE_B });
    expect(again.status).toBe(409);
  });

  it('return → back in stock, the interval closed, the condition kept', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const returned = await act(asset.id, 'return', { conditionOnReturn: 'scratched lid' });
    expect(returned.status).toBe(200);
    const after = data<ItAssetDto>(returned);
    expect(after.status).toBe('inStock');
    expect(after.currentAssignmentId).toBeNull();

    const intervals = await request(app)
      .get(`/api/v1/it/assets/${asset.id}/assignments`)
      .set('Authorization', `Bearer ${adminToken}`);
    const rows = data<ItAssetAssignmentDto[]>(intervals);
    expect(rows.every((a) => a.returnedAt !== null)).toBe(true);
    expect(rows[0]?.conditionOnReturn).toBe('scratched lid');
  });

  it('refuses a return when nothing is out', async () => {
    const asset = await custodyAsset();
    expect((await act(asset.id, 'return', {})).status).toBe(409);
  });

  it('assigning again after a return opens a SECOND interval — the chain grows', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    await act(asset.id, 'return', {});
    expect((await act(asset.id, 'assign', { employeeId: EMPLOYEE_B })).status).toBe(200);

    const intervals = await request(app)
      .get(`/api/v1/it/assets/${asset.id}/assignments`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<ItAssetAssignmentDto[]>(intervals)).toHaveLength(2);
  });

  it('transfer is ONE fact: one closed interval, one opened, one `transferred` entry', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const moved = await act(asset.id, 'transfer', { toEmployeeId: EMPLOYEE_B });
    expect(moved.status).toBe(200);
    expect(data<ItAssetDto>(moved).status).toBe('assigned');

    const intervals = await request(app)
      .get(`/api/v1/it/assets/${asset.id}/assignments`)
      .set('Authorization', `Bearer ${adminToken}`);
    const rows = data<ItAssetAssignmentDto[]>(intervals);
    expect(rows).toHaveLength(2);
    expect(rows.filter((a) => a.returnedAt === null)).toHaveLength(1);
    expect(rows.find((a) => a.returnedAt === null)?.assignedToEmployeeId).toBe(EMPLOYEE_B);

    // The history must show the INTENT. A transfer that logged return+assigned would be
    // indistinguishable from an unrelated same-day reissue.
    const history = await request(app)
      .get(`/api/v1/it/assets/${asset.id}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    const entries = data<ItAssetHistoryEntryDto[]>(history);
    expect(entries.filter((e) => e.type === 'transferred')).toHaveLength(1);
    expect(entries.filter((e) => e.type === 'returned')).toHaveLength(0);
    const transfer = entries.find((e) => e.type === 'transferred');
    expect(transfer?.metadata.fromEmployeeId).toBe(EMPLOYEE_A);
    expect(transfer?.metadata.toEmployeeId).toBe(EMPLOYEE_B);
  });

  it('a branch transfer moves the asset\u2019s scope anchor', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const moved = await act(asset.id, 'transfer', { toBranchId: branchBId });
    expect(moved.status).toBe(200);
    expect(data<ItAssetDto>(moved).branchId).toBe(branchBId);
  });

  it('refuses a transfer that moves neither the holder nor the branch — 422, a rule', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    // Reads perfectly well — it names a destination. It is the DOMAIN that refuses it.
    const nowhere = await act(asset.id, 'transfer', { toEmployeeId: EMPLOYEE_A });
    expect(nowhere.status).toBe(422);
  });

  // Two different refusals, and the platform distinguishes them: a body that cannot be READ is a
  // 400 (`ValidationError`, from the Zod schema), while a body that reads fine but asks for
  // something the domain forbids is a 422 (`BusinessRuleError`). Both are asserted, because
  // collapsing them would hide a schema that stopped validating.
  it('refuses a transfer with no destination at all — 400, the body is unreadable', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    expect((await act(asset.id, 'transfer', {})).status).toBe(400);
  });

  it('refuses a transfer when the asset is not out', async () => {
    const asset = await custodyAsset();
    expect((await act(asset.id, 'transfer', { toEmployeeId: EMPLOYEE_B })).status).toBe(409);
  });

  it('dispose → terminal, recorded once, and nothing works afterwards (FR-4)', async () => {
    const asset = await custodyAsset();
    const disposed = await act(asset.id, 'dispose', {
      method: 'scrapped',
      reason: 'water damage beyond repair',
    });
    expect(disposed.status).toBe(200);
    const after = data<ItAssetDto>(disposed);
    expect(after.status).toBe('disposed');
    expect(after.disposal?.method).toBe('scrapped');
    expect(after.disposal?.reason).toBe('water damage beyond repair');

    // Terminal means terminal — every custody action, including a second disposal.
    expect((await act(asset.id, 'assign', { employeeId: EMPLOYEE_A })).status).toBe(422);
    expect((await act(asset.id, 'return', {})).status).toBe(422);
    expect((await act(asset.id, 'transfer', { toEmployeeId: EMPLOYEE_B })).status).toBe(422);
    expect(
      (await act(asset.id, 'dispose', { method: 'sold', reason: 'again' })).status,
    ).toBe(422);
  });

  it('refuses disposal while the asset is still held (FR-4)', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const early = await act(asset.id, 'dispose', { method: 'lost', reason: 'not returned' });
    expect(early.status).toBe(409);
  });

  it('requires a disposal reason — the row IS the record', async () => {
    const asset = await custodyAsset();
    // Schema-level: a missing or empty reason never reaches the service.
    expect((await act(asset.id, 'dispose', { method: 'sold' })).status).toBe(400);
    expect((await act(asset.id, 'dispose', { method: 'sold', reason: '' })).status).toBe(400);
  });

  it('never accepts a status on a custody action (FR-2)', async () => {
    const asset = await custodyAsset();
    const sneaky = await act(asset.id, 'assign', {
      employeeId: EMPLOYEE_A,
      status: 'disposed',
    });
    // `.strict()` — an unknown key is an unreadable body, refused before the service sees it.
    expect(sneaky.status).toBe(400);
  });

  it('refuses custody without the grant, and disposal without ITS grant', async () => {
    const asset = await custodyAsset();
    // The branch-scoped viewer holds `itAsset.view` only.
    expect((await act(asset.id, 'assign', { employeeId: EMPLOYEE_A }, branchAToken)).status).toBe(
      403,
    );
    expect(
      (await act(asset.id, 'dispose', { method: 'sold', reason: 'x' }, branchAToken)).status,
    ).toBe(403);
  });

  it('history and the custody list obey the asset\u2019s own scope', async () => {
    // An asset in branch B is invisible to a viewer scoped to branch A — including its chain.
    const inB = await createAsset(adminToken, { name: 'B-side', branchId: branchBId });
    const assetB = data<ItAssetDto>(inB);
    const history = await request(app)
      .get(`/api/v1/it/assets/${assetB.id}/history`)
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(history.status).toBe(404);
    const intervals = await request(app)
      .get(`/api/v1/it/assets/${assetB.id}/assignments`)
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(intervals.status).toBe(404);
  });

  it('the cross-asset register lists what is out, and filters to it', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const open = await request(app)
      .get('/api/v1/it/assignments?open=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(open.status).toBe(200);
    const rows = data<ItAssetAssignmentDto[]>(open);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((a) => a.returnedAt === null)).toBe(true);
  });

  // Matched on THIS asset, not on the first assign event in the file. `seenEvents` is shared by
  // every test here, so `find(name === …)` answered with whichever test assigned first — a pass
  // that depended on ordering rather than on the event being correct.
  it('emits the custody events, so automation can trigger on them (§8.1)', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const mine = (): { name: string; payload: unknown } | undefined =>
      seenEvents.find(
        (e) =>
          e.name === ItEvents.AssetAssigned &&
          (e.payload as { assetId?: string }).assetId === asset.id,
      );
    await waitFor(() => mine() !== undefined);
    expect((mine()?.payload as { employeeId?: string }).employeeId).toBe(EMPLOYEE_A);
  });

  // ── FR-18: the custody receipt — printed first, recorded with the hand-over, signed later ──
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );

  const receipts = (path: string, token = adminToken) => ({
    get: () => request(app).get(`/api/v1/it/custody-receipts${path}`).set('Authorization', `Bearer ${token}`),
    post: (body: Record<string, unknown>) =>
      request(app)
        .post(`/api/v1/it/custody-receipts${path}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
  });

  it('prints the receipt first — writing nothing — then hands over every asset on ONE receipt', async () => {
    const pc = await custodyAsset();
    const screen = await custodyAsset();
    const body = {
      employeeId: EMPLOYEE_A,
      lines: [
        { assetId: pc.id, conditionOnIssue: 'N', notes: 'Mouse&KeyBord' },
        { assetId: screen.id, conditionOnIssue: 'N' },
      ],
    };

    const preview = await receipts('/preview').post(body);
    expect(preview.status).toBe(200);
    const paper = data<ItCustodyReceiptDocumentDto>(preview);
    // The paper's own number, taken by the print — EGYCASH-IT-F-14-…
    expect(Number.isInteger(paper.formNumber) && (paper.formNumber ?? 0) > 0).toBe(true);
    expect(paper.lines.map((line) => line.assetCode)).toEqual([pc.assetCode, screen.assetCode]);
    expect(paper.lines.every((line) => line.assignmentId === null)).toBe(true);
    // The paper is not the hand-over: both assets are still in stock.
    const stillIn = await request(app)
      .get(`/api/v1/it/assets/${pc.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<ItAssetDto>(stillIn).status).toBe('inStock');

    const handed = await receipts('').post({ ...body, formNumber: paper.formNumber });
    expect(handed.status).toBe(201);
    const { receipt, assets } = data<ItHandOverResultDto>(handed);
    // The hand-over records the number of the paper that was signed.
    expect(receipt.formNumber).toBe(paper.formNumber);
    expect(assets.map((a) => a.status)).toEqual(['assigned', 'assigned']);
    expect(receipt.lines.map((line) => [line.assetCode, line.conditionOnIssue, line.notes])).toEqual(
      [
        [pc.assetCode, 'N', 'Mouse&KeyBord'],
        [screen.assetCode, 'N', null],
      ],
    );
    expect(receipt.signedCopy).toBeNull();

    // Read back, and printed again after: the same paper, under the same number.
    const stored = await receipts(`/${receipt.id}`).get();
    expect(stored.status).toBe(200);
    expect(data<ItCustodyReceiptDto>(stored).lines).toEqual(receipt.lines);
    const again = await receipts(`/${receipt.id}/print`).post({});
    expect(again.status).toBe(200);
    expect(data<ItCustodyReceiptDto>(again).formNumber).toBe(paper.formNumber);

    // The register names the receipt on every interval it opened, still awaiting its signature.
    const rows = data<ItAssetAssignmentDto[]>(
      await request(app)
        .get(`/api/v1/it/assignments?employeeId=${EMPLOYEE_A}&open=true&pageSize=100`)
        .set('Authorization', `Bearer ${adminToken}`),
    ).filter((row) => row.assetId === pc.id || row.assetId === screen.id);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.receiptId === receipt.id && row.receiptSigned === false)).toBe(
      true,
    );

    // And the paper is refused for what is no longer in stock.
    expect((await receipts('/preview').post(body)).status).toBe(409);
  });

  it('each page names the device — its kind, make, specifications and accessories — and keeps them', async () => {
    const registered = await createAsset(adminToken, {
      name: 'Dell Inspiron N4050',
      manufacturer: 'Dell',
      model: 'N4050',
      specs: {
        processor: 'Intel® Core™ i3-2330M CPU @ 2.10GHZ 3MB Cache',
        memory: '4.00 GB RAM',
        networkAdapters: ['Dell Wireless 1701 802.11 b/g/n', 'Realtec PCIe FE Family Controller'],
      },
      accessories: ['شاحن لاب توب'],
    });
    expect(registered.status).toBe(201);
    const laptop = data<ItAssetDto>(registered);
    expect(laptop.specs).toEqual({
      processor: 'Intel® Core™ i3-2330M CPU @ 2.10GHZ 3MB Cache',
      memory: '4.00 GB RAM',
      systemType: null,
      storage: null,
      mediaDrive: null,
      displayAdapter: null,
      graphicsMemory: null,
      networkAdapters: ['Dell Wireless 1701 802.11 b/g/n', 'Realtec PCIe FE Family Controller'],
    });
    expect(laptop.accessories).toEqual(['شاحن لاب توب']);

    // The print: «جهاز <category>» with the asset's table and its own accessories.
    const preview = await receipts('/preview').post({
      employeeId: EMPLOYEE_A,
      lines: [{ assetId: laptop.id }],
    });
    expect(preview.status).toBe(200);
    const paper = data<ItCustodyReceiptDocumentDto>(preview);
    expect(paper.lines[0]).toMatchObject({
      deviceType: 'حواسيب محمولة',
      manufacturer: 'Dell',
      model: 'N4050',
      accessories: ['شاحن لاب توب'],
    });
    expect(paper.lines[0]?.specs?.memory).toBe('4.00 GB RAM');

    // The hand-over may say what came with it this time.
    const handed = await receipts('').post({
      employeeId: EMPLOYEE_A,
      lines: [{ assetId: laptop.id, accessories: ['شاحن لاب توب', 'حقيبة'] }],
      formNumber: paper.formNumber,
    });
    expect(handed.status).toBe(201);
    const { receipt } = data<ItHandOverResultDto>(handed);
    expect(receipt.lines[0]?.accessories).toEqual(['شاحن لاب توب', 'حقيبة']);

    // Editing the asset afterwards changes the asset — never the paper the employee signed.
    const current = data<ItAssetDto>(
      await request(app)
        .get(`/api/v1/it/assets/${laptop.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const edited = await request(app)
      .patch(`/api/v1/it/assets/${laptop.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ specs: null, accessories: [], version: current.version });
    expect(edited.status).toBe(200);
    expect(data<ItAssetDto>(edited).specs).toBeNull();
    expect(data<ItAssetDto>(edited).accessories).toEqual([]);
    const stored = data<ItCustodyReceiptDto>(await receipts(`/${receipt.id}`).get());
    expect(stored.lines[0]?.specs?.processor).toBe('Intel® Core™ i3-2330M CPU @ 2.10GHZ 3MB Cache');
    expect(stored.lines[0]?.accessories).toEqual(['شاحن لاب توب', 'حقيبة']);
  });

  it('shows the holder’s national ID only to a reader granted itAsset.viewNationalId', async () => {
    const asset = await custodyAsset();
    const handed = await receipts('').post({ employeeId: EMPLOYEE_A, lines: [{ assetId: asset.id }] });
    expect(handed.status).toBe(201);
    const { receipt } = data<ItHandOverResultDto>(handed);
    // The receipt keeps the number the paper printed — set here as HR would have answered it.
    await ItCustodyReceiptModel.updateOne(
      { _id: receipt.id },
      {
        $set: {
          nationalId: '29001011200067',
          section: { ar: 'التسويات', en: 'Settlements' },
          department: { ar: 'الإدارة المالية', en: 'Finance' },
        },
      },
    ).exec();

    // The administrator holds the grant: the full number, for the paper.
    const full = data<ItCustodyReceiptDto>(await receipts(`/${receipt.id}`).get());
    expect(full.nationalId).toBe('29001011200067');
    expect(full.nationalIdVisible).toBe(true);
    expect(full.section?.ar).toBe('التسويات');
    expect(full.department?.ar).toBe('الإدارة المالية');

    // A reader of the register is not a reader of everyone's national ID — reprint included.
    const viewed = data<ItCustodyReceiptDto>(await receipts(`/${receipt.id}`, branchAToken).get());
    expect(viewed.nationalId).toBeNull();
    expect(viewed.nationalIdVisible).toBe(false);
    expect(viewed.section?.ar).toBe('التسويات');
    const reprinted = await request(app)
      .post(`/api/v1/it/custody-receipts/${receipt.id}/print`)
      .set('Authorization', `Bearer ${branchAToken}`)
      .send({});
    expect(reprinted.status).toBe(200);
    expect(data<ItCustodyReceiptDto>(reprinted).nationalId).toBeNull();
    expect(JSON.stringify(reprinted.body)).not.toContain('29001011200067');
  });

  it('numbers every print, records a number on one paper only, and refuses one never printed', async () => {
    const first = await custodyAsset();
    const second = await custodyAsset();
    const paperFor = async (assetId: string): Promise<number> => {
      const res = await receipts('/preview').post({
        employeeId: EMPLOYEE_A,
        lines: [{ assetId }],
      });
      expect(res.status).toBe(200);
      return data<ItCustodyReceiptDocumentDto>(res).formNumber ?? 0;
    };

    // «كل طباعة زود رقم» — printing the same paper again takes the next number.
    const once = await paperFor(first.id);
    const twice = await paperFor(first.id);
    expect(twice).toBe(once + 1);

    const handed = await receipts('').post({
      employeeId: EMPLOYEE_A,
      lines: [{ assetId: first.id }],
      formNumber: twice,
    });
    expect(handed.status).toBe(201);

    // That number is on one paper: a second hand-over cannot claim it, and records nothing.
    const reused = await receipts('').post({
      employeeId: EMPLOYEE_A,
      lines: [{ assetId: second.id }],
      formNumber: twice,
    });
    expect(reused.status).toBe(409);
    // A number the counter never handed out belongs to a paper not printed yet.
    const invented = await receipts('').post({
      employeeId: EMPLOYEE_A,
      lines: [{ assetId: second.id }],
      formNumber: twice + 1000,
    });
    expect(invented.status).toBe(422);
    const stillIn = await request(app)
      .get(`/api/v1/it/assets/${second.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<ItAssetDto>(stillIn).status).toBe('inStock');
  });

  it('a receipt from before numbering is given its number on its first print, and keeps it', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const [row] = data<ItAssetAssignmentDto[]>(
      await request(app)
        .get(`/api/v1/it/assets/${asset.id}/assignments`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const receiptId = row?.receiptId ?? '';
    await ItCustodyReceiptModel.updateOne({ _id: receiptId }, { $set: { formNumber: null } }).exec();

    const printed = await receipts(`/${receiptId}/print`).post({});
    expect(printed.status).toBe(200);
    const number = data<ItCustodyReceiptDto>(printed).formNumber;
    expect(Number.isInteger(number) && (number ?? 0) > 0).toBe(true);
    const reprinted = await receipts(`/${receiptId}/print`).post({});
    expect(data<ItCustodyReceiptDto>(reprinted).formNumber).toBe(number);
  });

  it('a hand-over that cannot complete records nothing — no interval, no receipt', async () => {
    const free = await custodyAsset();
    const taken = await custodyAsset();
    await act(taken.id, 'assign', { employeeId: EMPLOYEE_B });

    const refused = await receipts('').post({
      employeeId: EMPLOYEE_A,
      lines: [{ assetId: free.id }, { assetId: taken.id }],
    });
    expect(refused.status).toBe(409);
    const after = await request(app)
      .get(`/api/v1/it/assets/${free.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<ItAssetDto>(after).status).toBe('inStock');
  });

  it('files the signed copy, reads it back, and withdraws it', async () => {
    const asset = await custodyAsset();
    const assigned = await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    expect(assigned.status).toBe(200);
    const [row] = data<ItAssetAssignmentDto[]>(
      await request(app)
        .get(`/api/v1/it/assets/${asset.id}/assignments`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const receiptId = row?.receiptId ?? '';
    expect(receiptId).not.toBe('');

    const uploaded = await request(app)
      .post(`/api/v1/it/custody-receipts/${receiptId}/signed-copy`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', PNG, { filename: 'signed.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(200);
    expect(data<ItCustodyReceiptDto>(uploaded).signedCopy?.mime).toBe('image/png');

    const [signedRow] = data<ItAssetAssignmentDto[]>(
      await request(app)
        .get(`/api/v1/it/assets/${asset.id}/assignments`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(signedRow?.receiptSigned).toBe(true);

    const bytes = await request(app)
      .get(`/api/v1/it/custody-receipts/${receiptId}/signed-copy`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['content-type']).toContain('image/png');

    // Filing needs the custody grant: a branch reader may print, not file.
    const denied = await request(app)
      .post(`/api/v1/it/custody-receipts/${receiptId}/signed-copy`)
      .set('Authorization', `Bearer ${branchAToken}`)
      .attach('file', PNG, { filename: 'signed.png', contentType: 'image/png' });
    expect(denied.status).toBe(403);

    const withdrawn = await request(app)
      .delete(`/api/v1/it/custody-receipts/${receiptId}/signed-copy`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(withdrawn.status).toBe(200);
    expect(data<ItCustodyReceiptDto>(withdrawn).signedCopy).toBeNull();
  });

  it('issues a receipt, once, for custody handed over before receipts existed', async () => {
    const asset = await custodyAsset();
    await act(asset.id, 'assign', { employeeId: EMPLOYEE_A });
    const [row] = data<ItAssetAssignmentDto[]>(
      await request(app)
        .get(`/api/v1/it/assets/${asset.id}/assignments`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    // What an interval opened before FR-18 looks like: no receipt at all.
    await ItAssetAssignmentModel.updateOne({ _id: row?.id as string }, { $set: { receiptId: null } }).exec();

    const issued = await request(app)
      .post(`/api/v1/it/assignments/${row?.id ?? ''}/receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(issued.status).toBe(201);
    expect(data<ItCustodyReceiptDto>(issued).lines.map((line) => line.assetCode)).toEqual([
      asset.assetCode,
    ]);

    const twice = await request(app)
      .post(`/api/v1/it/assignments/${row?.id ?? ''}/receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(twice.status).toBe(409);
  });
});

// «في الـ it/assets عايز فلتر الأسم يبقي بعد الفئات ... والبيانات اللى فى فلتر الفئات هي نفسها
// تتفلتر بناء على الفئات وعايز الأتنين دول يبقوا Multiselect · وفى /it/custody بردو ... ونفس الكلام
// يتفلتر والأتنين يكونوا Multiselect» — over real HTTP: several categories, several names (one of
// them holding a comma, sent as the screen sends it), the names offered by the categories chosen
// and within the reader's scope, and the custody register narrowed by both.
describe('the registers’ category and name filters', () => {
  const HOLDER = '000000000000000000000d04';
  let printers = '';
  let scanners = '';
  const asset: Record<string, ItAssetDto> = {};

  const get = (path: string, query: Record<string, string>, token = adminToken) =>
    request(app).get(`/api/v1/it${path}`).query(query).set('Authorization', `Bearer ${token}`);
  const assetNames = async (query: Record<string, string>, token = adminToken) => {
    const res = await get('/assets/names', query, token);
    expect(res.status).toBe(200);
    return data<ItAssetNamesDto>(res).names;
  };
  const assetIds = async (query: Record<string, string>): Promise<string[]> => {
    const res = await get('/assets', { pageSize: '100', ...query });
    expect(res.status).toBe(200);
    return data<ItAssetDto[]>(res)
      .map((row) => row.id)
      .sort();
  };
  const heldIds = async (query: Record<string, string>): Promise<string[]> => {
    const res = await get('/assignments', { employeeId: HOLDER, pageSize: '100', ...query });
    expect(res.status).toBe(200);
    return data<ItAssetAssignmentDto[]>(res)
      .map((row) => row.assetId)
      .sort();
  };
  const idsOf = (...names: string[]): string[] => names.map((name) => asset[name]?.id ?? '').sort();

  beforeAll(async () => {
    const category = async (ar: string, en: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/it/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'assetCategory', name: { ar, en } });
      expect(res.status).toBe(201);
      return data<ItCatalogItemDto>(res).id;
    };
    printers = await category('طابعات الفروع', 'Branch printers');
    scanners = await category('ماسحات ضوئية', 'Scanners');
    const register: [string, string, string][] = [
      ['HP LaserJet M402', printers, branchAId],
      ['Canon, imageCLASS', printers, branchAId],
      ['Fujitsu fi-7160', scanners, branchAId],
      // Another branch's printer: offered to whoever sees branch B, never to branch A's reader.
      ['Brother HL-L2350', printers, branchBId],
    ];
    for (const [name, categoryOf, branchId] of register) {
      const res = await createAsset(adminToken, { name, categoryId: categoryOf, branchId });
      expect(res.status).toBe(201);
      asset[name] = data<ItAssetDto>(res);
    }
    // Branch A's three go to one holder, so the custody register's rows are these alone.
    for (const name of ['HP LaserJet M402', 'Canon, imageCLASS', 'Fujitsu fi-7160']) {
      const res = await request(app)
        .post(`/api/v1/it/assets/${asset[name]?.id ?? ''}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ employeeId: HOLDER });
      expect(res.status).toBe(200);
    }
  });

  it('/it/assets takes several categories — an asset in ANY of them — and a single one still', async () => {
    expect(await assetIds({ categoryId: `${printers},${scanners}` })).toEqual(
      idsOf('HP LaserJet M402', 'Canon, imageCLASS', 'Fujitsu fi-7160', 'Brother HL-L2350'),
    );
    expect(await assetIds({ categoryId: scanners })).toEqual(idsOf('Fujitsu fi-7160'));
    expect((await get('/assets', { categoryId: `${printers},nope` })).status).toBe(400);
  });

  it('/it/assets takes several names, each EXACTLY — a name holding a comma arriving whole', async () => {
    expect(
      await assetIds({ name: joinNameList(['HP LaserJet M402', 'Canon, imageCLASS']) }),
    ).toEqual(idsOf('HP LaserJet M402', 'Canon, imageCLASS'));
    // An exact match: «HP LaserJet» (an earlier asset's name) is not «HP LaserJet M402».
    const exact = await get('/assets', { name: 'HP LaserJet', pageSize: '100' });
    const rows = data<ItAssetDto[]>(exact);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.name === 'HP LaserJet')).toBe(true);
    // And ANDed with the categories: no scanner is called «Canon, imageCLASS».
    expect(
      await assetIds({ categoryId: scanners, name: joinNameList(['Canon, imageCLASS']) }),
    ).toEqual([]);
  });

  it('/it/assets/names follows the categories chosen, within the reader’s scope', async () => {
    expect(await assetNames({ categoryId: printers })).toEqual([
      'Brother HL-L2350',
      'Canon, imageCLASS',
      'HP LaserJet M402',
    ]);
    expect(await assetNames({ categoryId: `${printers},${scanners}` })).toEqual([
      'Brother HL-L2350',
      'Canon, imageCLASS',
      'Fujitsu fi-7160',
      'HP LaserJet M402',
    ]);
    // No category chosen — or the list emptied — is every name, the laptops' too.
    const unnarrowed: Record<string, string>[] = [{}, { categoryId: '' }];
    for (const query of unnarrowed) {
      const every = await assetNames(query);
      expect(every).toEqual(expect.arrayContaining(['Fujitsu fi-7160', 'ThinkPad T14']));
    }
    expect(await assetNames({ categoryId: scanners })).not.toContain('ThinkPad T14');
    // Branch A's reader is never offered branch B's printer.
    expect(await assetNames({ categoryId: printers }, branchAToken)).toEqual([
      'Canon, imageCLASS',
      'HP LaserJet M402',
    ]);
    // Only categories narrow it: a malformed id or any other key is an unreadable query.
    expect((await get('/assets/names', { categoryId: 'nope' })).status).toBe(400);
    expect((await get('/assets/names', { name: 'Fujitsu fi-7160' })).status).toBe(400);
  });

  it('/it/assignments narrows by several categories AND several «الصنف» names', async () => {
    expect(await heldIds({ categoryId: `${printers},${scanners}` })).toEqual(
      idsOf('HP LaserJet M402', 'Canon, imageCLASS', 'Fujitsu fi-7160'),
    );
    expect(
      await heldIds({
        categoryId: `${printers},${scanners}`,
        assetName: joinNameList(['Canon, imageCLASS', 'Fujitsu fi-7160']),
      }),
    ).toEqual(idsOf('Canon, imageCLASS', 'Fujitsu fi-7160'));
    expect(
      await heldIds({ categoryId: scanners, assetName: joinNameList(['Canon, imageCLASS']) }),
    ).toEqual([]);
    // The free-text search stays beside them, over the code, name or serial.
    expect(
      await heldIds({
        assetName: joinNameList(['Canon, imageCLASS', 'Fujitsu fi-7160']),
        search: 'fi-71',
      }),
    ).toEqual(idsOf('Fujitsu fi-7160'));
  });
});
