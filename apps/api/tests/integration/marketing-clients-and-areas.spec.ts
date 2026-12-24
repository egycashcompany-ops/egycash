// Marketing and Contracts, phase M1, over real HTTP, real RBAC, real Files and a real database
// (docs/12-planning/marketing-module-design.md §5.1–§5.4, §12.1).
//
// What a mocked spec cannot see: two spellings of one name typed at the same moment, where only the
// unique index can refuse the second; the «CL-» code taken inside a real transaction, so a refused
// create leaves no gap; a row of Operations', ATM's or Gold's list held by one client at most, when
// two link it at once too; a list that is silent told apart from one that no longer has the row; a
// save of many branches' areas that lands whole or not at all; and every route shut to a key held
// for less than the whole company.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type ClientSourceKey,
  type DataScope,
  type MarketingAreaDto,
  type MarketingBranchAreaDto,
  type MarketingBranchAreasMeta,
  type MarketingClientDetailDto,
  type MarketingClientDto,
  type MarketingServiceDto,
  type MarketingUnlinkedRowsDto,
  type PageMeta,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { AtmBankModel } from '../../src/modules/atm/catalogs/bank.model';
import { atmBankService } from '../../src/modules/atm/catalogs/bank.service';
import { GoldCompanyModel } from '../../src/modules/gold/companies/company.model';
import { MarketingBranchAreaModel } from '../../src/modules/marketing/branch-areas/branch-area.model';
import { MarketingClientModel } from '../../src/modules/marketing/clients/client.model';
import { MARKETING_ROLE_BUNDLES } from '../../src/modules/marketing/marketing-roles';
import { MarketingCounterModel } from '../../src/modules/marketing/shared/counter';
import { OperationsBankBranchModel } from '../../src/modules/operations/bank-branches/bank-branch.model';
import { operationsBankBranchRepository } from '../../src/modules/operations/bank-branches/bank-branch.repository';
import { OperationsBankModel } from '../../src/modules/operations/banks/bank.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { FileModel } from '../../src/platform/files/file.model';
import { rbacService } from '../../src/platform/rbac';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { userService } from '../../src/platform/users';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';

const PASSWORD = 'Str0ng#Pass!';
const BASE = '/api/v1/marketing';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

const resolveMongoUri = async (): Promise<string> => {
  const dbName = `ecms-marketing-test-${String(Date.now())}`;
  const external = process.env.MONGO_TEST_URI;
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
  (res.body as { error: { code: string; details?: { field: string; message: string }[] } }).error;

const refused = (res: request.Response, status: number, code: string, field?: string): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(errorOf(res).code).toBe(code);
  if (field !== undefined) expect(errorOf(res).details?.[0]?.field).toBe(field);
};

const apiOf = (token: string) => {
  const as = (req: request.Test): request.Test => req.set('Authorization', `Bearer ${token}`);
  return {
    get: (path: string) => as(request(app).get(`${BASE}${path}`)),
    post: (path: string, body: object) => as(request(app).post(`${BASE}${path}`)).send(body),
    patch: (path: string, body: object) => as(request(app).patch(`${BASE}${path}`)).send(body),
    delete: (path: string) => as(request(app).delete(`${BASE}${path}`)),
    paper: (client: { id: string; version: number }, kindId: string, contentType: string) =>
      as(request(app).post(`${BASE}/clients/${client.id}/papers`))
        .field('kindId', kindId)
        .field('label', 'السجل التجاري')
        .field('version', String(client.version))
        .attach('file', Buffer.from('%PDF-1.4 sample'), { filename: 'سجل.pdf', contentType }),
    platform: (path: string) => as(request(app).get(`/api/v1/platform${path}`)),
  };
};
type Api = ReturnType<typeof apiOf>;

/** An account holding these roles, signed in. */
const person = async (
  who: string,
  ...grants: { roleId: string; scope: DataScope }[]
): Promise<Api> => {
  const email = `marketing-${who}@ecms.local`;
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'موظف', en: 'Staff' },
      lastName: { ar: who, en: who },
      locale: 'ar',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const id = String(user._id);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  for (const grant of grants) {
    await rbacService.ensureAssignment(id, grant.roleId, grant.scope);
  }
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return apiOf(data<{ accessToken: string }>(res).accessToken);
};

/** Somebody who may read files anywhere, and clients at `scope`. */
const fileReader = async (who: string, scope: DataScope): Promise<Api> => {
  const roleOf = async (key: string): Promise<string> => {
    const name = `${who} ${key}`;
    const role = await rbacService.createRole(
      { name: { ar: name, en: name }, permissionKeys: [key] },
      String(new Types.ObjectId()),
    );
    return String(role._id);
  };
  return person(
    who,
    { roleId: await roleOf('file.view'), scope: 'organization' },
    { roleId: await roleOf('marketingClient.view'), scope },
  );
};

let serial = 0;
const fresh = (ar: string) => {
  serial += 1;
  return { ar: `${ar} ${String(serial)}`, en: `Sample ${String(serial)}` };
};

/** A holder of the department's own ready-made role, for the whole company. */
let desk: Api;
/** The same role, for one branch only. */
let narrow: Api;

const bank = async (name = fresh('بنك'), isActive = true) => {
  serial += 1;
  return String(
    (
      await OperationsBankModel.create({
        code: serial,
        name,
        opsName: `ops-${String(serial)}`,
        isActive,
      })
    )._id,
  );
};
const branch = async (bankId: string, name: string, code: string, area: string | null = null) =>
  String(
    (
      await OperationsBankBranchModel.create({
        bankId: new Types.ObjectId(bankId),
        name,
        code,
        opsAreaName: area,
        financeAreaName: null,
      })
    )._id,
  );
const fund = async (name: string) =>
  String((await GoldCompanyModel.create({ name, type: 'fund' }))._id);

const client = async (body: object = {}): Promise<MarketingClientDetailDto> => {
  const res = await desk.post('/clients', { name: fresh('عميل'), kind: 'bank', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<MarketingClientDetailDto>(res);
};
const reload = async (id: string): Promise<MarketingClientDetailDto> =>
  data<MarketingClientDetailDto>(await desk.get(`/clients/${id}`));
const area = async (ar: string): Promise<MarketingAreaDto> => {
  const res = await desk.post('/areas', { name: { ar, en: ar } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<MarketingAreaDto>(res);
};
const link = (row: { source: ClientSourceKey; sourceId: string }, version: number) => ({
  ...row,
  version,
});

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const role = await RoleModel.findOne({ key: MARKETING_ROLE_BUNDLES[1]?.key ?? '' })
    .orFail()
    .lean<{ _id: Types.ObjectId }>()
    .exec();
  desk = await person('desk', { roleId: String(role._id), scope: 'organization' });
  narrow = await person('narrow', { roleId: String(role._id), scope: 'own' });
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the short lists', () => {
  it('keeps a service with its line, renames it and retires it', async () => {
    const made = data<MarketingServiceDto>(
      await desk.post('/services', {
        name: { ar: 'نقل الأموال', en: 'Cash in transit' },
        line: 'cashTransport',
      }),
    );
    expect(made).toMatchObject({ line: 'cashTransport', isActive: true, version: 0 });
    const retired = await desk.patch(`/services/${made.id}`, { version: 0, isActive: false });
    expect(data<MarketingServiceDto>(retired)).toMatchObject({ isActive: false, version: 1 });
    refused(
      await desk.patch(`/services/${made.id}`, { version: 0, sortOrder: 2 }),
      409,
      'STALE_DOCUMENT',
    );
    // Retired, its name stays taken, however it is spelled.
    refused(
      await desk.post('/services', { name: { ar: 'نقل الاموال', en: 'x' }, line: 'atm' }),
      409,
      'MARKETING_DUPLICATE',
      'name',
    );
    const actions = await AuditLogModel.find({ 'entityRef.entityId': made.id })
      .sort({ _id: 1 })
      .distinct('action');
    expect(actions.sort()).toEqual(['create', 'deactivate']);
  });

  it('reads two spellings of one area as one, typed at the same moment too', async () => {
    const answers = await Promise.all([
      desk.post('/areas', { name: { ar: 'المقطم', en: 'Mokattam' } }),
      desk.post('/areas', { name: { ar: 'مقطم', en: 'Mokattam' } }),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
    refused(answers.find((res) => res.status === 409) ?? answers[0], 409, 'MARKETING_DUPLICATE');
    // A name the area's own fold leaves nothing of could never be told from another.
    refused(
      await desk.post('/areas', { name: { ar: '---', en: '---' } }),
      400,
      'VALIDATION_FAILED',
      'name.ar',
    );
  });

  it('finds a row by a name spelled another way', async () => {
    await area('السادس من أكتوبر');
    const res = await desk.get('/areas').query({ search: 'اكتوبر' });
    expect(data<MarketingAreaDto[]>(res).map((row) => row.name.ar)).toEqual(['السادس من أكتوبر']);
  });

  it('puts a smaller area inside an active one, and never moves it', async () => {
    const larger = await area('منطقة كبرى');
    expect(larger).toMatchObject({ insideAreaId: null, insideAreaName: null });
    const body = (insideAreaId: string) => ({ name: fresh('منطقة صغرى'), insideAreaId });
    const smaller = data<MarketingAreaDto>(await desk.post('/areas', body(larger.id)));
    expect(smaller).toMatchObject({ insideAreaId: larger.id, insideAreaName: larger.name });
    const res = await desk.get('/areas').query({ search: smaller.name.ar });
    expect(data<MarketingAreaDto[]>(res)[0]).toMatchObject({ insideAreaName: larger.name });
    refused(
      await desk.patch(`/areas/${smaller.id}`, { version: 0, insideAreaId: null }),
      400,
      'VALIDATION_FAILED',
    );

    await desk.patch(`/areas/${larger.id}`, { version: 0, isActive: false });
    refused(
      await desk.post('/areas', body(larger.id)),
      422,
      'MARKETING_RETIRED_REFERENCE',
      'insideAreaId',
    );
    expect((await desk.post('/areas', body(String(new Types.ObjectId())))).status).toBe(404);
  });
});

describe('a client', () => {
  it('takes the next code, and a refused create leaves no gap', async () => {
    const first = await client();
    refused(
      await desk.post('/clients', { name: first.name, kind: 'bank' }),
      409,
      'MARKETING_DUPLICATE',
      'name',
    );
    const name = fresh('أسرة');
    const twins = await Promise.all([
      desk.post('/clients', { name, kind: 'bank' }),
      desk.post('/clients', { name: { ...name, ar: name.ar.replace('أ', 'ا') }, kind: 'bank' }),
    ]);
    expect(twins.map((res) => res.status).sort()).toEqual([201, 409]);
    const next = await client();
    const seq = (code: string) => Number(code.slice(3));
    expect(first.code).toMatch(/^CL-\d{5}$/u);
    expect(seq(next.code)).toBe(seq(first.code) + 2);
  });

  it('comes back above its codes when the counter is lost', async () => {
    const before = await client();
    await MarketingCounterModel.deleteMany({});
    const after = await client();
    expect(Number(after.code.slice(3))).toBe(Number(before.code.slice(3)) + 1);
  });

  it('is corrected under the version seen, cleared with null, and retired', async () => {
    const made = await client({ taxNumber: '100-200', contacts: [{ name: 'مدير الخزينة' }] });
    expect(made.contacts).toEqual([{ name: 'مدير الخزينة', role: null, phone: null, email: null }]);
    const res = await desk.patch(`/clients/${made.id}`, {
      version: 0,
      taxNumber: null,
      kind: 'fund',
      isActive: false,
    });
    expect(data<MarketingClientDetailDto>(res)).toMatchObject({
      taxNumber: null,
      kind: 'fund',
      isActive: false,
      version: 1,
      contacts: made.contacts,
    });
    refused(await desk.patch(`/clients/${made.id}`, { version: 0 }), 409, 'STALE_DOCUMENT');
  });

  it('is found by its code, by its tax number, and by its kind', async () => {
    const made = await client({ taxNumber: '٧٧٧-123', kind: 'government' });
    const codes = async (query: object) =>
      data<MarketingClientDto[]>(await desk.get('/clients').query(query)).map((c) => c.code);
    expect(await codes({ search: made.code })).toEqual([made.code]);
    expect(await codes({ search: '777-123' })).toEqual([made.code]);
    expect(await codes({ kind: 'government' })).toEqual([made.code]);
  });
});

describe('a client’s papers', () => {
  const kind = async (ar: string) =>
    data<MarketingAreaDto>(await desk.post('/paper-kinds', { name: { ar, en: ar } }));

  it('are filed under a kind, read back, and let go', async () => {
    const registry = await kind('سجل تجاري');
    const made = await client();
    const res = await desk.paper(made, registry.id, 'application/pdf');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const withPaper = data<MarketingClientDetailDto>(res);
    const [paper] = withPaper.papers;
    expect(paper).toMatchObject({
      kindName: { ar: 'سجل تجاري', en: 'سجل تجاري' },
      label: 'السجل التجاري',
      fileName: 'سجل.pdf',
    });
    const path = `/clients/${made.id}/papers/${paper?.paperId ?? ''}`;
    const bytes = await desk.get(path);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['cache-control']).toBe('private, no-store');
    refused(await desk.get(path.replace(made.id, (await client()).id)), 404, 'NOT_FOUND');

    // The platform's own way to the same file asks the client's key too, for the whole company.
    const stored = await FileModel.findOne({ 'entityRef.entityId': made.id }).orFail().exec();
    const filePath = `/files/${String(stored._id)}`;
    expect(
      (await fileReader('reader', 'organization').then((p) => p.platform(filePath))).status,
    ).toBe(200);
    expect(
      (await fileReader('narrow-reader', 'own').then((p) => p.platform(filePath))).status,
    ).not.toBe(200);

    const removed = await desk.delete(`${path}?version=${String(withPaper.version)}`);
    expect(data<MarketingClientDetailDto>(removed).papers).toEqual([]);
  });

  it('refuse a retired kind, a kind of file the card cannot show, and a stale view', async () => {
    const retired = await kind('مستند قديم');
    await desk.patch(`/paper-kinds/${retired.id}`, { version: 0, isActive: false });
    const live = await kind('بطاقة ضريبية');
    const made = await client();
    refused(
      await desk.paper(made, retired.id, 'application/pdf'),
      422,
      'MARKETING_RETIRED_REFERENCE',
      'kindId',
    );
    expect((await desk.paper(made, live.id, 'application/zip')).status).toBeGreaterThanOrEqual(400);
    refused(
      await desk.paper({ ...made, version: 7 }, live.id, 'application/pdf'),
      409,
      'STALE_DOCUMENT',
    );
    // Nothing is left behind in Files by a paper that was refused.
    expect(
      await FileModel.countDocuments({ 'entityRef.entityId': made.id, isDeleted: false }),
    ).toBe(0);
  });
});

describe('linking the three lists', () => {
  const waiting = async (): Promise<MarketingUnlinkedRowsDto> =>
    data<MarketingUnlinkedRowsDto>(await desk.get('/client-sources/unlinked'));
  const rowOf = async (sourceId: string) =>
    (await waiting()).rows.find((row) => row.sourceId === sourceId);

  it('offers the client of the same name, and a new one otherwise, made with its link', async () => {
    const made = await client({ name: { ar: 'بنك الأمل', en: 'Amal Bank' } });
    const same = await bank({ ar: 'بنك الامل', en: 'Amal' }, false);
    expect(await rowOf(same)).toMatchObject({
      source: 'operationsBank',
      kind: 'bank',
      isActive: false,
      suggestedClient: { id: made.id, code: made.code, version: 0 },
    });
    // Retired, it is offered nowhere new.
    await desk.patch(`/clients/${made.id}`, { isActive: false, version: 0 });
    expect(await rowOf(same)).toMatchObject({ suggestedClient: null });

    const owner = await fund('صندوق النخيل');
    const row = await rowOf(owner);
    expect(row).toMatchObject({ kind: 'fund', suggestedClient: null });
    const born = await client({
      name: row?.name,
      kind: row?.kind,
      link: { source: 'goldCompany', sourceId: owner },
    });
    expect(born.links).toEqual([
      {
        source: 'goldCompany',
        sourceId: owner,
        state: 'linked',
        name: { ar: 'صندوق النخيل', en: 'صندوق النخيل' },
        isActive: true,
      },
    ]);
    expect(await rowOf(owner)).toBeUndefined();
  });

  it('gives a row to one client, when two take it at the same moment too', async () => {
    const bankId = await bank();
    const row = { source: 'operationsBank', sourceId: bankId } as const;
    const [one, two] = [await client(), await client()];
    const answers = await Promise.all(
      [one, two].map((c) => desk.post(`/clients/${c.id}/links`, link(row, c.version))),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
    const holder = (await reload(one.id)).links.length === 1 ? one : two;
    const late = await desk.post('/clients', { name: fresh('عميل'), kind: 'bank', link: row });
    refused(late, 409, 'MARKETING_LINK_TAKEN', 'link');
    expect(errorOf(late).details?.[0]?.message).toBe(holder.code);
    // Its own holder is told the same, rather than holding it twice.
    const now = await reload(holder.id);
    refused(
      await desk.post(`/clients/${holder.id}/links`, link(row, now.version)),
      409,
      'MARKETING_LINK_TAKEN',
    );
  });

  it('lets a row go, and one deleted from its own list', async () => {
    const bankId = await bank();
    const row = { source: 'operationsBank', sourceId: bankId } as const;
    const made = await client({ link: row });
    await OperationsBankModel.updateOne({ _id: bankId }, { $set: { isDeleted: true } });
    const gone = await reload(made.id);
    expect(gone.links[0]).toMatchObject({ state: 'missing', name: null });
    const path = `/clients/${made.id}/links/operationsBank/${bankId}`;
    refused(await desk.delete(`${path}?version=9`), 409, 'STALE_DOCUMENT');
    const res = await desk.delete(`${path}?version=${String(gone.version)}`);
    expect(data<MarketingClientDetailDto>(res).links).toEqual([]);
    refused(await desk.delete(`${path}?version=1`), 404, 'NOT_FOUND');
    refused(
      await desk.post(`/clients/${made.id}/links`, link(row, 1)),
      422,
      'MARKETING_SOURCE_ROW_UNKNOWN',
      'sourceId',
    );
  });

  it('names a silent list, and neither links through it nor takes it for empty', async () => {
    const atm = await AtmBankModel.findOne({ isDeleted: false }).orFail().exec();
    const row = { source: 'atmBank', sourceId: String(atm._id) } as const;
    const made = await client({ link: row });
    const silent = vi.spyOn(atmBankService, 'list').mockRejectedValue(new Error('down'));
    try {
      expect((await reload(made.id)).links[0]).toMatchObject({ state: 'unavailable', name: null });
      const list = await waiting();
      expect(list.unavailable).toEqual(['atmBank']);
      expect(list.rows.some((entry) => entry.source === 'operationsBank')).toBe(true);
      const other = await client();
      refused(
        await desk.post(`/clients/${other.id}/links`, link(row, 0)),
        503,
        'MARKETING_SOURCE_UNAVAILABLE',
        'source',
      );
    } finally {
      silent.mockRestore();
    }
    // Many clients hold no link at all: the unique index must not take them for one.
    expect(await MarketingClientModel.countDocuments({ links: { $size: 0 } })).toBeGreaterThan(1);
  });
});

describe('branches’ areas', () => {
  type Page = { items: MarketingBranchAreaDto[]; meta: PageMeta & MarketingBranchAreasMeta };
  const page = async (bankId: string, query: object = {}): Promise<Page> => {
    const res = await desk
      .get(`/branch-areas/banks/${bankId}`)
      .query({ sortBy: 'code', sortDir: 'asc', ...query });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { items: data(res), meta: (res.body as { meta: Page['meta'] }).meta };
  };
  const save = (bankId: string, changes: object[]) =>
    desk.patch(`/branch-areas/banks/${bankId}`, { changes });

  it('suggests the area a branch’s own text names, and saves many at once', async () => {
    const maadi = await area('المعادي');
    const helwan = await area('حلوان');
    const bankId = await bank();
    const one = await branch(bankId, 'فرع المعادي', '10', 'معادى');
    const two = await branch(bankId, 'فرع حلوان', '2', 'طريق حلوان');
    const first = await page(bankId);
    // «2» before «10»: codes are read as numbers.
    expect(first.items.map((row) => row.branchId)).toEqual([two, one]);
    expect(first.items[1]?.suggestion).toEqual({ id: maadi.id, name: maadi.name });
    expect(first.items[0]?.suggestion).toBeNull();
    expect(first.meta).toMatchObject({ totalItems: 2, unset: 2 });

    const res = await save(bankId, [
      { branchId: one, seenAreaId: null, areaId: maadi.id },
      { branchId: two, seenAreaId: null, areaId: helwan.id },
    ]);
    expect(data(res)).toEqual({ saved: 2 });
    const set = await page(bankId, { areaId: helwan.id });
    expect(set.items).toMatchObject([{ branchId: two, areaName: helwan.name, suggestion: null }]);
    expect(set.meta.unset).toBe(0);
    const [row] = await AuditLogModel.find({ 'entityRef.entityId': bankId }).lean().exec();
    expect(row?.changes).toEqual([
      { field: 'فرع المعادي', old: null, new: 'المعادي' },
      { field: 'فرع حلوان', old: null, new: 'حلوان' },
    ]);
  });

  it('saves nothing when any branch has another area than the one seen', async () => {
    const [from, to] = [await area('شبرا'), await area('العباسية')];
    const bankId = await bank();
    const ids = [await branch(bankId, 'أ', '1'), await branch(bankId, 'ب', '2')] as const;
    expect(
      (await save(bankId, [{ branchId: ids[0], seenAreaId: null, areaId: from.id }])).status,
    ).toBe(200);
    const stale = await save(bankId, [
      { branchId: ids[1], seenAreaId: null, areaId: to.id },
      { branchId: ids[0], seenAreaId: null, areaId: to.id },
    ]);
    refused(stale, 409, 'STALE_DOCUMENT');
    // Only the branch that has another area by now, so the page keeps the other choice.
    expect(errorOf(stale).details).toEqual([{ field: 'branchId', code: 'moved', message: ids[0] }]);
    expect((await page(bankId)).items.map((row) => row.areaId)).toEqual([from.id, null]);
    // Taken off, the branch has none again; its one row stays.
    await save(bankId, [{ branchId: ids[0], seenAreaId: from.id, areaId: null }]);
    expect((await page(bankId, { state: 'unset' })).items).toHaveLength(2);
    expect(await MarketingBranchAreaModel.countDocuments({ branchId: ids[0] })).toBe(1);
  });

  it('answers two first choices for one branch with one, and the other a stale one', async () => {
    const [x, y] = [await area('دمنهور'), await area('طنطا')];
    const bankId = await bank();
    const branchId = await branch(bankId, 'أ', '1');
    const answers = await Promise.all(
      [x, y].map((a) => save(bankId, [{ branchId, seenAreaId: null, areaId: a.id }])),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    refused(
      answers.find((res) => res.status === 409) ?? (answers[0] as request.Response),
      409,
      'STALE_DOCUMENT',
    );
  });

  it('refuses a retired area chosen anew, a branch of another bank, and a silent list', async () => {
    const old = await area('الدقي');
    const bankId = await bank();
    const mine = await branch(bankId, 'أ', '1');
    await save(bankId, [{ branchId: mine, seenAreaId: null, areaId: old.id }]);
    await desk.patch(`/areas/${old.id}`, { version: 0, isActive: false });
    // It stays on the branch that has it, and still names itself there.
    expect((await page(bankId)).items[0]?.areaName).toEqual(old.name);
    const second = await branch(bankId, 'ب', '2');
    refused(
      await save(bankId, [{ branchId: second, seenAreaId: null, areaId: old.id }]),
      422,
      'MARKETING_RETIRED_REFERENCE',
      'areaId',
    );
    refused(
      await save(await bank(), [{ branchId: mine, seenAreaId: old.id, areaId: null }]),
      422,
      'MARKETING_SOURCE_ROW_UNKNOWN',
      'branchId',
    );
    refused(
      await desk.get(`/branch-areas/banks/${String(new Types.ObjectId())}`),
      404,
      'NOT_FOUND',
    );
    const silent = vi
      .spyOn(operationsBankBranchRepository, 'liveOfBank')
      .mockRejectedValue(new Error('down'));
    try {
      refused(await desk.get(`/branch-areas/banks/${bankId}`), 503, 'MARKETING_SOURCE_UNAVAILABLE');
    } finally {
      silent.mockRestore();
    }
  });
});

describe('who may enter', () => {
  it('opens nothing to a key held for less than the whole company', async () => {
    const id = String(new Types.ObjectId());
    const answers = await Promise.all([
      narrow.get('/clients'),
      narrow.post('/clients', { name: fresh('عميل'), kind: 'bank' }),
      narrow.get(`/clients/${id}`),
      narrow.patch(`/clients/${id}`, { version: 0 }),
      narrow.get(`/clients/${id}/papers/${id}`),
      narrow.delete(`/clients/${id}/papers/${id}?version=0`),
      narrow.post(`/clients/${id}/links`, { source: 'atmBank', sourceId: id, version: 0 }),
      narrow.delete(`/clients/${id}/links/atmBank/${id}?version=0`),
      narrow.get('/client-sources/unlinked'),
      ...['/services', '/areas', '/paper-kinds'].flatMap((list) => [
        narrow.get(list),
        narrow.post(list, { name: fresh('صف') }),
        narrow.patch(`${list}/${id}`, { version: 0 }),
      ]),
      narrow.get('/branch-areas/banks'),
      narrow.get(`/branch-areas/banks/${id}`),
      narrow.patch(`/branch-areas/banks/${id}`, { changes: [] }),
    ]);
    expect(answers.map((res) => res.status)).toEqual(answers.map(() => 403));
  });
});
